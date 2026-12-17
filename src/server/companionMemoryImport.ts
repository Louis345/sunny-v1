import crypto from "crypto";
import fs from "fs";
import path from "path";
import { canonicalJson } from "../chart/eventId";
import { chartPlain, writeCompanionMemoryRows, type CompanionMemoryRow } from "../chart/companionMemory";
import type { Payloads } from "../chart/spelling/schemas";
import { inLegacyHikariWindow, readsLegacyHikariData } from "../profiles/legacyHikariRead";
import type { CompanionCareMemory } from "../shared/companionCareTypes";
import { resolveChildContextDir } from "../utils/contextRoot";

/**
 * Part 5b (12/16): the one-time move of companion memory from the old files into her chart, safe to re-run. Every row
 * keeps a deterministic id (a turn keeps its ledger id), so a second run writes nothing. The old files are read, never
 * changed or deleted: after the move nothing writes or reads them for memory.
 */
const HOMEWORK_SOURCES = new Set(["activity_help", "conversation"]);
const MAX_TEXT = 1_500;

const clean = (value: unknown, max = MAX_TEXT) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "");
const label = (value: unknown, fallback: string) => clean(value, 120) || fallback;
const instant = (value: unknown): string | null => {
  const at = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};
const object = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length ? chartPlain(value as Record<string, unknown>) : undefined;

export type TurnSurface = Payloads["companion.turn"]["surface"];

/** Homework talk is heard by the kiosk room mic, which cannot tell who spoke; a call turn is her own. */
export function turnSurface(callSource: string, surface?: TurnSurface): TurnSurface {
  return surface ?? (HOMEWORK_SOURCES.has(callSource) ? "homework" : "call");
}

/** One turn row (live or from an old ledger line) as her chart stores it. */
export function turnPayload(row: {
  id: string; companionId: string; callSource?: unknown; relationshipState?: unknown; eventType?: unknown; questionText?: unknown; companionText?: unknown;
  commandCount?: unknown; visionUsed?: unknown; visual?: unknown; rewardContext?: unknown; activityContext?: unknown; sessionId?: unknown; surface?: TurnSurface;
}): Payloads["companion.turn"] {
  const callSource = label(row.callSource, "unknown");
  const surface = turnSurface(callSource, row.surface);
  const activityContext = object(row.activityContext);
  const visual = object(row.visual);
  const rewardContext = object(row.rewardContext);
  const sessionId = clean(row.sessionId, 200);
  return {
    turnId: row.id,
    companionId: row.companionId,
    surface,
    callSource,
    relationshipState: label(row.relationshipState, "unknown"),
    eventType: label(row.eventType, "companion_talk_completed"),
    // A machine-authored game prompt is never "what the child said".
    childWords: activityContext ? "" : clean(row.questionText),
    companionWords: clean(row.companionText),
    heardBy: surface === "homework" ? "room_mic" : "call",
    commandCount: Math.max(0, Math.floor(Number(row.commandCount) || 0)),
    visionUsed: Boolean(row.visionUsed),
    ...(sessionId && { sessionId }),
    ...(activityContext && { activityContext }),
    ...(visual && { visual }),
    ...(rewardContext && { rewardContext }),
  };
}

