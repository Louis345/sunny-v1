import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { canonicalJson } from "../chart/eventId";
import { factId } from "../chart/spelling/schemas";
import { recordAssignment, recordFact } from "../chart/spelling/record";
import { bondLockedPredictions, recordGradedTestBond } from "./predictionBond";
import { predictionHistoryLines, scoreLockedPredictions } from "../chart/spelling/predictionBond";
import { getLearningCycle, lockBaselineSchoolForecast, type LearningCycleRecordV2 } from "./learningCycleRepository";
import { buildSpellingRecallItems, createSpellingDiscoveryCycle } from "./learningCycleIngest";
import { linearJourneyFixture } from "../scripts/fixtures/authoredJourney";

// 2026-12-02 audit of a real kiosk chart: forecasts were locked in the week's JSON cycle and copied into the chart only
// at session end, so 120 of one child's 168 locks reached the chart more than an hour after they were made, and one
// week's locks arrived 18 days late, minutes before the graded test went in. A lock the chart cannot date is a lock
// nobody can prove came before the test. Why the human caught it: he asked whether Friday's predictions were provably
// early. Why logs missed it: the bond logged "recorded=N" with no lateness. Why the lab missed it: every bond test
// wrote locks and checked counts, never recorded_at against lockedAt. Synthetic child only.
const CHILD = "lab-clock";
const HW = "lab-words";
let root: string;
const logs: string[] = [];
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "chart-clock-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "chart"));
  vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
  logs.length = 0;
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

function week(testDate: string | null = null) {
  const items = buildSpellingRecallItems({ homeworkId: HW, words: ["night", "light"], evidenceIds: ["source"], measurementRole: "fresh_checkpoint" });
  createSpellingDiscoveryCycle({ childId: CHILD, homeworkId: HW, title: "Words", contentFingerprint: "f", items, boardDefinition: linearJourneyFixture([`${HW}:discovery`]) }, { rootDir: root });
  const db = openChart(CHILD);
  try { recordAssignment(db, { assignmentId: HW, words: ["night", "light"], testDate, sourcePhotoHash: "a".repeat(64) }); } finally { db.close(); }
}
function chartLocks() {
  const db = openChart(CHILD);
  try { return exportEvents(db).filter(e => e.type === "prediction.locked"); } finally { db.close(); }
}

describe("a lock is written to the chart when it is made", () => {
  it("puts each school forecast in the chart in the same step that locks it, so recorded_at matches lockedAt", () => {
    week();
    lockBaselineSchoolForecast(CHILD, HW, { rootDir: root });
    const locked = getLearningCycle(CHILD, HW, { rootDir: root })!.schoolForecasts!;
    const rows = chartLocks();
    expect(rows).toHaveLength(locked.length);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(Math.abs(Date.parse(row.recorded_at) - Date.parse(String(row.payload.lockedAt)))).toBeLessThan(60_000);
    expect(logs.some(line => line.includes("[prediction-bond] [late]"))).toBe(false);
    expect(logs.some(line => line.includes("[prediction-bond] [at-lock] [ok]"))).toBe(true);
  });

  it("never holds back the week when the chart refuses: the cycle keeps its lock and the refusal is logged", () => {
    const items = buildSpellingRecallItems({ homeworkId: HW, words: ["night", "light"], evidenceIds: ["source"], measurementRole: "fresh_checkpoint" });
    createSpellingDiscoveryCycle({ childId: CHILD, homeworkId: HW, title: "Words", contentFingerprint: "f", items, boardDefinition: linearJourneyFixture([`${HW}:discovery`]) }, { rootDir: root });
    // No assignment.ingested in the chart: every lock is refused there.
    lockBaselineSchoolForecast(CHILD, HW, { rootDir: root });
    expect(getLearningCycle(CHILD, HW, { rootDir: root })!.schoolForecasts!.length).toBeGreaterThan(0);
    expect(logs.some(line => line.includes("[prediction-bond] [lock] [refused]") && line.includes("assignment_missing"))).toBe(true);
  });

  it("the session-end catch-up still writes a missed lock, and says how many minutes late it was", () => {
    week();
    const cycle = getLearningCycle(CHILD, HW, { rootDir: root })!;
    const lockedAt = new Date(Date.now() - 90 * 60_000).toISOString();
    const missed = { ...cycle, schoolForecasts: [{ predictionId: `${HW}:missed`, theoryId: "t", constructId: Object.values(cycle.nodes[0].evidenceContract.spellingItems!)[0].constructId,
      modelId: "code-baseline", context: "", horizon: "", eligibility: { sources: ["graded_work"], maxDelayDays: 60 }, expectedMetric: { key: "school_test_correct", min: 0.5, max: 0.5 },
      predictedErrorPatterns: [], confidence: 0.5, evidenceIds: [], intervention: "school test forecast", evidenceLimit: "calibrated_mastery", createdAt: lockedAt, lockedAt }] } as unknown as LearningCycleRecordV2;
    const db = openChart(CHILD);
    try { expect(bondLockedPredictions(db, missed)).toMatchObject({ recorded: 1, late: 1 }); } finally { db.close(); }
    const late = logs.find(line => line.includes("[prediction-bond] [late]"));
    expect(late).toMatch(/minutesLate=9\d/);
  });
});

