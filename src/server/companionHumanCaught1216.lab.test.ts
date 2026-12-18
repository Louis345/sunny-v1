import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

/**
 * Lab invariant: the 12/16 scene, replayed whole (one companion everywhere, Part 7). Fictional child and pets only.
 *
 * A child was on her board with no activity open. Sunny still remembered a closed spelling item. She summoned her
 * companion, said she was sad, then asked about her own named pets, while an adult talked nearby. Her companion was told
 * a closed word was "open", denied her pets, steered her back to work, and code saved the sadness as game data, the talk
 * as activity help, and an adult's words as her own fact.
 * - Why the human caught it: the parent held the whole moment at once: it was a test of personal talk, she was on the
 *   board, the names were her real pets in Sunny, and the adult's words were not hers.
 * - Why the logs did not: each piece was logged on its own (screen=board, help noted, signal recorded, fact recorded),
 *   and nothing compared them. "Help written while no activity is open" was never checked.
 * - Why the lab missed it: every condition was tested apart (a board report with no saved contract, a contract with no
 *   board report, pets on one surface, one fact path at a time). No replay drove one session through the full scene and
 *   checked, together, what the model was handed and what was saved. This file does.
 */
const CHILD = "lab-marlo";
const NAMED_PETS = ["Pickle Moon", "Captain Waffle", "Noodle Star", "Sir Bramble"];
const ADULT_LINE = "She just needs a snack, she adores strawberry jam.";
const SAD = "Elli, I'm sad. Can you help me feel better?";
const WHICH = "Which one is sleepier, Captain Waffle or Pickle Moon?";
const BOARD_ID = "hw-marlo:board:1";

const { stream, compact, extract, childSignal } = vi.hoisted(() => ({ stream: vi.fn(), compact: vi.fn(), extract: vi.fn(), childSignal: vi.fn() }));
vi.mock("ai", async original => ({ ...(await original<typeof import("ai")>()), streamText: stream }));
vi.mock("@ai-sdk/anthropic", () => ({ anthropic: () => "synthetic-model", createAnthropic: () => () => "synthetic-model" }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: compact }; } }));
vi.mock("../agents/elli/tools/generateToolDocs", async original => ({ ...(await original<typeof import("../agents/elli/tools/generateToolDocs")>()), ALL_TOOLS: {} }));
vi.mock("./childFactExtractor", async original => ({ ...(await original<object>()), extractChildFactsWithHaiku: extract }));
vi.mock("../engine/childSignals", async original => ({ ...(await original<typeof import("../engine/childSignals")>()), recordChildSignal: childSignal }));

// A closed spelling item with a real saved contract, a tutor plan and a test date: all real, none of it on her screen.
const item = (id: string, word: string) => ({ domain: "spelling", id, wordId: `w-${word}`, word, constructId: `spelling:${word}`,
  lineage: { measurementRole: "fresh_checkpoint" }, response: { mode: "spelling_letters", acceptedForms: [word], caseSensitive: false } });
const cycle = {
  childId: CHILD, homeworkId: "hw-marlo", domain: "spelling", lifecycle: "board_ready", createdAt: "2026-12-14T00:00:00.000Z",
  boards: [{ boardId: BOARD_ID, kind: "teaching", predecessorBoardId: null, plannerDecisionId: null, evidenceIds: [], nodeIds: ["radar"], topologyHash: "h", publishedAt: "2026-12-14T00:00:00.000Z" }],
  nodes: [{ nodeId: "radar", title: "Word Radar", role: "baseline", state: "ready", evidenceIds: [], openingScreen: { purpose: "Hidden recall" },
    artifactBinding: { validationStatus: "passed", contractFingerprint: "f" },
    evidenceContract: { spellingItems: { "i-harbor": item("i-harbor", "harbor"), "i-meadow": item("i-meadow", "meadow") } } }],
  observations: [],
  academicTheory: { hypothesis: "PLANNER-HYPOTHESIS: she drops the second vowel." },
  decisionHistory: [{ eventType: "theory_decided", decisionId: "d1", createdAt: "2026-12-14T00:00:00.000Z", reason: "lab",
    experiment: { trying: "TUTOR-TRYING: short hidden-recall rounds.", why: "lab", conclusionOnLast: "lab" } }],
};
const homework = { pending: null, selectedDomain: "spelling", cyclesDir: "", currentFile: "",
  activeByDomain: { spelling: { homeworkId: "hw-marlo", weekOf: "2026-12-14", testDate: "2031-03-07", wordList: [], generatedAt: "", nodes: [] } },
  waterfall: { current: { homeworkId: "hw-marlo", testDate: "2031-03-07" }, activeByDomain: {} } };
