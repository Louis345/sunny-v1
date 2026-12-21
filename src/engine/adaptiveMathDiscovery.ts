import {z} from "zod";
import {learningPlannerInstructions} from "./learningPlannerInstructions";
import {isDeepStrictEqual} from "node:util";
import {AsyncLocalStorage} from "node:async_hooks";
import {execFileSync} from "node:child_process";
import {reportAuthoredBoardCanvas} from './adventureBoardCanvas';
import { COMPOSITION_TOOL_SCHEMA,adventureJourneySchema,ADVENTURE_JOURNEY_TOOL_SCHEMA,adventureCompositionSchema,assembleAdventureBoardDefinition,assembleAuthoredBoardDefinition,validateBoardDefinition,JOURNEY_AUTHORING_INSTRUCTION,BOARD_CANVAS_AUTHORING_CONSTRAINTS,type AdventureJourneyDefinition, requireBoardDefinition, renderBoardDefinition, type AdventureBoardDefinition } from '../shared/adventureBoardDefinition';
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import {assignmentPlannerContent, type AssignmentSourceExtraction} from "./assignmentSourceExtraction";
import { assertChildPublicationCommitted, resolveChildContextDir, resolveContextRoot, type ContextRootOptions } from "../utils/contextRoot";
import type { ActiveSessionPlan } from "../context/schemas/learningProfile";
import {
  createLearningCycle,
  getLearningCycle,
  projectLearningCycle,
  transitionLearningCycle,
  type AcademicPrediction,
  type LearningAssumption,
  type LearningCycleAgencyExperiment,
  type LearningCycleNodeContract,
  type LearningCycleRecordV2,
  type LearningObservation,
  type LearningCycleSpellingItem,
} from "./learningCycleRepository";
import { withInitialBoard } from "./learningBoardInstances";
import { createSpellingDiscoveryCycle } from "./learningCycleIngest";
import {
  renderDiscoveryCandidate, DISCOVERY_VERIFIER_VERSION,
  MATH_JOURNEY_CONTRACT, MATH_IMPLEMENTATION_REPAIR_CONTRACT, verifyMathJourneyAtReleaseViewports, DISCOVERY_RELEASE_VIEWPORTS, type JourneyScreenshots,
  reviewDiscoveryCandidate,
  withDiscoveryBrowserPage,
  parseEngineeringLessonProposal, recordEngineeringRepairEvidence, verifyEngineeringRepairEvidence, invalidateEngineeringRepairEvidence, freezeEngineeringLessonSnapshot, engineeringFeatures, engineeringLessonContext,
} from "./discoveryVisualReview";
import { OPENAI_REPAIR_MAX_OUTPUT_TOKENS, readOpenAiResponseStream } from "./openAiResponses";
import { judgeChildFacingScreens } from "./childFacingVisualGate";
import {
  validateBoardChoices,
  validateBoardGraph,
  validateBoardVisualContract,
} from "../shared/adventureBoardValidation";
import { requestForModel } from "./plannerTransport";

export function resolveDiscoveryRepairModel(input: {
  builderModel: string;
  environment: Record<string, string | undefined>;
}): { provider: "anthropic" | "openai"; model: string } {
  const model = input.environment.SUNNY_DISCOVERY_REPAIR_MODEL?.trim() || "gpt-5.6";
  return { provider: model.startsWith("gpt-") ? "openai" : "anthropic", model };
}

export function buildOpenAiDiscoveryRepairInput(content: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  return content.map((block) => {
    if (block.type === "text") return { type: "input_text", text: block.text };
    const source = block.source as { media_type?: string; data?: string } | undefined;
    if (block.type === "image" && source?.media_type && source.data) {
      return { type: "input_image", image_url: `data:${source.media_type};base64,${source.data}` };
    }
    throw new Error(`discovery_repair_content_unsupported:${String(block.type ?? "unknown")}`);
  });
}

export function estimateDiscoveryRepairCost(input: {
  provider: "anthropic" | "openai";
  inputTokens: number;
  outputTokens: number;
}): number {
  const rates = input.provider === "openai" ? { input: 4, output: 20 } : { input: 3, output: 15 };
  return input.inputTokens / 1_000_000 * rates.input + input.outputTokens / 1_000_000 * rates.output;
}

export type DiscoveryResponseContract = {
  mode: "tap_selection" | "tap_numeric_pad" | "drag_construct";
  representationId: string;
};

export type DiscoveryPresentationContract = {
  version: 1;
  visibleDisplayName: string | null;
  spokenTtsName: string | null;
  identityRule: string;
  audience: { age: number | null; grade: number | null; attentionSpan: unknown };
  readingAccess: unknown;
  academicItems: Array<{ itemId: string; prompt: string; representationSpec: string | null; acceptedValues: string[] }>;
  hostRuntime: {
    practiceInterstitials: string;
    completion: string;
    visualAuthority: string;
  };
};

function discoveryRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function buildDiscoveryPresentationContract(
  factualChildContext: unknown,
  academic: { evaluationId?: unknown; items?: unknown },
): DiscoveryPresentationContract {
  const root = discoveryRecord(factualChildContext) ?? {};
  const academicContext = discoveryRecord(root.academic) ?? root;
  const identity = discoveryRecord(academicContext.identity) ?? {};
  const demographics = discoveryRecord(academicContext.demographics) ?? {};
  const engagement = discoveryRecord(root.engagement) ?? {};
  const audience = discoveryRecord(engagement.audience) ?? {};
  const learningProfile = discoveryRecord(academicContext.learningProfile) ?? {};
  const visibleDisplayName = typeof identity.displayName === "string"
    ? identity.displayName
    : typeof audience.displayName === "string" ? audience.displayName : null;
  const spokenTtsName = typeof identity.ttsName === "string" ? identity.ttsName : visibleDisplayName;
  const readingAccess = learningProfile.readingAccess ?? engagement.readingAccess ?? null;
  const items = Array.isArray(academic.items) ? academic.items : [];
  return {
    version: 1,
    visibleDisplayName,
    spokenTtsName,
    identityRule: "Visible text must use visibleDisplayName. spokenTtsName is pronunciation guidance for audio only and must never replace the visible name.",
    audience: {
      age: typeof demographics.age === "number" ? demographics.age : typeof audience.age === "number" ? audience.age : null,
      grade: typeof demographics.grade === "number" ? demographics.grade : typeof audience.grade === "number" ? audience.grade : null,
      attentionSpan: demographics.attentionSpan ?? audience.attentionSpan ?? null,
    },
    readingAccess,
    academicItems: items.flatMap((value) => {
      const item = discoveryRecord(value);
      const correctAnswer = discoveryRecord(item?.correctAnswerContract);
      if (!item || typeof item.itemId !== "string" || typeof item.prompt !== "string") return [];
      return [{
        itemId: item.itemId,
        prompt: item.prompt,
        representationSpec: typeof item.representationSpec === "string" ? item.representationSpec : null,
        acceptedValues: Array.isArray(correctAnswer?.acceptedValues) ? correctAnswer.acceptedValues.filter((entry): entry is string => typeof entry === "string") : [],
      }];
    }),
    hostRuntime: {
      practiceInterstitials: "A short practice or explanation screen may appear before a scored item only when the browser journey proves its visible Continue control reaches that item.",
      completion: "After evaluation_complete, Sunny's host—not the generated iframe—shows rating, preparation status, and a safe exit. Do not require a duplicate iframe exit button.",
      visualAuthority: "Still reject unreadable, contradictory, misleading, clipped, obscured, or unusable generated content in every captured item state.",
    },
  };
}

export function buildDiscoveryRepairMessageContent(screenshotPaths: string[], prompt: string): Array<Record<string, unknown>> {
  return [
    ...screenshotPaths.map((screenshotPath) => ({
      type: "image",
      source: { type: "base64", media_type: "image/png", data: fs.readFileSync(screenshotPath).toString("base64") },
    })),
    { type: "text", text: prompt },
  ];
}

export function buildDiscoveryRepairDiagnostic(input: {
  response: { stop_reason?: string | null; usage?: unknown };
  textCharacters: number;
  screenshotPaths: string[];
  issues: string[];
  startedAt: number;
  finishedAt: number;
}): Record<string, unknown> {
  return {
    stopReason: input.response.stop_reason ?? "unknown",
    usage: input.response.usage ?? {},
    textCharacters: input.textCharacters,
    screenshotCount: input.screenshotPaths.length,
    screenshotPaths: input.screenshotPaths,
    issues: input.issues,
    latencyMs: Math.max(0, input.finishedAt - input.startedAt),
  };
}

function boundedCharacterEditCount(before: string, after: string, maximum: number): number {
  if (before === after) return 0;
  if (Math.abs(before.length - after.length) > maximum) return maximum + 1;
  const furthest = new Int32Array((maximum * 2) + 3);
  furthest.fill(-1);
  const offset = maximum + 1;
  furthest[offset + 1] = 0;
  const lastDistance = Math.min(maximum, before.length + after.length);
  for (let distance = 0; distance <= lastDistance; distance += 1) {
    for (let diagonal = -distance; diagonal <= distance; diagonal += 2) {
      const index = offset + diagonal;
      let beforeIndex: number;
      if (diagonal === -distance || (diagonal !== distance && furthest[index - 1]! < furthest[index + 1]!)) {
        beforeIndex = furthest[index + 1]!;
      } else {
        beforeIndex = furthest[index - 1]! + 1;
      }
      let afterIndex = beforeIndex - diagonal;
      while (beforeIndex < before.length && afterIndex < after.length && before[beforeIndex] === after[afterIndex]) {
        beforeIndex += 1;
        afterIndex += 1;
      }
      furthest[index] = beforeIndex;
      if (beforeIndex >= before.length && afterIndex >= after.length) return distance;
    }
  }
  return maximum + 1;
}

export function applyDiscoveryHtmlPatch(originalHtml: string, responseText: string): {
  html: string;
  replacementCount: number;
  changedOriginalCharacters: number;
  engineeringLesson?: ReturnType<typeof parseEngineeringLessonProposal>;
} {
  const source = responseText.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? responseText;
  let parsed: unknown;
  try {
    parsed = JSON.parse(source.trim());
  } catch {
    throw new Error("discovery_repair_patch_invalid_json");
  }
  const replacements = (parsed as { replacements?: unknown })?.replacements;
  if (!Array.isArray(replacements) || replacements.length < 1 || replacements.length > 8) {
    throw new Error("discovery_repair_patch_replacement_count_invalid");
  }
  const locateUniqueRange = (oldText: string, index: number): { start: number; end: number; matchedText: string } => {
    const exactStart = originalHtml.indexOf(oldText);
    if (exactStart >= 0) {
      if (originalHtml.indexOf(oldText, exactStart + 1) >= 0) throw new Error(`discovery_repair_patch_old_text_not_unique:${index}`);
      return { start: exactStart, end: exactStart + oldText.length, matchedText: oldText };
    }
    const tokens = oldText.trim().split(/\s+/).filter(Boolean);
    const pattern = tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
    const matches = [...originalHtml.matchAll(new RegExp(pattern, "g"))];
    if (matches.length < 1) throw new Error(`discovery_repair_patch_old_text_missing:${index}`);
    if (matches.length > 1) throw new Error(`discovery_repair_patch_old_text_not_unique:${index}`);
    const match = matches[0]!;
    return { start: match.index!, end: match.index! + match[0].length, matchedText: match[0] };
  };
  const ranges = replacements.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object") throw new Error(`discovery_repair_patch_invalid:${index}`);
    const { oldText, newText, reason } = candidate as Record<string, unknown>;
    if (typeof oldText !== "string" || !oldText || typeof newText !== "string" || typeof reason !== "string" || !reason.trim()) {
      throw new Error(`discovery_repair_patch_invalid:${index}`);
    }
    if (oldText === newText) throw new Error(`discovery_repair_patch_noop:${index}`);
    if (/<\/?(?:html|body)\b|<!doctype/i.test(oldText) || /<\/?(?:html|body)\b|<!doctype/i.test(newText)) {
      throw new Error(`discovery_repair_patch_document_replacement_forbidden:${index}`);
    }
    const match = locateUniqueRange(oldText, index);
    return { start: match.start, end: match.end, oldText: match.matchedText, newText };
  });
  const scopeLimit = Math.max(1_000, Math.floor(originalHtml.length * 0.2));
  let changedOriginalCharacters = 0;
  for (const range of ranges) {
    const remaining = scopeLimit - changedOriginalCharacters;
    const changed = boundedCharacterEditCount(range.oldText, range.newText, remaining);
    if (changed > remaining) throw new Error("discovery_repair_patch_scope_exceeded");
    changedOriginalCharacters += changed;
  }
  const sorted = [...ranges].sort((a, b) => b.start - a.start);
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index - 1]!.start < sorted[index]!.end) throw new Error("discovery_repair_patch_overlap");
  }
  let html = originalHtml;
  for (const range of sorted) html = `${html.slice(0, range.start)}${range.newText}${html.slice(range.end)}`;
  let engineeringLesson: ReturnType<typeof parseEngineeringLessonProposal> | undefined;
  if ((parsed as { engineeringLesson?: unknown }).engineeringLesson != null) {
    try { engineeringLesson = parseEngineeringLessonProposal((parsed as { engineeringLesson: unknown }).engineeringLesson); }
    catch (error) { console.warn(" 🎮 [engineering-evidence] [proposal] [ignored-invalid]", error instanceof Error ? error.message : String(error)); }
  }
  return { html, replacementCount: ranges.length, changedOriginalCharacters, ...(engineeringLesson ? { engineeringLesson } : {}) };
}

export function buildDiscoveryRepairPrompt(input: {
  issues: string[];
  runtimeContractJson: string;
  contractHash: string;
  academic: unknown;
  designHash: string;
  design: unknown;
  html: string;
  presentationContract?: DiscoveryPresentationContract;
}): string {
  return `You are Sunny's Experience Creator repairing only the implementation of a frozen Discovery experience. The attached images include the opening screens and exact failed journey states. Preserve #sunny-discovery-contract JSON and window.__SUNNY_DISCOVERY_TEST__.evaluate: this side-effect-free bridge must use the same scoring logic as the child-facing controls. Do not add child-state, API, storage, currency, speech-synthesis, or oscillator access. ${MATH_IMPLEMENTATION_REPAIR_CONTRACT} ${MATH_JOURNEY_CONTRACT}

RENDERING AND RUNTIME DEFECTS:
${input.issues.map((issue) => `- ${issue}`).join("\n")}

RUNTIME CONTRACT JSON:
${input.runtimeContractJson}

ACADEMIC CONTRACT HASH: ${input.contractHash}
${JSON.stringify(input.academic, null, 2)}

DESIGN HASH: ${input.designHash}
${JSON.stringify(input.design, null, 2)}

CHILD PRESENTATION AND HOST CONTRACT:
${JSON.stringify(input.presentationContract ?? null, null, 2)}

CURRENT HTML:
${input.html}`;
}

export type MathDiscoveryEvaluationItem = {
  itemId: string;
  constructId: string;
  prompt: string;
  representationSpec?: string;
  responseContract: DiscoveryResponseContract;
  correctAnswerContract: { acceptedValues: string[] };
  difficultyBoundary: string;
  exposureId: string;
  possibleConfounds: string[];
  falsifyingEvidence: string[];
  measurementKeys: string[];
};

export type MathDiscoveryProbeActivity = {
  nodeId: string;
  title: string;
  itemIds: string[];
};

export type MathDiscoveryProbeArtifact = {
  nodeId: string;
  artifactId: string;
  htmlPath: string;
  artworkPath: string;
  contractHash: string;
  artifactHash: string;
};

export type MathDiscoveryEvaluationContract = {
  journey?:AdventureJourneyDefinition;
  boardDefinition?: AdventureBoardDefinition;
  evaluationId: string;
  title: string;
  assignmentEvidenceIds: string[];
  constructs: Array<{ constructId: string; prerequisiteIds: string[] }>;
  items: MathDiscoveryEvaluationItem[];
  /** Planner-owned Probe Board grouping. Absent only on legacy one-node Discovery contracts. */
  probeActivities?: MathDiscoveryProbeActivity[];
  /**
   * Independently verified Probe node artifacts. When absent, `artifact` is the
   * legacy shared HTML used by every Probe activity. When present, an activity
   * without a matching row is still being generated and remains locked.
   */
  probeArtifacts?: MathDiscoveryProbeArtifact[];
  artifact: {
    artifactId: string;
    htmlPath: string;
    artworkPath: string;
    contractHash: string;
    artifactHash: string;
  };
};

type DiscoveryAcademicContract = Omit<MathDiscoveryEvaluationContract, "artifact">;

function discoveryProbeActivities(
  contract: Pick<MathDiscoveryEvaluationContract, "evaluationId" | "title" | "items" | "probeActivities">,
): MathDiscoveryProbeActivity[] {
  const activities = contract.probeActivities ?? [{
    nodeId: contract.evaluationId,
    title: contract.title,
    itemIds: contract.items.map(item => item.itemId),
  }];
  if (activities.length === 0) throw new Error("discovery_probe_activity_missing");
  const knownItemIds = new Set(contract.items.map(item => item.itemId));
  const seenNodeIds = new Set<string>();
  const seenTitles = new Set<string>();
  const seenItemIds = new Set<string>();
  for (const activity of activities) {
    if (!activity.nodeId.trim() || activity.nodeId === "start" || seenNodeIds.has(activity.nodeId)) throw new Error(`discovery_probe_activity_id_invalid:${activity.nodeId}`);
    if (!activity.title.trim() || seenTitles.has(activity.title)) throw new Error(`discovery_probe_activity_title_invalid:${activity.nodeId}`);
    if (!activity.itemIds.length) throw new Error(`discovery_probe_activity_items_missing:${activity.nodeId}`);
    seenNodeIds.add(activity.nodeId);
    seenTitles.add(activity.title);
    for (const itemId of activity.itemIds) {
      if (!knownItemIds.has(itemId)) throw new Error(`discovery_probe_activity_item_unknown:${activity.nodeId}:${itemId}`);
      if (seenItemIds.has(itemId)) throw new Error(`discovery_probe_activity_item_duplicate:${itemId}`);
      seenItemIds.add(itemId);
    }
  }
  const missing = [...knownItemIds].filter(itemId => !seenItemIds.has(itemId));
  if (missing.length) throw new Error(`discovery_probe_activity_item_unassigned:${missing.join(",")}`);
  return activities;
}

function discoveryProbeActivityUrl(htmlPath: string, nodeId: string): string {
  const separator = htmlPath.includes("?") ? "&" : "?";
  return `${htmlPath}${separator}probeActivity=${encodeURIComponent(nodeId)}`;
}

