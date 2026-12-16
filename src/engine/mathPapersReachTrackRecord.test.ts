import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import * as recorder from "../scripts/recordGradedTest";
import { forecastTrackRecordRows } from "./forecastTrackRecord";
import { createLearningCycle, getLearningCycle } from "./learningCycleRepository";
import { evaluateSchoolTestForecasts } from "./longitudinalLearning";
import { BASELINE_FORECASTER, schoolForecastPredictions } from "./schoolForecast";
import { buildValueReport } from "./valueReport";

// TRACK-02 (owner 2026-12-15): graded math papers never reached the Planner's forecast track record, so it could not
// see that its math forecasts ran low. Records held graded math papers and many whole-test forecasts locked before
// them, and not one forecast was scored.
// Why a human caught it: the owner asked whether Sunny's guesses were getting closer to reality, and two reviewers
// counted the forecasts and found zero evaluations while the value report showed a forecast beside every paper.
// Why the logs did not: the scorer logs only the forecasts it scores; a lock dropped by the UTC clock logged nothing,
// and a paper recorded before linked filing logged "[graded-test] [recorded]" as a success with no cycle line at all.
// Why the lab missed it: scorer tests locked forecasts at UTC times days before the test, never on the family's
// evening before it, and recorder tests always filed a fresh paper; none started from a paper already in the chart.
// One rule now decides which forecasts a paper judges, everywhere: locked on a family day before the test's family day.
// All values below are invented.
const roots: string[] = [];
beforeEach(() => { vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York"); });
afterEach(() => {
  for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs(); vi.restoreAllMocks();
});

const CHILD = "lab-child";
const TEST_DATE = "2026-02-12";
const EVENING_BEFORE = "2026-02-12T01:30:00.000Z"; // 20:30 in New York on 2026-02-11: the family's evening before
const TEST_DAY = "2026-02-12T15:00:00.000Z"; // 10:00 in New York on the test day
const TEST_DAY_LATE = "2026-02-13T02:00:00.000Z"; // 21:00 in New York, still the family's test day

function setup(name: string) {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `sunny-track02-${name}-`)); roots.push(root);
  const homeworkId = `hw-math-${name}`;
  createLearningCycle(mathCycle(homeworkId), { rootDir: root });
  // Test-only seeding: the Planner's locks (and code's baseline beside each), as the cycle repository writes them.
  const file = path.join(root, "src", "context", CHILD, "homework", "cycles", `${homeworkId}.json`);
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  saved.schoolForecasts = [
    ...schoolForecastPredictions(saved, { forecaster: "lab-model", score: { min: 0.6, max: 0.7, why: "invented" } }, EVENING_BEFORE),
    ...schoolForecastPredictions(saved, { forecaster: "lab-model", score: { min: 0.95, max: 1, why: "invented" } }, TEST_DAY),
  ];
  fs.writeFileSync(file, JSON.stringify(saved));
  const original = path.join(root, "paper.pdf"); fs.writeFileSync(original, `%PDF invented paper ${name}`);
  const opts = { chartDir: path.join(root, "charts"), archiveDir: path.join(root, "documents"), rootDir: root, now: new Date("2026-02-14T15:00:00.000Z") };
  const transcription = (linked: boolean) => ({
    document: { documentId: `doc-${name}`, kind: "graded_test", subject: "math", documentDate: TEST_DATE, author: "teacher", pages: 1 },
    test: { testId: `test-${name}`, assignmentId: homeworkId, ...(linked ? { homeworkIds: [homeworkId] } : {}), subject: "math", title: "Invented quiz",
      testDate: TEST_DATE, score: { points: 9, max: 10, markedBy: "teacher" }, accommodations: [],
      items: [{ n: "1", skill: "add", prompt: "2 + 3", points: 1, response: "5", key: "5", teacherMark: "right", help: [], ownWork: true }] },
  });
  const record = (linked: boolean) => recorder.recordGradedTest({ childId: CHILD, transcription: transcription(linked) as never, originalFile: original }, opts);
  const cycle = () => getLearningCycle(CHILD, homeworkId, { rootDir: root })!;
  const events = () => { const db = openChart(CHILD, { chartDir: opts.chartDir, readonly: true }); try { return exportEvents(db); } finally { db.sql.close(); } };
  const rows = () => forecastTrackRecordRows({ subject: "math", cycles: [cycle()], events: events() }).filter(row => row.kind === "school_test_forecast");
  const scoredIds = () => cycle().predictionEvaluations.map(row => row.predictionId);
  const lockId = (at: string, model: string) => cycle().schoolForecasts!.find(row => row.lockedAt === at && row.modelId === model)!.predictionId;
  return { root, homeworkId, opts, record, cycle, events, rows, scoredIds, lockId };
}

