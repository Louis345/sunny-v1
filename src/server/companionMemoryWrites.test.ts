import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LearningProfile } from "../context/schemas/learningProfile";
import {
  loadCompanionCarePlanForChart,
  saveCompanionCarePlan,
  type CompanionCareChartInput,
} from "../profiles/companionCarePlan";
import {
  maybeCompactCompanionInteractionMemory,
  readCompanionCareMemoryForPrompt,
  recordChildGivenCompanionName,
  recordCompanionGameResult,
  recordCompanionInteractionEvent,
} from "./companionInteractionMemory";
import { readLivingProfile, recordLivingFactsFromCall } from "./livingProfileFacts";

// Part 5a (12/16): memory writes never erase each other. A coin save, a nickname, a game result and a compaction can
// land in any order; each keeps what the others wrote. Invented child ids only (public repo).
const CHILD = "lab-wren";
const COMPANION = "elli";
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "memory-writes-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

const careDir = () => path.join(root, "src", "context", CHILD, "companion_care");
const careFile = () => path.join(careDir(), `${COMPANION}.json`);

function chartInput(): CompanionCareChartInput {
  return {
    childId: CHILD,
    links: { companionCareDir: careDir(), learningProfile: path.join(root, "src", "context", CHILD, "learning_profile.json") },
    companion: { presetId: COMPANION },
    learningProfile: { tamagotchi: undefined } as unknown as LearningProfile,
    economy: { coinBalance: 10 },
  };
}

function talk(questionText: string, minute: number) {
  recordCompanionInteractionEvent({ childId: CHILD, companionId: COMPANION, callSource: "showroom", relationshipState: "selected",
    eventType: "companion_talk_completed", questionText, companionText: "Tell me more!", commandCount: 0, visionUsed: false,
    createdAt: `2026-12-10T18:${String(minute).padStart(2, "0")}:00.000Z` }, { rootDir: root });
}

const summary = (extra: Record<string, unknown> = {}) => ({ lastSessionSummary: "They talked.", lastEmotionalMoment: "Happy.",
  relationshipFacts: [], favoriteMoments: [], companionSelfNotes: [], ...extra });

it("AC3: a coin save made from an earlier read keeps a nickname saved in between, and the nickname keeps the coins", () => {
  const stale = loadCompanionCarePlanForChart(chartInput(), { nowIso: "2026-12-10T18:00:00.000Z" }).plan;
  recordChildGivenCompanionName({ childId: CHILD, companionId: COMPANION, name: "Captain Sprout", kind: "nickname" }, { rootDir: root });
  saveCompanionCarePlan(chartInput(), { ...stale, economy: { ...stale.economy, coins: stale.economy.coins + 25 } });

  expect(readCompanionCareMemoryForPrompt(CHILD, COMPANION, { rootDir: root })?.childGivenNames?.map(row => row.name)).toEqual(["Captain Sprout"]);
  expect(loadCompanionCarePlanForChart(chartInput()).plan.economy.coins).toBe(35);
});

it("a compaction that waits on the summarizer keeps a nickname and a game result saved meanwhile", async () => {
  loadCompanionCarePlanForChart(chartInput(), { nowIso: "2026-12-10T18:00:00.000Z" });
  talk("I named my turtle Pebble", 1);
  talk("He likes lettuce", 2);
  talk("And he sleeps a lot", 3);
  const result = await maybeCompactCompanionInteractionMemory({ childId: CHILD, companionId: COMPANION }, { rootDir: root,
    summarize: async () => {
      recordChildGivenCompanionName({ childId: CHILD, companionId: COMPANION, name: "Pickle", kind: "nickname" }, { rootDir: root });
      recordCompanionGameResult({ childId: CHILD, companionId: COMPANION, activityId: "tic-tac-toe", result: "child_win" }, { rootDir: root });
      return summary({ relationshipFacts: ["Her turtle is Pebble."] });
    },
    extractFacts: async () => [] });

  expect(result.compacted).toBe(true);
  const memory = readCompanionCareMemoryForPrompt(CHILD, COMPANION, { rootDir: root })!;
  expect(memory.childGivenNames?.map(row => row.name)).toEqual(["Pickle"]);
  expect(memory.gameRecord?.["tic-tac-toe"]?.childWins).toBe(1);
  expect(memory.relationshipFacts).toContain("Her turtle is Pebble.");
});

it("two compactions for the same child and companion at once: only one runs", async () => {
  loadCompanionCarePlanForChart(chartInput(), { nowIso: "2026-12-10T18:00:00.000Z" });
  talk("I like kites", 1); talk("Red ones", 2); talk("Big ones", 3);
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const summarize = async () => { calls += 1; await gate; return summary(); };
  const first = maybeCompactCompanionInteractionMemory({ childId: CHILD, companionId: COMPANION }, { rootDir: root, summarize, extractFacts: async () => [] });
  const second = maybeCompactCompanionInteractionMemory({ childId: CHILD, companionId: COMPANION }, { rootDir: root, summarize, extractFacts: async () => [] });
  release();
  const results = await Promise.all([first, second]);
  expect(calls).toBe(1);
  expect(results.map(row => row.compacted).sort()).toEqual([false, true]);
  expect(results.find(row => !row.compacted)).toMatchObject({ reason: "in_flight" });
});

