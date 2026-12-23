import { extractAndRecordChildFacts } from "./livingProfileFacts";
import type { ChildFactsExtractor } from "./childFactExtractor";
import Anthropic from "@anthropic-ai/sdk";
import crypto from "crypto";
import type { CompanionCareMemory, CompanionChildGivenName } from "../shared/companionCareTypes";
import type {
  CompanionCallSource,
  CompanionRelationshipState,
  CompanionRewardContext,
  ShowroomVisualSnapshot,
} from "./companionShowroomTalk";
import { requestForModel } from "../engine/plannerTransport";
import { applyGameResult, chartPlain, projectCompanionMemory, readCompanionMemoryEvents, writeCompanionMemoryRows, type CompanionTurn } from "../chart/companionMemory";
import { ensureCompanionMemoryImported, turnPayload, type TurnSurface } from "./companionMemoryImport";

const COMPANION_MEMORY_HAIKU_MODEL = "claude-haiku-4-5-20251001";
const DEFAULT_COMPACT_EVENT_THRESHOLD = 3;
const DEFAULT_COMPACT_CHARACTER_THRESHOLD = 1_800;
const MAX_LEDGER_TEXT_LENGTH = 1_500;
const MAX_MEMORY_FIELD_LENGTH = 360;
const COMPANION_MEMORY_SUMMARY_TOOL = "save_companion_memory_summary";

export type CompanionInteractionEventType =
  | "companion_talk_completed"
  | "companion_activity_completed";

/**
 * Game beats are driven by machine-authored prompts ("You are about to place
 * your O on square 5"), which must never be filed as something the child said.
 * They ride here instead, so memory is built from real conversation.
 */
export type CompanionInteractionActivityContext = {
  activityId: string;
  eventType: string;
  result?: "child_win" | "companion_win" | "draw";
  machinePrompt?: string;
};

export type CompanionInteractionEventInput = {
  childId: string;
  companionId: string;
  callSource: CompanionCallSource;
  relationshipState: CompanionRelationshipState;
  eventType: CompanionInteractionEventType;
  questionText: string;
  companionText: string;
  commandCount: number;
  visionUsed: boolean;
  visualSnapshot?: ShowroomVisualSnapshot;
  rewardContext?: CompanionRewardContext;
  activityContext?: CompanionInteractionActivityContext;
  /** Where the turn happened; homework when the call source is homework talk, else a call. */
  surface?: TurnSurface;
  sessionId?: string;
  createdAt?: string;
};

export type CompanionInteractionEventRecord = {
  type: "companion_interaction_event";
  version: 1;
  id: string;
  childId: string;
  companionId: string;
  callSource: CompanionCallSource;
  relationshipState: CompanionRelationshipState;
  eventType: CompanionInteractionEventType;
  surface: TurnSurface;
  /** "room_mic": the kiosk mic heard it and cannot tell who spoke; "call": her own call turn. */
  heardBy: "call" | "room_mic";
  sessionId?: string;
  questionText: string;
  companionText: string;
  commandCount: number;
  visionUsed: boolean;
  visual?: Omit<ShowroomVisualSnapshot, "base64">;
  rewardContext?: CompanionRewardContext;
  activityContext?: CompanionInteractionActivityContext;
  createdAt: string;
};

export type CompanionMemorySummaryPatch = Pick<
  CompanionCareMemory,
  | "lastSessionSummary"
  | "lastEmotionalMoment"
  | "relationshipFacts"
  | "favoriteMoments"
  | "rivalryNote"
  | "companionSelfNotes"
>;

export type CompanionInteractionSummarizer = (input: {
  childId: string;
  companionId: string;
  events: CompanionInteractionEventRecord[];
  existingMemory: CompanionCareMemory;
}) => Promise<CompanionMemorySummaryPatch>;

type CompanionInteractionMemoryOptions = {
  rootDir?: string;
};

type CompanionInteractionCompactionOptions = CompanionInteractionMemoryOptions & {
  summarize?: CompanionInteractionSummarizer;
  /** What she said about herself, as its own step (2026-12-02). */
  extractFacts?: ChildFactsExtractor;
  minEvents?: number;
  minCharacters?: number;
};

function normalizeId(value: string, fallback: string): string {
  const normalized = value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
  return normalized.replace(/^_+|_+$/g, "") || fallback;
}

function normalizeText(value: string, maxLength = MAX_LEDGER_TEXT_LENGTH): string {
  return value.trim().replace(/\s+/g, " ").slice(0, maxLength);
}

function normalizeIso(value: string | undefined): string {
  if (!value) return new Date().toISOString();
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? new Date().toISOString() : date.toISOString();
}

