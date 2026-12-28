import { CALL_REPLY_MAX_TOKENS, callEffort } from "../shared/voiceEffort";
import { companionAbilitiesLine } from "./companionTurnTaking";
import { noteVoiceUsage } from "./usageLedger";
import { holdCompletion, raiseParentAlert } from "../engine/sunnyHealth";
import { kioskLiveWeather } from "./liveWeather";
import { serverResponseTimes, takeServerTries, withServerTries } from "./itemAttemptFacts";
import { recordWardrobeSignal } from "./wardrobeSignals";
import { typedSpellingForChart } from "./spellingKeyboardInput";
import { takeCompanionHelpItemIds } from "./companionItemHelp";
import { retroThenDecide } from "../engine/retroBeforeDecision";
import { writeSessionHandoff } from "../engine/sessionHandoff";
import { answerFixIt } from "../engine/fixIt";
import { afterStop } from "../engine/loopWatch";
import { awardBossDropOnCompletion, awardDiscoveryChest, awardNodeChestOnCompletion, boardFinishedForCall, stopEarnsChest } from "./bossDropAward";
import { registerPetFarmRoutes } from "./petFarm";
import { awardBirthdayGiftOnCompletion, awardCreatureEncounterOnCompletion, countBoardForCreatures, registerCreatureRoutes } from "./creatureCare";
import type { CoinOffer } from "../shared/companionCareTypes";
import { runOriginalSpellingForecast } from '../chart/spelling/originalForecast';
import { setupOriginalSpellingParentRoutes } from './originalSpellingParent';
import {commitOriginalSpellingAttempt} from './originalSpellingCommit';
import {withOriginalSpellingChart} from '../chart/spelling/originalResponses';
import { setupSchoolPaperRoutes } from "./schoolPaperRoutes";
import { setupKioskHealthRoutes } from "./kioskHealthRoutes";
import { setupGamePlayRoutes } from "./gamePlay";
import Anthropic from "@anthropic-ai/sdk";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { randomUUID } from "crypto";
import express, { type Express, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { companionForSession, companionLifeMarkdown, type ChildName as SessionChildName } from "../companions/loader";
import { companionCardForChild, recordCallForChild } from "./companionCard";
import { readChildrenConfig } from "../profiles/childrenConfig";
import { faceOffOffer, recordFaceOff } from "./faceOff";
import { faceOffChartContext, faceOffLine, type FaceOffMoment } from "./faceOffLines";
import { faceOffRounds, faceOffStepLine, keepFaceOffLine, summarizeFaceOffForBoth } from "./faceOffMemory";
import { generateStoryImage } from "../utils/generateStoryImage";
import { generateStoryVideo } from "../utils/generateStoryVideo";
import { buildProfile } from "../profiles/buildProfile";
import { openSubjectDoor, openSurpriseRoom, requiresCanonicalCycle, subjectDoorsFromChart, surpriseRoomFromChart } from "./subjectDoors";
import { getChildChart } from "../profiles/childChart";
import { buildChildExperiencePacket } from "../profiles/childExperiencePacket";
import {
  mirrorCompanionCareToLearningProfile,
  saveCompanionCarePlan,
} from "../profiles/companionCarePlan";
import type { NodeResult } from "../shared/adventureTypes";
import { listChildProfileIds } from "../shared/childRegistry";
import {
  applyNodeResult,
  broadcastTestMapCompanionAct,
  broadcastTestMapCompanionEmote,
  broadcastTestMapCompanionEvent,
  handleMapClientMessage,
  MapSessionError,
	  purchaseStoryMovieReward,
	  recordExplicitMapRating,
	  recordMapChoiceEvent,
	  startMapSession,
	  listSavedThemes,
	} from "./map-coordinator";
import {
  tryPushCreatorDiagPronunciation,
  tryPushCreatorDiagReadingKaraoke,
} from "./session-manager";
import { loadChildFiles } from "../utils/loadChildFiles";
import { loadAttemptHistory } from "../utils/attempts";
import { readLearningProfile, writeLearningProfile } from "../utils/learningProfileIO";
import { readWordBank, ensureWordInBank, updateWordTrack } from "../utils/wordBankIO";
import { createFreshSM2Track } from "../context/schemas/wordBank";
import { recordAttempt } from "../engine/learningEngine";
import { computeProgression } from "../engine/progression";
import { WILSON_STEPS } from "../modes/wilson/wilsonSteps";
import { getSunnyMode, isSunnyDiagMode } from "../utils/runtimeMode";
import { assertChildAllowedForContextRoot, resolveChildContextDir } from "../utils/contextRoot";
import {
  applyPassiveDepletion,
  applyTamagotchiFill,
} from "../engine/vrrEngine";
import { DEFAULT_TAMAGOTCHI } from "../shared/vrrTypes";
import {
  applyCompanionFeedItem,
  companionCareToView,
  purchaseCompanionStoreItem,
  awardHomeworkBonusCoins,
} from "../engine/companionCareEngine";
import {
  applyChoiceEventPreference,
  findChoiceEventById,
  recordChoiceEvent,
  type ChoiceEventInput,
} from "../engine/choiceEvents";
import { interpretDirectExperienceOutcome } from "../engine/directExperienceFeedback";
import {
  chartCurrentHomeworkByDomain,
  completeDiscoveryEvaluation,
  getMathGenerationStatus,
  hasResumableMathGenerationWork,
  queueTargetedMathGeneration,
  recordDiscoveryAttempt,
  type MathGenerationJob,
  type MathDiscoveryAttempt,
} from "../engine/adaptiveMathDiscovery";
import {
  assertCertificationWorkerScope,
  certificationWorkerScope,
} from "./certificationRuntime";
import { localTsxCommand, type LocalRuntimeCommand } from "../scripts/localRuntimeCommand";

export function shouldResumeAdaptiveMathWorker(job: MathGenerationJob): boolean {
  if (job.phase === "probe_ready") return false;
  if (job.phase === "needs_attention" && job.nodes.length === 0 && [
    "assignment_planner_validation_failed:word_radar_unrendered_teaching",
    "spelling_visual_explainer_config_invalid:",
  ].some((prefix) => job.error?.startsWith(prefix))) return true;
  return job.phase !== "needs_attention" || hasResumableMathGenerationWork(job);
}

export function adaptiveMathWorkerCommand(
  root: string,
  childId: string,
  homeworkId: string,
): LocalRuntimeCommand {
  return localTsxCommand(root, "src/scripts/runAdaptiveMathGeneration.ts", [
    `--child=${childId}`,
    `--homework=${homeworkId}`,
  ]);
}

export function launchAdaptiveMathWorker(childId: string, homeworkId: string): void {
  if (process.env.VITEST) return;
  assertCertificationWorkerScope(childId, homeworkId);
  const logPath = path.join(resolveChildContextDir(childId), "homework", "direct-drafts", homeworkId, "adaptive-generation-worker.log");
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const logDescriptor = fs.openSync(logPath, "a");
  try {
    const command = adaptiveMathWorkerCommand(process.cwd(), childId, homeworkId);
    const worker = spawn(command.executable, command.args, {
      cwd: process.cwd(), env: process.env, detached: true, stdio: ["ignore", logDescriptor, logDescriptor],
    });
    worker.once("error", (error) => {
      const message = error instanceof Error ? error.stack ?? error.message : String(error);
      fs.appendFileSync(logPath, ` 🎮 [adaptive-math] [worker-launch] [failed] child=${childId} homework=${homeworkId} ${message}\n`, "utf8");
      console.error(` 🎮 [adaptive-math] [worker-launch] [failed] child=${childId} homework=${homeworkId}`, error);
    });
    worker.unref();
    console.log(` 🎮 [adaptive-math] [worker-launch] [started] child=${childId} homework=${homeworkId} pid=${worker.pid ?? "unknown"} log=${logPath}`);
  } finally {
    fs.closeSync(logDescriptor);
  }
}

/** Startup recovery works only on the child this kiosk was started for, and never on a protected
 * child whose data the isolated context root forbids reading. */
export function startupRecoveryChildIds(env: NodeJS.ProcessEnv = process.env, all: string[] = listChildProfileIds()): string[] {
  const selected = env.SUNNY_CHILD?.trim().toLowerCase();
  const candidates = selected ? [selected] : all;
  return candidates.filter((childId) => {
    try { assertChildAllowedForContextRoot(childId, { env }); return true; }
    catch { console.warn(` 🎮 [startup-recovery] [skipped] child=${childId} reason=protected_child_context_root`); return false; }
  });
}

/** One child's unreadable data is logged and skipped; it never stops the server. */
function childCyclesDir(childId: string, folder: string): string | undefined {
  try { return path.join(resolveChildContextDir(childId), "homework", folder); }
  catch (error) { console.error(` 🎮 [startup-recovery] [skipped] child=${childId}`, error); return undefined; }
}

/** Boot only loads and checks; outstanding builds and decisions start here, once the startup check is done (REL-04). */
export function runStartupRecovery(): void {
  console.log(" 🎮 [startup-recovery] [start] after=startup-check");
  resumeAdaptiveMathWorkers(); resumeSuccessorBoards();
}

/** Resume each outstanding successor decision or preparation once after restart; checkpoints prevent repeat paid calls. */
export function resumeSuccessorBoards(options: { force?: boolean } = {}): void {
  if (process.env.VITEST && !options.force) return;
  for (const childId of startupRecoveryChildIds()) {
    const cyclesDir = childCyclesDir(childId, "cycles");
    if (!cyclesDir || !fs.existsSync(cyclesDir)) continue;
    const currentByDomain = chartCurrentHomeworkByDomain(childId);
    const current = currentByDomain ? new Set(Object.values(currentByDomain)) : undefined;
    for (const file of fs.readdirSync(cyclesDir).filter((name) => name.endsWith(".json"))) {
      const homeworkId = file.replace(/\.json$/, "");
      try {
        const closed = closeStuckFinishedBoard(childId, homeworkId);
        const cycle = isStartupResumableHomework(homeworkId, current) ? retryCutOffDecisionAtStart(closed, "startup") : closed;
        const action = cycle ? successorResumeAction(cycle) : null;
        // A published board with a stop whose build was cut off picks it up again (2026-12-02).
        if (!action) { if (cycle?.boards?.length) repairUnfinishedStopsAtStartup(childId, homeworkId, current); continue; }
        console.log(` 🎮 [learning-board] [successor-resume] [${action}] child=${childId} homework=${homeworkId}`);
        const decided = action === "decide" ? advanceCanonicalCycleFromEvidence({ childId, homeworkId }) : Promise.resolve(cycle!);
        void decided
          .then(() => prepareSuccessorBoard({ childId, homeworkId }))
          .then((prepared) => console.log(` 🎮 [learning-board] [successor-resume] [done] child=${childId} homework=${homeworkId} lifecycle=${prepared.lifecycle}`))
          .catch((error: unknown) => console.error(` 🎮 [learning-board] [successor-resume] [deferred] child=${childId} homework=${homeworkId}`, error));
      } catch (error) {
        console.error(` 🎮 [learning-board] [successor-resume] [skipped] child=${childId} homework=${homeworkId}`, error);
      }
    }
  }
}

/**
 * The lid was closed and is open again (2026-12-21): tell the parent, once per board, when the sleep really cut her work
 * off, then pick up outstanding work the way a start does. A decision or build still running is joined or left alone by
 * its own lock, so nothing is asked or paid for twice.
 */
export async function recoverAfterSleep(report: SleepReport, resume: () => void = resumeSuccessorBoards): Promise<void> {
  console.log(` 🎮 [kiosk] [wake-recovery] [start] slept_minutes=${report.minutes}`);
  for (const childId of startupRecoveryChildIds()) {
    for (const [subject, homeworkId] of Object.entries(chartCurrentHomeworkByDomain(childId) ?? {})) {
      try {
        const cycle = getLearningCycle(childId, homeworkId);
        if (!cycle?.boards?.length) continue;
        const cutOff = cycle.decisionHistory.some(row => ["block", "artifact_generation_attention_required", "not_ready_paid_retry_failed"].includes(row.eventType)
          && row.reason.includes("provider_outcome_uncertain:") && Date.parse(row.createdAt) >= report.from.getTime());
        if (!cutOff && !successorResumeAction(cycle)) continue;
        await raiseParentAlert({ childId, kind: "kiosk_slept",
          text: `The computer was asleep for about ${report.minutes} minutes while ${childId}'s next ${subject} board was being made. It is awake now and Sunny is picking the work up again. Keep the lid open until the board is ready.` },
          { once: `slept:${homeworkId}:${cycle.boards.at(-1)!.boardId}` });
      } catch (error) {
        console.error(` 🎮 [kiosk] [wake-recovery] [skipped] child=${childId} homework=${homeworkId} reason=${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  resume();
}

/** Her current homework's board picks up any stop whose build was cut off; an old homework is never rebuilt. */
export function repairUnfinishedStopsAtStartup(childId: string, homeworkId: string, current: ReadonlySet<string> | undefined,
  repair: (input: { childId: string; homeworkId: string }) => Promise<void> = autoRepairNotReadyStops): boolean {
  if (!isStartupResumableHomework(homeworkId, current)) return false;
  void repair({ childId, homeworkId })
    .catch((error: unknown) => console.error(` 🎮 [board] [auto-repair] [failed] child=${childId} homework=${homeworkId} reason=${error instanceof Error ? error.message : String(error)}`));
  return true;
}

/** Startup repairs only the chart's current homework; older homework, even finished, never resumes. */
export function isStartupResumableHomework(homeworkId: string, current: ReadonlySet<string> | undefined): boolean {
  return !current || current.has(homeworkId);
}

export function resumeAdaptiveMathWorkers(options: { force?: boolean } = {}): void {
  if (process.env.VITEST && !options.force) return;
  const certificationScope = certificationWorkerScope();
  for (const childId of certificationScope ? [certificationScope.childId] : startupRecoveryChildIds()) {
    const drafts = childCyclesDir(childId, "direct-drafts");
    if (!drafts || !fs.existsSync(drafts)) continue;
    const homeworkIds = certificationScope
      ? [certificationScope.homeworkId]
      : fs.readdirSync(drafts);
    const currentByDomain = certificationScope ? undefined : chartCurrentHomeworkByDomain(childId);
    const current = currentByDomain ? new Set(Object.values(currentByDomain)) : undefined;
    for (const homeworkId of homeworkIds) {
      if (!isStartupResumableHomework(homeworkId, current)) {
        console.log(` 🎮 [adaptive-math] [worker-resume] [skipped] child=${childId} homework=${homeworkId} reason=not_current_homework`);
        continue;
      }
      try {
        const job = getMathGenerationStatus(childId, homeworkId);
        if (job && shouldResumeAdaptiveMathWorker(job)) launchAdaptiveMathWorker(childId, homeworkId);
      } catch (error) {
        console.error(` 🎮 [adaptive-math] [worker-resume] [skipped] child=${childId} homework=${homeworkId}`, error);
      }
    }
  }
}
import {
  companionCareFeedShouldPersist,
  previewCompanionCareMirror,
} from "./companionCareFeedRoute";
import {
  applyHomeworkClarificationAnswer,
  type CapturedHomeworkContent,
  type HomeworkTargetPurpose,
} from "../scripts/contentAwareHomeworkPlanner";
import { applySpellCheckMapResults } from "./spellCheckMapResults";
import { recordLearningAttempt } from "./learningAttemptEvents";
import {
  generateExperienceArtifactFromChart,
  generateExperienceHtmlWithSonnet,
} from "../engine/generatedExperienceArtifact";
import { recordQuestBossArtifactReview } from "../engine/generatedArtifactReview";
import { appendContentFeedbackLesson } from "../engine/contentFeedbackMemory";
import {
  prepareQuestVisualCandidates,
  resolveQuestVisualCandidateImagePath,
  selectQuestVisualCandidate,
} from "../engine/questVisualCandidateService";
import {
  buildAdaptiveEvidenceSnapshot,
  questGateFromSnapshot,
} from "../engine/adaptiveEvidenceSnapshot";
import { comparePronunciationScienceProviders } from "../engine/pronunciationScienceProviders";
import {
  validateActivityEngineConfig,
  validateLetterRushConfig,
} from "../engine/activityEngineConfig";
import { validateVisualLearnerArtifactConfig } from "../shared/visualLearnerArtifactConfig";
import { CompanionRegistry } from "../prompts/companions/registry";
import { tryLoadIntroOnlyShowroomCompanion } from "./introOnlyShowroomCompanion";
import {
  resolveAllowedShowroomVoiceId,
  type ShowroomVoiceOption,
} from "./companionShowroomVoice";
import {
  buildShowroomClaudeMessages,
  buildShowroomTalkSystemPrompt,
  cacheableShowroomSystem,
  type CompanionCallSource,
  type CompanionRelationshipState,
  createShowroomCompanionActivityRequest,
  createShowroomCompanionActCommand,
  createShowroomTalkCompletedEvent,
  createShowroomTalkPhaseCommand,
  SELF_LOOK_SNAPSHOT_REASON,
  selfLookRequested,
  selfLookToolResults,
  resolveShowroomSpokenText,
  resolveShowroomTalkRequest,
  shouldSynthesizeShowroomSpeech,
  shouldRunShowroomToolFollowup,
} from "./companionShowroomTalk";
import { buildCallMomentTurn, isShowroomMoment, resolveCallMoment, resolveRecentCallLines } from "./companionCallMoment";

export type ShowroomTalkRouteFailure = {
  status: 503;
  body: {
    ok: false;
    code: "companion_voice_temporarily_unavailable";
    error: string;
    retryable: true;
  };
};

export function resolveShowroomTalkRouteFailure(
  _error: unknown,
): ShowroomTalkRouteFailure {
  return {
    status: 503,
    body: {
      ok: false,
      code: "companion_voice_temporarily_unavailable",
      error:
        "Your companion is resting for a moment. Your call minutes are paused.",
      retryable: true,
    },
  };
}
import { companionVoiceDown, noteCompanionVoiceFailed, noteCompanionVoiceOk } from "./companionVoiceHealth";
import {
  createElevenLabsPcmSpeaker,
  writeCompanionTalkSseEvent,
  COMPANION_TALK_STREAM_PCM_SAMPLE_RATE,
} from "./companionTalkStream";
import { getCompanionActivityDescriptor } from "../shared/companionActivities/registry";
import {
  maybeCompactCompanionInteractionMemory,
  readCompanionCareMemoryForPrompt,
  recordCompanionInteractionEvent,
  recordCompanionGameResult,
} from "./companionInteractionMemory";
import { buildCompanionCallContext } from "./companionChildFacts";
import { CALL_CONTINUATION_NOTE, applyCompanionCoreToolUses, claimCallFollowup, continueSpokenText, lookUpUseCount, showroomCallTools } from "./companionCoreTools";
import { closetItemsNamed } from "./companionClosetFacts";
import {
  readCompanionVideoCallTracePacket,
  recordCompanionVideoCallTraceEvent,
  type CompanionVideoCallTraceEventName,
} from "./companionVideoCallTrace";
import type { SunnyRuntimeOverrides } from "../shared/runtimeConfig";
import { resolveSunnyRuntimeConfig } from "../shared/runtimeConfig";
import { arcadeClockForChild, callClockForChild, reconcileCompanionCareCurrencyAward, lookChosenAt, purchaseForChild, setWearingForChild, showroomCallClockFacts, spendArcadeMinuteForChild, spendCallMinuteForChild, walletForChild } from "./currencyAward";
import { companionPickerIdentity } from "./companionPickerRows";
import { closeStuckFinishedBoard, isSpellingPracticeContinuation } from "../engine/learningCycleRepository";
import { advanceCanonicalCycleFromEvidence, retryCutOffDecisionAtStart, pageTimeFromKiosk, recordCanonicalLateTries, recordCanonicalNodeCompletion, recordSpellingDiscoveryAttempt } from "../engine/learningCycleRuntime";
import { getActiveVoiceSessionManagerForChild, getVoiceSessionManagerForChildSession } from "./voice-session-registry";
import { autoRepairNotReadyStops, prepareSuccessorBoard } from "../engine/canonicalProgressionGenerator";
import { successorPreparationStatus, successorResumeAction } from "../engine/learningBoardInstances";
import { recordBoardSeen } from "../chart/boardSeen";
import { checkCompanionBodies } from "./companionBodyCheck";
import {
  canonicalJourneyFrontier,
  assertJourneyChoiceAvailable,
  getLearningCycle,
  transitionLearningCycle,
} from "../engine/learningCycleRepository";
import {
  confirmReturnedWorkDraft,
  createReturnedWorkDraft,
  getAssignmentLearningReport,
  listReturnedWorkAssignments,
} from "../engine/returnedWorkPipeline";
import type { ConfirmedReturnedWorkItem } from "../engine/longitudinalLearning";
import { currentBoardInstance } from "../engine/learningBoardInstances";
import type { SleepReport } from "../engine/machineSleep";
import { pronounceForTts } from "./ttsPronunciation";

type ChildName = Exclude<SessionChildName, "creator">;
/** The children on the picker: every child in the config but the creator kiosk. */
const pickerChildren = (): ChildName[] => Object.keys(readChildrenConfig().childCompanionIds)
  .map((id) => id.charAt(0).toUpperCase() + id.slice(1)).filter(isValidChild);

export function learningRouteShouldPersist(
  runtime = resolveSunnyRuntimeConfig(process.env),
): boolean {
  return runtime.persistenceMode === "live";
}

const GAME_GRADE_HAIKU_MODEL = "claude-haiku-4-5-20251001";
const HOMEWORK_SONNET_MODEL = process.env.SUNNY_HOMEWORK_MODEL ?? "claude-sonnet-5";
const COMPANION_TALK_SONNET_MODEL =
  process.env.SUNNY_COMPANION_TALK_MODEL ?? "claude-sonnet-5";
const DEFAULT_ELEVENLABS_MODEL = "eleven_multilingual_v2";
const VIDEO_CALL_FLASH_TTS_MODEL = "eleven_flash_v2_5";
const COMPANION_VIDEO_CALL_TRACE_EVENTS = new Set<CompanionVideoCallTraceEventName>([
  "call_started",
  "call_ended",
  "call_greeting_selected",
  "call_greeting_audio_start",
  "call_greeting_audio_ended",
  "call_greeting_skipped",
  "speech_listen_start",
  "call_hearing_changed",
  "speech_result",
  "speech_error",
  "echo_suppressed",
  "loop_suspected",
  "talk_request_start",
  "talk_response_received",
  "talk_stream_first_token",
  "talk_stream_first_audio",
  "talk_stream_fallback",
  "audio_play_start",
  "audio_ended",
  "audio_error",
  "activity_reaction_request_start",
  "activity_reaction_response_received",
  "activity_reaction_stale_dropped",
  "activity_reaction_audio_start",
  "activity_reaction_audio_ended",
  "activity_reaction_fallback",
  "activity_move_packet_requested",
  "activity_move_packet_arrived",
  "activity_move_packet_timeout",
  "handsfree_rearm_scheduled",
  "handsfree_rearm_starting",
  "handsfree_rearm_skipped",
  "activity_context_changed",
  "conversation_mode_changed",
  "activity_phase_changed",
  "wardrobe_store_mounted",
  "wardrobe_item_reviewed",
  "wardrobe_try_on_started",
  "wardrobe_voice_requested",
  "wardrobe_store_exited",
  "companion_tool_rejected",
  "speech_dropped_while_busy",
]);

function isValidChild(name: string): name is ChildName {
  return name === "Ila" || name === "Reina";
}

function isValidRegistryChildId(childId: string): boolean {
  const normalized = childId.trim().toLowerCase();
  return normalized.length > 0 && listChildProfileIds().includes(normalized);
}

function stripJsonFences(raw: string): string {
  let t = raw.trim();
  if (t.startsWith("```")) {
    t = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  }
  return t;
}

function normalizeWrittenScore(raw: unknown): 0 | 0.5 | 1 {
  if (raw === 0 || raw === "0") return 0;
  if (raw === 0.5 || raw === "0.5") return 0.5;
  if (raw === 1 || raw === "1") return 1;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw <= 0) return 0;
    if (raw < 1) return 0.5;
    return 1;
  }
  return 0;
}

function tracePayloadFromRequestBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const raw = body as Record<string, unknown>;
  const payload =
    raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload)
      ? (raw.payload as Record<string, unknown>)
      : {};
  return payload;
}

