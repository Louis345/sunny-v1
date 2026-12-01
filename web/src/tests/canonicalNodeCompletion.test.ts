import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import {
  DiscoveryAcademicCompletionCoordinator,
  flushDiscoveryAttemptWrites,
  hasCanonicalLearningCycle,
  postCanonicalNodeCompletion,
  postDiscoveryAttempt,
  postDiscoveryComplete,
  runDiscoveryAcademicCompletion,
  completionKeyAfterSave,
} from "../utils/canonicalNodeCompletion";
import { stopOpensRewardScreen } from "../components/PostActivityEngagementOverlay";

describe("canonical node completion handoff", () => {
  // 2026-11-10: Reina saw "Progress could not be saved" ten times. The server now holds refused answers; the
  // screen must say her work is kept, not lost, so she is not told her work is gone when it is not.
  it("tells the screen her work was held when the server kept it after a refused save", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 409, json: async () => ({ error: "learning_board_topology_changed:hw:board:1", held: true }) })));
    await expect(postCanonicalNodeCompletion({ childId: "lab", homeworkId: "hw", nodeId: "n", completionId: "c", result: { completed: true } } as never)).rejects.toThrow("canonical_node_completion_held");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 409, json: async () => ({ error: "learning_cycle_instrument_unknown_item:x", held: false }) })));
    await expect(postCanonicalNodeCompletion({ childId: "lab", homeworkId: "hw", nodeId: "n", completionId: "c", result: { completed: true } } as never)).rejects.toThrow("canonical_node_completion_409");
  });

  // G7, 2026-11-10 rating: 1-2 games per Ila session saved "<title> completed in 0ms" (Lantern Wheel, Silent E Catch,
  // Word Radar, reward breaks). The human/rating caught it reading the saved evidence line; the logs never showed the
  // time at all, only "iframe_activity_complete"; the lab fed every completion a made-up timeSpent_ms (1000, 45_000), so
  // it never met a game or built-in that sent none. The time she spent is measured by the kiosk from launch, never trusted
  // from the game.
  it("saves the time measured from launch to completion, not the time the game reported", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-10T19:15:00Z") });
    try {
      const fetch = vi.fn(async (_url: string, _request: RequestInit) => ({ ok: true, json: async () => ({ lifecycle: "baseline_ready", revision: 2, nodeState: "completed" }) }));
      vi.stubGlobal("fetch", fetch);
      const launchedAt = Date.parse("2026-11-10T19:00:00Z");
      await postCanonicalNodeCompletion({ childId: "lab", homeworkId: "hw", nodeId: "n", completionId: "c", launchedAt, result: { completed: true, timeSpent_ms: 0 } });
      await postCanonicalNodeCompletion({ childId: "lab", homeworkId: "hw", nodeId: "n", completionId: "c", launchedAt, result: { completed: true } });
      for (const call of fetch.mock.calls) expect(JSON.parse(String(call[1].body)).result.timeSpent_ms).toBe(900_000);
    } finally { vi.useRealTimers(); }
  });

  it("sends native recall attempts with the same required factual envelope as generated activities", async () => {
    const fetch = vi.fn(async (_url: string, _request: RequestInit) => ({ ok: true, json: async () => ({ ok: true }) }));
    vi.stubGlobal("fetch", fetch);
    await postDiscoveryAttempt({ childId: "lab", homeworkId: "hw", sessionId: "voice-session-1", attempt: { itemId: "frozen", attemptId: "once", attemptedValue: "nite", observedAt: "2026-09-08T12:00:00Z" } });
    expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toMatchObject({ itemId: "frozen", sessionId: "voice-session-1", supportEventIds: [], instrumentSignals: [] });
  });
  it("flushes a pause without completing or sealing the evaluation", async () => {
    const coordinator = new DiscoveryAcademicCompletionCoordinator();
    const write = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ok: true });
    await expect(coordinator.recordAttempt(write)).rejects.toThrow("offline");
    await coordinator.flushForExit();
    expect(write).toHaveBeenCalledTimes(2);
    await expect(coordinator.recordAttempt(async () => ({ ok: true }))).resolves.toEqual({ ok: true });
  });
  it("waits for every Discovery attempt before allowing evaluation completion", async () => {
    let releaseFinalAttempt!: () => void;
    const finalAttempt = new Promise<void>((resolve) => {
      releaseFinalAttempt = resolve;
    });
    let flushed = false;
    const flush = flushDiscoveryAttemptWrites([Promise.resolve(), finalAttempt]).then(() => {
      flushed = true;
    });

    await Promise.resolve();
    expect(flushed).toBe(false);
    releaseFinalAttempt();
    await flush;
    expect(flushed).toBe(true);
  });

  it("commits academic completion after factual attempts without requiring engagement evidence", async () => {
    const completeAcademic = vi.fn(async () => ({ targetedGenerationQueued: true }));

    const completion = await runDiscoveryAcademicCompletion({
      attemptWrites: [Promise.resolve()],
      completeAcademic,
    });

    expect(completion).toEqual({ targetedGenerationQueued: true });
    expect(completeAcademic).toHaveBeenCalledOnce();
  });

  it("waits for every factual attempt to settle and rejects completion when any attempt failed", async () => {
    let releaseFinalAttempt!: () => void;
    const finalAttempt = new Promise<void>((resolve) => {
      releaseFinalAttempt = resolve;
    });
    const completeAcademic = vi.fn(async () => ({ targetedGenerationQueued: true }));
    let settled = false;

    const completion = runDiscoveryAcademicCompletion({
      attemptWrites: [Promise.reject(new Error("attempt store unavailable")), finalAttempt],
      completeAcademic,
    }).finally(() => {
      settled = true;
    });

    await Promise.resolve();
    expect(settled).toBe(false);
    releaseFinalAttempt();
    await expect(completion).rejects.toThrow("discovery_attempt_writes_failed:1");
    expect(completeAcademic).not.toHaveBeenCalled();
  });

  it("retries a failed attempt write without permanently poisoning completion", async () => {
    const coordinator = new DiscoveryAcademicCompletionCoordinator();
    const writeAttempt = vi.fn()
      .mockRejectedValueOnce(new Error("temporary store failure"))
      .mockResolvedValueOnce({ ok: true });
    const completeAcademic = vi.fn(async () => ({ targetedGenerationQueued: true }));

    void coordinator.recordAttempt(writeAttempt).catch(() => undefined);

    await expect(coordinator.complete(completeAcademic)).resolves.toEqual({
      targetedGenerationQueued: true,
    });
    expect(writeAttempt).toHaveBeenCalledTimes(2);
    expect(completeAcademic).toHaveBeenCalledOnce();
  });

  it("rejects and does not write attempts received after completion has started", async () => {
    const coordinator = new DiscoveryAcademicCompletionCoordinator();
    let releaseAttempt!: () => void;
    const firstAttempt = coordinator.recordAttempt(() => new Promise<void>((resolve) => {
      releaseAttempt = resolve;
    }));
    const completeAcademic = vi.fn(async () => ({ targetedGenerationQueued: true }));
    const completion = coordinator.complete(completeAcademic);
    const lateWrite = vi.fn(async () => ({ ok: true }));

    await expect(coordinator.recordAttempt(lateWrite)).rejects.toThrow(
      "discovery_attempt_after_completion",
    );
    expect(lateWrite).not.toHaveBeenCalled();
    releaseAttempt();
    await firstAttempt;
    await completion;
  });

  it("keeps completion single-flight and permits a bounded retry after persistence remains unavailable", async () => {
    const coordinator = new DiscoveryAcademicCompletionCoordinator();
    const writeAttempt = vi.fn().mockRejectedValue(new Error("store unavailable"));
    void coordinator.recordAttempt(writeAttempt).catch(() => undefined);
    const completeAcademic = vi.fn(async () => ({ targetedGenerationQueued: true }));

    const first = coordinator.complete(completeAcademic);
    expect(coordinator.complete(completeAcademic)).toBe(first);
    await expect(first).rejects.toThrow("discovery_attempt_writes_failed:1");
    await expect(coordinator.complete(completeAcademic)).rejects.toThrow(
      "discovery_attempt_writes_failed:1",
    );
    expect(completeAcademic).not.toHaveBeenCalled();
    expect(writeAttempt).toHaveBeenCalledTimes(3);
  });

  it("keeps direct full-board practice completion out of the canonical mastery path", () => {
    expect(hasCanonicalLearningCycle({ childChart: {}, activeSessionPlan: { activeHomeworkId: "direct-hw" } } as never)).toBe(false);
    expect(hasCanonicalLearningCycle({ childChart: { learningCycle: { homeworkId: "cycle-hw" } } } as never)).toBe(true);
  });

  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { nodeState: "completed", claimed: false, expected: true },
    { nodeState: "ready", claimed: true, expected: false },
    { nodeState: "active", claimed: true, expected: false },
    { nodeState: undefined, claimed: true, expected: false },
  ])("uses saved node state $nodeState instead of renderer completion $claimed", async ({ nodeState, claimed, expected }) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ lifecycle: "baseline_active", revision: 3, nodeState }), { status: 200 })));
    const completion = await postCanonicalNodeCompletion({ childId: "lab", homeworkId: "hw", nodeId: "native", completionId: "host-launch", launchedAt: Date.now(), result: { completed: claimed, ended: true, won: false } });
    expect(completion.outcome).toMatchObject({ completed: expected, ended: true, won: false });
  });

  it.each(["completed", "ready", "active", undefined])("App only locally completes canonical node state %s", async nodeState => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const block = source.slice(source.indexOf("const completePlannerBoardActivity ="), source.indexOf("const handlePlannerBoardPostActivityAction ="));
    const handler = block.slice(block.indexOf("void write().then(") + "void write().then(".length, block.indexOf(").catch("));
    let local: string[] = [];
    await vm.runInNewContext(`(${handler})(completion)`, {
      homeworkSessionFinishedRef: { current: false },
      completion: { nodeState, outcome: { completed: nodeState === "completed" } },
      launch: { node: { id: "native" } }, plannerBoardPacket: { childChart: { learningCycle: {} } }, hasCanonicalLearningCycle,
      refreshPlannerBoardPacket: async () => {}, setLocallyCompletedPlannerNodeIds: (update: (current: string[]) => string[]) => { local = update(local); },
      setProfileCompanionCurrency: vi.fn(), stopOpensRewardScreen, closePlannerBoardLaunch: vi.fn(), payload: { completed: true }, showPlannerBoardEngagementOverlay: vi.fn(), console,
      plannerBoardIframeCompletionKeyRef: { current: "native:0" }, key: "native:0", completionKeyAfterSave,
    });
    expect(local).toEqual(nodeState === "completed" ? ["native"] : []);
  });

  it("replays a failed save from the visible Play again action", async () => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const block = source.slice(source.indexOf("const replayPlannerBoardLaunch ="), source.indexOf("const completePlannerBoardActivity ="));
    const handler = block.slice(block.indexOf("useCallback(") + "useCallback(".length, block.lastIndexOf(", [launchPlannerBoardNode"));
    const current = { node: { id: "visual" }, replayNonce: 0 };
    const packet = { childChart: { learningCycle: { homeworkId: "hw" } }, activeSessionPlan: { adventureBoard: { nodes: [{ id: "visual" }] } } };
    const launch = vi.fn();
    await vm.runInNewContext(`(${handler})()`, {
      plannerBoardLaunch: current, plannerBoardPacket: packet,
      plannerBoardIframeCompletionKeyRef: { current: null },
      hasCanonicalLearningCycle, refreshPlannerBoardPacket: async () => packet,
      resolvePlannerBoardLaunchNode: (_packet: unknown, node: unknown) => node,
      launchPlannerBoardNode: launch,
    });
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ id: "visual" }), 1);
  });

  it("shows saved completion even when the subsequent map refresh fails", async () => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const block = source.slice(source.indexOf("const completePlannerBoardActivity ="), source.indexOf("const handlePlannerBoardPostActivityAction ="));
    const handler = block.slice(block.indexOf("void write().then(") + "void write().then(".length, block.indexOf(").catch("));
    const showOverlay = vi.fn();
    await vm.runInNewContext(`(${handler})(completion)`, {
      homeworkSessionFinishedRef: { current: false },
      completion: { nodeState: "completed", outcome: { completed: true } },
      launch: { node: { id: "visual" } }, plannerBoardPacket: { childChart: { learningCycle: {} } }, hasCanonicalLearningCycle, plannerBoardIframeCompletionKeyRef: { current: "visual:0" }, key: "visual:0", completionKeyAfterSave,
      refreshPlannerBoardPacket: async () => { throw new Error("temporary_refresh_failure"); },
      setLocallyCompletedPlannerNodeIds: vi.fn(), setProfileCompanionCurrency: vi.fn(),
      stopOpensRewardScreen, closePlannerBoardLaunch: vi.fn(), payload: { completed: true }, showPlannerBoardEngagementOverlay: showOverlay, console,
    });
    expect(showOverlay).toHaveBeenCalledOnce();
  });

  // 2026-12-01 (Reina): her board's last stop was a dopamine break. 661aef85 skipped the reward screen after a break,
  // and only that screen handed the map the server's call ticket, so no Call button showed while board 10 built and
  // she left without the FaceTime she earned. Why the human caught it: she was upset. Why the logs did not: the
  // ticket was saved (earnedAt, never openedAt) and nothing logs a ticket that no button offers. Why the lab missed
  // it: the break test checked only that the reward screen stayed shut, not what the screen used to carry.
  it("gives the map her call ticket when a break ends the board, though no reward screen opens", async () => {
    const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const block = source.slice(source.indexOf("const completePlannerBoardActivity ="), source.indexOf("const handlePlannerBoardPostActivityAction ="));
    const handler = block.slice(block.indexOf("void write().then(") + "void write().then(".length, block.indexOf(").catch("));
    const ticket = { homeworkId: "hw-math", earnedAt: "2026-12-01T01:12:12.617Z" };
    const setTicket = vi.fn();
    const showOverlay = vi.fn();
    await vm.runInNewContext(`(${handler})(completion)`, {
      homeworkSessionFinishedRef: { current: false },
      completion: { nodeState: "completed", outcome: { completed: true }, videoCallTicket: ticket },
      launch: { node: { id: "break" } }, plannerBoardPacket: { childChart: { learningCycle: {} } }, hasCanonicalLearningCycle, plannerBoardIframeCompletionKeyRef: { current: "break:0" }, key: "break:0", completionKeyAfterSave,
      refreshPlannerBoardPacket: async () => undefined,
      setLocallyCompletedPlannerNodeIds: vi.fn(), setProfileCompanionCurrency: vi.fn(), setLastServerCallTicket: setTicket,
      stopOpensRewardScreen, closePlannerBoardLaunch: vi.fn(), payload: { completed: true, rewardBreak: { kind: "arcade" } }, showPlannerBoardEngagementOverlay: showOverlay, console,
    });
    expect(showOverlay).not.toHaveBeenCalled();
    expect(setTicket).toHaveBeenCalledWith(ticket);
  });

  it("uses one host launch identity for retries and a different one for genuine replay", async () => {
    const fetchMock=vi.fn(async()=>new Response(JSON.stringify({lifecycle:"baseline_active",revision:3}),{status:200}));
    vi.stubGlobal("fetch",fetchMock);
    const input={childId:"lab",homeworkId:"graph",nodeId:"logbook",completionId:"host-launch-1",launchedAt:Date.now(),result:{completed:true,sessionId:"untrusted-renderer-id"}};
    await postCanonicalNodeCompletion(input);
    await postCanonicalNodeCompletion(input);
    await postCanonicalNodeCompletion({...input,completionId:"host-launch-2"});
    expect(fetchMock.mock.calls.map(call=>JSON.parse((call as unknown as [string,{body:string}])[1].body).result.sessionId)).toEqual(["host-launch-1","host-launch-1","host-launch-2"]);
  });

  it.each([0.4, null, undefined])("uses only server-verified accuracy %s in the completion display", async (academicAccuracy) => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({lifecycle: "baseline_active",revision: 3,nodeState: "completed",academicAccuracy}), {status: 200})));
    const completion=await postCanonicalNodeCompletion({childId: "lab",homeworkId: "graph",nodeId: "logbook",completionId:"launch-1",launchedAt:Date.now()-1000,result: {completed: true,accuracy: 0.83,timeSpent_ms: 1000}});
    expect(completion).toHaveProperty("outcome", {completed: true,accuracy: academicAccuracy ?? undefined,timeSpent_ms: expect.any(Number)});
  });

  it("posts Discovery facts and completion to the assignment endpoints", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await postDiscoveryAttempt({ childId: "reina", homeworkId: "hw-1", attempt: { attemptId: "a1" } });
    await postDiscoveryComplete({ childId: "reina", homeworkId: "hw-1", nodeId: "probe-groups" });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/learning/reina/assignments/hw-1/discovery/attempt",
      "/api/learning/reina/assignments/hw-1/discovery/complete",
    ]);
    expect(JSON.parse((fetchMock.mock.calls[1]?.[1] as RequestInit).body as string)).toEqual({ nodeId: "probe-groups" });
  });

  it("posts the actual node identity and completion payload before showing post-activity UI", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ lifecycle: "baseline_active", revision: 3 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers({ now: new Date("2026-11-10T19:00:01.200Z") });

    await postCanonicalNodeCompletion({
      childId: "reina",
      homeworkId: "hw-math",
      nodeId: "fact-blaster",
      completionId: "launch-1",
      launchedAt: Date.parse("2026-11-10T19:00:00Z"),
      result: { completed: true, accuracy: 1, timeSpent_ms: 1200 },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/learning-cycle/node-complete",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          childId: "reina",
          homeworkId: "hw-math",
          nodeId: "fact-blaster",
          result: { completed: true, accuracy: 1, timeSpent_ms: 1200, sessionId: "launch-1" },
        }),
      }),
    );
    vi.useRealTimers();
  });
});


