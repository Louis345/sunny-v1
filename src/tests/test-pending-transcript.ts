import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import WebSocket from "ws";

vi.mock("../agents/elli/run", () => ({
  runAgent: vi.fn().mockResolvedValue(""),
}));

import { runAgent } from "../agents/elli/run";
import { SessionManager } from "../server/session-manager";
import { TurnStateMachine } from "../server/session-state";
import { WsTtsBridge } from "../server/ws-tts-bridge";

function mockBrowserWs(): WebSocket {
  return {
    readyState: WebSocket.OPEN,
    OPEN: WebSocket.OPEN,
    send: vi.fn(),
  } as unknown as WebSocket;
}

function peekPending(sm: TurnStateMachine): string | null {
  return (sm as unknown as { pendingTranscript: string | null })
    .pendingTranscript;
}

describe("TurnStateMachine queue", () => {
  it("setPendingTranscript stores value", () => {
    const sm = new TurnStateMachine(() => {}, () => {});
    sm.setPendingTranscript("hello");
    expect(peekPending(sm)).toBe("hello");
  });

  it("consumePendingTranscript returns it and clears", () => {
    const sm = new TurnStateMachine(() => {}, () => {});
    sm.setPendingTranscript("hello");
    expect(sm.consumePendingTranscript()).toBe("hello");
    expect(sm.consumePendingTranscript()).toBeNull();
  });

  it("coalesces overlapping transcript fragments into one coherent child turn", () => {
    const sm = new TurnStateMachine(() => {}, () => {});
    sm.setPendingTranscript("What am I supposed to do here");
    sm.setPendingTranscript("do here with the lighthouse lens");
    expect(sm.consumePendingTranscript()).toBe(
      "What am I supposed to do here with the lighthouse lens",
    );
  });

  it("consumePendingTranscript returns null when empty", () => {
    const sm = new TurnStateMachine(() => {}, () => {});
    expect(sm.consumePendingTranscript()).toBeNull();
  });

  it("onInterrupt clears pending transcript", () => {
    const sm = new TurnStateMachine(() => {}, () => {});
    sm.setPendingTranscript("queued");
    sm.onInterrupt();
    expect(peekPending(sm)).toBeNull();
    expect(sm.consumePendingTranscript()).toBeNull();
  });
});

describe("Correct consumption point", () => {
  it("waits for the final transcript while the companion conversation is open", async () => {
    const session = new SessionManager(mockBrowserWs(), "Reina");
    const harness = session as unknown as {
      companionPresence: "collapsed" | "summoned";
      handleFluxEndOfTurn: (text: string, source: "eager" | "final") => void;
      handleEndOfTurn: (text: string) => Promise<void>;
    };
    harness.companionPresence = "summoned";
    const spy = vi.spyOn(harness, "handleEndOfTurn").mockResolvedValue();

    harness.handleFluxEndOfTurn("Matilda, how's your", "eager");
    expect(spy).not.toHaveBeenCalled();

    harness.handleFluxEndOfTurn("Matilda, how's your day going?", "final");
    await vi.waitFor(() => {
      expect(spy).toHaveBeenCalledOnce();
    });
    expect(spy).toHaveBeenCalledWith("Matilda, how's your day going?");
  });

  it("transcript queued during PROCESSING; not consumed by onAgentComplete; consumed after playbackDone; handleEndOfTurn replay", async () => {
    const ws = mockBrowserWs();
    const session = new SessionManager(ws, "Ila");
    (session as unknown as {companionPresence:string}).companionPresence="summoned";
    const turnSM = (session as unknown as { turnSM: TurnStateMachine }).turnSM;

    turnSM.onStartCompanionFromIdle();
    await new Promise<void>((r) => setImmediate(r));
    expect(turnSM.getState()).toBe("PROCESSING");

    const spy = vi.spyOn(
      session as unknown as { handleEndOfTurn: (t: string, r?: boolean) => Promise<void> },
      "handleEndOfTurn",
    );

    // Child speech now interrupts (newest wins); the queue remains for deferred replies (e.g. game narration).
    turnSM.setPendingTranscript("seven");
    expect(peekPending(turnSM)).toBe("seven");

    turnSM.onAgentComplete();
    expect(turnSM.getState()).toBe("SPEAKING");
    expect(peekPending(turnSM)).toBe("seven");

    session.playbackDone();
    // onPlaybackComplete moved SPEAKING → IDLE; consume cleared pending; replay
    // handleEndOfTurn starts immediately (LOADING before first await).
    expect(peekPending(turnSM)).toBeNull();
    expect(turnSM.getState()).toBe("LOADING");

    await vi.waitFor(() => {
      expect(spy).toHaveBeenCalledWith("seven", true);
    });
    spy.mockRestore();
  });
});

