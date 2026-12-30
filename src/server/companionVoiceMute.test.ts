import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

vi.mock("../agents/elli/run", () => ({ runAgent: vi.fn(async () => "") }));

import { runAgent } from "../agents/elli/run";
import { ServerCompanionBridge } from "./companion-bridge";
import { isCompanionSpeechMuted, setCompanionSpeechMuted } from "./companionItemHelp";
import { speculateCompanionResponse } from "./companion-response-runner";
import { SessionManager } from "./session-manager";
import { getShowroomCompanionActTools, shouldRunShowroomToolFollowup } from "./companionShowroomTalk";

/**
 * Owner, 2026-12-27: "sometimes she babbles". The mute was a button only, so a child busy with her hands had none.
 * Why the human caught it: they heard her talk on. Why the logs did not: a long reply is a normal reply. Why the lab
 * missed it: no test asked to mute out loud. Her screen owns the mute; the server only asks it to press the button.
 */
function session(more: Record<string, unknown> = {}) {
  const send = vi.fn();
  const s = new SessionManager({ readyState: WebSocket.OPEN, OPEN: WebSocket.OPEN, send } as unknown as WebSocket, "creator") as any;
  s.companionPresence = "summoned";
  s.companionInteractionMode = "conversation";
  s.runCompanionResponse = vi.fn(async () => {});
  Object.assign(s, more);
  const mutes = () => send.mock.calls.map(([raw]) => JSON.parse(String(raw))).filter((m) => m.type === "companion_mute");
  return { s, mutes };
}
const busy = (s: any, state: string) => { s.turnSM.getState = () => state; s.bargeIn = vi.fn(); };

beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(() => { vi.mocked(runAgent).mockClear(); vi.restoreAllMocks(); });

describe("the code word on a homework screen", () => {
  it("asks her screen to mute, and asks no AI", async () => {
    const { s, mutes } = session();
    await s.handleEndOfTurn("Mute.");
    expect(mutes()).toEqual([expect.objectContaining({ by: "code_word" })]);
    expect(s.runCompanionResponse).not.toHaveBeenCalled();
    expect(runAgent).not.toHaveBeenCalled();
  });

  it.each(["PROCESSING", "SPEAKING"])("cuts off what she is saying (%s)", async (state) => {
    const { s, mutes } = session();
    busy(s, state);
    await s.handleEndOfTurn("go on mute");
    expect(s.bargeIn).toHaveBeenCalledWith("child_speech");
    expect(mutes()).toHaveLength(1);
  });

  it("leaves a test word or activity line that is playing alone", async () => {
    const { s, mutes } = session({ activeGameNarrationRequestId: "word-1" });
    busy(s, "SPEAKING");
    await s.handleEndOfTurn("mute");
    expect(s.bargeIn).not.toHaveBeenCalled();
    expect(mutes()).toHaveLength(1);
  });

  it("starts no early paid reply on the word", () => {
    const { s } = session();
    expect(speculateCompanionResponse(s, "mute")).toBeNull();
    expect(runAgent).not.toHaveBeenCalled();
  });

  it("an early guess waits for the end of her sentence", () => {
    const { s, mutes } = session({ companionPresence: "collapsed" });
    s.handleFluxEndOfTurn("Elli mute", "eager");
    expect(mutes()).toHaveLength(0);
    s.handleFluxEndOfTurn("Elli mute", "final");
    expect(mutes()).toHaveLength(1);
  });

  it("a longer sentence still goes to her companion", async () => {
    const { s, mutes } = session();
    await s.handleEndOfTurn("what does mute mean");
    expect(mutes()).toHaveLength(0);
    expect(s.runCompanionResponse).toHaveBeenCalledOnce();
  });

  it("asleep, only her name with it counts, and it does not wake her", async () => {
    const { s, mutes } = session({ companionPresence: "collapsed" });
    await s.handleEndOfTurn("mute");
    expect(mutes()).toHaveLength(0);
    await s.handleEndOfTurn("Elli, mute");
    expect(mutes()).toHaveLength(1);
    expect(s.companionPresence).toBe("collapsed");
  });
});

