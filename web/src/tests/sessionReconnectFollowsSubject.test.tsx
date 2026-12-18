import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSession } from "../hooks/useSession";

// The PDF canvas needs a browser DOMMatrix; this test only needs the hook.
vi.mock("../components/Canvas", () => ({ gameIframeRef: { current: null } }));

/**
 * 2026-12-07, kiosk log: a child started spelling, chose the math door mid-session, and worked math by voice.
 * The connection then dropped and the reconnect asked for the spelling homework it started with. The server
 * (correctly) refused it because her plan was math, and the voice session ended for the morning.
 * Rule: a reconnect asks for the homework she is on now.
 */
let sockets: FakeSocket[] = [];
class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  readyState = 0;
  sent: Array<Record<string, unknown>> = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { sockets.push(this); }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { this.readyState = 3; this.onclose?.(); }
  open() { this.readyState = FakeSocket.OPEN; this.onopen?.(); }
}

const startRequests = () => sockets.flatMap(socket => socket.sent).filter(message => message.type === "start_session");

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("AudioContext", class { state = "running"; resume() { return Promise.resolve(); } close() { return Promise.resolve(); } createGain() { return { connect() {}, gain: { value: 1 } }; } get destination() { return {}; } });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => Promise.reject(new Error("no mic in tests")) } });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("voice reconnect after a subject door switch", () => {
  it("asks for the homework she switched to, not the one the session started with", () => {
    const { result } = renderHook(() => useSession());
    act(() => { result.current.startSession("Kid", { homeworkId: "hw-spelling-test" }); });
    act(() => { sockets.at(-1)!.open(); vi.advanceTimersByTime(150); });
    expect(startRequests().at(-1)).toMatchObject({ homeworkId: "hw-spelling-test" });

    // She opens the math door; the board's plan now names the math homework.
    act(() => { result.current.followSessionHomework("hw-math-test"); });

    act(() => { sockets.at(-1)!.close(); vi.advanceTimersByTime(300); });
    act(() => { sockets.at(-1)!.open(); });
    expect(startRequests().at(-1)).toMatchObject({ homeworkId: "hw-math-test" });
  });
});