function hashRecordSeed(value: string): string {
  return crypto.createHash("sha1").update(value).digest("hex").slice(0, 12);
}

/** Her chart rows, after the one-time move of any old memory files (Part 5b). */
function memoryView(childId: string, companionId: string | null, opts: CompanionInteractionMemoryOptions) {
  ensureCompanionMemoryImported(childId, opts);
  return projectCompanionMemory(readCompanionMemoryEvents(childId), companionId);
}

function sanitizeMemoryField(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = normalizeText(value, MAX_MEMORY_FIELD_LENGTH);
  return trimmed || undefined;
}

export function applyCompanionGameResult(
  record: CompanionCareMemory["gameRecord"],
  input: { activityId: string; result: "child_win" | "companion_win" | "draw"; at?: string },
): NonNullable<CompanionCareMemory["gameRecord"]> {
  return applyGameResult(record, { activityId: normalizeText(input.activityId, 60) || "unknown", result: input.result, at: normalizeIso(input.at) });
}

/**
 * Records a finished round as one row in her chart. Deliberately plain
 * arithmetic when read back: a model must never be the thing that counts a child's wins.
 */
export function recordCompanionGameResult(
  input: {
    childId: string;
    companionId: string;
    activityId: string;
    result: "child_win" | "companion_win" | "draw";
    at?: string;
  },
  opts: CompanionInteractionMemoryOptions = {},
): { recorded: boolean; reason?: string } {
  const childId = normalizeId(input.childId, "showroom");
  const companionId = normalizeId(input.companionId, "companion");
  ensureCompanionMemoryImported(childId, opts);
  const at = normalizeIso(input.at);
  const written = writeCompanionMemoryRows(childId, [{ type: "companion.game_result", at,
    payload: { companionId, activityId: normalizeText(input.activityId, 60) || "unknown", result: input.result, at } }], "game_result");
  if (!written) return { recorded: false, reason: "no_chart_dir" };
  return written.failed ? { recorded: false, reason: "write_failed" } : { recorded: true };
}

/**
 * Keeps a nickname or role the child gave her companion. The companion decides when she has given one (its own tool
 * call); code only stores it. The newest five are shown, without duplicates.
 */
export function recordChildGivenCompanionName(
  input: { childId: string; companionId: string; name: unknown; kind: unknown; childWords?: unknown; at?: string },
  opts: CompanionInteractionMemoryOptions = {},
): { recorded: true; entry: CompanionChildGivenName } | { recorded: false; reason: string } {
  const name = typeof input.name === "string" ? normalizeText(input.name, 60) : "";
  if (!name) return { recorded: false, reason: "empty_name" };
  const kind = input.kind === "role" ? "role" : "nickname";
  const childWords = typeof input.childWords === "string" ? normalizeText(input.childWords, 200) : "";
  const entry: CompanionChildGivenName = {
    name,
    kind,
    ...(childWords && { childWords }),
    givenAt: normalizeIso(input.at),
  };
  const childId = normalizeId(input.childId, "showroom");
  const companionId = normalizeId(input.companionId, "companion");
  ensureCompanionMemoryImported(childId, opts);
  const written = writeCompanionMemoryRows(childId, [{ type: "companion.name_given", at: entry.givenAt, payload: { companionId, ...entry } }], "name_given");
  if (!written) return { recorded: false, reason: "no_chart_dir" };
  if (written.failed) return { recorded: false, reason: "write_failed" };
  console.log(
    ` 🎮 [companion-memory] [child_given_name] [ok] child=${childId} companion=${companionId} kind=${kind} name="${name}"`,
  );
  return { recorded: true, entry };
}

function sanitizeMemoryList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .map((item) => sanitizeMemoryField(item))
    .filter((item): item is string => Boolean(item));
  return items.length ? items : undefined;
}

/** One compaction per child and companion at a time (two would summarize the same talk and race their writes). */
const compactionsInFlight = new Set<string>();

