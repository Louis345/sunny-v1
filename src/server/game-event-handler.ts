/**
 * Iframe game events (Word Builder, spell-check, clock, generic games).
 * Session state lives on SessionManager; this module holds extracted handlers (no circular imports).
 */

import { isCompanionSpeechMuted } from "./companionItemHelp";
import { doorChainFact, subjectDoorEventRecord } from "./subjectDoors";
import { noteGamePace } from "./gamePace";
import { finishItemAttempts, itemWasHinted, noteItemAnswer, noteItemHint, noteItemOpened, serverResponseTimes, takeServerTries } from "./itemAttemptFacts";
import { takeCompanionHelpItemIds } from "./companionItemHelp";
import { isSpellingPracticeContinuation } from "../engine/learningCycleRepository";
import { recordClockAttempt } from "../engine/clockTracker";
import { childIdFromName, recordAttempt } from "../engine/learningEngine";
import { recordCanonicalLeftEarly, recordExitChoice } from "../engine/learningCycleRuntime";
import { getChildChart } from "../profiles/childChart";
import { recordLearningAttempt } from "./learningAttemptEvents";
import { generateStoryImage } from "../utils/generateStoryImage";
import { sessionEventBus } from "./session-event-bus";
import { buildFlowGameEventFields, buildReadingProgressFields } from "./flow-game-debug";
import { buildGameContextSummary } from "./gameContextSummary";
import { shouldPersistSessionData } from "../utils/runtimeMode";
import { rewriteChildNameForTts } from "./sessionTextHelpers";
import type { WsTtsBridge } from "./ws-tts-bridge";
import { getLearningCycle, type LearningCycleRecordV2 } from "../engine/learningCycleRepository";
import { recordSpellingDiscoveryAttempt, spellingAnswerShown } from "../engine/learningCycleRuntime";
import { withOriginalSpellingChart } from "../chart/spelling/originalResponses";
import { schemas } from '../chart/spelling/schemas';
import { recordFact } from '../chart/spelling/record';
import { commitOriginalSpellingAttempt } from "./originalSpellingCommit";
import { typedSpellingForChart } from "./spellingKeyboardInput";
import { handleBonusGameEvent } from "../bonus/bonusCompanion";
import { noteScreenMoment } from "./screenReport";
import {
  recordCompanionVideoCallTraceEvent,
  type CompanionVideoCallTraceEventName,
} from "./companionVideoCallTrace";

export const WB_ACTIVITY_MS = 90_000;
export const GAME_NARRATION_PLAYBACK_TIMEOUT_MS = 15_000;

export function clearGameNarrationPlaybackTimer(s: SM): void {
  if (!s.gameNarrationPlaybackTimer) return;
  clearTimeout(s.gameNarrationPlaybackTimer);
  s.gameNarrationPlaybackTimer = null;
}

export function armGameNarrationPlaybackTimer(
  s: SM,
  requestId: string,
  itemId: string,
): void {
  clearGameNarrationPlaybackTimer(s);
  s.gameNarrationPlaybackTimer = setTimeout(() => {
    s.playbackDone({
      audible: false,
      reason: "playback_ack_timeout",
      requestId,
      itemId,
    });
  }, GAME_NARRATION_PLAYBACK_TIMEOUT_MS);
}

export type SpellingAssessmentState = { lastStimulusRates?:number[]|null; launchToken?:string; chartItemId?:string; audioPlaybacks:number; instrument:"discovery"|"practice"|"recall_check"; launchId?: string; nodeId: string; homeworkId: string; itemId: string; word: string; artifactHash: string; audioDelivered: boolean; supportIds: string[]; lettersVisible: boolean|null; helpRequested?: boolean };
export function bindSpellingAssessment(input: {
  state: Record<string, unknown>; cycle?: LearningCycleRecordV2 | null; current?: SpellingAssessmentState;
  history: Map<string, SpellingAssessmentState>;
  launch?: {homeworkId:string;nodeId:string;launchId:string;launchToken?:string};
}): SpellingAssessmentState | undefined {
  const { state, cycle, current, history } = input;
  if (input.launch?.launchToken !== undefined && state.launchToken !== input.launch.launchToken) return current;
  if (current && current.launchId === input.launch?.launchId && current.itemId === state.itemId && state.answerVisibility !== "hidden") current.lettersVisible = state.answerVisibility === "visible" || current.lettersVisible === true ? true : null;
  if (state.phase !== "response" && !(state.practiceCapture === true && (state.phase === "flash" || state.spellingItemOpened === true))) return current;
  const node = cycle?.nodes.find(node => node.nodeId === state.nodeId);
  const item = node?.evidenceContract.spellingItems?.[String(state.itemId ?? "")];
  if (cycle?.domain !== "spelling" || !item || !node?.artifactBinding) {
    console.warn(" 🎮 [spelling-discovery] [live-context] [invalid-item]");
    return undefined;
  }
  const key = JSON.stringify([input.launch?.launchId ?? null, item.id]);
  if (current?.itemId === item.id && current.launchId === input.launch?.launchId) return current;
  const next = history.get(key) ?? { ...(input.launch?.homeworkId === cycle.homeworkId && input.launch.nodeId === node.nodeId ? {launchId:input.launch.launchId,launchToken:input.launch.launchToken} : {}), audioPlaybacks:0, instrument:state.practiceCapture === true || isSpellingPracticeContinuation(cycle) ? "practice" as const : node.role === "evaluation" ? "discovery" as const : item.lineage?.measurementRole === "fresh_checkpoint" ? "recall_check" as const : "practice" as const, nodeId: node.nodeId, homeworkId: cycle.homeworkId, itemId: item.id, word: item.word, artifactHash: node.artifactBinding.contractFingerprint, audioDelivered: false, supportIds: [], lettersVisible: state.answerVisibility === "visible" ? true : state.answerVisibility === "hidden" ? false : null };
  history.set(key, next);
  console.log(` 🎮 [spelling-discovery] [live-context] [bound] item=${item.id}`);
  return next;
}

