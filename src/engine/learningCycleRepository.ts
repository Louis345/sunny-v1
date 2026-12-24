import type { SavedGameVerdict } from "./gameTrackRecord";
import { logDailyGoal, logRepsCounted, type DailyGoal, type DailyGoalOrder } from "./dailyGoals";
import { goalsFromOrder, logTestPlan, type TestPlan } from "./testPlan";
import {journeyChoiceAvailable,unfinishedActivityClosesChoices} from '../shared/adventureBoardDefinition';
import { schoolForecastPredictions, type SchoolForecast } from "./schoolForecast";
// Each new lock goes into her chart the moment the cycle records it (2026-12-02 chart-clock audit).
import { bondLocksAtLockTime } from "./predictionBond";
import { baselineChance, READY_CHANCE, type PaperReadinessCall } from "./readyOnPaper";
import { isLibraryPicture } from "./pictureLibrary";
import { letterRushConfig, spellingExplainerConfig, spellingNativeConfig } from "./spellingNativeSetup";
import type { BoardCanvasProof } from './adventureBoardCanvas';
import { renderBoardDefinition, journeyFrontier, journeyStopsLeft, type AdventureBoardDefinition } from '../shared/adventureBoardDefinition';
import fs from "fs";
import { mirrorMathAnswers } from "../chart/mathAnswers";
import { mirrorGameLibrary } from "../chart/gameLibrary";
import path from "path";
import { createHash } from "crypto";
import type {
  ActiveSessionPlan,
  EngagementTheory,
  LearningTheoryDecisionStatus,
} from "../context/schemas/learningProfile";
import type { AdventureBoardJson } from "../shared/adventureBoardJson";
import type {EvidenceBasedContentDecision} from './learningDecisionContext';
import {
  buildAdventureBoardFromActiveSessionPlan,
  type ActiveSessionPlanBoardSnapshot,
} from "../shared/adventureBoardFromPlan";
import { resolveChildContextDir } from "../utils/contextRoot";
import { validateVisualLearnerArtifactConfig } from "../shared/visualLearnerArtifactConfig";
import { validateActivityEngineConfig, validateLetterRushConfig } from "./activityEngineConfig";
import type { CheckSet } from "./fixItRecord";
import { libraryGameForStep, type LibraryGameId } from "./libraryGames";
import {
  assertPublishedBoardsImmutable,
  boardFinishRule,
  boardOwningNode,
  boardTopologyHash,
  boardsForWrite,
  currentBoardInstance,
  preparingBoardInstance,
  publishBoardInstance,
  unavailableActivityReason,
  type LearningBoardInstance,
} from "./learningBoardInstances";

export type LearningCycleLifecycle =
  | "planning"
  | "evaluation_ready"
  | "evaluation_active"
  | "evidence_ready"
  | "targeted_planning"
  | "board_designing"
  | "board_generating"
  | "board_ready"
  | "baseline_ready"
  | "baseline_active"
  | "baseline_evaluating"
  | "baseline_generating"
  | "quest_generating"
  | "quest_ready"
  | "quest_active"
  | "quest_evaluating"
  | "boss_generating"
  | "boss_ready"
  | "boss_evaluating"
  | "awaiting_calibration"
  | "complete"
  | "blocked";

export type LearningCycleNodeRole = "evaluation" | "baseline" | "mystery" | "quest" | "boss";
export type LearningCycleNodeState = "locked" | "generating" | "ready" | "active" | "completed" | "blocked";

export type LearningCycleEvidenceSummary = {
  evidenceId: string;
  summary: string;
  accuracy?: number;
};

export type LearningCyclePrompt = {
  promptId: string;
  createdFromEvidenceIds: string[];
  text: string;
};

export type LearningCycleArtifactBinding = {
  contentId: string;
  artifactId: string;
  localArtifactPath: string;
  localArtworkPath: string;
  activityConfigPath?: string;
  contractFingerprint: string;
  validationStatus: "passed" | "failed";
  creativeProvenance?: {
    rationale: string;
    qualityPrediction: string;
    creatorPromptHash: string;
    artworkPromptHash: string;
    plannerModel?: string;
    architectModel?: string;
    builderProvider?: "anthropic" | "openai";
    builderModel?: string;
    academicContractHash?: string;
    designArtifactHash?: string;
    generatedHtmlHash?: string;
    /** The built game calls window.reportHint, so a try after a hint is known as helped (owner, 2026-11-13). */
    reportsHints?: boolean;
    externalLibraryUrls?: string[];
    generationElapsedMs?: number;
    /** FREE-01: what the game says she does (`data-sunny-mechanic`), or "unknown"; when it was bound; where its full ask is saved. */
    mechanic?: string;
    builtAt?: string;
    builderAskPath?: string;
    inputTokens?: number;
    outputTokens?: number;
    postBuildReview?: {
      verdict: "approve" | "revise" | "pivot";
      designQuality: number;
      originality: number;
      craft: number;
      functionality: number;
      genericPatternEvidence: string[];
      strongestMoment: string;
      weakestMoment: string;
      promiseViolations: string[];
      critique: string;
      iteration: number;
      screenshotPaths: string[];
    };
  };
  validationProof?: {
    htmlHash?: string;
    verifierVersion?: number;
    engine: "playwright";
    passed: boolean;
    worldStateChanged: boolean;
    screenshotPaths: string[];
  };
};

export type LearningCycleMathItem = {
  id: string;
  prompt: string;
  lineage: {
    sourceEvidenceIds: string[];
    exposure: "unseen" | "taught" | "practiced";
    measurementRole: "instruction" | "practice" | "fresh_checkpoint";
  };
  response:
    | { mode: "selection"; options: Array<{ id: string; label: string; correct: boolean }> }
    | { mode: "numeric"; expected: number; unit?: string }
    | { mode: "construction"; expectedState: Record<string, string | number | boolean>; successDescription: string }
    | { mode: "explanation"; rubric: string[] };
};

export type LearningCycleSpellingItem = {
  domain: "spelling";
  id: string;
  wordId: string;
  word: string;
  constructId: string;
  lineage: LearningCycleMathItem["lineage"];
  response: { mode: "spelling_letters" | "tap_selection"; acceptedForms: string[]; caseSensitive: boolean };
};

export type SpellingDiagnosticInstrument = {
  activityId: string;
  modeId: string;
  protocol: "spelling-recall-v1";
  config: Record<string, unknown>;
  measurementRisks: string[];
};

export type SpellingDiagnosticSelection = {
  decision: { action: "select"; activityId: string; modeId: string; reason: string; evidenceIds: string[]; uncertainty: string[]; nextEvidenceNeeded: string[] };
  instrument: SpellingDiagnosticInstrument;
  snapshotHash: string;
};

export type LearningCycleNodeContract = {
  /** A truth check failed for this portal: it publishes as not ready, is never built and is passed over. */
  notReadyReason?: string;
  implementationType?: ActiveSessionPlan["nodePlan"][number]["type"];
  /** The earlier built-in activity the Planner named; it is re-launched with this node's items instead of rebuilt. */
  reusedFrom?: string;
  /**
   * The Planner placed a creature encounter on this stop (owner, 2026-11-08): rolled after she finishes it,
   * at most one per board, never chosen by code. A reward that follows the learning; never evidence.
   */
  creatureEncounter?: { reason: string; itemIds?: string[] };
  /** The one error the Planner aimed this built-for-her game at (contract 56); the game builder reads it. */
  focus?: string;
  /** A built-for-her game she played that this one starts from (owner, 2026-11-09): same mechanic, new content. */
  buildFrom?: string;
  /** Contract 64: a repair of the game in buildFrom, the one change her tutor named. */
  repairChange?: string;
  /** The owner's hand-built library game the Planner put on this Quest/Boss stop (owner, 2026-11-11); served, not built. */
  libraryGame?: LibraryGameId;
  /** Contract 82: which lesson and which of its checks this fix-it stop plays; its answers are fix_it.answered rows. */
  fixIt?: { lessonId: string; set: CheckSet };
  nodeId: string;
  routeId?: string;
  predictionId?: string;
  role: LearningCycleNodeRole;
  title: string;
  state: LearningCycleNodeState;
  academicTarget: {
    domain: string;
    skill: string;
    targets: string[];
  };
  algorithmOwner: string;
  theoryId: string;
  experimentId: string;
  mechanic: string;
  theme: string;
  /**
   * The design decisions the Planner made for this node, kept so a later cycle
   * can ask "which design produced replay?" rather than only "which node id did
   * she finish?". This is the independent variable of the feedback loop.
   */
  design?: {
    stakes?: string;
    failureMode?: string;
    escalation?: string;
    mechanicSpec?: string;
    mathematicalHook?: string;
  };
  openingScreen: {
    title: string;
    purpose: string;
  };
  generationPrompt: LearningCyclePrompt | null;
  prediction?: {
    claim: string;
    createdAt: string;
    evidenceLimit: "practice_only" | "independent_performance" | "provisional_transfer" | "calibrated_mastery";
  };
  artifactBinding: LearningCycleArtifactBinding | null;
  artwork: {
    status: "pending" | "placeholder" | "ready" | "failed";
    localPath: string | null;
    prompt: string | null;
  };
  sfxContract: string[];
  companionContract: { events: string[] };
  evidenceContract: {
    academic: boolean;
    engagement: boolean;
    companionObservations: boolean;
    itemRoles?: Record<string, "instruction" | "practice" | "fresh_checkpoint">;
    itemContracts?: Record<string, LearningCycleMathItem>;
    spellingItems?: Record<string, LearningCycleSpellingItem>;
    diagnosticSelection?: SpellingDiagnosticSelection;
    /** The words this Discovery checks (contract 54); absent means every word. Every word stays in spellingItems. */
    discoveryItemIds?: string[];
    nativeConfig?: Record<string, unknown>;
  };
  evidenceIds: string[];
};

export type LearningCycleAcademicTheory = {
  theoryId: string;
  revision: number;
  hypothesis: string;
  supportCriteria: string[];
  reviseCriteria: string[];
  falsifyCriteria: string[];
};

export type LearningCycleCalibration = {
  calibrationId: string;
  gradedAt: string;
  score: number | null;
  status: Extract<LearningTheoryDecisionStatus, "supported" | "falsified" | "inconclusive">;
  gradedItems: Array<{
    target: string;
    correct: boolean;
    observedErrorType?: string;
    note?: string;
  }>;
  sourceFile: string;
  reason: string;
  nextAction: string;
};

export type LearningEvidenceSourceType =
  | "assignment"
  | "graded_work"
  | "delayed_reassessment"
  | "teacher_note"
  | "school_report"
  | "caregiver_observation";

export type LearningEvidenceSourceRef = {
  sourceId: string;
  type: LearningEvidenceSourceType;
  fileFingerprint: string;
  sourceFile: string;
  provenance: "real_child" | "caregiver" | "teacher" | "school" | "system";
  capturedAt: string;
  /** The day she took the test (family calendar, YYYY-MM-DD); capturedAt is when the parent uploaded it. */
  testDate?: string;
  assignmentLink: {
    homeworkId: string;
    method: "explicit_selection" | "return_tag" | "fingerprint" | "content_match";
    confidence: number;
    confirmedBy?: "caregiver" | "teacher" | "system";
  };
  status: "pending_confirmation" | "confirmed";
};

export type LearningConstructLink = {
  constructId: string;
  role: "primary" | "secondary";
  confidence: number;
};

export type LearningObservation = {
  observationId: string;
  sourceId: string;
  itemId: string;
  prompt?: string;
  childResponse?: string;
  constructLinks: LearningConstructLink[];
  result: { correct?: boolean; score?: number; observedErrorType?: string; teacherNote?: string };
  assistance: { status: "unassisted" | "assisted" | "unknown"; scaffolds: string[] };
  exposure: "unseen" | "previously_taught" | "previously_practiced" | "unknown";
  provenance: "graded_work" | "delayed_reassessment" | "independent_probe" | "practice" | "teacher_note";
  observedAt: string;
  confounds: string[];
  /** TIMING-01: how long this answer took, and whose clock said so. A fact for the Planner, never a score. */
  responseTime?: ResponseTime;
};

/** sunny_server: Sunny's server saw the problem open (or her try before) and this answer arrive; game: the game's own
 * timer, start point unknown. */
export type ResponseTime = { ms: number; since: "item_opened" | "previous_try" | "unknown"; measuredBy: "sunny_server" | "game" };
/** Longer than an hour is an absence, not an answer time. */
const MAX_RESPONSE_MS = 3_600_000;
/** A whole number of milliseconds from 0 to an hour, or undefined; a game's 0 means it did not measure. */
export function responseMs(value: unknown, measuredBy: ResponseTime["measuredBy"]): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_RESPONSE_MS || (measuredBy === "game" && value === 0)) return undefined;
  return Math.round(value);
}

export type ObservationRescore = {
  rescoreId: string; observationId: string; at: string; reason: string; source: string;
  from: { childResponse?: string; result: LearningObservation["result"] };
  to: { childResponse?: string; result: LearningObservation["result"] };
  /** Evaluations and decisions that cited the old result; they are history and are not recomputed. */
  citedBy: string[];
};

export type AcademicPrediction = {
  predictionId: string;
  theoryId: string;
  constructId: string;
  context: string;
  horizon: string;
  eligibility?: { sources: Array<"independent_probe" | "graded_work" | "delayed_reassessment" | "practice">; maxDelayDays: number; checkpointItemIds?: string[] };
  expectedMetric: { key: string; min: number; max: number };
  predictedErrorPatterns: string[];
  confidence: number;
  evidenceIds: string[];
  intervention: string;
  evidenceLimit: "practice_only" | "independent_performance" | "provisional_transfer" | "calibrated_mastery";
  createdAt: string;
  lockedAt?: string;
};

export type PredictionEvaluation = {
  evaluationId: string;
  predictionId: string;
  sourceId: string;
  observationIds: string[];
  predictedMetric: { min: number; max: number };
  observedMetric: number | null;
  predictionError: number | null;
  observedErrorPatterns: string[];
  sufficiency: "sufficient" | "insufficient";
  evaluatedAt: string;
  attribution?: "observational_not_causal";
};

export type LearningAssumption = {
  assumptionId: string;
  claim: string;
  evidenceIds: string[];
  confidence: number;
  uncertainty: string;
  createdAt: string;
  lockedAt: string;
};

export type AssumptionAssessment = {
  assumptionId: string;
  outcome: "supported" | "rejected" | "uncertain";
  reason: string;
  observationIds: string[];
};

export type LearningCycleDecision = {
  decisionId: string;
  eventType: LearningCycleEvent["type"];
  status?: LearningTheoryDecisionStatus;
  reason: string;
  nextAction?: string;
  evidenceIds: string[];
  fromLifecycle: LearningCycleLifecycle;
  toLifecycle: LearningCycleLifecycle;
  createdAt: string;
  preserve?: string[];
  change?: string[];
  testNext?: string[];
  nextEvidenceRequired?: string[];
  predictionEvaluationIds?: string[];
  assumptionAssessments?: AssumptionAssessment[];
  replayedResponse?: {blockedDecisionId:string;requestHash:string;receiptHash:string;reason:string;deferredContentDecisions?:EvidenceBasedContentDecision[]};
  /** The Planner's review of its own track record, written before this decision (contract 56). Older decisions have none. */
  selfReview?: PlannerSelfReview;
  /** Its graded read-back of the last theory and its belief about how she thinks (owner 2026-11-22). Older decisions have none. */
  readBack?: PlannerReadBack;
  /** The experiment this board runs, in the Planner's words, with no grade (owner 2026-11-24): reality grades its bets. */
  experiment?: PlannerExperiment;
  /** The Planner's calls, item by item: right on her own next time? Code checks them (2026-11-10). */
  expectations?: PlannerExpectation[];
  /** The Planner's keep / fix / retire notes on games she played (2026-11-10). */
  gameNotes?: Array<{ nodeId: string; verdict: SavedGameVerdict; why: string; change?: string; playLine?: string; learningLine?: string }>;
  /** Per concept, the Planner's chance she gets it right alone on paper (2026-11-16); scored in readyOnPaper.ts. */
  readyOnPaper?: PaperReadinessCall[];
  /** Which model made this decision and sha256 hashes of what it was asked (contract 70). Older decisions have none. */
  provenance?: { modelId: string | null; promptHash: string | null; requestHash: string | null; turns: number };
  /** The stop this event changed and its Not ready reason after it (owner, 2026-11-11): a repair deletes the node's
   * reason, so the decision keeps which stop a system failure blocked. Older decisions have neither. */
  nodeId?: string;
  notReadyReason?: string;
};

/** One call the Planner made: whether her next answer on her own for this word or problem will be right. */
export type PlannerExpectation = { itemId: string; onHerOwn: boolean };
/** The tutor's bet on her experience of a board (owner 2026-12-02): the chance she plays every stop, and the chance she
 * comes back to this subject on a later day. Scored by code from her play on that board only (contract 69). */
export type ExperienceBet = { playsEveryStop: number; comesBack: number; why: string };
/** What the tutor tries on this board, why, and its conclusion on the last experiment (owner 2026-11-24). */
export type PlannerExperiment = { trying: string; why: string; conclusionOnLast: string; experienceBet?: ExperienceBet };

/** The Planner reviews itself (contract 56, owner 2026-11-08): its words, stored with the decision. */
export type PlannerSelfReview = { whatITried: string; whatHappened: string; why: string; whatIKeep?: string; whatIChangeNow: string };
/** The Planner's read-back of its last theory, graded against new evidence (plannerReadBack.ts, owner 2026-11-22).
 * A grade citing no offered evidence id is saved as unclear (claimedGrade keeps what it said); missing = none given. */
export type PlannerReadBack = { previousTheory: string; grade: "supported" | "revised" | "falsified" | "unclear"; claimedGrade?: string; why: string;
  evidenceIds: string[]; unknownEvidenceIds?: string[]; howSheThinks: string; competingExplanation: string; boardTellsApart: string; missing?: true };

export type LearningCycleAgencyExperiment = {
  experimentId: string;
  sharedNodeIds: string[];
  routes: Array<{ routeId: string; nodeIds: string[] }>;
};

export type LearningCycleRouteSelection = {
  choices?: Record<string,string>;
  experimentId: string;
  selectedRouteId: string;
  selectedAt: string;
  choiceEventId: string;
  history: Array<{
    routeId: string;
    selectedAt: string;
    choiceEventId: string;
    switchedFromRouteId?: string;
  }>;
};

