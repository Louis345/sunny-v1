/**
 * Look back at a child's face-offs. Read-only. Usage: npx tsx src/scripts/faceOffReport.ts --child <childId>
 * With --score and one or more --child: the scorecard of every battle, and the rule's verdict on each stage.
 */
import { faceOffReport } from "../server/faceOffReport";
import { faceOffScores, stageVerdicts } from "../server/faceOffScore";

const children = process.argv.flatMap((arg, i) => (arg === "--child" && process.argv[i + 1] ? [process.argv[i + 1].trim().toLowerCase()] : []));
if (!children.length) { console.error("usage: faceOffReport.ts [--score] --child <childId> [--child <childId>]"); process.exit(2); }
if (!process.argv.includes("--score")) for (const childId of children) console.log(faceOffReport(childId));
else {
  const scores = children.flatMap((childId) => faceOffScores(childId).map((row) => ({ childId, ...row })));
  for (const row of scores) console.log(`BATTLE ${row.childId} ${row.at} stage=${row.stage} score=${row.score} finished=${row.finished} close=${row.close} talked=${row.talked} fresh=${row.fresh} offer=${row.offerId}`);
  for (const row of stageVerdicts(scores)) console.log(`STAGE ${row.stage} ${row.verdict.toUpperCase()} battles=${row.battles} score=${row.score}`);
  console.log(`SCORE DONE battles=${scores.length}`);
}
