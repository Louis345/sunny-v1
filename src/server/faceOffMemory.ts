import type { FaceOffRound } from "../chart/companionAssignment";
import { recordCompanionInteractionEvent } from "./companionInteractionMemory";

/**
 * What is kept of a face-off (owner, 2026-12-22: "make sure the logs are there and that the companions remember
 * everything"). Each line spoken is a turn in the one companion memory, so a show left halfway is still there; the
 * rounds go on the result row; and each step of the show is one line in the kiosk's log.
 */
export const FACE_OFF_SOURCE = "face_off";
export const faceOffSession = (offerId: string) => `face-off:${offerId}`;

/** One line a companion said to her, kept as a turn. Her own question, and what she told them after it, are the only things filed as her words. Never throws: a line she already heard is not lost because it could not be saved. */
export function keepFaceOffLine(line: { childId: string; companionId: string; offerId: string; moment: string; text: string; question?: string; told?: string }, opts: { rootDir?: string } = {}): boolean {
  try {
    const question = (line.moment === "answer" ? line.question : line.moment === "told" ? line.told : "")?.trim() ?? "";
    return recordCompanionInteractionEvent({ childId: line.childId, companionId: line.companionId, surface: "showroom", callSource: FACE_OFF_SOURCE, relationshipState: "selected",
      eventType: question ? "companion_talk_completed" : "companion_activity_completed", questionText: question, companionText: line.text, commandCount: 0, visionUsed: false, sessionId: faceOffSession(line.offerId),
      ...(!question && { activityContext: { activityId: FACE_OFF_SOURCE, eventType: line.moment } }) }, opts).persisted;
  } catch (error) {
    console.error(` 🎮 [face-off] [line] [not-kept] child=${line.childId} companion=${line.companionId} moment=${line.moment} reason=${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

/** After a show both companions sum up what happened, as they do after a call. One failing never stops the other. */
export async function summarizeFaceOffForBoth(childId: string, companionIds: string[], summarize: (input: { childId: string; companionId: string }) => Promise<{ compacted: boolean }>): Promise<void> {
  await Promise.all(companionIds.map(async (companionId) => {
    try { const done = await summarize({ childId, companionId }); console.log(` 🎮 [face-off] [memory] [${done.compacted ? "summarized" : "kept-as-turns"}] child=${childId} companion=${companionId}`); }
    catch (error) { console.error(` 🎮 [face-off] [memory] [failed] child=${childId} companion=${companionId} reason=${error instanceof Error ? error.message : String(error)}`); }
  }));
}

const MOST_ROUNDS = 20;
const words = (value: unknown, most: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, most) : "");
/** The rounds as the page reports them, cleaned: a wrong field is dropped, a round without a name is not a round. */
export function faceOffRounds(raw: unknown): FaceOffRound[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MOST_ROUNDS).flatMap((value): FaceOffRound[] => {
    const round = value && typeof value === "object" ? value as Record<string, unknown> : {}, id = words(round.id, 60), question = words(round.question, 300);
    if (!id) return [];
    return [{ id, chosenBy: words(round.chosenBy, 30) || "unknown", held: round.held === true, ...((round.star === "current" || round.star === "challenger") && { star: round.star }),
      ...((round.decidedBy === "her" || round.decidedBy === "race" || round.decidedBy === "page") && { decidedBy: round.decidedBy }), seconds: Math.max(0, Math.min(3600, Math.round(Number(round.seconds) || 0))), ...(question && { question }) }];
  });
}

const STEPS = new Set(["started", "picked", "round", "left", "failed", "crowned"]);
const STEP_FIELDS = ["id", "round", "stage", "current", "challenger", "winner", "held", "star", "decidedBy", "chosenBy", "seconds", "fps", "asked", "told", "cheers", "referee", "stars", "why"];
/** One step of a show for the kiosk's log: known fields only, one line, and never what she said. */
export function faceOffStepLine(body: Record<string, unknown>): string | null {
  if (!STEPS.has(String(body.step))) return null;
  const shown = (value: unknown) => (typeof value === "number" ? String(Math.round(value)) : String(value).slice(0, 80).replace(/[^\w.:|@+-]+/g, "_"));
  return [`[${body.step}]`, ...STEP_FIELDS.filter((field) => ["string", "number", "boolean"].includes(typeof body[field])).map((field) => `${field}=${shown(body[field])}`)].join(" ");
}
