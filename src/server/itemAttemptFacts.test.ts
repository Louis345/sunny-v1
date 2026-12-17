import { describe, expect, it, vi } from "vitest";

// 2026-11-10 Ila (impulsive, answers fast): on "29, 26, 23, 20, ?" she typed 34 three times. Elli did not know she had
// already tried, what she typed, or that the game said it was wrong, so it could not judge whether to wait or help.
// Human caught it watching; logs held the answers but nothing gave them to the companion; the lab's children answer
// once. The companion now gets the attempt facts for the open problem; pace facts from her chart via lookUp. Facts only.
const item = { id: "p1", prompt: "29, 26, 23, 20, ?", lineage: { measurementRole: "practice" }, response: { mode: "numeric", expected: 17 } };
const retry = (id: string, itemId: string, childResponse: string, correct: boolean, first: boolean) => ({ observationId: id, itemId, childResponse, result: { correct }, assistance: { status: "unassisted", scaffolds: [] }, provenance: "practice", observedAt: "2026-11-10T15:00:00Z", constructLinks: [], confounds: [first ? "first_try" : "retry"] });
const cycle = { childId: "lab-kid", homeworkId: "hw-math", domain: "math", lifecycle: "baseline_ready", boards: [], decisionHistory: [],
  observations: [retry("o1", "q1", "9", false, true), retry("o2", "q1", "9", false, false), retry("o3", "q1", "8", true, false), retry("o4", "q2", "5", true, true)],
  nodes: [{ nodeId: "kappa", title: "Kappa Hop", role: "baseline", state: "ready", evidenceIds: [], openingScreen: { purpose: "Patterns" }, evidenceContract: { itemContracts: { p1: item } } },
    { nodeId: "bridge", title: "Word Bridge", role: "baseline", state: "ready", evidenceIds: [], openingScreen: { purpose: "Spelling" }, evidenceContract: { spellingItems: {
      w1: { word: "lantern", response: { acceptedForms: ["lantern"] } }, w2: { word: "garden", response: { acceptedForms: ["garden"] } } } } }] };
vi.mock("../profiles/childChart", () => ({ getChildChart: () => ({ learningCycle: cycle, homework: { waterfall: { current: { testDate: null } } },
  demographics: { age: 8, grade: 3, diagnoses: ["ADHD"], attentionSpan: "short", learningStyle: "mixed" } }) }));
vi.mock("./companionInteractionMemory", () => ({ maybeCompactCompanionInteractionMemory: vi.fn(), recordCompanionInteractionEvent: vi.fn(), readCompanionCareMemoryForPrompt: () => null }));

