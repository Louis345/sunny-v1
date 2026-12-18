import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyGoalTool, testPlanTool, type DailyGoalOrder } from "./dailyGoals";
import { writeActiveHomeworkLane } from "./homeworkLanes";
import { createLearningCycle, getLearningCycle, lockDailyGoal, type LearningObservation } from "./learningCycleRepository";
import { testPlanReport } from "./testPlan";
import { getChildChart } from "../profiles/childChart";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { subjectDoorsFromChart } from "../server/subjectDoors";
import { resolveChildContextDir } from "../utils/contextRoot";

// Plan to the test (ticket docs/tickets/2030-04-05-plan-to-the-test.md). A tutor with a test in two days plans the two
// days: the Planner's goal tool takes a plan (reps she needs to pass, the score it expects, each day's reps), every
// planned day gets its own arch so nothing lapses overnight, her door shows the path, and the plan is scored afterwards
// from her record. Human-caught 2030-04-05: a goal set after an evening session lapsed at midnight and the next morning
// had no arch; logs showed only "[goal] [set]" with no plan; the lab only ever set same-day goals.
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
const roots: string[] = [];
const CHILD = "lab-child";
const FRIDAY_EVENING = new Date("2030-04-05T23:30:00.000Z"); // 6:30 pm in New York
const right = (id: string, observedAt: string, extra: Partial<LearningObservation> = {}): LearningObservation => ({ observationId: id, sourceId: "activity:s1:n1", itemId: `item-${id}`,
  constructLinks: [], result: { correct: true, score: 1 }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt, confounds: [], ...extra });

const plan: NonNullable<DailyGoalOrder["plan"]> = { testDate: "2030-04-08", repsToPass: 30, testScore: { min: 0.55, max: 0.8 },
  days: [{ day: "2030-04-06", reps: 10, focus: "How many groups: circle, then count." }, { day: "2030-04-07", reps: 12, focus: "Fact families from arrays." }] };
const order: DailyGoalOrder = { reps: 4, why: "The rules game tonight gives her four fresh chances.", plan };

function lab() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-test-plan-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(FRIDAY_EVENING);
  seedSpellingLab(rootDir, ["night"], "", CHILD);
  createLearningCycle({ childId: CHILD, homeworkId: "hw-math", domain: "math", assignment: { title: "math", contentFingerprint: "fp-math", capturedEvidenceIds: [], targets: [] },
    academicTheory: { theoryId: "t", revision: 1, hypothesis: "h", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, nodes: [] }, { rootDir });
  writeActiveHomeworkLane(CHILD, "math", { homeworkId: "hw-math", weekOf: "2030-04-05", testDate: "2030-04-08", wordList: [], nodes: [] } as never, { rootDir, select: true });
  const answers = (rows: LearningObservation[]) => {
    const file = path.join(resolveChildContextDir(CHILD, { rootDir }), "homework", "cycles", "hw-math.json");
    const saved = JSON.parse(fs.readFileSync(file, "utf8")); saved.observations = rows; fs.writeFileSync(file, JSON.stringify(saved));
  };
  const mathDoor = () => subjectDoorsFromChart(getChildChart(CHILD, { rootDir })).find(door => door.domain === "math")!;
  return { rootDir, answers, mathDoor };
}

