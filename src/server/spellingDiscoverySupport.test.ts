import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SessionManager } from "./session-manager";
import { getChildChart } from "../profiles/childChart";
vi.mock("../profiles/childChart", () => ({ getChildChart: vi.fn() }));
afterEach(() => vi.clearAllMocks());
// I2: companion help turns for lab-child appended ledgers and a relationship
// file under the real src/context/lab-child. Set directly (not vi.stubEnv) so
// the per-test vi.unstubAllEnvs() calls below keep this root in place.
const previousContextRoot = process.env.SUNNY_CONTEXT_ROOT;
let contextRoot = "";
beforeAll(() => {
  contextRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-discovery-support-"));
  process.env.SUNNY_CONTEXT_ROOT = contextRoot;
});
afterAll(() => {
  if (previousContextRoot === undefined) delete process.env.SUNNY_CONTEXT_ROOT;
  else process.env.SUNNY_CONTEXT_ROOT = previousContextRoot;
  fs.rmSync(contextRoot, { recursive: true, force: true });
});

it("keeps bound practice context usable when saved chart facts cannot be read", () => {
 const s=session();const cycle=vi.mocked(getChildChart).mock.results[0].value.learningCycle;
 cycle.nodes[0].role='baseline';cycle.nodes[0].evidenceContract.spellingItems.i1.lineage={measurementRole:'practice'};
 s.updateCurrentBoardSnapshot({game:'word-radar',nodeId:'opening',itemId:'i1',practiceCapture:true,phase:'response',answerVisibility:'hidden'});
 const warning=vi.spyOn(console,'warn').mockImplementation(()=>{});
 vi.mocked(getChildChart).mockImplementationOnce(()=>{throw Error('chart unavailable');});
 try {
  const context=s.buildCurrentBoardContextForTurn('Help me sound it out');
  expect(context).toContain('Authoritative spelling target (internal): night');
  expect(context).not.toContain('Recorded activity status:');
  expect(context).toContain('"recordedHistoryAvailable":false');
  expect(warning).toHaveBeenCalledWith(' 🎮 [companion] [recorded-status] [unavailable]',expect.any(String));
 } finally { warning.mockRestore(); }
});

it("uses one chart snapshot for saved status and recent response facts", () => {
 const s=session();s.updateCurrentBoardSnapshot({game:'word-radar',nodeId:'opening',itemId:'i1',assessmentMode:true,phase:'response',answerVisibility:'hidden'});
 vi.mocked(getChildChart).mockClear();
 s.buildCurrentBoardContextForTurn('Did I finish?');
 expect(getChildChart).toHaveBeenCalledTimes(1);
});