function discoveryProbeArtifact(
  contract: MathDiscoveryEvaluationContract,
  nodeId: string,
): MathDiscoveryProbeArtifact | undefined {
  if (contract.probeArtifacts === undefined) {
    return {
      nodeId,
      ...contract.artifact,
      htmlPath: discoveryProbeActivityUrl(contract.artifact.htmlPath, nodeId),
    };
  }
  const matching = contract.probeArtifacts.filter((artifact) => artifact.nodeId === nodeId);
  if (matching.length > 1) throw new Error(`discovery_probe_artifact_duplicate:${nodeId}`);
  return matching[0];
}

const DISCOVERY_RESPONSE_MODES = new Set<DiscoveryResponseContract["mode"]>([
  "tap_selection",
  "tap_numeric_pad",
  "drag_construct",
]);

function assertDiscoveryResponseContracts(
  contract: Pick<DiscoveryAcademicContract, "items">,
): void {
  for (const item of contract.items) {
    const response = item.responseContract as unknown;
    if (
      !response
      || typeof response !== "object"
      || !DISCOVERY_RESPONSE_MODES.has((response as DiscoveryResponseContract).mode)
      || typeof (response as DiscoveryResponseContract).representationId !== "string"
      || !(response as DiscoveryResponseContract).representationId.trim()
    ) {
      throw new Error(`discovery_response_contract_invalid:${item.itemId}`);
    }
  }
}

const DISCOVERY_NUMBER_WORDS = new Map<string, number>([
  ["one", 1], ["two", 2], ["three", 3], ["four", 4], ["five", 5], ["six", 6],
  ["seven", 7], ["eight", 8], ["nine", 9], ["ten", 10], ["eleven", 11], ["twelve", 12],
  ["ones", 1], ["twos", 2], ["threes", 3], ["fours", 4], ["fives", 5], ["sixes", 6],
  ["sevens", 7], ["eights", 8], ["nines", 9], ["tens", 10], ["elevens", 11], ["twelves", 12],
]);

function namedInterval(constructId: string): number | undefined {
  const normalized = constructId.toLowerCase();
  const numeric = normalized.match(/(?:by|interval)[-_:](\d{1,3})(?:\D|$)/)?.[1];
  if (numeric) return Number(numeric);
  const word = normalized.match(/(?:by|interval)[-_:]([a-z]+)(?:\D|$)/)?.[1];
  return word ? DISCOVERY_NUMBER_WORDS.get(word) : undefined;
}

function representedInterval(representationSpec: string): number | undefined {
  const explicit = representationSpec.match(/\binterval(?:\s+of)?\s*[:=(]?\s*(\d{1,3})\b/i)?.[1];
  return explicit ? Number(explicit) : undefined;
}

/** Rejects obvious contradictions between evidence labels and frozen representations. */
export function assertDiscoveryConstructSemantics(
  contract: { items: Array<Pick<MathDiscoveryEvaluationItem, "itemId" | "constructId" | "representationSpec">> },
): void {
  for (const item of contract.items) {
    const claimed = namedInterval(item.constructId);
    const observed = representedInterval(item.representationSpec ?? "");
    if (claimed !== undefined && observed !== undefined && claimed !== observed) {
      throw new Error(
        `discovery_construct_representation_mismatch:${item.itemId}:claimed=${claimed}:observed=${observed}`,
      );
    }
  }
}

type DiscoveryRuntimeContract = {
  items: Array<{
    itemId: string;
    constructId: string;
    acceptedValues: string[];
  }>;
};

function expectedDiscoveryRuntimeContract(
  academic: Pick<DiscoveryAcademicContract, "items">,
): DiscoveryRuntimeContract {
  return {
    items: academic.items.map((item) => ({
      itemId: item.itemId,
      constructId: item.constructId,
      acceptedValues: [...item.correctAnswerContract.acceptedValues],
    })),
  };
}

function readDiscoveryRuntimeContract(html: string): DiscoveryRuntimeContract {
  const source = html.match(
    /<script\b[^>]*\bid=["']sunny-discovery-contract["'][^>]*>([\s\S]*?)<\/script>/i,
  )?.[1];
  if (!source) throw new Error("discovery_runtime_contract_missing");
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error("discovery_runtime_contract_invalid_json");
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { items?: unknown }).items)) {
    throw new Error("discovery_runtime_contract_invalid");
  }
  const items = (parsed as { items: unknown[] }).items.map((item) => {
    if (!item || typeof item !== "object") throw new Error("discovery_runtime_contract_invalid_item");
    const candidate = item as Record<string, unknown>;
    if (
      typeof candidate.itemId !== "string"
      || typeof candidate.constructId !== "string"
      || !Array.isArray(candidate.acceptedValues)
      || candidate.acceptedValues.some((value) => typeof value !== "string")
    ) {
      throw new Error("discovery_runtime_contract_invalid_item");
    }
    return {
      itemId: candidate.itemId,
      constructId: candidate.constructId,
      acceptedValues: candidate.acceptedValues as string[],
    };
  });
  return { items };
}

export function validateDiscoveryAcademicBinding(
  html: string,
  academic: Pick<DiscoveryAcademicContract, "items">,
): void {
  const expected = expectedDiscoveryRuntimeContract(academic);
  const actual = readDiscoveryRuntimeContract(html);
  if (actual.items.length !== expected.items.length) {
    throw new Error("discovery_runtime_contract_item_count_mismatch");
  }
  const actualById = new Map(actual.items.map((item) => [item.itemId, item]));
  if (actualById.size !== actual.items.length) {
    throw new Error("discovery_runtime_contract_duplicate_item");
  }
  for (const item of expected.items) {
    const bound = actualById.get(item.itemId);
    if (!bound) throw new Error(`discovery_runtime_contract_item_missing:${item.itemId}`);
    if (bound.constructId !== item.constructId) {
      throw new Error(`discovery_runtime_contract_construct_mismatch:${item.itemId}`);
    }
    const expectedValues = [...item.acceptedValues].sort();
    const actualValues = [...bound.acceptedValues].sort();
    if (JSON.stringify(actualValues) !== JSON.stringify(expectedValues)) {
      throw new Error(`discovery_runtime_contract_answers_mismatch:${item.itemId}`);
    }
  }
}

export async function verifyDiscoveryRuntimeScoring(input: {
  html: string;
  academic: Pick<DiscoveryAcademicContract, "items"> & Partial<Pick<DiscoveryAcademicContract, "evaluationId" | "title" | "probeActivities">>;
  outputDir: string;
}): Promise<JourneyScreenshots> {
  validateDiscoveryAcademicBinding(input.html, input.academic);
  fs.mkdirSync(input.outputDir, { recursive: true });
  await withDiscoveryBrowserPage(input.html, async (page) => {
    for (const item of input.academic.items) {
      for (const acceptedValue of item.correctAnswerContract.acceptedValues) {
        const result = await page.evaluate(
          ({ itemId, attemptedValue }) => {
            const runtime = (globalThis as unknown as {
              __SUNNY_DISCOVERY_TEST__?: {
                evaluate?: (id: string, value: string) => unknown;
              };
            }).__SUNNY_DISCOVERY_TEST__;
            if (typeof runtime?.evaluate !== "function") {
              throw new Error("discovery_runtime_scoring_bridge_missing");
            }
            return runtime.evaluate(itemId, attemptedValue);
          },
          { itemId: item.itemId, attemptedValue: acceptedValue },
        ) as { itemId?: unknown; constructId?: unknown; correct?: unknown };
        if (
          result?.itemId !== item.itemId
          || result.constructId !== item.constructId
          || result.correct !== true
        ) {
          throw new Error(`discovery_runtime_scoring_mismatch:${item.itemId}:${acceptedValue}`);
        }
      }
      const rejectedValue = `__sunny_reject__${hashDiscoveryContract(item.itemId).slice(0, 12)}`;
      const rejected = await page.evaluate(
        ({ itemId, attemptedValue }) => {
          const runtime = (globalThis as unknown as {
            __SUNNY_DISCOVERY_TEST__?: {
              evaluate?: (id: string, value: string) => unknown;
            };
          }).__SUNNY_DISCOVERY_TEST__;
          if (typeof runtime?.evaluate !== "function") {
            throw new Error("discovery_runtime_scoring_bridge_missing");
          }
          return runtime.evaluate(itemId, attemptedValue);
        },
        { itemId: item.itemId, attemptedValue: rejectedValue },
      ) as { itemId?: unknown; constructId?: unknown; correct?: unknown };
      if (
        rejected?.itemId !== item.itemId
        || rejected.constructId !== item.constructId
        || rejected.correct !== false
      ) {
        throw new Error(`discovery_runtime_reject_mismatch:${item.itemId}`);
      }
    }
  });
  const activities = input.academic.probeActivities
    ? discoveryProbeActivities({
        evaluationId: input.academic.evaluationId ?? "probe-board",
        title: input.academic.title ?? "Probe Board",
        items: input.academic.items as MathDiscoveryEvaluationItem[],
        probeActivities: input.academic.probeActivities,
      })
    : [{ nodeId: input.academic.evaluationId ?? "legacy-discovery", title: input.academic.title ?? "Discovery", itemIds: input.academic.items.map(item => item.itemId) }];
  const journeyScreenshots = Object.assign([] as string[], { captures: [] as NonNullable<JourneyScreenshots["captures"]> }) as JourneyScreenshots;
  const htmlHash = hashDiscoveryContract(input.html);
  for (const activity of activities) {
    const itemIds = new Set(activity.itemIds);
    const items = input.academic.items.filter(item => itemIds.has(item.itemId));
    const safeNodeId = activity.nodeId.replace(/[^a-z0-9_-]/gi, "_");
    const activityScreenshots = await verifyMathJourneyAtReleaseViewports({
      html: input.html,
      outputDir: path.join(input.outputDir, htmlHash.slice(0, 16), safeNodeId),
      completionType: "evaluation_complete",
      itemIds: activity.itemIds,
      verifyIncorrectResponseAdvances: true,
      verifyNotSureAdvances: Boolean(input.academic.probeActivities),
      acceptedValuesByItem: Object.fromEntries(items.map(item => [item.itemId, item.correctAnswerContract.acceptedValues])),
      frozenPromptsByItem: Object.fromEntries(items.map(item => [item.itemId, item.prompt])),
      ...(input.academic.probeActivities ? { urlSearch: `?probeActivity=${encodeURIComponent(activity.nodeId)}` } : {}),
    });
    journeyScreenshots.push(...activityScreenshots);
    journeyScreenshots.captures!.push(...(activityScreenshots.captures ?? []));
  }
  atomicJson(path.join(input.outputDir,"acceptance.json"), {passed:true,verifierVersion:DISCOVERY_VERIFIER_VERSION,htmlHash,academicHash:hashDiscoveryContract(input.academic.items),viewports:DISCOVERY_RELEASE_VIEWPORTS,completedItemIds:input.academic.items.map(item=>item.itemId),completedProbeActivityIds:activities.map(activity=>activity.nodeId),screenshots:[...journeyScreenshots],captures:journeyScreenshots.captures ?? [],verifiedAt:new Date().toISOString()});
  console.log(` 🎮 [adaptive-math] [discovery-runtime-scoring] [passed] items=${input.academic.items.length}`);
  return journeyScreenshots;
}

function toolInput(response: unknown, name: string): Record<string, unknown> {
  const content = (response as { content?: Array<{ type?: string; name?: string; input?: unknown }> }).content ?? [];
  const block = content.find((entry) => entry.type === "tool_use" && entry.name === name);
  if (!block?.input || typeof block.input !== "object") throw new Error(`discovery_provider_contract_missing:${name}`);
  return block.input as Record<string, unknown>;
}

function responseText(response: unknown): string {
  return ((response as { content?: Array<{ type?: string; text?: string }> }).content ?? [])
    .filter((entry) => entry.type === "text")
    .map((entry) => entry.text ?? "")
    .join("\n");
}

function standaloneHtml(value: string): string {
  const fenced = value.match(/```(?:html)?\s*([\s\S]*?)```/i)?.[1] ?? value;
  const html = fenced.match(/<!doctype html[\s\S]*<\/html>/i)?.[0] ?? fenced.match(/<html[\s\S]*<\/html>/i)?.[0];
  if (!html) throw new Error("discovery_complete_html_missing");
  for (const event of ["evaluation_ready", "evaluation_attempt", "evaluation_complete"]) {
    if (!html.includes(event)) throw new Error(`discovery_runtime_event_missing:${event}`);
  }
  if (/localStorage|sessionStorage|indexedDB|speechSynthesis|OscillatorNode|createOscillator/i.test(html)) {
    throw new Error("discovery_forbidden_runtime_capability");
  }
  return html;
}

function discoveryArtifactLocations(input: { rootDir: string; childId: string; homeworkId: string }) {
  if (!/^[\w.-]+$/.test(input.homeworkId)) throw new Error("discovery_homework_id_invalid");
  const storageDir = path.join(resolveChildContextDir(input.childId, { rootDir: input.rootDir }), "homework", "games", input.homeworkId);
  const launchBase = `/api/homework/game/${encodeURIComponent(input.childId)}/${encodeURIComponent(input.homeworkId)}`;
  return {
    storageDir,
    htmlFile: path.join(storageDir, "discovery.html"),
    artworkFile: path.join(storageDir, "discovery-background.svg"),
    htmlPath: `${launchBase}/discovery.html`,
    artworkPath: `${launchBase}/discovery-background.svg`,
  };
}

export async function ensureDiscoveryArtifactsAreServed(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  contract: MathDiscoveryEvaluationContract;
}): Promise<MathDiscoveryEvaluationContract> {
  const rootDir = input.rootDir ?? process.cwd();
  const locations = discoveryArtifactLocations({ rootDir, childId: input.childId, homeworkId: input.homeworkId });
  fs.mkdirSync(locations.storageDir, { recursive: true });
  if (input.contract.probeArtifacts !== undefined) {
    if (!fs.existsSync(locations.artworkFile)) {
      throw new Error("discovery_published_artwork_missing");
    }
    const activities = discoveryProbeActivities(input.contract);
    const verifiedArtifacts: MathDiscoveryProbeArtifact[] = [];
    for (const artifact of input.contract.probeArtifacts) {
      const activity = activities.find(candidate => candidate.nodeId === artifact.nodeId);
      if (!activity) throw new Error(`discovery_probe_artifact_activity_unknown:${artifact.nodeId}`);
      const filename = path.basename(new URL(artifact.htmlPath, "http://sunny.local").pathname);
      const htmlFile = path.join(locations.storageDir, filename);
      if (!fs.existsSync(htmlFile)) throw new Error(`discovery_published_probe_artifact_missing:${artifact.nodeId}`);
      const html = fs.readFileSync(htmlFile, "utf8");
      if (hashDiscoveryContract(html) !== artifact.artifactHash) throw new Error(`discovery_artifact_hash_mismatch:${artifact.nodeId}`);
      const academic: DiscoveryAcademicContract = {
        ...input.contract,
        items: input.contract.items.filter(item => activity.itemIds.includes(item.itemId)),
        probeActivities: [activity],
      };
      await verifyDiscoveryRuntimeScoring({ html, academic, outputDir: path.join(resolveAdaptiveMathDraftDir(input.childId, input.homeworkId, { rootDir }), "runtime-verification", artifact.nodeId.replace(/[^a-z0-9_-]/gi, "_")) });
      verifiedArtifacts.push({ ...artifact, artworkPath: locations.artworkPath });
    }
    const firstArtifact = verifiedArtifacts[0];
    if (!firstArtifact) throw new Error("discovery_first_probe_artifact_missing");
    const contract: MathDiscoveryEvaluationContract = {
      ...input.contract,
      probeArtifacts: verifiedArtifacts,
      artifact: { ...firstArtifact },
    };
    atomicJson(path.join(resolveAdaptiveMathDraftDir(input.childId, input.homeworkId, { rootDir }), "discovery-contract.json"), contract);
    console.log(` 🎮 [adaptive-math] [discovery-artifacts] [verified] child=${input.childId} homework=${input.homeworkId} nodes=${verifiedArtifacts.length}`);
    return contract;
  }
  const legacyHtml = path.join(rootDir, "public", "games", input.homeworkId, "discovery.html");
  const legacyArtwork = path.join(rootDir, "public", "generated", input.homeworkId, "discovery-background.svg");
  let migrated = false;
  if (!fs.existsSync(locations.htmlFile) && fs.existsSync(legacyHtml)) {
    fs.copyFileSync(legacyHtml, locations.htmlFile);
    migrated = true;
  }
  if (!fs.existsSync(locations.artworkFile) && fs.existsSync(legacyArtwork)) {
    fs.copyFileSync(legacyArtwork, locations.artworkFile);
    migrated = true;
  }
  if (!fs.existsSync(locations.htmlFile) || !fs.existsSync(locations.artworkFile)) {
    throw new Error(`discovery_published_artifact_missing:html=${fs.existsSync(locations.htmlFile)}:artwork=${fs.existsSync(locations.artworkFile)}`);
  }
  const html = fs.readFileSync(locations.htmlFile, "utf8");
  const draftDir = resolveAdaptiveMathDraftDir(input.childId, input.homeworkId, { rootDir });
  try {
    if (hashDiscoveryContract(html) !== input.contract.artifact.artifactHash) throw new Error("discovery_artifact_hash_mismatch");
    await verifyDiscoveryRuntimeScoring({ html, academic: input.contract, outputDir: path.join(draftDir, "runtime-verification") });
  } catch (error) {
    invalidateEngineeringRepairEvidence(path.join(draftDir, "provider-diagnostics/discovery.engineering-repair.json"));
    throw error;
  }
  const contract = {
    ...input.contract,
    artifact: {
      ...input.contract.artifact,
      htmlPath: locations.htmlPath,
      artworkPath: locations.artworkPath,
    },
  };
  atomicJson(path.join(resolveChildContextDir(input.childId, { rootDir }), "homework", "direct-drafts", input.homeworkId, "discovery-contract.json"), contract);
  console.log(` 🎮 [adaptive-math] [discovery-artifacts] [${migrated ? "migrated" : "verified"}] child=${input.childId} homework=${input.homeworkId}`);
  return contract;
}

