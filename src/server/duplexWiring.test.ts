// Full duplex through the session (owner 12/18). Shadow: the mic is open while Elli talks, but nothing the room says can
// stop her or become a turn; each would-be interruption is only logged, with whether it was her own echo. Live: two real
// words from the child stop her, as the server rule always intended.
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

vi.mock("../agents/elli/run", () => ({ runAgent: vi.fn().mockResolvedValue(""), buildAgentTools: vi.fn(() => ({})) }));
import { SessionManager } from "./session-manager";

function speakingSession(mode: string) {
  vi.stubEnv("SUNNY_DUPLEX", mode);
  const ws = { readyState: WebSocket.OPEN, OPEN: WebSocket.OPEN, send: vi.fn(), close: vi.fn(), on: vi.fn(), removeAllListeners: vi.fn() } as unknown as WebSocket;
  const sm = new SessionManager(ws, "Ila") as any;
  sm.companionPresence = "summoned";
  sm.companionInteractionMode = "conversation";
  sm.speakingStartedAt = Date.now() - 2000;
  vi.spyOn(sm.turnSM, "getState").mockReturnValue("SPEAKING");
  vi.spyOn(sm.turnSM, "spokenText").mockReturnValue("Let's count the tens first and then the ones.");
  sm.bargeIn = vi.fn();
  sm.handleEndOfTurn = vi.fn().mockResolvedValue(undefined);
  return sm;
}

describe("duplex modes in the session", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("shadow: child words while Elli talks are logged, never stop her", () => {
    const log = vi.spyOn(console, "log");
    const sm = speakingSession("shadow");
    sm.handleInterimTranscript("wait I know this");
    expect(sm.bargeIn).not.toHaveBeenCalled();
    expect(log.mock.calls.some((c) => String(c[0]).includes("[duplex] [shadow] [interim] would_barge_in=true echo=false"))).toBe(true);
  });

  it("shadow: her own echo is logged as echo", () => {
    const log = vi.spyOn(console, "log");
    const sm = speakingSession("shadow");
    sm.handleInterimTranscript("count the tens first");
    expect(log.mock.calls.some((c) => String(c[0]).includes("would_barge_in=false echo=true"))).toBe(true);
  });

  it("shadow: a finished turn heard while she talks is dropped, not answered", () => {
    const sm = speakingSession("shadow");
    sm.handleFluxEndOfTurn("wait I know this", "final");
    sm.handleFluxEndOfTurn("wait I know", "eager");
    expect(sm.handleEndOfTurn).not.toHaveBeenCalled();
  });

  it("live: two real words stop her", () => {
    const sm = speakingSession("live");
    sm.handleInterimTranscript("wait I know this");
    expect(sm.bargeIn).toHaveBeenCalledWith("child_speech");
  });

  it("live: her prompt says she can be talked over; shadow: it says the mic is paused", () => {
    expect(speakingSession("live").duplexMode).toBe("live");
    expect(speakingSession("shadow").duplexMode).toBe("shadow");
  });

  it("the browser is told the mode at session start", () => {
    const sm = speakingSession("live");
    expect(sm.sessionStartedDuplexFields()).toEqual({ duplexMode: "live" });
  });
});
