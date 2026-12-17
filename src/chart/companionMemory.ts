import fs from 'node:fs';
import type { CompanionCareMemory, CompanionChildGivenName, CompanionGameRecordEntry } from '../shared/companionCareTypes';
import { openChart } from './db';
import type { ChartEvent } from './eventTypes';
import { decodeRow } from './exportEvents';
import { chartPath } from './guard';
import { shouldPersistSessionData } from '../utils/runtimeMode';
import { recordFact } from './spelling/record';
import { factId, type Payloads } from './spelling/schemas';

/**
 * One memory for every companion (Part 5b, 12/16). Every turn with her on any surface, each summary a companion kept,
 * each name she gave a companion and each game result is a row in her chart. Every companion reads every turn; each
 * keeps her own relationship view (summary, names, game record) by companionId. One chart per child, so a sibling's
 * rows can never appear.
 */
export type CompanionTurn = Payloads['companion.turn'] & { eventId: string; at: string };
export type CompanionMemoryView = { turns: CompanionTurn[]; memory: CompanionCareMemory | undefined };

export const COMPANION_MEMORY_TYPES = ['companion.turn', 'companion.memory_summarized', 'companion.name_given', 'companion.game_result'] as const;
const MAX_NAMES_SHOWN = 5;

const chartReady = () => Boolean(process.env.SUNNY_CHART_DIR?.trim());

/**
 * Why a companion-memory chart write (turns, summaries, names, game results, notes and facts about her) must not happen,
 * or null when it may. Review S5: the same rule as other chart writers (originalResponses.ts, ledgerWrite.ts): no chart
 * folder, a stateless or preview run, a certification run; and the showroom, which has no child.
 */
export function companionChartWriteBlocked(childId: string): 'no_chart_dir' | 'stateless_run' | 'certification_run' | 'no_child' | null {
  if (!chartReady()) return 'no_chart_dir';
  if (!shouldPersistSessionData()) return 'stateless_run';
  if (process.env.SUNNY_CERTIFICATION_RUN_ID?.trim()) return 'certification_run';
  if (!childId.trim() || childId.trim().toLowerCase() === 'showroom') return 'no_child';
  return null;
}

const TYPE_LIST = `(${COMPANION_MEMORY_TYPES.map(() => '?').join(',')})`;
/** Review S2: a turn reads her companion rows from several places; rows only append, so they are decoded again only
 * when a companion row was added since (per chart file: its inode, newest companion sequence and count). */
const readCache = new Map<string, { key: string; events: ChartEvent[] }>();
const MAX_CACHED_CHARTS = 20;