const den = { creatures: [
  { creatureId: "lumipuff", nickname: "Pickle Moon", named: true }, { creatureId: "glowmoth", nickname: "Captain Waffle", named: true },
  { creatureId: "emberleaf", nickname: "Noodle Star", named: true }, { creatureId: "frostkit", nickname: "Sir Bramble", named: true },
  { creatureId: "dewbun", nickname: "Dew" },
].map(pet => ({ bond: 40, caughtAt: "2026-12-10T15:00:00.000Z", ...pet })), sidekickId: null };

const scene = vi.hoisted(() => ({ carePlan: undefined as unknown }));
vi.mock("../profiles/childChart", async original => {
  const real = await original<typeof import("../profiles/childChart")>();
  const getChildChart = (childId: string, opts?: never) => {
    const chart = (real.getChildChart as (id: string, o?: unknown) => object)(childId, opts);
    if (childId !== CHILD || (opts && "department" in (opts as object))) return chart;
    return new Proxy(chart, { get: (target, key) => key === "learningCycle" ? cycle : key === "homework" ? homework
      : key === "companionCare" ? { ...(Reflect.get(target, key) as object), plan: scene.carePlan } : Reflect.get(target, key) });
  };
  return { ...real, getChildChart };
});

import { buildSessionPrompt } from "../agents/prompts";
import { createStarterCompanionCarePlan } from "../engine/companionCareEngine";
import { runCompanionResponseForSession } from "./companion-response-runner";
import { readCompanionInteractionEvents, recordCompanionInteractionEvent } from "./companionInteractionMemory";
import { takeCompanionHelpItemIds } from "./companionItemHelp";
import { gamePaceFacts } from "./gamePace";
import { readLivingProfile } from "./livingProfileFacts";
import { RoomTalkBuffer, saveSessionChildFacts } from "./roomTalk";
import { normalizeScreenReport } from "./screenReport";
import { createSessionContext } from "./session-context";
import { TurnStateMachine } from "./session-state";
import { SessionManager } from "./session-manager";