describe("the Planner gives its plan to the test with today's goal", () => {
  it("takes the plan in its own tool after today's goal, all fields required, and a goal alone still works", () => {
    const goal = dailyGoalTool<{ dailyGoal?: DailyGoalOrder }>(), planTool = testPlanTool<{ dailyGoal?: DailyGoalOrder }>();
    expect(planTool.name).toBe("set_test_plan");
    expect(planTool.description).toMatch(/school test/i);
    expect(Object.keys((planTool.schema as any).shape)).toEqual(["test_date", "reps_to_pass", "test_score", "days"]);
    const input = { test_date: plan.testDate, reps_to_pass: plan.repsToPass, test_score: plan.testScore, days: plan.days };
    const state: { dailyGoal?: DailyGoalOrder } = {};
    expect(planTool.run(state, planTool.schema.parse(input))).toMatchObject({ ok: false });
    goal.run(state, goal.schema.parse({ reps: order.reps, why: order.why }));
    expect(planTool.run(state, planTool.schema.parse(input))).toMatchObject({ ok: true });
    expect(state.dailyGoal).toEqual(order);
    // A later set_daily_goal keeps the plan.
    goal.run(state, goal.schema.parse({ reps: 5, why: "One more." }));
    expect(state.dailyGoal).toEqual({ reps: 5, why: "One more.", plan });
    expect(planTool.schema.safeParse({ ...input, reps_to_pass: 0 }).success).toBe(false);
    expect(planTool.schema.safeParse({ ...input, test_score: { min: 0.9, max: 1.4 } }).success).toBe(false);
    expect(planTool.run(state, planTool.schema.parse({ ...input, test_score: { min: 0.8, max: 0.5 } }))).toMatchObject({ ok: false });
  });
});

describe("a plan gives every day until the test its own arch", () => {
  it("locks the plan, sets tonight's goal and one goal per planned day, and logs it", () => {
    const { rootDir, mathDoor } = lab();
    const log = vi.spyOn(console, "log");
    lockDailyGoal(CHILD, "hw-math", order, "math-intake", { rootDir });
    const cycle = getLearningCycle(CHILD, "hw-math", { rootDir })!;
    expect(cycle.dailyGoals?.map(goal => [goal.day, goal.reps])).toEqual([["2030-04-05", 4], ["2030-04-06", 10], ["2030-04-07", 12]]);
    expect(cycle.testPlans).toEqual([expect.objectContaining({ testDate: "2030-04-08", repsToPass: 30, testScore: { min: 0.55, max: 0.8 }, stage: "math-intake",
      lockedAt: FRIDAY_EVENING.toISOString(), why: order.why })]);
    expect(log.mock.calls.flat().join("\n")).toMatch(/ 🎮 \[test-plan\] \[locked\] child=lab-child homework=hw-math testDate=2030-04-08 repsToPass=30 score=0.55-0.8 days=2/);
    // Saturday morning: the arch is the plan's Saturday goal, not nothing.
    vi.setSystemTime(new Date("2030-04-06T14:00:00.000Z"));
    expect(mathDoor().goal).toEqual({ reps: 10, why: "How many groups: circle, then count." });
  });

  it("shows on her door how many of her own reps the plan says she needs, counting every rep since the homework arrived (REPS-01)", () => {
    const { rootDir, answers, mathDoor } = lab();
    lockDailyGoal(CHILD, "hw-math", order, "math-intake", { rootDir });
    answers([right("before", "2030-04-05T22:00:00.000Z"), right("fri", "2030-04-05T23:45:00.000Z"), right("sat-1", "2030-04-06T14:10:00.000Z"),
      right("sat-helped", "2030-04-06T14:11:00.000Z", { assistance: { status: "assisted", scaffolds: ["companion_help"] } })]);
    vi.setSystemTime(new Date("2030-04-06T15:00:00.000Z"));
    expect(mathDoor().testPlan).toEqual({ testDate: "2030-04-08", repsToPass: 30, reps: 3 });
  });

  it("drops a plan that does not fit the calendar, keeps tonight's goal, and says so", () => {
    const { rootDir } = lab();
    const log = vi.spyOn(console, "log");
    lockDailyGoal(CHILD, "hw-math", { ...order, plan: { ...plan, days: [{ day: "2030-04-09", reps: 5, focus: "after the test" }] } }, "math-intake", { rootDir });
    const cycle = getLearningCycle(CHILD, "hw-math", { rootDir })!;
    expect(cycle.dailyGoals?.map(goal => goal.day)).toEqual(["2030-04-05"]);
    expect(cycle.testPlans ?? []).toEqual([]);
    expect(log.mock.calls.flat().join("\n")).toMatch(/ 🎮 \[test-plan\] \[dropped\] child=lab-child homework=hw-math reason=day_not_before_test:2030-04-09/);
  });
});

