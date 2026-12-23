import "dotenv/config";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { lookBack, problemReport } from "../engine/lookBack";
import { readCanonicalCycles } from "../engine/longitudinalLearning";

/**
 * `npm run sunny:look-back -- --child <id> [--on YYYY-MM-DD]`: her problem list from her chart, that day and today
 * (contract 81). Read only, unless `--look` asks for the look her newest homework in each subject has not had yet.
 */
const value = (flag: string) => process.argv[process.argv.indexOf(flag) + 1 || process.argv.length];
const childId = value("--child"), on = value("--on");
if (!childId || (on && !/^\d{4}-\d{2}-\d{2}$/.test(on))) throw new Error("usage: --child <id> [--on YYYY-MM-DD] [--look]");

async function main(): Promise<void> {
  if (process.argv.includes("--look")) {
    const newest = new Map(readCanonicalCycles(childId!).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(cycle => [cycle.domain, cycle.homeworkId]));
    await Promise.all([...newest].map(([subject, homeworkId]) => lookBack({ childId: childId!, subject, homeworkId })));
  }
  const db = openChart(childId!, { readonly: true });
  try {
    const events = exportEvents(db);
    if (on) console.log(`${problemReport(events, new Date(`${on}T23:59:59.999Z`))}\n\nToday`);
    console.log(problemReport(events));
  } finally { db.close(); }
}
void main().catch(error => { console.error(` 🎮 [look-back] [report] [failed] ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
