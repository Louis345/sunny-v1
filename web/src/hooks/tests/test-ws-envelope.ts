import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";

vi.mock("../../components/Canvas", () => ({
  gameIframeRef: { current: null },
}));

import { useSession } from "../useSession";
import { useAdventureState } from "../useAdventureState";
import { MIC_FRAME_SAMPLES, framesFor } from "../../utils/micFrames";

const OPEN = 1;
const CONNECTING = 0;
let playbackStart: ReturnType<typeof vi.fn>;

describe("WS envelope vs canvas payload type", () => {
  let wsInstances: MockWebSocket[];
  let OriginalWebSocket: typeof WebSocket;
  let OriginalAudioContext: typeof AudioContext;
  let micProcessor: {
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onaudioprocess: ((event: AudioProcessingEvent) => void) | null;
  } | null;

  class MockWebSocket {
    static OPEN = OPEN;
    static CONNECTING = CONNECTING;
    readyState = CONNECTING;
    onopen: (() => void) | null = null;
    onmessage: ((ev: MessageEvent) => void) | null = null;
    onerror: (() => void) | null = null;
    onclose: (() => void) | null = null;
    send = vi.fn();
    close = vi.fn(() => {
      this.readyState = 3;
      queueMicrotask(() => this.onclose?.());
    });

    constructor(_url: string) {
      wsInstances.push(this);
      queueMicrotask(() => {
        this.readyState = MockWebSocket.OPEN;
        this.onopen?.();
      });
    }
  }

  beforeEach(() => {
    wsInstances = [];
    micProcessor = null;
    playbackStart = vi.fn();
    OriginalWebSocket = globalThis.WebSocket;
    OriginalAudioContext = globalThis.AudioContext;

    class TestAudioContext {
      state: AudioContextState = "running";
      sampleRate = 24000;
      destination = {} as AudioDestinationNode;
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
      createScriptProcessor() {
        micProcessor = {
          connect: vi.fn(),
          disconnect: vi.fn(),
          onaudioprocess: null,
        };
        return micProcessor;
      }
      createGain() {
        return {
          gain: { value: 1 },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
      }
      createAnalyser() {
        return {
          context: this,
          fftSize: 2048,
          connect: () => this as unknown as AudioNode,
          disconnect: () => {},
          getByteTimeDomainData: () => {},
        } as unknown as AnalyserNode;
      }
      createBufferSource() {
        const src = {
          buffer: null as AudioBuffer | null,
          connect: () => src as unknown as AudioNode,
          start: playbackStart,
          stop: vi.fn(),
          onended: null as (() => void) | null,
        };
        return src as unknown as AudioBufferSourceNode;
      }
      createBuffer(_ch: number, len: number, sr: number) {
        return {
          sampleRate: sr,
          length: len,
          duration: len / sr,
          getChannelData: () => new Float32Array(len),
        } as unknown as AudioBuffer;
      }
      resume = vi.fn(() => Promise.resolve());
      close = vi.fn(() => Promise.resolve());
    }

    globalThis.AudioContext = TestAudioContext as unknown as typeof AudioContext;
    vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      writable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getAudioTracks: () => [{
            enabled: true,
            stop: vi.fn(),
            label: "BlackHole 2ch",
            getSettings: () => ({ deviceId: "virtual-input" }),
          }],
          getTracks: () => [{ stop: vi.fn() }],
        } as unknown as MediaStream),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    globalThis.WebSocket = OriginalWebSocket;
    globalThis.AudioContext = OriginalAudioContext;
    vi.restoreAllMocks();
    cleanup();
  });

  it.each(["math", "spelling"])("keeps %s homework identity and controls available when microphone permission is dismissed", async (homeworkDomain) => {
    vi.stubEnv("VITE_SUNNY_RUNTIME_CONFIG", JSON.stringify({ subject: "homework", childId: "lab-child", homeworkDomain, sessionMode: "real", previewMode: "off", voiceMode: "normal" }));
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(new DOMException("Permission dismissed", "NotAllowedError"));
    vi.useFakeTimers();
    const { result } = renderHook(() => {
      const session = useSession();
      return { session, adventure: useAdventureState(session.state, true) };
    });
    act(() => result.current.session.startSession("lab-child"));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledOnce();
    expect(wsInstances[0]!.send.mock.calls.map(([raw]) => JSON.parse(String(raw))).filter(message => message.type === "start_session")).toHaveLength(1);
    expect(result.current.session.state.errorFatal).toBe(false);
    expect(result.current.session.state.error).toBeNull();
    expect(result.current.session.state.warning).toMatch(/microphone unavailable/i);
    expect(result.current.session.state.microphoneAvailable).toBe(false);
    expect(result.current.adventure.adventureChildId).toBe("lab-child");
  });

  it("carries the validated homework identity into the voice session", async () => {
    vi.stubEnv("VITE_SUNNY_RUNTIME_CONFIG", JSON.stringify({ subject: "homework", childId: "ila", homeworkDomain: "spelling", sessionMode: "real", previewMode: "off", voiceMode: "normal" }));
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());

    act(() => result.current.startSession("Ila", { homeworkId: "hw-spelling-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });

    const starts = wsInstances[0]!.send.mock.calls
      .map(([raw]) => JSON.parse(String(raw)))
      .filter((message) => message.type === "start_session");
    expect(starts).toEqual([
      expect.objectContaining({
        child: "Ila",
        homeworkId: "hw-spelling-1",
      }),
    ]);
  });

  it("reconnects a dropped active homework voice session and restores the same assignment", async () => {
    vi.stubEnv("VITE_SUNNY_RUNTIME_CONFIG", JSON.stringify({ subject: "homework", childId: "ila", homeworkDomain: "spelling", sessionMode: "real", previewMode: "off", voiceMode: "normal" }));
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());

    act(() => result.current.startSession("Ila", { homeworkId: "hw-spelling-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const original = wsInstances[0]!;
    act(() => original.onmessage?.({ data: JSON.stringify({ type: "session_started", child: "Ila" }) } as MessageEvent));
    expect(result.current.state.phase).toBe("active");

    act(() => {
      original.readyState = 3;
      original.onclose?.();
    });
    expect(result.current.state.warning).toMatch(/reconnecting/i);
    expect(result.current.state.phase).toBe("connecting");

    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(wsInstances).toHaveLength(2);
    const resumed = wsInstances[1]!;
    const starts = resumed.send.mock.calls
      .map(([raw]) => JSON.parse(String(raw)))
      .filter((message) => message.type === "start_session");
    expect(starts).toEqual([expect.objectContaining({ child: "Ila", homeworkId: "hw-spelling-1" })]);

    act(() => resumed.onmessage?.({ data: JSON.stringify({ type: "session_started", child: "Ila" }) } as MessageEvent));
    expect(result.current.state.phase).toBe("active");
    expect(result.current.state.warning).toBeNull();
  });

  it("starts microphone capture when the initial socket drops before session startup", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila", { homeworkId: "hw-math-1" }));
    await act(async () => { await Promise.resolve(); });
    const original = wsInstances[0]!;

    act(() => {
      original.readyState = 3;
      original.onclose?.();
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });

    expect(wsInstances).toHaveLength(2);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledOnce();
  });

  it("stops reconnecting after three bounded attempts", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila", { homeworkId: "hw-math-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    act(() => wsInstances[0]!.onmessage?.({ data: JSON.stringify({ type: "session_started", child: "Ila" }) } as MessageEvent));

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const ws = wsInstances[attempt]!;
      act(() => {
        ws.readyState = 3;
        ws.onclose?.();
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
    }

    expect(wsInstances).toHaveLength(4);
    expect(result.current.state.errorFatal).toBe(true);
    expect(result.current.state.error).toMatch(/connection lost/i);
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(wsInstances).toHaveLength(4);
  });

  // 2026-10-22 human catch: Elli described an evaluation while the kiosk showed "Planning your map"; screen
  // updates sent before the session opened, or before a reconnect, were lost. The kiosk keeps its latest
  // screen report and sends it whenever Sunny confirms the session, so the server never runs on a guess.
  it("sends the latest screen report once the session is confirmed, and again after every reconnect", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila", { homeworkId: "hw-math-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const reports = (ws: (typeof wsInstances)[number]) => ws.send.mock.calls.map(([raw]) => JSON.parse(String(raw))).filter(message => message.type === "screen_report").map(message => message.report);
    act(() => result.current.reportScreen({ screen: "waiting", boardId: "b1" }));
    act(() => result.current.reportScreen({ screen: "board", boardId: "b1" }));
    expect(reports(wsInstances[0]!)).toEqual([]);
    act(() => wsInstances[0]!.onmessage?.({ data: JSON.stringify({ type: "session_started", child: "Ila" }) } as MessageEvent));
    await act(async () => { await Promise.resolve(); });
    expect(reports(wsInstances[0]!)).toEqual([{ screen: "board", boardId: "b1" }]);
    act(() => result.current.reportScreen({ screen: "activity", boardId: "b1", nodeId: "radar" }));
    expect(reports(wsInstances[0]!).at(-1)).toEqual({ screen: "activity", boardId: "b1", nodeId: "radar" });
    act(() => { wsInstances[0]!.readyState = 3; wsInstances[0]!.onclose?.(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
    const reconnected = wsInstances.at(-1)!;
    expect(reconnected).not.toBe(wsInstances[0]);
    act(() => reconnected.onmessage?.({ data: JSON.stringify({ type: "session_started", child: "Ila" }) } as MessageEvent));
    await act(async () => { await Promise.resolve(); });
    expect(reports(reconnected)).toEqual([{ screen: "activity", boardId: "b1", nodeId: "radar" }]);
  });

  // 2026-10-21 human catch (demo copy of Ila): a failed post-session memory save arrived as a plain server
  // error, the kiosk treated every unlabeled error as fatal, and Saori lost the whole board to "Sunny lost
  // the connection" while the connection was fine. Logs showed "Post-session processing failed"; no lab
  // asserted that an unlabeled server error leaves the session usable.
  it("keeps the session and board when a server error is not explicitly fatal, and stops only on fatal: true", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila", { homeworkId: "hw-math-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const ws = wsInstances[0]!;
    act(() => ws.onmessage?.({ data: JSON.stringify({ type: "session_started", child: "Ila" }) } as MessageEvent));
    const phase = result.current.state.phase;
    act(() => ws.onmessage?.({ data: JSON.stringify({ type: "error", message: "Post-session processing failed" }) } as MessageEvent));
    expect(result.current.state.errorFatal).toBe(false);
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.warning).toBe("Post-session processing failed");
    expect(result.current.state.phase).toBe(phase);
    act(() => ws.onmessage?.({ data: JSON.stringify({ type: "error", fatal: true, message: "Session already active" }) } as MessageEvent));
    expect(result.current.state.errorFatal).toBe(true);
    expect(result.current.state.error).toBe("Session already active");
  });

  // 2026-11-08 human catch (Reina math): the server rejected the session (assignment-validation, fatal: true),
  // the kiosk showed "Sunny lost the connection" + "Try again", and retrying could never succeed. Logs had the
  // rejection; no lab separated a server refusal (a grown-up must fix it) from a dropped socket (retry helps).
  it("marks a fatal server rejection as needing a grown-up, but not a dropped connection", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("reina", { homeworkId: "hw-math-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const ws = wsInstances[0]!;
    act(() => ws.onmessage?.({ data: JSON.stringify({ type: "error", fatal: true, message: "That assignment is no longer ready. Return to the child picker." }) } as MessageEvent));
    expect(result.current.state.errorFatal).toBe(true);
    expect(result.current.state.errorNeedsGrownUp).toBe(true);
  });

  // 2026-11-14 (AI-caught reviewing S7a): every session-start failure, including a voice-provider outage, is sent
  // fatal; a retry can fix those, so the server marks them retryable and the kiosk keeps Try again.
  it("keeps Try again for a fatal start failure the server marks retryable", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila", { homeworkId: "hw-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const ws = wsInstances[0]!;
    act(() => ws.onmessage?.({ data: JSON.stringify({ type: "error", fatal: true, retryable: true, code: "session_start_failed", message: "Voice session could not start. Please try again." }) } as MessageEvent));
    expect(result.current.state.errorFatal).toBe(true);
    expect(result.current.state.errorNeedsGrownUp).toBe(false);
  });

  it("keeps a dropped connection retryable: reconnect exhaustion does not ask for a grown-up", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila", { homeworkId: "hw-math-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const original = wsInstances[0]!;
    act(() => original.onmessage?.({ data: JSON.stringify({ type: "session_started", child: "Ila" }) } as MessageEvent));
    act(() => {
      original.readyState = 3;
      original.onclose?.();
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(35_000); });
    expect(result.current.state.errorFatal).toBe(true);
    expect(result.current.state.errorNeedsGrownUp).toBe(false);
  });

  it("fails visibly after three reconnected sockets open but never acknowledge session startup", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila", { homeworkId: "hw-math-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const original = wsInstances[0]!;
    act(() => original.onmessage?.({ data: JSON.stringify({ type: "session_started", child: "Ila" }) } as MessageEvent));

    act(() => {
      original.readyState = 3;
      original.onclose?.();
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(35_000); });

    expect(wsInstances).toHaveLength(4);
    expect(result.current.state.phase).toBe("picker");
    expect(result.current.state.errorFatal).toBe(true);
    expect(result.current.state.error).toMatch(/three reconnect attempts/i);
  });

  it("still reports microphone denial as fatal for a normal voice-only review", async () => {
    vi.stubEnv("VITE_SUNNY_RUNTIME_CONFIG", JSON.stringify({ subject: "review", sessionMode: "real", previewMode: "off", voiceMode: "normal" }));
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(new DOMException("Permission dismissed", "NotAllowedError"));
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("lab-child"));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(result.current.state.errorFatal).toBe(true);
    expect(result.current.state.error).toBe("Microphone access denied");
  });

  it("fails visibly when the browser microphone request never settles", async () => {
    // Human-caught invariant: Saori and Ila spoke while Elli and Word Radar
    // remained silent. macOS and Chrome both reported microphone permission,
    // but getUserMedia never resolved. The prior lab only covered resolve and
    // reject, so Sunny could advertise a ready session forever in this third
    // browser state.
    vi.stubEnv("VITE_SUNNY_RUNTIME_CONFIG", JSON.stringify({ subject: "homework", childId: "ila", homeworkDomain: "spelling", sessionMode: "real", previewMode: "off", voiceMode: "normal" }));
    vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(
      () => new Promise<MediaStream>(() => {}),
    );
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());

    act(() => result.current.startSession("ila", { homeworkId: "hw-spelling-1" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });

    expect(result.current.state.microphoneAvailable).toBe(false);
    expect(result.current.state.warning).toBe(
      "The microphone did not start. Use the on-screen controls or reload Sunny.",
    );
  });

  it("turns sustained silent microphone frames into a visible recovery message and one logged diagnostic", async () => {
    // Human caught this by speaking and hearing no response. The old lab only
    // asserted stream creation and packet flow, so a silent virtual input passed.
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });

    expect(micProcessor?.onaudioprocess).toBeTypeOf("function");
    const silentFrame = {
      inputBuffer: { getChannelData: () => new Float32Array(4096) },
    } as unknown as AudioProcessingEvent;
    act(() => {
      for (let frame = 0; frame < 72; frame += 1) {
        micProcessor?.onaudioprocess?.(silentFrame);
      }
    });

    expect(result.current.state.warning).toMatch(/not hearing any sound/i);
    expect(result.current.state.warning).toMatch(/BlackHole 2ch/i);
    const statuses = wsInstances[0]!.send.mock.calls
      .map(([raw]) => JSON.parse(String(raw)))
      .filter((message) => message.type === "client_audio_status");
    expect(statuses).toEqual(expect.arrayContaining([
      expect.objectContaining({ event: "capture_started", reason: "BlackHole 2ch" }),
      expect.objectContaining({ event: "silent_input", reason: "BlackHole 2ch" }),
    ]));
    expect(statuses.filter((message) => message.event === "silent_input")).toHaveLength(1);
  });

  it("clears Sunny's silent-input warning when audible speech reaches recognition", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });

    const silentFrame = {
      inputBuffer: { getChannelData: () => new Float32Array(4096) },
    } as unknown as AudioProcessingEvent;
    act(() => {
      for (let frame = 0; frame < 72; frame += 1) {
        micProcessor?.onaudioprocess?.(silentFrame);
      }
    });
    expect(result.current.state.warning).toMatch(/not hearing any sound/i);

    const audibleSamples = new Float32Array(MIC_FRAME_SAMPLES).fill(0.05);
    const audibleFrame = {
      inputBuffer: { getChannelData: () => audibleSamples },
    } as unknown as AudioProcessingEvent;
    act(() => {
      // About 0.77 s of audible input confirms the mic (64 ms frames since 2026-11-21).
      for (let frame = 0; frame < framesFor(768); frame += 1) {
        micProcessor?.onaudioprocess?.(audibleFrame);
      }
      wsInstances[0]!.onmessage?.({
        data: JSON.stringify({ type: "interim", text: "hello sunny" }),
      } as MessageEvent);
    });

    expect(result.current.state.warning).toBeNull();
    const statuses = wsInstances[0]!.send.mock.calls
      .map(([raw]) => JSON.parse(String(raw)))
      .filter((message) => message.type === "client_audio_status");
    expect(statuses.filter((message) => message.event === "input_detected")).toHaveLength(1);
  });

  it("does not declare voice ready until audible input becomes recognized speech", async () => {
    // Human catch (Saori kiosk, 2026-10-04): Chrome opened a stream, but Elli
    // heard nothing and "Bye Sunny" could not dismiss her. The old lab injected
    // transcripts directly or treated getUserMedia success as hearing proof.
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });

    expect(result.current.state.microphoneAvailable).toBeNull();
    expect(result.current.state.warning).toMatch(
      /use your mac.*speakers.*macbook air microphone.*say hello/i,
    );

    const audibleSamples = new Float32Array(4096).fill(0.05);
    const audibleFrame = {
      inputBuffer: { getChannelData: () => audibleSamples },
    } as unknown as AudioProcessingEvent;
    act(() => {
      for (let frame = 0; frame < 3; frame += 1) {
        micProcessor?.onaudioprocess?.(audibleFrame);
      }
    });

    expect(result.current.state.microphoneAvailable).toBeNull();
    expect(result.current.state.warning).toMatch(/say hello/i);

    act(() => {
      wsInstances[0]!.onmessage?.({
        data: JSON.stringify({ type: "interim", text: "hello sunny" }),
      } as MessageEvent);
    });

    expect(result.current.state.microphoneAvailable).toBe(true);
    expect(result.current.state.warning).toBeNull();
  });

  it("does not mistake a quiet built-in microphone for a broken input", async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce({
      getAudioTracks: () => [{
        enabled: true,
        stop: vi.fn(),
        label: "MacBook Air Microphone",
        getSettings: () => ({ deviceId: "builtin-input" }),
      }],
      getTracks: () => [{ stop: vi.fn() }],
    } as unknown as MediaStream);
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });

    const silentFrame = {
      inputBuffer: { getChannelData: () => new Float32Array(4096) },
    } as unknown as AudioProcessingEvent;
    act(() => {
      for (let frame = 0; frame < 72; frame += 1) {
        micProcessor?.onaudioprocess?.(silentFrame);
      }
    });

    expect(result.current.state.warning).toMatch(/audio check/i);
    const statuses = wsInstances[0]!.send.mock.calls
      .map(([raw]) => JSON.parse(String(raw)))
      .filter((message) => message.type === "client_audio_status");
    expect(statuses.filter((message) => message.event === "silent_input")).toHaveLength(0);
  });

  it("replaces a virtual default input with the built-in microphone before capture begins", async () => {
    // Human caught this by speaking while Chrome silently selected BlackHole.
    // The previous lab proved only that Sunny could name the silent device; it
    // never required Sunny to recover when a usable physical input existed.
    const stopVirtual = vi.fn();
    const stopBuiltIn = vi.fn();
    vi.mocked(navigator.mediaDevices.getUserMedia)
      .mockResolvedValueOnce({
        getAudioTracks: () => [{
          enabled: true,
          stop: stopVirtual,
          label: "BlackHole 2ch (Virtual)",
          getSettings: () => ({ deviceId: "virtual-input" }),
        }],
        getTracks: () => [{ stop: stopVirtual }],
      } as unknown as MediaStream)
      .mockResolvedValueOnce({
        getAudioTracks: () => [{
          enabled: true,
          stop: stopBuiltIn,
          label: "MacBook Air Microphone (Built-in)",
          getSettings: () => ({ deviceId: "builtin-input" }),
        }],
        getTracks: () => [{ stop: stopBuiltIn }],
      } as unknown as MediaStream);
    Object.defineProperty(navigator.mediaDevices, "enumerateDevices", {
      configurable: true,
      value: vi.fn().mockResolvedValue([
        {
          kind: "audioinput",
          label: "BlackHole 2ch (Virtual)",
          deviceId: "virtual-input",
          groupId: "virtual-group",
        },
        {
          kind: "audioinput",
          label: "MacBook Air Microphone (Built-in)",
          deviceId: "builtin-input",
          groupId: "builtin-group",
        },
      ]),
    });

    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });

    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(2);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenLastCalledWith({
      audio: expect.objectContaining({
        deviceId: { exact: "builtin-input" },
      }),
    });
    expect(stopVirtual).toHaveBeenCalled();

    const statuses = wsInstances[0]!.send.mock.calls
      .map(([raw]) => JSON.parse(String(raw)))
      .filter((message) => message.type === "client_audio_status");
    expect(statuses).toEqual(expect.arrayContaining([
      expect.objectContaining({
        event: "capture_recovered",
        reason: "MacBook Air Microphone (Built-in)",
      }),
    ]));
  });

  it("keeps wire message type when sendMessage payload has type: karaoke", async () => {
    const { result } = renderHook(() => useSession());

    act(() => {
      result.current.startSession("ila");
    });

    const ws = wsInstances[0]!;
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      result.current.sendMessage("canvas_show", {
        type: "karaoke",
        storyText: "Hello",
        words: ["Hello"],
      });
    });

    const raw = ws.send.mock.calls.at(-1)?.[0];
    expect(typeof raw).toBe("string");
    expect(JSON.parse(String(raw))).toMatchObject({
      type: "canvas_show",
      canvasType: "karaoke",
      storyText: "Hello",
      words: ["Hello"],
    });
  });

  it("surfaces server-owned companion summon and dismiss state", async () => {
    const { result } = renderHook(() => useSession());

    act(() => result.current.startSession("reina"));
    const ws = wsInstances[0]!;
    await act(async () => Promise.resolve());

    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({
          type: "companion_presence",
          state: "summoned",
          reason: "read_instruction",
        }),
      } as MessageEvent);
    });
    expect(result.current.state.companionPresence).toBe("summoned");

    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({ type: "companion_presence", state: "collapsed" }),
      } as MessageEvent);
    });
    expect(result.current.state.companionPresence).toBe("collapsed");
  });

  it("reports required audio that never played instead of leaving the server pending", async () => {
    // Human catch: Hear the word produced silence while the server waited indefinitely for proof.
    // Lab miss: prior tests verified the warning but not the terminal negative acknowledgement.
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    const ws = wsInstances[0]!;
    await act(async () => Promise.resolve());

    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({ type: "audio_done", requiresAudio: true, itemId: "item-1" }),
      } as MessageEvent);
    });

    const messages = ws.send.mock.calls.map(([raw]) => JSON.parse(String(raw)));
    expect(messages).toContainEqual(expect.objectContaining({
      type: "playback_done",
      audible: false,
      reason: "required_audio_not_fully_played",
    }));
    expect(result.current.state.warning).toMatch(/couldn't play that word/i);
  });

  it("releases a voice turn when Chrome never resumes its playback context", async () => {
    // Human catch: the kiosk showed an audio check while Elli stayed silent and
    // the child could not be heard. The old lab mocked only running audio contexts,
    // so a pending resume kept playback and microphone gating stuck forever.
    const RunningAudioContext = globalThis.AudioContext;
    class SuspendedAudioContext extends RunningAudioContext {
      state: AudioContextState = "suspended";
      resume = vi.fn(() => new Promise<void>(() => {}));
    }
    globalThis.AudioContext = SuspendedAudioContext as typeof AudioContext;
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const ws = wsInstances[0]!;

    act(() => {
      ws.onmessage?.({ data: JSON.stringify({ type: "audio", data: "AAA=" }) } as MessageEvent);
      ws.onmessage?.({ data: JSON.stringify({ type: "audio_done", requiresAudio: true }) } as MessageEvent);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });

    const messages = ws.send.mock.calls.map(([raw]) => JSON.parse(String(raw)));
    expect(messages).toContainEqual(expect.objectContaining({
      type: "playback_done",
      audible: false,
    }));
    expect(result.current.state.warning).toMatch(/couldn't play/i);
  });

  it("does not call a suspended microphone processor ready", async () => {
    // Human catch: the kiosk displayed the built-in input name but heard no
    // speech. The old lab counted getUserMedia success as microphone startup.
    vi.stubEnv("VITE_SUNNY_RUNTIME_CONFIG", JSON.stringify({
      subject: "homework", childId: "ila", homeworkDomain: "spelling",
      sessionMode: "real", previewMode: "off", voiceMode: "normal",
    }));
    const RunningAudioContext = globalThis.AudioContext;
    class SuspendedAudioContext extends RunningAudioContext {
      state: AudioContextState = "suspended";
      resume = vi.fn(() => new Promise<void>(() => {}));
    }
    globalThis.AudioContext = SuspendedAudioContext as typeof AudioContext;
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });

    const messages = wsInstances[0]!.send.mock.calls
      .map(([raw]) => JSON.parse(String(raw)));
    expect(messages).toContainEqual(expect.objectContaining({
      type: "client_audio_status",
      event: "capture_unavailable",
    }));
    expect(messages).not.toContainEqual(expect.objectContaining({
      type: "client_audio_status",
      event: "capture_started",
    }));
    expect(result.current.state.microphoneAvailable).toBe(false);
  });

  it("does not let speaker echo interrupt Elli's own audio", async () => {
    // Human catch: the real kiosk sent barge_in during the opening line with
    // no button press. Server logs recorded the interrupt but the AI lab only
    // tested a clean microphone, so it missed speaker echo as the trigger.
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    const ws = wsInstances[0]!;
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(micProcessor?.onaudioprocess).toBeTypeOf("function");
    act(() => {
      ws.onmessage?.({ data: JSON.stringify({ type: "audio", data: "AAA=" }) } as MessageEvent);
    });
    await act(async () => Promise.resolve());
    expect(playbackStart).toHaveBeenCalledOnce();

    const speakerEcho = {
      inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.2) },
    } as unknown as AudioProcessingEvent;
    act(() => {
      for (let frame = 0; frame < 5; frame += 1) {
        micProcessor?.onaudioprocess?.(speakerEcho);
      }
    });

    const messages = ws.send.mock.calls.map(([raw]) => JSON.parse(String(raw)));
    expect(messages.filter((message) => message.type === "barge_in")).toHaveLength(0);
  });

  // 2026-12-24: muted, her microphone still streamed every word of the room to be transcribed.
  it("sends no microphone sound while it is held off, and sends it again after", async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("demo-child"));
    const ws = wsInstances[0]!;
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    const sound = { inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.2) } } as unknown as AudioProcessingEvent;
    const sent = () => ws.send.mock.calls.map(([raw]) => JSON.parse(String(raw))).filter((message) => message.type === "audio").length;
    act(() => { result.current.holdMic(true); micProcessor?.onaudioprocess?.(sound); });
    expect(sent()).toBe(0);
    act(() => { result.current.holdMic(false); micProcessor?.onaudioprocess?.(sound); });
    expect(sent()).toBeGreaterThan(0);
  });

  it("quiets companion speech without muting the child or required Word Radar audio", async () => {
    // Human catch: Saori tapped the companion's Mute control, then Word Radar
    // could neither hear the child nor play the spelling prompt.
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    const ws = wsInstances[0]!;
    await act(async () => Promise.resolve());

    act(() => result.current.toggleCompanionSpeechMute());
    expect(result.current.companionSpeechMuted).toBe(true);
    expect(result.current.micMuted).toBe(false);
    expect(
      ws.send.mock.calls
        .map(([raw]) => JSON.parse(String(raw)))
        .filter((message) => message.type === "set_mute" && message.muted === true),
    ).toHaveLength(0);

    act(() => {
      ws.onmessage?.({ data: JSON.stringify({ type: "audio", data: "AAA=" }) } as MessageEvent);
    });
    expect(playbackStart).not.toHaveBeenCalled();

    act(() => result.current.sendMessage("game_event", {
      event: {
        type: "narration_request",
        payload: { game: "word-radar", word: "sample", itemId: "item-1" },
      },
    }));
    act(() => {
      ws.onmessage?.({ data: JSON.stringify({ type: "audio", data: "AAA=" }) } as MessageEvent);
    });
    await act(async () => Promise.resolve());
    expect(playbackStart).toHaveBeenCalledOnce();
  });

  it("returns the narration request and item identities with playback proof", async () => {
    // Human catch: a delayed browser ack was credited to the next spelling word.
    // The prior lab asserted only audible=true, so stale ownership was invisible.
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("ila"));
    const ws = wsInstances[0]!;
    await act(async () => Promise.resolve());

    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({
          type: "audio_done",
          requiresAudio: true,
          requestId: "narration-2",
          itemId: "item-2",
        }),
      } as MessageEvent);
    });

    const messages = ws.send.mock.calls.map(([raw]) => JSON.parse(String(raw)));
    expect(messages).toContainEqual(expect.objectContaining({
      type: "playback_done",
      audible: false,
      requestId: "narration-2",
      itemId: "item-2",
    }));
  });

  it("keeps the server progression snapshot for the level path", async () => {
    const { result } = renderHook(() => useSession());

    act(() => result.current.startSession("reina"));
    const ws = wsInstances[0]!;
    await act(async () => Promise.resolve());

    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({
          type: "progression",
          childId: "reina",
          level: 7,
          currentXP: 42,
          xpToNextLevel: 58,
          totalXP: 642,
          wordsMastered: 12,
          totalWords: 20,
          streakRecord: 3,
          recentTrend: "stable",
        }),
      } as MessageEvent);
    });

    expect(result.current.state.progression).toMatchObject({
      childId: "reina",
      level: 7,
      currentXP: 42,
      xpToNextLevel: 58,
      totalXP: 642,
    });
  });

  it("rejects another child's progression and accepts the scoped end-of-session update", async () => {
    const { result } = renderHook(() => useSession());

    act(() => result.current.startSession("reina"));
    const ws = wsInstances[0]!;
    await act(async () => Promise.resolve());

    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({
          type: "progression",
          childId: "ila",
          level: 9,
          currentXP: 90,
          xpToNextLevel: 10,
          totalXP: 890,
        }),
      } as MessageEvent);
    });
    expect(result.current.state.progression).toBeNull();

    act(() => {
      ws.onmessage?.({
        data: JSON.stringify({
          type: "progression_end",
          childId: "reina",
          level: 4,
          currentXP: 5,
          xpToNextLevel: 95,
          totalXP: 305,
          wordsMastered: 2,
          totalWords: 4,
          streakRecord: 1,
          recentTrend: "improving",
        }),
      } as MessageEvent);
    });
    expect(result.current.state.progression).toMatchObject({
      childId: "reina",
      level: 4,
      totalXP: 305,
      recentTrend: "improving",
    });
  });

  it("lets the child summon and dismiss the companion through the existing socket", async () => {
    const { result } = renderHook(() => useSession());
    act(() => result.current.startSession("reina"));
    const ws = wsInstances[0]!;
    await act(async () => Promise.resolve());

    act(() => result.current.setCompanionPresence("summoned"));
    expect(result.current.state.companionPresence).toBe("summoned");
    expect(JSON.parse(String(ws.send.mock.calls.at(-1)?.[0]))).toEqual({
      type: "companion_presence",
      state: "summoned",
    });

    act(() => result.current.setCompanionPresence("collapsed"));
    expect(result.current.state.companionPresence).toBe("collapsed");
  });
});
