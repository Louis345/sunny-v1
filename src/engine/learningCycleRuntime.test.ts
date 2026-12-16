import {listBoardInstances} from './learningBoardInstances';
import {verifyPreparingBoardCanvas} from "./adventureBoardCanvas";
import {linearJourneyFixture} from '../scripts/fixtures/authoredJourney';
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createLearningCycle, getLearningCycle, projectLearningCycle, transitionLearningCycle, type CreateLearningCycleInput } from "./learningCycleRepository";
import { pageTimeFromKiosk, recordExitChoice, advanceCanonicalCycleFromEvidence, authorizeCanonicalPlannerRetry, parseCanonicalProgressionDecision, recordCanonicalNodeCompletion, recordCanonicalLateTries } from "./learningCycleRuntime";
import {runMathProviderStage} from "./adaptiveMathDiscovery";
import {authorizePlannerRecoveryFromArgs} from "../scripts/authorizePlannerRecovery";
import {plannerCanSee} from "../scripts/fixtures/plannerDoorRequest";

// I2: every temp root this file makes is removed after the file runs.
const tempRoots: string[] = [];
afterAll(() => { for (const dir of tempRoots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function root(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-cycle-runtime-"));
  tempRoots.push(dir);
  return dir;
}

function frozenItems(ids = ["2x5", "groups", "transfer-1", "synthesis-1", "unseen-transfer", "unseen-synthesis", "same-item", "checkpoint-1", "practice-1"]) {
 return ids.map(id=>({id,prompt:`Lab ${id}`,lineage:{sourceEvidenceIds:["pdf:1"],exposure:"unseen" as const,measurementRole:id==="practice-1"?"practice" as const:"fresh_checkpoint" as const},response:{mode:"numeric" as const,expected:10}}));
}
function successorOf(instrument: Record<string, unknown>, encounter?: "quest" | "boss") { return { boardDefinition:linearJourneyFixture([String(instrument.nodeId)]), instruments: [{ ...instrument, ...(encounter ? { encounter } : {}) }] } as never; }
function latest(cycle: { nodes: Array<{ nodeId: string; role: string }> }, role: "quest" | "boss") { return [...cycle.nodes].reverse().find((n) => n.role === role && n.nodeId.includes(":b"))!.nodeId; }
function prescription(nodeId: string) { return {nodeId,title:nodeId,academicTarget:'multiplication',mechanic:'lab',theme:'lab',openingPurpose:'Measure',creatorPrompt:'Build',items:frozenItems()}; }
function node(id: string, role: "baseline" | "quest" | "boss", state: "ready" | "locked" = "ready") {
  const title = role === "quest" ? "Quest" : role === "boss" ? "Boss" : id === "facts" ? "Fact Blaster" : "Story Solver";
  return {
    nodeId: id,
    role,
    title,
    state,
    academicTarget: { domain: "math", skill: "multiplication", targets: [id] },
    algorithmOwner: role === "baseline" ? "retrieval-practice" : "mastery-gating",
    theoryId: "theory-1",
    experimentId: `experiment-${id}`,
    mechanic: role === "baseline" ? id : `generated-after-${role === "quest" ? "baseline" : "quest"}`,
    theme: "math adventure",
    openingScreen: { title, purpose: `Practice ${id}` },
    generationPrompt: null,
    artifactBinding: role === "baseline" ? {
      contentId: `content-${id}`,
      artifactId: `artifact-${id}`,
      localArtifactPath: `/games/${id}.html`,
      localArtworkPath: `/generated/${id}.png`,
      contractFingerprint: `contract-${id}`,
      validationStatus: "passed" as const,
    } : null,
    artwork: { status: "ready" as const, localPath: `/generated/${id}.png`, prompt: null },
    sfxContract: ["tap", "correct", "incorrect", "progress", "complete"],
    companionContract: { events: ["session_complete"] },
    evidenceContract: { academic: true, engagement: true, companionObservations: true, itemContracts: Object.fromEntries(frozenItems().map(item=>[item.id,item])) },
    evidenceIds: [],
  };
}

function input(): CreateLearningCycleInput {
  return {
    childId: "reina",
    homeworkId: "hw-runtime",
    domain: "math",
    assignment: { title: "Multiplication", contentFingerprint: "fp", capturedEvidenceIds: ["pdf:1"], targets: ["facts", "story"] },
    academicTheory: { theoryId: "theory-1", revision: 1, hypothesis: "Measure recall and transfer", supportCriteria: ["accuracy >= .8"], reviseCriteria: ["accuracy < .8"], falsifyCriteria: ["accuracy < .5"] },
    engagementTheory: null,
    nodes: [node("facts", "baseline"), node("story", "baseline"), node("quest", "quest", "locked"), node("boss", "boss", "locked")],
  };
}

// Owner 2026-12-07: a Quest or Boss is always a new game built for her. The builder records whether the game reports
// hints; one that does lets her first tries count as on her own.
const BUILT_FOR_HER = { creativeProvenance: { rationale: "built for her", qualityPrediction: "plays", creatorPromptHash: "test", artworkPromptHash: "test", reportsHints: true } };

describe("canonical learning cycle runtime", () => {
  // 2026-11-01 owner: Ila clicks through the explainer. The Planner saw "lesson completed" either way, so it
  // could credit or blame a page she never read. The human saw it; the logs held only a total time.
  it("tells the Planner how she moved through an explainer page, as engagement evidence only", () => {
    const rootDir=root();
    createLearningCycle({...input(),nodes:[node("facts","baseline")]},{rootDir});
    const before=recordCanonicalNodeCompletion({childId:"reina",homeworkId:"hw-runtime",nodeId:"facts",sessionId:"plain",result:{completed:true,accuracy:1,timeSpent_ms:1000,targetResults:[{target:"checkpoint-1",correct:true,attemptedValue:"10"}]}},{rootDir})!;
    expect(before.evidence.engagement.at(-1)!.summary).not.toContain("page:");
    const after=recordCanonicalNodeCompletion({childId:"reina",homeworkId:"hw-runtime",nodeId:"facts",sessionId:"page",result:{completed:true,accuracy:1,timeSpent_ms:21000,targetResults:[{target:"checkpoint-1",correct:true,attemptedValue:"10"}],
      pageTime:{words:[{word:"raincoat",shownMs:4200,chunkTaps:0},{word:"daydream",shownMs:4100,chunkTaps:2}],questionMs:900,afterQuestionMs:1200}}},{rootDir})!;
    const summary=after.evidence.engagement.at(-1)!.summary;
    expect(summary).toContain("page: raincoat 4s, 0 tiles tapped; daydream 4s, 2 tiles tapped; answered the question in 1s; left 1s after it");
    expect(JSON.stringify(after.evidence.academic)).not.toContain("tiles tapped");
    expect(JSON.stringify(after.observations)).not.toContain("tiles tapped");
  });

  it("keeps her exit choice as engagement evidence, and it never changes the cycle's place", () => {
    const rootDir=root();
    const created=createLearningCycle({...input(),nodes:[node("facts","baseline")]},{rootDir});
    const after=recordExitChoice("reina","hw-runtime","save_for_next_time",{rootDir});
    expect(after.evidence.engagement.at(-1)!.summary).toBe("On the waiting screen she chose: save for next time.");
    expect(after.lifecycle).toBe(created.lifecycle);
    expect(after.observations).toEqual(created.observations);
    expect(after.evidence.academic).toEqual(created.evidence.academic);
  });

  it("reads only well-formed page time from the kiosk", () => {
    expect(pageTimeFromKiosk(undefined)).toBeUndefined();
    expect(pageTimeFromKiosk({words:"nope"})).toBeUndefined();
    expect(pageTimeFromKiosk({words:[{word:"x".repeat(200),shownMs:-5,chunkTaps:"a"},{shownMs:3}],questionMs:"soon"})).toEqual({words:[{word:"x".repeat(60),shownMs:0,chunkTaps:0}]});
    expect(pageTimeFromKiosk({words:Array.from({length:50},(_,index)=>({word:`w${index}`,shownMs:1,chunkTaps:0}))})!.words).toHaveLength(12);
  });

  it.each(["ready", "completed"] as const)("keeps %s Discovery out of generic teaching completion", (state) => {
    const rootDir=root();
    const before=createLearningCycle({...input(),nodes:[{...node("discovery","baseline"),role:"evaluation",state}]},{rootDir});
    expect(()=>recordCanonicalNodeCompletion({childId:"reina",homeworkId:"hw-runtime",sessionId:"unexpected",nodeId:"discovery",result:{completed:true,accuracy:1,timeSpent_ms:1,targetResults:[{target:"checkpoint-1",correct:true,attemptedValue:"10"}]}},{rootDir})).toThrow("learning_cycle_evaluation_requires_discovery_endpoint");
    expect(getLearningCycle("reina","hw-runtime",{rootDir})).toEqual(before);
    fs.rmSync(rootDir,{recursive:true,force:true});
  });

  it.each([false, true])("commits one pending decision across replay but not a changed learning path (blocked=%s)", async (blocked) => {
    const rootDir=root();
    createLearningCycle({...input(),nodes:[node("facts","baseline")]},{rootDir});
    const completion={childId:"reina",homeworkId:"hw-runtime",nodeId:"facts",result:{completed:true,accuracy:1,timeSpent_ms:1,targetResults:[{target:"checkpoint-1",correct:true,attemptedValue:"10"}]}};
    recordCanonicalNodeCompletion({...completion,sessionId:"first"},{rootDir});
    let calls=0;
    const pending=advanceCanonicalCycleFromEvidence({childId:"reina",homeworkId:"hw-runtime",decide:async(cycle)=>{
      calls++;
      if(blocked)transitionLearningCycle("reina","hw-runtime",cycle.revision,{type:"block",reason:"Parent paused"},{rootDir});
      else recordCanonicalNodeCompletion({...completion,sessionId:"replay"},{rootDir});
      return {status:"inconclusive",reason:"Collect fresh evidence next",progressionAction:"collect_more_evidence",preserve:[],change:[],testNext:[],nextEvidenceRequired:[],successor:successorOf(prescription("fresh-check"))};
    }},{rootDir});
    if(blocked) await expect(pending).rejects.toThrow("canonical_progression_stage_changed:baseline_evaluating->blocked");
    else {
      const after=await pending;
      expect(after.lifecycle).toBe("baseline_generating");
      expect(after.boards).toHaveLength(2);
      expect(after.observations).toHaveLength(2);
      expect(after.observations[1]?.provenance).toBe("practice");
      expect(after.decisionHistory.filter(d=>d.eventType==="theory_decided")).toHaveLength(1);
      expect(after.decisionHistory.at(-1)?.evidenceIds).not.toContain("replay:facts:completion");
    }
    expect(calls).toBe(1);
    fs.rmSync(rootDir,{recursive:true,force:true});
  });

  it("keeps one Planner decision when engagement theory updates while it decides", async () => {
    // Human catch: the final checkpoint closed revision 86, then the child's
    // post-activity choice updated engagement theory to 87 while the Planner
    // was running. A context guard rejected the answer; a bounded retry was added.
    // 2026-10-25 Saori catch: that retry collided with the saved tool turns and blocked
    // Reina's finished board. Engagement bookkeeping is later evidence, never a reason to
    // discard the decision for the batch that closed: one call, decision applied.
    const rootDir = root();
    createLearningCycle({ ...input(), nodes: [node("facts", "baseline")] }, { rootDir });
    recordCanonicalNodeCompletion({
      childId: "reina",
      homeworkId: "hw-runtime",
      sessionId: "final-checkpoint",
      nodeId: "facts",
      result: { completed: true, accuracy: 1, timeSpent_ms: 1_000, targetResults: [{ target: "checkpoint-1", correct: true, attemptedValue: "10" }] },
    }, { rootDir });
    let calls = 0;
    const decided = await advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      decide: async (cycle) => {
        calls += 1;
        if (calls === 1) {
          transitionLearningCycle("reina", "hw-runtime", cycle.revision, {
            type: "engagement_theory_updated",
            theory: {
              theoryId: "engagement-current",
              childId: "reina",
              domain: "math",
              hypothesis: "Puzzle persistence is worth testing",
              dimensions: {},
              promptDirectives: { prefer: ["puzzles"], avoid: [], vary: [], holdConstant: ["targets"] },
              evidence: [{ id: "choice-final", source: "choice_event", summary: "Finished and chose the map", observedAt: "2026-10-07T19:15:00.000Z" }],
              nextExperiment: null,
              updatedAt: "2026-10-07T19:15:00.000Z",
            } as never,
            reason: "Post-activity choice updated engagement context.",
          }, { rootDir });
        }
        return { status: "inconclusive", reason: "Collect fresh evidence next", progressionAction: "collect_more_evidence", preserve: [], change: [], testNext: [], nextEvidenceRequired: [], successor: successorOf(prescription("fresh-check")) };
      },
    }, { rootDir });

    expect(calls).toBe(1);
    expect(decided.lifecycle).toBe("baseline_generating");
    expect(decided.engagementTheory?.theoryId).toBe("engagement-current");
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  // No retry loop: however often the chart changes while it decides, the Planner is asked once.
  it("asks the Planner exactly once however often the chart changes", async () => {
    const rootDir = root();
    createLearningCycle({ ...input(), nodes: [node("facts", "baseline")] }, { rootDir });
    recordCanonicalNodeCompletion({
      childId: "reina", homeworkId: "hw-runtime", sessionId: "final-checkpoint", nodeId: "facts",
      result: { completed: true, accuracy: 1, timeSpent_ms: 1_000, targetResults: [{ target: "checkpoint-1", correct: true, attemptedValue: "10" }] },
    }, { rootDir });
    let calls = 0;
    const pending = advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      decide: async (cycle) => {
        calls += 1;
        transitionLearningCycle("reina", "hw-runtime", cycle.revision, {
          type: "engagement_theory_updated",
          theory: {
            theoryId: `engagement-${calls}`, childId: "reina", domain: "math", hypothesis: `Revision ${calls}`,
            dimensions: {}, promptDirectives: { prefer: [], avoid: [], vary: [], holdConstant: ["targets"] },
            evidence: [], nextExperiment: null, updatedAt: `2026-10-07T19:15:0${calls}.000Z`,
          } as never,
          reason: "Synthetic repeated context change.",
        }, { rootDir });
        return { status: "inconclusive", reason: "Collect fresh evidence next", progressionAction: "collect_more_evidence", preserve: [], change: [], testNext: [], nextEvidenceRequired: [], successor: successorOf(prescription("fresh-check")) };
      },
    }, { rootDir });

    await expect(pending).resolves.toMatchObject({ lifecycle: "baseline_generating" });
    expect(calls).toBe(1);
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it.each([
    { role: "baseline" as const, agency: false }, { role: "baseline" as const, agency: true },
    { role: "quest" as const, agency: false }, { role: "boss" as const, agency: false },
  ])("records completed $role replay as practice without resetting the frontier (agency=$agency)", ({ role, agency }) => {
    const rootDir = root();
    const original = createLearningCycle({
      ...input(), initialLifecycle: "quest_ready",
      nodes: [
        { ...node("facts", role), state: "completed", artifactBinding: node("facts", "baseline").artifactBinding }, node("story", "baseline"),
        ...(role === "boss" ? [{ ...node("quest", "quest"), state: "completed" as const, evidenceIds: ["prior-quest-evidence"], artifactBinding: node("facts", "baseline").artifactBinding }] : []),
      ],
      ...(agency ? { agencyExperiment: { experimentId: "agency", sharedNodeIds: ["facts", "story"], routes: [] } } : {}),
    }, { rootDir });
    const replay = {
      childId: "reina", homeworkId: "hw-runtime", sessionId: "replay-session", nodeId: "facts",
      result: { completed: true, accuracy: 1, replay: false, timeSpent_ms: 1000,
        targetResults: [{ target: "checkpoint-1", correct: true, attemptedValue: "10" }] },
    };
    const after = recordCanonicalNodeCompletion(replay, { rootDir })!;
    expect(after.lifecycle).toBe(original.lifecycle);
    expect(after.nodes.map(n => [n.nodeId, n.state])).toEqual(original.nodes.map(n => [n.nodeId, n.state]));
    expect(after.observations).toHaveLength(1);
    expect(after.observations[0]).toMatchObject({
      provenance: "practice", exposure: "previously_practiced", result: { correct: true },
      confounds: expect.arrayContaining(["item_previously_exposed"]),
    });
    expect(after.evidence.engagement.at(-1)?.summary).toContain("replay=true");
    expect(after.predictionEvaluations).toEqual(original.predictionEvaluations);
    expect(recordCanonicalNodeCompletion(replay, { rootDir })?.revision).toBe(after.revision);
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it("accepts only frozen fresh checkpoints as independent baseline evidence", () => {
    const rootDir = root();
    const instrument = {
      ...node("facts", "baseline"),
      evidenceContract: {
        academic: true,
        engagement: true,
        companionObservations: true,
        itemContracts: Object.fromEntries(frozenItems().map(item=>[item.id,item])),
        itemRoles: {
          "teach-1": "instruction",
          "practice-1": "practice",
          "checkpoint-1": "fresh_checkpoint",
        },
      },
    };
    createLearningCycle({ ...input(), nodes: [instrument] as never }, { rootDir });

    const cycle = recordCanonicalNodeCompletion({
      childId: "reina",
      homeworkId: "hw-runtime",
      sessionId: "checkpoint-session",
      nodeId: "facts",
      result: {
        completed: true,
        accuracy: 1,
        timeSpent_ms: 1000,
        targetResults: [
          { target: "practice-1", correct: true, attemptedValue: "10" },
          { target: "checkpoint-1", correct: true, attemptedValue: "10" },
        ],
      },
    }, { rootDir });

    expect(cycle?.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ itemId: "practice-1", provenance: "practice", exposure: "previously_practiced" }),
      expect.objectContaining({ itemId: "checkpoint-1", provenance: "independent_probe", exposure: "unseen" }),
    ]));
  });

  // One pipeline (owner, 2026-11-08): honesty lives in code. A built game cannot hide that the answer was on
  // screen when the problem opened; that answer is recorded as helped, never as independent evidence.
  it("records an answer as helped when the answer was showing when the problem opened", () => {
    const rootDir = root();
    const instrument = { ...node("facts", "baseline"), evidenceContract: { academic: true, engagement: true, companionObservations: true,
      itemContracts: Object.fromEntries(frozenItems().map(item=>[item.id,item])), itemRoles: { "checkpoint-1": "fresh_checkpoint", "2x5": "fresh_checkpoint" } } };
    createLearningCycle({ ...input(), nodes: [instrument] as never }, { rootDir });
    const cycle = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "shown-session", nodeId: "facts", result: {
      completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [
        { target: "checkpoint-1", correct: true, attemptedValue: "10", screenAtOpen: "Camp 1. 4 + 6 = 10 ... what is 4 + 6?" },
        { target: "2x5", correct: true, attemptedValue: "10", screenAtOpen: "Camp 2. 2 groups of 5 = ?" },
      ] as never } }, { rootDir });
    expect(cycle?.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ itemId: "checkpoint-1", provenance: "practice", assistance: expect.objectContaining({ status: "assisted" }), confounds: expect.arrayContaining(["answer_exposure"]) }),
      expect.objectContaining({ itemId: "2x5", provenance: "independent_probe" }),
    ]));
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  // Reina, 2026-11-25 (Boss, board 5): the problem's own words held its answer ("The picture shows 9 circles ...
  // 36 ÷ ? = 4"). Code knows the wording and the answer, so her answer to such a problem is never a clean check.
  it("records an answer as helped when the problem's wording holds its answer", () => {
    const rootDir = root();
    const items = frozenItems(["checkpoint-1", "2x5"]).map(item => item.id === "checkpoint-1"
      ? { ...item, prompt: "The picture shows 10 circles. Each circle has 4 counters. 40 ÷ ? = 4", response: { mode: "numeric" as const, expected: 10 } } : item);
    const instrument = { ...node("facts", "baseline"), evidenceContract: { academic: true, engagement: true, companionObservations: true,
      itemContracts: Object.fromEntries(items.map(item=>[item.id,item])), itemRoles: { "checkpoint-1": "fresh_checkpoint", "2x5": "fresh_checkpoint" } } };
    createLearningCycle({ ...input(), nodes: [instrument] as never }, { rootDir });
    const cycle = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "wording-session", nodeId: "facts", result: {
      completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [
        { target: "checkpoint-1", correct: true, attemptedValue: "10", screenAtOpen: "Camp 1." },
        { target: "2x5", correct: true, attemptedValue: "10", screenAtOpen: "Camp 2." },
      ] as never } }, { rootDir });
    // Issue #61: the one answer-shown label, logged, so it can never light a star on her subject door.
    expect(cycle?.observations).toEqual(expect.arrayContaining([
      expect.objectContaining({ itemId: "checkpoint-1", provenance: "practice", assistance: expect.objectContaining({ status: "assisted", scaffolds: expect.arrayContaining(["answer_in_wording", "answer_shown"]) }), confounds: expect.arrayContaining(["answer_exposure"]) }),
      expect.objectContaining({ itemId: "2x5", provenance: "independent_probe" }),
    ]));
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it("rejects target results that are not in the frozen item contract", () => {
    const rootDir = root();
    createLearningCycle({
      ...input(),
      nodes: [{
        ...node("facts", "baseline"),
        evidenceContract: {
          academic: true,
          engagement: true,
          companionObservations: true,
          itemContracts: Object.fromEntries(frozenItems().map(item=>[item.id,item])),
        itemRoles: { "checkpoint-1": "fresh_checkpoint" },
        },
      }] as never,
    }, { rootDir });

    expect(() => recordCanonicalNodeCompletion({
      childId: "reina",
      homeworkId: "hw-runtime",
      sessionId: "unknown-item-session",
      nodeId: "facts",
      result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "invented-item", correct: true, attemptedValue: "10" }] },
    }, { rootDir })).toThrow("learning_cycle_instrument_unknown_item:invented-item");
  });

  it("persists checkpoint prediction evaluations once and requires the Planner to cite them", async () => {
    const rootDir = root();
    createLearningCycle({
      ...input(),
      nodes: [{
        ...node("facts", "baseline"),
        predictionId: "prediction-1",
        evidenceContract: {
          academic: true,
          engagement: true,
          companionObservations: true,
          itemContracts: Object.fromEntries(frozenItems().map(item=>[item.id,item])),
        itemRoles: { "checkpoint-1": "fresh_checkpoint" },
        },
      }] as never,
      academicPredictions: [{
        predictionId: "prediction-1",
        theoryId: "theory-1",
        constructId: "math.multiplication",
        context: "fresh checkpoint",
        horizon: "current session",
        expectedMetric: { key: "independent_accuracy", min: 0.7, max: 1 },
        predictedErrorPatterns: [],
        confidence: 0.7,
        evidenceIds: ["pdf:1"],
        intervention: "facts",
        evidenceLimit: "independent_performance",
        createdAt: "2026-09-02T12:00:00.000Z",
      }],
    }, { rootDir });
    recordCanonicalNodeCompletion({
      childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts",
      result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "checkpoint-1", correct: true, attemptedValue: "10" }] },
    }, { rootDir });

    const decided = await advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      decide: async (cycle) => ({
        status: "supported",
        reason: "The fresh checkpoint matched the prediction.",
        progressionAction: "collect_more_evidence",
        successor: successorOf(prescription("delayed-check")),
        preserve: [], change: [], testNext: ["delayed transfer"], nextEvidenceRequired: ["delayed evidence"],
        predictionEvaluationIds: [cycle.predictionEvaluations[0]!.evaluationId],
      }),
    }, { rootDir });

    expect(decided.predictionEvaluations).toHaveLength(1);
    expect(decided.decisionHistory.at(-1)?.predictionEvaluationIds).toEqual([decided.predictionEvaluations[0]!.evaluationId]);
    await advanceCanonicalCycleFromEvidence({ childId: "reina", homeworkId: "hw-runtime", decide: async () => { throw new Error("should not rerun"); } }, { rootDir });
    expect(getLearningCycle("reina", "hw-runtime", { rootDir })?.predictionEvaluations).toHaveLength(1);
  });

  it("hydrates the existing shared-entry math cycle into an agency experiment", () => {
    const rootDir = root();
    const routedNode = (id: string, routeId: string) => ({
      ...node(id, "baseline"),
      title: id,
      openingScreen: { title: id, purpose: `Practice ${id}` },
      routeId,
    });
    createLearningCycle({
      ...input(),
      nodes: [
        routedNode("N1", "route-shared-entry"),
        routedNode("N2", "route-shared-entry"),
        routedNode("N3A", "route-a"),
        routedNode("N3B", "route-b"),
        node("quest", "quest", "locked"),
        node("boss", "boss", "locked"),
      ],
    }, { rootDir });

    expect(getLearningCycle("reina", "hw-runtime", { rootDir })?.agencyExperiment).toEqual({
      experimentId: "hw-runtime:agency:legacy-route-projection",
      sharedNodeIds: ["N1", "N2"],
      routes: [
        { routeId: "route-a", nodeIds: ["N3A"] },
        { routeId: "route-b", nodeIds: ["N3B"] },
      ],
    });
  });

  it("keeps shared teaching active until the child selects and completes one agency route", () => {
    const rootDir = root();
    const routedNode = (id: string, state: "ready" | "locked", routeId: string) => ({
      ...node(id, "baseline", state),
      title: id,
      openingScreen: { title: id, purpose: `Practice ${id}` },
      routeId,
      experimentId: "agency-1",
    });
    const sharedOne = routedNode("N1", "ready", "route-shared-entry");
    const sharedTwo = routedNode("N2", "locked", "route-shared-entry");
    const routeA = routedNode("N3A", "locked", "route-a");
    const routeB = routedNode("N3B", "locked", "route-b");
    createLearningCycle({
      ...input(),
      agencyExperiment: {
        experimentId: "agency-1",
        sharedNodeIds: ["N1", "N2"],
        routes: [
          { routeId: "route-a", nodeIds: ["N3A"] },
          { routeId: "route-b", nodeIds: ["N3B"] },
        ],
      },
      nodes: [sharedOne, sharedTwo, routeA, routeB, node("quest", "quest", "locked"), node("boss", "boss", "locked")],
    }, { rootDir });

    const afterN1 = recordCanonicalNodeCompletion({
      childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "N1",
      result: { completed: true, accuracy: 1, timeSpent_ms: 1000 },
    }, { rootDir });
    expect(afterN1?.lifecycle).toBe("baseline_active");
    expect(afterN1?.nodes.find((item) => item.nodeId === "N2")?.state).toBe("ready");

    const afterN2 = recordCanonicalNodeCompletion({
      childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "N2",
      result: { completed: true, accuracy: 1, timeSpent_ms: 1000 },
    }, { rootDir });
    expect(afterN2?.lifecycle).toBe("baseline_active");
    expect(afterN2?.nodes.find((item) => item.nodeId === "N3A")?.state).toBe("locked");
    expect(afterN2?.nodes.find((item) => item.nodeId === "N3B")?.state).toBe("locked");

    const selectedA = transitionLearningCycle("reina", "hw-runtime", afterN2!.revision, {
      type: "route_selected",
      experimentId: "agency-1",
      routeId: "route-a",
      choiceEventId: "choice-a",
    }, { rootDir });
    expect(selectedA.routeSelection?.selectedRouteId).toBe("route-a");
    expect(selectedA.nodes.find((item) => item.nodeId === "N3A")?.state).toBe("ready");
    expect(selectedA.nodes.find((item) => item.nodeId === "N3B")?.state).toBe("locked");

    expect(() => recordCanonicalNodeCompletion({
      childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "N3B",
      result: { completed: true, accuracy: 1, timeSpent_ms: 1000 },
    }, { rootDir })).toThrow("learning_cycle_node_not_launchable:N3B");

    const selectedB = transitionLearningCycle("reina", "hw-runtime", selectedA.revision, {
      type: "route_selected",
      experimentId: "agency-1",
      routeId: "route-b",
      choiceEventId: "choice-b",
    }, { rootDir });
    expect(selectedB.routeSelection?.selectedRouteId).toBe("route-b");
    expect(selectedB.routeSelection?.history).toHaveLength(2);
    expect(selectedB.nodes.find((item) => item.nodeId === "N3A")?.state).toBe("locked");
    expect(selectedB.nodes.find((item) => item.nodeId === "N3B")?.state).toBe("ready");

    const routeComplete = recordCanonicalNodeCompletion({
      childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "N3B",
      result: { completed: true, accuracy: 1, timeSpent_ms: 1000 },
    }, { rootDir });
    expect(routeComplete?.lifecycle).toBe("baseline_evaluating");
    expect(routeComplete?.nodes.find((item) => item.nodeId === "N3A")?.state).toBe("locked");
    expect(routeComplete?.nodes.find((item) => item.nodeId === "quest")?.state).toBe("locked");
    expect(routeComplete?.nodes.find((item) => item.nodeId === "boss")?.state).toBe("locked");
  });

  it("normalizes a missing technical node id without changing the Planner's support prescription", () => {
    const decision = parseCanonicalProgressionDecision({
      status: "revised",
      reason: "Equal partitioning remains unclear.",
      progressionAction: "generate_support",
      preserve: [], change: ["partition support"], testNext: ["equal parts"], nextEvidenceRequired: ["unassisted partition"],
      boardDefinition:linearJourneyFixture(["generated-support-the-cove-wreck"]),
      nextNodeId: null,
      nextTitle: "The Cove Wreck",
      nextAcademicTarget: "Build equal parts",
      nextMechanic: "drag cut lines",
      nextTheme: "shipwreck",
      nextOpeningPurpose: "Judge a lopsided partition.",
      nextCreatorPrompt: "Build the prescribed support instrument.",
    });
    expect(decision.successor?.instruments[0]).toMatchObject({
      nodeId: "generated-support-the-cove-wreck",
      title: "The Cove Wreck",
      academicTarget: "Build equal parts",
    });
  });

  it("evaluates the completed legacy route without requiring the child to finish both routes", () => {
    const rootDir = root();
    const routedNode = (id: string, experimentId: string) => ({
      ...node(id, "baseline"),
      title: id,
      openingScreen: { title: id, purpose: `Practice ${id}` },
      experimentId,
    });
    const speedFact = routedNode("speed-fact", "hw-runtime:route-speed:speed");
    const speedStory = routedNode("speed-story", "hw-runtime:route-speed:speed");
    const puzzleFact = routedNode("puzzle-fact", "hw-runtime:route-puzzle:puzzle");
    const puzzleStory = routedNode("puzzle-story", "hw-runtime:route-puzzle:puzzle");
    createLearningCycle({
      ...input(),
      nodes: [speedFact, speedStory, puzzleFact, puzzleStory, node("quest", "quest", "locked"), node("boss", "boss", "locked")],
    }, { rootDir });

    const first = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "speed-fact", result: { completed: true, accuracy: 1, timeSpent_ms: 1000 } }, { rootDir });
    expect(first?.lifecycle).toBe("baseline_active");
    const routeComplete = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "speed-story", result: { completed: true, accuracy: 1, timeSpent_ms: 1000 } }, { rootDir });

    expect(routeComplete?.lifecycle).toBe("baseline_evaluating");
    // The untaken route is never relocked; it is presented as not taken and cannot add evidence.
    expect(routeComplete?.nodes.find((item) => item.nodeId === "puzzle-fact")?.state).toBe("ready");
    expect(() => projectLearningCycle(routeComplete!)).toThrow("board_definition_missing"); // Unsaved historical presentation cannot be reconstructed.
    expect(() => recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "puzzle-fact", result: { completed: true, accuracy: 1, timeSpent_ms: 1000 } }, { rootDir }))
      .toThrow("learning_board_batch_closed:puzzle-fact");
  });

  // 2026-11-10, both audits: all 47 of Reina's math answers were saved "on her own", including problems Matilda
  // talked her through, because built games never send companion interactions. The server knows which problem
  // was open when her companion helped; that problem's answer is saved as helped.
  // 2026-11-10, Ila's math session: 34 answers in the game, 26 saved; her repeated "34" guesses on one problem
  // were lost, so first-try accuracy and her guess count could not be read. Human caught the count gap; the logs
  // had both counts but no per-try record; the lab never retries. Each try is its own observation now.
  it("saves every try on a problem: the first try is the measure, later tries are practice", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    const tries = ["34", "34", "34", "10"].map((attemptedValue, index) => ({ attemptedValue, at: Date.parse("2026-11-10T15:00:00Z") + index * 4000 }));
    const cycle = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
      targetResults: [{ target: "2x5", correct: true, attemptedValue: "34", tries }, { target: "groups", correct: true, attemptedValue: "10" }] } }, { rootDir })!;
    const rows = cycle.observations.filter(row => row.itemId === "2x5");
    expect(rows.map(row => [row.childResponse, row.result.correct, row.provenance])).toEqual([
      ["34", false, "independent_probe"], ["34", false, "practice"], ["34", false, "practice"], ["10", true, "practice"]]);
    expect(rows[0].confounds).toEqual(expect.arrayContaining(["first_try", "attempt:1"]));
    expect(rows[3].confounds).toEqual(expect.arrayContaining(["retry", "attempt:4"]));
    expect(new Set(rows.map(row => row.observationId)).size).toBe(4);
    expect(rows[0].observationId).toBe("s1:facts:observation:1");
    expect(cycle.observations.filter(row => row.itemId === "groups")).toHaveLength(1);
  });

  // BUGS.md 2026-11-10 evening: a stop finishes once each problem has a first answer, so her retries on the last
  // problem after that were never saved. Human caught it (fix/1110-learning caveat) reading the game's count against
  // the saved count; logs showed the finish but not the tries made after it; the lab's retries all came before the
  // last first answer. A follow-up record after the completion adds only the tries not yet saved.
  it("adds her later tries on a finished stop as retries, once, without reopening the stop", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    const at = Date.parse("2026-11-10T15:00:00Z");
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, ended: true, accuracy: 0, timeSpent_ms: 1000,
      targetResults: [{ target: "2x5", correct: false, attemptedValue: "34", tries: [{ attemptedValue: "34", at }] }, { target: "groups", correct: false, attemptedValue: "9", tries: [{ attemptedValue: "9", at }] }] } }, { rootDir });
    const late = { childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts",
      targetResults: [{ target: "2x5", attemptedValue: "34", tries: [{ attemptedValue: "34", at }] }, { target: "groups", attemptedValue: "9", tries: [{ attemptedValue: "9", at }, { attemptedValue: "10", at: at + 4000 }] }] };
    recordCanonicalLateTries(late, { rootDir });
    const cycle = recordCanonicalLateTries(late, { rootDir })!;
    const rows = cycle.observations.filter(row => row.itemId === "groups");
    expect(rows.map(row => [row.childResponse, row.result.correct, row.provenance])).toEqual([["9", false, "independent_probe"], ["10", true, "practice"]]);
    expect(rows[1].observationId).toBe("s1:facts:observation:2:try:2");
    expect(rows[1].confounds).toEqual(expect.arrayContaining(["retry", "attempt:2"]));
    expect(cycle.observations.filter(row => row.itemId === "2x5")).toHaveLength(1);
    expect(cycle.nodes.find(node => node.nodeId === "facts")?.state).toBe("completed");
  });

  // BUGS.md "Measurement audit 2026-11-13" (a), AI-caught: Reina typed answers in a math game and left before the
  // end; an early exit returned before saving, so her answers were gone. Why the logs missed it: the item-attempt
  // log showed her answers, but nothing compared it with the saved record. Why the lab missed it: lab children always
  // finish. Her tries are saved as tries with help as recorded, the stop stays open, and a same-session replay
  // keeps the first run's answers.
  it("saves a math game's answers when she leaves early, keeps the stop open, and a replay keeps the first run", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    const left = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "launch-1", nodeId: "facts", result: { completed: false, earlyExit: true, accuracy: 0, timeSpent_ms: 1000,
      targetResults: [{ target: "2x5", correct: true, attemptedValue: "10", tries: [{ attemptedValue: "34" }, { attemptedValue: "10", hinted: true }] }] } }, { rootDir })!;
    const first = left.observations.filter(row => row.itemId === "2x5");
    expect(first.map(row => [row.childResponse, row.assistance.status])).toEqual([["34", "unassisted"], ["10", "assisted"]]);
    expect(left.nodes.find(row => row.nodeId === "facts")!.state).not.toBe("completed");
    const replay = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "launch-2", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
      targetResults: [{ target: "2x5", correct: true, attemptedValue: "10" }] } }, { rootDir })!;
    expect(replay.observations.slice(0, first.length)).toEqual(first);
    expect(replay.observations.filter(row => row.itemId === "2x5")).toHaveLength(3);
    expect(replay.nodes.find(row => row.nodeId === "facts")!.state).toBe("completed");
  });

  // BUGS.md S11 (seen in Saori's log 2026-11-15, AI-caught): a rounding stop was played again and problems 6 and 9
  // were answered a second time, each logged try=1. Why the logs did not flag it: each game counts its own tries, so a
  // replay starts at 1. Why the lab missed it: lab replays only checked that the first run was kept, not how the
  // counters read the replay. A problem she already answered is never a new first try on her own, single answer or not.
  it("a replayed problem's first answer is a retry, never a new first try on her own", async () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "launch-1", nodeId: "facts", result: { completed: false, earlyExit: true, accuracy: 1, timeSpent_ms: 1000,
      targetResults: [{ target: "2x5", correct: true, attemptedValue: "10" }] } }, { rootDir });
    const replay = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "launch-2", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
      targetResults: [{ target: "2x5", correct: true, attemptedValue: "10" }] } }, { rootDir })!;
    const { isFirstTryOnHerOwn } = await import("./sessionTimeline");
    const rows = replay.observations.filter(row => row.itemId === "2x5");
    expect(rows).toHaveLength(2);
    expect(rows.map(row => isFirstTryOnHerOwn(row))).toEqual([true, false]);
    expect(rows[1].confounds).toEqual(expect.arrayContaining(["retry"]));
    expect(rows[1].confounds).not.toContain("first_try");
  });

  // BUGS.md "Measurement audit 2026-11-13" (d), AI-caught: a game that reported no per-item results was saved as one
  // answer on an invented item (the stop itself, right when its accuracy was at least half). Why the logs missed it:
  // the completion line looked normal. Why the lab missed it: lab games always report items. No item claim is made.
  it.each(["math", "reading"] as const)("saves a %s game with no per-item results as not collected for items, never as one answer", (domain) => {
    const rootDir = root();
    createLearningCycle({ ...input(), domain }, { rootDir });
    const log = vi.spyOn(console, "log");
    const cycle = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000 } }, { rootDir })!;
    expect(cycle.observations).toEqual([]);
    expect(cycle.nodes.find(row => row.nodeId === "facts")!.state).toBe("completed");
    expect(cycle.evidence.academic.find(row => row.evidenceId === "s1:facts:completion")!.summary).toContain("not collected for items");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("[learning-cycle] [items-not-collected] [activity-limited] node=facts"));
    log.mockRestore();
  });

  it("refuses later tries for a stop whose completion is not saved yet", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    expect(() => recordCanonicalLateTries({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts",
      targetResults: [{ target: "2x5", attemptedValue: "34", tries: [{ attemptedValue: "34" }, { attemptedValue: "10" }] }] }, { rootDir })).toThrow(/late_tries_completion_missing/);
  });

  // BUGS.md 2026-11-08 (owner, 2026-11-13: "garbage in, garbage out, we need to trust the numbers"): built games never
  // reported hints, so an answer after three hints was saved as on her own. Why the human caught it: Reina said the
  // hints were long and a worked example. Why the logs missed it: hints were never sent. Why the lab missed it: its
  // games have no hints. A try after a hint is helped; a game that cannot report hints has help unknown.
  it("saves a try after a hint as helped, and the try before the hint as on her own", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    const cycle = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
      targetResults: [{ target: "2x5", correct: true, attemptedValue: "10", tries: [{ attemptedValue: "34" }, { attemptedValue: "10", hinted: true }] }] } }, { rootDir })!;
    const rows = cycle.observations.filter(row => row.itemId === "2x5");
    expect(rows.map(row => row.assistance)).toEqual([{ status: "unassisted", scaffolds: [] }, { status: "assisted", scaffolds: ["hint_shown"] }]);
  });

  it("saves help as unknown, never on her own, for a built game that cannot report hints", () => {
    for (const reportsHints of [false, true]) {
      const rootDir = root();
      const base = input();
      createLearningCycle({ ...base, nodes: base.nodes.map(row => row.nodeId === "facts" ? { ...row, implementationType: "generated-game" as const,
        artifactBinding: { ...row.artifactBinding!, creativeProvenance: { rationale: "r", qualityPrediction: "q", creatorPromptHash: "c", artworkPromptHash: "a", ...(reportsHints ? { reportsHints: true } : {}) } } } : row) }, { rootDir });
      const cycle = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
        targetResults: [{ target: "2x5", correct: true, attemptedValue: "10" }] } }, { rootDir })!;
      const row = cycle.observations.find(candidate => candidate.itemId === "2x5")!;
      expect(row.assistance.status, `reportsHints=${reportsHints}`).toBe(reportsHints ? "unassisted" : "unknown");
      if (!reportsHints) expect(row.provenance).toBe("practice");
    }
  });

  it("saves a math answer as helped when her companion helped while that problem was open", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    const cycle = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
      targetResults: [{ target: "2x5", correct: true, attemptedValue: "10" }], companionHelpItemIds: ["2x5"] } }, { rootDir });
    expect(cycle!.observations.find(row => row.itemId === "2x5")!.assistance).toEqual({ status: "assisted", scaffolds: ["companion_help_on_item"] });
  });

  // Measurement audit 2026-11-13 (b), AI-caught: a library game's row says Elli helped, and a late try after her
  // companion helped never got the per-item help list, so both saved as on her own.
  it("saves an answer as helped when the game's row says her companion helped on it", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    const cycle = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
      targetResults: [{ target: "2x5", correct: true, attemptedValue: "10", companionHelp: true } as never] } }, { rootDir });
    expect(cycle!.observations.find(row => row.itemId === "2x5")!.assistance).toEqual({ status: "assisted", scaffolds: ["companion_help_on_item"] });
  });

  it("saves a late try as helped when her companion helped while that problem was open", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, ended: true, accuracy: 0, timeSpent_ms: 1000,
      targetResults: [{ target: "groups", correct: false, attemptedValue: "9", tries: [{ attemptedValue: "9" }] }] } }, { rootDir });
    const cycle = recordCanonicalLateTries({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", companionHelpItemIds: ["groups"],
      targetResults: [{ target: "groups", attemptedValue: "9", tries: [{ attemptedValue: "9" }, { attemptedValue: "10" }] }] } as never, { rootDir })!;
    const late = cycle.observations.find(row => row.observationId === "s1:facts:observation:1:try:2")!;
    expect(late.assistance).toEqual({ status: "assisted", scaffolds: ["companion_help_on_item"] });
  });

  it("records factual baseline scorecards before one Planner decision generates Quest", async () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });
    const first = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "2x5", correct: true, attemptedValue: "10" }], companionInteractions: ["Asked Elli to repeat the directions."] } }, { rootDir });
    expect(first?.lifecycle).toBe("baseline_active");
    expect(first?.nodes.find((item) => item.nodeId === "quest")?.generationPrompt).toBeNull();

    const second = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "story", result: { completed: true, accuracy: 0.8, timeSpent_ms: 1800, targetResults: [{ target: "groups", correct: true, attemptedValue: "10" }] } }, { rootDir });
    expect(second?.lifecycle).toBe("baseline_evaluating");
    expect(second?.observations).toHaveLength(2);
    expect(second?.decisionHistory.filter((item) => item.eventType === "theory_decided")).toHaveLength(0);

    const decided = await advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      decide: async () => ({
        status: "supported",
        reason: "The practice evidence is sufficient to test unseen transfer.",
        progressionAction: "generate_quest",
        preserve: ["visual representations"],
        change: [],
        testNext: ["unseen transfer"],
        nextEvidenceRequired: ["Quest results"],
        successor: successorOf({
          items: frozenItems(),
          nodeId: "quest",
          title: "Lantern Rescue",
          academicTarget: "unseen equal-groups transfer",
          mechanic: "route-planning simulation",
          theme: "storm-lit harbor rescue",
          openingPurpose: "Plan a rescue route by applying multiplication in unfamiliar situations.",
          creatorPrompt: "Create a multi-stage harbor rescue with a visible destination, consequential choices, and an earned finale.",
          stakesDesign: "The tide claims one stranded boat for every wrong route.",
          failureMode: "Lose all three boats and the rescue run ends; the harbor stays dark until she runs it again.",
          escalation: "Each leg adds one more boat to route in the same tide window.",
          mechanicSpec: "Drag a rope between docks; the rope tightens and boats slide into equal rows, or slackens and a boat drifts out to sea.",
          mathematicalHook: "Six rows of five is the same crowd of boats as five rows of six, just moored sideways.",
        }, "quest"),
      }),
    }, { rootDir });

    expect(decided.lifecycle).toBe("quest_generating");
    expect(decided.nodes.find((item) => item.nodeId === latest(decided, "quest"))?.generationPrompt?.createdFromEvidenceIds)
      .toEqual(expect.arrayContaining(["s1:facts:completion", "s1:story:completion"]));
    expect(decided.nodes.find((item) => item.nodeId === latest(decided, "quest"))?.generationPrompt?.createdFromEvidenceIds)
      .not.toContain("s1:facts:completion:companion:1");
    expect(decided.nodes.find((item) => item.nodeId === latest(decided, "quest"))?.generationPrompt?.text)
      .toContain("must not be reused verbatim");
    // The Planner named this node "Lantern Rescue"; the child sees that, not "Quest".
    expect(decided.nodes.find((item) => item.nodeId === latest(decided, "quest"))).toMatchObject({
      role: "quest",
      title: "Lantern Rescue",
      mechanic: "route-planning simulation",
      theme: "storm-lit harbor rescue",
      openingScreen: {
        title: "Lantern Rescue",
        purpose: "Plan a rescue route by applying multiplication in unfamiliar situations.",
      },
      design: {
        stakes: "The tide claims one stranded boat for every wrong route.",
        failureMode: "Lose all three boats and the rescue run ends; the harbor stays dark until she runs it again.",
        escalation: "Each leg adds one more boat to route in the same tide window.",
        mechanicSpec: "Drag a rope between docks; the rope tightens and boats slide into equal rows, or slackens and a boat drifts out to sea.",
        mathematicalHook: "Six rows of five is the same crowd of boats as five rows of six, just moored sideways.",
      },
    });
    expect(decided.nodes.find((item) => item.nodeId === latest(decided, "quest"))?.generationPrompt?.text)
      .toContain("multi-stage harbor rescue");
    expect(decided.decisionHistory.filter((item) => item.eventType === "theory_decided")).toHaveLength(1);
    // The legacy placeholder is untouched; the Quest lives on a new successor board.
    expect(decided.nodes.find((item) => item.nodeId === "quest")).toMatchObject({ state: "locked", title: "Quest", generationPrompt: null });
  });

  it("does not turn an uncaptured spoken explanation into correct academic evidence", () => {
    const rootDir = root();
    createLearningCycle(input(), { rootDir });

    const cycle = recordCanonicalNodeCompletion({
      childId: "reina",
      homeworkId: "hw-runtime",
      sessionId: "spoken-explanation",
      nodeId: "facts",
      result: {
        completed: true,
        accuracy: 1,
        timeSpent_ms: 1000,
        targetResults: [{
          target: "explain-equal-parts",
          correct: true,
          attemptedValue: "no_—_(spoken_aloud,_not_transcribed)",
        }],
      },
    }, { rootDir });

    expect(cycle?.observations[0]?.result).toEqual({
      observedErrorType: "response_not_captured",
    });
    expect(cycle?.observations[0]?.confounds).toContain("response_not_captured");
    expect(cycle?.evidence.academic[0]?.accuracy).toBeUndefined();
  });

  it("lets the Planner prescribe one harder support instrument instead of Quest", async () => {
    const rootDir = root();
    createLearningCycle({ ...input(), nodes: [node("facts", "baseline"), node("quest", "quest", "locked"), node("boss", "boss", "locked")] }, { rootDir });
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 0.4, timeSpent_ms: 1000, targetResults: [{ target: "2x5", correct: false, attemptedValue: "9" }] } }, { rootDir });

    const decided = await advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      decide: async () => ({
        status: "revised",
        reason: "The representation link remains unclear.",
        progressionAction: "generate_support",
        preserve: [],
        change: ["representation"],
        testNext: ["array to notation"],
        nextEvidenceRequired: ["unassisted construction"],
        successor: successorOf({
          items: frozenItems(),
          nodeId: "support-array-link",
          title: "Array Bridge",
          academicTarget: "Connect arrays to multiplication notation",
          mechanic: "visual construction",
          theme: "bridge workshop",
          openingPurpose: "Build an array, then name its multiplication fact.",
          creatorPrompt: "Create a concise visual construction activity using unseen values.",
        }),
      }),
    }, { rootDir });

    expect(decided.lifecycle).toBe("baseline_generating");
    expect(decided.nodes.find((item) => item.title === "Array Bridge")).toMatchObject({
      role: "baseline",
      state: "generating",
      title: "Array Bridge",
    });
  });

  it.each([
    {
      label: "all answers are incorrect",
      result: {
        completed: true,
        accuracy: 0,
        timeSpent_ms: 1000,
        targetResults: [{ target: "2x5", correct: false, attemptedValue: "9" }],
      },
    },
    {
      label: "correct work is entirely assisted",
      result: {
        completed: true,
        accuracy: 1,
        timeSpent_ms: 1000,
        targetResults: [{ target: "2x5", correct: true, attemptedValue: "10", scaffoldLevel: 2 }],
        companionInteractions: ["Elli demonstrated an analogous example."],
      },
    },
  ])("does not allow Quest when $label", async ({ result }) => {
    const rootDir = root();
    createLearningCycle({
      ...input(),
      nodes: [node("facts", "baseline"), node("quest", "quest", "locked"), node("boss", "boss", "locked")],
    }, { rootDir });
    recordCanonicalNodeCompletion({
      childId: "reina",
      homeworkId: "hw-runtime",
      sessionId: "weak-baseline",
      nodeId: "facts",
      result,
    }, { rootDir });

    await expect(advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      decide: async () => ({
        status: "supported",
        reason: "Generate transfer from completion alone.",
        progressionAction: "generate_quest",
        preserve: [],
        change: [],
        testNext: ["transfer"],
        nextEvidenceRequired: ["Quest"],
        successor: successorOf({
          items: frozenItems(),
          nodeId: "quest",
          title: "Quest",
          academicTarget: "unseen transfer",
          mechanic: "AI selected",
          theme: "AI selected",
          openingPurpose: "Apply the concept.",
          creatorPrompt: "Create unseen transfer.",
        }, "quest"),
      }),
    }, { rootDir })).rejects.toThrow("canonical_progression_quest_requires_eligible_baseline_evidence");
  });

  it.each(["claude-opus-5-5", "claude-sonnet-4-5"])("gives %s a compatible concrete decision envelope", async (model) => {
    const rootDir = root();
    fs.mkdirSync(path.join(rootDir, "src", "context", "reina"), { recursive: true });
    fs.writeFileSync(path.join(rootDir, "src", "context", "reina", "child_profile.json"), JSON.stringify({
      childId: "reina",
      identity: { displayName: "Reina", ttsName: "Reina" },
      links: { learningProfile: "learning_profile.json" },
    }));
    fs.writeFileSync(path.join(rootDir, "src", "context", "reina", "learning_profile.json"), JSON.stringify({
      childId: "reina",
      rewardPreferences: { preferred: ["novel visual discovery"] },
      activityTraitModel: { puzzle: { weight: 6, confidence: 0.84 } },
    }));
    createLearningCycle({ ...input(), nodes: [node("facts", "baseline"), node("quest", "quest", "locked"), node("boss", "boss", "locked")] }, { rootDir });
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults:[{target:"2x5",attemptedValue:"10",correct:true}] } }, { rootDir });
    let request: Record<string, unknown> | undefined;
    const client = {
      messages: {
        create: async (payload: Record<string, unknown>) => {
          request = payload;
          return {
            content: [{
              type: "tool_use",
              name: "decide_learning_cycle_progression",
              input: {boardDefinition:linearJourneyFixture(["quest"]),
                status: "supported",
                reason: "Practice evidence supports an unseen transfer test.",
                progressionAction: "generate_quest",
                preserve: ["clear visual grouping"],
                change: [],
                testNext: ["unseen transfer"],
                nextEvidenceRequired: ["Quest scorecard"],
                nextInstruments: [{
                  items: frozenItems(),
                  encounter: "quest",
                  nodeId: "quest",
                  title: "Quest",
                  academicTarget: "unseen multiplication transfer",
                  mechanic: "AI-selected transfer experience",
                  theme: "AI-selected world",
                  openingPurpose: "Apply multiplication in a new situation.",
                  creatorPrompt: "Create an ambitious unseen-transfer Quest.",
                }],
              },
            }],
          };
        },
      },
    };

    await advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      client: {messages:{...client.messages,stream:(payload:Record<string,unknown>)=>({finalMessage:()=>client.messages.create(payload)})}} as never,
      model,
    }, { rootDir });

    expect(request?.tool_choice).toEqual(model === "claude-opus-5-5" ? { type: "auto" } : { type: "tool", name: "decide_learning_cycle_progression" });
    const inputSchema = ((request?.tools as Array<{ input_schema: { required?: string[] } }>)[0]?.input_schema);
    const prompt = String((request?.messages as Array<{ content?: unknown }>)[0]?.content ?? "");
    expect(prompt).toContain("Child chart context");
    expect(prompt).not.toContain("novel visual discovery");
    expect(prompt).not.toContain("activityTraitModel");
    expect(inputSchema.required).toEqual(expect.arrayContaining([
      "status",
      "reason",
      "progressionAction",
      "preserve",
      "change",
      "testNext",
      "nextEvidenceRequired",
    ]));
    const properties = (inputSchema as { properties?: Record<string, { items?: { required?: string[] } }> }).properties ?? {};
    expect(properties.nextInstruments?.items?.required).toEqual(expect.arrayContaining([
      "nodeId", "academicTarget", "mechanic", "creatorPrompt", "items",
    ]));
    expect(prompt).toContain("never add an encounter otherwise");
    expect(inputSchema.required).toContain("nextInstruments");
    expect(fs.existsSync(path.join(
      rootDir,
      "src/context/reina/homework/cycles/.planner/hw-runtime/hw-runtime_decision_r2/provider-receipts/progression-decision-r2.stage.json",
    ))).toBe(true);
  });

  it("excludes stored directives and synthetic QA records from the Quest Planner prompt", async () => {
    const rootDir = root();
    fs.mkdirSync(path.join(rootDir, "src", "context", "reina"), { recursive: true });
    fs.writeFileSync(path.join(rootDir, "src", "context", "reina", "child_profile.json"), JSON.stringify({
      childId: "reina",
      identity: { displayName: "Reina", ttsName: "Reina" },
      links: { learningProfile: "learning_profile.json" },
    }));
    fs.writeFileSync(path.join(rootDir, "src", "context", "reina", "learning_profile.json"), JSON.stringify({
      childId: "reina",
      rewardPreferences: { preferred: ["visible progress"] },
      activityTraitModel: {},
    }));
    fs.writeFileSync(path.join(rootDir, "src", "context", "reina", "engagement_theory.json"), JSON.stringify({
      theoryId: "engagement-1",
      hypothesis: "Generated interpretation that must not become policy.",
      dimensions: {
        competition: {
          dimension: "competition",
          positiveWeight: 0,
          negativeWeight: 0.25,
          mixedWeight: 0,
          evidenceCount: 1,
          confidence: 0.25,
          lastUpdated: "2026-07-12T18:48:55.239Z",
        },
      },
      preferredDimensions: [],
      avoidedDimensions: ["competition"],
      promptDirectives: {
        prefer: [],
        avoid: ["Avoid high-pressure competition presentation unless explicitly tested."],
        vary: [],
        holdConstant: [],
      },
      evidence: [{
        id: "choice-one",
        kind: "choice",
        summary: "One competitive route was skipped.",
        createdAt: "2026-07-12T18:48:55.239Z",
      }],
    }));
    createLearningCycle({
      ...input(),
      engagementTheory: JSON.parse(fs.readFileSync(
        path.join(rootDir, "src", "context", "reina", "engagement_theory.json"),
        "utf8",
      )),
      nodes: [node("facts", "baseline"), node("quest", "quest", "locked"), node("boss", "boss", "locked")],
    }, { rootDir });
    recordCanonicalNodeCompletion({
      childId: "reina",
      homeworkId: "hw-runtime",
      sessionId: "s1",
      nodeId: "facts",
      result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults:[{target:"2x5",attemptedValue:"10",correct:true}] },
    }, { rootDir });
    const cycleFile = path.join(rootDir, "src", "context", "reina", "homework", "cycles", "hw-runtime.json");
    const stored = JSON.parse(fs.readFileSync(cycleFile, "utf8"));
    stored.evidence.engagement.push({
      evidenceId: "synthetic-quest-preview:completion:engagement",
      summary: "Synthetic browser completed the activity.",
    });
    fs.writeFileSync(cycleFile, JSON.stringify(stored));

    let request: Record<string, unknown> | undefined;
    await advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      client: {
        messages: {
          stream: (payload: Record<string, unknown>) => ({ finalMessage: async () => {
            request = payload;
            return {
              content: [{
                type: "tool_use",
                name: "decide_learning_cycle_progression",
                input: {
                  boardDefinition:linearJourneyFixture(["quest"]),
                  status: "supported",
                  reason: "Real practice evidence supports transfer testing.",
                  progressionAction: "generate_quest",
                  preserve: [],
                  change: [],
                  testNext: ["unseen transfer"],
                  nextEvidenceRequired: ["Quest scorecard"],
                  nextItems: frozenItems(),
                  nextNodeId: "quest",
                  nextTitle: "Quest",
                  nextAcademicTarget: "unseen multiplication transfer",
                  nextMechanic: "AI-selected transfer experience",
                  nextTheme: "AI-selected world",
                  nextOpeningPurpose: "Apply multiplication in a new situation.",
                  nextCreatorPrompt: "Create an unseen-transfer Quest.",
                },
              }],
            };
          } }),
        },
      } as never,
    }, { rootDir });

    const prompt = String((request?.messages as Array<{ content?: unknown }>)[0]?.content ?? "");
    // One observation at confidence 0.25 was once withheld: shown to the Planner it
    // became "(avoid competition/control pressure per her chart)" and stripped
    // the stakes out of the generated Quest.
    // FREE-01: shown as a fact with its count and confidence, labelled weak; never withheld, never an instruction.
    expect(prompt).toMatch(/\\?"dimension\\?": ?\\?"competition\\?"/);
    expect(prompt).toMatch(/\\?"weak\\?": ?true/);
    expect(prompt).toContain("facts, not instructions");
    expect(prompt).not.toMatch(/too weak(ly evidenced)? to act on/);
    expect(prompt).toContain("not a prohibition");
    expect(prompt).toContain("choice-one");
    expect(prompt).not.toContain("promptDirectives");
    expect(prompt).not.toContain("avoidedDimensions");
    expect(prompt).not.toContain("Avoid high-pressure");
    expect(prompt).not.toContain("synthetic-quest-preview");
    expect(prompt).not.toContain("Synthetic browser completed");
    expect(prompt).not.toContain("activityTraitModel");
    expect(prompt).not.toContain("activityModel");
  });

  it("uses Quest evidence for a Boss decision and Boss evidence only to await calibration", async () => {
    const rootDir = root();
    createLearningCycle({ ...input(), nodes: [node("facts", "baseline"), node("quest", "quest", "locked"), node("boss", "boss", "locked")] }, { rootDir });
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "2x5", correct: true, attemptedValue: "10" }] } }, { rootDir });
    const questGenerating = await advanceCanonicalCycleFromEvidence({ childId: "reina", homeworkId: "hw-runtime", decide: async () => ({ status: "supported", reason: "Test transfer.", progressionAction: "generate_quest", successor: successorOf(prescription("quest"), "quest"), preserve: [], change: [], testNext: ["transfer"], nextEvidenceRequired: ["Quest"] }) }, { rootDir });
    transitionLearningCycle("reina", "hw-runtime", questGenerating.revision, { type: "artifact_bound", nodeId: latest(questGenerating, "quest"), artifact: { contentId: "quest", artifactId: "quest", localArtifactPath: "/games/quest.html", localArtworkPath: "/generated/quest.png", contractFingerprint: "quest", validationStatus: "passed", ...BUILT_FOR_HER } }, { rootDir });
    await verifyPreparingBoardCanvas({rootDir,childId:"reina",homeworkId:"hw-runtime",directory:path.join(rootDir,"canvas")});
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s2", nodeId: latest(questGenerating, "quest"), result: { completed: true, accuracy: 0.9, timeSpent_ms: 1000, targetResults: [{ target: "transfer-1", correct: true, attemptedValue: "10" }] } }, { rootDir });
    const bossGenerating = await advanceCanonicalCycleFromEvidence({ childId: "reina", homeworkId: "hw-runtime", decide: async () => ({ status: "supported", reason: "Transfer held on unseen material.", progressionAction: "generate_boss", successor: successorOf(prescription("boss"), "boss"), preserve: [], change: [], testNext: ["synthesis"], nextEvidenceRequired: ["Boss"] }) }, { rootDir });
    expect(bossGenerating.lifecycle).toBe("boss_generating");

    transitionLearningCycle("reina", "hw-runtime", bossGenerating.revision, { type: "artifact_bound", nodeId: latest(bossGenerating, "boss"), artifact: { contentId: "boss", artifactId: "boss", localArtifactPath: "/games/boss.html", localArtworkPath: "/generated/boss.png", contractFingerprint: "boss", validationStatus: "passed", ...BUILT_FOR_HER } }, { rootDir });
    await verifyPreparingBoardCanvas({rootDir,childId:"reina",homeworkId:"hw-runtime",directory:path.join(rootDir,"canvas")});
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s3", nodeId: latest(bossGenerating, "boss"), result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "synthesis-1", correct: true, attemptedValue: "10" }] } }, { rootDir });
    const awaiting = await advanceCanonicalCycleFromEvidence({ childId: "reina", homeworkId: "hw-runtime", decide: async () => ({ status: "awaiting_calibration", reason: "In-app synthesis is provisional.", progressionAction: "await_calibration", preserve: [], change: [], testNext: [], nextEvidenceRequired: ["returned graded work"] }) }, { rootDir });
    expect(awaiting.lifecycle).toBe("awaiting_calibration");
  });

  it("lets the Boss lifecycle resolve a contradictory second-Boss action when the Planner already chose awaiting calibration", async () => {
    const rootDir = root();
    createLearningCycle({ ...input(), nodes: [node("facts", "baseline"), node("quest", "quest", "locked"), node("boss", "boss", "locked")] }, { rootDir });
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "2x5", correct: true, attemptedValue: "10" }] } }, { rootDir });
    const questGenerating = await advanceCanonicalCycleFromEvidence({ childId: "reina", homeworkId: "hw-runtime", decide: async () => ({ status: "supported", reason: "Test transfer.", progressionAction: "generate_quest", successor: successorOf(prescription("quest"), "quest"), preserve: [], change: [], testNext: ["transfer"], nextEvidenceRequired: ["Quest"] }) }, { rootDir });
    transitionLearningCycle("reina", "hw-runtime", questGenerating.revision, { type: "artifact_bound", nodeId: latest(questGenerating, "quest"), artifact: { contentId: "quest", artifactId: "quest", localArtifactPath: "/games/quest.html", localArtworkPath: "/generated/quest.png", contractFingerprint: "quest", validationStatus: "passed", ...BUILT_FOR_HER } }, { rootDir });
    await verifyPreparingBoardCanvas({rootDir,childId:"reina",homeworkId:"hw-runtime",directory:path.join(rootDir,"canvas")});
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s2", nodeId: latest(questGenerating, "quest"), result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "unseen-transfer", correct: true, attemptedValue: "10" }] } }, { rootDir });
    const bossGenerating = await advanceCanonicalCycleFromEvidence({ childId: "reina", homeworkId: "hw-runtime", decide: async () => ({ status: "supported", reason: "Transfer held.", progressionAction: "generate_boss", successor: successorOf(prescription("boss"), "boss"), preserve: [], change: [], testNext: ["synthesis"], nextEvidenceRequired: ["Boss"] }) }, { rootDir });
    transitionLearningCycle("reina", "hw-runtime", bossGenerating.revision, { type: "artifact_bound", nodeId: latest(bossGenerating, "boss"), artifact: { contentId: "boss", artifactId: "boss", localArtifactPath: "/games/boss.html", localArtworkPath: "/generated/boss.png", contractFingerprint: "boss", validationStatus: "passed", ...BUILT_FOR_HER } }, { rootDir });
    await verifyPreparingBoardCanvas({rootDir,childId:"reina",homeworkId:"hw-runtime",directory:path.join(rootDir,"canvas")});
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s3", nodeId: latest(bossGenerating, "boss"), result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "unseen-synthesis", correct: true, attemptedValue: "10" }] } }, { rootDir });

    const awaiting = await advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      decide: async () => ({
        status: "awaiting_calibration",
        reason: "Boss evidence is strong but external calibration is still required.",
        progressionAction: "generate_boss",
        preserve: [],
        change: [],
        testNext: [],
        nextEvidenceRequired: ["returned graded work"],
        nextNodeId: "boss-2",
      }),
    }, { rootDir });

    expect(awaiting.lifecycle).toBe("awaiting_calibration");
    // One legacy placeholder plus the one Boss successor; the contradictory action created no second Boss board.
    expect(awaiting.nodes.filter((item) => item.role === "boss")).toHaveLength(2);
    expect(awaiting.boards).toHaveLength(3);
    expect(awaiting.decisionHistory.at(-1)?.nextAction).toBe("await_calibration");
  });

  it("downgrades a repeated Quest item to practice and refuses to use it to authorize Boss", async () => {
    const rootDir = root();
    createLearningCycle({ ...input(), nodes: [node("facts", "baseline"), node("quest", "quest", "locked"), node("boss", "boss", "locked")] }, { rootDir });
    recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "same-item", correct: true, attemptedValue: "10" }] } }, { rootDir });
    const questGenerating = await advanceCanonicalCycleFromEvidence({ childId: "reina", homeworkId: "hw-runtime", decide: async () => ({ status: "supported", reason: "Test transfer.", progressionAction: "generate_quest", successor: successorOf(prescription("quest"), "quest"), preserve: [], change: [], testNext: ["transfer"], nextEvidenceRequired: ["Quest"] }) }, { rootDir });
    transitionLearningCycle("reina", "hw-runtime", questGenerating.revision, { type: "artifact_bound", nodeId: latest(questGenerating, "quest"), artifact: { contentId: "quest", artifactId: "quest", localArtifactPath: "/games/quest.html", localArtworkPath: "/generated/quest.png", contractFingerprint: "quest", validationStatus: "passed" } }, { rootDir });
    await verifyPreparingBoardCanvas({rootDir,childId:"reina",homeworkId:"hw-runtime",directory:path.join(rootDir,"canvas")});
    const observed = recordCanonicalNodeCompletion({ childId: "reina", homeworkId: "hw-runtime", sessionId: "s2", nodeId: latest(questGenerating, "quest"), result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [{ target: "same-item", correct: true, attemptedValue: "10" }] } }, { rootDir });

    expect(observed?.observations.find((item) => item.sourceId === `activity:s2:${latest(questGenerating, "quest")}`)).toMatchObject({
      exposure: "previously_practiced",
      provenance: "practice",
      confounds: expect.arrayContaining(["item_previously_exposed"]),
    });
    await expect(advanceCanonicalCycleFromEvidence({
      childId: "reina",
      homeworkId: "hw-runtime",
      decide: async () => ({ status: "supported", reason: "Repeated item was correct.", progressionAction: "generate_boss", successor: successorOf(prescription("boss"), "boss"), preserve: [], change: [], testNext: ["synthesis"], nextEvidenceRequired: ["Boss"] }),
    }, { rootDir })).rejects.toThrow("canonical_progression_boss_requires_unseen_quest_evidence");
  });

  it("is idempotent for a repeated completion evidence id", () => {
    const rootDir = root();
    createLearningCycle({ ...input(), nodes: [node("facts", "baseline"), node("quest", "quest", "locked"), node("boss", "boss", "locked")] }, { rootDir });
    const payload = { childId: "reina", homeworkId: "hw-runtime", sessionId: "s1", nodeId: "facts", result: { completed: true, accuracy: 1, timeSpent_ms: 1000, targetResults: [] } };
    const first = recordCanonicalNodeCompletion(payload, { rootDir });
    const repeated = recordCanonicalNodeCompletion(payload, { rootDir });
    expect(repeated?.revision).toBe(first?.revision);
    expect(repeated?.decisionHistory).toHaveLength(first?.decisionHistory.length ?? 0);
  });
});

