import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLearningCycle, getLearningCycle, type LearningCycleRecordV2, type LearningObservation } from "../engine/learningCycleRepository";

// TIMING-01 (owner, 2026-12-13, human-caught): watching the child play, the owner saw her tap answers very fast without
// reading the problem. Why the human caught it: they watched her hands. Why the logs did not: `[item-attempts]` lines
// had server times, but the saved answer kept none, so no record or report could show speed. Why the AI lab missed it:
// lab children answer with no clock, and no test asked how long an answer took. Code now keeps how long each answer
// took on the saved answer, with who measured it, and the Planner reads it as a fact. Code never judges speed.
const contextRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-answer-timing-"));
vi.stubEnv("SUNNY_CONTEXT_ROOT", contextRoot);
vi.mock("../profiles/childChart", () => ({ getChildChart: (childId: string) => ({ learningCycle: getLearningCycle(childId, "hw-timing") }) }));

const items = Object.fromEntries(["p1", "p2", "p3"].map(id => [id, { id, prompt: `${id}: 5 + 5`, lineage: { sourceEvidenceIds: ["pdf:1"], exposure: "unseen", measurementRole: "fresh_checkpoint" }, response: { mode: "numeric", expected: 10 } }]));
const node = { nodeId: "duel", role: "baseline", title: "Duel", state: "ready", academicTarget: { domain: "math", skill: "addition", targets: ["duel"] },
  algorithmOwner: "retrieval-practice", theoryId: "theory-1", experimentId: "e", mechanic: "duel", theme: "t", openingScreen: { title: "Duel", purpose: "p" }, generationPrompt: null,
  artifactBinding: { contentId: "c", artifactId: "a", localArtifactPath: "/games/d.html", localArtworkPath: "/generated/d.png", contractFingerprint: "f", validationStatus: "passed" },
  artwork: { status: "ready", localPath: "/generated/d.png", prompt: null }, sfxContract: [], companionContract: { events: [] },
  evidenceContract: { academic: true, engagement: true, companionObservations: true, itemContracts: items }, evidenceIds: [] };

function newCycle() {
  createLearningCycle({ childId: "lab-kid", homeworkId: "hw-timing", domain: "math",
    assignment: { title: "Math", contentFingerprint: "fp", capturedEvidenceIds: ["pdf:1"], targets: ["duel"] },
    academicTheory: { theoryId: "theory-1", revision: 1, hypothesis: "h", supportCriteria: ["s"], reviseCriteria: ["r"], falsifyCriteria: ["f"] },
    engagementTheory: null, nodes: [node] } as never);
}
const T0 = Date.parse("2026-12-13T15:00:00Z");
const timeOf = (rows: LearningObservation[], itemId: string) => rows.filter(row => row.itemId === itemId).map(row => (row as { responseTime?: unknown }).responseTime ?? null);

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0); vi.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); fs.rmSync(path.join(contextRoot, "lab-kid"), { recursive: true, force: true }); });

async function play(steps: Array<[number, Record<string, unknown>]>) {
  const { handleGameEventForSession } = await import("./game-event-handler");
  const session = { recordDebugEvent: vi.fn(), recordGameTrace: vi.fn(), chartChildId: "lab-kid", childName: "Kid" } as never;
  for (const [at, event] of steps) { vi.setSystemTime(T0 + at); handleGameEventForSession(session, event); }
}

