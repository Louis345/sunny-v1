import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeActiveHomeworkLane } from "../engine/homeworkLanes";
import { createLearningCycle, lockDailyGoal, type LearningObservation } from "../engine/learningCycleRepository";
import type { DailyGoalOrder } from "../engine/dailyGoals";
import { getChildChart } from "../profiles/childChart";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { resolveChildContextDir } from "../utils/contextRoot";
import { barSections } from "../shared/subjectDoor";
import { openSurpriseRoom, subjectDoorsFromChart, surpriseRoomFromChart } from "./subjectDoors";

// REPS-01 (owner, 2026-12-12): ONE bar on the hallway, one section per subject with a locked test plan, sized by that
// plan's reps to pass and filled by her own right answers since the homework arrived. The big door opens only when the
// whole bar is full; the daily goal no longer opens it. Human-caught on the kiosk: the door opened from a small daily
// goal while the bars were far from full; spelling showed 0 after an evening of practice because only reps after the
// first plan counted; math kept an older, higher target. Logs said "[surprise] [opened] goals=math:5/2" and nothing
// about the bars, so they could not catch it; the lab only tested the door against daily goals.
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const CHILD = "lab-child";
const NOW = new Date("2030-04-05T22:00:00.000Z"); // 6 pm in New York
const right = (id: string, observedAt = NOW.toISOString()): LearningObservation => ({ observationId: id, sourceId: "activity:s1:n1", itemId: `item-${id}`, constructLinks: [],
  result: { correct: true, score: 1 }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt, confounds: [] });
const reps = (prefix: string, n: number, observedAt = NOW.toISOString()) => Array.from({ length: n }, (_, k) => right(`${prefix}${k}`, observedAt));
const withPlan = (repsToPass: number, goal = 2): DailyGoalOrder => ({ reps: goal, why: "w", plan: { testDate: "2030-04-09", repsToPass, testScore: { min: 0.6, max: 0.8 }, days: [] } });

function lab() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-one-bar-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW);
  seedSpellingLab(rootDir, ["night", "light"], "", CHILD);
  const subject = (domain: "spelling" | "math", homeworkId: string) => {
    createLearningCycle({ childId: CHILD, homeworkId, domain, assignment: { title: domain, contentFingerprint: `fp-${domain}`, capturedEvidenceIds: [], targets: [] },
      academicTheory: { theoryId: "t", revision: 1, hypothesis: "h", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, nodes: [] }, { rootDir });
    writeActiveHomeworkLane(CHILD, domain, { homeworkId, weekOf: "2030-04-01", testDate: "2030-04-09", wordList: [], nodes: [] } as never, { rootDir, select: domain === "spelling" });
  };
  const answers = (homeworkId: string, rows: LearningObservation[]) => {
    const file = path.join(resolveChildContextDir(CHILD, { rootDir }), "homework", "cycles", `${homeworkId}.json`);
    const saved = JSON.parse(fs.readFileSync(file, "utf8")); saved.observations = rows; fs.writeFileSync(file, JSON.stringify(saved));
  };
  const chart = () => getChildChart(CHILD, { rootDir });
  const door = (domain: string) => subjectDoorsFromChart(chart()).find(row => row.domain === domain)!;
  return { rootDir, subject, answers, chart, door };
}

describe("her bar counts every right-on-her-own rep since the homework arrived", () => {
  it("counts practice made before the first plan was locked", () => {
    const { rootDir, subject, answers, door } = lab();
    subject("spelling", "hw-spell");
    answers("hw-spell", reps("early", 3, "2030-04-05T20:00:00.000Z"));
    lockDailyGoal(CHILD, "hw-spell", withPlan(10), "teaching", { rootDir });
    expect(door("spelling").testPlan).toEqual({ testDate: "2030-04-09", repsToPass: 10, reps: 3 });
  });

  it("targets the latest plan's reps to pass, even when the new plan is lower", () => {
    const { rootDir, subject, answers, door } = lab();
    subject("math", "hw-math");
    lockDailyGoal(CHILD, "hw-math", withPlan(32), "math-intake", { rootDir });
    answers("hw-math", reps("m", 9));
    vi.setSystemTime(new Date("2030-04-06T15:00:00.000Z"));
    lockDailyGoal(CHILD, "hw-math", withPlan(14), "teaching", { rootDir });
    expect(door("math").testPlan).toEqual({ testDate: "2030-04-09", repsToPass: 14, reps: 9 });
  });
});