function sanitizeMemoryPatch(patch: CompanionMemorySummaryPatch): CompanionMemorySummaryPatch {
  return {
    ...(sanitizeMemoryField(patch.lastSessionSummary) && {
      lastSessionSummary: sanitizeMemoryField(patch.lastSessionSummary),
    }),
    ...(sanitizeMemoryField(patch.lastEmotionalMoment) && {
      lastEmotionalMoment: sanitizeMemoryField(patch.lastEmotionalMoment),
    }),
    ...(sanitizeMemoryList(patch.relationshipFacts) && {
      relationshipFacts: sanitizeMemoryList(patch.relationshipFacts),
    }),
    ...(sanitizeMemoryList(patch.favoriteMoments) && {
      favoriteMoments: sanitizeMemoryList(patch.favoriteMoments),
    }),
    ...(sanitizeMemoryField(patch.rivalryNote) && {
      rivalryNote: sanitizeMemoryField(patch.rivalryNote),
    }),
    ...(sanitizeMemoryList(patch.companionSelfNotes) && {
      companionSelfNotes: sanitizeMemoryList(patch.companionSelfNotes),
    }),
    // gameRecord and childGivenNames are deliberately absent: the model may read them but never write them, so a
    // summarizer can never rewrite a child's win/loss history or the names she gave her companion.
  };
}

/** One turn with her, from any surface, as one row in her chart (Part 5b: no JSON file holds companion memory). */
export function recordCompanionInteractionEvent(
  input: CompanionInteractionEventInput,
  opts: CompanionInteractionMemoryOptions = {},
): { persisted: boolean; record: CompanionInteractionEventRecord } {
  const childId = normalizeId(input.childId, "showroom");
  const companionId = normalizeId(input.companionId, "companion");
  const createdAt = normalizeIso(input.createdAt);
  const id = `companion_interaction_${hashRecordSeed(`${childId}:${companionId}:${createdAt}:${input.questionText}:${input.commandCount}`)}`;
  const payload = turnPayload({
    ...input,
    id,
    companionId,
    ...(input.visualSnapshot && { visual: {
      mimeType: input.visualSnapshot.mimeType,
      reason: normalizeText(input.visualSnapshot.reason, 120),
      capturedAt: input.visualSnapshot.capturedAt,
      width: input.visualSnapshot.width,
      height: input.visualSnapshot.height,
    } }),
    ...(input.activityContext && { activityContext: {
      activityId: normalizeText(input.activityContext.activityId, 60),
      eventType: normalizeText(input.activityContext.eventType, 60),
      ...(input.activityContext.result && { result: input.activityContext.result }),
      ...(input.activityContext.machinePrompt && { machinePrompt: normalizeText(input.activityContext.machinePrompt, 200) }),
    } }),
  });
  ensureCompanionMemoryImported(childId, opts);
  const written = writeCompanionMemoryRows(childId, [{ type: "companion.turn", at: createdAt, payload }], "turn");
  const persisted = Boolean(written && !written.failed);
  console.log(
    ` 🎮 [companion-memory] [turn] [${persisted ? "ok" : "not_saved"}] child=${childId} companion=${companionId} surface=${payload.surface} source=${payload.callSource} heard_by=${payload.heardBy}`,
  );
  return { persisted, record: recordFromTurn(childId, { ...payload, eventId: id, at: createdAt }) };
}

function recordFromTurn(childId: string, turn: CompanionTurn): CompanionInteractionEventRecord {
  return {
    type: "companion_interaction_event",
    version: 1,
    id: turn.turnId,
    childId,
    companionId: turn.companionId,
    callSource: turn.callSource as CompanionCallSource,
    relationshipState: turn.relationshipState as CompanionRelationshipState,
    eventType: turn.eventType as CompanionInteractionEventType,
    surface: turn.surface,
    heardBy: turn.heardBy,
    ...(turn.sessionId && { sessionId: turn.sessionId }),
    questionText: turn.childWords,
    companionText: turn.companionWords,
    commandCount: turn.commandCount,
    visionUsed: turn.visionUsed,
    ...(turn.visual && { visual: turn.visual as CompanionInteractionEventRecord["visual"] }),
    ...(turn.rewardContext && { rewardContext: turn.rewardContext as CompanionRewardContext }),
    ...(turn.activityContext && { activityContext: turn.activityContext as CompanionInteractionActivityContext }),
    createdAt: turn.at,
  };
}

/** Her turns with one companion, or with every companion (null: shared recall), oldest first. */
export function readCompanionInteractionEvents(
  childIdInput: string,
  companionIdInput: string | null,
  opts: CompanionInteractionMemoryOptions = {},
): CompanionInteractionEventRecord[] {
  const childId = normalizeId(childIdInput, "showroom");
  const companionId = companionIdInput === null ? null : normalizeId(companionIdInput, "companion");
  return memoryView(childId, companionId, opts).turns.map((turn) => recordFromTurn(childId, turn));
}

