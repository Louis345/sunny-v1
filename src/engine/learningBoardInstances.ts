import { adventureBoardDefinitionSchema, validateBoardDefinition, type AdventureBoardDefinition } from '../shared/adventureBoardDefinition';
import { createHash } from "crypto";
import { isDeepStrictEqual } from "node:util";
import { THEME_PRESETS } from "../shared/boardLayout";
import type {
  LearningCycleAgencyExperiment,
  LearningCycleNodeContract,
  LearningCycleNodeState,
  LearningCycleRecordV2,
} from "./learningCycleRepository";

export type LearningBoardKind = "probe" | "teaching" | "successor" | "legacy";

/** The "board is finished" rule a new board is made under. 1: a Mystery is optional. A change to when a board
 * finishes bumps this, so it reaches only boards made after it, never a board she is playing (REL-04). */
export const BOARD_FINISH_RULE = 1;
/** When the kiosk first ran rule 1 (the optional Mystery, PR #79): the start of the kiosk process that ran its deploy.
 * An unstamped board published from then on counts as rule 1, earlier ones rule 0, so stamping changes no board. */
export const OPTIONAL_MYSTERY_RULE_SINCE = "2026-12-10T04:43:00Z";
export const boardFinishRule = (board: Pick<LearningBoardInstance, "finishRule" | "publishedAt">): number =>
  board.finishRule ?? (board.publishedAt && Date.parse(board.publishedAt) >= Date.parse(OPTIONAL_MYSTERY_RULE_SINCE) ? 1 : 0);

/** One complete, immutable published board inside the canonical cycle (contract 21). */
export type LearningBoardInstance = {
  boardId: string;
  definition?: AdventureBoardDefinition;
  kind: LearningBoardKind;
  predecessorBoardId: string | null;
  plannerDecisionId: string | null;
  evidenceIds: string[];
  nodeIds: string[];
  agencyExperiment?: LearningCycleAgencyExperiment;
  topologyHash: string;
  /** The finish rule this board was made under; absent means every stop counts, the Mystery too. */
  finishRule?: number;
  /** Null while the complete successor is still being implemented and verified. */
  publishedAt: string | null;
};

export type PublishBoardInstanceInput = Omit<LearningBoardInstance, "boardId" | "topologyHash">;