// Owner 2026-11-09: both girls on the same Planner model; one setting chooses it for every subject (was spelling-only).
it('uses the one configured Planner model for next-step decisions in every subject',async()=>{
 vi.stubEnv('SUNNY_EXPERIENCE_PLANNER_MODEL','claude-opus-5-5');
 vi.stubEnv('SUNNY_INGEST_MODEL','legacy-math-model');
 try {
  for(const domain of ['spelling','math'] as const){
   const rootDir=root();
   try {
    const dir=path.join(rootDir,'src/context/reina');fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'learning_profile.json'),JSON.stringify({childId:'reina'}));
    createLearningCycle({...input(),domain,nodes:[node('facts','baseline')]},{rootDir});
    recordCanonicalNodeCompletion({childId:'reina',homeworkId:'hw-runtime',sessionId:'lab',nodeId:'facts',result:{completed:true,accuracy:1,timeSpent_ms:1000,targetResults:[{target:'2x5',attemptedValue:'10',correct:true}]}},{rootDir});
    const create=vi.fn(async(_payload?:unknown)=>{throw Error('fixture-stop');});
    await expect(advanceCanonicalCycleFromEvidence({childId:'reina',homeworkId:'hw-runtime',client:{messages:{create,stream:(payload:unknown)=>({finalMessage:()=>create(payload)})}} as never},{rootDir})).rejects.toThrow('fixture-stop');
    expect(create).toHaveBeenCalledOnce();
    expect((create.mock.calls[0] as unknown as [Record<string,unknown>])[0].model).toBe('claude-opus-5-5');
   }finally{fs.rmSync(rootDir,{recursive:true,force:true});}
  }
 }finally{vi.unstubAllEnvs();}
});