// Diagnostics are engineering evidence only. They never repair, retry, grade,
// or assign blame, and failure to write them must not mask the original error.
const providerRequestDiagnostic = new AsyncLocalStorage<(request: unknown) => void>();
function diagnosticJson(value: unknown): string {
  const secrets = Object.entries(process.env).filter(([key, value]) => /(?:KEY|TOKEN|SECRET|PASSWORD)$/i.test(key) && value && value.length >= 8).map(([,value]) => value!);
  return JSON.stringify(value, (key, item) => {
    if (/^(?:headers|authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)$/i.test(key)) return '[REDACTED]';
    if (typeof item !== 'string') return item;
    for (const secret of secrets) item = item.split(secret).join('[REDACTED]');
    return item.replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]');
  }, 2);
}
function diagnosticCodeVersion(): {commit: string | null; trackedChanges: boolean | null; buildId: string | null} {
  const buildId = process.env.SUNNY_BUILD_ID ?? null;
  try {
    const cwd = path.resolve(__dirname, '../..');
    return {buildId,commit:execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8',timeout:2000}).trim(),
      trackedChanges:Boolean(execFileSync('git',['diff','--name-only','HEAD'],{cwd,encoding:'utf8',timeout:2000}).trim())};
  } catch {
    console.warn(' 🎮 [generation] [diagnostic-code-version] [unavailable]');
    return {buildId,commit:null,trackedChanges:null};
  }
}
function writeGenerationDiagnostic(file: string, value: unknown): void {
  try {
    fs.mkdirSync(path.dirname(file), {recursive:true});
    const temporary = `${file}.${randomUUID()}.tmp`;
    fs.writeFileSync(temporary, diagnosticJson(value), {mode:0o600});
    fs.renameSync(temporary,file);
  } catch {
    console.error(' 🎮 [generation] [diagnostic-write] [failed] original_error_preserved');
  }
}
/** Called with the exact SDK request body, before transport; no SDK/client headers. */
export function recordProviderRequestDetails(request: unknown): void {
  providerRequestDiagnostic.getStore()?.(request);
}
export function recordGenerationFailure(input: {draftDir:string;childId:string;homeworkId:string;stage:string | (() => string);startedAt:number;error:unknown}): void {
  try {
    const directory = path.join(input.draftDir,'provider-receipts');
    const providerStages = (fs.existsSync(directory) ? fs.readdirSync(directory) : []).filter(file=>file.endsWith('.stage.json')).map(file=>{
      const stageFile=path.join(directory,file), stage=file.slice(0,-'.stage.json'.length);
      try {
        const {requestHash}=JSON.parse(fs.readFileSync(stageFile,'utf8'));
        if(!/^[a-f0-9]{64}$/.test(requestHash)) throw new Error('invalid_request_hash');
        const receiptFile=path.join(directory,`${requestHash}.json`), receipt=JSON.parse(fs.readFileSync(receiptFile,'utf8'));
        const requestFile=path.join(input.draftDir,'provider-diagnostics',`${requestHash}.attempt-${receipt.attempts?.length ?? 1}.request.json`);
        const end=Date.parse(receipt.receivedAt ?? receipt.finishedAt), start=Date.parse(receipt.startedAt);
        return {stage,requestHash,receiptFile,requestFile:fs.existsSync(requestFile)?requestFile:null,
          status:receipt.status,model:receipt.model,provider:receipt.provider,startedAt:receipt.startedAt,
          finishedAt:receipt.receivedAt ?? receipt.finishedAt,elapsedMs:Number.isFinite(end-start)?end-start:null,
          receiptHash:hashDiscoveryContract(receipt)};
      } catch { return {stage,stageFile,diagnostic:'receipt_unreadable'}; }
    });
    const file=path.join(input.draftDir,'provider-diagnostics',`${Date.now()}-${randomUUID()}.failure.json`);
    writeGenerationDiagnostic(file,{version:1,childId:input.childId,homeworkId:input.homeworkId,stage:typeof input.stage === 'function' ? input.stage() : input.stage,
      runId:process.env.SUNNY_CERTIFICATION_RUN_ID ?? null,sessionId:process.env.SUNNY_SESSION_ID ?? null,
      recordedAt:new Date().toISOString(),elapsedMs:Date.now()-input.startedAt,code:diagnosticCodeVersion(),
      error:input.error instanceof Error ? {name:input.error.name,message:input.error.message,stack:input.error.stack} : {message:String(input.error)},
      diagnosis:'unassigned',artifactDirectory:input.draftDir,providerStages});
    if(fs.existsSync(file)) console.error(` 🎮 [generation] [failure-diagnostic] [saved] file=${file}`);
  } catch {
    console.error(' 🎮 [generation] [diagnostic-capture] [failed] original_error_preserved');
  }
}

/** One durable receipt boundary for Discovery and targeted Creator work. */
export function hasReceivedMathProviderStage(draftDir: string, stage: string): boolean {
  return readReceivedMathProviderStage(draftDir, stage) !== undefined;
}
/** The saved provider answer for a stage, read only: never sends, and undefined unless it was received. */
export function readReceivedMathProviderStage(draftDir: string, stage: string): unknown {
  const receipts = path.join(draftDir, "provider-receipts");
  const stageFile = path.join(receipts, `${stage}.stage.json`);
  if (!fs.existsSync(stageFile)) return undefined;
  const saved = JSON.parse(fs.readFileSync(stageFile, "utf8"));
  if (!/^[a-f0-9]{64}$/.test(saved?.requestHash)) throw new Error(`provider_receipt_invalid:${stageFile}`);
  const receiptFile = path.join(receipts, `${saved.requestHash}.json`);
  if (!fs.existsSync(receiptFile)) throw new Error(`provider_receipt_invalid:${receiptFile}`);
  const receipt = JSON.parse(fs.readFileSync(receiptFile, "utf8"));
  return receipt.status === "received" && receipt.response != null ? receipt.response : undefined;
}

/** Network errors that mean no connection was ever opened, so nothing was sent (2026-12-02). */
const NEVER_CONNECTED = /\b(ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|ENETDOWN)\b/;
function connectionCauseCodes(error: unknown): string[] {
  const codes: string[] = [];
  for (let cause = (error as { cause?: unknown }).cause, depth = 0; cause && depth < 5; cause = (cause as { cause?: unknown }).cause, depth += 1) {
    const code = (cause as { code?: unknown }).code;
    if (typeof code === "string") codes.push(code);
  }
  return codes;
}

export async function runMathProviderStage<T>(input: {
  draftDir: string; stage: string; model: string; request: unknown;
  execute: () => Promise<T>; beforeRequest?: () => void; retryUncertain?: boolean;
}): Promise<T> {
  type ProviderAttempt = {
    attempt: number;
    startedAt: string;
    finishedAt?: string;
    status: "in_flight" | "received" | "rejected" | "outcome_uncertain" | "not_sent";
    error?: string;
    code?: number;
  };
  type ProviderReceipt = {
    status: "in_flight" | "received" | "rejected" | "outcome_uncertain" | "not_sent";
    response?: T;
    requestHash?: string;
    model?: string;
    provider?: string;
    startedAt?: string;
    receivedAt?: string;
    attempts?: ProviderAttempt[];
  };
  const provider = input.model.startsWith("gpt-") ? "openai" : "anthropic";
  const requestHash = hashDiscoveryContract({ provider, request: input.request });
  const receipts = path.join(input.draftDir, "provider-receipts");
  const stageFile = path.join(receipts, `${input.stage}.stage.json`);
  const readReceipt = (file: string): ProviderReceipt | undefined => {
    if (!fs.existsSync(file)) return undefined;
    try { const value=JSON.parse(fs.readFileSync(file,"utf8")); if (!value || typeof value!=="object") throw new Error("invalid"); return value; }
    catch { throw new Error(`provider_receipt_invalid:${file}`); }
  };
  const stage = readReceipt(stageFile);
  if (stage && (typeof stage.requestHash!=="string" || !/^[a-f0-9]{64}$/.test(stage.requestHash))) throw new Error(`provider_receipt_invalid:${stageFile}`);
  const receiptFile = path.join(receipts, `${requestHash}.json`);
  const priorFile = stage?.requestHash ? path.join(receipts,`${stage.requestHash}.json`) : receiptFile;
  const prior = readReceipt(priorFile);
  if (stage && !prior) throw new Error(`provider_receipt_invalid:${priorFile}`);
  // The provider refused this exact request before and the stage moved on to a fallback: replay the same refusal, so
  // the caller takes the same fallback after a restart instead of blocking (BUGS.md S16). No provider call.
  const refused = priorFile !== receiptFile && prior?.status === "received" ? readReceipt(receiptFile) : undefined;
  const refusal = refused?.status === "rejected" ? refused.attempts?.at(-1) : undefined;
  if (refusal?.error) {
    console.log(` 🎮 [adaptive-math] [provider-request] [rejection-replayed] stage=${input.stage}`);
    throw Object.assign(new Error(refusal.error), refusal.code ? { status: refusal.code } : {});
  }
  if (prior?.status === "received" && priorFile !== receiptFile) throw new Error(`provider_stage_request_changed:${input.stage}`);
  if (["in_flight", "outcome_uncertain"].includes(prior?.status ?? "") && (!input.retryUncertain || priorFile!==receiptFile)) throw new Error(`provider_outcome_uncertain:${priorFile}`);
  const saved = readReceipt(receiptFile);
  if (saved && (!["received","rejected","in_flight","outcome_uncertain","not_sent"].includes(saved.status) || (saved.status==="received" && !saved.response))) throw new Error(`provider_receipt_invalid:${receiptFile}`);
  if (saved?.status==="received") return saved.response!;
  if (["in_flight", "outcome_uncertain"].includes(saved?.status ?? "") && !input.retryUncertain) throw new Error(`provider_outcome_uncertain:${receiptFile}`);
  input.beforeRequest?.();
  const previousAttempts: ProviderAttempt[] = Array.isArray(saved?.attempts)
    ? saved.attempts
    : saved
      ? [{
          attempt: 1,
          startedAt: saved.startedAt ?? new Date().toISOString(),
          status: saved.status === "in_flight" ? "outcome_uncertain" : saved.status,
          ...(saved.status === "in_flight" ? { error: "prior_process_ended_without_provider_outcome" } : {}),
        }]
      : [];
  if (saved && ["in_flight", "outcome_uncertain"].includes(saved.status) && input.retryUncertain) {
    console.log(` 🎮 [adaptive-math] [provider-request] [retry-authorized] stage=${input.stage} attempt=${previousAttempts.length + 1}`);
  }
  const startedAt = new Date().toISOString();
  const attempts: ProviderAttempt[] = [
    ...previousAttempts,
    { attempt: previousAttempts.length + 1, startedAt, status: "in_flight" },
  ];
  atomicJson(stageFile, {requestHash});
  atomicJson(receiptFile, {status:"in_flight",provider,model:input.model,startedAt,attempts});
  const requestDiagnosticFile=path.join(input.draftDir,'provider-diagnostics',`${requestHash}.attempt-${attempts.length}.request.json`);
  const diagnostic={version:1,stage:input.stage,requestHash,model:input.model,provider,startedAt,code:diagnosticCodeVersion(),context:input.request};
  writeGenerationDiagnostic(requestDiagnosticFile,diagnostic);
  try {
    const response = await providerRequestDiagnostic.run(request=>writeGenerationDiagnostic(requestDiagnosticFile,{...diagnostic,providerRequest:request}),input.execute);
    const receivedAt = new Date().toISOString();
    attempts[attempts.length - 1] = { ...attempts[attempts.length - 1]!, status: "received", finishedAt: receivedAt };
    atomicJson(receiptFile, {status:"received",provider,model:input.model,response,startedAt,receivedAt,attempts});
    return response;
  } catch (error) {
    const status = (error as {status?: number}).status;
    const message = error instanceof Error ? error.message : String(error);
    const explicitProviderRejection = status === 429
      || /(?:credit_balance_exhausted|credit balance is too low|no credits remaining|billing_hard_limit_reached|insufficient_quota|invalid_api_key)/i.test(message);
    const rejected = Boolean(status && status>=400 && status<500) || explicitProviderRejection;
    // 2026-12-02: a connection that failed before any reply (no network) never reached the provider: nothing was paid,
    // so the same request may be sent again. A timeout or a cut mid-reply stays uncertain (it may have been billed).
    // Only when the connection itself was never made (no DNS, no route, refused); any other connection error may have
    // reached the provider after sending, so it stays uncertain.
    const notSent = !rejected && error instanceof Anthropic.APIConnectionError && !(error instanceof Anthropic.APIConnectionTimeoutError)
      && NEVER_CONNECTED.test(connectionCauseCodes(error).join(" "));
    const outcome = rejected ? "rejected" : notSent ? "not_sent" : "outcome_uncertain";
    const finishedAt = new Date().toISOString();
    attempts[attempts.length - 1] = {
      ...attempts[attempts.length - 1]!,
      status: outcome,
      finishedAt,
      error: [message, ...connectionCauseCodes(error)].join(" "),
      ...(status ? { code: status } : {}),
    };
    atomicJson(receiptFile, {status:outcome,provider,model:input.model,startedAt,finishedAt,attempts});
    console.error(` 🎮 [adaptive-math] [provider-request] [${outcome}] receipt=${receiptFile}`);
    if (explicitProviderRejection) throw Object.assign(new Error(`provider_request_rejected:${receiptFile}: ${message}`), { ...(status ? { status } : {}) });
    if (notSent) throw new Error(`provider_outcome_uncertain:${receiptFile}: not_sent: ${message}`);
    if (!status || status>=500) throw new Error(`provider_outcome_uncertain:${receiptFile}: ${message}`);
    throw error;
  }
}