describe("a plan is scored from her record after the graded test", () => {
  it("reports reps reached against reps to pass, and the score against its range and code's baseline", () => {
    const cycle = { testPlans: [{ planId: "p1", stage: "next-board", lockedAt: FRIDAY_EVENING.toISOString(), why: "w", ...plan }],
      observations: [right("a", "2030-04-06T14:00:00.000Z"), right("b", "2030-04-07T14:00:00.000Z"), right("late", "2030-04-08T20:00:00.000Z")],
      schoolForecasts: [{ modelId: "code-baseline-v1", lockedAt: "2030-04-06T00:00:00.000Z", expectedMetric: { min: 0.42, max: 0.42 } }] };
    expect(testPlanReport(cycle as never, { testDate: "2030-04-08", score: 0.7 })).toEqual([{ planId: "p1", lockedAt: FRIDAY_EVENING.toISOString(), stage: "next-board",
      repsToPass: 30, repsReached: 2, reachedReps: false, testScore: { min: 0.55, max: 0.8 }, score: 0.7, scoreInRange: true, plannerError: 0, baseline: 0.42, baselineError: 0.28 }]);
  });
});

describe("the trial's report reads graded scores from her chart and counts the measures", () => {
  it("scores a school test as right over total, and counts planned days that have a goal", async () => {
    const { gradedScoreFromChart, trialMeasures } = await import("../scripts/testPlanReport");
    const rows = [{ type: "school_test.recorded", payload: JSON.stringify({ assignmentId: "hw-x", testDate: "2030-04-08", results: [{ correct: true }, { correct: true }, { correct: false }, { correct: true }] }) }];
    expect(gradedScoreFromChart(rows, "hw-x")).toEqual({ testDate: "2030-04-08", score: 0.75 });
    expect(gradedScoreFromChart(rows, "hw-other")).toBeNull();
    vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
    const measures = trialMeasures({ decisionHistory: [{ eventType: "theory_decided", createdAt: "2030-04-04T12:00:00.000Z" }, { eventType: "theory_decided", createdAt: "2030-04-06T15:00:00.000Z" },
      { eventType: "artifact_bound", createdAt: "2030-04-06T15:01:00.000Z" }, { eventType: "theory_decided", createdAt: "2030-04-08T20:00:00.000Z" }] as never,
      testPlans: [{ planId: "p", stage: "math-intake", lockedAt: FRIDAY_EVENING.toISOString(), why: "", ...plan }, { planId: "q", stage: "next-board", lockedAt: "2030-04-06T15:00:00.000Z", why: "", ...plan }],
      dailyGoals: [{ day: "2030-04-05" }, { day: "2030-04-07" }] as never });
    // S1: one next-board decision between the first plan and test day, and it came with a plan. S2: Fri, Sat, Sun; Saturday had no goal.
    expect(measures).toEqual({ testDate: "2030-04-08", decisions: 1, decisionsWithPlan: 1, days: 3, daysWithGoal: 2 });
    expect(gradedScoreFromChart([{ type: "graded_test.recorded", payload: JSON.stringify({ assignmentId: "hw-y", testDate: "2030-04-08", score: { points: 16, max: 18 }, items: [] }) },
      { type: "graded_test.recorded", payload: "{not json" }], "hw-y")).toEqual({ testDate: "2030-04-08", score: 16 / 18 });
  });
});