it('keeps slow correct spelling practice visible as latency evidence, not effortless recall',async()=>{
  // Human catch: Ila spent over a minute spelling a word that the scorecard marked correct.
  // The log had response time, but the Planner scorecard discarded it and the lab only checked accuracy.
  const rootDir=root();
  createLearningCycle({...input(),domain:'spelling',nodes:[node('facts','baseline')]},{rootDir});
  const cycle=recordCanonicalNodeCompletion({childId:'reina',homeworkId:'hw-runtime',sessionId:'lab',nodeId:'facts',result:{
    completed:true,accuracy:1,timeSpent_ms:74500,
    targetResults:[{target:'tomorrow',correct:true,attemptedValue:'tomorrow',responseTime_ms:74000,attempts:1}],
  }},{rootDir});
  const engagement=cycle?.evidence.engagement.at(-1)?.summary ?? '';
  expect(engagement).toContain('tomorrow: response=74000ms');
  expect(engagement).toContain('reportedFrustration=none');
  expect(cycle?.evidence.academic.at(-1)?.accuracy).toBe(1);
  const dir=path.join(rootDir,'src/context/reina');fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'learning_profile.json'),JSON.stringify({childId:'reina'}));
  const create=vi.fn(async(_payload?:unknown)=>{throw Error('fixture-stop');});
  await expect(advanceCanonicalCycleFromEvidence({childId:'reina',homeworkId:'hw-runtime',client:{messages:{create,stream:(payload:unknown)=>({finalMessage:()=>create(payload)})}} as never},{rootDir})).rejects.toThrow('fixture-stop');
  // REL-01: the newest evidence is one look away (read_record recent_evidence); the Planner can see it.
  const plannerRequest=plannerCanSee(create.mock.calls[0][0],rootDir);
  // The Planner sees the slow answer as evidence; a sentence warning it is no longer needed (owner rule 2026-10-25).
  expect(plannerRequest).toContain('tomorrow: response=74000ms');
});