export async function generateMathDiscoveryExperience(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  assignmentText: string;
  assignmentSource?: AssignmentSourceExtraction;
  assignmentEvidenceIds: string[];
  factualChildContext: unknown;
  client?: Anthropic;
  plannerModel?: string;
  architectModel?: string;
  builderModel?: string;
  repairModel?: string;
  retryUncertain?: boolean;
  /** Omit to build only the first missing Probe node. Workers pass specific siblings. */
  probeNodeIds?: string[];
  onProbeNodeReady?: (input: { nodeId: string; contract: MathDiscoveryEvaluationContract }) => Promise<void> | void;
  visualReview?: (input: { html: string; draftDir: string }) => Promise<string>;
}): Promise<{ contract: MathDiscoveryEvaluationContract; design: Record<string, unknown> }> {
  const rootDir = input.rootDir ?? process.cwd();
  const client = () => input.client ?? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
  const draftDir = path.join(resolveChildContextDir(input.childId, { rootDir }), "homework", "direct-drafts", input.homeworkId);
  const academicCheckpointFile = path.join(draftDir, "discovery-academic.json");
  const designCheckpointFile = path.join(draftDir, "discovery-design.json");
  const builderCheckpointFile = path.join(draftDir, "discovery-builder.json");
  const readCheckpoint = <T>(file: string): T | undefined => {
    if (!fs.existsSync(file)) return undefined;
    try {
      return JSON.parse(fs.readFileSync(file, "utf8")) as T;
    } catch (error) {
      console.warn(` 🎮 [adaptive-math] [checkpoint] [invalid] file=${file} reason=${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  };
  const create = async (
    model: string,
    prompt: string | Array<Record<string, unknown>>,
    tool?: { name: string; schema: Record<string, unknown> },
    stageOverride?: string,
  ): Promise<unknown> => {
    const provider = model.startsWith("gpt-") ? "openai" : "anthropic";
    let request = {
      model,
      max_tokens: tool ? 12_000 : 48_000,
      messages: [{ role: "user", content: tool?.name === "create_math_discovery_contract" && input.assignmentSource && typeof prompt === "string" ? assignmentPlannerContent(input.assignmentSource,prompt) : prompt }],
      ...(tool ? { tools: [{ name: tool.name, description: "Return the requested frozen artifact.", input_schema: tool.schema }], tool_choice: { type: "tool", name: tool.name } } : {}),
    };
    const stage=stageOverride??tool?.name??(Array.isArray(prompt)?"repair":"builder");
    const pointer=path.join(draftDir,'provider-receipts',`${stage}.stage.json`);
    if(typeof prompt==='string' && ['create_math_discovery_contract','create_math_discovery_design','opening-journey-correction'].includes(stage) && fs.existsSync(pointer)){
      let receipt:{status:string;attempts?:unknown[]},requestHash:string;
      try{({requestHash}=JSON.parse(fs.readFileSync(pointer,'utf8')));if(!/^[a-f0-9]{64}$/.test(requestHash))throw new Error('invalid');receipt=JSON.parse(fs.readFileSync(path.join(draftDir,'provider-receipts',`${requestHash}.json`),'utf8'));if(!receipt||typeof receipt!=='object')throw new Error('invalid');}catch{throw new Error(`provider_receipt_invalid:${pointer}`);}
      if(receipt.status==='received'){
      const frozen=JSON.parse(fs.readFileSync(path.join(draftDir,'provider-diagnostics',`${requestHash}.attempt-${receipt.attempts?.length??1}.request.json`),'utf8')).context as typeof request;
      const frozenContent=frozen.messages[0].content;
      const textBlock=Array.isArray(frozenContent)?frozenContent.find(block=>block.type==='text'):undefined;
      const frozenText=typeof frozenContent==='string'?frozenContent:textBlock && 'text' in textBlock?textBlock.text:undefined;
      const sameInputs=typeof frozenText==='string' && (stage==='opening-journey-correction'?isDeepStrictEqual(JSON.parse(frozenText.split('\nRECEIVED: ').at(-1)!),JSON.parse(prompt.split('\nRECEIVED: ').at(-1)!)):frozenText.endsWith(common) && (stage!=='create_math_discovery_design'||frozenText.match(/CONTRACT HASH: ([a-f0-9]+)/)?.[1]===prompt.match(/CONTRACT HASH: ([a-f0-9]+)/)?.[1]));
      if(frozen.model!==model || !sameInputs)throw new Error('discovery_saved_request_identity_mismatch');
      request=frozen;console.log(` 🎮 [adaptive-math] [provider-request] [frozen-replay] stage=${stage}`);
      }
    }
    const received = await runMathProviderStage({draftDir, stage: stageOverride ?? tool?.name ?? (Array.isArray(prompt) ? "repair" : "builder"), model, request, retryUncertain: input.retryUncertain, beforeRequest: () => {
      if (provider === "openai" && !process.env.OPENAI_API_KEY?.trim()) throw new Error("preflight_missing:OPENAI_API_KEY");
      if (provider === "anthropic" && !input.client && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) throw new Error("preflight_missing:ANTHROPIC_API_KEY");
    }, execute: async () => {
      let response: unknown;
      if (provider === "openai") {
        if (tool) throw new Error("discovery_openai_text_generation_only");
        const apiResponse = await fetch("https://api.openai.com/v1/responses", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            input: typeof prompt === "string"
              ? prompt
              : [{ role: "user", content: buildOpenAiDiscoveryRepairInput(prompt) }],
            reasoning: { effort: "high" },
            max_output_tokens: OPENAI_REPAIR_MAX_OUTPUT_TOKENS,
            stream: true,
            store: false,
          }),
          signal: AbortSignal.timeout(Number(process.env.SUNNY_AI_TIMEOUT_MS ?? 600_000)),
        });
        if (!apiResponse.ok) {
          const failure = new Error(`discovery_openai_failed:${apiResponse.status}:${(await apiResponse.text()).slice(0, 800)}`) as Error & { status?: number };
          failure.status = apiResponse.status;
          throw failure;
        }
        const streamed = await readOpenAiResponseStream(apiResponse);
        response = {
          provider,
          model,
          content: [{ type: "text", text: streamed.raw }],
          stop_reason: streamed.stopReason,
          usage: {
            input_tokens: streamed.inputTokens,
            output_tokens: streamed.outputTokens,
            output_tokens_details: { reasoning_tokens: streamed.reasoningTokens },
          },
          visible_text_characters: streamed.visibleTextCharacters,
        };
      } else {
        response = await client().messages.stream(requestForModel(request as never), { timeout: Number(process.env.SUNNY_AI_TIMEOUT_MS ?? 600_000), maxRetries: 0 }).finalMessage();
      }
      return response;
    }});
    if (provider === "openai") {
      const stopReason = String((received as { stop_reason?: unknown }).stop_reason ?? "unknown");
      if (stopReason === "max_output_tokens") {
        console.error(` 🎮 [adaptive-math] [provider-harness] [output-budget-exhausted] stage=${stageOverride ?? "builder"}`);
        throw new Error("discovery_openai_harness_failure:output_budget_exhausted");
      }
      if (stopReason !== "completed") throw new Error(`discovery_openai_incomplete:${stopReason}`);
    }
    return received;
  };
  const common = `ASSIGNMENT EVIDENCE IDS:\n${JSON.stringify(input.assignmentEvidenceIds)}\n\nASSIGNMENT:\n${input.assignmentText}\n\nFACTUAL CHILD CONTEXT:\n${JSON.stringify(input.factualChildContext, null, 2)}`;
  const discoveryPlannerTool = {
      name: "create_math_discovery_contract",
      schema: { type: "object", additionalProperties: false, required: ["evaluationId", "title", "assignmentEvidenceIds", "constructs", "items", "probeActivities", "journey"], properties: {
        journey: ADVENTURE_JOURNEY_TOOL_SCHEMA,
        evaluationId: { type: "string" }, title: { type: "string" }, assignmentEvidenceIds: { type: "array", items: { type: "string" } },
        constructs: { type: "array", minItems: 1, items: { type: "object", additionalProperties: false, required: ["constructId", "prerequisiteIds"], properties: { constructId: { type: "string" }, prerequisiteIds: { type: "array", items: { type: "string" } } } } },
        items: { type: "array", minItems: 1, items: { type: "object", additionalProperties: false, required: ["itemId", "constructId", "prompt", "representationSpec", "responseContract", "correctAnswerContract", "difficultyBoundary", "exposureId", "possibleConfounds", "falsifyingEvidence", "measurementKeys"], properties: { itemId: { type: "string" }, constructId: { type: "string" }, prompt: { type: "string" }, representationSpec: { type: "string", description: "Frozen academic diagram data, axes, labels, and scale. Do not include the answer in visible question text." }, responseContract: { type: "object", additionalProperties: false, required: ["mode", "representationId"], properties: { mode: { type: "string", enum: ["tap_selection", "tap_numeric_pad", "drag_construct"] }, representationId: { type: "string" } } }, correctAnswerContract: { type: "object", additionalProperties: false, required: ["acceptedValues"], properties: { acceptedValues: { type: "array", minItems: 1, items: { type: "string" } } } }, difficultyBoundary: { type: "string" }, exposureId: { type: "string" }, possibleConfounds: { type: "array", items: { type: "string" } }, falsifyingEvidence: { type: "array", items: { type: "string" } }, measurementKeys: { type: "array", items: { type: "string" } } } } },
        probeActivities: { type: "array", minItems: 1, items: { type: "object", additionalProperties: false, required: ["nodeId", "title", "itemIds"], properties: { nodeId: { type: "string" }, title: { type: "string" }, itemIds: { type: "array", minItems: 1, items: { type: "string" } } } } },
      } },
    };
  let academic = readCheckpoint<DiscoveryAcademicContract>(academicCheckpointFile);
  if (academic) {
    console.log(` 🎮 [adaptive-math] [discovery-planner] [reused] child=${input.childId} homework=${input.homeworkId}`);
  } else {
    console.log(` 🎮 [adaptive-math] [discovery-planner] [running] child=${input.childId} homework=${input.homeworkId}`);
    const plannerResponse = await create(input.plannerModel ?? process.env.SUNNY_PLANNER_MODEL ?? "claude-opus-5", `${learningPlannerInstructions('math').text} Create one independent opening mathematics Probe Board that determines what the child already knows and where evidence is missing. Author fresh items without copying the assignment. Group every item into exactly one probeActivities entry. You own the educationally sufficient activity count, the item grouping, the stable node IDs, and concise child-facing activity titles; do not use a fixed node count. Each probe activity should measure a coherent assignment concept without teaching it. Keep visible question text separate from representation specifications: never state the answer or transcribe bar heights into a graph-reading question. The visible question, diagram, axis labels, and accepted answer must be consistent. Use prior academic observations to target missing evidence; do not infer learning styles. For each item ask whether it can be answered without using the claimed construct; revise it before returning if it can. Construct IDs are evidence labels: do not name a numeric strategy or interval (for example, by-tens) unless every linked item actually measures that exact strategy or interval. Before returning, compare each construct ID against each linked prompt, representation, and accepted answer. Each item must identify its construct, response contract, accepted answers, difficulty boundary, exposure identity, possible confounds, falsifying evidence, and measurement keys. Collect independent evidence before teaching or answer exposure. Prefer the lowest-friction response mode that preserves the mathematics. ${JOURNEY_AUTHORING_INSTRUCTION} The Experience Creator owns activity implementation. Do not declare mastery.\n\n${common}`, discoveryPlannerTool);
    academic = toolInput(plannerResponse, "create_math_discovery_contract") as DiscoveryAcademicContract;
    if (!Array.isArray(academic.probeActivities)) throw new Error("discovery_probe_activity_contract_missing");
    assertDiscoveryResponseContracts(academic);
    assertDiscoveryConstructSemantics(academic);
  }
  // A completed historical correction can already own the downstream design hash.
  // Reuse that received history without purchasing a new presentation correction.
  const legacyCorrection=path.join(draftDir,'provider-receipts','opening-journey-correction.stage.json');
  if(!fs.existsSync(academicCheckpointFile) && fs.existsSync(legacyCorrection)){
    const {requestHash}=JSON.parse(fs.readFileSync(legacyCorrection,'utf8'));
    if(!/^[a-f0-9]{64}$/.test(requestHash))throw new Error('discovery_legacy_correction_receipt_invalid');
    const receipt=JSON.parse(fs.readFileSync(path.join(draftDir,'provider-receipts',`${requestHash}.json`),'utf8'));
    if(receipt.status==='received'){
      const corrected=toolInput(receipt.response,'create_math_discovery_contract') as DiscoveryAcademicContract;
      const facts=(value:DiscoveryAcademicContract)=>{const {boardDefinition,journey,...fields}=value;return fields;};
      if(!isDeepStrictEqual(facts(academic),facts(corrected)))throw new Error('discovery_journey_correction_changed_academic_contract');
      academic=corrected;console.log(' 🎮 [adaptive-math] [opening-journey-correction] [legacy-received-reused] provider_calls=0');
    }
  }
  const validateJourney = async (candidate: DiscoveryAcademicContract) => {
    if(candidate.journey){const parsed=adventureJourneySchema.safeParse(candidate.journey);if(!parsed.success)throw new Error(`board_definition_invalid:${JSON.stringify(parsed.error.issues)}`);const journey=parsed.data;const defects=validateBoardDefinition(journey,discoveryProbeActivities(candidate as MathDiscoveryEvaluationContract).map(activity=>activity.nodeId));if(defects.length)throw new Error(`board_definition_invalid:${JSON.stringify(defects)}`);return journey;}
    const definition=requireBoardDefinition(candidate.boardDefinition,discoveryProbeActivities(candidate as MathDiscoveryEvaluationContract).map(activity=>activity.nodeId));
    await reportAuthoredBoardCanvas({definition,rootDir,directory:path.join(draftDir,"opening-canvas-verification")});
  };
  try { const journey=await validateJourney(academic);if(journey)academic={...academic,journey}; }
  catch(error) {
    if(!(error instanceof Error) || !/^(board_definition_)/.test(error.message))throw error;
    console.log(` 🎮 [adaptive-math] [opening-journey-correction] [required] reason=${error.message}`);
    const response=await create(input.plannerModel??process.env.SUNNY_PLANNER_MODEL??"claude-opus-5",
      `Correct only the semantic journey in the received opening evaluation. Preserve every other field exactly. There is one correction attempt. ${JOURNEY_AUTHORING_INSTRUCTION}\nDEFECT: ${error.message}\nRECEIVED: ${JSON.stringify(academic)}`,
      discoveryPlannerTool,"opening-journey-correction");
    const corrected=toolInput(response,"create_math_discovery_contract") as DiscoveryAcademicContract;
    const academicFields=(value:DiscoveryAcademicContract)=>{const {boardDefinition,journey,...fields}=value;return fields;};
    if(!isDeepStrictEqual(academicFields(academic),academicFields(corrected)))throw new Error("discovery_journey_correction_changed_academic_contract");
    const journey=await validateJourney(corrected);
    academic=journey?{...corrected,journey}:corrected;
  }
  atomicJson(academicCheckpointFile,academic);
  assertDiscoveryResponseContracts(academic);
  assertDiscoveryConstructSemantics(academic);
  const contractHash = hashDiscoveryContract(academic);
  let probeAcademic = academic;
  if (!academic.probeActivities) {
    const routingFile = path.join(draftDir, "discovery-probe-routing.json");
    const savedRouting = readCheckpoint<{ sourceAcademicHash: string; probeActivities: MathDiscoveryProbeActivity[] }>(routingFile);
    if (savedRouting && savedRouting.sourceAcademicHash !== contractHash) {
      throw new Error("discovery_probe_routing_source_mismatch");
    }
    const probeActivities = savedRouting?.probeActivities ?? discoveryProbeActivities(academic as MathDiscoveryEvaluationContract);
    if (!savedRouting) atomicJson(routingFile, { sourceAcademicHash: contractHash, probeActivities });
    probeAcademic = { ...academic, probeActivities };
    discoveryProbeActivities(probeAcademic as MathDiscoveryEvaluationContract);
    console.log(` 🎮 [adaptive-math] [discovery-planner] [legacy-probe-routing] activities=${probeActivities.length} sourceHash=${contractHash.slice(0, 12)}`);
  }
  const presentationContract = buildDiscoveryPresentationContract(input.factualChildContext, academic);
  console.log(` 🎮 [adaptive-math] [discovery-planner] [saved] hash=${contractHash.slice(0, 12)}`);
  let designed = readCheckpoint<Record<string, unknown>>(designCheckpointFile);
  if (designed && designed.contractHash !== contractHash) {
    console.warn(` 🎮 [adaptive-math] [discovery-design] [invalid] reason=contract_hash_mismatch`);
    designed = undefined;
  }
  if (designed) {
    console.log(` 🎮 [adaptive-math] [discovery-design] [reused] child=${input.childId} homework=${input.homeworkId}`);
  } else {
    const architectResponse = await create(input.architectModel ?? process.env.SUNNY_ARCHITECT_MODEL ?? "claude-fable-5", `You are Sunny's Experience Creator. Design the frozen independent evaluation below for the child and device. Choose the presentation, interaction, pacing, stakes, recovery, visual language, motion, sound cues, and payoff. Make the first action immediately understandable and make mathematics visibly control the interaction. Do not teach or reveal an answer before the first committed response to an item. Never trap the child. Preserve the contract exactly.\n\nCONTRACT HASH: ${contractHash}\n${JSON.stringify(academic, null, 2)}\n\nCHILD PRESENTATION AND HOST CONTRACT:\n${JSON.stringify(presentationContract, null, 2)}\n\n${academic.journey?`Compose the immutable journey with illustrated artwork and authored landscape/portrait positions. ${BOARD_CANVAS_AUTHORING_CONSTRAINTS}`:""}\n${common}`, {
      name: "create_math_discovery_design",
      schema: { type: "object", additionalProperties: false, required: ["contractHash", "design", "backgroundSvg",...(academic.journey?["composition"]:[])], properties: { ...(academic.journey?{composition:COMPOSITION_TOOL_SCHEMA}:{}),contractHash: { type: "string" }, design: { type: "object", additionalProperties: true }, backgroundSvg: { type: "string" } } },
    });
    designed = toolInput(architectResponse, "create_math_discovery_design");
    atomicJson(designCheckpointFile, designed);
  }
  let boardDefinition=academic.boardDefinition;
  if(academic.journey){
    boardDefinition=assembleAuthoredBoardDefinition(academic.journey,designed.composition);
    await reportAuthoredBoardCanvas({definition:boardDefinition,rootDir,directory:path.join(draftDir,'opening-canvas-verification')});
  }
  if (designed.contractHash !== contractHash) throw new Error("discovery_design_changed_contract_hash");
  const { designHash: _legacyDesignHash, ...stableDesigned } = designed;
  designed = stableDesigned;
  const designHash = hashDiscoveryContract(stableDesigned);
  console.log(` 🎮 [adaptive-math] [discovery-design] [saved] hash=${designHash.slice(0, 12)}`);
  const builderModel = input.builderModel ?? process.env.SUNNY_GENERATION_MODEL ?? process.env.SUNNY_INGEST_MODEL ?? "claude-sonnet-5";
  const repair = resolveDiscoveryRepairModel({
    builderModel,
    environment: { ...process.env, ...(input.repairModel ? { SUNNY_DISCOVERY_REPAIR_MODEL: input.repairModel } : {}) },
  });
  type HtmlCheckpoint = {
    contractHash: string;
    designHash: string;
    builderPromptHash?: string;
    presentationContractVersion?: 1;
    revalidatedPresentationContractVersion?: 1;
    html: string;
  };
  const locations = discoveryArtifactLocations({ rootDir, childId: input.childId, homeworkId: input.homeworkId });
  fs.mkdirSync(locations.storageDir, { recursive: true });
  for (const [file,content] of [[locations.artworkFile,String(designed.backgroundSvg)]]) {
    if (fs.existsSync(file)) {
      if (fs.readFileSync(file,"utf8")!==content) throw new Error(`discovery_immutable_artifact_mismatch:${file}`);
    } else {
      const temporary=`${file}.${randomUUID()}.tmp`;
      try {fs.writeFileSync(temporary,content,"utf8");fs.linkSync(temporary,file);}
      finally {fs.rmSync(temporary,{force:true});}
    }
  }
  const activities = discoveryProbeActivities(probeAcademic as MathDiscoveryEvaluationContract);
  const contractFile = path.join(draftDir, "discovery-contract.json");
  const savedContract = readCheckpoint<MathDiscoveryEvaluationContract>(contractFile);
  const artifacts = new Map((savedContract?.probeArtifacts ?? []).map(artifact => [artifact.nodeId, artifact]));
  const contractFromArtifacts = (): MathDiscoveryEvaluationContract => {
    const orderedArtifacts = activities.flatMap(candidate => {
      const row = artifacts.get(candidate.nodeId);
      return row ? [row] : [];
    });
    const firstArtifact = orderedArtifacts[0];
    if (!firstArtifact) throw new Error("discovery_first_probe_artifact_missing");
    return {
      ...academic,
      boardDefinition,
      probeActivities: activities,
      probeArtifacts: orderedArtifacts,
      artifact: {
        artifactId: firstArtifact.artifactId,
        htmlPath: firstArtifact.htmlPath,
        artworkPath: firstArtifact.artworkPath,
        contractHash: firstArtifact.contractHash,
        artifactHash: firstArtifact.artifactHash,
      },
    };
  };
  const requestedNodeIds = input.probeNodeIds ?? [activities[0]!.nodeId];
  const requested = requestedNodeIds.map(nodeId => {
    const activity = activities.find(candidate => candidate.nodeId === nodeId);
    if (!activity) throw new Error(`discovery_probe_activity_unknown:${nodeId}`);
    return activity;
  });
  for (const activity of requested) {
    const legacySingleActivity = activities.length === 1;
    const legacyCheckpoint = legacySingleActivity
      ? readCheckpoint<HtmlCheckpoint>(builderCheckpointFile)
      : undefined;
    const existingArtifactNeedsLegacyRevalidation = Boolean(
      artifacts.has(activity.nodeId)
      && legacyCheckpoint
      && legacyCheckpoint.contractHash === contractHash
      && legacyCheckpoint.designHash === designHash
      && legacyCheckpoint.presentationContractVersion == null
      && legacyCheckpoint.revalidatedPresentationContractVersion !== presentationContract.version
      && hasReceivedMathProviderStage(draftDir, "builder"),
    );
    if (artifacts.has(activity.nodeId) && !existingArtifactNeedsLegacyRevalidation) {
      console.log(` 🎮 [adaptive-math] [discovery-probe-builder] [reused] node=${activity.nodeId}`);
      await input.onProbeNodeReady?.({ nodeId: activity.nodeId, contract: contractFromArtifacts() });
      continue;
    }
    const safeNodeId = activity.nodeId.replace(/[^a-z0-9_-]/gi, "_");
    const singleActivityAcademic: DiscoveryAcademicContract = {
      ...probeAcademic,
      items: probeAcademic.items.filter(item => activity.itemIds.includes(item.itemId)),
      probeActivities: [activity],
    };
    const singleRuntimeContractJson = JSON.stringify(expectedDiscoveryRuntimeContract(singleActivityAcademic));
    const legacySingle = activities.length === 1;
    const stagePrefix = legacySingle ? "" : `probe-${safeNodeId}-`;
    const checkpointFile = legacySingle ? builderCheckpointFile : path.join(draftDir, `discovery-builder-${safeNodeId}.json`);
    const builderStage = `${stagePrefix}builder`;
    const reviewDir = legacySingle ? path.join(draftDir, "visual-review") : path.join(draftDir, "visual-review", safeNodeId);
    const runtimeDir = legacySingle ? path.join(draftDir, "runtime-verification") : path.join(draftDir, "runtime-verification", safeNodeId);
    const htmlFile = legacySingle ? locations.htmlFile : path.join(locations.storageDir, `probe-${safeNodeId}.html`);
    const htmlPath = legacySingle ? locations.htmlPath : `${path.posix.dirname(locations.htmlPath)}/probe-${safeNodeId}.html`;
    const builderPrompt = `You are Sunny's Experience Creator implementing one independently buildable Probe Board node. Return one complete standalone HTML document usable at both 1365x768 and 1280x720. It must work with touch or mouse without a keyboard and never trap the child. Keep every required action fully visible without scrolling, and keep every mathematical representation large and legible enough for a child to inspect. Implement only this frozen probe activity and only its assigned items. Do not implement sibling activities or route by URL. Post evaluation_ready with this activity's nodeId when its first prompt is visible. After its assigned items are complete, post evaluation_complete with that nodeId. For every committed response post evaluation_attempt with exactly this payload shape: {attemptId,itemId,attemptedValue,supportEventIds:[],instrumentSignals:[],observedAt}. attemptedValue is the selected value or a stable JSON serialization of constructed state. supportEventIds contains only real support events supplied to the activity; otherwise it is empty. instrumentSignals may contain only interface_friction, reading_friction, response_not_captured, scoring_disagreement, or prompt_ambiguity; otherwise it is empty. Do not post construct, correctness, exposure, assistance, or responseMode because the server derives those facts. Post evaluation_friction when relevant without replacing the attempt. ${MATH_JOURNEY_CONTRACT} Accumulate all observed item friction into instrumentSignals on that item's evaluation_attempt. It may not access Sunny APIs, storage, currency, or child state. Do not use browser speech synthesis or oscillator audio. Do not change the contract or answers. Expose the real side-effect-free scoring function through window.__SUNNY_DISCOVERY_TEST__.evaluate(itemId, attemptedValue), returning { itemId, constructId, correct } from the exact same scoring logic as the child-facing controls. Embed this exact JSON without alteration in <script id="sunny-discovery-contract" type="application/json">: ${singleRuntimeContractJson}\n\nACADEMIC CONTRACT HASH: ${contractHash}\n${JSON.stringify(singleActivityAcademic, null, 2)}\n\nDESIGN HASH: ${designHash}\n${JSON.stringify(designed.design, null, 2)}\n\nCHILD PRESENTATION AND HOST CONTRACT:\n${JSON.stringify(presentationContract, null, 2)}`;
    const builderEngineering = freezeEngineeringLessonSnapshot({ snapshotFile: path.join(draftDir, `${stagePrefix}builder-engineering.snapshot.json`), auditRoot: resolveContextRoot({ rootDir }), features: engineeringFeatures(JSON.stringify(designed.design)), verifierVersion: DISCOVERY_VERIFIER_VERSION, preserveCompleted: fs.existsSync(checkpointFile) || hasReceivedMathProviderStage(draftDir, builderStage) });
    const completedAwareBuilderPrompt = builderPrompt + engineeringLessonContext(builderEngineering);
    const builderPromptHash = hashDiscoveryContract({ model: builderModel, prompt: completedAwareBuilderPrompt });
    const savedBuilder = readCheckpoint<HtmlCheckpoint>(checkpointFile);
    const legacyBuilderRequiresRevalidation = Boolean(savedBuilder && legacySingle
      && savedBuilder.contractHash === contractHash
      && savedBuilder.designHash === designHash
      && savedBuilder.presentationContractVersion == null
      && savedBuilder.revalidatedPresentationContractVersion !== presentationContract.version
      && hasReceivedMathProviderStage(draftDir, builderStage));
    let initialHtml: string;
    if (savedBuilder?.contractHash === contractHash && savedBuilder.designHash === designHash
      && (savedBuilder.builderPromptHash === builderPromptHash
        || savedBuilder.revalidatedPresentationContractVersion === presentationContract.version
        || legacyBuilderRequiresRevalidation)) {
      validateDiscoveryAcademicBinding(savedBuilder.html, singleActivityAcademic);
      initialHtml = savedBuilder.html;
      console.log(` 🎮 [adaptive-math] [discovery-probe-builder] [${legacyBuilderRequiresRevalidation ? "revalidating-legacy" : "reused"}] node=${activity.nodeId} hash=${hashDiscoveryContract(initialHtml).slice(0, 12)}`);
    } else {
      console.log(` 🎮 [adaptive-math] [discovery-probe-builder] [running] node=${activity.nodeId} model=${builderModel}`);
      const builderResponse = await create(builderModel, completedAwareBuilderPrompt, undefined, builderStage);
      const builderResult = builderResponse as { stop_reason?: string | null; usage?: { input_tokens?: number; output_tokens?: number }; content?: unknown[] };
      const rawBuilderText = responseText(builderResponse);
      const builderDiagnosticFile = path.join(
        draftDir,
        "provider-diagnostics",
        legacySingle ? "discovery-builder-response.json" : `${stagePrefix}builder-response.json`,
      );
      atomicJson(builderDiagnosticFile, { model: builderModel, stopReason: builderResult.stop_reason ?? "unknown", usage: builderResult.usage ?? {}, content: builderResult.content ?? [], textCharacters: rawBuilderText.length });
      if (builderResult.stop_reason === "max_tokens") {
        const nodeDetail = legacySingle ? "" : `node=${activity.nodeId}:`;
        throw new Error(`discovery_builder_truncated:${nodeDetail}stop=max_tokens:chars=${rawBuilderText.length}:diagnostic=${builderDiagnosticFile}`);
      }
      if (!rawBuilderText.trim()) throw new Error(`discovery_builder_contract_failed:node=${activity.nodeId}:stop=${builderResult.stop_reason ?? "unknown"}:chars=0:diagnostic=${builderDiagnosticFile}`);
      initialHtml = standaloneHtml(rawBuilderText);
      validateDiscoveryAcademicBinding(initialHtml, singleActivityAcademic);
      atomicJson(checkpointFile, { contractHash, designHash, builderPromptHash, presentationContractVersion: presentationContract.version, html: initialHtml });
    }
    console.log(` 🎮 [adaptive-math] [discovery-review] [running] node=${activity.nodeId} viewports=1365x768,1280x720`);
    const html = input.visualReview
      ? await input.visualReview({ html: initialHtml, draftDir })
      : (await reviewDiscoveryCandidate({
        html: initialHtml,
        outputDir: reviewDir,
        render: renderDiscoveryCandidate,
        verificationKey: hashDiscoveryContract({ contractHash, nodeId: activity.nodeId }),
        verify: candidate => verifyDiscoveryRuntimeScoring({ html: candidate, academic: singleActivityAcademic, outputDir: runtimeDir }),
        judge: async ({ screenshotPaths }) => {
          const verdict = await judgeChildFacingScreens({ screenshotPaths, auditFile: path.join(reviewDir, "blind-visual-verdict.json"), reviewContext: presentationContract, citeScreens: true, ...(input.client ? { client: input.client } : {}), retryUncertain: input.retryUncertain });
          return { decision: verdict.decision, findings: verdict.findings ?? [] };
        },
        repair: async ({ html: rejectedHtml, issues, screenshotPaths, repairAttempt }) => {
          const repairStage = `${stagePrefix}repair${repairAttempt === 1 ? "" : "-2"}`;
          const repairSuffix = `${stagePrefix}repair${repairAttempt === 1 ? "" : "-2"}`;
          console.log(` 🎮 [adaptive-math] [discovery-builder-repair] [running] node=${activity.nodeId} provider=${repair.provider} model=${repair.model}`);
          const repairPrompt = buildDiscoveryRepairPrompt({ issues, runtimeContractJson: singleRuntimeContractJson, contractHash, academic: singleActivityAcademic, designHash, design: designed.design, html: rejectedHtml, presentationContract });
          const repairStartedAt = Date.now();
          const repairEngineering = freezeEngineeringLessonSnapshot({ snapshotFile: path.join(draftDir, `${repairSuffix}-engineering.snapshot.json`), auditRoot: resolveContextRoot({ rootDir }), features: engineeringFeatures(rejectedHtml), defects: issues, verifierVersion: DISCOVERY_VERIFIER_VERSION, preserveCompleted: hasReceivedMathProviderStage(draftDir, repairStage) });
          const repairedResponse = await create(repair.model, buildDiscoveryRepairMessageContent(screenshotPaths, repairPrompt + engineeringLessonContext(repairEngineering)), undefined, repairStage);
          const repairFinishedAt = Date.now();
          const repairedText = responseText(repairedResponse);
          const inputTokens = Number((repairedResponse as { usage?: { input_tokens?: number } }).usage?.input_tokens ?? 0);
          const outputTokens = Number((repairedResponse as { usage?: { output_tokens?: number } }).usage?.output_tokens ?? 0);
          const estimatedCostUsd = estimateDiscoveryRepairCost({ provider: repair.provider, inputTokens, outputTokens });
          atomicJson(path.join(draftDir, "provider-diagnostics", `${repairSuffix}-response.json`), { provider: repair.provider, model: repair.model, estimatedCostUsd, ...buildDiscoveryRepairDiagnostic({ response: repairedResponse as { stop_reason?: string | null; usage?: unknown }, textCharacters: repairedText.length, screenshotPaths, issues, startedAt: repairStartedAt, finishedAt: repairFinishedAt }) });
          const appliedPatch = applyDiscoveryHtmlPatch(rejectedHtml, repairedText);
          const repairedHtml = appliedPatch.html;
          validateDiscoveryAcademicBinding(repairedHtml, singleActivityAcademic);
          if (appliedPatch.engineeringLesson) recordEngineeringRepairEvidence({ file: path.join(draftDir, `provider-diagnostics/${repairSuffix}.engineering-repair.json`), verifierVersion: DISCOVERY_VERIFIER_VERSION, originalHash: hashDiscoveryContract(rejectedHtml), repairedHash: hashDiscoveryContract(repairedHtml), academicHash: contractHash, designHash, issues, proposal: appliedPatch.engineeringLesson, inputTokens, outputTokens, latencyMs: repairFinishedAt - repairStartedAt, costUsd: estimatedCostUsd });
          return repairedHtml;
        },
      })).html;
    validateDiscoveryAcademicBinding(html, singleActivityAcademic);
    if (legacyBuilderRequiresRevalidation && savedBuilder) atomicJson(checkpointFile, { ...savedBuilder, revalidatedPresentationContractVersion: presentationContract.version, html: initialHtml });
    console.log(` 🎮 [adaptive-math] [discovery-runtime-verification] [running] node=${activity.nodeId} scoring=frozen-contract`);
    if (input.visualReview) await verifyDiscoveryRuntimeScoring({ html, academic: singleActivityAcademic, outputDir: runtimeDir });
    if (!input.visualReview) {
      const verification = { artifactHash: hashDiscoveryContract(html), academicHash: contractHash, designHash, verifierVersion: DISCOVERY_VERIFIER_VERSION, runtime: true, scoring: true, contracts: true, viewports: DISCOVERY_RELEASE_VIEWPORTS.map(viewport => `${viewport.width}x${viewport.height}`) };
      verifyEngineeringRepairEvidence(path.join(draftDir, `provider-diagnostics/${stagePrefix}repair.engineering-repair.json`), verification);
      verifyEngineeringRepairEvidence(path.join(draftDir, `provider-diagnostics/${stagePrefix}repair-2.engineering-repair.json`), verification);
    }
    if (fs.existsSync(htmlFile)) {
      if (fs.readFileSync(htmlFile, "utf8") !== html) throw new Error(`discovery_immutable_artifact_mismatch:${htmlFile}`);
    } else {
      const temporary = `${htmlFile}.${randomUUID()}.tmp`;
      try { fs.writeFileSync(temporary, html, "utf8"); fs.linkSync(temporary, htmlFile); }
      finally { fs.rmSync(temporary, { force: true }); }
    }
    const artifact: MathDiscoveryProbeArtifact = { nodeId: activity.nodeId, artifactId: `${input.homeworkId}:${activity.nodeId}`, htmlPath, artworkPath: locations.artworkPath, contractHash, artifactHash: hashDiscoveryContract(html) };
    artifacts.set(activity.nodeId, artifact);
    const contract = contractFromArtifacts();
    atomicJson(contractFile, contract);
    console.log(` 🎮 [adaptive-math] [discovery-probe-builder] [saved] node=${activity.nodeId} hash=${artifact.artifactHash.slice(0, 12)}`);
    await input.onProbeNodeReady?.({ nodeId: activity.nodeId, contract });
  }
  const contract = readCheckpoint<MathDiscoveryEvaluationContract>(contractFile);
  if (!contract) throw new Error("discovery_contract_missing_after_probe_build");
  atomicJson(designCheckpointFile, designed);
  return { contract, design: designed };
}