// 2026-12-02 audit: one spelling week got 20 school forecasts locked on 12/2, after its recorded test date (11/30).
// The chart only refused locks once the graded paper itself was entered, so a "prediction" made after the test
// was taken, but before the paper came home, was accepted as a prediction.
describe("the chart refuses a lock made on or after the test day", () => {
  const lock = (predictionId: string, lockedAt: string) => ({ assignmentId: HW, predictionId, word: "night", metric: "school_test_correct",
    expected: { min: 0.5, max: 0.5 }, confidence: 0.5, predictedErrors: [], rationale: null, horizon: null, modelId: "code-baseline", lockedAt });
  function chartWith(testDate: string | null, schedule?: string | null) {
    const db = openChart(CHILD);
    recordAssignment(db, { assignmentId: HW, words: ["night", "light"], testDate, sourcePhotoHash: "a".repeat(64) });
    if (schedule !== undefined) recordFact(db, "test_schedule.set", { changeId: "parent-1", kind: "assignment", assignmentId: HW, testDate: schedule }, { actor: "parent" });
    return db;
  }

  it("refuses a lock on the test day in the family's time zone and accepts one the evening before", () => {
    const db = chartWith(null, "2026-12-04");
    try {
      // 23:30 New York on 12/3 is 04:30 UTC on 12/4: still the evening before.
      expect(recordFact(db, "prediction.locked", lock("evening-before", "2026-12-04T04:30:00.000Z"), { actor: "planner" }).type).toBe("prediction.locked");
      expect(() => recordFact(db, "prediction.locked", lock("test-morning", "2026-12-04T05:30:00.000Z"), { actor: "planner" })).toThrow(/chart_prediction_after_test_day/);
      expect(() => recordFact(db, "prediction.locked", lock("days-after", "2026-12-06T15:00:00.000Z"), { actor: "planner" })).toThrow(/testDate=2026-12-04/);
      expect(logs.some(line => line.includes("[chart] [append] [rejected]") && line.includes("chart_prediction_after_test_day"))).toBe(true);
    } finally { db.close(); }
  });

  it("uses the printed date when no parent schedule exists, and accepts any lock when no date is known", () => {
    const printed = chartWith("2026-11-30");
    try { expect(() => recordFact(printed, "prediction.locked", lock("late", "2026-12-02T15:00:00.000Z"), { actor: "planner" })).toThrow(/chart_prediction_after_test_day/); }
    finally { printed.close(); }
    fs.rmSync(path.join(root, "chart"), { recursive: true, force: true });
    const cleared = chartWith("2026-11-30", null);
    try { expect(recordFact(cleared, "prediction.locked", lock("no-date", "2026-12-02T15:00:00.000Z"), { actor: "planner" }).type).toBe("prediction.locked"); }
    finally { cleared.close(); }
  });

  it("the catch-up bond refuses the late locks one by one and keeps the early ones", () => {
    week("2026-11-30");
    const cycle = getLearningCycle(CHILD, HW, { rootDir: root })!;
    const constructId = Object.values(cycle.nodes[0].evidenceContract.spellingItems!)[0].constructId;
    const forecast = (id: string, lockedAt: string) => ({ predictionId: id, theoryId: "t", constructId, modelId: "code-baseline", context: "", horizon: "",
      eligibility: { sources: ["graded_work"], maxDelayDays: 60 }, expectedMetric: { key: "school_test_correct", min: 0.5, max: 0.5 }, predictedErrorPatterns: [],
      confidence: 0.5, evidenceIds: [], intervention: "school test forecast", evidenceLimit: "calibrated_mastery", createdAt: lockedAt, lockedAt });
    const both = { ...cycle, schoolForecasts: [forecast("early", "2026-11-28T15:00:00.000Z"), forecast("after-test", "2026-12-02T15:00:00.000Z")] } as unknown as LearningCycleRecordV2;
    const db = openChart(CHILD);
    try { expect(bondLockedPredictions(db, both)).toMatchObject({ recorded: 1, refused: 1 }); } finally { db.close(); }
    expect(chartLocks().map(row => row.payload.predictionId)).toEqual(["early"]);
  });
});