it("gives Elli recorded progress when a native activity reports complete but the node remains unfinished", () => {
 const s=session();
 const cycle=vi.mocked(getChildChart).mock.results[0].value.learningCycle;
 cycle.nodes[0].state='ready';
 s.updateCurrentBoardSnapshot({nodeId:'opening',phase:'complete',boardState:'activity',completed:true});
 expect(s.buildCurrentBoardContextForTurn('Did I finish?')).toContain('Recorded activity status: ready');
 expect(s.buildCurrentBoardContextForTurn('Did I finish?')).toContain('ready means prepared, not completed');
 expect(s.buildCurrentBoardContextForTurn('Did I finish?')).toContain('Activity phase describes the screen; recorded activity status describes saved progress.');
 s.updateCurrentBoardSnapshot({nodeId:'opening',phase:'closed',boardState:'map'});
 expect(s.buildCurrentBoardContextForTurn('Why is it locked?')).toContain('Recorded activity status: ready');
 cycle.nodes[0].state='completed';
 // A save can settle after the last screen update; the next turn must see it.
 expect(s.buildCurrentBoardContextForTurn('Did I finish?')).toContain('Recorded activity status: completed');
 s.updateCurrentBoardSnapshot({nodeId:'unknown',phase:'closed',boardState:'map'});
 expect(s.buildCurrentBoardContextForTurn('Did I finish?')).not.toContain('Recorded activity status:');
 s.updateCurrentBoardSnapshot({phase:'closed',boardState:'map'});
 expect(s.buildCurrentBoardContextForTurn('Did I finish?')).not.toContain('Recorded activity status:');
});
function session() {
  vi.mocked(getChildChart).mockReturnValue({ learningCycle: { homeworkId: "hw-words", domain: "spelling", nodes: [{ nodeId: "opening", state: "ready", role: "evaluation", artifactBinding: { contractFingerprint: "frozen" }, evidenceContract: { spellingItems: { i1: { id: "i1", word: "night" }, i2: { id: "i2", word: "light" } } } }] } } as never);
  const s = Object.assign(Object.create(SessionManager.prototype), {
    companion:{name:"Elli"}, chartChildId: "lab-child", childName: "Lab", sessionTtsLabel: "Lab", sessionId: "s1", companionPresence: "collapsed", send: vi.fn(),
    debugRecorder: { recordEvent: vi.fn(), recordGameTrace: vi.fn() },
    ttsBridge: { beginPlayback:vi.fn(), connect: vi.fn(async () => {}), sendText: vi.fn(), finish: vi.fn(async () => {}), hadAudioThisTurn: vi.fn(() => true) },
    turnSM: { onPlaybackComplete: vi.fn(), consumePendingTranscript: vi.fn() },
    flushPendingRoundComplete: vi.fn(),
  }) as SessionManager;
  s.updateCurrentBoardSnapshot({phase:"launched",nodeId:"opening"});
  return s;
}
function confirmCurrentPlayback(s: SessionManager): void {
  const pending = (s as unknown as {
    pendingGameNarrationPlayback: { requestId: string; assessmentItemId: string };
  }).pendingGameNarrationPlayback;
  s.playbackDone({
    audible: true,
    requestId: pending.requestId,
    itemId: pending.assessmentItemId,
  });
}
describe("live spelling assistance and audio provenance", () => {
  // Lab invariant (Ila, 2026-11-30): the check word was "collect"; Elli was not given it, guessed "challenge" from
  // Ila's typing, coached the wrong word for about 100 s and told Ila her correct "c-o-l-l" was wrong.
  // A human caught it by reading the transcript beside the game trace. The logs flagged only the letters she said,
  // not that the word was wrong. The lab missed it because this test required the word to be hidden from her.
  // The record stays honest in code: a reply that gives the spelling marks the word assisted (test below).
  it("gives Elli the word on a hidden check, so she never has to guess what the child is spelling", () => {
    const s=session();
    s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:"opening",itemId:"i2",phase:"response",answerVisibility:"hidden"});
    const context=s.buildCurrentBoardContextForTurn("What word?");
    expect(context).toContain("light");
    expect(context).not.toContain("[private stimulus]");
    expect(context).not.toContain("not supplied in this context");
    expect(context).not.toContain("spokenStimulus");
    expect(context).toContain("spellingHelp replay");
    expect(context).toContain('"answerVisibility":"hidden"');
    expect(context).toContain("saying letters aloud is not a submitted answer");
  });
  it("retires a pending reply on item advance, but rejects stale launch context", () => {
    const s=session() as any;
    s.spellingLaunch.launchToken="current";
    s.turnSM.clearPendingTranscript=vi.fn();
    s.bargeIn=vi.fn();
    s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:"opening",itemId:"i1",phase:"response",answerVisibility:"hidden",launchToken:"current"});
    s.currentAbort=new AbortController();
    s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:"opening",itemId:"i2",phase:"response",answerVisibility:"hidden",launchToken:"retired"});
    expect(s.bargeIn).not.toHaveBeenCalled();
    expect(s.currentBoardSnapshot.itemId).toBe("i1");
    s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:"opening",itemId:"i2",phase:"response",answerVisibility:"hidden",launchToken:"current"});
    expect(s.bargeIn).toHaveBeenCalledOnce();
    expect(s.turnSM.clearPendingTranscript).toHaveBeenCalledWith("activity_item_changed");
    expect(s.currentBoardSnapshot.itemId).toBe("i2");
  });

  it("retains exposure and support when delayed writes arrive after the next item", async () => {
    const s = session();
    s.setCompanionPresence("summoned");
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    s.recordCompanionHelpTurn("help", "It starts with n.");
    await s.speakGameNarration("night.", { assessmentMode: true, itemId: "i1" });
    confirmCurrentPlayback(s);
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "feedback", answerVisibility: "visible" });
    s.setCompanionPresence("collapsed");
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i2", phase: "response", answerVisibility: "hidden" });
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")).toMatchObject({ support: { status: "assisted" }, instrumentSignals: ["answer_exposure"] });
  });
  it("requires the frozen active item and successful stimulus delivery", async () => {
    const s = session();
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")).toBeUndefined();
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.instrumentSignals).toContain("audio_unavailable");
    await s.speakGameNarration("night.", { assessmentMode: true, itemId: "i1" });
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.instrumentSignals).toContain("audio_unavailable");
    confirmCurrentPlayback(s);
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")).toMatchObject({ support: { status: "unassisted" }, instrumentSignals: [], artifactHash: "frozen" });
    expect(s.getDiscoveryAttemptContext("other-homework", "i1")).toBeUndefined();
  });
  it("counts a word heard earlier in the same session when the check is reopened before answering", async () => {
    // Human-caught (Nov 3, Ila): she heard "raincoat", closed the check, reopened it within
    // seconds and typed it correctly without tapping Hear again; the answer became can't-tell.
    // Every lab check was answered in the launch where its word played.
    const s = session() as any;
    s.spellingLaunch.launchToken = "first";
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden", launchToken: "first" });
    await s.speakGameNarration("night.", { assessmentMode: true, itemId: "i1", launchToken: "first" });
    confirmCurrentPlayback(s);
    s.updateCurrentBoardSnapshot({ phase: "closed", boardState: "map", launchToken: "first" });
    s.updateCurrentBoardSnapshot({ phase: "launched", nodeId: "opening" });
    s.spellingLaunch.launchToken = "second";
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden", launchToken: "second" });
    expect(s.getDiscoveryAttemptContext("hw-words", "i1", "second")).toMatchObject({ support: { status: "unassisted" } });
    expect(s.getDiscoveryAttemptContext("hw-words", "i1", "second")?.instrumentSignals).not.toContain("audio_unavailable");
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i2", phase: "response", answerVisibility: "hidden", launchToken: "second" });
    expect(s.getDiscoveryAttemptContext("hw-words", "i2", "second")?.instrumentSignals).toContain("audio_unavailable");
  });
  it("keeps Elli's spelling help assisted even after she collapses", async () => {
    const s = session();
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    await s.speakGameNarration("night.", { assessmentMode: true, itemId: "i1" });
    s.setCompanionPresence("summoned"); s.recordCompanionHelpTurn("help", "N, i, g..."); s.setCompanionPresence("collapsed");
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.support.status).toBe("assisted");
  });
  it("records help Elli gives on a later item while she stays summoned", () => {
    // Oct 19 human catch: Elli chunked "dissatisfied" during the hidden check
    // while still summoned from an earlier word, and the item saved as
    // unassisted. Support was only recorded on the collapsed-to-summoned
    // transition; logs kept the reply, and the lab never helped on a second
    // item without re-summoning.
    const s = session();
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    s.setCompanionPresence("summoned");
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i2", phase: "response", answerVisibility: "hidden" });
    expect(s.getDiscoveryAttemptContext("hw-words", "i2")?.support.status).toBe("unassisted");
    s.recordCompanionHelpTurn("help me with this one", "Li... ght.");
    expect(s.getDiscoveryAttemptContext("hw-words", "i2")?.support.status).toBe("assisted");
    // Nov 2 owner rule: summoning Elli on i1 without spelling help is not help.
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.support.status).toBe("unassisted");
  });
  it("does not carry one item's help into the next item while the companion remains open", async () => {
    // Human catch: one summoned companion state made every later spelling word
    // look assisted. The logs recorded the bad classification but the lab never
    // advanced to a second item without collapsing the companion first.
    const s = session();
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    s.setCompanionPresence("summoned");
    s.recordCompanionHelpTurn("help", "N, i, g...");
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.support.status).toBe("assisted");

    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i2", phase: "response", answerVisibility: "hidden" });

    expect(s.getDiscoveryAttemptContext("hw-words", "i2")?.support).toEqual({
      status: "unassisted",
      scaffolds: [],
    });
  });
  it("records spelling help Elli gives in a game-invited turn on a check word", () => {
    // Measurement audit 2026-11-13 (c), AI-caught: a game's help button asks Elli for help as a system turn
    // (requestInstructionReadAloud), and only child-spoken turns were checked for spelling help, so her
    // letters on a check word were never recorded and the next answer saved as on her own.
    const s = session() as any;
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    s.recordCompanionReplySupport("Let's try it together: n, i, g...");
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.support).toEqual({ status: "assisted", scaffolds: ["support:s1:i1"] });
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i2", phase: "response", answerVisibility: "hidden" });
    s.recordCompanionReplySupport("You can do this one, take your time.");
    expect(s.getDiscoveryAttemptContext("hw-words", "i2")?.support.status).toBe("unassisted");
  });
  it("counts a check word as assisted only when Elli's reply gives its spelling", () => {
    // Owner rule, Nov 2: talking to Elli during a check is never help by
    // itself. The children said Elli did not respond; making her reachable
    // must not turn every chat into an "assisted" word. Until now any summon
    // or any reply during the response phase marked the word assisted.
    const s = session();
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    s.setCompanionPresence("summoned", "voice");
    s.recordCompanionHelpTurn("can you say it again?", "Sure! Listen: night.");
    s.recordCompanionHelpTurn("is this hard", "You're doing great. Give it your best try first!");
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.support.status).toBe("unassisted");
    s.recordCompanionHelpTurn("help me", "It starts n, i, g...");
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.support.status).toBe("assisted");

    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i2", phase: "response", answerVisibility: "hidden" });
    s.recordCompanionHelpTurn("help", "Li... ght.");
    expect(s.getDiscoveryAttemptContext("hw-words", "i2")?.support.status).toBe("assisted");
  });
  // Lab invariant (AI-caught 2026-12-02, before a child met it): Elli is now given the check word, so a named letter
  // is a real hint. Only "with n" / "letter n" and spelled runs were counted; "a C", "two L's" and "X and C" were
  // saved as her own work. No log flagged it because the reply was never compared with the word letter by letter.
  it.each([
    ["collect", "It starts with a C.", "assisted"],
    ["collect", "There are two L's in the middle.", "assisted"],
    ["except", "The X and C hold hands.", "assisted"],
    ["apple", "There's an A at the start.", "assisted"],
    ["collect", "The word is collect. Want to hear it again?", "unassisted"],
    ["salt", "Don't worry, it's a tricky one. I'll play it again.", "unassisted"],
  ])("on %s, the reply %j leaves the word %s", (word, reply, status) => {
    const s = session();
    vi.mocked(getChildChart).mock.results[0].value.learningCycle.nodes[0].evidenceContract.spellingItems.i1.word = word;
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    s.setCompanionPresence("summoned", "voice");
    s.recordCompanionHelpTurn("help me", reply);
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.support.status).toBe(status);
  });
  it("does not book help from the map onto the next activity's first word", () => {
    // Nov 1 human catch: the Planner said one check word "got help" on two
    // checks in a row. Opening a path choice summons Elli on the map, with no
    // word active; that set the pending-support flag, and the chosen check's
    // first word was presented as companionHelp:true before she saw it. The
    // chart kept the flag but no log line named its source, and the lab never
    // summoned Elli between two launches.
    const s = session();
    s.updateCurrentBoardSnapshot({ phase: "closed", boardState: "map" });
    s.setCompanionPresence("summoned", "client");
    s.setCompanionPresence("collapsed", "client");
    s.updateCurrentBoardSnapshot({ phase: "launched", nodeId: "opening" });
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.support).toEqual({ status: "unassisted", scaffolds: [] });
  });
  it("does not misreport a failed or mismatched audio stimulus as delivered", async () => {
    const s = session();
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    await expect(s.speakGameNarration("light.", { assessmentMode: true, itemId: "i1" })).rejects.toThrow("spelling_stimulus_mismatch");
    (s as unknown as { ttsBridge: { finish: () => Promise<void> } }).ttsBridge.finish = async () => { throw new Error("audio failed"); };
    await expect(s.speakGameNarration("night.", { assessmentMode: true, itemId: "i1" })).rejects.toThrow("audio failed");
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.instrumentSignals).toContain("audio_unavailable");
  });
  it("rejects a TTS stream that finishes without sending playable audio", async () => {
    const s = session();
    s.updateCurrentBoardSnapshot({ assessmentMode: true, nodeId: "opening", itemId: "i1", phase: "response", answerVisibility: "hidden" });
    (s as unknown as { ttsBridge: { hadAudioThisTurn: () => boolean } }).ttsBridge.hadAudioThisTurn = () => false;

    await expect(s.speakGameNarration("night.", { assessmentMode: true, itemId: "i1" }))
      .rejects.toThrow("spelling_stimulus_audio_unavailable");
    expect(s.getDiscoveryAttemptContext("hw-words", "i1")?.instrumentSignals).toContain("audio_unavailable");
  });
});