export type MathDiscoveryAttempt = {
  attemptId: string;
  itemId: string;
  attemptedValue: string;
  supportEventIds: string[];
  instrumentSignals: string[];
  observedAt: string;
};

export type DiscoveryEvidenceSummary = {
  version: 1;
  homeworkId: string;
  evaluationId: string;
  coverage?: { assigned: number; attempted: number; untestedItemIds: string[]; complete: boolean; notCheckedItemIds?: string[] };
  spellingTargets?: Array<{
    word: string;
    itemId: string;
    constructId: string;
    attempts: number;
    independentCorrect: number;
    independentIncorrect: number;
    assisted: number;
    ambiguous: number;
    observationIds: string[];
  }>;
  constructs: Array<{
    constructId: string;
    independentCorrect: number;
    independentIncorrect: number;
    assisted: number;
    ambiguous: number;
    responseModes: string[];
    representationIds: string[];
    representationCount: number;
    confounds: string[];
    observationIds: string[];
  }>;
};

export type TargetedMathNode = {
  nodeId: string;
  title: string;
  academicTarget: string;
  algorithmOwner: string;
  theoryId: string;
  experimentId: string;
  mechanic: string;
  theme: string;
  routeId?: string;
};

export type MathGenerationNodeStatus = "preparing" | "ready" | "evidence_locked" | "completed" | "failed_resumable" | "needs_attention" | "not_ready";

export type MathGenerationJob = {
  version: 1;
  childId: string;
  homeworkId: string;
  phase: "probe_generating" | "probe_ready" | "targeted_planning" | "board_designing" | "board_generating" | "board_ready" | "needs_attention";
  programHash: string;
  designHash: string;
  startedAt: string;
  updatedAt: string;
  error?: string;
  nodes: Array<{
    nodeId: string;
    status: MathGenerationNodeStatus;
    artifactHash?: string;
    error?: string;
    attemptCount?: number;
    updatedAt: string;
  }>;
};

export function hasResumableMathGenerationWork(job: MathGenerationJob): boolean {
  return job.nodes.some((node) => node.status === "preparing" || node.status === "failed_resumable");
}

type RootOptions = Pick<ContextRootOptions, "rootDir" | "contextRoot" | "env">;

export function resolveAdaptiveMathDraftDir(
  childId: string,
  homeworkId: string,
  opts: RootOptions = {},
): string {
  return path.join(
    resolveChildContextDir(childId, opts),
    "homework",
    "direct-drafts",
    homeworkId,
  );
}

function generationJobPath(childId: string, homeworkId: string, opts: RootOptions): string {
  return path.join(resolveAdaptiveMathDraftDir(childId, homeworkId, opts), "adaptive-generation-job.json");
}

function generationLeasePath(childId: string, homeworkId: string, opts: RootOptions): string {
  return `${generationJobPath(childId, homeworkId, opts)}.worker-lock`;
}

/** A saved lease is stale when its owner process is gone, or, with no owner recorded, it is older than staleAfterMs. */
function staleLease(savedBytes: string, staleAfterMs = 30 * 60_000): boolean {
  const saved = JSON.parse(savedBytes) as { acquiredAt?: string; ownerPid?: number };
  let alive = false;
  if (saved.ownerPid && Number.isInteger(saved.ownerPid) && saved.ownerPid > 0) {
    try { process.kill(saved.ownerPid, 0); alive = true; }
    catch (error) { alive = (error as NodeJS.ErrnoException).code !== "ESRCH"; }
  }
  const ageMs = Date.now() - Date.parse(saved.acquiredAt ?? "");
  return !alive && (Boolean(saved.ownerPid) || (Number.isFinite(ageMs) && ageMs > staleAfterMs));
}

/** The math worker holds a lease for this homework that is not stale (an unreadable lease counts as held, as acquire treats it). */
export function mathGenerationWorkerRunning(input: { rootDir?: string; childId: string; homeworkId: string }): boolean {
  const file = generationLeasePath(input.childId, input.homeworkId, input);
  if (!fs.existsSync(file)) return false;
  try { return !staleLease(fs.readFileSync(file, "utf8")); } catch { return true; }
}

export function acquireMathGenerationLease(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  ownerPid?: number;
  staleAfterMs?: number;
}): { acquired: boolean; token?: string; reason?: "worker_already_running" } {
  const file = generationLeasePath(input.childId, input.homeworkId, input);
  const token = randomUUID();
  const payload = { token, ownerPid: input.ownerPid ?? process.pid, acquiredAt: new Date().toISOString() };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tryCreate = (): boolean => {
    try {
      const temporary=`${file}.${token}.tmp`;
      try {fs.writeFileSync(temporary,`${JSON.stringify(payload)}\n`,"utf8");fs.linkSync(temporary,file);}
      finally {fs.rmSync(temporary,{force:true});}
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      return false;
    }
  };
  if (tryCreate()) {
    console.log(` 🎮 [adaptive-math] [worker-lease] [acquired] child=${input.childId} homework=${input.homeworkId}`);
    return { acquired: true, token };
  }
  let stale = false, savedBytes = "";
  try {
    savedBytes=fs.readFileSync(file,"utf8");
    stale = staleLease(savedBytes, input.staleAfterMs);
  } catch {console.warn(` 🎮 [adaptive-math] [worker-lease] [unreadable] file=${file}`);}
  if (stale) {
    const reclaim=`${file}.reclaim`;
    let ownsReclaim=false;
    try {
      fs.mkdirSync(reclaim);ownsReclaim=true;
      if (fs.existsSync(file) && fs.readFileSync(file,"utf8")===savedBytes) fs.rmSync(file);
      if (tryCreate()) {
        console.log(` 🎮 [adaptive-math] [worker-lease] [recovered-stale] child=${input.childId} homework=${input.homeworkId}`);
        return { acquired: true, token };
      }
    } catch(error) {if ((error as NodeJS.ErrnoException).code==="EEXIST") throw new Error(`math_generation_reclaim_needs_attention:${reclaim}`); throw error;}
    finally {if(ownsReclaim)fs.rmdirSync(reclaim);}
  }
  console.log(` 🎮 [adaptive-math] [worker-lease] [already-running] child=${input.childId} homework=${input.homeworkId}`);
  return { acquired: false, reason: "worker_already_running" };
}

export function releaseMathGenerationLease(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  token: string;
}): void {
  const file = generationLeasePath(input.childId, input.homeworkId, input);
  if (!fs.existsSync(file)) return;
  const saved = JSON.parse(fs.readFileSync(file, "utf8")) as { token?: string };
  if (saved.token !== input.token) throw new Error("math_generation_worker_lease_owner_mismatch");
  fs.rmSync(file, { force: true });
  console.log(` 🎮 [adaptive-math] [worker-lease] [released] child=${input.childId} homework=${input.homeworkId}`);
}

function atomicJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, file);
}

