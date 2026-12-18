import { SUBJECT_DOOR_OPENED_EVENT } from "../utils/subjectDoorEvents";
import {
  useState,
  useRef,
  useCallback,
  useEffect,
  type MutableRefObject,
  type RefObject,
} from "react";
import {
  applyBlackboardMessage,
  clearedBlackboardState,
} from "../../../src/shared/canvasBlackboardSync";
import type {
  OverlayField,
  WorksheetInteractionMode,
} from "../../../src/server/assignment-player";
import { TEACHING_TOOLS, REWARD_GAMES } from "../../../src/server/games/registry";
import {
  DEFAULT_READING_CANVAS_PREFERENCES,
  type ReadingCanvasPreferences,
} from "../../../src/shared/readingCanvasPreferences";
import type { CompanionCommand } from "../../../src/shared/companions/companionContract";
import type { CompanionEventPayload } from "../../../src/shared/companionTypes";
import { gameIframeRef } from "../components/Canvas";
import { captureKioskScreenshotPngBase64 } from "../utils/gameScreenshotCapture";
import { shouldRenderTeachingContent } from "../utils/canvasLayout";
import {
  ensurePlaybackAnalyser,
  resetAudioAnalyser,
} from "../utils/audioAnalyser";
import { isKaraokeReadingAssistSilence } from "./karaokeAssistSilence";
import {
  shouldAcknowledgeAudioPlayback,
} from "../../../src/shared/flushBuffer";
import { mapNodeSessionAudioFlags } from "../../../src/shared/mapNodeSessionAudio";
import { resolveSunnyRuntimeConfig } from "../../../src/shared/runtimeConfig";
import type { ChildProgressionSnapshot } from "../../../src/engine/progression";
import { createPlaybackWatchdog } from "../utils/playbackWatchdog";
import { createActionOutbox } from "../utils/actionOutbox";
import { MIC_FRAME_SAMPLES, framesFor } from "../utils/micFrames";
import { voiceFloor } from "../utils/voiceFloor";

type GameMode = keyof typeof TEACHING_TOOLS | keyof typeof REWARD_GAMES;

const GAME_MODES = new Set<string>([
  ...Object.keys(TEACHING_TOOLS),
  ...Object.keys(REWARD_GAMES),
]) as ReadonlySet<string>;

const REWARD_GAME_MODES = new Set(Object.keys(REWARD_GAMES));

const BASE_CANVAS_MODES = [
  "idle",
  "teaching",
  "worksheet_pdf",
  "reward",
  "riddle",
  "championship",
  "place_value",
  "spelling",
  "karaoke",
  "pronunciation",
  "sound_box",
  "clock",
  "score_meter",
] as const;

type CanvasStateMode = (typeof BASE_CANVAS_MODES)[number] | GameMode;

const VALID_CANVAS_MODES: CanvasStateMode[] = [
  ...BASE_CANVAS_MODES,
  ...Array.from(GAME_MODES),
] as CanvasStateMode[];

// --- Helpers ---

/** Post a message to the Word Builder / game iframe via the stable module-level ref.
 *  Falls back to a 500ms retry if the iframe hasn't mounted yet. */
function sendToIframe(data: unknown): void {
  const iframe = gameIframeRef?.current;
  if (iframe?.contentWindow) {
    iframe.contentWindow.postMessage(data, "*");
    return;
  }
  // Retry once after 500ms if not mounted yet
  setTimeout(() => {
    gameIframeRef?.current?.contentWindow?.postMessage(data, "*");
  }, 500);
}

// --- Types ---

interface CompanionConfig {
  childName: string;
  companionName: string;
  emoji: string;
  accentColor: string;
  accentBg: string;
  voiceId: string;
  openingLine: string;
  goodbye: string;
}

interface RewardEvent {
  rewardStyle: "flash" | "takeover" | "none";
  svg?: string;
  lottieData?: Record<string, unknown>;
  label?: string;
  displayDuration_ms: number;
}

interface PlaceValueData {
  operandA: number;
  operandB: number;
  operation?: "addition" | "subtraction";
  layout?: "expanded" | "column";
  activeColumn?: "hundreds" | "tens" | "ones";
  scaffoldLevel?: "full" | "partial" | "minimal" | "hint";
  revealedColumns?: Array<"hundreds" | "tens" | "ones">;
}

const WORD_PLAYBACK_WARNING = "I couldn't play that word. Tap Hear the word again.";

export interface BlackboardState {
  gesture: "flash" | "reveal" | "mask" | "clear" | null;
  word?: string;
  maskedWord?: string;
  duration?: number;
  flashKey?: number;
}

interface CanvasState {
  mode: CanvasStateMode;
  canvasRevision?: number;
  svg?: string;
  lottieData?: Record<string, unknown>;
  label?: string;
  content?: string;
  phonemeBoxes?: { position: string; value: string; highlighted: boolean }[];
  pendingAnswer?: string;
  animationKey?: number;
  placeValueData?: PlaceValueData;
  spellingWord?: string;
  spellingRevealed?: string[];
  showWord?: "hidden" | "hint" | "always";
  compoundBreak?: number;
  streakCount?: number;
  personalBest?: number;
  gameUrl?: string;
  gameWord?: string;
  gamePlayerName?: string;
  wordBuilderRound?: number;
  wordBuilderMode?: string;
  rewardGameConfig?: Record<string, unknown>;
  pdfAssetUrl?: string;
  pdfPage?: number;
  pdfPageWidth?: number;
  pdfPageHeight?: number;
  activeProblemId?: string;
  activeFieldId?: string;
  overlayFields?: OverlayField[];
  interactionMode?: WorksheetInteractionMode;
  clockHour?: number;
  clockMinute?: number;
  clockDisplay?: string;
  /** Reading / karaoke — ordered tokens for highlight UI */
  karaokeWords?: string[];
  /** Pronunciation belt — word list from server */
  pronunciationWords?: string[];
  storyTitle?: string;
  backgroundImageUrl?: string;
}

type SessionPhase = "picker" | "connecting" | "active" | "ended";

type SessionStartRequest = {
  child: string;
  diagKiosk: boolean;
  silentTts: boolean;
  sttOnly: boolean;
  homeworkId?: string;
};

const SESSION_RECONNECT_DELAYS_MS = [250, 500, 1000] as const;

interface SessionState {
  voiceSessionId: string | null;
  phase: SessionPhase;
  childName: string | null;
  companion: CompanionConfig | null;
  companionText: string;
  interimTranscript: string;
  gameTranscript: string;
  canvas: CanvasState;
  blackboard: BlackboardState;
  correctStreak: number;
  sessionPhase: string;
  sessionState: string;
  sessionType: string;
  canvasOwner: string;
  reward: RewardEvent | null;
  error: string | null;
  errorFatal: boolean;
  /** The server refused the session (fatal: true); retrying cannot help, a grown-up must fix it. */
  errorNeedsGrownUp: boolean;
  warning: string | null;
  microphoneAvailable: boolean | null;
  loadingMessage: string | null;
  /** Server sets true when DEBUG_CLAUDE — show canvas test overlay off localhost if needed */
  debugMode: boolean;
  /** Karaoke / reading UI — from session_context + learning_profile */
  readingCanvas: ReadingCanvasPreferences;
  /** Optional Grok illustration after karaoke complete — diagnostics/reading polish */
  storyImageLoading: boolean;
  storyImageUrl: string | null;
  storyImageFailed: boolean;
  /** Voice WebSocket `companion_event` payloads (merged with map in App). */
  companionEvents: CompanionEventPayload[];
  /** Voice WebSocket `companion_command` messages (merged with map in App). */
  companionCommands: CompanionCommand[];
  /** After `reading_progress` event=complete — companion UI leaves minimized reading layout. */
  karaokeStoryComplete: boolean;
  /** True when server confirms creator diag game session registration. */
  diagGameSessionReady: boolean;
  /** True after backend startup finishes (tts prime + stt connect). */
  sessionBootReady: boolean;
  /** First ElevenLabs PCM chunk after this session — used with map loading curtain. */
  firstAudioChunkReceived: boolean;
  /** Host-controlled activity companion presentation. */
  companionPresence: "collapsed" | "summoned";
  /** Server-owned progression snapshot used by read-only level UI. */
  progression: ChildProgressionSnapshot | null;
}

function isMathCanvas(content: string | undefined): boolean {
  if (!content) return false;
  return /[\d]+\s*([+\-×÷])\s*[\d]+/.test(content);
}

// Only show a transcript as a pending answer if it looks like a number.
// Prevents random speech ("of told me a little bit") from rendering
// as green text on the math canvas at 8rem.
function looksLikeNumber(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (/^\d+$/.test(t)) return true;
  const numberWords = /^(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|and|\s)+$/i;
  return numberWords.test(t);
}

/**
 * New karaoke `canvas_draw` → reset story illustration state for the next story.
 * Non-karaoke / non-idle modes clear overlay (worksheet, games, …).
 */
function storyIllustrationPatch(
  s: SessionState,
  mode: CanvasState["mode"],
  nextAnimationKey: number,
): Pick<SessionState, "storyImageLoading" | "storyImageUrl" | "storyImageFailed"> {
  if (mode !== "karaoke" && mode !== "idle") {
    return { storyImageLoading: false, storyImageUrl: null, storyImageFailed: false };
  }
  if (mode === "karaoke") {
    const prev = s.canvas.animationKey ?? 0;
    if (nextAnimationKey !== prev) {
      return { storyImageLoading: false, storyImageUrl: null, storyImageFailed: false };
    }
  }
  return {
    storyImageLoading: s.storyImageLoading,
    storyImageUrl: s.storyImageUrl,
    storyImageFailed: s.storyImageFailed,
  };
}

const SILENT_MIC_DURATION_MS = 12000;
const MICROPHONE_OPEN_TIMEOUT_MS = 5000;
const AUDIBLE_MIC_RMS_THRESHOLD = 0.003;
/** About 0.77 s of audible input confirms the mic works (was 3 × 256 ms frames). */
const AUDIBLE_MIC_FRAME_CONFIRMATION = framesFor(768);

function isVirtualMicrophoneLabel(label: string): boolean {
  return /\b(blackhole|virtual|loopback|soundflower|vb-audio|voicemeeter|aggregate)\b/i.test(label);
}

function isBuiltInMicrophoneLabel(label: string): boolean {
  return /\b(built[- ]?in|internal)\b|macbook.*microphone/i.test(label);
}