it("AC5: compaction never deletes or caps facts, moments or notes (more than 8 kept)", async () => {
  loadCompanionCarePlanForChart(chartInput(), { nowIso: "2026-12-10T18:00:00.000Z" });
  const facts = Array.from({ length: 10 }, (_, index) => `Fact number ${index + 1}.`);
  talk("one", 1); talk("two", 2); talk("three", 3);
  await maybeCompactCompanionInteractionMemory({ childId: CHILD, companionId: COMPANION }, { rootDir: root,
    summarize: async () => summary({ relationshipFacts: facts.slice(0, 8), companionSelfNotes: ["Brave.", "Funny.", "Curious."] }), extractFacts: async () => [] });
  talk("four", 4); talk("five", 5); talk("six", 6);
  await maybeCompactCompanionInteractionMemory({ childId: CHILD, companionId: COMPANION }, { rootDir: root,
    summarize: async () => summary({ relationshipFacts: facts.slice(8), companionSelfNotes: ["Patient."] }), extractFacts: async () => [] });

  const memory = readCompanionCareMemoryForPrompt(CHILD, COMPANION, { rootDir: root })!;
  expect(memory.relationshipFacts).toEqual(facts);
  expect(memory.companionSelfNotes).toEqual(["Brave.", "Funny.", "Curious.", "Patient."]);
});

it("AC6: one fact id clash skips only that fact; every other fact the tool returned is kept (all 8)", () => {
  const events = Array.from({ length: 8 }, (_, index) => ({ id: `turn-${index}`, createdAt: `2026-12-10T18:0${index}:00.000Z`, questionText: `I really like thing${index} a lot` }));
  const fact = (index: number, statement = `She likes thing${index}.`) =>
    ({ topic: `thing${index}`, kind: "like", statement, quote: `I really like thing${index}`, speaker: "child" });
  expect(recordLivingFactsFromCall({ childId: CHILD, companionId: COMPANION, events, proposed: [fact(0)] })).toBe(1);

  const log = vi.spyOn(console, "log");
  const kept = recordLivingFactsFromCall({ childId: CHILD, companionId: COMPANION, events,
    proposed: [fact(0, "She likes thing0 very much."), ...Array.from({ length: 7 }, (_, index) => fact(index + 1))] });
  expect(kept).toBe(7);
  expect(readLivingProfile(CHILD)!.current.map(row => row.topic).sort()).toEqual(Array.from({ length: 8 }, (_, index) => `thing${index}`));
  // Part 5c: the reworded fact from an already-used spoken event is now dropped before the write (already_extracted);
  // the per-fact try that skipped an id clash stays as the last guard.
  expect(log.mock.calls.flat().join("\n")).toMatch(/\[living-profile\] \[fact\] \[(skipped|dropped)\].*topic="thing0"/);
});

it("a care save is atomic: a write that dies half way leaves the saved plan whole", () => {
  const plan = loadCompanionCarePlanForChart(chartInput(), { nowIso: "2026-12-10T18:00:00.000Z" }).plan;
  const before = fs.readFileSync(careFile(), "utf8");
  const realWrite = fs.writeFileSync;
  vi.spyOn(fs, "writeFileSync").mockImplementationOnce(((file: fs.PathOrFileDescriptor, data: string) => {
    realWrite(file, String(data).slice(0, 20));
    throw new Error("disk_full");
  }) as typeof fs.writeFileSync);
  expect(() => saveCompanionCarePlan(chartInput(), { ...plan, economy: { ...plan.economy, coins: 99 } })).toThrow("disk_full");
  expect(fs.readFileSync(careFile(), "utf8")).toBe(before);
});

it("a corrupt care file is kept aside and logged loudly, never silently replaced by a starter plan", () => {
  fs.mkdirSync(careDir(), { recursive: true });
  fs.writeFileSync(careFile(), '{"economy":{"coins":4');
  const error = vi.spyOn(console, "error");
  loadCompanionCarePlanForChart(chartInput(), { nowIso: "2026-12-10T18:00:00.000Z" });
  expect(error.mock.calls.flat().join("\n")).toMatch(/\[companion-care\] \[read\] \[corrupt\]/);
  const kept = fs.readdirSync(careDir()).filter(name => name.includes(".corrupt-"));
  expect(kept).toHaveLength(1);
  expect(fs.readFileSync(path.join(careDir(), kept[0]), "utf8")).toBe('{"economy":{"coins":4');
});
