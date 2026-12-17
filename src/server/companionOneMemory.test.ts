import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LearningProfile } from "../context/schemas/learningProfile";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { loadCompanionCarePlanForChart, saveCompanionCarePlan, type CompanionCareChartInput } from "../profiles/companionCarePlan";
import {
  maybeCompactCompanionInteractionMemory,
  readCompanionCareMemoryForPrompt,
  readCompanionInteractionEvents,
  recordChildGivenCompanionName,
  recordCompanionGameResult,
  recordCompanionInteractionEvent,
} from "./companionInteractionMemory";
import { importCompanionMemory } from "./companionMemoryImport";
import { lookUpForCompanion, type CompanionPlace } from "./companionCoreTools";
import { recordActivityCompanionHelp } from "./urgentLearningSupport";

// Part 5b (12/16): one memory for every companion. Every turn, summary, name and game result is a row in her chart;
// each companion keeps its own view, and every companion can read what she told any of them. Invented children only.
const CHILD = "lab-wren";
const SIBLING = "lab-fern";
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "one-memory-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

const contextDir = (childId = CHILD) => path.join(root, "src", "context", childId);
const chartTypes = (childId = CHILD) => { const db = openChart(childId); try { return exportEvents(db).map(event => event.type); } finally { db.close(); } };
const callTurn = (childId: string, companionId: string, questionText: string, minute: number) =>
  recordCompanionInteractionEvent({ childId, companionId, callSource: "showroom", relationshipState: "selected", eventType: "companion_talk_completed",
    questionText, companionText: "Really? Tell me more!", commandCount: 0, visionUsed: false, createdAt: `2026-12-10T18:${String(minute).padStart(2, "0")}:00.000Z` }, { rootDir: root });

function chartInput(): CompanionCareChartInput {
  return { childId: CHILD, links: { companionCareDir: path.join(contextDir(), "companion_care"), learningProfile: path.join(contextDir(), "learning_profile.json") },
    companion: { presetId: "elli" }, learningProfile: { tamagotchi: undefined } as unknown as LearningProfile, economy: { coinBalance: 0 } };
}

it("AC1: every companion-memory write is a chart row; no companion code writes memory into a JSON file", async () => {
  const plan = loadCompanionCarePlanForChart(chartInput(), { nowIso: "2026-12-10T18:00:00.000Z" }).plan;
  callTurn(CHILD, "hikari", "My hamster is called Biscuit", 1);
  callTurn(CHILD, "hikari", "He eats carrots", 2);
  callTurn(CHILD, "hikari", "And he runs at night", 3);
  recordCompanionGameResult({ childId: CHILD, companionId: "hikari", activityId: "tic-tac-toe", result: "draw" }, { rootDir: root });
  recordChildGivenCompanionName({ childId: CHILD, companionId: "hikari", name: "Star Pilot", kind: "role" }, { rootDir: root });
  await maybeCompactCompanionInteractionMemory({ childId: CHILD, companionId: "hikari" }, { rootDir: root, extractFacts: async () => [],
    summarize: async () => ({ lastSessionSummary: "Hamster talk.", lastEmotionalMoment: "Proud.", relationshipFacts: ["Her hamster is Biscuit."], favoriteMoments: [], companionSelfNotes: [] }) });
  saveCompanionCarePlan(chartInput(), { ...plan, economy: { ...plan.economy, coins: 5 } });

  expect(fs.existsSync(path.join(contextDir(), "companion_interactions"))).toBe(false);
  expect(fs.existsSync(path.join(contextDir(), "companion_relationships"))).toBe(false);
  const care = JSON.parse(fs.readFileSync(path.join(contextDir(), "companion_care", "elli.json"), "utf8"));
  expect(care).not.toHaveProperty("memory");
  expect(fs.readdirSync(path.join(contextDir(), "companion_care"))).toEqual(["elli.json"]);
  expect(new Set(chartTypes())).toEqual(new Set(["companion.turn", "companion.game_result", "companion.name_given", "companion.memory_summarized"]));
  expect(readCompanionCareMemoryForPrompt(CHILD, "hikari", { rootDir: root })).toMatchObject({
    relationshipFacts: ["Her hamster is Biscuit."], childGivenNames: [expect.objectContaining({ name: "Star Pilot", kind: "role" })],
    gameRecord: { "tic-tac-toe": expect.objectContaining({ played: 1, draws: 1 }) } });
});

