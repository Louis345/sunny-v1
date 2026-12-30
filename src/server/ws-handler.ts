import { notePlaybackStarted } from "./companionDuplex";
import type { RawData, WebSocket } from "ws";
import { runWithUsageContext, type UsageContext } from "./usageContext";
import type { IncomingMessage } from "http";
import {
  handleMapSocketIframeCompanionEvent,
  registerMapSessionWebSocket,
} from "./map-coordinator";
import { createAudioGate } from "./audioGate";
import { SessionManager } from "./session-manager";
import {
  childIdFromSessionName,
  isValidWsSessionChild,
} from "../shared/childRegistry";
import type { ChildName } from "./session-triggers";
import { resolveSunnyRuntimeConfig } from "../shared/runtimeConfig";
import { getChildChart } from "../profiles/childChart";
import { setCompanionSpeechMuted } from "./companionItemHelp";
import { saveOpenTriesNow, saveOpenTriesUnlessSheReturns } from "./openTriesAtSessionEnd";

/** retryable: a retry can fix it (a provider or network failure while starting); the others need a grown-up (S7a). */
function formatSessionStartError(message: string): { code: string; message: string; retryable: boolean } {
  if (message.includes("DEEPGRAM_API_KEY")) {
    return {
      code: "voice_connection_unavailable",
      message: "Voice connection is having trouble. You can still type.",
      retryable: false,
    };
  }
  if (/homework cycle found/i.test(message)) {
    const hint = message.toLowerCase().includes("math")
      ? " Ingest math homework first (npm run sunny:ingest:homework -- --child=<childId> --domain=math)."
      : " Ingest homework for this child first.";
    return {
      code: "homework_precondition_missing",
      message: `${message}.${hint}`,
      retryable: false,
    };
  }
  return {
    code: "session_start_failed",
    message: message || "Voice session could not start. Please try again.",
    retryable: true,
  };
}