function safeRecordCompanionVideoCallTrace(input: {
  callTraceId?: string;
  turnId?: string;
  eventName: CompanionVideoCallTraceEventName;
  origin?: "client" | "server";
  childId?: string;
  companionId?: string;
  callSource?: string;
  relationshipState?: string;
  payload?: Record<string, unknown>;
  timestamp?: number;
}): void {
  if (!input.callTraceId) return;
  try {
    recordCompanionVideoCallTraceEvent({
      traceId: input.callTraceId,
      turnId: input.turnId,
      eventName: input.eventName,
      origin: input.origin ?? "server",
      childId: input.childId,
      companionId: input.companionId,
      callSource: input.callSource,
      relationshipState: input.relationshipState,
      timestamp: input.timestamp,
      payload: input.payload,
    });
  } catch (err: unknown) {
    console.error(
      " 🔴 [companion-video-trace] [append] [error]",
      err instanceof Error ? err.message : String(err),
    );
  }
}

const DIAG_REWARD_TRIGGER_TYPES = new Set([
  "correct_attempt",
  "mastered_word",
  "session_complete",
  "wilson_step",
  "castle_bonus",
  "level_up",
]);

function pickDiagSpellingWord(childId: string): string {
  const bank = readWordBank(childId);
  const first = bank.words[0]?.word;
  if (first) return first;
  const nw = `diag-mastered-seed-${randomUUID().slice(0, 8)}`;
  ensureWordInBank(childId, nw, "spelling", "diag_trigger");
  return nw;
}

const SHOWROOM_BANTER_SPEECH_SOURCE = "video_game_banter";
const SHOWROOM_VIDEO_CALL_GREETING_SPEECH_SOURCE = "video_call_greeting";
/** Her goodbye, written by her from the call (companionCallMoment). */
const SHOWROOM_VIDEO_CALL_FAREWELL_SPEECH_SOURCE = "video_call_farewell";
/** Her showroom intro or "why pick me", written by her from her persona (companionCallMoment). */
const SHOWROOM_WRITTEN_LINE_SPEECH_SOURCE = "showroom_written_line";
/** A game's test word that has no recorded clip: her ElevenLabs voice, never the browser's device voice (12/18). */
const GAME_TEST_WORD_SPEECH_SOURCE = "game_test_word";
const SHOWROOM_BANTER_SPEECH_MAX_CHARS = 180;

export function normalizeShowroomBanterSpeechText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, SHOWROOM_BANTER_SPEECH_MAX_CHARS);
}

export function shouldUseShowroomBanterSpeech(input: {
  source?: unknown;
  text?: unknown;
}): boolean {
  return (
    (input.source === SHOWROOM_BANTER_SPEECH_SOURCE ||
      input.source === SHOWROOM_VIDEO_CALL_GREETING_SPEECH_SOURCE ||
      input.source === SHOWROOM_VIDEO_CALL_FAREWELL_SPEECH_SOURCE ||
      input.source === SHOWROOM_WRITTEN_LINE_SPEECH_SOURCE ||
      input.source === GAME_TEST_WORD_SPEECH_SOURCE) &&
    normalizeShowroomBanterSpeechText(input.text).length > 0
  );
}

type ShowroomJson = {
  personality?: unknown;
  personalityTags?: unknown;
  likes?: unknown;
  catchphrases?: unknown;
  specialSkills?: unknown;
};

function readShowroomStringList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .slice(0, limit);
}

function activityIdFromConfig(config: unknown): string {
  if (!config || typeof config !== "object" || Array.isArray(config)) return "";
  const { activityId, type } = config as { activityId?: unknown; type?: unknown };
  if (typeof activityId === "string") return activityId.trim();
  return type === "visual-explainer" ? type : "";
}

function getPronunciationLocators():
  | Array<{ pronunciationDictionaryId: string; versionId: string }>
  | undefined {
  const dictId = process.env.ELEVENLABS_PRONUNCIATION_DICT_ID;
  const versionId = process.env.ELEVENLABS_PRONUNCIATION_DICT_VERSION;
  if (!dictId || !versionId) return undefined;
  return [{ pronunciationDictionaryId: dictId, versionId }];
}