function writeOldFiles() {
  const ledger = path.join(contextDir(), "companion_interactions");
  fs.mkdirSync(ledger, { recursive: true });
  const row = (id: string, companionId: string, questionText: string, createdAt: string, callSource = "showroom") => JSON.stringify({ type: "companion_interaction_event", version: 1, id,
    childId: CHILD, companionId, callSource, relationshipState: "selected", eventType: "companion_talk_completed", questionText, companionText: "Wow!", commandCount: 0, visionUsed: false, createdAt });
  fs.writeFileSync(path.join(ledger, "2026-11-01.ndjson"), [row("companion_interaction_aaa", "elli", "I have a kite", "2026-11-01T17:00:00.000Z"),
    row("companion_interaction_bbb", "hikari", "My kite is red", "2026-11-01T17:05:00.000Z"), "{not json"].join("\n") + "\n");
  fs.writeFileSync(path.join(ledger, "2026-11-02.ndjson"), row("companion_interaction_ccc", "elli", "Spelling is hard today", "2026-11-02T17:00:00.000Z", "activity_help") + "\n");
  const facts = Array.from({ length: 10 }, (_, index) => `Old fact ${index + 1}.`);
  fs.mkdirSync(path.join(contextDir(), "companion_care"), { recursive: true });
  fs.writeFileSync(path.join(contextDir(), "companion_care", "elli.json"), JSON.stringify({ version: 1, childId: CHILD, companionId: "elli", economy: { coins: 40 },
    memory: { firstMetAt: "2026-10-01T12:00:00.000Z", lastSessionSummary: "Kites.", relationshipFacts: facts, companionSelfNotes: ["Kind."],
      childGivenNames: [{ name: "Sunny Bun", kind: "nickname", givenAt: "2026-10-05T12:00:00.000Z" }, { name: "Coach", kind: "role", givenAt: "2026-10-06T12:00:00.000Z" }],
      gameRecord: { "tic-tac-toe": { played: 3, childWins: 2, companionWins: 1, draws: 0, lastPlayedAt: "2026-10-20T12:00:00.000Z", currentStreak: 1 } },
      lastCompanionInteractionCompactedAt: "2026-11-01T17:00:00.000Z", lastCompanionInteractionId: "companion_interaction_aaa", interactionSummaryRevision: 4 },
    updatedAt: "2026-11-01T18:00:00.000Z" }));
  fs.mkdirSync(path.join(contextDir(), "companion_relationships"), { recursive: true });
  fs.writeFileSync(path.join(contextDir(), "companion_relationships", "hikari.json"), JSON.stringify({ version: 1, childId: CHILD, companionId: "hikari",
    memory: { firstMetAt: "2026-10-10T12:00:00.000Z", lastSessionSummary: "Red kite.", relationshipFacts: ["She flies kites."] }, updatedAt: "2026-11-01T18:00:00.000Z" }));
  return facts;
}

const snapshot = () => Object.fromEntries(["companion_interactions", "companion_care", "companion_relationships"].flatMap(sub =>
  fs.readdirSync(path.join(contextDir(), sub)).map(name => [`${sub}/${name}`, fs.readFileSync(path.join(contextDir(), sub, name), "utf8")])));

