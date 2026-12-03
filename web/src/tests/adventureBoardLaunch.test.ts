import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import { NODE_REGISTRY } from "../../../src/shared/nodeRegistry";
import {
  buildPlannerBoardIframeStartMessage,
  isDirectDiscoveryPacket,
  isProbeBoardPacket,
  hasPendingLearningGeneration,
  resolveProbeBoardCompletion,
  runProbeBoardCompletionHandoff,
  resolveDiscoveryCompletionHandoff,
  resolvePlannerBoardSessionScope,
  resolvePersistedDiscoveryHandoff,
  resolveDiscoveryEngagementDelivery,
  runDiscoveryExitSequence,
  resolveDirectDiscoverySurface,
  resolveDirectDiscoveryLaunchNode,
  resolveHomeworkVoiceSessionStart,
  resolveHomeworkVoiceAutostart,
  resolvePlannerBoardLaunchNode,
  shouldHoldTargetedBoardForPreparation,
} from "../utils/adventureBoardLaunch";

function packet(planId: string, nodes: Array<Record<string, unknown>>): ChildExperiencePacket {
  return {
    activeSessionPlan: {
      planId,
      domain: "math",
      activeHomeworkId: "hw-1",
      nodePlan: nodes,
      adventureBoard: {
        boardId: planId,
        planId,
        title: "Discovery",
        background: { imageUrl: "/generated/discovery.svg" },
        nodes: nodes.map((node, index) => ({
          id: String(node.id),
          label: String(node.title ?? node.id),
          kind: index === 0 ? "start" : "activity",
          state: index === 0 ? "completed" : "ready",
          position: { x: 20 + index * 20, y: 50 },
          action: index === 0
            ? { type: "none" }
            : { type: "launch-activity", payloadId: String(node.id) },
        })),
      },
    },
  } as unknown as ChildExperiencePacket;
}

