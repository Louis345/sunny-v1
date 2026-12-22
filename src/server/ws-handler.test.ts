import { EventEmitter } from "events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const startMock = vi.fn();
const endMock = vi.fn();
const receiveAudioMock = vi.fn();
const handleGameEventMock = vi.fn();
const setCompanionPresenceMock = vi.fn();
const getChildChartMock = vi.fn();

vi.mock("./audioGate", () => ({
  createAudioGate: vi.fn(() => ({
    receiveChunk: vi.fn(),
    setMute: vi.fn(),
  })),
}));

vi.mock("./session-manager", () => ({
  SessionManager: vi.fn().mockImplementation(() => ({
    start: startMock,
    end: endMock,
    receiveAudio: receiveAudioMock,
    handleGameEvent: handleGameEventMock,
    setCompanionPresence: setCompanionPresenceMock,
    recordDebugEvent: vi.fn(),
    chartChildId: "ila",
    sessionId: "session-1",
  })),
}));

const saveNowMock = vi.fn();
const saveUnlessBackMock = vi.fn();
vi.mock("./openTriesAtSessionEnd", () => ({ saveOpenTriesNow: (...args: unknown[]) => saveNowMock(...args), saveOpenTriesUnlessSheReturns: (...args: unknown[]) => saveUnlessBackMock(...args) }));

vi.mock("../profiles/childChart", () => ({
  getChildChart: (...args: unknown[]) => getChildChartMock(...args),
}));

import { handleWsConnection } from "./ws-handler";
import { SessionManager } from "./session-manager";
import { noteCompanionHelpOnItem, takeCompanionHelpItemIds } from "./companionItemHelp";

class FakeWs extends EventEmitter {
  sent: unknown[] = [];

  send(raw: string): void {
    this.sent.push(JSON.parse(raw));
  }
}

function req() {
  return {
    socket: { remoteAddress: "127.0.0.1" },
  };
}

async function sendJson(ws: FakeWs, payload: Record<string, unknown>): Promise<void> {
  ws.emit("message", Buffer.from(JSON.stringify(payload)));
  await Promise.resolve();
}