export type LearningCycleRecordV2 = {
  schemaVersion: 2;
  revision: number;
  childId: string;
  homeworkId: string;
  domain: string;
  assignment: {
    title: string;
    contentFingerprint: string;
    capturedEvidenceIds: string[];
    targets: string[];
    returnTag?: string;
    rawText?: string;
    sourceFilename?: string;
  };
  lifecycle: LearningCycleLifecycle;
  academicTheory: LearningCycleAcademicTheory;
  engagementTheory: EngagementTheory | null;
  nodes: LearningCycleNodeContract[];
  evidence: {
    academic: LearningCycleEvidenceSummary[];
    engagement: LearningCycleEvidenceSummary[];
    companionObservations: LearningCycleEvidenceSummary[];
  };
  decisionHistory: LearningCycleDecision[];
  calibrations?: LearningCycleCalibration[];
  evidenceSources: LearningEvidenceSourceRef[];
  academicPredictions: AcademicPrediction[];
  /** School-test forecasts locked at each Planner decision, the Planner's and code's baseline (2026-11-13). Scored only by graded work. */
  schoolForecasts?: Array<AcademicPrediction & { modelId: string }>;
  /** Today's goal for this subject, set by the Planner at a board decision (subject doors, 2026-12-01). Absent before it. */
  dailyGoals?: DailyGoal[];
  /** The Planner's plans to the school test, locked with goals (ticket 2026-12-11-plan-to-the-test). Absent before one. */
  testPlans?: TestPlan[];
  assumptions: LearningAssumption[];
  observations: LearningObservation[];
  predictionEvaluations: PredictionEvaluation[];
  agencyExperiment?: LearningCycleAgencyExperiment;
  routeSelection?: LearningCycleRouteSelection;
  /** Published immutable board instances (contract 21). Absent on legacy cycles. */
  boards?: LearningBoardInstance[];
  canvasVerifications?: Record<string, BoardCanvasProof>;
  /** Appended re-scores of saved answers (e.g. Japanese-keyboard kana, 2026-11-10); each keeps the old answer and result. */
  observationRescores?: ObservationRescore[];
  adaptiveGeneration?: {
    evaluationId: string;
    evaluationCompletedAt?: string;
    programHash?: string;
    designHash?: string;
  };
  createdAt: string;
  updatedAt: string;
};

export type CreateLearningCycleInput = Omit<
  LearningCycleRecordV2,
  | "schemaVersion"
  | "revision"
  | "lifecycle"
  | "evidence"
  | "decisionHistory"
  | "evidenceSources"
  | "academicPredictions"
  | "assumptions"
  | "observations"
  | "predictionEvaluations"
  | "createdAt"
  | "updatedAt"
> & {
  academicPredictions?: AcademicPrediction[];
  assumptions?: LearningAssumption[];
  initialLifecycle?: LearningCycleLifecycle;
  boardDefinition?: AdventureBoardDefinition;
};

/** A math cycle from the one-pipeline item intake: its stops are games bound to her recorded problems.
 * Its next board is decided through the shared next-board tools, as spelling's is. */
export function isItemIntakeMathCycle(cycle: Pick<LearningCycleRecordV2, "domain" | "nodes">): boolean {
  return cycle.domain === "math" && cycle.nodes.some((node) => node.implementationType === "generated-game" && Object.keys(node.evidenceContract.itemContracts ?? {}).length > 0);
}

/** A stop whose build was cut off before any answer arrived (the kiosk restarted mid-build). */
export const CUT_OFF_STOP_REASON = "successor_node_failed:provider_outcome_uncertain:";
/** A build request that never reached the provider (no network): nothing was paid (2026-12-02). */
export const NOT_SENT_FAILURE = /: not_sent: /;
/** Ends the reason of a rebuild the computer slept through (lid closed, 2026-12-21). */
export const SLEPT_FAILURE = ": the computer was asleep";
const NEVER_SENT_NOTE = "It was never sent (no network), so nothing was paid.";
export const MAX_STOP_REBUILD_TRIES = 12;
/** Rebuilds of a stop that failed without ever being sent: free, so they never use up its one paid rebuild. */
export function neverSentRebuilds(cycle: Pick<LearningCycleRecordV2, "decisionHistory">, nodeId: string): number {
  return cycle.decisionHistory.filter(row => row.eventType === "not_ready_paid_retry_failed" && row.nodeId === nodeId && row.reason.includes(NEVER_SENT_NOTE)).length;
}
/** Paid rebuild approvals of a stop, not counting the ones that were never sent. */
export function paidStopRebuilds(cycle: Pick<LearningCycleRecordV2, "decisionHistory">, nodeId: string): { paid: number; tries: number } {
  const tries = cycle.decisionHistory.filter(row => row.eventType === "not_ready_paid_retry_authorized" && row.reason.startsWith(paidRetryReasonPrefix(nodeId))).length;
  return { paid: tries - neverSentRebuilds(cycle, nodeId), tries };
}
/** A stop whose finished game lost the bind race to her own session (Ila, 2026-11-11); its saved build replays free. */
export const LOST_BIND_STOP_REASON = "successor_node_failed:learning_cycle_revision_conflict:";
/** A build the provider refused (for example an empty credit balance) was never billed: one owner-approved rebuild (S29). */
export const REFUSED_STOP_REASON = "successor_node_failed:provider_request_rejected:";
/** GAME-02: the owner asked for one rebuild of a stop whose bound game is broken on her screen (2026-12-17). */
export const OWNER_REBUILD_STOP_REASON = "owner_rebuild_requested:";
const paidRetryReasonPrefix = (nodeId: string) => `One paid rebuild approved for cut-off stop ${nodeId}:`;

/** Blocks an operator may retry: a truncated answer, a decision blocked by the since-fixed
 * stage-changed bug (a retry collided with its own saved turns; fixed 2026-10-25), a request
 * whose connection dropped before any answer arrived (2026-11-04), or an item-intake math cycle whose
 * decision went to the retired single form and came back with no board (fixed 2026-11-08). */
export function isRetryablePlannerBlock(reason: string, cycle?: Pick<LearningCycleRecordV2, "domain" | "nodes">): boolean {
  return reason === "planner_decision_invalid:planner_response_max_tokens"
    || reason.startsWith("planner_decision_invalid:provider_stage_request_changed:")
    || reason.startsWith("provider_outcome_uncertain:")
    // The Planner's tool conversation ended unfinished (Ila board 13, 2026-11-23: the old total error cap). Every answer
    // was received and code refused inputs, so nothing paid is uncertain; one owner-approved retry decides fresh.
    || reason.startsWith("planner_decision_invalid:canonical_progression_tools_unfinished:")
    // Contract 63: a received decision refused only because code still required a citation (Ila board 15, 2026-11-23).
    || reason === "planner_decision_invalid:canonical_progression_prediction_evaluation_citation_required"
    || (reason === "planner_decision_invalid:board_definition_missing" && Boolean(cycle && isItemIntakeMathCycle(cycle)));
}

/** Calibration authority requires sufficient evaluations linked to cited external facts. */
export function hasSufficientCalibrationEvidence(
  cycle: LearningCycleRecordV2,
  decision: Pick<LearningCycleDecision, "evidenceIds" | "predictionEvaluationIds">,
): boolean {
  const ids = decision.predictionEvaluationIds ?? [];
  return ids.length > 0 && ids.every(id => {
    const evaluation = cycle.predictionEvaluations.find(row => row.evaluationId === id);
    return evaluation?.sufficiency === "sufficient" && cycle.observations.some(observation =>
      observation.sourceId === evaluation.sourceId
      && evaluation.observationIds.includes(observation.observationId)
      && decision.evidenceIds.includes(observation.observationId)
      && (observation.provenance === "graded_work" || observation.provenance === "delayed_reassessment"));
  });
}

type OutcomeEvidence = {
  nodeId: string;
  academicEvidence: LearningCycleEvidenceSummary[];
  engagementEvidence: LearningCycleEvidenceSummary[];
  companionObservations: LearningCycleEvidenceSummary[];
};

export type LearningProgressionAction =
  | "generate_support"
  | "generate_quest"
  | "generate_boss"
  | "collect_more_evidence"
  | "await_calibration";

export type NextInstrumentPrescription = {
  items?: LearningCycleMathItem[];
  spelling?: SpellingInstrumentPrescription;
  nodeId: string;
  title: string;
  academicTarget: string;
  mechanic: string;
  theme: string;
  openingPurpose: string;
  /** Absent on spelling steps, which are orders for tested built-ins. */
  creatorPrompt?: string;
  /**
   * The Planner's design decisions, recorded verbatim so outcomes can later be
   * attributed to them. Without these the loop can only correlate engagement
   * with node names, which is how it came to believe it had learned something
   * about the child when it had only learned about its own labels.
   */
  stakesDesign?: string;
  failureMode?: string;
  escalation?: string;
  mechanicSpec?: string;
  mathematicalHook?: string;
  /** What the stop's picture on her map shows, written by the Planner. */
  picture?: string;
  /** The board's one creature encounter, placed by the Planner with its reason (owner, 2026-11-08). */
  creatureEncounter?: { reason: string };
  /** The one error a built-for-her game is aimed at, in the Planner's words (contract 56). */
  focus?: string;
  /** A built-for-her game she played that the builder starts from (owner, 2026-11-09). */
  buildFrom?: string;
  /** Contract 64: the one change a repair of buildFrom makes. */
  repairChange?: string;
  /** The owner's library game the Planner chose for its Quest/Boss step (owner, 2026-11-11). */
  libraryGame?: LibraryGameId;
  /** Contract 82: the fix-it stop, a lesson for one problem on her list (or its later check), placed by code. */
  fixIt?: { lessonId: string; set: CheckSet };
  /** Marks the one Planner-authorized encounter on a Quest or Boss successor board. */
  encounter?: "quest" | "boss";
  /** A reward break (Law 16): a Mystery game with no items; recorded as play, never as learning evidence. */
  reward?: true;
};

export type SpellingInstrumentPrescription = {
  wordIds: string[];
  measurementRole: "practice" | "fresh_checkpoint";
  responseMode: LearningCycleSpellingItem["response"]["mode"];
  /** The tested built-in activity this step re-runs. */
  builtInActivityId?: string;
  /** Or a game and mode from the menu, set up fresh for this step's words. */
  activity?: { id: string; type: string; wordRadarConfig?: Record<string, unknown>; letterRushMode?: string; activityConfig?: unknown };
};

/** The tested built-in spelling activities a next board may re-run: one list for the Planner and the board. */
export function spellingBuiltInActivities(cycle: LearningCycleRecordV2): LearningCycleNodeContract[] {
  if (cycle.domain !== "spelling") return [];
  return cycle.nodes.filter((node) => node.implementationType && node.implementationType !== "generated-baseline"
    && node.artifactBinding?.validationStatus === "passed" && Object.keys(node.evidenceContract.spellingItems ?? {}).length > 0);
}

/** The tested built-in a spelling step re-runs, by its activity ID (or, for older decisions, the ID the step repeated). */
export function findReusableBuiltIn(cycle: LearningCycleRecordV2, id: string, role: string | undefined, exceptNodeId?: string): LearningCycleNodeContract | undefined {
  const wanted = slugId(id);
  return [...spellingBuiltInActivities(cycle)].reverse().find((node) => node.nodeId !== exceptNodeId
    && [node.nodeId, node.artifactBinding?.contentId ?? ""].some((value) => value === id || slugId(value) === wanted)
    && (role !== "fresh_checkpoint" || (Object.values(node.evidenceContract.itemRoles ?? {}).length > 0 && Object.values(node.evidenceContract.itemRoles ?? {}).every((itemRole) => itemRole === "fresh_checkpoint"))));
}

/** A built-in re-runs only for exactly its own words, scored with its own answer forms. */
function sameWordSet(source: LearningCycleNodeContract, items: Array<{ wordId: string }>): boolean {
  const own = new Set(Object.values(source.evidenceContract.spellingItems ?? {}).map((item) => item.wordId));
  return items.length === own.size && items.every((item) => own.has(item.wordId));
}
function adoptBuiltInAnswerForms(source: LearningCycleNodeContract, items: LearningCycleSpellingItem[]): void {
  const responses = new Map(Object.values(source.evidenceContract.spellingItems ?? {}).map((item) => [item.wordId, item.response]));
  for (const item of items) if (responses.has(item.wordId)) item.response = structuredClone(responses.get(item.wordId)!);
}

/** One allowlist shared by the Planner tool and the persisted board contract. */
/** The words a stop shows her. A Discovery shows only the words the Planner chose to check (contract 54). */
export function presentedSpellingItems(node: Pick<LearningCycleNodeContract, "role" | "evidenceContract">): LearningCycleSpellingItem[] {
  const items = Object.values(node.evidenceContract.spellingItems ?? {});
  const chosen = node.role === "evaluation" ? node.evidenceContract.discoveryItemIds : undefined;
  return chosen ? items.filter(item => chosen.includes(item.id)) : items;
}

export function spellingAssignmentItems(cycle: LearningCycleRecordV2): Map<string, LearningCycleSpellingItem> {
  const assigned = new Set(cycle.assignment.targets.map(word => word.normalize("NFC").trim().toLocaleLowerCase("en-US")));
  const items = new Map<string, LearningCycleSpellingItem>();
  for (const node of cycle.nodes) for (const item of Object.values(node.evidenceContract.spellingItems ?? {})) {
    if (assigned.has(item.word.normalize("NFC").trim().toLocaleLowerCase("en-US")) && !items.has(item.wordId)) items.set(item.wordId, item);
  }
  return items;
}

/** Shared tool/storage boundary: the Planner selects identities, never answer keys. */
export function validateSpellingPrescription(value: unknown): SpellingInstrumentPrescription {
  const row = value as Partial<SpellingInstrumentPrescription> | undefined;
  if (!row || !Array.isArray(row.wordIds) || !row.wordIds.length
    || row.wordIds.some(id => typeof id !== "string" || !id.trim())
    || new Set(row.wordIds).size !== row.wordIds.length
    || !["practice", "fresh_checkpoint"].includes(String(row.measurementRole))
    || !["spelling_letters", "tap_selection"].includes(String(row.responseMode))) {
    throw new Error("spelling_successor_prescription_invalid");
  }
  return {
    wordIds: [...row.wordIds], measurementRole: row.measurementRole!, responseMode: row.responseMode!,
    ...(typeof row.builtInActivityId === "string" && row.builtInActivityId.trim() ? { builtInActivityId: row.builtInActivityId.trim() } : {}),
    ...(row.activity && typeof row.activity === "object" && typeof row.activity.id === "string" && typeof row.activity.type === "string" ? { activity: structuredClone(row.activity) } : {}),
  };
}

/** One complete Planner-authored successor board program (contract 21). The Planner owns the count. */
export type SuccessorProgram = {
  boardDefinition?: AdventureBoardDefinition;
  instruments: NextInstrumentPrescription[];
  routeChoice?: { sharedNodeIds: string[]; routes: Array<{ routeId: string; nodeIds: string[] }> };
};

export type LearningCycleEvent =
  | {
      type: "evaluation_started";
      evaluationId: string;
    }
  | ({
      type: "evaluation_attempted";
      evaluationId: string;
      observations: LearningObservation[];
    } & OutcomeEvidence)
  | {
      type: "evaluation_completed";
      evaluationId: string;
      completedAt: string;
    }
  | {
      type: "targeted_planning_started";
      evaluationId: string;
    }
  | {
      type: "board_design_started";
      programHash: string;
    }
  | {
      type: "targeted_board_revealed";
      boardDefinition?: AdventureBoardDefinition;
      programHash: string;
      designHash: string;
      nodes: LearningCycleNodeContract[];
      academicTheory: LearningCycleAcademicTheory;
      academicPredictions: AcademicPrediction[];
      assumptions: LearningAssumption[];
      agencyExperiment?: LearningCycleAgencyExperiment;
    }
  | { type: "node_artwork_saved"; nodeId: string; localPath: string }
  | { type: "finished_board_closed" }
  | { type: "school_forecast_locked" }
  /** A goal the Planner set with a board that is not a next-board decision (Teaching, math intake). */
  | { type: "daily_goal_set"; goal: DailyGoal; planned?: { goals: DailyGoal[]; plan: TestPlan } }
  | { type: "engagement_noted"; evidenceId: string; summary: string }
  | { type: "observation_rescored"; reason: string; source: string; rescores: Array<{ observationId: string; childResponse?: string; result: LearningObservation["result"]; addConfounds: string[] }> }
  /** Contract 65: help heard in the room. Only support is added; the answer and its score are unchanged. */
  | { type: "observation_help_added"; reason: string; source: string; rows: Array<{ observationId: string; scaffold: string; addConfounds: string[] }> }
  | {
      type: "plan_reconciled";
      boardDefinition?: AdventureBoardDefinition;
      assignment: LearningCycleRecordV2["assignment"];
      academicTheory: LearningCycleAcademicTheory;
      engagementTheory: EngagementTheory | null;
      nodes: LearningCycleNodeContract[];
      academicPredictions?: AcademicPrediction[];
      assumptions?: LearningAssumption[];
      agencyExperiment?: LearningCycleAgencyExperiment;
      reason: string;
    }
  | { type:"journey_choice_selected"; choiceId:string; optionId:string; choiceEventId:string }
  | {
      type: "route_selected";
      experimentId: string;
      routeId: string;
      choiceEventId: string;
    }
  | ({ type: "instrument_observed"; observations: LearningObservation[]; completed?: boolean } & OutcomeEvidence)
  | { type: "prediction_evaluations_recorded"; evaluations: PredictionEvaluation[] }
  | { type: "board_preparation_checked" }
  | { type: "board_canvas_verified"; boardId: string; proof: BoardCanvasProof }
  | { type: "artifact_bound"; nodeId: string; artifact: LearningCycleArtifactBinding }
  | { type: "artifact_rejected"; nodeId: string; reason: string }
  | { type: "artifact_generation_attention_required"; nodeId: string; reason: string; notReady?: boolean }
  | { type: "not_ready_rerun_builtin"; nodeId: string; builtInActivityId: string }
  | { type: "not_ready_paid_retry_authorized"; nodeId: string; reason: string }
  | { type: "not_ready_paid_retry_failed"; nodeId: string; reason: string }
  | { type: "engagement_theory_updated"; theory: EngagementTheory; reason: string }
  | { type: "graded_work_received"; calibration: LearningCycleCalibration }
  | {
      type: "returned_work_confirmed";
      source: LearningEvidenceSourceRef;
      calibration: LearningCycleCalibration;
      observations: LearningObservation[];
      evaluations: PredictionEvaluation[];
    }
  | {
      type: "theory_decided";
      decision: {
        status: LearningTheoryDecisionStatus;
        reason: string;
        nextAction: string;
        evidenceIds: string[];
        predictionEvaluationIds: string[];
        preserve: string[];
        change: string[];
        testNext: string[];
        nextEvidenceRequired: string[];
        assumptionAssessments?: AssumptionAssessment[];
        revisedHypothesis?: string;
        progressionAction?: LearningProgressionAction;
        successor?: SuccessorProgram;
        replayedResponse?: LearningCycleDecision['replayedResponse'];
        selfReview?: PlannerSelfReview;
        readBack?: PlannerReadBack;
        experiment?: PlannerExperiment;
        expectations?: PlannerExpectation[];
        gameNotes?: LearningCycleDecision["gameNotes"];
        schoolForecast?: SchoolForecast;
        readyOnPaper?: PaperReadinessCall[];
        dailyGoal?: DailyGoalOrder;
        provenance?: LearningCycleDecision["provenance"];
      };
    }
  | { type: "planner_retry_authorized"; blockedDecisionId: string; reason: string }
  /** Owner 2026-11-09: close her current board early for one fresh Planner decision; her answers stay. */
  | { type: "owner_replan_requested"; reason: string }
  | { type: "block"; reason: string };

export type LearningCycleRepositoryOptions = {
  rootDir?: string;
  now?: Date;
};