// Review 2026-12-11 (must-fix): fixes found by the reviewer before the first deploy.
describe("review fixes", () => {
  it("targets the latest plan's reps to pass when a later board re-issues the plan (REPS-01: the plan's number is the total)", () => {
    const { rootDir, answers, mathDoor } = lab();
    lockDailyGoal(CHILD, "hw-math", order, "math-intake", { rootDir });
    answers([right("fri-1", "2030-04-05T23:40:00.000Z"), right("sat-1", "2030-04-06T14:00:00.000Z"), right("sat-2", "2030-04-06T14:05:00.000Z")]);
    vi.setSystemTime(new Date("2030-04-06T15:00:00.000Z"));
    // A next-board decision on Saturday re-issues the plan: 20 more from now.
    lockDailyGoal(CHILD, "hw-math", { ...order, plan: { ...plan, repsToPass: 20, days: [{ day: "2030-04-07", reps: 12, focus: "Fact families." }] } }, "teaching", { rootDir });
    answers([right("fri-1", "2030-04-05T23:40:00.000Z"), right("sat-1", "2030-04-06T14:00:00.000Z"), right("sat-2", "2030-04-06T14:05:00.000Z"), right("sat-3", "2030-04-06T15:10:00.000Z")]);
    vi.setSystemTime(new Date("2030-04-06T15:20:00.000Z"));
    // Every rep on this homework counts; the need is the latest plan's 20 (owner 2026-12-12: the bar may move backwards).
    expect(mathDoor().testPlan).toEqual({ testDate: "2030-04-08", repsToPass: 20, reps: 4 });
  });

  it("sits behind the decide door, with the daily goal", async () => {
    const { doorOf, DOOR_DESCRIPTIONS } = await import("./plannerDoors");
    expect(doorOf("set_test_plan")).toBe("decide");
    expect(DOOR_DESCRIPTIONS.decide).toMatch(/plan to the test/i);
  });

  it("tells the Planner at once when a day does not fit, so it can fix the plan", () => {
    const goal = dailyGoalTool<{ dailyGoal?: DailyGoalOrder }>(), planTool = testPlanTool<{ dailyGoal?: DailyGoalOrder }>();
    const state: { dailyGoal?: DailyGoalOrder } = {};
    goal.run(state, goal.schema.parse({ reps: 3, why: "Tonight." }));
    const input = (days: Array<{ day: string; reps: number; focus: string }>, test_date = "2030-04-08") => planTool.schema.parse({ test_date, reps_to_pass: 20, test_score: { min: 0.5, max: 0.7 }, days });
    expect(planTool.run(state, input([{ day: "2030-04-08", reps: 4, focus: "test day" }]))).toMatchObject({ ok: false, error: expect.stringMatching(/before the test/) });
    expect(planTool.run(state, input([{ day: "April 6", reps: 4, focus: "x" }]))).toMatchObject({ ok: false, error: expect.stringMatching(/YYYY-MM-DD/) });
    expect(planTool.run(state, input([{ day: "2030-04-06", reps: 4, focus: "x" }, { day: "2030-04-06", reps: 5, focus: "y" }]))).toMatchObject({ ok: false, error: expect.stringMatching(/once/) });
    expect(planTool.run(state, input([], "next Monday"))).toMatchObject({ ok: false, error: expect.stringMatching(/YYYY-MM-DD/) });
  });

  it("drops only a planned day that is already past when the plan is locked, and keeps the rest", () => {
    const { rootDir } = lab();
    const log = vi.spyOn(console, "log");
    lockDailyGoal(CHILD, "hw-math", { ...order, plan: { ...plan, days: [{ day: "2030-04-05", reps: 6, focus: "today" }, ...plan.days] } }, "math-intake", { rootDir });
    const cycle = getLearningCycle(CHILD, "hw-math", { rootDir })!;
    expect(cycle.dailyGoals?.map(goal => goal.day)).toEqual(["2030-04-05", "2030-04-06", "2030-04-07"]);
    expect(cycle.dailyGoals?.[0].reps).toBe(4);
    expect(cycle.testPlans?.[0].days.map(day => day.day)).toEqual(["2030-04-06", "2030-04-07"]);
    expect(log.mock.calls.flat().join("\n")).toMatch(/ 🎮 \[test-plan\] \[day-dropped\] child=lab-child homework=hw-math day=2030-04-05 reason=not_after_today/);
  });
});
