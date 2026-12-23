/**
 * One real bonus-tutor call, to see what the neutral prompt produces (owner, 2026-12-09).
 * Reads her chart, writes nothing to it; the lesson, bet and folder go to the output folder given.
 *   npx tsx src/bonus/tutorTrial.ts <childId> <outDir>
 */
import fs from "fs";
import path from "path";
import Anthropic from "@anthropic-ai/sdk";
import { loadSunnyRuntimeEnvironment } from "../scripts/sunnyMenu";
import { getChildChart } from "../profiles/childChart";
import { lessonContractProblems, runTutor, tutorCostUsd, tutorFolder } from "./bonusTutor";

const [childId, outDir = "."] = process.argv.slice(2);
if (!childId) {
  console.error(" 🎮 [tutor-trial] [usage] npx tsx src/bonus/tutorTrial.ts <childId> <outDir>");
  process.exit(2);
}
loadSunnyRuntimeEnvironment();
fs.mkdirSync(outDir, { recursive: true });
let chart: Record<string, unknown> = {};
try { chart = getChildChart(childId) as unknown as Record<string, unknown>; }
catch (error) { console.warn(" 🎮 [tutor-trial] [chart] [unavailable]", error instanceof Error ? error.message : error); }
const folder = tutorFolder({ chart, skill: "rounding", day0: { right: 4, total: 10, nearRight: 3, nearTotal: 6, farRight: 1, farTotal: 4 }, ownHistory: [] });
fs.writeFileSync(path.join(outDir, "tutor-trial-folder.json"), JSON.stringify(folder, null, 2));
console.log(` 🎮 [tutor-trial] [folder] chars=${JSON.stringify(folder).length} keys=${Object.keys(folder.student).join(",")}`);
const started = Date.now();
runTutor({ client: new Anthropic(), skill: "rounding", folder, firstBonus: true })
  .then((d) => {
    const seconds = Math.round((Date.now() - started) / 1000);
    const html = d.lessonHtml ?? "";
    const problems = lessonContractProblems(html);
    fs.writeFileSync(path.join(outDir, "tutor-trial-lesson.html"), html);
    fs.writeFileSync(path.join(outDir, "tutor-trial-bet.json"), JSON.stringify({ plan: d.plan, bet: d.bet, usage: d.usage, costUsd: tutorCostUsd(d.usage), seconds, problems }, null, 2));
    console.log(` 🎮 [tutor-trial] [done] seconds=${seconds} cost=$${tutorCostUsd(d.usage).toFixed(2)} html=${html.length} problems=${problems.join("; ") || "none"}`);
  })
  .catch((error: unknown) => { console.error(" 🎮 [tutor-trial] [failed]", error); process.exitCode = 1; });