export type LearningCycleProjection = {
  activeSessionPlan: ActiveSessionPlan;
  adventureBoard: AdventureBoardJson;
  carePlan: {
    version: 2;
    childId: string;
    sourceCycleRevision: number;
    academicTheory: LearningCycleAcademicTheory;
    engagementTheory: EngagementTheory | null;
    decisionHistory: LearningCycleDecision[];
    updatedAt: string;
  };
  engagementTheory: EngagementTheory | null;
};

export type ProjectLearningCycleOptions = {
  /** Static AI-authored visual layout. Canonical cycle state and bindings always win. */
  presentationPlan?: ActiveSessionPlan | null;
  /** The companion her chart names. The board is drawn for her; she is never written into the cycle. */
  companion?: { id: string; name: string };
};

const BOARD_THEME: AdventureBoardJson["theme"] = {
  background: { type: "image", value: "/generated/adventure-board-demo/silent-letter-world.jpeg" },
  palette: {
    path: "#ffffff",
    completed: "#1f8f68",
    available: "#7c3aed",
    locked: "#aeb7c2",
    current: "#f59e0b",
    preview: "#d5dde5",
    text: "#ffffff",
    panel: "rgba(15, 23, 42, 0.84)",
  },
};

function nowIso(opts: LearningCycleRepositoryOptions): string {
  return (opts.now ?? new Date()).toISOString();
}

function cyclePath(childId: string, homeworkId: string, opts: LearningCycleRepositoryOptions): string {
  return path.join(
    resolveChildContextDir(childId.trim().toLowerCase(), { rootDir: opts.rootDir }),
    "homework",
    "cycles",
    `${homeworkId}.json`,
  );
}

function uniqueEvidence(items: LearningCycleEvidenceSummary[]): LearningCycleEvidenceSummary[] {
  const byId = new Map<string, LearningCycleEvidenceSummary>();
  for (const item of items) byId.set(item.evidenceId, item);
  return [...byId.values()];
}

function assertLocalPath(value: string, label: string): void {
  if (/^https?:\/\//i.test(value)) throw new Error(`learning_cycle_${label}_must_be_local`);
  if (!value.trim()) throw new Error(`learning_cycle_${label}_missing`);
}

function assertCycle(value: LearningCycleRecordV2): void {
  if (value.schemaVersion !== 2) throw new Error("learning_cycle_schema_version_invalid");
  if (!Number.isInteger(value.revision) || value.revision < 1) throw new Error("learning_cycle_revision_invalid");
  if (!value.childId || !value.homeworkId || !value.assignment.contentFingerprint) {
    throw new Error("learning_cycle_identity_invalid");
  }
  if (!Array.isArray(value.evidenceSources) || !Array.isArray(value.academicPredictions) ||
      !Array.isArray(value.assumptions) ||
      !Array.isArray(value.observations) || !Array.isArray(value.predictionEvaluations)) {
    throw new Error("learning_cycle_longitudinal_evidence_invalid");
  }
  for (const prediction of value.academicPredictions) {
    if (!prediction.predictionId || !prediction.constructId || prediction.confidence < 0 || prediction.confidence > 1) {
      throw new Error("learning_cycle_academic_prediction_invalid");
    }
  }
  const ids = value.nodes.map((node) => node.nodeId);
  if (new Set(ids).size !== ids.length) throw new Error("learning_cycle_duplicate_node_id");
  const questEvidenceExists = value.nodes.some((node) => node.role === "quest" && node.state === "completed" && node.evidenceIds.length > 0);
  if (value.nodes.some((node) => node.role === "boss" && node.state !== "locked") && !questEvidenceExists) {
    throw new Error("learning_cycle_boss_progress_requires_quest_evidence");
  }
  for (const node of value.nodes) {
    // Titles are the Planner's words for the child, not identities: no title rule can make the record unreadable.
    if (node.artifactBinding) {
      assertLocalPath(node.artifactBinding.localArtifactPath, "artifact_path");
      assertLocalPath(node.artifactBinding.localArtworkPath, "artwork_path");
    }
    if (node.artwork.localPath) assertLocalPath(node.artwork.localPath, "artwork_path");
  }
}

function hydrateLongitudinalFields(value: LearningCycleRecordV2): LearningCycleRecordV2 {
  const baselineNodes = value.nodes.filter((node) => node.role === "baseline" && node.routeId);
  const sharedNodeIds = baselineNodes
    .filter((node) => node.routeId === "route-shared-entry")
    .map((node) => node.nodeId);
  const routeGroups = new Map<string, string[]>();
  for (const node of baselineNodes) {
    if (!node.routeId || node.routeId === "route-shared-entry") continue;
    routeGroups.set(node.routeId, [...(routeGroups.get(node.routeId) ?? []), node.nodeId]);
  }
  const inferredAgencyExperiment = sharedNodeIds.length > 0 && routeGroups.size >= 2
    ? {
        experimentId: `${value.homeworkId}:agency:legacy-route-projection`,
        sharedNodeIds,
        routes: [...routeGroups].map(([routeId, nodeIds]) => ({ routeId, nodeIds })),
      }
    : undefined;
  return {
    ...value,
    evidenceSources: value.evidenceSources ?? [],
    academicPredictions: value.academicPredictions ?? [],
    assumptions: value.assumptions ?? [],
    observations: value.observations ?? [],
    predictionEvaluations: value.predictionEvaluations ?? [],
    agencyExperiment: value.agencyExperiment ?? inferredAgencyExperiment,
  };
}

function agencyNodeIds(experiment: LearningCycleAgencyExperiment): Set<string> {
  return new Set([
    ...experiment.sharedNodeIds,
    ...experiment.routes.flatMap((route) => route.nodeIds),
  ]);
}

const notReadyNodeIds=(cycle:LearningCycleRecordV2)=>cycle.nodes.filter(node=>unavailableActivityReason(node)).map(node=>node.nodeId);
/** A Mystery reward break is a treat she may play or skip: it never holds her board open, the Planner's next-board
 * decision or the call, and never counts in stops left (owner, 2026-12-09). It stays playable while its board is current.
 * Only boards made under finish rule 1 or later; an older board keeps the rule it was made under (REL-04). */
const optionalNodeIds=(cycle:LearningCycleRecordV2)=>boardFinishRule(currentBoardInstance(cycle)) >= 1 ? cycle.nodes.filter(node=>node.role==='mystery').map(node=>node.nodeId) : [];
/** An unplayed stop on her current board that she can open now. */
const unplayedStopOpen=(cycle:LearningCycleRecordV2)=>currentBoardInstance(cycle).nodeIds.some(nodeId=>cycle.nodes.find(node=>node.nodeId===nodeId)?.state!=='completed'&&canonicalJourneyLaunchable(cycle,nodeId));
export function canonicalJourneyFrontier(cycle:LearningCycleRecordV2) {
  const definition = currentBoardInstance(cycle).definition;
  return definition ? journeyFrontier(definition,cycle.routeSelection?.choices ?? {},cycle.nodes.filter(node=>node.state==='completed').map(node=>node.nodeId),notReadyNodeIds(cycle),optionalNodeIds(cycle)) : undefined;
}

/** Stops left before this board ends and the FaceTime call is earned (owner, 2026-11-07). Only teaching and successor
 * boards earn the call, so a Discovery probe board, a legacy cycle or a finished board reports nothing. */
export function canonicalStopsLeft(cycle:LearningCycleRecordV2):number|undefined {
  const board = currentBoardInstance(cycle);
  if (!board.definition || !['teaching','successor'].includes(board.kind)) return undefined;
  return journeyStopsLeft(board.definition,cycle.routeSelection?.choices ?? {},cycle.nodes.filter(node=>node.state==='completed').map(node=>node.nodeId),notReadyNodeIds(cycle),optionalNodeIds(cycle));
}

// Prepared practice is selectable on any subject's teaching and successor boards (one pipeline, owner
// 2026-11-08: Reina's math board showed built stops as locked); the authored path remains a recommendation.
const allowsReadyActivitySelection = (cycle:LearningCycleRecordV2) => (cycle.domain === 'spelling' || cycle.domain === 'math')
  && ['teaching','successor'].includes(currentBoardInstance(cycle).kind);

/** A finished evidence batch does not end prepared spelling practice. */
export function isSpellingPracticeContinuation(cycle:LearningCycleRecordV2):boolean {
  return allowsReadyActivitySelection(cycle) && (BATCH_CLOSED_LIFECYCLES.has(cycle.lifecycle)
    || (cycle.lifecycle === 'blocked' && cycle.decisionHistory.some(decision => BATCH_CLOSED_LIFECYCLES.has(decision.fromLifecycle)
      && Date.parse(decision.createdAt) >= Date.parse(currentBoardInstance(cycle).publishedAt ?? cycle.createdAt))));
}

/** Undefined is the read-only legacy navigation contract, never permission. */
// Any-order practice never opens a Quest or Boss early: its authored path decides when it unlocks (2026-11-05).
const isEncounter = (node: LearningCycleNodeContract) => node.role === "quest" || node.role === "boss";

export function canonicalJourneyLaunchable(cycle:LearningCycleRecordV2, nodeId:string):boolean | undefined {
  if (currentBoardInstance(cycle).publishedAt === null) return false;
  const node = cycle.nodes.find(node=>node.nodeId===nodeId);
  if (node && unavailableActivityReason(node)) return false;
  const frontier = canonicalJourneyFrontier(cycle);
  if (!frontier) return undefined;
  return Boolean(node && currentBoardInstance(cycle).nodeIds.includes(nodeId) && node.artifactBinding?.validationStatus === 'passed'
    && ['ready','active','completed'].includes(node.state) && (node.state==='completed' || (allowsReadyActivitySelection(cycle) && !isEncounter(node)) || (!BATCH_CLOSED_LIFECYCLES.has(cycle.lifecycle) && frontier.activityNodeId===nodeId)));
}

export function assertJourneyChoiceAvailable(cycle:LearningCycleRecordV2,choiceId:string,optionId:string):void {
  const board=currentBoardInstance(cycle);
  const definition=board.definition;
  if(!definition)throw new Error('board_definition_missing');
  if(board.publishedAt === null)throw new Error('learning_board_not_published');
  if(BATCH_CLOSED_LIFECYCLES.has(cycle.lifecycle))throw new Error('learning_board_batch_closed');
  if(unfinishedActivityClosesChoices(allowsReadyActivitySelection(cycle),cycle.nodes.filter(node=>board.nodeIds.includes(node.nodeId)).map(node=>node.state)))throw new Error('journey_choice_activity_in_progress');
  const selections=cycle.routeSelection?.choices??{};
  const completed=cycle.nodes.filter(node=>node.state==='completed').map(node=>node.nodeId);
  journeyFrontier(definition,{...selections,[choiceId]:optionId},completed,notReadyNodeIds(cycle),optionalNodeIds(cycle));
  if(!journeyChoiceAvailable(definition,selections,completed,choiceId,notReadyNodeIds(cycle),allowsReadyActivitySelection(cycle),optionalNodeIds(cycle)))throw new Error('journey_choice_not_reached');
}

function normalizeAgencyNodeStates(cycle: LearningCycleRecordV2): void {
  if (currentBoardInstance(cycle).definition) return; // Artifact state is not navigation state.
  const experiment = cycle.agencyExperiment;
  if (!experiment) return;
  const knownIds = agencyNodeIds(experiment);
  const firstIncompleteShared = experiment.sharedNodeIds.find((nodeId) =>
    cycle.nodes.find((node) => node.nodeId === nodeId)?.state !== "completed");
  const selectedRoute = experiment.routes.find((route) => route.routeId === cycle.routeSelection?.selectedRouteId);
  const firstIncompleteSelected = selectedRoute?.nodeIds.find((nodeId) =>
    cycle.nodes.find((node) => node.nodeId === nodeId)?.state !== "completed");

  for (const node of cycle.nodes) {
    if (!knownIds.has(node.nodeId) || ["completed", "generating", "blocked"].includes(node.state)) continue;
    if (firstIncompleteShared) {
      node.state = node.nodeId === firstIncompleteShared ? "ready" : "locked";
      continue;
    }
    node.state = node.nodeId === firstIncompleteSelected ? "ready" : "locked";
  }
}

function atomicWrite(file: string, cycle: LearningCycleRecordV2): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(cycle, null, 2)}\n`, "utf8");
  fs.renameSync(temp, file);
}

function appendDecisionTrace(cycle: LearningCycleRecordV2, decision: LearningCycleDecision, opts: LearningCycleRepositoryOptions): void {
  const dir = path.join(
    resolveChildContextDir(cycle.childId, { rootDir: opts.rootDir }),
    "decision_traces",
  );
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${decision.createdAt.slice(0, 10)}.ndjson`);
  fs.appendFileSync(file, `${JSON.stringify({
    traceId: decision.decisionId,
    eventType: "theory_decision",
    evidenceRead: decision.evidenceIds,
    theoryUsed: cycle.academicTheory.theoryId,
    changeSummary: `${decision.fromLifecycle} -> ${decision.toLifecycle}`,
    reason: decision.reason,
    writesTo: [cyclePath(cycle.childId, cycle.homeworkId, opts)],
    createdAt: decision.createdAt,
  })}\n`, "utf8");
}

export function createLearningCycle(
  input: CreateLearningCycleInput,
  opts: LearningCycleRepositoryOptions = {},
): LearningCycleRecordV2 {
  const file = cyclePath(input.childId, input.homeworkId, opts);
  if (fs.existsSync(file)) {
    const existing = JSON.parse(fs.readFileSync(file, "utf8")) as { schemaVersion?: unknown };
    if (existing.schemaVersion === 2) throw new Error(`learning_cycle_already_exists:${input.homeworkId}`);
    const backup = `${file}.v1.backup`;
    if (fs.existsSync(backup)) throw new Error(`learning_cycle_legacy_backup_already_exists:${input.homeworkId}`);
    fs.renameSync(file, backup);
  }
  const at = nowIso(opts);
  const { initialLifecycle, boardDefinition: _definition, ...recordInput } = input;
  const cycle: LearningCycleRecordV2 = {
    schemaVersion: 2,
    revision: 1,
    ...recordInput,
    lifecycle: recordInput.boards?.length === 1 && recordInput.boards[0].publishedAt === null ? "board_generating" : initialLifecycle ?? "baseline_ready",
    evidence: { academic: [], engagement: [], companionObservations: [] },
    decisionHistory: [],
    evidenceSources: [],
    academicPredictions: structuredClone(recordInput.academicPredictions ?? []),
    assumptions: structuredClone(recordInput.assumptions ?? []),
    observations: [],
    predictionEvaluations: [],
    createdAt: at,
    updatedAt: at,
  };
  normalizeAgencyNodeStates(cycle);
  assertCycle(cycle);
  atomicWrite(file, cycle);
  bondLocksAtLockTime(null, cycle);
  return cycle;
}

export function getLearningCycle(
  childId: string,
  homeworkId: string,
  opts: LearningCycleRepositoryOptions = {},
): LearningCycleRecordV2 | null {
  const file = cyclePath(childId, homeworkId, opts);
  if (!fs.existsSync(file)) return null;
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { schemaVersion?: unknown };
  if (parsed.schemaVersion !== 2) return null;
  const cycle = hydrateLongitudinalFields(parsed as LearningCycleRecordV2);
  assertCycle(cycle);
  return cycle;
}

export function resetLearningCycleRuntimeEvidence(
  childId: string,
  homeworkId: string,
  opts: LearningCycleRepositoryOptions = {},
): { cycle: LearningCycleRecordV2; auditPath: string; previousHash: string; previousRevision: number } {
  const file = cyclePath(childId, homeworkId, opts);
  if (!fs.existsSync(file)) throw new Error(`learning_cycle_missing:${homeworkId}`);
  const raw = fs.readFileSync(file, "utf8");
  const previousHash = createHash("sha256").update(raw).digest("hex");
  const previous = getLearningCycle(childId, homeworkId, opts);
  if (!previous) throw new Error(`learning_cycle_missing:${homeworkId}`);
  const auditDir = path.join(path.dirname(file), "audit");
  const auditPath = path.join(
    auditDir,
    `${homeworkId}.runtime-r${previous.revision}.${previousHash.slice(0, 12)}.json`,
  );
  fs.mkdirSync(auditDir, { recursive: true });
  if (!fs.existsSync(auditPath)) fs.writeFileSync(auditPath, raw, { encoding: "utf8", flag: "wx" });

  const reset = structuredClone(previous);
  reset.revision = 1;
  reset.lifecycle = "baseline_ready";
  reset.evidence = { academic: [], engagement: [], companionObservations: [] };
  reset.decisionHistory = [];
  reset.observations = [];
  reset.predictionEvaluations = [];
  reset.routeSelection = undefined;
  for (const node of reset.nodes) {
    node.evidenceIds = [];
    node.state = "locked";
  }
  normalizeAgencyNodeStates(reset);
  if (!reset.agencyExperiment) {
    const firstBaseline = reset.nodes.find((node) => node.role === "baseline");
    if (firstBaseline) firstBaseline.state = "ready";
  }
  reset.updatedAt = nowIso(opts);
  assertCycle(reset);
  atomicWrite(file, reset);
  console.log(
    ` 🎮 [learning-cycle] [runtime-reset] [saved] child=${reset.childId} homework=${reset.homeworkId} priorRevision=${previous.revision} audit=${auditPath}`,
  );
  return { cycle: reset, auditPath, previousHash, previousRevision: previous.revision };
}

export function getLatestLearningCycle(
  childId: string,
  opts: LearningCycleRepositoryOptions = {},
): LearningCycleRecordV2 | null {
  const dir = path.dirname(cyclePath(childId, "placeholder", opts));
  if (!fs.existsSync(dir)) return null;
  const cycles = fs.readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => getLearningCycle(childId, file.replace(/\.json$/, ""), opts))
    .filter((cycle): cycle is LearningCycleRecordV2 => Boolean(cycle))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  return cycles[0] ?? null;
}

export function repairInvalidLearningCycleForReingestion(
  input: CreateLearningCycleInput,
  opts: LearningCycleRepositoryOptions = {},
): LearningCycleRecordV2 {
  const file = cyclePath(input.childId, input.homeworkId, opts);
  if (!fs.existsSync(file)) throw new Error(`learning_cycle_missing:${input.homeworkId}`);
  const raw = hydrateLongitudinalFields(JSON.parse(fs.readFileSync(file, "utf8")) as LearningCycleRecordV2);
  if (raw.schemaVersion !== 2 || raw.childId !== input.childId || raw.homeworkId !== input.homeworkId) {
    throw new Error("learning_cycle_reingestion_repair_identity_invalid");
  }
  try {
    assertCycle(raw);
    return raw;
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "learning_cycle_boss_progress_requires_quest_evidence") {
      throw error;
    }
  }

  const at = nowIso(opts);
  const previousById = new Map(raw.nodes.map((node) => [node.nodeId, node]));
  const repaired: LearningCycleRecordV2 = {
    ...raw,
    revision: raw.revision + 1,
    assignment: structuredClone(input.assignment),
    academicTheory: structuredClone(input.academicTheory),
    engagementTheory: structuredClone(input.engagementTheory),
    lifecycle: "baseline_ready",
    nodes: input.nodes.map((node) => ({
      ...structuredClone(node),
      evidenceIds: [...new Set([...node.evidenceIds, ...(previousById.get(node.nodeId)?.evidenceIds ?? [])])],
    })),
    updatedAt: at,
    decisionHistory: [...raw.decisionHistory, {
      decisionId: `${raw.homeworkId}:decision:r${raw.revision + 1}`,
      eventType: "plan_reconciled",
      reason: "Re-ingestion repaired an impossible historical Quest/Boss progression and restored evidence-gated locks.",
      evidenceIds: [
        ...raw.evidence.academic.map((item) => item.evidenceId),
        ...raw.evidence.engagement.map((item) => item.evidenceId),
      ],
      fromLifecycle: raw.lifecycle,
      toLifecycle: "baseline_ready",
      createdAt: at,
    }],
  };
  assertCycle(repaired);
  atomicWrite(file, repaired);
  appendDecisionTrace(repaired, repaired.decisionHistory.at(-1)!, opts);
  return repaired;
}