describe("one bar, one section per subject with a plan", () => {
  it("has a section only for subjects with a plan, sized by reps to pass", () => {
    const { rootDir, subject, door } = lab();
    subject("spelling", "hw-spell"); subject("math", "hw-math");
    lockDailyGoal(CHILD, "hw-math", withPlan(20), "math-intake", { rootDir });
    expect(barSections([door("spelling"), door("math")])).toEqual([{ domain: "math", reps: 0, need: 20, full: false }]);
    expect(barSections([door("spelling")])).toEqual([]);
  });
});

describe("the big door opens only when the whole bar is full", () => {
  it("stays shut when today's daily goal is met but the bar is not full", () => {
    const { rootDir, subject, answers, chart } = lab();
    subject("math", "hw-math");
    lockDailyGoal(CHILD, "hw-math", withPlan(14, 2), "math-intake", { rootDir });
    answers("hw-math", reps("m", 5));
    const log = vi.spyOn(console, "log");
    expect(surpriseRoomFromChart(chart())).toMatchObject({ ready: false });
    expect(openSurpriseRoom(CHILD, { rootDir })).toEqual({ ok: false, reason: "bar_not_full" });
    expect(log.mock.calls.flat().join("\n")).toMatch(/ 🎮 \[subject-door\] \[door\] \[shut\] child=lab-child day=2030-04-05 reason=bar_not_full sections=math:5\/14/);
  });

  it("stays shut with no bar when no subject has a plan, and says why", () => {
    const { rootDir, subject, answers } = lab();
    subject("spelling", "hw-spell");
    lockDailyGoal(CHILD, "hw-spell", { reps: 1, why: "w" }, "teaching", { rootDir });
    answers("hw-spell", reps("s", 4));
    const log = vi.spyOn(console, "log");
    expect(openSurpriseRoom(CHILD, { rootDir })).toEqual({ ok: false, reason: "no_bar" });
    expect(log.mock.calls.flat().join("\n")).toMatch(/ 🎮 \[subject-door\] \[door\] \[shut\] child=lab-child day=2030-04-05 reason=no_bar sections=none/);
  });

  it("stays shut while one section is full and another is not", () => {
    const { rootDir, subject, answers, chart } = lab();
    subject("spelling", "hw-spell"); subject("math", "hw-math");
    lockDailyGoal(CHILD, "hw-spell", withPlan(3), "teaching", { rootDir });
    lockDailyGoal(CHILD, "hw-math", withPlan(4), "math-intake", { rootDir });
    answers("hw-spell", reps("s", 3)); answers("hw-math", reps("m", 1));
    expect(surpriseRoomFromChart(chart()).ready).toBe(false);
  });

  it("opens once when every section is full, with the existing chest, and logs reason=bar_full", () => {
    const { rootDir, subject, answers, chart } = lab();
    subject("spelling", "hw-spell"); subject("math", "hw-math");
    lockDailyGoal(CHILD, "hw-spell", withPlan(3, 9), "teaching", { rootDir });
    lockDailyGoal(CHILD, "hw-math", withPlan(4, 9), "math-intake", { rootDir });
    answers("hw-spell", reps("s", 3)); answers("hw-math", reps("m", 6));
    const log = vi.spyOn(console, "log");
    const coinsBefore = chart().companionCare.plan.economy.coins;
    expect(surpriseRoomFromChart(chart())).toMatchObject({ ready: true, opened: false });
    const first = openSurpriseRoom(CHILD, { rootDir, roll: () => 0.5 });
    expect(first).toMatchObject({ ok: true, granted: true, chest: { nodeId: "surprise-room" } });
    expect(chart().companionCare.plan.economy.coins).toBe(coinsBefore + (first as { chest: { coins: number } }).chest.coins);
    expect(log.mock.calls.flat().join("\n")).toMatch(/ 🎮 \[subject-door\] \[door\] \[opened\] child=lab-child day=2030-04-05 reason=bar_full sections=spelling:3\/3,math:6\/4/);
    expect(openSurpriseRoom(CHILD, { rootDir })).toMatchObject({ ok: true, granted: false });
    expect(surpriseRoomFromChart(chart())).toMatchObject({ ready: true, opened: true });
  });
});
