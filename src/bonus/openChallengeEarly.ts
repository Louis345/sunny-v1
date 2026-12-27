import { bonusPhase, type BonusState } from "./bonusPhase";
import { appendBonusEvent, readBonusState, writeBonusState } from "./bonusStore";
import { mathStars, testWait } from "./practiceLoop";

/**
 * The owner opens one waiting challenge on the day the meter filled:  npx tsx src/bonus/openChallengeEarly.ts <childId>
 * It fits that one meter only (earlyTest.fullAt), and the test is recorded as same-day, not next-day, evidence.
 */
export function openEarly(state: BonusState, now: Date): BonusState {
  const { fullAt } = mathStars(state, now);
  if (!fullAt || testWait(state, now) !== "tomorrow") throw new Error("open_early_refused: her challenge is not waiting for tomorrow");
  return { ...state, earlyTest: { fullAt, at: now.toISOString(), by: "owner" } };
}

if (require.main === module) {
  const childId = process.argv[2];
  if (!childId) throw new Error("usage: openChallengeEarly.ts <childId>");
  const now = new Date();
  const opened = openEarly(readBonusState(childId), now);
  writeBonusState(opened);
  appendBonusEvent(childId, { type: "challenge_opened_early", by: "owner", fullAt: opened.earlyTest!.fullAt });
  const phase = bonusPhase(opened, now);
  console.log(` 🎮 [bonus] [challenge] [opened-early] child=${childId} by=owner phase=${phase.phase}${phase.phase === "check" ? ` kind=${phase.kind ?? "blind"}` : ""}`);
}