describe("ws handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getChildChartMock.mockReturnValue({
      childId: "ila",
      activeSessionPlan: {
        activeHomeworkId: "hw-spelling-1",
        domain: "spelling",
        adventureBoard: { boardId: "board-1" },
      },
      learningCycle: {
        homeworkId: "hw-spelling-1",
        domain: "spelling",
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refuses to infer a homework assignment from ambient child state", async () => {
    vi.stubEnv("SUNNY_RUNTIME_CONFIG", JSON.stringify({
      subject: "homework",
      sessionMode: "real",
      previewMode: "off",
      voiceMode: "normal",
      childId: null,
      homeworkDomain: "spelling",
    }));
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);

    await sendJson(ws, { type: "start_session", child: "Ila" });

    expect(startMock).not.toHaveBeenCalled();
    expect(ws.sent).toContainEqual({
      type: "error",
      fatal: true,
      code: "homework_assignment_identity_required",
      message: "Choose a ready assignment before starting Sunny.",
    });
  });

  // Owner 2026-11-08: in Ila's earned FaceTime the companion never heard her. The call's speech-only connection
  // (sttOnly) carries no homework, and the homework-mode kiosk rejected it. Logs showed
  // "assignment-validation [rejected] requested=missing"; the lab never ran a call on a homework-mode kiosk.
  it("lets the call's speech-only connection start without a homework assignment", async () => {
    vi.stubEnv("SUNNY_RUNTIME_CONFIG", JSON.stringify({
      subject: "homework", sessionMode: "real", previewMode: "off", voiceMode: "normal", childId: null, homeworkDomain: "spelling",
    }));
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);
    await sendJson(ws, { type: "start_session", child: "Ila", chartChildId: "ila", silentTts: true, sttOnly: true });
    expect(ws.sent).not.toContainEqual(expect.objectContaining({ code: "homework_assignment_identity_required" }));
    expect(startMock).toHaveBeenCalled();
  });

  it("starts homework voice only for the exact chart-backed assignment", async () => {
    vi.stubEnv("SUNNY_RUNTIME_CONFIG", JSON.stringify({
      subject: "homework",
      sessionMode: "real",
      previewMode: "off",
      voiceMode: "normal",
      childId: null,
      homeworkDomain: "spelling",
    }));
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);

    await sendJson(ws, {
      type: "start_session",
      child: "Ila",
      homeworkId: "hw-spelling-1",
    });

    expect(getChildChartMock).toHaveBeenCalledWith("ila");
    expect(startMock).toHaveBeenCalledTimes(1);
    expect(SessionManager).toHaveBeenCalledWith(
      expect.anything(),
      "Ila",
      false,
      { homeworkId: "hw-spelling-1" },
    );
    expect(ws.sent).not.toContainEqual(expect.objectContaining({ type: "error" }));
  });

  it("reports a chart-read failure instead of leaving the socket unresolved", async () => {
    vi.stubEnv("SUNNY_RUNTIME_CONFIG", JSON.stringify({
      subject: "homework",
      sessionMode: "real",
      previewMode: "off",
      voiceMode: "normal",
      homeworkDomain: "spelling",
    }));
    getChildChartMock.mockImplementationOnce(() => {
      throw new Error("chart unavailable");
    });
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);

    await sendJson(ws, {
      type: "start_session",
      child: "Ila",
      homeworkId: "hw-spelling-1",
    });

    expect(startMock).not.toHaveBeenCalled();
    expect(ws.sent).toContainEqual({
      type: "error",
      fatal: true,
      code: "homework_assignment_unavailable",
      message: "Sunny could not load that assignment. Return to the child picker.",
    });
  });

  it("rejects a stale homework identity before constructing a voice session", async () => {
    vi.stubEnv("SUNNY_RUNTIME_CONFIG", JSON.stringify({
      subject: "homework",
      sessionMode: "real",
      previewMode: "off",
      voiceMode: "normal",
      childId: null,
      homeworkDomain: "spelling",
    }));
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);

    await sendJson(ws, {
      type: "start_session",
      child: "Ila",
      homeworkId: "hw-stale",
    });

    expect(startMock).not.toHaveBeenCalled();
    expect(ws.sent).toContainEqual({
      type: "error",
      fatal: true,
      code: "homework_assignment_identity_mismatch",
      message: "That assignment is no longer ready. Return to the child picker.",
    });
  });

  it("routes raw game_state_update messages into the active session instead of erroring", async () => {
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);

    await sendJson(ws, { type: "start_session", child: "Reina" });
    await sendJson(ws, {
      type: "game_state_update",
      game: "pronunciation",
      currentWord: "able",
      phase: "approaching",
    });

    expect(startMock).toHaveBeenCalledTimes(1);
    expect(handleGameEventMock).toHaveBeenCalledWith({
      type: "game_state_update",
      game: "pronunciation",
      currentWord: "able",
      phase: "approaching",
    });
    expect(ws.sent).not.toContainEqual(
      expect.objectContaining({ message: "Unknown type: game_state_update" }),
    );
  });

  it("routes locked_node_tap as internal game context, not transcript text", async () => {
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);

    await sendJson(ws, { type: "start_session", child: "Ila" });
    await sendJson(ws, {
      type: "locked_node_tap",
      childId: "ila",
      nodeId: "n-quest",
      nodeType: "quest",
      currentUnlockedNodeId: "n-pronunciation",
    });

    expect(handleGameEventMock).toHaveBeenCalledWith({
      type: "game_state_update",
      game: "adventure-map",
      phase: "locked_node_tap",
      childId: "ila",
      nodeId: "n-quest",
      nodeType: "quest",
      currentUnlockedNodeId: "n-pronunciation",
      // Steering audit 2026-12-13: the event used to script her reply (one short warm sentence, encourage finishing the
      // open stop). It now states the fact and leaves whether and what to say to her.
      instruction:
        "She tapped a stop on her map that is still locked; it will not open from this tap. It opens after the stop that is open now. Whether you say anything about it, and what, is yours.",
    });
    expect(ws.sent).not.toContainEqual(
      expect.objectContaining({ message: "Unknown type: locked_node_tap" }),
    );
  });

  it("routes companion presence controls to the active voice session", async () => {
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);

    await sendJson(ws, { type: "start_session", child: "Reina" });
    await sendJson(ws, { type: "companion_presence", state: "summoned" });

    expect(setCompanionPresenceMock).toHaveBeenCalledWith("summoned", "client");
  });

  // Saori 11/22–11/25: help she could not hear was saved as help. Her mute button is what the server knows.
  it("stops counting companion replies as help while her screen has the companion muted", async () => {
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);
    await sendJson(ws, { type: "start_session", child: "Ila" });
    await sendJson(ws, { type: "client_audio_status", event: "companion_speech_mute", muted: true });
    noteCompanionHelpOnItem("ila", "ws-quest", "p1");
    await sendJson(ws, { type: "client_audio_status", event: "companion_speech_mute", muted: false });
    noteCompanionHelpOnItem("ila", "ws-quest", "p2");
    expect(takeCompanionHelpItemIds("ila", "ws-quest")).toEqual(["p2"]);
  });

  // BUGS.md 2026-11-07: any throw inside a message became an unhandled rejection and Node exited the kiosk.
  it("keeps the kiosk running when one message handler throws", async () => {
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);
    await sendJson(ws, { type: "start_session", child: "Ila" });
    handleGameEventMock.mockImplementationOnce(() => { throw new Error("chart_assignment_missing"); });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const listener = ws.listeners("message")[0] as (raw: Buffer) => Promise<void>;
    await expect(listener(Buffer.from(JSON.stringify({ type: "game_state_update", phase: "response" })))).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(expect.stringContaining("[ws] [message] [failed] type=game_state_update"), expect.any(Error));
    expect(ws.sent).toContainEqual(expect.objectContaining({ type: "error", fatal: false }));
    error.mockRestore();
  });

  it("reports session start failures without crashing the websocket handler", async () => {
    startMock.mockRejectedValueOnce(new Error("DEEPGRAM_API_KEY not set in .env"));
    const ws = new FakeWs();
    handleWsConnection(ws as never, req() as never);

    await sendJson(ws, {
      type: "start_session",
      child: "Ila",
      sttOnly: true,
      silentTts: true,
    });
    await Promise.resolve();

    expect(startMock).toHaveBeenCalledTimes(1);
    expect(ws.sent).toContainEqual({
      type: "error",
      fatal: true,
      retryable: false,
      code: "voice_connection_unavailable",
      message: "Voice connection is having trouble. You can still type.",
    });
  });

  // The wiring for mathLeftEarly.test.ts (2026-12-21): both ways a session ends hand over the answers of a game left open.
  it("saves a game left open before a session ends, and waits when only the connection dropped", async () => {
    const order: string[] = [];
    endMock.mockImplementation(async () => { order.push("end"); });
    saveNowMock.mockImplementation(() => { order.push("save"); });
    const ended = new FakeWs();
    handleWsConnection(ended as never, req() as never);
    await sendJson(ended, { type: "start_session", child: "Ila" });
    await sendJson(ended, { type: "end_session" });
    expect(saveNowMock).toHaveBeenCalledWith("ila", "session-1");
    expect(order).toEqual(["save", "end"]); // the scorecard, written as it ends, counts them
    const dropped = new FakeWs();
    handleWsConnection(dropped as never, req() as never);
    await sendJson(dropped, { type: "start_session", child: "Ila" });
    dropped.emit("close");
    await vi.waitFor(() => expect(saveUnlessBackMock).toHaveBeenCalledWith("ila", "session-1"));
    expect(saveNowMock).toHaveBeenCalledTimes(1);
  });
});
