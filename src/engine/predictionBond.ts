import { openChart, type ChartDatabase } from "../chart/db";
import { decodeRow, exportEvents } from "../chart/exportEvents";
import { scoreLockedPredictions } from "../chart/spelling/predictionBond";
import { factId, type Payloads } from "../chart/spelling/schemas";
import { recordFact, recordSchoolTest } from "../chart/spelling/record";
import { getLearningCycle, type LearningCycleRecordV2 } from "./learningCycleRepository";
import { frozenSpellingWordMapping } from "./longitudinalLearning";
import { shouldPersistSessionData } from "../utils/runtimeMode";

/**
 * Owner 2026-11-12: the Planner's locked predictions go into her chart database, and a graded test is bonded to them
 * there, word by word. The week's record (the canonical cycle) keeps working as before; this copies its locked
 * predictions into the immutable chart, where the chart itself refuses any written after the test.
 */
type Lock = Payloads["prediction.locked"];
const MAX_TEXT = 4096;
const textOrNull = (value: unknown) => typeof value === "string" && value.trim() ? value.trim().slice(0, MAX_TEXT).trim() : null;
const instant = (value: string) => new Date(value).toISOString();

/** Each locked prediction of a spelling week, by word. Predictions whose word is not in the week's frozen list are logged and left out. */
export function lockedPredictionsFromCycle(cycle: LearningCycleRecordV2): Lock[] {
  const words = new Map((frozenSpellingWordMapping(cycle) ?? []).map(item => [item.constructId, item.word.normalize("NFC").trim().toLowerCase()]));
  // The week's predictions and the school forecasts locked at each Planner decision (2026-11-13).
  return [...(cycle.academicPredictions ?? []), ...(cycle.schoolForecasts ?? [])].flatMap(prediction => {
    const word = words.get(prediction.constructId);
    const metric = prediction.expectedMetric;
    const lockedAt = prediction.lockedAt ?? prediction.createdAt;
    if (!word || !metric || typeof metric.min !== "number" || typeof metric.max !== "number" || !lockedAt) {
      console.warn(` 🎮 [prediction-bond] [lock] [skipped] homework=${cycle.homeworkId} prediction=${prediction.predictionId} reason=${!word ? "word_not_in_list" : "no_expected_range"}`);
      return [];
    }
    const modelId = textOrNull((prediction as { modelId?: unknown }).modelId);
    return [{ assignmentId: cycle.homeworkId, predictionId: prediction.predictionId, word, metric: metric.key, expected: { min: metric.min, max: metric.max },
      confidence: typeof prediction.confidence === "number" ? prediction.confidence : null,
      predictedErrors: (prediction.predictedErrorPatterns ?? []).flatMap(text => textOrNull(text) ?? []).slice(0, 50),
      rationale: textOrNull(prediction.context), horizon: textOrNull(prediction.horizon), modelId, lockedAt: instant(lockedAt) }];
  });
}

/** A lock written this long after it was made is late: it reached the chart by catch-up, not at lock time (2026-12-02 audit). */
const LATE_AFTER_MS = 5 * 60_000;
export type BondResult = { recorded: number; already: number; refused: number; late: number };

/**
 * Records this week's locked predictions in her chart once; a second run adds nothing. Each lock stands alone: one the
 * chart refuses (for example, locked on or after the test day) is logged with its reason and the rest still go in.
 * A lock written more than five minutes after it was made is logged as late, with the minutes.
 */
