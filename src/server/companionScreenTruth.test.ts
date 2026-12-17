import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Lab invariant (human catch, December 2026): the child was on her board with no activity open and told her companion
 * she was sad. The per-turn context still said "the problem she has open: spell <word>" from a remembered, closed item,
 * and code wrote help rows (pace "help", item help, an "activity_help" memory row) only because she had summoned her
 * companion. Why the human caught it: the parent knew she was on the board, just talking. Why the logs did not: each
 * piece was logged (screen=board, help noted) but nothing compared them. Why the lab missed it: the two conditions were
 * only tested apart: a board report with no saved contract (screenReport.test.ts), and a saved contract with no board
 * report (companionProblemText.test.ts). These tests put them together.
 */
const BOARD_ID = "hw-lab:board:1";
const item = (id: string, word: string) => ({ domain: "spelling", id, wordId: `w-${word}`, word, constructId: `spelling:${word}`,
  lineage: { measurementRole: "practice" }, response: { mode: "spelling_letters", acceptedForms: [word], caseSensitive: false } });
const mathItem = { id: "p1", prompt: "What is 12 + 9?", lineage: { measurementRole: "practice" }, response: { mode: "numeric", expected: 21 } };
const cycle = {
  childId: "mina-lab", homeworkId: "hw-lab", domain: "spelling", lifecycle: "board_ready", createdAt: "2026-11-06T00:00:00.000Z",
  boards: [{ boardId: BOARD_ID, kind: "teaching", predecessorBoardId: null, plannerDecisionId: null, evidenceIds: [],
    nodeIds: ["radar", "sum"], topologyHash: "h", publishedAt: "2026-11-06T00:00:00.000Z" }],
  nodes: [
    { nodeId: "radar", title: "Word Radar", role: "baseline", state: "ready", evidenceIds: [], openingScreen: { purpose: "Hidden recall" },
      artifactBinding: { validationStatus: "passed", contractFingerprint: "f" },
      evidenceContract: { spellingItems: { "i-lantern": item("i-lantern", "lantern"), "i-meadow": item("i-meadow", "meadow") } } },
    { nodeId: "sum", title: "Sum Sprint", role: "practice", state: "ready", evidenceIds: [], openingScreen: { purpose: "Adding" },
      artifactBinding: { validationStatus: "passed", contractFingerprint: "f2" }, evidenceContract: { itemContracts: { p1: mathItem } } },
  ],
  observations: [],
  decisionHistory: [{ eventType: "theory_decided", decisionId: "d1", createdAt: "2026-11-06T00:00:00.000Z", reason: "lab",
    experiment: { trying: "Short hidden-recall rounds.", why: "lab", conclusionOnLast: "lab" } }],
};
const homework = { pending: null, activeByDomain: {}, selectedDomain: "spelling", cyclesDir: "", currentFile: "",
  waterfall: { current: { homeworkId: "hw-lab", testDate: "2026-11-13" }, activeByDomain: {} } };
vi.mock("../profiles/childChart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../profiles/childChart")>()),
  getChildChart: () => ({ learningCycle: cycle, homework }),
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

const snapshot = (nodeId: string, itemId: string) => ({ childId: "mina-lab", sessionId: "s1", nodeId, itemId, game: "word-radar",
  targetIsSpeakable: true, answerVisibility: "hidden", allowedActivities: [], updatedAt: "2026-11-08T15:00:00.000Z" }) as never;

afterEach(() => { vi.clearAllMocks(); });