let root: string;
const contextDir = () => path.join(root, "src/context", CHILD);
const TRAITS = { activityTraitModel: { word_radar: { help: 0 } } };
const settle = () => new Promise(resolve => setTimeout(resolve, 30));

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lab-1216-"));
  vi.stubEnv("ADVENTURE_MAP", "true");
  vi.stubEnv("SUNNY_RUNTIME_CONFIG", JSON.stringify({ subject: "homework", sessionMode: "real", childId: CHILD, homeworkDomain: "spelling", previewMode: "off", nodeAccess: "normal", voiceMode: "normal" }));
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(root, "src/context"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  fs.mkdirSync(path.join(contextDir(), "companion_care"), { recursive: true });
  fs.writeFileSync(path.join(contextDir(), "learning_profile.json"), JSON.stringify(TRAITS));
  scene.carePlan = { ...createStarterCompanionCarePlan({ childId: CHILD, companionId: "elli" }), creatures: { den } };
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterAll(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

/** The kiosk session, through SessionManager's real presence, board-context, toolkit and help-recording methods. */
async function boardSession() {
  const proto = SessionManager.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
  const s: any = {
    ctx: createSessionContext({ childName: CHILD, sessionType: "homework", chartChildId: CHILD }),
    sessionId: "lab-session", chartChildId: CHILD, companionPresence: "collapsed", companionInteractionMode: "activity_help",
    options: { homeworkId: "hw-marlo" }, conversationHistory: [], gamePendingRevision: null,
    // On her board, no activity open (screen report: board, node none) ...
    screenReport: normalizeScreenReport({ screen: "board", boardId: BOARD_ID, boardTitle: "Lantern Trail" }),
    // ... while the session still remembers the closed spelling item and a math item from earlier.
    currentBoardSnapshot: { childId: CHILD, sessionId: "lab-session", nodeId: "radar", itemId: "i-harbor", game: "word-radar", phase: "response",
      targetIsSpeakable: true, answerVisibility: "hidden", spellingTarget: "harbor", spellingSupportMode: "stimulus_only", allowedActivities: [], updatedAt: "2026-12-16T15:00:00.000Z" },
    spellingAssessment: { instrument: "check", nodeId: "radar", homeworkId: "hw-marlo", itemId: "i-harbor", word: "harbor", artifactHash: "f", audioDelivered: true,
      supportIds: [] as string[], lettersVisible: false, audioPlaybacks: 1 },
    mathDiscoverySupport: { homeworkId: "hw-marlo", nodeId: "radar", itemId: "i-harbor", artifactHash: "f", supportIds: [] as string[] },
    recordSpellingEngagement: vi.fn(),
    send: vi.fn(), recordDebugEvent: vi.fn(), recordDebugError: vi.fn(), recordDebugTranscript: vi.fn(), recordGameTrace: vi.fn(),
    flushPendingRoundComplete: vi.fn(), handleEndOfTurn: vi.fn(async () => {}), handleToolCall: vi.fn(),
    companionBridge: { companionAct: vi.fn(), expressCompanion: vi.fn() },
    ttsBridge: { beginPlayback: vi.fn(), connect: vi.fn(async () => {}), sendText: vi.fn(), finish: vi.fn(async () => {}), stop: vi.fn(),
      setSpeechRate: vi.fn(async (speed: number) => ({ speed })), getSpeechRate: () => 1 },
  };
  s.companion = { name: "Elli", systemPrompt: await buildSessionPrompt(CHILD as never, path.resolve(__dirname, "../companions/elli.md"), "A synthetic saved assignment is available.", [], "homework", {}) };
  s.turnSM = new TurnStateMachine(text => s.ttsBridge.sendText(text), vi.fn());
  for (const name of ["setCompanionPresence", "buildCurrentBoardContextForTurn", "buildAgentToolkit", "recordCompanionHelpTurn", "recordCompanionReplySupport", "companionHelpTarget", "noteCompanionHelpSpoken",
    "resetCompanionDispositionAfterSpeech", "applyCompanionDispositionAfterSpeech", "clearHeldCompanionEagerTranscript", "recordCompanionTruthContradictions"])
    if (typeof proto[name] === "function") s[name] = proto[name]!.bind(s);
  return s;
}

/** The mocked model: replies in words; on a turn, may also call one of the tools it was handed (executed for real). */
type ToolCall = { name: string; input: Record<string, unknown> };
const toolResults: Array<{ name: string; result: unknown }> = [];
function model(words: string, call?: ToolCall) {
  stream.mockImplementationOnce((request: { tools: Record<string, { execute: (input: unknown, opts: unknown) => Promise<unknown> }> }) => ({
    fullStream: (async function* () {
      if (call) toolResults.push({ name: call.name, result: await request.tools[call.name]!.execute(call.input, {}) });
      yield { type: "text-delta", text: words };
    })(),
    finishReason: Promise.resolve("stop"), usage: Promise.resolve(undefined),
  }));
}

it("the 12/16 scene: the model is handed the truth, the five tools, and nothing is saved as work or as hers that was not", async () => {
  // An earlier video call: she told another companion about one of her pets.
  recordCompanionInteractionEvent({ childId: CHILD, companionId: "hikari", callSource: "showroom", relationshipState: "selected", eventType: "companion_talk_completed",
    questionText: "Captain Waffle hides under my blanket when it thunders", companionText: "Aww, brave little thing.", commandCount: 0, visionUsed: false,
    createdAt: "2026-12-14T18:00:00.000Z" }, { rootDir: root });
  compact.mockResolvedValue({ content: [{ type: "tool_use", name: "save_companion_memory_summary",
    input: { lastSessionSummary: "They talked.", lastEmotionalMoment: "Sad, then calmer.", relationshipFacts: [], favoriteMoments: [], companionSelfNotes: [] } }] });
  // The fact extractor (a model) claims the adult's line was the child's.
  extract.mockImplementation(async ({ events }: { events: Array<{ questionText: string }> }) =>
    events.some(event => event.questionText.includes("strawberry jam"))
      ? [{ topic: "food", kind: "like", judgment: "new", statement: "She adores strawberry jam.", quote: "she adores strawberry jam", speaker: "child" }] : []);

  const s = await boardSession();
  // Turn 1: she summons her companion and says she is sad. The model answers in words and notes the feeling.
  s.setCompanionPresence("summoned", "voice");
  model("Oh, I'm right here with you. Do you want to tell me what made you sad?",
    { name: "note", input: { kind: "about_her", text: "She said she feels sad today.", herWords: "I'm sad", feeling: true } });
  await runCompanionResponseForSession(s, SAD, "user");
  // Turn 2: she asks about two of her pets. The model looks up what she said before, on another companion's call.
  model("Captain Waffle, I think. Remember how he hides under your blanket when it thunders?",
    { name: "lookUp", input: { what: "her_words", query: "Captain Waffle" } });
  await runCompanionResponseForSession(s, WHICH, "user");
  // Turn 3: an adult talks about her in the room; the room mic hears it as the next line.
  model("A snack sounds nice.");
  await runCompanionResponseForSession(s, ADULT_LINE, "user");
  // Session end: the room talk (hers and the adult's, mixed) goes through the fact path.
  await settle();
  const room = new RoomTalkBuffer();
  room.add("2026-12-16T15:01:00.000Z", SAD);
  room.add("2026-12-16T15:02:00.000Z", WHICH);
  room.add("2026-12-16T15:03:00.000Z", ADULT_LINE);
  await saveSessionChildFacts(room, { childId: CHILD, companionId: "Elli", sessionId: "lab-session" });
  await settle();

  // ---- What the model was handed, every turn ----
  expect(stream).toHaveBeenCalledTimes(3);
  for (const [request] of stream.mock.calls as Array<[{ messages: Array<{ content: unknown }>; tools: Record<string, unknown> }]>) {
    const text = JSON.stringify(request.messages);
    // The board, not the remembered closed item, and no work pushed at her.
    expect(text).toContain("No activity is open");
    expect(text).not.toContain("[The problem she has open");
    expect(text).not.toMatch(/Spell the word|harbor|Authoritative spelling target/);
    expect(text).not.toMatch(/\[Her tutor's plan|TUTOR-TRYING|PLANNER-HYPOTHESIS/);
    expect(text).not.toMatch(/\[Her spelling goal\]|2031-03-07/);
    // Every pet she named, from her den.
    for (const name of NAMED_PETS) expect(text).toContain(name);
    // One persona: her friend first; no lines that steer her back to work or say listed things are all that exist.
    expect(text).toContain("**With her.** You're her friend first");
    expect(text).not.toMatch(/only ones that exist|dare back into the work|\bTutoring\b/);
    // At most five tools, with lookUp and note, and none of the retired record tools.
    const tools = Object.keys(request.tools);
    expect(tools.length, tools.join(",")).toBeLessThanOrEqual(5);
    expect(tools).toEqual(expect.arrayContaining(["lookUp", "note"]));
    for (const retired of ["recordChildSignal", "recordProductIssue", "recallAboutHer", "keepTimeOnSideTalk", "rememberWhatChildCallsMe"]) expect(tools).not.toContain(retired);
  }

  // ---- What was saved ----
  // No game data from a feeling: no child-signal row, no activity-trait change.
  expect(childSignal).not.toHaveBeenCalled();
  expect(fs.existsSync(path.join(contextDir(), "child_signals"))).toBe(false);
  expect(JSON.parse(fs.readFileSync(path.join(contextDir(), "learning_profile.json"), "utf8"))).toEqual(TRAITS);
  // No help of any kind: no item help note, no pace help, no math item assisted, no spelling help request.
  expect(takeCompanionHelpItemIds(CHILD, "radar")).toEqual([]);
  expect(gamePaceFacts(CHILD, "radar")).toBe("");
  expect(s.mathDiscoverySupport.supportIds).toEqual([]);
  expect(s.spellingAssessment.supportIds).toEqual([]);
  expect(s.recordSpellingEngagement).not.toHaveBeenCalled();
  // Every turn reached the one memory, filed as conversation, not activity help.
  const turns = readCompanionInteractionEvents(CHILD, "elli", { rootDir: root });
  expect(turns.map(turn => turn.questionText)).toEqual([SAD, WHICH, ADULT_LINE]);
  for (const turn of turns) expect(turn.callSource).toBe("conversation");
  // The feeling is a fact about her, noted by her companion.
  const facts = readLivingProfile(CHILD)?.history ?? [];
  expect(facts).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "feeling", statement: "She said she feels sad today.", speaker: "companion_observation", screen: "board" })]));
  expect(facts.find(fact => fact.kind === "feeling")).not.toHaveProperty("itemId");
  // The adult's words in the room are never saved as hers.
  expect(facts.filter(fact => fact.speaker === "caller_child")).toEqual([]);
  const jam = facts.filter(fact => /strawberry jam/i.test(fact.statement));
  expect(jam.length).toBeGreaterThan(0);
  for (const fact of jam) expect(fact.speaker).toBe("unknown");
  expect(extract).toHaveBeenCalled();

  // ---- One memory: a different companion's call is one lookUp away ----
  const lookUp = toolResults.find(row => row.name === "lookUp");
  expect(String(lookUp?.result)).toContain("Captain Waffle hides under my blanket when it thunders");
  expect(String(lookUp?.result)).toContain("hikari");
});
