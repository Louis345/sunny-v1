import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { linearJourneyFixture } from "../scripts/fixtures/authoredJourney";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { builtInWordRadar } from "../scripts/fixtures/builtInSpellingActivity";
import { buildSpellingRecallItems } from "../engine/learningCycleIngest";
import { canonicalJourneyFrontier, canonicalJourneyLaunchable, canonicalStopsLeft, closeStuckFinishedBoard, createLearningCycle, getLearningCycle, projectLearningCycle,
  type CreateLearningCycleInput, type LearningCycleNodeRole, type LearningCycleRecordV2 } from "../engine/learningCycleRepository";
import { BOARD_FINISH_RULE, OPTIONAL_MYSTERY_RULE_SINCE, boardFinishRule, currentBoardInstance, publishBoardInstance } from "../engine/learningBoardInstances";
import * as canvas from "../engine/adventureBoardCanvas";
import * as runtime from "../engine/learningCycleRuntime";
import * as routes from "./routes";

// REL-04, human catch on a test-day morning: a night deploy restarted Sunny; startup recovery applied a "board is
// finished" rule shipped that night (an optional Mystery) to the board she was still playing, closed it, and started
// the paid next-board decision inside boot. The decision died while the machine slept; she had nothing to play.
// Why the human caught it: she sat on the waiting screen with only the Mystery played and nothing else to open.
// Why the logs did not: startup printed [startup-check] [passed] before recovery closed the board, and the
// [finished-board] [closed] line read as the old 11/13 fix doing its job.
// Why the lab missed it: no fixture restarted Sunny on a board made under an older finish rule, and nothing counted
// provider calls during boot.
const lab = vi.hoisted(() => ({ providerCalls: 0, prepares: 0 }));
vi.mock("../shared/childRegistry", async original => ({ ...await original<typeof import("../shared/childRegistry")>(), listChildProfileIds: () => ["restart-lab"] }));
vi.mock("../engine/learningCycleRuntime", async original => {
  const actual = await original<typeof import("../engine/learningCycleRuntime")>();
  // The fake Planner client: every provider call is counted; it answers with one recorded support decision.
  return { ...actual, advanceCanonicalCycleFromEvidence: (input: any, opts: any) => actual.advanceCanonicalCycleFromEvidence({ ...input, decide: async (cycle: LearningCycleRecordV2) => {
    lab.providerCalls += 1;
    const wordIds = Object.values(cycle.nodes[0]!.evidenceContract.spellingItems!).map(item => item.wordId);
    return { status: "revised", reason: "Recorded support decision from the completed lab evidence", progressionAction: "generate_support", preserve: [], change: ["guided practice"],
      testNext: ["later recall"], nextEvidenceRequired: ["delayed recall"], predictionEvaluationIds: cycle.predictionEvaluations.map(row => row.evaluationId),
      successor: { boardDefinition: linearJourneyFixture(["support-0", "support-1"]), instruments: ["learn", "check"].map((builtIn, index) => ({ nodeId: `support-${index}`, title: `Support ${index}`,
        academicTarget: "spelling.lab", mechanic: "guided spelling", theme: "lab harbor", openingPurpose: "Practice the observed gap", creatorPrompt: "Recorded fixture",
        spelling: { wordIds, measurementRole: "practice", responseMode: "spelling_letters", builtInActivityId: builtIn } })) } } as never;
  } }, opts) };
});
vi.mock("../engine/canonicalProgressionGenerator", async original => {
  const actual = await original<typeof import("../engine/canonicalProgressionGenerator")>();
  // Startup's own preparation is counted, never built; the swap test runs the real preparation with recorded fakes.
  return { ...actual, prepareSuccessorBoard: async (input: { childId: string; homeworkId: string }) => { lab.prepares += 1; return getLearningCycle(input.childId, input.homeworkId)!; } };
});

const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); lab.providerCalls = 0; lab.prepares = 0; for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
const childId = "restart-lab", homeworkId = "lab-assignment", words = ["write", "island"];
// One second either side of the cutoff, and the cutoff itself.
const beforeOptionalMystery = new Date(Date.parse(OPTIONAL_MYSTERY_RULE_SINCE) - 1000).toISOString();
const afterOptionalMystery = new Date(Date.parse(OPTIONAL_MYSTERY_RULE_SINCE) + 1000).toISOString();

