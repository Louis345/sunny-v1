/**
 * Plan to the test (ticket docs/tickets/2026-12-11-plan-to-the-test.md). With a goal, the Planner may give its plan to
 * the school test: how many of her own right answers she needs to pass, the score it expects, and each day's reps. The
 * plan is a bet locked on her record; every planned day becomes that day's goal (an arch on her door, so nothing lapses
 * overnight); her door shows her own reps since the plan against what it said she needs; after the graded test the plan
 * is scored from her record. A plan never holds back a board: one that does not fit the calendar is logged and dropped.
 */
import { familyDay } from "../utils/familyCalendar";
import { dailyGoalRecord, isOwnRep, type DailyGoal, type DailyGoalOrder } from "./dailyGoals";
import type { LearningObservation } from "./learningCycleRepository";

export type TestPlanOrder = NonNullable<DailyGoalOrder["plan"]>;
export type TestPlan = TestPlanOrder & { planId: string; stage: string; lockedAt: string; why: string };
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Why a plan cannot be kept at all, or null: a test after today, days before the test, each once (the tool checks these first). */
function planProblem(plan: TestPlanOrder, today: string): string | null {
  if (!ISO_DAY.test(plan.testDate) || plan.testDate <= today) return `test_not_after_today:${plan.testDate}`;
  if (plan.testScore.min > plan.testScore.max) return "score_range_reversed";
  const seen = new Set<string>();
  for (const row of plan.days) {
    if (!ISO_DAY.test(row.day)) return `day_not_a_date:${row.day}`;
    if (row.day >= plan.testDate) return `day_not_before_test:${row.day}`;
    if (seen.has(row.day)) return `day_repeated:${row.day}`;
    seen.add(row.day);
  }
  return null;
}

/** Today's goal and, when the order carries a plan that fits, the plan and one goal per planned day. */
export function goalsFromOrder(input: { childId: string; homeworkId: string; goalId: string; domain: string; stage: string; order: DailyGoalOrder; at: string }): { goals: DailyGoal[]; plan: TestPlan | null } {
  const { plan: given, ...todayOrder } = input.order;
  const goals = [dailyGoalRecord({ goalId: input.goalId, domain: input.domain, stage: input.stage, order: todayOrder, at: input.at })];
  if (!given) return { goals, plan: null };
  const problem = planProblem(given, familyDay(input.at));
  if (problem) {
    console.log(` 🎮 [test-plan] [dropped] child=${input.childId} homework=${input.homeworkId} reason=${problem}`);
    return { goals, plan: null };
  }
  // A day already past when it is locked (a replay after midnight, a clock across time zones) is dropped; the rest stands.
  const today = familyDay(input.at);
  for (const row of given.days.filter(row => row.day <= today)) console.log(` 🎮 [test-plan] [day-dropped] child=${input.childId} homework=${input.homeworkId} day=${row.day} reason=not_after_today`);
  const plan: TestPlan = { planId: `${input.goalId}:plan`, stage: input.stage, lockedAt: input.at, why: input.order.why, ...structuredClone(given),
    days: structuredClone(given.days.filter(row => row.day > today)) };
  for (const row of [...plan.days].sort((a, b) => a.day.localeCompare(b.day))) {
    goals.push(dailyGoalRecord({ goalId: `${input.goalId}:day:${row.day}`, domain: input.domain, stage: input.stage, order: { reps: row.reps, why: row.focus }, at: input.at, day: row.day }));
  }
  return { goals, plan };
}

/** Said once the plan is saved on her record. */
export function logTestPlan(childId: string, homeworkId: string, plan: TestPlan): void {
  console.log(` 🎮 [test-plan] [locked] child=${childId} homework=${homeworkId} testDate=${plan.testDate} repsToPass=${plan.repsToPass} score=${plan.testScore.min}-${plan.testScore.max} days=${plan.days.length}`);
}

/** A plan as the goal tool saves it (a saved decision read back); anything else reads as none. */
export function testPlanOf(value: unknown): TestPlanOrder | undefined {
  const row = value && typeof value === "object" ? value as Record<string, unknown> : null;
  const score = row?.testScore as Record<string, unknown> | undefined;
  if (!row || typeof row.testDate !== "string" || !Number.isInteger(row.repsToPass) || Number(row.repsToPass) < 1 || !score
    || typeof score.min !== "number" || typeof score.max !== "number" || !Array.isArray(row.days)) return undefined;
  const days = (row.days as Array<Record<string, unknown>>).filter(day => day && typeof day.day === "string" && Number.isInteger(day.reps) && typeof day.focus === "string")
    .map(day => ({ day: String(day.day), reps: Number(day.reps), focus: String(day.focus) }));
  return { testDate: row.testDate, repsToPass: Number(row.repsToPass), testScore: { min: score.min, max: score.max }, days };
}

/** Her own reps after a plan was locked and before its test day: what the plan said she needs, counted. */
function repsAfter(plan: Pick<TestPlan, "lockedAt" | "testDate">, observations: LearningObservation[]): number {
  const locked = Date.parse(plan.lockedAt);
  return observations.filter(row => isOwnRep(row) && Date.parse(row.observedAt) >= locked && familyDay(row.observedAt) < plan.testDate).length;
}

/**
 * The path her door shows today, for the latest plan whose test is today or later. Every board may re-issue the plan,
 * so the path only moves forward (review 2026-12-11): her reps count from the first plan for that test, and the need is
 * the reps she had before the latest plan plus what the latest plan says she still needs.
 */
export function testPlanProgress(cycle: { testPlans?: TestPlan[]; observations: LearningObservation[] }, today: string): { testDate: string; repsToPass: number; reps: number } | null {
  const latest = [...(cycle.testPlans ?? [])].reverse().find(row => row.testDate >= today);
  if (!latest) return null;
  const first = (cycle.testPlans ?? []).find(row => row.testDate === latest.testDate)!;
  const reps = repsAfter(first, cycle.observations);
  const before = reps - repsAfter(latest, cycle.observations);
  return { testDate: latest.testDate, repsToPass: before + latest.repsToPass, reps };
}

type ForecastRow = { modelId: string; lockedAt?: string; expectedMetric: { min: number; max: number } };
const round = (value: number) => Math.round(value * 1000) / 1000;

/** Every plan for a graded test, scored from her record: reps reached vs reps to pass, the score vs its range and vs code's baseline. */
export function testPlanReport(cycle: { testPlans?: TestPlan[]; observations: LearningObservation[]; schoolForecasts?: ForecastRow[] }, graded: { testDate: string; score: number }) {
  return (cycle.testPlans ?? []).filter(plan => plan.testDate === graded.testDate).map(plan => {
    const repsReached = repsAfter(plan, cycle.observations);
    const inRange = graded.score >= plan.testScore.min && graded.score <= plan.testScore.max;
    const baselineRow = (cycle.schoolForecasts ?? []).filter(row => row.modelId === "code-baseline-v1" && Boolean(row.lockedAt) && familyDay(row.lockedAt!) < graded.testDate).at(-1);
    const baseline = baselineRow ? baselineRow.expectedMetric.min : null;
    return { planId: plan.planId, lockedAt: plan.lockedAt, stage: plan.stage, repsToPass: plan.repsToPass, repsReached, reachedReps: repsReached >= plan.repsToPass,
      testScore: plan.testScore, score: graded.score, scoreInRange: inRange,
      plannerError: inRange ? 0 : round(Math.min(Math.abs(graded.score - plan.testScore.min), Math.abs(graded.score - plan.testScore.max))),
      baseline, baselineError: baseline === null ? null : round(Math.abs(graded.score - baseline)) };
  });
}