describe("live math Discovery assistance provenance", () => {
  it("binds Elli help to the frozen math item even when the browser reports no help", () => {
    vi.mocked(getChildChart).mockReturnValue({
      learningCycle: {
        homeworkId: "hw-math",
        domain: "math",
        nodes: [{
          nodeId: "probe-arrays",
          role: "evaluation",
          artifactBinding: { contractFingerprint: "math-frozen" },
          evidenceContract: {},
        }],
      },
    } as never);
    const s = Object.assign(Object.create(SessionManager.prototype), {
      chartChildId: "lab-child",
      sessionId: "s-math",
      companionPresence: "collapsed",
      send: vi.fn(),
    }) as SessionManager;

    s.updateCurrentBoardSnapshot({
      nodeId: "probe-arrays",
      phase: "question",
      currentChallenge: { id: "math-item-1", prompt: "Choose the matching array." },
      answerVisibility: "hidden",
    });
    s.setCompanionPresence("summoned");

    expect(s.getDiscoveryAttemptContext("hw-math", "math-item-1")).toMatchObject({
      artifactHash: "math-frozen",
      support: {
        status: "assisted",
        scaffolds: ["support:s-math:math-item-1"],
      },
    });
  });
});

it('keeps the frozen node identity with each spelling response context',()=>{
 const s=session();
 s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:'opening',itemId:'i1',phase:'response',answerVisibility:'hidden'});
 expect(s.getDiscoveryAttemptContext('hw-words','i1')).toMatchObject({nodeId:'opening',sessionId:'s1'});
});