/** This companion's own relationship memory of her (summary, names she gave, game record), from her chart. */
export function readCompanionCareMemoryForPrompt(
  childIdInput: string,
  companionIdInput: string,
  opts: CompanionInteractionMemoryOptions = {},
): CompanionCareMemory | undefined {
  const childId = normalizeId(childIdInput, "showroom");
  const companionId = normalizeId(companionIdInput, "companion");
  return memoryView(childId, companionId, opts).memory;
}

function eventsAfterLastCompaction(
  events: CompanionInteractionEventRecord[],
  memory: CompanionCareMemory,
): CompanionInteractionEventRecord[] {
  const watermark = memory.lastCompanionInteractionCompactedAt;
  if (!watermark) return events;
  return events.filter((event) => event.createdAt > watermark);
}

function interactionCharacterCount(events: CompanionInteractionEventRecord[]): number {
  return events.reduce(
    (sum, event) => sum + event.questionText.length + event.companionText.length,
    0,
  );
}

export function readCompanionMemorySummaryToolResult(
  content: ReadonlyArray<{ type: string; name?: string; input?: unknown; text?: string }>,
): CompanionMemorySummaryPatch {
  const result = content.find(
    (block) => block.type === "tool_use" && block.name === COMPANION_MEMORY_SUMMARY_TOOL,
  );
  if (!result?.input || typeof result.input !== "object" || Array.isArray(result.input)) {
    throw new Error("companion_memory_compaction_missing_tool_result");
  }
  return result.input as CompanionMemorySummaryPatch;
}

function compactEventsForPrompt(events: CompanionInteractionEventRecord[]): unknown[] {
  return events.map((event) => ({
    createdAt: event.createdAt,
    callSource: event.callSource,
    relationshipState: event.relationshipState,
    questionText: event.questionText,
    companionText: event.companionText,
    commandCount: event.commandCount,
    visionUsed: event.visionUsed,
    rewardContext: event.rewardContext,
    activityContext: event.activityContext,
    visual: event.visual
      ? {
          reason: event.visual.reason,
          width: event.visual.width,
          height: event.visual.height,
        }
      : undefined,
  }));
}

async function summarizeCompanionInteractionsWithHaiku(input: {
  childId: string;
  companionId: string;
  events: CompanionInteractionEventRecord[];
  existingMemory: CompanionCareMemory;
}): Promise<CompanionMemorySummaryPatch> {
  const client = new Anthropic();
  const message = await client.messages.create(requestForModel({
    model: COMPANION_MEMORY_HAIKU_MODEL,
    max_tokens: 900,
    system:
      "You compact child-companion interaction logs into stable companion relationship memory. Do not invent facts. Do not include raw screenshots, base64, or private implementation details. " +
      "Events with an activityContext are game beats: the child did not speak those words, so never attribute them to the child. " +
      "Events with callSource face_off are a contest she judged: what a companion said about the child there was a guess, never a fact about the child. " +
      "gameRecord is the authoritative win/loss history, counted by the app: never state, imply, or recompute a tally that disagrees with it, and never guess a record when it is absent. " +
      `Call ${COMPANION_MEMORY_SUMMARY_TOOL} exactly once.`,
    messages: [
      {
        role: "user",
        content: JSON.stringify({
          childId: input.childId,
          companionId: input.companionId,
          existingMemory: input.existingMemory,
          gameRecord: input.existingMemory.gameRecord ?? {},
          events: compactEventsForPrompt(input.events),
          outputShape: {
            lastSessionSummary: "one concise summary",
            lastEmotionalMoment: "one concise emotional moment",
            rivalryNote:
              "one short line about the games they play, consistent with gameRecord; omit if no games played",
            companionSelfNotes: [
              "up to 3 new short traits the companion has shown in these events (existing notes are kept by the app)",
            ],
            relationshipFacts: ["new stable facts from these events (existing facts are kept by the app; do not repeat them)"],
            favoriteMoments: ["new warm moments from these events worth recalling (existing ones are kept by the app)"],
          },
        }),
      },
    ],
    tools: [{
      name: COMPANION_MEMORY_SUMMARY_TOOL,
      description: "Save one evidence-grounded companion relationship memory summary.",
      input_schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          lastSessionSummary: { type: "string" },
          lastEmotionalMoment: { type: "string" },
          rivalryNote: { type: "string" },
          companionSelfNotes: { type: "array", maxItems: 3, items: { type: "string" } },
          relationshipFacts: { type: "array", maxItems: 8, items: { type: "string" } },
          favoriteMoments: { type: "array", maxItems: 8, items: { type: "string" } },
        },
        required: [
          "lastSessionSummary",
          "lastEmotionalMoment",
          "companionSelfNotes",
          "relationshipFacts",
          "favoriteMoments",
        ],
      },
    }],
    tool_choice: { type: "tool", name: COMPANION_MEMORY_SUMMARY_TOOL },
  }));
  try {
    return readCompanionMemorySummaryToolResult(message.content);
  } catch (error) {
    console.error(
      ` 🎮 [companion-memory] [compact-provider] [invalid] stop=${message.stop_reason ?? "unknown"} blocks=${message.content.map((block) => block.type).join(",")}`,
    );
    throw error;
  }
}