describe("TIMING-01: how long each answer took reaches her saved answer", () => {
  it("Sunny's clock: from the problem opening to her first answer, then between her tries", async () => {
    newCycle();
    await play([
      [0, { type: "game_state_update", nodeId: "duel", itemId: "p1" }],
      [1200, { type: "attempt_event", nodeId: "duel", target: "p1", attemptedValue: "6" }],
      [4000, { type: "attempt_event", nodeId: "duel", target: "p1", attemptedValue: "10" }],
      // p2 is answered without the game ever opening it: code cannot say when it became answerable.
      [5000, { type: "attempt_event", nodeId: "duel", target: "p2", attemptedValue: "10" }],
    ]);
    const { finishItemAttempts, serverResponseTimes, takeServerTries, withServerTries } = await import("./itemAttemptFacts");
    const { recordCanonicalNodeCompletion } = await import("../engine/learningCycleRuntime");
    finishItemAttempts("lab-kid", "duel");
    // As the completion route does: code's tries, then Sunny's clock on each of them.
    const seen = takeServerTries("lab-kid", "duel");
    const rows = withServerTries([
      { target: "p1", correct: true, attemptedValue: "10" },
      // The game's own timer on p2 is kept, labelled as the game's.
      { target: "p2", correct: true, attemptedValue: "10", responseTimeMs: 900 },
    ], seen);
    recordCanonicalNodeCompletion({ childId: "lab-kid", homeworkId: "hw-timing", nodeId: "duel", sessionId: "s1",
      result: { completed: true, ended: true, accuracy: 1, timeSpent_ms: 6000, targetResults: rows as never, serverResponseTimes: serverResponseTimes(rows, seen) } });
    const saved = getLearningCycle("lab-kid", "hw-timing")!.observations;
    expect(timeOf(saved, "p1")).toEqual([
      { ms: 1200, since: "item_opened", measuredBy: "sunny_server" },
      { ms: 2800, since: "previous_try", measuredBy: "sunny_server" },
    ]);
    expect(timeOf(saved, "p2")).toEqual([{ ms: 900, since: "unknown", measuredBy: "game" }]);
  });

  it("a game's own timer is never saved when it is not a real time", async () => {
    newCycle();
    const { recordCanonicalNodeCompletion } = await import("../engine/learningCycleRuntime");
    recordCanonicalNodeCompletion({ childId: "lab-kid", homeworkId: "hw-timing", nodeId: "duel", sessionId: "s1",
      result: { completed: true, ended: true, accuracy: 1, timeSpent_ms: 6000, targetResults: [
        { target: "p1", correct: true, attemptedValue: "10", responseTimeMs: -5 },
        { target: "p2", correct: true, attemptedValue: "10", responseTimeMs: "fast" },
        { target: "p3", correct: true, attemptedValue: "10", responseTime_ms: 0 },
      ] as never,
      // A plain object (as a kiosk's JSON would be) never counts as Sunny's clock.
      serverResponseTimes: { p1: [{ ms: 5, since: "item_opened", measuredBy: "sunny_server" }] } as never } });
    const saved = getLearningCycle("lab-kid", "hw-timing")!.observations;
    expect(saved.map(row => (row as { responseTime?: unknown }).responseTime)).toEqual([undefined, undefined, undefined]);
  });

  it("keeps the times when she closes a game before it ends", async () => {
    newCycle();
    await play([
      [0, { type: "game_state_update", nodeId: "duel", itemId: "p1" }],
      [700, { type: "attempt_event", nodeId: "duel", target: "p1", attemptedValue: "9" }],
      [3000, { type: "game_state_update", nodeId: "duel", phase: "closed", launchToken: "launch-1" }],
    ]);
    expect(timeOf(getLearningCycle("lab-kid", "hw-timing")!.observations, "p1")).toEqual([{ ms: 700, since: "item_opened", measuredBy: "sunny_server" }]);
  });

  it("Sunny's clock wins over the game's timer, a re-open keeps the first open, and a time sits only on its own try", async () => {
    newCycle();
    await play([
      [0, { type: "game_state_update", nodeId: "duel", itemId: "p1" }],
      [500, { type: "game_state_update", nodeId: "duel", itemId: "p1" }],
      [1500, { type: "attempt_event", nodeId: "duel", target: "p1", attemptedValue: "6" }],
      [2000, { type: "game_state_update", nodeId: "duel", itemId: "p1" }],
      [3500, { type: "attempt_event", nodeId: "duel", target: "p1", attemptedValue: "10" }],
      [4000, { type: "game_state_update", nodeId: "duel", itemId: "p2" }],
      [6000, { type: "attempt_event", nodeId: "duel", target: "p2", attemptedValue: "7" }],
    ]);
    const { finishItemAttempts, serverResponseTimes, takeServerTries, withServerTries } = await import("./itemAttemptFacts");
    const { recordCanonicalNodeCompletion } = await import("../engine/learningCycleRuntime");
    finishItemAttempts("lab-kid", "duel");
    const seen = takeServerTries("lab-kid", "duel");
    const rows = withServerTries([
      // The game lists an empty try first; the saved tries are "6" and "10", each with its own time.
      { target: "p1", correct: true, attemptedValue: "10", responseTimeMs: 50, tries: [{}, { attemptedValue: "6" }, { attemptedValue: "10" }] },
      // The game says she answered 9; code saw 7, so code's time is not put on an answer it did not see.
      { target: "p2", correct: false, attemptedValue: "9" },
    ], seen);
    expect(rows[0]).not.toHaveProperty("tries.0.responseTime");
    recordCanonicalNodeCompletion({ childId: "lab-kid", homeworkId: "hw-timing", nodeId: "duel", sessionId: "s1",
      result: { completed: true, ended: true, accuracy: 1, timeSpent_ms: 6000, targetResults: rows as never, serverResponseTimes: serverResponseTimes(rows, seen) } });
    const saved = getLearningCycle("lab-kid", "hw-timing")!.observations;
    expect(timeOf(saved, "p1")).toEqual([
      { ms: 1500, since: "item_opened", measuredBy: "sunny_server" },
      { ms: 2000, since: "previous_try", measuredBy: "sunny_server" },
    ]);
    expect(timeOf(saved, "p2")).toEqual([null]);
  });

  it("an answer time over an hour is an absence, not a time", async () => {
    const { responseMs } = await import("../engine/learningCycleRepository");
    expect(responseMs(3_600_000, "game")).toBe(3_600_000);
    expect(responseMs(3_600_001, "game")).toBeUndefined();
    expect(responseMs(3_600_001, "sunny_server")).toBeUndefined();
    expect(responseMs(0, "sunny_server")).toBe(0);
  });

  it("mirrors the time into her chart row, and leaves the row unchanged when there is none", async () => {
    const { mathAnswerPayload } = await import("../chart/mathAnswers");
    const { schemas } = await import("../chart/spelling/schemas");
    const cycle = { childId: "lab-kid", homeworkId: "hw-timing", nodes: [node] } as never;
    const base = { observationId: "o1", sourceId: "activity:s1:duel", itemId: "p1", childResponse: "10", constructLinks: [], result: { correct: true },
      assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "independent_probe", observedAt: "2026-12-13T15:00:01.000Z", confounds: [] } as LearningObservation;
    const timed = mathAnswerPayload(cycle, { ...base, responseTime: { ms: 1200, since: "item_opened", measuredBy: "sunny_server" } } as never);
    expect(timed).toMatchObject({ responseTime: { ms: 1200, since: "item_opened", measuredBy: "sunny_server" } });
    expect(() => schemas["math.answer_observed"].parse(timed)).not.toThrow();
    expect(Object.keys(mathAnswerPayload(cycle, base))).not.toContain("responseTime");
  });
});