const MICROPHONE_CONSTRAINTS: MediaTrackConstraints = {
  channelCount: 1,
  sampleRate: 16000,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

async function openMicrophoneWithTimeout(
  constraints: MediaStreamConstraints,
): Promise<MediaStream> {
  let timedOut = false;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const request = navigator.mediaDevices.getUserMedia(constraints).then((stream) => {
    if (timedOut) {
      stream.getTracks().forEach((track) => track.stop());
      throw new Error("microphone_open_timed_out");
    }
    return stream;
  });
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      reject(new Error("microphone_open_timed_out"));
    }, MICROPHONE_OPEN_TIMEOUT_MS);
  });
  try {
    return await Promise.race([request, timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function ensureAudioContextRunning(ctx: AudioContext): Promise<void> {
  if (ctx.state === "running") return;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      ctx.resume(),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error("audio_context_resume_timeout")),
          1_200,
        );
      }),
    ]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
  const resumedState = ctx.state as AudioContextState;
  if (resumedState !== "running") {
    throw new Error(`audio_context_${resumedState}`);
  }
}

async function openPreferredMicrophoneStream(): Promise<{
  stream: MediaStream;
  recoveredFrom: string | null;
}> {
  const initialStream = await openMicrophoneWithTimeout({
    audio: MICROPHONE_CONSTRAINTS,
  });
  const initialTrack = initialStream.getAudioTracks()[0];
  const initialLabel = initialTrack?.label?.trim() || "selected microphone";
  if (
    !isVirtualMicrophoneLabel(initialLabel) ||
    typeof navigator.mediaDevices.enumerateDevices !== "function"
  ) {
    return { stream: initialStream, recoveredFrom: null };
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  const builtIn = devices.find(
    (device) =>
      device.kind === "audioinput" &&
      Boolean(device.deviceId) &&
      isBuiltInMicrophoneLabel(device.label) &&
      !isVirtualMicrophoneLabel(device.label),
  );
  if (!builtIn) return { stream: initialStream, recoveredFrom: null };

  try {
    const recoveredStream = await openMicrophoneWithTimeout({
      audio: {
        ...MICROPHONE_CONSTRAINTS,
        deviceId: { exact: builtIn.deviceId },
      },
    });
    initialStream.getTracks().forEach((track) => track.stop());
    return { stream: recoveredStream, recoveredFrom: initialLabel };
  } catch (err) {
    console.warn(
      ` 🎮 [session-microphone] [recovery] [failed] from=${initialLabel} to=${builtIn.label}`,
      err,
    );
    return { stream: initialStream, recoveredFrom: null };
  }
}

function micDeniedCanContinue(): boolean {
  if (typeof window !== "undefined") {
    const preview = new URLSearchParams(window.location.search).get("preview");
    if (preview === "free" || preview === "go-live") return true;
  }
  const runtime = resolveSunnyRuntimeConfig(import.meta.env as Record<string, string>);
  return runtime.subject === "homework" || runtime.previewMode !== "off" || runtime.voiceMode !== "normal";
}

function storyImageWatchdogMs(): number {
  if (typeof window !== "undefined") {
    const preview = new URLSearchParams(window.location.search).get("preview");
    if (preview === "free") return 20000;
  }
  const runtime = resolveSunnyRuntimeConfig(import.meta.env as Record<string, string>);
  if (runtime.previewMode === "free") return 20000;
  return 75000;
}

function urlWantsBrowserTts(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("tts") === "browser";
  } catch {
    return false;
  }
}

export type UseSessionOptions = {
  /** Adventure-map game iframe; preferred target for server-driven screenshots. */
  adventureGameIframeRef?: RefObject<HTMLIFrameElement | null>;
  /** Kept for App compatibility; companion PCM playback is no longer gated by the curtain. */
  gateCompanionAudioUntilCurtainRef?: MutableRefObject<boolean>;
};