export function bondLockedPredictions(db: ChartDatabase, cycle: LearningCycleRecordV2, now: Date = new Date()): BondResult {
  const locks = lockedPredictionsFromCycle(cycle);
  const exists = db.sql.prepare("SELECT 1 FROM events WHERE event_id=?");
  const result = db.sql.transaction(() => {
    const counts: BondResult = { recorded: 0, already: 0, refused: 0, late: 0 };
    for (const lock of locks) {
      if (exists.get(factId("prediction.locked", lock))) { counts.already += 1; continue; }
      try {
        // Nested transaction = savepoint: a refused lock rolls back alone.
        recordFact(db, "prediction.locked", lock, { actor: "planner", occurred_at: lock.lockedAt });
      } catch (error) {
        counts.refused += 1;
        console.error(` 🎮 [prediction-bond] [lock] [refused] child=${db.childId} homework=${cycle.homeworkId} prediction=${lock.predictionId} lockedAt=${lock.lockedAt} reason=${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      counts.recorded += 1;
      const lateMs = now.getTime() - Date.parse(lock.lockedAt);
      if (lateMs > LATE_AFTER_MS) {
        counts.late += 1;
        console.warn(` 🎮 [prediction-bond] [late] child=${db.childId} homework=${cycle.homeworkId} prediction=${lock.predictionId} lockedAt=${lock.lockedAt} minutesLate=${Math.round(lateMs / 60_000)}`);
      }
    }
    return counts;
  }).immediate();
  console.log(` 🎮 [prediction-bond] [locks] [ok] child=${db.childId} homework=${cycle.homeworkId} recorded=${result.recorded} already=${result.already} refused=${result.refused} late=${result.late}`);
  return result;
}

/** The live kiosk writes her chart; labs, demos and certification runs never do (same gate as the spelling intake). */
function chartWritesEnabled(): boolean {
  return Boolean(process.env.SUNNY_CHART_DIR?.trim()) && shouldPersistSessionData() && !process.env.SUNNY_CERTIFICATION_RUN_ID;
}
const lockIds = (cycle: Pick<LearningCycleRecordV2, "academicPredictions" | "schoolForecasts">) =>
  new Set([...(cycle.academicPredictions ?? []), ...(cycle.schoolForecasts ?? [])].map(prediction => prediction.predictionId));

/**
 * Called by the cycle repository right after it writes a cycle (2026-12-02): when that write locked a new prediction on
 * a spelling week, the week's locks go into her chart now, so the chart's own clock dates them. Never throws: the
 * week's record is already saved, and a chart refusal is logged with its reason.
 */
export function bondLocksAtLockTime(previous: Pick<LearningCycleRecordV2, "academicPredictions" | "schoolForecasts"> | null, next: LearningCycleRecordV2): void {
  if (next.domain !== "spelling") return;
  const before = previous ? lockIds(previous) : new Set<string>();
  const added = [...lockIds(next)].filter(id => !before.has(id));
  if (!added.length) return;
  if (!chartWritesEnabled()) { console.log(` 🎮 [prediction-bond] [at-lock] [skipped] child=${next.childId} homework=${next.homeworkId} new=${added.length} reason=chart_writes_disabled`); return; }
  let db: ChartDatabase | undefined;
  try {
    db = openChart(next.childId);
    const result = bondLockedPredictions(db, next);
    console.log(` 🎮 [prediction-bond] [at-lock] [ok] child=${next.childId} homework=${next.homeworkId} new=${added.length} recorded=${result.recorded} refused=${result.refused}`);
  } catch (error) {
    console.error(` 🎮 [prediction-bond] [at-lock] [refused] child=${next.childId} homework=${next.homeworkId} reason=${error instanceof Error ? error.message : String(error)}`);
  } finally {
    db?.close();
  }
}

/**
 * The graded test and its bond, in one transaction: the week's locks (if the test is not in yet), the test, then code's
 * scoring of every lock against it. Repeating the same upload changes nothing. Any refusal throws; nothing half-saves.
 */
export function recordGradedTestBond(db: ChartDatabase, input: { cycle: LearningCycleRecordV2; schoolTest: Payloads["school_test.recorded"]; occurredAt: string }): Payloads["prediction.scored"] {
  const assignmentId = input.cycle.homeworkId;
  if (input.schoolTest.assignmentId !== assignmentId) throw new Error("prediction_bond_assignment_mismatch");
  const scored = db.sql.transaction(() => {
    const testId = factId("school_test.recorded", input.schoolTest);
    if (!db.sql.prepare("SELECT 1 FROM events WHERE event_id=?").get(testId)) bondLockedPredictions(db, input.cycle);
    const school = recordSchoolTest(db, input.schoolTest, { actor: "parent", occurred_at: input.occurredAt });
    // A bond already in her chart stands as written, even if written before the chart-clock rule (2026-12-02).
    const stored = db.sql.prepare("SELECT * FROM events WHERE type='prediction.scored' AND json_extract(payload,'$.schoolTestEventId')=? LIMIT 1").get(school.event_id);
    if (stored) {
      console.log(` 🎮 [prediction-bond] [scored] [already] child=${db.childId} homework=${assignmentId} bond=${decodeRow(stored).event_id}`);
      return decodeRow(stored).payload as Payloads["prediction.scored"];
    }
    const payload = scoreLockedPredictions(exportEvents(db), assignmentId);
    if (!payload) throw new Error("prediction_bond_school_test_missing");
    const cites = [school.event_id, ...new Set(payload.rows.flatMap(row => row.predictions.map(prediction => prediction.predictionEventId)))];
    recordFact(db, "prediction.scored", payload, { actor: "system", occurred_at: input.occurredAt, cites });
    return payload;
  }).immediate();
  const s = scored.summary;
  const left = scored.excluded ?? [];
  console.log(` 🎮 [prediction-bond] [scored] [ok] child=${db.childId} homework=${assignmentId} right=${s.right}/${s.words} predicted=${s.predictedRight ? `${s.predictedRight.min}-${s.predictedRight.max}` : "none"} inRange=${s.inRange} excluded=${left.length} lockedOnOrAfterTestDay=${left.filter(row => row.reason === "locked_on_or_after_test_day").length} recordedAfterTest=${left.filter(row => row.reason === "recorded_after_test").length}`);
  return scored;
}

/**
 * At each session's end: this week's locked predictions copied into her chart, so they are on record long before the
 * graded test. Session end is never blocked; a refusal is logged as an error with its reason.
 */
export function bondWeekPredictionsAtSessionEnd(childId: string, homeworkId: string): void {
  if (!process.env.SUNNY_CHART_DIR?.trim()) { console.log(` 🎮 [prediction-bond] [locks] [skipped] child=${childId} reason=no_chart_dir`); return; }
  let db: ChartDatabase | undefined;
  try {
    const cycle = getLearningCycle(childId, homeworkId);
    if (!cycle || cycle.domain !== "spelling" || !((cycle.academicPredictions ?? []).length + (cycle.schoolForecasts ?? []).length)) return;
    db = openChart(childId);
    bondLockedPredictions(db, cycle);
  } catch (error) {
    console.error(` 🎮 [prediction-bond] [locks] [refused] child=${childId} homework=${homeworkId} reason=${error instanceof Error ? error.message : String(error)}`);
  } finally {
    db?.close();
  }
}