async function audioLikeToBuffer(audio: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(audio)) return audio;
  if (audio instanceof ArrayBuffer) return Buffer.from(audio);
  if (audio instanceof Uint8Array) return Buffer.from(audio);
  if (
    audio &&
    typeof audio === "object" &&
    "arrayBuffer" in audio &&
    typeof (audio as { arrayBuffer: unknown }).arrayBuffer === "function"
  ) {
    const ab = await (audio as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer();
    return Buffer.from(ab);
  }
  if (
    audio &&
    typeof audio === "object" &&
    Symbol.asyncIterator in audio
  ) {
    const chunks: Buffer[] = [];
    for await (const chunk of audio as AsyncIterable<Uint8Array>) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
  throw new Error("Unsupported ElevenLabs audio response");
}

function readShowroomVoiceOptions(
  companionId: string,
  companionName: string,
  fallbackVoiceId: string | undefined,
): ShowroomVoiceOption[] {
  const showroomPath = path.join(
    process.cwd(),
    "src",
    "prompts",
    "companions",
    companionId,
    "showroom.json",
  );
  const raw = fs.existsSync(showroomPath)
    ? (JSON.parse(fs.readFileSync(showroomPath, "utf8")) as ShowroomJson & { voices?: unknown })
    : null;
  const parsed = Array.isArray(raw?.voices)
    ? raw.voices
        .map((voice): ShowroomVoiceOption | null => {
          if (!voice || typeof voice !== "object") return null;
          const v = voice as Record<string, unknown>;
          const id = typeof v.id === "string" && v.id.trim() ? v.id.trim() : "";
          if (!id) return null;
          return {
            id,
            label:
              typeof v.label === "string" && v.label.trim()
                ? v.label.trim()
                : `${companionName} Voice`,
            language:
              typeof v.language === "string" && v.language.trim()
                ? v.language.trim()
                : "en",
            ...(v.default === true ? { default: true } : {}),
          };
        })
        .filter((voice): voice is ShowroomVoiceOption => voice != null)
    : [];

  if (parsed.length > 0) return parsed;
  return fallbackVoiceId?.trim()
    ? [{ id: fallbackVoiceId.trim(), label: `${companionName} Voice`, language: "en", default: true }]
    : [];
}

export function readShowroomPersonality(
  companionId: string,
  fallback: string,
): string {
  const showroomPath = path.join(
    process.cwd(),
    "src",
    "prompts",
    "companions",
    companionId,
    "showroom.json",
  );
  const raw = fs.existsSync(showroomPath)
    ? (JSON.parse(fs.readFileSync(showroomPath, "utf8")) as ShowroomJson)
    : null;
  const personality =
    typeof raw?.personality === "string" && raw.personality.trim()
      ? raw.personality.trim()
      : fallback.trim();
  const lines = [personality || "Friendly, patient, and encouraging."];
  const tags = readShowroomStringList(raw?.personalityTags, 5);
  const likes = readShowroomStringList(raw?.likes, 6);
  const specialSkills = readShowroomStringList(raw?.specialSkills, 4);
  if (tags.length) lines.push(`Tags: ${tags.join(", ")}`);
  if (likes.length) lines.push(`Likes: ${likes.join(", ")}`);
  // 11/22 audit: catchphrases pasted into every call made her repeat stock lines; her voice comes from personality.md.
  // Part 6: showroom.json "role" ("learning buddy", "study partner") never reaches a call; her persona says who she is.
  if (specialSkills.length) lines.push(`Special skills: ${specialSkills.join(", ")}`);
  return lines.join("\n");
}

/** Showroom display notes for a call or showroom turn; her persona itself comes from companionPersonaMarkdown. */
function companionTalkPersonality(companion: { id: string }): string {
  return readShowroomPersonality(companion.id, "");
}

function extractAnthropicText(message: Anthropic.Message): string {
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Diag-only reward / progression trigger (see POST /api/diag/trigger-reward).
 * Exported for unit tests.
 */
export function handleDiagTriggerReward(
  body: unknown,
  env: NodeJS.ProcessEnv = process.env,
): { status: number; body: Record<string, unknown> } {
  if (!isSunnyDiagMode(env)) {
    return { status: 403, body: { ok: false, error: "diag_only" } };
  }

  const b = body as Record<string, unknown>;
  const type = typeof b.type === "string" ? b.type.trim() : "";
  const childIdRaw = typeof b.childId === "string" ? b.childId.trim() : "";
  const childId = childIdRaw.toLowerCase();

  if (!DIAG_REWARD_TRIGGER_TYPES.has(type)) {
    return { status: 400, body: { ok: false, error: "unknown_type" } };
  }
  if (!childId) {
    return { status: 400, body: { ok: false, error: "childId_required" } };
  }

  const profile = readLearningProfile(childId);
  if (!profile) {
    return { status: 400, body: { ok: false, error: "unknown_child" } };
  }

  try {
    switch (type) {
      case "correct_attempt":
        recordAttempt(childId, {
          word: `diag-correct-${randomUUID()}`,
          domain: "spelling",
          correct: true,
          quality: 4,
          scaffoldLevel: 2,
          responseTimeMs: 1,
        });
        break;
      case "mastered_word": {
        const word = pickDiagSpellingWord(childId);
        ensureWordInBank(childId, word, "spelling", "diag_trigger");
        const bank = readWordBank(childId);
        const entry = bank.words.find((w) => w.word === word);
        if (!entry) {
          return { status: 500, body: { ok: false, error: "diag_mastered_word_bank" } };
        }
        const today = new Date().toISOString().slice(0, 10);
        const prev = entry.tracks.spelling ?? createFreshSM2Track(today);
        const next = {
          ...prev,
          mastered: true,
          masteredDate: new Date().toISOString(),
          history: [
            ...prev.history,
            {
              date: today,
              quality: 4 as const,
              scaffoldLevel: 2 as const,
              correct: true,
            },
          ],
        };
        updateWordTrack(childId, word, "spelling", next);
        break;
      }
      case "session_complete": {
        writeLearningProfile(childId, {
          ...profile,
          sessionStats: {
            ...profile.sessionStats,
            totalSessions: profile.sessionStats.totalSessions + 1,
          },
        });
        break;
      }
      case "wilson_step": {
        const maxStep = WILSON_STEPS.length;
        const nextStep = Math.min(
          maxStep,
          (profile.sessionStats.currentWilsonStep ?? 1) + 1,
        );
        writeLearningProfile(childId, {
          ...profile,
          sessionStats: {
            ...profile.sessionStats,
            currentWilsonStep: nextStep,
          },
        });
        break;
      }
      case "castle_bonus": {
        for (let i = 0; i < 5; i++) {
          recordAttempt(childId, {
            word: `diag-castle-${randomUUID()}-${i}`,
            domain: "spelling",
            correct: true,
            quality: 4,
            scaffoldLevel: 2,
            responseTimeMs: 1,
          });
        }
        break;
      }
      case "level_up": {
        for (let i = 0; i < 10; i++) {
          recordAttempt(childId, {
            word: `diag-level-${randomUUID()}-${i}`,
            domain: "spelling",
            correct: true,
            quality: 4,
            scaffoldLevel: 2,
            responseTimeMs: 1,
          });
        }
        break;
      }
      default:
        return { status: 400, body: { ok: false, error: "unknown_type" } };
    }

    const snap = computeProgression(childId);
    const event = {
      timestamp: Date.now(),
      type: "progression" as const,
      payload: { childId, ...snap } as Record<string, unknown>,
    };
    return { status: 200, body: { ok: true, event } };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { status: 500, body: { ok: false, error: message } };
  }
}

export type SunnyRouteRuntime = {
  forecastSpelling?: typeof runOriginalSpellingForecast;
  afterStop?: typeof afterStop;
  launchAdaptiveMathWorker?: (childId: string, homeworkId: string) => void;
};

/** What she owns, for the games her companion may open on a call; a call that belongs to no child owns nothing. */
function ownedRewardsOnCall(talk: { childId: string; callSource?: string }): string[] {
  if (talk.callSource !== "game_reward") return [];
  try { return walletForChild(talk.childId).ownedRewardIds; }
  catch (error) { console.warn(` 🎮 [showroom-talk] [owned-games] [unavailable] child=${talk.childId}`, error); return []; }
}

export function setupRoutes(app: Express, runtime: SunnyRouteRuntime = {}): void {
  const launchTargetedWorker = runtime.launchAdaptiveMathWorker ?? launchAdaptiveMathWorker;
  setupKioskHealthRoutes(app);
  setupGamePlayRoutes(app);
  setupSchoolPaperRoutes(app);
  setupOriginalSpellingParentRoutes(app, isValidRegistryChildId, undefined, runtime.forecastSpelling);
  setImmediate(() => {
    // BUGS.md W7 (a): a missing approved companion body is logged at startup; it never blocks.
    if (!process.env.VITEST) checkCompanionBodies();
  });
  const themesDir = path.resolve(process.cwd(), "src", "themes");
  if (fs.existsSync(themesDir)) {
    app.use("/themes", express.static(themesDir));
  }

  app.get("/api/learning/:childId/assignments", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    if (!isValidRegistryChildId(childId)) {
      return res.status(404).json({ error: "child_not_found" });
    }
    try {
      return res.json({ assignments: listReturnedWorkAssignments(childId) });
    } catch (error) {
      console.error(" 🎮 [returned-work] [assignments] [failed]", error);
      return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get("/api/learning/:childId/assignments/:homeworkId/report", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    const homeworkId = String(req.params.homeworkId ?? "").trim();
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ error: "child_not_found" });
    if (!homeworkId) return res.status(400).json({ error: "homeworkId is required" });
    try {
      return res.json({ report: getAssignmentLearningReport(childId, homeworkId) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(" 🎮 [learning-report] [read] [failed]", error);
      return res.status(message.startsWith("learning_report_assignment_missing:") ? 404 : 500).json({ error: message });
    }
  });

  app.get("/api/learning/:childId/assignments/:homeworkId/generation-status", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    const homeworkId = String(req.params.homeworkId ?? "").trim();
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ error: "child_not_found" });
    if (!homeworkId) return res.status(400).json({ error: "homeworkId is required" });
    try {
      const cycle = getLearningCycle(childId, homeworkId);
      const status = (cycle ? successorPreparationStatus(cycle) : undefined) ?? getMathGenerationStatus(childId, homeworkId);
      if (!status) return res.status(404).json({ error: "math_generation_job_not_found" });
      console.log(` 🎮 [adaptive-math-status] [read] [ok] child=${childId} homework=${homeworkId} phase=${status.phase}`);
      // SPEED-01: her waiting screen's first read of a ready board is when it reaches her screen (one chart row).
      if (cycle) recordBoardSeen(cycle, status.phase);
      return res.json(status);
    } catch (error) {
      console.error(` 🎮 [adaptive-math-status] [read] [failed] child=${childId} homework=${homeworkId}`, error);
      return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post("/api/learning/:childId/assignments/:homeworkId/discovery/attempt", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    const homeworkId = String(req.params.homeworkId ?? "").trim();
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ error: "child_not_found" });
    const body = req.body as Partial<MathDiscoveryAttempt> & { skipped?: boolean; sessionId?: string; launchToken?:string };
    if (
      !homeworkId
      || typeof body.attemptId !== "string"
      || typeof body.itemId !== "string"
      || typeof body.attemptedValue !== "string"
      || typeof body.observedAt !== "string"
      || !Array.isArray(body.supportEventIds)
      || !Array.isArray(body.instrumentSignals)
    ) {
      return res.status(400).json({ error: "factual Discovery attempt fields are required" });
    }
    const attempt: MathDiscoveryAttempt = {
      attemptId: body.attemptId,
      itemId: body.itemId,
      attemptedValue: body.attemptedValue,
      supportEventIds: body.supportEventIds,
      instrumentSignals: body.instrumentSignals,
      observedAt: body.observedAt,
    };
    if (!learningRouteShouldPersist()) {
      console.log(` 🎮 [adaptive-math] [discovery-attempt] [preview-skipped] child=${childId} homework=${homeworkId}`);
      return res.json({ ok: true, skippedPersistence: true });
    }
    try {
      const existing = getLearningCycle(childId, homeworkId);
      const submittingSessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
      const live = getVoiceSessionManagerForChildSession(childId, submittingSessionId)
        ?.getDiscoveryAttemptContext?.(homeworkId, attempt.itemId, typeof body.launchToken === "string" ? body.launchToken : undefined);
      const spellingNode = existing?.domain === "spelling" ? existing.nodes.find(node => node.evidenceContract.spellingItems?.[attempt.itemId]) : undefined;
      if (spellingNode && live?.nodeId && live.nodeId !== spellingNode.nodeId) throw new Error("discovery_live_node_mismatch");
      const binding = existing?.domain === "spelling"
        ? existing.nodes.find(node => node.evidenceContract.spellingItems?.[attempt.itemId])?.artifactBinding
        : existing?.nodes.find(node => node.role === "evaluation" && node.artifactBinding?.contractFingerprint === live?.artifactHash)?.artifactBinding;
      const verifiedLive = live && live.artifactHash === binding?.contractFingerprint && (!spellingNode || live.nodeId === spellingNode.nodeId) ? live : undefined;
      const prepareLegacy = () => {
        if (attempt.supportEventIds.some(id => !verifiedLive?.support.scaffolds.includes(id))) throw new Error("discovery_support_reference_unknown");
        return { childId, homeworkId, attempt: { ...attempt, skipped: body.skipped === true }, support: verifiedLive?.support, artifactHash: binding?.contractFingerprint, sessionId: verifiedLive?.sessionId, launchId:verifiedLive?.launchId, instrumentSignals: [...attempt.instrumentSignals, ...(verifiedLive?.instrumentSignals ?? ["live_context_unavailable"])] };
      };
      const keyboard = spellingNode ? typedSpellingForChart(attempt.attemptedValue, spellingNode.evidenceContract.spellingItems?.[attempt.itemId]?.response.acceptedForms) : undefined;
      if (keyboard?.keyboardFact) getVoiceSessionManagerForChildSession(childId, submittingSessionId)?.noteExternalEvent?.({ source: "keyboard", summary: keyboard.keyboardFact });
      const recorded = existing?.domain === "spelling" ? withOriginalSpellingChart(childId,db=>commitOriginalSpellingAttempt(db,homeworkId,{...attempt,skipped:body.skipped === true,sessionId:submittingSessionId,...(typeof body.launchToken === "string" ? {launchToken:body.launchToken} : {})},()=>{
        const legacy=prepareLegacy();
        if(!verifiedLive?.chartItemId || !verifiedLive.launchId || verifiedLive.audioReplays === undefined)throw new Error('chart_live_presentation_required');
        return {legacy,response:{
          assignmentId:homeworkId,sessionId:verifiedLive.sessionId,itemId:verifiedLive.chartItemId,sourceResponseId:attempt.attemptId,
          rawResponse:keyboard?.rawResponse ?? attempt.attemptedValue,status:body.skipped === true ? 'skipped' : [...attempt.instrumentSignals,...verifiedLive.instrumentSignals].length || keyboard?.unreadable ? 'ambiguous' : 'answered',
          support:{audioReplays:verifiedLive.audioReplays,spellingShown:verifiedLive.spellingShown ?? null,hint:verifiedLive.practice ? null : false,companionHelp:verifiedLive.support.status === 'assisted' ? true : verifiedLive.practice ? null : false},
        }};
      },recordSpellingDiscoveryAttempt)) : undefined;
      const cycle = recorded ?? (existing?.domain === "spelling"
        ? recordSpellingDiscoveryAttempt(prepareLegacy())
        : recordDiscoveryAttempt({ childId, homeworkId, attempt, support: prepareLegacy().support }));
      console.log(` 🎮 [adaptive-math] [discovery-attempt] [committed] child=${childId} homework=${homeworkId} attempt=${attempt.attemptId}`);
      return res.json({ ok: true, lifecycle: cycle.lifecycle, revision: cycle.revision });
    } catch (error: unknown) {
      return res.status(409).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post("/api/learning/:childId/assignments/:homeworkId/discovery/complete", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    const homeworkId = String(req.params.homeworkId ?? "").trim();
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ error: "child_not_found" });
    if (!homeworkId) return res.status(400).json({ error: "homeworkId is required" });
    if (!learningRouteShouldPersist()) {
      console.log(` 🎮 [adaptive-math] [discovery-complete] [preview-skipped] child=${childId} homework=${homeworkId}`);
      return res.json({ ok: true, skippedPersistence: true });
    }
    try {
      const nodeId = typeof req.body?.nodeId === "string" ? req.body.nodeId.trim() : undefined;
      const cycle = completeDiscoveryEvaluation({ childId, homeworkId, ...(nodeId ? { nodeId } : {}), completedAt: new Date().toISOString() });
      const discoveryChest = awardDiscoveryChest(cycle, nodeId);
      const chestFields = discoveryChest ? { nodeChest: discoveryChest.chest, coinAward: { amount: discoveryChest.chest.coins, balance: discoveryChest.balance } } : {};
      const evaluationNodes = cycle.nodes?.filter((node) => node.role === "evaluation") ?? [];
      const probeChapterComplete = canonicalJourneyFrontier(cycle)?.complete ?? (evaluationNodes.length > 0
        ? evaluationNodes.every((node) => node.state === "completed")
        : !["evaluation_ready", "evaluation_active"].includes(cycle.lifecycle));
      if (!probeChapterComplete) {
        console.log(` 🎮 [adaptive-math] [probe-node-complete] [chapter-active] child=${childId} homework=${homeworkId} node=${nodeId ?? "legacy"}`);
        return res.json({ ok: true, lifecycle: cycle.lifecycle, revision: cycle.revision, probeChapterComplete: false, targetedGenerationQueued: false, ...chestFields });
      }
      const existingJob = getMathGenerationStatus(childId, homeworkId);
      queueTargetedMathGeneration({ childId, homeworkId });
      if (!existingJob || existingJob.phase === "probe_ready") launchTargetedWorker(childId, homeworkId);
      console.log(` 🎮 [adaptive-math] [discovery-complete] [targeted-generation-queued] child=${childId} homework=${homeworkId}`);
      return res.status(202).json({ ok: true, lifecycle: cycle.lifecycle, revision: cycle.revision, probeChapterComplete: true, targetedGenerationQueued: true, returnNextSession: true, ...chestFields });
    } catch (error: unknown) {
      return res.status(409).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post("/api/learning/:childId/assignments/:homeworkId/returned-work/extract", async (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    const homeworkId = String(req.params.homeworkId ?? "").trim();
    const filename = typeof req.body?.filename === "string" ? req.body.filename.trim() : "";
    const mimeType = typeof req.body?.mimeType === "string" ? req.body.mimeType.trim() : "";
    const dataBase64 = typeof req.body?.dataBase64 === "string" ? req.body.dataBase64.trim() : "";
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ error: "child_not_found" });
    if (!childId || !homeworkId || !filename || !mimeType || !dataBase64) {
      return res.status(400).json({ error: "childId, homeworkId, filename, mimeType, and dataBase64 are required" });
    }
    try {
      const draft = await createReturnedWorkDraft({ childId, homeworkId, filename, mimeType, dataBase64 });
      console.log(` 🎮 [returned-work] [extract] [pending-confirmation] child=${childId} homework=${homeworkId} source=${draft.source.sourceId}`);
      return res.json({ draft });
    } catch (error) {
      console.error(" 🎮 [returned-work] [extract] [failed]", error);
      return res.status(422).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post("/api/learning/:childId/assignments/:homeworkId/returned-work/:sourceId/confirm", async (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    const homeworkId = String(req.params.homeworkId ?? "").trim();
    const sourceId = String(req.params.sourceId ?? "").trim();
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ error: "child_not_found" });
    if (!childId || !homeworkId || !sourceId) {
      return res.status(400).json({ error: "childId, homeworkId, and sourceId are required" });
    }
    try {
      const score = req.body?.score && typeof req.body.score.earned === "number" && typeof req.body.score.possible === "number"
        ? { earned: req.body.score.earned, possible: req.body.score.possible }
        : undefined;
      const items = Array.isArray(req.body?.items) ? req.body.items as ConfirmedReturnedWorkItem[] : undefined;
      const result = await confirmReturnedWorkDraft({
        childId,
        homeworkId,
        sourceId,
        ...(score ? { score } : {}),
        ...(items ? { items } : {}),
      });
      console.log(` 🎮 [returned-work] [confirm] [${result.interpretationStatus}] child=${childId} homework=${homeworkId} source=${sourceId}`);
      return res.json(result);
    } catch (error) {
      console.error(" 🎮 [returned-work] [confirm] [failed]", error);
      return res.status(422).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  // Her tries on a finished stop after its completion was sent (BUGS.md 2026-11-10 evening): saved as retries.
  app.post("/api/learning-cycle/node-late-tries", (req: Request, res: Response) => {
    const body = req.body as { childId?: unknown; homeworkId?: unknown; nodeId?: unknown; sessionId?: unknown; targetResults?: unknown };
    const childId = String(body.childId ?? "").trim().toLowerCase(), homeworkId = String(body.homeworkId ?? "").trim();
    const nodeId = String(body.nodeId ?? "").trim(), sessionId = String(body.sessionId ?? "").trim();
    if (!childId || !homeworkId || !nodeId || !sessionId || !Array.isArray(body.targetResults)) {
      return res.status(400).json({ error: "childId, homeworkId, nodeId, sessionId, and targetResults are required" });
    }
    if (!learningRouteShouldPersist()) return res.json({ ok: true, skippedPersistence: true });
    try {
      // Help her companion gave on a problem after the stop finished is noted the same way (audit 2026-11-13 b).
      const updated = recordCanonicalLateTries({ childId, homeworkId, nodeId, sessionId, companionHelpItemIds: takeCompanionHelpItemIds(childId, nodeId),
        targetResults: body.targetResults as Parameters<typeof recordCanonicalLateTries>[0]["targetResults"] });
      if (!updated) return res.status(404).json({ error: "learning_cycle_not_found" });
      return res.json({ ok: true, revision: updated.revision });
    } catch (error) {
      console.error(` 🎮 [learning-cycle-route] [late-tries] [failed] child=${childId} node=${nodeId}`, error);
      return res.status(409).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  // Contract 82: her answer to one new question in a fix-it stop. Code marks it; the page is not told how it went.
  app.post("/api/fix-it/:childId/answer", (req: Request, res: Response) => {
    const childId = String(req.params.childId).trim().toLowerCase(), body = (req.body ?? {}) as Record<string, unknown>;
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ error: "unknown_child" });
    if (!learningRouteShouldPersist()) return res.json({ ok: true, skippedPersistence: true });
    try { answerFixIt({ childId, lessonId: String(body.lessonId ?? ""), questionId: String(body.questionId ?? ""), wrote: String(body.wrote ?? "") }); return res.json({ ok: true }); }
    catch (error) { console.error(` 🎮 [fix-it] [answer] [failed] child=${childId}`, error); return res.status(500).json({ error: "fix_it_answer_not_saved" }); }
  });

  app.post("/api/learning-cycle/node-complete", (req: Request, res: Response) => {
    const body = req.body as {
      childId?: unknown;
      homeworkId?: unknown;
      nodeId?: unknown;
      result?: Record<string, unknown>;
    };
    const childId = String(body.childId ?? "").trim().toLowerCase();
    const homeworkId = String(body.homeworkId ?? "").trim();
    const nodeId = String(body.nodeId ?? "").trim();
    if (!childId || !homeworkId || !nodeId || !body.result) {
      return res.status(400).json({ error: "childId, homeworkId, nodeId, and result are required" });
    }
    if (!learningRouteShouldPersist()) {
      console.log(` 🎮 [learning-cycle-route] [completion] [preview-skipped] child=${childId} node=${nodeId}`);
      return res.json({ ok: true, skippedPersistence: true });
    }
    // Her answers as sent: held, never lost, when the record refuses them (2026-11-10).
    let completionInput: Parameters<typeof recordCanonicalNodeCompletion>[0] | undefined;
    try {
      const beforeCycle = getLearningCycle(childId, homeworkId);
      const beforeNode = beforeCycle?.nodes.find(node => node.nodeId === nodeId);
      const wasCompleted = beforeNode?.state === "completed";
      const practiceContinuation = Boolean(beforeCycle && isSpellingPracticeContinuation(beforeCycle));
      const accuracy = Number(body.result.accuracy ?? 0);
      const suppliedSessionId = typeof body.result.sessionId === "string" ? body.result.sessionId.trim() : "";
      if ((beforeCycle?.domain === "math" || beforeNode?.evidenceContract.spellingItems) && !suppliedSessionId) {
        return res.status(400).json({ error: "canonical_completion_session_required" });
      }
      const sessionId = suppliedSessionId || randomUUID();
      let captureLaunchId: string | undefined;
      if(beforeCycle?.domain === "spelling"){
        const voiceSessionId=typeof body.result.voiceSessionId === "string" ? body.result.voiceSessionId : sessionId;
        const launch=getVoiceSessionManagerForChildSession(childId,voiceSessionId)?.getSpellingLaunch?.();
        if(launch && (launch.homeworkId!==homeworkId || launch.nodeId!==nodeId || (launch.launchToken!==undefined && launch.launchToken!==body.result.launchToken)))throw new Error('spelling_completion_launch_mismatch');
        if(!launch && process.env.SUNNY_CHART_DIR?.trim() && !process.env.SUNNY_CERTIFICATION_RUN_ID)throw new Error('spelling_completion_launch_required');
        if (launch && (beforeNode?.implementationType === 'word-radar' || beforeCycle.observations.some(row => row.sourceId === `activity:${nodeId}:recall` && row.confounds.includes(`launch_id:${launch.launchId}`)))) captureLaunchId = launch.launchId;
      }
      // Code's own record of every try wins over a built game's summary (BUGS.md 2026-11-13, answers lost), with
      // Sunny's clock on each try it saw (TIMING-01).
      type Row = { target: string; correct: boolean; attemptedValue?: string; responseTime_ms?: number; scaffoldLevel?: number };
      const seenTries = Array.isArray(body.result.targetResults) && beforeCycle && beforeCycle.domain !== "spelling" ? takeServerTries(childId, nodeId) : undefined;
      const targetResults = Array.isArray(body.result.targetResults)
        ? (seenTries ? withServerTries(body.result.targetResults as Row[], seenTries) : body.result.targetResults as Row[]) : undefined;
      completionInput = {
        childId,
        homeworkId,
        nodeId,
        sessionId,
        result: {
          captureLaunchId,
          completed: body.result.completed === true,
          ended: body.result.ended === true,
          won: typeof body.result.won === "boolean" ? body.result.won : undefined,
          earlyExit: body.result.earlyExit === true,
          accuracy: Number.isFinite(accuracy) ? accuracy : 0,
          timeSpent_ms: Math.max(0, Number(body.result.timeSpent_ms ?? 0) || 0),
          targetResults,
          ...(seenTries && targetResults ? { serverResponseTimes: serverResponseTimes(targetResults, seenTries) } : {}),
          frustrationSignals: Array.isArray(body.result.frustrationSignals)
            ? body.result.frustrationSignals.map(String)
            : undefined,
          replay: body.result.replay === true,
          companionInteractions: Array.isArray(body.result.companionInteractions)
            ? body.result.companionInteractions.map(String)
            : undefined,
          pageTime: pageTimeFromKiosk(body.result.pageTime),
          ...(beforeCycle && beforeCycle.domain !== "spelling" ? { companionHelpItemIds: takeCompanionHelpItemIds(childId, nodeId) } : {}),
        },
      };
      const updated = recordCanonicalNodeCompletion(completionInput);
      if (!updated) return res.status(404).json({ error: "learning_cycle_not_found" });
      const finalCycle = getLearningCycle(childId, homeworkId) ?? updated;
      const nodeState = finalCycle.nodes.find(node => node.nodeId === nodeId)?.state ?? null;
      const becameCompleted = !wasCompleted && nodeState === "completed";
      if(becameCompleted && !practiceContinuation && finalCycle.domain==='spelling' && finalCycle.lifecycle==='baseline_evaluating'){
        void (runtime.forecastSpelling??runOriginalSpellingForecast)(childId,homeworkId).catch(error=>console.error(' 🎮 [spelling-forecast] [checkpoint] [needs-attention]',error));
      }
      // Contracts 82, 83: while she plays on, a look back that failed is tried again and her next fix-it lesson is made if due (never throws, never waited for).
      if (becameCompleted) void (runtime.afterStop ?? afterStop)({ childId, cycle: finalCycle });
      const bossDrop = awardBossDropOnCompletion(finalCycle, nodeId);
      console.log(` 🎮 [learning-cycle-route] [completion] [saved] child=${childId} node=${nodeId} state=${nodeState} transitioned=${becameCompleted} lifecycle=${finalCycle.lifecycle} revision=${finalCycle.revision}`);
      if (becameCompleted && !practiceContinuation && ["baseline_evaluating", "quest_evaluating", "boss_evaluating"].includes(finalCycle.lifecycle)) {
        // The retro of the session so far is written first, so the Planner judges this board with it (2026-11-10).
        void retroThenDecide({ sessionDir: getActiveVoiceSessionManagerForChild(childId)?.getSessionDir?.(),
          writeRetro: sessionDir => writeSessionHandoff({ childId, sessionDir, homeworkId }), decide: () => advanceCanonicalCycleFromEvidence({ childId, homeworkId }) })
          .then((decided) => {
            console.log(` 🎮 [learning-cycle-route] [planner-decision] [saved] lifecycle=${decided.lifecycle} revision=${decided.revision}`);
            return ["baseline_generating", "quest_generating", "boss_generating"].includes(decided.lifecycle)
              ? prepareSuccessorBoard({ childId, homeworkId })
              : decided;
          })
          .then((advanced) => {
            console.log(` 🎮 [learning-cycle-route] [next-session] [${advanced.lifecycle}] revision=${advanced.revision}`);
          })
          .catch((error: unknown) => {
            console.error(` 🎮 [learning-cycle-route] [next-session] [deferred] ${error instanceof Error ? error.message : String(error)}`);
          });
      }
      const finishedForReward = becameCompleted && stopEarnsChest(body.result);
      if (becameCompleted && !finishedForReward) console.log(` 🎮 [learning-cycle-route] [node-chest] [not-earned] child=${childId} node=${nodeId} rewardBreak=${body.result.rewardBreak !== undefined} earlyExit=${body.result.earlyExit === true} won=${String(body.result.won)}`);
      // Every finished stop opens a treasure chest that pays its coins; the Boss keeps its flat coins and loot card.
      const nodeChest = finishedForReward ? awardNodeChestOnCompletion(finalCycle, nodeId) : undefined;
      // A creature appears only where the Planner placed one (owner, 2026-11-08); boards count toward milestones.
      if (becameCompleted && !practiceContinuation && boardFinishedForCall(finalCycle.lifecycle)) countBoardForCreatures(finalCycle, nodeId);
      // Her birthday gift (owner, 2026-11-21): the first stop she finishes on her birthday opens Orb Catcher, once.
      const creatureEncounter = finishedForReward
        ? awardCreatureEncounterOnCompletion(finalCycle, nodeId) ?? awardBirthdayGiftOnCompletion(finalCycle, nodeId)
        : undefined;
      const award = finishedForReward && !nodeChest
        ? reconcileCompanionCareCurrencyAward({
            childId,
            amount: 25,
            dryRun: false,
            reason: `canonical_node_complete:${homeworkId}:${nodeId}`,
          })
        : null;
      return res.json({
        lifecycle: finalCycle.lifecycle,
        revision: finalCycle.revision,
        nodeState,
        academicAccuracy: updated.evidence?.academic.find(item => item.evidenceId === `${sessionId}:${nodeId}:completion`)?.accuracy ?? null,
        ...(award?.ok ? { coinAward: { amount: 25, balance: award.balance } } : {}),
        ...(nodeChest ? { coinAward: { amount: nodeChest.chest.coins, balance: nodeChest.balance }, nodeChest: nodeChest.chest } : {}),
        ...(bossDrop ? { bossDrop } : {}),
        ...(creatureEncounter ? { creatureEncounter } : {}),
      });
    } catch (error) {
      console.error(" 🎮 [learning-cycle-route] [completion] [failed]", error);
      const message = error instanceof Error ? error.message : String(error);
      // A malformed request (an unknown item, a missing launch) would be refused again on replay; only a record refusal is held.
      const held = Boolean(completionInput) && !/^(learning_cycle_instrument_|spelling_completion_|canonical_completion_)/.test(message);
      if (held && completionInput) {
        holdCompletion({ ...completionInput, error: message });
        void raiseParentAlert({ childId, kind: "save_failed", text: `A finished game could not be saved (${message}). Her answers are held, not lost.` });
      }
      return res.status(409).json({ error: message, held });
    }
  });

  // Her shop signals (owner, 2026-11-12): what she looks at, tries on, saves and buys, for rewards that follow her taste.
  app.post("/api/child/:childId/wardrobe-signal", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    if (!learningRouteShouldPersist()) return res.json({ ok: true, skippedPersistence: true });
    try {
      recordWardrobeSignal(childId, req.body ?? {});
      return res.json({ ok: true });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(` 🎮 [wardrobe-signal] [refused] child=${childId} reason=${reason}`);
      return res.status(400).json({ ok: false, error: reason });
    }
  });

  // PR #59, 4.4: every coin purchase goes through her companion plan (the one balance), once per receipt.
  app.post("/api/rewards/purchase", (req: Request, res: Response) => {
    const childId = String(req.body?.childId ?? "").trim().toLowerCase();
    const receiptId = typeof req.body?.receiptId === "string" ? req.body.receiptId.trim() : "";
    const offer = req.body?.offer as CoinOffer | undefined;
    const known = offer?.kind === "call_minutes" ? offer.minutes === 5 : (offer?.kind === "game_play" || offer?.kind === "outfit") && typeof offer.itemId === "string";
    if (!childId || !receiptId || !offer || !known) return res.status(400).json({ ok: false, error: "purchase_request_invalid" });
    return res.json(purchaseForChild(childId, { receiptId, offer }));
  });

  registerCreatureRoutes(app);
  registerPetFarmRoutes(app);

  // Owner, 2026-11-07: the earned call burns saved minutes; the server owns the clock.
  app.get("/api/rewards/call/:childId", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    if (!childId) return res.status(400).json({ error: "childId required" });
    return res.json(callClockForChild(childId));
  });

  app.get("/api/rewards/wallet/:childId", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    if (!childId) return res.status(400).json({ error: "childId required" });
    return res.json(walletForChild(childId));
  });

  // Owner, 2026-11-25: what she puts on a companion is saved on her chart, so every room shows it. Only the closet posts.
  app.post("/api/rewards/wearing/:childId", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    const companionId = typeof req.body?.companionId === "string" ? req.body.companionId.trim() : "";
    const itemId = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
    if (!childId || !companionId) return res.status(400).json({ ok: false, error: "wearing_request_invalid" });
    const outfitItemId = itemId(req.body?.outfitItemId), accessoryItemId = itemId(req.body?.accessoryItemId);
    try {
      const result = setWearingForChild(childId, { companionId, ...(outfitItemId ? { outfitItemId } : {}), ...(accessoryItemId ? { accessoryItemId } : {}) });
      return res.status(result.ok ? 200 : 409).json(result);
    } catch (error: unknown) {
      console.error(` 🎮 [wardrobe] [wearing] [failed] child=${childId} companion=${companionId}`, error);
      return res.status(500).json({ ok: false, error: "wearing_save_failed" });
    }
  });

  // Owner, 2026-11-08: reward games are timed on the same paid-minute meter as the call.
  app.get("/api/rewards/arcade/:childId", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    if (!childId) return res.status(400).json({ error: "childId required" });
    return res.json(arcadeClockForChild(childId));
  });

  app.post("/api/rewards/arcade/minute", (req: Request, res: Response) => {
    const childId = String(req.body?.childId ?? "").trim().toLowerCase();
    const receiptId = typeof req.body?.receiptId === "string" ? req.body.receiptId.trim() : "";
    if (!childId || !receiptId) return res.status(400).json({ ok: false, error: "arcade_minute_request_invalid" });
    return res.json(spendArcadeMinuteForChild(childId, receiptId));
  });

  app.post("/api/rewards/call/minute", (req: Request, res: Response) => {
    const childId = String(req.body?.childId ?? "").trim().toLowerCase();
    const receiptId = typeof req.body?.receiptId === "string" ? req.body.receiptId.trim() : "";
    if (!childId || !receiptId) return res.status(400).json({ ok: false, error: "call_minute_request_invalid" });
    // A minute is spent only while the companion can talk (BUGS.md S26): while replies fail, the minute is free.
    if (companionVoiceDown()) {
      const clock = callClockForChild(childId);
      console.log(` 🎮 [rewards] [call-minute] [free] child=${childId} reason=companion_voice_down left=${clock.secondsLeft}s`);
      return res.json({ ok: true, minutesLeft: clock.minutesLeft, secondsLeft: clock.secondsLeft, secondsGranted: 60, coins: clock.coins, free: true });
    }
    return res.json(spendCallMinuteForChild(childId, receiptId));
  });

  app.post("/api/learning-cycle/reward/bonus-complete", (req: Request, res: Response) => {
    const childId = String(req.body?.childId ?? "").trim().toLowerCase();
    const homeworkId = String(req.body?.homeworkId ?? "").trim();
    const targetResults = Array.isArray(req.body?.targetResults) ? req.body.targetResults : [];
    if (!childId || !homeworkId) return res.status(400).json({ error: "childId and homeworkId required" });
    if (!learningRouteShouldPersist()) return res.status(403).json({ error: "preview_read_only" });
    try {
      const chart = getChildChart(childId);
      const planPath = path.join(resolveChildContextDir(childId), "homework", "direct_experience_plan.json");
      const directPlan = JSON.parse(fs.readFileSync(planPath, "utf8")) as {
        planId?: string;
        bonusActivity?: { items?: Array<{ id?: string; lineage?: { exposure?: string } }> };
      };
      if (directPlan.planId !== homeworkId) {
        return res.status(409).json({ error: "bonus_homework_contract_mismatch" });
      }
      const freshIds = new Set(
        (directPlan.bonusActivity?.items ?? [])
          .filter((item) => item.lineage?.exposure === "unseen" && typeof item.id === "string")
          .map((item) => item.id!.trim())
          .filter(Boolean),
      );
      if (freshIds.size === 0) return res.status(409).json({ error: "bonus_fresh_contract_missing" });
      const submittedById = new Map<string, Record<string, unknown>>();
      for (const row of targetResults) {
        const item = row && typeof row === "object" ? row as Record<string, unknown> : {};
        const target = typeof item.target === "string" ? item.target.trim() : "";
        if (freshIds.has(target) && !submittedById.has(target)) submittedById.set(target, item);
      }
      const independentCorrect = [...submittedById.values()].filter((item) => {
        const scaffoldLevel = Math.max(0, Number(item.scaffoldLevel ?? 0) || 0);
        return item.correct === true && item.assisted !== true && scaffoldLevel === 0;
      });
      const result = awardHomeworkBonusCoins(chart.companionCare.plan, {
        homeworkId,
        completed: req.body?.completed === true,
        independentlyCorrectFreshItems: independentCorrect.length,
        freshItemCount: freshIds.size,
        nowIso: new Date().toISOString(),
      });
      if (result.awarded) {
        saveCompanionCarePlan(chart, result.plan);
        mirrorCompanionCareToLearningProfile(chart, result.plan);
      }
      console.log(` 🎮 [reward-loop] [bonus-complete] child=${childId} homework=${homeworkId} awarded=${result.awarded} amount=${result.amount}`);
      return res.json({
        ok: true,
        awarded: result.awarded,
        amount: result.amount,
        balance: result.plan.economy.coins,
      });
    } catch (error: unknown) {
      return res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post("/api/diag/trigger-reward", (req: Request, res: Response) => {
    const out = handleDiagTriggerReward(req.body ?? {}, process.env);
    res.status(out.status).json(out.body);
  });

  app.post("/api/pronunciation-science/compare", async (req: Request, res: Response) => {
    const body = req.body as {
      targetWord?: unknown;
      audioBase64?: unknown;
      mimeType?: unknown;
      audioClipId?: unknown;
    };
    const targetWord = typeof body.targetWord === "string" ? body.targetWord.trim() : "";
    const audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
    const mimeType = typeof body.mimeType === "string" ? body.mimeType.trim() : "audio/wav";
    if (!targetWord) return res.status(400).json({ ok: false, error: "targetWord required" });
    if (!audioBase64) return res.status(400).json({ ok: false, error: "audioBase64 required" });
    try {
      const out = await comparePronunciationScienceProviders({
        targetWord,
        audioBase64,
        mimeType,
        audioClipId: typeof body.audioClipId === "string" ? body.audioClipId : undefined,
        sourcePath: "storybook_live_compare",
      });
      console.log(
        `  🎮 [pronunciation-science] [compare] target=${out.targetWord} results=${out.results.length}`,
      );
      res.json({ ok: true, ...out });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ ok: false, error: message });
    }
  });

  /** Visual PoC — `web/public/worlds/proof-of-concept.html`; uses server-side GROK_API_KEY. */
  app.get("/api/grok-image", async (req: Request, res: Response) => {
    if (getSunnyMode() === "diag") {
      return res.status(403).json({ error: "Grok disabled in diag mode" });
    }
    const prompt =
      typeof req.query.prompt === "string" ? req.query.prompt.trim() : "";
    if (!prompt) {
      return res.status(400).json({ error: "prompt required" });
    }
    try {
      const url = await generateStoryImage(prompt, { useDirectScene: true });
      res.json({ url });
    } catch (e: unknown) {
      res.status(500).json({ error: String(e) });
    }
  });

  app.post("/api/grok-story-video", async (req: Request, res: Response) => {
    if (getSunnyMode() === "diag") {
      return res.status(403).json({ error: "Grok disabled in diag mode" });
    }
    const body = req.body as { imageUrl?: unknown; prompt?: unknown };
    const imageUrl = typeof body.imageUrl === "string" ? body.imageUrl.trim() : "";
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!imageUrl) return res.status(400).json({ error: "imageUrl required" });
    if (!prompt) return res.status(400).json({ error: "prompt required" });
    try {
      const url = await generateStoryVideo({ imageUrl, prompt });
      res.json({ url });
    } catch (e: unknown) {
      res.status(500).json({ error: String(e) });
    }
  });

  app.get("/api/profile/:childId", async (req: Request, res: Response) => {
    const childId =
      typeof req.params.childId === "string" ? req.params.childId : "";
    if (!childId.trim()) {
      return res.status(400).json({ error: "Missing childId" });
    }
    try {
      const profile = await buildProfile(childId);
      if (!profile) {
        return res.status(404).json({ error: "Unknown profile" });
      }
      res.json(profile);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/child-experience/:childId", (req: Request, res: Response) => {
    const childId =
      typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!childId) {
      return res.status(400).json({ error: "Missing childId" });
    }
    try {
      const chart = getChildChart(childId);
      if (!chart.activeSessionPlan?.adventureBoard) {
        console.warn(
          ` 🎮 [AdventureBoard] child_experience_missing_board child=${childId}`,
        );
        return res.status(409).json({
          error: "active_adventure_board_required",
          message:
            "Active homework requires an activeSessionPlan.adventureBoard. Run homework ingestion before launching the board.",
        });
      }
      const activeHomeworkId = chart.activeSessionPlan.activeHomeworkId;
      const cycleHomeworkId = chart.learningCycle?.homeworkId;
      const activeDomain = chart.activeSessionPlan.domain;
      const cycleDomain = chart.learningCycle?.domain;
      const cycleMatches = requiresCanonicalCycle(activeDomain)
        ? Boolean(cycleHomeworkId && activeHomeworkId === cycleHomeworkId && activeDomain === cycleDomain)
        : !chart.learningCycle || (activeHomeworkId === cycleHomeworkId && activeDomain === cycleDomain);
      if (
        !activeHomeworkId ||
        !activeDomain ||
        !cycleMatches
      ) {
        console.warn(
          ` 🎮 [AdventureBoard] assignment_identity_mismatch child=${childId} plan=${activeHomeworkId ?? "none"} cycle=${cycleHomeworkId ?? "none"}`,
        );
        return res.status(409).json({
          error: "homework_assignment_identity_mismatch",
          message: "That assignment is no longer ready. Run homework ingestion before launching the board.",
        });
      }
      // Her subject doors, from the same chart lanes (owner, 2026-12-01); her board still opens if they cannot be read.
      let subjects: ReturnType<typeof subjectDoorsFromChart> = [];
      let surpriseRoom: ReturnType<typeof surpriseRoomFromChart> | undefined;
      try { subjects = subjectDoorsFromChart(chart); surpriseRoom = surpriseRoomFromChart(chart, subjects); }
      catch (error) { console.warn(` 🎮 [subject-door] [list] [unavailable] child=${childId}`, error); }
      res.json({ ...buildChildExperiencePacket(chart), subjects, ...(surpriseRoom ? { surpriseRoom } : {}) });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  // She opens one of her subject doors by tap (the kiosk) or voice (her companion's tool calls openSubjectDoor itself).
  app.post("/api/child-experience/:childId/subject", (req: Request, res: Response) => {
    const childId = typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!childId) return res.status(400).json({ ok: false, error: "Missing childId" });
    const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
    try {
      const result = openSubjectDoor(childId, body.domain, { via: body.via === "voice" ? "voice" : "tap" });
      return res.status(result.ok ? 200 : 409).json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(` 🎮 [subject-door] [open] [failed] child=${childId}`, message);
      return res.status(500).json({ ok: false, error: message });
    }
  });

  // The grand door (owner, 2026-12-01): the server alone decides whether today's surprise opens, once a family day.
  app.post("/api/child-experience/:childId/surprise-room", (req: Request, res: Response) => {
    const childId = typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!childId) return res.status(400).json({ ok: false, error: "Missing childId" });
    try {
      const result = openSurpriseRoom(childId);
      return res.status(result.ok ? 200 : 409).json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(` 🎮 [subject-door] [surprise] [failed] child=${childId}`, message);
      return res.status(500).json({ ok: false, error: message });
    }
  });

  // The face-off behind the big door (companion swap): the server alone decides whether one is offered and what her
  // verdict changes. One per bar she fills.
  app.get("/api/child-experience/:childId/face-off", (req: Request, res: Response) => {
    const childId = typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ ok: false, error: "unknown_child" });
    try {
      const offer = faceOffOffer(childId);
      console.log(` 🎮 [face-off] [offer] child=${childId} available=${offer.available} reason=${offer.reason ?? "none"} offer=${offer.offerId ?? "none"}`);
      return res.json({ ok: true, ...offer });
    } catch (err: unknown) {
      console.error(` 🎮 [face-off] [offer] [failed] child=${childId}`, err instanceof Error ? err.message : String(err));
      return res.status(500).json({ ok: false, error: "face_off_unavailable" });
    }
  });

  // One companion's own words for one moment of the face-off: code hands her the facts, she speaks for herself.
  app.post("/api/child-experience/:childId/face-off/line", async (req: Request, res: Response) => {
    const childId = typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ ok: false, error: "unknown_child" });
    const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
    const companionId = String(body.companionId ?? "").trim().toLowerCase(), moment = String(body.moment ?? "") as FaceOffMoment;
    try {
      const offer = faceOffOffer(childId), inIt = [offer.current, ...offer.challengers];
      const me = inIt.find((companion) => companion.id === companionId), opponent = inIt.find((companion) => companion.id === String(body.opponentId ?? "").trim().toLowerCase());
      if (!me || !opponent || me.id === opponent.id || (me.id !== offer.current.id && opponent.id !== offer.current.id)) return res.status(400).json({ ok: false, error: "not_in_this_face_off" });
      const fromChart = faceOffChartContext(childId), language = typeof body.language === "string" ? body.language.trim().toLowerCase().slice(0, 8) : undefined;
      const stars = body.stars && typeof body.stars === "object" ? body.stars as Record<string, unknown> : null;
      const line = await faceOffLine({ childId, companionId, moment, context: {
        role: me.id === offer.current.id ? "current" : "challenger", opponentName: opponent.name,
        ...(fromChart.teach && { teach: fromChart.teach }), ...(language && { language, speaksAtHome: fromChart.languages.includes(language) }),
        ...(typeof body.question === "string" && { question: body.question }),
        ...(stars && { stars: { mine: Number(stars.mine) || 0, theirs: Number(stars.theirs) || 0 } }) } });
      keepFaceOffLine({ childId, companionId, offerId: offer.offerId ?? "none", moment, text: line.text, ...(typeof body.question === "string" && { question: body.question.slice(0, 300) }) });
      return res.json({ ok: true, text: line.text, audio: line.audio.toString("base64") });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(` 🎮 [face-off] [line] [failed] child=${childId} companion=${companionId} moment=${moment} reason=${message}`);
      return res.status(/no facts/.test(message) ? 409 : 502).json({ ok: false, error: /no facts/.test(message) ? "moment_unavailable" : "line_unavailable" });
    }
  });

  // Each step of the show, as the page plays it: one line in the kiosk's log, so a show can be followed and one she left is seen.
  app.post("/api/child-experience/:childId/face-off/step", (req: Request, res: Response) => {
    const childId = typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ ok: false, error: "unknown_child" });
    const line = faceOffStepLine(req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {});
    if (!line) return res.status(400).json({ ok: false, error: "unknown_step" });
    console.log(` 🎮 [face-off] ${line} child=${childId}`);
    return res.json({ ok: true });
  });

  app.post("/api/child-experience/:childId/face-off", (req: Request, res: Response) => {
    const childId = typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!isValidRegistryChildId(childId)) return res.status(404).json({ ok: false, error: "unknown_child" });
    const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
    const stars = body.stars && typeof body.stars === "object" ? body.stars as Record<string, unknown> : {};
    try {
      const before = faceOffOffer(childId);
      const result = recordFaceOff(childId, { offerId: String(body.offerId ?? ""), challengerId: String(body.challengerId ?? ""), winnerId: String(body.winnerId ?? ""),
        stars: { current: Number(stars.current) || 0, challenger: Number(stars.challenger) || 0 }, rounds: faceOffRounds(body.rounds), seconds: Number(body.seconds) || 0 });
      console.log(` 🎮 [face-off] [result] child=${childId} ok=${result.ok} ${result.ok ? `changed=${result.changed} companion=${result.companionId}` : `reason=${result.reason}`}`);
      // Only the first time it is recorded: both companions sum up the show, as after a call.
      if (result.ok && before.available && before.offerId === body.offerId) void summarizeFaceOffForBoth(childId, [before.current.id, String(body.challengerId).trim().toLowerCase()], maybeCompactCompanionInteractionMemory);
      return res.status(result.ok ? 200 : 409).json(result);
    } catch (err: unknown) {
      console.error(` 🎮 [face-off] [result] [failed] child=${childId}`, err instanceof Error ? err.message : String(err));
      return res.status(500).json({ ok: false, error: "face_off_unavailable" });
    }
  });

  app.post("/api/homework/generated-candidates/prepare", async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
    try {
      const result = await prepareQuestVisualCandidates({
        childId: typeof body.childId === "string" ? body.childId : "",
        kind: body.kind === "boss" ? "boss" : "quest",
        nodeId: typeof body.nodeId === "string" ? body.nodeId : "",
        choiceSetId: typeof body.choiceSetId === "string" ? body.choiceSetId : undefined,
        paid: body.paid === true,
        model: typeof body.model === "string" ? body.model : undefined,
      });
      if (!result.ok) return res.status(409).json(result);
      console.log(
        ` 🎮 [quest-visual-candidates] [prepare] [ok] child=${body.childId ?? ""} choiceSet=${result.choiceSetId}`,
      );
      return res.json({
        ok: true,
        choiceSetId: result.choiceSetId,
        cards: result.cards,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(" 🔴 [quest-visual-candidates] [prepare] [error]", message);
      return res.status(500).json({ ok: false, error: message });
    }
  });

  app.post("/api/homework/generated-candidates/select", async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
    try {
      const result = await selectQuestVisualCandidate({
        childId: typeof body.childId === "string" ? body.childId : "",
        kind: body.kind === "boss" ? "boss" : "quest",
        nodeId: typeof body.nodeId === "string" ? body.nodeId : "",
        choiceSetId: typeof body.choiceSetId === "string" ? body.choiceSetId : "",
        selectedCandidateId:
          typeof body.selectedCandidateId === "string" ? body.selectedCandidateId : "",
      });
      if (!result.ok) return res.status(409).json(result);
      console.log(
        ` 🎮 [quest-visual-candidates] [select] [ok] child=${body.childId ?? ""} selected=${result.selectedCandidateId}`,
      );
      return res.json({
        ok: true,
        selectedCandidateId: result.selectedCandidateId,
        notSelectedCandidateIds: result.notSelectedCandidateIds,
        newFile: result.newFile,
        contentId: result.contentId,
        validationReport: result.validationReport,
        choiceEvent: result.choiceEvent,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(" 🔴 [quest-visual-candidates] [select] [error]", message);
      return res.status(500).json({ ok: false, error: message });
    }
  });

  app.post("/api/homework/quest-boss/review", (req: Request, res: Response) => {
    try {
      const rawChildId = typeof req.body?.childId === "string" ? req.body.childId.trim() : "";
      const childId = rawChildId.toLowerCase();
      const decision = req.body?.decision;
      if (!childId || !isValidRegistryChildId(childId)) {
        return res.status(400).json({ ok: false, error: "invalid_child_id" });
      }
      if (decision !== "approve" && decision !== "revise" && decision !== "reject" && decision !== "regenerate") {
        return res.status(400).json({ ok: false, error: "invalid_review_decision" });
      }
      const artifactPath = typeof req.body?.artifactPath === "string" ? req.body.artifactPath : "";
      const contentId = typeof req.body?.contentId === "string" ? req.body.contentId : "";
      const briefId = typeof req.body?.briefId === "string" ? req.body.briefId : "";
      const reason = typeof req.body?.reason === "string" ? req.body.reason : "";
      if (!artifactPath.trim() || !contentId.trim() || !briefId.trim() || !reason.trim()) {
        return res.status(400).json({ ok: false, error: "missing_review_fields" });
      }
      const reusableLessons = Array.isArray(req.body?.reusableLessons)
        ? req.body.reusableLessons.filter((item: unknown): item is string => typeof item === "string")
        : [];
      const review = recordQuestBossArtifactReview({
        childId,
        artifactPath,
        contentId,
        briefId,
        decision,
        reason,
        reusableLessons,
        reviewer: typeof req.body?.reviewer === "string" ? req.body.reviewer : undefined,
      });
      return res.json({ ok: true, review });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ ok: false, error: message });
    }
  });

  app.get(
    "/api/homework/generated-candidates/:childId/:choiceSetId/:filename",
    (req: Request, res: Response) => {
      const childId =
        typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
      const choiceSetId =
        typeof req.params.choiceSetId === "string" ? req.params.choiceSetId.trim() : "";
      const filename = typeof req.params.filename === "string" ? req.params.filename.trim() : "";
      const imagePath = resolveQuestVisualCandidateImagePath({ childId, choiceSetId, filename });
      if (!imagePath) return res.status(404).json({ ok: false, error: "candidate_image_not_found" });
      return res.sendFile(imagePath);
    },
  );

  app.post("/api/child/:childId/choice-event", async (req: Request, res: Response) => {
    const childId =
      typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!childId) {
      return res.status(400).json({ ok: false, error: "Missing childId" });
    }
    const body = req.body as { payload?: Partial<ChoiceEventInput> } | undefined;
    const payload = body?.payload;
    if (!payload || typeof payload !== "object") {
      return res.status(400).json({ ok: false, error: "choice event payload required" });
    }
    if (!Array.isArray(payload.shownOptions) || payload.shownOptions.length === 0) {
      return res.status(400).json({ ok: false, error: "choice event shownOptions required" });
    }
    if (typeof payload.choiceSetId !== "string" || !payload.choiceSetId.trim()) {
      return res.status(400).json({ ok: false, error: "choice event choiceSetId required" });
    }
    const eventInput = {
      ...payload,
      childId,
      source: payload.source ?? "child_choice",
      createdAt: payload.createdAt ?? new Date().toISOString(),
    } as ChoiceEventInput;
    if (!learningRouteShouldPersist()) {
      console.log(
        `  🎮 [choice-event] [server-preview-skipped] child=${childId} context=${eventInput.context} source=${eventInput.source}`,
      );
      return res.json({ ok: true, applied: false, skippedPersistence: true });
    }
    try {
      const cycle = eventInput.homeworkId ? getLearningCycle(childId, eventInput.homeworkId) : null;
      eventInput.domain = cycle?.domain ?? String(eventInput.domain ?? "").trim().toLowerCase();
      const isCanonicalMathEvidence = eventInput.domain === "math" && (
        eventInput.context === "homework_required" ||
        eventInput.context === "baseline_route" ||
        eventInput.context === "quest" ||
        eventInput.context === "boss"
      );
      if (isCanonicalMathEvidence && !eventInput.homeworkId) {
        return res.status(409).json({ ok: false, error: "choice_event_homework_identity_required" });
      }
      const authoredDefinition = cycle?.boards?.filter(board=>board.publishedAt !== null).at(-1)?.definition;
      const authoredChoice = eventInput.context === 'baseline_route' ? authoredDefinition?.choices.find(choice=>choice.id===eventInput.choiceSetId) : undefined;
      const isAuthoredChoiceEvent = Boolean(authoredDefinition && eventInput.context === 'baseline_route' && eventInput.source === 'child_choice');
      const isAuthoredSelection = isAuthoredChoiceEvent && Boolean(eventInput.selectedOptionId);
      const isAuthoredImpression = isAuthoredChoiceEvent && ['impression','choice_dismissed'].includes(eventInput.eventName ?? '') && !eventInput.selectedOptionId;
      if (isAuthoredChoiceEvent && (!authoredChoice || (!isAuthoredImpression && !authoredChoice.options.some(option=>option.id===eventInput.selectedOptionId))
        || eventInput.shownOptions.length !== authoredChoice.options.length
        || authoredChoice.options.some((option,index)=>eventInput.shownOptions[index]?.optionId!==option.id || eventInput.shownOptions[index]?.label!==option.label))) {
        return res.status(409).json({ok:false,error:'choice_event_authored_options_mismatch'});
      }
      const existingEvent = eventInput.choiceEventId
        ? findChoiceEventById(childId, eventInput.choiceEventId)
        : undefined;
      if (existingEvent && (!isAuthoredSelection || cycle?.routeSelection?.history.some(entry=>entry.choiceEventId===existingEvent.choiceEventId))) {
        console.log(
          `  🎮 [choice-event] [duplicate-acknowledged] child=${childId} event=${existingEvent.choiceEventId}`,
        );
        return res.json({
          ok: true,
          applied: false,
          duplicate: true,
          skippedPersistence: false,
          choiceEventId: existingEvent.choiceEventId,
          ...(isAuthoredSelection ? {selectedRouteId:cycle?.routeSelection?.selectedRouteId}:{}),
        });
      }
      if (
          cycle &&
          eventInput.nodeId &&
          eventInput.context !== "baseline_route" &&
          !cycle.nodes.some((node) => node.nodeId === eventInput.nodeId)
      ) {
        return res.status(409).json({ ok: false, error: "choice_event_node_not_in_homework" });
      }
      if (isCanonicalMathEvidence) {
        if (!cycle) {
          return res.status(409).json({ ok: false, error: "choice_event_homework_not_found" });
        }
        if (
          typeof eventInput.cycleRevision === "number" &&
          eventInput.cycleRevision !== cycle.revision
        ) {
          return res.status(409).json({ ok: false, error: "choice_event_cycle_revision_stale" });
        }
        eventInput.cycleRevision ??= cycle.revision;
        delete eventInput.accuracy; // Academic accuracy belongs to canonical observations, not the rating payload.
      }
      const routeCycle = eventInput.context === "baseline_route" && eventInput.source === "child_choice" && !isAuthoredImpression
        ? cycle : null;
      const routeExperiment = routeCycle?.agencyExperiment;
      const selectedRouteOption = eventInput.shownOptions.find(
        (option) => option.optionId === eventInput.selectedOptionId,
      );
      const authorizedRoute = routeExperiment?.routes.find((candidate) =>
        candidate.routeId === selectedRouteOption?.experimentId || candidate.routeId === eventInput.selectedOptionId);
      if (routeCycle && routeCycle.homeworkId !== eventInput.homeworkId ||
          eventInput.context === "baseline_route" && eventInput.source === "child_choice" && !authorizedRoute && !isAuthoredSelection && !isAuthoredImpression) {
        console.warn(` 🎮 [agency-route] [rejected] child=${childId} reason=route_not_authorized`);
        return res.status(409).json({ ok: false, error: "choice_event_route_not_authorized" });
      }
      if (routeCycle && isAuthoredSelection) assertJourneyChoiceAvailable(routeCycle,eventInput.choiceSetId,eventInput.selectedOptionId!);
      if (cycle && isAuthoredImpression && authoredChoice) assertJourneyChoiceAvailable(cycle,authoredChoice.id,authoredChoice.options[0]!.id);
      const event = existingEvent ?? recordChoiceEvent(eventInput);

      if (!isCanonicalMathEvidence && event.context === "homework_required" && event.eventName === "activity_completed") {
        void interpretDirectExperienceOutcome(event).catch((error: unknown) => {
          console.warn(
            ` 🎮 [direct-feedback] [deferred] child=${event.childId} node=${event.nodeId ?? "unknown"} reason=${error instanceof Error ? error.message : String(error)}`,
          );
        });
      }
      let selectedRouteId: string | undefined;
      if (routeCycle && isAuthoredSelection && authoredChoice) {
        const current = getLearningCycle(childId,routeCycle.homeworkId);
        if (!current) throw new Error('choice_event_route_cycle_missing');
        const updated = transitionLearningCycle(childId,current.homeworkId,current.revision,{
          type:'journey_choice_selected',choiceId:authoredChoice.id,optionId:eventInput.selectedOptionId!,choiceEventId:event.choiceEventId,
        });
        selectedRouteId=updated.routeSelection?.selectedRouteId;
      } else if (routeCycle && routeExperiment && authorizedRoute) {
            // Recording the engagement event can overlap a final board projection.
            // Reload the exact assignment before the canonical route transition so
            // its optimistic revision is current and another homework cannot win.
            const currentRouteCycle = getLearningCycle(childId, routeCycle.homeworkId);
            if (!currentRouteCycle) throw new Error("choice_event_route_cycle_missing");
            const currentExperiment = currentRouteCycle.agencyExperiment;
            if (!currentExperiment || currentExperiment.experimentId !== routeExperiment.experimentId) {
              throw new Error("choice_event_route_experiment_changed");
            }
            const alreadyRecorded = currentRouteCycle.routeSelection?.history.some(
              (entry) => entry.choiceEventId === event.choiceEventId,
            ) === true;
            const updated = alreadyRecorded
              ? currentRouteCycle
              : transitionLearningCycle(childId, currentRouteCycle.homeworkId, currentRouteCycle.revision, {
                  type: "route_selected",
                  experimentId: currentExperiment.experimentId,
                  routeId: authorizedRoute.routeId,
                  choiceEventId: event.choiceEventId,
                });
            selectedRouteId = updated.routeSelection?.selectedRouteId;
            console.log(
              ` 🎮 [agency-route] [selected] child=${childId} route=${selectedRouteId ?? authorizedRoute.routeId} event=${event.choiceEventId}`,
            );
      }
      const applied = isAuthoredImpression ? {applied:false,reason:"display_is_not_preference"} : await applyChoiceEventPreference(event);
      return res.json({
        ok: true,
        applied: applied.applied,
        skippedPersistence: false,
        choiceEventId: event.choiceEventId,
        ...(selectedRouteId ? { selectedRouteId } : {}),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ ok: false, error: message });
    }
  });

  app.post(
    "/api/profile/:childId/companion-care/feed",
    (req: Request, res: Response) => {
      const childId =
        typeof req.params.childId === "string" ? req.params.childId.trim() : "";
      if (!childId) {
        return res.status(400).json({ error: "Missing childId" });
      }
      const itemId = String(
        (req.body as { itemId?: string } | undefined)?.itemId ?? "",
      ).trim();
      if (!itemId) {
        return res.status(400).json({ error: "itemId required" });
      }
      try {
        const chart = getChildChart(childId);
        const startingPlan = chart.companionCare.plan;
        const nowIso = new Date().toISOString();
        const result = applyCompanionFeedItem(startingPlan, itemId, nowIso);
        if (!result.ok) {
          return res.status(400).json({ error: result.reason });
        }
        const runtime = resolveSunnyRuntimeConfig(process.env);
        const shouldPersist = companionCareFeedShouldPersist(runtime);
        if (shouldPersist) {
          saveCompanionCarePlan(chart, result.plan);
        }
        const mirrored = shouldPersist
          ? mirrorCompanionCareToLearningProfile(chart, result.plan)
          : previewCompanionCareMirror(result.plan);
        const companionCare = companionCareToView(
          result.plan,
          chart.companion.displayName,
        );
        console.log(
          `  🎮 [companion-care] feed ${itemId} hunger ${startingPlan.state.hunger.toFixed(2)} -> ${result.plan.state.hunger.toFixed(2)}${shouldPersist ? "" : " preview=true"}`,
        );
        res.json({
          ok: true,
          companionCare,
          tamagotchi: mirrored.tamagotchi,
          companionCurrency: mirrored.companionCurrency,
          animation: result.animation,
          preview: !shouldPersist,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        res.status(500).json({ error: message });
      }
    },
  );

  app.post(
    "/api/profile/:childId/companion-care/purchase",
    (req: Request, res: Response) => {
      const childId = String(req.params.childId ?? "").trim();
      const body = (req.body ?? {}) as { itemId?: unknown; requestId?: unknown };
      const itemId = String(body.itemId ?? "").trim();
      const requestId = String(body.requestId ?? "").trim();
      if (!childId || !itemId || !requestId) {
        return res.status(400).json({ error: "childId, itemId, and requestId required" });
      }
      const runtime = resolveSunnyRuntimeConfig(process.env);
      if (!companionCareFeedShouldPersist(runtime)) {
        return res.status(403).json({ error: "preview_read_only" });
      }
      try {
        const chart = getChildChart(childId);
        const startingPlan = chart.companionCare.plan;
        const result = purchaseCompanionStoreItem(
          startingPlan,
          itemId,
          requestId,
          new Date().toISOString(),
        );
        if (!result.ok) {
          return res.status(result.reason === "insufficient_funds" ? 409 : 400).json({
            error: result.reason,
          });
        }
        if (!result.duplicate) {
          saveCompanionCarePlan(chart, result.plan);
          try {
            mirrorCompanionCareToLearningProfile(chart, result.plan);
          } catch (error) {
            saveCompanionCarePlan(chart, startingPlan);
            throw error;
          }
        }
        const companionCare = companionCareToView(
          result.plan,
          chart.companion.displayName,
        );
        console.log(
          ` 🎮 [companion-store] [purchase] [${result.duplicate ? "duplicate" : "ok"}] child=${childId} item=${itemId} balance=${result.balance}`,
        );
        return res.json({
          ok: true,
          duplicate: result.duplicate,
          item: result.item,
          companionCare,
          companionCurrency: result.balance,
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(` 🔴 [companion-store] [purchase] [failed] ${message}`);
        return res.status(500).json({ error: message });
      }
    },
  );

  app.post("/api/profile/:childId/vrr-claim", (req: Request, res: Response) => {
    const childId =
      typeof req.params.childId === "string" ? req.params.childId.trim() : "";
    if (!childId) {
      return res.status(400).json({ error: "Missing childId" });
    }
    const rewardId = String(
      (req.body as { rewardId?: string } | undefined)?.rewardId ?? "",
    );
    if (!rewardId) {
      return res.status(400).json({ error: "rewardId required" });
    }
    const profile = readLearningProfile(childId);
    if (!profile) {
      return res.status(404).json({ error: "Unknown profile" });
    }
    const nowIso = new Date().toISOString();
    const base = profile.tamagotchi ?? {
      ...DEFAULT_TAMAGOTCHI,
      lastSeenAt: nowIso,
    };
    const depleted = applyPassiveDepletion(base, Date.now());
    profile.tamagotchi = applyTamagotchiFill(depleted, "vrr_reward_claim");
    writeLearningProfile(childId, profile);
    res.json({ ok: true, rewardId, tamagotchi: profile.tamagotchi });
  });

  // The real weather for the start screen (owner 2026-11-15). Cached, refreshed at most every 30 minutes, never throws.
  app.get("/api/weather", async (_req: Request, res: Response) => {
    const weather = kioskLiveWeather();
    await weather.refresh();
    res.json({ weather: weather.current() });
  });

  app.get("/api/companions", async (_req: Request, res: Response) => {
    const rows = await Promise.all(
      pickerChildren().map(async (childName) => {
        const profile = await buildProfile(childName.toLowerCase());
        const ui = profile?.ui as { accentColor?: string; accentBg?: string } | undefined;
        let chartCompanionId: string | undefined;
        let chartDisplayName: string | undefined;
        try {
          const chart = getChildChart(childName.toLowerCase());
          chartCompanionId = chart.companion.config.companionId;
          chartDisplayName = chart.companion.displayName;
        } catch (error) {
          console.warn(
            ` 🎮 [companion-picker] [chart_identity] [fallback] child=${childName.toLowerCase()} reason=${error instanceof Error ? error.message : String(error)}`,
          );
        }
        // The same lookup her session uses: the row can never show one companion while another one talks.
        const companionMetadata = companionForSession(childName, chartCompanionId ?? "");
        const identity = companionPickerIdentity({
          legacyName: companionMetadata.name,
          chartCompanionId,
          chartDisplayName,
        });
        return {
          childName,
          companionName: identity.companionName,
          emoji: companionMetadata.emoji,
          voiceId: companionMetadata.voiceId,
          openingLine: companionMetadata.openingLine,
          goodbye: companionMetadata.goodbye,
          accentColor: ui?.accentColor ?? "#7C3AED",
          accentBg: ui?.accentBg ?? "#F3E8FF",
          avatarImagePath: profile?.avatarImagePath ?? null,
        };
      }),
    );
    const configs = [
      ...rows,
      {
        childName: "creator",
        companionName: "Charlotte",
        emoji: "🌟",
        voiceId: "",
        openingLine: "",
        goodbye: "",
        accentColor: "#fbbf24",
        accentBg: "#1e1b2e",
        avatarImagePath: null,
      },
    ];
    res.json(configs);
  });

  // Games never choose a character: they ask whose companion this child has (her chart's preset, same as sessions).
  app.get("/api/companion/current/:childId", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,64}$/.test(childId)) {
      console.warn(` 🎮 [companion] [current] [rejected] reason=bad_child_id`);
      return res.status(400).json({ error: "bad_child_id" });
    }
    try {
      return res.json(companionCardForChild(childId));
    } catch (error: unknown) {
      console.warn(
        ` 🎮 [companion] [current] [unknown-child] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`,
      );
      return res.status(404).json({ error: "unknown_child" });
    }
  });

  // The call writes who she is calling on her chart; every game then reads the card above (owner, 2026-12-23).
  app.post("/api/companion/call/:childId", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    const companionId = typeof req.body?.companionId === "string" ? req.body.companionId.trim().toLowerCase() : "";
    if (!childId || !companionId || typeof req.body?.open !== "boolean") return res.status(400).json({ ok: false, error: "call_request_invalid" });
    try {
      const ok = recordCallForChild(childId, companionId, req.body.open);
      return res.status(ok ? 200 : 409).json({ ok });
    } catch (error: unknown) {
      console.warn(` 🎮 [companion] [call] [failed] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
      return res.status(404).json({ ok: false, error: "unknown_child" });
    }
  });

  app.post("/api/companions/:companionId/speak", async (req: Request, res: Response) => {
    const companionId =
      typeof req.params.companionId === "string"
        ? req.params.companionId.trim()
        : "";
    const banterText = shouldUseShowroomBanterSpeech({
      source: req.body?.source,
      text: req.body?.text,
    })
      ? normalizeShowroomBanterSpeechText(req.body?.text)
      : "";
    if (!companionId) {
      return res.status(400).json({ ok: false, error: "companionId_required" });
    }
    // Audit 2026-11-22: this route voices only words she wrote (sent as text); there is no scripted intro or plead.
    if (!banterText) {
      console.log(` 🎮 [showroom-speak] [rejected] companion=${companionId} reason=text_required`);
      return res.status(400).json({ ok: false, error: "text_required" });
    }

    let companion: {
      id: string;
      name: string;
      voiceId: string;
      voiceModelId?: string;
    };
    try {
      companion = CompanionRegistry.getById(companionId);
    } catch {
      const introOnly = tryLoadIntroOnlyShowroomCompanion(companionId);
      if (!introOnly) {
        return res.status(404).json({ ok: false, error: "unknown_companion" });
      }
      companion = introOnly;
    }

    const voiceOptions = readShowroomVoiceOptions(
      companion.id,
      companion.name,
      companion.voiceId,
    );
    let voiceId: string;
    try {
      voiceId = resolveAllowedShowroomVoiceId(req.body?.voiceId, voiceOptions, companion.voiceId);
    } catch (err) {
      const error = err instanceof Error ? err.message : "voice_unavailable";
      const status = error === "voice_not_allowed" ? 400 : 400;
      return res.status(status).json({ ok: false, error });
    }
    if (!voiceId) {
      return res.status(400).json({ ok: false, error: "voice_unavailable" });
    }
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ ok: false, error: "elevenlabs_api_key_missing" });
    }

    try {
      const text = banterText;
      console.log(` 🎮 [showroom-speak] [tts] companion=${companion.id} source=${String(req.body?.source)}`);
      const client = new ElevenLabsClient({ apiKey });
      const locators = getPronunciationLocators();
      // Her name the way her profile spells it for the voice (Ila 11/22: "they're saying my name wrong").
      noteVoiceUsage({ kind: "tts", provider: "elevenlabs", characters: pronounceForTts(text).length });
      const audio = await client.textToSpeech.convert(voiceId, {
        text: pronounceForTts(text),
        modelId: companion.voiceModelId ?? DEFAULT_ELEVENLABS_MODEL,
        ...(locators && { pronunciationDictionaryLocators: locators }),
      });
      const buffer = await audioLikeToBuffer(audio);
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Cache-Control", "no-store");
      res.send(buffer);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ ok: false, error: message });
    }
  });

  app.post("/api/companions/video-call-traces/:traceId/events", (req: Request, res: Response) => {
    const traceId =
      typeof req.params.traceId === "string" ? req.params.traceId.trim() : "";
    const eventName =
      typeof req.body?.eventName === "string" ? req.body.eventName.trim() : "";
    if (!traceId) {
      return res.status(400).json({ ok: false, error: "traceId_required" });
    }
    if (!COMPANION_VIDEO_CALL_TRACE_EVENTS.has(eventName as CompanionVideoCallTraceEventName)) {
      return res.status(400).json({ ok: false, error: "invalid_trace_event" });
    }
    try {
      recordCompanionVideoCallTraceEvent({
        traceId,
        turnId: typeof req.body?.turnId === "string" ? req.body.turnId : undefined,
        eventName: eventName as CompanionVideoCallTraceEventName,
        origin: req.body?.origin === "server" ? "server" : "client",
        childId: typeof req.body?.childId === "string" ? req.body.childId : undefined,
        companionId:
          typeof req.body?.companionId === "string" ? req.body.companionId : undefined,
        callSource:
          typeof req.body?.callSource === "string" ? req.body.callSource : undefined,
        relationshipState:
          typeof req.body?.relationshipState === "string"
            ? req.body.relationshipState
            : undefined,
        timestamp:
          typeof req.body?.timestamp === "number" && Number.isFinite(req.body.timestamp)
            ? req.body.timestamp
            : undefined,
        payload: tracePayloadFromRequestBody(req.body),
      });
      return res.json({
        ok: true,
        traceId,
        traceUrl: `/api/companions/video-call-traces/${encodeURIComponent(traceId)}`,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ ok: false, error: message });
    }
  });

  app.get("/api/companions/video-call-traces/:traceId", (req: Request, res: Response) => {
    const traceId =
      typeof req.params.traceId === "string" ? req.params.traceId.trim() : "";
    if (!traceId) {
      return res.status(400).json({ ok: false, error: "traceId_required" });
    }
    try {
      return res.json(readCompanionVideoCallTracePacket(traceId));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.startsWith("trace_not_found:")) {
        return res.status(404).json({ ok: false, error: "trace_not_found" });
      }
      return res.status(500).json({ ok: false, error: message });
    }
  });

  // The first and last words of a call, written by her from live context; empty text means she stays quiet.
  app.post("/api/companions/:companionId/call-moment", async (req: Request, res: Response) => {
    const moment = resolveCallMoment(req.body?.moment);
    if (!moment) return res.status(400).json({ ok: false, error: "unknown_moment" });
    let companion: { id: string; name: string; personalityMarkdown?: string };
    try {
      companion = CompanionRegistry.getById(String(req.params.companionId ?? "").trim());
    } catch {
      const introOnly = tryLoadIntroOnlyShowroomCompanion(String(req.params.companionId ?? "").trim());
      if (!introOnly) return res.status(404).json({ ok: false, error: "unknown_companion" });
      companion = introOnly;
    }
    const childId = typeof req.body?.childId === "string" && req.body.childId.trim() ? req.body.childId.trim().toLowerCase() : "showroom";
    const callSource = typeof req.body?.callSource === "string" ? req.body.callSource : undefined;
    const startedAt = Date.now();
    try {
      const talkMode = isShowroomMoment(moment) ? "showroom" : "video_call";
      const system = buildShowroomTalkSystemPrompt({
        companionId: companion.id,
        companionName: companion.name,
        showroomTheme: typeof req.body?.showroomTheme === "string" ? req.body.showroomTheme : "crystal",
        personality: companionTalkPersonality(companion),
        mode: talkMode,
        callSource: callSource as CompanionCallSource | undefined,
        relationshipState: req.body?.relationshipState as CompanionRelationshipState | undefined,
        // "Say hi" and "why pick me" ask who she is, so there her own life comes along; at the start of a call it does not.
        companionMemory: [buildCompanionCallContext({ childId, companionId: companion.id, mode: talkMode, callSource }), isShowroomMoment(moment) && companionLifeMarkdown(companion.id)].filter(Boolean).join("\n\n"),
      });
      const message = await new Anthropic().messages.create({
        model: COMPANION_TALK_SONNET_MODEL,
        max_tokens: CALL_REPLY_MAX_TOKENS,
        ...callEffort(COMPANION_TALK_SONNET_MODEL),
        system: cacheableShowroomSystem(system),
        messages: [{ role: "user", content: buildCallMomentTurn({ moment, recentLines: resolveRecentCallLines(req.body?.recentLines) }) }],
      });
      const text = extractAnthropicText(message);
      console.log(` 🎮 [companion-call-moment] [written] companion=${companion.id} child=${childId} moment=${moment} chars=${text.length} ms=${Date.now() - startedAt}`);
      return res.json({ ok: true, moment, text });
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(` 🔴 [companion-call-moment] [failed] companion=${companion.id} moment=${moment} reason=${reason}`);
      return res.status(502).json({ ok: false, error: "call_moment_failed" });
    }
  });

  app.post("/api/companions/:companionId/talk", async (req: Request, res: Response) => {
    const companionId =
      typeof req.params.companionId === "string"
        ? req.params.companionId.trim()
        : "";
    if (!companionId) {
      return res.status(400).json({ ok: false, error: "companionId_required" });
    }

    let companion: {
      id: string;
      name: string;
      voiceId: string;
      voiceModelId?: string;
      personalityMarkdown?: string;
    };
    try {
      companion = CompanionRegistry.getById(companionId);
    } catch {
      const introOnly = tryLoadIntroOnlyShowroomCompanion(companionId);
      if (!introOnly) {
        return res.status(404).json({ ok: false, error: "unknown_companion" });
      }
      companion = introOnly;
    }

    const voiceOptions = readShowroomVoiceOptions(
      companion.id,
      companion.name,
      companion.voiceId,
    );
    const resolved = resolveShowroomTalkRequest(req.body, {
      routeCompanionId: companion.id,
      voiceOptions,
      fallbackVoiceId: companion.voiceId,
    });
    if (!resolved.ok) {
      return res.status(resolved.status).json({ ok: false, error: resolved.error });
    }

    const apiKey = process.env.ELEVENLABS_API_KEY;

    try {
      const talk = resolved.request;
      const talkTraceStartedAt = Date.now();
      const latencySpans: {
        claudeMs?: number;
        toolFollowupMs?: number;
        speechRetryMs?: number;
        ttsMs?: number;
        requestToResponseMs?: number;
      } = {};
      safeRecordCompanionVideoCallTrace({
        callTraceId: talk.callTraceId,
        turnId: talk.turnId,
        eventName: "talk_request_start",
        childId: talk.childId,
        companionId: talk.companionId,
        callSource: talk.callSource,
        relationshipState: talk.relationshipState,
        timestamp: talkTraceStartedAt,
        payload: {
          questionText: talk.question,
          showroomTheme: talk.showroomTheme,
          mode: talk.mode ?? "showroom",
          activeActivity: talk.activeActivity,
          activityReaction: talk.activityReaction,
          conversationIntent: talk.conversationIntent,
          shoppingEvent: talk.shoppingEvent,
          closetFacts: talk.closetFacts,
          callGame: talk.callGame,
          visualSnapshot: talk.visualSnapshot,
          visionRequested: Boolean(talk.visualSnapshot),
        },
      });
      if (talk.activityReaction) {
        safeRecordCompanionVideoCallTrace({
          callTraceId: talk.callTraceId,
          turnId: talk.turnId,
          eventName: "activity_reaction_request_start",
          childId: talk.childId,
          companionId: talk.companionId,
          callSource: talk.callSource,
          relationshipState: talk.relationshipState,
          timestamp: talkTraceStartedAt,
          payload: {
            activityReaction: talk.activityReaction,
            activeActivity: talk.activeActivity,
          },
        });
      }
      const primaryPersonality = companionTalkPersonality(companion);
      const companionMemory = buildCompanionCallContext(talk);
      const system = buildShowroomTalkSystemPrompt({
        companionId: companion.id,
        companionName: companion.name,
        showroomTheme: talk.showroomTheme,
        personality: primaryPersonality,
        mode: talk.mode,
        hasFreshVisualSnapshot: Boolean(talk.visualSnapshot),
        visualSnapshotReason: talk.visualSnapshot?.reason,
        companionLook: talk.companionLook,
        lookChosenAt: talk.companionLook ? lookChosenAt(talk.childId, talk.companionId) : undefined,
        lastVisualSummary: talk.lastVisualSummary,
        callSource: talk.callSource,
        relationshipState: talk.relationshipState,
        rewardContext: talk.rewardContext,
        activeActivity: talk.activeActivity,
        activityReaction: talk.activityReaction,
        conversationIntent: talk.conversationIntent,
        shoppingEvent: talk.shoppingEvent,
        closetFacts: talk.closetFacts,
        callGame: talk.callGame,
        callClock: talk.callClockEvent ? showroomCallClockFacts(talk.childId, talk.callClockEvent) : undefined,
        companionMemory,
      });
      const messages = buildShowroomClaudeMessages({
        question: talk.question,
        mode: talk.mode,
        visualSnapshot: talk.visualSnapshot,
      });
      const client = new Anthropic();
      // The final call list, counted by companionToolBudget.test.ts (owner: at most 5).
      const ownedRewardIds = ownedRewardsOnCall(talk);
      const showroomTools = showroomCallTools({ mode: talk.mode, visualSnapshot: talk.visualSnapshot, ownedRewardIds });
      const followupGuard = { count: 0 };
      // The system prompt is static across a call (persona + room + memory);
      // caching it cuts Claude's time-to-first-token on every later turn.
      const cachedSystem: Anthropic.TextBlockParam[] = [
        { type: "text", text: `${system}\n${companionAbilitiesLine(showroomTools.map(tool => tool.name))}`, cache_control: { type: "ephemeral" } },
      ];
      // Game beats (activity reactions, move packets) ride the fast model;
      // social turns keep Sonnet for persona and memory nuance.
      const talkModel = talk.activityReaction
        ? process.env.SUNNY_COMPANION_GAME_MODEL || GAME_GRADE_HAIKU_MODEL
        : COMPANION_TALK_SONNET_MODEL;
      // Game beats need one short line + one gesture call; a tight cap bounds
      // tail latency on fast-model turns.
      const talkMaxTokens = talk.activityReaction ? 120 : CALL_REPLY_MAX_TOKENS;
      const claudeStartedAt = Date.now();
      const msg = await client.messages.create({
        model: talkModel,
        max_tokens: talkMaxTokens,
        ...callEffort(talkModel),
        system: cachedSystem,
        messages: messages as Anthropic.MessageParam[],
        tools: showroomTools,
      });
      latencySpans.claudeMs = Date.now() - claudeStartedAt;
      const companionActToolUseBlocks = msg.content
        .filter(
          (block): block is Anthropic.ToolUseBlock =>
            block.type === "tool_use" && block.name === "companionAct",
        )
        .slice(0, 4);
      const activityToolUseBlocks = msg.content
        .filter(
          (block): block is Anthropic.ToolUseBlock =>
            block.type === "tool_use" && block.name === "openCompanionActivity",
        )
        .slice(0, 2);
      const commandByToolUseId = new Map<string, ReturnType<typeof createShowroomCompanionActCommand>>();
      for (const block of companionActToolUseBlocks) {
        const command = createShowroomCompanionActCommand({
          childId: talk.childId,
          rawInput: block.input,
        });
        commandByToolUseId.set(block.id, command);
        if (!command) {
          console.warn(
            ` 🎮 [showroom-talk] companion_tool_rejected tool=companionAct companion=${talk.companionId}`,
          );
          safeRecordCompanionVideoCallTrace({
            callTraceId: talk.callTraceId,
            turnId: talk.turnId,
            eventName: "companion_tool_rejected",
            childId: talk.childId,
            companionId: talk.companionId,
            callSource: talk.callSource,
            relationshipState: talk.relationshipState,
            payload: { toolName: block.name, reason: "invalid_payload" },
          });
        }
      }
      const activityByToolUseId = new Map<
        string,
        ReturnType<typeof createShowroomCompanionActivityRequest>
      >();
      for (const block of activityToolUseBlocks) {
        const activity = createShowroomCompanionActivityRequest({
          childId: talk.childId,
          ownedRewardIds,
          companionId: talk.companionId,
          rawInput: block.input,
        });
        activityByToolUseId.set(block.id, activity);
        if (!activity) {
          console.warn(
            ` 🎮 [showroom-talk] companion_tool_rejected tool=openCompanionActivity companion=${talk.companionId}`,
          );
          safeRecordCompanionVideoCallTrace({
            callTraceId: talk.callTraceId,
            turnId: talk.turnId,
            eventName: "companion_tool_rejected",
            childId: talk.childId,
            companionId: talk.companionId,
            callSource: talk.callSource,
            relationshipState: talk.relationshipState,
            payload: { toolName: block.name, reason: "invalid_payload" },
          });
        }
      }
      const companionCommands = [...commandByToolUseId.values()].filter(
        (command): command is NonNullable<typeof command> => Boolean(command),
      );
      const activityRequests = [...activityByToolUseId.values()].filter(
        (request): request is NonNullable<typeof request> => Boolean(request),
      );
      const requireGeneratedSpeech =
        talk.shoppingEvent?.type === "try_on_started";
      const relationshipToolResults = applyCompanionCoreToolUses({
        childId: talk.childId,
        companionId: talk.companionId,
        mode: talk.mode,
        content: msg.content,
      });
      let text = extractAnthropicText(msg);
      const lookUps = lookUpUseCount(msg.content);
      // She already spoke and looked something up: the follow-up continues her words (Part 4b).
      const continuing = lookUps > 0 && text.trim().length > 0;
      const shouldRunToolFollowup = shouldRunShowroomToolFollowup({
        isActivityReaction: Boolean(talk.activityReaction),
        rawText: text,
        companionActToolUseCount: companionActToolUseBlocks.length,
        activityToolUseCount: activityToolUseBlocks.length,
        relationshipToolUseCount: relationshipToolResults.length,
        lookUpToolUseCount: lookUps,
        mutedHerself: companionCommands.some((command) => command.type === "mute"),
        activityReactionEventType: talk.activityReaction?.eventType,
      });
      if (shouldRunToolFollowup) {
        claimCallFollowup(followupGuard);
        const companionToolResults: Anthropic.ToolResultBlockParam[] =
          companionActToolUseBlocks.map((block) => {
            const command = commandByToolUseId.get(block.id);
            return {
              type: "tool_result",
              tool_use_id: block.id,
              is_error: !command,
              content: JSON.stringify({
                type: "showroom_companion_act_result",
                accepted: Boolean(command),
                commandType: command?.type ?? null,
                instruction:
                  requireGeneratedSpeech
                    ? "Try-on reactions require one short in-character spoken line, from your own taste and the closet facts. Do not include stage directions."
                    : talk.activityReaction
                    ? `Activity reactions need audible companionship. Answer with one short in-character line the companion should say aloud about this ${getCompanionActivityDescriptor(talk.activityReaction.activityId).displayName} moment. Do not include stage directions.`
                    : "If spoken words add value, answer with the exact short words the companion should say aloud. If the visual action is enough, return an empty string. Do not include stage directions.",
              }),
            };
          });
        const activityToolResults: Anthropic.ToolResultBlockParam[] =
          activityToolUseBlocks.map((block) => {
            const activity = activityByToolUseId.get(block.id);
            return {
              type: "tool_result",
              tool_use_id: block.id,
              is_error: !activity,
              content: JSON.stringify({
                type: "showroom_companion_activity_result",
                accepted: Boolean(activity),
                activityId: activity?.activityId ?? null,
                surface: activity?.surface ?? null,
                instruction:
                  "If accepted, say one short playful sentence inviting the child into the game. Do not explain UI implementation.",
              }),
            };
          });
        const toolResults = [...companionToolResults, ...activityToolResults, ...relationshipToolResults, ...selfLookToolResults(msg.content),
          ...(continuing ? [CALL_CONTINUATION_NOTE] : [])];
        const toolFollowupStartedAt = Date.now();
        const afterTool = await client.messages.create({
          model: talkModel,
          max_tokens: CALL_REPLY_MAX_TOKENS,
          ...callEffort(talkModel),
          system: cachedSystem,
          messages: [
            ...(messages as Anthropic.MessageParam[]),
            {
              role: "assistant",
              content: msg.content as Anthropic.ContentBlockParam[],
            },
            {
              role: "user",
              content: toolResults,
            },
          ],
          tools: showroomTools,
          tool_choice: { type: "none" },
        });
        latencySpans.toolFollowupMs = Date.now() - toolFollowupStartedAt;
        const followupText = extractAnthropicText(afterTool);
        text = continuing ? continueSpokenText(text, followupText) : followupText || text;
        console.log(` 🎮 [showroom-talk] [tool-followup] [done] child=${talk.childId} lookUps=${lookUps} continuing=${continuing} words=${followupText ? "yes" : "no"}`);
      } else {
        latencySpans.toolFollowupMs = 0;
      }
      const spokenText = resolveShowroomSpokenText({
        rawText: text,
        companionCommandCount: companionCommands.length + activityRequests.length,
        requireGeneratedSpeech,
        closetFactsPresent: Boolean(talk.closetFacts),
      });
      if (requireGeneratedSpeech && !spokenText) {
        console.error(
          ` 🎮 [showroom-talk] generated_try_on_reaction_missing child=${talk.childId} companion=${talk.companionId} item=${talk.shoppingEvent?.itemId ?? "unknown"}`,
        );
        return res.status(502).json({ error: "generated_try_on_reaction_missing" });
      }
      let audioBase64: string | undefined;
      let audioContentType: string | undefined;
      // Video-call turns use the low-latency flash model; it does not support
      // pronunciation dictionaries, which companion banter does not need.
      const isVideoCallTts = talk.mode === "video_call";
      const ttsModelId = isVideoCallTts
        ? process.env.SUNNY_VIDEO_CALL_TTS_MODEL || VIDEO_CALL_FLASH_TTS_MODEL
        : (companion.voiceModelId ?? DEFAULT_ELEVENLABS_MODEL);
      if (shouldSynthesizeShowroomSpeech(spokenText, apiKey)) {
        const elevenlabs = new ElevenLabsClient({ apiKey });
        const locators = getPronunciationLocators();
        const ttsStartedAt = Date.now();
        noteVoiceUsage({ kind: "tts", provider: "elevenlabs", characters: pronounceForTts(spokenText).length });
        const audio = await elevenlabs.textToSpeech.convert(talk.voiceId, {
          text: pronounceForTts(spokenText),
          modelId: ttsModelId,
          ...(!isVideoCallTts && locators && { pronunciationDictionaryLocators: locators }),
        });
        const buffer = await audioLikeToBuffer(audio);
        latencySpans.ttsMs = Date.now() - ttsStartedAt;
        audioBase64 = buffer.toString("base64");
        audioContentType = "audio/mpeg";
      } else {
        latencySpans.ttsMs = 0;
        if (spokenText && !apiKey) {
          console.warn(
            " 🎮 [showroom-talk] tts_skipped reason=elevenlabs_api_key_missing text_response=available",
          );
        }
      }
      latencySpans.requestToResponseMs = Date.now() - talkTraceStartedAt;
      const event = createShowroomTalkCompletedEvent({
        childId: talk.childId,
        companionId: talk.companionId,
        showroomTheme: talk.showroomTheme,
        question: talk.question,
        responseText: spokenText,
        mode: talk.mode,
        callSource: talk.callSource,
        relationshipState: talk.relationshipState,
        rewardContext: talk.rewardContext,
        visionUsed: Boolean(talk.visualSnapshot),
        visualSnapshot: talk.visualSnapshot,
      });
      try {
        recordCompanionInteractionEvent({
          childId: talk.childId,
          companionId: talk.companionId,
          surface: talk.mode === "video_call" ? "call" : "showroom",
          callSource: talk.callSource,
          relationshipState: talk.relationshipState,
          eventType: talk.activityReaction
            ? "companion_activity_completed"
            : "companion_talk_completed",
          questionText: talk.question,
          companionText: spokenText,
          commandCount: companionCommands.length,
          visionUsed: Boolean(talk.visualSnapshot),
          visualSnapshot: talk.visualSnapshot,
          rewardContext: talk.rewardContext,
          ...(talk.activityReaction && {
            activityContext: {
              activityId: talk.activityReaction.activityId,
              eventType: talk.activityReaction.eventType,
              ...(talk.activityReaction.result && {
                result: talk.activityReaction.result,
              }),
              machinePrompt: talk.question,
            },
          }),
        });
        // Deterministic win/loss history: counted here, never by a model.
        if (talk.activityReaction?.result) {
          const recorded = recordCompanionGameResult({
            childId: talk.childId,
            companionId: talk.companionId,
            activityId: talk.activityReaction.activityId,
            result: talk.activityReaction.result,
          });
          console.log(
            ` 🎮 [companion-memory] [game_result] [${recorded.recorded ? "ok" : recorded.reason}] child=${talk.childId} companion=${talk.companionId} activity=${talk.activityReaction.activityId} result=${talk.activityReaction.result}`,
          );
        }
        void maybeCompactCompanionInteractionMemory({
          childId: talk.childId,
          companionId: talk.companionId,
        }).catch((err: unknown) => {
          console.error(
            " 🔴 [companion-memory] [compact_async] [error]",
            err instanceof Error ? err.message : String(err),
          );
        });
      } catch (err: unknown) {
        console.error(
          " 🔴 [companion-memory] [ledger_append] [error]",
          err instanceof Error ? err.message : String(err),
        );
      }
      const visualSummary =
        talk.mode === "video_call" && talk.visualSnapshot
          ? spokenText.slice(0, 220)
          : undefined;

      // BUGS.md S34: one line per look, so its time and cost (the [claude-usage] lines beside it) can be read.
      const selfLook = selfLookRequested(msg.content);
      if (selfLook) console.log(` 🎮 [self-look] [requested] child=${talk.childId} companion=${talk.companionId}`);
      if (talk.visualSnapshot?.reason === SELF_LOOK_SNAPSHOT_REASON) console.log(` 🎮 [self-look] [answered] child=${talk.childId} companion=${talk.companionId} claudeMs=${latencySpans.claudeMs ?? "n/a"} totalMs=${latencySpans.requestToResponseMs ?? "n/a"}`);
      noteCompanionVoiceOk(talk.childId);
      console.log(
        ` 🎮 [showroom-talk] completed child=${talk.childId} companion=${talk.companionId} room=${talk.showroomTheme} mode=${talk.mode ?? "showroom"} vision=${Boolean(talk.visualSnapshot)} companionCommands=${companionCommands.length} activityRequests=${activityRequests.length}`,
      );
      safeRecordCompanionVideoCallTrace({
        callTraceId: talk.callTraceId,
        turnId: talk.turnId,
        eventName: "talk_response_received",
        childId: talk.childId,
        companionId: talk.companionId,
        callSource: talk.callSource,
        relationshipState: talk.relationshipState,
        timestamp: Date.now(),
        payload: {
          responseText: spokenText,
          commandCount: companionCommands.length,
          activityRequestCount: activityRequests.length,
          conversationIntent: talk.conversationIntent,
          visionUsed: Boolean(talk.visualSnapshot),
          requestToResponseMs: latencySpans.requestToResponseMs,
          latencySpans,
          model: talkModel,
          ttsModelId,
          activeActivity: talk.activeActivity,
          activityReaction: talk.activityReaction,
        },
      });
      if (talk.activityReaction) {
        safeRecordCompanionVideoCallTrace({
          callTraceId: talk.callTraceId,
          turnId: talk.turnId,
          eventName: "activity_reaction_response_received",
          childId: talk.childId,
          companionId: talk.companionId,
          callSource: talk.callSource,
          relationshipState: talk.relationshipState,
          timestamp: Date.now(),
          payload: {
            responseText: spokenText,
            commandCount: companionCommands.length,
            activityReaction: talk.activityReaction,
            conversationIntent: talk.conversationIntent,
            activeActivity: talk.activeActivity,
            aiAuthored: true,
            requestToResponseMs: latencySpans.requestToResponseMs,
            latencySpans,
          },
        });
      }
      res.json({
        ok: true,
        text: spokenText,
        ...(audioBase64 && { audioBase64 }),
        ...(audioContentType && { audioContentType }),
        companionCommands,
        activityRequests,
        latencySpans,
        ...(visualSummary && { visualSummary }),
        ...(selfLook && { selfLook: true }),
        event,
        phaseCommands: {
          speaking: createShowroomTalkPhaseCommand({
            childId: talk.childId,
            companionId: companion.id,
            phase: "speaking",
          }),
          idle: createShowroomTalkPhaseCommand({
            childId: talk.childId,
            companionId: companion.id,
            phase: "idle",
          }),
        },
      });
    } catch (err: unknown) {
      const failure = resolveShowroomTalkRouteFailure(err);
      noteCompanionVoiceFailed(String(req.body?.childId ?? ""), err);
      console.error(
        ` 🔴 [showroom-talk] [degraded] code=${failure.body.code} status=${failure.status}`,
      );
      res.status(failure.status).json(failure.body);
    }
  });

  /**
   * Small read-only view of what a companion remembers, so the picker can show
   * "you've played 4 games together" instead of treating every visit as a
   * first meeting. Deliberately exposes only the deterministic record.
   */
  app.get("/api/companions/:companionId/recognition", (req: Request, res: Response) => {
    const companionId =
      typeof req.params.companionId === "string" ? req.params.companionId.trim() : "";
    const childId =
      typeof req.query.childId === "string" && req.query.childId.trim()
        ? req.query.childId.trim().toLowerCase()
        : "showroom";
    if (!companionId) {
      return res.status(400).json({ ok: false, error: "companionId_required" });
    }
    try {
      const memory = readCompanionCareMemoryForPrompt(childId, companionId);
      const gameRecord = memory?.gameRecord ?? {};
      const totals = Object.values(gameRecord).reduce(
        (acc, entry) => ({
          played: acc.played + (entry?.played ?? 0),
          childWins: acc.childWins + (entry?.childWins ?? 0),
          companionWins: acc.companionWins + (entry?.companionWins ?? 0),
        }),
        { played: 0, childWins: 0, companionWins: 0 },
      );
      res.json({
        ok: true,
        companionId,
        firstMetAt: memory?.firstMetAt ?? null,
        totals,
        gameRecord,
      });
    } catch (err: unknown) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post(
    "/api/companions/:companionId/talk/stream",
    async (req: Request, res: Response) => {
      const companionId =
        typeof req.params.companionId === "string"
          ? req.params.companionId.trim()
          : "";
      if (!companionId) {
        return res.status(400).json({ ok: false, error: "companionId_required" });
      }
      let companion: {
        id: string;
        name: string;
        voiceId: string;
        voiceModelId?: string;
        personalityMarkdown?: string;
      };
      try {
        companion = CompanionRegistry.getById(companionId);
      } catch {
        const introOnly = tryLoadIntroOnlyShowroomCompanion(companionId);
        if (!introOnly) {
          return res.status(404).json({ ok: false, error: "unknown_companion" });
        }
        companion = introOnly;
      }
      const voiceOptions = readShowroomVoiceOptions(
        companion.id,
        companion.name,
        companion.voiceId,
      );
      const resolved = resolveShowroomTalkRequest(req.body, {
        routeCompanionId: companion.id,
        voiceOptions,
        fallbackVoiceId: companion.voiceId,
      });
      if (!resolved.ok) {
        return res.status(resolved.status).json({ ok: false, error: resolved.error });
      }
      const apiKey = process.env.ELEVENLABS_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ ok: false, error: "elevenlabs_api_key_missing" });
      }

      const talk = resolved.request;
      const ttsEnabled = process.env.TTS_ENABLED !== "false";
      const talkTraceStartedAt = Date.now();
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.flushHeaders?.();

      let aborted = false;
      const sse = (event: string, data: unknown) => {
        if (aborted) return;
        writeCompanionTalkSseEvent(res, event, data);
      };

      const latencySpans: {
        contextMs?: number;
        claudeMs?: number;
        toolFollowupMs?: number;
        ttsMs?: number;
        firstTokenMs?: number;
        firstAudioMs?: number;
        requestToResponseMs?: number;
      } = {};

      safeRecordCompanionVideoCallTrace({
        callTraceId: talk.callTraceId,
        turnId: talk.turnId,
        eventName: "talk_request_start",
        childId: talk.childId,
        companionId: talk.companionId,
        callSource: talk.callSource,
        relationshipState: talk.relationshipState,
        timestamp: talkTraceStartedAt,
        payload: {
          questionText: talk.question,
          showroomTheme: talk.showroomTheme,
          mode: talk.mode ?? "showroom",
          transport: "sse_stream",
          conversationIntent: talk.conversationIntent,
          visionRequested: Boolean(talk.visualSnapshot),
        },
      });

      let firstAudioAt: number | undefined;
      const speaker = ttsEnabled
        ? createElevenLabsPcmSpeaker({
            voiceId: talk.voiceId,
            apiKey,
            onAudioChunk: (base64Pcm) => {
              if (aborted) return;
              if (firstAudioAt === undefined) {
                firstAudioAt = Date.now();
                latencySpans.firstAudioMs = firstAudioAt - talkTraceStartedAt;
                safeRecordCompanionVideoCallTrace({
                  callTraceId: talk.callTraceId,
                  turnId: talk.turnId,
                  eventName: "talk_stream_first_audio",
                  childId: talk.childId,
                  companionId: talk.companionId,
                  callSource: talk.callSource,
                  relationshipState: talk.relationshipState,
                  timestamp: firstAudioAt,
                  payload: { firstAudioMs: latencySpans.firstAudioMs },
                });
              }
              sse("audio", { chunk: base64Pcm });
            },
          })
        : null;

      res.on("close", () => {
        if (res.writableEnded) return;
        aborted = true;
        speaker?.stop();
      });

      // Open the voice socket first, while her facts are read and Claude thinks.
      const speakerReady = speaker
        ? speaker.connect().catch((err: unknown) => {
            console.warn(" 🔴 [companion-talk-stream] tts_prewarm_failed", err);
          })
        : Promise.resolve();

      try {
        const primaryPersonality = companionTalkPersonality(companion);
        const companionMemory = buildCompanionCallContext(talk);
        const system = buildShowroomTalkSystemPrompt({
          companionId: companion.id,
          companionName: companion.name,
          showroomTheme: talk.showroomTheme,
          personality: primaryPersonality,
          mode: talk.mode,
          hasFreshVisualSnapshot: Boolean(talk.visualSnapshot),
          visualSnapshotReason: talk.visualSnapshot?.reason,
          companionLook: talk.companionLook,
          lookChosenAt: talk.companionLook ? lookChosenAt(talk.childId, talk.companionId) : undefined,
          lastVisualSummary: talk.lastVisualSummary,
          callSource: talk.callSource,
          relationshipState: talk.relationshipState,
          rewardContext: talk.rewardContext,
          activeActivity: talk.activeActivity,
          activityReaction: talk.activityReaction,
          conversationIntent: talk.conversationIntent,
          callClock: talk.callClockEvent ? showroomCallClockFacts(talk.childId, talk.callClockEvent) : undefined,
          companionMemory,
          // The streaming call used to drop these, so the store never reached her in calls (2026-12-06).
          shoppingEvent: talk.shoppingEvent,
          closetFacts: talk.closetFacts,
          callGame: talk.callGame,
        });
        if (talk.callGame) console.log(` 🎮 [call-game] [facts] [told] companion=${talk.companionId} game=${talk.callGame.name} facts=${talk.callGame.facts.length} ${JSON.stringify(talk.callGame.facts.slice(0, 3))}`);
        if (talk.closetFacts) {
          const facts = talk.closetFacts;
          console.log(
            ` 🎮 [closet-talk] [turn] [told] companion=${talk.companionId} screen=${facts.screen} coins=${facts.coins} wearing=${JSON.stringify(facts.wearing)} trying=${JSON.stringify(facts.tryingOn)} wish=${JSON.stringify(facts.wish?.name ?? null)} taste=${JSON.stringify(facts.taste ?? null)} items=${facts.items.length} locked=${facts.items.filter((entry) => entry.locked).length} event=${JSON.stringify(facts.event ?? null)} heard=${JSON.stringify(talk.question)}`,
          );
        }
        const messages = buildShowroomClaudeMessages({
          question: talk.question,
          mode: talk.mode,
          visualSnapshot: talk.visualSnapshot,
        });
        const client = new Anthropic();
        const ownedRewardIds = ownedRewardsOnCall(talk);
        const showroomTools = showroomCallTools({ mode: talk.mode, visualSnapshot: talk.visualSnapshot, ownedRewardIds });
        const followupGuard = { count: 0 };
        // The stable part is cached (tools + persona/rules); this turn's facts follow uncached.
        const cachedSystem = cacheableShowroomSystem(`${system}\n${companionAbilitiesLine(showroomTools.map(tool => tool.name))}`);
        const talkModel = talk.activityReaction
          ? process.env.SUNNY_COMPANION_GAME_MODEL || GAME_GRADE_HAIKU_MODEL
          : COMPANION_TALK_SONNET_MODEL;
        const talkMaxTokens = talk.activityReaction ? 120 : CALL_REPLY_MAX_TOKENS;

        sse("meta", {
          ok: true,
          model: talkModel,
          pcmSampleRate: COMPANION_TALK_STREAM_PCM_SAMPLE_RATE,
          ttsEnabled,
        });

        const claudeStartedAt = Date.now();
        latencySpans.contextMs = claudeStartedAt - talkTraceStartedAt;
        let firstTokenAt: number | undefined;
        let streamedText = "";
        const messageStream = client.messages.stream({
          model: talkModel,
          max_tokens: talkMaxTokens,
          ...callEffort(talkModel),
          system: cachedSystem,
          messages: messages as Anthropic.MessageParam[],
          tools: showroomTools,
        });
        messageStream.on("text", (delta: string) => {
          if (aborted || !delta) return;
          if (firstTokenAt === undefined) {
            firstTokenAt = Date.now();
            latencySpans.firstTokenMs = firstTokenAt - talkTraceStartedAt;
            safeRecordCompanionVideoCallTrace({
              callTraceId: talk.callTraceId,
              turnId: talk.turnId,
              eventName: "talk_stream_first_token",
              childId: talk.childId,
              companionId: talk.companionId,
              callSource: talk.callSource,
              relationshipState: talk.relationshipState,
              timestamp: firstTokenAt,
              payload: { firstTokenMs: latencySpans.firstTokenMs },
            });
          }
          streamedText += delta;
          sse("text_delta", { delta });
          speaker?.sendText(delta);
        });

        const msg = await messageStream.finalMessage();
        latencySpans.claudeMs = Date.now() - claudeStartedAt;
        const usage = msg.usage;
        console.log(` 🎮 [companion-talk-stream] [prompt-cache] [${(usage?.cache_read_input_tokens ?? 0) > 0 ? "hit" : "miss"}] model=${talkModel} read=${usage?.cache_read_input_tokens ?? 0} created=${usage?.cache_creation_input_tokens ?? 0} input=${usage?.input_tokens ?? 0} contextMs=${latencySpans.contextMs} firstTokenMs=${latencySpans.firstTokenMs ?? "none"}`);
        await speakerReady;

        const companionActToolUseBlocks = msg.content
          .filter(
            (block): block is Anthropic.ToolUseBlock =>
              block.type === "tool_use" && block.name === "companionAct",
          )
          .slice(0, 4);
        const activityToolUseBlocks = msg.content
          .filter(
            (block): block is Anthropic.ToolUseBlock =>
              block.type === "tool_use" && block.name === "openCompanionActivity",
          )
          .slice(0, 2);
        const companionCommands = companionActToolUseBlocks
          .map((block) =>
            createShowroomCompanionActCommand({
              childId: talk.childId,
              rawInput: block.input,
            }),
          )
          .filter((command): command is NonNullable<typeof command> => Boolean(command));
        const activityRequests = activityToolUseBlocks
          .map((block) =>
            createShowroomCompanionActivityRequest({
              childId: talk.childId,
              ownedRewardIds,
              companionId: talk.companionId,
              rawInput: block.input,
            }),
          )
          .filter((request): request is NonNullable<typeof request> => Boolean(request));

        const relationshipToolResults = applyCompanionCoreToolUses({
          childId: talk.childId,
          companionId: talk.companionId,
          mode: talk.mode,
          content: msg.content,
        });
        let text = extractAnthropicText(msg) || streamedText.trim();
        const lookUps = lookUpUseCount(msg.content);
        // She already spoke and looked something up: the follow-up continues her words (Part 4b).
        const continuing = lookUps > 0 && text.trim().length > 0;
        const shouldRunToolFollowup = shouldRunShowroomToolFollowup({
          isActivityReaction: Boolean(talk.activityReaction),
          rawText: text,
          companionActToolUseCount: companionActToolUseBlocks.length,
          activityToolUseCount: activityToolUseBlocks.length,
          relationshipToolUseCount: relationshipToolResults.length,
          lookUpToolUseCount: lookUps,
          mutedHerself: companionCommands.some((command) => command.type === "mute"),
          activityReactionEventType: talk.activityReaction?.eventType,
        });
        if (shouldRunToolFollowup && !aborted) {
          claimCallFollowup(followupGuard);
          const toolResults: Anthropic.ToolResultBlockParam[] = [
            ...[...companionActToolUseBlocks, ...activityToolUseBlocks].map((block) => ({
              type: "tool_result" as const,
              tool_use_id: block.id,
              content: JSON.stringify({
                type: "showroom_companion_tool_result",
                accepted: true,
                instruction:
                  "Answer with the exact short words the companion should say aloud. Do not include stage directions.",
              }),
            })),
            ...relationshipToolResults,
            ...selfLookToolResults(msg.content),
          ];
          const followupContent = continuing ? [...toolResults, CALL_CONTINUATION_NOTE] : toolResults;
          const toolFollowupStartedAt = Date.now();
          const afterTool = await client.messages.create({
            model: talkModel,
            max_tokens: CALL_REPLY_MAX_TOKENS,
            ...callEffort(talkModel),
            system: cachedSystem,
            messages: [
              ...(messages as Anthropic.MessageParam[]),
              { role: "assistant", content: msg.content as Anthropic.ContentBlockParam[] },
              { role: "user", content: followupContent },
            ],
            tools: showroomTools,
            tool_choice: { type: "none" },
          });
          latencySpans.toolFollowupMs = Date.now() - toolFollowupStartedAt;
          const followupText = extractAnthropicText(afterTool);
          console.log(` 🎮 [companion-talk-stream] [tool-followup] [done] child=${talk.childId} lookUps=${lookUps} continuing=${continuing} words=${followupText ? "yes" : "no"}`);
          if (followupText) {
            // A continuation is spoken after what she already heard, with a space between.
            const delta = continuing ? ` ${followupText.trim()}` : followupText;
            text = continuing ? continueSpokenText(text, followupText) : followupText;
            sse("text_delta", { delta });
            speaker?.sendText(delta);
          }
        } else {
          latencySpans.toolFollowupMs = 0;
        }

        const spokenText = resolveShowroomSpokenText({
          rawText: text,
          companionCommandCount: companionCommands.length + activityRequests.length,
        });
        const ttsFinishStartedAt = Date.now();
        if (spokenText && speaker) {
          await speaker.finish();
        } else {
          speaker?.stop();
        }
        latencySpans.ttsMs = Date.now() - ttsFinishStartedAt;
        sse("audio_done", { hadAudio: firstAudioAt !== undefined });

        latencySpans.requestToResponseMs = Date.now() - talkTraceStartedAt;
        try {
          recordCompanionInteractionEvent({
            childId: talk.childId,
            companionId: talk.companionId,
            surface: talk.mode === "video_call" ? "call" : "showroom",
            callSource: talk.callSource,
            relationshipState: talk.relationshipState,
            eventType: talk.activityReaction
              ? "companion_activity_completed"
              : "companion_talk_completed",
            questionText: talk.question,
            companionText: spokenText,
            commandCount: companionCommands.length,
            visionUsed: Boolean(talk.visualSnapshot),
            visualSnapshot: talk.visualSnapshot,
            rewardContext: talk.rewardContext,
            ...(talk.activityReaction && {
              activityContext: {
                activityId: talk.activityReaction.activityId,
                eventType: talk.activityReaction.eventType,
                ...(talk.activityReaction.result && {
                  result: talk.activityReaction.result,
                }),
                machinePrompt: talk.question,
              },
            }),
          });
          // Deterministic win/loss history: counted here, never by a model.
          if (talk.activityReaction?.result) {
            const recorded = recordCompanionGameResult({
              childId: talk.childId,
              companionId: talk.companionId,
              activityId: talk.activityReaction.activityId,
              result: talk.activityReaction.result,
            });
            console.log(
              ` 🎮 [companion-memory] [game_result] [${recorded.recorded ? "ok" : recorded.reason}] child=${talk.childId} companion=${talk.companionId} activity=${talk.activityReaction.activityId} result=${talk.activityReaction.result}`,
            );
          }
          void maybeCompactCompanionInteractionMemory({
            childId: talk.childId,
            companionId: talk.companionId,
          }).catch((err: unknown) => {
            console.error(
              " 🔴 [companion-memory] [compact_async] [error]",
              err instanceof Error ? err.message : String(err),
            );
          });
        } catch (err: unknown) {
          console.error(
            " 🔴 [companion-memory] [ledger_append] [error]",
            err instanceof Error ? err.message : String(err),
          );
        }
        const visualSummary =
          talk.mode === "video_call" && talk.visualSnapshot
            ? spokenText.slice(0, 220)
            : undefined;
        safeRecordCompanionVideoCallTrace({
          callTraceId: talk.callTraceId,
          turnId: talk.turnId,
          eventName: "talk_response_received",
          childId: talk.childId,
          companionId: talk.companionId,
          callSource: talk.callSource,
          relationshipState: talk.relationshipState,
          timestamp: Date.now(),
          payload: {
            responseText: spokenText,
            commandCount: companionCommands.length,
            activityRequestCount: activityRequests.length,
            conversationIntent: talk.conversationIntent,
            visionUsed: Boolean(talk.visualSnapshot),
            requestToResponseMs: latencySpans.requestToResponseMs,
            latencySpans,
            model: talkModel,
            transport: "sse_stream",
            activeActivity: talk.activeActivity,
            activityReaction: talk.activityReaction,
          },
        });
        // BUGS.md S34: one line per look, so its time and cost (the [claude-usage] lines beside it) can be read.
        const selfLook = selfLookRequested(msg.content);
        if (selfLook) console.log(` 🎮 [self-look] [requested] child=${talk.childId} companion=${talk.companionId}`);
        if (talk.visualSnapshot?.reason === SELF_LOOK_SNAPSHOT_REASON) console.log(` 🎮 [self-look] [answered] child=${talk.childId} companion=${talk.companionId} claudeMs=${latencySpans.claudeMs ?? "n/a"} totalMs=${latencySpans.requestToResponseMs ?? "n/a"}`);
        // Why the reply ended: "max_tokens" with no words is a child left waiting for nothing (2026-12-23).
        console.log(` 🎮 [companion-talk-stream] [reply] [${spokenText ? "spoken" : "silent"}] child=${talk.childId} stop=${msg.stop_reason ?? "unknown"} tokens=${usage?.output_tokens ?? 0} tools=${msg.content.filter(block => block.type === "tool_use").length} limit=${talkMaxTokens} effort=${callEffort(talkModel).output_config?.effort ?? "none"}`);
        noteCompanionVoiceOk(talk.childId);
        console.log(
          ` 🎮 [companion-talk-stream] completed child=${talk.childId} companion=${talk.companionId} firstToken=${latencySpans.firstTokenMs ?? "n/a"}ms firstAudio=${latencySpans.firstAudioMs ?? "n/a"}ms total=${latencySpans.requestToResponseMs}ms`,
        );
        if (talk.closetFacts) {
          // Read afterwards to judge her agency (did she voice a like, dislike or want of her own?); it never steers her.
          console.log(
            ` 🎮 [closet-talk] [turn] [said] companion=${talk.companionId} named=${JSON.stringify(closetItemsNamed(spokenText, talk.closetFacts))} emotes=${companionCommands.length} firstTokenMs=${latencySpans.firstTokenMs ?? "n/a"} firstAudioMs=${latencySpans.firstAudioMs ?? "n/a"} totalMs=${latencySpans.requestToResponseMs ?? "n/a"} said=${JSON.stringify(spokenText)}`,
          );
        }
        sse("done", {
          ok: true,
          text: spokenText,
          companionCommands,
          activityRequests,
          latencySpans,
          ...(visualSummary && { visualSummary }),
          ...(selfLook && { selfLook: true }),
          phaseCommands: {
            speaking: createShowroomTalkPhaseCommand({
              childId: talk.childId,
              companionId: companion.id,
              phase: "speaking",
            }),
            idle: createShowroomTalkPhaseCommand({
              childId: talk.childId,
              companionId: companion.id,
              phase: "idle",
            }),
          },
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(" 🔴 [companion-talk-stream] failed", message);
        noteCompanionVoiceFailed(String(req.body?.childId ?? ""), err);
        speaker?.stop();
        sse("error", { ok: false, error: message });
      } finally {
        if (!aborted) res.end();
      }
    },
  );

  app.get("/api/child/:name/context", (req: Request, res: Response) => {
    const name = typeof req.params.name === "string" ? req.params.name : "";
    if (!isValidChild(name)) {
      return res.status(404).json({ error: "Unknown child" });
    }
    try {
      const data = loadChildFiles(name);
      res.json(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/child/:name/stats", (req: Request, res: Response) => {
    const name = typeof req.params.name === "string" ? req.params.name : "";
    if (!isValidChild(name)) {
      return res.status(404).json({ error: "Unknown child" });
    }
    try {
      const attempts = loadAttemptHistory(name);
      res.json({ attempts, streak: 0, totalSessions: 0 });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/homework/ingest", async (req: Request, res: Response) => {
    const childId =
      typeof req.body?.childId === "string" ? req.body.childId.trim().toLowerCase() : "";
    if (!childId) {
      return res.status(400).json({ ok: false, error: "childId required" });
    }
    const pendingPath = path.join(
      resolveChildContextDir(childId),
      "homework",
      "pending",
      new Date().toISOString().slice(0, 10),
    );
    const args = ["tsx", "src/scripts/ingestHomework.ts", `--child=${childId}`];
    if (req.body?.opus === true) args.push("--opus");
    const child = spawn("npx", args, {
      cwd: process.cwd(),
      stdio: "inherit",
      env: { ...process.env, SUNNY_NON_INTERACTIVE: "true" },
    });
    child.once("error", (err) => {
      res.status(500).json({ ok: false, error: String(err) });
    });
    child.once("close", (code) => {
      if (code === 0) {
        res.json({ ok: true, pendingPath });
      } else {
        res.status(500).json({ ok: false, error: `ingest exited ${code}` });
      }
    });
  });

  app.get("/api/themes/:childId", (req: Request, res: Response) => {
    const childId =
      typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!childId) {
      return res.status(400).json({ ok: false, error: "childId required" });
    }
    if (!readLearningProfile(childId)) {
      return res.status(404).json({ ok: false, error: "unknown_child" });
    }
    const themes = listSavedThemes(childId);
    res.json({ ok: true, themes });
  });

  app.get("/api/homework/pending/:childId", (req: Request, res: Response) => {
    const childId =
      typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    if (!childId) {
      return res.status(400).json({ nodes: [] });
    }
    const profile = readLearningProfile(childId);
    if (!profile?.pendingHomework) {
      return res.json({ nodes: [] });
    }
    res.json(profile.pendingHomework);
  });

  app.get("/api/homework/game/:childId/:filename", async (req: Request, res: Response) => {
    const childId =
      typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    const filename = typeof req.params.filename === "string" ? req.params.filename.trim() : "";
    if (!childId || !filename || !/^[\w.\- ]+$/.test(filename)) {
      return res.status(404).json({ error: "File not found" });
    }
    const profile = await buildProfile(childId);
    const configuredPaths = [
      profile?.games?.quest?.generatedGamePath,
      profile?.games?.boss?.generatedGamePath,
    ].filter((p): p is string => typeof p === "string" && p.trim().length > 0);
    const contextGamesDir = path.join(resolveChildContextDir(childId), "homework", "games");
    const contextCandidate = path.join(contextGamesDir, filename);
    const resolved = configuredPaths
      .map((p) => path.resolve(p))
      .find((p) => path.basename(p) === filename && fs.existsSync(p))
      ?? (fs.existsSync(contextCandidate) ? path.resolve(contextCandidate) : undefined);
    if (!resolved) {
      return res.status(404).json({ error: "File not found" });
    }
    res.type(path.extname(resolved) || "application/octet-stream");
    return res.sendFile(resolved, { dotfiles: "allow" });
  });

  app.get("/api/homework/game/:childId/:homeworkId/:filename", (req: Request, res: Response) => {
    const childId = typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    const homeworkId = typeof req.params.homeworkId === "string" ? req.params.homeworkId.trim() : "";
    const filename = typeof req.params.filename === "string" ? req.params.filename.trim() : "";
    if (!childId || !/^[\w.-]+$/.test(homeworkId) || !/^[\w.\- ]+$/.test(filename)) {
      return res.status(404).json({ error: "File not found" });
    }
    const gamesRoot = path.resolve(resolveChildContextDir(childId), "homework", "games");
    const cycleRoot = path.resolve(gamesRoot, homeworkId);
    const resolved = path.resolve(cycleRoot, filename);
    if (!cycleRoot.startsWith(`${gamesRoot}${path.sep}`) || !resolved.startsWith(`${cycleRoot}${path.sep}`) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: "File not found" });
    }
    res.type(path.extname(resolved) || "application/octet-stream");
    return res.sendFile(resolved, { dotfiles: "allow" });
  });

  app.post("/api/homework/clarification", (req: Request, res: Response) => {
    try {
    const childId =
      typeof req.body?.childId === "string" ? req.body.childId.trim().toLowerCase() : "";
    const date = typeof req.body?.date === "string" ? req.body.date.trim() : "";
    const questionId =
      typeof req.body?.questionId === "string" ? req.body.questionId.trim() : "";
    const answer = typeof req.body?.answer === "string" ? req.body.answer.trim() : "";
    const answeredBy =
      typeof req.body?.answeredBy === "string" ? req.body.answeredBy.trim() : "parent";
    const allowedAnswers = new Set<HomeworkTargetPurpose>([
      "spell_from_memory",
      "recognize",
      "read_fluently",
      "pronounce",
      "define",
      "unknown",
    ]);
    if (!childId || !date || !questionId || !allowedAnswers.has(answer as HomeworkTargetPurpose)) {
      return res.status(400).json({
        ok: false,
        error: "childId, date, questionId, and valid answer required",
      });
    }
    const profile = readLearningProfile(childId);
    const pending = profile?.pendingHomework;
    const captured = pending?.capturedContent as CapturedHomeworkContent | null | undefined;
    const interpretation = captured?.assignmentInterpretation;
    if (!profile || !pending || !captured || !interpretation) {
      return res.status(404).json({ ok: false, error: "no pending homework interpretation" });
    }
    const homeworkId = pending.homeworkId ?? pending.weekOf;
    const clarified = applyHomeworkClarificationAnswer(interpretation, {
      questionId,
      answer: answer as HomeworkTargetPurpose,
      answeredBy,
      answeredAt: new Date().toISOString(),
    });
    captured.assignmentInterpretation = clarified;
    captured.wordGroups = clarified.wordGroups;

    profile.pendingHomework = {
      ...pending,
      homeworkId,
      capturedContent: captured,
    };
    const patternKey = [
      captured.title,
      ...clarified.wordGroups.map((group) => `${group.label}:${group.purpose}`),
    ]
      .join("|")
      .toLowerCase()
      .replace(/[^a-z0-9|:-]+/g, "-")
      .slice(0, 160);
    const existingMemory = profile.homeworkInterpretationMemory ?? [];
    const previous = existingMemory.find((item) => item.patternKey === patternKey);
    profile.homeworkInterpretationMemory = [
      {
        patternKey,
        confirmedAt: new Date().toISOString(),
        useCount: (previous?.useCount ?? 0) + 1,
        confidenceBoost: previous?.confidenceBoost ?? 0.12,
        evidence: clarified.humanAnswers.map((item) => `${item.questionId}:${item.answer}`),
      },
      ...existingMemory.filter((item) => item.patternKey !== patternKey),
    ].slice(0, 20);
    writeLearningProfile(childId, profile);

    const pendingDir = path.join(
      resolveChildContextDir(childId),
      "homework",
      "pending",
      date,
    );
    if (fs.existsSync(pendingDir)) {
      fs.writeFileSync(
        path.join(pendingDir, "assignment-interpretation.json"),
        JSON.stringify(clarified, null, 2),
        "utf8",
      );
    }
    console.log(
      ` 🎮 [homework-clarification] [truth-saved-replan-required] child=${childId} homeworkId=${homeworkId} question=${questionId} answer=${answer}`,
    );
      return res.json({ ok: true, interpretation: clarified, requiresReplan: true });
    } catch (err) {
      console.error(" 🎮 [homework-clarification] [failed]", err);
      return res.status(500).json({ ok: false, error: "homework_clarification_failed" });
    }
  });

  app.post("/api/homework/approve", (req: Request, res: Response) => {
    const childId =
      typeof req.body?.childId === "string" ? req.body.childId.trim().toLowerCase() : "";
    const date = typeof req.body?.date === "string" ? req.body.date.trim() : "";
    const nodeId = typeof req.body?.nodeId === "string" ? req.body.nodeId.trim() : "";
    if (!childId || !date || !nodeId) {
      return res.status(400).json({ ok: false, error: "childId, date, nodeId required" });
    }
    const profile = readLearningProfile(childId);
    if (!profile?.pendingHomework) {
      return res.status(404).json({ ok: false, error: "no pendingHomework" });
    }
    const node = profile.pendingHomework.nodes.find((n) => n.id === nodeId);
    if (!node) {
      return res.status(404).json({ ok: false, error: "node not found" });
    }
    if (node.type === "quest" || node.type === "boss") {
      const pending = profile.pendingHomework as typeof profile.pendingHomework & {
        homeworkId?: string;
      };
      const snapshot = buildAdaptiveEvidenceSnapshot(childId, {
        homeworkId: pending.homeworkId ?? pending.weekOf,
      });
      const gate = questGateFromSnapshot(snapshot);
      if (!gate.canOpenQuest) {
        return res.status(409).json({
          ok: false,
          error: "quest_gate_blocked",
          reason: gate.reason,
          requiredMissingEvidence: gate.requiredMissingEvidence,
        });
      }
    }
    node.approved = true;
    const allApproved = profile.pendingHomework.nodes.every((n) => n.approved === true);
    if (allApproved) {
      const pendingDir = path.join(
        resolveChildContextDir(childId),
        "homework",
        "pending",
        date,
      );
      const gamesDir = path.join(
        resolveChildContextDir(childId),
        "homework",
        "games",
        date,
      );
      fs.mkdirSync(gamesDir, { recursive: true });
      if (fs.existsSync(pendingDir)) {
        for (const file of fs.readdirSync(pendingDir)) {
          fs.renameSync(path.join(pendingDir, file), path.join(gamesDir, file));
        }
      }
    }
    writeLearningProfile(childId, profile);
    res.json({ ok: true, allApproved });
  });

  app.post("/api/homework/regenerate", async (req: Request, res: Response) => {
    try {
      const childId =
        typeof req.body?.childId === "string" ? req.body.childId.trim().toLowerCase() : "";
      const date = typeof req.body?.date === "string" ? req.body.date.trim() : "";
      const nodeId = typeof req.body?.nodeId === "string" ? req.body.nodeId.trim() : "";
      const briefId =
        typeof req.body?.briefId === "string" ? req.body.briefId.trim() : "";
      const feedback =
        typeof req.body?.feedback === "string" ? req.body.feedback.trim() : "";
      if (!childId || !date || !nodeId) {
        return res.status(400).json({ ok: false, error: "childId, date, nodeId required" });
      }
      const profile = readLearningProfile(childId);
      const pending = profile?.pendingHomework;
      if (!pending) {
        return res.status(404).json({ ok: false, error: "no pendingHomework" });
      }
      const node = pending.nodes.find((n) => n.id === nodeId);
      if (!node) {
        return res.status(404).json({ ok: false, error: "node not found" });
      }
      const pendingDir = path.join(
        resolveChildContextDir(childId),
        "homework",
        "pending",
        date,
      );
      fs.mkdirSync(pendingDir, { recursive: true });
      let newFile = "";
      if (node.type === "karaoke") {
        const client = new Anthropic();
        const msg = await client.messages.create({
          model: HOMEWORK_SONNET_MODEL,
          max_tokens: 700,
          messages: [
            {
              role: "user",
              content: `Write a grade 2 story, 150 words max, max 8 words per sentence.
Embed these words naturally: ${node.words.join(", ")}.
${feedback ? `Parent feedback: ${feedback}` : ""}
Return plain text only.`,
            },
          ],
        });
        const story = msg.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        newFile = "karaoke-story.txt";
        const storyPath = path.join(pendingDir, newFile);
        fs.writeFileSync(storyPath, story, "utf8");
        node.storyFile = newFile;
        node.storyText = fs.readFileSync(storyPath, "utf8");
      } else if (node.type === "quest" || node.type === "boss") {
        const result = await generateExperienceArtifactFromChart({
          childId,
          kind: node.type,
          ...(briefId ? { briefId } : {}),
          ...(feedback ? { parentFeedback: feedback } : {}),
          generateHtml: generateExperienceHtmlWithSonnet,
        });
        if (!result.ok) {
          const status = result.reason === "generated_game_validation_failed"
            ? 409
            : result.reason === "homework_cycle_missing" ||
                result.reason === "generated_experience_brief_missing"
              ? 404
              : 409;
          return res.status(status).json({
            ok: false,
            error: result.reason,
            reason: result.reason,
            ...("validationReport" in result && result.validationReport
              ? { validationReport: result.validationReport }
              : {}),
          });
        }
        newFile = result.filename;
        return res.json({
          ok: true,
          newFile,
          contentId: result.contentId,
          validationReport: result.validationReport,
        });
      } else {
        return res.json({ ok: true, newFile: "" });
      }
      writeLearningProfile(childId, profile);
      res.json({ ok: true, newFile });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ ok: false, error: message });
    }
  });

  app.get("/api/homework/:name/:date/:filename", (req: Request, res: Response) => {
    const name = typeof req.params.name === "string" ? req.params.name : "";
    const date = typeof req.params.date === "string" ? req.params.date : "";
    const filename = typeof req.params.filename === "string" ? req.params.filename : "";
    if (!isValidChild(name)) {
      return res.status(404).json({ error: "Unknown child" });
    }
    if (!/^[\w.\- ]+$/.test(filename)) {
      return res.status(400).json({ error: "Invalid filename" });
    }
    const base = path.resolve(process.cwd(), "homework", name.toLowerCase(), date);
    const filePath = path.resolve(base, filename);
    if (!filePath.startsWith(base)) {
      return res.status(400).json({ error: "Invalid path" });
    }
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "File not found" });
    }
    res.sendFile(filePath);
  });

  app.get("/homework/:childId/:date/:filename", (req: Request, res: Response) => {
    const childId =
      typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    const date = typeof req.params.date === "string" ? req.params.date.trim() : "";
    const filename = typeof req.params.filename === "string" ? req.params.filename : "";
    if (!childId || !date || !/^[\w.\- ]+$/.test(filename)) {
      return res.status(400).json({ error: "Invalid request" });
    }
    const pendingBase = path.resolve(
      resolveChildContextDir(childId),
      "homework",
      "pending",
      date,
    );
    const gamesBase = path.resolve(
      resolveChildContextDir(childId),
      "homework",
      "games",
      date,
    );
    const candidatePaths = [
      path.resolve(pendingBase, filename),
      path.resolve(gamesBase, filename),
    ];
    const filePath = candidatePaths.find((candidate) => {
      const inPending = candidate.startsWith(pendingBase) && fs.existsSync(candidate);
      const inGames = candidate.startsWith(gamesBase) && fs.existsSync(candidate);
      return inPending || inGames;
    });
    if (!filePath) return res.status(404).json({ error: "File not found" });
    if (filePath.toLowerCase().endsWith(".html")) {
      res.type("html");
    }
    res.sendFile(filePath);
  });

  app.get("/api/activity-config/:childId/:homeworkId/:filename", (req: Request, res: Response) => {
    const childId =
      typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "";
    const homeworkId = typeof req.params.homeworkId === "string" ? req.params.homeworkId.trim() : "";
    const filename = typeof req.params.filename === "string" ? req.params.filename.trim() : "";
    if (!childId || !homeworkId || !/^[\w.\-]+\.json$/.test(filename)) {
      return res.status(400).json({ error: "invalid_activity_config_request" });
    }
    const base = path.resolve(
      resolveChildContextDir(childId),
      "homework",
      "games",
      homeworkId,
    );
    const filePath = path.resolve(base, filename);
    if (!filePath.startsWith(base)) {
      return res.status(400).json({ error: "invalid_activity_config_path" });
    }
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "activity_config_not_found" });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch {
      return res.status(422).json({ error: "invalid_activity_config", findings: ["invalid_json"] });
    }
    const activityId = activityIdFromConfig(parsed);
    if (activityId === "generated-baseline") {
      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        !Array.isArray((parsed as { rounds?: unknown }).rounds)
      ) {
        return res.status(422).json({
          error: "invalid_activity_config",
          findings: ["generated_baseline_requires_rounds"],
        });
      }
      return res.json(parsed);
    }
    if (activityId === "visual-explainer") {
      try {
        return res.json(validateVisualLearnerArtifactConfig(parsed));
      } catch (error) {
        return res.status(422).json({
          error: "invalid_activity_config",
          findings: [error instanceof Error ? error.message : String(error)],
        });
      }
    }
    if (activityId !== "concept-check" && activityId !== "letter-rush") {
      return res.status(422).json({
        error: "unsupported_activity_engine",
        activityId: activityId || null,
      });
    }
    const validation = activityId === "letter-rush"
      ? validateLetterRushConfig(parsed)
      : validateActivityEngineConfig(parsed);
    if (!validation.ok) {
      return res.status(422).json({
        error: "invalid_activity_config",
        findings: validation.errors,
      });
    }
    res.json(validation.normalized);
  });

  app.post("/api/map/start", async (req: Request, res: Response) => {
    const childId =
      typeof req.body?.childId === "string" ? req.body.childId : "";
    const runtime =
      req.body?.runtime != null &&
      typeof req.body.runtime === "object" &&
      !Array.isArray(req.body.runtime)
        ? (req.body.runtime as SunnyRuntimeOverrides)
        : undefined;
    if (!childId.trim()) {
      return res.status(400).json({ error: "childId required" });
    }
    const requestedRuntime = resolveSunnyRuntimeConfig(process.env, runtime);
    if (requestedRuntime.subject === "homework") {
      console.warn(
        ` 🎮 [AdventureBoard] legacy_map_start_blocked child=${childId.trim().toLowerCase()}`,
      );
      return res.status(409).json({
        error: "adventure_board_runtime_required",
        message:
          "Homework now launches from /api/child-experience and AdventureBoardExperience, not the legacy map runtime.",
      });
    }
    try {
      const out = await startMapSession(childId, runtime);
      res.json(out);
    } catch (err: unknown) {
      if (err instanceof MapSessionError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/map/node-complete", async (req: Request, res: Response) => {
    const body = req.body as {
      sessionId?: string;
      result?: NodeResult;
      phase?: string;
      nodeId?: string;
      rating?: unknown;
      preview?: string | boolean;
      payload?: Record<string, unknown>;
      amount?: unknown;
      reason?: unknown;
    };
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
    if (!sessionId) {
      return res.status(400).json({ error: "sessionId required" });
    }
    try {
      if (body.phase === "click" && typeof body.nodeId === "string") {
        const events = handleMapClientMessage(sessionId, {
          type: "node_click",
          payload: { nodeId: body.nodeId },
        });
        return res.json({ events });
      }
      if (
        body.phase === "game_state_update" &&
        body.payload != null &&
        typeof body.payload === "object"
      ) {
        const events = handleMapClientMessage(sessionId, {
          type: "game_state_update",
          payload: body.payload as Record<string, unknown>,
        });
        return res.json({ events });
      }
      if (
        body.phase === "activity_evidence" &&
        body.payload != null &&
        typeof body.payload === "object"
      ) {
        const events = handleMapClientMessage(sessionId, {
          type: "activity_evidence",
          payload: body.payload as Record<string, unknown>,
        });
        return res.json({ events });
      }
      if (body.phase === "currency_award") {
        const pv = body.preview;
        const clientPreviewFree = pv === "free" || pv === true;
        const events = handleMapClientMessage(sessionId, {
          type: "currency_award",
          payload: {
            amount: body.amount,
            reason: body.reason,
            skipPersistence: clientPreviewFree,
          },
        });
        return res.json({ events });
      }
	      if (body.phase === "rating" && typeof body.nodeId === "string") {
	        const raw = body.rating;
	        const norm: "like" | "dislike" | null =
	          raw === "like" ? "like" : raw === "dislike" ? "dislike" : null;
	        await recordExplicitMapRating(sessionId, body.nodeId, norm);
	        return res.json({ ok: true });
	      }
	      if (
	        body.phase === "choice_event" &&
	        body.payload != null &&
	        typeof body.payload === "object"
	      ) {
	        const pv = body.preview;
	        const skipPersistence = pv === "free" || pv === "go-live" || pv === true;
	        const out = await recordMapChoiceEvent(
	          sessionId,
	          body.payload as Parameters<typeof recordMapChoiceEvent>[1],
	          { skipPersistence },
	        );
	        return res.json(out);
	      }
	      if (body.result) {
        const pv = body.preview;
        const clientPreviewFreeOrGoLive =
          pv === "free" || pv === "go-live" || pv === true;
        const { mapState, companionEvent } = await applyNodeResult(
          sessionId,
          body.result,
          { clientPreviewFreeOrGoLive },
        );
        return res.json({ mapState, companionEvent });
      }
      return res.status(400).json({ error: "invalid body" });
    } catch (err: unknown) {
      if (err instanceof MapSessionError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/map/story-reward-purchase", (req: Request, res: Response) => {
    const body = req.body as {
      sessionId?: string;
      preview?: string | boolean;
    };
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
    if (!sessionId) {
      return res.status(400).json({ error: "sessionId required" });
    }
    try {
      const pv = body.preview;
      const clientPreviewFree = pv === "free" || pv === true;
      const out = purchaseStoryMovieReward(sessionId, clientPreviewFree);
      if (!out.ok) {
        return res.status(409).json(out);
      }
      return res.json(out);
    } catch (err: unknown) {
      if (err instanceof MapSessionError) {
        return res.status(err.statusCode).json({ error: err.message });
      }
      const message = err instanceof Error ? err.message : String(err);
      return res.status(500).json({ error: message });
    }
  });

  app.post("/api/map/spell-check-results", (req: Request, res: Response) => {
    const body = req.body as {
      childId?: string;
      wordsCorrect?: string[];
      wordsStruggled?: string[];
      sessionId?: string;
      previewMode?: string | boolean;
    };
    const childId = typeof body.childId === "string" ? body.childId.trim().toLowerCase() : "";
    if (!childId) {
      return res.status(400).json({ error: "childId required" });
    }
    const wordsCorrect = Array.isArray(body.wordsCorrect) ? body.wordsCorrect.map(String) : [];
    const wordsStruggled = Array.isArray(body.wordsStruggled)
      ? body.wordsStruggled.map(String)
      : [];
    try {
      const out = applySpellCheckMapResults({
        childId,
        wordsCorrect,
        wordsStruggled,
        sessionId: typeof body.sessionId === "string" ? body.sessionId : undefined,
        previewMode: body.previewMode,
      });
      return res.json(out);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/map/attempt", (req: Request, res: Response) => {
    try {
      const out = recordLearningAttempt(req.body as Record<string, unknown>);
      return res.json({
        ok: true,
        recorded: out.skipped ? 0 : 1,
        skipped: out.skipped,
        word: out.attempt.word,
        domain: out.attempt.domain,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      res.status(400).json({ error: message });
    }
  });

  /** Diag: push karaoke reading onto an active creator diag voice WebSocket session. */
  app.post("/api/map/test-reading-mode", (req: Request, res: Response) => {
    const childId =
      typeof req.body?.childId === "string"
        ? req.body.childId.trim().toLowerCase()
        : "";
    const bodyText =
      typeof req.body?.text === "string" ? req.body.text.trim() : "";
    const text =
      bodyText ||
      "Chimpanzees are apes. They inhabit steamy rainforests and other parts of Africa. Chimps gather in bands that number from 15 to 150 chimps.";
    if (childId !== "creator") {
      return res.status(400).json({ error: "childId must be creator" });
    }
    const out = tryPushCreatorDiagReadingKaraoke(text);
    if (!out.ok) {
      return res.status(409).json({ error: out.error });
    }
    res.json({ ok: true });
  });

  /** Diag: push pronunciation canvas onto an active creator diag voice WebSocket session. */
  app.post("/api/map/test-pronunciation-mode", (req: Request, res: Response) => {
    const childId =
      typeof req.body?.childId === "string"
        ? req.body.childId.trim().toLowerCase()
        : "";
    if (childId !== "creator") {
      return res.status(400).json({ error: "childId must be creator" });
    }
    const out = tryPushCreatorDiagPronunciation();
    if (!out.ok) {
      return res.status(409).json({ error: out.error });
    }
    res.json({ ok: true });
  });

  /** TEMP TEST ONLY — trigger-based or emote+intensity for map WebSocket. */
  app.post("/api/map/test-companion-event", (req: Request, res: Response) => {
    const childId =
      typeof req.body?.childId === "string" ? req.body.childId : "";
    const emoteRaw = req.body?.emote;
    if (typeof emoteRaw === "string" && emoteRaw.trim() !== "") {
      const intensityRaw = req.body?.intensity;
      const intensity =
        typeof intensityRaw === "number" && Number.isFinite(intensityRaw)
          ? intensityRaw
          : 0.8;
      const out = broadcastTestMapCompanionEmote(childId, emoteRaw.trim(), intensity);
      if (!out.ok) {
        return res.status(400).json(out);
      }
      return res.json(out);
    }
    const actType = req.body?.type;
    const actPayload = req.body?.payload;
    if (
      typeof actType === "string" &&
      actType.trim() !== "" &&
      actPayload &&
      typeof actPayload === "object" &&
      !Array.isArray(actPayload)
    ) {
      const out = broadcastTestMapCompanionAct(childId, {
        type: actType.trim(),
        payload: actPayload as Record<string, unknown>,
      });
      if (!out.ok) {
        return res.status(400).json(out);
      }
      return res.json(out);
    }
    const trigger =
      typeof req.body?.trigger === "string"
        ? req.body.trigger
        : "correct_answer";
    const out = broadcastTestMapCompanionEvent(childId, trigger);
    if (!out.ok) {
      return res.status(400).json(out);
    }
    res.json(out);
  });

  /** Haiku grades written homework answers for static game iframes (see generateGame.ts). */
  app.post("/api/game-grade-written", async (req: Request, res: Response) => {
    try {
      const question =
        typeof req.body?.question === "string" ? req.body.question.trim() : "";
      const studentAnswer =
        typeof req.body?.studentAnswer === "string"
          ? req.body.studentAnswer.trim()
          : "";
      if (!question || !studentAnswer) {
        return res
          .status(400)
          .json({ error: "question and studentAnswer required" });
      }
      const rawKp = req.body?.keyPoints;
      const keyPoints = Array.isArray(rawKp)
        ? rawKp.filter((x): x is string => typeof x === "string")
        : [];
      const glRaw = req.body?.gradeLevel;
      const gradeLevel =
        typeof glRaw === "number" && Number.isFinite(glRaw)
          ? glRaw
          : typeof glRaw === "string" && glRaw.trim() !== ""
            ? Number(glRaw)
            : 2;
      const gradeLevelSafe = Number.isFinite(gradeLevel) ? gradeLevel : 2;

      const client = new Anthropic();
      const gradeUser = `question: ${question}
studentAnswer: ${studentAnswer}
keyPoints: ${JSON.stringify(keyPoints)}
gradeLevel: ${gradeLevelSafe}

Grade this student answer. Return JSON only:
{ "correct": boolean, "partial": boolean,
  "feedback": string (one encouraging sentence),
  "score": 0|0.5|1 }`;

      const msg = await client.messages.create({
        model: GAME_GRADE_HAIKU_MODEL,
        max_tokens: 256,
        messages: [{ role: "user", content: gradeUser }],
      });
      const text = msg.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      const stripped = stripJsonFences(text);
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(stripped) as Record<string, unknown>;
      } catch {
        const start = stripped.indexOf("{");
        const end = stripped.lastIndexOf("}");
        if (start < 0 || end <= start) {
          return res.status(502).json({ error: "invalid_grade_json" });
        }
        parsed = JSON.parse(stripped.slice(start, end + 1)) as Record<
          string,
          unknown
        >;
      }

      const score = normalizeWrittenScore(parsed.score);
      const correct = Boolean(parsed.correct);
      const partial = Boolean(parsed.partial);
      const feedback =
        typeof parsed.feedback === "string" && parsed.feedback.trim() !== ""
          ? parsed.feedback.trim()
          : "Nice try — keep going!";

      res.json({ correct, partial, feedback, score });
    } catch (err: unknown) {
      console.error("  🎮 [game-grade-written] failed", err);
      const message = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: message });
    }
  });

  const webPublic = path.resolve(process.cwd(), "web", "public");
  if (fs.existsSync(webPublic)) {
    app.use(express.static(webPublic));
  }
}