/** Her companion rows, oldest first; empty when she has no chart yet. Never throws. */
export function readCompanionMemoryEvents(childId: string): ChartEvent[] {
  if (!chartReady()) return [];
  let db: ReturnType<typeof openChart> | undefined;
  try {
    const file = chartPath(childId, {});
    if (!fs.existsSync(file)) return [];
    db = openChart(childId, { readonly: true });
    const head = db.sql.prepare(`SELECT MAX(sequence) AS newest, COUNT(*) AS rows FROM events WHERE type IN ${TYPE_LIST}`).get(...COMPANION_MEMORY_TYPES) as { newest: number | null; rows: number };
    const key = `${fs.statSync(file).ino}:${head.newest ?? 0}:${head.rows}`; // ino: a recreated chart file is never mistaken for the old one
    const cached = readCache.get(file);
    if (cached?.key === key) return [...cached.events];
    const events = db.sql.prepare(`SELECT * FROM events WHERE type IN ${TYPE_LIST} ORDER BY sequence`).all(...COMPANION_MEMORY_TYPES).map(decodeRow);
    readCache.delete(file);
    if (readCache.size >= MAX_CACHED_CHARTS) readCache.delete(readCache.keys().next().value!);
    readCache.set(file, { key, events });
    return [...events];
  } catch (error) {
    console.warn(` 🎮 [companion-memory] [read] [unavailable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return [];
  } finally {
    db?.close();
  }
}

const sameText = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A summary adds to what she remembers; it never deletes or caps facts, moments or notes (AC5). Oldest first. */
export function keepAll(existing: string[] | undefined, added: unknown): string[] | undefined {
  const out = [...(existing ?? [])];
  const seen = new Set(out.map(sameText));
  for (const item of Array.isArray(added) ? added : []) {
    if (typeof item !== 'string' || !item.trim() || seen.has(sameText(item))) continue;
    seen.add(sameText(item));
    out.push(item);
  }
  return out.length ? out : undefined;
}

const LISTS = ['relationshipFacts', 'favoriteMoments', 'companionSelfNotes'] as const;
const SCALARS = ['lastSessionSummary', 'lastThingTheyWorkedOn', 'lastEmotionalMoment', 'reunionLineSeed', 'emotionalTone', 'rivalryNote'] as const;

/** One summary laid onto the memory so far: newer scalar fields win, lists only grow. */
export function foldSummary(memory: Partial<CompanionCareMemory>, summary: Record<string, unknown>, imported = false): Partial<CompanionCareMemory> {
  const next: Partial<CompanionCareMemory> = { ...memory };
  for (const key of SCALARS) if (typeof summary[key] === 'string' && summary[key]) next[key] = summary[key] as string;
  for (const key of LISTS) next[key] = keepAll(next[key], summary[key]);
  // Only an imported snapshot carries a game record; a summarizer may never write one.
  if (imported && summary.gameRecord && typeof summary.gameRecord === 'object') next.gameRecord = summary.gameRecord as CompanionCareMemory['gameRecord'];
  if (typeof summary.firstMetAt === 'string') next.firstMetAt = !next.firstMetAt || summary.firstMetAt < next.firstMetAt ? summary.firstMetAt : next.firstMetAt;
  if (typeof summary.lastCompanionInteractionCompactedAt === 'string') next.lastCompanionInteractionCompactedAt = summary.lastCompanionInteractionCompactedAt;
  if (typeof summary.lastCompanionInteractionId === 'string') next.lastCompanionInteractionId = summary.lastCompanionInteractionId;
  if (typeof summary.interactionSummaryRevision === 'number') next.interactionSummaryRevision = Math.max(next.interactionSummaryRevision ?? 0, summary.interactionSummaryRevision);
  return next;
}

/** Plain arithmetic: a model must never be the thing that counts a child's wins. */
export function applyGameResult(record: CompanionCareMemory['gameRecord'], input: { activityId: string; result: 'child_win' | 'companion_win' | 'draw'; at: string }): NonNullable<CompanionCareMemory['gameRecord']> {
  const next = { ...(record ?? {}) };
  const previous: CompanionGameRecordEntry = next[input.activityId] ?? { played: 0, childWins: 0, companionWins: 0, draws: 0, lastPlayedAt: '', currentStreak: 0 };
  // Positive streak = consecutive child wins, negative = companion wins.
  const currentStreak = input.result === 'child_win' ? Math.max(0, previous.currentStreak) + 1
    : input.result === 'companion_win' ? Math.min(0, previous.currentStreak) - 1 : 0;
  next[input.activityId] = { played: previous.played + 1, childWins: previous.childWins + (input.result === 'child_win' ? 1 : 0),
    companionWins: previous.companionWins + (input.result === 'companion_win' ? 1 : 0), draws: previous.draws + (input.result === 'draw' ? 1 : 0),
    lastPlayedAt: input.at, currentStreak };
  return next;
}

const byTime = (a: ChartEvent, b: ChartEvent) => a.occurred_at.localeCompare(b.occurred_at) || a.sequence - b.sequence;

/**
 * Turns from every companion (null = all) and one companion's own relationship memory, from her chart rows.
 * Memory is undefined until that companion has a row with her.
 */
export function projectCompanionMemory(events: readonly ChartEvent[], companionId: string | null): CompanionMemoryView {
  const sorted = [...events].sort(byTime);
  const turns = sorted.filter(event => event.type === 'companion.turn' && (companionId === null || event.payload.companionId === companionId))
    .map(event => ({ ...(event.payload as Payloads['companion.turn']), eventId: event.event_id, at: event.occurred_at }));
  if (companionId === null) return { turns, memory: undefined };
  const mine = sorted.filter(event => event.type !== 'companion.turn' && event.payload.companionId === companionId);
  if (!mine.length && !turns.length) return { turns, memory: undefined };
  let memory: Partial<CompanionCareMemory> = {};
  const names: CompanionChildGivenName[] = [];
  for (const event of mine) {
    if (event.type === 'companion.memory_summarized') {
      const row = event.payload as Payloads['companion.memory_summarized'];
      memory = foldSummary(memory, row.memory, row.source === 'import');
      if (row.source === 'compaction') {
        memory.interactionSummaryRevision = Math.max(memory.interactionSummaryRevision ?? 0, row.revision);
        if (row.coversThroughAt) memory.lastCompanionInteractionCompactedAt = row.coversThroughAt;
        if (row.coversThroughTurnId) memory.lastCompanionInteractionId = row.coversThroughTurnId;
      }
    } else if (event.type === 'companion.game_result') {
      const row = event.payload as Payloads['companion.game_result'];
      memory.gameRecord = applyGameResult(memory.gameRecord, row);
    } else if (event.type === 'companion.name_given') {
      const row = event.payload as Payloads['companion.name_given'];
      const kept = names.filter(name => name.name.toLowerCase() !== row.name.toLowerCase());
      names.splice(0, names.length, ...kept, { name: row.name, kind: row.kind, ...(row.childWords && { childWords: row.childWords }), givenAt: row.givenAt });
    }
  }
  const firstAt = [turns[0]?.at, mine[0]?.occurred_at, memory.firstMetAt].filter((at): at is string => Boolean(at)).sort()[0];
  return { turns, memory: { ...memory, firstMetAt: firstAt!, ...(names.length && { childGivenNames: names.slice(-MAX_NAMES_SHOWN) }) } };
}

export type CompanionMemoryRow = { [K in typeof COMPANION_MEMORY_TYPES[number]]: { type: K; payload: Payloads[K]; at: string } }[typeof COMPANION_MEMORY_TYPES[number]];
/** JSON-only copy (no undefined), as the chart stores it. */
export const chartPlain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Writes companion rows her chart does not have yet (one transaction; a row already there is skipped, so re-runs are
 * safe). Creates her chart when missing, as her living facts do. Each row that cannot be written skips only itself.
 * Never throws; returns how many were new, or null when there is no chart directory.
 */
export function writeCompanionMemoryRows(childId: string, rows: readonly CompanionMemoryRow[], what: string): { written: number; duplicates: number; failed: number } | null {
  const blocked = companionChartWriteBlocked(childId);
  if (blocked) {
    console.log(` 🎮 [companion-memory] [write] [skipped] child=${childId} what=${what} reason=${blocked} rows=${rows.length}`);
    return null;
  }
  let db: ReturnType<typeof openChart> | undefined;
  const counts = { written: 0, duplicates: 0, failed: 0 };
  try {
    db = openChart(childId);
    const open = db;
    const lookup = open.sql.prepare('SELECT 1 FROM events WHERE event_id=?');
    open.sql.transaction(() => {
      for (const row of rows) {
        try {
          if (lookup.get(factId(row.type, row.payload as never))) { counts.duplicates += 1; continue; }
          recordFact(open, row.type, row.payload as never, { occurred_at: row.at });
          counts.written += 1;
        } catch (error) {
          counts.failed += 1;
          console.error(` 🎮 [companion-memory] [write] [row_skipped] child=${childId} what=${what} type=${row.type} reason=${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }).immediate();
    return counts;
  } catch (error) {
    console.error(` 🎮 [companion-memory] [write] [failed] child=${childId} what=${what} reason=${error instanceof Error ? error.message : String(error)}`);
    return { ...counts, failed: rows.length - counts.written - counts.duplicates };
  } finally {
    db?.close();
  }
}