export async function maybeCompactCompanionInteractionMemory(
  input: { childId: string; companionId: string },
  opts: CompanionInteractionCompactionOptions = {},
): Promise<
  | { compacted: true; eventCount: number; memory: CompanionCareMemory }
  | { compacted: false; reason: string; eventCount: number }
> {
  const childId = normalizeId(input.childId, "showroom");
  const companionId = normalizeId(input.companionId, "companion");
  const key = `${childId}:${companionId}`;
  if (compactionsInFlight.has(key)) {
    console.log(` 🎮 [companion-memory] [compact_skip] [in_flight] child=${childId} companion=${companionId}`);
    return { compacted: false, reason: "in_flight", eventCount: 0 };
  }
  compactionsInFlight.add(key);
  try {
    return await compactOnce(childId, companionId, opts);
  } finally {
    compactionsInFlight.delete(key);
  }
}

async function compactOnce(
  childId: string,
  companionId: string,
  opts: CompanionInteractionCompactionOptions,
): Promise<
  | { compacted: true; eventCount: number; memory: CompanionCareMemory }
  | { compacted: false; reason: string; eventCount: number }
> {
  const before = memoryView(childId, companionId, opts);
  const memoryBefore: CompanionCareMemory = before.memory ?? { firstMetAt: new Date().toISOString() };
  const events = eventsAfterLastCompaction(before.turns.map((turn) => recordFromTurn(childId, turn)), memoryBefore);
  const minEvents = opts.minEvents ?? DEFAULT_COMPACT_EVENT_THRESHOLD;
  const minCharacters = opts.minCharacters ?? DEFAULT_COMPACT_CHARACTER_THRESHOLD;
  const charCount = interactionCharacterCount(events);
  if (!events.length || (events.length < minEvents && charCount < minCharacters)) {
    console.log(
      ` 🎮 [companion-memory] [compact_skip] [below_threshold] child=${childId} companion=${companionId} events=${events.length} chars=${charCount}`,
    );
    return { compacted: false, reason: "below_threshold", eventCount: events.length };
  }

  const summarize = opts.summarize ?? summarizeCompanionInteractionsWithHaiku;
  // Old records remain intact; prospective dialogue is not evidence for a new summary.
  const { reunionLineSeed: _seed, emotionalTone: _tone, ...existingMemory } = memoryBefore;
  const summary = await summarize({
    childId,
    companionId,
    events,
    existingMemory,
  });
  const patch = sanitizeMemoryPatch(summary);
  const latestEvent = events[events.length - 1];
  // A summary is its own row: it adds to her memory and never deletes or caps what was kept (AC5). The revision is
  // read at write time, after the summarizer, so a nickname or game result saved meanwhile is never touched.
  const revision = (memoryView(childId, companionId, opts).memory?.interactionSummaryRevision ?? 0) + 1;
  const written = writeCompanionMemoryRows(childId, [{ type: "companion.memory_summarized", at: new Date().toISOString(), payload: {
    summaryId: `${companionId}:compaction:${revision}`, companionId, source: "compaction", revision,
    coversThroughTurnId: latestEvent.id, coversThroughAt: latestEvent.createdAt, memory: chartPlain(patch) } }], "summary");
  if (!written || written.failed) {
    console.log(` 🎮 [companion-memory] [compact_skip] [not_saved] child=${childId} companion=${companionId} events=${events.length}`);
    return { compacted: false, reason: written ? "write_failed" : "no_chart_dir", eventCount: events.length };
  }
  // Her living profile: what she said about herself, extracted by its own step (the relationship summary left it out
  // 3 of 3 times in a replay of a real call), then kept only when her own words in this call carry it.
  if (events.some((event) => !event.activityContext && event.questionText.trim())) {
    await extractAndRecordChildFacts({ childId, companionId, events, source: "companion_call" }, opts.extractFacts);
  }
  console.log(
    ` 🎮 [companion-memory] [compact] [ok] child=${childId} companion=${companionId} events=${events.length} revision=${revision}`,
  );
  return {
    compacted: true,
    eventCount: events.length,
    memory: memoryView(childId, companionId, opts).memory!,
  };
}