/** The existing game-event adapter owns narration; SessionManager only routes it. */
export async function narrateGameStimulus(input: {
  text: string; metadata: Record<string, unknown>; childId?: string; childName: Parameters<typeof rewriteChildNameForTts>[1]; ttsLabel: string;
  bridge?: Pick<WsTtsBridge, "connect" | "sendText" | "finish" | "hadAudioThisTurn"> | null;
  assessment?: { launchToken?:string; itemId: string; word: string; audioDelivered: boolean };
  record: (action: string, event: Record<string, unknown>) => void;
}): Promise<boolean> {
  const { text, metadata, assessment, bridge } = input;
  if (metadata.assessmentMode === true) {
    if (!assessment || (assessment.launchToken !== undefined && assessment.launchToken !== metadata.launchToken) || assessment.itemId !== metadata.itemId || ![text.trim(), text.replace(/[.!?]$/, "").trim()].includes(assessment.word)) throw new Error("spelling_stimulus_mismatch");
    assessment.audioDelivered = false;
    if (!bridge) throw new Error("spelling_stimulus_audio_unavailable");
  }
  const spoken = rewriteChildNameForTts(text.trim().slice(0, 120), input.childName, input.ttsLabel);
  if (!spoken) return false;
  const event = { text: spoken, activityId: metadata.activityId, nodeId: metadata.nodeId, reason: metadata.reason };
  input.record("speak", event);
  if (input.childId && !assessment && metadata.narration !== "test_word" && isCompanionSpeechMuted(input.childId)) {
    console.log(" 🎮 [game-narration] [held] reason=muted"); // her browser would drop this line, so no voice is bought for it (owner, 12/24)
    return true;
  }
  if (bridge) {
    await bridge.connect().catch(error => { console.error("  🔴 [game_narration] TTS connect failed:", error); if (assessment) throw error; });
    bridge.sendText(spoken);
    await bridge.finish().catch(error => { console.error("  🔴 [game_narration] TTS finish failed:", error); if (assessment) throw error; });
    if (assessment && !bridge.hadAudioThisTurn()) throw new Error("spelling_stimulus_audio_unavailable");
  }
  input.record("tts_stream_done", event);
  return true;
}

const PREPARATION_EXITS = new Set(["lets_go", "save_for_next_time", "stop_for_now", "bye_for_now"]);

const TRACEABLE_GAME_EVENT_TYPES = new Set([
  "combo_breaker",
  "pronunciation_hit",
  "pronunciation_miss",
  "pronunciation_latency_span",
  "voice_control",
  "narration_request",
  "game_state_update",
  "attempt_event",
  "activity_evidence",
  "game_complete",
  "node_complete",
  "video_chat_started",
  "companion_video_call_trace",
  "companion_tic_tac_toe_started",
  "companion_tic_tac_toe_child_move",
  "companion_tic_tac_toe_companion_move",
  "companion_tic_tac_toe_round_complete",
  "companion_tic_tac_toe_reset",
]);

/** @internal SessionManager instance — fields accessed intentionally across module boundary */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SM = any;

function chartChildIdForSession(s: SM): string {
  const chartChildId = typeof s.chartChildId === "string" ? s.chartChildId.trim().toLowerCase() : "";
  return chartChildId || childIdFromName(s.childName);
}

export function clearGameTtsFallbackTimer(s: SM): void {
  if (s.gameTtsFallbackTimer) {
    clearTimeout(s.gameTtsFallbackTimer);
    s.gameTtsFallbackTimer = null;
  }
}

export function clearWbActivityTimeout(s: SM): void {
  if (s.wbActivityTimeout) {
    clearTimeout(s.wbActivityTimeout);
    s.wbActivityTimeout = null;
  }
}

export function abortGameTtsGate(s: SM): void {
  s.gamePendingRevision = null;
  clearGameTtsFallbackTimer(s);
  s.turnSM.clearGameTtsHold();
}

export function armGameTtsGate(s: SM, revision: number): void {
  clearGameTtsFallbackTimer(s);
  s.gamePendingRevision = revision;
  s.turnSM.armGameTtsHold();
  s.gameTtsFallbackTimer = setTimeout(() => {
    s.gameTtsFallbackTimer = null;
    if (s.gamePendingRevision !== revision) return;
    console.warn("  ⏱️  game `ready` TTS gate timeout — releasing buffer");
    releaseGameTtsFlush(s);
  }, 5000);
}

export function releaseGameTtsFlush(s: SM): void {
  if (s.gamePendingRevision === null) return;
  s.gamePendingRevision = null;
  clearGameTtsFallbackTimer(s);
  s.turnSM.releaseDeferredTts();
  void tryCompleteTtsTurnAsync(s);
}

export async function tryCompleteTtsTurnAsync(s: SM): Promise<void> {
  if (!s.deferredTtsFinish) return;
  if (s.turnSM.getState() === "CANVAS_PENDING") return;
  if (s.gamePendingRevision !== null) return;
  s.deferredTtsFinish = false;
  const identity = s.ttsBridge?.currentPlaybackIdentity?.();
  if (s.ttsBridge) await s.ttsBridge.finish();
  if (identity?.requestId !== s.ttsBridge?.currentPlaybackIdentity?.()?.requestId) return;
  s.send("audio_done", identity);
}

export function wbEndCleanup(s: SM): void {
  clearWbActivityTimeout(s);
  s.wbAwaitingSpell = false;
  s.wbToolExecuteClaimed = false;
  s.wbActive = false;
  s.wbRound = 0;
  s.wbWord = "";
  s.wbLastProcessedRound = 0;
  s.pendingRoundComplete = null;
  abortGameTtsGate(s);
  s.wordBuilderSessionActive = false;
  s.activeWordBuilderWord = "";
}

export function armWbActivityTimeout(s: SM): void {
  clearWbActivityTimeout(s);
  s.wbActivityTimeout = setTimeout(() => {
    s.wbActivityTimeout = null;
    if (!s.wbActive) return;
    if (s.wbAwaitingSpell) {
      return;
    }
    console.warn(
      "  ⚠️  Word Builder timeout — no activity in 90s; returning to IDLE",
    );
    wbEndCleanup(s);
    s.turnSM.onWordBuilderEnd();
    s.send("canvas_draw", { mode: "idle" });
    s.send("game_message", { forward: { type: "clear" } });
  }, WB_ACTIVITY_MS);
}

