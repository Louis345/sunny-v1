import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { problemReport } from "../engine/lookBack";

/** `npm run sunny:look-back -- --child <id> [--on YYYY-MM-DD]`: her problem list from her chart, that day and today (contract 81). Read only. */
const value = (flag: string) => process.argv[process.argv.indexOf(flag) + 1 || process.argv.length];
const childId = value("--child"), on = value("--on");
if (!childId || (on && !/^\d{4}-\d{2}-\d{2}$/.test(on))) throw new Error("usage: --child <id> [--on YYYY-MM-DD]");
const db = openChart(childId, { readonly: true });
try {
  const events = exportEvents(db);
  if (on) console.log(`${problemReport(events, new Date(`${on}T23:59:59.999Z`))}\n\nToday`);
  console.log(problemReport(events));
} finally { db.close(); }