/** A published board of two learning stops and a Mystery; `unstampedAt` drops the finish-rule stamp and publishes it then. */
function board(unstampedAt?: string) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-restart-board-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  for (const name of ["SUNNY_CHILD", "SUNNY_CHART_DIR", "SUNNY_CERTIFICATION_RUN_ID", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) vi.stubEnv(name, "");
  vi.stubGlobal("fetch", () => { throw Error("lab_forbids_network"); });
  seedSpellingLab(rootDir, words, "", childId);
  const items = buildSpellingRecallItems({ homeworkId, words, evidenceIds: ["school:lab"], measurementRole: "practice", exposure: "practiced", occasionId: "first" });
  const sequence: [string, LearningCycleNodeRole][] = [["learn", "baseline"], ["check", "baseline"], ["treat", "mystery"]];
  const input: CreateLearningCycleInput = { childId, homeworkId, domain: "spelling", assignment: { title: "Lab assignment", contentFingerprint: "lab", capturedEvidenceIds: ["school:lab"], targets: words },
    academicTheory: { theoryId: "lab-theory", revision: 1, hypothesis: "Practice may help", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, initialLifecycle: "baseline_ready",
    nodes: sequence.map(([nodeId, role]) => ({ nodeId, role, title: nodeId, state: "ready", academicTarget: { domain: "spelling", skill: "spelling", targets: role === "mystery" ? [] : words },
      algorithmOwner: role === "mystery" ? "activity-affinity" : "ai_tutor", theoryId: "lab-theory", experimentId: nodeId, mechanic: "word-radar", theme: "world", openingScreen: { title: nodeId, purpose: "Practice" },
      generationPrompt: null, artwork: { status: "ready", localPath: "/generated/world.jpeg", prompt: null }, sfxContract: [], companionContract: { events: [] }, evidenceIds: [],
      ...builtInWordRadar({ rootDir, childId, homeworkId, nodeId, title: nodeId, items }) }) as never) };
  const published = publishBoardInstance({ ...input, boards: [] } as unknown as LearningCycleRecordV2, { kind: "teaching", definition: linearJourneyFixture(sequence.map(([id]) => id)) as never,
    predecessorBoardId: null, plannerDecisionId: "lab", evidenceIds: [], nodeIds: input.nodes.map(node => node.nodeId), publishedAt: unstampedAt ?? new Date().toISOString() });
  if (unstampedAt) delete (published as { finishRule?: number }).finishRule;
  createLearningCycle({ ...input, boards: [published] }, { rootDir });
  const opts = { rootDir };
  const complete = (nodeId: string) => runtime.recordCanonicalNodeCompletion({ childId, homeworkId, nodeId, sessionId: `play-${nodeId}`,
    result: { completed: true, accuracy: 1, timeSpent_ms: 100, targetResults: items.map(item => ({ target: item.id, correct: true, attemptedValue: item.word })) } }, opts)!;
  const cycleFile = path.join(rootDir, "src/context", childId, "homework/cycles", `${homeworkId}.json`);
  return { rootDir, opts, complete, cycleFile, cycle: () => getLearningCycle(childId, homeworkId, opts)! };
}

/** Lets every setImmediate and promise queued by boot run. */
const settle = async () => { for (let turn = 0; turn < 5; turn += 1) await new Promise<void>(resolve => setImmediate(resolve)); };

describe("row 2: a finish rule applies only to boards made after it", () => {
  it("stamps each new board with the finish rule it was made under", () => {
    const kiosk = board();
    expect(BOARD_FINISH_RULE).toBeGreaterThan(0);
    expect(currentBoardInstance(kiosk.cycle()).finishRule).toBe(BOARD_FINISH_RULE);
  });

  it("treats an unstamped board published at or after the optional-Mystery rule as rule 1, so a deploy never brings the Mystery back", () => {
    // Pinned: the rule starts when the kiosk first ran it, not when its PR merged hours earlier.
    expect(boardFinishRule({ publishedAt: "2026-12-10T04:42:59Z" })).toBe(0);
    expect(boardFinishRule({ publishedAt: "2026-12-10T04:43:00Z" })).toBe(1);
    for (const at of [OPTIONAL_MYSTERY_RULE_SINCE, afterOptionalMystery]) {
      const kiosk = board(at);
      kiosk.complete("learn");
      expect(kiosk.complete("check").lifecycle).toBe("baseline_evaluating");
      vi.unstubAllEnvs();
    }
  });

  it("keeps the older rule for an unstamped board published before it: every stop, the Mystery too, holds the board open", () => {
    const kiosk = board(beforeOptionalMystery);
    kiosk.complete("learn");
    expect(kiosk.complete("check").lifecycle).toBe("baseline_ready");
    expect(canonicalJourneyFrontier(kiosk.cycle())?.complete).toBe(false);
    expect(canonicalStopsLeft(kiosk.cycle())).toBe(1);
    expect(kiosk.complete("treat").lifecycle).toBe("baseline_evaluating");
  });
});

describe("row 1: a restart never closes a board she can still play", () => {
  it("leaves an unstamped rule-0 board open (route not complete, early return), with its Mystery playable", () => {
    const kiosk = board(beforeOptionalMystery);
    kiosk.complete("learn"); kiosk.complete("check");
    const before = kiosk.cycle();
    vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(kiosk.rootDir, "src/context"));
    routes.resumeSuccessorBoards({ force: true });
    const after = kiosk.cycle();
    expect(after.revision).toBe(before.revision);
    expect(after.lifecycle).toBe("baseline_ready");
    expect(canonicalJourneyLaunchable(after, "treat")).toBe(true);
    expect(lab.providerCalls).toBe(0);
  });

  it("never closes a board while an unplayed stop on it is still playable, even when its route is done", () => {
    const kiosk = board();
    kiosk.complete("learn"); kiosk.complete("check");
    // A board left open by an older finish rule: route done, Mystery still unplayed.
    const stuck = JSON.parse(fs.readFileSync(kiosk.cycleFile, "utf8"));
    stuck.lifecycle = "baseline_ready";
    fs.writeFileSync(kiosk.cycleFile, JSON.stringify(stuck, null, 2));
    const before = kiosk.cycle();
    expect(closeStuckFinishedBoard(childId, homeworkId, kiosk.opts)!.revision).toBe(before.revision);
    expect(kiosk.cycle().lifecycle).toBe("baseline_ready");
    expect(canonicalJourneyLaunchable(kiosk.cycle(), "treat")).toBe(true);
  });
});