it.each(['max_tokens','refusal'])('preserves canonical Planner %s as a known completed response',async(reason)=>{
 const rootDir=root();
 try {
  const dir=path.join(rootDir,'src/context/reina');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'learning_profile.json'),JSON.stringify({childId:'reina'}));
  createLearningCycle({...input(),nodes:[node('facts','baseline')]},{rootDir});
  recordCanonicalNodeCompletion({childId:'reina',homeworkId:'hw-runtime',sessionId:'lab',nodeId:'facts',result:{completed:true,accuracy:1,timeSpent_ms:1000,targetResults:[{target:'2x5',attemptedValue:'10',correct:true}]}},{rootDir});
  const message={stop_reason:reason,content:[]};const create=vi.fn(async()=>message),stream=vi.fn(()=>({finalMessage:create}));
  await expect(advanceCanonicalCycleFromEvidence({childId:'reina',homeworkId:'hw-runtime',model:'claude-opus-5-5',client:{messages:{create,stream}} as never},{rootDir})).rejects.toThrow('planner_response_'+reason);
  const receipts=fs.readdirSync(path.join(dir,'homework/cycles/.planner/hw-runtime'),{recursive:true}) as string[];
  const raw=receipts.filter(f=>f.endsWith('.json')).map(f=>fs.readFileSync(path.join(dir,'homework/cycles/.planner/hw-runtime',f),'utf8')).find(s=>s.includes('plannerMessage'));
  expect(raw).toContain('"received"');expect(raw).toContain(reason);expect(create).toHaveBeenCalledTimes(1);
 }finally{fs.rmSync(rootDir,{recursive:true,force:true});}
});

