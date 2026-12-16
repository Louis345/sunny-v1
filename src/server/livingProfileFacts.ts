import crypto from "node:crypto";
import { openChart } from "../chart/db";
import { readLivingProfile } from "../chart/livingProfile";
export { livingProfileLines, readLivingProfile } from "../chart/livingProfile";
import { recordFact } from "../chart/spelling/record";
import { ROOM_LINE, extractChildFactsWithHaiku, type ChildFactsExtractor, type ChildFactsTurn } from "./childFactExtractor";
import type { RoomLine } from "./roomTalk";

/** What the memory summarizer may propose about her; code decides what is kept. */
export type ProposedChildFact = { topic: string; kind: string; statement: string; quote: string; speaker: "child" | "someone_else"; judgment?: string };
const JUDGMENTS = new Set(["consistent", "new", "contradicts", "playful"]);
type CallEvent = { id: string; questionText: string; createdAt: string; activityContext?: unknown };

const KINDS = new Set(["like", "dislike", "life_event", "school", "friends", "family", "feeling", "health", "other"]);
const plain = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const chartReady = () => Boolean(process.env.SUNNY_CHART_DIR?.trim());

/**
 * Keeps each proposed fact only when it came from her (the child who opened the call) and its quote is found in her own
 * words in this call. Everything else is logged and dropped. Never throws into the call.
 */
export function recordLivingFactsFromCall(input: { childId: string; companionId: string; events: CallEvent[]; proposed: unknown; sessionId?: string }): number {
  // AC6: every fact the extractor may return (its tool allows 8) is considered; none is cut for count.
  const proposed = Array.isArray(input.proposed) ? input.proposed as ProposedChildFact[] : [];
  if (!proposed.length) return 0;
  if (!chartReady()) {
    console.log(` 🎮 [living-profile] [facts] [skipped] child=${input.childId} reason=no_chart_dir proposed=${proposed.length}`);
    return 0;
  }
  const spoken = input.events.filter(event => !event.activityContext && event.questionText.trim());
  let db: ReturnType<typeof openChart> | undefined, kept = 0;
  try {
    db = openChart(input.childId);
    for (const fact of proposed) {
      const quote = typeof fact?.quote === "string" ? fact.quote.trim() : "";
      const sources = quote ? spoken.filter(event => plain(event.questionText).includes(plain(quote))) : [];
      const why = fact?.speaker !== "child" ? "someone_else" : !quote || !sources.length ? "quote_not_in_her_words" : !KINDS.has(fact.kind) || !fact.topic?.trim() || !fact.statement?.trim() ? "malformed" : null;
      if (why) { console.log(` 🎮 [living-profile] [fact] [dropped] child=${input.childId} reason=${why} topic=${JSON.stringify(fact?.topic ?? "")}`); continue; }
      const factId = `fact:${crypto.createHash("sha256").update(`${input.childId}:${fact.topic.trim().toLowerCase()}:${plain(quote)}:${sources[0].id}`).digest("hex").slice(0, 20)}`;
      // Part 5a: one fact that cannot be written (an id clash with a reworded earlier fact) skips only itself.
      try {
        recordFact(db, "child.fact_learned", { factId, topic: fact.topic.trim().slice(0, 80), kind: fact.kind as never, statement: fact.statement.trim().slice(0, 600), quote: quote.slice(0, 600),
          speaker: "caller_child", sessionId: input.sessionId ?? `call:${input.companionId}:${sources[0].createdAt}`, companionId: input.companionId, sourceEventIds: sources.map(event => event.id),
          ...(JUDGMENTS.has(String(fact.judgment)) && { judgment: fact.judgment as never }) },
          { occurred_at: sources[0].createdAt });
      } catch (error) {
        console.log(` 🎮 [living-profile] [fact] [skipped] child=${input.childId} reason=${error instanceof Error ? error.message : String(error)} topic=${JSON.stringify(fact.topic)}`);
        continue;
      }
      kept += 1;
      console.log(` 🎮 [living-profile] [fact] [recorded] child=${input.childId} companion=${input.companionId} topic=${JSON.stringify(fact.topic)}`);
    }
  } catch (error) {
    console.error(` 🎮 [living-profile] [facts] [failed] child=${input.childId} reason=${error instanceof Error ? error.message : String(error)}`);
  } finally {
    db?.close();
  }
  return kept;
}

/**
 * One path from what she said to her chart, for FaceTime calls and homework sessions alike (SES-1209-07: a dislike she
 * told her companion during homework never reached her chart). The extractor judges each line; the recorder keeps only
 * her own quoted words. Never throws.
 */
export async function extractAndRecordChildFacts(
  input: { childId: string; companionId: string; events: Array<ChildFactsTurn & { activityContext?: unknown }>; source: string; sessionId?: string },
  extractFacts: ChildFactsExtractor = extractChildFactsWithHaiku,
): Promise<number> {
  const { childId, companionId, source } = input;
  const spoken = input.events.filter((event) => !event.activityContext && event.questionText.trim());
  let proposed: ProposedChildFact[] = [];
  if (spoken.length) {
    try {
      const known = (readLivingProfile(childId)?.current ?? []).map((fact) => ({ topic: fact.topic, statement: fact.statement, learnedOn: fact.learnedOn }));
      proposed = await extractFacts({ childId, companionId, events: spoken, knownFacts: known });
    } catch (error) {
      console.error(` 🎮 [living-profile] [facts] [extract_failed] child=${childId} companion=${companionId} source=${source} reason=${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!proposed.length) {
    console.log(` 🎮 [living-profile] [facts] [none] child=${childId} companion=${companionId} spoken=${spoken.length} source=${source}`);
    return 0;
  }
  const kept = recordLivingFactsFromCall({ childId, companionId, events: input.events, proposed, sessionId: input.sessionId });
  console.log(` 🎮 [living-profile] [facts] [saved] child=${childId} source=${source} facts=${kept} companion=${companionId}`);
  return kept;
}

/**
 * SES-1209-07, session end: what she said to her companion and what the room mic heard, oldest first, through the same
 * path as FaceTime talk. Room lines are marked so the speaker judgment knows anyone in the room may have said them.
 */
export function saveSessionChildFacts(childTalk: RoomLine[], room: RoomLine[], ids: { childId: string; companionId: string; sessionId: string }): Promise<number> {
  const lines = [...childTalk.map(line => ({ ...line, companionText: "" })), ...room.map(line => ({ ...line, companionText: ROOM_LINE }))].sort((a, b) => a.at.localeCompare(b.at));
  return extractAndRecordChildFacts({ childId: ids.childId, companionId: ids.companionId.toLowerCase(), sessionId: ids.sessionId, source: "homework_session",
    events: lines.map((line, index) => ({ id: `${ids.sessionId}:${index}`, createdAt: line.at, questionText: line.text, ...(line.companionText && { companionText: line.companionText }) })) });
}