/** Actual capability availability, shared by status, projection and launch. */
export function unavailableActivityReason(node: LearningCycleNodeContract): string | undefined {
  return node.notReadyReason ?? (node.implementationType === "word-builder" ? "activity_unavailable:word-builder" : undefined);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Frozen node facts: identity, academic contract and Creator-authored presentation. Runtime state is excluded. */
function frozenNode(node: LearningCycleNodeContract | undefined, nodeId: string) {
  if (!node) return { nodeId, missing: true };
  return {
    nodeId: node.nodeId,
    role: node.role,
    implementationType: node.implementationType,
    routeId: node.routeId,
    predictionId: node.predictionId,
    title: node.title,
    academicTarget: node.academicTarget,
    algorithmOwner: node.algorithmOwner,
    theoryId: node.theoryId,
    experimentId: node.experimentId,
    mechanic: node.mechanic,
    theme: node.theme,
    design: node.design,
    openingScreen: node.openingScreen,
    evidenceContract: node.evidenceContract,
  };
}

export function boardTopologyHash(cycle: LearningCycleRecordV2, board: LearningBoardInstance): string {
  const nodes = new Map(cycle.nodes.map((node) => [node.nodeId, node]));
  return createHash("sha256").update(stableJson({
    boardId: board.boardId,
    kind: board.kind,
    predecessorBoardId: board.predecessorBoardId,
    plannerDecisionId: board.plannerDecisionId,
    evidenceIds: board.evidenceIds,
    nodes: board.nodeIds.map((nodeId) => frozenNode(nodes.get(nodeId), nodeId)),
    agencyExperiment: board.agencyExperiment ?? null,
    ...(board.definition ? { definition: board.definition } : {}),
  })).digest("hex");
}

export function publishBoardInstance(cycle: LearningCycleRecordV2, input: PublishBoardInstanceInput): LearningBoardInstance {
  const boards = cycle.boards ?? [];
  if (boards.some((board) => board.publishedAt === null)) throw new Error("learning_board_successor_already_preparing");
  const owned = new Set(boards.flatMap((board) => board.nodeIds));
  const known = new Set(cycle.nodes.map((node) => node.nodeId));
  if (input.nodeIds.length === 0) throw new Error("learning_board_empty");
  for (const nodeId of input.nodeIds) {
    if (!known.has(nodeId)) throw new Error(`learning_board_node_missing:${nodeId}`);
    if (owned.has(nodeId)) throw new Error(`learning_board_node_already_owned:${nodeId}`);
  }
  if (input.definition && input.kind !== 'successor') {
    const definition = adventureBoardDefinitionSchema.parse(input.definition);
    const issues = validateBoardDefinition(definition, input.nodeIds);
    if (issues.length) throw new Error(`board_definition_invalid:${JSON.stringify(issues)}`);
  }
  const board: LearningBoardInstance = {
    ...structuredClone(input),
    boardId: `${cycle.homeworkId}:board:${boards.length + 1}`,
    topologyHash: "",
    finishRule: BOARD_FINISH_RULE,
  };
  board.topologyHash = boardTopologyHash(cycle, board);
  console.log(` 🎮 [learning-board] [publish] [${board.boardId}] kind=${board.kind} decision=${board.plannerDecisionId ?? "none"} nodes=${board.nodeIds.length}`);
  return board;
}

/** Contract-21 boards, or one synthesized read-only legacy instance for older cycles. */
export function listBoardInstances(cycle: LearningCycleRecordV2): LearningBoardInstance[] {
  if (cycle.boards) return cycle.boards;
  const legacy: LearningBoardInstance = {
    boardId: `cycle-board:${cycle.homeworkId}`,
    kind: "legacy",
    predecessorBoardId: null,
    plannerDecisionId: null,
    evidenceIds: [],
    nodeIds: cycle.nodes.map((node) => node.nodeId),
    ...(cycle.agencyExperiment ? { agencyExperiment: cycle.agencyExperiment } : {}),
    topologyHash: "",
    publishedAt: cycle.createdAt,
  };
  legacy.topologyHash = boardTopologyHash(cycle, legacy);
  return [legacy];
}

/** The latest published board is the one the child plays; earlier boards are read-only history. */
export function currentBoardInstance(cycle: LearningCycleRecordV2): LearningBoardInstance {
  const boards = listBoardInstances(cycle);
  // An initial candidate is a status cursor only; projection and launch remain gated.
  return [...boards].reverse().find((board) => board.publishedAt !== null) ?? boards[0]!;
}

/** The one successor being prepared between sessions, if any. */
export function preparingBoardInstance(cycle: LearningCycleRecordV2): LearningBoardInstance | undefined {
  return listBoardInstances(cycle).find((board) => board.publishedAt === null);
}

export function boardOwningNode(cycle: LearningCycleRecordV2, nodeId: string): LearningBoardInstance | undefined {
  return listBoardInstances(cycle).find((board) => board.nodeIds.includes(nodeId));
}

/** Contract-21 boards for a write: legacy cycles gain their synthesized instance before any successor. */
export function boardsForWrite(cycle: LearningCycleRecordV2): LearningBoardInstance[] {
  return structuredClone(listBoardInstances(cycle));
}

/** What a binding is, as opposed to proof about it: never changes once a board is published. */
function bindingIdentity(binding: LearningCycleNodeContract["artifactBinding"]) {
  return binding && {
    contentId: binding.contentId,
    artifactId: binding.artifactId,
    localArtifactPath: binding.localArtifactPath,
    activityConfigPath: binding.activityConfigPath,
    contractFingerprint: binding.contractFingerprint,
    generatedHtmlHash: binding.creativeProvenance?.generatedHtmlHash,
  };
}

/** True when the node's artifact is bound on a published board, so its bytes may never be replaced. */
export function isPublishedArtifactNode(cycle: LearningCycleRecordV2, nodeId: string): boolean {
  if (!cycle.boards) return false;
  const owner = boardOwningNode(cycle, nodeId);
  return Boolean(owner?.publishedAt && cycle.nodes.find((node) => node.nodeId === nodeId)?.artifactBinding);
}

const LIFECYCLE_RANK: Record<LearningCycleNodeState, number> = {
  generating: 0,
  blocked: 1,
  locked: 1,
  ready: 1,
  active: 1,
  completed: 2,
};

export function assertPublishedBoardsImmutable(previous: LearningCycleRecordV2, next: LearningCycleRecordV2): void {
  const before = previous.boards ?? [];
  if (before.length === 0 && !next.boards?.length) return;
  const after = new Map((next.boards ?? []).map((board) => [board.boardId, board]));
  const previousNodes = new Map(previous.nodes.map((node) => [node.nodeId, node]));
  // A never-bound Not ready step re-pointed to the built-in it named is the one allowed change to a frozen node (contract 51).
  const repointed = new Set(next.nodes.filter((node) => {
    const old = previousNodes.get(node.nodeId);
    return Boolean(old?.notReadyReason && !old.artifactBinding && !old.reusedFrom && node.reusedFrom);
  }).map((node) => node.nodeId));
  for (const board of before) {
    const current = after.get(board.boardId);
    if (!current) throw new Error(`learning_board_removed:${board.boardId}`);
    const publication = board.publishedAt === null ? { ...current, publishedAt: null } : current;
    const rehashed = board.nodeIds.some((nodeId) => repointed.has(nodeId));
    const othersFrozen = !rehashed || board.nodeIds.every((nodeId) => repointed.has(nodeId)
      || stableJson(frozenNode(next.nodes.find((node) => node.nodeId === nodeId), nodeId)) === stableJson(frozenNode(previousNodes.get(nodeId), nodeId)));
    const expected = rehashed ? { ...board, topologyHash: current.topologyHash } : board;
    if (!othersFrozen || stableJson(publication) !== stableJson(expected) || boardTopologyHash(next, board) !== expected.topologyHash) {
      throw new Error(`learning_board_topology_changed:${board.boardId}`);
    }
    if (board.agencyExperiment && next.agencyExperiment?.experimentId === board.agencyExperiment.experimentId
      && stableJson(next.agencyExperiment) !== stableJson(board.agencyExperiment)) {
      throw new Error(`learning_board_topology_changed:${board.boardId}`);
    }
  }
  const owned = new Set((next.boards ?? []).flatMap((board) => board.nodeIds));
  for (const node of next.nodes) {
    if (!owned.has(node.nodeId)) throw new Error(`learning_board_node_unowned:${node.nodeId}`);
  }
  const prior = new Map(previous.nodes.map((node) => [node.nodeId, node]));
  const frozen = new Set(before.filter((board) => board.publishedAt !== null).flatMap((board) => board.nodeIds));
  for (const node of next.nodes) {
    const old = prior.get(node.nodeId);
    if (!old || !frozen.has(node.nodeId)) continue;
    if (LIFECYCLE_RANK[node.state] < LIFECYCLE_RANK[old.state] && !(node.state === "blocked" && old.state !== "completed")) {
      throw new Error(`learning_board_state_regressed:${node.nodeId}`);
    }
    if (old.state === "completed" && node.state !== "completed") throw new Error(`learning_board_state_regressed:${node.nodeId}`);
    // Only route navigation inside a board's frozen choice may close a playable node again.
    const routeNode = before.some((board) => board.agencyExperiment
      && [...board.agencyExperiment.sharedNodeIds, ...board.agencyExperiment.routes.flatMap((route) => route.nodeIds)].includes(node.nodeId));
    if (node.state === "locked" && ["ready", "active"].includes(old.state) && !routeNode) {
      throw new Error(`learning_board_state_regressed:${node.nodeId}`);
    }
    // A Not ready portal was never bound, so it may receive its first binding once (an in-place repair).
    // A retired binding stays retired.
    if (old.state === "blocked" && old.artifactBinding === null && node.artifactBinding !== null && !old.notReadyReason) {
      throw new Error(`learning_board_artifact_rebound:${node.nodeId}`);
    }
    if (old.artifactBinding) {
      const retired = node.artifactBinding === null && node.state === "blocked";
      if (!retired && stableJson(bindingIdentity(node.artifactBinding)) !== stableJson(bindingIdentity(old.artifactBinding))) {
        throw new Error(`learning_board_artifact_rebound:${node.nodeId}`);
      }
    }
  }
}

/**
 * Freeze a new cycle's opening board as its first instance. Opening boards
 * publish Probe nodes independently. Teaching must pass the common artifact
 * and canvas gates before it can become visible.
 */
export function withInitialBoard<T extends Pick<LearningCycleRecordV2, "homeworkId" | "nodes" | "assignment"> & {boardDefinition?:AdventureBoardDefinition}>(input: T, kind: "probe" | "teaching", publishedAt: string): T & { boards: LearningBoardInstance[] } {
  if (!input.boardDefinition) throw new Error("board_definition_missing:initial");
  const draft = { ...input, boards: [] } as unknown as LearningCycleRecordV2;
  return {
    ...input,
    boards: [publishBoardInstance(draft, {
      kind,
      ...(input.boardDefinition ? {definition:input.boardDefinition}:{}),
      predecessorBoardId: null,
      plannerDecisionId: null,
      evidenceIds: [...input.assignment.capturedEvidenceIds],
      nodeIds: input.nodes.map((node) => node.nodeId),
      publishedAt: kind === "probe" ? publishedAt : null,
    })],
  };
}

/**
 * The one rule for "nothing comes next" (DONE-01, 2026-12-18): the assignment is fully played and waits for graded work,
 * or is complete. No board is being built and none will be until new homework comes in. Anything else: null.
 */
export function nothingLeftToBuild(cycle: Pick<LearningCycleRecordV2, "lifecycle">): "waiting_for_graded_work" | "assignment_complete" | null {
  return cycle.lifecycle === "awaiting_calibration" ? "waiting_for_graded_work" : cycle.lifecycle === "complete" ? "assignment_complete" : null;
}

/**
 * Operational status for the one successor being prepared. updatedAt stays fixed
 * from decision to publication so a polling session never refreshes into the new
 * board on its own; she opens it from the waiting screen, or on a later session.
 */
export function successorPreparationStatus(cycle: LearningCycleRecordV2): { updatedAt: string; startedAt: string; phase: "successor_preparing" | "successor_published" | "needs_attention"; nodes: Array<{nodeId:string;status:string;reason?:string}> } | undefined {
  const latest = listBoardInstances(cycle).at(-1);
  // Preparation starts when evaluation starts: the Planner decides first (minutes live), then the board is built.
  const evaluating = ["baseline_evaluating", "quest_evaluating", "boss_evaluating"];
  const evaluatingSince = (before: number) => cycle.decisionHistory.slice(0, before).reverse().find(entry => evaluating.includes(entry.toLifecycle))?.createdAt;
  if (latest?.publishedAt && evaluating.includes(cycle.lifecycle)) {
    const since = evaluatingSince(cycle.decisionHistory.length) ?? cycle.createdAt;
    return { updatedAt: since, startedAt: since, phase: "successor_preparing", nodes: [] };
  }
  // Every stop played and the next decision blocked: nothing new is ready, so the played board is never offered again (2026-12-21).
  if (latest?.publishedAt && cycle.lifecycle === "blocked" && latest.nodeIds.length > 0 && latest.nodeIds.every(id => cycle.nodes.find(node => node.nodeId === id)?.state === "completed")) {
    const since = evaluatingSince(cycle.decisionHistory.length) ?? cycle.createdAt;
    return { updatedAt: since, startedAt: since, phase: "needs_attention", nodes: [] };
  }
  if (!latest || latest.kind !== "successor") return undefined;
  const decision = cycle.decisionHistory.findIndex((entry) => entry.decisionId === latest.plannerDecisionId);
  const decidedAt = (decision >= 0 ? evaluatingSince(decision) ?? cycle.decisionHistory[decision]!.createdAt : undefined) ?? cycle.createdAt;
  // Publication freezes the design; it does not prove that any portal can launch.
  // Keep the current chapter stable, but expose actual availability on later visits.
  const nodes = latest.publishedAt === null ? [] : latest.nodeIds.map(nodeId => {
    const node = cycle.nodes.find(candidate => candidate.nodeId === nodeId);
    const reason = node ? unavailableActivityReason(node) : "successor_activity_missing";
    const available = !reason && node?.artifactBinding?.validationStatus === "passed" && ["ready","active","completed"].includes(node.state);
    return { nodeId, status: available ? (node!.state === "completed" ? "completed" : "ready") : "not_ready",
      ...(!available ? {reason:reason ?? "successor_activity_unavailable"} : {}) };
  });
  const attention = latest.publishedAt === null ? cycle.lifecycle === "blocked"
    : !nodes.some(node => node.status === "ready" || node.status === "completed");
  return { updatedAt: decidedAt, startedAt: decidedAt, phase: attention ? "needs_attention" : latest.publishedAt === null ? "successor_preparing" : "successor_published", nodes };
}

/**
 * The single outstanding successor step after a restart: a committed evidence batch still awaiting its
 * one Planner decision, or a preparing successor with unbuilt or held nodes. Failed nodes are never rebuilt.
 */
export function successorResumeAction(cycle: LearningCycleRecordV2): "decide" | "prepare" | null {
  // Legacy cycles never auto-resume: that would start Planner calls they never made before contract 21.
  if (!cycle.boards || cycle.lifecycle === "blocked") return null;
  if (["baseline_evaluating", "quest_evaluating", "boss_evaluating"].includes(cycle.lifecycle)) return "decide";
  const preparing = preparingBoardInstance(cycle);
  if (!preparing) return null;
  const nodes = cycle.nodes.filter((node) => preparing.nodeIds.includes(node.nodeId));
  // An activity held before the Not ready rule resumes so preparation can degrade it and publish.
  if (nodes.some((node) => node.state === "blocked" && !node.notReadyReason)) return "prepare";
  return nodes.some((node) => node.state === "generating") || (preparing.definition && !cycle.canvasVerifications?.[preparing.boardId]) ? "prepare" : null;
}

/** Presentation history for the map artist: the named design and look of each published board,
 * newest first. It helps the artist make something new; it is never child evidence. */
export function boardDesignHistory(cycles:ReadonlyArray<{boards?:ReadonlyArray<Pick<LearningBoardInstance,"definition"|"publishedAt">>}>,limit=6):Array<{pattern:string;theme:string|null;publishedAt:string}> {
  return cycles.flatMap(cycle=>cycle.boards??[])
    .flatMap(board=>board.publishedAt&&board.definition?.pattern?[{pattern:board.definition.pattern,theme:THEME_PRESETS.find(preset=>isDeepStrictEqual(preset.palette,board.definition!.theme.palette))?.id??null,publishedAt:board.publishedAt}]:[])
    .sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)).slice(0,limit);
}