async function sessionHarness(input: { childId: string; nodeId: string; itemId: string; report: unknown }) {
  const { SessionManager } = await import("./session-manager");
  const { normalizeScreenReport } = await import("./screenReport");
  const session = Object.create(SessionManager.prototype) as Pick<InstanceType<typeof SessionManager>, "setCompanionPresence" | "recordCompanionHelpTurn">
    & { mathDiscoverySupport: { supportIds: string[] } };
  Object.assign(session, {
    chartChildId: input.childId, sessionId: "s1", options: { homeworkId: "hw-lab" }, companion: { name: "Elli" },
    companionPresence: "collapsed", companionInteractionMode: "activity_help", send: vi.fn(),
    currentBoardSnapshot: snapshot(input.nodeId, input.itemId), screenReport: normalizeScreenReport(input.report),
    mathDiscoverySupport: { homeworkId: "hw-lab", nodeId: input.nodeId, itemId: input.itemId, artifactHash: "f2", supportIds: [] as string[] },
  });
  return session;
}

describe("the board means the board: a remembered item is not open", () => {
  it("sends no open problem, test goal or tutor plan, and writes no help, while the board shows no activity", async () => {
    const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
    const { normalizeScreenReport } = await import("./screenReport");
    const { gamePaceFacts } = await import("./gamePace");
    const { takeCompanionHelpItemIds } = await import("./companionItemHelp");
    const memory = await import("./companionInteractionMemory");
    const onBoard = normalizeScreenReport({ screen: "board", boardId: BOARD_ID, boardTitle: "Lantern Trail" });

    const context = buildActivityCompanionContext({ childId: "mina-lab", companionId: "Elli", presence: "summoned",
      childSpeech: "Elli, I'm sad today.", snapshot: snapshot("radar", "i-lantern"), screenReport: onBoard });
    expect(context).toContain("No activity is open");
    expect(context).not.toContain("[The problem she has open");
    expect(context).not.toMatch(/Spell the word|lantern/);
    expect(context).not.toContain("[What Sunny can see]");
    expect(context).not.toContain("Her goal is to spell these words on her own by the school test.");
    expect(context).not.toContain("[Her tutor's plan");
    expect(context).not.toMatch(/This stop, "Word Radar"/);
    // Building the context never writes to her learning record.
    expect(gamePaceFacts("mina-lab", "radar")).toBe("");
    expect(takeCompanionHelpItemIds("mina-lab", "radar")).toEqual([]);

    // The full turn, through the session: summoning on the board and talking is not help, and is filed as conversation.
    const session = await sessionHarness({ childId: "mina-lab", nodeId: "radar", itemId: "i-lantern", report: { screen: "board", boardId: BOARD_ID } });
    session.setCompanionPresence("summoned", "voice");
    session.recordCompanionHelpTurn("Elli, I'm sad today.", "I'm here. Want to tell me about it?");
    expect(gamePaceFacts("mina-lab", "radar")).toBe("");
    expect(takeCompanionHelpItemIds("mina-lab", "radar")).toEqual([]);
    expect(vi.mocked(memory.recordCompanionInteractionEvent)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(memory.recordCompanionInteractionEvent).mock.calls[0]![0].callSource).not.toBe("activity_help");
  });

  it("does not mark a remembered math item assisted when she summons her companion on the board", async () => {
    const session = await sessionHarness({ childId: "tavi-lab", nodeId: "sum", itemId: "p1", report: { screen: "board", boardId: BOARD_ID } });
    session.setCompanionPresence("summoned", "voice");
    expect(session.mathDiscoverySupport.supportIds).toEqual([]);
  });
});

