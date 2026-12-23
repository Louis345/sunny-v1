import { readFaceOffs } from "../chart/companionAssignment";
import { readCompanionInteractionEvents } from "./companionInteractionMemory";
import { FACE_OFF_SOURCE, faceOffSession } from "./faceOffMemory";

/** Every face-off she has had, read back from her chart: the rounds, who got each star, her questions and what each companion answered. A show with lines but no result was left before the end. */
export function faceOffReport(childId: string, opts: { rootDir?: string } = {}): string {
  const turns = readCompanionInteractionEvents(childId, null, opts).filter((turn) => turn.callSource === FACE_OFF_SOURCE), held = readFaceOffs(childId), out: string[] = [];
  const said = (offerId: string) => turns.filter((turn) => turn.sessionId === faceOffSession(offerId))
    .map((turn) => `    ${turn.companionId}: ${turn.companionText}${turn.questionText ? `   [she asked: ${turn.questionText}]` : `   [${turn.activityContext?.eventType ?? "talk"}]`}`);
  for (const row of held) {
    out.push(`${row.at}  ${row.offerId}`, `  ${row.currentId} ${row.starsCurrent} - ${row.starsChallenger} ${row.challengerId}, winner ${row.winnerId}${row.seconds ? `, ${(row.seconds / 60).toFixed(1)} min` : ""}`);
    for (const round of row.rounds ?? []) out.push(`  ${round.id}  ${round.held ? `star=${round.star === "current" ? row.currentId : round.star === "challenger" ? row.challengerId : "none"} by=${round.decidedBy ?? "nobody"}` : "NOT HELD"}  chosen by ${round.chosenBy}  ${round.seconds}s${round.question ? `  "${round.question}"` : ""}`);
    if (!row.rounds) out.push("  (held before rounds were kept)");
    out.push("  What they said:", ...said(row.offerId));
  }
  const finished = new Set(held.map((row) => faceOffSession(row.offerId)));
  for (const session of new Set(turns.flatMap((turn) => (turn.sessionId && !finished.has(turn.sessionId) ? [turn.sessionId] : [])))) {
    const offerId = session.slice(faceOffSession("").length);
    out.push(`${turns.find((turn) => turn.sessionId === session)!.createdAt}  ${offerId}  NOT FINISHED`, "  What they said:", ...said(offerId));
  }
  return out.join("\n") || "No face-off yet.";
}
