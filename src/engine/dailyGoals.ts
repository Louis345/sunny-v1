/**
 * Her day's goal per subject (owner, 2026-12-01: subject doors). The Planner sets it at a board decision, from her
 * record: a number of reps and a one-line why. It is a bet, locked like its predictions and scored later; code never
 * invents a number, so with no goal today her door shows no arch. A rep is one piece of her own correct work today on
 * that subject: right, on her own, never with the answer on her screen. Finishing a game is not a rep.
 */
import { z } from "zod";
import { familyDay } from "../utils/familyCalendar";
import { ANSWER_SHOWN } from "./answerInWording";
import type { PlannerTool } from "./plannerToolLoop";
import type { LearningObservation } from "./learningCycleRepository";

/** The stars a door's arch can hold. */
export const MAX_DAILY_REPS = 12;
/** Her plan to the school test rides with a goal when a test date is recorded (testPlan.ts). */
export type DailyGoalOrder = { reps: number; why: string;
  plan?: { testDate: string; repsToPass: number; testScore: { min: number; max: number }; days: Array<{ day: string; reps: number; focus: string }> } };
export type DailyGoal = Omit<DailyGoalOrder, "plan"> & {
  goalId: string; domain: string; stage: string; day: string; lockedAt: string;
  /** Scored like a prediction: her own right answers that family day (min = max = reps). */
  expectedMetric: { key: "own_correct_answers_today"; min: number; max: number };
};

/** The one goal tool every Planner stage offers (plannerMenuParity). */
export function dailyGoalTool<State extends { dailyGoal?: DailyGoalOrder }>(): PlannerTool<State> {
  return { name: "set_daily_goal",
    description: `Set today's goal for this subject: how many answers she gets right on her own from now until the end of today (answers she already gave today do not count), and one line why. It is your bet, locked and scored later like your predictions. A right answer counts when it is hers alone: no help, the answer not on her screen; finishing a game is not one. Her subject door shows it as stars that light as she earns them (at most ${MAX_DAILY_REPS}). Optional; calling it again replaces it.`,
    schema: z.object({ reps: z.number().int().min(1).max(MAX_DAILY_REPS).describe("Her own right answers from now until the end of today."), why: z.string().min(1).describe("One line: why this number, from her record.") }).strict(),
    run: (state: State, input: DailyGoalOrder) => {
      state.dailyGoal = { reps: input.reps, why: input.why.trim(), ...(state.dailyGoal?.plan ? { plan: state.dailyGoal.plan } : {}) };
      return { ok: true, result: { goal_set: input.reps } };
    } } as PlannerTool<State>;
}

/**
 * Plan to the test (ticket docs/tickets/2026-12-11-plan-to-the-test.md): the plan a tutor makes when a test is days
 * away. Its own tool with every field required, so the strict grammar gains no optional field. It rides with today's
 * goal, so set_daily_goal comes first.
 */
export function testPlanTool<State extends { dailyGoal?: DailyGoalOrder }>(): PlannerTool<State> {
  return { name: "set_test_plan",
    description: `Her count for this homework, expected before she sees the board whenever it has open work: her total own right answers to pass its school test (ones she has included). Size it from her record: how many right answers similar words or skills took to hold (query_record where offered) and how your past counts compared with her results. Her door shows it as chain links, one link per right answer; it can shrink but never grow, so estimate honestly, unpadded. Add the test date (recorded or assumed), the paper score you expect and each day before it (reps, focus): each is that day's goal. Scored against her graded test. Call set_daily_goal first.`,
    schema: z.object({
      test_date: z.string().describe("YYYY-MM-DD"),
      reps_to_pass: z.number().int().min(1).max(500),
      test_score: z.object({ min: z.number().min(0).max(1), max: z.number().min(0).max(1) }).strict(),
      days: z.array(z.object({ day: z.string().describe("YYYY-MM-DD"), reps: z.number().int().min(1).max(MAX_DAILY_REPS), focus: z.string().min(1) }).strict()),
    }).strict(),
    run: (state: State, input: { test_date: string; reps_to_pass: number; test_score: { min: number; max: number }; days: Array<{ day: string; reps: number; focus: string }> }) => {
      if (!state.dailyGoal) return { ok: false, error: "set today's goal with set_daily_goal first; the plan rides with it" };
      if (input.test_score.min > input.test_score.max) return { ok: false, error: "test_score.min must not be above test_score.max" };
      // Checked here so the Planner can fix its plan in this question (review 2026-12-11), not dropped unseen later.
      const iso = /^\d{4}-\d{2}-\d{2}$/, testDate = input.test_date.trim();
      if (!iso.test(testDate)) return { ok: false, error: `test_date must be YYYY-MM-DD, got "${input.test_date}"` };
      const seen = new Set<string>();
      for (const row of input.days) {
        const day = row.day.trim();
        if (!iso.test(day)) return { ok: false, error: `each day must be YYYY-MM-DD, got "${row.day}"` };
        if (day >= testDate) return { ok: false, error: `${day} is not before the test on ${testDate}; plan only the days before the test` };
        if (seen.has(day)) return { ok: false, error: `${day} is listed more than once; give each day once` };
        seen.add(day);
      }
      state.dailyGoal = { ...state.dailyGoal, plan: { testDate: input.test_date.trim(), repsToPass: input.reps_to_pass, testScore: { ...input.test_score },
        days: input.days.map(day => ({ day: day.day.trim(), reps: day.reps, focus: day.focus.trim() })) } };
      return { ok: true, result: { plan_set: input.reps_to_pass, days: input.days.length } };
    } } as PlannerTool<State>;
}