export function repairHistoricalLearningCycleBeforePlanning(
  childId: string,
  homeworkId: string,
  opts: LearningCycleRepositoryOptions = {},
): LearningCycleRecordV2 | null {
  const file = cyclePath(childId, homeworkId, opts);
  if (!fs.existsSync(file)) return null;
  const raw = hydrateLongitudinalFields(JSON.parse(fs.readFileSync(file, "utf8")) as LearningCycleRecordV2);
  try {
    assertCycle(raw);
    return raw;
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "learning_cycle_boss_progress_requires_quest_evidence") {
      throw error;
    }
  }
  const at = nowIso(opts);
  const repaired = structuredClone(raw);
  repaired.revision += 1;
  repaired.lifecycle = "baseline_ready";
  repaired.updatedAt = at;
  for (const node of repaired.nodes) {
    if (node.role !== "quest" && node.role !== "boss") continue;
    node.state = "locked";
    node.artifactBinding = null;
    node.generationPrompt = null;
  }
  const decision: LearningCycleDecision = {
    decisionId: `${repaired.homeworkId}:decision:r${repaired.revision}`,
    eventType: "plan_reconciled",
    reason: "Pre-planning migration restored evidence-gated Quest/Boss locks from an impossible historical state.",
    evidenceIds: [],
    fromLifecycle: raw.lifecycle,
    toLifecycle: "baseline_ready",
    createdAt: at,
  };
  repaired.decisionHistory.push(decision);
  assertCycle(repaired);
  atomicWrite(file, repaired);
  appendDecisionTrace(repaired, decision, opts);
  return repaired;
}

export function repairLatestHistoricalLearningCycleBeforePlanning(
  childId: string,
  opts: LearningCycleRepositoryOptions = {},
): LearningCycleRecordV2 | null {
  const dir = path.dirname(cyclePath(childId, "placeholder", opts));
  if (!fs.existsSync(dir)) return null;
  const candidates = fs.readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      const homeworkId = name.replace(/\.json$/, "");
      const file = path.join(dir, name);
      try {
        const cycle = JSON.parse(fs.readFileSync(file, "utf8")) as LearningCycleRecordV2;
        return { homeworkId, updatedAt: cycle.updatedAt ?? "" };
      } catch {
        return null;
      }
    })
    .filter((item): item is { homeworkId: string; updatedAt: string } => item !== null)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const latest = candidates[0];
  return latest ? repairHistoricalLearningCycleBeforePlanning(childId, latest.homeworkId, opts) : null;
}

function nodeOrThrow(cycle: LearningCycleRecordV2, nodeId: string, role?: LearningCycleNodeRole): LearningCycleNodeContract {
  const node = cycle.nodes.find((candidate) => candidate.nodeId === nodeId);
  if (!node) throw new Error(`learning_cycle_node_missing:${nodeId}`);
  if (role && node.role !== role) throw new Error(`learning_cycle_node_role_mismatch:${nodeId}:${role}`);
  return node;
}

function appendOutcomeEvidence(cycle: LearningCycleRecordV2, event: OutcomeEvidence): string[] {
  cycle.evidence.academic = uniqueEvidence([...cycle.evidence.academic, ...event.academicEvidence]);
  cycle.evidence.engagement = uniqueEvidence([...cycle.evidence.engagement, ...event.engagementEvidence]);
  cycle.evidence.companionObservations = uniqueEvidence([
    ...cycle.evidence.companionObservations,
    ...event.companionObservations,
  ]);
  return [...event.academicEvidence, ...event.engagementEvidence].map((item) => item.evidenceId);
}

function appendObservations(cycle: LearningCycleRecordV2, observations: LearningObservation[]): void {
  const known = new Set(cycle.observations.map((observation) => observation.observationId));
  const added = observations.filter((observation) => !known.has(observation.observationId)).map((observation) => structuredClone(observation));
  cycle.observations.push(...added);
  logRepsCounted(cycle, added);
}

function baselineFrontierComplete(cycle: LearningCycleRecordV2, completed: LearningCycleNodeContract): boolean {
  const authored = canonicalJourneyFrontier(cycle);
  if (authored) return authored.complete;
  if (cycle.agencyExperiment) {
    const selectedRoute = cycle.agencyExperiment.routes.find(
      (route) => route.routeId === cycle.routeSelection?.selectedRouteId,
    );
    if (!selectedRoute) return false;
    const requiredIds = [...cycle.agencyExperiment.sharedNodeIds, ...selectedRoute.nodeIds];
    return requiredIds.length > 0 && requiredIds.every((nodeId) =>
      cycle.nodes.find((node) => node.nodeId === nodeId)?.state === "completed");
  }
  const boardNodeIds = new Set(currentBoardInstance(cycle).nodeIds);
  const baselines = cycle.nodes.filter((node) => node.role === "baseline" && boardNodeIds.has(node.nodeId));
  const sameLegacyExperiment = baselines.filter((node) => node.experimentId === completed.experimentId);
  const frontier = completed.routeId
    ? baselines.filter((node) => node.routeId === completed.routeId)
    : sameLegacyExperiment.length > 1
      ? sameLegacyExperiment
      : baselines;
  return frontier.length > 0 && frontier.every((node) => node.state === "completed");
}

function prescriptionEvidence(items: LearningCycleMathItem[]) {
  return { itemRoles: Object.fromEntries(items.map(item => [item.id, item.lineage.measurementRole])), itemContracts: Object.fromEntries(items.map(item => [item.id, structuredClone(item)])) };
}

function prescriptionDesign(
  prescription: NextInstrumentPrescription,
): LearningCycleNodeContract["design"] {
  const design = {
    ...(prescription.stakesDesign ? { stakes: prescription.stakesDesign } : {}),
    ...(prescription.failureMode ? { failureMode: prescription.failureMode } : {}),
    ...(prescription.escalation ? { escalation: prescription.escalation } : {}),
    ...(prescription.mechanicSpec ? { mechanicSpec: prescription.mechanicSpec } : {}),
    ...(prescription.mathematicalHook ? { mathematicalHook: prescription.mathematicalHook } : {}),
  };
  return Object.keys(design).length > 0 ? design : undefined;
}

/**
 * The constraint footer appended after the Planner's own creator prompt. It
 * carries academic truth and evidence limits only — the things Sunny owns.
 * Evidence ids and standards citations used to dominate this text and consumed
 * Creator budget without helping anyone build anything.
 */
function generationPrompt(
  cycle: LearningCycleRecordV2,
  role: LearningCycleNodeRole,
  nodeId: string,
  evidenceIds: string[],
  reason: string,
  at: string,
): LearningCyclePrompt {
  const exposedItemIds = [...new Set(cycle.observations.map((observation) => observation.itemId).filter(Boolean))];
  return {
    promptId: `${nodeId}:prompt:r${cycle.revision + 1}`,
    createdFromEvidenceIds: evidenceIds,
    text: [
      `Assignment: ${cycle.assignment.title}.`,
      `Academic construct to preserve: ${cycle.academicTheory.hypothesis}`,
      role === "quest"
        ? "This node must test unseen transfer: change the context while preserving the construct."
        : role === "boss"
          ? "This node must test unseen synthesis: combine the construct in a context not practised before."
          : "This node is targeted support: practice and assisted success are practice evidence, never mastery.",
      exposedItemIds.length > 0
        ? `Author fresh items. These have already been seen and must not be reused verbatim: ${exposedItemIds.join(", ")}.`
        : "Author fresh items.",
      `Planner decision behind this node: ${reason}`,
      `Created at: ${at}.`,
    ].join(" "),
  };
}

/** After a board's evidence batch closes, unplayed nodes are not taken: never relocked, never new evidence. */
const BATCH_CLOSED_LIFECYCLES = new Set<LearningCycleLifecycle>([
  "baseline_evaluating", "baseline_generating", "quest_generating", "boss_generating",
  "quest_evaluating", "boss_evaluating", "awaiting_calibration", "complete",
]);

function slugId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "node";
}

/**
 * Re-point an earlier activity's built-in setup at a new node's questions: board 1's question and node
 * identities become the new ones, and words the Planner left out are dropped. Returns undefined when
 * the setup cannot be re-pointed cleanly, so that activity is built instead of reporting stale IDs.
 */