describe("attempt facts for the open problem", () => {
  it("scores each answer by code as it arrives and reports tries, answers and time", async () => {
    const { noteItemOpened, noteItemAnswer, itemAttemptFacts } = await import("./itemAttemptFacts");
    const t0 = Date.parse("2026-11-10T15:00:00Z");
    noteItemOpened("lab-kid", "kappa", "p1", t0);
    expect(itemAttemptFacts("lab-kid", "kappa", "p1", t0 + 20_000)).toBe("This problem: on her screen 20 seconds; she has not answered it yet.");
    for (const [index, value] of ["34", "34", "34"].entries()) noteItemAnswer("lab-kid", "kappa", "p1", value, cycle as never, t0 + 25_000 + index * 3000);
    expect(itemAttemptFacts("lab-kid", "kappa", "p1", t0 + 40_000)).toBe(
      "This problem: on her screen 40 seconds; her answers so far: 34 (not right), 34 (not right), 34 (not right); her last answer 9 seconds ago, 3 seconds after the one before.");
  });

  it("gives the companion her attempts on the open problem each turn; her chart's pace facts through lookUp (Part 6)", async () => {
    const { noteItemOpened, noteItemAnswer } = await import("./itemAttemptFacts");
    const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
    const { lookUpForCompanion } = await import("./companionCoreTools");
    noteItemOpened("lab-kid", "kappa", "p1", Date.now() - 30_000);
    noteItemAnswer("lab-kid", "kappa", "p1", "17", cycle as never, Date.now() - 5_000);
    const context = buildActivityCompanionContext({ childId: "lab-kid", companionId: "Elli", presence: "summoned",
      snapshot: { childId: "lab-kid", sessionId: "s", nodeId: "kappa", itemId: "p1", game: "generated-game", targetIsSpeakable: true, answerVisibility: "hidden", allowedActivities: [], updatedAt: new Date().toISOString() } as never });
    expect(context).toContain("17 (right)");
    expect(context).not.toContain("Her chart: diagnoses");
    const pace = lookUpForCompanion({ childId: "lab-kid", companionId: "Elli", surface: "board", heardBy: "room_mic", persist: false,
      activityOnScreen: true, nodeId: "kappa", itemId: "p1" }, { what: "schoolwork" });
    expect(pace).toContain("17 (right)");
    expect(pace).toContain("Her chart: diagnoses ADHD; attention span short");
    expect(pace).toContain("first tries 2, right 1; she tried again after her first try on 1 problem; the same wrong answer twice in a row on 1 problem");
  });

  // 2026-11-13 Reina (AI-caught: 22 answers given, 18 saved): on problem 2 she typed 6, 6, then 8. Code logged
  // not-right, not-right, right, but her built game's summary at completion listed only one try, so she was saved as
  // right on her first try and two tries were lost. Why the logs did not stop it: the alert fired after the fact.
  // Why the lab missed it: its games summarize every try honestly. Code's own record of her tries now wins.
  it("saves every try code saw, in order, even when the game's summary lists fewer", async () => {
    const { finishItemAttempts, noteItemOpened, noteItemAnswer, takeServerTries, withServerTries } = await import("./itemAttemptFacts");
    noteItemOpened("lab-kid", "duel", "p2");
    for (const value of ["6", "6", "8"]) noteItemAnswer("lab-kid", "duel", "p2", value, cycle as never);
    noteItemAnswer("lab-kid", "duel", "p5", "9", cycle as never);
    finishItemAttempts("lab-kid", "duel"); // game_complete can arrive before the completion that saves the tries
    const tries = takeServerTries("lab-kid", "duel");
    expect(withServerTries([{ target: "p2", correct: true, attemptedValue: "8" }, { target: "p5", correct: true, attemptedValue: "9" }], tries)).toEqual([
      { target: "p2", correct: true, attemptedValue: "8", tries: [{ attemptedValue: "6" }, { attemptedValue: "6" }, { attemptedValue: "8" }] },
      { target: "p5", correct: true, attemptedValue: "9" },
    ]);
    expect(takeServerTries("lab-kid", "duel").size).toBe(0);
  });

  it("keeps the game's tries when the game saw more than code did", async () => {
    const { withServerTries } = await import("./itemAttemptFacts");
    const row = { target: "p3", correct: true, attemptedValue: "8", tries: [{ attemptedValue: "7" }, { attemptedValue: "8" }] };
    expect(withServerTries([row], new Map([["p3", [{ attemptedValue: "8" }]]]))).toEqual([row]);
  });

  it("marks only the tries made after a hint was shown on that problem", async () => {
    const { noteItemAnswer, noteItemHint, takeServerTries, withServerTries } = await import("./itemAttemptFacts");
    noteItemAnswer("lab-kid", "hinted", "p1", "34", cycle as never);
    noteItemHint("lab-kid", "hinted", "p1");
    noteItemAnswer("lab-kid", "hinted", "p1", "17", cycle as never);
    expect((withServerTries([{ target: "p1", correct: true, attemptedValue: "17" }], takeServerTries("lab-kid", "hinted"))[0] as { tries?: unknown }).tries)
      .toEqual([{ attemptedValue: "34" }, { attemptedValue: "17", hinted: true }]);
  });
});

// BUGS.md S30 (owner, 2026-11-18, watching Ila rush): a spelling answer fixed seconds after a game hint was saved with
// help "unknown", so the Planner read a copied hint as her own progress. Games report the hint by the word; the answer
// arrives by item id. Rule: a hint under any of the word's names makes every later answer on it helped.
import { itemWasHinted as hintedS30, noteItemHint as hintS30 } from "./itemAttemptFacts";
it("knows a hinted word by its item id, short id or the word itself", () => {
  hintS30("s30-lab", "node-a", "caterpillar");
  expect(hintedS30("s30-lab", "node-a", ["node-a:spelling.word.x", "spelling.word.x", "caterpillar"])).toBe(true);
  expect(hintedS30("s30-lab", "node-a", ["node-a:spelling.word.y", "spelling.word.y", "dangerous"])).toBe(false);
  expect(hintedS30("s30-lab", "node-b", ["caterpillar"])).toBe(false);
});

