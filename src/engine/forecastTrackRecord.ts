import type { ChartEvent } from "../chart/eventTypes";
import { orderedFacts } from "../chart/spelling/projections";
import type { Payloads } from "../chart/spelling/schemas";
import { chartTrackRecordRows, trackRecordSection, type TrackRecordRow } from "../chart/spelling/trackRecord";
import { familyDay } from "../utils/familyCalendar";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { returnedWorkCalibrationId } from "./longitudinalLearning";
import { BASELINE_FORECASTER, lockedBeforeTestDay } from "./schoolForecast";
import { testPlanReport } from "./testPlan";

/** TRACK-01: the cycle half of her forecast track record (whole-test forecasts and test plans); the chart half is chart/spelling/trackRecord.ts. */

/** Accommodations recorded on each graded paper, by the paper's file fingerprint (the cycle cites the paper by it). */
function accommodationsByFile(events: readonly ChartEvent[]): Map<string, string[]> {
  const facts = orderedFacts(events);
  const docs = new Map(facts.filter(e => e.type === "document.ingested").map(e => [String(e.payload.documentId), String(e.payload.fileHash)]));
  const out = new Map<string, string[]>();
  for (const e of facts.filter(e => e.type === "graded_test.recorded")) {
    const test = e.payload as Payloads["graded_test.recorded"];
    const file = docs.get(test.documentId);
    if (file) out.set(file, [...test.accommodations]);
  }
  return out;
}

const modelOf = (row: unknown) => (row as { modelId?: string }).modelId;

/** A cycle's whole-test forecasts and test plans against each graded school test with a printed score. */
export function cycleTrackRecordRows(cycle: LearningCycleRecordV2, events: readonly ChartEvent[] = []): TrackRecordRow[] {
  const conditions = accommodationsByFile(events);
  return (cycle.evidenceSources ?? []).filter(source => source.type === "graded_work").flatMap(source => {
    const calibration = (cycle.calibrations ?? []).find(row => row.calibrationId === returnedWorkCalibrationId(source.sourceId, cycle.homeworkId));
    if (typeof calibration?.score !== "number") return [];
    const score = calibration.score, testDate = source.testDate ?? familyDay(calibration.gradedAt);
    const accommodations = conditions.get(source.fileFingerprint) ?? [];
    const before = (cycle.schoolForecasts ?? []).filter(row => row.expectedMetric.key === "school_test_percent" && lockedBeforeTestDay(row, testDate))
      .sort((a, b) => (a.lockedAt ?? a.createdAt).localeCompare(b.lockedAt ?? b.createdAt));
    const planner = before.filter(row => modelOf(row) !== BASELINE_FORECASTER), baseline = before.filter(row => modelOf(row) === BASELINE_FORECASTER).at(-1);
    const latest = planner.at(-1);
    const rows: TrackRecordRow[] = latest ? [{ subject: cycle.domain, kind: "school_test_forecast", homeworkId: cycle.homeworkId, testDate,
      forecast: { min: latest.expectedMetric.min, max: latest.expectedMetric.max }, lockedAt: latest.lockedAt ?? latest.createdAt, locks: planner.length,
      score, baseline: baseline ? baseline.expectedMetric.min : null, accommodations }] : [];
    const plans = testPlanReport(cycle, { testDate, score });
    const plan = plans.at(-1);
    if (plan) rows.push({ subject: cycle.domain, kind: "test_plan", homeworkId: cycle.homeworkId, testDate, forecast: plan.testScore, lockedAt: plan.lockedAt, locks: plans.length,
      // Code's whole-test baseline only (school_test_percent); a spelling cycle's per-word baseline chances are not a test score.
      score, baseline: baseline ? baseline.expectedMetric.min : null, accommodations, plan: { repsToPass: plan.repsToPass, repsReached: plan.repsReached } });
    return rows;
  });
}

/** Every row of this child's forecast track record in one subject, from her cycles and her chart. */
export function forecastTrackRecordRows(input: { subject: string; cycles: readonly LearningCycleRecordV2[]; events?: readonly ChartEvent[] }): TrackRecordRow[] {
  const events = input.events ?? [];
  return [...input.cycles.filter(cycle => cycle.domain === input.subject).flatMap(cycle => cycleTrackRecordRows(cycle, events)),
    ...chartTrackRecordRows(events).filter(row => row.subject === input.subject)];
}

/** The page-one section for one decision, logged once (TRACK-01). Empty, and logged as none, when no test is scored. */
export function forecastTrackRecordPage(input: { childId: string; stage: string; subject: string; cycles: readonly LearningCycleRecordV2[]; events?: readonly ChartEvent[] }): { rows: TrackRecordRow[]; text: string } {
  const rows = forecastTrackRecordRows(input), text = trackRecordSection(rows);
  console.log(` 🎮 [forecast-track-record] [${text ? "included" : "none"}] child=${input.childId} stage=${input.stage} subject=${input.subject} rows=${rows.length} tests=${new Set(rows.map(row => `${row.homeworkId}:${row.testDate}`)).size} chars=${text.length}`);
  return { rows, text };
}