describe("row 3: no provider call during boot", () => {
  it("queues the pending next-board decision until startup is ready", async () => {
    const kiosk = board();
    kiosk.complete("learn");
    expect(kiosk.complete("check").lifecycle).toBe("baseline_evaluating");
    const before = kiosk.cycle();
    vi.stubEnv("VITEST", "");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    routes.setupRoutes(express());
    await settle();
    expect(lab.providerCalls).toBe(0);
    expect(lab.prepares).toBe(0);
    expect(kiosk.cycle().revision).toBe(before.revision);
    // Startup is ready: the queued decision runs once.
    routes.runStartupRecovery();
    await vi.waitFor(() => expect(lab.prepares).toBe(1));
    expect(lab.providerCalls).toBe(1);
  });
});

describe("row 4: her board stays playable until the next one is published, then swaps in one step", () => {
  it("never saves a state with her board closed and the next board not published", async () => {
    const kiosk = board();
    vi.spyOn(canvas, "verifyPreparingBoardCanvas").mockResolvedValue(undefined);
    const saved: LearningCycleRecordV2[] = [];
    const rename = fs.renameSync.bind(fs);
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
      rename(from, to);
      if (String(to) === kiosk.cycleFile) saved.push(JSON.parse(fs.readFileSync(kiosk.cycleFile, "utf8")));
    });
    kiosk.complete("learn"); kiosk.complete("check");
    const first = currentBoardInstance(kiosk.cycle()).boardId;
    await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId }, kiosk.opts);
    const generator = await vi.importActual<typeof import("../engine/canonicalProgressionGenerator")>("../engine/canonicalProgressionGenerator");
    await generator.prepareSuccessorBoard({ childId, homeworkId, paintPicture: async (_prompt: string, filename: string) => `/generated/direct-math/${filename}`,
      generateHtml: async () => { throw Error("lab_forbids_build"); }, validate: async () => ({ passed: true, failures: [] }), generateArtwork: async () => "/generated/lab.png" } as never, kiosk.opts);
    const finished = kiosk.cycle();
    const next = currentBoardInstance(finished);
    expect(next.boardId).not.toBe(first);
    expect(next.publishedAt).toBeTruthy();
    expect(saved.length).toBeGreaterThan(3);
    // Every saved state: her current board is published and something on it is playable; the shown board
    // changes exactly once, at the save that publishes the next board.
    const shown = saved.map(cycle => projectLearningCycle(cycle).adventureBoard?.boardId);
    for (const cycle of saved) {
      const current = currentBoardInstance(cycle);
      expect(current.publishedAt).toBeTruthy();
      expect(current.nodeIds.some(nodeId => canonicalJourneyLaunchable(cycle, nodeId))).toBe(true);
    }
    const swap = saved.findIndex(cycle => currentBoardInstance(cycle).boardId === next.boardId);
    expect(swap).toBeGreaterThan(0);
    expect(shown.slice(0, swap).every(id => id === shown[0])).toBe(true);
    expect(shown.slice(swap).every(id => id === shown[swap])).toBe(true);
    expect(saved[swap - 1]!.boards!.find(row => row.boardId === next.boardId)?.publishedAt ?? null).toBeNull();
    expect(lab.providerCalls).toBe(1);
  }, 60000);
});
