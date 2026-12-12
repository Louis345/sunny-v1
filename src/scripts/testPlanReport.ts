/**
 * Plan to the test: the report (ticket docs/tickets/2026-12-11-plan-to-the-test.md). For each homework week with a
 * Planner plan, it scores every plan whose test has a graded result: her own reps reached vs the reps it said she needs,
 * the graded score vs its range, and code's baseline forecast vs the same score. It also counts the trial's measures
 * (S1 decisions with a plan, S2 planned days with a goal). Read only; no model call. Run it at the day-30 review.
 *
 *   npm run sunny:test-plan:report -- --child CHILD
 *   npm run sunny:test-plan:report -- --child CHILD --homework hw-math-xxxxxxxx --score 0.75   (a graded score not in the chart yet)
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { openChart } from "../chart/db";
import { getLearningCycle, type LearningCycleRecordV2 } from "../engine/learningCycleRepository";
import { testPlanReport } from "../engine/testPlan";
import { resolveChildContextDir } from "../utils/contextRoot";
import { familyDay } from "../utils/familyCalendar";

const value = (flag: string) => { const index = process.argv.indexOf(flag); return index >= 0 ? process.argv[index + 1]?.trim() : undefined; };

/** A graded score for an assignment from her chart: a teacher-marked school test, as right / total. */
export function gradedScoreFromChart(rows: Array<{ type: string; payload: string }>, homeworkId: string): { testDate: string; score: number } | null {
  for (const row of [...rows].reverse()) {
    let payload: Record<string, unknown>;
    try { payload = JSON.parse(row.payload) as Record<string, unknown>; }
    catch { console.error(` 🎮 [test-plan] [report] [row-unreadable] homework=${homeworkId} type=${row.type}`); continue; }
    if (payload.assignmentId !== homeworkId) continue;
    if (row.type === "school_test.recorded" && Array.isArray(payload.results) && payload.results.length) {
      const results = payload.results as Array<{ correct?: boolean }>;
      return { testDate: String(payload.testDate), score: results.filter(result => result.correct === true).length / results.length };
    }
    // The teacher's own score when she wrote one (review 2026-12-11: items marked partial are not zero).
    const teacher = payload.score as { points?: number; max?: number } | undefined;
    const date = String((payload as { testDate?: unknown }).testDate ?? "");
    if (row.type === "graded_test.recorded" && teacher && Number(teacher.max) > 0 && /^\d{4}-\d{2}-\d{2}/.test(date)) return { testDate: date.slice(0, 10), score: Number(teacher.points) / Number(teacher.max) };
    if (row.type === "graded_test.recorded" && Array.isArray(payload.items) && payload.items.length) {
      const items = payload.items as Array<{ teacherMark?: string; points?: number }>;
      const total = items.reduce((sum, item) => sum + (item.points ?? 1), 0);
      const right = items.filter(item => item.teacherMark === "right").reduce((sum, item) => sum + (item.points ?? 1), 0);
      if (total > 0 && /^\d{4}-\d{2}-\d{2}/.test(date)) return { testDate: date.slice(0, 10), score: right / total };
    }
  }
  return null;
}

/**
 * S1 and S2 for one week (review 2026-12-11: measured against the days and decisions that matter). Once a plan exists
 * the test date was known, so S1 counts the next-board decisions from the first plan until test day and how many came
 * with a plan; S2 counts every day from the first plan to the day before the test and how many had a goal on her door.
 */
export function trialMeasures(cycle: Pick<LearningCycleRecordV2, "decisionHistory" | "testPlans" | "dailyGoals">) {
  const plans = cycle.testPlans ?? [];
  if (!plans.length) return { testDate: null, decisions: 0, decisionsWithPlan: 0, days: 0, daysWithGoal: 0 };
  const testDate = plans.at(-1)!.testDate, first = plans.find(plan => plan.testDate === testDate)!;
  const decisions = cycle.decisionHistory.filter(row => row.eventType === "theory_decided" && row.createdAt >= first.lockedAt && familyDay(row.createdAt) < testDate);
  const decisionsWithPlan = plans.filter(plan => plan.testDate === testDate && plan.stage === "next-board").length;
  const goalDays = new Set((cycle.dailyGoals ?? []).map(goal => goal.day));
  const days: string[] = [];
  for (let day = familyDay(first.lockedAt); day < testDate && days.length < 60; day = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) days.push(day);
  return { testDate, decisions: decisions.length, decisionsWithPlan, days: days.length, daysWithGoal: days.filter(day => goalDays.has(day)).length };
}

function main(): void {
  const childId = value("--child"), only = value("--homework"), scoreArg = value("--score");
  if (!childId) { console.error("Usage: npm run sunny:test-plan:report -- --child CHILD [--homework ID --score 0..1]"); process.exitCode = 1; return; }
  const dir = path.join(resolveChildContextDir(childId), "homework", "cycles");
  const ids = fs.readdirSync(dir).filter(file => file.endsWith(".json")).map(file => file.replace(/\.json$/, "")).filter(id => !only || id === only);
  let chartRows: Array<{ type: string; payload: string }> = [];
  try {
    const chart = openChart(childId, { readonly: true });
    chartRows = chart.sql.prepare("SELECT type, payload FROM events WHERE type IN ('school_test.recorded','graded_test.recorded') ORDER BY sequence").all() as typeof chartRows;
    chart.close();
  } catch (error) {
    console.error(` 🎮 [test-plan] [report] [chart-unreadable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
  }
  for (const homeworkId of ids) {
    const cycle = getLearningCycle(childId, homeworkId);
    if (!cycle?.testPlans?.length) continue;
    const measures = trialMeasures(cycle);
    const graded = scoreArg !== undefined && only === homeworkId ? { testDate: cycle.testPlans.at(-1)!.testDate, score: Number(scoreArg) } : gradedScoreFromChart(chartRows, homeworkId);
    const scored = graded ? testPlanReport(cycle, graded) : [];
    console.log(` 🎮 [test-plan] [report] [${graded ? "scored" : "awaiting-grade"}] child=${childId} homework=${homeworkId} testDate=${measures.testDate} S1=${measures.decisionsWithPlan}/${measures.decisions} S2=${measures.daysWithGoal}/${measures.days}`);
    console.log(JSON.stringify({ homeworkId, title: cycle.assignment.title, measures, graded, plans: cycle.testPlans, scored }, null, 2));
  }
}

if (process.argv[1] && /testPlanReport\.ts$/.test(process.argv[1])) main();