describe("direct Discovery entry", () => {
  it("starts a mystery reward iframe instead of leaving it waiting", () => {
    // Human catch: the reward iframe rendered its waiting screen forever.
    // The prior lab verified the frame URL but never exercised its load handshake.
    expect(buildPlannerBoardIframeStartMessage({
      nodeType: "mystery",
      childName: "Learner",
      companionName: "Elli",
    })).toEqual({
      type: "start",
      childName: "Learner",
      companionName: "Elli",
      config: {},
    });
    expect(buildPlannerBoardIframeStartMessage({
      nodeType: "generated-baseline",
      childName: "Learner",
      companionName: "Elli",
    })).toBeNull();

    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    expect(source).toContain("buildPlannerBoardIframeStartMessage");
    expect(source).toContain("onLoad={handlePlannerBoardIframeLoad}");
  });

  it("does not start homework voice until one exact assignment packet is validated", () => {
    const ready = packet("discovery:hw-1", [
      { id: "evaluation", type: "word-radar", title: "Show What You Know" },
    ]);
    ready.activeSessionPlan!.domain = "spelling";
    ready.childChart = {
      childId: "ila",
      learningCycle: { homeworkId: "hw-1" },
    } as never;

    expect(resolveHomeworkVoiceSessionStart(null, true)).toBeNull();
    expect(resolveHomeworkVoiceSessionStart(null, false)).toBeNull();

    const mismatched = structuredClone(ready);
    mismatched.childChart.learningCycle!.homeworkId = "hw-stale";
    expect(resolveHomeworkVoiceSessionStart(mismatched, false)).toBeNull();

    expect(resolveHomeworkVoiceSessionStart(ready, false)).toEqual({
      childId: "ila",
      homeworkId: "hw-1",
      domain: "spelling",
    });
  });

  it("does not open empty voice sessions while a successor board is preparing", () => {
    // Human catch: each waiting-screen reconnect opened and ended an empty
    // session. The packet identity test did not account for lifecycle state.
    const preparing = packet("discovery:hw-1", [
      { id: "evaluation", type: "word-radar", title: "Show What You Know" },
    ]);
    preparing.activeSessionPlan!.domain = "spelling";
    preparing.childChart = {
      childId: "reina",
      learningCycle: { homeworkId: "hw-1", lifecycle: "targeted_planning" },
    } as never;

    expect(resolveHomeworkVoiceSessionStart(preparing, false)).toBeNull();
  });

  it("does not auto-restart the same assignment after a fatal voice failure", () => {
    const first = resolveHomeworkVoiceAutostart({
      previousScope: null,
      childId: "ila",
      homeworkId: "hw-1",
      phase: "picker",
    });
    expect(first).toEqual({ scope: "ila:hw-1", shouldStart: true });

    expect(resolveHomeworkVoiceAutostart({
      previousScope: first.scope,
      childId: "ila",
      homeworkId: "hw-1",
      phase: "picker",
    })).toEqual({ scope: "ila:hw-1", shouldStart: false });

    expect(resolveHomeworkVoiceAutostart({
      previousScope: first.scope,
      childId: "ila",
      homeworkId: "hw-2",
      phase: "picker",
    })).toEqual({ scope: "ila:hw-2", shouldStart: true });
  });

  it("keeps a legacy reading board launchable without inventing a canonical cycle", () => {
    const legacy = packet("legacy:reading", []);
    legacy.activeSessionPlan!.domain = "reading";
    legacy.activeSessionPlan!.activeHomeworkId = "hw-reading-1";
    legacy.childChart = { childId: "ila", learningCycle: null } as never;

    expect(resolveHomeworkVoiceSessionStart(legacy, false)).toEqual({
      childId: "ila",
      homeworkId: "hw-reading-1",
      domain: "reading",
    });
  });

  it("never starts a homework voice session directly from the child picker", () => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const picker = source.slice(
      source.indexOf("<ChildPicker"),
      source.indexOf("</ChildPicker>") > -1
        ? source.indexOf("</ChildPicker>")
        : source.indexOf("</div>", source.indexOf("<ChildPicker")),
    );

    expect(picker).not.toContain("startSession(name, opts)");
    expect(source).toContain("resolveHomeworkVoiceSessionStart");
  });

  it("passes frozen spelling identities to existing iframe games", () => {
    const current = packet("targeted:hw-1", [{ id: "wheel", type: "wheel-of-fortune", targets: ["night"] }]);
    current.activeSessionPlan!.domain = "spelling";
    current.spellingInstruments = { wheel: { assessment: false, items: [{ itemId: "frozen-night", display: "night", acceptedResponses: ["night"], label: "Spelling", subject: "spelling" }] } };
    const node = current.activeSessionPlan!.adventureBoard!.nodes[0]; node.state = "available"; node.action = { type: "launch-activity", payloadId: "wheel" };
    expect(resolvePlannerBoardLaunchNode(current, node)?.spellingItemBindings).toEqual([{ itemId: "frozen-night", word: "night" }]);
  });
  // Ila 2026-11-28: a reopened practice game started over at word 1. When the server sends a stop's remaining words,
  // a built spelling game gets only those words, so it opens where she left off and every word still binds.
  it("gives a reopened built spelling game only the words the stop still needs", () => {
    const current = packet("targeted:hw-1", [{ id: "kiko", type: "generated-game", targets: ["basket", "suddenly", "challenge"] }]);
    current.activeSessionPlan!.domain = "spelling";
    current.spellingInstruments = { kiko: { assessment: false, items: ["suddenly", "challenge"].map(word => ({ itemId: `k-${word}`, display: word, acceptedResponses: [word], label: "Spelling", subject: "spelling" })) } };
    const node = current.activeSessionPlan!.adventureBoard!.nodes[0]; node.state = "available"; node.action = { type: "launch-activity", payloadId: "kiko" };
    const launch = resolvePlannerBoardLaunchNode(current, node)!;
    expect(launch.words).toEqual(["suddenly", "challenge"]);
    expect(launch.spellingItemBindings?.map(item => item.word)).toEqual(["suddenly", "challenge"]);
  });
  // One pipeline (owner, 2026-11-08): a math game opens each problem through the contract's openItem.
  it("passes each built math game its problems to open, and puts them in the game's launch URL", () => {
    const current = packet("learning-cycle:hw-1", [{ id: "camp", type: "generated-game", targets: ["7 + 6"], gameHtmlPath: "/homework/games/hw-1/camp.html", date: "hw-1" }]);
    current.itemBindings = { camp: [{ itemId: "p1", display: "7 + 6. Is the sum even or odd?" }] };
    const node = current.activeSessionPlan!.adventureBoard!.nodes[0]; node.state = "available"; node.action = { type: "launch-activity", payloadId: "camp" };
    const launch = resolvePlannerBoardLaunchNode(current, node)!;
    expect(launch.itemBindings).toEqual([{ itemId: "p1", display: "7 + 6. Is the sum even or odd?" }]);
    const url = NODE_REGISTRY["generated-game"]!.getUrl!(launch as never, { childId: "lab", companion: "elli", previewParam: "" } as never);
    expect(JSON.parse(new URL(url, "http://kiosk").searchParams.get("itemBindings")!)).toEqual([{ itemId: "p1", display: "7 + 6. Is the sum even or odd?" }]);
  });
  it("polls the same durable job for spelling and math without enabling legacy domains", () => {
    for (const domain of ["spelling", "math"]) {
      const current = packet("discovery:hw-1", []);
      current.activeSessionPlan!.domain = domain as "spelling" | "math";
      current.childChart = { learningCycle: { lifecycle: "evidence_ready" } } as never;
      expect(hasPendingLearningGeneration(current, false)).toBe(true);
      current.childChart.learningCycle!.lifecycle = "board_ready";
      expect(hasPendingLearningGeneration(current, false)).toBe(false);
    }
    const old = packet("legacy", []); old.activeSessionPlan!.domain = "reading";
    expect(hasPendingLearningGeneration(old, false)).toBe(false);
  });
  it("shows truthful preparation while one complete successor board is built between sessions", () => {
    for (const lifecycle of ["baseline_generating", "quest_generating", "boss_generating"]) {
      const current = packet("hw-1:board:2", []);
      current.activeSessionPlan!.domain = "math";
      current.childChart = { learningCycle: { lifecycle } } as never;
      expect(hasPendingLearningGeneration(current, false)).toBe(true);
    }
  });
  // 2026-10-22 harness catch (no page reload): after the last activity the server is still deciding the next
  // board (an *_evaluating lifecycle). The kiosk stopped watching, so it never learned the new board was
  // published and the child stayed on her finished board. Watching continues until the next board is published.
  it("keeps watching while the Planner decides the next board, not only while it is built", () => {
    for (const lifecycle of ["baseline_evaluating", "quest_evaluating", "boss_evaluating"]) {
      const current = packet("hw-1:board:2", []);
      current.activeSessionPlan!.domain = "spelling";
      current.childChart = { learningCycle: { lifecycle } } as never;
      expect(hasPendingLearningGeneration(current, false)).toBe(true);
    }
  });
  it("keeps watching a Probe Board while verified siblings are still locked", () => {
    const probe = packet("probe-board:hw-1", [
      { id: "probe-ready", type: "generated-baseline", title: "Ready" },
      { id: "probe-building", type: "generated-baseline", title: "Locked" },
    ]);
    probe.childChart = { learningCycle: { lifecycle: "evaluation_ready" } } as never;
    const nodes = probe.activeSessionPlan!.adventureBoard!.nodes;
    nodes[0]!.state = "current";
    nodes[1]!.state = "locked";
    nodes[1]!.action = { type: "show-locked-reason", payloadId: "probe-building" };
    nodes[1]!.lock = { reason: "artifact-not-ready", label: "Locked" };

    expect(hasPendingLearningGeneration(probe, false)).toBe(true);

    nodes[1]!.state = "available";
    nodes[1]!.action = { type: "launch-activity", payloadId: "probe-building" };
    delete nodes[1]!.lock;
    expect(hasPendingLearningGeneration(probe, false)).toBe(false);
  });
  it("launches only unanswered frozen spelling items after resuming Discovery", () => {
    const discovery = packet("discovery:hw-1", [{ id: "start", type: "start" }, { id: "evaluation", type: "word-radar", targets: ["night", "light"] }]);
    discovery.activeSessionPlan!.domain = "spelling";
    discovery.spellingDiscovery = { nodeId: "evaluation", items: [{ itemId: "second", display: "light", acceptedResponses: ["light"], label: "Spelling", subject: "spelling" }] };
    expect(resolveDirectDiscoveryLaunchNode(discovery)?.wordRadarItems).toEqual([{ itemId: "second", display: "light", acceptedResponses: ["light"], label: "Spelling", subject: "spelling" }]);
    discovery.spellingDiscovery = undefined;
    expect(resolveDirectDiscoveryLaunchNode(discovery)).toBeNull();
  });
  it("keeps the native spelling evaluation on the Discovery completion path after the canonical packet refreshes", () => {
    // Human catch: the twelfth answer refreshed the packet from a legacy
    // `discovery:` plan id to a canonical `learning-cycle:` id. The screen and
    // attempt logs remained healthy, so the lab never exercised the final
    // native Word Radar callback against that refreshed packet. Sunny then
    // called the ordinary lesson endpoint, which correctly rejected an
    // evaluation node and left the child stuck after completing every word.
    const discovery = packet("learning-cycle:hw-1:r16", [
      { id: "start", type: "start", title: "Start" },
      { id: "hw-1:discovery", type: "word-radar", title: "Show What You Know" },
    ]);
    discovery.activeSessionPlan!.domain = "spelling";
    discovery.childChart = {
      childId: "learner",
      learningCycle: {
        homeworkId: "hw-1",
        lifecycle: "evaluation_active",
        revision: 16,
        boardKind: "probe",
      },
    } as never;
    discovery.spellingDiscovery = {
      nodeId: "hw-1:discovery",
      items: [],
    };

    const portal=discovery.activeSessionPlan!.adventureBoard!.nodes[1]!;
    portal.activityNodeId=portal.id;
    portal.id="authored-evaluation-portal";
    expect(isDirectDiscoveryPacket(discovery)).toBe(true);
    expect(isProbeBoardPacket(discovery)).toBe(false);
    expect(resolveDirectDiscoveryLaunchNode(discovery)?.id).toBe("hw-1:discovery");
  });
  it("never lets a homework runtime fall through to the generic companion canvas", () => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    expect(source).toContain('const homeworkBoardMode = runtimeConfig.subject === "homework";');
    expect(source).toContain('error="homework_child_identity_required"');
  });
  it("connects native spelling assessment to canonical writes and the shared completion barrier", () => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    expect(source).toContain("onAssessmentAttempt={handleSpellingDiscoveryAttempt}");
    expect(source.includes("assessmentMode={directDiscoveryMode || plannerBoardLaunch.node.spellingAssessment === true}")).toBe(true);
    expect(source.includes("enableLocalNarrationFallback={!directDiscoveryMode && !plannerBoardLaunch.node.spellingAssessment}")).toBe(false);
    expect(source).toContain(".flushForExit()");
  });
  it("flushes Probe Board attempts before an early return to the map", () => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    expect(source).toContain("if (directDiscoveryMode || probeBoardMode || plannerBoardLaunch?.node.spellingAssessment)");
  });
  it("opens the generated Discovery directly instead of showing its compatibility map", () => {
    const discovery = packet("discovery:hw-1", [
      { id: "start", type: "start", title: "Start" },
      {
        id: "discovery",
        type: "generated",
        title: "Show What You Know",
        gameHtmlPath: "/games/hw-1/discovery.html",
      },
    ]);

    expect(isDirectDiscoveryPacket(discovery)).toBe(true);
    expect(resolveDirectDiscoveryLaunchNode(discovery)).toEqual(
      expect.objectContaining({
        id: "discovery",
        gameHtmlPath: "/games/hw-1/discovery.html",
      }),
    );
  });

  it("never exposes an evaluation map when its instrument payload is unavailable",()=>{
    const evaluation=packet("planner-authored:hw-1:r15",[{id:"start",type:"start"},{id:"evaluation",type:"word-radar"}]);
    evaluation.activeSessionPlan!.domain="spelling";
    evaluation.childChart={learningCycle:{homeworkId:"hw-1",lifecycle:"evaluation_ready",boardKind:"probe"}} as never;
    expect(isDirectDiscoveryPacket(evaluation)).toBe(true);
    expect(resolveDirectDiscoveryLaunchNode(evaluation)).toBeNull();
  });
  it.each(["evaluation_ready","evaluation_active"])("opens canonical spelling %s directly with no evaluation map", lifecycle => {
    const evaluation=packet("planner-authored:hw-1:r15",[
      {id:"start",type:"start"},
      {id:"canonical-evaluation",type:"word-radar",title:"Show What You Know"},
    ]);
    evaluation.activeSessionPlan!.domain="spelling";
    evaluation.childChart={learningCycle:{homeworkId:"hw-1",lifecycle,boardKind:"probe"}} as never;
    evaluation.spellingDiscovery={nodeId:"canonical-evaluation",items:[{itemId:"item-1",display:"cheese",acceptedResponses:["cheese"],label:"Spelling",subject:"spelling"}]};
    expect(isDirectDiscoveryPacket(evaluation)).toBe(true);
    expect(isProbeBoardPacket(evaluation)).toBe(false);
    expect(resolveDirectDiscoveryLaunchNode(evaluation)).toMatchObject({id:"canonical-evaluation",wordRadarItems:evaluation.spellingDiscovery.items});
  });

  it("shows a Planner-authored Probe Board instead of auto-launching one evaluation", () => {
    // Human-caught invariant: the old lab proved one generated iframe, but not
    // the board-level wait caused by building only one evaluation node.
    const probe = packet("probe-board:hw-1", [
      { id: "probe-a", type: "generated-baseline", title: "Notice the Pattern" },
      { id: "probe-b", type: "generated-baseline", title: "Try Another Way" },
    ]);

    expect(isProbeBoardPacket(probe)).toBe(true);
    expect(isDirectDiscoveryPacket(probe)).toBe(false);
    expect(resolveDirectDiscoveryLaunchNode(probe)).toBeNull();
  });

  it("uses canonical chapter kind after plan identity changes", () => {
    const probe = packet("learning-cycle:hw-1:cycle-r2", []);
    probe.childChart = {learningCycle:{homeworkId:"hw-1", lifecycle:"evaluation_ready", revision:2, boardKind:"probe"}} as unknown as ChildExperiencePacket["childChart"];
    expect(isProbeBoardPacket(probe)).toBe(true);
    probe.childChart.learningCycle = {...probe.childChart.learningCycle!, boardKind:"teaching"} as typeof probe.childChart.learningCycle;
    expect(isProbeBoardPacket(probe)).toBe(false);
  });

  it("returns to the Probe Board between nodes and ends the session after the chapter", () => {
    expect(resolveProbeBoardCompletion({ probeChapterComplete: false })).toBe("continue-probe");
    expect(resolveProbeBoardCompletion({ probeChapterComplete: true, returnNextSession: true })).toBe("finish-session");
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const probeCompletion = source.slice(
      source.indexOf("if (probeBoardMode)"),
      source.indexOf("const handoff = resolveDiscoveryCompletionHandoff", source.indexOf("if (probeBoardMode)")),
    );
    expect(probeCompletion).toContain("runProbeBoardCompletionHandoff");
    expect(probeCompletion).toContain("finishSession: finishHomeworkSession");
    expect(probeCompletion).not.toContain("setDiscoveryCompletionHandoff");
  });

  it("never traps the child when the packet refresh fails after Probe completion", async () => {
    const refresh = async () => { throw new Error("packet unavailable"); };
    let continued = 0;
    let finished = 0;

    await expect(runProbeBoardCompletionHandoff({
      completion: { probeChapterComplete: false },
      refresh,
      continueProbe: () => { continued += 1; },
      finishSession: () => { finished += 1; },
    })).resolves.toBe("continue-probe");
    expect(continued).toBe(1);
    expect(finished).toBe(0);

    await expect(runProbeBoardCompletionHandoff({
      completion: { probeChapterComplete: true },
      refresh,
      continueProbe: () => { continued += 1; },
      finishSession: () => { finished += 1; },
    })).resolves.toBe("finish-session");
    expect(finished).toBe(1);
  });

  it("does not bypass the map for a targeted teaching board", () => {
    const targeted = packet("targeted:hw-1", [
      { id: "start", type: "start", title: "Start" },
      { id: "N1", type: "generated", title: "First lesson", gameHtmlPath: "/games/hw-1/N1.html" },
    ]);

    expect(isDirectDiscoveryPacket(targeted)).toBe(false);
    expect(resolveDirectDiscoveryLaunchNode(targeted)).toBeNull();
  });

  it("does not reopen Discovery when a saved presentation plan keeps its old name", () => {
    // Human catch: the browser returned to Discovery after a complete board was published.
    // The canonical log said board_ready, but the lab asserted only the original plan prefix.
    const nextChapter = packet("discovery:hw-1:cycle-r20", [
      { id: "start", type: "start", title: "Start" },
      { id: "chunks", type: "visual-explainer", title: "Spelling Chunks" },
    ]);
    nextChapter.activeSessionPlan!.domain = "spelling";
    nextChapter.childChart = { learningCycle: { homeworkId: "hw-1", lifecycle: "board_ready" } } as never;
    expect(isDirectDiscoveryPacket(nextChapter)).toBe(false);
    expect(resolveDirectDiscoveryLaunchNode(nextChapter)).toBeNull();
  });

  it("holds a targeted board when no activity is playable", () => {
    const targeted = packet("targeted:hw-1", [
      { id: "start", type: "start", title: "Start" },
      { id: "gear-secret", type: "generated", title: "The Gear Secret" },
    ]);
    const node = targeted.activeSessionPlan!.adventureBoard!.nodes[1]!;
    node.state = "locked";
    node.lock = { reason: "generation-needs-attention", label: "Parent help needed" };
    node.action = { type: "show-locked-reason", payloadId: node.id };

    expect(shouldHoldTargetedBoardForPreparation(targeted)).toBe(true);

    node.state = "current";
    node.lock = undefined;
    node.action = { type: "launch-activity", payloadId: node.id };
    expect(shouldHoldTargetedBoardForPreparation(targeted)).toBe(false);
  });

  it("keeps the waiting screen over a completed Discovery stub until the whole teaching board is published", () => {
    // Human catch: Ila saw the one-node Discovery map after all probes were saved.
    // The server logged a failed Planner job, but the UI lab checked only partial
    // targeted nodes, so its completed Discovery action looked playable to the gate.
    const discovery = packet("discovery:hw-1:cycle-r17", [
      { id: "start", type: "start" },
      { id: "hw-1:discovery", type: "word-radar", title: "Discovery" },
    ]);
    discovery.activeSessionPlan!.domain = "spelling";
    discovery.childChart = { learningCycle: { homeworkId: "hw-1", lifecycle: "evidence_ready" } } as never;
    discovery.activeSessionPlan!.adventureBoard!.nodes[1]!.state = "completed";
    expect(shouldHoldTargetedBoardForPreparation(discovery)).toBe(true);

    const teaching = packet("targeted:hw-1", [
      { id: "start", type: "start" },
      { id: "practice", type: "word-radar", title: "Practice" },
    ]);
    teaching.activeSessionPlan!.domain = "spelling";
    teaching.childChart = { learningCycle: { homeworkId: "hw-1", lifecycle: "board_generating" } } as never;
    teaching.activeSessionPlan!.adventureBoard!.nodes[1]!.state = "available";
    expect(shouldHoldTargetedBoardForPreparation(teaching)).toBe(true);
    teaching.childChart.learningCycle!.lifecycle = "board_ready";
    expect(shouldHoldTargetedBoardForPreparation(teaching)).toBe(false);
  });

  it.each(["evidence_ready","targeted_planning","board_designing","board_generating","needs_attention"])("holds a completed probe map during %s instead of exposing it behind preparation", lifecycle => {
    // Human saw completed Discovery behind a small status panel; logs tracked generation only.
    // Prior lab covered legacy discovery IDs, not canonical boardKind=probe's bypass.
    const completedProbe=packet("learning-cycle:hw-1:r15",[
      {id:"start",type:"start"},
      {id:"hw-1:discovery",type:"word-radar",title:"Discovery"},
    ]);
    completedProbe.activeSessionPlan!.domain="spelling";
    completedProbe.childChart={learningCycle:{homeworkId:"hw-1",lifecycle,boardKind:"probe"}} as never;
    completedProbe.activeSessionPlan!.adventureBoard!.nodes[1]!.state="completed";
    expect(shouldHoldTargetedBoardForPreparation(completedProbe)).toBe(true);
  });

  it("opens a verified teaching board whose first action is a Planner route choice", () => {
    // Human catch: every route was ready, but the map stayed behind preparation forever.
    // The logs proved publication; the lab only looked for a direct activity launch.
    const routed = packet("targeted:hw-1", [
      { id: "start", type: "start" },
      { id: "route-one", type: "word-radar", gameHtmlPath: "/games/route-one.html" },
      { id: "route-two", type: "word-radar", gameHtmlPath: "/games/route-two.html" },
    ]);
    const board = routed.activeSessionPlan!.adventureBoard!;
    board.nodes[1]!.state = "locked";
    board.nodes[2]!.state = "locked";
    board.nodes.push({ id: "choose-path", kind: "choice-gate", label: "Choose Path", state: "available",
      action: { type: "open-choice-set", payloadId: "baseline-route-options" } });
    board.choiceSets = [{ id: "baseline-route-options", kind: "baseline-route", title: "Choose your path", options: [
      { id: "one", label: "One", state: "available", nodeId: "route-one", gameHtmlPath: "/games/route-one.html" },
      { id: "two", label: "Two", state: "available", nodeId: "route-two", gameHtmlPath: "/games/route-two.html" },
    ] }];
    expect(shouldHoldTargetedBoardForPreparation(routed)).toBe(false);
  });

  it("keeps a teaching board hidden until every activity artifact is ready", () => {
    // Human catch: Ila saw a map with one playable node and unfinished siblings.
    // Logs reported per-node readiness, but the UI gate stopped checking after the first playable node.
    const targeted = packet("targeted:hw-1", [
      { id: "start", type: "start", title: "Start" },
      { id: "chunks", type: "visual-explainer", title: "Spelling Chunks" },
      { id: "recall", type: "word-radar", title: "Recall" },
    ]);
    const [chunks, recall] = targeted.activeSessionPlan!.adventureBoard!.nodes.slice(1);
    chunks!.state = "current";
    recall!.state = "locked";
    recall!.lock = { reason: "artifact-not-ready", label: "Preparing" };
    recall!.action = { type: "show-locked-reason", payloadId: recall!.id };

    expect(shouldHoldTargetedBoardForPreparation(targeted)).toBe(true);

    recall!.state = "available";
    recall!.lock = undefined;
    recall!.action = { type: "launch-activity", payloadId: recall!.id };
    expect(shouldHoldTargetedBoardForPreparation(targeted)).toBe(false);
  });

  it("renders preparation instead of mounting a targeted board with no playable activity", () => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const branch = source.slice(
      source.indexOf("} else if (plannerBoardPacket) {"),
      source.indexOf("} else if (plannerBoardPacketState.loading)"),
    );
    expect(branch).toContain(" targetedBoardHeldForPreparation ? (");
    expect(branch.indexOf("targetedBoardHeldForPreparation ? ("))
      .toBeLessThan(branch.indexOf("<AdventureBoardExperience"));
  });

  it("keeps the familiar curtain mounted until Discovery is ready to launch", () => {
    // Human-caught invariant: node resolution passed while the live App rendered
    // a blank surface. No launch log appeared because removing the curtain also
    // removed the only transition that set sessionReady.
    expect(resolveDirectDiscoverySurface(false, true)).toBe("loading-curtain");
    expect(resolveDirectDiscoverySurface(true, true)).toBe("direct-discovery");
    expect(resolveDirectDiscoverySurface(true, false)).toBe("unavailable");
  });

  it("ends on a truthful handoff instead of an empty post-Discovery surface", () => {
    expect(resolveDiscoveryCompletionHandoff({ skippedPersistence: true })).toBe(
      "preview-complete",
    );
    expect(resolveDiscoveryCompletionHandoff({ targetedGenerationQueued: true })).toBe(
      "targeted-planning",
    );
  });

  // 2026-09-30 a child met the operational status panel as her session's ending.
  // 2026-10-05 the parent approved a designed alternative: spelling Discovery ends on
  // the child-facing preparation chapter (her words, the stepper filling from real
  // status, Elli speaking, "Stop for now" / "Bye for now"), never the operational panel.
  it("ends Discovery on the designed preparation chapter, never the operational status panel", () => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const discoveryBranchStart = source.indexOf("main = subjectDoors(directDiscoveryMode ? (");
    const discoveryBranchEnd = source.indexOf("targetedBoardHeldForPreparation ? (", discoveryBranchStart);
    const discoveryBranch = source.slice(discoveryBranchStart, discoveryBranchEnd);

    expect(discoveryBranch).toContain("effectiveDiscoveryCompletionHandoff ? preparation.screen ?? (");
    expect(discoveryBranch).toContain("<DiscoveryCompletionChapter");
    expect(discoveryBranch).not.toContain("<LearningPreparationStatus");
  });

  it("does not treat a learning-cycle revision as a new board session", () => {
    // Human-caught invariant: completing Discovery refreshes the packet with a
    // new cycle revision. That refresh must preserve the completion handoff
    // instead of resetting state and auto-launching Discovery again.
    expect(resolvePlannerBoardSessionScope("ila", "hw-math-97976379")).toBe(
      resolvePlannerBoardSessionScope("ila", "hw-math-97976379"),
    );

    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const resetStart = source.indexOf("setPlannerBoardLaunch(null);");
    const resetEnd = source.indexOf("const launchPlannerBoardNode", resetStart);
    const resetEffect = source.slice(resetStart, resetEnd);
    expect(resetEffect).toContain("plannerBoardSessionScope");
    expect(resetEffect).not.toContain("activeSessionPlan?.planId");
  });

  it("restores the preparing handoff after reloading a completed Discovery", () => {
    expect(resolvePersistedDiscoveryHandoff(null, "evidence_ready")).toBe("targeted-planning");
    expect(resolvePersistedDiscoveryHandoff(null, "evaluation_active")).toBeNull();
    expect(resolvePersistedDiscoveryHandoff("preview-complete", "evaluation_ready")).toBe(
      "preview-complete",
    );
  });

  it("does not call queued or failed engagement evidence committed", () => {
    expect(resolveDiscoveryEngagementDelivery({ ok: true, applied: true })).toBe("committed");
    expect(resolveDiscoveryEngagementDelivery({ ok: true, skippedPersistence: true })).toBe("preview-skipped");
    expect(resolveDiscoveryEngagementDelivery({ ok: false, queued: true })).toBe("queued");
    expect(resolveDiscoveryEngagementDelivery({ ok: false })).toBe("failed");
  });

  it("starts academic completion independently of rating or Skip delivery", async () => {
    const order: string[] = [];
    const result = await runDiscoveryExitSequence({
      commitEngagement: async () => { order.push("engagement"); return { ok: true, applied: true }; },
      completeAcademic: async () => { order.push("complete"); return { targetedGenerationQueued: true }; },
    });
    expect(order).toEqual(["complete", "engagement"]);
    expect(result).toMatchObject({ targetedGenerationQueued: true });

    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const attemptBranchStart = source.indexOf('if (data.type === "evaluation_attempt")');
    const branchStart = source.indexOf('if (data.type === "evaluation_complete")');
    const branchEnd = source.indexOf('if (data.type !== "node_complete"', branchStart);
    const attemptBranch = source.slice(attemptBranchStart, branchStart);
    const branch = source.slice(branchStart, branchEnd);

    expect(attemptBranch).toContain("discovery_attempt_missing_provenance");
    expect(branch).toContain("startDiscoveryAcademicCompletion(launch.node.id)");
    expect(branch).toContain("showPlannerBoardEngagementOverlay");
    expect(branch).toContain("discovery_completion_missing_provenance");
    expect(branch.indexOf("discovery_completion_missing_provenance"))
      .toBeLessThan(branch.indexOf("showPlannerBoardEngagementOverlay"));
    expect(branch.indexOf("return;"))
      .toBeLessThan(branch.indexOf("showPlannerBoardEngagementOverlay"));
  });

  it("completes academics when engagement evidence failed or is only queued", async () => {
    let completionCalls = 0;
    await expect(runDiscoveryExitSequence({
      commitEngagement: async () => ({ ok: false, queued: true }),
      completeAcademic: async () => { completionCalls += 1; return {}; },
    })).resolves.toEqual({});
    expect(completionCalls).toBe(1);
  });
});

it('notifies the server when the host closes a board launch with its exact token',()=>{
 const source=readFileSync(resolve(process.cwd(),'src/App.tsx'),'utf8');
 const close=source.slice(source.indexOf('const closePlannerBoardLaunch ='),source.indexOf('const launchPlannerBoardNode ='));
 expect(close).toContain('phase: "closed"');
 expect(close).toContain('launchToken: plannerBoardLaunch.completionId');
});