describe('completed-board Planner delivery and explicit recovery', () => {
  function fixture() {
    const rootDir = root();
    const dir = path.join(rootDir, 'src/context/reina');
    fs.mkdirSync(dir, {recursive:true});
    fs.writeFileSync(path.join(dir, 'learning_profile.json'), JSON.stringify({childId:'reina'}));
    createLearningCycle({...input(), nodes:[node('facts','baseline')]}, {rootDir});
    recordCanonicalNodeCompletion({childId:'reina',homeworkId:'hw-runtime',sessionId:'completed',nodeId:'facts',result:{completed:true,accuracy:1,timeSpent_ms:1000,targetResults:[{target:'checkpoint-1',correct:true,attemptedValue:'10'}]}}, {rootDir});
    const create = vi.fn();
    const request = {childId:'reina',homeworkId:'hw-runtime',model:'claude-sonnet-5',client:{messages:{create,stream:(payload:unknown)=>({finalMessage:()=>create(payload)})}} as never};
    const receiptsDir = path.join(dir, 'homework/cycles/.planner/hw-runtime');
    const receiptBytes = () => Object.fromEntries((fs.readdirSync(receiptsDir,{recursive:true}) as string[]).filter(file=>file.endsWith('.json') && !file.endsWith('.stage.json') && file.includes('provider-receipts/')).map(file=>[file,fs.readFileSync(path.join(receiptsDir,file),'utf8')]));
    const valid = {id:'complete',stop_reason:'tool_use',content:[{type:'tool_use',name:'decide_learning_cycle_progression',input:{status:'inconclusive',reason:'Use remembered work to guide the next experience',progressionAction:'collect_more_evidence',preserve:[],change:[],testNext:[],nextEvidenceRequired:[],predictionEvaluationIds:[],nextInstruments:[prescription('fresh')],boardDefinition:linearJourneyFixture(['fresh'])}}]};
    return {rootDir,create,request,receiptBytes,valid};
  }

  it('provides space for a complete board and includes prior teaching and remembered academic history', async () => {
    const f=fixture();
    try {
      f.create.mockResolvedValue({stop_reason:'max_tokens',content:[]});
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow('planner_response_max_tokens');
      const payload=f.create.mock.calls[0][0];
      expect(payload.max_tokens).toBeGreaterThanOrEqual(32000);
      expect(payload.messages[0].content).toContain('learningHistory');
      expect(payload.messages[0].content).toContain('priorPlan');
      expect(payload.messages[0].content).toContain('itemContracts');
      expect(payload.messages[0].content).not.toContain('math adventure');
    } finally { fs.rmSync(f.rootDir,{recursive:true,force:true}); }
  });

  it('preserves the failed receipt and evidence; restart after authorization commits exactly one successor', async () => {
    const f=fixture();
    try {
      f.create.mockResolvedValueOnce({id:'cut-off',stop_reason:'max_tokens',content:[]}).mockResolvedValue(f.valid);
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow('planner_response_max_tokens');
      const blocked=getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})!;
      const oldReceipts=f.receiptBytes();
      await advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir});
      expect(f.create).toHaveBeenCalledTimes(1);
      const approval={childId:'reina',homeworkId:'hw-runtime',blockedDecisionId:blocked.decisionHistory.at(-1)!.decisionId,reason:'Human approved one replacement for the truncated response'};
      const args=['--child','reina','--homework','hw-runtime','--blocked-decision',approval.blockedDecisionId,'--reason',approval.reason];
      expect(()=>authorizePlannerRecoveryFromArgs(args,{rootDir:f.rootDir})).toThrow('Usage:');
      expect(getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})).toEqual(blocked);
      const authorized=authorizePlannerRecoveryFromArgs([...args,'--approve-retry'],{rootDir:f.rootDir});
      expect(authorized.lifecycle).toBe('baseline_evaluating');
      expect(authorized.observations).toEqual(blocked.observations);
      expect(authorized.academicPredictions).toEqual(blocked.academicPredictions);
      expect(authorized.boards).toEqual(blocked.boards);
      expect(()=>authorizeCanonicalPlannerRetry(approval,{rootDir:f.rootDir})).toThrow('planner_retry_not_eligible');
      // Simulate process return after authorization, using only durable state.
      const decided=await advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir});
      await advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir});
      expect(f.create).toHaveBeenCalledTimes(2);
      expect(decided.decisionHistory.filter(row=>row.eventType==='theory_decided')).toHaveLength(1);
      expect(decided.boards).toHaveLength(2);
      expect(decided.observations).toEqual(blocked.observations);
      for(const [file,bytes] of Object.entries(oldReceipts)) expect(f.receiptBytes()[file]).toBe(bytes);
    } finally { fs.rmSync(f.rootDir,{recursive:true,force:true}); }
  },20000);

  it('never reintroduces excluded simulated observations through remembered history',async()=>{
    const f=fixture();
    try {
      const cycle=getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})!;
      const prior=createLearningCycle({...input(),homeworkId:'hw-prior',nodes:[node('facts','baseline')]},{rootDir:f.rootDir});
      prior.observations=[{...cycle.observations[0],observationId:'hidden-observation',sourceId:'synthetic-hidden-source'}];
      prior.academicPredictions=[{predictionId:'prior-forecast',constructId:cycle.observations[0].constructLinks[0].constructId,confidence:0.5,evidenceIds:['hidden-observation'],createdAt:'2026-10-01T00:00:00Z'}] as never;
      prior.predictionEvaluations=[{evaluationId:'hidden-evaluation',predictionId:'prior-forecast',sourceId:'old-source',observationIds:['hidden-observation'],evaluatedAt:'2026-10-01T00:00:00Z'}] as never;
      prior.decisionHistory.push({...prior.decisionHistory[0],decisionId:'hidden-decision',eventType:'theory_decided',reason:'untrusted-historical-judgment',evidenceIds:[],predictionEvaluationIds:['hidden-evaluation']});
      fs.writeFileSync(path.join(f.rootDir,'src/context/reina/homework/cycles/hw-prior.json'),JSON.stringify(prior));
      f.create.mockResolvedValue({stop_reason:'max_tokens',content:[]});
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow('planner_response_max_tokens');
      const prompt=f.create.mock.calls[0][0].messages[0].content;
      expect(prompt).not.toContain('synthetic-hidden');
      expect(prompt).not.toContain('hidden-observation');
      expect(prompt).not.toContain('prior-forecast');
      expect(prompt).not.toContain('hidden-evaluation');
      expect(prompt).not.toContain('untrusted-historical-judgment');
      expect(prompt).toContain(cycle.observations[0].observationId);
    } finally {fs.rmSync(f.rootDir,{recursive:true,force:true});}
  });

  it('can return after interruption while publishing a frozen request before any purchase',async()=>{
    const f=fixture();
    const link=fs.linkSync;
    let interrupted=false;
    const spy=vi.spyOn(fs,'linkSync').mockImplementation((from,to)=>{
      if(!interrupted && String(to).endsWith('.request.json')) {interrupted=true;throw Object.assign(Error('simulated_checkpoint_interruption'),{status:409});}
      return link(from,to);
    });
    try {
      f.create.mockResolvedValue(f.valid);
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow('simulated_checkpoint_interruption');
      expect(f.create).not.toHaveBeenCalled();
      expect(getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})!.lifecycle).toBe('baseline_evaluating');
      const after=await advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir});
      expect(after.lifecycle).toBe('baseline_generating');
      expect(f.create).toHaveBeenCalledTimes(1);
    } finally {spy.mockRestore();fs.rmSync(f.rootDir,{recursive:true,force:true});}
  },20000);

  it('does not record a new provider attempt when frozen transport settings conflict locally',async()=>{
    const f=fixture();
    try {
      vi.stubEnv('SUNNY_PLANNER_TIMEOUT_MS','10000');
      f.create.mockRejectedValue(Object.assign(Error('temporarily rejected'),{status:429}));
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow('temporarily rejected');
      const receipts=f.receiptBytes();
      vi.stubEnv('SUNNY_PLANNER_TIMEOUT_MS','20000');
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow('planner_frozen_transport_changed');
      expect(f.receiptBytes()).toEqual(receipts);
      expect(f.create).toHaveBeenCalledTimes(1);
    } finally {vi.unstubAllEnvs();fs.rmSync(f.rootDir,{recursive:true,force:true});}
  });

  it('reuses a received response and frozen request after interruption before decision commit', async () => {
    const f=fixture();
    const rename=fs.renameSync;
    let interrupted=false;
    const spy=vi.spyOn(fs,'renameSync').mockImplementation((from,to)=>{
      if(!interrupted && String(to).endsWith('/cycles/hw-runtime.json') && JSON.parse(fs.readFileSync(from,'utf8')).lifecycle==='baseline_generating') {
        interrupted=true;
        // Mimic process interruption without the failure handler blocking the cycle.
        throw Object.assign(Error('simulated_process_interruption'),{status:409});
      }
      return rename(from,to);
    });
    try {
      f.create.mockResolvedValue(f.valid);
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow('simulated_process_interruption');
      const before=getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})!;
      expect(before.lifecycle).toBe('baseline_evaluating');
      const receipts=f.receiptBytes();
      // Changed live chart metadata and caller model cannot change a purchased request.
      fs.writeFileSync(path.join(f.rootDir,'src/context/reina/learning_profile.json'),JSON.stringify({childId:'reina',demographics:{age:9}}));
      const after=await advanceCanonicalCycleFromEvidence({...f.request,model:'different-model'},{rootDir:f.rootDir});
      expect(after.lifecycle).toBe('baseline_generating');
      expect(after.observations).toEqual(before.observations);
      expect(after.decisionHistory.filter(row=>row.eventType==='theory_decided')).toHaveLength(1);
      expect(after.boards).toHaveLength(2);
      expect(f.create).toHaveBeenCalledTimes(1);
      expect(f.receiptBytes()).toEqual(receipts);
    } finally {spy.mockRestore(); fs.rmSync(f.rootDir,{recursive:true,force:true});}
  },20000);

  it('keeps a pre-change truncated receipt readable without rebuying it',async()=>{
    const f=fixture();
    try {
      const before=getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})!;
      const batchId=before.decisionHistory.at(-1)!.decisionId;
      const draftDir=path.join(f.rootDir,'src/context/reina/homework/cycles/.planner/hw-runtime',batchId.replace(/[^a-zA-Z0-9_-]+/g,'_'));
      const legacy={childId:'reina',homeworkId:'hw-runtime',batchId,lifecycle:before.lifecycle,cycleRevision:before.revision,observationIds:before.observations.filter(row=>row.provenance!=='practice').map(row=>row.observationId),model:'claude-sonnet-5'};
      await runMathProviderStage({draftDir,stage:`progression-decision-r${before.revision}`,model:'claude-sonnet-5',request:legacy,execute:async()=>({plannerMessage:{id:'original-6000',stop_reason:'max_tokens',content:[],usage:{output_tokens:6000}}})});
      const receipts=f.receiptBytes();
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow('planner_response_max_tokens');
      expect(f.create).not.toHaveBeenCalled();
      expect(f.receiptBytes()).toEqual(receipts);
      const blocked=getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})!;
      expect(authorizeCanonicalPlannerRetry({childId:'reina',homeworkId:'hw-runtime',blockedDecisionId:blocked.decisionHistory.at(-1)!.decisionId,reason:'Approved legacy recovery'},{rootDir:f.rootDir}).lifecycle).toBe('baseline_evaluating');
    } finally {fs.rmSync(f.rootDir,{recursive:true,force:true});}
  });

  it('reuses a legacy primary without buying or overwriting its historical geometry correction',async()=>{
    const f=fixture();
    const rename=fs.renameSync;
    let interrupted=false;
    const spy=vi.spyOn(fs,'renameSync').mockImplementation((from,to)=>{
      if(!interrupted && String(to).endsWith('/cycles/hw-runtime.json') && JSON.parse(fs.readFileSync(from,'utf8')).lifecycle==='baseline_generating') {interrupted=true;throw Object.assign(Error('simulated_process_interruption'),{status:409});}
      return rename(from,to);
    });
    try {
      const invalid=structuredClone(f.valid);
      invalid.content[0].input.boardDefinition.portals[1].position=structuredClone(invalid.content[0].input.boardDefinition.portals[0].position);
      f.create.mockResolvedValueOnce(invalid).mockResolvedValue(f.valid);
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow('simulated_process_interruption');
      const before=getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})!;
      const batchId=before.decisionHistory.at(-1)!.decisionId;
      const draftDir=path.join(f.rootDir,'src/context/reina/homework/cycles/.planner/hw-runtime',batchId.replace(/[^a-zA-Z0-9_-]+/g,'_'));
      const correctionStage=`progression-journey-correction-r${before.revision}`;
      const correctionRequest={model:'claude-sonnet-5',max_tokens:6000,messages:[{role:'user',content:'Historical canvas correction'}]};
      // Rebuild only this synthetic test's receipts in their pre-change format.
      fs.rmSync(draftDir,{recursive:true,force:true});
      const legacy={childId:'reina',homeworkId:'hw-runtime',batchId,lifecycle:before.lifecycle,cycleRevision:before.revision,observationIds:before.observations.filter(row=>row.provenance!=='practice').map(row=>row.observationId),model:'claude-sonnet-5'};
      await runMathProviderStage({draftDir,stage:`progression-decision-r${before.revision}`,model:'claude-sonnet-5',request:legacy,execute:async()=>({plannerMessage:invalid})});
      await runMathProviderStage({draftDir,stage:correctionStage,model:'claude-sonnet-5',request:correctionRequest,execute:async()=>({plannerMessage:f.valid})});
      const receipts=f.receiptBytes();
      const after=await advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir});
      expect(after.lifecycle).toBe('baseline_generating');
      expect(f.create).toHaveBeenCalledTimes(1); // Only the earlier synthetic primary capture.
      expect(f.receiptBytes()).toEqual(receipts);
      expect(after.decisionHistory.filter(row=>row.eventType==='theory_decided')).toHaveLength(1);
    } finally {spy.mockRestore();fs.rmSync(f.rootDir,{recursive:true,force:true});}
  },20000);

  // A lost connection may be retried once by an operator (owner, 2026-11-04); see successorThroughTools.test.ts.
  it.each(['refusal','missing-receipt','wrong-block-id'])('does not authorize replacement for %s', async mode => {
    const f=fixture();
    try {
      f.create.mockResolvedValue({stop_reason:mode==='refusal'?'refusal':'max_tokens',content:[]});
      await expect(advanceCanonicalCycleFromEvidence(f.request,{rootDir:f.rootDir})).rejects.toThrow();
      const blocked=getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})!;
      if(mode==='missing-receipt') for(const file of Object.keys(f.receiptBytes())) fs.unlinkSync(path.join(f.rootDir,'src/context/reina/homework/cycles/.planner/hw-runtime',file));
      expect(()=>authorizeCanonicalPlannerRetry({childId:'reina',homeworkId:'hw-runtime',blockedDecisionId:mode==='wrong-block-id'?'wrong':blocked.decisionHistory.at(-1)!.decisionId,reason:'Approved'},{rootDir:f.rootDir})).toThrow();
      expect(getLearningCycle('reina','hw-runtime',{rootDir:f.rootDir})).toEqual(blocked);
      expect(f.create).toHaveBeenCalledTimes(1);
    } finally { fs.rmSync(f.rootDir,{recursive:true,force:true}); }
  });
});

