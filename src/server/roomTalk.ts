/**
 * Room talk (owner 2026-11-23): what the kiosk mic hears while her companion is minimized. Kept for the session, then
 * one cheap-model digest at session end goes into her record (room_talk), so the Planner sees what was said at the
 * table. Anyone in the room may be speaking; quotes are kept only when they were really heard. Raw lines stay in the
 * server console as before; the record holds the digest.
 */
import Anthropic from "@anthropic-ai/sdk";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { requestForModel } from "../engine/plannerTransport";
import { resolveChildContextDir } from "../utils/contextRoot";
import { familyDay } from "../utils/familyCalendar";
import { getLearningCycle, transitionLearningCycle } from "../engine/learningCycleRepository";
import { getChildChart } from "../profiles/childChart";
import { saveSessionChildFacts as saveChildFacts } from "./livingProfileFacts";
import { maybeCompactCompanionInteractionMemory } from "./companionInteractionMemory";

export type RoomLine = { at: string; text: string };
type Quote = { quote: string; shows?: string; what?: string; helps_answer?: boolean; she_did?: string };
export type RoomTalkDigestInput = { summary: string; her_words: Quote[]; adults_teaching: Quote[]; feelings: Quote[]; cutOff?: boolean };
export type RoomTalkDigest = { id: string; sessionId: string; at: string; heardLines: number; model: string; summary: string;
  herWords: Quote[]; adultsTeaching: Quote[]; feelings: Quote[]; droppedQuotes: number;
  /** The model ran out of room: what is missing here was not looked at, which is not the same as not heard. */ cutOff?: true };

const MODEL = "claude-haiku-4-5-20251001";
const MAX_LINES = 400, MAX_CHARS = 24_000;
const plain = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** One line per thing said: speech-to-text re-sends a growing transcript, and the longest version replaces the rest. */
export class RoomTalkBuffer {
  private rows: RoomLine[] = [];
  add(at: string, text: string): void {
    const clean = text.replace(/\s+/g, " ").trim();
    if (!clean) return;
    const last = this.rows.at(-1);
    if (last && plain(clean).startsWith(plain(last.text))) { this.rows[this.rows.length - 1] = { at, text: clean }; return; }
    if (last && plain(last.text).startsWith(plain(clean))) return;
    this.rows.push({ at, text: clean });
    if (this.rows.length > MAX_LINES) this.rows.shift();
  }
  lines(): RoomLine[] { return [...this.rows]; }
}

/**
 * Session end: the room talk goes through the same fact path as FaceTime talk, and her turns with her companion (already
 * in the one companion memory) are summarized and extracted once by its compaction, whatever their count. Each spoken
 * event reaches the fact recorder by one path only (Part 5c). Never throws.
 */
export function saveSessionChildFacts(talk: RoomTalkBuffer, ids: { childId: string; companionId: string; sessionId: string }): Promise<void> {
  const room = saveChildFacts([], talk.lines(), ids)
    .catch((error: unknown) => console.error(` 🔴 [living-profile] [facts] [failed] child=${ids.childId} source=homework_session`, error));
  const turns = maybeCompactCompanionInteractionMemory({ childId: ids.childId, companionId: ids.companionId }, { minEvents: 1 })
    .catch((error: unknown) => console.error(` 🔴 [companion-memory] [session-end-compact] [failed] child=${ids.childId}`, error));
  return Promise.all([room, turns]).then(() => undefined);
}

const DIGEST_TOOL = "save_room_talk_digest";

export function roomTalkRequest(lines: RoomLine[]) {
  const heard = lines.map(row => `[${row.at.slice(11, 19)}] ${row.text}`).join("\n").slice(-MAX_CHARS);
  const quoteList = (description: string, extra: Record<string, unknown> = {}) => ({ type: "array", maxItems: 8, items: { type: "object", additionalProperties: false,
    properties: { quote: { type: "string", description: "Exact words copied from one line of what was heard, at most 15 words, nothing skipped or joined." }, shows: { type: "string", description }, ...extra }, required: ["quote", "shows", ...Object.keys(extra)] } });
  return {
    model: MODEL,
    max_tokens: 4000,
    system: "You read what a kiosk microphone heard beside a 9-year-old during her homework session, while her on-screen companion was minimized. Several people can be speaking: the child, her parents, her sister. Speech-to-text is rough. You write a short digest for her tutor, who plans her next lessons. An adult teaching beside her is the best evidence there is: keep what was tried and what she said or did next. Leave out anything said in frustration, by anyone, that teaches nothing; that she was upset or tired belongs in feelings, without the remark.",
    messages: [{ role: "user" as const, content: `What was heard, oldest first:\n${heard}\n\nCall ${DIGEST_TOOL} once.` }],
    tools: [{ name: DIGEST_TOOL, description: "Save the digest for her tutor.", input_schema: { type: "object" as const, additionalProperties: false, properties: {
      summary: { type: "string", description: "Two or three sentences: what happened at the table during the work." },
      adults_teaching: quoteList("What the adult tried: the idea, picture, example or question.", {
        she_did: { type: "string", description: "What she said or did right after, in a few words. Say so if it was not heard." },
        helps_answer: { type: "boolean",
        description: "True only when the adult gives or explains part of how to solve the problem she is working on: a number, letter, step or method. False for praise, encouragement, offers of a break, or talk about the app." } }),
      her_words: quoteList("What it shows about how she thinks about the work (her reasoning, questions, confusion)."),
      feelings: quoteList("How she, the child, felt about the work or Sunny. Her own words only, never what an adult said about her or about themselves."),
    }, required: ["summary", "adults_teaching", "her_words", "feelings"] } }],
    tool_choice: { type: "tool" as const, name: DIGEST_TOOL },
  };
}

