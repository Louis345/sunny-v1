import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { roomTalkRequest, RoomTalkBuffer, summarizeAndSaveRoomTalk } from "./roomTalk";
import { readChildEvidenceSection } from "../profiles/childEvidence";

// Human-caught 2026-11-23 (Ila, board 14): with Elli minimized she said "six steps to four... four steps to five closer
// closer to fifty", her best evidence of the night, and code sent it only to the server console. The Planner knew it
// only because a person wrote it into a teaching note. Why logs did not help: the words were logged, never saved to her
// record. Why the lab missed it: no test asked where minimized speech goes. Now the room talk is kept for the session
// and a cheap model writes one digest at the end, with quotes checked against what was heard.
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

it("keeps one line per thing said: a transcript that grows as she talks replaces its shorter self", () => {
  const buffer = new RoomTalkBuffer();
  buffer.add("2026-11-23T22:35:10Z", "Five...");
  buffer.add("2026-11-23T22:35:17Z", "Five... so six steps to four four four steps to five closer closer to fifty.");
  buffer.add("2026-11-23T22:35:20Z", "Five... so six steps to four four four steps to five closer closer to fifty.");
  buffer.add("2026-11-23T22:35:36Z", "The dollar money model.");
  expect(buffer.lines().map(row => row.text)).toEqual(["Five... so six steps to four four four steps to five closer closer to fifty.", "The dollar money model."]);
});

it("saves a digest to her record at session end, with only quotes that were really heard, and the Planner can read it", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "room-talk-")); roots.push(rootDir);
  fs.mkdirSync(path.join(rootDir, "src/context/lab-ila"), { recursive: true });
  const buffer = new RoomTalkBuffer();
  buffer.add("2026-11-23T22:35:17Z", "Five... so six steps to four four four steps to five closer closer to fifty.");
  buffer.add("2026-11-23T22:35:44Z", "The dollar money model. It was halfway. Like, halfway, do the... what do I do?");
  const summarize = vi.fn(async () => ({
    summary: "She reasoned about which house was closer; an adult used money to explain halfway.",
    her_words: [{ quote: "closer to fifty", shows: "She judged 'closer' by counting steps." }, { quote: "I invented this", shows: "not heard" }],
    adults_teaching: [{ quote: "It was halfway", what: "An adult explained halfway with money." }],
    feelings: [],
  }));
  const saved = await summarizeAndSaveRoomTalk({ childId: "lab-ila", sessionId: "s1", lines: buffer.lines(), summarize }, { rootDir });
  expect(summarize).toHaveBeenCalledTimes(1);
  expect(saved?.herWords.map(row => row.quote)).toEqual(["closer to fifty"]);
  expect(saved?.droppedQuotes).toBe(1);
  const rows = readChildEvidenceSection("room_talk", { childId: "lab-ila", asOf: "2026-12-01T00:00:00Z", rootDir }) as Array<Record<string, unknown>>;
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows[0])).toContain("closer to fifty");
  expect(JSON.stringify(rows[0])).not.toContain("I invented this");
});

it("an empty session calls no model and saves nothing", async () => {
  const summarize = vi.fn();
  expect(await summarizeAndSaveRoomTalk({ childId: "lab-ila", sessionId: "s2", lines: [], summarize }, { rootDir: os.tmpdir() })).toBeUndefined();
  expect(summarize).not.toHaveBeenCalled();
});

it("the Planner's question shows the session digest and her quotes beside her words", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "room-talk-planner-")); roots.push(rootDir);
  fs.mkdirSync(path.join(rootDir, "src/context/lab-ila"), { recursive: true });
  const buffer = new RoomTalkBuffer();
  buffer.add("2026-11-23T22:35:17Z", "Five... so six steps to four four four steps to five closer closer to fifty.");
  await summarizeAndSaveRoomTalk({ childId: "lab-ila", sessionId: "s1", lines: buffer.lines(),
    summarize: async () => ({ summary: "She counted steps on the hill.", her_words: [{ quote: "closer to fifty", shows: "closer by counting" }], adults_teaching: [], feelings: [] }) }, { rootDir });
  const { conceptSignalSection } = await import("../engine/conceptSignal");
  const cycle = { childId: "lab-ila", homeworkId: "hw", createdAt: "2026-11-20T00:00:00Z", nodes: [], observations: [], decisionHistory: [] } as never;
  const section = conceptSignalSection(cycle, { rootDir });
  expect(section.text).toContain("What the kiosk mic heard at the table while her companion was minimized");
  expect(section.text).toContain('she: "closer to fifty"');
  expect(section.evidenceIds.some(id => id.startsWith("room:"))).toBe(true);
});