// 2026-12-02 (parent, watching a week of sessions): her companion's help on a repeated spelling miss was long and often
// did not point at the letter she had wrong. Why a human caught it: she watched the child stop following. Why the logs
// did not: they held every typed try, but nothing compared a try with the word. Why the lab missed it: no lab check
// asked whether help named the real error. Code now works out the difference and gives it to her companion as a fact;
// what to say about it stays the companion's. Invented words only.
describe("how her latest wrong try differs from the word", () => {
  it("works out the difference letter by letter, and gives nothing for a try too far from the word", async () => {
    const { tryDifference } = await import("./itemAttemptFacts");
    expect(tryDifference("lamtern", "lantern")).toEqual(['letter 3 of the word is "n"; she typed "m" there']);
    expect(tryDifference("lantrn", "lantern")).toEqual(['letter 5 of the word, "e", is missing from her try']);
    expect(tryDifference("lanttern", "lantern")).toEqual(['her try has an extra "t" after letter 3 of the word ("n")']);
    expect(tryDifference("elantern", "lantern")).toEqual(['her try has an extra "e" before the first letter of the word']);
    expect(tryDifference("Lamtrn ", "lantern")).toHaveLength(2);
    expect(tryDifference("lantern", "lantern")).toBeNull();
    expect(tryDifference("harvest", "lantern")).toBeNull();
    expect(tryDifference("", "lantern")).toBeNull();
  });

  it("reads her latest wrong try from code's own record, and says nothing before a try or once she has it right", async () => {
    const { noteItemOpened, noteItemAnswer, itemTryDifferenceFact } = await import("./itemAttemptFacts");
    noteItemOpened("lab-kid", "bridge", "w1");
    expect(itemTryDifferenceFact("lab-kid", "bridge", "w1", "lantern")).toBe("");
    noteItemAnswer("lab-kid", "bridge", "w1", "lantrn", cycle as never);
    noteItemAnswer("lab-kid", "bridge", "w1", "lamtern", cycle as never);
    expect(itemTryDifferenceFact("lab-kid", "bridge", "w1", "lantern")).toBe(
      '[Her latest try, compared with the word by code]\nShe typed "lamtern". The word is "lantern".\n- letter 3 of the word is "n"; she typed "m" there');
    noteItemAnswer("lab-kid", "bridge", "w1", "lantern", cycle as never);
    expect(itemTryDifferenceFact("lab-kid", "bridge", "w1", "lantern")).toBe("");
    expect(itemTryDifferenceFact("lab-kid", "bridge", "never-opened", "lantern")).toBe("");
    expect(itemTryDifferenceFact("lab-kid", undefined, "w1", "lantern")).toBe("");
  });

  it("puts the difference in her companion's turn facts while the word is open, and never on a math problem", async () => {
    const { noteItemOpened, noteItemAnswer } = await import("./itemAttemptFacts");
    const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
    const snapshot = (nodeId: string, itemId: string) => ({ childId: "lab-kid", sessionId: "s", nodeId, itemId, game: "generated-game", targetIsSpeakable: true, answerVisibility: "hidden", allowedActivities: [], updatedAt: new Date().toISOString() }) as never;
    noteItemOpened("lab-kid", "bridge", "w2");
    noteItemAnswer("lab-kid", "bridge", "w2", "gardin", cycle as never);
    const spelling = buildActivityCompanionContext({ childId: "lab-kid", companionId: "Elli", presence: "summoned", snapshot: snapshot("bridge", "w2") });
    expect(spelling).toContain("gardin (not right)");
    expect(spelling).toContain('[Her latest try, compared with the word by code]\nShe typed "gardin". The word is "garden".\n- letter 5 of the word is "e"; she typed "i" there');
    // The same facts whichever companion she has.
    expect(buildActivityCompanionContext({ childId: "lab-kid", companionId: "Matilda", presence: "summoned", snapshot: snapshot("bridge", "w2") })).toContain('letter 5 of the word is "e"');
    noteItemAnswer("lab-kid", "kappa", "p1", "34", cycle as never);
    expect(buildActivityCompanionContext({ childId: "lab-kid", companionId: "Elli", presence: "summoned", snapshot: snapshot("kappa", "p1") })).not.toContain("compared with the word by code");
  });
});