export function finalizeWordBuilderSessionFromIframe(
  s: SM,
  completedWord: string,
): void {
  s.wbAwaitingSpell = true;
  clearWbActivityTimeout(s);
  s.turnSM.onWordBuilderEnd();
  s.clearActiveCanvasActivity();
  s.send("canvas_draw", { mode: "idle" });
  s.noteExternalEvent?.({
    source: "word_builder_session_complete",
    summary: `Word Builder completed ${completedWord}.`,
  });
  if (!shouldPersistSessionData()) {
    console.log("  🎮 [word-builder] [preview-skipped] learning attempt not persisted");
    return;
  }
  void recordAttempt(chartChildIdForSession(s), {
    word: s.wbWord.toLowerCase().trim(),
    domain: "spelling",
    correct: true,
    quality: 4,
    scaffoldLevel: 1,
  });
}

export function wbSendRound(s: SM): void {
  if (!s.wbActive || !s.wbWord || s.wbRound < 2) return;
  console.log(`  🎮 → round ${s.wbRound} sent (word: ${s.wbWord})`);
  s.send("game_message", {
    forward: {
      type: "next_round",
      round: s.wbRound,
      word: s.wbWord,
      playerName: s.childName,
    },
  });
  armWbActivityTimeout(s);
}

export function wbAdvanceRound(s: SM): void {
  s.wbRound++;
  if (s.wbActive && s.wbRound >= 2 && s.wbRound <= 4) {
    wbSendRound(s);
  }
}

export function flushPendingRoundCompleteForSession(s: SM): void {
  const ev = s.pendingRoundComplete;
  if (!ev) return;
  s.pendingRoundComplete = null;
  s.handleGameEvent(ev, true);
}

/** The math week that owns this game, whichever homework her chart has open: she may have changed subject since. */
function mathWeekOwning(childId: string, nodeId: string): LearningCycleRecordV2 | null {
  const chart = getChildChart(childId), active = chart.homework?.activeByDomain?.math?.homeworkId;
  return [chart.learningCycle, active ? getLearningCycle(childId, active) : null]
    .find(cycle => cycle?.domain === "math" && cycle.nodes.some(node => node.nodeId === nodeId)) ?? null;
}

export function saveMathTriesLeftOpen(childId: string, nodeId: string, launchToken: unknown): void {
  try {
    const cycle = mathWeekOwning(childId, nodeId);
    if (!cycle) return; // Spelling saves each answer as she types it.
    const tries = takeServerTries(childId, nodeId, { unfinishedOnly: true });
    if (!tries.size) return;
    const launch = typeof launchToken === "string" && launchToken.trim() ? launchToken.trim() : `closed-${Date.now()}`;
    recordCanonicalLeftEarly({ childId, homeworkId: cycle.homeworkId, nodeId, sessionId: `${launch}:left`, result: {
      completed: false, earlyExit: true, accuracy: 0, timeSpent_ms: 0, companionHelpItemIds: takeCompanionHelpItemIds(childId, nodeId),
      // Code scores each try from the item's frozen contract; no game claim is used.
      targetResults: [...tries].map(([target, list]) => ({ target, correct: false, attemptedValue: list.at(-1)!.attemptedValue, tries: list })),
      serverResponseTimes: new Map([...tries].map(([target, list]) => [target, list.map(entry => entry.responseTime ?? null)])),
    } });
  } catch (error) {
    console.error(` 🎮 [learning-cycle] [left-early] [failed] child=${childId} node=${nodeId}`, error);
  }
}

