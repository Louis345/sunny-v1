import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordAssignment } from "../chart/spelling/record";
import { bondLockedPredictions } from "./predictionBond";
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
