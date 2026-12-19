import { setCompanionPaceForChild } from "./currencyAward";
import { liveItemNode } from "./liveItemBinding";
import { openAnswerItem, type OpenAnswerItem } from "./answerRevealGate";
import { isOnlyStopWords } from "../shared/stopWords";
import { itemAnsweredRight } from "./itemAttemptFacts";
import { canonicalJourneyLaunchable } from '../engine/learningCycleRepository';
import { reactToRewardDrop } from "./bossDropAward";
import { petFacts } from "./creatureCare";
import {presentOriginalSpellingItem,withOriginalSpellingChart,recordPresentedEngagement} from '../chart/spelling/originalResponses';
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { WebSocket } from "ws";
import {
  COMPANION_WAKE_NAMES,
  ELLI,
  getCompanionConfig,
  type ChildName,
  type CompanionConfig,
} from "../companions/loader";
import { getTtsNameForSessionChild } from "../profiles/childrenConfig";
import { getChildChart } from "../profiles/childChart";
import type { LearningObservation } from "../engine/learningCycleRepository";
import { TEST_MODE_PROMPT, normalizeSessionSubject } from "../agents/prompts";
import { getReadingCanvasPreferencesForChild } from "../utils/learningProfileIO";
import { recordSession } from "../agents/slp-recorder/recorder";
import { connectFlux, type FluxHandle } from "../deepgram-turn";
import {
  checkUserGoodbye,
  getRewardDurations,
  finalizeStatus,
  legacyAttemptsNote,
} from "./session-triggers";
import { WsTtsBridge } from "./ws-tts-bridge";
import { ServerVoiceFloor, type HeldLine } from "./voiceFloor";
import { GameNarrationRouter, requestGameNarrationForSession } from "./gameNarrationRoute";
import { createLoggedVoiceTurnLatency } from "./voiceTurnLatency";
import { estimateHeardText, interruptedExchange, isBackchannel, isEchoOfCompanion, isListeningNoise, selfEchoSource, isVerbatimEchoOfCompanion, normalizeUtterance, preAudioSpeechAction, shouldBargeIn } from "./companionTurnTaking";

/** Sunny's own speech (narration or a reply) can come back through the room mic this long after it played. */
const SELF_ECHO_WINDOW_MS = 15_000;
import { appendRewardLog } from "../agents/elli/tools/logReward";
import { mathProblem } from "../agents/elli/tools/mathProblem";
import {
  finalizeSession,
  formatLegacySessionAccuracy,
  childIdFromName,
} from "../engine/learningEngine";
import { computeProgression } from "../engine/progression";
import { writePostSessionTruthPacket } from "../engine/postSessionTruthPacket";
import { persistLearningTheoryDecision } from "../engine/learningTheoryDecision";
import { finalizeClockSession } from "../engine/clockTracker";
import {
  applyWordRadarResultToWordBank,
  type WordRadarWireResultRow,
} from "../utils/wordRadarProfile";
import { recordWordRadarAttempts } from "./recordWordRadarAttempts";
import { recordLearningAttempt } from "./learningAttemptEvents";
import { type ModelMessage } from "ai";
import { grantSpellingHelpOnRequest, markSpokenSpellingSupport, recordSpellingAudio, snapshotOnSpellingItem, type SpokenHelpTarget } from "./spellingSpeechEvidence";
import { createSpeechTools, speechScopeFor } from "./companionSpeechTools";
import { createReplayWordTools } from "./companionReplayTool";
import { createSubjectDoorTools } from "./companionSubjectDoorTool";
import { companionBoardCoreTools } from "./companionCoreTools";
import { RoomTalkBuffer, saveSessionChildFacts, summarizeAndSaveRoomTalk } from "./roomTalk";
import type { HomeworkExtractionResult } from "../agents/psychologist/psychologist";
import { GameBridge } from "./game-bridge";
import {
  REWARD_GAMES,
  TEACHING_TOOLS,
} from "./games/registry";
import { TurnStateMachine } from "./session-state";
import {
  type ActivityMode,
  type PendingGameStart,
  type MathDiscoverySupportState,
  type SessionManagerOptions,
  type SessionContext,
  type WordScaffoldSessionState,
} from "./session-context";
import {
  ActiveCanvasActivityController,
  type CanvasActivitySnapshot,
} from "./activeCanvasActivity";
import {
  type AssignmentManifest,
  type WorksheetInteractionMode,
  type WorksheetPlayerState,
} from "./assignment-player";
import {
  validateProblem,
  type CanonicalWorksheetProblem,
} from "./worksheet-problem";
import {
  type WorksheetSession,
} from "./worksheet-tools";
import { createLaunchGameTool } from "../agents/elli/tools/worksheetTools";
import { createCompanionActTool } from "../agents/tools/companionAct";
import { createSixTools } from "../agents/tools/six-tools";
import {
  buildLaunchGameTool,
} from "../agents/elli/tools/launchGame";
import { createTakeGameScreenshotTool } from "../agents/elli/tools/takeGameScreenshot";
import { dateTime } from "../agents/elli/tools/dateTime";
import {
  isDebugClaude,
  isSunnyTestMode,
  shouldPersistSessionData,
} from "../utils/runtimeMode";
import { shouldUseAdventureMapVoiceSlimToolkit } from "../utils/adventureMapAgentPolicy";
import {
  buildCurrentBoardSnapshot,
  canonicalSpellingPractice, noteSupportModeChange, noteUnfinishedExit, retainSpellingItemState,
  findCompanionTruthContradictions,
  type CurrentBoardSnapshot,
} from "./currentBoardSnapshot";
import { normalizeScreenReport, screenReportLogLine, type ScreenReport } from "./screenReport";
import { compressGameScreenshotBase64 } from "./compressGameScreenshot";
import { REWARD_CHARACTER_SVG } from "./canvas/registry";
import { canvasStatePersistsThroughBargeIn } from "../shared/canvasRenderability";
import { auditLog, ttsLogLabel } from "./audit-log";
import {
  createSpellingHomeworkGate,
  type SpellingHomeworkGate,
} from "./spelling-homework-gate";
import { sessionEventBus } from "./session-event-bus";
import {
  registerActiveVoiceSession,
  registerActiveVoiceSessionManager,
  unregisterActiveVoiceSessionIfCurrent,
  unregisterActiveVoiceSessionManager,
} from "./voice-session-registry";
import type { ExternalContextEvent } from "./companion-context/externalContextEvent";
import { RewardEngine } from "./reward-engine";
import { ServerCompanionBridge } from "./companion-bridge";
import * as gev from "./game-event-handler";
import { runHandleToolCall } from "./tool-call-router";
import { runSessionStart } from "./session-bootstrap";
import { runDirectCompanionTurnForSession, runCompanionResponseForSession, speculateCompanionResponse } from "./companion-response-runner";
import type { CompanionSpeculation } from "./companionSpeculation";
import { readDuplexMode, type DuplexMode } from "../shared/duplexMode";
import {
  hostCanvasClear,
  hostCanvasShow,
  hostCanvasStatus,
  hostRecordChildSignal,
  hostRecordProductIssue,
  hostSessionEnd,
  hostSessionLog,
  hostSessionStatus,
} from "./host-tool-handlers";
import {
  debugCreatorOpeningLineForSession,
  prependDebugClaudeDeveloperBlock,
} from "./debug-helpers";
import {
  buildSessionDebugFinalState,
  createProcessSessionDebugRecorder,
  finalizeSessionDebugPacket,
  type SessionDebugRecorder,
} from "./session-debug-recorder";
import { buildPronunciationCompleteFields } from "./flow-game-debug";
import {
  clearCreatorDiagSessionForReadingTest,
  setCreatorDiagSessionForReadingTest,
} from "./creatorDiagControls";
import {
  activeLearningSuppressionReason,
  recordPronunciationReadingStruggleSignal,
  shouldSuppressTranscriptDuringActiveLearningGame,
} from "./urgentLearningRuntime";
import {
  isSpellingAttempt,
  mathContentToSpoken,
  normalizeSessionChartChildId,
  normalizeToolName,
  shouldAcceptInterruptedTranscript,
  stripSvgFences,
} from "./sessionTextHelpers";
import { buildActivityCompanionContext, companionActivityOnScreen, companionPresenceAfterSpeech, companionScreenReport, dispositionAfterReset,
  handleCompanionPresenceTranscript, routeCompanionPresenceTranscript, prepareInstructionReadRequest, recordActivityCompanionHelp,
  resolveCompanionHelpTarget, writeCompanionHelpTarget, transitionCompanionPresence } from "./urgentLearningSupport";

export {
  tryPushCreatorDiagPronunciation,
  tryPushCreatorDiagReadingKaraoke,
} from "./creatorDiagControls";

export { isSpellingAttempt, stripSvgFences } from "./sessionTextHelpers";

export type { SessionManagerOptions } from "./session-context";

export class SessionManager {
  /** When true, child speech is not sent to the companion (silent reward games). */
  public suppressTranscripts: boolean = false;
  public companionWakeGateEnabled: boolean = false;

  public readonly chartChildId: string;
  private currentActivityState: Record<string, unknown> | null = null;
  private spellingAssessment?: gev.SpellingAssessmentState;
  private spellingLaunch?: {homeworkId:string;nodeId:string;launchId:string;launchToken?:string}; readonly voiceFloor = new ServerVoiceFloor(); readonly gameNarration = new GameNarrationRouter();
  private spellingAssessmentHistory = new Map<string, NonNullable<SessionManager["spellingAssessment"]>>();
  private mathDiscoverySupport?: MathDiscoverySupportState;
  private mathDiscoverySupportHistory = new Map<string, MathDiscoverySupportState>();
  private currentBoardSnapshot: CurrentBoardSnapshot | null = null;
  /** The kiosk's latest report of what the child sees; the only screen description Elli receives. */
  private screenReport: ScreenReport | null = null;
  private pronunciationStruggleSignals = new Set<string>();
  private lastInstructionReadRequestKey: string | null = null;
  private pendingGameNarrationPlayback: Record<string, unknown> | null = null;
  private activeGameNarrationRequestId: string | null = null;
  /** What the narrator is reading now, so her word can cut in over a different line (Ila 2026-11-30). */
  private activeGameNarrationText: string | null = null;
  private gameNarrationPlaybackTimer: ReturnType<typeof setTimeout> | null = null;
  private companionPresence: "collapsed" | "summoned" = "collapsed";
  /** What the mic hears while her companion is minimized; one digest goes to her record at session end (2026-11-23). */
  private roomTalk = new RoomTalkBuffer();
  private companionDispositionAfterSpeech:
    | "standby_after_speech"
    | "await_child_response" = "standby_after_speech";
  private companionInteractionMode: "activity_help" | "conversation" = "activity_help";

  private ws: WebSocket;
  private childName: ChildName;
  /** Phonetic / friendly name for strings sent to TTS (from children.config.json). */
  private readonly sessionTtsLabel: string;
  private companion: CompanionConfig;
  private conversationHistory: ModelMessage[] = [];
  private readonly options?: SessionManagerOptions;
  private ttsBridge: WsTtsBridge | null = null;
  /** Child message whose reply is still being written (set by the response runner). */
  inFlightReply: string | null = null;
  /** Replies restarted by the child's speech before any of the reply was heard. */
  private preAudioRestarts = 0;
  readonly voiceLatency = createLoggedVoiceTurnLatency((record) => this.debugRecorder.recordEvent("latency", "turn", record));
  private currentAbort: AbortController | null = null;
  private companionResponseTurnId = 0;
  private clearSessionTimer: (() => void) | null = null;
  private fluxHandle: FluxHandle | null = null;
  private isEnding = false;
  private sessionStartTime = 0;
  private roundNumber = 0;

  private readonly sessionId = randomUUID();
  private readonly rewardEngine = new RewardEngine();
  private readonly companionBridge = new ServerCompanionBridge();
  private readonly debugRecorder: SessionDebugRecorder;
  public debugPacketFinalized = false;

  private lastTranscript = "";
  /** Punctuation-free words of the last accepted or replayed utterance (duplicate guard). */
  private lastTranscriptKey = "";
  private lastTranscriptTime = 0;
  private lastEagerTranscript = "";
  private lastEagerTranscriptTime = 0;
  private heldCompanionEagerTranscript: string | null = null;
  private heldCompanionEagerTimer: ReturnType<typeof setTimeout> | null = null;
  /** Her Claude call started on the early end-of-turn, held until the turn is confirmed (companionSpeculation.ts). */
  public companionSpeculation: CompanionSpeculation | null = null;
  private speakingStartedAt = 0;
  /** off | shadow | live (SUNNY_DUPLEX, default shadow): see src/shared/duplexMode.ts. */
  public readonly duplexMode: DuplexMode = readDuplexMode(process.env.SUNNY_DUPLEX);
  /** When the browser started playing her current reply (client playback_started), for what the child heard. */
  private companionPlayback: { requestId: string; startedAt: number } | null = null;
  private lastCanvasWasMath = false;
  /** Latest karaoke story body from canvasShow — used for optional story illustration after reading complete. */
  private lastKaraokeStoryText = "";
  /** While true, block canvasShow so the client can show the Grok illustration without karaoke redraw. */
  public storyImagePending = false;
  /** One automatic illustration per karaoke story; reset when story text changes. Explicit sessionLog generate_image always allowed. */
  private storyImageGeneratedThisStory = false;
  /** After reading_progress event=complete, allow STT through while karaoke canvas may still be visible. */
  private karaokeReadingComplete = false;
  /** Ensures event=complete triggers at most one companion turn per karaoke story. */
  private readingProgressCompleteConsumed = false;

  /** Karaoke on screen and reader has not finished (no reading_progress complete yet). */
  private karaokeReadingInProgress(): boolean {
    if ((this.currentCanvasState as { mode?: string } | null)?.mode !== "karaoke") {
      return false;
    }
    const rp = this.ctx?.readingProgress;
    if (!rp || rp.totalWords <= 0) return false;
    if (rp.event === "complete") return false;
    return rp.wordIndex < rp.totalWords;
  }