function readNdjson(file: string): Array<Record<string, unknown>> {
  try {
    return fs.readFileSync(file, "utf8").split("\n").flatMap((line) => {
      if (!line.trim()) return [];
      try { return [JSON.parse(line) as Record<string, unknown>]; } catch { return []; }
    });
  } catch (error) {
    console.error(` 🎮 [companion-memory] [import] [unreadable] file=${file} reason=${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

function readMemoryFile(file: string): { memory: CompanionCareMemory; updatedAt: string | null } | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { memory?: CompanionCareMemory; updatedAt?: string };
    return parsed?.memory && typeof parsed.memory === "object" ? { memory: parsed.memory, updatedAt: instant(parsed.updatedAt) } : null;
  } catch (error) {
    console.error(` 🎮 [companion-memory] [import] [unreadable] file=${file} reason=${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** Matilda's turns and plan were saved as "hikari" during the 11/10 merge window; they are hers. */
function owner(childId: string, companionId: string, at: string | null): string {
  return companionId === "hikari" && readsLegacyHikariData(childId, "matilda") && inLegacyHikariWindow(at) ? "matilda" : companionId;
}

function memoryRows(companionId: string, file: string, importedFrom: string, fileTime: string | null): CompanionMemoryRow[] {
  const read = readMemoryFile(file);
  if (!read) return [];
  const { childGivenNames, ...memory } = chartPlain(read.memory);
  const at = instant(memory.lastCompanionInteractionCompactedAt) ?? read.updatedAt ?? fileTime ?? instant(memory.firstMetAt) ?? new Date().toISOString();
  const hash = crypto.createHash("sha256").update(canonicalJson(memory)).digest("hex").slice(0, 16);
  const rows: CompanionMemoryRow[] = [{ type: "companion.memory_summarized", at, payload: {
    summaryId: `${companionId}:import:${importedFrom}:${hash}`, companionId, source: "import", revision: Math.max(0, Math.floor(Number(memory.interactionSummaryRevision) || 0)),
    coversThroughTurnId: clean(memory.lastCompanionInteractionId, 200) || null, coversThroughAt: instant(memory.lastCompanionInteractionCompactedAt), importedFrom, memory } }];
  for (const given of Array.isArray(childGivenNames) ? childGivenNames : []) {
    const name = clean(given?.name, 60);
    const givenAt = instant(given?.givenAt) ?? at;
    if (!name) continue;
    const childWords = clean(given?.childWords, 200);
    rows.push({ type: "companion.name_given", at: givenAt, payload: { companionId, name, kind: given?.kind === "role" ? "role" : "nickname", ...(childWords && { childWords }), givenAt } });
  }
  return rows;
}

const fileTime = (file: string) => { try { return new Date(fs.statSync(file).mtimeMs).toISOString(); } catch { return null; } };

/** Every old companion-memory file of one child as chart rows. */
export function legacyCompanionMemoryRows(childId: string, opts: { rootDir?: string } = {}): CompanionMemoryRow[] {
  const dir = resolveChildContextDir(childId, { rootDir: opts.rootDir });
  const rows: CompanionMemoryRow[] = [];
  const ledger = path.join(dir, "companion_interactions");
  if (fs.existsSync(ledger)) {
    for (const name of fs.readdirSync(ledger).filter((file) => file.endsWith(".ndjson")).sort()) {
      for (const row of readNdjson(path.join(ledger, name))) {
        const at = instant(row.createdAt);
        if (typeof row.id !== "string" || !row.id.trim() || !at) {
          console.log(` 🎮 [companion-memory] [import] [row_skipped] child=${childId} file=${name} reason=no_id_or_time`);
          continue;
        }
        // A row with no companion is kept under "unknown", never dropped.
        const companionId = typeof row.companionId === "string" && row.companionId.trim() ? row.companionId.trim().toLowerCase() : "unknown";
        rows.push({ type: "companion.turn", at, payload: turnPayload({ ...row, id: row.id, companionId: owner(childId, companionId, at) }) });
      }
    }
  }
  for (const sub of ["companion_care", "companion_relationships"]) {
    const folder = path.join(dir, sub);
    if (!fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder).filter((file) => file.endsWith(".json")).sort()) {
      const file = path.join(folder, name);
      const time = fileTime(file);
      const companionId = sub === "companion_care" ? owner(childId, name.replace(/\.json$/, ""), time) : name.replace(/\.json$/, "");
      rows.push(...memoryRows(companionId, file, `${sub}/${name}`, time));
    }
  }
  return rows;
}

/** The move itself. Idempotent; logs ` 🎮 [companion-memory] [import] [ok] child=… events=…`. Never throws. */
export function importCompanionMemory(childId: string, opts: { rootDir?: string } = {}): { found: number; written: number } {
  const { found, written } = runImport(childId, opts);
  return { found, written };
}

/** `done`: every old row is in her chart (or there were none). */
function runImport(childId: string, opts: { rootDir?: string }): { found: number; written: number; done: boolean } {
  try {
    const rows = legacyCompanionMemoryRows(childId, opts);
    if (!rows.length) return { found: 0, written: 0, done: true };
    const result = writeCompanionMemoryRows(childId, rows, "import");
    if (!result) return { found: rows.length, written: 0, done: false };
    const count = (type: string) => rows.filter((row) => row.type === type).length;
    console.log(` 🎮 [companion-memory] [import] [${result.failed ? "partial" : "ok"}] child=${childId} events=${result.written} found=${rows.length} already=${result.duplicates} failed=${result.failed} turns=${count("companion.turn")} summaries=${count("companion.memory_summarized")} names=${count("companion.name_given")}`);
    return { found: rows.length, written: result.written, done: result.failed === 0 };
  } catch (error) {
    console.error(` 🎮 [companion-memory] [import] [failed] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return { found: 0, written: 0, done: false };
  }
}

const imported = new Set<string>();
const failedTries = new Map<string, number>();
const MAX_IMPORT_TRIES = 3;
/**
 * First companion-memory read or write for a child in this process runs the move (session or call start). Review S4:
 * marked done only when every row is in her chart; a failure (a busy chart, a bad row) is retried on the next read,
 * at most MAX_IMPORT_TRIES times per process (Law 2).
 */
export function ensureCompanionMemoryImported(childId: string, opts: { rootDir?: string } = {}): void {
  if (!process.env.SUNNY_CHART_DIR?.trim()) return;
  try {
    const key = `${process.env.SUNNY_CHART_DIR}:${resolveChildContextDir(childId, { rootDir: opts.rootDir })}`;
    if (imported.has(key)) return;
    const tries = (failedTries.get(key) ?? 0) + 1;
    if (runImport(childId, opts).done) { imported.add(key); failedTries.delete(key); return; }
    failedTries.set(key, tries);
    if (tries >= MAX_IMPORT_TRIES) {
      imported.add(key);
      console.error(` 🎮 [companion-memory] [import] [gave_up] child=${childId} tries=${tries}`);
    } else console.log(` 🎮 [companion-memory] [import] [retry_next_read] child=${childId} tries=${tries}`);
  } catch (error) {
    console.error(` 🎮 [companion-memory] [import] [failed] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
  }
}
