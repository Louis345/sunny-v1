import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expandJourneySequence } from "../shared/adventureBoardDefinition";

/**
 * Lab invariant (child session at the tutor door, December 2026): the companion kept telling the child to tap a warm-up
 * stop on an old board while she was at her hallway, then inside the tutor door's curtain and check. The human caught it
 * because the child kept looking for a game that was not on her screen and stopped trusting her companion. Logs showed
 * one screen report (hallway) and normal companion turns: every turn quietly carried a "Live board" block, built from
 * the plan whatever the screen showed, ending with "answer from this board only"; the lookUp tool returned the same
 * block, and the tutor door never reported its stages. The AI lab missed it because the board-authority test handed in
 * its own board screen report, so no test ever built a turn with the board OFF screen. Rule: board stops reach her
 * companion only when the kiosk reports that exact board (or one of its activities) on screen; a tutor check reports
 * only that it is open and how far along, never its questions or answers.
 */
const OLD_BOARD = "hw-lab:board:1";
const CURRENT_BOARD = "hw-lab:board:2";
const STOPS = ["Lantern Gnome Warm-Up", "Comet Chase Warm-Up", "Lantern Gnome Quest"];
const nodes = [
  { nodeId: "gnome", title: STOPS[0], role: "practice" },
  { nodeId: "comet", title: STOPS[1], role: "practice" },
  { nodeId: "quest", title: STOPS[2], role: "quest" },
];
const definition = expandJourneySequence({
  title: "Lantern Trail",
  opening: [],
  choice: {
    purpose: "Which warm-up do you want?",
    label: "Warm-Up Pick",
    options: [
      { id: "gnome", label: STOPS[0], hypothesis: "speed", nodeIds: ["gnome"] },
      { id: "comet", label: STOPS[1], hypothesis: "chase", nodeIds: ["comet"] },
    ],
  },
  closing: ["quest"],
  endpointLabel: "Finish",
}, nodes.map((node) => ({ id: node.nodeId, title: node.title })));
const board = (boardId: string, publishedAt: string) => ({ boardId, kind: "teaching", definition, predecessorBoardId: null, plannerDecisionId: null,
  evidenceIds: [], nodeIds: nodes.map((node) => node.nodeId), topologyHash: "h", publishedAt });
const cycle = {
  childId: "demo-child", homeworkId: "hw-lab", domain: "spelling", lifecycle: "board_ready", createdAt: "2026-01-01T00:00:00.000Z",
  boards: [board(OLD_BOARD, "2026-01-01T00:00:00.000Z"), board(CURRENT_BOARD, "2026-01-02T00:00:00.000Z")],
  nodes: nodes.map((node) => ({ ...node, state: "ready", artifactBinding: { validationStatus: "passed" } })),
  decisionHistory: [{ eventType: "theory_decided", experiment: { trying: "picture clues before sounds" } }],
};

vi.mock("../profiles/childChart", () => ({ getChildChart: () => ({ learningCycle: cycle, identity: { displayName: "Demo", ttsName: "Demo" } }) }));
vi.mock("./companionInteractionMemory", () => ({
  maybeCompactCompanionInteractionMemory: vi.fn(), recordCompanionInteractionEvent: vi.fn(),
  readCompanionInteractionEvents: () => [], readCompanionCareMemoryForPrompt: () => null,
}));

// The 12/19 shape: hallway, then the tutor door's curtain, its check, its score sheet, then the hallway again.
// Extra fields stand for what a careless kiosk might send (question text, items, answers); none may reach the companion.
const OFF_BOARD_SCREENS: Array<[string, Record<string, unknown>]> = [
  ["hallway", { screen: "hallway" }],
  ["tutor door glowing", { screen: "hallway", tutor: { stage: "door", door: "glowing" } }],
  ["tutor curtain", { screen: "tutor", tutor: { stage: "curtain" } }],
  ["tutor check", { screen: "tutor", tutor: { stage: "check", answered: 4, total: 10, prompt: "Round 46 to the nearest ten." },
    items: [{ prompt: "What is 7 x 8?", response: "56" }] }],
  ["tutor score sheet", { screen: "tutor", tutor: { stage: "score_sheet", rows: [{ prompt: "What is 7 x 8?", response: "54", correct: false }] } }],
  ["tutor waiting", { screen: "tutor", tutor: { stage: "waiting" } }],
  ["tutor lesson", { screen: "tutor", tutor: { stage: "lesson" } }],
  ["hallway again", { screen: "hallway" }],
  ["an older board on screen", { screen: "board", boardId: OLD_BOARD, boardTitle: "Lantern Trail" }],
];
const ITEM_TEXT = ["Round 46", "7 x 8", "56", "54"];

