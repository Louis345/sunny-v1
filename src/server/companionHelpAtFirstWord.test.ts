import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Review M1 (12/16 branch): help on the open item was written only after the reply completed. A barge-in, a stale turn
 * (the game moved on) or a slow turn whose answer was saved first left a spoken hint unrecorded, so the hinted answer
 * was saved as her own. Help target is fixed when the turn starts; it is written when the first word is spoken.
 * Fictional child and items only.
 */
const { stream } = vi.hoisted(() => ({ stream: vi.fn() }));
vi.mock("ai", async original => ({ ...(await original<typeof import("ai")>()), streamText: stream }));
vi.mock("@ai-sdk/anthropic", () => ({ anthropic: () => "synthetic-model", createAnthropic: () => () => "synthetic-model" }));

const BOARD_ID = "hw-m1:board:1";
const mathItem = (id: string, prompt: string, expected: number) => ({ id, prompt, lineage: { measurementRole: "practice" }, response: { mode: "numeric", expected } });
const cycle = {
  childId: "pip-lab", homeworkId: "hw-m1", domain: "math", lifecycle: "board_ready", createdAt: "2026-11-06T00:00:00.000Z",
  boards: [{ boardId: BOARD_ID, kind: "teaching", predecessorBoardId: null, plannerDecisionId: null, evidenceIds: [],
    nodeIds: ["sum"], topologyHash: "h", publishedAt: "2026-11-06T00:00:00.000Z" }],
  nodes: [{ nodeId: "sum", title: "Sum Sprint", role: "practice", state: "ready", evidenceIds: [], openingScreen: { purpose: "Adding" },
    artifactBinding: { validationStatus: "passed", contractFingerprint: "f" },
    evidenceContract: { itemContracts: { p3: mathItem("p3", "What is 7 x 8?", 56), p4: mathItem("p4", "What is 6 x 9?", 54) } } }],
  observations: [], decisionHistory: [],
};
vi.mock("../profiles/childChart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../profiles/childChart")>()),
  getChildChart: () => ({ learningCycle: cycle, homework: { waterfall: { current: { homeworkId: "hw-m1" }, activeByDomain: {} }, activeByDomain: {} } }),
}));
vi.mock("./companionInteractionMemory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./companionInteractionMemory")>()),
  maybeCompactCompanionInteractionMemory: vi.fn().mockResolvedValue(undefined),
  recordCompanionInteractionEvent: vi.fn(),
  readCompanionCareMemoryForPrompt: () => null,
}));
vi.mock("../utils/runtimeMode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/runtimeMode")>()),
  shouldPersistSessionData: () => true,
}));

afterEach(() => { vi.clearAllMocks(); });

/** A model stream that speaks `first`, runs `between` (the world moving on), then speaks `rest` unless aborted. */
function provider(first: string[], between: () => void, rest: string[]) {
  stream.mockImplementation((args: { abortSignal?: AbortSignal }) => ({
    fullStream: (async function* () {
      for (const text of first) yield { type: "text-delta", text };
      await new Promise(resolve => setImmediate(resolve));
      between();
      await new Promise(resolve => setImmediate(resolve));
      if (args.abortSignal?.aborted) { const error = new Error("aborted"); error.name = "AbortError"; throw error; }
      for (const text of rest) yield { type: "text-delta", text };
    })(), finishReason: Promise.resolve("stop"),
  }));
}