/** A planned stop a system failure kept from her: its code, a plain reason, and whether it was repaired since. */
export type SystemBlockedStop = { nodeId: string; title: string; game: string; code: string; plain: string; repaired: boolean; finishedSince: boolean };
export type BoardDelivery = { boardId: string; number: number; kind: LearningBoardKind; publishedAt: string; planned: number; delivered: number; systemBlocked: number; stops: SystemBlockedStop[] };

const PLAIN_STOP_FAILURES: Array<[RegExp, string]> = [
  [/: the computer was asleep$/, "the computer was asleep (the lid was closed) while it was being built"],
  [/provider_outcome_uncertain/, "its build was cut off before it finished (the kiosk restarted or the connection dropped)"],
  [/learning_cycle_revision_conflict/, "its finished game was not saved because another save landed at the same moment"],
  [/generated_game_problems/, "the built game still failed Sunny's checks after the repair round"],
  [/human_review_required/, "the build was held for a person to review and never released"],
  [/^paid_retry_in_progress/, "a rebuild was still running"],
  [/spelling_no_reusable_builtin|no_builtin_named|setup_cannot_take_these_words|words_differ/, "Sunny had no tested game it could run with these words"],
  [/^activity_unavailable/, "this game is not available on the kiosk"],
  [/timeout|timed_out|ETIMEDOUT|ECONNRESET|overloaded|rate_limit|\b5\d\d\b/i, "the build service failed or timed out"],
  [/^reason_not_recorded$/, "the reason was not saved with this stop (recorded before 2026-11-11)"],
];

