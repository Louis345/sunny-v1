import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { readCanonicalCycles } from "../engine/longitudinalLearning";
import { watchChildren } from "../engine/loopWatch";
import { rewardStock } from "../engine/rewardStock";
import { getChildChart } from "../profiles/childChart";
import { listChildProfileIds } from "../shared/childRegistry";
import { resolveChildContextDir } from "../utils/contextRoot";

/**
 * `npm run -s sunny:watch-loop`: is the look-back and fix-it loop running for every child (contract 83), and is there still something in her treasure chests? Read only, no AI.
 * One line per child (OK, STUCK or NO RECORDS), one per stuck thing, and a last line that proves the check finished.
 */
for (const line of watchChildren(listChildProfileIds(), childId => {
  const unreadable: string[] = [], cycles = readCanonicalCycles(childId, undefined, file => unreadable.push(file));
  let db: ReturnType<typeof openChart>;
  try { db = openChart(childId, { readonly: true }); }
  catch (error) { if (!fs.existsSync(path.join(resolveChildContextDir(childId), "homework", "cycles"))) return undefined; throw error; }
  try { return { events: exportEvents(db), cycles, unreadable, rewards: rewardStock(getChildChart(childId).companionCare.plan).text }; } finally { db.close(); }
})) console.log(line);