export function buildDiscoveryEvaluationNode(
  contract: MathDiscoveryEvaluationContract,
  predictionCreatedAt: string = new Date().toISOString(),
  activity: MathDiscoveryProbeActivity = discoveryProbeActivities(contract)[0]!,
): LearningCycleNodeContract {
  const itemIds = new Set(activity.itemIds);
  const targets = [...new Set(contract.items
    .filter(item => itemIds.has(item.itemId))
    .map(item => item.constructId))];
  const artifact = discoveryProbeArtifact(contract, activity.nodeId);
  return {
    nodeId: activity.nodeId,
    role: "evaluation",
    title: activity.title,
    state: artifact ? "ready" : "generating",
    academicTarget: {
      domain: "math",
      skill: "independent_discovery",
      targets,
    },
    algorithmOwner: "independent-probe",
    theoryId: `${contract.evaluationId}:opening-theory`,
    experimentId: contract.evaluationId,
    mechanic: "ai-authored-independent-evaluation",
    theme: "ai-authored",
    openingScreen: { title: activity.title, purpose: "Show Sunny what you already understand." },
    generationPrompt: null,
    prediction: {
      claim: "The opening evaluation will distinguish prior understanding from interface or support effects.",
      createdAt: predictionCreatedAt,
      evidenceLimit: "independent_performance",
    },
    artifactBinding: artifact ? {
      contentId: `${activity.nodeId}:content`,
      artifactId: artifact.artifactId,
      localArtifactPath: artifact.htmlPath,
      localArtworkPath: artifact.artworkPath,
      contractFingerprint: artifact.contractHash,
      validationStatus: "passed",
      creativeProvenance: {
        rationale: "AI-authored independent evaluation.",
        qualityPrediction: "The evaluation will reveal prerequisite evidence without teaching first.",
        creatorPromptHash: artifact.contractHash,
        artworkPromptHash: artifact.artifactHash,
        generatedHtmlHash: artifact.artifactHash,
      },
    } : null,
    artwork: { status: "ready", localPath: contract.artifact.artworkPath, prompt: null },
    sfxContract: ["interaction", "recovery", "completion"],
    companionContract: { events: ["help_requested", "evaluation_complete"] },
    evidenceContract: { academic: true, engagement: true, companionObservations: true },
    evidenceIds: [],
  };
}

export function buildDiscoveryActiveSessionPlan(input: {
  childId: string;
  homeworkId: string;
  evaluation: MathDiscoveryEvaluationContract;
  companion: { id: string; name: string };
  createdAt?: string;
}): ActiveSessionPlan {
  const createdAt = input.createdAt ?? new Date().toISOString();
  const probeActivities = discoveryProbeActivities(input.evaluation);
  const artifacts = new Map(probeActivities.flatMap((activity) => {
    const artifact = discoveryProbeArtifact(input.evaluation, activity.nodeId);
    return artifact ? [[activity.nodeId, artifact] as const] : [];
  }));
  const activityItems = (activity: MathDiscoveryProbeActivity) => {
    const itemIds = new Set(activity.itemIds);
    return input.evaluation.items.filter(item => itemIds.has(item.itemId));
  };
  const boardDefinition = requireBoardDefinition(input.evaluation.boardDefinition, probeActivities.map(activity => activity.nodeId));

  return {
    planId: `probe-board:${input.homeworkId}`,
    childId: input.childId,
    createdAt,
    source: "ingest_human_loop",
    activeHomeworkId: input.homeworkId,
    domain: "math",
    testDate: null,
    nodePlan: probeActivities.map((activity) => {
      const artifact = artifacts.get(activity.nodeId);
      return ({
      id: activity.nodeId,
      type: "generated-baseline",
      activityId: "generated-baseline",
      targets: [...new Set(activityItems(activity).map(item => item.constructId))],
      difficulty: 1,
      source: "chart_planner",
      locked: !artifact,
      masteryUnlockState: artifact ? "unlocked" : "preparing",
      title: activity.title,
      gameHtmlPath: artifact?.htmlPath,
      date: artifact ? input.homeworkId : undefined,
      thumbnailUrl: artifact?.artworkPath ?? input.evaluation.artifact.artworkPath,
      contentId: `${input.homeworkId}:${activity.nodeId}`,
      targetLane: "independent_discovery",
    });}),
    boardDefinition,
    adventureBoard: renderBoardDefinition(boardDefinition, {
      boardId:`probe-board:${input.homeworkId}`,planId:`probe-board:${input.homeworkId}`,childId:input.childId,domain:'math',companion:input.companion,
      activities:probeActivities.map(activity => ({id:activity.nodeId,activityId:'generated-baseline',verified:artifacts.has(activity.nodeId),state:artifacts.has(activity.nodeId)?'ready':'generating',thumbnailUrl:artifacts.get(activity.nodeId)?.artworkPath})),
    }),
    variationPolicy: { avoidExactPreviousNodeOrder: true, avoidExactPreviousWordOrder: true, seed: input.homeworkId, previousCompletedNodeCount: 0 },
    companionPolicy: { companionId: input.companion.id, displayName: input.companion.name, openingLinePolicy: "silent", verbosity: "low", maxMicroProbes: 1 },
    evidenceUsed: input.evaluation.assignmentEvidenceIds.map((id) => ({ id, type: "assignment", summary: "Captured assignment evidence for Discovery." })),
    openQuestions: [],
    approvalStatus: "approved",
    planTheory: { hypothesis: "Discovery will establish the independent starting point.", evidenceSummary: input.evaluation.assignmentEvidenceIds, intervention: "independent Discovery evaluation", supportCriteria: ["Fresh unassisted evidence is observed."], reviseCriteria: ["Instrument confounds limit interpretation."], falsifyCriteria: ["The evaluation cannot distinguish learning from instrument friction."] },
  };
}

export async function publishDiscoveryExperience(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  evaluation?: MathDiscoveryEvaluationContract;
  spellingItems?: LearningCycleSpellingItem[];
  activeSessionPlan: ActiveSessionPlan;
  assignment: LearningCycleRecordV2["assignment"];
  /** The date assumed at intake when none was given; a date already on this homework wins. */
  assumedTestDate?: string;
}): Promise<void> {
  const rootDir = input.rootDir ?? process.cwd();
  const definition=requireBoardDefinition(input.activeSessionPlan.boardDefinition,input.activeSessionPlan.nodePlan.map(node=>node.id));
  await reportAuthoredBoardCanvas({definition,rootDir,directory:path.join(resolveAdaptiveMathDraftDir(input.childId,input.homeworkId,{rootDir}),'canvas-verification')});
  const contextDir = resolveChildContextDir(input.childId, { rootDir });
  const planPath = path.join(contextDir, "plans", "active_session_plan.json");
  const homeworkPath = path.join(contextDir, "homework", "current.json");
  const profilePath = path.join(contextDir, "learning_profile.json");
  const native = input.spellingItems;
  const evaluation = input.evaluation;
  if (Boolean(native) === Boolean(evaluation)) throw new Error("discovery_publication_contract_required");
  const domain = native ? "spelling" : "math";
  const artifactHash = native ? hashDiscoveryContract(native) : evaluation!.artifact.artifactHash;
  if (native) {
    const node = input.activeSessionPlan.nodePlan[0];
    if (!native.length || input.activeSessionPlan.domain !== "spelling" || input.activeSessionPlan.nodePlan.length !== 1
      || node?.activityId !== "word-radar" || node.wordRadarConfig?.recallMode !== "hidden_word_recall"
      || node.wordRadarConfig?.hideWordDuringResponse !== true || node.wordRadarConfig?.showTimer !== false
      || JSON.stringify(node.targets) !== JSON.stringify(native.map(item => item.word))) throw new Error("spelling_discovery_publication_contract_mismatch");
  } else {
  const locations=discoveryArtifactLocations({rootDir,childId:input.childId,homeworkId:input.homeworkId});
  const activities=discoveryProbeActivities(evaluation!);
  if (evaluation!.probeArtifacts !== undefined) {
    const firstActivity = activities[0]!;
    if (!evaluation!.probeArtifacts.some(row => row.nodeId === firstActivity.nodeId)) throw new Error("discovery_publication_first_probe_missing");
    for (const artifact of evaluation!.probeArtifacts) {
      const activity = activities.find(row => row.nodeId === artifact.nodeId);
      if (!activity) throw new Error(`discovery_probe_artifact_activity_unknown:${artifact.nodeId}`);
      const safeNodeId = artifact.nodeId.replace(/[^a-z0-9_-]/gi, "_");
      const proofFile = activities.length === 1
        ? path.join(resolveAdaptiveMathDraftDir(input.childId, input.homeworkId, { rootDir }), "runtime-verification", "acceptance.json")
        : path.join(resolveAdaptiveMathDraftDir(input.childId, input.homeworkId, { rootDir }), "runtime-verification", safeNodeId, "acceptance.json");
      const htmlFile=path.join(locations.storageDir,path.basename(new URL(artifact.htmlPath,"http://sunny.local").pathname));
      if (!fs.existsSync(proofFile) || !fs.existsSync(htmlFile)) throw new Error(`discovery_publication_acceptance_missing:${artifact.nodeId}`);
      const proof=JSON.parse(fs.readFileSync(proofFile,"utf8"));
      const items=evaluation!.items.filter(item=>activity.itemIds.includes(item.itemId));
      if (proof.passed!==true || proof.verifierVersion!==DISCOVERY_VERIFIER_VERSION || proof.htmlHash!==artifact.artifactHash
        || proof.htmlHash!==hashDiscoveryContract(fs.readFileSync(htmlFile,"utf8")) || proof.academicHash!==hashDiscoveryContract(items)) throw new Error(`discovery_publication_acceptance_mismatch:${artifact.nodeId}`);
      if (JSON.stringify(proof.completedProbeActivityIds)!==JSON.stringify([artifact.nodeId])) throw new Error(`discovery_publication_probe_coverage_mismatch:${artifact.nodeId}`);
    }
  } else {
    const proofFile=path.join(resolveAdaptiveMathDraftDir(input.childId,input.homeworkId,{rootDir}),"runtime-verification/acceptance.json");
    if (!fs.existsSync(proofFile) || !fs.existsSync(locations.htmlFile)) throw new Error("discovery_publication_acceptance_missing");
    const proof=JSON.parse(fs.readFileSync(proofFile,"utf8"));
    if (proof.passed!==true || proof.verifierVersion!==DISCOVERY_VERIFIER_VERSION || proof.htmlHash!==artifactHash
      || proof.htmlHash!==hashDiscoveryContract(fs.readFileSync(locations.htmlFile,"utf8")) || proof.academicHash!==hashDiscoveryContract(evaluation!.items)) throw new Error("discovery_publication_acceptance_mismatch");
    const expectedProbeActivityIds=activities.map(activity=>activity.nodeId);
    if (JSON.stringify(proof.completedProbeActivityIds)!==JSON.stringify(expectedProbeActivityIds)) throw new Error("discovery_publication_probe_coverage_mismatch");
  }
  }
  const existing=getLearningCycle(input.childId,input.homeworkId,{rootDir});
  if (existing && existing.lifecycle!=="evaluation_ready") {
    const binding=existing.nodes.find(node=>node.role==="evaluation")?.artifactBinding;
    if ((native ? binding?.contractFingerprint : binding?.creativeProvenance?.generatedHtmlHash)!==artifactHash) throw new Error("discovery_active_artifact_mismatch");
    console.log(` 🎮 [adaptive-math] [discovery-publication] [active-cycle-preserved] child=${input.childId} homework=${input.homeworkId}`);
    return;
  }
  const journal = path.join(contextDir, "homework", "discovery-publication.json");
  if (fs.existsSync(journal)) {
    const saved = JSON.parse(fs.readFileSync(journal,"utf8")) as {input: typeof input};
    if (saved.input.homeworkId !== input.homeworkId || (saved.input.spellingItems ? hashDiscoveryContract(saved.input.spellingItems) : saved.input.evaluation?.artifact.artifactHash) !== artifactHash) throw new Error("discovery_publication_pending_other_assignment");
  } else atomicJson(journal, {version:1,input:{...input,rootDir},createdAt:new Date().toISOString()});
  const readObject = (file: string): Record<string, unknown> => {
    try { return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>; } catch { return {}; }
  };
  const mergeDomain = (value: unknown, next: unknown): Record<string, unknown> => ({
    ...(value && typeof value === "object" ? value as Record<string, unknown> : {}),
    [domain]: next,
  });
  const now = new Date().toISOString();
  const previousHomework = readObject(homeworkPath);
  // A test date a parent already gave this week survives a re-ingest (E5); only setHomeworkTestDate sets one.
  const kept = [previousHomework.current, ...Object.values((previousHomework.activeByDomain ?? {}) as object)].find(row => row?.homeworkId === input.homeworkId && row.testDate) as { testDate: string; testDateSource?: string; testDateConfirmed?: boolean } | undefined;
  const pending = {
    homeworkId: input.homeworkId,
    weekOf: now.slice(0, 10),
    testDate: kept?.testDate ?? input.assumedTestDate ?? null,
    ...(kept ? { testDateSource: kept.testDateSource, testDateConfirmed: kept.testDateConfirmed } : input.assumedTestDate ? { testDateSource: "inferred_next_friday", testDateConfirmed: false } : {}),
    returnTag: `#sunny_${input.childId}_${input.homeworkId}`,
    wordList: native?.map(item => item.word) ?? [],
    contentProfile: { practiceDomain: domain, topic: input.assignment.title },
    capturedContent: { title: input.assignment.title, rawText: "Discovery evidence pending." },
    generatedAt: now,
    nodes: input.activeSessionPlan.nodePlan,
  };
  try {
    if (native) {
      let cycle = createSpellingDiscoveryCycle({ childId: input.childId, homeworkId: input.homeworkId, title: input.assignment.title, contentFingerprint: input.assignment.contentFingerprint, items: native, boardDefinition:definition }, { rootDir });
      const configFile = path.join(resolveAdaptiveMathDraftDir(input.childId, input.homeworkId, { rootDir }), "spelling-discovery-config.json");
      atomicJson(configFile, { version: 1, mode: "assessment", items: native, contractHash: artifactHash });
      const node = cycle.nodes.find(node => node.role === "evaluation")!;
      if (!node.artifactBinding) transitionLearningCycle(input.childId, input.homeworkId, cycle.revision, { type: "artifact_bound", nodeId: node.nodeId, artifact: { contentId: node.nodeId, artifactId: `${node.nodeId}:native-v1`, localArtifactPath: configFile, activityConfigPath: configFile, localArtworkPath: "/thumbnails/activities/word-radar.svg", contractFingerprint: artifactHash, validationStatus: "passed" } }, { rootDir });
    } else if (!getLearningCycle(input.childId, input.homeworkId, { rootDir })) {
      createDiscoveryLearningCycle({ ...input, evaluation: evaluation!, rootDir });
    }
    // Artifact binding happens after authoring. Publish readiness from canonical
    // runtime state, never the earlier draft's locked presentation.
    const publishedCycle = getLearningCycle(input.childId, input.homeworkId, { rootDir })!;
    const publishedPlan = { ...input.activeSessionPlan, adventureBoard: projectLearningCycle(publishedCycle).activeSessionPlan.adventureBoard };
    const previousPlan = readObject(planPath);
    const profile = readObject(profilePath);
    atomicJson(homeworkPath, {
      version: 1, childId: input.childId, selectedDomain: domain, current: pending,
      activeByDomain: mergeDomain(previousHomework.activeByDomain, pending), updatedAt: now,
    });
    profile.pendingHomework = pending;
    profile.activeSessionPlan = publishedPlan;
    profile.activeHomeworkByDomain = mergeDomain(profile.activeHomeworkByDomain, pending);
    profile.activeSessionPlanByDomain = mergeDomain(profile.activeSessionPlanByDomain, publishedPlan);
    atomicJson(profilePath, profile);
    atomicJson(planPath, {
      version: 1, childId: input.childId, selectedDomain: domain, current: publishedPlan,
      activeByDomain: mergeDomain(previousPlan.activeByDomain, publishedPlan), updatedAt: now,
    });
    fs.rmSync(journal);
    console.log(` 🎮 [adaptive-math] [discovery-publication] [published] child=${input.childId} homework=${input.homeworkId}`);
  } catch (error) {
    console.error(` 🎮 [adaptive-math] [discovery-publication] [recovery-required] child=${input.childId} homework=${input.homeworkId} journal=${journal}`);
    throw error;
  }
}

/** Finish only the interrupted projection; canonical observations are never rolled back. */
export async function recoverDiscoveryPublication(input: {rootDir?: string; childId: string}): Promise<void> {
  const journal=path.join(resolveChildContextDir(input.childId,input),"homework/discovery-publication.json");
  if (!fs.existsSync(journal)) return;
  const saved=JSON.parse(fs.readFileSync(journal,"utf8")) as {version:number;input:Parameters<typeof publishDiscoveryExperience>[0]};
  if (saved.version!==1 || saved.input.childId!==input.childId) throw new Error("discovery_publication_journal_invalid");
  const cycle=getLearningCycle(input.childId,saved.input.homeworkId,input);
  if (cycle && cycle.lifecycle!=="evaluation_ready") throw new Error("discovery_publication_recovery_conflicts_with_started_cycle");
  await publishDiscoveryExperience({...saved.input,...input});
}

/** The chart's current homework per domain (homework/current.json); undefined when none is recorded yet. */
export function chartCurrentHomeworkByDomain(childId: string, opts: { rootDir?: string } = {}): Record<string, string> | undefined {
  let file: { selectedDomain?: unknown; current?: { homeworkId?: unknown }; activeByDomain?: Record<string, { homeworkId?: unknown }> };
  try { file = JSON.parse(fs.readFileSync(path.join(resolveChildContextDir(childId, { rootDir: opts.rootDir ?? process.cwd() }), "homework", "current.json"), "utf8")); } catch { return undefined; }
  const byDomain: Record<string, string> = {};
  for (const [domain, entry] of Object.entries(file.activeByDomain ?? {})) if (typeof entry?.homeworkId === "string") byDomain[domain] = entry.homeworkId;
  if (typeof file.selectedDomain === "string" && typeof file.current?.homeworkId === "string") byDomain[file.selectedDomain] ??= file.current.homeworkId;
  return Object.keys(byDomain).length ? byDomain : undefined;
}