export function repointReusedSetup(source: LearningCycleNodeContract, nodeId: string, items: Array<{ id: string; wordId: string }>): Record<string, unknown> | undefined {
  const config = source.evidenceContract.nativeConfig;
  if (!config) return undefined;
  const newIdByWord = new Map(items.map((item) => [item.wordId, item.id]));
  const oldItems = Object.values(source.evidenceContract.spellingItems ?? {});
  // A built-in re-runs for its own words or fewer: its setup holds nothing for a new word.
  const oldWords = new Set(oldItems.map((item) => item.wordId));
  if (!items.length || items.some((item) => !oldWords.has(item.wordId))) return undefined;
  const idMap = new Map(oldItems.flatMap((item) => newIdByWord.has(item.wordId) ? [[item.id, newIdByWord.get(item.wordId)!] as const] : []));
  const dropped = new Set(oldItems.filter((item) => !newIdByWord.has(item.wordId)).map((item) => item.id));
  const DROP = Symbol("drop");
  // The old activity ID is re-pointed only inside compound IDs ("hw:activity:kind"); a bare value such as
  // a game type that happens to share the activity's name stays as it is.
  const escaped = source.nodeId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const compound = new RegExp(`(^|:)${escaped}(?=:)|(?<=:)${escaped}$`, "g");
  const repoint = (value: unknown): unknown => {
    if (typeof value === "string") return idMap.get(value) ?? (dropped.has(value) ? DROP : value === source.nodeId ? value : value.replace(compound, (_match, lead = "") => `${lead}${nodeId}`));
    if (Array.isArray(value)) return value.map(repoint).filter((entry) => entry !== DROP);
    if (!value || typeof value !== "object") return value;
    const entries = Object.entries(value).map(([key, entry]) => [key, repoint(entry)] as const);
    return entries.some(([, entry]) => entry === DROP) ? DROP : Object.fromEntries(entries);
  };
  const repointed = repoint(config);
  if (repointed === DROP || oldItems.some((item) => JSON.stringify(repointed).includes(item.id))) return undefined;
  // A re-run never shows a word the new board does not score: setups that carry spellings, not IDs, keep dropped words.
  const shown = JSON.stringify(repointed).toLocaleLowerCase("en-US");
  if (oldItems.some((item) => !newIdByWord.has(item.wordId) && new RegExp(`\\b${item.word.toLocaleLowerCase("en-US").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(shown))) return undefined;
  // A re-pointed setup must pass the same check the kiosk's config route applies, or it is built instead.
  try {
    if (source.implementationType === "visual-explainer") validateVisualLearnerArtifactConfig(repointed);
    if (source.implementationType === "letter-rush" && !validateLetterRushConfig(repointed).ok) return undefined;
    if (source.implementationType === "concept-check" && !validateActivityEngineConfig(repointed).ok) return undefined;
  } catch {
    return undefined;
  }
  return repointed as Record<string, unknown>;
}

/** Freeze one Planner-authored successor program as a new, unpublished board instance. */
function prepareSuccessorBoard(
  next: LearningCycleRecordV2,
  program: SuccessorProgram,
  input: { plannerDecisionId: string; evidenceIds: string[]; reason: string; at: string },
): LearningBoardInstance {
  const boards = boardsForWrite(next);
  if(boards.some(board=>board.publishedAt===null))throw new Error("learning_board_successor_already_preparing");
  next.boards = boards;
  const prefix = `${next.homeworkId}:b${boards.length + 1}`;
  const idFor = new Map(program.instruments.map((row) => [row.nodeId, `${prefix}:${slugId(row.nodeId)}`]));
  if (idFor.size !== program.instruments.length) throw new Error("learning_cycle_successor_duplicate_node_id");
  const mapIds = (ids: string[]) => ids.map((id) => {
    const mapped = idFor.get(id);
    if (!mapped) throw new Error(`learning_cycle_successor_route_node_missing:${id}`);
    return mapped;
  });
  const reference = inheritableArtworkNode(next.nodes);
  const savedSpellingItems = spellingAssignmentItems(next);
  // Naming an earlier built-in spelling activity is the Planner's order to re-launch it, not to rebuild it.
  // A checkpoint may only reuse a checkpoint activity, so a re-launched check never shows the answer.
  const nodes = program.instruments.map((prescription): LearningCycleNodeContract => {
    const nodeId = idFor.get(prescription.nodeId)!;
    const role: LearningCycleNodeRole = prescription.reward ? "mystery" : prescription.encounter ?? "baseline";
    // A reward break carries no words or problems: it is play, prepared as a built-in Mystery.
    const spelling = next.domain === "spelling" && !prescription.reward && !prescription.fixIt ? validateSpellingPrescription(prescription.spelling) : undefined;
    const spellingItems = spelling?.wordIds.map(wordId => {
      const source = savedSpellingItems.get(wordId);
      if (!source) throw new Error(`spelling_successor_word_unknown:${wordId}`);
      const previouslyExposed = next.observations.some(observation => observation.constructLinks.some(link => link.constructId === source.constructId));
      return {
        ...structuredClone(source),
        id: `${nodeId}:${source.wordId}`,
        lineage: { ...source.lineage, exposure: previouslyExposed ? "practiced" as const : source.lineage.exposure, measurementRole: spelling.measurementRole },
        response: { ...source.response, acceptedForms: [...source.response.acceptedForms], mode: spelling.responseMode },
      };
    });
    // A math step from the shared tools is a game built for her recorded problems (as at intake); a problem she
    // has answered before is no longer unseen, so it can never count as an unseen check.
    const mathItems = next.domain !== "spelling" && !prescription.reward && prescription.items
      ? prescription.items.map(item => ({ ...structuredClone(item), lineage: { ...item.lineage, exposure: next.observations.some(row => row.itemId === item.id) ? "practiced" as const : item.lineage.exposure } }))
      : undefined;
    const builtForHer = Boolean(mathItems && prescription.mechanic === "generated-game");
    const design = prescriptionDesign(prescription);
    // Decisions saved before the Planner named built-ins re-run the activity whose ID they repeated.
    // A game and mode from the menu is set up fresh for this step's words, the way the Teaching board sets it up.
    // A library game is served as it is: no menu setup and no built-in re-run behind it (owner, 2026-11-11).
    // Where a library game may stand is one rule (libraryGameForStep); a Quest or Boss may be new or familiar (FREE-01).
    const libraryGame = libraryGameForStep(prescription.libraryGame, role);
    const encounterStop = role === "quest" || role === "boss";
    // FREE-01: new vs familiar on a Quest or Boss is recorded so the trial can split them.
    if (encounterStop) console.log(` 🎮 [learning-board] [encounter] [lineage] node=${nodeId} role=${role} from=${libraryGame ? `library:${libraryGame}` : prescription.buildFrom ? `build_from:${prescription.buildFrom}` : spelling?.activity?.type ?? spelling?.builtInActivityId ?? "new"}`);
    const fresh = libraryGame ? undefined : spelling?.activity;
    let freshSetup: Record<string, unknown> | undefined, freshReady = Boolean(fresh);
    if (fresh) {
      try {
        freshSetup = fresh.type === "visual-explainer"
          ? spellingExplainerConfig({ homeworkId: next.homeworkId, nodeId, items: spellingItems ?? [], activityConfig: fresh.activityConfig, summary: input.reason, capturedAt: input.at })
          : spellingNativeConfig({ type: fresh.type, nodeId, items: spellingItems ?? [], wordRadarConfig: fresh.wordRadarConfig,
          activityConfig: fresh.type === "letter-rush" ? letterRushConfig({ mode: fresh.letterRushMode ?? "read-and-race", title: prescription.title, words: (spellingItems ?? []).map(item => item.word) }) : undefined });
      } catch (error) {
        freshReady = false;
        console.warn(` 🎮 [learning-board] [successor-fresh] [not-ready] node=${nodeId} activity=${fresh.id} reason=${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const candidate = next.domain === "spelling" && !fresh && !libraryGame ? findReusableBuiltIn(next, spelling?.builtInActivityId ?? prescription.nodeId, spelling?.measurementRole) : undefined;
    const reusedSetup = candidate?.evidenceContract.nativeConfig ? repointReusedSetup(candidate, nodeId, spellingItems ?? []) : undefined;
    const source = candidate && (candidate.evidenceContract.nativeConfig ? reusedSetup : sameWordSet(candidate, spellingItems ?? [])) ? candidate : undefined;
    if (candidate && !source) console.warn(` 🎮 [learning-board] [successor-reuse] [not-reusable] node=${nodeId} from=${candidate.nodeId} reason=setup_cannot_be_repointed`);
    if (source) adoptBuiltInAnswerForms(source, spellingItems ?? []);
    const prompt = generationPrompt(next, role, nodeId, input.evidenceIds, input.reason, input.at);
    prompt.text = [prescription.creatorPrompt, prompt.text].filter(Boolean).join(" ");
    return {
      nodeId,
      role,
      title: prescription.title,
      state: "generating",
      academicTarget: { domain: next.domain, skill: prescription.academicTarget, targets: spellingItems?.map(item => item.word) ?? (builtForHer ? mathItems!.map(item => item.prompt) : []) },
      algorithmOwner: role === "baseline" ? "ai_tutor" : role === "mystery" ? "activity-affinity" : "mastery-gating",
      theoryId: next.academicTheory.theoryId,
      experimentId: `${prefix}:${role}:${slugId(prescription.nodeId)}`,
      mechanic: prescription.mechanic,
      ...(prescription.reward ? { implementationType: "mystery" as LearningCycleNodeContract["implementationType"] }
        // No implementationType: the stop launches as its role (Quest/Boss, or an ordinary step for the Classroom), served from where bindGeneratedHtml writes it.
        : libraryGame ? { libraryGame, ...(prescription.fixIt ? { fixIt: { ...prescription.fixIt } } : {}) }
        : source ? { implementationType: source.implementationType, reusedFrom: source.nodeId } : fresh && freshReady ? { implementationType: fresh.type as LearningCycleNodeContract["implementationType"] }
        : builtForHer || (encounterStop && spellingItems?.length) ? { implementationType: "generated-game" as LearningCycleNodeContract["implementationType"] } : {}),
      theme: prescription.theme,
      ...(design ? { design } : {}),
      openingScreen: { title: prescription.title, purpose: prescription.openingPurpose },
      ...(prescription.creatureEncounter ? { creatureEncounter: { reason: prescription.creatureEncounter.reason, itemIds: (spellingItems ?? []).map(item => item.id) } } : {}),
      ...(prescription.focus ? { focus: prescription.focus } : {}),
      ...(prescription.buildFrom ? { buildFrom: prescription.buildFrom } : {}),
      ...(prescription.buildFrom && prescription.repairChange ? { repairChange: prescription.repairChange } : {}),
      generationPrompt: prompt,
      ...(role === "mystery" ? {} : { prediction: {
        claim: `This ${role === "baseline" ? "support instrument" : role} follows the Planner decision: ${input.reason}`,
        createdAt: input.at,
        evidenceLimit: role === "baseline" ? "practice_only" as const : "provisional_transfer" as const,
      } }),
      artifactBinding: null,
      // A stop with its own picture prompt waits for its picture (BUGS.md 2026-11-13: borrowed icons were marked
      // ready, so nothing ever painted them); the borrowed look shows until then.
      artwork: (role === "baseline" || role === "mystery") && reference?.artwork.localPath
        ? { status: prescription.picture ? "placeholder" : "ready", localPath: reference.artwork.localPath, prompt: prescription.picture ?? null }
        : { status: "placeholder", localPath: `/generated/adventure-board-demo/${role === "boss" ? "boss" : "quest"}.jpeg`, prompt: prescription.picture ?? null },
      sfxContract: ["interaction", "recovery", "progress", "completion"],
      companionContract: { events: ["completion", "frustration"] },
      evidenceContract: {
        academic: role !== "mystery" && !prescription.fixIt, engagement: true, companionObservations: true,
        ...(mathItems && role !== "mystery" ? prescriptionEvidence(mathItems) : {}),
        ...(spellingItems ? {
          spellingItems: Object.fromEntries(spellingItems.map(item => [item.id, item])),
          itemRoles: Object.fromEntries(spellingItems.map(item => [item.id, item.lineage.measurementRole])),
        } : {}),
        ...(source && reusedSetup ? { nativeConfig: reusedSetup } : freshSetup ? { nativeConfig: freshSetup } : {}),
      },
      evidenceIds: [],
    };
  });
  if (!program.boardDefinition) throw new Error('board_definition_missing:successor');
  const definition = structuredClone(program.boardDefinition);
  definition.portals = definition.portals.map(portal => portal.activityNodeId ? {...portal,activityNodeId:mapIds([portal.activityNodeId])[0]} : portal);
  next.nodes.push(...nodes);
  const board = publishBoardInstance(next, {
    kind: "successor",
    predecessorBoardId: currentBoardInstance(next).boardId,
    plannerDecisionId: input.plannerDecisionId,
    evidenceIds: input.evidenceIds,
    nodeIds: nodes.map((node) => node.nodeId),
    definition,
    publishedAt: null,
  });
  next.boards = [...boards, board];
  return board;
}

/** Publish a preparing board once every node is implemented and verified. Never opens a node. */
function publishPreparedBoardIfComplete(next: LearningCycleRecordV2, at: string): LearningBoardInstance | undefined {
  const board = preparingBoardInstance(next);
  if (!board) return undefined;
  const nodes = next.nodes.filter((node) => board.nodeIds.includes(node.nodeId));
  if (nodes.some((node) => !node.notReadyReason && (node.state === "generating" || node.state === "blocked" || node.artifactBinding?.validationStatus !== "passed"))) return undefined;
  next.boards = next.boards!.map((candidate) => candidate.boardId === board.boardId ? { ...candidate, publishedAt: at } : candidate);
  next.agencyExperiment = board.agencyExperiment ? structuredClone(board.agencyExperiment) : undefined;
  next.routeSelection = undefined;
  const encounter = nodes.find((node) => node.role === "quest" || node.role === "boss")?.role;
  next.lifecycle = encounter === "quest" ? "quest_ready" : encounter === "boss" ? "boss_ready" : board.kind === "teaching" ? "board_ready" : "baseline_ready";
  normalizeAgencyNodeStates(next);
  console.log(` 🎮 [learning-board] [published] [${board.boardId}] kind=${board.kind} lifecycle=${next.lifecycle}`);
  return board;
}

/** Today's goal the Planner set with a Teaching board or an intake, recorded once per board (subject doors, 2026-12-01). */
export function lockDailyGoal(childId: string, homeworkId: string, order: DailyGoalOrder, stage: "teaching" | "math-intake" | "spelling-intake", opts: LearningCycleRepositoryOptions = {}): LearningCycleRecordV2 | null {
  // A goal never holds back her board: a failure is logged and the board goes on without an arch.
  try {
    const cycle = getLearningCycle(childId, homeworkId, opts);
    if (!cycle) throw new Error(`learning_cycle_missing:${homeworkId}`);
    const goalId = `${homeworkId}:goal:${stage}`;
    if (cycle.dailyGoals?.some((goal) => goal.goalId === goalId)) return null;
    const { goals: [goal, ...days], plan } = goalsFromOrder({ childId, homeworkId, goalId, domain: cycle.domain, stage, order, at: nowIso(opts) });
    // One save for today's goal, the planned days and the plan: none is recorded without the others.
    const locked = transitionLatestLearningCycle(childId, homeworkId, { type: "daily_goal_set", goal, ...(plan ? { planned: { goals: days, plan } } : {}) }, opts);
    for (const row of [goal, ...(plan ? days : [])]) logDailyGoal(childId, row);
    if (plan) logTestPlan(childId, homeworkId, plan);
    return locked;
  } catch (error) {
    console.error(` 🎮 [subject-door] [goal] [not-recorded] child=${childId} homework=${homeworkId} stage=${stage} reason=${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Locks code's baseline school-test forecast now (2026-11-13: Reina's math test is Monday, and a week with no new
 * decision would leave her grade nothing to compare with). No model call; the Planner's forecast comes with decisions.
 */
export function lockBaselineSchoolForecast(childId: string, homeworkId: string, opts: LearningCycleRepositoryOptions = {}): LearningCycleRecordV2 {
  const locked = transitionLatestLearningCycle(childId, homeworkId, { type: "school_forecast_locked" }, opts);
  console.log(` 🎮 [school-forecast] [baseline] [locked] child=${childId} homework=${homeworkId} forecasts=${locked.schoolForecasts?.length ?? 0}`);
  return locked;
}

const STUCK_FINISHED_LIFECYCLES = new Set<LearningCycleRecordV2["lifecycle"]>(["baseline_ready", "baseline_active", "quest_ready", "boss_ready"]);

/**
 * A published board whose route is all done but still says ready is closed, so the next board gets made
 * (BUGS.md 2026-11-13: Ila played both sides of a fork by tapping the stops, never the fork, and was left on a
 * finished map). Run at startup before the successor resume; returns the cycle as it now stands.
 * A board with an unplayed stop she can still open is never closed by a restart (REL-04).
 */
export function closeStuckFinishedBoard(childId: string, homeworkId: string, opts: LearningCycleRepositoryOptions = {}): LearningCycleRecordV2 | null {
  const cycle = getLearningCycle(childId, homeworkId, opts);
  if (!cycle?.boards || !STUCK_FINISHED_LIFECYCLES.has(cycle.lifecycle) || !currentBoardInstance(cycle).publishedAt || !canonicalJourneyFrontier(cycle)?.complete) return cycle;
  if (unplayedStopOpen(cycle)) {
    console.log(` 🎮 [learning-board] [finished-board] [kept-open] child=${childId} homework=${homeworkId} board=${currentBoardInstance(cycle).boardId} reason=unplayed_stop_playable`);
    return cycle;
  }
  const closed = transitionLearningCycle(childId, homeworkId, cycle.revision, { type: "finished_board_closed" }, opts);
  console.log(` 🎮 [learning-board] [finished-board] [closed] child=${childId} homework=${homeworkId} board=${currentBoardInstance(cycle).boardId} lifecycle=${closed.lifecycle}`);
  return closed;
}

/** A next-board stop may borrow an earlier stop's look, but a picture painted for one stop stays on that stop. */
export function inheritableArtworkNode<T extends { artwork: { localPath: string | null } }>(nodes: T[]): T | undefined {
  return [...nodes].reverse().find((node) => node.artwork.localPath && !node.artwork.localPath.startsWith("/generated/adventure-board/"));
}

/** Side facts arrive while she plays, so a write that lost the race to her answers reads the cycle again; bounded. */
export function transitionLatestLearningCycle(childId: string, homeworkId: string, event: LearningCycleEvent, opts: LearningCycleRepositoryOptions = {}): LearningCycleRecordV2 {
  for (let attempt = 1; ; attempt += 1) {
    const cycle = getLearningCycle(childId, homeworkId, opts);
    if (!cycle) throw new Error(`learning_cycle_missing:${homeworkId}`);
    try {
      return transitionLearningCycle(childId, homeworkId, cycle.revision, event, opts);
    } catch (error) {
      if (attempt >= 5 || !String(error).includes("learning_cycle_revision_conflict")) throw error;
    }
  }
}

export function savePaintedNodeArtwork(childId: string, homeworkId: string, nodeId: string, localPath: string, opts: LearningCycleRepositoryOptions = {}): void {
  if (getLearningCycle(childId, homeworkId, opts)?.nodes.find((node) => node.nodeId === nodeId)?.artwork.localPath === localPath) return;
  transitionLatestLearningCycle(childId, homeworkId, { type: "node_artwork_saved", nodeId, localPath }, opts);
}

export function transitionLearningCycle(
  childId: string,
  homeworkId: string,
  expectedVersion: number,
  event: LearningCycleEvent,
  opts: LearningCycleRepositoryOptions = {},
): LearningCycleRecordV2 {
  const current = getLearningCycle(childId, homeworkId, opts);
  if (!current) throw new Error(`learning_cycle_missing:${homeworkId}`);
  if (current.revision !== expectedVersion) {
    throw new Error(`learning_cycle_revision_conflict:expected=${expectedVersion}:actual=${current.revision}`);
  }
  const next = structuredClone(current);
  const at = nowIso(opts);
  const fromLifecycle = current.lifecycle;
  let reason = "";
  let nextAction: string | undefined;
  let status: LearningTheoryDecisionStatus | undefined;
  let evidenceIds: string[] = [];

  if (event.type === "evaluation_started") {
    const evaluation = nodeOrThrow(next, event.evaluationId, "evaluation");
    if (current.lifecycle !== "evaluation_ready" && current.lifecycle !== "evaluation_active") throw new Error("learning_cycle_evaluation_not_ready");
    if (canonicalJourneyLaunchable(next,evaluation.nodeId) === false) throw new Error("learning_cycle_node_not_launchable");
    evaluation.state = "active";
    next.lifecycle = "evaluation_active";
    next.adaptiveGeneration = { evaluationId: event.evaluationId };
    reason = "Independent Discovery evaluation started.";
  } else if (event.type === "evaluation_attempted") {
    const evaluation = nodeOrThrow(next, event.evaluationId, "evaluation");
    if (current.lifecycle !== "evaluation_active" && current.lifecycle !== "evaluation_ready") {
      throw new Error("learning_cycle_evaluation_not_active");
    }
    if (canonicalJourneyLaunchable(next,evaluation.nodeId) === false) throw new Error("learning_cycle_node_not_launchable");
    if (evaluation.state === "ready") evaluation.state = "active";
    evidenceIds = appendOutcomeEvidence(next, event);
    appendObservations(next, event.observations);
    next.lifecycle = "evaluation_active";
    reason = "Independent Discovery observation recorded without interpretation.";
  } else if (event.type === "evaluation_completed") {
    const evaluation = nodeOrThrow(next, event.evaluationId, "evaluation");
    if (evaluation.state === "completed") {
      console.log(` 🎮 [learning-cycle] [evaluation-completion] [reused] child=${childId} homework=${homeworkId} evaluation=${event.evaluationId}`);
      return current;
    }
    // Contract 54: a Discovery the Planner chose to check no words on completes with no answers; any other needs one.
    const checksNone = evaluation.evidenceContract.discoveryItemIds?.length === 0;
    if (!checksNone && !next.observations.some((observation) => observation.sourceId === `evaluation:${event.evaluationId}`)) {
      throw new Error("learning_cycle_evaluation_evidence_missing");
    }
    evaluation.state = "completed";
    evidenceIds = next.observations
      .filter((observation) => observation.sourceId === `evaluation:${event.evaluationId}`)
      .map((observation) => observation.observationId);
    evaluation.evidenceIds = [...new Set([...evaluation.evidenceIds, ...evidenceIds])];
    const allEvaluationNodesComplete = canonicalJourneyFrontier(next)?.complete ?? next.nodes
      .filter((node) => node.role === "evaluation")
      .every((node) => node.state === "completed");
    next.lifecycle = allEvaluationNodesComplete ? "evidence_ready" : "evaluation_active";
    next.adaptiveGeneration = {
      ...(next.adaptiveGeneration ?? { evaluationId: event.evaluationId }),
      evaluationId: event.evaluationId,
      ...(allEvaluationNodesComplete ? { evaluationCompletedAt: event.completedAt } : {}),
    };
    reason = allEvaluationNodesComplete
      ? "Probe Board evidence is ready for one targeted Planner program."
      : "One Probe Board activity completed; the chapter remains active.";
  } else if (event.type === "targeted_planning_started") {
    if (current.lifecycle !== "evidence_ready") throw new Error("learning_cycle_discovery_evidence_not_ready");
    next.lifecycle = "targeted_planning";
    reason = "Planner is authoring the targeted program from committed Discovery evidence.";
    evidenceIds = next.observations.map((observation) => observation.observationId);
  } else if (event.type === "board_design_started") {
    if (current.lifecycle !== "targeted_planning") throw new Error("learning_cycle_targeted_program_not_ready");
    next.lifecycle = "board_designing";
    next.adaptiveGeneration = {
      ...(next.adaptiveGeneration ?? { evaluationId: "unknown" }),
      programHash: event.programHash,
    };
    reason = "Experience Creator is designing the coherent targeted board.";
  } else if (event.type === "targeted_board_revealed") {
    if (current.lifecycle !== "board_designing") throw new Error("learning_cycle_board_design_not_ready");
    const completedEvaluations = next.nodes.filter((node) => node.role === "evaluation");
    if (!completedEvaluations.length || !(canonicalJourneyFrontier(next)?.complete ?? completedEvaluations.every((node) => node.state === "completed"))) {
      throw new Error("learning_cycle_completed_evaluation_missing");
    }
    next.boards = boardsForWrite(next);
    if(event.nodes.some(node=>node.role==='quest'||node.role==='boss'))throw new Error('planner_encounter_not_authorized');
    const teachingNodes = event.nodes.map(node=>({...structuredClone(node),state:node.notReadyReason ? 'blocked' as const : 'generating' as const,artifactBinding:null}));
    next.nodes = [...next.nodes, ...teachingNodes];
    next.academicTheory = structuredClone(event.academicTheory);
    next.academicPredictions = structuredClone(event.academicPredictions);
    next.assumptions = structuredClone(event.assumptions);
    next.boards = [...next.boards, publishBoardInstance(next, {
      kind: "teaching",
      ...(event.boardDefinition ? {definition:event.boardDefinition}:{}),
      predecessorBoardId: currentBoardInstance(next).boardId,
      plannerDecisionId: `${next.homeworkId}:decision:r${current.revision + 1}`,
      evidenceIds: next.observations.map((observation) => observation.observationId),
      nodeIds: teachingNodes.map((node) => node.nodeId),
      ...(event.agencyExperiment ? { agencyExperiment: structuredClone(event.agencyExperiment) } : {}),
      publishedAt: null,
    })];
    next.lifecycle = "board_generating";
    next.adaptiveGeneration = {
      ...(next.adaptiveGeneration ?? { evaluationId: completedEvaluations.at(-1)!.nodeId }),
      programHash: event.programHash,
      designHash: event.designHash,
    };
    reason = "The coherent targeted map is frozen; it publishes once every node artifact is verified.";
    evidenceIds = next.observations.map((observation) => observation.observationId);
  } else if (event.type === "daily_goal_set") {
    if (next.dailyGoals?.some((goal) => goal.goalId === event.goal.goalId)) throw new Error(`learning_cycle_daily_goal_exists:${event.goal.goalId}`);
    next.dailyGoals = [...(next.dailyGoals ?? []), structuredClone(event.goal), ...structuredClone(event.planned?.goals ?? [])];
    if (event.planned) next.testPlans = [...(next.testPlans ?? []), structuredClone(event.planned.plan)];
    reason = `The Planner set today's ${event.goal.domain} goal: ${event.goal.reps} of her own right answers. ${event.goal.why}${event.planned
      ? ` Its plan to the ${event.planned.plan.testDate} test: ${event.planned.plan.repsToPass} of her own right answers to pass, score ${event.planned.plan.testScore.min}-${event.planned.plan.testScore.max}.` : ""}`;
  } else if (event.type === "school_forecast_locked") {
    next.schoolForecasts = [...(next.schoolForecasts ?? []), ...schoolForecastPredictions(next, undefined, at)];
    reason = "Code's baseline school-test forecast was locked between decisions; nothing about her learning changed.";
  } else if (event.type === "finished_board_closed") {
    if (!STUCK_FINISHED_LIFECYCLES.has(next.lifecycle) || !canonicalJourneyFrontier(next)?.complete) throw new Error("learning_cycle_board_not_finished");
    const boardNodeIds = new Set(currentBoardInstance(next).nodeIds);
    const completedRoles = next.nodes.filter(candidate => boardNodeIds.has(candidate.nodeId) && candidate.state === "completed").map(candidate => candidate.role);
    next.lifecycle = completedRoles.includes("boss") ? "boss_evaluating" : completedRoles.includes("quest") ? "quest_evaluating" : "baseline_evaluating";
    reason = "Every stop on one route of this board was done but it never closed (fork never tapped); one Planner decision is required.";
  } else if (event.type === "node_artwork_saved") {
    assertLocalPath(event.localPath, "artwork_path");
    const node = next.nodes.find((row) => row.nodeId === event.nodeId);
    if (!node) throw new Error(`learning_cycle_node_missing:${event.nodeId}`);
    node.artwork = { ...node.artwork, status: "ready", localPath: event.localPath };
    reason = "A stop's own picture was painted; only its look changed.";
  } else if (event.type === "engagement_noted") {
    next.evidence.engagement = uniqueEvidence([...next.evidence.engagement, { evidenceId: event.evidenceId, summary: event.summary }]);
    evidenceIds = [event.evidenceId];
    reason = "An engagement fact was noted; nothing about her learning changed.";
  } else if (event.type === "plan_reconciled") {
    if (event.boardDefinition && !current.boards?.some(board=>board.definition)) throw new Error('historical_board_replacement_requires_new_instance');
    if (event.boardDefinition && JSON.stringify(event.boardDefinition)!==JSON.stringify(preparingBoardInstance(current)?.definition??currentBoardInstance(current).definition)) throw new Error('learning_board_definition_reconciliation_forbidden');
    const adaptiveDiscoveryCycle = Boolean(next.adaptiveGeneration)
      || next.nodes.some((node) => node.role === "evaluation");
    const previousById = new Map(next.nodes.map((node) => [node.nodeId, node]));
    if (event.academicPredictions) {
      const priorById = new Map(next.academicPredictions.map((prediction) => [prediction.predictionId, prediction]));
      next.academicPredictions = event.academicPredictions.map((prediction) =>
        structuredClone(priorById.get(prediction.predictionId) ?? prediction));
    }
    if (event.assumptions) {
      const priorById = new Map(next.assumptions.map((assumption) => [assumption.assumptionId, assumption]));
      next.assumptions = event.assumptions.map((assumption) =>
        structuredClone(priorById.get(assumption.assumptionId) ?? assumption));
    }
    next.assignment = structuredClone(event.assignment);
    if (!adaptiveDiscoveryCycle) {
      next.academicTheory = structuredClone(event.academicTheory);
      next.engagementTheory = structuredClone(event.engagementTheory);
    }
    next.agencyExperiment = event.agencyExperiment
      ? structuredClone(event.agencyExperiment)
      : next.agencyExperiment;
    const reconciledNodes = event.nodes.map((planned) => {
      const previous = previousById.get(planned.nodeId);
      if (!previous) return structuredClone(planned);
      return {
        ...structuredClone(planned),
        ...(adaptiveDiscoveryCycle ? {
          state: previous.state,
          artifactBinding: previous.artifactBinding,
          artwork: previous.artwork,
        } : {}),
        evidenceIds: [...new Set([...planned.evidenceIds, ...previous.evidenceIds])],
      };
    });
    next.nodes = adaptiveDiscoveryCycle
      ? [
          ...next.nodes.filter((node) => node.role === "evaluation" && !reconciledNodes.some((candidate) => candidate.nodeId === node.nodeId)),
          ...reconciledNodes,
        ]
      : reconciledNodes;
    if (!adaptiveDiscoveryCycle) {
      next.lifecycle = "baseline_ready";
      normalizeAgencyNodeStates(next);
    }
    reason = event.reason;
  } else if (event.type === "journey_choice_selected") {
    assertJourneyChoiceAvailable(current,event.choiceId,event.optionId);
    const priorChoices = next.routeSelection?.choices ?? {};
    const selections = {...priorChoices,[event.choiceId]:event.optionId};
    const previousRouteId = next.routeSelection?.selectedRouteId;
    const routeId = `${event.choiceId}=${event.optionId}`;
    next.routeSelection = {choices:selections,experimentId:event.choiceId,selectedRouteId:routeId,selectedAt:at,choiceEventId:event.choiceEventId,
      history:[...(next.routeSelection?.history ?? []),{routeId,selectedAt:at,choiceEventId:event.choiceEventId,...(previousRouteId ? {switchedFromRouteId:previousRouteId}: {})}]};
    if (!['evaluation_ready','evaluation_active','quest_ready','quest_active','boss_ready'].includes(current.lifecycle)) next.lifecycle = 'baseline_active';
    evidenceIds = [event.choiceEventId];
    reason = `Child selected ${event.choiceId}: ${event.optionId}; completed instruments preserved.`;
    console.log(` 🎮 [journey] [choice-selected] [${event.choiceId}:${event.optionId}]`);
  } else if (event.type === "route_selected") {
    if (BATCH_CLOSED_LIFECYCLES.has(current.lifecycle)) throw new Error(`learning_board_batch_closed:${event.routeId}`);
    const experiment = next.agencyExperiment;
    if (!experiment || experiment.experimentId !== event.experimentId) {
      throw new Error(`learning_cycle_agency_experiment_missing:${event.experimentId}`);
    }
    const route = experiment.routes.find((candidate) => candidate.routeId === event.routeId);
    if (!route) throw new Error(`learning_cycle_agency_route_missing:${event.routeId}`);
    const sharedComplete = experiment.sharedNodeIds.every((nodeId) =>
      next.nodes.find((node) => node.nodeId === nodeId)?.state === "completed");
    if (!sharedComplete) throw new Error("learning_cycle_route_choice_not_ready");
    const previousRouteId = next.routeSelection?.selectedRouteId;
    const previousRouteCompleted = previousRouteId
      ? experiment.routes.find((candidate) => candidate.routeId === previousRouteId)?.nodeIds.every((nodeId) =>
          next.nodes.find((node) => node.nodeId === nodeId)?.state === "completed") === true
      : false;
    if (previousRouteCompleted) throw new Error("learning_cycle_route_choice_finalized");
    const historyEntry = {
      routeId: route.routeId,
      selectedAt: at,
      choiceEventId: event.choiceEventId,
      ...(previousRouteId && previousRouteId !== route.routeId
        ? { switchedFromRouteId: previousRouteId }
        : {}),
    };
    next.routeSelection = {
      experimentId: experiment.experimentId,
      selectedRouteId: route.routeId,
      selectedAt: at,
      choiceEventId: event.choiceEventId,
      history: [...(next.routeSelection?.history ?? []), historyEntry],
    };
    normalizeAgencyNodeStates(next);
    // A route on a Quest/Boss board is navigation; it never rewinds the encounter lifecycle.
    if (!["quest_ready", "quest_active", "boss_ready"].includes(current.lifecycle)) next.lifecycle = "baseline_active";
    reason = previousRouteId && previousRouteId !== route.routeId
      ? `Child switched the active agency route from ${previousRouteId} to ${route.routeId}.`
      : `Child selected agency route ${route.routeId}.`;
    evidenceIds = [event.choiceEventId];
  } else if (event.type === "instrument_observed") {
    const node = nodeOrThrow(next, event.nodeId);
    const owner = next.boards ? boardOwningNode(next, node.nodeId) : undefined;
    if (owner && owner.publishedAt === null) throw new Error(`learning_board_not_published:${node.nodeId}`);
    if (owner && owner.boardId !== currentBoardInstance(next).boardId) throw new Error(`learning_board_read_only:${node.nodeId}`);
    const practiceContinuation = isSpellingPracticeContinuation(current);
    const replay = node.state === "completed" || practiceContinuation;
    if (canonicalJourneyLaunchable(next,node.nodeId) === false) throw new Error(`learning_cycle_node_not_launchable:${node.nodeId}`);
    if (!replay && BATCH_CLOSED_LIFECYCLES.has(current.lifecycle)) throw new Error(`learning_board_batch_closed:${node.nodeId}`);
    if (node.role === "quest" || node.role === "boss") {
      if (!node.artifactBinding || node.artifactBinding.validationStatus !== "passed") {
        throw new Error(`learning_cycle_${node.role}_artifact_not_ready`);
      }
    }
    evidenceIds = appendOutcomeEvidence(next, event);
    appendObservations(next, practiceContinuation ? event.observations.map(observation => ({...observation, provenance:"practice" as const,
      confounds:[...observation.confounds.filter(value=>!value.startsWith("measurement_role:") && value!=="post_board_practice"),"measurement_role:practice","post_board_practice"]})) : event.observations);
    if (event.completed === false) {
      if (!replay) node.state = "active";
      reason = replay ? "Replay item captured as practice; completed instrument remains closed." : "Factual item response captured; instrument remains incomplete.";
    } else {
    node.state = "completed";
    node.evidenceIds = uniqueEvidence([
      ...node.evidenceIds.map((evidenceId) => ({ evidenceId, summary: evidenceId })),
      ...event.academicEvidence,
      ...event.engagementEvidence,
      ...event.companionObservations,
    ]).map((item) => item.evidenceId);
    const boardNodeIds = new Set(currentBoardInstance(next).nodeIds);
    const encounterBoard = Boolean(next.boards) && next.nodes.some((candidate) =>
      boardNodeIds.has(candidate.nodeId) && (candidate.role === "quest" || candidate.role === "boss"));
    const authored = canonicalJourneyFrontier(next);
    if (!replay && authored) {
      if (authored.complete) {
        const completedRoles = next.nodes.filter(candidate=>boardNodeIds.has(candidate.nodeId)&&candidate.state==='completed').map(candidate=>candidate.role);
        next.lifecycle = completedRoles.includes('boss') ? 'boss_evaluating' : completedRoles.includes('quest') ? 'quest_evaluating' : 'baseline_evaluating';
      }
    } else     if (!replay && node.role === "baseline" && encounterBoard) {
      // A Quest or Boss board closes its evidence batch on the encounter itself.
      normalizeAgencyNodeStates(next);
    } else if (!replay && node.role === "baseline") {
      const frontierComplete = baselineFrontierComplete(next, node);
      normalizeAgencyNodeStates(next);
      next.lifecycle = frontierComplete ? "baseline_evaluating" : "baseline_active";
    } else if (!replay && node.role === "quest") {
      next.lifecycle = "quest_evaluating";
    } else if (!replay && node.role === "boss") {
      next.lifecycle = "boss_evaluating";
    }
    reason = replay ? `${node.title} replay recorded as practice; current learning path preserved.`
      : `${node.title} factual scorecard recorded; one Planner decision is required.`;
    nextAction = replay ? "Continue the current learning path."
      : "Evaluate the preregistered prediction against this evidence.";
    }
  } else if (event.type === "prediction_evaluations_recorded") {
    const known = new Set(next.predictionEvaluations.map((evaluation) => evaluation.evaluationId));
    const fresh = event.evaluations.filter((evaluation) => !known.has(evaluation.evaluationId));
    next.predictionEvaluations.push(...fresh.map((evaluation) => structuredClone(evaluation)));
    evidenceIds = fresh.flatMap((evaluation) => evaluation.observationIds);
    reason = `Recorded ${fresh.length} idempotent prediction evaluation${fresh.length === 1 ? "" : "s"}.`;
    nextAction = "Give the evaluations to the existing progression Planner.";
  } else if (event.type === "board_preparation_checked") {
    publishPreparedBoardIfComplete(next, at);
    reason = "Checked verified activity readiness independently of canvas diagnostics.";
  } else if (event.type === "board_canvas_verified") {
    const board = next.boards?.find(candidate => candidate.boardId === event.boardId);
    if (!board?.definition || event.proof.definitionHash !== createHash('sha256').update(JSON.stringify(board.definition)).digest('hex')) throw new Error('board_canvas_proof_mismatch');
    if (!event.proof.rendererHash || !['1280x720','768x1024'].every(size => event.proof.viewports.includes(size)) || event.proof.screenshots.length < 2) throw new Error('board_canvas_proof_incomplete');
    next.canvasVerifications = {...next.canvasVerifications, [board.boardId]: structuredClone(event.proof)};
    publishPreparedBoardIfComplete(next, at);
    reason = `Rendered canvas verified for ${board.boardId}.`;
  } else if (event.type === "artifact_bound") {
    const node = nodeOrThrow(next, event.nodeId);
    if (event.artifact.validationStatus !== "passed") throw new Error("learning_cycle_artifact_validation_failed");
    assertLocalPath(event.artifact.localArtifactPath, "artifact_path");
    assertLocalPath(event.artifact.localArtworkPath, "artwork_path");
    // Binding a Not ready portal is an in-place repair: it changes only that portal, never the board's lifecycle.
    const repair = Boolean(node.notReadyReason);
    delete node.notReadyReason;
    node.artifactBinding = event.artifact;
    // A stop's library picture stays when its game is bound later (BUGS.md 2026-11-13).
    node.artwork = { ...node.artwork, status: "ready", localPath: isLibraryPicture(node.artwork.localPath) ? node.artwork.localPath : event.artifact.localArtworkPath };
    if (node.state !== "completed") node.state = "ready";
    const preparing = next.boards ? preparingBoardInstance(next) : undefined;
    if (repair) { /* lifecycle unchanged */ }
    else if (preparing?.nodeIds.includes(node.nodeId)) publishPreparedBoardIfComplete(next, at);
    else if (node.role === "quest") next.lifecycle = "quest_ready";
    else if (node.role === "boss") next.lifecycle = "boss_ready";
    else if (next.lifecycle === "baseline_generating") {
      if (!next.nodes.some(candidate => candidate.role === "baseline" && candidate.state === "generating")) next.lifecycle = "baseline_ready";
    }
    else if (["board_generating", "board_ready", "baseline_ready"].includes(next.lifecycle)) {
      const pendingBaseline = next.nodes.some((candidate) =>
        candidate.role === "baseline" && candidate.state === "generating");
      const isAdaptiveTargetedBoard = Boolean(
        next.adaptiveGeneration?.programHash && next.adaptiveGeneration?.designHash,
      );
      next.lifecycle = pendingBaseline
        ? "board_generating"
        : isAdaptiveTargetedBoard
          ? "board_ready"
          : "baseline_ready";
    }
    normalizeAgencyNodeStates(next);
    reason = repair ? `Not ready ${node.role} portal repaired in place from its saved Creator attempt.` : `Validated ${node.role} artifact bound to canonical node contract.`;
    evidenceIds = node.generationPrompt?.createdFromEvidenceIds ?? [];
  } else if (event.type === "returned_work_confirmed") {
    if (!next.evidenceSources.some((source) => source.sourceId === event.source.sourceId)) {
      next.evidenceSources.push(structuredClone(event.source));
    }
    const observationIds = new Set(next.observations.map((observation) => observation.observationId));
    next.observations.push(...event.observations.filter((observation) => !observationIds.has(observation.observationId)).map((observation) => structuredClone(observation)));
    const evaluationIds = new Set(next.predictionEvaluations.map((evaluation) => evaluation.evaluationId));
    next.predictionEvaluations.push(...event.evaluations.filter((evaluation) => !evaluationIds.has(evaluation.evaluationId)).map((evaluation) => structuredClone(evaluation)));
    next.calibrations = [...(next.calibrations ?? []), structuredClone(event.calibration)];
    next.evidence.academic = uniqueEvidence([...next.evidence.academic, ...event.observations.map((observation) => ({
      evidenceId: observation.observationId,
      summary: `Returned work item ${observation.itemId}: ${observation.result.correct === true ? "correct" : observation.result.correct === false ? "incorrect" : "observed"}.`,
      ...(typeof observation.result.score === "number" ? { accuracy: observation.result.score } : {}),
    }))]);
    evidenceIds = event.observations.map((observation) => observation.observationId);
    reason = "Confirmed returned work was recorded as factual evidence pending one Planner interpretation.";
    nextAction = "Interpret the prediction evaluations without changing the observations.";
  } else if (event.type === "graded_work_received") {
    next.calibrations = [...(next.calibrations ?? []), structuredClone(event.calibration)];
    next.evidence.academic = uniqueEvidence([...next.evidence.academic, {
      evidenceId: event.calibration.calibrationId,
      summary: `Returned graded work: ${event.calibration.status} (${event.calibration.score ?? "score unavailable"}).`,
      ...(event.calibration.score != null ? { accuracy: event.calibration.score } : {}),
    }]);
    evidenceIds = [event.calibration.calibrationId];
    reason = event.calibration.reason;
    nextAction = event.calibration.nextAction;
  } else if (event.type === "theory_decided") {
    if(event.decision.replayedResponse){
      const replay=event.decision.replayedResponse,blocked=[...current.decisionHistory].reverse().find(row=>row.fromLifecycle!==row.toLifecycle);
      if(current.lifecycle!=='blocked'||blocked?.eventType!=='block'||blocked.decisionId!==replay.blockedDecisionId
        ||!/^planner_decision_invalid:(board_definition_|board_canvas_invalid:)/.test(blocked.reason)
        ||!replay.reason.trim()||![replay.requestHash,replay.receiptHash].every(hash=>/^[a-f0-9]{64}$/.test(hash)))throw new Error('planner_replay_not_eligible');
    }
    if (fromLifecycle === "awaiting_calibration"
      && ["supported", "falsified"].includes(event.decision.status)
      && !hasSufficientCalibrationEvidence(current, event.decision)) {
      throw new Error("learning_cycle_calibration_evidence_insufficient");
    }
    ({ status, reason, nextAction } = event.decision);
    evidenceIds = [...event.decision.evidenceIds];
    // Every decision locks a school-test forecast: the Planner's when it gave one, and always code's baseline (2026-11-13).
    // ...but never once her graded school test is recorded: a forecast made with the answer known is not a forecast (11/22).
    const testGraded = next.evidenceSources.some((source) => source.type === "graded_work");
    if (testGraded) console.log(` 🎮 [school-forecast] [skipped] child=${next.childId} homework=${next.homeworkId} reason=graded_test_recorded`);
    else if (next.domain === "spelling" || next.domain === "math") next.schoolForecasts = [...(next.schoolForecasts ?? []), ...schoolForecastPredictions(next, event.decision.schoolForecast, at)];
    // Subject doors (owner, 2026-12-01): today's goal, when the Planner set one with this board.
    if (event.decision.dailyGoal) {
      // A plan to the test brings one goal per planned day (ticket 2026-12-11-plan-to-the-test).
      const { goals, plan } = goalsFromOrder({ childId: next.childId, homeworkId: next.homeworkId, goalId: `${next.homeworkId}:decision:r${current.revision + 1}:goal`,
        domain: next.domain, stage: "next-board", order: event.decision.dailyGoal, at });
      next.dailyGoals = [...(next.dailyGoals ?? []), ...goals];
      for (const goal of goals) logDailyGoal(next.childId, goal);
      if (plan) { next.testPlans = [...(next.testPlans ?? []), plan]; logTestPlan(next.childId, next.homeworkId, plan); }
    }
    // The parent's signal (2026-11-16): a concept the Planner calls 0.8 or more is ready for paper done alone.
    if (event.decision.readyOnPaper?.length) {
      const ready = event.decision.readyOnPaper.filter(call => call.chance >= READY_CHANCE);
      console.log(` 🎮 [ready-on-paper] [${ready.length ? "ready" : "not-yet"}] child=${next.childId} homework=${next.homeworkId} concepts=${ready.map(call => call.concept).join("|") || "none"} calls=${event.decision.readyOnPaper.map(call => `${call.concept}:${call.chance}`).join("|")}`);
    }
    if (event.decision.revisedHypothesis && event.decision.revisedHypothesis !== next.academicTheory.hypothesis) {
      next.academicTheory = {
        ...next.academicTheory,
        revision: next.academicTheory.revision + 1,
        hypothesis: event.decision.revisedHypothesis,
      };
    }
    const action = event.decision.progressionAction;
    if (action && action !== "await_calibration") {
      const program = event.decision.successor;
      if (!program?.instruments.length) throw new Error("learning_cycle_successor_program_missing");
      const encounters = program.instruments.filter((row) => row.encounter);
      const expected = action === "generate_quest" ? "quest" : action === "generate_boss" ? "boss" : undefined;
      if (encounters.some((row) => row.encounter !== expected) || (expected && encounters.length !== 1)) {
        throw new Error(`learning_cycle_encounter_not_authorized:${action}`);
      }
      const independentQuestEvidence = next.nodes.some((node) => node.role === "quest" && node.state === "completed"
        // A typed answer is saved as `activity:<node>:recall`; spelling's Quest checks practiced words (2026-11-05).
        && next.observations.some((observation) => (observation.sourceId.endsWith(`:${node.nodeId}`) || observation.sourceId === `activity:${node.nodeId}:recall`)
          && observation.provenance === "independent_probe" && (observation.exposure === "unseen" || next.domain === "spelling")
          && observation.assistance.status === "unassisted"));
      if (expected === "boss" && !independentQuestEvidence) throw new Error("learning_cycle_boss_progress_requires_quest_evidence");
      prepareSuccessorBoard(next, program, {
        plannerDecisionId: `${next.homeworkId}:decision:r${current.revision + 1}`,
        evidenceIds: [...new Set([...evidenceIds, ...event.decision.predictionEvaluationIds])],
        reason: event.decision.reason,
        at,
      });
      next.lifecycle = expected === "quest" ? "quest_generating" : expected === "boss" ? "boss_generating" : "baseline_generating";
    } else if (action === "await_calibration") {
      next.lifecycle = "awaiting_calibration";
    } else if (fromLifecycle === "awaiting_calibration") {
      if (!["inconclusive", "awaiting_calibration"].includes(event.decision.status)
        && hasSufficientCalibrationEvidence(next, event.decision)) {
        next.lifecycle = "complete";
      }
    }
  } else if (event.type === "engagement_theory_updated") {
    next.engagementTheory = structuredClone(event.theory);
    reason = event.reason;
    evidenceIds = event.theory.evidence.map((item) => item.id);
  } else if (event.type === "artifact_rejected" && next.boards && boardOwningNode(next, event.nodeId)) {
    // Preparing boards retry the node; published boards retire it (any replacement belongs to a successor).
    const node = nodeOrThrow(next, event.nodeId);
    node.artifactBinding = null;
    node.state = boardOwningNode(next, event.nodeId)!.publishedAt === null ? "generating" : "blocked";
    reason = event.reason;
  } else if (event.type === "artifact_rejected") {
    const node = nodeOrThrow(next, event.nodeId);
    node.artifactBinding = null;
    if (node.role === "boss" && node.academicTarget.targets.length === 0) {
      const quest = next.nodes.find((candidate) => candidate.role === "quest");
      node.academicTarget.targets = [...(quest?.academicTarget.targets ?? [])];
    }
    node.state = node.role === "quest" || node.role === "boss" ? "generating" : "blocked";
    next.lifecycle = node.role === "quest"
      ? "quest_generating"
      : node.role === "boss"
        ? "boss_generating"
        : "baseline_ready";
    reason = event.reason;
  } else if (event.type === "artifact_generation_attention_required") {
    const node = nodeOrThrow(next, event.nodeId);
    node.artifactBinding = null;
    node.state = "blocked";
    // A not-ready portal is passed over on the map instead of holding the board back.
    if (event.notReady) node.notReadyReason = event.reason;
    if (!(next.boards && boardOwningNode(next, node.nodeId)?.publishedAt === null)) next.lifecycle = "board_ready";
    else if (event.notReady) publishPreparedBoardIfComplete(next, at);
    reason = event.reason;
  } else if (event.type === "not_ready_rerun_builtin") {
    // A never-playable spelling step on the current board is re-pointed, once, to the tested built-in it named (contract 51).
    const node = nodeOrThrow(next, event.nodeId);
    if (!node.notReadyReason || node.artifactBinding || node.reusedFrom || !next.boards || !currentBoardInstance(next).nodeIds.includes(node.nodeId)) {
      throw new Error(`not_ready_repair_not_eligible:${node.nodeId}`);
    }
    const items = Object.values(node.evidenceContract.spellingItems ?? {});
    const role = items[0]?.lineage.measurementRole;
    const source = findReusableBuiltIn(next, event.builtInActivityId, role, node.nodeId);
    const setup = source?.evidenceContract.nativeConfig ? repointReusedSetup(source, node.nodeId, items) : undefined;
    const refusal = !items.length ? "step_has_no_words"
      : !source ? (findReusableBuiltIn(next, event.builtInActivityId, undefined, node.nodeId) ? `checkpoint_needs_checkpoint_builtin:${event.builtInActivityId}` : `no_builtin_named:${event.builtInActivityId}`)
      : source.evidenceContract.nativeConfig ? (setup ? undefined : `setup_cannot_take_these_words:builtin=${source.nodeId}:step_words=${items.map((item) => item.word).join(",")}:builtin_words=${Object.values(source.evidenceContract.spellingItems ?? {}).map((item) => item.word).join(",")}`)
      : sameWordSet(source, items) ? undefined : `words_differ:builtin=${source.nodeId}`;
    if (refusal || !source) throw new Error(`not_ready_repair_no_builtin:${node.nodeId}:${refusal}`);
    adoptBuiltInAnswerForms(source, items);
    node.implementationType = source.implementationType;
    node.reusedFrom = source.nodeId;
    if (setup) node.evidenceContract.nativeConfig = setup;
    const owner = boardOwningNode(next, node.nodeId)!;
    owner.topologyHash = boardTopologyHash(next, owner);
    reason = `Not ready step ${node.nodeId} re-runs the tested built-in ${source.nodeId}.`;
  } else if (event.type === "not_ready_paid_retry_authorized") {
    // A person approves one paid rebuild of a stop whose build was cut off (owner, 2026-11-11). The approval is
    // recorded before any purchase; the stop stays Not ready until the rebuild binds. An approved rebuild that the
    // connection cut off may be approved once more (Ila, 2026-11-24: a VPN dropped every rebuild); never a third.
    const node = nodeOrThrow(next, event.nodeId);
    // A rebuild that never left (no network) was free and does not count (2026-12-02); twelve tries in all at most.
    const tries = current.decisionHistory.filter(row => row.eventType === "not_ready_paid_retry_authorized" && row.reason.startsWith(paidRetryReasonPrefix(node.nodeId))).length;
    const approvals = tries - neverSentRebuilds(current, node.nodeId);
    if (tries >= MAX_STOP_REBUILD_TRIES) throw new Error(`cut_off_stop_retry_not_eligible:${node.nodeId}:too_many_tries`);
    // An owner rebuild is asked for by name each time, one per run (the run refuses a stop it already rebuilt).
    const ownerRebuild = Boolean(node.notReadyReason?.startsWith(OWNER_REBUILD_STOP_REASON));
    const refusal = !(ownerRebuild || node.notReadyReason?.startsWith(CUT_OFF_STOP_REASON) || node.notReadyReason?.startsWith(LOST_BIND_STOP_REASON) || node.notReadyReason?.startsWith(REFUSED_STOP_REASON)) ? `reason:${node.notReadyReason ?? "ready"}`
      : node.artifactBinding ? "already_bound" : !next.boards || !currentBoardInstance(next).nodeIds.includes(node.nodeId) ? "not_on_current_board" : !event.reason.trim() ? "reason_required"
      : ownerRebuild ? "" : approvals >= 2 ? "already_approved_twice" : approvals === 1 && !node.notReadyReason?.startsWith(CUT_OFF_STOP_REASON) ? "already_approved_and_not_cut_off" : "";
    if (refusal) throw new Error(`cut_off_stop_retry_not_eligible:${node.nodeId}:${refusal}`);
    node.notReadyReason = `paid_retry_in_progress:r${current.revision + 1}`;
    reason = `${paidRetryReasonPrefix(node.nodeId)} ${event.reason.trim()}`;
  } else if (event.type === "not_ready_paid_retry_failed") {
    const node = nodeOrThrow(next, event.nodeId);
    if (!node.notReadyReason?.startsWith("paid_retry_in_progress:") || node.artifactBinding) throw new Error(`cut_off_stop_retry_not_in_progress:${node.nodeId}`);
    node.notReadyReason = `successor_node_failed:${event.reason}`;
    reason = `The one approved rebuild of node=${node.nodeId} failed; it stays Not ready.${NOT_SENT_FAILURE.test(event.reason) ? ` ${NEVER_SENT_NOTE}` : ""}`;
  } else if (event.type === "owner_replan_requested") {
    // Also from a wait for the graded test (Reina 2026-11-26: marked waiting five days before her test).
    if (!["board_ready", "baseline_ready", "baseline_active", "awaiting_calibration"].includes(current.lifecycle) || !current.boards?.length
      || preparingBoardInstance(current) || !event.reason.trim()) throw new Error("owner_replan_not_eligible");
    next.lifecycle = "baseline_evaluating";
    reason = `The owner closed her current board early for this fresh decision: "${event.reason.trim()}"`;
    console.log(` 🎮 [canonical-progression] [owner-replan] [requested] homework=${current.homeworkId} from=${current.lifecycle}`);
  } else if (event.type === "planner_retry_authorized") {
    const blocked = [...current.decisionHistory].reverse().find(row => row.fromLifecycle !== row.toLifecycle);
    if (current.lifecycle !== "blocked" || blocked?.eventType !== "block"
      || blocked.decisionId !== event.blockedDecisionId
      || !isRetryablePlannerBlock(blocked.reason, current)
      || !["baseline_evaluating", "quest_evaluating", "boss_evaluating"].includes(blocked.fromLifecycle)
      || !event.reason.trim()) throw new Error("planner_retry_not_eligible");
    next.lifecycle = blocked.fromLifecycle;
    reason = `Replacement authorized for ${event.blockedDecisionId}: ${event.reason.trim()}`;
  } else if (event.type === "observation_help_added") {
    // Support only goes up: an answer becomes assisted, its response, result, exposure and role stay as saved (contract 65).
    if (!event.reason.trim() || !event.source.trim() || !event.rows.length) throw new Error("observation_help_reason_required");
    for (const row of event.rows) {
      const observation = next.observations.find((candidate) => candidate.observationId === row.observationId);
      if (!observation) throw new Error(`observation_help_missing:${row.observationId}`);
      const was = observation.assistance.status;
      observation.assistance = { status: "assisted", scaffolds: [...new Set([...observation.assistance.scaffolds, row.scaffold])] };
      observation.confounds = [...new Set([...observation.confounds, ...row.addConfounds, "assistance_assisted", `assistance_was:${was}`])];
      evidenceIds.push(observation.observationId);
    }
    reason = `Help added by ${event.source.trim()}: ${event.reason.trim()}`;
  } else if (event.type === "observation_rescored") {
    // An explicit operator re-score: the old answer and result are kept in the record; lifecycle and boards are unchanged.
    if (!event.reason.trim() || !event.source.trim() || !event.rescores.length) throw new Error("observation_rescore_reason_required");
    for (const row of event.rescores) {
      const observation = next.observations.find((candidate) => candidate.observationId === row.observationId);
      if (!observation) throw new Error(`observation_rescore_missing:${row.observationId}`);
      const rescoreId = `${row.observationId}:rescore:r${current.revision + 1}`;
      const citedBy = [...next.predictionEvaluations.filter((evaluation) => evaluation.observationIds.includes(observation.observationId)).map((evaluation) => evaluation.evaluationId),
        ...next.decisionHistory.filter((decision) => decision.eventType === "theory_decided" && decision.evidenceIds.includes(observation.observationId)).map((decision) => decision.decisionId)];
      (next.observationRescores ??= []).push({ rescoreId, observationId: observation.observationId, at, reason: event.reason.trim(), source: event.source.trim(), citedBy,
        from: { ...(observation.childResponse === undefined ? {} : { childResponse: observation.childResponse }), result: structuredClone(observation.result) },
        to: { ...(row.childResponse === undefined ? {} : { childResponse: row.childResponse }), result: structuredClone(row.result) } });
      if (row.childResponse !== undefined) observation.childResponse = row.childResponse;
      observation.result = structuredClone(row.result);
      observation.confounds = [...new Set([...observation.confounds.filter((value) => value !== "incorrect" && value !== "correct"), ...row.addConfounds, `rescored:${rescoreId}`])];
      next.evidence.academic = uniqueEvidence([...next.evidence.academic, { evidenceId: rescoreId, summary: `${observation.itemId}: re-scored ${row.result.observedErrorType ?? (row.result.correct ? "correct" : "incorrect")}; ${event.reason.trim()}` }]);
      evidenceIds.push(rescoreId);
    }
    reason = `Saved answers re-scored by ${event.source.trim()}: ${event.reason.trim()}`;
  } else if (event.type === "block") {
    next.lifecycle = "blocked";
    reason = event.reason;
  } else {
    // An unknown step is refused out loud, never saved as a silent block (11/29, Law 4).
    const type = String((event as { type?: unknown }).type);
    console.error(` 🎮 [learning-cycle] [transition] [unknown] type=${type} child=${childId} homework=${homeworkId}`);
    throw new Error(`learning_cycle_transition_unknown:${type}`);
  }

  next.revision += 1;
  next.updatedAt = at;
  const decision: LearningCycleDecision = {
    decisionId: `${next.homeworkId}:decision:r${next.revision}`,
    eventType: event.type,
    ...(status ? { status } : {}),
    reason,
    ...(nextAction ? { nextAction } : {}),
    evidenceIds,
    fromLifecycle,
    toLifecycle: next.lifecycle,
    createdAt: at,
    ...(() => {
      const stop = "nodeId" in event && typeof event.nodeId === "string" ? next.nodes.find(node => node.nodeId === event.nodeId) : undefined;
      return stop ? { nodeId: stop.nodeId, ...(stop.notReadyReason ? { notReadyReason: stop.notReadyReason } : {}) } : {};
    })(),
    ...(event.type === "theory_decided" ? {
      preserve: event.decision.preserve,
      change: event.decision.change,
      testNext: event.decision.testNext,
      nextEvidenceRequired: event.decision.nextEvidenceRequired,
      predictionEvaluationIds: event.decision.predictionEvaluationIds,
      assumptionAssessments: event.decision.assumptionAssessments,
      ...(event.decision.replayedResponse?{replayedResponse:structuredClone(event.decision.replayedResponse)}:{}),
      ...(event.decision.selfReview ? { selfReview: structuredClone(event.decision.selfReview) } : {}),
      ...(event.decision.readBack ? { readBack: structuredClone(event.decision.readBack) } : {}),
      ...(event.decision.experiment ? { experiment: structuredClone(event.decision.experiment) } : {}),
      ...(event.decision.provenance ? { provenance: structuredClone(event.decision.provenance) } : {}),
      ...(event.decision.expectations?.length ? { expectations: structuredClone(event.decision.expectations) } : {}),
      ...(event.decision.gameNotes?.length ? { gameNotes: structuredClone(event.decision.gameNotes) } : {}),
      // Arithmetic's guess is locked beside each call that names its items, from her first tries before this decision.
      ...(event.decision.readyOnPaper?.length ? { readyOnPaper: event.decision.readyOnPaper.map(call => {
        const baseline = baselineChance(current, call.items ?? [], at);
        return { ...structuredClone(call), ...(baseline ? { baseline } : {}) };
      }) } : {}),
    } : {}),
  };
  next.decisionHistory.push(decision);
  assertCycle(next);
  assertPublishedBoardsImmutable(current, next);
  atomicWrite(cyclePath(next.childId, next.homeworkId, opts), next);
  appendDecisionTrace(next, decision, opts);
  bondLocksAtLockTime(current, next);
  mirrorMathAnswers(current, next); // contract 71: every math answer also in her chart; never throws
  mirrorGameLibrary(current, next); // her games built, placed, judged and retired, also in her chart; never throws
  return next;
}

export function recordLearningCycleCalibration(
  childId: string,
  homeworkId: string,
  calibration: LearningCycleCalibration,
  opts: LearningCycleRepositoryOptions = {},
): LearningCycleRecordV2 {
  const cycle = getLearningCycle(childId, homeworkId, opts);
  if (!cycle) throw new Error(`learning_cycle_missing:${homeworkId}`);
  if ((cycle.calibrations ?? []).some((entry) => entry.calibrationId === calibration.calibrationId)) {
    return cycle;
  }
  return transitionLearningCycle(childId, homeworkId, cycle.revision, {
    type: "graded_work_received",
    calibration,
  }, opts);
}

function nodeActivityType(node: LearningCycleNodeContract): ActiveSessionPlan["nodePlan"][number]["type"] {
  if (node.implementationType) return node.implementationType;
  if (node.role === "quest") return "quest";
  if (node.role === "boss") return "boss";
  if (node.role === "mystery") return "mystery";
  return "generated-baseline";
}

function presentationProjectionPlanId(planId: string, revision: number): string {
  const suffix = `:cycle-r${revision}`;
  return planId.endsWith(suffix) ? planId : `${planId}${suffix}`;
}

function isExplicitUnusedCyclePlaceholder(node: LearningCycleNodeContract): boolean {
  if (node.academicTarget.targets.length > 0) return false;
  return node.title.trim().toLowerCase() === "placeholder-unused"
    || node.academicTarget.skill.trim().toLowerCase() === "unused";
}

const encounterOf = (node?: LearningCycleNodeContract) => node?.role === "quest" || node?.role === "boss" ? { encounter: node.role } : {};

export function projectLearningCycle(
  cycle: LearningCycleRecordV2,
  options: ProjectLearningCycleOptions = {},
): LearningCycleProjection {
  assertCycle(cycle);
  const companion = options.companion ?? { id: "elli", name: "Elli" };
  const planId = `learning-cycle:${cycle.homeworkId}:r${cycle.revision}`;
  // Only the current published board is shown. Unauthorized (locked) Quest/Boss
  // placeholders from legacy cycles are absent, never markers (contract 21).
  const board = currentBoardInstance(cycle);
  const boardNodeIds = new Set(board.nodeIds);
  // Contract-21 encounters are authorized; only legacy placeholders that are not yet playable are absent.
  const hiddenNodeIds = new Set(cycle.nodes
    .filter((node) => !boardNodeIds.has(node.nodeId)
      || isExplicitUnusedCyclePlaceholder(node)
      || (board.kind === "legacy" && (node.role === "quest" || node.role === "boss")
        && ["locked", "generating", "blocked"].includes(node.state)))
    .map((node) => node.nodeId));
  const boardNodes = cycle.nodes.filter((node) => !hiddenNodeIds.has(node.nodeId));
  const experiment = board.kind === "legacy" ? undefined : board.agencyExperiment;
  const notTakenNodeIds = new Set(!allowsReadyActivitySelection(cycle) && BATCH_CLOSED_LIFECYCLES.has(cycle.lifecycle)
    ? boardNodes.filter((node) => node.role === "baseline" && node.state !== "completed").map((node) => node.nodeId)
    : []);
  const nodePlan: ActiveSessionPlan["nodePlan"] = boardNodes
    .map((node) => {
    const type = nodeActivityType(node);
    const nativeWordRadarConfig = type === "word-radar"
      && node.evidenceContract.nativeConfig?.activityId === "word-radar"
      && node.evidenceContract.nativeConfig.wordRadarConfig
      && typeof node.evidenceContract.nativeConfig.wordRadarConfig === "object"
      && !Array.isArray(node.evidenceContract.nativeConfig.wordRadarConfig)
      ? structuredClone(node.evidenceContract.nativeConfig.wordRadarConfig) as NonNullable<ActiveSessionPlan["nodePlan"][number]["wordRadarConfig"]>
      : undefined;
    return {
      id: node.nodeId,
      type,
      activityId: type,
      targets: [...node.academicTarget.targets],
      difficulty: 1,
      source: "chart_planner",
      targetLane: node.academicTarget.skill,
      locked: Boolean(unavailableActivityReason(node)) || node.state === "locked" || node.state === "generating" || node.state === "blocked",
      masteryUnlockState: node.state === "ready" || node.state === "active" || node.state === "completed"
        ? "unlocked"
        : "preparing",
      title: node.role === "quest" ? "Quest" : node.role === "boss" ? "Boss" : node.title,
      theoryId: node.theoryId,
      experimentId: node.experimentId,
      contentId: node.artifactBinding?.contentId ?? `${cycle.homeworkId}:node:${node.nodeId}`,
      mechanic: node.mechanic,
      theme: node.theme,
      sfxProfile: node.sfxContract.join("-"),
      companionPolicy: "cycle-contract",
      gameHtmlPath: node.artifactBinding?.localArtifactPath,
      date: node.artifactBinding?.localArtifactPath ? cycle.homeworkId : undefined,
      activityConfigPath: node.artifactBinding?.activityConfigPath,
      ...(nativeWordRadarConfig ? { wordRadarConfig: nativeWordRadarConfig } : {}),
      validationProof: node.artifactBinding?.validationProof,
      thumbnailUrl: node.artwork.localPath ?? node.artifactBinding?.localArtworkPath ?? undefined,
      thumbnailPrompt: node.artwork.prompt ?? undefined,
    };
    });
  const activeSessionPlan: ActiveSessionPlan = {
    planId,
    childId: cycle.childId,
    createdAt: cycle.createdAt,
    source: "ingest_human_loop",
    activeHomeworkId: cycle.homeworkId,
    domain: cycle.domain,
    testDate: null,
    nodePlan,
    variationPolicy: {
      avoidExactPreviousNodeOrder: true,
      avoidExactPreviousWordOrder: true,
      seed: cycle.assignment.contentFingerprint.slice(0, 12),
      previousCompletedNodeCount: boardNodes.filter((node) => node.state === "completed").length,
    },
    companionPolicy: {
      companionId: companion.id,
      displayName: companion.name,
      openingLinePolicy: cycle.nodes.some((node) => node.role === "evaluation")
        && !cycle.nodes.some((node) => node.role === "baseline")
        ? "silent"
        : "context_start_short",
      verbosity: "low",
      maxMicroProbes: 1,
    },
    evidenceUsed: cycle.assignment.capturedEvidenceIds.map((id) => ({
      id,
      type: "captured_assignment",
      summary: `Canonical cycle evidence ${id}`,
    })),
    openQuestions: [],
    approvalStatus: "approved",
    planTheory: {
      hypothesis: cycle.academicTheory.hypothesis,
      evidenceSummary: cycle.evidence.academic.map((item) => item.summary),
      intervention: "Follow the canonical learning-cycle node contracts.",
      supportCriteria: cycle.academicTheory.supportCriteria,
      reviseCriteria: cycle.academicTheory.reviseCriteria,
      falsifyCriteria: cycle.academicTheory.falsifyCriteria,
    },
  };
  const historicalDiscoveryId = cycle.adaptiveGeneration?.programHash && cycle.adaptiveGeneration.designHash
    ? cycle.nodes.find(node => node.role === "evaluation" && node.state === "completed")?.nodeId : undefined;
  const adventureBoard = board.definition ? renderBoardDefinition(board.definition, {
    boardId:board.boardId,planId,childId:cycle.childId,domain:cycle.domain,
    allowReadyActivitySelection:allowsReadyActivitySelection(cycle),
    activities:nodePlan.map(node => ({...node,...encounterOf(boardNodes.find(item => item.nodeId === node.id)),verified:boardNodes.find(item => item.nodeId === node.id)?.artifactBinding?.validationStatus === "passed",wordRadarConfig:node.wordRadarConfig ? {...node.wordRadarConfig} : undefined,state:boardNodes.find(item => item.nodeId === node.id)?.state})),
    selections:cycle.routeSelection?.choices,companion,
    notReady:Object.fromEntries(boardNodes.flatMap(node=> { const reason = node.notReadyReason ?? unavailableActivityReason(node); return reason ? [[node.nodeId,reason]] : []; })),
    optional:optionalNodeIds(cycle),
  }) : buildAdventureBoardFromActiveSessionPlan({
    plan: {
      ...activeSessionPlan,
      adventureBoard: options.presentationPlan?.adventureBoard,
      nodePlan: nodePlan.filter(node => node.id !== historicalDiscoveryId),
      ...(experiment ? { learningRoutes: experiment.routes.map((route) => ({
        id: route.routeId, label: route.routeId, rationale: "Planner-authored route choice.", nodeIds: route.nodeIds,
      })) } : {}),
    } as unknown as ActiveSessionPlanBoardSnapshot,
    boardId: board.boardId,
    title: cycle.assignment.title,
    theme: BOARD_THEME,
    layout: { preset: "horizontal-adventure-spine", companionSlot: "right" },
    plannerRationale: {
      agencyDesign: "The canonical cycle owns every visible node contract.",
      evidenceDesign: "Quest and Boss appear only on a successor board their evidence authorized.",
      layoutChoice: "Render the canonical intervention sequence without semantic rewrites.",
    },
    companion,
    progress: {
      completedNodeIds: boardNodes
        .filter((node) => node.state === "completed")
        .map((node) => node.nodeId),
      currentNodeId: boardNodes.find(
        (node) => node.state === "active" || node.state === "ready",
      )?.nodeId,
    },
    labelForNode: (node) => node.title,
    thumbnailForNode: (node) => node.thumbnailUrl,
  });
  const cycleNodeById = new Map(cycle.nodes.map((node) => [node.nodeId, node]));
  const availableRouteNodeIds = new Set(board.publishedAt && experiment && !cycle.routeSelection
    && experiment.sharedNodeIds.every((id) => cycleNodeById.get(id)?.state === "completed")
    && board.nodeIds.every((id) => cycleNodeById.get(id)?.artifactBinding?.validationStatus === "passed")
      ? experiment.routes.map((route) => route.nodeIds[0]).filter((id): id is string => Boolean(id))
      : []);
  // Spelling Teaching and next boards open in any order, so only other subjects keep a sequence lock.
  const linearTeachingFrontier = (board.kind === "teaching" || board.kind === "successor") && !experiment && !allowsReadyActivitySelection(cycle)
    ? board.nodeIds.findIndex((nodeId) => cycleNodeById.get(nodeId)?.state !== "completed")
    : -1;
  adventureBoard.nodes = adventureBoard.nodes.map((node) => {
    if (board.definition) return node;
    const canonicalNode = cycleNodeById.get(node.id);
    // An encounter's published successor is its authorization; ordinary route
    // sequencing must not introduce a second academic gate (contract 21).
    if (board.publishedAt && (canonicalNode?.role === "quest" || canonicalNode?.role === "boss")
      && (canonicalNode.state === "ready" || canonicalNode.state === "active")
      && canonicalNode.artifactBinding?.validationStatus === "passed") {
      return {
        ...node,
        state: canonicalNode.state === "active" ? "current" as const : "available" as const,
        action: { type: "launch-activity" as const, payloadId: node.id },
        lock: undefined,
      };
    }
    if (notTakenNodeIds.has(node.id)) {
      return {
        ...node,
        state: "locked" as const,
        action: { type: "show-locked-reason" as const, payloadId: node.id },
        lock: { reason: "route-not-taken", label: "Not taken" },
      };
    }
    if (canonicalNode?.state === "generating") {
      return {
        ...node,
        state: "locked" as const,
        action: { type: "show-locked-reason" as const, payloadId: node.id },
        lock: { reason: "artifact-not-ready", label: "Locked" },
      };
    }
    if (canonicalNode?.state === "blocked") {
      return {
        ...node,
        state: "locked" as const,
        action: { type: "show-locked-reason" as const, payloadId: node.id },
        lock: { reason: "artifact-not-ready", label: "Locked" },
      };
    }
    if (linearTeachingFrontier >= 0 && board.nodeIds.indexOf(node.id) > linearTeachingFrontier
      && canonicalNode?.state !== "completed") {
      return {
        ...node,
        state: "locked" as const,
        action: { type: "show-locked-reason" as const, payloadId: node.id },
        lock: { reason: "planner-sequence", label: "Keep going" },
      };
    }
    return node;
  });
  adventureBoard.choiceSets = adventureBoard.choiceSets?.map((set) => set.kind === "baseline-route"
    ? { ...set, options: set.options.map((option) => availableRouteNodeIds.has(option.nodeId ?? "")
      ? { ...option, state: "available" as const }
      : option) }
    : set);
  const projectedBoardNodeById = new Map(adventureBoard.nodes.map((node) => [node.id, node]));
  adventureBoard.edges = adventureBoard.edges.map((edge) => ({
    ...edge,
    state: projectedBoardNodeById.get(edge.to)?.state === "preview"
      ? "preview" as const
      : projectedBoardNodeById.get(edge.to)?.state === "locked"
        ? "locked" as const
        : edge.state,
  }));
  if (board.definition) for (const node of activeSessionPlan.nodePlan) node.locked = canonicalJourneyLaunchable(cycle,node.id) !== true;
  if (board.publishedAt === null) {
    adventureBoard.nodes = [];
    adventureBoard.edges = [];
    adventureBoard.choiceSets = [];
  }
  activeSessionPlan.adventureBoard = adventureBoard;
  if (board.definition && board.publishedAt !== null) activeSessionPlan.boardDefinition = board.definition;
  const canonicalProjection: LearningCycleProjection = {
    activeSessionPlan,
    adventureBoard,
    carePlan: {
      version: 2,
      childId: cycle.childId,
      sourceCycleRevision: cycle.revision,
      academicTheory: cycle.academicTheory,
      engagementTheory: cycle.engagementTheory,
      decisionHistory: cycle.decisionHistory,
      updatedAt: cycle.updatedAt,
    },
    engagementTheory: cycle.engagementTheory,
  };

  const presentationPlan = options.presentationPlan;
  if (board.definition || !presentationPlan || presentationPlan.activeHomeworkId !== cycle.homeworkId
    || !presentationPlan.nodePlan.some((node) => boardNodeIds.has(node.id) && !hiddenNodeIds.has(node.id))) {
    return canonicalProjection;
  }

  const canonicalPlanNodeById = new Map(
    canonicalProjection.activeSessionPlan.nodePlan.map((node) => [node.id, node]),
  );
  const mergedNodePlan = presentationPlan.nodePlan
    .filter((presented) => !hiddenNodeIds.has(presented.id))
    .map((presented) => {
    const canonical = canonicalPlanNodeById.get(presented.id);
    if (!canonical) return presented;
    canonicalPlanNodeById.delete(presented.id);
    const canonicalOwnsArtwork = canonical.type === "quest" || canonical.type === "boss";
    return {
      ...presented,
      ...canonical,
      title: canonical.title,
      thumbnailUrl: canonicalOwnsArtwork
        ? canonical.thumbnailUrl ?? presented.thumbnailUrl
        : presented.thumbnailUrl ?? canonical.thumbnailUrl,
      thumbnailPrompt: canonical.thumbnailPrompt ?? presented.thumbnailPrompt,
    };
  });
  mergedNodePlan.push(...canonicalPlanNodeById.values());

  const presentedBoard = presentationPlan.adventureBoard;
  if (!presentedBoard) {
    const mergedPlan = {
      ...presentationPlan,
      planId: presentationProjectionPlanId(presentationPlan.planId, cycle.revision),
      nodePlan: mergedNodePlan,
      activeHomeworkId: cycle.homeworkId,
      adventureBoard: canonicalProjection.adventureBoard,
    };
    return {
      ...canonicalProjection,
      activeSessionPlan: mergedPlan,
      adventureBoard: canonicalProjection.adventureBoard,
    };
  }

  const canonicalBoardNodeById = new Map(
    canonicalProjection.adventureBoard.nodes.map((node) => [node.id, node]),
  );
  const linearTeachingBoard = board.kind === "teaching" && !experiment;
  const mergedBoardNodes = presentedBoard.nodes
    .filter((node) => node.id !== historicalDiscoveryId && !hiddenNodeIds.has(node.id)
      && (!linearTeachingBoard || canonicalBoardNodeById.has(node.id)))
    .map((presented) => {
    const canonical = canonicalBoardNodeById.get(presented.id);
    if (!canonical) return presented;
    canonicalBoardNodeById.delete(presented.id);
    const canonicalOwnsArtwork = canonical.kind === "quest" || canonical.kind === "boss";
    const directLinearMystery = linearTeachingBoard && canonical.kind === "mystery"
      && canonical.action?.type === "open-choice-set";
    return {
      ...presented,
      label: presented.label,
      shortLabel: presented.shortLabel ?? canonical.shortLabel,
      state: canonical.state,
      action: directLinearMystery
        ? { type: "launch-activity" as const, payloadId: canonical.id }
        : canonical.action,
      choiceSetId: directLinearMystery ? undefined : canonical.choiceSetId,
      lock: canonical.lock,
      thumbnailUrl: canonicalOwnsArtwork
        ? canonical.thumbnailUrl ?? presented.thumbnailUrl
        : presented.thumbnailUrl ?? canonical.thumbnailUrl,
      thumbnailPrompt: canonical.thumbnailPrompt ?? presented.thumbnailPrompt,
      theoryId: canonical.theoryId,
      experimentId: canonical.experimentId,
      contentId: canonical.contentId,
      mechanic: canonical.mechanic,
      sfxProfile: canonical.sfxProfile,
      companionPolicy: canonical.companionPolicy,
    };
  });
  const appendedCanonicalNodeIds = new Set(canonicalBoardNodeById.keys());
  mergedBoardNodes.push(...canonicalBoardNodeById.values());
  if (linearTeachingBoard) {
    const order = new Map(canonicalProjection.adventureBoard.nodes.map((node, index) => [node.id, index]));
    mergedBoardNodes.sort((left, right) => (order.get(left.id) ?? Infinity) - (order.get(right.id) ?? Infinity));
  }
  const mergedBoardNodeById = new Map(mergedBoardNodes.map((node) => [node.id, node]));
  const canonicalEdgeById = new Map(
    canonicalProjection.adventureBoard.edges.map((edge) => [edge.id, edge]),
  );
  const mergedEdges: AdventureBoardJson["edges"] = (linearTeachingBoard
    ? canonicalProjection.adventureBoard.edges : presentedBoard.edges)
    .filter((edge) => edge.from !== historicalDiscoveryId && edge.to !== historicalDiscoveryId
      && !hiddenNodeIds.has(edge.from) && !hiddenNodeIds.has(edge.to))
    .map((edge) => {
    canonicalEdgeById.delete(edge.id);
    const destination = mergedBoardNodeById.get(edge.to);
    const state = destination?.state === "completed"
      ? "completed" as const
      : destination?.state === "available" || destination?.state === "current"
        ? "available" as const
        : "locked" as const;
    return { ...edge, state };
  });
  const mergedEdgePairs = new Set(mergedEdges.map((edge) => `${edge.from}->${edge.to}`));
  for (const edge of canonicalEdgeById.values()) {
    const pair = `${edge.from}->${edge.to}`;
    const introducesAdaptiveNode = appendedCanonicalNodeIds.has(edge.from) || appendedCanonicalNodeIds.has(edge.to);
    if (
      introducesAdaptiveNode
      && !mergedEdgePairs.has(pair)
      && mergedBoardNodeById.has(edge.from)
      && mergedBoardNodeById.has(edge.to)
    ) {
      mergedEdges.push(edge);
      mergedEdgePairs.add(pair);
    }
  }
  const mergedChoiceSets = (linearTeachingBoard ? [] : presentedBoard.choiceSets)?.map((choiceSet) => ({
    ...choiceSet,
    options: choiceSet.options.filter((option) => !option.nodeId || !hiddenNodeIds.has(option.nodeId)).map((option) => {
      const node = option.nodeId ? mergedBoardNodeById.get(option.nodeId) : undefined;
      const planNode = option.nodeId ? mergedNodePlan.find((candidate) => candidate.id === option.nodeId) : undefined;
      if (!node) return option;
      return {
        ...option,
        state: availableRouteNodeIds.has(option.nodeId ?? "")
          ? "available" as const
          : node.state === "completed" ? "completed" as const : node.state === "locked" ? "locked" as const : "available" as const,
        gameHtmlPath: planNode?.gameHtmlPath,
        activityConfigPath: planNode?.activityConfigPath,
      };
    }),
  })).filter((choiceSet) => choiceSet.options.length > 0);
  const mergedBoard: AdventureBoardJson = {
    ...presentedBoard,
    planId: presentationProjectionPlanId(presentationPlan.planId, cycle.revision),
    nodes: mergedBoardNodes,
    edges: mergedEdges,
    ...(mergedChoiceSets ? { choiceSets: mergedChoiceSets } : {}),
    progress: {
      ...presentedBoard.progress,
      completedNodeIds: boardNodes.filter((node) => node.state === "completed").map((node) => node.nodeId),
      currentNodeId: boardNodes.find((node) => node.state === "active" || node.state === "ready")?.nodeId,
    },
  };
  const mergedPlan: ActiveSessionPlan = {
    ...presentationPlan,
    planId: presentationProjectionPlanId(presentationPlan.planId, cycle.revision),
    activeHomeworkId: cycle.homeworkId,
    nodePlan: mergedNodePlan,
    adventureBoard: mergedBoard,
  };
  return {
    ...canonicalProjection,
    activeSessionPlan: mergedPlan,
    adventureBoard: mergedBoard,
  };
}

export function projectLearningCyclePlanForWrite(
  childId: string,
  plan: ActiveSessionPlan,
  opts: LearningCycleRepositoryOptions = {},
): ActiveSessionPlan {
  const homeworkId = plan.activeHomeworkId;
  if (!homeworkId) return plan;
  const cycle = getLearningCycle(childId, homeworkId, opts);
  if (!cycle) return plan;
  return projectLearningCycle(cycle, { presentationPlan: plan }).activeSessionPlan;
}


/**
 * Reseals published boards after an approved repair of their saved content (2026-11-10: Reina's sweater table was
 * fixed by hand on 11/9 and never resealed, so every save after it was refused). Only boards whose seal no longer
 * matches are resealed; each old and new seal is recorded with the reason. Refuses when nothing needs it.
 */
export function resealPublishedBoards(childId: string, homeworkId: string, reason: string, opts: LearningCycleRepositoryOptions = {}): { resealed: Array<{ boardId: string; from: string; to: string }> } {
  if (!reason.trim()) throw new Error("reseal_reason_required");
  const cycle = getLearningCycle(childId, homeworkId, opts);
  if (!cycle) throw new Error(`learning_cycle_not_found:${homeworkId}`);
  const resealed = (cycle.boards ?? []).flatMap(board => { const to = boardTopologyHash(cycle, board); return to === board.topologyHash ? [] : [{ boardId: board.boardId, from: board.topologyHash, to }]; });
  if (!resealed.length) throw new Error("reseal_not_needed");
  const next = structuredClone(cycle);
  for (const row of resealed) next.boards!.find(board => board.boardId === row.boardId)!.topologyHash = row.to;
  assertCycle(next);
  atomicWrite(cyclePath(childId, homeworkId, opts), next);
  const log = path.join(resolveChildContextDir(childId, { rootDir: opts.rootDir }), "sunny_health", "reseals.ndjson");
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), homeworkId, reason: reason.trim(), resealed })}\n`);
  console.log(` 🎮 [learning-board] [resealed] child=${childId} homework=${homeworkId} boards=${resealed.map(row => row.boardId).join(",")} reason=${JSON.stringify(reason.trim())}`);
  return { resealed };
}