describe("honesty guard: an open activity still records help", () => {
  it("notes help on the open item and pace, and marks the open math item assisted", async () => {
    const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
    const { normalizeScreenReport } = await import("./screenReport");
    const { gamePaceFacts } = await import("./gamePace");
    const { takeCompanionHelpItemIds } = await import("./companionItemHelp");
    const memory = await import("./companionInteractionMemory");
    const open = { screen: "activity", boardId: BOARD_ID, nodeId: "radar", activityTitle: "Word Radar" };
    const context = buildActivityCompanionContext({ childId: "rio-lab", companionId: "Elli", presence: "summoned",
      snapshot: snapshot("radar", "i-lantern"), screenReport: normalizeScreenReport(open) });
    expect(context).toContain(`[The problem she has open, as Sunny saved it]\n"Spell the word "lantern""`);
    // Part 6: the tutor plan is one lookUp away, never pushed, even with the activity open.
    expect(context).not.toContain("[Her tutor's plan");

    const session = await sessionHarness({ childId: "rio-lab", nodeId: "radar", itemId: "i-lantern", report: open });
    session.setCompanionPresence("summoned", "voice");
    session.recordCompanionHelpTurn("How do I spell it?", "Listen to the first sound.");
    expect(gamePaceFacts("rio-lab", "radar")).toMatch(/help asked 1 time\b/);
    expect(takeCompanionHelpItemIds("rio-lab", "radar")).toEqual(["i-lantern"]);
    expect(vi.mocked(memory.recordCompanionInteractionEvent)).toHaveBeenCalledTimes(1);

    const math = await sessionHarness({ childId: "rio-lab", nodeId: "sum", itemId: "p1", report: { ...open, nodeId: "sum" } });
    math.setCompanionPresence("summoned", "voice");
    expect(math.mathDiscoverySupport.supportIds).toHaveLength(1);
  });

  it("files a reply to an activity-help turn (after a read-aloud) as activity help while that activity is open", async () => {
    const memory = await import("./companionInteractionMemory");
    const session = await sessionHarness({ childId: "rio-lab", nodeId: "radar", itemId: "i-lantern",
      report: { screen: "activity", boardId: BOARD_ID, nodeId: "radar" } });
    session.setCompanionPresence("summoned", "read_instruction");
    session.recordCompanionHelpTurn("Read it again?", "Sure.");
    expect(vi.mocked(memory.recordCompanionInteractionEvent).mock.calls[0]![0].callSource).toBe("activity_help");
  });

  it("keeps today's behavior when the session has no screen report", async () => {
    const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
    const context = buildActivityCompanionContext({ childId: "noreport-lab", companionId: "Elli", presence: "summoned",
      snapshot: snapshot("radar", "i-lantern") });
    expect(context).toContain("[The problem she has open, as Sunny saved it]");
  });
});

describe("no companion-facing text says listed items are the only things that exist", () => {
  it("board snapshot, live board and call prompt describe what is on her board, not what exists", async () => {
    const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
    const { normalizeScreenReport } = await import("./screenReport");
    const { buildCurrentBoardSnapshotContext } = await import("./currentBoardSnapshot");
    const { buildShowroomTalkSystemPrompt } = await import("./companionShowroomTalk");
    const texts = [
      buildCurrentBoardSnapshotContext(snapshot("radar", "i-lantern")),
      buildActivityCompanionContext({ childId: "mina-lab", companionId: "Elli", presence: "summoned", snapshot: null,
        screenReport: normalizeScreenReport({ screen: "board", boardId: BOARD_ID }) }),
      buildShowroomTalkSystemPrompt({ companionId: "elli", companionName: "Elli", showroomTheme: "garden", personality: "warm", mode: "video_call" }),
    ];
    expect(texts[1]).toContain("[Live board");
    for (const text of texts) {
      expect(text).not.toMatch(/only ones that exist|only activities listed here exist|only .{0,40} that exist/i);
    }
  });
});

