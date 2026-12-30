import "dotenv/config";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { patternLook, patternReport } from "../engine/patternLook";

/**
 * `npm run sunny:patterns -- --child <id>`: what the weekly look thinks about her and how its bets are doing (contract 88).
 * Read only, unless `--look` asks for this week's look now if one is due.
 */
const childId = process.argv[process.argv.indexOf("--child") + 1 || process.argv.length];
if (!childId) throw new Error("usage: --child <id> [--look]");
async function main(): Promise<void> {
  if (process.argv.includes("--look")) await patternLook({ childId: childId! });
  const db = openChart(childId!, { readonly: true });
  try { console.log(patternReport(exportEvents(db))); } finally { db.close(); }
}
void main().catch(error => { console.error(` 🎮 [pattern-look] [report] [failed] ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