it('cannot verify an item snapshot without a matching server-recorded launch',()=>{
 const s=session();
 s.updateCurrentBoardSnapshot({phase:'launched',nodeId:'not-in-cycle'});
 s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:'opening',itemId:'i1',phase:'response',answerVisibility:'hidden'});
 const context=s.getDiscoveryAttemptContext('hw-words','i1');
 expect(context?.support.status).toBe('unknown');
 expect(context?.instrumentSignals).toContain('launch_unverified');
});
it('records a valid launch before accepting that nodes item context',()=>{
 const s=session();
 s.updateCurrentBoardSnapshot({phase:'launched',nodeId:'opening'});
 s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:'opening',itemId:'i1',phase:'response',answerVisibility:'hidden'});
 expect(s.getDiscoveryAttemptContext('hw-words','i1')).toMatchObject({nodeId:'opening',launchId:expect.any(String)});
});

it('commits the original presentation before any answer and counts acknowledged audio replays',async()=>{
 const fs=await import('node:fs');const os=await import('node:os');const path=await import('node:path');
 const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {exportEvents}=await import('../chart/exportEvents');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'live-chart-'));vi.stubEnv('SUNNY_CHART_DIR',root);vi.stubEnv('SUNNY_MODE','real');
 const db=openChart('lab-child',{chartDir:root});
 try{
 recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
 const s=session();s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:'opening',itemId:'i1',phase:'response',answerVisibility:'hidden'});
 expect(exportEvents(db).map(e=>e.type)).toEqual(['assignment.ingested','item.presented']);
 expect(s.getDiscoveryAttemptContext('hw-words','i1')).toMatchObject({chartItemId:expect.any(String),audioReplays:0});
 (s as any).ttsBridge.getAudioRatesThisTurn=()=>[0.7];
 await s.speakGameNarration('night.',{assessmentMode:true,itemId:'i1'});confirmCurrentPlayback(s);
 expect(exportEvents(db).find(e=>e.type==='stimulus.played')?.payload).toMatchObject({speechRates:[0.7],delivered:true});
 (s as any).companionBridge={};
 const replay=(s.buildAgentToolkit() as any).spellingHelp;
 expect(replay).toBeDefined();
 await replay.execute({action:"replay"});
 await vi.waitFor(()=>expect((s as any).pendingGameNarrationPlayback).toBeTruthy());
 confirmCurrentPlayback(s);
 expect(s.getDiscoveryAttemptContext('hw-words','i1')).toMatchObject({audioReplays:1});
 s.updateCurrentBoardSnapshot({nodeId:'opening',itemId:'i1',phase:'response',engagement:{id:'input-1',metric:'first_input_ms',value:400}});
 s.updateCurrentBoardSnapshot({nodeId:'opening',itemId:'i1',phase:'response',engagement:{id:'input-1',metric:'first_input_ms',value:400}});
 s.setCompanionPresence('summoned');s.setCompanionPresence('summoned');
 const signals=exportEvents(db).filter(e=>e.type==='engagement.observed');
 expect(signals.map(e=>[e.payload.metric,e.payload.value])).toEqual([['audio_replays',1],['first_input_ms',400],['help_requests',1]]);
 expect(signals.every(e=>e.payload.itemId===s.getDiscoveryAttemptContext('hw-words','i1')?.chartItemId)).toBe(true);
 expect(exportEvents(db).filter(e=>e.type==='response.observed')).toHaveLength(0);
 }finally{db.close();vi.unstubAllEnvs();fs.rmSync(root,{recursive:true,force:true});}
});

