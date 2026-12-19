// Duplex step "think early, speak on time", wired through the real SessionManager: the early end-of-turn starts her
// Claude call; the confirmed turn adopts it (one model call, not two); a resumed turn aborts it with nothing spoken.
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

const runAgent = vi.fn();
vi.mock("../agents/elli/run", () => ({ runAgent: (...args: unknown[]) => runAgent(...args), buildAgentTools: vi.fn(() => ({})) }));

import { SessionManager } from "./session-manager";
import { dropCompanionSpeculation } from "./companionDuplex";
import { createSessionContext } from "./session-context";

function mockWs(): WebSocket {
  return { readyState: WebSocket.OPEN, OPEN: WebSocket.OPEN, send: vi.fn(), close: vi.fn(), on: vi.fn(), removeAllListeners: vi.fn() } as unknown as WebSocket;
}

function conversation() {
  vi.stubEnv("ADVENTURE_MAP", "true");
  const sm = new SessionManager(mockWs(), "Ila") as any;
  sm.ctx = createSessionContext({ childName: "Ila", sessionType: "homework" as never });
  sm.ttsBridge = null;
  sm.companionPresence = "summoned";
  sm.companionInteractionMode = "conversation";
  return sm;
}

const sent = (sm: any) => (sm.ws.send as ReturnType<typeof vi.fn>).mock.calls.map((call: unknown[]) => JSON.parse(String(call[0])));

describe("speculative companion reply through the session", () => {
  afterEach(() => { vi.unstubAllEnvs(); runAgent.mockReset(); });

  it("the confirmed turn adopts the early call: one model call, her words arrive", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    runAgent.mockImplementation(async (opts: { onToken: (t: string) => void }) => { opts.onToken("Sure, "); await gate; opts.onToken("let's try."); return "Sure, let's try."; });
    const sm = conversation();

    sm.handleFluxEndOfTurn("can we do the next one", "eager");
    expect(runAgent).toHaveBeenCalledTimes(1);
    expect(sent(sm).some((m: { type: string }) => m.type === "response_text")).toBe(false);

    sm.handleFluxEndOfTurn("can we do the next one", "final");
    await vi.waitFor(() => expect(sent(sm).some((m: { type: string; chunk?: string }) => m.type === "response_text" && m.chunk === "Sure, ")).toBe(true));
    release();
    await vi.waitFor(() => expect(sm.companionSpeculation).toBeNull());
    expect(runAgent).toHaveBeenCalledTimes(1);
  });

  it("a resumed turn aborts the early call and nothing she wrote is sent", async () => {
    let signal: AbortSignal | undefined;
    runAgent.mockImplementation(async (opts: { onToken: (t: string) => void; signal: AbortSignal }) => {
      signal = opts.signal; opts.onToken("Okay so");
      await new Promise((_, reject) => opts.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))));
      return "";
    });
    const sm = conversation();

    sm.handleFluxEndOfTurn("what about", "eager");
    expect(runAgent).toHaveBeenCalledTimes(1);
    sm.clearHeldCompanionEagerTranscript("turn_resumed");
    dropCompanionSpeculation(sm, "turn_resumed");

    expect(signal?.aborted).toBe(true);
    expect(sm.companionSpeculation).toBeNull();
    expect(sent(sm).some((m: { type: string }) => m.type === "response_text")).toBe(false);
  });

  it("a different final turn discards the early call and runs its own", async () => {
    runAgent.mockImplementation(async (opts: { onToken: (t: string) => void; signal: AbortSignal }) => {
      if (opts.signal?.aborted) return "";
      opts.onToken("Hi."); return "Hi.";
    });
    const sm = conversation();
    sm.handleFluxEndOfTurn("what about", "eager");
    sm.handleFluxEndOfTurn("what about the dragon one", "final");
    await vi.waitFor(() => expect(runAgent).toHaveBeenCalledTimes(2));
    expect((runAgent.mock.calls[0][0] as { signal: AbortSignal }).signal.aborted).toBe(true);
  });

  it("kill switch: SUNNY_COMPANION_SPECULATION=off waits for the turn as before", () => {
    vi.stubEnv("SUNNY_COMPANION_SPECULATION", "off");
    runAgent.mockResolvedValue("");
    const sm = conversation();
    sm.handleFluxEndOfTurn("hello there", "eager");
    expect(runAgent).not.toHaveBeenCalled();
  });
});