it("joins separately reported instrument friction to its canonical attempt", () => {
  const coordinator = new DiscoveryAcademicCompletionCoordinator();
  coordinator.recordInstrumentSignals("graph", ["reading_friction"]);
  expect(coordinator.prepareAttempt({ itemId: "graph", instrumentSignals: [] })).toMatchObject({ instrumentSignals: ["reading_friction"] });
  expect(coordinator.prepareAttempt({ itemId: "other", instrumentSignals: [] })).toMatchObject({ instrumentSignals: [] });
});


it("keeps an explicit Skip unscored while satisfying the attempt transport contract", () => {
  const coordinator=new DiscoveryAcademicCompletionCoordinator();
  expect(coordinator.prepareAttempt({itemId:"one",attemptedValue:null,instrumentSignals:["response_not_captured"]})).toMatchObject({attemptedValue:"",instrumentSignals:["response_not_captured"]});
  expect(coordinator.prepareAttempt({itemId:"one",attemptedValue:null,instrumentSignals:[]})).toMatchObject({attemptedValue:null});
});

// BUGS.md E9 (Oct, Monster Chase): she lost (the stop stayed active), pressed the game's own Play Again and won, but the
// win was never sent, so the board did not move until the stop was reopened from the map. The kiosk kept one completion
// per launch, so the winning run on the same launch was dropped silently. Human caught it: the board did not progress.
// Logs showed the lost run's save and nothing for the win (the drop had no log). The lab only replayed through Sunny's
// own Play again, which starts a new launch. A run that did not finish the stop leaves the launch open for her next run.
it.each([["active", null], ["completed", "monster-chase:0"]] as const)("lets the game's own Play Again send a win after a run that left the stop %s", async (nodeState, keyAfter) => {
  const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
  const block = source.slice(source.indexOf("const completePlannerBoardActivity ="), source.indexOf("const handlePlannerBoardPostActivityAction ="));
  const handler = block.slice(block.indexOf("void write().then(") + "void write().then(".length, block.indexOf(").catch("));
  const guard = { current: "monster-chase:0" as string | null };
  await vm.runInNewContext(`(${handler})(completion)`, {
    homeworkSessionFinishedRef: { current: false },
    completion: { nodeState, outcome: { completed: nodeState === "completed", ended: false, won: false } },
    launch: { node: { id: "monster-chase" } }, plannerBoardPacket: { childChart: { learningCycle: {} } }, hasCanonicalLearningCycle,
    refreshPlannerBoardPacket: async () => {}, setLocallyCompletedPlannerNodeIds: vi.fn(),
    setProfileCompanionCurrency: vi.fn(), stopOpensRewardScreen, closePlannerBoardLaunch: vi.fn(), payload: { completed: true }, showPlannerBoardEngagementOverlay: vi.fn(), console,
    plannerBoardIframeCompletionKeyRef: guard, key: "monster-chase:0", completionKeyAfterSave,
  });
  // Open: her winning run on the same launch is sent. Closed: a finished stop still takes one completion per launch.
  expect(guard.current).toBe(keyAfter);
  expect(completionKeyAfterSave("other-stop:0", "monster-chase:0", false)).toBe("other-stop:0");
});
