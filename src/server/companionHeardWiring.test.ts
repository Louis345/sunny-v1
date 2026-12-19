// 12/18 duplex review: after a barge-in her memory said the child heard every word sent to the voice. It now keeps
// only what playback time says was heard: nothing if audio never started, the full text if there is no voice at all.
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

vi.mock("../agents/elli/run", () => ({ runAgent: vi.fn().mockResolvedValue(""), buildAgentTools: vi.fn(() => ({})) }));
import { SessionManager } from "./session-manager";
import { notePlaybackStarted } from "./companionDuplex";

const REPLY = "Okay so first we look at the ones place, then we carry the ten over to the tens place and add.";

function speaking(bridge: unknown) {
  const ws = { readyState: WebSocket.OPEN, OPEN: WebSocket.OPEN, send: vi.fn(), close: vi.fn(), on: vi.fn(), removeAllListeners: vi.fn() } as unknown as WebSocket;
  const sm = new SessionManager(ws, "Ila") as any;
  sm.ttsBridge = bridge;
  sm.inFlightReply = "how do I carry";
  vi.spyOn(sm.turnSM, "getState").mockReturnValue("SPEAKING");
  vi.spyOn(sm.turnSM, "spokenText").mockReturnValue(REPLY);
  return sm;
}
const assistantLine = (sm: any) => sm.conversationHistory.find((m: { role: string }) => m.role === "assistant")?.content ?? "";

describe("barge-in keeps what the child heard", () => {
  afterEach(() => vi.useRealTimers());
  const bridge = (ms: number) => ({ deliveredAudio: () => ({ requestId: "companion:s:1", ms }), getSpeechRate: () => 1, stop: vi.fn(), cancel: vi.fn() });

  it("one second of playback keeps the first few words, not the whole reply", () => {
    const sm = speaking(bridge(8000));
    notePlaybackStarted(sm, "companion:s:1", Date.now() - 1000);
    sm.bargeIn("child_speech");
    const heard = String(assistantLine(sm));
    expect(heard.split(" ").length).toBeLessThanOrEqual(4);
    expect(REPLY.startsWith(heard)).toBe(true);
  });

  it("audio never started: no assistant line at all", () => {
    const sm = speaking(bridge(8000));
    sm.bargeIn("child_speech");
    expect(assistantLine(sm)).toBe("");
  });

  it("no voice on the session: her on-screen words count as seen", () => {
    const sm = speaking(null);
    sm.bargeIn("child_speech");
    expect(assistantLine(sm)).toBe(REPLY);
  });
});
