import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyGoalRecord, dailyGoalTool, goalToday, isOwnRep, logRepsCounted, repsToday, repsTowardGoal, type DailyGoalOrder } from "./dailyGoals";
import type { LearningObservation } from "./learningCycleRepository";

// Subject doors, step 2 (owner, 2026-12-01): the Planner sets today's goal per subject from her data (a number of reps
// and a one-line why, a bet like its other predictions); code never invents one. A rep is one piece of her own correct
// work today on that subject: right, on her own, not with the answer on screen. Finishing a game is not a rep.
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const TODAY = "2026-12-01T18:00:00.000Z";
const YESTERDAY = "2026-11-30T18:00:00.000Z";
const obs = (id: string, overrides: Partial<LearningObservation> = {}): LearningObservation => ({
  observationId: id, sourceId: "activity:s1:n1", itemId: `item-${id}`, constructLinks: [], result: { correct: true, score: 1 },
  assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt: TODAY, confounds: [], ...overrides,
});
const cycle = (domain: string, observations: LearningObservation[]) => ({ domain, observations });

describe("what counts as a rep", () => {
  it("counts one right answer on her own, first try or later", () => {
    expect(isOwnRep(obs("a"))).toBe(true);
    expect(isOwnRep(obs("b", { confounds: ["retry", "attempt:2"] }))).toBe(true);
  });

  it("never counts a wrong answer, help, unknown help or an answer shown on screen", () => {
    expect(isOwnRep(obs("wrong", { result: { correct: false, score: 0 } }))).toBe(false);
    expect(isOwnRep(obs("unscored", { result: { observedErrorType: "response_not_captured" } }))).toBe(false);
    expect(isOwnRep(obs("helped", { assistance: { status: "assisted", scaffolds: ["companion_help"] } }))).toBe(false);
    expect(isOwnRep(obs("unknown", { assistance: { status: "unknown", scaffolds: [] } }))).toBe(false);
    expect(isOwnRep(obs("shown", { assistance: { status: "unassisted", scaffolds: ["answer_shown"] } }))).toBe(false);
    expect(isOwnRep(obs("shown-confound", { confounds: ["answer_shown"] }))).toBe(false);
  });

  it("counts only her answers on that subject on the family day asked", () => {
    vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
    const spelling = cycle("spelling", [obs("today-1"), obs("today-2"), obs("yesterday", { observedAt: YESTERDAY }), obs("wrong", { result: { correct: false } })]);
    expect(repsToday(spelling, "spelling", "2026-12-01").map(row => row.observationId)).toEqual(["today-1", "today-2"]);
    expect(repsToday(spelling, "math", "2026-12-01")).toEqual([]);
    // 01:30 UTC on 12/2 is still 12/1 in New York: the family clock decides the day.
    expect(repsToday(cycle("spelling", [obs("late", { observedAt: "2026-12-02T01:30:00.000Z" })]), "spelling", "2026-12-01")).toHaveLength(1);
  });
});

describe("today's goal", () => {
  // 2026-12-02 (human-caught on Saori): a goal of 8 was set at 8:03 am after she already had 14 reps that morning, so
  // the arch was full the moment it appeared and the surprise room opened for work done before the bet. The log showed
  // count 14 against goal 8, but nothing checked when the goal was set; the lab only set goals before any answers.
  it("counts only her reps after the Planner locked it, never reps she already had that day", () => {
    vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
    const goal = dailyGoalRecord({ goalId: "hw:goal:r9", domain: "spelling", stage: "next-board", order: { reps: 2, why: "Two more alone later today." }, at: "2026-12-01T16:00:00.000Z" });
    const spelling = { ...cycle("spelling", [obs("before-1", { observedAt: "2026-12-01T14:00:00.000Z" }), obs("before-2", { observedAt: "2026-12-01T15:00:00.000Z" }),
      obs("after-1", { observedAt: "2026-12-01T17:00:00.000Z" })]), childId: "lab", dailyGoals: [goal] };
    expect(repsTowardGoal(spelling, goal).map(row => row.observationId)).toEqual(["after-1"]);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    logRepsCounted(spelling, spelling.observations);
    expect(log.mock.calls.flat().filter(line => String(line).includes("[rep] [counted]")).map(String)).toEqual([expect.stringContaining("count=1/2 observation=after-1")]);
  });

  it("is the Planner's latest goal for that day; no goal set today means none", () => {
    vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
    const order: DailyGoalOrder = { reps: 5, why: "She got 4 alone yesterday; one more is a stretch she can reach." };
    const morning = dailyGoalRecord({ goalId: "hw:goal:teaching", domain: "spelling", stage: "teaching", order, at: "2026-12-01T14:00:00.000Z" });
    const evening = dailyGoalRecord({ goalId: "hw:goal:r9", domain: "spelling", stage: "next-board", order: { reps: 6, why: "Faster tonight." }, at: TODAY });
    expect(morning).toMatchObject({ day: "2026-12-01", reps: 5, why: order.why, expectedMetric: { key: "own_correct_answers_today", min: 5, max: 5 } });
    expect(goalToday({ dailyGoals: [morning, evening] }, "2026-12-01")?.reps).toBe(6);
    expect(goalToday({ dailyGoals: [morning] }, "2026-12-02")).toBeNull();
    expect(goalToday({}, "2026-12-01")).toBeNull();
  });

  it("is set through one Planner tool: reps and a one-line why, replaced by a second call", () => {
    const tool = dailyGoalTool<{ dailyGoal?: DailyGoalOrder }>();
    expect(tool.name).toBe("set_daily_goal");
    expect(Object.keys((tool.schema as any).shape)).toEqual(["reps", "why"]);
    const state: { dailyGoal?: DailyGoalOrder } = {};
    expect(tool.run(state, tool.schema.parse({ reps: 4, why: "Four alone is her best day so far." }))).toMatchObject({ ok: true });
    tool.run(state, tool.schema.parse({ reps: 5, why: "One more than her best." }));
    expect(state.dailyGoal).toEqual({ reps: 5, why: "One more than her best." });
    expect(tool.schema.safeParse({ reps: 0, why: "none" }).success).toBe(false);
  });
});