it('keeps replay and delayed responses attached to their distinct launches',async()=>{
 const s=session();
 s.updateCurrentBoardSnapshot({phase:'launched',nodeId:'opening',launchToken:'first'});
 s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:'opening',itemId:'i1',phase:'response',answerVisibility:'hidden',launchToken:'first'});
 s.setCompanionPresence('summoned');s.recordCompanionHelpTurn('help','N, i, g...');
 const first=s.getDiscoveryAttemptContext('hw-words','i1','first');
 s.updateCurrentBoardSnapshot({phase:'launched',nodeId:'opening',launchToken:'second'});
 s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:'opening',itemId:'i1',phase:'response',answerVisibility:'hidden',launchToken:'second'});
 const second=s.getDiscoveryAttemptContext('hw-words','i1','second');
 expect(second?.launchId).not.toBe(first?.launchId);
 expect(second?.support.status).toBe('unassisted');
 expect(s.getDiscoveryAttemptContext('hw-words','i1','first')?.support.status).toBe('assisted');
 expect(s.getDiscoveryAttemptContext('hw-words','i1')).toBeUndefined();
 expect(s.getDiscoveryAttemptContext('hw-words','i1','invented')).toBeUndefined();
 s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:'opening',itemId:'i1',phase:'feedback',answerVisibility:'visible',launchToken:'first'});
 expect(s.getDiscoveryAttemptContext('hw-words','i1','second')?.instrumentSignals).not.toContain('answer_exposure');
 await expect(s.speakGameNarration('night.',{assessmentMode:true,itemId:'i1',launchToken:'first'})).rejects.toThrow('spelling_stimulus_mismatch');
});

 it('captures a practice presentation before answering with unknown support instead of invented independence',async()=>{
 const fs=await import('node:fs');const os=await import('node:os');const path=await import('node:path');
 const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {exportEvents}=await import('../chart/exportEvents');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'practice-chart-'));vi.stubEnv('SUNNY_CHART_DIR',root);vi.stubEnv('SUNNY_MODE','real');const db=openChart('lab-child');
 try{
 recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
 const s=session();s.updateCurrentBoardSnapshot({practiceCapture:true,nodeId:'opening',itemId:'i1',phase:'response',answerVisibility:'visible'});
 const p=exportEvents(db).find(e=>e.type==='item.presented');
 expect(p?.payload).toMatchObject({instrument:'practice',shown:{lettersVisible:true,hint:null,companionHelp:null}});
 expect(s.getDiscoveryAttemptContext('hw-words','i1')).toMatchObject({practice:true,support:{status:'unknown'},audioReplays:null,instrumentSignals:[]});
 }finally{db.close();vi.unstubAllEnvs();fs.rmSync(root,{recursive:true,force:true});}
 });

 it.each(['visible', 'hidden', undefined])('persists native opening visibility %s before any answer arrives',async(answerVisibility)=>{
 const fs=await import('node:fs');const os=await import('node:os');const path=await import('node:path');const vm=await import('node:vm');
 const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {exportEvents}=await import('../chart/exportEvents');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'native-presentation-'));vi.stubEnv('SUNNY_CHART_DIR',root);vi.stubEnv('SUNNY_MODE','real');const db=openChart('lab-child');
 try{
 recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
 const s=session();s.updateCurrentBoardSnapshot({phase:'launched',nodeId:'opening',launchToken:'native-launch'});
 const sandbox={location:{search:'?nodeId=opening&launchToken=native-launch&spellingItemBindings='+encodeURIComponent(JSON.stringify([{itemId:'i1',word:'night'}]))},URLSearchParams,console,Date,Math,document:{title:'Letter Rush',addEventListener(){}},window:{parent:{postMessage:(message:{type:string;payload:Record<string,unknown>})=>{if(message.type==='game_state_update')s.updateCurrentBoardSnapshot(message.payload);}}}};
 vm.runInNewContext(fs.readFileSync(path.join(process.cwd(),'web/public/games/_contract.js'),'utf8'),sandbox);
 (sandbox.window as any).GameBridge.reportState('item opened',{spellingItemOpened:true,currentWord:'night',phase:'presentation',answerVisibility});
 const events=exportEvents(db);expect(events.filter(e=>e.type==='response.observed')).toHaveLength(0);
 expect(events.find(e=>e.type==='item.presented')?.payload).toMatchObject({instrument:'practice',shown:{lettersVisible:answerVisibility === 'visible' ? true : answerVisibility === 'hidden' ? false : null,hint:null,companionHelp:null},provenance:{nodeId:'opening',sourceItemId:'i1'}});
 expect(s.getDiscoveryAttemptContext('hw-words','i1','native-launch')?.chartItemId).toBeTruthy();
 expect(s.getDiscoveryAttemptContext('hw-words','i1','native-launch')?.spellingShown).toBe(answerVisibility === 'visible' ? true : answerVisibility === 'hidden' ? false : null);
 s.updateCurrentBoardSnapshot({practiceCapture:true,nodeId:'opening',itemId:'i1',launchToken:'native-launch',phase:'response',answerVisibility:'hidden'});
 expect(s.getDiscoveryAttemptContext('hw-words','i1','native-launch')?.spellingShown).toBe(answerVisibility === 'visible' ? true : answerVisibility === 'hidden' ? false : null);
 }finally{db.close();vi.unstubAllEnvs();fs.rmSync(root,{recursive:true,force:true});}
 });

it('keeps launch correlation through the production narration event adapter',async()=>{
 const {handleGameEventForSession}=await import('./game-event-handler');
 const requestGameNarration=vi.fn(async()=>true);
 handleGameEventForSession({requestGameNarration},{type:'narration_request',payload:{text:'night',word:'night',game:'word-radar',nodeId:'opening',itemId:'i1',assessmentMode:true,launchToken:'launch-one'}});
 expect(requestGameNarration).toHaveBeenCalledWith('night.',expect.objectContaining({itemId:'i1',launchToken:'launch-one'}));
});