/** A system failure's code, short (no paths or problem lists), with a plain reason a parent or the Planner can read. */
export function plainStopFailure(reason: string): { code: string; plain: string } {
  const parts = reason.split(":");
  const code = parts.slice(0, parts[0] === "successor_node_failed" ? 2 : 1).join(":") || "unknown";
  return { code, plain: PLAIN_STOP_FAILURES.find(([pattern]) => pattern.test(reason))?.[1] ?? "its build failed" };
}

/**
 * Per published board: planned stops, stops playable now, and each stop a system failure kept from her (owner,
 * 2026-11-11: an unplayed stop was read as the Planner's or her failure when Sunny never delivered it). A stop counts
 * as repaired when it is playable now after a Not ready reason. Legacy cycles without boards report nothing.
 */
export function boardDeliveries(cycle: LearningCycleRecordV2): BoardDelivery[] {
  if (!cycle.boards) return [];
  const nodes = new Map(cycle.nodes.map(node => [node.nodeId, node]));
  const notReady = new Map<string, string[]>();
  const rejected = new Map<string, string>();
  for (const row of cycle.decisionHistory) {
    if (row.nodeId && row.notReadyReason && !row.notReadyReason.startsWith("paid_retry_in_progress:")) notReady.set(row.nodeId, [...(notReady.get(row.nodeId) ?? []), row.notReadyReason]);
    if (row.nodeId && row.eventType === "artifact_rejected") rejected.set(row.nodeId, row.reason);
  }
  // Decisions before 2026-11-11 kept no stop id; these two named the stop in their reason, so a repair through them still counts.
  const legacyRepaired = (nodeId: string) => cycle.decisionHistory.some(row => !row.nodeId
    && ((row.eventType === "not_ready_rerun_builtin" && row.reason.startsWith(`Not ready step ${nodeId} `))
      || (row.eventType === "not_ready_paid_retry_authorized" && row.reason.startsWith(`One paid rebuild approved for cut-off stop ${nodeId}:`))));
  return listBoardInstances(cycle).flatMap((board, index) => {
    if (!board.publishedAt) return [];
    const planned = board.nodeIds.flatMap(id => nodes.get(id) ? [nodes.get(id)!] : []);
    const stops = planned.flatMap((node): SystemBlockedStop[] => {
      const now = unavailableActivityReason(node);
      const delivered = !now && node.artifactBinding?.validationStatus === "passed";
      const past = notReady.get(node.nodeId) ?? [];
      const reason = !delivered ? now ?? rejected.get(node.nodeId) ?? past.at(-1) ?? "reason_not_recorded"
        : past.length || legacyRepaired(node.nodeId) ? past.at(-1) ?? "reason_not_recorded" : undefined;
      return reason ? [{ nodeId: node.nodeId, title: node.title, game: node.libraryGame ?? node.implementationType ?? node.mechanic, ...plainStopFailure(reason),
        repaired: delivered, finishedSince: delivered && node.state === "completed" }] : [];
    });
    const blocked = stops.filter(stop => !stop.repaired).length;
    return [{ boardId: board.boardId, number: index + 1, kind: board.kind, publishedAt: board.publishedAt, planned: planned.length,
      delivered: planned.length - blocked, systemBlocked: blocked, stops }];
  });
}

