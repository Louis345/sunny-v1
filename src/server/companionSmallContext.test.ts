import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStarterCompanionCarePlan } from "../engine/companionCareEngine";

/**
 * Lab invariant (child session, 12/16): on her board, the child told her companion she was sad, and the companion
 * pivoted to a spelling word.
 * - Why the human caught it: the parent heard a friend answer sadness with schoolwork.
 * - Why the logs did not: every turn logged a normal reply; nothing measured what the turn carried.
 * - Why the lab missed it: tests checked that work blocks were PRESENT (tutor plan, test goal, school results, today's
 *   play, pace); none checked that a turn about her stayed small. Every turn carried a stack of work facts next to a
 *   small "who she is" block.
 * Part 6: each turn is persona + who she is + where she is + safety/hearing + recent messages. Work detail is one
 * lookUp away. In an open activity, the measurement rules code must enforce stay always on.
 */
const BOARD_ID = "hw-juniper:board:1";
const item = (id: string, word: string) => ({ domain: "spelling", id, wordId: `w-${word}`, word, constructId: `spelling:${word}`,
  lineage: { measurementRole: "fresh_checkpoint" }, response: { mode: "spelling_letters", acceptedForms: [word], caseSensitive: false } });
const cycle = {
  childId: "lab-juniper", homeworkId: "hw-juniper", domain: "spelling", lifecycle: "board_ready", createdAt: "2026-12-14T00:00:00.000Z",
  assignment: { title: "Spelling list 9" },
  boards: [{ boardId: BOARD_ID, kind: "teaching", predecessorBoardId: null, plannerDecisionId: null, evidenceIds: [],
    nodeIds: ["radar"], topologyHash: "h", publishedAt: "2026-12-14T00:00:00.000Z" }],
  nodes: [{ nodeId: "radar", title: "Word Radar", role: "baseline", state: "ready", evidenceIds: [], openingScreen: { purpose: "Hidden recall" },
    focus: "long vowels", artifactBinding: { validationStatus: "passed", contractFingerprint: "f" },
    evidenceContract: { spellingItems: { "i-lantern": item("i-lantern", "lantern"), "i-meadow": item("i-meadow", "meadow") } } }],
  observations: [],
  academicTheory: { hypothesis: "PLANNER-HYPOTHESIS: she drops the second vowel in long words." },
  decisionHistory: [{ eventType: "theory_decided", decisionId: "d1", createdAt: "2026-12-14T00:00:00.000Z", reason: "lab",
    experiment: { trying: "TUTOR-TRYING: two short hidden-recall rounds.", why: "lab", conclusionOnLast: "lab" } }],
};
const homework = { pending: null, selectedDomain: "spelling", cyclesDir: "", currentFile: "",
  activeByDomain: {
    spelling: { homeworkId: "hw-juniper", weekOf: "2026-12-14", testDate: "2026-12-18", wordList: [], generatedAt: "", nodes: [] },
    math: { homeworkId: "hw-juniper-math", weekOf: "2026-12-14", testDate: "2026-12-19", wordList: [], generatedAt: "", nodes: [] },
  },
  waterfall: { current: { homeworkId: "hw-juniper", testDate: "2026-12-18" }, activeByDomain: {} } };
const carePlan = {
  ...createStarterCompanionCarePlan({ childId: "lab-juniper", companionId: "elli" }),
  creatures: { den: { creatures: [{ creatureId: "lumipuff", nickname: "Biscuit Comet", named: true, bond: 40, caughtAt: "2026-12-10T15:00:00.000Z" }], sidekickId: null } },
};
const chart = {
  childId: "lab-juniper", rootDir: process.cwd(),
  identity: { displayName: "Juniper", ttsName: "Juniper" },
  childVoice: { favorites: ["origami cranes"], aboutHer: null },
  demographics: { age: 9, grade: 3, diagnoses: ["PACE-CHART-MARKER"], attentionSpan: "short" },
  learningCycle: cycle, homework, sessionPlan: { waterfall: { activeByDomain: {} } },
  companionCare: { plan: carePlan },
};
// A graded test that came back this week (school results).
const graded = { ...cycle, calibrations: [{ calibrationId: "cal-1", gradedAt: "2026-12-12T12:00:00.000Z", score: 0.9, status: "inconclusive",
  gradedItems: [{ target: "lantern", correct: true }], sourceFile: "graded.jpg", reason: "", nextAction: "" }],
  evidenceSources: [{ sourceId: "src-1", type: "graded_work", capturedAt: "2026-12-13T01:00:00.000Z", testDate: "2026-12-12" }] };