export function useSession(options?: UseSessionOptions) {
  const wsRef = useRef<WebSocket | null>(null);
  const micContextRef = useRef<AudioContext | null>(null);
  const playContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const audioQueueRef = useRef<ArrayBuffer[]>([]);
  const isPlayingRef = useRef(false);
  const currentSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const analyserNodeRef = useRef<AnalyserNode | null>(null);
  const serverDoneRef = useRef(false);
  const playbackEpochRef = useRef(0);
  const activePlaybackRequestIdRef = useRef<string | null>(null);
  const playbackMeasuredRequestRef = useRef<string | null>(null);
  const completedPlaybackRef = useRef(false);
  const playbackCanceledRef = useRef(false);
  const cancelPlayback = useCallback(() => {
    playbackEpochRef.current += 1;
    playbackCanceledRef.current = true;
    audioQueueRef.current = [];
    isPlayingRef.current = false;
    voiceFloor.companionEnded();
    serverDoneRef.current = false;
    activePlaybackRequestIdRef.current = null;
    completedPlaybackRef.current = false;
    playbackRequestIdRef.current = null;
    playbackItemIdRef.current = null;
    playbackRequiresAudioRef.current = false;
    activityNarrationPendingRef.current = false;
    receivedAudioFramesRef.current = 0;
    playedAudioFramesRef.current = 0;
    if (currentSourceRef.current) {
      currentSourceRef.current.onended = null;
      try { currentSourceRef.current.stop(); } catch { /* already stopped */ }
      currentSourceRef.current = null;
    }
  }, []);
  const playbackRequiresAudioRef = useRef(false);
  const playbackRequestIdRef = useRef<string | null>(null);
  const playbackItemIdRef = useRef<string | null>(null);
  const activityNarrationPendingRef = useRef(false);
  const actionOutboxRef = useRef(createActionOutbox());
  // If speech starts and nothing is heard for 15 s, release it so the microphone can never stay closed.
  const playbackWatchdogRef = useRef(createPlaybackWatchdog(15_000, (requestId) => {
    if (activePlaybackRequestIdRef.current !== requestId || completedPlaybackRef.current) return;
    // Audio that already arrived is still being played: that is speech, not a stuck lock.
    if (isPlayingRef.current || audioQueueRef.current.length > 0) { playbackWatchdogRef.current.arm(requestId); return; }
    console.warn(` 🎮 [session-audio] [playback] [watchdog-released] request=${requestId}`);
    serverDoneRef.current = true;
    finalizePlaybackRef.current();
  }));
  const receivedAudioFramesRef = useRef(0);
  const playedAudioFramesRef = useRef(0);
  const finalizePlaybackRef = useRef<() => void>(() => {});
  const debugBrowserTtsRef = useRef(false);
  const browserTtsAccumRef = useRef("");
  const browserTtsDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const storyImageWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionStartPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sessionStartTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionReconnectAttemptRef = useRef(0);
  const reconnectHandshakePendingRef = useRef(false);
  const sessionStartRequestRef = useRef<SessionStartRequest | null>(null);
  const deferredUnmountCleanupRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionChildIdRef = useRef<string | null>(null);
  const micInputLabelRef = useRef("selected microphone");
  const micSilentDurationMsRef = useRef(0);
  const micAudibleFramesRef = useRef(0);
  const micInputConfirmedRef = useRef(false);
  const micTranscriptConfirmedRef = useRef(false);
  const micSilentWarningRef = useRef<string | null>(null);
  const micSetupWarningRef = useRef<string | null>(null);

  const [state, setState] = useState<SessionState>({
    voiceSessionId: null,
    phase: "picker",
    childName: null,
    companion: null,
    companionText: "",
    interimTranscript: "",
    gameTranscript: "",
    canvas: { mode: "idle" },
    blackboard: { gesture: null },
    correctStreak: 0,
    sessionPhase: "warmup",
    sessionState: "IDLE",
    sessionType: "freeform",
    canvasOwner: "companion",
    reward: null,
    error: null,
    errorFatal: false,
    errorNeedsGrownUp: false,
    warning: null,
    microphoneAvailable: null,
    loadingMessage: null,
    debugMode: false,
    readingCanvas: DEFAULT_READING_CANVAS_PREFERENCES,
    storyImageLoading: false,
    storyImageUrl: null,
    storyImageFailed: false,
    companionEvents: [],
    companionCommands: [],
    karaokeStoryComplete: false,
    diagGameSessionReady: false,
    sessionBootReady: false,
    firstAudioChunkReceived: false,
    companionPresence: "collapsed",
    progression: null,
  });

  const sessionStateRef = useRef(state);
  sessionStateRef.current = state;

  const [micMuted, setMicMuted] = useState(false);
  const micMutedRef = useRef(false);
  micMutedRef.current = micMuted;
  const [ttsMuted, setTtsMuted] = useState(false);
  const ttsMutedRef = useRef(false);
  ttsMutedRef.current = ttsMuted;
  const [companionSpeechMuted, setCompanionSpeechMuted] = useState(false);
  const companionSpeechMutedRef = useRef(false);
  companionSpeechMutedRef.current = companionSpeechMuted;
  const [mapNodeType, setMapNodeType] = useState<string | null>(null);
  const registerMapNodeType = useCallback((t: string | null) => {
    setMapNodeType(t);
  }, []);

  // --- Refs for handler to avoid stale closure ---
  const setStateRef = useRef(setState);
  setStateRef.current = setState;

  const sendMessageRef = useRef<(type: string, payload?: Record<string, unknown>) => void>(() => {});
  // The kiosk's latest report of what the child sees; sent only to a confirmed session, and again after reconnects.
  const latestScreenReportRef = useRef<Record<string, unknown> | null>(null);
  const screenSessionConfirmedRef = useRef(false);
  const startMicRef = useRef<() => void>(() => {});
  const stopMicRef = useRef<() => void>(() => {});
  const adventureGameIframeSourceRef = useRef(options?.adventureGameIframeRef ?? null);
  adventureGameIframeSourceRef.current = options?.adventureGameIframeRef ?? null;

  const playNextChunkRunnerRef = useRef<() => Promise<void>>(async () => {});

  function primePlaybackAudioContext() {
    if (typeof window === "undefined") return;
    try {
      if (!playContextRef.current || playContextRef.current.state === "closed") {
        playContextRef.current = new AudioContext({ sampleRate: 24000 });
      }
      if (playContextRef.current.state === "suspended") {
        void playContextRef.current.resume().catch((err) => {
          console.warn(" 🎮 [session-audio] [playback-prime] [failed]", err);
        });
      }
    } catch (err) {
      console.warn("PCM playback audio context prime failed:", err);
    }
  }

  // --- WebSocket connection ---

  const sendMessage = useCallback((type: string, payload: Record<string, unknown> = {}) => {
    if (type === "reading_progress" && payload.event === "complete") {
      if (storyImageWatchdogRef.current) {
        clearTimeout(storyImageWatchdogRef.current);
      }
      storyImageWatchdogRef.current = setTimeout(() => {
        setStateRef.current((s) =>
          s.storyImageLoading
            ? { ...s, storyImageLoading: false, storyImageFailed: true }
            : s,
        );
        storyImageWatchdogRef.current = null;
      }, storyImageWatchdogMs());
      setStateRef.current((s) => ({
        ...s,
        karaokeStoryComplete: true,
        storyImageLoading: true,
        storyImageUrl: null,
        storyImageFailed: false,
      }));
    }
    const normalizedPayload =
      type === "canvas_show" && typeof payload.type === "string"
        ? { ...payload, canvasType: payload.type }
        : payload;
    // Put envelope `type` last so canvas payloads (e.g. NODE_REGISTRY.karaoke with type:karaoke)
    // cannot overwrite the wire message kind — fixes server "Unknown type: karaoke" on canvas_show.
    const delivered = actionOutboxRef.current.deliver(type, normalizedPayload, wsRef.current?.readyState === WebSocket.OPEN,
      message => wsRef.current?.send(JSON.stringify(message)));
    const gameEvent = payload.event as { type?: unknown } | undefined;
    // Only a tap that actually reached Sunny may make the browser wait for the word.
    if (delivered === "sent" && type === "game_event" && gameEvent?.type === "narration_request") {
      activityNarrationPendingRef.current = true;
      console.log(" 🎮 [session-audio] [activity-narration] [requested]");
    }
  }, []);

  sendMessageRef.current = sendMessage;

  const reportScreen = useCallback((report: Record<string, unknown>) => {
    latestScreenReportRef.current = report;
    if (!screenSessionConfirmedRef.current || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: "screen_report", report }));
    console.log(` 🎮 [screen] [report] [sent] screen=${String(report.screen)}`);
  }, []);
  finalizePlaybackRef.current = () => {
    if (!serverDoneRef.current) return;
    if (isPlayingRef.current) return;
    if (audioQueueRef.current.length > 0) return;
    if (currentSourceRef.current) return;

    const requiresAudio = playbackRequiresAudioRef.current;
    const playbackConfirmed = shouldAcknowledgeAudioPlayback({
      requiresAudio: playbackRequiresAudioRef.current,
      receivedAudioFrames: receivedAudioFramesRef.current,
      playedAudioFrames: playedAudioFramesRef.current,
    });
    serverDoneRef.current = false;
    completedPlaybackRef.current = Boolean(activePlaybackRequestIdRef.current);
    const playbackIdentity = {
      ...(playbackRequestIdRef.current ? { requestId: playbackRequestIdRef.current } : {}),
      ...(playbackItemIdRef.current ? { itemId: playbackItemIdRef.current } : {}),
    };
    playbackRequestIdRef.current = null;
    playbackItemIdRef.current = null;
    activityNarrationPendingRef.current = false;
    playbackRequiresAudioRef.current = false;
    receivedAudioFramesRef.current = 0;
    playedAudioFramesRef.current = 0;
    if (!playbackConfirmed) {
      setStateRef.current((s) => ({
        ...s,
        warning: WORD_PLAYBACK_WARNING,
      }));
      sendMessageRef.current("client_audio_status", {
        event: "playback_not_confirmed",
        reason: "required_audio_not_fully_played",
      });
      sendMessageRef.current("playback_done", {
        audible: false,
        reason: "required_audio_not_fully_played",
        ...playbackIdentity,
      });
      return;
    }
    if (requiresAudio) {
      setStateRef.current(s => s.warning === WORD_PLAYBACK_WARNING ? { ...s, warning: null } : s);
      console.log(` 🎮 [session-audio] [word-playback] [confirmed] request=${playbackIdentity.requestId ?? "unowned"}`);
    }
    sendMessageRef.current("playback_done", { audible: true, ...playbackIdentity });
  };

  const armSessionHandshakeTimeout = useCallback((ws: WebSocket) => {
    if (sessionStartTimeoutRef.current) clearTimeout(sessionStartTimeoutRef.current);
    sessionStartTimeoutRef.current = setTimeout(() => {
      sessionStartTimeoutRef.current = null;
      if (wsRef.current !== ws || sessionStateRef.current.phase === "active") return;
      console.warn(
        ` 🎮 [session-connection] [handshake] [timeout] attempt=${sessionReconnectAttemptRef.current}/${SESSION_RECONNECT_DELAYS_MS.length}`,
      );
      setStateRef.current((s) => ({
        ...s,
        phase: "connecting",
        warning: "Sunny connected but did not finish starting. Reconnecting…",
      }));
      ws.close();
    }, 10_000);
  }, []);

  const connect = useCallback(() => {
    if (
      wsRef.current?.readyState === WebSocket.CONNECTING ||
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      return;
    }
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    screenSessionConfirmedRef.current = false;
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      if (!reconnectHandshakePendingRef.current) return;
      if (sessionStartPollRef.current) {
        clearInterval(sessionStartPollRef.current);
        sessionStartPollRef.current = null;
      }
      const request = sessionStartRequestRef.current;
      if (!request) return;
      console.log(
        ` 🎮 [session-connection] [reconnect] [handshake] attempt=${sessionReconnectAttemptRef.current}/${SESSION_RECONNECT_DELAYS_MS.length}`,
      );
      sendMessageRef.current("start_session", {
        child: request.child,
        ...(request.diagKiosk ? { diagKiosk: true } : {}),
        ...(request.silentTts ? { silentTts: true } : {}),
        ...(request.sttOnly ? { sttOnly: true } : {}),
        ...(request.homeworkId ? { homeworkId: request.homeworkId } : {}),
      });
      armSessionHandshakeTimeout(ws);
      if (!mediaStreamRef.current) startMicRef.current();
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      handleServerMessage(msg, setStateRef, stopMicRef);
    };

    ws.onerror = () => {
      if (sessionStartRequestRef.current) {
        console.warn(" 🎮 [session-connection] [socket] [error] awaiting-close");
        setStateRef.current((s) => ({
          ...s,
          warning: "Sunny lost connection. Reconnecting…",
        }));
        return;
      }
      setStateRef.current((s) => ({ ...s, error: "Connection lost", errorFatal: true, errorNeedsGrownUp: false, warning: null }));
    };

    ws.onclose = () => {
      if (wsRef.current === ws) {
        wsRef.current = null;
        if (sessionStartTimeoutRef.current) {
          clearTimeout(sessionStartTimeoutRef.current);
          sessionStartTimeoutRef.current = null;
        }
      }
      const request = sessionStartRequestRef.current;
      if (!request || sessionStateRef.current.phase === "picker" || sessionStateRef.current.phase === "ended") return;
      if (sessionReconnectTimerRef.current) return;
      if (sessionReconnectAttemptRef.current >= SESSION_RECONNECT_DELAYS_MS.length) {
        reconnectHandshakePendingRef.current = false;
        sessionStartRequestRef.current = null;
        console.error(` 🎮 [session-connection] [reconnect] [exhausted] attempts=${SESSION_RECONNECT_DELAYS_MS.length}`);
        setStateRef.current((s) => ({
          ...s,
          error: "Connection lost after three reconnect attempts",
          errorFatal: true,
          errorNeedsGrownUp: false,
          warning: null,
          phase: "picker",
        }));
        return;
      }
      const attempt = sessionReconnectAttemptRef.current + 1;
      sessionReconnectAttemptRef.current = attempt;
      reconnectHandshakePendingRef.current = true;
      const delayMs = SESSION_RECONNECT_DELAYS_MS[attempt - 1];
      console.warn(` 🎮 [session-connection] [reconnect] [scheduled] attempt=${attempt}/${SESSION_RECONNECT_DELAYS_MS.length} delayMs=${delayMs}`);
      setStateRef.current((s) => ({
        ...s,
        phase: "connecting",
        error: null,
        errorFatal: false,
        warning: "Sunny lost connection. Reconnecting…",
      }));
      sessionReconnectTimerRef.current = setTimeout(() => {
        sessionReconnectTimerRef.current = null;
        connect();
      }, delayMs);
    };
  }, [armSessionHandshakeTimeout]);

  // --- Handle server messages ---

  function handleServerMessage(
    msg: Record<string, unknown>,
    setStateRef: React.MutableRefObject<typeof setState>,
    stopMicRef: React.MutableRefObject<() => void>
  ) {
    const confirmRecognizedSpeech = (text: string) => {
      if (!text.trim() || micTranscriptConfirmedRef.current) return;
      micTranscriptConfirmedRef.current = true;
      const setupWarning = micSetupWarningRef.current;
      const silentWarning = micSilentWarningRef.current;
      micSetupWarningRef.current = null;
      micSilentWarningRef.current = null;
      console.log(
        ` 🎮 [session-microphone] [speech] [recognized] input=${micInputLabelRef.current}`,
      );
      sendMessageRef.current("client_audio_status", {
        event: "speech_recognized",
        reason: micInputLabelRef.current,
        message: "Audible speech reached Sunny's recognizer.",
      });
      setStateRef.current((s) => ({
        ...s,
        microphoneAvailable: true,
        warning:
          s.warning === setupWarning || s.warning === silentWarning
            ? null
            : s.warning,
      }));
    };
    switch (msg.type) {
      case "screenshot_request": {
        void (async () => {
          const sendShot = (data: string | null) => {
            if (wsRef.current?.readyState === WebSocket.OPEN) {
              wsRef.current.send(
                JSON.stringify({ type: "screenshot_response", data }),
              );
            }
          };
          try {
            const { default: html2canvas } = await import("html2canvas");
            const adventureEl =
              adventureGameIframeSourceRef.current?.current ?? null;
            const data = await captureKioskScreenshotPngBase64({
              adventureIframe: adventureEl,
              canvasIframe: gameIframeRef?.current ?? null,
              documentBody: document.body,
              html2canvas,
            });
            sendShot(data);
          } catch (err) {
            console.error("  🎮 [useSession] screenshot_request capture failed", err);
            sendShot(null);
          }
        })();
        break;
      }

      case "session_started": {
        reconnectHandshakePendingRef.current = false;
        screenSessionConfirmedRef.current = true;
        if (latestScreenReportRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "screen_report", report: latestScreenReportRef.current }));
          console.log(` 🎮 [screen] [report] [resent] screen=${String(latestScreenReportRef.current.screen)}`);
        }
        {
          // A Hear word tap made while reconnecting is resent now that Sunny is back.
          const held = actionOutboxRef.current.take();
          if (held) queueMicrotask(() => sendMessageRef.current(held.type, held.payload));
        }
        sessionReconnectAttemptRef.current = 0;
        if (sessionStartTimeoutRef.current) {
          clearTimeout(sessionStartTimeoutRef.current);
          sessionStartTimeoutRef.current = null;
        }
        if (sessionReconnectTimerRef.current) {
          clearTimeout(sessionReconnectTimerRef.current);
          sessionReconnectTimerRef.current = null;
        }
        const m = msg as Record<string, string>;
        cancelPlayback();
        playbackCanceledRef.current = false;
        debugBrowserTtsRef.current =
          (msg as Record<string, unknown>).debugBrowserTts === true ||
          urlWantsBrowserTts();
        const debugMode =
          (msg as Record<string, unknown>).debugMode === true;
        setStateRef.current((s) => ({
          ...s,
          voiceSessionId: m.sessionId ?? null,
          phase: "active",
          loadingMessage: null,
          error: null,
          errorFatal: false,
          warning: null,
          childName: m.childName ?? m.child ?? "",
          debugMode,
          storyImageLoading: false,
          storyImageUrl: null,
          storyImageFailed: false,
          interimTranscript: "",
          gameTranscript: "",
          companionEvents: [],
          companionCommands: [],
          karaokeStoryComplete: false,
          diagGameSessionReady: false,
          sessionBootReady: false,
          firstAudioChunkReceived: false,
          companionPresence: "collapsed",
          companion: {
            childName: m.childName ?? m.child ?? "",
            companionName: m.companionName ?? m.companion ?? "",
            emoji: m.emoji ?? "🌟",
            accentColor: m.accentColor ?? "#7C3AED",
            accentBg: m.accentBg ?? "#F3E8FF",
            voiceId: m.voiceId ?? "",
            openingLine: m.openingLine ?? "",
            goodbye: m.goodbye ?? "",
          },
        }));
        if (import.meta.env.VITE_DIAG_READING === "true") {
          window.setTimeout(() => {
            fetch("/api/map/test-reading-mode", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ childId: "creator" }),
            }).catch(console.error);
          }, 500);
        }
        break;
      }

      case "companion_event": {
        const payload = msg.payload;
        if (!payload || typeof payload !== "object") break;
        const pl = payload as Record<string, unknown>;
        if (typeof pl.childId !== "string" || typeof pl.timestamp !== "number") {
          break;
        }
        const ev = pl as unknown as CompanionEventPayload;
        setStateRef.current((s) => ({
          ...s,
          companionEvents: [...s.companionEvents, ev],
        }));
        break;
      }

      case "companion_presence": {
        const presence = (msg as Record<string, unknown>).state;
        if (presence !== "collapsed" && presence !== "summoned") break;
        setStateRef.current((s) => ({ ...s, companionPresence: presence }));
        break;
      }

      case "subject_door_opened": {
        // Her companion opened a subject door by voice: the kiosk plays the opening and loads that board.
        const opened = msg as Record<string, unknown>;
        if (typeof opened.domain !== "string") break;
        console.log(` 🎮 [subject-door] [voice-opened] [received] domain=${opened.domain}`);
        window.dispatchEvent(new CustomEvent(SUBJECT_DOOR_OPENED_EVENT, { detail: { domain: opened.domain, switched: opened.switched === true,
          words: typeof opened.words === "string" ? opened.words : undefined } }));
        break;
      }
      case "companion_command": {
        const command = (msg as Record<string, unknown>).command;
        if (!command || typeof command !== "object") break;
        const c = command as Record<string, unknown>;
        if (
          c.apiVersion !== "1.0" ||
          typeof c.type !== "string" ||
          typeof c.childId !== "string" ||
          typeof c.timestamp !== "number" ||
          (c.source !== "claude" && c.source !== "diag") ||
          c.payload == null ||
          typeof c.payload !== "object"
        ) {
          break;
        }
        const cmd = c as unknown as CompanionCommand;
        setStateRef.current((s) => ({
          ...s,
          companionCommands: [...s.companionCommands, cmd],
        }));
        break;
      }

      case "progression":
      case "progression_end": {
        const childId = typeof msg.childId === "string"
          ? msg.childId.trim().toLowerCase()
          : "";
        const expectedChildId = sessionChildIdRef.current;
        if (!childId || !expectedChildId || childId !== expectedChildId) {
          console.warn(
            ` 🎮 [progression] [snapshot] [rejected-child] expected=${expectedChildId ?? "none"} received=${childId || "missing"}`,
          );
          break;
        }
        const level = Number(msg.level);
        const currentXP = Number(msg.currentXP);
        const xpToNextLevel = Number(msg.xpToNextLevel);
        const totalXP = Number(msg.totalXP);
        if (
          !Number.isFinite(level) || level < 1 ||
          !Number.isFinite(currentXP) || currentXP < 0 ||
          !Number.isFinite(xpToNextLevel) || xpToNextLevel < 0 ||
          !Number.isFinite(totalXP) || totalXP < 0
        ) {
          console.warn(" 🎮 [progression] [snapshot] [rejected]", msg);
          break;
        }
        const recentTrend =
          msg.recentTrend === "improving" || msg.recentTrend === "declining"
            ? msg.recentTrend
            : "stable";
        const progression: ChildProgressionSnapshot = {
          childId,
          level: Math.floor(level),
          currentXP: Math.floor(currentXP),
          xpToNextLevel: Math.floor(xpToNextLevel),
          totalXP: Math.floor(totalXP),
          wordsMastered: Math.max(0, Math.floor(Number(msg.wordsMastered) || 0)),
          totalWords: Math.max(0, Math.floor(Number(msg.totalWords) || 0)),
          streakRecord: Math.max(0, Math.floor(Number(msg.streakRecord) || 0)),
          recentTrend,
        };
        setStateRef.current((s) => ({ ...s, progression }));
        console.log(
          ` 🎮 [progression] [snapshot] [received] level=${progression.level} totalXP=${progression.totalXP}`,
        );
        break;
      }

      case "interim":
        confirmRecognizedSpeech((msg.text as string) ?? "");
        setStateRef.current((s) => ({
          ...s,
          interimTranscript: (msg.text as string) ?? "",
          gameTranscript: (msg.text as string) ?? "",
        }));
        break;

      case "final":
        {
          const text = (msg.text as string) ?? "";
          confirmRecognizedSpeech(text);
          browserTtsAccumRef.current = "";
          if (browserTtsDebounceRef.current) {
            clearTimeout(browserTtsDebounceRef.current);
            browserTtsDebounceRef.current = null;
          }
          setStateRef.current((s) => ({
            ...s,
            interimTranscript: "",
            gameTranscript: text,
            companionText: "",
          }));
        }
        break;

      case "echo_answer": {
        const text = msg.text as string;
        // Only update pendingAnswer when the transcript is actually a number —
        // non-numeric speech ("of told me a little bit") must never appear on canvas.
        if (looksLikeNumber(text)) {
          setStateRef.current((s) => ({
            ...s,
            canvas:
              s.canvas.mode === "teaching" && isMathCanvas(s.canvas.content)
                ? { ...s.canvas, pendingAnswer: text }
                : s.canvas,
          }));
        }
        break;
      }

      case "response_text": {
        const chunk = (msg.chunk as string) ?? "";
        setStateRef.current((s) => ({
          ...s,
          companionText: s.companionText + chunk,
        }));
        const useBrowserTts = debugBrowserTtsRef.current || urlWantsBrowserTts();
        const silenceAssist = isKaraokeReadingAssistSilence(sessionStateRef.current);
        if (
          useBrowserTts &&
          !silenceAssist &&
          !ttsMutedRef.current &&
          !companionSpeechMutedRef.current &&
          chunk &&
          typeof window !== "undefined" &&
          window.speechSynthesis
        ) {
          browserTtsAccumRef.current += chunk;
          if (browserTtsDebounceRef.current) {
            clearTimeout(browserTtsDebounceRef.current);
          }
          browserTtsDebounceRef.current = setTimeout(() => {
            browserTtsDebounceRef.current = null;
            const text = browserTtsAccumRef.current.trim();
            browserTtsAccumRef.current = "";
            if (!text) return;
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(text);
            u.rate = 0.9;
            u.pitch = 1.1;
            window.speechSynthesis.speak(u);
          }, 400);
        }
        break;
      }

      case "audio_start": {
        cancelPlayback();
        playbackCanceledRef.current = false;
        activePlaybackRequestIdRef.current = typeof msg.requestId === "string" ? msg.requestId : null;
        playbackRequestIdRef.current = activePlaybackRequestIdRef.current;
        playbackItemIdRef.current = typeof msg.itemId === "string" ? msg.itemId : null;
        playbackRequiresAudioRef.current = msg.requiresAudio === true;
        // S10 + 11/23: only a test word (one she tapped to hear, or an assessment word) gets past the quiet button. Every
        // game line arrives as a narration_request, so a request is not a tap: the server marks the test word.
        activityNarrationPendingRef.current = msg.testWord === true || msg.requiresAudio === true;
        if (companionSpeechMutedRef.current) console.log(` 🎮 [session-audio] [mute] [${activityNarrationPendingRef.current ? "test-word-plays" : "silenced"}] source=${String(msg.source ?? "")}`);
        if (activePlaybackRequestIdRef.current) playbackWatchdogRef.current.arm(activePlaybackRequestIdRef.current);
        break;
      }

      case "audio_cancel":
        playbackWatchdogRef.current.disarm();
        cancelPlayback();
        break;

      case "audio": {
        if (playbackCanceledRef.current || (activePlaybackRequestIdRef.current &&
          (msg.requestId !== activePlaybackRequestIdRef.current || completedPlaybackRef.current))) break;
        receivedAudioFramesRef.current += 1;
        playbackWatchdogRef.current.heard(activePlaybackRequestIdRef.current);
        if (
          (ttsMutedRef.current || companionSpeechMutedRef.current) &&
          !activityNarrationPendingRef.current
        ) {
          break;
        }
        if (isKaraokeReadingAssistSilence(sessionStateRef.current)) {
          break;
        }
        const audioData = base64ToArrayBuffer((msg.data as string) ?? "");
        setStateRef.current((s) =>
          s.firstAudioChunkReceived ? s : { ...s, firstAudioChunkReceived: true },
        );
        audioQueueRef.current.push(audioData);
        if (!isPlayingRef.current) {
          void playNextChunkRunnerRef.current();
        }
        break;
      }

      case "audio_done":
        if (playbackCanceledRef.current || (activePlaybackRequestIdRef.current &&
          (msg.requestId !== activePlaybackRequestIdRef.current || completedPlaybackRef.current))) break;
        playbackRequiresAudioRef.current = msg.requiresAudio === true;
        playbackRequestIdRef.current = typeof msg.requestId === "string" ? msg.requestId : null;
        playbackItemIdRef.current = typeof msg.itemId === "string" ? msg.itemId : null;
        serverDoneRef.current = true;
        playbackWatchdogRef.current.disarm();
        finalizePlaybackRef.current();
        break;

      case "blackboard": {
        const b = msg as Record<string, unknown>;
        setStateRef.current((s) => {
          const { canvasIdle, blackboard } = applyBlackboardMessage(s.blackboard, {
            gesture: String(b.gesture ?? "clear"),
            word: b.word as string | undefined,
            maskedWord: b.maskedWord as string | undefined,
            duration: b.duration as number | undefined,
          });
          return { ...s, canvas: canvasIdle, blackboard };
        });
        break;
      }

      case "tool_call": {
        const toolName = msg.tool as string;
        const result = msg.result as Record<string, unknown> | undefined;
        const args = (msg.args ?? {}) as Record<string, unknown>;

        // Canvas tool — data may be in result.output, result, or args
        if (toolName === "showCanvas" || toolName === "show_canvas") {
          const rawOutput = result?.output ?? result ?? args;
          const data = (
            typeof rawOutput === "string"
              ? JSON.parse(rawOutput)
              : rawOutput
          ) as Record<string, unknown>;

          const mode = data.mode as CanvasState["mode"];
          const isSpelling = mode === "spelling";
          const isWordBuilder = mode === "word-builder";
          const isGameMode = GAME_MODES.has(mode);
          const isKaraoke = mode === "karaoke";
          const isPronunciation = mode === "pronunciation";
          setStateRef.current((s) => {
            const nextAnim = (s.canvas.animationKey ?? 0) + 1;
            const story = storyIllustrationPatch(s, mode, nextAnim);
            return {
            ...s,
            ...story,
            karaokeStoryComplete: isKaraoke ? false : s.karaokeStoryComplete,
            blackboard: clearedBlackboardState(),
            canvas: {
              mode: mode && VALID_CANVAS_MODES.includes(mode) ? mode : "idle",
              canvasRevision:
                typeof msg.canvasRevision === "number"
                  ? (msg.canvasRevision as number)
                  : undefined,
              svg: data.svg as string | undefined,
              lottieData: data.lottieData as Record<string, unknown> | undefined,
              label: data.label as string | undefined,
              content: data.content as string | undefined,
              phonemeBoxes: data.phonemeBoxes as CanvasState["phonemeBoxes"],
              placeValueData: data.placeValueData as PlaceValueData | undefined,
              spellingWord: isSpelling ? (data.spellingWord as string | undefined) : undefined,
              spellingRevealed: isSpelling ? (data.spellingRevealed as string[] | undefined) : undefined,
              compoundBreak: isSpelling ? (data.compoundBreak as number | undefined) : undefined,
              streakCount: isSpelling ? (data.streakCount as number | undefined) : undefined,
              personalBest: isSpelling ? (data.personalBest as number | undefined) : undefined,
              showWord: isSpelling ? (data.showWord as "hidden" | "hint" | "always" | undefined) : undefined,
              gameUrl: isGameMode ? (data.gameUrl as string | undefined) : undefined,
              gameWord: isGameMode ? (data.gameWord as string | undefined) : undefined,
              gamePlayerName: isGameMode
                ? (data.gamePlayerName as string | undefined)
                : undefined,
              wordBuilderRound: isWordBuilder ? (data.wordBuilderRound as number | undefined) : undefined,
              wordBuilderMode: isWordBuilder ? (data.wordBuilderMode as string | undefined) : undefined,
              rewardGameConfig: REWARD_GAME_MODES.has(mode)
                ? (data.rewardGameConfig as Record<string, unknown> | undefined)
                : undefined,
              pdfAssetUrl: data.pdfAssetUrl as string | undefined,
              pdfPage: data.pdfPage as number | undefined,
              pdfPageWidth: data.pdfPageWidth as number | undefined,
              pdfPageHeight: data.pdfPageHeight as number | undefined,
              activeProblemId: data.activeProblemId as string | undefined,
              activeFieldId: data.activeFieldId as string | undefined,
              overlayFields: data.overlayFields as OverlayField[] | undefined,
              interactionMode:
                data.interactionMode as WorksheetInteractionMode | undefined,
              clockHour: typeof data.clockHour === "number" ? data.clockHour : undefined,
              clockMinute:
                typeof data.clockMinute === "number" ? data.clockMinute : undefined,
              clockDisplay:
                typeof data.clockDisplay === "string" ? data.clockDisplay : undefined,
              karaokeWords: isKaraoke
                ? Array.isArray(data.karaokeWords)
                  ? (data.karaokeWords as string[])
                  : Array.isArray(data.words)
                    ? (data.words as string[])
                    : undefined
                : undefined,
              storyTitle:
                isKaraoke && typeof data.storyTitle === "string"
                  ? data.storyTitle
                  : undefined,
              backgroundImageUrl:
                (isKaraoke || isPronunciation) &&
                typeof data.backgroundImageUrl === "string"
                  ? data.backgroundImageUrl
                  : undefined,
              pronunciationWords: isPronunciation
                ? Array.isArray(data.pronunciationWords)
                  ? (data.pronunciationWords as string[])
                  : undefined
                : undefined,
              pendingAnswer: undefined,
              animationKey: nextAnim,
            },
          };
          });
          // canvas_done sent by Canvas when animation completes
        }

        if (toolName === "blackboard") {
          setStateRef.current((s) => {
            const { canvasIdle, blackboard } = applyBlackboardMessage(s.blackboard, {
              gesture: String(args.gesture ?? "clear"),
              word: args.word as string | undefined,
              maskedWord: args.maskedWord as string | undefined,
              duration: args.duration as number | undefined,
            });
            return { ...s, canvas: canvasIdle, blackboard };
          });
        }

        // sessionLog (and legacy names) streak tracking
        if (
          toolName === "sessionLog" ||
          toolName === "session_log" ||
          toolName === "logAttempt" ||
          toolName === "log_attempt" ||
          toolName === "logWorksheetAttempt" ||
          toolName === "log_worksheet_attempt"
        ) {
          const correct =
            result?.correct === true || args?.correct === true;
          setStateRef.current((s) => ({
            ...s,
            correctStreak: correct ? s.correctStreak + 1 : 0,
          }));
        }

        // mathProblem streak tracking (Reina math mode)
        if (toolName === "mathProblem" || toolName === "math_problem") {
          if (args?.childAnswer != null) {
            const output = result?.output ?? result;
            const parsed = typeof output === "string" ? JSON.parse(output) : output;
            const correct = (parsed as Record<string, unknown>)?.correct === true;
            setStateRef.current((s) => ({
              ...s,
              canvas:
                s.canvas.mode === "teaching" && isMathCanvas(s.canvas.content)
                  ? { ...s.canvas, pendingAnswer: String(args.childAnswer) }
                  : s.canvas,
              correctStreak: correct ? s.correctStreak + 1 : 0,
            }));
          }
        }
        break;
      }

      case "reward": {
        const m = msg as unknown as RewardEvent & { displayDuration_ms?: number };
        setStateRef.current((s) => ({ ...s, reward: m }));
        setTimeout(() => {
          setStateRef.current((s) => ({ ...s, reward: null }));
        }, m.displayDuration_ms ?? 3000);
        break;
      }

      case "phase":
        browserTtsAccumRef.current = "";
        if (browserTtsDebounceRef.current) {
          clearTimeout(browserTtsDebounceRef.current);
          browserTtsDebounceRef.current = null;
        }
        setStateRef.current((s) => ({
          ...s,
          sessionPhase: (msg.phase as string) ?? s.sessionPhase,
          companionText: "",
        }));
        break;

      case "session_state": {
        const state = msg.state as string;
        if (state === "LOADING") {
          browserTtsAccumRef.current = "";
          if (browserTtsDebounceRef.current) {
            clearTimeout(browserTtsDebounceRef.current);
            browserTtsDebounceRef.current = null;
          }
        }
        setStateRef.current((s) => {
          const next = state ?? s.sessionState;
          // Canvas is NOT cleared here. IDLE means "waiting for the child's
          // next input" — the math problem or word must remain visible so the
          // child can look at it and answer. Canvas resets when the server sends
          // canvas_draw:idle (session start, barge-in for ephemeral modes only,
          // or intentional clear). Worksheet / games stay up on barge-in.
          // LOADING = new assistant turn — reset bubble so response_text chunks
          // replace the prior line (never append server-driven lines onto old text).
          const companionText = next === "LOADING" ? "" : s.companionText;
          return { ...s, sessionState: next, companionText };
        });
        break;
      }

      case "story_image_loading":
        console.log("[ws] story image loading...");
        if (storyImageWatchdogRef.current) {
          clearTimeout(storyImageWatchdogRef.current);
          storyImageWatchdogRef.current = null;
        }
        setStateRef.current((s) => ({
          ...s,
          storyImageLoading: true,
          storyImageUrl: null,
          storyImageFailed: false,
        }));
        break;

      case "story_image": {
        const u = msg.url;
        console.log("[ws] story image received:", u);
        if (storyImageWatchdogRef.current) {
          clearTimeout(storyImageWatchdogRef.current);
          storyImageWatchdogRef.current = null;
        }
        setStateRef.current((s) => ({
          ...s,
          storyImageLoading: false,
          storyImageUrl: typeof u === "string" && u.length > 0 ? u : null,
          storyImageFailed: !(typeof u === "string" && u.length > 0),
        }));
        break;
      }

      case "session_context": {
        setStateRef.current((s) => {
          const rc = msg.readingCanvas as ReadingCanvasPreferences | undefined;
          const readingCanvas =
            rc &&
            typeof rc.fontSize === "number" &&
            typeof rc.wordsPerLine === "number"
              ? rc
              : s.readingCanvas;
          return {
            ...s,
            sessionType: (msg.sessionType as string) ?? s.sessionType,
            canvasOwner: (msg.canvasOwner as string) ?? s.canvasOwner,
            correctStreak: typeof msg.correctStreak === "number" ? msg.correctStreak : s.correctStreak,
            sessionPhase: (msg.sessionPhase as string) ?? s.sessionPhase,
            readingCanvas,
          };
        });
        break;
      }

      case "canvas_draw": {
        const mode = (msg.mode ?? (msg.args as Record<string, unknown>)?.mode) as CanvasState["mode"];
        const content = (msg.content ?? (msg.args as Record<string, unknown>)?.content) as string | undefined;
        const label = (msg.label ?? (msg.args as Record<string, unknown>)?.label) as string | undefined;
        if (mode && VALID_CANVAS_MODES.includes(mode)) {
          const data = (msg.args ?? msg) as Record<string, unknown>;
          const isSpelling = mode === "spelling";
          const isWordBuilder = mode === "word-builder";
          const isGameMode = GAME_MODES.has(mode);
          const isKaraoke = mode === "karaoke";
          const isPronunciation = mode === "pronunciation";
          setStateRef.current((s) => {
            const nextAnim = (s.canvas.animationKey ?? 0) + 1;
            const story = storyIllustrationPatch(s, mode, nextAnim);
            const nextCanvas: CanvasState = {
              mode,
              canvasRevision:
                typeof msg.canvasRevision === "number"
                  ? (msg.canvasRevision as number)
                  : typeof data.canvasRevision === "number"
                    ? (data.canvasRevision as number)
                    : undefined,
              content,
              label,
              svg: data.svg as string | undefined,
              lottieData: data.lottieData as Record<string, unknown> | undefined,
              phonemeBoxes: data.phonemeBoxes as CanvasState["phonemeBoxes"],
              placeValueData: data.placeValueData as PlaceValueData | undefined,
              spellingWord: isSpelling ? (data.spellingWord as string | undefined) : undefined,
              spellingRevealed: isSpelling ? (data.spellingRevealed as string[] | undefined) : undefined,
              compoundBreak: isSpelling ? (data.compoundBreak as number | undefined) : undefined,
              streakCount: isSpelling ? (data.streakCount as number | undefined) : undefined,
              personalBest: isSpelling ? (data.personalBest as number | undefined) : undefined,
              showWord: isSpelling ? (data.showWord as "hidden" | "hint" | "always" | undefined) : undefined,
              gameUrl: isGameMode ? (data.gameUrl as string | undefined) : undefined,
              gameWord: isGameMode ? (data.gameWord as string | undefined) : undefined,
              gamePlayerName: isGameMode
                ? (data.gamePlayerName as string | undefined)
                : undefined,
              wordBuilderRound: isWordBuilder ? (data.wordBuilderRound as number | undefined) : undefined,
              wordBuilderMode: isWordBuilder ? (data.wordBuilderMode as string | undefined) : undefined,
              rewardGameConfig: REWARD_GAME_MODES.has(mode)
                ? (data.rewardGameConfig as Record<string, unknown> | undefined)
                : undefined,
              pdfAssetUrl: data.pdfAssetUrl as string | undefined,
              pdfPage: data.pdfPage as number | undefined,
              pdfPageWidth: data.pdfPageWidth as number | undefined,
              pdfPageHeight: data.pdfPageHeight as number | undefined,
              activeProblemId: data.activeProblemId as string | undefined,
              activeFieldId: data.activeFieldId as string | undefined,
              overlayFields: data.overlayFields as OverlayField[] | undefined,
              interactionMode:
                data.interactionMode as WorksheetInteractionMode | undefined,
              clockHour: typeof data.clockHour === "number" ? data.clockHour : undefined,
              clockMinute:
                typeof data.clockMinute === "number" ? data.clockMinute : undefined,
              clockDisplay:
                typeof data.clockDisplay === "string" ? data.clockDisplay : undefined,
              karaokeWords: isKaraoke
                ? Array.isArray(data.karaokeWords)
                  ? (data.karaokeWords as string[])
                  : Array.isArray(data.words)
                    ? (data.words as string[])
                    : undefined
                : undefined,
              storyTitle:
                isKaraoke && typeof data.storyTitle === "string"
                  ? data.storyTitle
                  : undefined,
              backgroundImageUrl:
                (isKaraoke || isPronunciation) &&
                typeof data.backgroundImageUrl === "string"
                  ? data.backgroundImageUrl
                  : undefined,
              pronunciationWords: isPronunciation
                ? Array.isArray(data.pronunciationWords)
                  ? (data.pronunciationWords as string[])
                  : undefined
                : undefined,
              pendingAnswer: undefined,
              animationKey: nextAnim,
            };
            console.log("[canvas_draw] received:", {
              mode: nextCanvas.mode,
              hasSvg: !!nextCanvas.svg,
              svgLength: nextCanvas.svg?.length ?? 0,
              hasContent: !!nextCanvas.content,
              contentPreview: nextCanvas.content?.slice(0, 40),
              willRender: shouldRenderTeachingContent(nextCanvas),
            });
            return {
              ...s,
              ...story,
              karaokeStoryComplete: isKaraoke ? false : s.karaokeStoryComplete,
              blackboard: clearedBlackboardState(),
              canvas: nextCanvas,
            };
          });
        }
        break;
      }

      case "game_message": {
        const forward = msg.forward as Record<string, unknown> | undefined;
        if (forward) {
          if (forward.type === "pronunciation_support") {
            window.dispatchEvent(
              new CustomEvent("sunny_pronunciation_support", {
                detail: forward,
              }),
            );
          }
          const activeIframe = adventureGameIframeSourceRef.current?.current;
          if (activeIframe?.contentWindow) {
            activeIframe.contentWindow.postMessage(forward, "*");
          } else {
            sendToIframe(forward);
          }
        }
        break;
      }

      case "session_ended":
        sessionStartRequestRef.current = null;
        reconnectHandshakePendingRef.current = false;
        sessionReconnectAttemptRef.current = 0;
        setMicMuted(false);
        setCompanionSpeechMuted(false);
        activityNarrationPendingRef.current = false;
        setStateRef.current((s) => {
          const preservePronunciationOverlay =
            s.canvas.mode === "pronunciation" &&
            (s.canvas.pronunciationWords?.length ?? 0) > 0;
          return {
            ...s,
            phase: "ended",
            canvas: preservePronunciationOverlay ? s.canvas : { mode: "idle" },
            blackboard: { gesture: null },
          reward: null,
          sessionState: "IDLE",
          readingCanvas: DEFAULT_READING_CANVAS_PREFERENCES,
          karaokeStoryComplete: false,
          error: null,
          errorFatal: false,
          warning: null,
          diagGameSessionReady: false,
          sessionBootReady: false,
          firstAudioChunkReceived: false,
          companionPresence: "collapsed",
          };
        });
        stopMicRef.current();
        break;

      case "diag_game_session_ready":
        setStateRef.current((s) => ({ ...s, diagGameSessionReady: true }));
        break;

      case "session_boot_ready":
        setStateRef.current((s) => ({ ...s, sessionBootReady: true }));
        break;

      case "loading_status":
        setStateRef.current((s) => ({
          ...s,
          loadingMessage: (msg.message as string) ?? null,
        }));
        break;

      case "error":
        {
          // Only an explicit dead end stops the session; any other error is a warning and the board stays.
          const fatal = msg.fatal === true;
          const message = (msg.message as string) ?? "Unknown error";
          if (fatal) console.error(` 🎮 [session-connection] [server-error] [fatal] reason=${message}`);
          setStateRef.current((s) => ({
            ...s,
            error: fatal ? message : null,
            errorFatal: fatal,
            // A refusal needs a grown-up; a start failure the server marks retryable keeps Try again.
            errorNeedsGrownUp: fatal && msg.retryable !== true,
            warning: fatal ? null : message,
            diagGameSessionReady: fatal ? false : s.diagGameSessionReady,
            phase:
              fatal && (s.phase === "active" || s.phase === "connecting")
                ? "picker"
                : s.phase,
          }));
        }
        break;
    }
  }

  // --- Audio: Mic (browser → server) ---

  const startMic = useCallback(() => {
    (async () => {
      try {
        const { stream, recoveredFrom } = await openPreferredMicrophoneStream();

        mediaStreamRef.current = stream;
        const audioTracks = stream.getAudioTracks();
        const selectedTrack = audioTracks[0];
        const inputLabel = selectedTrack?.label?.trim() || "selected microphone";
        const setupWarning =
          `Audio check: use your Mac speakers and MacBook Air Microphone, then say hello. ` +
          `Current input: ${inputLabel}.`;
        micSetupWarningRef.current = setupWarning;
        setStateRef.current((s) => ({
          ...s,
          microphoneAvailable: null,
          warning: setupWarning,
        }));
        micInputLabelRef.current = inputLabel;
        micSilentDurationMsRef.current = 0;
        micAudibleFramesRef.current = 0;
        micInputConfirmedRef.current = false;
        micTranscriptConfirmedRef.current = false;
        micSilentWarningRef.current = null;
        if (recoveredFrom) {
          console.log(
            ` 🎮 [session-microphone] [recovery] [selected] from=${recoveredFrom} to=${inputLabel}`,
          );
          sendMessageRef.current("client_audio_status", {
            event: "capture_recovered",
            reason: inputLabel,
            message: `Switched from ${recoveredFrom} to ${inputLabel}.`,
          });
        }
        audioTracks.forEach((t) => {
          t.enabled = !micMutedRef.current;
        });

        const audioCtx = new AudioContext({ sampleRate: 16000 });
        micContextRef.current = audioCtx;
        await ensureAudioContextRunning(audioCtx);

        const source = audioCtx.createMediaStreamSource(stream);
        const processor = audioCtx.createScriptProcessor(MIC_FRAME_SAMPLES, 1, 1);
        processorRef.current = processor;

        const silence = audioCtx.createGain();
        silence.gain.value = 0;

        processor.onaudioprocess = (e) => {
          if (micMutedRef.current) return;

          const float32 = e.inputBuffer.getChannelData(0);

          let sum = 0;
          for (let i = 0; i < float32.length; i++) {
            sum += float32[i] * float32[i];
          }
          const rms = Math.sqrt(sum / Math.max(1, float32.length));

          if (!isPlayingRef.current && !micInputConfirmedRef.current) {
            if (rms >= AUDIBLE_MIC_RMS_THRESHOLD) {
              micAudibleFramesRef.current += 1;
              micSilentDurationMsRef.current = 0;
              if (micAudibleFramesRef.current >= AUDIBLE_MIC_FRAME_CONFIRMATION) {
                micInputConfirmedRef.current = true;
                console.log(
                  ` 🎮 [session-microphone] [input] [detected] input=${micInputLabelRef.current}`,
                );
                sendMessageRef.current("client_audio_status", {
                  event: "input_detected",
                  reason: micInputLabelRef.current,
                  message: "Audible microphone energy confirmed.",
                });
              }
            } else {
              micAudibleFramesRef.current = 0;
              micSilentDurationMsRef.current +=
                (float32.length / audioCtx.sampleRate) * 1000;
              if (
                micSilentDurationMsRef.current >= SILENT_MIC_DURATION_MS &&
                micSilentWarningRef.current === null &&
                isVirtualMicrophoneLabel(micInputLabelRef.current)
              ) {
                const warning =
                  `I’m not hearing any sound from ${micInputLabelRef.current}. ` +
                  "If you’re talking, choose the built-in microphone in Chrome settings.";
                micSilentWarningRef.current = warning;
                console.warn(
                  ` 🎮 [session-microphone] [input] [silent] input=${micInputLabelRef.current}`,
                );
                sendMessageRef.current("client_audio_status", {
                  event: "silent_input",
                  reason: micInputLabelRef.current,
                  message: warning,
                });
                setStateRef.current((s) => ({
                  ...s,
                  warning:
                    s.warning === micSetupWarningRef.current || s.warning === null
                      ? warning
                      : s.warning,
                }));
              }
            }
          }

          // Speaker energy is not proof of child speech. Do not send it to
          // Deepgram or use it to interrupt Elli's own playback.
          if (isPlayingRef.current) return;

          const int16 = new Int16Array(float32.length);
          for (let i = 0; i < float32.length; i++) {
            int16[i] = Math.max(-32768, Math.min(32767, Math.round(float32[i] * 32767)));
          }
          const base64 = arrayBufferToBase64(int16.buffer);

          sendMessageRef.current("audio", { data: base64 });
        };

        source.connect(processor);
        processor.connect(silence);
        silence.connect(audioCtx.destination);
        console.log(
          ` 🎮 [session-microphone] [capture] [started] input=${inputLabel}`,
        );
        sendMessageRef.current("client_audio_status", {
          event: "capture_started",
          reason: inputLabel,
          message: "Browser microphone processor running; awaiting audible input.",
        });
      } catch (err) {
        console.error(" 🎮 [session-microphone] [access] [unavailable]", err);
        stopMicRef.current();
        const microphoneTimedOut =
          err instanceof Error && err.message === "microphone_open_timed_out";
        const contextStalled =
          err instanceof Error && err.message.startsWith("audio_context_");
        if (micDeniedCanContinue()) {
          const warning = microphoneTimedOut
            ? "The microphone did not start. Use the on-screen controls or reload Sunny."
            : contextStalled
              ? "The microphone audio did not start. Use the on-screen controls or reload Sunny."
            : "Microphone unavailable; on-screen controls are still available.";
          console.warn(
            ` 🎮 [session-microphone] [capture] [${microphoneTimedOut ? "timed-out" : "unavailable"}]`,
          );
          sendMessageRef.current("client_audio_status", {
            event: microphoneTimedOut ? "capture_timed_out" : "capture_unavailable",
            reason: microphoneTimedOut
              ? "get_user_media_pending"
              : contextStalled ? "audio_context_not_running" : "microphone_access_unavailable",
            message: warning,
          });
          setStateRef.current((s) => ({
            ...s,
            warning,
            microphoneAvailable: false,
          }));
          return;
        }
        setStateRef.current((s) => ({
          ...s,
          error: "Microphone access denied",
          errorFatal: true,
          errorNeedsGrownUp: false,
          warning: null,
          microphoneAvailable: false,
        }));
      }
    })();
  }, []);

  const stopMic = useCallback(() => {
    micSilentDurationMsRef.current = 0;
    micAudibleFramesRef.current = 0;
    micInputConfirmedRef.current = false;
    micTranscriptConfirmedRef.current = false;
    micSilentWarningRef.current = null;
    micSetupWarningRef.current = null;
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch (err) {
        console.warn(" 🎮 [session-microphone] [processor-disconnect] [error]", err);
      }
      processorRef.current = null;
    }
    if (micContextRef.current) {
      void micContextRef.current.close().catch((err) => {
        console.warn(" 🎮 [session-microphone] [context-close] [error]", err);
      });
      micContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  }, []);

  startMicRef.current = startMic;
  stopMicRef.current = stopMic;

  // --- Audio: Speaker (server → browser) ---
  // ElevenLabs sends PCM 16-bit signed mono at 24000 Hz (pcm_24000)

  async function playNextChunk() {
    const epoch = playbackEpochRef.current;
    if (audioQueueRef.current.length === 0) {
      // Brief grace period before re-opening the mic — lets residual room
      // echo from the speakers dissipate so Deepgram doesn't pick it up.
      setTimeout(() => {
        if (epoch !== playbackEpochRef.current) return;
        isPlayingRef.current = false;
        // A streamed chunk can arrive while this grace period still owns playback.
        if (audioQueueRef.current.length > 0) {
          console.log(" 🎮 [session-audio] [inter-chunk-gap] [resumed]");
          void playNextChunkRunnerRef.current().catch(error => console.error(" 🎮 [session-audio] [gap-resume] [failed]", error));
          return;
        }
        // Her reply is over: the floor is free for the announcer again.
        voiceFloor.companionEnded();
        finalizePlaybackRef.current();
      }, 150);
      return;
    }

    isPlayingRef.current = true;
    voiceFloor.companionStarted();
    const chunk = audioQueueRef.current.shift()!;

    try {
      if (!playContextRef.current || playContextRef.current.state === "closed") {
        playContextRef.current = new AudioContext({ sampleRate: 24000 });
      }
      await ensureAudioContextRunning(playContextRef.current);
      if (epoch !== playbackEpochRef.current) return;
      const ctx = playContextRef.current;
      const audioBuffer = pcmToAudioBuffer(ctx, chunk);
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      const analyser = ensurePlaybackAnalyser(ctx);
      analyserNodeRef.current = analyser;
      source.connect(analyser);
      analyser.connect(ctx.destination);
      currentSourceRef.current = source;
      source.onended = () => {
        if (epoch !== playbackEpochRef.current) return;
        if (currentSourceRef.current === source) {
          currentSourceRef.current = null;
          playedAudioFramesRef.current += 1;
        }
        playNextChunk();
      };
      source.start();
      const requestId = activePlaybackRequestIdRef.current;
      if (requestId && playbackMeasuredRequestRef.current !== requestId) {
        playbackMeasuredRequestRef.current = requestId;
        sendMessageRef.current("client_audio_status", {event:"playback_started", requestId, itemId:playbackItemIdRef.current});
      }
    } catch (err) {
      if (epoch !== playbackEpochRef.current) return;
      console.error(" 🎮 [session-audio] [playback] [failed]", err);
      sendMessageRef.current("client_audio_status", {
        event: "playback_failed",
        reason: err instanceof Error ? err.message : String(err),
      });
      isPlayingRef.current = false;
      playNextChunk();
    }
  }

  playNextChunkRunnerRef.current = playNextChunk;

  const releaseCompanionAudioPlayback = useCallback(() => {
    if (audioQueueRef.current.length > 0 && !isPlayingRef.current) {
      void playNextChunkRunnerRef.current();
    }
  }, []);

  const karaokeAssistSilence = isKaraokeReadingAssistSilence(state);
  useEffect(() => {
    if (!karaokeAssistSilence) return;
    audioQueueRef.current = [];
    if (currentSourceRef.current) {
      try {
        currentSourceRef.current.stop();
      } catch {
        /* already stopped */
      }
      currentSourceRef.current = null;
    }
    isPlayingRef.current = false;
    voiceFloor.companionEnded();
    if (browserTtsDebounceRef.current) {
      clearTimeout(browserTtsDebounceRef.current);
      browserTtsDebounceRef.current = null;
    }
    browserTtsAccumRef.current = "";
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, [karaokeAssistSilence]);

  useEffect(() => {
    if (!ttsMuted && !companionSpeechMuted) return;
    if (activityNarrationPendingRef.current) return;
    audioQueueRef.current = [];
    if (currentSourceRef.current) {
      try {
        currentSourceRef.current.stop();
      } catch {
        /* already stopped */
      }
      currentSourceRef.current = null;
    }
    isPlayingRef.current = false;
    voiceFloor.companionEnded();
    if (browserTtsDebounceRef.current) {
      clearTimeout(browserTtsDebounceRef.current);
      browserTtsDebounceRef.current = null;
    }
    browserTtsAccumRef.current = "";
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }, [companionSpeechMuted, ttsMuted]);

  useEffect(() => {
    if (state.phase !== "active") return;
    const { companionTtsMuted, micMuted, serverMicMuted } =
      mapNodeSessionAudioFlags(mapNodeType);
    setTtsMuted(companionTtsMuted);
    setMicMuted(micMuted);
    sendMessage("set_mute", { muted: serverMicMuted });
  }, [mapNodeType, state.phase, sendMessage]);

  // --- Actions ---

  const startSession = useCallback(
    (
      childName: string,
      options?: {
        diagKiosk?: boolean;
        silentTts?: boolean;
        sttOnly?: boolean;
        homeworkId?: string;
      },
    ) => {
      primePlaybackAudioContext();
      setState((s) => ({
        ...s,
        phase: "connecting",
        error: null,
        errorFatal: false,
        warning: null,
        microphoneAvailable: null,
        diagGameSessionReady: false,
        progression: null,
      }));
      connect();

      const diagKiosk = options?.diagKiosk === true;
      const silentTts = options?.silentTts === true;
      const sttOnly = options?.sttOnly === true;
      const homeworkId = options?.homeworkId?.trim() || undefined;
      const wsChild = diagKiosk ? "creator" : childName;
      sessionChildIdRef.current = wsChild.trim().toLowerCase();
      sessionStartRequestRef.current = {
        child: wsChild,
        diagKiosk,
        silentTts,
        sttOnly,
        ...(homeworkId ? { homeworkId } : {}),
      };
      sessionReconnectAttemptRef.current = 0;
      reconnectHandshakePendingRef.current = false;

      if (sessionStartPollRef.current) {
        clearInterval(sessionStartPollRef.current);
      }
      if (sessionStartTimeoutRef.current) {
        clearTimeout(sessionStartTimeoutRef.current);
      }
      sessionStartPollRef.current = setInterval(() => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          if (sessionStartPollRef.current) {
            clearInterval(sessionStartPollRef.current);
            sessionStartPollRef.current = null;
          }
          if (sessionStartTimeoutRef.current) {
            clearTimeout(sessionStartTimeoutRef.current);
            sessionStartTimeoutRef.current = null;
          }
          sendMessage("start_session", {
            child: wsChild,
            ...(diagKiosk ? { diagKiosk: true } : {}),
            ...(silentTts ? { silentTts: true } : {}),
            ...(sttOnly ? { sttOnly: true } : {}),
            ...(homeworkId ? { homeworkId } : {}),
          });
          armSessionHandshakeTimeout(wsRef.current);
          startMic();
        }
      }, 100);

      sessionStartTimeoutRef.current = setTimeout(() => {
        if (sessionStartPollRef.current) {
          clearInterval(sessionStartPollRef.current);
          sessionStartPollRef.current = null;
        }
        sessionStartTimeoutRef.current = null;
        sessionStartRequestRef.current = null;
        setStateRef.current((s) => ({
          ...s,
          error: "Connection timeout",
          errorFatal: true,
          errorNeedsGrownUp: false,
          warning: null,
          phase: "picker",
          debugMode: false,
          storyImageLoading: false,
          storyImageUrl: null,
          storyImageFailed: false,
        }));
      }, 10000);
    },
    [armSessionHandshakeTimeout, connect, sendMessage, startMic]
  );

  // A subject door moves her plan to another homework mid-session; a reconnect asks for that one, not the first.
  const followSessionHomework = useCallback((homeworkId: string) => {
    const request = sessionStartRequestRef.current;
    if (!request || request.homeworkId === homeworkId) return;
    console.log(` 🎮 [session-connection] [homework] [followed] from=${request.homeworkId ?? "none"} to=${homeworkId}`);
    sessionStartRequestRef.current = { ...request, homeworkId };
  }, []);

  const bargeIn = useCallback(() => {
    sendMessage("barge_in");
    cancelPlayback();
  }, [sendMessage, cancelPlayback]);

  const endSession = useCallback(() => {
    // Stop mic immediately — don't wait for the server session_ended round-trip.
    stopMicRef.current();
    cancelPlayback();
    sessionStartRequestRef.current = null;
    reconnectHandshakePendingRef.current = false;
    if (sessionReconnectTimerRef.current) {
      clearTimeout(sessionReconnectTimerRef.current);
      sessionReconnectTimerRef.current = null;
    }
    sendMessage("end_session");
  }, [sendMessage, cancelPlayback]);

  const toggleMicMute = useCallback(() => {
    const next = !micMutedRef.current;
    micMutedRef.current = next;
    setMicMuted(next);
    sendMessage("set_mute", { muted: next });
    sendMessage("client_audio_status", {event:"microphone_mute",muted:next});
  }, [sendMessage]);

  const toggleCompanionSpeechMute = useCallback(() => {
    const next = !companionSpeechMutedRef.current;
    companionSpeechMutedRef.current = next;
    setCompanionSpeechMuted(next);
    sendMessageRef.current("client_audio_status", {event:"companion_speech_mute",muted:next,
      requestId:activePlaybackRequestIdRef.current, speaking:isPlayingRef.current});
    console.log(` 🎮 [session-audio] [companion-speech] [${next ? "quiet" : "audible"}]`);
  }, []);

  useEffect(() => {
    mediaStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !micMuted;
    });
  }, [micMuted]);

  const resetToPicker = useCallback(() => {
    if (storyImageWatchdogRef.current) {
      clearTimeout(storyImageWatchdogRef.current);
      storyImageWatchdogRef.current = null;
    }
    sessionChildIdRef.current = null;
    sessionStartRequestRef.current = null;
    reconnectHandshakePendingRef.current = false;
    sessionReconnectAttemptRef.current = 0;
    if (sessionReconnectTimerRef.current) {
      clearTimeout(sessionReconnectTimerRef.current);
      sessionReconnectTimerRef.current = null;
    }
    setMicMuted(false);
    setTtsMuted(false);
    setCompanionSpeechMuted(false);
    setMapNodeType(null);
    cancelPlayback();
    setState({
      voiceSessionId: null,
      phase: "picker",
      childName: null,
      companion: null,
      companionText: "",
      interimTranscript: "",
      gameTranscript: "",
      canvas: { mode: "idle" },
      blackboard: { gesture: null },
      correctStreak: 0,
      sessionPhase: "warmup",
      sessionState: "IDLE",
      sessionType: "freeform",
      canvasOwner: "companion",
      reward: null,
      error: null,
      errorFatal: false,
      errorNeedsGrownUp: false,
      warning: null,
      microphoneAvailable: null,
      loadingMessage: null,
      debugMode: false,
      readingCanvas: DEFAULT_READING_CANVAS_PREFERENCES,
      storyImageLoading: false,
      storyImageUrl: null,
      storyImageFailed: false,
      companionEvents: [],
      companionCommands: [],
      karaokeStoryComplete: false,
      diagGameSessionReady: false,
      sessionBootReady: false,
      firstAudioChunkReceived: false,
      companionPresence: "collapsed",
      progression: null,
    });
    wsRef.current?.close();
    wsRef.current = null;
    stopMic();
  }, [stopMic, cancelPlayback]);

  useEffect(() => {
    function handleGameMessage(e: MessageEvent) {
      const data = e.data;
      if (!data || typeof data !== "object") return;
      const t = (data as { type?: string }).type;
      if (
        t &&
        [
          "ready",
          "correct",
          "round_complete",
          "round_failed",
          "game_complete",
          "game_state_update",
          "narration_request",
          "companion_event",
          "attempt_event",
        ].includes(t)
      ) {
        console.log(`  🎮 forwarded to server: ${t}`);
        sendMessageRef.current("game_event", { event: data });
      }
    }
    window.addEventListener("message", handleGameMessage);
    return () => window.removeEventListener("message", handleGameMessage);
  }, []);

  useEffect(() => {
    if (deferredUnmountCleanupRef.current) {
      clearTimeout(deferredUnmountCleanupRef.current);
      deferredUnmountCleanupRef.current = null;
    }
    return () => {
      // React StrictMode performs an immediate cleanup/remount in development.
      // Defer irreversible session teardown one task so that remount can cancel it.
      deferredUnmountCleanupRef.current = setTimeout(() => {
        deferredUnmountCleanupRef.current = null;
        if (storyImageWatchdogRef.current) {
          clearTimeout(storyImageWatchdogRef.current);
          storyImageWatchdogRef.current = null;
        }
        if (sessionStartPollRef.current) {
          clearInterval(sessionStartPollRef.current);
          sessionStartPollRef.current = null;
        }
        if (sessionStartTimeoutRef.current) {
          clearTimeout(sessionStartTimeoutRef.current);
          sessionStartTimeoutRef.current = null;
        }
        sessionStartRequestRef.current = null;
        reconnectHandshakePendingRef.current = false;
        if (sessionReconnectTimerRef.current) {
          clearTimeout(sessionReconnectTimerRef.current);
          sessionReconnectTimerRef.current = null;
        }
        stopMic();
        if (playContextRef.current) {
          playContextRef.current.close();
          playContextRef.current = null;
        }
        resetAudioAnalyser();
        analyserNodeRef.current = null;
        wsRef.current?.close();
      }, 0);
    };
  }, [stopMic]);

  const sendCanvasDone = useCallback(() => {
    console.log("  🖼️  sending canvas_done", {
      canvasRevision: state.canvas.canvasRevision,
      mode: state.canvas.mode,
    });
    sendMessage("canvas_done", {
      canvasRevision: state.canvas.canvasRevision,
      mode: state.canvas.mode,
    });
  }, [sendMessage, state.canvas.canvasRevision, state.canvas.mode]);

  const submitWorksheetAnswer = useCallback(
    (payload: { problemId: string; fieldId: string; value: string }) => {
      sendMessage("worksheet_answer", payload);
    },
    [sendMessage],
  );

  const setCompanionPresence = useCallback(
    (presence: "collapsed" | "summoned") => {
      setState((current) => ({ ...current, companionPresence: presence }));
      sendMessage("companion_presence", { state: presence });
    },
    [sendMessage],
  );

  const handleOverlayFieldChange = useCallback(
    (payload: {
      problemId: string;
      field: OverlayField;
      fields: OverlayField[];
      pageWidth: number;
      pageHeight: number;
    }) => {
      console.log("[overlay-authoring]", payload);
      if (typeof window === "undefined") return;
      const overlayWindow = window as Window & {
        __sunnyOverlayDrafts?: Record<string, unknown>;
      };
      overlayWindow.__sunnyOverlayDrafts = {
        ...(overlayWindow.__sunnyOverlayDrafts ?? {}),
        [payload.problemId]: payload,
      };
    },
    [],
  );

  return {
    state,
    startSession,
    followSessionHomework,
    bargeIn,
    endSession,
    resetToPicker,
    sendCanvasDone,
    submitWorksheetAnswer,
    handleOverlayFieldChange,
    sendMessage,
    reportScreen,
    micMuted,
    toggleMicMute,
    companionSpeechMuted,
    toggleCompanionSpeechMute,
    setCompanionPresence,
    registerMapNodeType,
    companionEvents: state.companionEvents,
    companionCommands: state.companionCommands,
    analyserNodeRef,
    releaseCompanionAudioPlayback,
  };
}

// --- Helpers ---

function pcmToAudioBuffer(ctx: AudioContext, arrayBuffer: ArrayBuffer): AudioBuffer {
  const int16 = new Int16Array(arrayBuffer);
  const audioBuffer = ctx.createBuffer(1, int16.length, 24000);
  const channel = audioBuffer.getChannelData(0);
  for (let i = 0; i < int16.length; i++) {
    channel[i] = int16[i] / 32768;
  }
  return audioBuffer;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