it.each(['closed'])('releases only the matching spelling launch on host %s',phase=>{
 const s=session();s.updateCurrentBoardSnapshot({phase:'launched',nodeId:'opening',launchToken:'current'});
 s.updateCurrentBoardSnapshot({phase,nodeId:'opening',launchToken:'stale'});
 expect(s.getSpellingLaunch()?.launchToken).toBe('current');
 s.updateCurrentBoardSnapshot({phase,nodeId:'opening',launchToken:'current'});
 expect(s.getSpellingLaunch()).toBeUndefined();
});

// The projection must reach the actual conversation context, not just a helper.
it("hands the native activity's dictionary-grounded target to Elli's live turn", () => {
  const s = session();
  vi.mocked(getChildChart).mock.results[0].value.learningCycle.nodes[0].role="baseline";
  s.updateCurrentBoardSnapshot({ game: "monster-stampede", nodeId: "opening",
    currentWord: "tonight", itemIndex: 10, phase: "playing", answerVisibility: "visible" });
  const context = s.buildCurrentBoardContextForTurn("Help me with sweetheart");
  expect(context).toContain("Authoritative spelling target (internal): tonight");
  expect(context).toContain("ARPABET: T AH0 N AY1 T");
  expect(context).toContain("Syllable count: 2");
  expect(context).toContain("canonical target comes from this activity, not room conversation");
});

it("records hidden target letter disclosure in the production session trace", () => {
  const s = session();
  const trace = vi.spyOn(s, "recordGameTrace").mockImplementation(() => {});
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    s.updateCurrentBoardSnapshot({ game: "letter-rush", nodeId: "opening",
      currentWord: "tonight", answerVisibility: "unknown" });
    expect(s.recordCompanionTruthContradictions("Try n-i-g-h-t."))
      .toContain("hidden_spelling_letters_disclosed");
    expect(trace).toHaveBeenCalledWith(expect.objectContaining({
      type: "companion_truth_contradiction", code: "hidden_spelling_letters_disclosed",
      game: "letter-rush", response: "Try n-i-g-h-t.",
    }));
  } finally {
    trace.mockRestore();
    warning.mockRestore();
  }
});

it("exposes spelling-help replay and counts only browser-acknowledged replays",async()=>{
 const s=session() as any;
 s.companionBridge={};
 s.updateCurrentBoardSnapshot({game:"word-radar",assessmentMode:true,nodeId:"opening",itemId:"i1",phase:"response",answerVisibility:"hidden",currentWord:"night"});
 await s.speakGameNarration("night.",{assessmentMode:true,itemId:"i1"});confirmCurrentPlayback(s);
 const replay=s.buildAgentToolkit().spellingHelp;
 expect(replay).toBeDefined();
 const result=await replay.execute({action:"replay"});
 expect(JSON.stringify(result)).not.toContain("night");
 await vi.waitFor(()=>expect(s.ttsBridge.sendText).toHaveBeenCalledTimes(2));
 await vi.waitFor(()=>expect(s.pendingGameNarrationPlayback).toBeTruthy());
 expect(s.getDiscoveryAttemptContext("hw-words","i1").audioReplays).toBe(0);
 confirmCurrentPlayback(s);
 expect(s.getDiscoveryAttemptContext("hw-words","i1").audioReplays).toBe(1);
 expect(s.getFreshActivityStateForScreenshot()).toHaveProperty("spellingTarget","night");
});
it("does not replay a retired item or provide spelling help during visible teaching",async()=>{
 const s=session() as any;s.companionBridge={};
 s.updateCurrentBoardSnapshot({game:"word-radar",assessmentMode:true,nodeId:"opening",itemId:"i1",phase:"response",answerVisibility:"hidden",currentWord:"night"});
 const replay=s.buildAgentToolkit().spellingHelp;
 expect(replay).toBeDefined();
 s.updateCurrentBoardSnapshot({game:"word-radar",assessmentMode:true,nodeId:"opening",itemId:"i2",phase:"response",answerVisibility:"hidden",currentWord:"light"});
 expect(await replay.execute({action:"replay"})).toMatchObject({requested:false});
 expect(s.ttsBridge.sendText).not.toHaveBeenCalled();
 s.updateCurrentBoardSnapshot({game:"monster-stampede",currentWord:"tonight",answerVisibility:"visible"});
 expect(s.buildAgentToolkit().spellingHelp).toBeUndefined();
 expect(s.buildCurrentBoardContextForTurn()).toContain("ARPABET: T AH0 N AY1 T");
});