vi.mock("../profiles/childChart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../profiles/childChart")>()),
  getChildChart: () => chart,
}));
vi.mock("../engine/learningCycleRepository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../engine/learningCycleRepository")>()),
  getLearningCycle: (_child: string, homeworkId: string) => (homeworkId === "hw-juniper" ? cycle : null),
}));
vi.mock("../engine/longitudinalLearning", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../engine/longitudinalLearning")>()),
  readCanonicalCycles: () => [graded],
  returnedWorkCalibrationId: () => "cal-1",
}));
vi.mock("./todaysPlayFacts", () => ({ todaysPlayLines: () => "What she played today on her board: TODAYS-PLAY-MARKER Word Radar 3 right." }));
vi.mock("./livingProfileFacts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./livingProfileFacts")>()),
  readLivingProfile: () => ({ current: [], history: [] }),
  livingProfileLines: () => "[What she has told her companions]\n- She is building a paper boat fleet.",
}));
vi.mock("./liveWeather", () => ({ kioskLiveWeather: () => ({ current: () => null, refresh: async () => undefined }) }));
vi.mock("./companionInteractionMemory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./companionInteractionMemory")>()),
  maybeCompactCompanionInteractionMemory: vi.fn().mockResolvedValue(undefined),
  recordCompanionInteractionEvent: vi.fn(),
  readCompanionCareMemoryForPrompt: () => ({ relationshipFacts: ["They named a cloud Sir Fluff together"] }),
  readCompanionInteractionEvents: () => [],
}));

/** Turn sizes before Part 6, measured on this fixture at commit db515b8c (12/16, before the change). */
const BEFORE_BOARD_CHARS = 1794;
const BEFORE_CHECK_CHARS = 4317;
const BEFORE_PRACTICE_CHARS = 4547;

const onBoard = { screen: "board", boardId: BOARD_ID, boardTitle: "Lantern Trail" };
const openRadar = { screen: "activity", boardId: BOARD_ID, nodeId: "radar", activityTitle: "Word Radar" };
const snapshot = (mode: "stimulus_only" | "pronunciation_model") => ({ childId: "lab-juniper", sessionId: "s1", nodeId: "radar", itemId: "i-lantern",
  game: "word-radar", targetIsSpeakable: true, answerVisibility: "hidden", allowedActivities: [], updatedAt: "2026-12-16T15:00:00.000Z",
  spellingTarget: "lantern", spellingSupportMode: mode, ...(mode === "pronunciation_model" && { plannerRead: cycle.academicTheory.hypothesis }) }) as never;
const assessment = (instrument: "check" | "practice") => ({ itemId: "i-lantern", nodeId: "radar", word: "lantern", instrument }) as never;