it('accepts successor geometry without buying a correction and preserves the primary receipt',async()=>{
 const rootDir=root();
 fs.mkdirSync(path.join(rootDir,"src/context/reina"),{recursive:true});
 fs.writeFileSync(path.join(rootDir,"src/context/reina/learning_profile.json"),JSON.stringify({childId:"reina",rewardPreferences:[],sessionStats:{},activityModel:{},activityTraitModel:{}}));
 createLearningCycle({...input(),nodes:[node('facts','baseline')]},{rootDir});
 recordCanonicalNodeCompletion({childId:'reina',homeworkId:'hw-runtime',sessionId:'first',nodeId:'facts',result:{completed:true,accuracy:1,timeSpent_ms:1,targetResults:[{target:'checkpoint-1',correct:true,attemptedValue:'10'}]}},{rootDir});
 const valid={status:'inconclusive',reason:'Collect another observation',progressionAction:'collect_more_evidence',preserve:[],change:[],testNext:[],nextEvidenceRequired:[],predictionEvaluationIds:[],nextInstruments:[prescription('fresh')],boardDefinition:linearJourneyFixture(['fresh'])};
 const invalid=structuredClone(valid);invalid.boardDefinition.portals[1].position=structuredClone(invalid.boardDefinition.portals[0].position);
 const create=vi.fn().mockResolvedValueOnce({id:'original',content:[{type:'tool_use',name:'decide_learning_cycle_progression',input:invalid}]}).mockResolvedValueOnce({id:'correction',content:[{type:'tool_use',name:'decide_learning_cycle_progression',input:valid}]});
 const after=await advanceCanonicalCycleFromEvidence({childId:'reina',homeworkId:'hw-runtime',client:{messages:{create,stream:(payload:unknown)=>({finalMessage:()=>create(payload)})}} as never},{rootDir});
 expect(create).toHaveBeenCalledTimes(1);
 expect(after.boards!.at(-1)!.definition!.portals[1].position).toEqual(invalid.boardDefinition.portals[1].position);
 const directory=path.join(rootDir,'src/context/reina/homework/cycles/.planner/hw-runtime/hw-runtime_decision_r2/provider-receipts');
 const receipts=fs.readdirSync(directory).filter(file=>!file.includes('.stage.')).map(file=>JSON.parse(fs.readFileSync(path.join(directory,file),'utf8')));
 expect(receipts.map(receipt=>receipt.response?.plannerMessage?.id).sort()).toEqual(['original']);
 fs.rmSync(rootDir,{recursive:true,force:true});
},20000);