// Oct 19: "sound it out" during Planner-declared practice became another replay.
// The lab had only checked visibility permissions, never hidden practice's role.
it("lets Elli teach a canonical hidden practice item without claiming independence",()=>{
 const s=session();
 const cycle=vi.mocked(getChildChart).mock.results[0].value.learningCycle;
 cycle.nodes[0].role="baseline";
 cycle.nodes[0].evidenceContract.spellingItems.i1.lineage={measurementRole:"practice"};
 s.updateCurrentBoardSnapshot({phase:"launched",nodeId:"opening",launchToken:"practice"});
 s.updateCurrentBoardSnapshot({game:"word-radar",currentWord:"not-the-assigned-word",practiceCapture:true,nodeId:"opening",itemId:"i1",phase:"response",answerVisibility:"hidden",launchToken:"practice"});
 const context=s.buildCurrentBoardContextForTurn("Can you sound it out?");
 expect(context).toContain("ARPABET: N AY1 T");
 expect(context).toContain("Authoritative spelling target (internal): night");
 s.recordCompanionHelpTurn("Can you sound it out?","Let's listen to the sounds in night.");
 expect(s.getDiscoveryAttemptContext("hw-words","i1","practice")).toMatchObject({practice:true,support:{status:"assisted"}});
});
it.each(["evaluation","checkpoint","checkpoint-visible","evaluation-visible","unverified"])("keeps %s private even if the browser labels it practice",kind=>{
 const s=session();const cycle=vi.mocked(getChildChart).mock.results[0].value.learningCycle;
 cycle.nodes[0].role=kind.startsWith("evaluation")?"evaluation":"baseline";
 cycle.nodes[0].evidenceContract.spellingItems.i1.lineage={measurementRole:kind.startsWith("checkpoint")?"fresh_checkpoint":"practice"};
 s.updateCurrentBoardSnapshot({phase:"launched",nodeId:"opening",launchToken:"live"});
 s.updateCurrentBoardSnapshot({game:"word-radar",currentWord:"night",practiceCapture:true,nodeId:"opening",itemId:"i1",phase:"response",answerVisibility:kind.endsWith("visible")?"visible":"hidden",launchToken:kind==="unverified"?"stale":"live"});
 const context=s.buildCurrentBoardContextForTurn("Help me");
 expect(context).not.toContain("ARPABET");
 expect(context).not.toContain("spokenStimulus");
});

it("preserves legacy visible teaching when the frozen measurement role is absent",()=>{
 const s=session();vi.mocked(getChildChart).mock.results[0].value.learningCycle.nodes[0].role="baseline";s.updateCurrentBoardSnapshot({game:"word-radar",currentWord:"night",practiceCapture:true,nodeId:"opening",itemId:"i1",phase:"response",answerVisibility:"visible"});
 expect(s.buildCurrentBoardContextForTurn()).toContain("ARPABET: N AY1 T");
});
it("reports current pace each turn and retires it at the next item",async()=>{
 const s=session() as any;let speed=1;let selected:string|undefined;
 s.ttsBridge={getSpeechRate:(scope:any)=>scope?.itemId===selected?speed:1,setSpeechRate:async(value:number,scope:any)=>{speed=value;selected=scope?.itemId;return{speed};},stop:vi.fn()};
 s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:"opening",itemId:"i1",phase:"response",answerVisibility:"hidden"});
 const toolkit=s.buildAgentToolkit();await toolkit.setSpeechRate.execute({speed:0.7});
 expect(s.buildCurrentBoardContextForTurn()).toContain("Configured speech speed: 0.7");
 s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:"opening",itemId:"i2",phase:"response",answerVisibility:"hidden"});
 expect(s.ttsBridge.getSpeechRate({itemId:"i2"})).toBe(1);expect(s.buildCurrentBoardContextForTurn()).toContain("Configured speech speed: 1");
});

it.each(["flash","presentation","playing"])("records practice help before response entry during %s",phase=>{
 const s=session();const cycle=vi.mocked(getChildChart).mock.results[0].value.learningCycle;cycle.nodes[0].role="baseline";cycle.nodes[0].evidenceContract.spellingItems.i1.lineage={measurementRole:"practice"};
 s.updateCurrentBoardSnapshot({game:"word-radar",practiceCapture:true,spellingItemOpened:true,nodeId:"opening",itemId:"i1",phase,answerVisibility:"hidden"});
 s.recordCompanionHelpTurn("Help me sound it out","Let's listen to the sounds in night.");
 expect(s.getDiscoveryAttemptContext("hw-words","i1")?.support.status).toBe("assisted");
});

it("records practice stimulus pace even when narration is not an assessment replay",async()=>{
 const fs=await import('node:fs');const os=await import('node:os');const path=await import('node:path');const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const {exportEvents}=await import('../chart/exportEvents');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'practice-audio-'));vi.stubEnv('SUNNY_CHART_DIR',root);vi.stubEnv('SUNNY_MODE','real');const db=openChart('lab-child');
 try{
  recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
  const s=session() as any;s.ttsBridge.getAudioRatesThisTurn=()=>[0.75];
  s.updateCurrentBoardSnapshot({game:'word-radar',practiceCapture:true,nodeId:'opening',itemId:'i1',phase:'response',answerVisibility:'hidden'});
  await s.speakGameNarration('night.',{nodeId:'opening',itemId:'i1',assessmentMode:false});
  s.playbackDone({audible:true,requestId:s.pendingGameNarrationPlayback.requestId,itemId:'i1'});
  expect(exportEvents(db).find(e=>e.type==='stimulus.played')?.payload).toMatchObject({speechRates:[0.75],delivered:true});
  expect(exportEvents(db).filter(e=>e.type==='response.observed')).toHaveLength(0);
 }finally{db.close();vi.unstubAllEnvs();fs.rmSync(root,{recursive:true,force:true});}
});

it("releases playback and counts delivery even if its typed receipt write fails",async()=>{
 const fs=await import('node:fs');const os=await import('node:os');const path=await import('node:path');const {openChart}=await import('../chart/db');const {recordAssignment}=await import('../chart/spelling/record');const writes=await import('../chart/spelling/originalResponses');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'audio-write-failure-'));vi.stubEnv('SUNNY_CHART_DIR',root);vi.stubEnv('SUNNY_MODE','real');const db=openChart('lab-child');
 const errorLog=vi.spyOn(console,'error').mockImplementation(()=>{});let writer:{mockRestore:()=>void}|undefined;
 try{
  recordAssignment(db,{assignmentId:'hw-words',words:['night','light'],testDate:null,sourcePhotoHash:'a'.repeat(64)});
  const s=session() as any;s.updateCurrentBoardSnapshot({assessmentMode:true,nodeId:'opening',itemId:'i1',phase:'response',answerVisibility:'hidden'});
  await s.speakGameNarration('night.',{assessmentMode:true,itemId:'i1'});
  writer=vi.spyOn(writes,'recordPresentedAudio').mockImplementation(()=>{throw Error('sqlite busy');});
  expect(()=>confirmCurrentPlayback(s)).not.toThrow();
  expect(s.spellingAssessment.audioPlaybacks).toBe(1);expect(s.pendingGameNarrationPlayback).toBeNull();
  expect(errorLog.mock.calls.some(args=>String(args[0]).includes('[spelling-audio] [record] [failed]'))).toBe(true);
 }finally{writer?.mockRestore();errorLog.mockRestore();db.close();vi.unstubAllEnvs();fs.rmSync(root,{recursive:true,force:true});}
});