const WORK_DETAIL = [
  ["tutor plan", /TUTOR-TRYING|\[Her tutor's plan/],
  ["Planner hypothesis", /PLANNER-HYPOTHESIS/],
  ["test objective", /\[Her spelling goal\]|How each word has gone/],
  ["test dates", /2026-12-18|2026-12-19/],
  ["school results", /graded school tests|Spelling list 9/],
  ["today's play", /TODAYS-PLAY-MARKER/],
  ["pace facts", /\[Her pace, from her chart\]|PACE-CHART-MARKER|This game: open/],
  ["teaching notes", /What you know about today|Psychologist note/],
] as const;

async function build(input: { screenReport: unknown; snapshot: unknown; spellingAssessment?: unknown; childSpeech?: string }) {
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  const { normalizeScreenReport } = await import("./screenReport");
  return buildActivityCompanionContext({ childId: "lab-juniper", companionId: "Elli", presence: "summoned", childSpeech: input.childSpeech,
    snapshot: input.snapshot as never, screenReport: normalizeScreenReport(input.screenReport), spellingAssessment: input.spellingAssessment as never });
}

const sizes: Record<string, number> = {};
// The fixture is the week of 12/14 (tests 12/18 and 12/19); a real clock past them locks its doors (DONE-02) and grows the turn.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-16T15:00:00.000Z") }); vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); });
afterAll(() => { process.stdout.write(`\n 🎮 [companion-context] [size] board ${BEFORE_BOARD_CHARS}->${sizes.board ?? "?"} check ${BEFORE_CHECK_CHARS}->${sizes.check ?? "?"} practice ${BEFORE_PRACTICE_CHARS}->${sizes.practice ?? "?"} chars\n`); });

describe("a board turn is small and true", () => {
  it("carries who she is (with her named pet) and her board, and no work detail", async () => {
    const { noteGamePace } = await import("./gamePace");
    noteGamePace("lab-juniper", "radar", "help");
    const context = await build({ screenReport: onBoard, snapshot: snapshot("stimulus_only"), childSpeech: "Elli, I'm sad." });
    sizes.board = context.length;
    expect(context).toContain("Name: Juniper");
    expect(context).toContain("Biscuit Comet");
    expect(context).toContain("paper boat fleet");
    expect(context).toContain("[Live board: where she is");
    expect(context).toContain("Word Radar");
    expect(context).toContain("[Her subjects");
    expect(context).toContain("[Hearing]");
    for (const [what, pattern] of WORK_DETAIL) expect(context, what).not.toMatch(pattern);
    // She knows the work detail exists: one line, made from the lookUp spec.
    const { lookUpContextLine } = await import("./companionCoreToolSpec");
    expect(context).toContain(lookUpContextLine());
    expect(lookUpContextLine()).toMatch(/tutor_plan/);
  });

  it("is shorter than before Part 6, on the board and in an open check", async () => {
    const board = await build({ screenReport: onBoard, snapshot: snapshot("stimulus_only") });
    expect(board.length).toBeLessThan(BEFORE_BOARD_CHARS * 0.85);
    const check = await build({ screenReport: openRadar, snapshot: snapshot("stimulus_only"), spellingAssessment: assessment("check") });
    expect(check.length).toBeLessThan(BEFORE_CHECK_CHARS * 0.8);
  });
});

describe("an open spelling check keeps its measurement rules", () => {
  it("keeps the open target, answer hidden, check vs practice and what counts as help; no plan or goal", async () => {
    const context = await build({ screenReport: openRadar, snapshot: snapshot("stimulus_only"), spellingAssessment: assessment("check") });
    sizes.check = context.length;
    expect(context).toContain(`[The problem she has open, as Sunny saved it]\n"Spell the word "lantern""`);
    expect(context).toContain("Answer visibility: hidden");
    expect(context).toContain("Authoritative spelling target (internal): lantern");
    expect(context).toContain("The word is hidden from her screen; she hears it.");
    expect(context).toContain("a reply that gives any of the spelling is recorded as help on this word");
    expect(context).toContain("[Canonical spelling activity facts]");
    expect(context).toContain("This word is a check: it measures what she spells on her own.");
    for (const [what, pattern] of WORK_DETAIL) expect(context, what).not.toMatch(pattern);
  });

  it("keeps the pronunciation reference in practice, without the Planner's hypothesis", async () => {
    const context = await build({ screenReport: openRadar, snapshot: snapshot("pronunciation_model"), spellingAssessment: assessment("practice") });
    sizes.practice = context.length;
    expect(context).toContain("Pronunciation reference: CMU dictionary");
    expect(context).toContain("This word is practice: help counts as part of learning it.");
    for (const [what, pattern] of WORK_DETAIL) expect(context, what).not.toMatch(pattern);
  });
});

describe("work detail is one lookUp away", () => {
  const place = (activity: boolean) => ({ childId: "lab-juniper", companionId: "Elli", surface: "board" as const, heardBy: "room_mic" as const, persist: false,
    activityOnScreen: activity, ...(activity && { nodeId: "radar", itemId: "i-lantern" }) });

  it("tutor_plan has the tutor's plan and the Planner's hypothesis", async () => {
    const { lookUpForCompanion } = await import("./companionCoreTools");
    const text = lookUpForCompanion(place(true), { what: "tutor_plan" });
    expect(text).toContain("TUTOR-TRYING");
    expect(text).toContain("PLANNER-HYPOTHESIS");
    expect(text).toContain(`This stop, "Word Radar"`);
  });

  it("test_goal has the test objective with per-word history and her subjects' test dates", async () => {
    const { lookUpForCompanion } = await import("./companionCoreTools");
    const text = lookUpForCompanion(place(false), { what: "test_goal" });
    expect(text).toContain("[Her spelling goal]");
    expect(text).toContain("- lantern: not tried yet");
    expect(text).toContain("2026-12-19");
  });

  it("schoolwork has today's play, school results and, in a game, her pace", async () => {
    const { lookUpForCompanion } = await import("./companionCoreTools");
    const { noteGamePace } = await import("./gamePace");
    noteGamePace("lab-juniper", "radar", "help");
    const board = lookUpForCompanion(place(false), { what: "schoolwork" });
    expect(board).toContain("TODAYS-PLAY-MARKER");
    expect(board).toContain("graded school tests");
    expect(board).not.toContain("This game: open");
    const game = lookUpForCompanion(place(true), { what: "schoolwork" });
    expect(game).toContain("This game: open");
    expect(game).toContain("[Her pace, from her chart]");
  });
});