it("AC2: the import moves every old turn, summary, name and game record into her chart, loses nothing, changes no file, and is safe to re-run", () => {
  const facts = writeOldFiles();
  const before = snapshot();
  const log = vi.spyOn(console, "log");

  expect(importCompanionMemory(CHILD, { rootDir: root })).toEqual({ found: 7, written: 7 });
  expect(log.mock.calls.flat().join("\n")).toMatch(/\[companion-memory\] \[import\] \[ok\] child=lab-wren events=7/);
  expect(importCompanionMemory(CHILD, { rootDir: root })).toEqual({ found: 7, written: 0 });
  expect(snapshot()).toEqual(before);

  const turns = readCompanionInteractionEvents(CHILD, null, { rootDir: root });
  expect(turns.map(turn => [turn.id, turn.companionId, turn.questionText, turn.surface, turn.heardBy])).toEqual([
    ["companion_interaction_aaa", "elli", "I have a kite", "call", "call"],
    ["companion_interaction_bbb", "hikari", "My kite is red", "call", "call"],
    ["companion_interaction_ccc", "elli", "Spelling is hard today", "homework", "room_mic"],
  ]);
  const elli = readCompanionCareMemoryForPrompt(CHILD, "elli", { rootDir: root })!;
  expect(elli).toMatchObject({ firstMetAt: "2026-10-01T12:00:00.000Z", lastSessionSummary: "Kites.", relationshipFacts: facts, companionSelfNotes: ["Kind."],
    gameRecord: { "tic-tac-toe": expect.objectContaining({ played: 3, childWins: 2 }) }, lastCompanionInteractionCompactedAt: "2026-11-01T17:00:00.000Z", interactionSummaryRevision: 4 });
  expect(elli.childGivenNames?.map(row => row.name)).toEqual(["Sunny Bun", "Coach"]);
  expect(readCompanionCareMemoryForPrompt(CHILD, "hikari", { rootDir: root })).toMatchObject({ lastSessionSummary: "Red kite.", relationshipFacts: ["She flies kites."] });

  // A game after the move counts on top of the imported record.
  recordCompanionGameResult({ childId: CHILD, companionId: "elli", activityId: "tic-tac-toe", result: "child_win" }, { rootDir: root });
  expect(readCompanionCareMemoryForPrompt(CHILD, "elli", { rootDir: root })!.gameRecord!["tic-tac-toe"]).toMatchObject({ played: 4, childWins: 3, currentStreak: 2 });
});

it("AC4: a homework turn with no board snapshot, companion not summoned, still reaches the one memory (heard by the room mic)", () => {
  recordActivityCompanionHelp({ childId: CHILD, companionId: "elli", userMessage: "I'm sad today", companionText: "I'm here with you.",
    snapshot: null, presence: "minimized" as never, mode: "conversation" as never, activityOnScreen: false, sessionId: "session-1" });
  expect(readCompanionInteractionEvents(CHILD, "elli", { rootDir: root })).toEqual([expect.objectContaining({
    questionText: "I'm sad today", surface: "homework", heardBy: "room_mic", sessionId: "session-1", callSource: "conversation" })]);
});

const place = (childId: string, companionId: string): CompanionPlace => ({ childId, companionId, surface: "board", heardBy: "room_mic", persist: false, rootDir: root } as CompanionPlace);

it("A5: companion B finds what she told companion A on a call and in homework; a sibling's words never appear", () => {
  callTurn(CHILD, "hikari", "My hamster is called Biscuit", 1);
  recordActivityCompanionHelp({ childId: CHILD, companionId: "elli", userMessage: "Biscuit the hamster bit me", companionText: "Ouch!",
    snapshot: null, presence: "summoned" as never, mode: "conversation" as never, activityOnScreen: false });
  callTurn(SIBLING, "elli", "My hamster is called Pepper", 2);

  const found = lookUpForCompanion(place(CHILD, "matilda"), { what: "her_words", query: "hamster" });
  expect(found).toContain("My hamster is called Biscuit");
  expect(found).toContain("Biscuit the hamster bit me");
  expect(found).not.toContain("Pepper");
  expect(lookUpForCompanion(place(SIBLING, "elli"), { what: "her_words", query: "hamster" })).not.toContain("Biscuit");
});

it("first contact needs no file: a companion she has never met has no memory until a row exists, and reading creates nothing", () => {
  expect(readCompanionCareMemoryForPrompt(CHILD, "elli", { rootDir: root })).toBeUndefined();
  expect(fs.existsSync(contextDir())).toBe(false);
});