async function session(childId: string) {
  const { SessionManager } = await import("./session-manager");
  const { TurnStateMachine } = await import("./session-state");
  const { normalizeScreenReport } = await import("./screenReport");
  const { runCompanionResponseForSession } = await import("./companion-response-runner");
  const s: any = Object.create(SessionManager.prototype);
  Object.assign(s, {
    sessionId: "s-m1", chartChildId: childId, companion: { name: "Elli", systemPrompt: "You are Elli." },
    companionPresence: "summoned", companionInteractionMode: "activity_help", options: { homeworkId: "hw-m1" },
    screenReport: normalizeScreenReport({ screen: "activity", boardId: BOARD_ID, nodeId: "sum" }),
    currentBoardSnapshot: { childId, sessionId: "s-m1", nodeId: "sum", itemId: "p3", phase: "playing", game: "sum-sprint",
      answerVisibility: "hidden", allowedActivities: [], updatedAt: "2026-11-08T15:00:00.000Z" },
    conversationHistory: [], gamePendingRevision: null, companionResponseTurnId: 0,
    send: vi.fn(), recordDebugEvent: vi.fn(), recordDebugError: vi.fn(), recordDebugTranscript: vi.fn(),
    flushPendingRoundComplete: vi.fn(), handleEndOfTurn: vi.fn(async () => {}),
    ttsBridge: { beginPlayback: vi.fn(), connect: vi.fn(async () => {}), sendText: vi.fn(), finish: vi.fn(async () => {}), stop: vi.fn() },
    buildCurrentBoardContextForTurn: () => "", buildAgentToolkit: () => ({}),
  });
  s.turnSM = new TurnStateMachine(() => {}, vi.fn());
  s.run = (message: string, source: "user" | "system" = "user") => runCompanionResponseForSession(s, message, source);
  return s;
}

const helpIds = async (childId: string) => (await import("./companionItemHelp")).takeCompanionHelpItemIds(childId, "sum");
const pace = async (childId: string) => (await import("./gamePace")).gamePaceFacts(childId, "sum");

describe("M1: a spoken hint is help on the item open when she asked", () => {
  it("records help on the original item when she barges in after the first spoken words", async () => {
    const s = await session("pip-barge");
    provider(["Think of 7 groups "], () => { s.companionResponseTurnId++; s.currentAbort?.abort(); }, ["of 8."]);
    await s.run("Elli, what's 7 times 8?");
    expect(await helpIds("pip-barge")).toEqual(["p3"]);
    expect(await pace("pip-barge")).toMatch(/help asked 1 time\b/);
  });

  it("keeps help on the original item when the game opens the next item mid-reply", async () => {
    const s = await session("pip-moved");
    provider(["Think of 7 groups "], () => { s.currentBoardSnapshot = { ...s.currentBoardSnapshot, itemId: "p4" }; }, ["of 8."]);
    await s.run("Elli, what's 7 times 8?");
    expect(await helpIds("pip-moved")).toEqual(["p3"]);
  });

  it("is already recorded when the game saves her answer before a slow turn ends", async () => {
    const s = await session("pip-slow");
    let takenMidTurn: string[] = [];
    provider(["Think of 7 groups "], () => { void helpIds("pip-slow").then(ids => { takenMidTurn = ids; }); }, ["of 8."]);
    await s.run("Elli, what's 7 times 8?");
    expect(takenMidTurn).toEqual(["p3"]);
  });

  it("records no help when no word was spoken", async () => {
    const s = await session("pip-quiet");
    provider([], () => { s.companionResponseTurnId++; s.currentAbort?.abort(); }, ["of 8."]);
    await s.run("Elli, what's 7 times 8?");
    expect(await helpIds("pip-quiet")).toEqual([]);
    expect(await pace("pip-quiet")).toBe("");
  });

  it("saves her interrupted turn to companion memory (Part 5d)", async () => {
    const memory = await import("./companionInteractionMemory");
    const s = await session("pip-memory");
    provider(["Think of 7 groups "], () => { s.companionResponseTurnId++; s.currentAbort?.abort(); }, ["of 8."]);
    await s.run("Elli, what's 7 times 8?");
    expect(vi.mocked(memory.recordCompanionInteractionEvent)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(memory.recordCompanionInteractionEvent).mock.calls[0]![0]).toMatchObject({
      questionText: "Elli, what's 7 times 8?", companionText: "Think of 7 groups ", callSource: "activity_help" });
  });
});