export function handleWsConnection(
  ws: WebSocket,
  req: IncomingMessage
): void {
  const ts = () => new Date().toISOString();
  const userAgent = req.headers?.["user-agent"];
  const usageContext: UsageContext = typeof userAgent === "string" && userAgent.trim() ? { userAgent: userAgent.trim().slice(0, 512) } : {};
  console.log(
    `  📡 [${ts()}] WebSocket connected from ${req.socket.remoteAddress}`
  );

  let session: SessionManager | null = null;
  let audioGate: ReturnType<typeof createAudioGate> | null = null;

  const onMessage = async (raw: RawData): Promise<void> => {
    let msg: { type?: string; child?: string; data?: string };
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      ws.send(JSON.stringify({ type: "error", message: "Invalid JSON" }));
      return;
    }

    switch (msg.type) {
      case "map_session_attach": {
        const body = msg as { childId?: string; sessionId?: string };
        const childId =
          typeof body.childId === "string"
            ? body.childId.trim()
            : typeof body.sessionId === "string"
              ? body.sessionId.trim()
              : "";
        if (!childId) {
          ws.send(
            JSON.stringify({ type: "error", fatal: true, message: "childId required" }),
          );
          return;
        }
        console.log("[ws-handler] map_session_attach for:", childId);
        registerMapSessionWebSocket(childId, ws);
        break;
      }

      case "map_iframe_companion_event": {
        if (handleMapSocketIframeCompanionEvent(ws, msg)) {
          break;
        }
        ws.send(
          JSON.stringify({
            type: "error",
            message:
              "map_iframe_companion_event requires prior map_session_attach on this socket",
          }),
        );
        break;
      }

      case "start_session": {
        const raw = msg as {
          child?: string;
          diagKiosk?: boolean;
          silentTts?: boolean;
          sttOnly?: boolean;
          homeworkId?: string;
        };
        const child = raw.child;
        const diagKiosk = raw.diagKiosk === true;
        const silentTts = raw.silentTts === true;
        const sttOnly = raw.sttOnly === true;
        const homeworkId = raw.homeworkId?.trim() || undefined;
        const validChild = typeof child === "string" && isValidWsSessionChild(child, diagKiosk);
        if (!validChild) {
          ws.send(
            JSON.stringify({ type: "error", fatal: true, message: "Invalid child name" })
          );
          return;
        }
        if (diagKiosk && child !== "creator") {
          ws.send(
            JSON.stringify({
              type: "error",
              fatal: true,
              message: "Creator / Diag kiosk requires child=creator (Charlotte + diagnostic prompt)",
            })
          );
          return;
        }
        if (session) {
          ws.send(
            JSON.stringify({
              type: "error",
              fatal: true,
              message: "Session already active",
            })
          );
          return;
        }
        const runtime = resolveSunnyRuntimeConfig(process.env);
        // The earned call's speech-only connection turns her voice into text; it is not homework (BUGS.md 2026-11-08).
        if (runtime.subject === "homework" && !diagKiosk && !sttOnly) {
          if (!homeworkId) {
            console.warn(
              ` 🎮 [session-launch] [assignment-validation] [rejected] child=${child} requested=missing`,
            );
            ws.send(JSON.stringify({
              type: "error",
              fatal: true,
              code: "homework_assignment_identity_required",
              message: "Choose a ready assignment before starting Sunny.",
            }));
            return;
          }
          const chartChildId = childIdFromSessionName(child);
          let chart: ReturnType<typeof getChildChart> | null = null;
          try {
            chart = chartChildId ? getChildChart(chartChildId) : null;
          } catch (error) {
            console.error(
              ` 🎮 [session-launch] [assignment-validation] [error] child=${chartChildId ?? child} reason=${error instanceof Error ? error.message : String(error)}`,
            );
            ws.send(JSON.stringify({
              type: "error",
              fatal: true,
              code: "homework_assignment_unavailable",
              message: "Sunny could not load that assignment. Return to the child picker.",
            }));
            return;
          }
          const plan = chart?.activeSessionPlan;
          const cycle = chart?.learningCycle;
          const requiresCanonicalCycle = plan?.domain === "math" || plan?.domain === "spelling";
          const cycleMatches = requiresCanonicalCycle
            ? cycle?.homeworkId === homeworkId && cycle?.domain === plan?.domain
            : !cycle || (cycle.homeworkId === homeworkId && cycle.domain === plan?.domain);
          const assignmentMatches =
            plan?.activeHomeworkId === homeworkId &&
            Boolean(plan?.adventureBoard) &&
            cycleMatches &&
            (!runtime.homeworkDomain || plan?.domain === runtime.homeworkDomain);
          if (!assignmentMatches) {
            console.warn(
              ` 🎮 [session-launch] [assignment-validation] [rejected] child=${chartChildId ?? child} requested=${homeworkId} plan=${plan?.activeHomeworkId ?? "none"} cycle=${cycle?.homeworkId ?? "none"}`,
            );
            ws.send(JSON.stringify({
              type: "error",
              fatal: true,
              code: "homework_assignment_identity_mismatch",
              message: "That assignment is no longer ready. Return to the child picker.",
            }));
            return;
          }
          console.log(
            ` 🎮 [session-launch] [assignment-validation] [accepted] child=${chartChildId} homework=${homeworkId} domain=${plan.domain}`,
          );
        }
        const sessionOptions =
          silentTts || sttOnly || homeworkId
            ? {
                ...(silentTts ? { silentTts: true as const } : {}),
                ...(sttOnly ? { sttOnly: true as const } : {}),
                ...(homeworkId ? { homeworkId } : {}),
              }
            : undefined;
        session = new SessionManager(ws, child as ChildName, diagKiosk, sessionOptions);
        setCompanionSpeechMuted(session.chartChildId, false, "session_start");
        try {
          await session.start();
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const formatted = formatSessionStartError(message);
          console.error(
            ` 🎮 [ws-handler] [start_session] [error] child=${child} reason=${message}`,
          );
          ws.send(
            JSON.stringify({
              type: "error",
              fatal: true,
              retryable: formatted.retryable,
              code: formatted.code,
              message: formatted.message,
            }),
          );
          session = null;
          audioGate = null;
          return;
        }
        audioGate = createAudioGate({
          sendAudio: (pcm) => {
            session?.receiveAudio(pcm);
          },
        });
        break;
      }

      case "set_mute": {
        if (!audioGate) return;
        const m = msg as { muted?: boolean };
        audioGate.setMute(m.muted === true);
        break;
      }

      case "companion_presence": {
        if (!session) return;
        const state = (msg as Record<string, unknown>).state;
        if (state === "collapsed" || state === "summoned") {
          session.setCompanionPresence(state, (msg as Record<string, unknown>).by === "tap" ? "tap" : "client");
        }
        break;
      }

      case "audio": {
        if (!session || !audioGate) return;
        const pcm = Buffer.from(msg.data ?? "", "base64");
        audioGate.receiveChunk(pcm);
        break;
      }

      case "barge_in": {
        if (!session) return;
        session.bargeIn();
        break;
      }

      case "end_session": {
        if (!session) return;
        saveOpenTriesNow(session.chartChildId, session.sessionId); // before the scorecard counts what was saved
        await session.end();
        session = null;
        audioGate = null;
        break;
      }

      case "canvas_done": {
        if (!session) return;
        session.canvasDone(msg as unknown as Record<string, unknown>);
        break;
      }

      case "playback_done": {
        if (!session) return;
        session.playbackDone(msg as unknown as Record<string, unknown>);
        break;
      }

      case "client_audio_status": {
        if (!session) return;
        // S10: a mute press was only in the session trace; it must be in the server log too.
        if ((msg as Record<string, unknown>).event === "companion_speech_mute") {
          console.log(` 🎮 [client-audio] [companion_speech_mute] [${(msg as Record<string, unknown>).muted ? "on" : "off"}]`);
          setCompanionSpeechMuted(session.chartChildId, (msg as Record<string, unknown>).muted === true, String((msg as Record<string, unknown>).reason ?? "mute_button"));
          if ((msg as Record<string, unknown>).muted === true) session.stopReplyForMute?.();
        }
        if ((msg as Record<string, unknown>).event === "playback_started") notePlaybackStarted(session, (msg as Record<string, unknown>).requestId);
        session.recordDebugEvent("client_audio", "status", {
          event: (msg as Record<string, unknown>).event,
          requestId: (msg as Record<string, unknown>).requestId,
          itemId: (msg as Record<string, unknown>).itemId,
          muted: (msg as Record<string, unknown>).muted,
          speaking: (msg as Record<string, unknown>).speaking,
          reason: (msg as Record<string, unknown>).reason,
          message: (msg as Record<string, unknown>).message,
          textLength: (msg as Record<string, unknown>).textLength,
        });
        break;
      }

      case "test_transcript": {
        if (!session) return;
        const text = (msg as Record<string, string>).text;
        if (text) session.injectTranscript(text);
        break;
      }

      case "worksheet_answer": {
        if (!session) return;
        session.receiveWorksheetAnswer(
          msg as unknown as {
            problemId?: string;
            fieldId?: string;
            value?: string;
          },
        );
        break;
      }

      case "game_event": {
        if (!session) return;
        const raw = msg as { event?: unknown };
        const ev = raw.event;
        if (ev && typeof ev === "object") {
          session.handleGameEvent(ev as Record<string, unknown>);
        }
        break;
      }

      case "screen_report": {
        if (!session) return;
        session.updateScreenReport((msg as { report?: unknown }).report);
        break;
      }

      case "game_state_update": {
        if (!session) return;
        const { type, ...payload } = msg as Record<string, unknown>;
        session.handleGameEvent({
          type: "game_state_update",
          ...payload,
        });
        break;
      }

      case "locked_node_tap": {
        if (!session) return;
        const payload = msg as Record<string, unknown>;
        session.handleGameEvent({
          type: "game_state_update",
          game: "adventure-map",
          phase: "locked_node_tap",
          childId: payload.childId,
          nodeId: payload.nodeId,
          nodeType: payload.nodeType,
          currentUnlockedNodeId: payload.currentUnlockedNodeId,
          // Steering audit 2026-12-13: a fact for her companion, not a script; whether and what to say is hers.
          instruction:
            "She tapped a stop on her map that is still locked; it will not open from this tap. It opens after the stop that is open now. Whether you say anything about it, and what, is yours.",
        });
        break;
      }

      case "reward_drop": {
        // The board names the chest she opened; the session reads what it held from her saved plan.
        const drop = msg as { homeworkId?: unknown; nodeId?: unknown };
        if (!session || typeof drop.homeworkId !== "string" || typeof drop.nodeId !== "string") return;
        session.reactToRewardDrop({ homeworkId: drop.homeworkId, nodeId: drop.nodeId }).catch((error: unknown) => {
          console.error(" 🎮 [rewards] [drop-reaction] [failed]", error);
        });
        break;
      }

      case "companion_care_event": {
        if (!session) {
          console.log("  🎮 [companion-care] live event skipped no active session");
          return;
        }
        const { type, ...event } = msg as Record<string, unknown>;
        session.handleGameEvent({
          type: "companion_care_event",
          ...event,
        });
        break;
      }

      case "tool_call": {
        if (!session) return;
        const m = msg as Record<string, unknown>;
        const tool = String(m.tool ?? "");
        const args = (m.args ?? {}) as Record<string, unknown>;
        session.applyClientToolCall(tool, args);
        break;
      }

      case "canvas_show": {
        if (!session) return;
        const m = msg as Record<string, unknown>;
        const { type: _wireType, canvasType, ...rest } = m;
        session.applyClientToolCall("canvasShow", {
          ...rest,
          type: typeof canvasType === "string" ? canvasType : rest.type,
        });
        break;
      }

      case "reading_progress": {
        if (!session) return;
        session.receiveReadingProgress(msg as Record<string, unknown>);
        break;
      }

      case "word_radar_complete": {
        if (!session) return;
        session.receiveWordRadarComplete(msg as Record<string, unknown>);
        break;
      }

      case "pronunciation_complete": {
        if (!session) return;
        session.receivePronunciationComplete(msg as Record<string, unknown>);
        break;
      }

      case "screenshot_response": {
        if (!session) return;
        const sr = msg as { data?: string | null };
        session.receiveScreenshot(
          typeof sr.data === "string" ? sr.data : null,
        );
        break;
      }

      default:
        ws.send(
          JSON.stringify({
            type: "error",
            fatal: false,
            message: `Unknown type: ${msg.type}`,
          })
        );
    }
  };

  // One failed message costs that message, never the kiosk: an async listener's throw is an
  // unhandled rejection, and Node exits on those (BUGS.md 2026-11-07).
  ws.on("message", async (raw: RawData) => {
    try {
      // Contract 70: everything this connection does is attributed to its browser, and later to its session and child.
      await runWithUsageContext(usageContext, () => onMessage(raw));
    } catch (error) {
      let type = "unknown";
      try { type = String((JSON.parse(raw.toString()) as { type?: unknown }).type ?? "unknown"); } catch { /* already logged as invalid JSON */ }
      console.error(` 🎮 [ws] [message] [failed] type=${type}`, error);
      ws.send(JSON.stringify({ type: "error", fatal: false, message: "Something went wrong. Keep going." }));
    }
  });

  ws.on("close", async () => {
    console.log(`  📡 [${ts()}] WebSocket disconnected`);
    if (session) {
      await session.end().catch(console.error);
      saveOpenTriesUnlessSheReturns(session.chartChildId, session.sessionId);
      session = null;
      audioGate = null;
    }
  });

  ws.on("error", (err) => {
    console.error(`  📡 [${ts()}] WebSocket error:`, err.message);
  });
}
