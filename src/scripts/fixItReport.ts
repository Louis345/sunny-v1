import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { fixItPage, makeFixIt, saveFixIt } from "../engine/fixIt";
import { fixItReport, type CheckSet, type Lesson } from "../engine/fixItRecord";
import { problemList } from "../engine/lookBack";

/**
 * `npm run sunny:fix-it -- --child <id>`: every problem treated for her, what was tried and what happened (contract 82).
 * `--list` names her open problems. `--draft <file> --subject <s> [--problem <id>]` makes one lesson (paid) into a file and
 * gives it to nobody. `--use <file>` gives her exactly that lesson on her next board. `--page <file> --lesson <id>` writes
 * the page she would play.
 */
const value = (flag: string) => process.argv[process.argv.indexOf(flag) + 1 || process.argv.length];
const childId = value("--child"), draft = value("--draft"), use = value("--use"), subject = value("--subject"), page = value("--page");
if (!childId || (draft && !subject)) throw new Error("usage: --child <id> [--list] [--draft <file> --subject <s> [--problem <id>]] [--use <file>] [--page <file> --lesson <id> [--set <check>]]");

async function main(): Promise<void> {
  if (draft) {
    const made = await makeFixIt({ childId: childId!, subject: subject!, problemId: value("--problem"), draftOnly: true });
    if (!made) { process.exitCode = 1; return; }
    fs.writeFileSync(path.resolve(draft), `${JSON.stringify(made, null, 1)}\n`);
    console.log(`Lesson for ${made.problemId}: "${made.title}", $${made.costUsd}. Saved to ${draft}; she has not been given it.`);
    return;
  }
  if (use) await saveFixIt({ childId: childId!, made: JSON.parse(fs.readFileSync(path.resolve(use), "utf8")) as Lesson });
  if (page) {
    const { html, assets } = fixItPage({ childId: childId!, homeworkId: "preview", nodeId: "preview", lessonId: value("--lesson") ?? "", set: (value("--set") ?? "right_after") as CheckSet });
    fs.writeFileSync(path.resolve(page), html);
    console.log(`Page written: ${page} (${assets.length} recorded lines)`);
  }
  const db = openChart(childId!, { readonly: true });
  try {
    const events = exportEvents(db);
    if (process.argv.includes("--list")) for (const row of problemList(events)) console.log(`${row.problemId} | ${row.name} | ${row.tries} tries | ${row.fixedOn ? `gone ${row.fixedOn}` : row.tried ? "being treated" : "open"}`);
    console.log(fixItReport(events));
  } finally { db.close(); }
}
void main().catch(error => { console.error(` 🎮 [fix-it] [report] [failed] ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
