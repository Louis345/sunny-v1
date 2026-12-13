/**
 * npm run bonus:verdict [-- childId ...]: prints KEEP / KILL / ONE MORE CYCLE / NO TEST / PENDING per child and
 * for the feature, with the numbers behind it. Reads the bonus records only; no model call, no human rating.
 */
import { readBonusState } from "./bonusStore";
import { experimentFacts } from "./bonusRoutes";
import { childVerdict, earlyStop, featureVerdict, type Verdict } from "./bonusVerdict";

const children = process.argv.slice(2).length
  ? process.argv.slice(2)
  : (process.env.SUNNY_BONUS_NODE ?? "").split(",").map((id) => id.trim().toLowerCase()).filter(Boolean);
if (!children.length) {
  console.error(" 🎮 [bonus-verdict] [none] pass child ids or set SUNNY_BONUS_NODE");
  process.exit(2);
}
const verdicts: Verdict[] = [];
for (const childId of children) {
  const facts = experimentFacts(readBonusState(childId));
  const { verdict, reasons } = childVerdict(facts);
  verdicts.push(verdict);
  console.log(`${childId}: ${verdict}${earlyStop(facts) ? " (early stop)" : ""} | ${reasons.join(" | ")}`);
}
const feature = featureVerdict(verdicts);
console.log(`feature: ${feature}`);
if (feature === "KILL") console.log("To remove the feature: npm run bonus:remove (the owner approves first). Her records stay.");