describe("TTS off path", () => {
  const prevTts = process.env.TTS_ENABLED;

  beforeEach(() => {
    process.env.TTS_ENABLED = "false";
  });

  afterEach(() => {
    process.env.TTS_ENABLED = prevTts;
  });

  it("WsTtsBridge.finish resolves immediately when TTS disabled (no ElevenLabs wait)", async () => {
    const ws = mockBrowserWs();
    const bridge = new WsTtsBridge(ws, "voice");
    const t0 = Date.now();
    await bridge.finish();
    expect(Date.now() - t0).toBeLessThan(500);
  });

  it("pending transcript consumed after playbackDone when TTS disabled (same as client synthetic playback_done)", async () => {
    const ws = mockBrowserWs();
    const session = new SessionManager(ws, "Ila");
    (session as unknown as {companionPresence:string}).companionPresence="summoned";
    const turnSM = (session as unknown as { turnSM: TurnStateMachine }).turnSM;

    turnSM.onStartCompanionFromIdle();
    await new Promise<void>((r) => setImmediate(r));
    turnSM.setPendingTranscript("eight");
    expect(peekPending(turnSM)).toBe("eight");

    turnSM.onAgentComplete();
    session.playbackDone();

    await vi.waitFor(() => {
      expect(peekPending(turnSM)).toBeNull();
    });
  });

  it("pending is not left set after full turn cycle when TTS disabled", async () => {
    const ws = mockBrowserWs();
    const session = new SessionManager(ws, "Ila");
    (session as unknown as {companionPresence:string}).companionPresence="summoned";
    const turnSM = (session as unknown as { turnSM: TurnStateMachine }).turnSM;

    turnSM.onStartCompanionFromIdle();
    await new Promise<void>((r) => setImmediate(r));
    turnSM.setPendingTranscript("nine");
    turnSM.onAgentComplete();
    session.playbackDone();

    await vi.waitFor(() => {
      expect(peekPending(turnSM)).toBeNull();
    });
  });
});

describe("STT-only game sessions", () => {
  it("forwards final transcript to the client without starting a companion response", async () => {
    vi.mocked(runAgent).mockClear();
    const ws = mockBrowserWs();
    const session = new SessionManager(ws, "creator", true, { sttOnly: true });

    session.injectTranscript("orbit");
    await new Promise<void>((r) => setImmediate(r));

    expect(ws.send).toHaveBeenCalledWith(
      expect.stringContaining('"type":"final"'),
    );
    expect(ws.send).toHaveBeenCalledWith(
      expect.stringContaining('"text":"orbit"'),
    );
    expect(runAgent).not.toHaveBeenCalled();
  });

  // Owner 2026-12-02, FaceTime: the call answered the start of one long turn three times and never her last words.
  // A pause mid-turn (an "eager" end) is not her finished turn; the call gets one message, when her turn really ends.
  it("sends a call one message per turn: pauses mid-turn are not sent, the real end of turn is", async () => {
    const ws = mockBrowserWs();
    const session = new SessionManager(ws, "creator", true, { sttOnly: true });
    const harness = session as unknown as { handleFluxEndOfTurn: (text: string, source: "eager" | "final") => void };
    harness.handleFluxEndOfTurn("Why is your coat blue?", "eager");
    harness.handleFluxEndOfTurn("Why is your coat blue? Because I picked it.", "eager");
    harness.handleFluxEndOfTurn("Why is your coat blue? Because I picked it. Can we play a game?", "final");
    await new Promise<void>((r) => setImmediate(r));
    const finals = vi.mocked(ws.send).mock.calls.map(([raw]) => JSON.parse(String(raw))).filter((m) => m.type === "final");
    expect(finals.map((m) => m.text)).toEqual(["Why is your coat blue? Because I picked it. Can we play a game?"]);
  });
});