  /** Block a second canvasShow karaoke while the child is mid-story (after first word advance). */
  public shouldBlockKaraokeCanvasRefresh(): boolean {
    if ((this.currentCanvasState as { mode?: string } | null)?.mode !== "karaoke") {
      return false;
    }
    const rp = this.ctx?.readingProgress;
    if (!rp || rp.totalWords <= 0) return false;
    if (rp.event === "complete") return false;
    return rp.wordIndex > 0;
  }

  /**
   * Reading mode: child STT is for local word match only — do not run Claude per word.
   * Diag: suppress unless utterance looks like a command to the assistant.
   */
  private shouldSuppressTranscriptDuringKaraoke(transcript: string): boolean {
    if (this.companionPresence === "summoned" && this.companionInteractionMode === "conversation") {
      console.log("  🎮 [transcript] [active-game-pass] reason=companion_conversation");
      return false;
    }
    if (
      shouldSuppressTranscriptDuringActiveLearningGame({
        transcript,
        currentActivityState: this.currentActivityState,
        currentCanvasState: this.currentCanvasState,
      })
    ) return true;
    const mode = (this.currentCanvasState as { mode?: string } | null)?.mode;
    if (mode !== "karaoke" || this.karaokeReadingComplete) return false;
    if (this.karaokeReadingInProgress()) { console.log("  📖 [karaoke] transcript suppressed during active reading"); return true; }
    const st = this.ctx?.sessionType;
    if (st === "reading") { console.log("  📖 [reading] transcript suppressed during karaoke"); return true; }
    if (st === "diag") {
      const t = transcript.trim();
      const words = t.split(/\s+/).filter(Boolean);
      const looksLikeCommand =
        t.includes("?") ||
        /^(hey|charlotte|stop|clear)\b/i.test(t) ||
        words.length > 8;
      if (!looksLikeCommand) { console.log("  📖 [diag-reading] transcript suppressed"); return true; }
    }
    return false;
  }
  /** Server-canonical record of what is currently displayed on the canvas.
   *  Updated when the canvas changes; cleared on session end and when the client
   *  is reset to idle (barge-in only does that for ephemeral modes — worksheet/games persist).
   *  Injected into each user turn so the AI knows what's already on screen. */
  private currentCanvasState: Record<string, unknown> | null = null;
  private currentCanvasRevision = 0;
  private toolCallsMadeThisTurn = 0;
  private activeWord: string | null = null;
  private isSpellingSession = false;
  public sessionStartedToolCalled = false;
  public transitionedToWork = false;

  // ── Word Builder — server owns all round state ──────────────────────────
  private wbWord: string = "";
  private wbRound: number = 0;
  public wbActive: boolean = false;
  /** round_* iframe events while SPEAKING or PROCESSING — flushed after playback or agent step */
  public pendingRoundComplete: Record<string, unknown> | null = null;
  /** Hold agent TTS until browser posts `ready` for this canvas revision */
  public gamePendingRevision: number | null = null;
  /** When true, defer ttsBridge.finish + audio_done until canvas_done or game ready */
  public deferredTtsFinish = false;
  public gameTtsFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  /** Safety: exit Word Builder if no round activity for this long */
  public wbActivityTimeout: ReturnType<typeof setTimeout> | null = null;
  /** Dedup duplicate iframe round_complete for the same round number */
  public wbLastProcessedRound = 0;
  /** After game_complete: block startWordBuilder until child spells wbWord (sessionLog). */
  public wbAwaitingSpell = false;
  /** Prevents two ok:true startWordBuilder executes in one agent step before handleToolCall runs. */
  private wbToolExecuteClaimed = false;
  /** Same for startSpellCheck / one step. */
  private spellCheckToolExecuteClaimed = false;
  // ────────────────────────────────────────────────────────────────────────

  // Legacy aliases kept for spell-check (different flow)
  public activeWordBuilderWord = "";
  private wordBuilderSessionActive = false;
  private activeSpellCheckWord = "";
  private spellCheckSessionActive = false;
  public activeWordContext: string = "";
  private wordAttemptCounts: Map<string, number> = new Map();
  private wordScaffoldState = new Map<string, WordScaffoldSessionState>();
  public pendingGameStart: PendingGameStart | null = null;

  private turnSM: TurnStateMachine;

  public readonly gameBridge = new GameBridge(
    (payload) => this.send("game_message", { forward: payload }),
    (voiceEnabled) => {
      this.suppressTranscripts = !voiceEnabled;
      console.log(`  🎮 Voice: ${voiceEnabled ? "active" : "silent"}`);
    },
  );

  /** Homework spelling list (normalized) — sessionStatus spellingWordsCompleted tracks words with sessionLog(word) */
  private spellingHomeworkWordsByNorm: string[] = [];
  private spellingHomeworkGate: SpellingHomeworkGate =
    createSpellingHomeworkGate([]);
  public spellingWordsWithAttempt = new Set<string>();
  public spaceInvadersRewardActive = false;
  public spaceInvadersRewardLaunched = false;

  /** Option C worksheet session — pure state, Claude calls tools */
  private worksheetSession: WorksheetSession | null = null;

  /** Worksheet mode — companion prompt + canvas context for assignment flow */
  private worksheetMode = false;
  private worksheetProblems: CanonicalWorksheetProblem[] = [];
  private assignmentManifest: AssignmentManifest | null = null;
  private worksheetPlayerState: WorksheetPlayerState | null = null;
  public worksheetInteractionMode: WorksheetInteractionMode = "answer_entry";
  private worksheetProblemIndex = 0;
  public worksheetRewardAfterN = 5;
  public worksheetSubjectLabel = "";
  /** Per-problem trusted/suspect cents and reveal eligibility — single source for pool + reveals. */
  /** Actual worksheet PDF/image bytes — pinned into conversation so the model sees the real worksheet */
  public worksheetPageFile: { data: Buffer; mimeType: string } | null = null;
  private readonly activeCanvasController: ActiveCanvasActivityController;

  public get activeCanvasActivity() {
    return this.activeCanvasController.state;
  }

  /** Canonical session state — drives tool filtering, canvas ownership, context injection. */
  private ctx: SessionContext | null = null;

  /** Delete all files in .prompt-cache/ to force re-generation after new homework lands. */
  public bustPromptCache(): void {
    const cacheDir = path.join(process.cwd(), ".prompt-cache");
    if (!fs.existsSync(cacheDir)) return;
    for (const file of fs.readdirSync(cacheDir)) {
      try {
        fs.unlinkSync(path.join(cacheDir, file));
      } catch {
        // best-effort
      }
    }
    console.log("  🗑️  Prompt cache cleared (new homework arrived)");
  }

  private isTeachingMathCanvas(args: Record<string, unknown>): boolean {
    if (args.mode !== "teaching") return false;
    const content = args.content;
    return (
      typeof content === "string" && /[\d]+\s*([+\-×÷])\s*[\d]+/.test(content)
    );
  }

  private isWordTeachingCanvas(args: Record<string, unknown>): boolean {
    if (args.mode !== "teaching") return false;
    if (this.isTeachingMathCanvas(args)) return false;
    const content = args.content;
    return typeof content === "string" && /[a-z]/i.test(content);
  }

  /** Map canvasShow args to legacy showCanvas shape for math/word/reward sync. */
  public showCanvasShapeFromCanvasShowArgs(
    args: Record<string, unknown>,
  ): Record<string, unknown> | null {
    const t = String(args.type ?? "");
    if (t === "text") {
      return {
        mode: "teaching",
        content: args.content,
        phonemeBoxes: args.phonemeBoxes,
      };
    }
    if (t === "math_inline") {
      return {
        mode: "teaching",
        content: args.expression,
        label: args.label,
      };
    }
    if (t === "spelling") {
      const w = String(args.spellingWord ?? args.word ?? "").trim();
      return { mode: "spelling", content: w, spellingWord: w };
    }
    if (t === "reward" || t === "championship") {
      return {
        mode: t,
        content: args.content,
        label: args.label,
        svg: args.svg,
        lottieData: args.lottieData,
      };
    }
    return null;
  }

  /** Canonical math TTS, active word, reward takeover — shared by canvasShow surface types. */
  public applyCompanionCanvasSurfaceSync(legacyArgs: Record<string, unknown>): void {
    this.lastCanvasWasMath = this.isTeachingMathCanvas(legacyArgs);
    if (this.companion.usesCanonicalMathProblem && this.lastCanvasWasMath) {
      const spoken = this.mathContentToSpoken(legacyArgs.content as string);
      this.turnSM.setCanonicalProblem(spoken);
      console.log(`  📐 Canonical problem set: "${spoken}"`);
    } else {
      this.turnSM.setCanonicalProblem(null);
    }
    if (this.companion.tracksActiveWord && this.isWordTeachingCanvas(legacyArgs)) {
      const word = (legacyArgs.content as string | undefined)?.trim() ?? null;
      this.activeWord = word;
      if (word) console.log(`  📝 Active word set: "${word}"`);
      const boxes = legacyArgs.phonemeBoxes as
        | Array<{ position: string; value: string; highlighted: boolean }>
        | undefined;
      if (boxes) {
        const emptyBoxes = boxes.filter(
          (b) => b.value === "" || b.value == null,
        );
        if (emptyBoxes.length > 0) {
          const positions = emptyBoxes.map((b) => b.position).join(", ");
          console.warn(
            `  ⚠️  phonemeBoxes with empty value for word "${word ?? "?"}": [${positions}] — boxes will appear blank on screen`,
          );
        }
      }
    } else if (this.companion.tracksActiveWord) {
      if (legacyArgs.mode === "spelling") {
        const w = String(
          legacyArgs.spellingWord ?? legacyArgs.content ?? "",
        ).trim();
        this.activeWord = w || null;
      } else {
        this.activeWord = null;
      }
    }
    const mode = legacyArgs.mode as string;
    if (mode === "reward" || mode === "championship") {
      const { takeover_ms } = getRewardDurations(this.childName);
      const rewardSvg =
        typeof legacyArgs.svg === "string"
          ? stripSvgFences(legacyArgs.svg)
          : legacyArgs.svg;
      this.send("reward", {
        rewardStyle: "takeover",
        svg: rewardSvg as string | undefined,
        label: legacyArgs.label as string | undefined,
        lottieData: legacyArgs.lottieData as
          | Record<string, unknown>
          | undefined,
        displayDuration_ms: takeover_ms,
      });
      this.rewardEngine.logRewardEvent("takeover", takeover_ms);
    }
    if (this.ctx) this.broadcastContext();
  }

  public setActiveCanvasActivity(
    mode: ActivityMode,
    opts: {
      resumable?: boolean;
      reason?: string;
      snapshot?: CanvasActivitySnapshot | null;
    } = {},
  ): void {
    this.activeCanvasController.set(mode, opts);
  }

  private clearActiveCanvasActivity(): void {
    this.activeCanvasController.clear();
  }

  private isPauseForCheckInRequest(transcript: string): boolean {
    return this.activeCanvasController.isPauseRequest(transcript);
  }

  private isResumeActivityRequest(transcript: string): boolean {
    return this.activeCanvasController.isResumeRequest(transcript);
  }

  private captureActiveCanvasSnapshot(): CanvasActivitySnapshot | null {
    return this.activeCanvasController.capture();
  }

  private async pauseActiveCanvasForCheckIn(reason: string): Promise<boolean> {
    return this.activeCanvasController.pause(reason);
  }

  private async resumeActiveCanvasActivity(
    replayQuestion = true,
  ): Promise<boolean> {
    return this.activeCanvasController.resume(replayQuestion);
  }

  /**
   * Convert a math canvas string like "16 - 8" or "7 + 9" into spoken TTS form.
   * The server speaks the problem — Claude only speaks feedback ("Nice!").
   */
  private mathContentToSpoken(content: string): string {
    return mathContentToSpoken(content);
  }

  /**
   * @param diagKioskFast — picker "Creator / Diag": skip homework load, classifier, extraction, care plan.
   */
  constructor(
    ws: WebSocket,
    childName: ChildName,
    private readonly diagKioskFast = false,
    options?: SessionManagerOptions,
  ) {
    this.ws = ws;
    this.childName = childName;
    this.sessionTtsLabel = getTtsNameForSessionChild(childName);
    this.options = options;
    this.chartChildId = normalizeSessionChartChildId(options?.chartChildId, childIdFromName(childName));
    const requestedCompanion = process.env.SUNNY_COMPANION_ID?.trim().toLowerCase();
    this.companion = requestedCompanion === "elli"
      ? { ...ELLI, childName }
      : getCompanionConfig(childName);
    if (requestedCompanion === "elli") {
      console.log(`  🎮 [companion] acceptance override child=${childName} companion=Elli`);
    }
    this.debugRecorder = createProcessSessionDebugRecorder({
      sessionId: this.sessionId,
      childName, chartChildId: this.chartChildId, homeworkId: options?.homeworkId, companion: this.companion.name,
      subject: diagKioskFast
        ? "diag"
        : normalizeSessionSubject(process.env.SUNNY_SUBJECT),
      mode: process.env.SUNNY_MODE || (isSunnyTestMode() ? "test" : "default"),
    });
    this.debugRecorder.recordEvent("session", "constructed", {
      diagKiosk: diagKioskFast,
      silentTts: options?.silentTts === true,
      sttOnly: options?.sttOnly === true,
      chartChildId: this.chartChildId,
      homeworkId: options?.homeworkId,
    });

    if (isSunnyTestMode()) {
      this.companion = {
        ...this.companion,
        systemPrompt: prependDebugClaudeDeveloperBlock(
          TEST_MODE_PROMPT(childName),
        ),
        openingLine: `[TEST MODE] Diagnostic session for ${this.sessionTtsLabel}. Ready. Give me a tool call to verify.`,
      };
      if (isDebugClaude()) {
        this.companion = {
          ...this.companion,
          openingLine: debugCreatorOpeningLineForSession(this),
        };
      }
      console.log(
        `  🧪 TEST MODE active — diagnostic prompt loaded for ${childName}`,
      );
    }

    this.turnSM = new TurnStateMachine(
      (text) => this.ttsBridge?.sendText(text),
      (msg) => console.log(msg),
      (state) => {
        this.send("session_state", { state });
        this.debugRecorder.recordEvent("turn", "state_changed", { state });
        if (state === "SPEAKING") this.speakingStartedAt = Date.now();
        else if (state === "IDLE") this.speakingStartedAt = 0;
        const held = this.voiceFloor?.companionTurn(state); // her turn ended: the narrator's waiting line plays now
        if (held) this.playHeldNarration(held);
      },
    );
    this.voiceFloor.onRelease(held => this.playHeldNarration(held)); // a stuck turn never strands the game's word

    this.activeCanvasController = new ActiveCanvasActivityController({
      readCanvasState: () => this.currentCanvasState,
      clearCanvasState: () => { this.currentCanvasState = null; },
      restoreCanvasState: (state) => { this.currentCanvasState = state; },
      readContextCanvas: () => this.ctx
        ? { ...this.ctx.canvas.current } as Record<string, unknown>
        : undefined,
      updateContextCanvas: (state) => { this.ctx?.updateCanvas(state as any); },
      readWorksheet: () => ({
        problemIndex: this.worksheetProblemIndex,
        question: this.worksheetProblems[this.worksheetProblemIndex]?.question ?? "",
      }),
      restoreWorksheetProblemIndex: (problemIndex) => {
        this.worksheetProblemIndex = problemIndex;
      },
      readWordBuilder: () => ({ word: this.wbWord, round: this.wbRound }),
      readSpellCheck: () => ({ word: this.activeSpellCheckWord }),
      clearPendingGameStart: () => { this.pendingGameStart = null; },
      syncActivity: (state) => {
        this.ctx?.updateActivity({
          mode: state.mode,
          pauseState: state.pauseState,
          hidden: state.pauseState === "paused_for_checkin",
          reason: state.reason,
        });
      },
      sendCanvas: (payload) => this.send("canvas_draw", payload),
      broadcastContext: () => this.broadcastContext(),
      replayWorksheetQuestion: (question) => this.handleCompanionTurn(question),
    });

    const cid = this.chartChildId;
    this.rewardEngine.attach(
      (type, data) => this.send(type, data),
      this.childName,
      cid,
      this.sessionId,
    );
    this.companionBridge.attach(
      cid,
      (type, data) => this.send(type, data),
      this.diagKioskFast,
    );
    registerActiveVoiceSession(cid, this.sessionId);
    registerActiveVoiceSessionManager(cid, this);
  }