export function handleGameEventForSession(
  s: SM,
  event: Record<string, unknown>,
  fromPendingFlush = false,
): void {
  /** Iframe `GameBridge` uses `{ type, payload, version }`; voice path expects flat fields. */
  const pl = event.payload;
  if (
    pl != null &&
    typeof pl === "object" &&
    !Array.isArray(pl) &&
    typeof event.type === "string"
  ) {
    const inner = pl as Record<string, unknown>;
    const { payload: _omit, ...rest } = event;
    event = { ...rest, ...inner } as Record<string, unknown>;
  }

  const type = event.type as string;

  // The bonus experiment's one companion hook (docs/tickets/bonus-node-ticket.md).
  if (type === "bonus_event") { const moment = handleBonusGameEvent(s, event); if (moment) noteScreenMoment(s, moment, event.moment !== "door" && event.moment !== "round"); return; }

  // The kiosk played a Quest or Boss unlock ceremony: proof in the server log (BUGS.md S21; owner never saw one).
  if (type === "unlock_ceremony") {
    const kind = event.kind === "boss" ? "Boss" : "Quest";
    const nodeId = String(event.nodeId ?? "unknown");
    console.log(` 🎮 [unlock-ceremony] [played] child=${s.chartChildId || s.childName || "unknown"} kind=${kind.toLowerCase()} node=${nodeId}`);
    // Her companion notices the moment live and reacts in her own words, once per node (owner, 2026-11-20).
    const noticed = (s.unlockCeremoniesNoticed ??= new Set<string>()) as Set<string>;
    if (noticed.has(nodeId)) return;
    noticed.add(nodeId);
    const label = String(event.label ?? "").replace(/[^\p{L}\p{N} '’!?.,&-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    console.log(` 🎮 [unlock-ceremony] [companion-notified] kind=${kind.toLowerCase()} node=${nodeId}`);
    noteScreenMoment(s, `[board_event] Right now a ${kind} is opening on her board${label ? `: "${label}"` : ""}. The board went dark, it is rumbling, and in about three seconds a light will burst and the ${kind} will rise.`);
    return;
  }

  // Her subject doors (2026-12-01): each moment goes into the session record; a shut door tapped is told to her companion.
  if (type === "subject_door") {
    const record = subjectDoorEventRecord(event);
    if (!record) { console.warn(` 🎮 [subject-door] [event] [ignored] action=${String(event.action ?? "none").slice(0, 30)}`); return; }
    const childId = s.chartChildId || s.childName || "unknown";
    console.log(record.action === "renderer"
      ? ` 🎮 [subject-door] [renderer] ${record.logLine} child=${childId}`
      : ` 🎮 [subject-door] [${record.action}] child=${childId}${record.logLine ? ` ${record.logLine}` : ""}`);
    s.recordDebugEvent?.("subject-door", record.action, record.fields);
    // Why a door stayed shut, as a fact for her companion to explain in its own words (a locked door: DONE-01).
    const shut = record.fields.reason === "board_building" ? "That board is still being built"
      : record.fields.reason === "no_new_homework" ? "That subject is locked until new homework comes in" : null;
    if (record.action === "refused" && shut) noteScreenMoment(s, `[board_event] She tapped her ${String(record.fields.domain ?? "subject")} door. ${shut}, so the door stayed shut and she is still at her doors.`);
    // Her big door's chains: the links she just earned, or her look at the prize, as facts for her companion.
    const chains = doorChainFact(record.action, record.fields);
    if (chains) noteScreenMoment(s, chains);
    return;
  }

  if (TRACEABLE_GAME_EVENT_TYPES.has(type)) {
    // Pace facts for her companion, in every game (2026-11-10).
    if (typeof event.nodeId === "string" && event.nodeId && (s.chartChildId || s.childName)) {
      const childId = chartChildIdForSession(s);
      noteGamePace(childId, event.nodeId, type === "attempt_event" ? "answer" : "state");
      // Her tries on the open problem, scored by code as they arrive, for her companion (2026-11-10).
      if (type === "game_state_update" && typeof event.itemId === "string" && event.itemId) noteItemOpened(childId, event.nodeId, event.itemId);
      // A hint the game showed: her later tries on that problem are saved as helped (owner, 2026-11-13).
      if (type === "game_state_update" && typeof event.hintShownItemId === "string" && event.hintShownItemId) noteItemHint(childId, event.nodeId, event.hintShownItemId);
      if (type === "attempt_event" && typeof event.target === "string" && typeof event.attemptedValue === "string" && shouldPersistSessionData()) noteItemAnswer(childId, event.nodeId, event.target, event.attemptedValue, () => getChildChart(childId).learningCycle);
      // The ended game's tries are held for the completion that saves them (BUGS.md 2026-11-13: clearing raced it).
      if (type === "node_complete" || type === "game_complete") finishItemAttempts(childId, event.nodeId);
      // She closed a math game before it ended: its tries are saved, never left in memory (measurement audit 2026-11-13 (a)).
      if (type === "game_state_update" && event.phase === "closed" && shouldPersistSessionData()) saveMathTriesLeftOpen(childId, event.nodeId, event.launchToken);
    }
    s.recordDebugEvent?.("flow_game", type, buildFlowGameEventFields(event));
    s.recordGameTrace?.({
      ...event,
      type,
      source: "game_event_handler",
    });
  }

  if (type === "companion_video_call_trace") {
    const traceId = typeof event.traceId === "string" ? event.traceId : "";
    const eventName = typeof event.eventName === "string" ? event.eventName : "";
    if (traceId && eventName) {
      try {
        recordCompanionVideoCallTraceEvent({
          traceId,
          turnId: typeof event.turnId === "string" ? event.turnId : undefined,
          eventName: eventName as CompanionVideoCallTraceEventName,
          childId: typeof event.childId === "string" ? event.childId : undefined,
          companionId: typeof event.companionId === "string" ? event.companionId : undefined,
          callSource: typeof event.callSource === "string" ? event.callSource : undefined,
          relationshipState:
            typeof event.relationshipState === "string"
              ? event.relationshipState
              : undefined,
          timestamp:
            typeof event.timestamp === "number" && Number.isFinite(event.timestamp)
              ? event.timestamp
              : undefined,
          payload:
            event.payload && typeof event.payload === "object" && !Array.isArray(event.payload)
              ? (event.payload as Record<string, unknown>)
              : {},
        });
      } catch (err: unknown) {
        console.error(
          "  🔴 [companion-video-trace] append failed:",
          err instanceof Error ? err.message : String(err),
        );
      }
    }
    return;
  }

  if (type === "activity_evidence") {
    return;
  }

  if (type === "preparation_exit") {
    const button = String(event.button ?? "");
    if (!PREPARATION_EXITS.has(button)) return;
    const childId = chartChildIdForSession(s);
    console.log(` 🎮 [adventure-preparation] [exit] [${button}] child=${childId}`);
    try {
      const homeworkId = getChildChart(childId).learningCycle?.homeworkId;
      if (homeworkId) recordExitChoice(childId, homeworkId, button);
    } catch (err: unknown) {
      console.warn(` 🎮 [adventure-preparation] [exit-note] [unavailable] ${err instanceof Error ? err.message : String(err)}`);
    }
    return;
  }

  if (type === "narration_request") {
    const text = String(event.text ?? event.word ?? "").trim();
    const game = String(event.game ?? event.activityId ?? "").trim();
    const word = String(event.word ?? event.currentWord ?? "").trim();
    const reason = String(event.reason ?? "narration_request").trim();
    const now = Date.now();
    const key = [game.toLowerCase(), word.toLowerCase(), text.toLowerCase(), reason.toLowerCase()].join("|");
    const previous =
      s.lastNarrationRequest &&
      typeof s.lastNarrationRequest === "object" &&
      !Array.isArray(s.lastNarrationRequest)
        ? (s.lastNarrationRequest as Record<string, unknown>)
        : null;
    if (
      previous?.key === key &&
      typeof previous.at === "number" &&
      now - previous.at >= 0 &&
      now - previous.at <= 1_000
    ) {
      s.recordGameTrace?.({
        ...event,
        type: "narration_request_suppressed",
        source: "game_event_handler",
        reason: "duplicate_narration_debounce",
      });
      console.log(`  🎮 [game-narration] [debounced] game=${game || "unknown"} word=${word || "unknown"}`);
      return;
    }
    s.lastNarrationRequest = { key, at: now };
    const spoken = /[.!?]$/.test(text) ? text : text ? `${text}.` : "";
    if (!spoken) return;
    void Promise.resolve(
      s.requestGameNarration?.(spoken, {
        source: "game_event_handler",
        reason,
        activityId: event.activityId ?? game,
        nodeId: event.nodeId,
        itemId: event.itemId,
        assessmentMode: event.assessmentMode === true,
        launchToken: event.launchToken,
        word,
      }),
    ).catch((err: unknown) => {
      console.error("  🔴 [game-narration] narration request failed:", err);
      if (event.assessmentMode === true) {
        s.send?.("error", {
          fatal: false,
          message: "I couldn't play that word. Tap Hear the word again.",
        });
      }
    });
    return;
  }

  if (type === "voice_control") {
    const voiceEnabled = event.voiceEnabled === true;
    const payload =
      event.payload != null && typeof event.payload === "object" && !Array.isArray(event.payload)
        ? (event.payload as Record<string, unknown>)
        : {};
    const game = String(event.game ?? payload.game ?? "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-");
    const suppressesOrganicSpeech =
      !game || game === "pronunciation" || game === "karaoke" || game === "reading";
    s.suppressTranscripts = voiceEnabled ? false : suppressesOrganicSpeech;
    console.log(
      `  🎮 Voice: ${voiceEnabled || !suppressesOrganicSpeech ? "organic" : "flow-suppressed"} game=${game || "unknown"}`,
    );
    return;
  }

  if (type === "game_state_update") {
    const challenge =
      event.currentChallenge &&
      typeof event.currentChallenge === "object" &&
      !Array.isArray(event.currentChallenge)
        ? (event.currentChallenge as Record<string, unknown>)
        : null;
    const prompt =
      challenge && typeof challenge.prompt === "string"
        ? challenge.prompt.trim()
        : "";
    const ctx: Record<string, unknown> = { ...event };
    delete ctx.type;
    delete ctx.version;
    delete ctx.payload;
    if (typeof s.updateCurrentBoardSnapshot === "function") {
      s.updateCurrentBoardSnapshot(ctx);
    } else {
      s.injectGameContext?.(ctx);
    }
    if (event.phase === 'choice_open' && event.addressedCompanion === true && typeof event.choiceSetId === 'string' && typeof event.requestId === 'string') {
      void Promise.resolve(s.requestJourneyChoiceSupport?.(event.choiceSetId,event.requestId)).catch((error:unknown)=>{
        console.error(' 🎮 [journey] [choice-companion] [failed]',error);
      });
    }
    if (challenge?.readAloudRequested === true && prompt) {
      const request = {
        nodeId: String(event.nodeId ?? ""),
        activityId: String(event.activityId ?? ""),
        itemId: String(challenge.id ?? ""),
        prompt,
        requestCount:
          typeof challenge.readAloudCount === "number"
            ? challenge.readAloudCount
            : 1,
        answerVisibility: String(event.answerVisibility ?? "hidden"),
        ...(challenge.measurementRole === "instruction"
          || challenge.measurementRole === "practice"
          || challenge.measurementRole === "fresh_checkpoint"
          ? { measurementRole: challenge.measurementRole }
          : {}),
        trigger: challenge.companionSupportTrigger === "guided_prompt"
          ? "guided_prompt" as const
          : "child_request" as const,
      };
      try {
        const pending = s.requestInstructionReadAloud?.(request);
        if (pending && typeof pending.catch === "function") {
          void pending.catch((err: unknown) => {
            console.error("  🔴 [companion-help] read aloud failed:", err);
          });
        }
      } catch (err: unknown) {
        console.error("  🔴 [companion-help] read aloud failed:", err);
      }
    }
    return;
  }

  if (type === "companion_event") {
    const payload =
      event.payload && typeof event.payload === "object" && !Array.isArray(event.payload)
        ? (event.payload as Record<string, unknown>)
        : event;
    const childId =
      typeof payload.childId === "string"
        ? payload.childId
        : chartChildIdForSession(s);
    const timestamp =
      typeof payload.timestamp === "number" ? payload.timestamp : Date.now();
    const trigger = payload.trigger;
    const metadata =
      payload.metadata && typeof payload.metadata === "object"
        ? (payload.metadata as Record<string, unknown>)
        : undefined;
    if (
      trigger === "correct_answer" ||
      trigger === "wrong_answer" ||
      trigger === "mastery_unlock" ||
      trigger === "idle_too_long" ||
      trigger === "session_start" ||
      trigger === "session_complete" ||
      trigger === "session_end"
    ) {
      s.send?.("companion_event", {
        payload: {
          trigger,
          childId,
          timestamp,
          ...(metadata ? { metadata } : {}),
        },
      });
      s.noteExternalEvent?.({
        source: "companion_event",
        summary: `Companion VFX event: ${String(trigger)}.`,
      });
    }
    return;
  }

  if (type === "companion_care_event") {
    const itemId = typeof event.itemId === "string" ? event.itemId : "food";
    const animation =
      event.animation && typeof event.animation === "object"
        ? (event.animation as Record<string, unknown>)
        : {};
    const reference =
      typeof animation.reference === "string" ? animation.reference : "animation-a";
    const care =
      event.companionCare && typeof event.companionCare === "object"
        ? (event.companionCare as Record<string, unknown>)
        : {};
    const moodLabel = typeof care.moodLabel === "string" ? care.moodLabel : "steady";
    const liveContext =
      s.currentActivityState && typeof s.currentActivityState === "object"
        ? buildGameContextSummary(s.currentActivityState as Record<string, unknown>)
        : "";
    const summary = [
      `Companion was fed ${itemId}; visible feed animation ${reference}; current care mood ${moodLabel}.`,
      liveContext ? `Current live board context:\n${liveContext}` : "",
    ].filter(Boolean).join("\n");
    s.noteExternalEvent?.({
      source: "companion_care_event",
      summary,
    });
    console.log(`  🎮 [companion-care] live event item=${itemId} animation=${reference}`);
    if (s.turnSM?.getState?.() !== "IDLE") {
      console.log("  🎮 [companion-care] skip spoken reply — companion already owns the turn");
      return;
    }
    return;
  }

  if (type === "attempt_event") {
    if (!shouldPersistSessionData()) {
      console.log(`  🎮 [attempt_event] [preview-skipped] target=${String(event.target ?? "unknown")}`);
      return;
    }
    try {
      const childId = chartChildIdForSession(s);
      const launch = s.getSpellingLaunch?.();
      const matchesLaunch = launch && event.nodeId === launch.nodeId && event.launchToken === launch.launchToken;
      if (event.domain === "spelling" && launch && !matchesLaunch) {
        console.log(" 🎮 [spelling] [chart-capture] [unmatched launch; legacy feedback retained]");
      }
      if (event.domain === "spelling" && event.evidenceLimitation) {
        if (launch && matchesLaunch) {
          try {
            withOriginalSpellingChart(childId, db => recordFact(db,'activity.limited',schemas['activity.limited'].parse({
              assignmentId:launch.homeworkId,sessionId:s.getSessionId(),nodeId:launch.nodeId,launchId:launch.launchId,
              sourceEventId:event.attemptId,reason:event.evidenceLimitation,rawChoice:event.rawChoice ?? null,aggregateAccuracy:event.aggregateAccuracy ?? null,
            })));
            console.log(' 🎮 [spelling] [activity-limitation] [recorded]');
          } catch (err) {
            console.error(" 🔴 [spelling] [activity-limitation] [record failed]", err);
          }
        }
        s.noteExternalEvent?.({source:"attempt_event",summary:`Activity result: ${String(event.evidenceLimitation)}; not a scored spelling answer. Reported choice: ${String(event.rawChoice ?? "unknown")}; reported aggregate accuracy: ${String(event.aggregateAccuracy ?? "unknown")}.`});
        return; // A chunk/selection score never enters spelling scoring or the word bank.
      }
      if (event.domain === "spelling" && launch && matchesLaunch && event.activityId !== "word-radar" && event.game !== "word-radar") {
        // A library 3D game bound before 2026-11-11 names a word by its word id; the stop files it as `${nodeId}:${wordId}`
        // (Ila's Boss: every answer went unsaved). Read the short form as the stop's own item when that item exists.
        const shortTarget = String(event.target ?? "");
        if (shortTarget && !shortTarget.startsWith(`${launch.nodeId}:`)) {
          const full = `${launch.nodeId}:${shortTarget}`;
          if (getLearningCycle(childId, launch.homeworkId)?.nodes.find(n => n.nodeId === launch.nodeId)?.evidenceContract.spellingItems?.[full]) {
            console.log(` 🎮 [spelling] [target] [stop-item] node=${launch.nodeId} from=${shortTarget}`);
            event = { ...event, target: full };
          }
        }
        const live = s.getDiscoveryAttemptContext?.(launch.homeworkId, String(event.target ?? ""), event.launchToken);
        if (live?.practice && typeof event.attemptedValue === "string") {
          const cycle = getLearningCycle(childId, launch.homeworkId);
          const node = cycle?.nodes.find(n => n.nodeId === launch.nodeId);
          if (!node?.evidenceContract.spellingItems?.[String(event.target)] || live.launchId !== launch.launchId || live.nodeId !== launch.nodeId || live.artifactHash !== node.artifactBinding?.contractFingerprint) throw new Error("native_spelling_binding_mismatch");
          if (typeof event.attemptId !== "string" || !event.attemptId || typeof event.timestamp !== "number" || !Number.isFinite(event.timestamp)) throw new Error("native_spelling_attempt_identity_required");
          const keyboard = typedSpellingForChart(event.attemptedValue, node.evidenceContract.spellingItems[String(event.target)].response.acceptedForms);
          if (keyboard.keyboardFact) s.noteExternalEvent?.({source:"keyboard",summary:keyboard.keyboardFact});
          const request = {attemptId:event.attemptId,itemId:String(event.target),attemptedValue:event.attemptedValue,observedAt:new Date(event.timestamp).toISOString(),supportEventIds:[],instrumentSignals:[],skipped:false,sessionId:live.sessionId,launchToken:launch.launchToken};
          // Letters left when a built game's word ended are an incomplete try, never a misspelling (G8, 2026-11-10).
          const incomplete = event.incomplete === true;
          if (incomplete) console.log(` 🎮 [spelling] [incomplete-try] [recorded] item=${request.itemId}`);
          // A hint the game showed on this word makes every later answer on it helped (BUGS.md S30).
          const spellingItem = node.evidenceContract.spellingItems[String(event.target)];
          const hinted = itemWasHinted(childId, launch.nodeId, [String(event.target), String(event.target).slice(launch.nodeId.length + 1), spellingItem.word]);
          if (hinted) console.log(` 🎮 [spelling] [hint] [helped] item=${request.itemId}`);
          // A Quest or Boss check answered with no hint and no companion help is her own answer, as on the word-radar
          // path; "unknown" made her 11/18 Boss count as practice, so it could not check the Planner (BUGS.md S36).
          const encounterCheck = (node.role === "quest" || node.role === "boss") && spellingItem.lineage.measurementRole === "fresh_checkpoint";
          const support = hinted && live.support.status !== "assisted" ? { status: "assisted" as const, scaffolds: [...(live.support.scaffolds ?? []), "game_hint"] }
            : encounterCheck && live.support.status === "unknown" ? { status: "unassisted" as const, scaffolds: [] as string[] } : live.support;
          if (encounterCheck && support.status === "unassisted") console.log(` 🎮 [spelling] [encounter-check] [own-answer] item=${request.itemId}`);
          // Issue #61: the screen when this word opened, as the game contract kept it; the runtime labels a leaked answer.
          const screenText = typeof event.screenAtOpen === "string" ? event.screenAtOpen : undefined;
          const answerShownOnScreen = Boolean(spellingAnswerShown(spellingItem, screenText));
          const legacy = {childId,homeworkId:launch.homeworkId,attempt:{...request,...(incomplete ? {incomplete} : {})},support,artifactHash:live.artifactHash,sessionId:live.sessionId,launchId:launch.launchId,instrumentSignals:live.instrumentSignals,...(screenText ? {screenText} : {})};
          const committed = withOriginalSpellingChart(childId, db => commitOriginalSpellingAttempt(db,launch.homeworkId,request,()=>{
            if (!live.chartItemId) throw new Error("chart_live_presentation_required");
            return {legacy,response:{assignmentId:launch.homeworkId,sessionId:live.sessionId,itemId:live.chartItemId,sourceResponseId:request.attemptId,rawResponse:keyboard.rawResponse,status:incomplete ? "unknown" : keyboard.unreadable ? "ambiguous" : "answered",support:{spellingShown:answerShownOnScreen ? true : live.spellingShown ?? null,hint:null,companionHelp:support.status === "assisted" ? true : null,audioReplays:live.audioReplays ?? null}}};
          },recordSpellingDiscoveryAttempt)) ?? recordSpellingDiscoveryAttempt(legacy);
          const correct = committed.observations.find(row => row.observationId === request.attemptId)?.result.correct;
          // The private word bank cannot override the code-scored raw response.
          // An unscored answer (e.g. unreadable keyboard text) stays out of the word bank too.
          event = typeof correct === "boolean" ? {...event,correct,quality:correct ? 5 : 1} : {...event,correct:undefined};
        }
      }
      // A built game's answer with no right/wrong is scored by code when the stop completes (BUGS.md 2026-11-08).
      if (typeof event.correct !== "boolean") {
        console.log(` 🎮 [attempt_event] [scored-at-completion] target=${String(event.target ?? "")}`);
        return;
      }
      const recorded = recordLearningAttempt(event, childId);
      if (recorded.skipped) return;
      s.noteExternalEvent?.({
        source: "attempt_event",
        summary:
          `Game attempt: ${recorded.attempt.word} ` +
          `${recorded.attempt.correct ? "correct" : "incorrect"}`,
      });
    } catch (err) {
      console.error("  🔴 [attempt_event] record failed:", err);
    }
    return;
  }

  if (type === "clock_answer") {
    if (!shouldPersistSessionData()) {
      console.log("  🎮 [clock_answer] [preview-skipped]");
      return;
    }
    recordClockAttempt(
      chartChildIdForSession(s),
      event.correct === true,
      Number(event.hour),
      Number(event.minute),
    );
    return;
  }

  if (type === "ready") {
    if (s.pendingGameStart) {
      s.gameBridge.startGame(
        s.pendingGameStart.gameUrl,
        s.pendingGameStart.childName,
        s.pendingGameStart.config,
        s.pendingGameStart.companionName,
      );
      console.log(
        `  🎮 resend start after ready — ${s.ctx?.canvas.current.mode ?? "game"}`,
      );
      s.pendingGameStart = null;
    }
    if (s.ctx) {
      s.ctx.markCanvasRendered(s.currentCanvasRevision);
      s.ctx.markGameReady(s.currentCanvasRevision);
      console.log(
        `  🖼️  Browser confirmed game ready for revision ${s.currentCanvasRevision} (${s.ctx.canvas.current.mode})`,
      );
      s.broadcastContext();
      if (
        s.gamePendingRevision !== null &&
        s.currentCanvasRevision === s.gamePendingRevision
      ) {
        releaseGameTtsFlush(s);
      }
    }
    return;
  }

  if (type === "correct" && s.spellCheckSessionActive) {
    if (s.turnSM.getState() !== "IDLE") {
      s.spellCheckSessionActive = false;
      s.activeSpellCheckWord = "";
      s.clearActiveCanvasActivity();
      s.send("canvas_draw", { mode: "idle" });
      return;
    }
    s.spellCheckSessionActive = false;
    s.activeSpellCheckWord = "";
    s.clearActiveCanvasActivity();
    s.send("canvas_draw", { mode: "idle" });
    return;
  }

  if (type === "game_complete" || type === "node_complete") {
    s.spellCheckSessionActive = false;
    s.activeSpellCheckWord = "";
  }

  if (type === "round_complete") {
    if (!s.wbActive) return;
    armWbActivityTimeout(s);

    const state = s.turnSM.getState();
    if (!fromPendingFlush && (state === "SPEAKING" || state === "PROCESSING")) {
      console.log(`  🎮 round_complete deferred (state=${state})`);
      s.pendingRoundComplete = { ...event };
      return;
    }

    const er = Number(event.round);
    const completedRound = Number.isFinite(er) && er > 0 ? er : s.wbRound;

    if (completedRound <= s.wbLastProcessedRound) {
      return;
    }
    s.wbLastProcessedRound = completedRound;

    const attempts = Number(event.attempts) || 1;
    console.log(
      `  🎮 round_complete received — round ${completedRound} (wbRound ${s.wbRound})`,
    );

    if (completedRound === 4) {
      finalizeWordBuilderSessionFromIframe(s, s.wbWord);
      return;
    }
    if (completedRound === 3) {
      wbAdvanceRound(s);
      return;
    }
    if (completedRound === 1 || completedRound === 2) {
      s.noteExternalEvent?.({
        source: "word_builder_round_complete",
        summary: `Word Builder round ${completedRound} completed for ${s.wbWord} in ${attempts} attempt(s).`,
      });
      wbAdvanceRound(s);
      return;
    }

    wbAdvanceRound(s);
    return;
  }

  if (type === "round_failed") {
    if (!s.wbActive) return;
    armWbActivityTimeout(s);

    const state = s.turnSM.getState();
    const word = s.wbWord;

    if (!fromPendingFlush && (state === "SPEAKING" || state === "PROCESSING")) {
      console.log(`  🎮 round_failed deferred (state=${state})`);
      s.pendingRoundComplete = { ...event };
      return;
    }

    console.log(`  🎮 round_failed — round ${s.wbRound}`);

    s.noteExternalEvent?.({
      source: "word_builder_round_failed",
      summary: `Word Builder round ${s.wbRound} failed for ${word}.`,
    });
    wbAdvanceRound(s);
    return;
  }

  if (type === "game_complete") {
    if (s.wbActive) {
      if (s.wbLastProcessedRound >= 4) {
        console.log(
          "  🎮 game_complete ignored (Word Builder already ended at round 4)",
        );
        return;
      }
      finalizeWordBuilderSessionFromIframe(s, s.wbWord);
      return;
    }
    if (s.activeCanvasActivity.snapshot?.worksheet) {
      const snapshot = s.activeCanvasActivity.snapshot;
      const ws = snapshot.worksheet;
      if (ws) {
        s.worksheetProblemIndex = ws.problemIndex;
        if (snapshot.canvasState) {
          s.currentCanvasState = { ...snapshot.canvasState };
        }
        if (s.ctx && snapshot.contextCanvas) {
          s.ctx.updateCanvas(snapshot.contextCanvas as any);
        }
        s.clearActiveCanvasActivity();
        s.setActiveCanvasActivity("worksheet");
        if (snapshot.canvasState) {
          s.send("canvas_draw", {
            args: snapshot.canvasState,
            result: snapshot.canvasState,
          });
        }
        s.broadcastContext();
      }
      return;
    }
    if (s.ctx && String(s.ctx.canvas.current.mode) === "clock-game") {
      s.clearActiveCanvasActivity();
      s.send("canvas_draw", { mode: "idle" });
      if (s.ctx) {
        s.ctx.updateCanvas({ mode: "idle" });
        s.broadcastContext();
      }
      console.log(
        `  🎮 clock-game complete — correct=${String(event.correct)}`,
      );
      return;
    }
    if (s.spaceInvadersRewardActive) {
      s.spaceInvadersRewardActive = false;
      s.suppressTranscripts = false;
      console.log("  🎮 reward game ended — transcript capture normal");
      s.gameBridge.handleGameEvent(event);
    }
  }
}

/** Reading is an activity event; retain the same session-owned state and evidence path. */
export function handleReadingProgress(s: SM, payload: Record<string, unknown>): void {
    if (!s.ctx) return;
    const wordIndex = Number(payload.wordIndex);
    const totalWords = Number(payload.totalWords);
    const accuracy = Number(payload.accuracy);
    const hesitationsRaw = Number(payload.hesitations);
    const hesitations = Number.isFinite(hesitationsRaw) ? hesitationsRaw : 0;
    const flaggedWords = Array.isArray(payload.flaggedWords)
      ? (payload.flaggedWords as string[])
      : [];
    const spelledWords = Array.isArray(payload.spelledWords)
      ? (payload.spelledWords as string[])
      : [];
    const skippedWords = Array.isArray(payload.skippedWords)
      ? (payload.skippedWords as string[]).filter(
          (w): w is string => typeof w === "string",
        )
      : [];
    const event =
      typeof payload.event === "string" ? payload.event : undefined;
    if (!Number.isFinite(wordIndex) || !Number.isFinite(totalWords)) {
      console.warn("  ⚠️  reading_progress: invalid wordIndex/totalWords");
      return;
    }
    s.ctx.setReadingProgress({
      wordIndex,
      totalWords,
      accuracy: Number.isFinite(accuracy) ? accuracy : 0,
      hesitations,
      flaggedWords,
      skippedWords,
      spelledWords,
      event,
    });
    s.broadcastContext();
    s.debugRecorder.recordEvent("flow_game", event === "complete" ? "karaoke_complete" : "karaoke_progress", buildReadingProgressFields({ ...payload, wordIndex, totalWords, accuracy: Number.isFinite(accuracy) ? accuracy : 0, hesitations, flaggedWords, skippedWords, spelledWords, event }));
    const accPct =
      Number.isFinite(accuracy) && accuracy <= 1 && accuracy >= 0
        ? Math.round(accuracy * 100)
        : accuracy;
    console.log(
      `  📖 reading_progress: idx ${wordIndex}/${totalWords} acc=${accPct}% hesitations=${hesitations} event=${event ?? "—"}`,
    );

    if (event === "complete") {
      if (s.readingProgressCompleteConsumed) return;
      s.readingProgressCompleteConsumed = true;

      if (s.turnSM.getState() === "CANVAS_PENDING") {
        s.canvasDone({});
      }
      s.karaokeReadingComplete = true;
      console.log("  📖 [reading] suppression lifted — story complete");
      const childId = s.chartChildId;
      sessionEventBus.fire({
        type: "reading_complete",
        sessionId: s.sessionId,
        childId,
        timestamp: Date.now(),
      });
      const flagged = s.ctx?.readingProgress?.flaggedWords ?? [];
      const skipped = s.ctx?.readingProgress?.skippedWords ?? [];
      for (const word of [...flagged, ...skipped]) {
        const w = word.toLowerCase().trim();
        if (!w) continue;
        try {
          recordAttempt(childId, {
            word: w,
            domain: "reading",
            correct: false,
            quality: 1,
            scaffoldLevel: 0,
          });
        } catch (err) {
          console.error(`  [engine] reading word failed for "${word}":`, err);
        }
      }
      for (const word of spelledWords) {
        const w = word.toLowerCase().trim();
        if (!w) continue;
        try {
          recordAttempt(childId, {
            word: w,
            domain: "reading",
            correct: true,
            quality: 5,
            scaffoldLevel: 0,
          });
        } catch (err) {
          console.error(
            `  [engine] reading spelledWord failed for "${word}":`,
            err,
          );
        }
      }
      console.log(
        `  🎮 [engine] reading complete: ${flagged.length} flagged, ${skipped.length} skipped, ${spelledWords.length} spelled → word bank (${childId})`,
      );

      void s.handleEndOfTurn(
        "[reading_progress] event=complete — the reader finished the karaoke story; it stays on screen.",
        true,
        { fromReadingComplete: true },
      ).catch((err: unknown) => console.error(err));

      const fromCanvas =
        s.currentCanvasState &&
        typeof (s.currentCanvasState as { content?: unknown }).content ===
          "string"
          ? String((s.currentCanvasState as { content: string }).content).trim()
          : "";
      const promptRaw = (s.currentCanvasState as { storyImagePrompt?: unknown } | null)?.storyImagePrompt;
      const fromPrompt = typeof promptRaw === "string" ? promptRaw.trim() : "";
      const storyText =
        fromPrompt || s.lastKaraokeStoryText.trim() || fromCanvas;
      if (storyText.length > 0) {
        if (s.storyImageGeneratedThisStory) {
          console.log(
            "  🖼️  [story-image] skip auto after reading complete — already generated for this story",
          );
        } else {
          s.storyImageGeneratedThisStory = true;
          s.storyImagePending = true;
          s.send("story_image_loading", {});
          void generateStoryImage(storyText, {
            sessionType: s.ctx?.sessionType,
          })
            .then((url) => {
              s.send("story_image", { url: url ?? null });
            })
            .catch(() => {
              s.send("story_image", { url: null });
            })
            .finally(() => {
              s.storyImagePending = false;
            });
        }
      }
    }
}

