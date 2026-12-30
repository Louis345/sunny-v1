import "dotenv/config";
import { openChart } from "../chart/db";
import type { Payloads } from "../chart/spelling/schemas";
import { exportEvents } from "../chart/exportEvents";
import { patternReport } from "../engine/patternLook";
import { lookProgress, notices } from "../engine/sessionLook";
import { companionReportsSince } from "../engine/productIssues";
import { listChildProfileIds } from "../shared/childRegistry";
import { familyClock, familyDay } from "../utils/familyCalendar";

/**
 * `npm run -s sunny:noticed -- [--since YYYY-MM-DD]`: what the observer saw, changed and learned (contract 84), for a parent.
 * Read only, no AI. The numbers are code's; what helped is the observer's reading. The last line proves it finished.
 */
const at = process.argv.indexOf("--since"), since = at > 0 ? process.argv[at + 1]! : familyDay(new Date(Date.now() - 86_400_000));
if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error("--since needs a day, YYYY-MM-DD");
let read = 0;
for (const childId of listChildProfileIds()) {
  let events: ReturnType<typeof exportEvents>;
  try { const db = openChart(childId, { readonly: true }); try { events = exportEvents(db); } finally { db.close(); } }
  catch (error) { console.log(`NOTICED ${childId} NO RECORDS ${error instanceof Error ? error.message : String(error)}`); continue; }
  read++;
  console.log(`NOTICED ${childId} since ${since} ${JSON.stringify(lookProgress(events, since))}`);
  for (const event of events) if (event.type === "session_look.recorded" && familyDay(event.occurred_at) >= since) {
    const look = event.payload as Payloads["session_look.recorded"];
    console.log(`NOTICED ${childId} - ${familyClock(event.occurred_at)} ${look.feeling}: ${look.forParent}`);
  }
  for (const row of companionReportsSince(childId, since)) console.log(`NOTICED ${childId} ! REPORTED ${familyClock(row.createdAt)} on ${row.activityId}: ${row.evidenceText} Her words: ${JSON.stringify(row.childUtterance)}. Not checked: real, a repeat, or nothing?`);
  if (events.some(event => event.type === "pattern_look.recorded" && familyDay(event.occurred_at) >= since)) console.log(patternReport(events).split("\n").map(line => `NOTICED ${childId} * ${line}`).join("\n"));
  for (const row of notices(events)) console.log(`NOTICED ${childId} . [${row.who}${row.helped ? ", helped" : ""}] seen ${row.seen}, last ${row.lastOn}: ${row.what} Change: ${row.change || "none yet"}${row.failed.length ? ` Did not help: ${row.failed.join("; ")}` : ""}`);
}
console.log(`NOTICED DONE read=${read}`);