describe("TIMING-01: the Planner reads her answer times as facts", () => {
  function timedCycle(): LearningCycleRecordV2 {
    const homeworkId = "hw-math-lab";
    const answer = (itemId: string, n: number, responseTime?: unknown, confounds: string[] = []) => ({ observationId: `obs-${n}`, sourceId: "activity:kiosk-1:b1", itemId, childResponse: "10", constructLinks: [],
      result: { correct: true }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "independent_probe", observedAt: `2026-11-20T16:0${n}:00Z`, confounds,
      ...(responseTime ? { responseTime } : {}) });
    return { schemaVersion: 2, revision: 5, childId: "lab-math", homeworkId, domain: "math", lifecycle: "baseline_evaluating",
      assignment: { title: "Adding", contentFingerprint: "lab", capturedEvidenceIds: [], targets: [] },
      nodes: [{ ...node, nodeId: "b1", state: "completed", implementationType: "generated-game" }],
      boards: [{ boardId: `${homeworkId}:board:1`, kind: "probe", predecessorBoardId: null, plannerDecisionId: null, evidenceIds: [], nodeIds: ["b1"], topologyHash: "", publishedAt: "2026-11-20T15:00:00Z" }],
      observations: [
        answer("p1", 1, { ms: 1200, since: "item_opened", measuredBy: "sunny_server" }, ["first_try", "attempt:1"]),
        answer("p2", 2, { ms: 800, since: "item_opened", measuredBy: "sunny_server" }, ["first_try", "attempt:1"]),
        answer("p3", 3, { ms: 14_000, since: "unknown", measuredBy: "game" }),
        answer("p1", 4, { ms: 2800, since: "previous_try", measuredBy: "sunny_server" }, ["retry", "attempt:2"]),
      ],
      decisionHistory: [], academicTheory: { theoryId: "t", revision: 1, hypothesis: "", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null,
      evidence: { academic: [], engagement: [], companionObservations: [] }, evidenceSources: [], academicPredictions: [], assumptions: [], predictionEvaluations: [],
      createdAt: "2026-11-20T15:00:00Z", updatedAt: "2026-11-20T17:00:00Z" } as unknown as LearningCycleRecordV2;
  }

  it("each answer line says how long it took and whose clock measured it", async () => {
    const { mathAnswerRows } = await import("../engine/plannerIntrospection");
    const rows = mathAnswerRows(timedCycle());
    expect(rows.find(line => line.includes(" p1 "))).toContain("1.2 s after the problem opened (Sunny's clock)");
    expect(rows.find(line => line.includes(" p3 "))).toContain("14 s (the game's own timer)");
  });

  it("each board line counts her timed answers: how many, the median, the fastest and slowest", async () => {
    const { experimentLedgerSection } = await import("../engine/plannerIntrospection");
    const section = experimentLedgerSection(timedCycle(), "");
    expect(section).toContain("- Board 1: 1 of 1 stops finished;");
    expect(section).toContain("First answers timed 3 (2 by Sunny's clock, 1 by the game's own timer): median 1.2 s, fastest 0.8 s, slowest 14 s; tries again timed 1: median 2.8 s after the try before.");
  });

  it("a board with no timed answers adds no timing words", async () => {
    const { experimentLedgerSection } = await import("../engine/plannerIntrospection");
    const cycle = timedCycle();
    for (const row of cycle.observations) delete (row as { responseTime?: unknown }).responseTime;
    expect(experimentLedgerSection(cycle, "")).not.toContain("timed");
  });
});