// Scoring counted every lock with a smaller sequence than the school test. A lock made after the test day (written
// before the chart refused those) or a lock whose recorded_at is after the test's would have been scored as a
// prediction. Now it is left out, and the bond says how many and why.
describe("scoring counts only locks provably made before the test", () => {
  const lock = (predictionId: string, word: string, lockedAt: string) => ({ assignmentId: HW, predictionId, word, metric: "school_test_correct",
    expected: { min: 0.5, max: 0.5 }, confidence: 0.5, predictedErrors: [], rationale: null, horizon: null, modelId: "claude-lab", lockedAt });
  const school = { assignmentId: HW, testDate: "2026-11-30", photoHash: "b".repeat(64), sourceKind: "parent_transcription" as const,
    results: [{ word: "night", correct: true, writtenResponse: "night" }, { word: "light", correct: false, writtenResponse: "lite" }] };

  it("leaves out a lock made on the test day, records why in prediction.scored, and logs the count", () => {
    week();
    const cycle = getLearningCycle(CHILD, HW, { rootDir: root })!;
    const db = openChart(CHILD);
    try {
      recordFact(db, "prediction.locked", lock("early-night", "night", "2026-11-28T15:00:00.000Z"), { actor: "planner" });
      recordFact(db, "prediction.locked", lock("early-light", "light", "2026-11-28T15:00:00.000Z"), { actor: "planner" });
      // Locked with no test date known; the parent's date arrives afterwards.
      recordFact(db, "prediction.locked", lock("after-night", "night", "2026-12-02T15:00:00.000Z"), { actor: "planner" });
      recordFact(db, "test_schedule.set", { changeId: "parent-1", kind: "assignment", assignmentId: HW, testDate: "2026-11-30" }, { actor: "parent" });
      const scored = recordGradedTestBond(db, { cycle, schoolTest: school, occurredAt: "2026-11-30T12:00:00.000Z" });
      expect(scored.rows.find(row => row.word === "night")!.predictions.map(p => p.predictionId)).toEqual(["early-night"]);
      expect(scored.excluded).toEqual([expect.objectContaining({ predictionId: "after-night", word: "night", lockedAt: "2026-12-02T15:00:00.000Z", reason: "locked_on_or_after_test_day" })]);
      const stored = exportEvents(db).find(e => e.type === "prediction.scored")!;
      expect(stored.payload.excluded).toHaveLength(1);
      expect(logs.some(line => line.includes("[prediction-bond] [scored] [ok]") && line.includes("excluded=1") && line.includes("lockedOnOrAfterTestDay=1"))).toBe(true);
      expect(predictionHistoryLines(exportEvents(db)).join("\n")).toContain("1 lock not counted: 1 locked on or after the test day, 0 recorded after the test");
    } finally { db.close(); }
  });

  it("leaves out a lock whose recorded_at is after the test was recorded", () => {
    week();
    const db = openChart(CHILD);
    try {
      recordFact(db, "prediction.locked", lock("early-night", "night", "2026-11-28T15:00:00.000Z"), { actor: "planner" });
      recordFact(db, "school_test.recorded", school, { actor: "parent", occurred_at: "2026-11-30T12:00:00.000Z" });
      const events = exportEvents(db);
      const test = events.find(e => e.type === "school_test.recorded")!;
      const skewed = events.map(e => e.type === "prediction.locked" ? { ...e, recorded_at: new Date(Date.parse(test.recorded_at) + 1000).toISOString() } : e);
      const scored = scoreLockedPredictions(skewed, HW)!;
      expect(scored.rows.every(row => row.predictions.length === 0)).toBe(true);
      expect(scored.excluded).toEqual([expect.objectContaining({ predictionId: "early-night", reason: "recorded_after_test" })]);
    } finally { db.close(); }
  });

  it("re-uploading a test bonded before this rule keeps the stored bond instead of failing on the new arithmetic", () => {
    week();
    const cycle = getLearningCycle(CHILD, HW, { rootDir: root })!;
    const db = openChart(CHILD);
    try {
      recordFact(db, "prediction.locked", lock("early-night", "night", "2026-11-28T15:00:00.000Z"), { actor: "planner" });
      recordFact(db, "prediction.locked", lock("after-night", "night", "2026-12-02T15:00:00.000Z"), { actor: "planner" });
      recordFact(db, "test_schedule.set", { changeId: "parent-1", kind: "assignment", assignmentId: HW, testDate: "2026-11-30" }, { actor: "parent" });
      const test = recordFact(db, "school_test.recorded", school, { actor: "parent", occurred_at: "2026-11-30T12:00:00.000Z" });
      // A bond written by the old code: no excluded field. Inserted raw, as it sits in a real chart today.
      const { excluded: _excluded, ...old } = scoreLockedPredictions(exportEvents(db), HW)!;
      db.sql.prepare("INSERT INTO events (event_id,child_id,type,occurred_at,recorded_at,actor,cites,payload) VALUES (?,?,?,?,?,?,?,?)")
        .run(factId("prediction.scored", old), CHILD, "prediction.scored", "2026-11-30T12:00:00.000Z", new Date().toISOString(), "system", JSON.stringify([test.event_id]), canonicalJson(old));
      expect(recordGradedTestBond(db, { cycle, schoolTest: school, occurredAt: "2026-11-30T12:00:00.000Z" })).toEqual(old);
      expect(logs.some(line => line.includes("[prediction-bond] [scored] [already]"))).toBe(true);
    } finally { db.close(); }
  });

  it("a week where every lock counts writes the same prediction.scored as before (no excluded field)", () => {
    week();
    const db = openChart(CHILD);
    try {
      recordFact(db, "prediction.locked", lock("early-night", "night", "2026-11-28T15:00:00.000Z"), { actor: "planner" });
      recordFact(db, "school_test.recorded", school, { actor: "parent", occurred_at: "2026-11-30T12:00:00.000Z" });
      expect("excluded" in scoreLockedPredictions(exportEvents(db), HW)!).toBe(false);
    } finally { db.close(); }
  });
});