describe("TRACK-02: graded math papers reach the forecast track record", () => {
  it("a forecast locked on the family's evening before the test is scored; one locked on the family's test day is not", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const lock = (lockedAt: string) => ({ predictionId: `lock:${lockedAt}`, theoryId: "t", constructId: "hw:school-test-score", modelId: "lab-model",
      context: "", horizon: "", eligibility: { sources: ["graded_work"], maxDelayDays: 60 }, expectedMetric: { key: "school_test_percent", min: 0.6, max: 0.7 },
      predictedErrorPatterns: [], confidence: 0.65, evidenceIds: [], intervention: "school test forecast", evidenceLimit: "calibrated_mastery", createdAt: lockedAt, lockedAt }) as never;
    const rows = evaluateSchoolTestForecasts({ childId: CHILD, homeworkId: "hw", forecasts: [lock(EVENING_BEFORE), lock(TEST_DAY), lock(TEST_DAY_LATE)],
      score: 0.9, testAt: `${TEST_DATE}T12:00:00.000Z`, sourceId: "graded-test:x", observationIds: ["o1"], evaluatedAt: "2026-02-14T15:00:00.000Z" });
    expect(rows.map(row => row.predictionId)).toEqual([`lock:${EVENING_BEFORE}`]);
  });

  it("a graded math paper filed through the existing path appears scored in the Planner's track record", () => {
    const lab = setup("filed");
    lab.record(true);
    expect(lab.scoredIds().sort()).toEqual([lab.lockId(EVENING_BEFORE, "lab-model"), lab.lockId(EVENING_BEFORE, BASELINE_FORECASTER)].sort());
    expect(lab.scoredIds()).not.toContain(lab.lockId(TEST_DAY, "lab-model"));
    expect(lab.rows()).toEqual([expect.objectContaining({ homeworkId: lab.homeworkId, testDate: TEST_DATE, forecast: { min: 0.6, max: 0.7 }, score: 0.9, locks: 1, baseline: 0.5 })]);
  });

  it("a paper recorded before linked filing is refiled from her chart once: dry run by default, never counted twice", () => {
    const lab = setup("refile");
    lab.record(false); // the historical shape: in her chart, never filed into the week's cycle
    expect(lab.rows()).toEqual([]);
    const refile = (recorder as Record<string, unknown>).refileGradedTests as (childId: string, opts: object) => Array<{ testId: string; homeworkId: string; status: string }>;
    expect(typeof refile).toBe("function");
    expect(refile(CHILD, lab.opts)).toEqual([{ testId: "test-refile", homeworkId: lab.homeworkId, status: "would_file" }]);
    expect(lab.cycle().evidenceSources.filter(source => source.type === "graded_work")).toHaveLength(0);
    expect(refile(CHILD, { ...lab.opts, apply: true })).toEqual([{ testId: "test-refile", homeworkId: lab.homeworkId, status: "filed" }]);
    expect(lab.rows()).toHaveLength(1);
    expect(lab.scoredIds()).toHaveLength(2);
    expect(refile(CHILD, { ...lab.opts, apply: true })).toEqual([{ testId: "test-refile", homeworkId: lab.homeworkId, status: "already_filed" }]);
    lab.record(true); // a later normal recording of the same paper
    expect(lab.cycle().evidenceSources.filter(source => source.type === "graded_work")).toHaveLength(1);
    expect(lab.scoredIds()).toHaveLength(2);
    expect(lab.rows()).toHaveLength(1);
  });

  it("the value report and the track record count the same forecasts", () => {
    const lab = setup("agree");
    lab.record(true);
    const [row] = lab.rows();
    const report = buildValueReport({ childId: CHILD, cycles: [lab.cycle()], events: lab.events() });
    expect(report.assignments[0].forecast).toMatchObject({ planner: Math.round((row.forecast.min + row.forecast.max) / 2 * 1000) / 1000, arithmetic: row.baseline, paper: row.score });
  });
});

function mathCycle(homeworkId: string) {
  return {
    childId: CHILD, homeworkId, domain: "math",
    assignment: { title: "Invented addition", contentFingerprint: `fingerprint:${homeworkId}`, capturedEvidenceIds: [`assignment:${homeworkId}`], targets: ["math.addition"] },
    academicTheory: { theoryId: `${homeworkId}:theory`, revision: 1, hypothesis: "h", supportCriteria: ["s"], reviseCriteria: ["r"], falsifyCriteria: ["f"] },
    engagementTheory: null,
    nodes: [{
      nodeId: `${homeworkId}:practice`, role: "baseline" as const, title: "Lab", state: "ready" as const,
      academicTarget: { domain: "math", skill: "addition", targets: ["2 + 3"] }, algorithmOwner: "ai_tutor",
      theoryId: `${homeworkId}:theory`, experimentId: `${homeworkId}:experiment`, mechanic: "m", theme: "t",
      openingScreen: { title: "Lab", purpose: "p" }, generationPrompt: null,
      prediction: { claim: "c", createdAt: "2026-02-01T12:00:00.000Z", evidenceLimit: "practice_only" as const },
      artifactBinding: null, artwork: { status: "placeholder" as const, localPath: null, prompt: null }, sfxContract: [],
      companionContract: { events: [] }, evidenceContract: { academic: true, engagement: true, companionObservations: true }, evidenceIds: [],
    }],
    academicPredictions: [],
  };
}