async function summarizeWithHaiku(lines: RoomLine[]): Promise<RoomTalkDigestInput> {
  const message = await new Anthropic().messages.create(requestForModel(roomTalkRequest(lines)));
  const block = message.content.find(row => row.type === "tool_use" && row.name === DIGEST_TOOL) as { input?: unknown } | undefined;
  if (!block?.input || typeof block.input !== "object") throw new Error("room_talk_digest_missing");
  return { ...block.input as RoomTalkDigestInput, ...(message.stop_reason === "max_tokens" ? { cutOff: true } : {}) };
}

export function roomTalkDir(childId: string, opts: { rootDir?: string } = {}): string {
  return path.join(resolveChildContextDir(childId, { rootDir: opts.rootDir }), "room_talk");
}

/** Session end: one digest of the room talk, saved to her record. Nothing heard is nothing saved and no model call. */
export async function summarizeAndSaveRoomTalk(
  input: { childId: string; sessionId: string; lines: RoomLine[]; homeworkId?: string; summarize?: (lines: RoomLine[]) => Promise<RoomTalkDigestInput> },
  opts: { rootDir?: string } = {},
): Promise<RoomTalkDigest | undefined> {
  if (!input.lines.length) return undefined;
  const raw = await (input.summarize ?? summarizeWithHaiku)(input.lines);
  const heard = plain(input.lines.map(row => row.text).join(" "));
  let dropped = 0;
  const wasHeard = (text: string) => plain(text).length > 0 && heard.includes(plain(text));
  // A model may join two things said into one quote: then its longest sentence of four words or more that was really heard is kept.
  const keep = (rows: Quote[] | undefined) => (Array.isArray(rows) ? rows : []).flatMap(row => {
    const said = typeof row?.quote === "string" ? row.quote : "";
    const quote = wasHeard(said) ? said : said.split(/(?<=[.?!])\s+/).filter(part => plain(part).split(" ").length >= 4 && wasHeard(part)).sort((a, b) => plain(b).length - plain(a).length)[0];
    if (!quote) { dropped += 1; return []; }
    return [{ ...row, quote }];
  });
  const at = input.lines.at(-1)!.at;
  const digest: RoomTalkDigest = {
    id: `room:${crypto.createHash("sha256").update(`${input.childId}:${input.sessionId}`).digest("hex").slice(0, 16)}`,
    sessionId: input.sessionId, at, heardLines: input.lines.length, model: input.summarize ? "test" : MODEL,
    summary: String(raw.summary ?? "").slice(0, 800),
    herWords: keep(raw.her_words), adultsTeaching: keep(raw.adults_teaching), feelings: keep(raw.feelings), droppedQuotes: dropped, ...(raw.cutOff ? { cutOff: true as const } : {}),
  };
  if (raw.cutOff) console.warn(` 🎮 [room-talk] [digest] [cut-off] child=${input.childId} session=${input.sessionId} heard=${input.lines.length}`);
  const dir = roomTalkDir(input.childId, opts);
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, `${familyDay(at)}.ndjson`), `${JSON.stringify(digest)}\n`);
  console.log(` 🎮 [room-talk] [digest] [saved] child=${input.childId} session=${input.sessionId} heard=${input.lines.length} her_words=${digest.herWords.length} teaching=${digest.adultsTeaching.length} dropped_quotes=${dropped}`);
  try { addRoomHelp({ childId: input.childId, homeworkId: input.homeworkId, digest, lines: input.lines }, opts); }
  catch (error) { console.warn(` 🎮 [room-help] [unavailable] child=${input.childId} reason=${error instanceof Error ? error.message : String(error)}`); }
  return digest;
}

const HELP_WINDOW_MS = 120_000;

/**
 * Contract 65 (E1, Ila 11/28): an adult quote that helps with the answer marks this session's answers saved within two
 * minutes after it as assisted. Code finds when the quote was heard from the session's own lines; the model only says
 * whether the words help. Her own words never count. Nothing to mark is no write.
 */
export function addRoomHelp(input: { childId: string; homeworkId?: string; digest: RoomTalkDigest; lines: RoomLine[] }, opts: { rootDir?: string } = {}): number {
  const helping = input.digest.adultsTeaching.filter(row => row.helps_answer === true);
  if (!helping.length) return 0;
  const heardAt = helping.map(row => input.lines.find(line => plain(line.text).includes(plain(row.quote)))?.at).filter((value): value is string => Boolean(value)).map(value => Date.parse(value));
  if (!heardAt.length) return 0;
  const homeworkId = input.homeworkId ?? getChildChart(input.childId).learningCycle?.homeworkId;
  const cycle = homeworkId ? getLearningCycle(input.childId, homeworkId, opts) : null;
  if (!cycle || !homeworkId) return 0;
  const rows = cycle.observations.filter(row => row.assistance.status !== "assisted" && heardAt.some(t => {
    const answeredAt = Date.parse(row.observedAt);
    return answeredAt > t && answeredAt - t <= HELP_WINDOW_MS;
  })).map(row => ({ observationId: row.observationId, scaffold: "adult_in_room", addConfounds: [`adult_help_heard:${input.digest.id}`] }));
  if (!rows.length) {
    console.log(` 🎮 [room-help] [none] child=${input.childId} homework=${homeworkId} adult_help_lines=${heardAt.length}`);
    return 0;
  }
  transitionLearningCycle(input.childId, homeworkId, cycle.revision, { type: "observation_help_added", source: "room_talk_digest",
    reason: `An adult explained part of the answer in the room (${input.digest.id}); answers within two minutes after are helped.`, rows }, opts);
  console.log(` 🎮 [room-help] [marked] child=${input.childId} homework=${homeworkId} answers=${rows.length} adult_help_lines=${heardAt.length} digest=${input.digest.id}`);
  return rows.length;
}