  public refreshSpellingHomeworkGate(): void {
    this.spellingHomeworkGate = createSpellingHomeworkGate(
      this.spellingHomeworkWordsByNorm,
    );
  }

  private screenshotPending: {
    resolve: (v: string | null) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  requestGameScreenshot(
    callback: (base64: string | null) => void,
  ): void {
    if (this.screenshotPending) {
      clearTimeout(this.screenshotPending.timer);
      this.screenshotPending.resolve(null);
    }
    const timer = setTimeout(() => {
      if (this.screenshotPending) {
        this.screenshotPending = null;
        callback(null);
      }
    }, 5000);
    this.screenshotPending = {
      resolve: (data) => {
        clearTimeout(timer);
        this.screenshotPending = null;
        callback(data);
      },
      timer,
    };
    this.send("screenshot_request", {});
  }

  /** Voice client posts base64 after `screenshot_request` (PNG base64 without data URL prefix). */
  receiveScreenshot(data: string | null): void {
    const p = this.screenshotPending;
    if (!p) return;
    clearTimeout(p.timer);
    this.screenshotPending = null;
    if (!data) {
      p.resolve(null);
      return;
    }
    void compressGameScreenshotBase64(data)
      .then((compressed) => {
        p.resolve(compressed);
      })
      .catch((err: unknown) => {
        console.warn(
          "  ⚠️  screenshot compress failed — forwarding original:",
          err,
        );
        p.resolve(data);
      });
  }

  injectGameContext(state: Record<string, unknown>): void {
    this.updateCurrentBoardSnapshot(state);
  }

  updateCurrentBoardSnapshot(state: Record<string, unknown>): void {
    if (this.spellingLaunch?.launchToken && (state.itemId || state.nodeId === this.spellingLaunch.nodeId)
      && state.launchToken !== this.spellingLaunch.launchToken
      && state.phase !== "opening" && state.phase !== "launched") {
      this.recordDebugEvent("spelling", "stale_context_ignored", { itemId: state.itemId });
      return;
    }
    this.gameNarration?.noteScreen(state);
    const previous = this.currentBoardSnapshot;
    state = noteUnfinishedExit(retainSpellingItemState(state, previous, this.spellingAssessment, this.spellingLaunch), previous);
    if (previous?.itemId && (state.itemId && state.itemId !== previous.itemId
      || state.nodeId && state.nodeId !== previous.nodeId || state.phase === "closed")) {
      const audio = this.ttsBridge?.currentPlaybackIdentity?.();
      if (!(state.itemId && audio?.itemId === state.itemId && audio?.launchToken === state.launchToken)
        && (this.currentAbort || this.activeGameNarrationRequestId || this.pendingGameNarrationPlayback
          || this.turnSM?.getState?.() === "SPEAKING")) this.bargeIn();
      this.turnSM?.clearPendingTranscript?.("activity_item_changed");
      this.activeWordContext = "";
      console.log(" 🎮 [companion] [item-changed] [obsolete-speech-retired]");
    }
    if (state.phase === "closed" && this.spellingLaunch
      && state.nodeId === this.spellingLaunch.nodeId && state.launchToken === this.spellingLaunch.launchToken) {
      this.spellingLaunch = undefined;
      this.spellingAssessment = undefined;
      console.log(" 🎮 [spelling] [node-launch] [released]");
    }
    if (state.phase === "opening" || state.phase === "launched") {
      const cycle = getChildChart(this.chartChildId).learningCycle;
      if (cycle?.domain === "spelling") {
        const node = cycle.nodes.find(node => node.nodeId === state.nodeId);
        this.spellingLaunch = node && (canonicalJourneyLaunchable(cycle,node.nodeId) ?? ["ready", "active", "completed"].includes(node.state))
          ? {homeworkId:cycle.homeworkId,nodeId:node.nodeId,launchId:randomUUID(),...(typeof state.launchToken === "string" ? {launchToken:state.launchToken} : {})} : undefined;
        console.log(` 🎮 [spelling] [node-launch] [${this.spellingLaunch ? "recorded" : "rejected"}] node=${String(state.nodeId)} launch=${this.spellingLaunch?.launchId ?? "unknown"}`);
      }
    }
    if (state.assessmentMode === true || state.practiceCapture === true) {
      this.spellingAssessmentHistory ??= new Map();
      const itemId = String(state.itemId ?? "");
      this.spellingAssessment = gev.bindSpellingAssessment({ state, cycle: getChildChart(this.chartChildId).learningCycle,
        current: this.spellingAssessment, history: this.spellingAssessmentHistory, launch:this.spellingLaunch });
      const assessment=this.spellingAssessment;
      if((state.phase === "response" || (state.practiceCapture === true && (state.phase === "flash" || state.spellingItemOpened === true))) && assessment?.launchId && !assessment.chartItemId){
        try { const presentation=withOriginalSpellingChart(this.chartChildId,db=>presentOriginalSpellingItem(db,{
          assignmentId:assessment.homeworkId,sessionId:this.sessionId,nodeId:assessment.nodeId,launchId:assessment.launchId!,sourceItemId:assessment.itemId,word:assessment.word.normalize('NFC').toLowerCase(),instrument:assessment.instrument,
          shown:{lettersVisible:assessment.lettersVisible,hint:assessment.instrument=== "practice" ? null : false,companionHelp:assessment.supportIds.length>0 ? true : assessment.instrument=== "practice" ? null : false},
        }));
        if(presentation)assessment.chartItemId=String(presentation.payload.itemId); } catch(error) { console.error(` 🎮 [spelling-presentation] [chart-write] [failed] item=${assessment.itemId}`,error); }
      }

    }
    const metric=state.engagement as {id?:unknown;metric?:unknown;value?:unknown}|undefined;
    const measured=this.spellingAssessment;
    if(metric && measured && measured.nodeId===state.nodeId && measured.itemId===state.itemId && measured.launchToken===state.launchToken && typeof metric.id==='string' && ['first_input_ms','idle_gap_ms','erase_burst'].includes(String(metric.metric)) && Number.isSafeInteger(metric.value) && Number(metric.value)>=0) {
      this.recordSpellingEngagement(measured,metric.metric as 'first_input_ms'|'idle_gap_ms'|'erase_burst',metric.id,Number(metric.value));
    }
    const incomingPhase = String(state.phase ?? "").trim();
    const incomingNodeId = String(state.nodeId ?? "").trim();
    if (
      this.currentBoardSnapshot?.phase === "node_complete" &&
      incomingPhase !== "node_complete" &&
      !incomingNodeId
    ) {
      console.log("  🎮 [board-snapshot] [ignored] stale state after node_complete");
      return;
    }
    const cycle = getChildChart(this.chartChildId).learningCycle;
    const canonicalPractice = canonicalSpellingPractice(cycle, this.spellingLaunch, this.spellingAssessment, state); const snapshot = buildCurrentBoardSnapshot({ childId: this.chartChildId, sessionId: this.sessionId, state, assessment: this.spellingAssessment, canonicalPractice, helpGranted: this.spellingAssessment?.helpRequested === true && this.spellingAssessment.itemId === state.itemId });
    this.currentBoardSnapshot = noteSupportModeChange(this.currentBoardSnapshot, snapshot, { canonicalPractice, answerVisibility: state.answerVisibility });
    if (snapshot.nodeId && snapshot.itemId && !["complete", "closed", "won", "lost"].includes(String(snapshot.phase))) this.bindMathDiscoverySupport(snapshot.nodeId, snapshot.itemId);
    this.currentActivityState = {
      ...snapshot,
      currentWord: snapshot.currentTarget,
      updatedAt: snapshot.updatedAt,
    };
  }

  private recordSpellingEngagement(assessment:gev.SpellingAssessmentState|undefined,metric:"audio_replays"|"help_requests"|"first_input_ms"|"idle_gap_ms"|"erase_burst",sourceId:string,value=1):void {
    if(!assessment?.chartItemId || !assessment.launchId)return;
    try { withOriginalSpellingChart(this.chartChildId,db=>recordPresentedEngagement(db,{sessionId:this.sessionId,itemId:assessment.chartItemId!,observationId:`${assessment.launchId}:${metric}:${sourceId}`,metric,value})); }
    catch(error) { console.error(' 🎮 [spelling-engagement] [measurement] [failed]',error); }
  }

  public setCompanionPresence(
    state: "collapsed" | "summoned",
    reason: "client" | "voice" | "read_instruction" = "client",
  ): void {
    if (state === "collapsed") {
      this.clearHeldCompanionEagerTranscript("presence_collapsed");
    }
    const newlySummoned = state === "summoned" && this.companionPresence !== "summoned";
    const next = transitionCompanionPresence({ state, reason });
    this.companionPresence = next.presence;
    if (state === "summoned") {
      // Summoning Elli is a help request (engagement), never help by itself.
      const assessment = this.spellingAssessment;
      if (newlySummoned && assessment && snapshotOnSpellingItem(assessment, this.currentBoardSnapshot)
        && companionActivityOnScreen({ childId: this.chartChildId, ...companionScreenReport(this.options, this.screenReport), activityNodeId: assessment.nodeId })) this.recordSpellingEngagement(assessment, "help_requests", randomUUID());
    }
    // Summoning her companion marks the open math problem assisted, only while its activity is on her screen (12/16).
    const math = this.mathDiscoverySupport;
    if (state === "summoned" && math && !math.supportIds.length
      && companionActivityOnScreen({ childId: this.chartChildId, ...companionScreenReport(this.options, this.screenReport), activityNodeId: math.nodeId })) math.supportIds.push(`support:${this.sessionId}:${math.itemId}`);
    this.companionInteractionMode = next.mode;
    this.send("companion_presence", { state, reason });
    console.log(`  🎮 [companion-presence] [${state}] reason=${reason}`);
  }

  public resetCompanionDispositionAfterSpeech(): void {
    this.companionDispositionAfterSpeech = dispositionAfterReset(this.companionInteractionMode);
  }

  public applyCompanionDispositionAfterSpeech(): void {
    const action = companionPresenceAfterSpeech({
      presence: this.companionPresence,
      mode: this.companionInteractionMode,
      disposition: this.companionDispositionAfterSpeech,
    });
    if (action === "conversation_open") {
      console.log("  🎮 [companion-presence] [conversation-open] reason=child_started");
      return;
    }
    if (action === "await_child_response") {
      console.log("  🎮 [companion-presence] [await_child_response] reason=model_disposition");
      return;
    }
    if (action === "collapse") this.setCompanionPresence("collapsed", "voice");
  }

  private lastJourneyChoiceRequest?:string;
  private readonly rewardDropsReacted = new Set<string>();

  public async requestJourneyChoiceSupport(choiceId:string,requestId:string):Promise<void> {
    if (this.lastJourneyChoiceRequest===requestId) return;
    const board = getChildChart(this.chartChildId).activeSessionPlan?.adventureBoard;
    const choice = board?.choiceSets?.find(set=>set.id===choiceId);
    const portal = board?.nodes.find(node=>node.choiceSetId===choiceId);
    if (!board?.definition || !choice || portal?.state!=='available') throw new Error('journey_choice_not_available');
    this.lastJourneyChoiceRequest=requestId;
    this.updateCurrentBoardSnapshot({phase:'choice_open',boardState:'choosing_path',intentPurpose:choice.title,
      availableActions:choice.options.filter(option=>option.state==='available').map(option=>option.label),
      progress:JSON.stringify(choice.options.map(option=>({id:option.id,label:option.label,state:option.state,description:option.description}))),
    });
    this.setCompanionPresence('summoned','client');
    this.resetCompanionDispositionAfterSpeech();
    console.log(` 🎮 [journey] [choice-addressed] [${choiceId}] request=${requestId}`);
    if (this.turnSM.getState()!=='IDLE' || this.activeGameNarrationRequestId || this.pendingGameNarrationPlayback) this.bargeIn();
    await this.runCompanionResponse('[System event: displayed path choice opened] Available options are in the live board snapshot. No option has been selected.', 'system');
  }

  /** She just caught a pet (Ila 11/22: "I didn't get to name her"): the companion hears the facts, asks in its own words. */
  public async reactToCaughtPet(): Promise<void> {
    const facts = petFacts(this.chartChildId, { petTool: true });
    if (!facts) return;
    // Summoned, like a path choice: the name she says next is heard without a wake phrase (11/22 log: ambient-ignored).
    this.setCompanionPresence("summoned", "client");
    this.resetCompanionDispositionAfterSpeech();
    if (this.turnSM.getState() !== "IDLE" || this.activeGameNarrationRequestId || this.pendingGameNarrationPlayback) this.bargeIn();
    await this.runCompanionResponse(`[System event: she just caught a pet]\n${facts}`, "system");
  }

  /** A chest she opened held a bonus: the companion reacts to what the server saved (bossDropAward.ts). */
  public reactToRewardDrop(input: { homeworkId: string; nodeId: string }): Promise<void> { return reactToRewardDrop({ chartChildId: this.chartChildId, reacted: this.rewardDropsReacted, bargeIn: () => this.bargeIn(), respond: text => this.runCompanionResponse(text, "system"), busy: () => this.turnSM.getState() !== "IDLE" || Boolean(this.activeGameNarrationRequestId || this.pendingGameNarrationPlayback) }, input); }
  public async requestInstructionReadAloud(input: {
    nodeId: string;
    activityId: string;
    itemId: string;
    prompt: string;
    requestCount: number;
    answerVisibility: string;
    measurementRole?: "instruction" | "practice" | "fresh_checkpoint";
    trigger?: "guided_prompt" | "child_request";
  }): Promise<void> {
    const request = prepareInstructionReadRequest({
      ...input,
      previousRequestKey: this.lastInstructionReadRequestKey,
    });
    if (!request) return;
    this.lastInstructionReadRequestKey = request.requestKey;
    this.bindMathDiscoverySupport(input.nodeId, input.itemId);
    this.setCompanionPresence("summoned", "read_instruction");
    this.resetCompanionDispositionAfterSpeech();
    this.recordGameTrace(request.trace);
    console.log(`  🎮 [companion-help] [agent-support] node=${input.nodeId} item=${input.itemId} trigger=${input.trigger ?? "child_request"}`);
    if (this.turnSM.getState() !== "IDLE" || this.activeGameNarrationRequestId || this.pendingGameNarrationPlayback) this.bargeIn();
    try {
      await this.runCompanionResponse(request.prompt, "system");
    } finally {
      if (
        this.lastInstructionReadRequestKey === request.requestKey
        && this.companionPresence === "summoned"
        && this.companionInteractionMode === "activity_help"
      ) {
        this.applyCompanionDispositionAfterSpeech();
      }
    }
  }

  /**
   * Queue a one-shot map node completion summary for the next companion turn.
   * Survives subsequent `injectGameContext` calls until consumed (merged first in take).
   */
  public queueNodeCompletionHandoff(state: Record<string, unknown>): void {
    this.updateCurrentBoardSnapshot(state);
  }

  public updateScreenReport(raw: unknown): void {
    const report = normalizeScreenReport(raw);
    if (!report) {
      console.warn(" 🎮 [screen] [report] [rejected] malformed");
      return;
    }
    this.screenReport = report; this.debugRecorder?.recordEvent?.("screen", "report", { ...report }); // saved for learning vs play minutes (2026-11-10)
    console.log(screenReportLogLine(report));
  }

  public buildCurrentBoardContextForTurn(childSpeech?: string): string {
    return buildActivityCompanionContext({
      ...companionScreenReport(this.options, this.screenReport),
      snapshot: this.currentBoardSnapshot,
      childSpeech, speechRate: this.ttsBridge?.getSpeechRate?.(speechScopeFor(this.currentBoardSnapshot)),
      childId: this.chartChildId,
      companionId: this.companion.name,
      presence: this.companionPresence,
      spellingAssessment: this.spellingLaunch ? this.spellingAssessment : undefined,
    });
  }

  /** Who a reply would help, fixed when the turn starts (review M1): the open item and the spelling item, from screen truth. */
  public companionHelpTarget(source: "user" | "system"): SpokenHelpTarget {
    const screen = companionScreenReport(this.options, this.screenReport), assessment = this.spellingAssessment;
    return { ...resolveCompanionHelpTarget({ childId: this.chartChildId, snapshot: this.currentBoardSnapshot, ...screen, presence: this.companionPresence, source }),
      spelling: assessment && companionActivityOnScreen({ childId: this.chartChildId, ...screen, activityNodeId: assessment.nodeId }) ? { assessment, snapshot: this.currentBoardSnapshot } : undefined };
  }
  /** Her companion spoke (`spoken` so far): help on the target, once; a measured word only when the words give its spelling. */
  public noteCompanionHelpSpoken(target: SpokenHelpTarget, spoken: string): boolean { markSpokenSpellingSupport(target.spelling, spoken, this.currentBoardSnapshot); return writeCompanionHelpTarget(target); }
  /** Any reply of hers, child-asked or game-invited; true if an activity was on screen when the turn started. */
  public recordCompanionReplySupport(companionText: string, source: "user" | "system" = "system", target = this.companionHelpTarget(source)): boolean { return this.noteCompanionHelpSpoken(target, companionText); }

  public recordCompanionHelpTurn(userMessage: string, companionText: string, target?: SpokenHelpTarget): void {
    const activityOnScreen = companionText.trim() ? this.recordCompanionReplySupport(companionText, "user", target) : false; // a silent reply is no help given
    recordActivityCompanionHelp({ childId: this.chartChildId, companionId: this.companion.name, userMessage, companionText,
      snapshot: this.currentBoardSnapshot, presence: this.companionPresence, mode: this.companionInteractionMode, activityOnScreen, sessionId: this.sessionId });
  }

  public recordCompanionTruthContradictions(response: string): string[] {
    const contradictions = findCompanionTruthContradictions(response, this.currentBoardSnapshot);
    for (const code of contradictions) {
      console.warn(`  🎮 [companion-truth] [contradiction] ${code}`);
      this.recordGameTrace({
        type: "companion_truth_contradiction",
        code,
        game: this.currentBoardSnapshot?.game,
        activityId: this.currentBoardSnapshot?.activityId,
        nodeId: this.currentBoardSnapshot?.nodeId, itemId: this.currentBoardSnapshot?.itemId,
        spellingSupportMode: this.currentBoardSnapshot?.spellingSupportMode, answerVisibility: this.currentBoardSnapshot?.answerVisibility,
        phase: this.currentBoardSnapshot?.phase,
        accuracy: this.currentBoardSnapshot?.accuracy,
        evidenceTier: this.currentBoardSnapshot?.evidenceTier,
        masteryEligible: this.currentBoardSnapshot?.masteryEligible,
        questState: this.currentBoardSnapshot?.questState,
        bossState: this.currentBoardSnapshot?.bossState,
        response: response.slice(0, 240),
      });
    }
    return contradictions;
  }

  getFreshActivityStateForScreenshot(): Record<string, unknown> | null {
    const state = this.currentActivityState;
    if (!state) return null;
    const updatedAt = typeof state.updatedAt === "string" ? Date.parse(state.updatedAt) : 0;
    if (!updatedAt || Number.isNaN(updatedAt)) return state;
    return Date.now() - updatedAt <= 15_000 ? state : null;
  }

  /** Returns 0–2 synthetic messages for the next Claude call, then clears (never accumulates). */
  takePendingGameContextMessages(): ModelMessage[] {
    return [
    ];
  }

  private send(type: string, payload: Record<string, unknown> = {}): void {
    if (
      type === "session_started" ||
      type === "session_ended" ||
      type === "error" ||
      type === "session_state"
    ) {
      this.debugRecorder.recordEvent("ws", "send", { type, ...payload });
    } else if (type === "canvas_draw") {
      this.debugRecorder.recordEvent("canvas", "draw", {
        mode: payload.mode,
        canvasRevision: payload.canvasRevision,
      });
    } else if (type === "tool_call") {
      this.debugRecorder.recordEvent("tool", "client_result", {
        tool: payload.tool,
      });
    }
    if (this.ws.readyState === this.ws.OPEN) {
      this.ws.send(
        JSON.stringify({
          type,
          timestamp: new Date().toISOString(),
          ...payload,
        }),
      );
    }
  }

  recordDebugEvent(component: string, action: string, fields: Record<string, unknown> = {}): void {
    this.debugRecorder.recordEvent(component, action, component === "client_audio" ? {...fields,
      game:this.currentBoardSnapshot?.game, phase:this.currentBoardSnapshot?.phase,
      nodeId:this.currentBoardSnapshot?.nodeId, companionPresence:this.companionPresence} : fields);
  }
  recordGameTrace(fields: Record<string, unknown>): void {
    this.debugRecorder.recordGameTrace(fields);
  }

  recordGameSummary(fields: Record<string, unknown>): void {
    this.debugRecorder.recordGameSummary(fields);
  }
  recordDebugTranscript(role: "user" | "assistant" | "system", text: string): void {
    this.debugRecorder.recordTranscript(role, text);
  }
  recordDebugError(message: string, detail?: unknown): void {
    this.debugRecorder.recordError(message, detail);
  }

  public emitRewardAttempt(correct: boolean, word?: string, domain?: string): void {
    const cid = this.chartChildId;
    const ts = Date.now();
    if (correct) {
      sessionEventBus.fire({
        type: "correct_answer",
        childId: cid,
        sessionId: this.sessionId,
        data:
          word !== undefined
            ? { word, ...(domain !== undefined ? { domain } : {}) }
            : undefined,
        timestamp: ts,
      });
    } else {
      sessionEventBus.fire({
        type: "wrong_answer",
        childId: cid,
        sessionId: this.sessionId,
        data: word !== undefined ? { word } : undefined,
        timestamp: ts,
      });
    }
  }
  async start(): Promise<void> {
    this.debugRecorder.recordEvent("session", "start_requested", {
      childName: this.childName,
      companionName: this.companion.name,
    });
    await runSessionStart(this, {
      registerCreatorDiagReadingSession: (s) => setCreatorDiagSessionForReadingTest(s),
    });
    this.debugRecorder.recordEvent("session", "started", {
      sessionType: this.ctx?.sessionType,
      companionName: this.companion.name,
    });
  }

  /** The browser started playing a reply (client_audio_status playback_started). */
  public notePlaybackStarted(requestId: unknown, now = Date.now()): void {
    if (typeof requestId !== "string" || !requestId.startsWith("companion:")) return;
    this.companionPlayback = { requestId, startedAt: now };
  }

  /** What the child most likely heard of her current reply before cutting in (estimate, never more than was played). */
  private heardCompanionText(now = Date.now()): string {
    const sent = this.turnSM.spokenText();
    const delivered = this.ttsBridge?.deliveredAudio?.();
    const playback = this.companionPlayback;
    // No voice on this session: her words were only on screen, so she saw all that was sent.
    if (!delivered) return sent;
    if (!playback || delivered.requestId !== playback.requestId) {
      console.log(` 🎮 [barge-in] [heard] [none] reason=no_playback sent_words=${sent.split(/\s+/).filter(Boolean).length}`);
      return "";
    }
    const heard = estimateHeardText(sent, { playedMs: now - playback.startedAt, deliveredMs: delivered.ms, speechRate: this.ttsBridge?.getSpeechRate?.() });
    console.log(` 🎮 [barge-in] [heard] [estimated] heard_words=${heard.split(/\s+/).filter(Boolean).length} sent_words=${sent.split(/\s+/).filter(Boolean).length} played_ms=${now - playback.startedAt} delivered_ms=${delivered.ms}`);
    return heard;
  }

  /** Inject a transcript directly — used by test harness to bypass Deepgram */
  injectTranscript(text: string): void {
    this.handleEndOfTurn(text).catch(console.error);
  }

  receiveAudio(pcm: Buffer): void {
    this.fluxHandle?.sendAudio(pcm);
  }

  /** Append background context from an external event without triggering a new agent turn (GAME-EVENT-001). */
  public noteExternalEvent(event: ExternalContextEvent): void {
    this.conversationHistory.push({
      role: "user",
      content: `[background: ${event.source}] ${event.summary}`,
    });
  }

  private playHeldNarration(held: HeldLine): void {
    void this.speakGameNarration(held.text, held.metadata).catch((error: unknown) => console.error(" 🎮 [game-narration] [released] [failed]", error));
  }
  public requestGameNarration(text: string, metadata: Record<string, unknown> = {}): Promise<void> { return requestGameNarrationForSession(this as never, text, metadata); }
  /** Her own words from an earlier turn (a check-in she scheduled), spoken in her voice, never the narrator's. */
  public runCompanionCheckIn(facts: string): Promise<void> { return this.runCompanionResponse(facts, "system"); }

  /** The narrator: reads on-screen game text and test words in the narrator voice (callers go through requestGameNarration). */
  public async speakGameNarration(
    text: string,
    metadata: Record<string, unknown> = {},
  ): Promise<void> { if (this.voiceFloor?.narratorMayStart(text, metadata) === false) return; // she has the floor: it waits
    const busy = Boolean(this.activeGameNarrationRequestId || this.pendingGameNarrationPlayback);
    // Her word (a tap or the test word) cuts in over any other line; the same line already playing is not restarted.
    if (busy && metadata.narration === "test_word" && this.activeGameNarrationText !== text) {
      console.log(`  🎮 [game-narration] [cut-in] her word replaces the line still playing`);
      this.bargeIn();
    } else if (busy) {
      this.debugRecorder.recordEvent("game_narration", "request_suppressed", {
        reason: "playback_in_progress",
        requestId: this.activeGameNarrationRequestId ?? this.pendingGameNarrationPlayback?.requestId,
        itemId: metadata.itemId,
        activityId: metadata.activityId,
      });
      console.log("  🎮 [game-narration] [suppressed] reason=playback_in_progress");
      return;
    }
    const requestId = randomUUID();
    if (this.currentAbort || this.turnSM?.getState?.() === "SPEAKING") this.bargeIn();
    this.activeGameNarrationRequestId = requestId;
    this.activeGameNarrationText = text;
    const assessment = metadata.assessmentMode === true ? this.spellingAssessment : undefined;
    let spoken = false;
    this.ttsBridge?.beginPlayback(requestId, String(metadata.itemId ?? assessment?.itemId ?? ""), Boolean(assessment), true, typeof metadata.launchToken === "string" ? metadata.launchToken : this.currentBoardSnapshot?.launchToken ?? this.spellingLaunch?.launchToken, Boolean(assessment) || metadata.narration === "test_word");
    try {
      spoken = await gev.narrateGameStimulus({ text, metadata, childName: this.childName, ttsLabel: this.sessionTtsLabel,
        bridge: this.ttsBridge, assessment,
        record: (action, event) => this.debugRecorder.recordEvent("game_narration", action, { ...event, requestId }) });
    } catch (error) {
      // Every audio_start gets exactly one audio_done, even when the voice fails; otherwise the
      // browser keeps the microphone closed waiting for speech that will never come.
      this.activeGameNarrationRequestId = null; this.voiceFloor?.narratorEnded();
      const reason = error instanceof Error ? error.message : String(error);
      this.send("audio_done", { requestId, failed: true, reason, ...(assessment ? { requiresAudio: true } : {}), ...(metadata.itemId ?? assessment?.itemId ? { itemId: String(metadata.itemId ?? assessment?.itemId) } : {}) });
      console.warn(` 🎮 [session-audio] [playback] [failed-released] request=${requestId} reason=${reason}`);
      throw error;
    }
    if (this.activeGameNarrationRequestId !== requestId) {
      this.debugRecorder.recordEvent("game_narration", "synthesis_discarded", {
        reason: "ownership_released_during_synthesis",
        requestId,
        itemId: metadata.itemId,
      });
      return;
    }
    if (spoken) {
    const audioItem = assessment ?? (this.spellingAssessment?.launchId === this.spellingLaunch?.launchId && metadata.nodeId === this.spellingAssessment?.nodeId && metadata.itemId === this.spellingAssessment?.itemId && metadata.launchToken === this.spellingLaunch?.launchToken ? this.spellingAssessment : undefined);
      this.pendingGameNarrationPlayback = {
        requestId,
        activityId: metadata.activityId,
        nodeId: metadata.nodeId,
        itemId: metadata.itemId,
        reason: metadata.reason, speechRates: this.ttsBridge?.getAudioRatesThisTurn?.() ?? null,
        ...(audioItem ? { assessmentItemId: audioItem.itemId, assessmentLaunchId:audioItem.launchId } : {}),
      };
      if (assessment) {
        this.send("audio_done", { requiresAudio: true, requestId, itemId: assessment.itemId });
      } else {
        this.send("audio_done", { requestId, ...(metadata.itemId ? { itemId: metadata.itemId } : {}) });
      }
      gev.armGameNarrationPlaybackTimer(this, requestId, String(metadata.itemId ?? assessment?.itemId ?? ""));
    } else {
      this.activeGameNarrationRequestId = null; this.voiceFloor?.narratorEnded();
      this.send("audio_done", { requestId, failed: true, reason: "no_speech", ...(assessment ? { requiresAudio: true } : {}), ...(metadata.itemId ?? assessment?.itemId ? { itemId: String(metadata.itemId ?? assessment?.itemId) } : {}) });
      console.warn(` 🎮 [session-audio] [playback] [failed-released] request=${requestId} reason=no_speech`);
    }
  }

  private bindMathDiscoverySupport(nodeId: string, itemId: string): MathDiscoverySupportState | undefined {
    const cycle = getChildChart(this.chartChildId).learningCycle, node = liveItemNode(cycle, nodeId, itemId); // any node holding the problem (2026-11-10)
    if (!cycle || !node) return undefined;
    this.mathDiscoverySupportHistory ??= new Map();
    const key = `${nodeId}:${itemId}`;
    const next = this.mathDiscoverySupportHistory.get(key) ?? {
      homeworkId: cycle.homeworkId,
      nodeId,
      itemId,
      artifactHash: node.artifactBinding.contractFingerprint,
      supportIds: [],
    };
    this.mathDiscoverySupportHistory.set(key, next);
    this.mathDiscoverySupport = next;
    console.log(`  🎮 [live-item] [live-context] [bound] node=${nodeId} role=${node.role} item=${itemId}`);
    return next;
  }

  /** The problem open on her screen, so a stated answer can be recorded as help (answerRevealGate.ts). */
  public openAnswerItem(): OpenAnswerItem | undefined {
    const bound = this.mathDiscoverySupport;
    if (!bound) return undefined;
    return openAnswerItem(getChildChart(this.chartChildId).learningCycle, bound, itemAnsweredRight(this.chartChildId, bound.nodeId, bound.itemId));
  }

  /** A reply sentence stated the open problem's answer: withheld on a check, or allowed and recorded as help on practice. */
  /** Elli stated the open answer: her words went out unchanged, and the item is recorded as helped. */
  public noteAnswerReveal(sentence: string, item: OpenAnswerItem): void {
    console.log(` 🎮 [answer-reveal] [recorded-assisted] item=${item.itemId} role=${item.role ?? "unknown"}`);
    this.debugRecorder.recordEvent("answer_reveal", "recorded_assisted", { itemId: item.itemId, nodeId: item.nodeId, role: item.role, sentence });
    const support = this.mathDiscoverySupport;
    const id = `answer_revealed:${this.sessionId}:${item.itemId}`;
    if (support?.itemId === item.itemId && !support.supportIds.includes(id)) support.supportIds.push(id);
  }

  public getSpellingLaunch() { return this.spellingLaunch ? {...this.spellingLaunch} : undefined; } public getSessionDir(): string | undefined { return this.debugRecorder?.sessionDir; }

  public getDiscoveryAttemptContext(homeworkId: string, itemId: string, launchToken?:string): { chartItemId?:string; practice?:boolean; spellingShown?:boolean|null; audioReplays?:number|null; launchId?:string; nodeId: string; support: LearningObservation["assistance"]; instrumentSignals: string[]; artifactHash: string; sessionId: string } | undefined {
    const candidates = [...(this.spellingAssessmentHistory?.values() ?? [])].filter(c => c.homeworkId === homeworkId && c.itemId === itemId && (launchToken === undefined || c.launchToken === launchToken));
    const context = candidates.length === 1 ? candidates[0] : undefined;
    if (context && context.homeworkId === homeworkId && context.itemId === itemId) {
      // Reopening a check makes a fresh launch; the word she already heard this session is still heard.
      const heard = context.audioDelivered || [...(this.spellingAssessmentHistory?.values() ?? [])]
        .some(c => c.homeworkId === homeworkId && c.itemId === itemId && c.nodeId === context.nodeId && c.audioDelivered);
      return { practice:context.instrument === "practice",spellingShown:context.lettersVisible,chartItemId:context.chartItemId,audioReplays:context.instrument === "practice" ? null : Math.max(0,context.audioPlaybacks-1),launchId: context.launchId, nodeId: context.nodeId, support: { status: !context.launchId ? "unknown" : context.supportIds.length ? "assisted" : context.instrument === "practice" ? "unknown" : "unassisted", scaffolds: [...context.supportIds] }, instrumentSignals: [...(!context.launchId ? ["launch_unverified"] : []), ...(context.instrument !== "practice" && !heard ? ["audio_unavailable"] : []), ...(context.instrument !== "practice" && context.lettersVisible !== false ? [context.lettersVisible === true ? "answer_exposure" : "answer_visibility_unknown"] : [])], artifactHash: context.artifactHash, sessionId: this.sessionId };
    }
    const math = [...(this.mathDiscoverySupportHistory?.values() ?? [])]
      .find((candidate) => candidate.homeworkId === homeworkId && candidate.itemId === itemId);
    if (!math) return undefined;
    return {
      nodeId: math.nodeId,
      support: { status: math.supportIds.length ? "assisted" : "unassisted", scaffolds: [...math.supportIds] },
      instrumentSignals: [],
      artifactHash: math.artifactHash,
      sessionId: this.sessionId,
    };
  }

  public getSessionId(): string {
    return this.sessionId;
  }

  public recordWorksheetAttempt(transcript: string, correct: boolean): void {
    if (!this.ctx?.assignment) return;
    this.ctx.assignment.attempts.push({
      questionIndex: this.worksheetProblemIndex,
      answer: transcript,
      correct,
      timestamp: new Date().toISOString(),
    });
  }

  receiveWorksheetAnswer(payload: {
    problemId?: string;
    fieldId?: string;
    value?: string;
  }): void {
    const value = String(payload.value ?? "").trim();
    if (!value || !this.assignmentManifest || !this.worksheetPlayerState)
      return;
    if (
      payload.problemId &&
      String(payload.problemId) !== this.worksheetPlayerState.activeProblemId
    ) {
      console.warn(
        `  ⚠️  worksheet_answer ignored — stale problem ${String(payload.problemId)} vs ${this.worksheetPlayerState.activeProblemId}`,
      );
      return;
    }
    if (payload.fieldId) {
      this.worksheetPlayerState = {
        ...this.worksheetPlayerState,
        activeFieldId: String(payload.fieldId),
      };
    }
    this.send("echo_answer", { text: value });
    this.handleEndOfTurn(value).catch(console.error);
  }

  /** Stop Elli now. `child_speech` also records what the child actually heard before cutting in. */
  bargeIn(cause: "child_speech" | "system" = "system"): void {
    this.voiceLatency?.cancelTurn("barge_in");
    this.companionResponseTurnId = Number(this.companionResponseTurnId ?? 0) + 1;
    this.pendingRoundComplete = null;
    gev.abortGameTtsGate(this);
    gev.clearGameNarrationPlaybackTimer(this);
    this.deferredTtsFinish = false;
    if (this.pendingGameNarrationPlayback) {
      this.debugRecorder.recordEvent(
        "game_narration",
        "playback_interrupted",
        this.pendingGameNarrationPlayback,
      );
      this.pendingGameNarrationPlayback = null;
    }
    this.activeGameNarrationRequestId = null;
    if (cause === "child_speech") this.voiceFloor?.childSpoke(); else this.voiceFloor?.narratorEnded();

    const stateBefore = this.turnSM.getState();
    const interrupted = this.inFlightReply;
    this.inFlightReply = null;
    if (cause === "child_speech") this.conversationHistory.push(...interruptedExchange(interrupted, this.heardCompanionText(), stateBefore));
    this.turnSM.onInterrupt();
    auditLog("turn", {
      action: "barge_in",
      stateBefore,
      turnState: this.turnSM.getState(),
      tts: ttsLogLabel(),
      childName: this.childName,
      round: this.roundNumber,
    });
    this.debugRecorder.recordEvent("turn", "barge_in", {
      stateBefore,
      turnState: this.turnSM.getState(),
      round: this.roundNumber,
      tts: ttsLogLabel(),
    });

    this.currentAbort?.abort();
    this.currentAbort = null;
    this.ttsBridge?.stop();

    this.send("audio_cancel");
    // Ephemeral assistant canvas (teaching SVG, etc.) is stale after interrupt.
    // Worksheet PDF, iframe games, word-builder, spell-check stay visible.
    if (!canvasStatePersistsThroughBargeIn(this.currentCanvasState)) {
      this.send("canvas_draw", { mode: "idle" });
    } else {
      const m = (this.currentCanvasState as { mode?: string } | null)?.mode;
      console.log(`  🛑 Barge-in — preserving canvas (mode=${m ?? "?"})`);
    }
  }

  flushPendingRoundComplete(): void {
    gev.flushPendingRoundCompleteForSession(this);
  }

  /** Iframe game events (word-builder fill-blanks) forwarded from the browser. */
  handleGameEvent(event: Record<string, unknown>, fromPendingFlush = false): void {
    gev.handleGameEventForSession(this, event, fromPendingFlush);
  }

  canvasDone(payload?: Record<string, unknown>): void {
    const revision = Number(payload?.canvasRevision);
    const resolvedRevision =
      Number.isFinite(revision) && revision > 0
        ? revision
        : this.currentCanvasRevision;
    if (this.ctx && resolvedRevision > 0) {
      this.ctx.markCanvasRendered(resolvedRevision);
      console.log(
        `  🖼️  Browser confirmed canvas revision ${resolvedRevision} (${this.ctx.canvas.current.mode})`,
      );
      this.broadcastContext();
    }
    this.turnSM.onCanvasDone();
    void gev.tryCompleteTtsTurnAsync(this);
  }

  playbackDone(payload: Record<string, unknown> = {}): void {
    if (this.pendingGameNarrationPlayback) {
      const pending = this.pendingGameNarrationPlayback;
      const expectedRequestId = String(pending.requestId ?? "");
      const expectedItemId = String(pending.assessmentItemId ?? pending.itemId ?? "");
      const receivedRequestId = String(payload.requestId ?? "");
      const receivedItemId = String(payload.itemId ?? "");
      if (
        (expectedRequestId && receivedRequestId !== expectedRequestId) ||
        (expectedItemId && receivedItemId !== expectedItemId)
      ) {
        this.debugRecorder.recordEvent("game_narration", "playback_ack_ignored", {
          reason: "request_identity_mismatch",
          expectedRequestId,
          receivedRequestId,
          expectedItemId,
          receivedItemId,
        });
        console.log("  🎮 [game-narration] [playback-ack-ignored] reason=request_identity_mismatch");
        return;
      }
      gev.clearGameNarrationPlaybackTimer(this);
      const audible = payload.audible !== false;
      const assessmentItemId = typeof pending.assessmentItemId === "string"
        ? pending.assessmentItemId
        : null;
      if (assessmentItemId) {
        const assessment =
          [...(this.spellingAssessmentHistory?.values() ?? [])].find(c => c.itemId === assessmentItemId && c.launchId === pending.assessmentLaunchId);
        if (assessment) {
          assessment.audioDelivered = audible;
          recordSpellingAudio(this.chartChildId, this.sessionId, assessment, expectedRequestId, pending.speechRates, audible);
          if(audible) {
            assessment.audioPlaybacks++;
            if(assessment.audioPlaybacks>1) this.recordSpellingEngagement(assessment,"audio_replays",expectedRequestId);
          }
        }
      }
      this.debugRecorder.recordEvent(
        "game_narration",
        audible ? "playback_done" : "playback_failed",
        {
          ...pending,
          ...(!audible
            ? { reason: payload.reason ?? "browser_playback_failed" }
            : {}),
        },
      );
      this.pendingGameNarrationPlayback = null;
      this.activeGameNarrationRequestId = null; this.voiceFloor?.narratorEnded();
    }
    this.turnSM.onPlaybackComplete();
    this.flushPendingRoundComplete();
    const pending = this.turnSM.consumePendingTranscript();
    if (pending) {
      void this.handleEndOfTurn(pending, true);
    }
  }

  async end(): Promise<void> {
    if (this.isEnding) return;
    this.isEnding = true;
    this.voiceLatency?.cancelTurn("session_end");
    this.isSpellingSession = false;
    this.debugRecorder.recordEvent(
      "session",
      "ending",
      buildSessionDebugFinalState(this),
    );

    const endChildId = this.chartChildId;
    unregisterActiveVoiceSessionIfCurrent(endChildId, this.sessionId);
    unregisterActiveVoiceSessionManager(endChildId, this);
    sessionEventBus.fire({
      type: "session_end",
      sessionId: this.sessionId,
      childId: endChildId,
      timestamp: Date.now(),
    });
    this.rewardEngine.detach();
    this.companionBridge.detach();
    if (this.screenshotPending) {
      clearTimeout(this.screenshotPending.timer);
      this.screenshotPending.resolve(null);
      this.screenshotPending = null;
    }

    clearCreatorDiagSessionForReadingTest(this);

    const ts = new Date().toISOString();
    console.log(`  🏁 [${ts}] Ending session for ${this.childName}`);
    if (shouldPersistSessionData()) {
      const lines = this.roomTalk.lines();
      void saveSessionChildFacts(this.roomTalk, { childId: endChildId, companionId: this.companion.name, sessionId: this.sessionId });
      this.roomTalk = new RoomTalkBuffer();
      void summarizeAndSaveRoomTalk({ childId: endChildId, sessionId: this.sessionId, lines })
        .catch((error: unknown) => console.error(" 🔴 [room-talk] [digest] [failed]", error));
    }

    if (this.clearSessionTimer) {
      this.clearSessionTimer();
      this.clearSessionTimer = null;
    }
    this.clearHeldCompanionEagerTranscript("session_ended");

    gev.wbEndCleanup(this);
    this.spaceInvadersRewardActive = false;
    this.spaceInvadersRewardLaunched = false;
    this.clearActiveCanvasActivity();

    if (this.fluxHandle) {
      this.fluxHandle.close();
      this.fluxHandle = null;
    }

    if (this.ttsBridge) {
      this.ttsBridge.close();
      this.ttsBridge = null;
    }
    gev.clearGameNarrationPlaybackTimer(this);

    this.spellCheckSessionActive = false;
    this.activeSpellCheckWord = "";
    this.activeWordContext = "";
    this.wordAttemptCounts.clear();
    try {
      finalizeClockSession(this.chartChildId);
    } catch (err) {
      console.error("  [engine] finalizeClockSession failed:", err);
    }
    this.wordScaffoldState.clear();
    this.currentCanvasState = null;
    this.pendingGameStart = null;

    this.turnSM.onInterrupt();

    try {
      if (!shouldPersistSessionData()) {
        console.log(
          "  🔇 Stateless run — skipping session recording and reward log.",
        );
      } else {
        const childId = this.chartChildId;
        try {
          const summary = finalizeSession(childId);
          this.debugRecorder.recordEvent("engine", "session_finalized", {
            totalAttempts: summary.totalAttempts,
            accuracy: summary.accuracy,
          });
          console.log(
            `  🎮 [engine] session finalized: ${legacyAttemptsNote(summary.totalAttempts, Boolean(getChildChart(this.chartChildId).learningCycle))}, ` +
              formatLegacySessionAccuracy(summary),
          );
        } catch (err) {
          console.error("  [engine] finalizeSession failed:", err);
        }
        try {
          const endProgression = computeProgression(childId);
          this.send("progression_end", {
            childId,
            ...endProgression,
          } as Record<string, unknown>);
          this.debugRecorder.recordEvent("engine", "progression_computed", {
            level: endProgression.level,
            totalXP: endProgression.totalXP,
            wordsMastered: endProgression.wordsMastered,
          });
        } catch (err) {
          console.error("  🎮 [progression] [end-snapshot] [unavailable]", err);
        }
        await recordSession(this.conversationHistory, this.childName);
        appendRewardLog(this.childName, this.rewardEngine.getRewardLog());
      }

      finalizeSessionDebugPacket(this, "completed", {
        persistedSessionData: shouldPersistSessionData(),
        sessionNotesWritten: shouldPersistSessionData(),
        rewardsWritten: shouldPersistSessionData(),
      });
      if (
        shouldPersistSessionData() &&
        this.debugRecorder.enabled !== false &&
        this.debugRecorder.sessionDir
      ) {
        const truth = writePostSessionTruthPacket(this.debugRecorder.sessionDir);
        const decision = persistLearningTheoryDecision(this.chartChildId, truth);
        console.log(
          `  🎮 [learning-loop] [session-finalize] status=${finalizeStatus(decision?.status, Boolean(getChildChart(this.chartChildId).learningCycle))}`,
        );
      }
      this.send("session_ended", {
        summary: `Session ended. ${this.conversationHistory.length} turns.`,
        duration_ms: Date.now() - this.sessionStartTime,
        debugPacketPath: this.debugRecorder.sessionDir || undefined,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.debugRecorder.recordError("Post-session chain error", err);
      finalizeSessionDebugPacket(this, "errored", {
        persistedSessionData: shouldPersistSessionData(),
        postSessionError: message,
      });
      console.error("  🔴 Post-session chain error:", message);
      this.send("error", {
        fatal: false,
        message: "Post-session processing failed",
        debugPacketPath: this.debugRecorder.sessionDir || undefined,
      });
    }
  }

  public async connectDeepgram(): Promise<void> {
    if (this.isEnding) {
      console.log(" 🎮 [speech-connection] [skipped] session_ended=true");
      return;
    }
    const handle = await connectFlux({
      onOpen: () => console.log("  ✅ Deepgram Flux connected"),
      // A bare start-of-speech sound no longer stops Elli; real words in the live transcript do (onInterim).
      onStartOfTurn: () => {},
      onEagerEndOfTurn: (transcript: string) => this.handleFluxEndOfTurn(transcript, "eager"),
      onTurnResumed: () => { this.clearHeldCompanionEagerTranscript("turn_resumed"); this.dropCompanionSpeculation("turn_resumed"); },
      onInterim: (text) => this.handleInterimTranscript(text),
      onEndOfTurn: (transcript) => this.handleFluxEndOfTurn(transcript, "final"),
      onError: (err) => {
        this.debugRecorder.recordError("Deepgram error", err);
        console.error("  🔴 Deepgram error:", err.message);
      },
    });
    if (this.isEnding) {
      handle.close();
      console.log(" 🎮 [speech-connection] [closed] reason=opened_after_session_end");
    } else this.fluxHandle = handle;
  }

  /** Live words. Same gate as a final transcript: only speech the open companion conversation would answer may stop Elli. */
  private handleInterimTranscript(text: string): void {
    this.send("interim", { text });
    const companionWouldAnswer = this.companionPresence === "summoned" && this.companionInteractionMode === "conversation" && !this.options?.sttOnly && !this.suppressTranscripts;
    if (!companionWouldAnswer || this.turnSM.getState() !== "SPEAKING") return;
    const companionSpoken = this.turnSM.spokenText();
    const wouldBargeIn = shouldBargeIn({ interim: text, companionSpoken, speakingForMs: Date.now() - this.speakingStartedAt });
    if (this.duplexMode === "shadow") {
      // Shadow: measure, never act (owner 12/18). Counts only; no child words in the log.
      console.log(` 🎮 [duplex] [shadow] [interim] would_barge_in=${wouldBargeIn} echo=${isEchoOfCompanion(text, companionSpoken)} words=${text.trim().split(/\s+/).filter(Boolean).length}`);
      return;
    }
    if (wouldBargeIn) this.bargeIn("child_speech");
  }

  /** What the browser needs at session start to know whether to keep the mic open while Elli talks. */
  public sessionStartedDuplexFields(): { duplexMode: DuplexMode } {
    return { duplexMode: this.duplexMode };
  }

  private handleFluxEndOfTurn(
    transcript: string,
    source: "eager" | "final",
  ): void {
    const normalized = transcript.toLowerCase().trim();
    if (!normalized) return;
    if (this.duplexMode === "shadow" && this.turnSM.getState() === "SPEAKING") {
      // Shadow: a turn heard while her voice plays is only measured; the walkie-talkie never heard these at all.
      console.log(` 🎮 [duplex] [shadow] [turn-heard-while-speaking] kind=${source} echo=${isEchoOfCompanion(transcript, this.turnSM.spokenText())} words=${normalized.split(/\s+/).length}`);
      return;
    }

    if (source === "eager") {
      // A call or game only listens: a pause mid-turn is not her finished turn, so it waits for the real end (12/2 call).
      if (this.options?.sttOnly) return void console.log(` 🎮 [transcript] [eager-held] reason=stt_only_waits_for_end_of_turn chars=${transcript.length}`);
      if (this.companionPresence === "summoned") {
        this.holdCompanionEagerTranscript(transcript);
        return;
      }
      if (this.turnSM.getState() === "IDLE") {
        // Letter-by-letter spelling (spaces between single letters). Not the
        // naive /^([a-zA-Z]\s?)+$/ — that matches normal words like "I want".
        const isSpelling = /^([a-zA-Z]\s+)+[a-zA-Z]$/i.test(transcript.trim());
        if (isSpelling) {
          return;
        }
        // Only stamp the dedup token when we actually process the eager transcript.
        // If we stamp it without processing (e.g. during WORD_BUILDER), the
        // subsequent final transcript would be silently dropped.
        this.lastEagerTranscript = normalizeUtterance(transcript);
        this.lastEagerTranscriptTime = Date.now();
        this.voiceLatency?.startTurn("eager");
        this.handleEndOfTurn(transcript).catch(console.error);
      }
      return;
    }

    this.clearHeldCompanionEagerTranscript("final_received");

    if (
      normalizeUtterance(transcript) === this.lastEagerTranscript &&
      Date.now() - this.lastEagerTranscriptTime < 3000
    ) {
      console.log(" 🎮 [transcript] [duplicate-dropped] reason=final_after_eager");
      return;
    }

    this.voiceLatency?.startTurn("final");
    this.handleEndOfTurn(transcript).catch(console.error).finally(() => this.dropCompanionSpeculation("not_adopted"));
  }

  private clearHeldCompanionEagerTranscript(reason: string): void {
    const hadHeldTranscript = typeof this.heldCompanionEagerTranscript === "string";
    if (this.heldCompanionEagerTimer) {
      clearTimeout(this.heldCompanionEagerTimer);
      this.heldCompanionEagerTimer = null;
    }
    this.heldCompanionEagerTranscript = null;
    if (hadHeldTranscript) {
      console.log(`  🎮 [transcript] [eager-cleared] reason=${reason}`);
    }
  }

  private holdCompanionEagerTranscript(transcript: string): void {
    if (this.heldCompanionEagerTimer) {
      clearTimeout(this.heldCompanionEagerTimer);
    }
    this.heldCompanionEagerTranscript = transcript;
    this.voiceLatency?.noteEagerHeld();
    console.log("  🎮 [transcript] [eager-buffered] reason=companion_conversation");
    this.speculateCompanionTurn(transcript);
    this.heldCompanionEagerTimer = setTimeout(() => {
      const held = this.heldCompanionEagerTranscript;
      this.heldCompanionEagerTimer = null;
      this.heldCompanionEagerTranscript = null;
      if (!held || this.isEnding) {
        console.log("  🎮 [transcript] [eager-dropped] reason=session_ended_or_empty");
        return;
      }
      this.lastEagerTranscript = normalizeUtterance(held);
      this.lastEagerTranscriptTime = Date.now();
      console.log("  🎮 [transcript] [eager-promoted] reason=final_timeout");
      this.voiceLatency?.startTurn("eager_promoted");
      this.handleEndOfTurn(held).catch((error: unknown) => {
        console.error("  🔴 [transcript] eager promotion failed:", error);
      }).finally(() => this.dropCompanionSpeculation("not_adopted"));
    }, 750);
  }

  /** Think early (duplex 12/18): kill switch SUNNY_COMPANION_SPECULATION=off. A newer early turn replaces an older one. */
  private speculateCompanionTurn(transcript: string): void {
    if (process.env.SUNNY_COMPANION_SPECULATION === "off") return;
    this.dropCompanionSpeculation("new_early_turn");
    try { this.companionSpeculation = speculateCompanionResponse(this, transcript); }
    catch (error: unknown) { console.error(" 🎮 [speculation] [start] [failed]", error); this.companionSpeculation = null; }
  }

  private dropCompanionSpeculation(reason: string): void {
    this.companionSpeculation?.discard(reason);
    this.companionSpeculation = null;
  }

  private shouldAcceptInterruptedTranscript(transcript: string): boolean {
    return shouldAcceptInterruptedTranscript(transcript);
  }

  private async handleEndOfTurn(
    transcript: string,
    isReplay = false,
    opts?: { fromReadingComplete?: boolean },
  ): Promise<void> {
    const tts = ttsLogLabel();
    const auditRound = this.roundNumber;
    const auditChild = this.childName;

    if (isReplay) {
      auditLog("transcript", {
        action: "replay",
        turnState: this.turnSM.getState(),
        tts,
        childName: auditChild,
        round: auditRound,
      });
      this.debugRecorder.recordEvent("transcript", "replay", {
        turnState: this.turnSM.getState(),
        round: auditRound,
        transcriptLength: transcript.length,
      });
    }

    const echoOf = opts?.fromReadingComplete ? undefined : selfEchoSource(transcript, this.ttsBridge?.recentlySpoken?.(SELF_ECHO_WINDOW_MS) ?? []);
    if (echoOf !== undefined) {
      console.log(` 🎮 [transcript] [self-echo-dropped] words=${transcript.split(/\s+/).length} replay=${isReplay} heard=${JSON.stringify(transcript)} echo_of=${JSON.stringify(echoOf.slice(0, 200))}`);
      auditLog("transcript", { action: "dropped", reason: "self_echo", turnState: this.turnSM.getState(), tts, childName: auditChild, round: auditRound });
      this.debugRecorder.recordEvent("transcript", "dropped", { reason: "self_echo", round: auditRound, transcriptLength: transcript.length });
      this.voiceLatency?.discardLatest("ignored");
      return;
    }

    // One utterance is one turn: the speech service's eager and final copies differ only in
    // punctuation. A replay is the one delivery of a deferred turn, so it is never dropped
    // here, but it stamps the guard so a late copy right after it is not answered again.
    const now = Date.now();
    const utteranceKey = normalizeUtterance(transcript);
    if (isReplay) {
      this.lastTranscriptKey = utteranceKey;
      this.lastTranscriptTime = now;
    } else {
      const normalized = transcript.toLowerCase().trim();
      if (
        utteranceKey === this.lastTranscriptKey &&
        now - this.lastTranscriptTime < 3000
      ) {
        console.log(` 🎮 [transcript] [duplicate-dropped] ms_since_last=${now - this.lastTranscriptTime} state=${this.turnSM.getState()}`);
        this.voiceLatency?.discardLatest("ignored");
        auditLog("transcript", {
          action: "duplicate_suppressed",
          turnState: this.turnSM.getState(),
          tts,
          childName: auditChild,
          round: auditRound,
        });
        this.debugRecorder.recordEvent("transcript", "duplicate_suppressed", {
          turnState: this.turnSM.getState(),
          round: auditRound,
          transcriptLength: transcript.length,
        });
        return;
      }
      this.lastTranscript = normalized;
      this.lastTranscriptKey = utteranceKey;
      this.lastTranscriptTime = now;
    }

    if (this.options?.sttOnly) {
      auditLog("transcript", {
        action: "accepted",
        turnState: this.turnSM.getState(),
        tts,
        childName: auditChild,
        round: auditRound,
      });
      this.debugRecorder.recordEvent("transcript", "accepted", {
        turnState: this.turnSM.getState(),
        round: auditRound,
        source: "stt_only",
        transcriptLength: transcript.length,
      });
      this.debugRecorder.recordTranscript("user", transcript);
      this.send("final", { text: transcript });
      return;
    }

    const activeGame = String(this.currentBoardSnapshot?.game ?? "").toLowerCase();
    const generatedMathActivity =
      activeGame === "generated-baseline" || activeGame === "generated-math";
    const speechCaptureArmed = this.currentBoardSnapshot?.speechCaptureArmed === true;
    const presenceRoute = routeCompanionPresenceTranscript({
      transcript, presence: this.companionPresence,
      companionWakeNames: COMPANION_WAKE_NAMES, speechCaptureArmed,
    });
    if (this.companionPresence === "collapsed" && presenceRoute.action === "summon_and_respond") {
      this.setCompanionPresence("summoned", "voice");
    }
    const companionConversationOpen = this.companionPresence === "summoned"
      && this.companionInteractionMode === "conversation";
    if ((presenceRoute.action === "dismiss" || !companionConversationOpen) && handleCompanionPresenceTranscript({
      enabled: !opts?.fromReadingComplete &&
        (presenceRoute.action === "dismiss" || this.companionPresence === "collapsed" || generatedMathActivity || this.companionWakeGateEnabled || Boolean(this.spellingAssessment)),
      transcript,
      presence: this.companionPresence,
      companionWakeNames: COMPANION_WAKE_NAMES,
      speechCaptureArmed,
      nodeId: this.currentBoardSnapshot?.nodeId,
      sendFinal: (text) => this.send(/^[a-z]$/i.test(text.trim()) ? "interim" : "final", { text }),
      setPresence: (state, reason) => this.setCompanionPresence(state, reason),
      recordEvent: (component, action, fields) => {
        if (action === "ambient_ignored") this.roomTalk.add(new Date().toISOString(), transcript);
        this.debugRecorder.recordEvent(component, action, fields);
      },
    })) return void this.voiceLatency?.discardLatest("ignored");

    let state = this.turnSM.getState();
    if (state === "IDLE") this.preAudioRestarts = 0;
    // Her bare stop ends her companion's turn in a game too (a5811f4c did the call screen); it is never a question.
    if (isOnlyStopWords(transcript) && (this.companionPresence === "summoned" || state === "PROCESSING" || state === "SPEAKING")) {
      if (state === "PROCESSING" || state === "SPEAKING" || state === "CANVAS_PENDING") this.bargeIn("child_speech");
      this.turnSM.clearPendingTranscript("child_said_stop");
      this.debugRecorder.recordTranscript("user", transcript);
      this.send("final", { text: transcript });
      console.log(` 🎮 [companion] [stopped] [by-child] reason=bare_stop state=${state}`);
      return void this.voiceLatency?.discardLatest("ignored");
    }
    if (
      !opts?.fromReadingComplete &&
      state === "IDLE" &&
      this.shouldSuppressTranscriptDuringKaraoke(transcript)
    ) {
      // Still forward to client for karaoke word-match; do not pass to LLM below.
      const suppressReason = activeLearningSuppressionReason({
        currentActivityState: this.currentActivityState,
        currentCanvasState: this.currentCanvasState,
      });
      this.debugRecorder.recordEvent("transcript", "suppressed", {
        reason: suppressReason,
        turnState: state,
        round: auditRound,
        transcriptLength: transcript.length,
      });
      this.debugRecorder.recordGameTrace({
        type: "transcript_suppressed",
        source: "session_manager",
        reason: suppressReason,
        game: this.currentActivityState?.game,
        activityId: this.currentActivityState?.activityId,
        nodeId: this.currentActivityState?.nodeId,
        phase: this.currentActivityState?.phase,
        transcript,
      });
      this.send("interim", { text: transcript });
      return;
    }

    // Newest wins: real words from the child while Elli is thinking or talking stop that
    // reply and are answered now; junk, backchannels, and Elli's own echo are dropped.
    if (state === "LOADING" || state === "PROCESSING" || (!opts?.fromReadingComplete && (state === "CANVAS_PENDING" || state === "SPEAKING"))) {
      const dropReason = !this.shouldAcceptInterruptedTranscript(transcript) ? "junk"
        : this.shouldSuppressTranscriptDuringKaraoke(transcript) ? "karaoke"
        : isListeningNoise(transcript) ? "backchannel"
        : isVerbatimEchoOfCompanion(transcript, this.turnSM.spokenText()) ? "echo" : null;
      if (dropReason) {
        auditLog("transcript", { action: "dropped", reason: dropReason, turnState: state, tts, childName: auditChild, round: auditRound });
        this.debugRecorder.recordEvent("transcript", "dropped", { reason: dropReason, turnState: state, round: auditRound, transcriptLength: transcript.length });
        this.voiceLatency?.discardLatest("ignored");
        return;
      }
      if (state !== "SPEAKING") {
        const action = preAudioSpeechAction({ transcript, inFlightRequest: this.inFlightReply, restarts: this.preAudioRestarts, wakeNames: COMPANION_WAKE_NAMES });
        console.log(` 🎮 [turn-taking] [pre-audio] [${action}] state=${state} restarts=${this.preAudioRestarts}`);
        this.debugRecorder.recordEvent("transcript", `pre_audio_${action}`, { turnState: state, round: auditRound, transcriptLength: transcript.length });
        if (action === "repeat") return;
        if (action === "hold") return void this.turnSM.setPendingTranscript(transcript);
        this.preAudioRestarts += 1;
      } else this.preAudioRestarts = 0;
      if (this.turnSM.inWordBuilderRun() || (state === "SPEAKING" && isBackchannel(transcript))) {
        // Word Builder keeps its turn; a short "right/okay" while Elli talks is answered right after her.
        this.turnSM.setPendingTranscript(transcript);
        console.log(` 🎮 [turn-taking] [held-for-after] [queued] state=${state}`);
        this.debugRecorder.recordEvent("transcript", "queued", { turnState: state, round: auditRound, transcriptLength: transcript.length });
        return;
      }
      console.log(` 🎮 [turn-taking] [newest-wins] [interrupting] state=${state}`);
      this.bargeIn("child_speech");
      state = this.turnSM.getState();
    }

    auditLog("transcript", {
      action: "accepted",
      turnState: state,
      tts,
      childName: auditChild,
      round: auditRound,
    });
    this.debugRecorder.recordEvent("transcript", "accepted", {
      turnState: state,
      round: auditRound,
      transcriptLength: transcript.length,
    });
    this.debugRecorder.recordTranscript("user", transcript);

    // WORD_BUILDER: the child is filling in the game but can still speak.
    // Let the transcript fall through — runCompanionResponse uses onCompanionRunFromWordBuilder()
    // so the game stays visible while Elli responds verbally.

    this.turnSM.onEndOfTurn();

    // Pre-connect TTS while we wait for Claude — saves ~200-400ms
    if (this.ttsBridge) {
      this.ttsBridge.connect().catch(() => {});
    }

    const ts = new Date().toISOString();
    console.log(`  💬 [${ts}] ${this.childName}: "${transcript}"`);

    this.send("final", { text: transcript });
    this.send("echo_answer", { text: transcript });

    if (checkUserGoodbye(transcript)) {
      console.log(`  👋 [${ts}] Goodbye detected`);
      await this.end();
      return;
    }

    this.roundNumber++;

    if (this.activeCanvasActivity.pauseState === "paused_for_checkin") {
      if (this.isResumeActivityRequest(transcript)) {
        await this.resumeActiveCanvasActivity();
        return;
      }
      await this.runCompanionResponse(transcript);
      return;
    }

    if (
      this.isPauseForCheckInRequest(transcript) &&
      this.activeCanvasActivity.mode !== "none"
    ) {
      await this.pauseActiveCanvasForCheckIn("child_request");
      await this.runCompanionResponse(transcript);
      return;
    }

    let userMessage = transcript;

    if (
      this.isSpellingSession &&
      !this.worksheetMode &&
      this.activeWord &&
      isSpellingAttempt(transcript, this.activeWord)
    ) {
      const ev = this.evaluateSpelling(transcript, this.activeWord);
      console.log(
        `  🔤 Spelling eval: "${transcript}" vs "${this.activeWord}" → ` +
          `${ev.correct ? "✅" : "❌"} (${ev.note})`,
      );
      userMessage =
        `[Spelling verdict: ${this.childName} said "${transcript}" for "${this.activeWord}" — ` +
        `${ev.correct ? "correct" : `not correct (${ev.note})`}. Respond in your own words.]\n\n` +
        transcript;
    }

    if (this.suppressTranscripts) {
      console.log("  🔇 Transcript suppressed — forwarding to client, skipping LLM");
      // Still forward to client so flow-state games (word-radar, etc.) can read the transcript.
      this.send("final", { text: transcript });
      this.turnSM.onInterrupt();
      return;
    }

    await this.runCompanionResponse(userMessage);
  }

  private async runCompanionResponse(userMessage: string, source: "user" | "system" = "user"): Promise<void> {
    await runCompanionResponseForSession(this, userMessage, source);
  }

  public buildAgentToolkit(): Record<string, unknown> {
    // Expressions travel as inline [smile]-style tags (companionExpressionTags), not a tool round trip.
    const { expressCompanion: _expressViaInlineTags, ...six } = createSixTools({
      canvasShow: (a) => this.hostCanvasShow(a),
      canvasClear: () => this.hostCanvasClear(),
      canvasStatus: () => this.hostCanvasStatus(),
      sessionLog: (a) => this.hostSessionLog(a),
      sessionStatus: () => this.hostSessionStatus(),
      spinWheel: () => this.hostSpinWheel(),
      sessionEnd: (a) => this.hostSessionEnd(a),
      recordChildSignal: (a) => this.hostRecordChildSignal(a),
      recordProductIssue: (a) => this.hostRecordProductIssue(a),
      expressCompanion: (a) => this.companionBridge.expressCompanion(a),
    });
    const companionActTool = createCompanionActTool({
      companionAct: (a) => {
        if (a.presenceAfterSpeech === "await_child_response") {
          this.companionDispositionAfterSpeech = "await_child_response";
        }
        const { presenceAfterSpeech: _presenceAfterSpeech, ...command } = a;
        return this.companionBridge.companionAct(command);
      },
    });
    const slimVoice = shouldUseAdventureMapVoiceSlimToolkit({
      worksheetMode: this.worksheetMode,
      sessionType: this.ctx?.sessionType,
    });
    const baseTools = { ...six, companionAct: companionActTool };
    const replayTools = createReplayWordTools({ speechRate: () => this.ttsBridge?.getSpeechRate?.(speechScopeFor(this.currentBoardSnapshot)) ?? 1, snapshot: () => this.currentBoardSnapshot,
      playbackBusy: () => Boolean(this.activeGameNarrationRequestId || this.pendingGameNarrationPlayback),
      assessmentItemId: () => this.spellingAssessment?.itemId,
      grantHelp: () => { const granted = grantSpellingHelpOnRequest(this.spellingAssessment, this.currentBoardSnapshot); if (granted) this.voiceFloor?.companionClaimed(); return granted; },
      requestNarration: payload => this.handleGameEvent({ type: "narration_request", payload }) });
    const screenshotTools = {
      takeGameScreenshot: createTakeGameScreenshotTool(this),
      ...replayTools,
      ...createSpeechTools(this.ttsBridge, receipt => {
        this.recordDebugEvent("companion-speech", "rate_configured", receipt);
        // The pace she needed is kept for her next games and sessions (Reina, 2026-11-25); a save failure never stops talk.
        try { setCompanionPaceForChild(this.chartChildId, receipt.speed); }
        catch (error) { console.error(` 🎮 [companion-speech] [pace] [save-failed] child=${this.chartChildId}`, error); }
      }, () => speechScopeFor(this.currentBoardSnapshot)),
    };
    if (slimVoice) {
      // Kiosk companion: 5 tools at most, counted on the final list (owner 2026-11-25; companionToolBudget.test.ts).
      const { takeGameScreenshot: _unusedOnKiosk, ...voiceTools } = screenshotTools;
      // Her subject doors (2026-12-01): only where a door is reachable, never beside the spelling-help tool.
      const doorTools = Object.keys(replayTools).length ? {} : createSubjectDoorTools({
        childId: () => this.chartChildId, screen: () => this.screenReport, childWords: () => this.lastTranscript,
        opened: (result, words) => this.send("subject_door_opened", { domain: result.domain, switched: result.switched, via: "voice", words }),
        record: (action, fields) => this.recordDebugEvent("subject-door", action, fields),
      });
      return { companionAct: baseTools.companionAct, ...companionBoardCoreTools(this), ...voiceTools, ...doorTools };
    }
    if (this.worksheetSession && this.worksheetMode) {
      return {
        ...baseTools,
        launchGame: createLaunchGameTool(this.worksheetSession),
        dateTime,
        ...screenshotTools,
      };
    }
    const launchGameKaraokeGuard = {
      blockDuringKaraokeReading: () => this.karaokeReadingInProgress(),
    };
    if (this.ctx?.sessionType === "math") {
      return {
        ...baseTools,
        mathProblem,
        launchGame: buildLaunchGameTool(undefined, launchGameKaraokeGuard),
        dateTime,
        ...screenshotTools,
      };
    }
    if (this.isSpellingSession) {
      return {
        ...baseTools,
        launchGame: buildLaunchGameTool(
          {
            isWordBuilderSessionActive: () => this.wordBuilderSessionActive,
            tryClaimWordBuilderToolSlot: () => {
              if (this.wbToolExecuteClaimed) return false;
              this.wbToolExecuteClaimed = true;
              return true;
            },
            isSpellCheckSessionActive: () => this.spellCheckSessionActive,
            tryClaimSpellCheckToolSlot: () => {
              if (this.spellCheckToolExecuteClaimed) return false;
              this.spellCheckToolExecuteClaimed = true;
              return true;
            },
            isHomeworkSpellingWordAllowed: (w) => this.spellingHomeworkGate.allows(w),
            getHomeworkSpellingRejectMessage: (w) =>
              this.spellingHomeworkGate.explainReject(w),
          },
          launchGameKaraokeGuard,
        ),
        dateTime,
        ...screenshotTools,
      };
    }
    return {
      ...baseTools,
      launchGame: buildLaunchGameTool(undefined, launchGameKaraokeGuard),
      dateTime,
      ...screenshotTools,
    };
  }

  private async hostCanvasShow(
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return hostCanvasShow(this as never, args);
  }

  private async hostCanvasClear(): Promise<{
    canvasShowing: "idle";
    ok?: boolean;
  }> {
    return hostCanvasClear(this as never);
  }

  private async hostCanvasStatus(): Promise<Record<string, unknown>> {
    return hostCanvasStatus(this as never);
  }

  private async hostSessionLog(
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return hostSessionLog(this as never, args);
  }

  private async hostSessionStatus(): Promise<Record<string, unknown>> {
    return hostSessionStatus(this as never);
  }

  private async hostRecordChildSignal(
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return hostRecordChildSignal(this as never, args);
  }

  private async hostRecordProductIssue(
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return hostRecordProductIssue(this as never, args);
  }

  private async hostSpinWheel(): Promise<Record<string, unknown>> {
    const state = this.currentActivityState;
    const game = String(state?.game ?? "").toLowerCase();
    if (!game.includes("wheel")) {
      return {
        ok: false,
        reason: "wheel_not_active",
        currentActivityState: state,
      };
    }
    this.send("game_message", {
      forward: {
        type: "wheel_spin",
        source: "companion",
        timestamp: Date.now(),
      },
    });
    console.log("  🎮 [wheel] spin requested by companion");
    return { ok: true, action: "wheel_spin" };
  }

  private async hostSessionEnd(
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return hostSessionEnd(this as never, args);
  }

  private normalizeToolName(tool: string): string {
    return normalizeToolName(tool);
  }

  public sendLaunchGameRegistryError(
    tool: string,
    args: Record<string, unknown>,
    gameName: string,
  ): void {
    this.toolCallsMadeThisTurn++;
    this.send("tool_call", {
      tool,
      args,
      result: {
        error: `Unknown game "${gameName}"`,
        available_tools: Object.keys(TEACHING_TOOLS),
        available_rewards: Object.keys(REWARD_GAMES),
      },
    });
  }

  /**
   * Extraction sometimes marks "review" when the sheet is actually blank.
   * If nothing in extraction hints at handwritten/filled answers, prefer answer_entry.
   */
  public maybeRelaxMisdetectedReviewMode(
    extraction: HomeworkExtractionResult,
    mode: WorksheetInteractionMode,
  ): WorksheetInteractionMode {
    if (mode !== "review") return mode;
    const problems = extraction.problems;
    if (problems.length === 0) return mode;

    const handwritingHint =
      /\b(handwrit|filled in|student wrote|their answer|answers in the box|already completed|wrote in|pencil)\b/i;
    const anyHandwritingEvidence = problems.some((p) =>
      (p.structured?.evidence ?? []).some((line) => handwritingHint.test(line)),
    );
    if (anyHandwritingEvidence) return mode;

    const anyOverlayFilled = problems.some((p) => {
      const targets = p.structured?.overlayTargets;
      if (!targets?.length) return false;
      return targets.some((t) => {
        const o = t as Record<string, unknown>;
        const v = o.value ?? o.filledValue ?? o.childAnswer ?? o.text;
        return v != null && String(v).trim() !== "";
      });
    });
    if (anyOverlayFilled) return mode;

    console.log(
      "  ℹ️  [worksheet] review → answer_entry (no handwriting / filled-overlay signals in extraction)",
    );
    return "answer_entry";
  }

  public selectWorksheetProblems(
    extraction: HomeworkExtractionResult,
  ): CanonicalWorksheetProblem[] {
    const byId = new Map<number, CanonicalWorksheetProblem>();
    for (const p of extraction.problems) {
      const validated = validateProblem(p);
      if (!validated.ok) {
        console.warn(
          `  ⚠️  [worksheet] skipping problem ${String((p as { id?: unknown }).id)}: ${validated.reason}`,
        );
        continue;
      }
      byId.set(validated.problem.id, validated.problem);
    }
    if (byId.size === 0) return [];

    const dir = extraction.session_directives;
    // teaching_order defines presentation sequence. problems_today defines which problems to include.
    // If both exist: filter teaching_order to only include IDs from problems_today.
    // If only problems_today: use that order.
    // If only teaching_order: use that order.
    const problemsToInclude = dir?.problems_today?.length
      ? new Set(dir.problems_today)
      : null;
    const preferredOrder =
      dir?.teaching_order != null && dir.teaching_order.length > 0
        ? problemsToInclude
          ? dir.teaching_order.filter((id) => problemsToInclude.has(id))
          : dir.teaching_order
        : (dir?.problems_today ?? null);

    let ordered: CanonicalWorksheetProblem[] = [];
    if (preferredOrder) {
      for (const id of preferredOrder) {
        const item = byId.get(id);
        if (item) ordered.push(item);
      }
    }
    if (ordered.length === 0) {
      ordered = Array.from(byId.values()).sort((a, b) => a.id - b.id);
    }

    return ordered.slice(0, 5);
  }

  private async handleCompanionTurn(text: string): Promise<void> {
    await runDirectCompanionTurnForSession(this, text);
  }

  private broadcastContext(): void {
    if (this.ctx) {
      const payload = {
        ...(this.ctx.serialize() as unknown as Record<string, unknown>),
      };
      payload.readingCanvas = getReadingCanvasPreferencesForChild(
        this.chartChildId,
      );
      this.send("session_context", payload);
    }
  }

  private issueCanvasRevision(): number {
    this.currentCanvasRevision += 1;
    if (this.ctx) {
      this.ctx.markCanvasIssued(this.currentCanvasRevision);
    }
    return this.currentCanvasRevision;
  }

  private withCanvasRevision<T extends Record<string, unknown>>(
    payload: T,
  ): T & { canvasRevision: number } {
    return {
      ...payload,
      canvasRevision: this.issueCanvasRevision(),
    };
  }

  /** Aliases for canvasShow from registry (word/revealed, reward character → svg). */
  public normalizeCanvasShowArgs(
    args: Record<string, unknown>,
  ): Record<string, unknown> {
    const a = { ...args };
    if (String(a.type) === "spelling") {
      if (a.spellingWord == null && a.word != null) {
        a.spellingWord = a.word;
      }
      if (a.spellingRevealed == null && a.revealed != null) {
        a.spellingRevealed = Array.isArray(a.revealed)
          ? [...(a.revealed as string[])]
          : a.revealed;
      } else if (Array.isArray(a.spellingRevealed)) {
        a.spellingRevealed = [...(a.spellingRevealed as string[])];
      }
    }
    if (String(a.type) === "reward") {
      const svgStr = typeof a.svg === "string" ? a.svg.trim() : "";
      const ch = typeof a.character === "string" ? a.character.trim() : "";
      if (!svgStr && ch && REWARD_CHARACTER_SVG[ch]) {
        a.svg = REWARD_CHARACTER_SVG[ch];
      }
    }
    return a;
  }

  /** Browser test overlay — run tool handler and push canvas_draw. */
  applyClientToolCall(tool: string, args: Record<string, unknown>): void {
    const t = this.normalizeToolName(tool);
    this.handleToolCall(t, args, {});
    if (t === "canvasShow" && this.currentCanvasState) {
      const payload = { ...this.currentCanvasState };
      this.send("canvas_draw", this.withCanvasRevision(payload));
    }
  }

  handleToolCall(
    tool: string,
    args: Record<string, unknown>,
    result: unknown,
  ): void {
    runHandleToolCall(this, tool, args, result);
  }

  receiveReadingProgress(payload: Record<string, unknown>): void {
    gev.handleReadingProgress(this, payload);
  }

  receiveWordRadarComplete(msg: Record<string, unknown>): void {
    const raw = msg.rawResults;
    if (!Array.isArray(raw)) {
      console.warn("  ⚠️  word_radar_complete: missing rawResults");
      return;
    }
    const rows: WordRadarWireResultRow[] = [];
    for (const r of raw) {
      if (!r || typeof r !== "object") continue;
      const o = r as Record<string, unknown>;
      const item = o.item;
      const correct = o.correct === true;
      const responseTime_ms = Number(o.responseTime_ms);
      if (!item || typeof item !== "object") continue;
      const display = String((item as Record<string, unknown>).display ?? "");
      if (!display) continue;
      rows.push({
        item: { display },
        correct,
        responseTime_ms: Number.isFinite(responseTime_ms) ? responseTime_ms : 0,
      });
    }
    const childId = this.chartChildId;
    try {
      applyWordRadarResultToWordBank(childId, rows);
      console.log(
        `  🎮 [word_radar_complete] merged ${rows.length} row(s) → word_bank (${childId})`,
      );
    } catch (e) {
      console.error("  🔴 word_radar_complete word bank merge failed", e);
    }
    recordWordRadarAttempts(childId, rows, this.sessionId);
  }

  receivePronunciationComplete(msg: Record<string, unknown>): void {
    const accuracyRaw = Number(msg.accuracy);
    const totalRaw = Number(msg.totalWords);
    const correctRaw = Number(msg.correctCount);
    const accuracy = Number.isFinite(accuracyRaw) ? accuracyRaw : 0;
    const totalWords = Number.isFinite(totalRaw) ? totalRaw : 0;
    const correctCount = Number.isFinite(correctRaw) ? correctRaw : 0;
    const accPct =
      accuracy <= 1 && accuracy >= 0 ? Math.round(accuracy * 100) : Math.round(accuracy);
    console.log(
      `  🎮 [pronunciation_complete] words=${correctCount}/${totalWords} acc=${accPct}%`,
    );
    this.debugRecorder.recordEvent("flow_game", "pronunciation_complete", buildPronunciationCompleteFields({ ...msg, accuracy, totalWords, correctCount }));
    this.debugRecorder.recordGameTrace({
      ...msg,
      type: "pronunciation_complete",
      source: "session_manager",
      game: "pronunciation",
      childId: this.chartChildId,
      totalWords,
      correctCount,
      accuracy,
    });
    const targetResults = Array.isArray(msg.targetResults) ? msg.targetResults : [];
    targetResults.forEach((row, rowIndex) => {
      if (!row || typeof row !== "object") return;
      const target = String((row as Record<string, unknown>).target ?? "").trim();
      if (!target) return;
      const attemptsRaw = Number((row as Record<string, unknown>).attempts);
      const attempts = Number.isFinite(attemptsRaw) && attemptsRaw > 0
        ? Math.max(1, Math.round(attemptsRaw))
        : 1;
      const correct = (row as Record<string, unknown>).correct === true;
      const scaffoldLevel = Number((row as Record<string, unknown>).scaffoldLevel);
      for (let attemptIndex = 0; attemptIndex < attempts; attemptIndex += 1) {
        const isFinalAttempt = attemptIndex === attempts - 1;
        const attemptCorrect = correct && isFinalAttempt;
        try {
          recordLearningAttempt({
            attemptId: `${this.sessionId}:pronunciation:${rowIndex}:${attemptIndex}:${target.toLowerCase()}`,
            childId: this.chartChildId,
            sessionId: this.sessionId,
            domain: "reading",
            target,
            correct: attemptCorrect,
            quality: attemptCorrect ? 4 : 1,
            scaffoldLevel: Number.isFinite(scaffoldLevel) ? scaffoldLevel : 0,
          }, this.chartChildId);
        } catch (err) {
          console.error("  🔴 [pronunciation_complete] attempt record failed:", err);
        }
      }
    });
    recordPronunciationReadingStruggleSignal({
      totalWords,
      accPct,
      correctCount,
      childName: this.childName,
      sessionId: this.sessionId,
      emittedKeys: this.pronunciationStruggleSignals,
      hostRecordChildSignal: (args) => this.hostRecordChildSignal(args),
    });
  }

  private evaluateSpelling(
    transcript: string,
    targetWord: string,
  ): { correct: boolean; note: string } {
    const raw = transcript
      .toLowerCase()
      .replace(/[^a-z]/g, "")
      .trim();
    const target = targetWord.toLowerCase().trim();
    if (raw === target) return { correct: true, note: "exact match" };
    const dist = this.levenshtein(raw, target);
    if (dist <= 1) return { correct: true, note: `close match (dist=${dist})` };
    return { correct: false, note: `dist=${dist}` };
  }

  private levenshtein(a: string, b: string): number {
    const m = a.length;
    const n = b.length;
    const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
    );
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        dp[i][j] =
          a[i - 1] === b[j - 1]
            ? dp[i - 1][j - 1]
            : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
    return dp[m][n];
  }

}