describe("a word she says as her answer is never a command", () => {
  it.each([
    ["a game listening for speech", { currentBoardSnapshot: { nodeId: "n1", speechCaptureArmed: true } }],
    ["reading aloud", { currentActivityState: { game: "karaoke", phase: "reading" }, currentCanvasState: { mode: "karaoke" } }],
    ["Word Radar", { currentActivityState: { game: "word-radar", phase: "response" }, currentCanvasState: { mode: "word-radar" } }],
    ["pronunciation", { currentActivityState: { game: "pronunciation", phase: "speaking" }, currentCanvasState: { mode: "pronunciation" } }],
    ["the word on her screen is mute", { currentBoardSnapshot: { nodeId: "n1", spellingTarget: "Mute" } }],
    ["the spelling word is mute", { activeWord: "mute" }],
    ["a worksheet question", { worksheetPlayerState: { activeProblemId: "1" } }],
  ])("%s", async (_name, state) => {
    const { s, mutes } = session(state);
    await s.handleEndOfTurn("mute");
    expect(mutes()).toHaveLength(0);
  });

  it("said to her by name in a speaking game, it is meant for her", async () => {
    const { s, mutes } = session({ currentBoardSnapshot: { nodeId: "n1", speechCaptureArmed: true } });
    await s.handleEndOfTurn("Elli, mute");
    expect(mutes()).toHaveLength(1);
  });
});

describe("tutor mode", () => {
  it("does nothing while she works on her own, where her companion is already silent", async () => {
    const { s, mutes } = session({ bonusCheckOpen: true, tutorVisit: true });
    await s.handleEndOfTurn("Elli, mute");
    expect(mutes()).toHaveLength(0);
  });

  it("on the road it stops an answer she is giving; room talk with nobody speaking changes nothing", async () => {
    const { s, mutes } = session({ tutorVisit: true });
    await s.handleEndOfTurn("mute");
    expect(mutes()).toHaveLength(0);
    busy(s, "SPEAKING");
    await s.handleEndOfTurn("mute now");
    expect(mutes()).toHaveLength(1);
  });
});

describe("her companion mutes herself", () => {
  it("through companionAct, on the same path, and is told what it means", async () => {
    const sent: Array<[string, Record<string, unknown>]> = [];
    const bridge = new ServerCompanionBridge();
    bridge.attach("demo-child", (type, data) => { sent.push([type, data]); }, true);
    const result = await bridge.companionAct({ type: "mute", payload: {} });
    expect(sent).toEqual([["companion_mute", { by: "companion" }]]);
    expect(result).toMatchObject({ ok: true, type: "mute" });
  });

  it("says so when there is no screen to mute", async () => {
    expect(await new ServerCompanionBridge().companionAct({ type: "mute", payload: {} })).toMatchObject({ ok: false });
  });

  it("is offered on a call and not in the showroom, and buys no second reply nobody would hear", () => {
    const types = (mode?: string) => (getShowroomCompanionActTools(mode)[0].input_schema.properties.type as { enum: string[] }).enum;
    expect(types("video_call")).toContain("mute");
    expect(types("showroom")).not.toContain("mute");
    const input = { isActivityReaction: false, rawText: "", companionActToolUseCount: 1, activityToolUseCount: 0 };
    expect(shouldRunShowroomToolFollowup(input)).toBe(true);
    expect(shouldRunShowroomToolFollowup({ ...input, lookUpToolUseCount: 1, mutedHerself: true })).toBe(false);
  });
});

it("the server never holds a mute her screen has not confirmed", async () => {
  setCompanionSpeechMuted("creator", false, "test");
  const { s } = session();
  await s.handleEndOfTurn("mute");
  expect(isCompanionSpeechMuted(s.chartChildId)).toBe(false);
});
