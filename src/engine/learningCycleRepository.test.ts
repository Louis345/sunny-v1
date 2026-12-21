import {linearJourneyFixture, choiceJourneyFixture} from "../scripts/fixtures/authoredJourney";
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, describe, expect, it } from "vitest";
import type { LearningProfile } from "../context/schemas/learningProfile";
import { getChildChart } from "../profiles/childChart";
import { publishBoardInstance } from "./learningBoardInstances";
import { writeActiveSessionPlan } from "./sessionPlanFromChart";
import {
  assertJourneyChoiceAvailable,
  createLearningCycle,
  canonicalJourneyLaunchable,
  getLearningCycle,
  repairHistoricalLearningCycleBeforePlanning,
  resetLearningCycleRuntimeEvidence,
  projectLearningCycle,
  projectLearningCyclePlanForWrite,
  recordLearningCycleCalibration,
  transitionLearningCycle,
  type CreateLearningCycleInput,
} from "./learningCycleRepository";

// I2: every temp root this file makes is removed after the file runs.
const tempRoots: string[] = [];
afterAll(() => { for (const dir of tempRoots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function root(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-learning-cycle-"));
  tempRoots.push(dir);
  return dir;
}

function input(): CreateLearningCycleInput {
  return {
    childId: "reina",
    homeworkId: "hw-math-cycle",
    domain: "math",
    assignment: {
      title: "Multiplication facts and equal groups",
      contentFingerprint: "fingerprint-1",
      capturedEvidenceIds: ["assignment:pdf:1"],
      targets: ["5x2", "5x5", "pencils-word-problem"],
    },
    academicTheory: {
      theoryId: "academic-theory-1",
      revision: 1,
      hypothesis: "Reina recalls x2 facts but needs equal-groups transfer evidence.",
      supportCriteria: ["accuracy >= 0.8"],
      reviseCriteria: ["frustration >= 0.5"],
      falsifyCriteria: ["accuracy < 0.5"],
    },
    engagementTheory: null,
    nodes: [
      {
        nodeId: "baseline-facts",
        role: "baseline" as const,
        title: "Fact Blaster",
        state: "ready" as const,
        academicTarget: { domain: "math", skill: "multiplication_fluency", targets: ["5x2", "5x5"] },
        algorithmOwner: "retrieval-practice",
        theoryId: "academic-theory-1",
        experimentId: "experiment-facts",
        mechanic: "fact-retrieval-speed",
        theme: "space arcade",
        openingScreen: {
          title: "Fact Blaster",
          purpose: "Solve multiplication facts to charge the blaster.",
        },
        generationPrompt: {
          promptId: "prompt-baseline-facts",
          createdFromEvidenceIds: ["assignment:pdf:1"],
          text: "Build a multiplication fact-retrieval activity.",
        },
        artifactBinding: null,
        artwork: { status: "pending" as const, localPath: null, prompt: "fact blaster icon" },
        sfxContract: ["tap", "correct", "incorrect", "progress", "complete"],
        companionContract: { events: ["correct_answer", "wrong_answer", "session_complete"] },
        evidenceContract: { academic: true, engagement: true, companionObservations: true },
        evidenceIds: [],
      },
      {
        nodeId: "quest",
        role: "quest" as const,
        title: "Quest",
        state: "locked" as const,
        academicTarget: { domain: "math", skill: "multiplication_transfer", targets: [] },
        algorithmOwner: "mastery-gating",
        theoryId: "academic-theory-1",
        experimentId: "experiment-quest",
        mechanic: "generated-after-baseline",
        theme: "pending",
        openingScreen: { title: "Quest", purpose: "Locked until baseline evidence is ready." },
        generationPrompt: null,
        artifactBinding: null,
        artwork: { status: "placeholder" as const, localPath: "/thumbnails/quest.svg", prompt: null },
        sfxContract: ["tap", "complete"],
        companionContract: { events: ["session_complete"] },
        evidenceContract: { academic: true, engagement: true, companionObservations: true },
        evidenceIds: [],
      },
      {
        nodeId: "boss",
        role: "boss" as const,
        title: "Boss",
        state: "locked" as const,
        academicTarget: { domain: "math", skill: "multiplication_mastery", targets: [] },
        algorithmOwner: "mastery-gating",
        theoryId: "academic-theory-1",
        experimentId: "experiment-boss",
        mechanic: "generated-after-quest",
        theme: "pending",
        openingScreen: { title: "Boss", purpose: "Locked until Quest evidence is ready." },
        generationPrompt: null,
        artifactBinding: null,
        artwork: { status: "placeholder" as const, localPath: "/thumbnails/boss.svg", prompt: null },
        sfxContract: ["tap", "complete"],
        companionContract: { events: ["session_complete"] },
        evidenceContract: { academic: true, engagement: true, companionObservations: true },
        evidenceIds: [],
      },
    ],
  };
}

/** Explicit test-authored publication; inventory alone is historical data. */
function authoredInput(base = input(), definition = linearJourneyFixture(["baseline-facts"])): CreateLearningCycleInput {
  base = {...base, nodes: base.nodes.filter(node => node.nodeId === "baseline-facts")};
  const activity = definition.portals.find(portal => portal.id === "baseline-facts")!;
  if (activity.label === "baseline-facts") activity.label = "Fact Blaster";
  const board = publishBoardInstance({...base, boards: []} as never, {
    definition, kind: "teaching", predecessorBoardId: null, plannerDecisionId: "recorded-planner",
    evidenceIds: ["assignment:pdf:1"], nodeIds: ["baseline-facts"], publishedAt: "2026-07-11T20:00:00.000Z",
  });
  return {...base, boards: [board]};
}

function observed(nodeId: string, academicEvidence: Array<{ evidenceId: string; summary: string; accuracy?: number }>, engagementEvidence: Array<{ evidenceId: string; summary: string }> = []) {
  return { type: "instrument_observed" as const, nodeId, observations: [], academicEvidence, engagementEvidence, companionObservations: [] };
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), "utf8");
}

function minimalProfile(): LearningProfile {
  return {
    demographics: { age: 8, grade: "3", dyslexia: false, adhd: false, languages: ["en"] },
    name: "Reina",
    interests: [],
    goals: [],
    sessionStats: { totalSessions: 0, totalWordsMastered: 0, currentStreak: 0 },
    moodHistory: [],
    pendingHomework: {
      weekOf: "2026-07-11",
      homeworkId: "hw-math-cycle",
      testDate: null,
      wordList: [],
      generatedAt: "2026-07-11T20:00:00.000Z",
      nodes: [],
    },
  } as unknown as LearningProfile;
}

describe("canonical learning cycle repository", () => {
  it("records returned graded work as fact without interpreting or changing lifecycle", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir, now: new Date("2026-07-17T12:00:00.000Z") });
    const updated = recordLearningCycleCalibration("reina", "hw-math-cycle", {
      calibrationId: "calibration-returned-1",
      gradedAt: "2026-07-24T12:00:00.000Z",
      score: 0.8,
      status: "supported",
      gradedItems: [
        { target: "5x2", correct: true },
        { target: "pencils-word-problem", correct: false, note: "added groups" },
      ],
      sourceFile: "returned-math.pdf",
      reason: "Returned assignment broadly supported the preregistered theory.",
      nextAction: "Preserve fact practice and revise story translation support.",
    }, { rootDir, now: new Date("2026-07-24T12:00:00.000Z") });

    expect(updated.homeworkId).toBe("hw-math-cycle");
    expect(updated.calibrations).toHaveLength(1);
    expect(updated.calibrations?.[0]?.gradedItems).toHaveLength(2);
    expect(updated.lifecycle).toBe("baseline_ready");
    expect(updated.decisionHistory.at(-1)).toMatchObject({
      eventType: "graded_work_received",
      evidenceIds: ["calibration-returned-1"],
    });
    expect(updated.decisionHistory.at(-1)).not.toHaveProperty("status");
  });

  it("repairs impossible historical progression before child-chart planning begins", () => {
    const rootDir = root();
    const created = createLearningCycle(input(), { rootDir });
    const file = path.join(rootDir, "src/context/reina/homework/cycles/hw-math-cycle.json");
    const corrupted = structuredClone(created);
    corrupted.lifecycle = "quest_generating";
    corrupted.nodes.find((node) => node.role === "quest")!.state = "generating";
    corrupted.nodes.find((node) => node.role === "boss")!.state = "completed";
    fs.writeFileSync(file, JSON.stringify(corrupted, null, 2), "utf8");

    const repaired = repairHistoricalLearningCycleBeforePlanning("reina", "hw-math-cycle", { rootDir });

    expect(repaired?.lifecycle).toBe("baseline_ready");
    expect(repaired?.nodes.find((node) => node.role === "quest")?.state).toBe("locked");
    expect(repaired?.nodes.find((node) => node.role === "boss")?.state).toBe("locked");
  });

  it("creates and reads one versioned canonical cycle file", () => {
    const rootDir = root();
    const cycle = createLearningCycle(input(), { rootDir, now: new Date("2026-07-11T20:00:00.000Z") });
    const file = path.join(rootDir, "src/context/reina/homework/cycles/hw-math-cycle.json");

    expect(fs.existsSync(file)).toBe(true);
    expect(cycle.schemaVersion).toBe(2);
    expect(cycle.revision).toBe(1);
    expect(getLearningCycle("reina", "hw-math-cycle", { rootDir })).toEqual(cycle);
  });

  /** 2026-10-23 inventory of board hard stops: a title rule ran on every read, so two activities sharing
   * a title, or an opening heading that differed from the portal title, made the child's whole record
   * unreadable and no board appeared. Titles are the Planner's words for the child, not identities. */
  it("reads a cycle whose activities share a title or whose opening heading differs", () => {
    const rootDir = root();
    const relaxed = input();
    const [first, second] = relaxed.nodes;
    (second as { title: string }).title = first.title;
    (first as { openingScreen: { title: string; purpose: string } }).openingScreen = { ...first.openingScreen, title: "A different heading" };
    expect(() => createLearningCycle(relaxed, { rootDir })).not.toThrow();
    expect(getLearningCycle(relaxed.childId, relaxed.homeworkId, { rootDir })?.nodes[1].title).toBe(first.title);
  });

  it("rejects a cycle whose Boss has progressed before Quest evidence exists", () => {
    const rootDir = root();
    const invalid = input();
    const boss = invalid.nodes.find((node) => node.role === "boss");
    if (!boss) throw new Error("test fixture is missing Boss");
    (boss as { state: "locked" | "completed" }).state = "completed";

    expect(() => createLearningCycle(invalid, { rootDir })).toThrow(
      "learning_cycle_boss_progress_requires_quest_evidence",
    );
  });

  it("treats a legacy V1 homework cycle as not yet canonical", () => {
    const rootDir = root();
    const file = path.join(rootDir, "src/context/reina/homework/cycles/hw-math-cycle.json");
    writeJson(file, { homeworkId: "hw-math-cycle", subject: "math", nodes: [] });
    expect(getLearningCycle("reina", "hw-math-cycle", { rootDir })).toBeNull();
  });

  it("backs up a legacy V1 file before creating the canonical cycle", () => {
    const rootDir = root();
    const file = path.join(rootDir, "src/context/reina/homework/cycles/hw-math-cycle.json");
    writeJson(file, { homeworkId: "hw-math-cycle", subject: "math", nodes: [{ id: "old" }] });

    const cycle = createLearningCycle(input(), { rootDir });

    expect(cycle.schemaVersion).toBe(2);
    expect(getLearningCycle("reina", "hw-math-cycle", { rootDir })).toEqual(cycle);
    expect(JSON.parse(fs.readFileSync(`${file}.v1.backup`, "utf8"))).toMatchObject({ homeworkId: "hw-math-cycle" });
  });

  it("draws the board for the companion her chart names, and never writes the companion into the cycle", () => {
    const rootDir = root();
    const cycle = createLearningCycle(authoredInput(), { rootDir });
    const before = JSON.stringify(cycle);
    const projection = projectLearningCycle(cycle, { companion: { id: "matilda", name: "Matilda" } });

    expect(projection.activeSessionPlan.companionPolicy).toMatchObject({ companionId: "matilda", displayName: "Matilda" });
    expect(projection.adventureBoard.companion).toEqual({ id: "matilda", name: "Matilda" });
    expect(JSON.stringify(cycle)).toBe(before); // a companion change never touches learning evidence
  });

  it("projects the frozen definition deterministically without inventing encounters", () => {
    const rootDir = root();
    const cycle = createLearningCycle(authoredInput(), { rootDir });
    const first = projectLearningCycle(cycle);
    const second = projectLearningCycle(cycle);

    expect(second).toEqual(first);
    expect(first.activeSessionPlan.nodePlan.map((node) => node.title)).toEqual(["Fact Blaster"]);
    expect(first.adventureBoard.nodes.some((node) => node.kind === "quest" || node.kind === "boss")).toBe(false);
  });

  it.each([false,true])("keeps an unplayed practice activity usable after the selected route closes its evidence batch (blocked=%s)", (blocked) => {
    const rootDir = root();
    const plan = input();
    plan.childId = "lab-practice";
    plan.domain = "spelling";
    plan.nodes = ["lesson", "wheel", "check"].map(nodeId => ({ ...structuredClone(plan.nodes[0]!), nodeId, title: nodeId, openingScreen:{title:nodeId,purpose:"Practice"},
      artifactBinding:{contentId:nodeId,artifactId:nodeId,localArtifactPath:`/games/${nodeId}.html`,localArtworkPath:"/thumb.svg",contractFingerprint:nodeId,validationStatus:"passed"},
      implementationType: "monster-stampede", academicTarget: {domain:"spelling",skill:"practice",targets:["night"]} }));
    const definition = choiceJourneyFixture([{id:"a",label:"Lesson",nodeIds:["lesson"]},{id:"b",label:"Wheel",nodeIds:["wheel"]}],[],["check"]);
    plan.boards = [publishBoardInstance({...plan,boards:[]} as never,{definition,kind:"teaching",predecessorBoardId:null,plannerDecisionId:"plan",evidenceIds:[],nodeIds:["lesson","wheel","check"],publishedAt:"2026-07-11T20:00:00.000Z"})];
    let cycle = createLearningCycle(plan,{rootDir});
    const step = (event: Parameters<typeof transitionLearningCycle>[3]) => cycle = transitionLearningCycle(cycle.childId,cycle.homeworkId,cycle.revision,event,{rootDir});
    step({type:"journey_choice_selected",choiceId:"choice",optionId:"a",choiceEventId:"choose-a"});
    step(observed("lesson",[{evidenceId:"lesson-result",summary:"done"}]));
    step(observed("check",[{evidenceId:"final-result",summary:"done"}]));
    expect(cycle.lifecycle).toBe("baseline_evaluating");
    if (blocked) step({type:"block",reason:"planner_response_max_tokens"});
    const closed = structuredClone(cycle);
    expect(canonicalJourneyLaunchable(cycle,"wheel")).toBe(true);
    expect(projectLearningCycle(cycle).adventureBoard.nodes.find(node=>node.activityNodeId==="wheel")?.state).toBe("available");
    const response = {observationId:"extra-practice",itemId:"night",sourceId:"practice",result:{correct:true},assistance:{status:"unassisted",scaffolds:[]},exposure:"unseen",provenance:"independent_probe",observedAt:"2026-07-12T12:00:00Z",constructLinks:[],confounds:["measurement_role:fresh_checkpoint"]};
    step({...observed("wheel",[{evidenceId:"wheel-partial",summary:"practice"}]),completed:false,observations:[response as never]});
    expect(cycle.lifecycle).toBe(closed.lifecycle);
    step(observed("wheel",[{evidenceId:"wheel-finish",summary:"practice"}]));
    expect(cycle.nodes.find(node=>node.nodeId==="wheel")?.state).toBe("completed");
    expect(cycle.lifecycle).toBe(closed.lifecycle);
    expect(cycle.observations.slice(0,closed.observations.length)).toEqual(closed.observations);
    expect(cycle.observations.at(-1)).toMatchObject({provenance:"practice"});
    expect(cycle.observations.at(-1)?.confounds).toContain("measurement_role:practice");
    expect(cycle.academicPredictions).toEqual(closed.academicPredictions);
    expect(cycle.predictionEvaluations).toEqual(closed.predictionEvaluations);
  });

  // 2026-10-25 child feedback: a stop on her board said "Keep going" under its name and did nothing when
  // she tapped it. Activities were already open in any order, but the choice and the finish kept the
  // planned-order lock. Logs showed nothing (a lock is not an error); the lab asserted the lock as correct.
  it("never locks a stop on a spelling teaching board behind the planned order", () => {
    const plan = input();
    plan.domain = "spelling";
    const ids = ["chunks", "fast", "slow", "checkpoint"];
    plan.nodes = ids.map((id) => ({
      ...structuredClone(plan.nodes[0]!), nodeId: id, title: id, openingScreen: { title: id, purpose: "Spelling practice" },
      academicTarget: { domain: "spelling", skill: "spelling", targets: ["tomorrow"] }, implementationType: "word-radar",
      artifactBinding: { contentId: id, artifactId: id, localArtifactPath: `/games/${id}.html`, localArtworkPath: "/thumbnails/activities/word-radar.svg", contractFingerprint: id, validationStatus: "passed" },
    }));
    const cycle = createLearningCycle(plan, { rootDir: root() });
    const definition = choiceJourneyFixture([{ id: "fast", label: "Fast", nodeIds: ["fast"] }, { id: "slow", label: "Slow", nodeIds: ["slow"] }], ["chunks"], ["checkpoint"]);
    cycle.boards = [publishBoardInstance(cycle, { kind: "teaching", predecessorBoardId: null, plannerDecisionId: "decision-1", evidenceIds: [], nodeIds: ids, definition, publishedAt: cycle.createdAt })];
    cycle.lifecycle = "board_ready";
    const board = projectLearningCycle(cycle).adventureBoard;
    // Nothing she sees is locked: she may choose her path before the first stop, and the finish is a goal, not a wall.
    expect(board.nodes.filter((node) => node.state === "locked").map((node) => `${node.id}: ${node.lock?.label}`)).toEqual([]);
    expect(board.choiceSets![0]!.options.map((option) => option.state)).toEqual(["available", "available"]);
    expect(() => assertJourneyChoiceAvailable(cycle, "choice", "slow")).not.toThrow();
    // The planned order is still shown as the suggestion.
    expect(board.progress?.currentNodeId).toBe("chunks");
    // Once the board is done, the choice shows as made and opens nothing.
    const done = structuredClone(cycle);
    done.routeSelection = { choices: { choice: "fast" }, experimentId: "choice", selectedRouteId: "choice=fast", selectedAt: cycle.createdAt, choiceEventId: "e", history: [] } as never;
    for (const node of done.nodes) if (node.nodeId !== "slow") node.state = "completed";
    const finished = projectLearningCycle(done).adventureBoard.nodes;
    expect(finished.filter((node) => node.state === "locked").map((node) => `${node.id}: ${node.lock?.label}`)).toEqual([]);
    expect(finished.find((node) => node.id === "choice")).toMatchObject({ state: "completed" });
    expect(finished.find((node) => node.id === "choice")!.choiceSetId).toBeUndefined();
    expect(finished.find((node) => node.id === "end")!.state).toBe("completed");
    // An older board saved without a definition, drawn from its saved presentation, opens in any order too.
    const legacy = structuredClone(cycle);
    delete legacy.boards![0]!.definition;
    expect(projectLearningCycle(legacy, { presentationPlan: { adventureBoard: board } as never }).adventureBoard.nodes.filter((node) => node.lock?.reason === "planner-sequence").map((node) => node.id)).toEqual([]);
  });

  it("opens every prepared spelling teaching activity without a sequence prerequisite", () => {
    // Human-approved change: a suggested teaching order must not lock prepared activities.
    const plan = input();
    plan.domain = "spelling";
    plan.nodes = ["chunks", "practice", "checkpoint"].map((id) => ({
      ...structuredClone(plan.nodes[0]!),
      nodeId: id,
      title: id,
      openingScreen: { title: id, purpose: "Spelling practice" },
      academicTarget: { domain: "spelling", skill: "spelling", targets: ["tomorrow"] },
      implementationType: "word-radar",
      artifactBinding: {
        contentId: id, artifactId: id, localArtifactPath: `/games/${id}.html`,
        localArtworkPath: "/thumbnails/activities/word-radar.svg",
        contractFingerprint: id, validationStatus: "passed",
      },
    }));
    const cycle = createLearningCycle(plan, { rootDir: root() });
    cycle.boards = [publishBoardInstance(cycle, {
      kind: "teaching", predecessorBoardId: null, plannerDecisionId: "decision-1",
      evidenceIds: [], nodeIds: ["chunks", "practice", "checkpoint"], definition: linearJourneyFixture(["chunks", "practice", "checkpoint"]), publishedAt: cycle.createdAt,
    })];
    cycle.lifecycle = "board_ready";

    const before = projectLearningCycle(cycle).adventureBoard.nodes;
    expect(before.find((node) => node.id === "chunks")?.state).toBe("available");
    expect(before.find((node) => node.id === "practice")).toMatchObject({
      state: "available", action: { type: "launch-activity", payloadId: "practice" },
    });
    expect(canonicalJourneyLaunchable(cycle, "practice")).toBe(true);
    expect(canonicalJourneyLaunchable(cycle, "chunks")).toBe(true);
    expect(before.find((node) => node.id === "checkpoint")?.state).toBe("available");
    for (const lifecycle of ["baseline_evaluating","awaiting_calibration","complete"] as const) {
      const finished = {...structuredClone(cycle),lifecycle};
      expect(canonicalJourneyLaunchable(finished,"practice")).toBe(true);
      expect(projectLearningCycle(finished).adventureBoard.nodes.find(node=>node.id==="practice")?.state).toBe("available");
    }
    const unavailable = structuredClone(cycle);
    unavailable.nodes[1]!.state = "blocked";
    unavailable.nodes[1]!.notReadyReason = "artifact_missing";
    expect(canonicalJourneyLaunchable(unavailable, "practice")).toBe(false);
    // A stop she cannot play is left off her board, never drawn locked (#28).
    expect(projectLearningCycle(unavailable).adventureBoard.nodes.find(node => node.id === "practice")?.state).toBe("hidden");
    const unfinishedBuilder = structuredClone(cycle);
    unfinishedBuilder.nodes[1]!.implementationType = "word-builder";
    expect(canonicalJourneyLaunchable(unfinishedBuilder, "practice")).toBe(false);
    expect(projectLearningCycle(unfinishedBuilder).adventureBoard.nodes.find(node => node.id === "practice")).toMatchObject({ state: "hidden" });
    const legacyBuilder = structuredClone(unfinishedBuilder);
    legacyBuilder.boards![0]!.kind = "legacy";
    delete legacyBuilder.boards![0]!.definition;
    expect(canonicalJourneyLaunchable(legacyBuilder, "practice")).toBe(false);
    const partial = structuredClone(cycle);
    partial.nodes[0]!.state = "active";
    // An incomplete instrument is not a live launch lease; switching remains allowed.
    expect(canonicalJourneyLaunchable(partial, "practice")).toBe(true);
    expect(projectLearningCycle(partial).adventureBoard.nodes.find(node => node.id === "practice")?.state).toBe("available");
    const successor = structuredClone(cycle);
    successor.boards![0]!.kind = "successor";
    expect(canonicalJourneyLaunchable(successor, "practice")).toBe(true);
    // One pipeline (owner, 2026-11-08): a math board's built stops are open too; other subjects keep their path.
    const math = structuredClone(cycle);
    math.domain = "math";
    expect(canonicalJourneyLaunchable(math, "practice")).toBe(true);
    expect(projectLearningCycle(math).adventureBoard.nodes.find(node => node.id === "practice")?.state).toBe("available");
    const reading = structuredClone(cycle);
    reading.domain = "reading";
    expect(canonicalJourneyLaunchable(reading, "practice")).toBe(false);
    expect(projectLearningCycle(reading).adventureBoard.nodes.find(node => node.id === "practice")?.state).toBe("locked");
    const probe = structuredClone(cycle);
    probe.boards![0]!.kind = "probe";
    expect(canonicalJourneyLaunchable(probe, "practice")).toBe(false);
    expect(projectLearningCycle(probe).adventureBoard.nodes.find(node => node.id === "practice")?.state).toBe("locked");

    cycle.nodes[0]!.state = "completed";
    const after = projectLearningCycle(cycle).adventureBoard.nodes;
    expect(after.find((node) => node.id === "chunks")?.state).toBe("completed");
    expect(after.find((node) => node.id === "practice")?.state).toBe("available");

    const legacy = structuredClone(projectLearningCycle(cycle).activeSessionPlan);
    legacy.adventureBoard!.nodes.splice(2, 0, {
      ...legacy.adventureBoard!.nodes.find((node) => node.id === "practice")!,
      id: "phantom-choice", label: "Choose Path", kind: "choice-gate",
    });
    legacy.adventureBoard!.edges.push({
      id: "legacy-branch", from: "chunks", to: "phantom-choice", state: "available",
    });
    legacy.adventureBoard!.choiceSets = [{
      id: "legacy-choice", kind: "baseline-route", title: "Choose Path",
      options: [{ id: "legacy-option", label: "Practice", state: "available", nodeId: "practice" }],
    }];
    const merged = projectLearningCycle(cycle, { presentationPlan: legacy }).adventureBoard;
    expect(merged.nodes.map((node) => node.id)).not.toContain("phantom-choice");
    expect(merged.choiceSets ?? []).toEqual([]);
    expect(merged.edges.some((edge) => edge.to === "phantom-choice")).toBe(false);
    expect(merged.nodes.find((node) => node.id === "practice")?.state).toBe("available");
  });

  it("gives a ready linear teaching reward a launch action when its presentation has no choice set", () => {
    // Human catch: Ila tapped Reward Break after finishing practice, but no game opened.
    // The merged board discarded choice sets while retaining open-choice-set on the reward.
    const plan = input();
    plan.domain = "spelling";
    plan.nodes = ["practice", "reward"].map((id) => ({
      ...structuredClone(plan.nodes[0]!),
      nodeId: id,
      title: id === "reward" ? "Reward Break" : "Practice",
      openingScreen: { title: id === "reward" ? "Reward Break" : "Practice", purpose: "Spelling session" },
      role: id === "reward" ? "mystery" as const : "baseline" as const,
      state: id === "practice" ? "completed" as const : "ready" as const,
      implementationType: id === "reward" ? "mystery" as const : "word-radar" as const,
      academicTarget: { domain: "spelling", skill: "spelling", targets: id === "reward" ? [] : ["tomorrow"] },
      artifactBinding: {
        contentId: id, artifactId: id, localArtifactPath: `/games/${id}.html`,
        localArtworkPath: "/thumbnails/mystery-fallback.svg",
        contractFingerprint: id, validationStatus: "passed" as const,
      },
    }));
    const cycle = createLearningCycle(plan, { rootDir: root() });
    cycle.boards = [publishBoardInstance(cycle, {
      kind: "teaching", predecessorBoardId: null, plannerDecisionId: "decision-1",
      evidenceIds: [], nodeIds: ["practice", "reward"], definition: linearJourneyFixture(["practice", "reward"]), publishedAt: cycle.createdAt,
    })];
    cycle.lifecycle = "board_ready";
    const presentationPlan = structuredClone(projectLearningCycle(cycle).activeSessionPlan);
    presentationPlan.adventureBoard!.choiceSets = [];

    const board = projectLearningCycle(cycle, { presentationPlan }).adventureBoard;
    expect(board.nodes.find((node) => node.id === "reward")).toMatchObject({
      state: "available", action: { type: "launch-activity", payloadId: "reward" },
    });
    expect(board.nodes.find((node) => node.id === "reward")?.choiceSetId).toBeUndefined();
  });

  it("offers verified Planner routes before either route has been selected", () => {
    // Human catch: the whole board was published, yet every route looked locked.
    // Publication logs counted artifacts; the lab never required an available choice at the child-facing entry.
    const plan = input();
    plan.domain = "spelling";
    plan.nodes = ["route-one", "route-two"].map((id) => ({
      ...structuredClone(plan.nodes[0]!), nodeId: id, title: id, state: "locked" as const,
      openingScreen: { title: id, purpose: "Try a spelling route" },
      academicTarget: { domain: "spelling", skill: "spelling", targets: ["tomorrow"] },
      artifactBinding: { contentId: id, artifactId: id, localArtifactPath: `/games/${id}.html`,
        localArtworkPath: "/thumbnails/activities/word-radar.svg", contractFingerprint: id, validationStatus: "passed" as const },
    }));
    const cycle = createLearningCycle(plan, { rootDir: root() });
    const experiment = { experimentId: "agency-one", sharedNodeIds: [], routes: [
      { routeId: "first", nodeIds: ["route-one"] },
      { routeId: "second", nodeIds: ["route-two"] },
    ] };
    cycle.boards = [publishBoardInstance(cycle, {
      kind: "teaching", predecessorBoardId: null, plannerDecisionId: "decision-1",
      evidenceIds: [], nodeIds: ["route-one", "route-two"], definition: choiceJourneyFixture([{id:"first",label:"First",nodeIds:["route-one"]},{id:"second",label:"Second",nodeIds:["route-two"]}]), agencyExperiment: experiment,
      publishedAt: cycle.createdAt,
    })];
    cycle.agencyExperiment = experiment;
    cycle.lifecycle = "board_ready";
    const board = projectLearningCycle(cycle).adventureBoard;
    expect(board.choiceSets?.find((set) => set.kind === "baseline-route")?.options.map((option) => option.state))
      .toEqual(["available", "available"]);
    expect(board.nodes.find((node) => node.id === "choice")?.state).toBe("available");
  });

  it.each(["math", "spelling"] as const)("does not add %s encounter markers absent from the authored definition", (domain) => {
    const rootDir = root();
    const domainInput = input();
    domainInput.domain = domain;
    domainInput.nodes = domainInput.nodes.map((node) => ({ ...node, academicTarget: { ...node.academicTarget, domain } }));
    const projection = projectLearningCycle(createLearningCycle(authoredInput(domainInput), { rootDir }));

    expect(projection.activeSessionPlan.nodePlan.map((node) => node.id)).toEqual(["baseline-facts"]);
    expect(projection.adventureBoard.nodes.some((node) => node.kind === "quest" || node.kind === "boss")).toBe(false);
    expect(projection.adventureBoard.edges.some((edge) => edge.to === "quest" || edge.to === "boss")).toBe(false);
  });

  it("retains inventory-only historical placeholders as history without inventing a child-facing board", () => {
    // Missing historical presentation remains history; inventory cannot invent a board.
    const rootDir = root();
    const legacyInput = input();
    legacyInput.domain = "spelling";
    legacyInput.nodes.splice(1, 0, {
      ...legacyInput.nodes[0]!,
      implementationType: "mystery",
      nodeId: "node-unused",
      role: "mystery",
      title: "placeholder-unused",
      state: "ready",
      academicTarget: { domain: "spelling", skill: "unused", targets: [] },
      openingScreen: { title: "placeholder-unused", purpose: "Unused Planner placeholder." },
      generationPrompt: null,
      artifactBinding: null,
    });

    const cycle = createLearningCycle(legacyInput, { rootDir });
    expect(cycle.nodes.some((node) => node.nodeId === "node-unused")).toBe(true);
    expect(() => projectLearningCycle(cycle)).toThrow("board_definition_missing");
    expect(getLearningCycle("reina", "hw-math-cycle", {rootDir})).toEqual(cycle);
  });

  it("preserves the AI-authored board presentation for the current board", () => {
    const rootDir = root();
    const definition = linearJourneyFixture(["baseline-facts"]);
    definition.title = "The Clockwork Sky Harbor";
    definition.theme.background = { type: "image", value: "/generated/sky-harbor.jpeg" } as never;
    definition.portals.find(portal => portal.id === "baseline-facts")!.label = "Sky Facts";
    const created = createLearningCycle(authoredInput(input(), definition), { rootDir });
    const bound = transitionLearningCycle("reina", "hw-math-cycle", created.revision, {
      type: "artifact_bound",
      nodeId: "baseline-facts",
      artifact: {
        contentId: "content:fact:1",
        artifactId: "artifact:fact:1",
        localArtifactPath: "/games/fact.html",
        localArtworkPath: "/generated/fact.png",
        contractFingerprint: "fact-contract-1",
        validationStatus: "passed",
      },
    }, { rootDir });
    const canonical = projectLearningCycle(bound);
    const authoredPlan = {
      ...canonical.activeSessionPlan,
      planId: "ai-authored-board",
      nodePlan: canonical.activeSessionPlan.nodePlan.map((node) =>
        node.id === "baseline-facts" ? { ...node, thumbnailUrl: "/generated/baseline-dedicated-thumbnail.png" } : node),
      adventureBoard: {
        ...canonical.adventureBoard,
        title: "The Clockwork Sky Harbor",
        theme: { ...canonical.adventureBoard.theme, background: { type: "image" as const, value: "/generated/sky-harbor.jpeg" } },
        nodes: canonical.adventureBoard.nodes.map((node) => node.id === "baseline-facts"
          ? { ...node, label: "Sky Facts", shortLabel: "Sky Facts", thumbnailUrl: "/generated/baseline-dedicated-thumbnail.png" }
          : node),
        edges: canonical.adventureBoard.edges.map((edge) => ({ ...edge, id: `authored-${edge.id}` })),
      },
    };

    const projected = projectLearningCycle(bound, { presentationPlan: authoredPlan });
    const writeProjection = projectLearningCyclePlanForWrite("reina", authoredPlan, { rootDir });

    expect(projected.activeSessionPlan.planId).toBe("learning-cycle:hw-math-cycle:r2");
    expect(writeProjection).toEqual(projected.activeSessionPlan);
    expect(projected.adventureBoard.title).toBe("The Clockwork Sky Harbor");
    expect(projected.adventureBoard.theme.background).toEqual({ type: "image", value: "/generated/sky-harbor.jpeg" });
    expect(projected.adventureBoard.nodes.find((node) => node.id === "baseline-facts")).toMatchObject({
      label: "Sky Facts", thumbnailUrl: "/generated/fact.png",
    });
    expect(projected.adventureBoard.nodes.some((node) => node.kind === "quest" || node.kind === "boss")).toBe(false);
    expect(projected.adventureBoard.edges.map((edge) => edge.id)).toEqual(definition.edges.map((edge) => edge.id));
    expect(projectLearningCyclePlanForWrite("reina", projected.activeSessionPlan, { rootDir })).toEqual(projected.activeSessionPlan);
  });

  it.each(["spelling", "reading", "science"] as const)("leaves %s authored edge projection unchanged by math Discovery archival", domain => {
    const cycle = createLearningCycle(authoredInput({ ...input(), domain }), { rootDir: root() });
    const original = projectLearningCycle(cycle);
    delete cycle.boards;
    const presentationPlan = structuredClone(original.activeSessionPlan);
    const edge = { id: "authored-future-edge", from: "start", to: "unrevealed-territory", state: "locked" as const };
    presentationPlan.adventureBoard!.edges.push(edge);
    expect(projectLearningCycle(cycle, { presentationPlan }).adventureBoard.edges).toContainEqual(edge);
  });

  it("projects completed canonical nodes as replayable completed board nodes", () => {
    const rootDir = root();
    const cycle = createLearningCycle(authoredInput(), { rootDir });
    const ready = transitionLearningCycle("reina", "hw-math-cycle", cycle.revision, {type:"artifact_bound",nodeId:"baseline-facts",artifact:{contentId:"fact",artifactId:"fact",localArtifactPath:"/games/fact.html",localArtworkPath:"/fact.png",contractFingerprint:"fact",validationStatus:"passed"}}, {rootDir});
    const completed = transitionLearningCycle("reina", "hw-math-cycle", ready.revision,
      observed("baseline-facts", [{ evidenceId: "attempt:complete", summary: "Completed", accuracy: 1 }]), { rootDir });

    const boardNode = projectLearningCycle(completed).adventureBoard.nodes
      .find((node) => node.id === "baseline-facts");

    expect(boardNode?.state).toBe("completed");
    expect(boardNode?.action?.type).toBe("launch-activity");
  });

  /** 2026-10-23 decoupling: the saved active-plan file is a copy of the chart. A copy that disagreed
   * threw on write ("projection drift") instead of simply being rewritten from the chart. */
  it("writes the chart's version of a plan copy instead of refusing a drifted one", () => {
    const rootDir = root();
    const cycle = createLearningCycle(authoredInput(), { rootDir });
    const projection = projectLearningCycle(cycle).activeSessionPlan;
    writeJson(path.join(rootDir, "src/context/reina/learning_profile.json"), minimalProfile());
    const drifted = { ...projection, nodePlan: projection.nodePlan.map((node, index) => index === 0 ? { ...node, title: "Rocket Launch Countdown" } : node) };
    expect(() => writeActiveSessionPlan("reina", drifted, { rootDir })).not.toThrow();
    const saved = JSON.parse(fs.readFileSync(path.join(rootDir, "src/context/reina/learning_profile.json"), "utf8"));
    expect(saved.activeSessionPlan.nodePlan[0].title).toBe(projection.nodePlan[0].title);
  });

  it("records engagement mirror updates as canonical versioned transitions", () => {
    const rootDir = root();
    const cycle = createLearningCycle(input(), { rootDir });
    const theory = { theoryId: "engagement-1", childId: "reina", domain: "math", hypothesis: "Reina may prefer puzzles", dimensions: {}, promptDirectives: { prefer: ["puzzle"], avoid: [], vary: [], holdConstant: ["targets"] }, evidence: [], nextExperiment: null, updatedAt: "2026-07-11T20:30:00.000Z" } as unknown as NonNullable<typeof cycle.engagementTheory>;
    const next = transitionLearningCycle("reina", "hw-math-cycle", cycle.revision, { type: "engagement_theory_updated", theory, reason: "Choice and completion evidence revised preference theory." }, { rootDir });
    expect(next.engagementTheory).toEqual(theory);
    expect(next.decisionHistory.at(-1)?.eventType).toBe("engagement_theory_updated");
  });

  it("retires a bound artifact that fails a later semantic audit", () => {
    const rootDir = root();
    const cycle = createLearningCycle(input(), { rootDir });
    const bound = transitionLearningCycle("reina", "hw-math-cycle", cycle.revision, { type: "artifact_bound", nodeId: "baseline-facts", artifact: { contentId: "bad", artifactId: "bad", localArtifactPath: "/games/bad.html", localArtworkPath: "/generated/bad.png", contractFingerprint: "bad", validationStatus: "passed" } }, { rootDir });
    const rejected = transitionLearningCycle("reina", "hw-math-cycle", bound.revision, { type: "artifact_rejected", nodeId: "baseline-facts", reason: "Rendered title did not match the node contract." }, { rootDir });
    expect(rejected.nodes.find((node) => node.nodeId === "baseline-facts")?.artifactBinding).toBeNull();
    expect(rejected.nodes.find((node) => node.nodeId === "baseline-facts")?.state).toBe("blocked");
  });

  it("preserves browser validation proof through the canonical plan projection", () => {
    const rootDir = root();
    const cycle = createLearningCycle(authoredInput(), { rootDir });
    const proof = {
      engine: "playwright" as const,
      passed: true,
      worldStateChanged: true,
      screenshotPaths: ["/tmp/open.png", "/tmp/play.png", "/tmp/complete.png"],
    };
    const bound = transitionLearningCycle("reina", "hw-math-cycle", cycle.revision, {
      type: "artifact_bound",
      nodeId: "baseline-facts",
      artifact: {
        contentId: "content:fact:1",
        artifactId: "artifact:fact:1",
        localArtifactPath: "/games/fact.html",
        localArtworkPath: "/generated/fact.png",
        contractFingerprint: "fact-contract-1",
        validationStatus: "passed",
        validationProof: proof,
      },
    }, { rootDir });

    expect(projectLearningCycle(bound).activeSessionPlan.nodePlan[0]?.validationProof).toEqual(proof);
    expect(projectLearningCycle(bound).activeSessionPlan.nodePlan[0]?.date).toBe("hw-math-cycle");
  });

  it("rejects stale writers", () => {
    const rootDir = root();
    const cycle = createLearningCycle(input(), { rootDir });
    expect(() => transitionLearningCycle("reina", "hw-math-cycle", 0, {
      type: "block",
      reason: "stale writer test",
    }, { rootDir })).toThrow("learning_cycle_revision_conflict");
    expect(getLearningCycle("reina", "hw-math-cycle", { rootDir })?.revision).toBe(cycle.revision);
  });

  it("makes the child chart expose and project the canonical cycle over stale legacy plans", () => {
    const rootDir = root();
    writeJson(path.join(rootDir, "children.config.json"), {
      defaultCompanionId: "elli",
      childCompanionIds: { reina: "elli" },
      childProfiles: {},
      companions: {
        elli: {
          name: "Elli",
          vrmUrl: "/companions/sample.vrm",
          expressions: {},
          faceCamera: { position: [0, 1.4, 0.8], target: [0, 1.4, 0] },
          dopamineGames: [],
        },
      },
    });
    writeJson(path.join(rootDir, "src/context/reina/learning_profile.json"), minimalProfile());
    writeJson(path.join(rootDir, "src/context/reina/plans/active_session_plan.json"), {
      version: 1,
      childId: "reina",
      current: { planId: "stale-legacy-plan", nodePlan: [] },
      activeByDomain: {},
      updatedAt: "2026-07-11T19:00:00.000Z",
    });
    const cycle = createLearningCycle(authoredInput(), { rootDir });

    const chart = getChildChart("reina", { rootDir });
    expect(chart.learningCycle).toEqual(cycle);
    expect(chart.learningHistory.childId).toBe("reina");
    expect(chart.activeSessionPlan?.planId).toContain("learning-cycle:hw-math-cycle");
    expect(chart.activeSessionPlan?.nodePlan.map((node) => node.title)).toEqual([
      "Fact Blaster",
    ]);
  });

  it("keeps the canonical cycle visible when an AI-authored direct presentation exists", () => {
    const rootDir = root();
    writeJson(path.join(rootDir, "children.config.json"), {
      defaultCompanionId: "elli",
      childCompanionIds: { reina: "elli" },
      childProfiles: {},
      companions: {
        elli: {
          name: "Elli",
          vrmUrl: "/companions/sample.vrm",
          expressions: {},
          faceCamera: { position: [0, 1.4, 0.8], target: [0, 1.4, 0] },
          dopamineGames: [],
        },
      },
    });
    writeJson(path.join(rootDir, "src/context/reina/learning_profile.json"), minimalProfile());
    const cycle = createLearningCycle(authoredInput(), { rootDir });
    const canonicalPlan = projectLearningCycle(cycle).activeSessionPlan;
    writeJson(path.join(rootDir, "src/context/reina/homework/direct_experience_plan.json"), {
      homeworkId: "hw-math-cycle",
      activeSessionPlan: {
        ...canonicalPlan,
        planId: "ai-authored-board",
        adventureBoard: {
          ...canonicalPlan.adventureBoard,
          title: "The Clockwork Sky Harbor",
        },
      },
    });

    const chart = getChildChart("reina", { rootDir });

    expect(chart.learningCycle?.homeworkId).toBe("hw-math-cycle");
    expect(chart.activeSessionPlan?.planId).toBe("learning-cycle:hw-math-cycle:r1");
    expect(chart.activeSessionPlan?.adventureBoard?.title).toBe(cycle.boards![0].definition!.title);
  });

  it("reconciles re-ingestion without erasing accumulated evidence", () => {
    const rootDir = root();
    const created = createLearningCycle(input(), { rootDir });
    const measured = transitionLearningCycle("reina", "hw-math-cycle", created.revision,
      observed("baseline-facts", [{ evidenceId: "attempt:keep", summary: "evidence survives", accuracy: 0.8 }]), { rootDir });
    const replannedNodes = input().nodes.map((node) =>
      node.nodeId === "baseline-facts" ? { ...node, theme: "new controlled theme" } : node,
    );
    const reconciled = transitionLearningCycle("reina", "hw-math-cycle", measured.revision, {
      type: "plan_reconciled",
      assignment: input().assignment,
      academicTheory: { ...input().academicTheory, revision: 2 },
      engagementTheory: null,
      nodes: replannedNodes,
      reason: "Re-ingestion refreshed the plan without restarting the cycle.",
    }, { rootDir });

    expect(reconciled.revision).toBe(measured.revision + 1);
    expect(reconciled.evidence.academic.map((item) => item.evidenceId)).toContain("attempt:keep");
    expect(reconciled.nodes.find((node) => node.nodeId === "baseline-facts")?.theme).toBe("new controlled theme");
    expect(reconciled.lifecycle).toBe("baseline_ready");
    expect(reconciled.nodes.find((node) => node.role === "quest")?.state).toBe("locked");
    expect(reconciled.nodes.find((node) => node.role === "boss")?.state).toBe("locked");
  });

  it("preserves a preregistered prediction during re-ingestion after real observations exist", () => {
    const rootDir = root();
    const initial = input();
    const prediction = {
      predictionId: "prediction:equal-groups",
      theoryId: initial.academicTheory.theoryId,
      constructId: "math.multiplication.equal_groups",
      context: "returned work",
      horizon: "within_7_days",
      expectedMetric: { key: "academic.accuracy", min: 0.7, max: 0.9 },
      predictedErrorPatterns: [],
      confidence: 0.6,
      evidenceIds: ["assignment:pdf:1"],
      intervention: "equal-groups practice",
      evidenceLimit: "calibrated_mastery" as const,
      createdAt: "2026-07-18T12:00:00.000Z",
      lockedAt: "2026-07-18T12:00:00.000Z",
    };
    const cycle = createLearningCycle({ ...initial, academicPredictions: [prediction] }, { rootDir });
    const withObservation = structuredClone(cycle);
    withObservation.observations.push({
      observationId: "obs:1", sourceId: "source:1", itemId: "item:1",
      constructLinks: [{ constructId: prediction.constructId, role: "primary", confidence: 1 }],
      result: { correct: true }, assistance: { status: "unassisted", scaffolds: [] },
      exposure: "unseen", provenance: "graded_work", observedAt: "2026-07-24T12:00:00.000Z", confounds: [],
    });
    const file = path.join(rootDir, "src/context/reina/homework/cycles/hw-math-cycle.json");
    fs.writeFileSync(file, JSON.stringify(withObservation, null, 2), "utf8");

    const reconciled = transitionLearningCycle("reina", "hw-math-cycle", cycle.revision, {
      type: "plan_reconciled",
      assignment: initial.assignment,
      academicTheory: initial.academicTheory,
      engagementTheory: null,
      nodes: initial.nodes,
      academicPredictions: [{ ...prediction, expectedMetric: { ...prediction.expectedMetric, min: 0.9 } }],
      reason: "Attempted retrospective rewrite.",
    }, { rootDir });

    expect(reconciled.academicPredictions).toEqual([prediction]);
  });

  it("archives adult preview evidence and restores the frozen program to its pre-play frontier", () => {
    const rootDir = root();
    const created = createLearningCycle(input(), { rootDir });
    const measured = transitionLearningCycle("reina", "hw-math-cycle", created.revision,
      observed("baseline-facts", [{ evidenceId: "adult-preview", summary: "Parent test", accuracy: 1 }], [{ evidenceId: "adult-rating", summary: "Parent rating" }]), { rootDir });

    const reset = resetLearningCycleRuntimeEvidence("reina", "hw-math-cycle", { rootDir });

    expect(fs.existsSync(reset.auditPath)).toBe(true);
    expect(reset.previousRevision).toBe(measured.revision);
    expect(reset.cycle.assignment).toEqual(measured.assignment);
    expect(reset.cycle.academicTheory).toEqual(measured.academicTheory);
    expect(reset.cycle.lifecycle).toBe("baseline_ready");
    expect(reset.cycle.evidence).toEqual({ academic: [], engagement: [], companionObservations: [] });
    expect(reset.cycle.observations).toEqual([]);
    expect(reset.cycle.decisionHistory).toEqual([]);
    expect(reset.cycle.nodes.find((node) => node.role === "baseline")?.state).toBe("ready");
    expect(reset.cycle.nodes.filter((node) => node.role === "quest" || node.role === "boss").every((node) => node.state === "locked")).toBe(true);
  });
});