async function turnAndLookUp(raw: Record<string, unknown>, options: { homeworkId?: string } = { homeworkId: "hw-lab" }) {
  const { buildActivityCompanionContext, companionScreenReport } = await import("./urgentLearningSupport");
  const { normalizeScreenReport } = await import("./screenReport");
  const { boardPlace, lookUpForCompanion } = await import("./companionCoreTools");
  const report = normalizeScreenReport(raw);
  // The real builders, fed the way session-manager feeds them.
  const turn = buildActivityCompanionContext({ ...companionScreenReport(options, report), snapshot: null, childId: "demo-child",
    companionId: "Elli", presence: "summoned", childSpeech: "what do I do now?" });
  const session = { chartChildId: "demo-child", currentBoardSnapshot: null, options, screenReport: report, companion: { name: "Elli" }, sessionId: "lab" };
  const lookUp = lookUpForCompanion(boardPlace(session), { what: "tutor_plan" });
  return { report, turn, lookUp };
}

describe("her companion knows only the screen she is on", () => {
  beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); });
  afterEach(() => vi.restoreAllMocks());

  it.each(OFF_BOARD_SCREENS)("%s: no board stop, 'open now' or board order in her turn or in lookUp tutor_plan", async (_name, raw) => {
    const { turn, lookUp } = await turnAndLookUp(raw);
    expect(lookUp).not.toMatch(/could not read/i);
    for (const text of [turn, lookUp]) {
      for (const stop of STOPS) expect(text).not.toContain(stop);
      expect(text).not.toMatch(/open now/i);
      expect(text).not.toMatch(/answer from this board only/i);
    }
    // The tutor's plan stays available as history in lookUp (never pushed into the turn).
    expect(lookUp).toContain("picture clues before sounds");
  });

  it.each(OFF_BOARD_SCREENS.filter(([, raw]) => raw.tutor))("%s: the tutor door reports its stage, a fact her companion receives", async (_name, raw) => {
    const { report, turn } = await turnAndLookUp(raw);
    expect(report?.tutor?.stage).toBe((raw.tutor as { stage: string }).stage);
    expect(turn).toMatch(/tutor/i);
  });

  it("a check reports only that it is open and how far along, never its questions, items or answers", async () => {
    const [, check] = OFF_BOARD_SCREENS.find(([name]) => name === "tutor check")!;
    const [, sheet] = OFF_BOARD_SCREENS.find(([name]) => name === "tutor score sheet")!;
    const open = await turnAndLookUp(check);
    expect(open.report).toEqual({ screen: "tutor", tutor: { stage: "check", answered: 4, total: 10 } });
    expect(open.turn).toMatch(/4 of 10/);
    const done = await turnAndLookUp(sheet);
    expect(done.report).toEqual({ screen: "tutor", tutor: { stage: "score_sheet" } });
    for (const text of [open.turn, done.turn, JSON.stringify(open.report), JSON.stringify(done.report)]) {
      for (const item of ITEM_TEXT) expect(text).not.toContain(item);
    }
  });

  it("the current board on screen: its stops and next step are there (legitimate board facts stay)", async () => {
    const { turn, lookUp } = await turnAndLookUp({ screen: "board", boardId: CURRENT_BOARD, boardTitle: "Lantern Trail" });
    for (const text of [turn, lookUp]) {
      for (const stop of STOPS) expect(text).toContain(stop);
      expect(text).toMatch(/Next step:.*Warm-Up Pick/);
      expect(text).not.toMatch(/answer from this board only/i);
    }
  });

  it("a screen report counts in every mode, not only when a homework id is set", async () => {
    const { turn } = await turnAndLookUp({ screen: "tutor", tutor: { stage: "curtain" } }, {});
    expect(turn).toContain("[Screen: what the child sees, reported by the kiosk]");
    expect(turn).toMatch(/tutor/i);
  });
});