export function publishTargetedBoardProjection(input: {
  rootDir?: string;
  childId: string;
  activeSessionPlan: ActiveSessionPlan;
  nodeStatuses: Record<string, MathGenerationNodeStatus>;
}): void {
  const rootDir = input.rootDir ?? process.cwd();
  // Only the chart's current homework may write the active plan; an older job never overwrites it.
  const current = chartCurrentHomeworkByDomain(input.childId, { rootDir })?.[input.activeSessionPlan.domain];
  if (current && current !== input.activeSessionPlan.activeHomeworkId) {
    console.log(` 🎮 [adaptive-math] [targeted-board-projection] [skipped] reason=not_current_homework homework=${input.activeSessionPlan.activeHomeworkId} current=${current}`);
    return;
  }
  const contextDir = resolveChildContextDir(input.childId, { rootDir });
  const planPath = path.join(contextDir, "plans", "active_session_plan.json");
  const profilePath = path.join(contextDir, "learning_profile.json");
  const readObject = (file: string): Record<string, unknown> => {
    try { return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>; } catch { return {}; }
  };
  const cycle = getLearningCycle(input.childId, input.activeSessionPlan.activeHomeworkId!, { rootDir });
  if (input.activeSessionPlan.domain === "spelling" && input.activeSessionPlan.adventureBoard) {
    const presentedNodeIds = new Set(input.activeSessionPlan.adventureBoard.nodes.map((node) => node.activityNodeId ?? node.id));
    const missingNodeIds = input.activeSessionPlan.nodePlan
      .filter((node) => !node.id.endsWith(":discovery"))
      .map((node) => node.id)
      .filter((nodeId) => !presentedNodeIds.has(nodeId));
    if (missingNodeIds.length > 0) {
      throw new Error(`spelling_board_presentation_missing_nodes:${missingNodeIds.join(",")}`);
    }
  }
  const plan = cycle ? projectLearningCycle(cycle, { presentationPlan: input.activeSessionPlan }).activeSessionPlan : structuredClone(input.activeSessionPlan);
  if (!cycle) {
  let currentAssigned = false;
  plan.nodePlan = plan.nodePlan.map((node) => ({ ...node, locked: input.nodeStatuses[node.id] !== "ready" }));
  if (plan.adventureBoard) {
    plan.adventureBoard.nodes = plan.adventureBoard.nodes.map((node) => {
      const status = input.nodeStatuses[node.id];
      if (!status) return node;
      if (status === "ready") {
        const state = currentAssigned ? "available" as const : "current" as const;
        currentAssigned = true;
        return { ...node, state };
      }
      if (status === "preparing" || status === "failed_resumable") {
        return {
          ...node,
          state: "locked" as const,
          action: { type: "show-locked-reason", payloadId: node.id },
          lock: { reason: "artifact-not-ready", label: "Locked" },
        };
      }
      if (status === "needs_attention") {
        return { ...node, state: "locked" as const, action: { type: "show-locked-reason", payloadId: node.id }, lock: { reason: "artifact-not-ready", label: "Locked" } };
      }
      return { ...node, state: "locked" as const };
    });
    plan.adventureBoard.progress = {
      ...(plan.adventureBoard.progress ?? {}),
      completedNodeIds: plan.adventureBoard.progress?.completedNodeIds ?? ["start"],
      currentNodeId: plan.adventureBoard.nodes.find((node) => node.state === "current")?.id,
    };
  }
  }
  const domain = cycle?.domain ?? plan.domain;
  if (domain === "spelling" && plan.adventureBoard) {
    const issues = [
      ...validateBoardGraph(plan.adventureBoard),
      ...validateBoardChoices(plan.adventureBoard),
      ...validateBoardVisualContract(plan.adventureBoard),
    ].filter((issue) => issue.severity === "error");
    if (issues.length > 0) {
      throw new Error(`spelling_board_publication_rejected:${issues.map((issue) => `${issue.code}:${issue.nodeId ?? issue.choiceSetId ?? "board"}`).join("|")}`);
    }
    console.log(` 🎮 [spelling-board] [publication-gate] [passed] nodes=${plan.adventureBoard.nodes.length}`);
  }
  const priorPlan = readObject(planPath);
  const profile = readObject(profilePath);
  const activeByDomain = { ...(priorPlan.activeByDomain && typeof priorPlan.activeByDomain === "object" ? priorPlan.activeByDomain as Record<string, unknown> : {}), [domain]: plan };
  atomicJson(planPath, { version: 1, childId: input.childId, selectedDomain: domain, current: plan, activeByDomain, updatedAt: new Date().toISOString() });
  profile.activeSessionPlan = plan;
  profile.activeSessionPlanByDomain = { ...(profile.activeSessionPlanByDomain && typeof profile.activeSessionPlanByDomain === "object" ? profile.activeSessionPlanByDomain as Record<string, unknown> : {}), [domain]: plan };
  atomicJson(profilePath, profile);
  console.log(` 🎮 [adaptive-math] [targeted-board-projection] [published] child=${input.childId}`);
}

export function createDiscoveryLearningCycle(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  assignment: LearningCycleRecordV2["assignment"];
  evaluation: MathDiscoveryEvaluationContract;
}): LearningCycleRecordV2 {
  assertDiscoveryResponseContracts(input.evaluation);
  const probeActivities = discoveryProbeActivities(input.evaluation);
  const theoryId = `${input.homeworkId}:discovery-theory`;
  return createLearningCycle(withInitialBoard({
    childId: input.childId,
    homeworkId: input.homeworkId,
    domain: "math",
    assignment: input.assignment,
    boardDefinition: input.evaluation.boardDefinition,
    academicTheory: {
      theoryId,
      revision: 1,
      hypothesis: "Independent Discovery evidence is required before Sunny selects instruction.",
      supportCriteria: ["Fresh, unassisted observations identify existing understanding."],
      reviseCriteria: ["Assistance, reading, interface, or response-mode confounds limit interpretation."],
      falsifyCriteria: ["The evaluation cannot distinguish conceptual evidence from instrument friction."],
    },
    engagementTheory: null,
    nodes: probeActivities.map(activity => buildDiscoveryEvaluationNode(input.evaluation, undefined, activity)),
    // Discovery establishes facts. Targeted academic predictions are authored
    // by the Planner only after those facts are committed.
    academicPredictions: [],
    assumptions: [],
    initialLifecycle: "evaluation_ready" as const,
  }, "probe", new Date().toISOString()), { rootDir: input.rootDir });
}

export function recordDiscoveryAttempt(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  attempt: MathDiscoveryAttempt;
  support?: LearningObservation["assistance"];
}): LearningCycleRecordV2 {
  assertChildPublicationCommitted(input.childId,input);
  let cycle = getLearningCycle(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (!cycle) throw new Error(`learning_cycle_missing:${input.homeworkId}`);
  const contractFile = path.join(
    resolveChildContextDir(input.childId, { rootDir: input.rootDir }),
    "homework",
    "direct-drafts",
    input.homeworkId,
    "discovery-contract.json",
  );
  if (!fs.existsSync(contractFile)) throw new Error("discovery_frozen_contract_missing");
  const frozen = JSON.parse(fs.readFileSync(contractFile, "utf8")) as Partial<MathDiscoveryEvaluationContract>;
  if (!frozen.evaluationId || !frozen.title || !Array.isArray(frozen.items)) {
    throw new Error("discovery_frozen_contract_identity_invalid");
  }
  const frozenItem = frozen.items.find((item) => item.itemId === input.attempt.itemId);
  if (!frozenItem) throw new Error(`discovery_attempt_item_not_in_frozen_contract:${input.attempt.itemId}`);
  const activity = discoveryProbeActivities(frozen as MathDiscoveryEvaluationContract)
    .find(candidate => candidate.itemIds.includes(input.attempt.itemId));
  if (!activity) throw new Error(`discovery_attempt_activity_not_in_frozen_contract:${input.attempt.itemId}`);
  const evaluation = cycle.nodes.find((node) => node.role === "evaluation" && node.nodeId === activity.nodeId);
  if (!evaluation) throw new Error(`learning_cycle_evaluation_node_missing:${activity.nodeId}`);
  assertDiscoveryResponseContracts({ items: frozen.items as MathDiscoveryEvaluationItem[] });
  if (!input.attempt.attemptId.trim() || !input.attempt.observedAt.trim()) {
    throw new Error("discovery_attempt_identity_invalid");
  }
  if (!Array.isArray(input.attempt.supportEventIds) || input.attempt.supportEventIds.some((id) => typeof id !== "string" || !id.trim())) {
    throw new Error("discovery_support_event_ids_invalid");
  }
  const allowedInstrumentSignals = new Set([
    "interface_friction",
    "reading_friction",
    "response_not_captured",
    "scoring_disagreement",
    "prompt_ambiguity",
  ]);
  if (!Array.isArray(input.attempt.instrumentSignals) || input.attempt.instrumentSignals.some((signal) => !allowedInstrumentSignals.has(signal))) {
    throw new Error("discovery_instrument_signal_invalid");
  }
  if (cycle.lifecycle === "evaluation_ready") {
    cycle = transitionLearningCycle(input.childId, input.homeworkId, cycle.revision, {
      type: "evaluation_started",
      evaluationId: evaluation.nodeId,
    }, { rootDir: input.rootDir });
  }
  const attemptedValue = String(input.attempt.attemptedValue ?? "").trim();
  const ambiguous = !attemptedValue || input.attempt.instrumentSignals.length > 0;
  const support = input.support ?? { status: "unknown" as const, scaffolds: [] };
  const assisted = support.status === "assisted";
  const assistanceUnknown = support.status === "unknown";
  const repeated = cycle.observations.some((observation) =>
    observation.sourceId === `evaluation:${evaluation.nodeId}` && observation.itemId === input.attempt.itemId);
  const normalizedValue = attemptedValue.toLocaleLowerCase();
  const correct = !ambiguous && frozenItem.correctAnswerContract.acceptedValues
    .some((value) => value.trim().toLocaleLowerCase() === normalizedValue);
  const observation: LearningObservation = {
    observationId: input.attempt.attemptId,
    sourceId: `evaluation:${evaluation.nodeId}`,
    itemId: input.attempt.itemId,
    ...(attemptedValue ? { childResponse: attemptedValue } : {}),
    constructLinks: [{ constructId: frozenItem.constructId, role: "primary", confidence: 1 }],
    result: ambiguous
      ? { correct: undefined, observedErrorType: "instrument_ambiguous" }
      : { correct, score: correct ? 1 : 0 },
    assistance: {
      status: support.status,
      scaffolds: [...new Set(support.scaffolds)],
    },
    exposure: repeated ? "previously_practiced" : "unseen",
    provenance: assisted || assistanceUnknown || repeated || ambiguous ? "practice" : "independent_probe",
    observedAt: input.attempt.observedAt,
    confounds: [...new Set([
      ...input.attempt.instrumentSignals,
      ...(ambiguous ? ["instrument_ambiguous"] : []),
      ...(assisted ? ["assistance_present"] : []),
      ...(assistanceUnknown ? ["assistance_unknown"] : []),
      ...(repeated ? ["repeated_attempt"] : []),
      `response_mode:${frozenItem.responseContract.mode}`,
      `representation:${frozenItem.responseContract.representationId}`,
    ])],
  };
  return transitionLearningCycle(input.childId, input.homeworkId, cycle.revision, {
    type: "evaluation_attempted",
    evaluationId: evaluation.nodeId,
    nodeId: evaluation.nodeId,
    observations: [observation],
    academicEvidence: [{
      evidenceId: observation.observationId,
      summary: `${observation.itemId}: ${ambiguous ? "instrument ambiguous" : observation.result.correct ? repeated ? "repeated correct" : "independent correct" : "incorrect"}; assistance=${observation.assistance.status}.`,
      ...(typeof observation.result.score === "number" ? { accuracy: observation.result.score } : {}),
    }],
    engagementEvidence: input.attempt.instrumentSignals.length > 0
      ? [{ evidenceId: `${observation.observationId}:interaction`, summary: input.attempt.instrumentSignals.join(", ") }]
      : [],
    companionObservations: [],
  }, { rootDir: input.rootDir });
}

export function buildDiscoveryEvidenceSummary(cycle: LearningCycleRecordV2): DiscoveryEvidenceSummary {
  const evaluations = cycle.nodes.filter((node) => node.role === "evaluation");
  if (!evaluations.length) throw new Error("learning_cycle_evaluation_node_missing");
  const evaluationSourceIds = new Set(evaluations.map(node => `evaluation:${node.nodeId}`));
  const observations = cycle.observations.filter((observation) => evaluationSourceIds.has(observation.sourceId));
  const spellingItems = evaluations.flatMap(evaluation => Object.values(evaluation.evidenceContract.spellingItems ?? {}));
  // Contract 54: Discovery covers the words the Planner chose to check; the rest are explicitly not checked (unknown).
  const checked = (item: { id: string }) => evaluations.every(evaluation => !evaluation.evidenceContract.discoveryItemIds
    || !evaluation.evidenceContract.spellingItems?.[item.id] || evaluation.evidenceContract.discoveryItemIds.includes(item.id));
  const checkedItems = spellingItems.filter(checked);
  const notCheckedItemIds = spellingItems.filter(item => !checked(item)).map(item => item.id);
  const untestedItemIds = checkedItems.filter(item => !observations.some(row => row.itemId === item.id)).map(item => item.id);
  const constructIds = [...new Set([...spellingItems.map(item => item.constructId), ...observations.flatMap((observation) => observation.constructLinks.map((link) => link.constructId))])].sort();
  return {
    version: 1,
    homeworkId: cycle.homeworkId,
    evaluationId: evaluations.length === 1 ? evaluations[0]!.nodeId : `probe-board:${cycle.homeworkId}`,
    ...(spellingItems.length ? { coverage: { assigned: checkedItems.length, attempted: checkedItems.length - untestedItemIds.length, untestedItemIds, complete: untestedItemIds.length === 0, ...(notCheckedItemIds.length ? { notCheckedItemIds } : {}) } } : {}),
    ...(spellingItems.length ? {
      spellingTargets: spellingItems.map((item) => {
        const matching = observations.filter((observation) => observation.itemId === item.id);
        return {
          word: item.word,
          itemId: item.id,
          constructId: item.constructId,
          attempts: matching.length,
          independentCorrect: matching.filter((observation) => observation.provenance === "independent_probe" && observation.result.correct === true).length,
          independentIncorrect: matching.filter((observation) => observation.provenance === "independent_probe" && observation.result.correct === false).length,
          assisted: matching.filter((observation) => observation.assistance.status !== "unassisted").length,
          ambiguous: matching.filter((observation) => observation.result.observedErrorType === "instrument_ambiguous").length,
          observationIds: matching.map((observation) => observation.observationId),
        };
      }),
    } : {}),
    constructs: constructIds.map((constructId) => {
      const matching = observations.filter((observation) => observation.constructLinks.some((link) => link.constructId === constructId));
      const responseModes = [...new Set(matching.flatMap((observation) => observation.confounds
        .filter((confound) => confound.startsWith("response_mode:"))
        .map((confound) => confound.slice("response_mode:".length))))].sort();
      const representationIds = [...new Set(matching.flatMap((observation) => observation.confounds
        .filter((confound) => confound.startsWith("representation:"))
        .map((confound) => confound.slice("representation:".length))))].sort();
      return {
        constructId,
        independentCorrect: matching.filter((observation) => observation.provenance === "independent_probe" && observation.result.correct === true).length,
        independentIncorrect: matching.filter((observation) => observation.provenance === "independent_probe" && observation.result.correct === false).length,
        assisted: matching.filter((observation) => observation.assistance.status !== "unassisted").length,
        ambiguous: matching.filter((observation) => observation.result.observedErrorType === "instrument_ambiguous").length,
        responseModes,
        representationIds,
        representationCount: representationIds.length,
        confounds: [...new Set(matching.flatMap((observation) => observation.confounds))].sort(),
        observationIds: matching.map((observation) => observation.observationId),
      };
    }),
  };
}

export function completeDiscoveryEvaluation(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  nodeId?: string;
  completedAt: string;
}): LearningCycleRecordV2 {
  assertChildPublicationCommitted(input.childId,input);
  const cycle = getLearningCycle(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (!cycle) throw new Error(`learning_cycle_missing:${input.homeworkId}`);
  const evaluations = cycle.nodes.filter((node) => node.role === "evaluation");
  if (!evaluations.length) throw new Error("learning_cycle_evaluation_node_missing");
  if (evaluations.length > 1 && !input.nodeId) throw new Error("probe_board_completion_node_required");
  const evaluation = input.nodeId
    ? evaluations.find(node => node.nodeId === input.nodeId)
    : evaluations[0];
  if (!evaluation) throw new Error(`learning_cycle_evaluation_node_missing:${input.nodeId}`);
  if (cycle.domain === "spelling" && buildDiscoveryEvidenceSummary(cycle).coverage?.complete !== true) throw new Error("spelling_discovery_coverage_incomplete");
  const completed = transitionLearningCycle(input.childId, input.homeworkId, cycle.revision, {
    type: "evaluation_completed",
    evaluationId: evaluation.nodeId,
    completedAt: input.completedAt,
  }, { rootDir: input.rootDir });
  if (completed.lifecycle !== "evidence_ready") return completed;
  const summary = buildDiscoveryEvidenceSummary(completed);
  const draftDir = path.join(
    resolveChildContextDir(input.childId, { rootDir: input.rootDir }),
    "homework",
    "direct-drafts",
    input.homeworkId,
  );
  atomicJson(path.join(draftDir, "discovery-evidence-summary.json"), {
    summaryHash: hashDiscoveryContract(summary),
    summary,
  });
  console.log(` 🎮 [adaptive-math] [discovery-summary] [saved] hash=${hashDiscoveryContract(summary).slice(0, 12)}`);
  return completed;
}

function targetedNode(node: TargetedMathNode): LearningCycleNodeContract {
  return {
    nodeId: node.nodeId,
    ...(node.routeId ? { routeId: node.routeId } : {}),
    role: "baseline",
    title: node.title,
    state: "generating",
    academicTarget: { domain: "math", skill: node.academicTarget, targets: [node.academicTarget] },
    algorithmOwner: node.algorithmOwner,
    theoryId: node.theoryId,
    experimentId: node.experimentId,
    mechanic: node.mechanic,
    theme: node.theme,
    openingScreen: { title: node.title, purpose: "Targeted from committed Discovery evidence." },
    generationPrompt: null,
    artifactBinding: null,
    artwork: { status: "pending", localPath: null, prompt: null },
    sfxContract: ["interaction", "recovery", "progress", "completion"],
    companionContract: { events: ["help_requested", "completion", "frustration"] },
    evidenceContract: { academic: true, engagement: true, companionObservations: true },
    evidenceIds: [],
  };
}

export function revealTargetedBoard(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  programHash: string;
  designHash: string;
  nodes: TargetedMathNode[];
  nodeContracts?: LearningCycleNodeContract[];
  academicTheory?: LearningCycleRecordV2["academicTheory"];
  academicPredictions?: AcademicPrediction[];
  assumptions?: LearningAssumption[];
  agencyExperiment?: LearningCycleAgencyExperiment;
  boardDefinition?:AdventureBoardDefinition;
}): LearningCycleRecordV2 {
  let cycle = getLearningCycle(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (!cycle) throw new Error(`learning_cycle_missing:${input.homeworkId}`);
  if (cycle.lifecycle === "evidence_ready") {
    cycle = transitionLearningCycle(input.childId, input.homeworkId, cycle.revision, {
      type: "targeted_planning_started",
      evaluationId: cycle.nodes.find((node) => node.role === "evaluation")?.nodeId ?? "missing",
    }, { rootDir: input.rootDir });
  }
  if (cycle.lifecycle === "targeted_planning") {
    cycle = transitionLearningCycle(input.childId, input.homeworkId, cycle.revision, {
      type: "board_design_started",
      programHash: input.programHash,
    }, { rootDir: input.rootDir });
  }
  return transitionLearningCycle(input.childId, input.homeworkId, cycle.revision, {
    type: "targeted_board_revealed",
    boardDefinition:input.boardDefinition,
    programHash: input.programHash,
    designHash: input.designHash,
    nodes: input.nodeContracts ?? input.nodes.map(targetedNode),
    academicTheory: input.academicTheory ?? {
      theoryId: `${input.homeworkId}:targeted-theory`,
      revision: 1,
      hypothesis: "The targeted program should address the evidence observed during Discovery.",
      supportCriteria: ["Fresh checkpoint evidence improves after the intervention."],
      reviseCriteria: ["Checkpoint evidence is mixed or confounded."],
      falsifyCriteria: ["Fresh independent evidence does not improve."],
    },
    academicPredictions: input.academicPredictions ?? [],
    assumptions: input.assumptions ?? [],
    ...(input.agencyExperiment ? { agencyExperiment: input.agencyExperiment } : {}),
  }, { rootDir: input.rootDir });
}

export function getMathGenerationStatus(
  childId: string,
  homeworkId: string,
  opts: RootOptions = {},
): MathGenerationJob | null {
  const file = generationJobPath(childId, homeworkId, opts);
  if (!fs.existsSync(file)) return null;
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as MathGenerationJob;
  if (parsed.version !== 1 || parsed.childId !== childId || parsed.homeworkId !== homeworkId) {
    throw new Error("math_generation_job_identity_invalid");
  }
  return parsed;
}

export function getMathDiscoveryLifecycle(childId: string, homeworkId: string, opts: RootOptions = {}): string | undefined {
  return getLearningCycle(childId, homeworkId, { rootDir: opts.rootDir })?.lifecycle;
}

export function queueTargetedMathGeneration(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
}): MathGenerationJob {
  const existing = getMathGenerationStatus(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (existing && existing.phase !== "probe_ready") return existing;
  if (existing?.phase === "probe_ready") {
    atomicJson(path.join(resolveAdaptiveMathDraftDir(input.childId, input.homeworkId, input), "probe-generation-job.json"), existing);
  }
  const now = new Date().toISOString();
  const job: MathGenerationJob = {
    version: 1,
    childId: input.childId,
    homeworkId: input.homeworkId,
    phase: "targeted_planning",
    programHash: "",
    designHash: "",
    startedAt: now,
    updatedAt: now,
    nodes: [],
  };
  atomicJson(generationJobPath(input.childId, input.homeworkId, input), job);
  console.log(` 🎮 [adaptive-math] [targeted-generation] [queued] child=${input.childId} homework=${input.homeworkId}`);
  return job;
}

export function queueProbeBoardGeneration(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  evaluation: MathDiscoveryEvaluationContract;
  designHash: string;
}): MathGenerationJob {
  const activities = discoveryProbeActivities(input.evaluation);
  const readyArtifacts = new Map((input.evaluation.probeArtifacts ?? []).map(artifact => [artifact.nodeId, artifact]));
  const existing = getMathGenerationStatus(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (existing && !["probe_generating", "probe_ready"].includes(existing.phase)) {
    throw new Error(`probe_generation_job_conflicts:${existing.phase}`);
  }
  const now = new Date().toISOString();
  const prior = new Map(existing?.nodes.map(node => [node.nodeId, node]) ?? []);
  const nodes = activities.map(activity => {
    const artifact = readyArtifacts.get(activity.nodeId);
    const saved = prior.get(activity.nodeId);
    if (saved?.status === "ready" && saved.artifactHash && artifact?.artifactHash !== saved.artifactHash) {
      throw new Error(`math_generation_ready_artifact_immutable:${activity.nodeId}`);
    }
    return artifact
      ? { nodeId: activity.nodeId, status: "ready" as const, artifactHash: artifact.artifactHash, attemptCount: saved?.attemptCount ?? 0, updatedAt: now }
      : { nodeId: activity.nodeId, status: saved?.status === "needs_attention" ? "needs_attention" as const : "preparing" as const, attemptCount: saved?.attemptCount ?? 0, ...(saved?.error ? { error: saved.error } : {}), updatedAt: now };
  });
  const job: MathGenerationJob = {
    version: 1,
    childId: input.childId,
    homeworkId: input.homeworkId,
    phase: nodes.every(node => node.status === "ready") ? "probe_ready" : "probe_generating",
    programHash: input.evaluation.artifact.contractHash,
    designHash: input.designHash,
    startedAt: existing?.startedAt ?? now,
    updatedAt: now,
    nodes,
  };
  atomicJson(generationJobPath(input.childId, input.homeworkId, input), job);
  console.log(` 🎮 [adaptive-math] [probe-generation] [${job.phase}] child=${input.childId} homework=${input.homeworkId} ready=${nodes.filter(node => node.status === "ready").length}/${nodes.length}`);
  return job;
}

export function publishDiscoveryProbeProgress(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  evaluation: MathDiscoveryEvaluationContract;
  companion: { id: string; name: string };
  transitionCycle?: typeof transitionLearningCycle;
}): MathGenerationJob {
  if (input.evaluation.probeArtifacts === undefined) throw new Error("discovery_probe_artifacts_required");
  const rootDir = input.rootDir ?? process.cwd();
  atomicJson(path.join(resolveAdaptiveMathDraftDir(input.childId, input.homeworkId, { rootDir }), "discovery-contract.json"), input.evaluation);
  const transitionCycle = input.transitionCycle ?? transitionLearningCycle;
  for (const activity of discoveryProbeActivities(input.evaluation)) {
    const artifact = discoveryProbeArtifact(input.evaluation, activity.nodeId);
    if (!artifact) continue;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const cycle = getLearningCycle(input.childId, input.homeworkId, { rootDir });
      if (!cycle) throw new Error(`learning_cycle_missing:${input.homeworkId}`);
      const node = cycle.nodes.find(candidate => candidate.nodeId === activity.nodeId);
      if (!node) throw new Error(`learning_cycle_evaluation_node_missing:${activity.nodeId}`);
      if (node.artifactBinding) {
        if (node.artifactBinding.artifactId !== artifact.artifactId
          || node.artifactBinding.creativeProvenance?.generatedHtmlHash !== artifact.artifactHash) {
          throw new Error(`discovery_probe_bound_artifact_mismatch:${activity.nodeId}`);
        }
        break;
      }
      const binding = buildDiscoveryEvaluationNode(input.evaluation, undefined, activity).artifactBinding;
      if (!binding) throw new Error(`discovery_probe_artifact_binding_missing:${activity.nodeId}`);
      try {
        transitionCycle(input.childId, input.homeworkId, cycle.revision, { type: "artifact_bound", nodeId: activity.nodeId, artifact: binding }, { rootDir });
        break;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (attempt < 3 && message.startsWith("learning_cycle_revision_conflict:")) {
          console.log(` 🎮 [adaptive-math] [probe-publication-rebase] [retry] child=${input.childId} homework=${input.homeworkId} node=${activity.nodeId} attempt=${attempt + 1}/3`);
          continue;
        }
        throw error;
      }
    }
    updateMathGenerationNode({ rootDir, childId: input.childId, homeworkId: input.homeworkId, nodeId: activity.nodeId, status: "ready", artifactHash: artifact.artifactHash });
  }
  const plan = buildDiscoveryActiveSessionPlan({ childId: input.childId, homeworkId: input.homeworkId, evaluation: input.evaluation, companion: input.companion });
  const status = getMathGenerationStatus(input.childId, input.homeworkId, { rootDir });
  if (!status) throw new Error("math_generation_job_missing");
  publishTargetedBoardProjection({ rootDir, childId: input.childId, activeSessionPlan: plan, nodeStatuses: Object.fromEntries(status.nodes.map(node => [node.nodeId, node.status])) });
  return getMathGenerationStatus(input.childId, input.homeworkId, { rootDir })!;
}