/** One board's stops a system failure kept from her, as lines (the question and the past-weeks archive share them). */
export function boardDeliveryLines(board: Pick<BoardDelivery, "number" | "publishedAt" | "planned" | "delivered" | "systemBlocked" | "stops"> & { kind: string }): string[] {
  return [`- Board ${board.number} (${board.kind}, ${board.publishedAt.slice(0, 10)}): ${board.planned} stops planned, ${board.delivered} playable now, ${board.systemBlocked} blocked by a system failure.`,
    ...board.stops.map(stop => `  "${stop.title}" (${stop.game}): ${stop.plain} [${stop.code}]; ${stop.repaired ? `repaired later and playable since${stop.finishedSince ? "; she has finished it since" : ""}` : "still not ready"}.`)];
}

/** The question's block: only boards with such stops; empty otherwise. */
export function systemBlockedSection(cycle: LearningCycleRecordV2): string {
  const boards = boardDeliveries(cycle).filter(board => board.stops.length);
  if (!boards.length) return "";
  return [`Stops you planned that Sunny failed to deliver (system failures, counted by code; not her choice and not your plan):`,
    ...boards.flatMap(boardDeliveryLines),
    `Read a stop listed here as Sunny's failure: she could not play it while it was blocked, so its missing answers say nothing about her or about the stop's design.`].join("\n") + "\n";
}
