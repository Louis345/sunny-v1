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

const value = (flag: string) => { const index = process.argv.indexOf(flag); return index >= 0 ? process.argv[index + 1]?.trim() : undefined; };

/** A graded score for an assignment from her chart: a teacher-marked school test, as right / total. */
export function gradedScoreFromChart(rows: Array<{ type: string; payload: string }>, homeworkId: string): { testDate: string; score: number } | null {
  for (const row of [...rows].reverse()) {
    const payload = JSON.parse(row.payload) as Record<string, unknown>;
    if (payload.assignmentId !== homeworkId) continue;
    if (row.type === "school_test.recorded" && Array.isArray(payload.results) && payload.results.length) {
      const results = payload.results as Array<{ correct?: boolean }>;
      return { testDate: String(payload.testDate), score: results.filter(result => result.correct === true).length / results.length };
    }
    if (row.type === "graded_test.recorded" && Array.isArray(payload.items) && payload.items.length) {
      const items = payload.items as Array<{ teacherMark?: string; points?: number }>;
      const total = items.reduce((sum, item) => sum + (item.points ?? 1), 0);
      const right = items.filter(item => item.teacherMark === "right").reduce((sum, item) => sum + (item.points ?? 1), 0);
      const date = String((payload as { testDate?: unknown }).testDate ?? "");
      if (total > 0 && /^\d{4}-\d{2}-\d{2}/.test(date)) return { testDate: date.slice(0, 10), score: right / total };
    }
  }
  return null;
}

/** S1 and S2 for one week: decisions after the first plan that came with a plan; planned days that have a goal. */
export function trialMeasures(cycle: Pick<LearningCycleRecordV2, "decisionHistory" | "testPlans" | "dailyGoals">) {
  const plans = cycle.testPlans ?? [];
  const decisions = cycle.decisionHistory.filter(row => row.eventType === "theory_decided");
  const plannedDays = plans.flatMap(plan => plan.days.map(day => day.day));
  const goalDays = new Set((cycle.dailyGoals ?? []).map(goal => goal.day));
  return { decisions: decisions.length, plans: plans.length, plannedDays: plannedDays.length, plannedDaysWithGoal: plannedDays.filter(day => goalDays.has(day)).length };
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
    console.log(` 🎮 [test-plan] [report] [${graded ? "scored" : "awaiting-grade"}] child=${childId} homework=${homeworkId} plans=${measures.plans} decisions=${measures.decisions} plannedDays=${measures.plannedDays} withGoal=${measures.plannedDaysWithGoal}`);
    console.log(JSON.stringify({ homeworkId, title: cycle.assignment.title, measures, graded, plans: cycle.testPlans, scored }, null, 2));
  }
}

if (process.argv[1] && /testPlanReport\.ts$/.test(process.argv[1])) main();