export function setMathGenerationPhase(input: {rootDir?:string;childId:string;homeworkId:string;phase:MathGenerationJob["phase"];error?:string}): void {
  const job = queueTargetedMathGeneration(input);
  job.phase = input.phase;
  job.updatedAt = new Date().toISOString();
  if (input.error) job.error = input.error;
  else delete job.error;
  atomicJson(generationJobPath(input.childId,input.homeworkId,input),job);
  console.log(` 🎮 [adaptive-math] [phase] [${input.phase}] child=${input.childId} homework=${input.homeworkId}${input.error ? ` reason=${input.error}` : ""}`);
}

export function writeMathGenerationJob(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  programHash: string;
  designHash: string;
  nodeIds: string[];
}): MathGenerationJob {
  const now = new Date().toISOString();
  const existing = getMathGenerationStatus(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (existing && existing.programHash && existing.designHash
    && (existing.programHash !== input.programHash || existing.designHash !== input.designHash)) {
    throw new Error("math_generation_job_frozen_contract_changed");
  }
  const previous = new Map(existing?.nodes.map((node) => [node.nodeId, node]) ?? []);
  const job: MathGenerationJob = {
    version: 1,
    childId: input.childId,
    homeworkId: input.homeworkId,
    phase: "board_generating",
    programHash: input.programHash,
    designHash: input.designHash,
    startedAt: existing?.startedAt ?? now,
    updatedAt: now,
    nodes: input.nodeIds.map((nodeId) => {
      const saved = previous.get(nodeId);
      if (saved?.status === "ready" || saved?.status === "completed" || saved?.status === "evidence_locked" || saved?.status === "needs_attention") return saved;
      return { nodeId, status: "preparing", attemptCount: saved?.attemptCount ?? 0, updatedAt: now };
    }),
  };
  atomicJson(generationJobPath(input.childId, input.homeworkId, input), job);
  console.log(` 🎮 [adaptive-math] [generation-job] [saved] child=${input.childId} homework=${input.homeworkId} nodes=${job.nodes.length}`);
  return job;
}

export async function runAdaptiveTargetedGeneration(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  concurrency: number;
  plan: (cycle: LearningCycleRecordV2) => Promise<{ programHash: string; nodes: TargetedMathNode[] }>;
  design: (program: { programHash: string; nodes: TargetedMathNode[] }) => Promise<{ designHash: string }>;
  publishPreparingBoard: (input: { programHash: string; designHash: string; nodes: TargetedMathNode[] }) => Promise<void> | void;
  buildNode: (nodeId: string) => Promise<{ artifactHash: string }>;
  publishReadyNode: (nodeId: string, artifactHash: string) => Promise<void> | void;
}): Promise<MathGenerationJob> {
  const cycle = getLearningCycle(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (!cycle) throw new Error(`learning_cycle_missing:${input.homeworkId}`);
  if (cycle.lifecycle !== "evidence_ready" && cycle.lifecycle !== "targeted_planning") {
    throw new Error(`adaptive_targeted_generation_not_ready:${cycle.lifecycle}`);
  }
  console.log(` 🎮 [adaptive-math] [targeted-planner] [running] child=${input.childId} homework=${input.homeworkId}`);
  const program = await input.plan(cycle);
  console.log(` 🎮 [adaptive-math] [targeted-planner] [saved] hash=${program.programHash.slice(0, 12)}`);
  const design = await input.design(program);
  console.log(` 🎮 [adaptive-math] [board-design] [saved] hash=${design.designHash.slice(0, 12)}`);
  revealTargetedBoard({
    rootDir: input.rootDir,
    childId: input.childId,
    homeworkId: input.homeworkId,
    programHash: program.programHash,
    designHash: design.designHash,
    nodes: program.nodes,
  });
  writeMathGenerationJob({
    rootDir: input.rootDir,
    childId: input.childId,
    homeworkId: input.homeworkId,
    programHash: program.programHash,
    designHash: design.designHash,
    nodeIds: program.nodes.map((node) => node.nodeId),
  });
  await input.publishPreparingBoard({ ...program, designHash: design.designHash });
  return buildTargetedNodesResumably({
    rootDir: input.rootDir,
    childId: input.childId,
    homeworkId: input.homeworkId,
    firstNodeId: program.nodes[0]?.nodeId ?? "",
    concurrency: input.concurrency,
    buildNode: input.buildNode,
    onNodeReady: input.publishReadyNode,
  });
}

export function updateMathGenerationNode(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  nodeId: string;
  status: MathGenerationNodeStatus;
  artifactHash?: string;
  error?: string;
}): MathGenerationJob {
  const job = getMathGenerationStatus(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (!job) throw new Error("math_generation_job_missing");
  const node = job.nodes.find((candidate) => candidate.nodeId === input.nodeId);
  if (!node) throw new Error(`math_generation_job_node_missing:${input.nodeId}`);
  if (node.status === "ready" && input.status !== "completed" && input.artifactHash !== node.artifactHash) {
    throw new Error(`math_generation_ready_artifact_immutable:${input.nodeId}`);
  }
  node.status = input.status;
  node.updatedAt = new Date().toISOString();
  if (input.artifactHash) node.artifactHash = input.artifactHash;
  if (input.error) node.error = input.error;
  else delete node.error;
  job.updatedAt = node.updatedAt;
  if (job.nodes.every((candidate) => ["ready", "completed", "evidence_locked", "not_ready"].includes(candidate.status))) {
    job.phase = job.phase === "probe_generating" || job.phase === "probe_ready" ? "probe_ready" : "board_ready";
    delete job.error;
  } else if (job.nodes.some((candidate) => candidate.status === "needs_attention")) {
    job.phase = "needs_attention";
  }
  atomicJson(generationJobPath(input.childId, input.homeworkId, input), job);
  console.log(` 🎮 [adaptive-math] [node-generation] [${input.status}] child=${input.childId} homework=${input.homeworkId} node=${input.nodeId}`);
  return job;
}

function startMathGenerationNodeAttempt(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  nodeId: string;
}): number {
  const job = getMathGenerationStatus(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (!job) throw new Error("math_generation_job_missing");
  const node = job.nodes.find((candidate) => candidate.nodeId === input.nodeId);
  if (!node) throw new Error(`math_generation_job_node_missing:${input.nodeId}`);
  node.attemptCount = (node.attemptCount ?? 0) + 1;
  node.updatedAt = new Date().toISOString();
  job.updatedAt = node.updatedAt;
  atomicJson(generationJobPath(input.childId, input.homeworkId, input), job);
  console.log(` 🎮 [adaptive-math] [node-attempt] [started] child=${input.childId} homework=${input.homeworkId} node=${input.nodeId} attempt=${node.attemptCount}`);
  return node.attemptCount;
}

function markMathGenerationNodeNeedsAttention(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  nodeId: string;
  reason: string;
}): void {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const cycle = getLearningCycle(input.childId, input.homeworkId, { rootDir: input.rootDir });
    if (!cycle) {
      console.warn(` 🎮 [adaptive-math] [canonical-node-failure] [skipped-no-cycle] child=${input.childId} homework=${input.homeworkId} node=${input.nodeId}`);
      return;
    }
    const node = cycle.nodes.find((candidate) => candidate.nodeId === input.nodeId);
    if (!node) throw new Error(`learning_cycle_node_missing:${input.nodeId}`);
    if (node.state === "blocked") return;
    try {
      transitionLearningCycle(input.childId, input.homeworkId, cycle.revision, {
        type: "artifact_generation_attention_required",
        nodeId: input.nodeId,
        reason: input.reason,
      }, { rootDir: input.rootDir });
      console.log(` 🎮 [adaptive-math] [canonical-node-failure] [parent-help] child=${input.childId} homework=${input.homeworkId} node=${input.nodeId}`);
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt < 2 && message.includes("revision")) continue;
      throw error;
    }
  }
}

export async function buildTargetedNodesResumably(input: {
  rootDir?: string;
  childId: string;
  homeworkId: string;
  firstNodeId: string;
  concurrency: number;
  buildNode: (nodeId: string) => Promise<{ artifactHash: string }>;
  onNodeReady?: (nodeId: string, artifactHash: string) => Promise<void> | void;
}): Promise<MathGenerationJob> {
  const initial = getMathGenerationStatus(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (!initial) throw new Error("math_generation_job_missing");
  const missing = initial.nodes
    .filter((node) => node.status === "preparing" || node.status === "failed_resumable")
    .map((node) => node.nodeId);
  const first = missing.includes(input.firstNodeId) ? input.firstNodeId : undefined;
  const remaining = missing.filter((nodeId) => nodeId !== first);
  const buildQueue = first ? [first, ...remaining] : remaining;

  const buildOne = async (nodeId: string): Promise<void> => {
    const attemptCount = startMathGenerationNodeAttempt({
      rootDir: input.rootDir,
      childId: input.childId,
      homeworkId: input.homeworkId,
      nodeId,
    });
    try {
      const built = await input.buildNode(nodeId);
      updateMathGenerationNode({
        rootDir: input.rootDir,
        childId: input.childId,
        homeworkId: input.homeworkId,
        nodeId,
        status: "ready",
        artifactHash: built.artifactHash,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      const verifierContractAmbiguity = message.startsWith("targeted_verifier_contract_ambiguity:");
      const visualReviewNeedsAttention = message.startsWith("targeted_visual_review_needs_attention:");
      const generatedContentDefect = message.startsWith("targeted_generated_content_defect:");
      const needsAttention = attemptCount >= 2 || verifierContractAmbiguity || visualReviewNeedsAttention || generatedContentDefect;
      updateMathGenerationNode({
        rootDir: input.rootDir,
        childId: input.childId,
        homeworkId: input.homeworkId,
        nodeId,
        status: needsAttention ? "needs_attention" : "failed_resumable",
        error: message,
      });
      if (needsAttention) {
        markMathGenerationNodeNeedsAttention({
          rootDir: input.rootDir,
          childId: input.childId,
          homeworkId: input.homeworkId,
          nodeId,
          reason: message,
        });
      }
      if (attemptCount < 2 && message.startsWith("targeted_browser_verification_failed:")) {
        console.log(` 🎮 [adaptive-math] [node-repair] [scheduled] node=${nodeId} attempt=2/2`);
        await buildOne(nodeId);
      }
      return;
    }
    const ready = getMathGenerationStatus(input.childId, input.homeworkId, { rootDir: input.rootDir })!.nodes.find(node => node.nodeId === nodeId)!;
    await input.onNodeReady?.(nodeId, ready.artifactHash!);
  };

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(Math.floor(input.concurrency), buildQueue.length || 1));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (cursor < buildQueue.length) {
      const nodeId = buildQueue[cursor];
      cursor += 1;
      if (nodeId) await buildOne(nodeId);
    }
  }));
  const final = getMathGenerationStatus(input.childId, input.homeworkId, { rootDir: input.rootDir });
  if (!final) throw new Error("math_generation_job_missing_after_build");
  return final;
}

export function hashDiscoveryContract(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