it('permits requested letter demonstrations in practice and records them as assistance',()=>{
 const s=session();const cycle=vi.mocked(getChildChart).mock.results[0].value.learningCycle;cycle.nodes[0].role='baseline';cycle.nodes[0].evidenceContract.spellingItems.i1.lineage={measurementRole:'practice'};
 s.updateCurrentBoardSnapshot({game:'word-radar',nodeId:'opening',itemId:'i1',practiceCapture:true,phase:'response',answerVisibility:'hidden'});
 const trace=vi.spyOn(s,'recordGameTrace').mockImplementation(()=>{});const warning=vi.spyOn(console,'warn').mockImplementation(()=>{});
 try{
  expect(s.recordCompanionTruthContradictions('Try n-i-g-h-t.')).toEqual([]);
  s.recordCompanionHelpTurn('Show me the letters','Try n-i-g-h-t.');
  expect(s.getDiscoveryAttemptContext('hw-words','i1')?.support.status).toBe('assisted');
  expect(trace).not.toHaveBeenCalled();
 }finally{trace.mockRestore();warning.mockRestore();}
});

it.each(['myself','tonight','dissatisfied','title'])('supplies natural teaching capabilities for hidden practice word %s',word=>{
 const s=session();const cycle=vi.mocked(getChildChart).mock.results[0].value.learningCycle;
 cycle.nodes[0].role='baseline';
 Object.assign(cycle.nodes[0].evidenceContract.spellingItems.i1,{word,lineage:{measurementRole:'practice'}});
 s.updateCurrentBoardSnapshot({phase:'launched',nodeId:'opening',launchToken:'live'});
 s.updateCurrentBoardSnapshot({game:'word-radar',nodeId:'opening',itemId:'i1',itemIndex:0,practiceCapture:true,phase:'response',answerVisibility:'hidden',launchToken:'live'});
 const context=s.buildCurrentBoardContextForTurn('Please sound it out slowly');
 expect(context).toContain(`Authoritative spelling target (internal): ${word}`);
 expect(context).toContain('sounds, syllables, blending, letter names and spelling demonstrations are available');
 expect(context).not.toContain('Do not model syllables');
 expect(s.buildAgentToolkit()).toHaveProperty('setSpeechRate');
 s.recordCompanionHelpTurn('Please help me spell',`Let us work through ${word} together.`);
 expect(s.getDiscoveryAttemptContext('hw-words','i1','live')?.support.status).toBe('assisted');
});

// Oct 20 human catch: periodic Word Radar updates removed the canonical item.
// The lab supplied only complete snapshots, so context and speech scope loss escaped it.
it("retains the same practice item's teaching context through periodic updates",async()=>{
 const s=session() as any;const cycle=vi.mocked(getChildChart).mock.results[0].value.learningCycle;
 cycle.nodes[0].role='baseline';cycle.nodes[0].evidenceContract.spellingItems.i1.lineage={measurementRole:'practice'};
 s.updateCurrentBoardSnapshot({phase:'launched',nodeId:'opening',launchToken:'live'});
 s.updateCurrentBoardSnapshot({game:'word-radar',nodeId:'opening',itemId:'i1',itemIndex:0,practiceCapture:true,phase:'response',answerVisibility:'hidden',launchToken:'live'});
 let selectedScope:any;
 s.ttsBridge.getSpeechRate=(scope:any)=>scope?.itemId===selectedScope?.itemId?0.75:1;
 s.ttsBridge.setSpeechRate=vi.fn(async(speed:number,scope:any)=>{selectedScope=scope;return{speed};});
 for(const typed of ['n','ni','nig']) {
  s.updateCurrentBoardSnapshot({game:'word-radar',nodeId:'opening',itemIndex:0,practiceCapture:true,answerVisibility:'hidden',launchToken:'live',typed});
  expect(s.currentBoardSnapshot).toMatchObject({itemId:'i1',phase:'response',spellingTarget:'night',spellingSupportMode:'pronunciation_model',launchToken:'live'});
  expect(s.buildCurrentBoardContextForTurn('Please sound it out')).toContain('ARPABET: N AY1 T');
 }
 const tool=s.buildAgentToolkit().setSpeechRate;
 await tool.execute({speed:0.75});
 expect(s.ttsBridge.setSpeechRate).toHaveBeenCalledWith(0.75,{itemId:'i1',launchToken:'live'});
 s.recordCompanionHelpTurn('Help me','The letters are n-i-g-h-t.');
 expect(s.getDiscoveryAttemptContext('hw-words','i1','live').support.status).toBe('assisted');
 s.updateCurrentBoardSnapshot({game:'word-radar',nodeId:'opening',itemIndex:1,practiceCapture:true,answerVisibility:'hidden',launchToken:'live'});
 expect(s.currentBoardSnapshot.itemId).toBeUndefined(); // Never carry the old word into a new item.
 s.updateCurrentBoardSnapshot({nodeId:'opening',phase:'closed',launchToken:'live'});
 expect(s.currentBoardSnapshot.spellingTarget).toBeUndefined();
});