// 2026-12-28, human-caught: an adult taught beside a child for half an hour and the digest held none of it. The model's
// answer stopped at its 900-token limit after her words, so every field behind them was missing. The log printed the
// 900 and nothing read it; the lab only ever used a stand-in summary, never the real request.
it("asks for the teaching with room for a long session: what the adult tried, and what she did next", () => {
  const request = roomTalkRequest([{ at: "2026-12-28T21:20:00Z", text: "Which shelf is the blue book on?" }]);
  expect(request.max_tokens).toBeGreaterThanOrEqual(4000);
  const schema = request.tools[0]!.input_schema as unknown as { properties: Record<string, { items?: { required: string[]; properties: Record<string, unknown> } }> };
  expect(schema.properties.adults_teaching!.items!.required).toEqual(["quote", "shows", "she_did", "helps_answer"]);
  expect(Object.keys(schema.properties).indexOf("adults_teaching")).toBeLessThan(Object.keys(schema.properties).indexOf("her_words"));
  expect(JSON.stringify(schema.properties.feelings)).toContain("never what an adult said");
  expect(request.system).toMatch(/leave out.*(frustrat|upset)/i);
});

it("a digest the model did not finish says so in the log and in the record", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); vi.spyOn(console, "log").mockImplementation(() => {});
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "room-talk-cut-")); roots.push(rootDir);
  const saved = await summarizeAndSaveRoomTalk({ childId: "lab-child", sessionId: "s1", lines: [{ at: "2026-12-28T21:20:00Z", text: "Two, four, six." }],
    summarize: async () => ({ summary: "Folding.", her_words: [], cutOff: true }) as never }, { rootDir });
  expect(saved).toMatchObject({ cutOff: true, adultsTeaching: [] });
  expect(warn.mock.calls.flat().join(" ")).toContain("[room-talk] [digest] [cut-off]");
});

it("the Planner reads what the adult tried, and what she did next", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "room-talk-teach-")); roots.push(rootDir);
  fs.mkdirSync(path.join(rootDir, "src/context/lab-child"), { recursive: true });
  await summarizeAndSaveRoomTalk({ childId: "lab-child", sessionId: "s1", lines: [{ at: "2026-12-28T21:20:00Z", text: "Fold the paper into four equal parts." }],
    summarize: async () => ({ summary: "Folding paper.", her_words: [], feelings: [], adults_teaching: [
      { quote: "Fold the paper into four equal parts", shows: "showed quarters with paper", she_did: "folded it into three", helps_answer: true }] }) }, { rootDir });
  const { conceptSignalSection } = await import("../engine/conceptSignal");
  const text = conceptSignalSection({ childId: "lab-child", homeworkId: "hw", createdAt: "2026-12-20T00:00:00Z", nodes: [], observations: [], decisionHistory: [] } as never, { rootDir }).text;
  expect(text).toContain('an adult: "Fold the paper into four equal parts" (showed quarters with paper; she then: folded it into three)');
});

it("a quote that joins two things said keeps the longest sentence really heard; one never heard is still dropped", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "room-talk-join-")); roots.push(rootDir);
  const quote = (text: string) => ({ quote: text, shows: "", she_did: "", helps_answer: false });
  const saved = await summarizeAndSaveRoomTalk({ childId: "lab-child", sessionId: "s1", lines: [{ at: "2026-12-28T21:20:00Z", text: "Start at the left edge." }, { at: "2026-12-28T21:21:00Z", text: "Yes. Okay. Now fold the paper in half." }],
    summarize: async () => ({ summary: "", her_words: [], feelings: [], adults_teaching: [quote("Start at the left edge. Now fold the paper in half."), quote("Yes. You never listen to me.")] }) }, { rootDir });
  expect(saved?.adultsTeaching.map(row => row.quote)).toEqual(["Now fold the paper in half."]);
  expect(saved?.droppedQuotes).toBe(1);
});