// Part 1b: a stale snapshot left in the "response" phase made a summon on the board count as a spelling help request,
// and a reply as spelling support on a word that was not open. Both now need the spelling activity on screen.
describe("a summon on the board is not a spelling help request", () => {
  async function spellingHarness(report: unknown) {
    const session = await sessionHarness({ childId: "juno-lab", nodeId: "radar", itemId: "i-lantern", report });
    const assessment = { instrument: "recall_check", nodeId: "radar", homeworkId: "hw-lab", itemId: "i-lantern", word: "lantern",
      artifactHash: "f", audioDelivered: true, supportIds: [] as string[], lettersVisible: false, audioPlaybacks: 1 };
    const recordSpellingEngagement = vi.fn();
    Object.assign(session, { spellingAssessment: assessment, recordSpellingEngagement, mathDiscoverySupport: undefined,
      currentBoardSnapshot: { ...(snapshot("radar", "i-lantern") as object), phase: "response" } });
    return { session, assessment, recordSpellingEngagement };
  }
  it("counts neither the summon nor a spelled-out reply while the board shows no activity", async () => {
    const { session, assessment, recordSpellingEngagement } = await spellingHarness({ screen: "board", boardId: BOARD_ID });
    session.setCompanionPresence("summoned", "voice");
    session.recordCompanionHelpTurn("Elli, guess what?", "It starts with l, a, n.");
    expect(recordSpellingEngagement).not.toHaveBeenCalled();
    expect(assessment.supportIds).toEqual([]);
  });
  it("still counts both while the spelling activity is open", async () => {
    const { session, assessment, recordSpellingEngagement } = await spellingHarness({ screen: "activity", boardId: BOARD_ID, nodeId: "radar" });
    session.setCompanionPresence("summoned", "voice");
    session.recordCompanionHelpTurn("How do I spell it?", "It starts with l, a, n.");
    expect(recordSpellingEngagement).toHaveBeenCalledWith(assessment, "help_requests", expect.any(String));
    expect(assessment.supportIds).toHaveLength(1);
  });
});

// Review S1 (12/16 branch): with no screen report yet (session start, reconnect) or an unconfirmed one (loading, a board
// not yet published), every help write was skipped, so a hinted answer was saved as hers. Hiding the open problem from
// the prompt is right; losing help is not. An unknown screen with a live item counts help; the board does not.
describe("an unknown screen still records help on a live item", () => {
  for (const [label, report] of [["no report yet", null], ["loading", { screen: "loading" }],
    ["an unpublished board", { screen: "activity", boardId: "hw-lab:board:9", nodeId: "radar" }]] as const) {
    it(`counts help and pace with ${label}`, async () => {
      const { gamePaceFacts } = await import("./gamePace");
      const { takeCompanionHelpItemIds } = await import("./companionItemHelp");
      const child = `s1-${label.replace(/\W+/g, "-")}`;
      const session = await sessionHarness({ childId: child, nodeId: "radar", itemId: "i-lantern", report });
      session.setCompanionPresence("summoned", "voice");
      session.recordCompanionHelpTurn("How do I spell it?", "Listen to the first sound.");
      expect(takeCompanionHelpItemIds(child, "radar")).toEqual(["i-lantern"]);
      expect(gamePaceFacts(child, "radar")).toMatch(/help asked 1 time\b/);
    });
  }
  it("marks the open math item assisted when she summons her companion before the first screen report", async () => {
    const math = await sessionHarness({ childId: "s1-math", nodeId: "sum", itemId: "p1", report: null });
    math.setCompanionPresence("summoned", "voice");
    expect(math.mathDiscoverySupport.supportIds).toHaveLength(1);
  });
  it("still hides the open problem from the prompt while the screen is unknown", async () => {
    const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
    const context = buildActivityCompanionContext({ childId: "s1-prompt", companionId: "Elli", presence: "summoned",
      snapshot: snapshot("radar", "i-lantern"), screenReport: null });
    expect(context).not.toContain("[The problem she has open");
  });
  it("records no help on a closed item while the screen is unknown", async () => {
    const { takeCompanionHelpItemIds } = await import("./companionItemHelp");
    const session = await sessionHarness({ childId: "s1-closed", nodeId: "radar", itemId: "i-lantern", report: null });
    Object.assign(session, { currentBoardSnapshot: { ...(snapshot("radar", "i-lantern") as object), phase: "complete" } });
    session.setCompanionPresence("summoned", "voice");
    session.recordCompanionHelpTurn("How do I spell it?", "Listen to the first sound.");
    expect(takeCompanionHelpItemIds("s1-closed", "radar")).toEqual([]);
  });
});