/** A goal record; `day` is a planned day after today (testPlan.ts), else the family day it was set. */
export function dailyGoalRecord(input: { goalId: string; domain: string; stage: string; order: DailyGoalOrder; at: string; day?: string }): DailyGoal {
  return { goalId: input.goalId, domain: input.domain, stage: input.stage, day: input.day ?? familyDay(input.at), lockedAt: input.at,
    reps: input.order.reps, why: input.order.why, expectedMetric: { key: "own_correct_answers_today", min: input.order.reps, max: input.order.reps } };
}

export function logDailyGoal(childId: string, goal: DailyGoal): void {
  console.log(` 🎮 [subject-door] [goal] [set] child=${childId} subject=${goal.domain} reps=${goal.reps} day=${goal.day} stage=${goal.stage} why=${JSON.stringify(goal.why.slice(0, 200))}`);
}

/** One piece of her own correct work: right, on her own, and the answer was not on her screen. */
export function isOwnRep(observation: LearningObservation): boolean {
  return observation.result.correct === true && observation.assistance.status === "unassisted"
    && !observation.assistance.scaffolds.includes(ANSWER_SHOWN) && !observation.confounds.includes(ANSWER_SHOWN);
}

/** The Planner's latest goal for that family day, or none. */
export function goalToday(cycle: { dailyGoals?: DailyGoal[] }, day: string): DailyGoal | null {
  return [...(cycle.dailyGoals ?? [])].reverse().find((goal) => goal.day === day) ?? null;
}

/** Her reps on that subject that family day, from her record. */
export function repsToday(cycle: { domain: string; observations: LearningObservation[] }, domain: string, day: string): LearningObservation[] {
  if (cycle.domain !== domain) return [];
  return cycle.observations.filter((observation) => isOwnRep(observation) && familyDay(observation.observedAt) === day);
}

/** Her reps that count toward a goal: that day, after the Planner locked it (a bet on what comes next, 2026-12-02). */
export function repsTowardGoal(cycle: { domain: string; observations: LearningObservation[] }, goal: Pick<DailyGoal, "domain" | "day" | "lockedAt">): LearningObservation[] {
  const locked = Date.parse(goal.lockedAt);
  return repsToday(cycle, goal.domain, goal.day).filter((observation) => Date.parse(observation.observedAt) >= locked);
}

/** Logs each new rep against its day's goal, and the arch filling (called as answers are saved). */
export function logRepsCounted(cycle: { childId: string; domain: string; observations: LearningObservation[]; dailyGoals?: DailyGoal[] }, added: LearningObservation[]): void {
  for (const observation of added) {
    if (!isOwnRep(observation)) continue;
    const day = familyDay(observation.observedAt), goal = goalToday(cycle, day);
    if (!goal) continue;
    const reps = repsTowardGoal(cycle, goal), count = reps.findIndex((row) => row.observationId === observation.observationId) + 1;
    if (count < 1) continue;
    console.log(` 🎮 [subject-door] [rep] [counted] child=${cycle.childId} subject=${cycle.domain} count=${count}/${goal.reps} observation=${observation.observationId}`);
    if (count === goal.reps) console.log(` 🎮 [subject-door] [arch] [full] child=${cycle.childId} subject=${cycle.domain} goal=${goal.reps} day=${day}`);
  }
}