it.each(['still-invalid','changed-academics'])('never consumes a replacement academic decision for a canvas issue: %s',async mode=>{
 const rootDir=root();
 fs.mkdirSync(path.join(rootDir,"src/context/reina"),{recursive:true});
 fs.writeFileSync(path.join(rootDir,"src/context/reina/learning_profile.json"),JSON.stringify({childId:"reina",rewardPreferences:[],sessionStats:{},activityModel:{},activityTraitModel:{}}));
 createLearningCycle({...input(),nodes:[node('facts','baseline')]},{rootDir});
 recordCanonicalNodeCompletion({childId:'reina',homeworkId:'hw-runtime',sessionId:'first',nodeId:'facts',result:{completed:true,accuracy:1,timeSpent_ms:1,targetResults:[{target:'checkpoint-1',correct:true,attemptedValue:'10'}]}},{rootDir});
 const valid={status:'inconclusive',reason:'Collect another observation',progressionAction:'collect_more_evidence',preserve:[],change:[],testNext:[],nextEvidenceRequired:[],predictionEvaluationIds:[],nextInstruments:[prescription('fresh')],boardDefinition:linearJourneyFixture(['fresh'])};
 const invalid=structuredClone(valid);invalid.boardDefinition.portals[1].position=structuredClone(invalid.boardDefinition.portals[0].position);
 const correction=mode==='still-invalid'?structuredClone(invalid):{...valid,reason:'Changed academic claim'};
 const before=getLearningCycle('reina','hw-runtime',{rootDir})!;
 const create=vi.fn().mockResolvedValueOnce({id:'original',content:[{type:'tool_use',name:'decide_learning_cycle_progression',input:invalid}]}).mockResolvedValueOnce({id:'correction',content:[{type:'tool_use',name:'decide_learning_cycle_progression',input:correction}]});
 const request={childId:'reina',homeworkId:'hw-runtime',client:{messages:{create,stream:(payload:unknown)=>({finalMessage:()=>create(payload)})}} as never};
 const after=await advanceCanonicalCycleFromEvidence(request,{rootDir});
 expect(after.lifecycle).toBe('baseline_generating');
 expect(after.boards![0]).toEqual(listBoardInstances(before)[0]);
 expect(after.decisionHistory.at(-1)!.reason).toBe(valid.reason);
 expect(after.observations).toEqual(before.observations);
 await advanceCanonicalCycleFromEvidence(request,{rootDir});
 expect(create).toHaveBeenCalledTimes(1);
 const directory=path.join(rootDir,'src/context/reina/homework/cycles/.planner/hw-runtime/hw-runtime_decision_r2/provider-receipts');
 const receipts=fs.readdirSync(directory).filter(file=>!file.includes('.stage.')).map(file=>JSON.parse(fs.readFileSync(path.join(directory,file),'utf8')));
 expect(receipts.map(receipt=>receipt.response?.plannerMessage?.id).sort()).toEqual(['original']);
 fs.rmSync(rootDir,{recursive:true,force:true});
},20000);
