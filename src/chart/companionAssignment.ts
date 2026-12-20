import fs from 'node:fs';
import { companionChartWriteBlocked } from './companionMemory';
import { openChart } from './db';
import { decodeRow } from './exportEvents';
import { chartPath } from './guard';
import { recordFact } from './spelling/record';
import { factId, type Payloads } from './spelling/schemas';

/**
 * Who her companion is: one dated row per change in her own chart (companion swap plan). The newest row is the one
 * reference a swap changes; the rows before it are the history her companions are told as dated facts. A sibling's
 * rows are in the sibling's chart. Never learning evidence.
 */
export type CompanionAssignment = Payloads['companion.assigned'];
const TYPE = 'companion.assigned';
const chartReady = () => Boolean(process.env.SUNNY_CHART_DIR?.trim());
/** Her chart is read on every turn; rows only append, so they are decoded again only when one was added. */
const readCache = new Map<string, { key: string; rows: CompanionAssignment[] }>();
const MAX_CACHED_CHARTS = 20;

/** Every assignment she has had, oldest first; empty when she has no chart or none was recorded. Never throws. */
export function readCompanionAssignments(childId: string): CompanionAssignment[] {
  if (!chartReady()) return [];
  let db: ReturnType<typeof openChart> | undefined;
  try {
    const file = chartPath(childId, {});
    if (!fs.existsSync(file)) return [];
    db = openChart(childId, { readonly: true });
    const head = db.sql.prepare('SELECT MAX(sequence) AS newest, COUNT(*) AS rows FROM events WHERE type = ?').get(TYPE) as { newest: number | null; rows: number };
    const key = `${fs.statSync(file).ino}:${head.newest ?? 0}:${head.rows}`;
    const cached = readCache.get(file);
    if (cached?.key === key) return [...cached.rows];
    const rows = db.sql.prepare('SELECT * FROM events WHERE type = ? ORDER BY sequence').all(TYPE).map(decodeRow).map((event) => event.payload as CompanionAssignment);
    readCache.delete(file);
    if (readCache.size >= MAX_CACHED_CHARTS) readCache.delete(readCache.keys().next().value!);
    readCache.set(file, { key, rows });
    return [...rows];
  } catch (error) {
    console.warn(` 🎮 [companion] [assignment] [read-unavailable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return [];
  } finally {
    db?.close();
  }
}

/** The companion her chart assigns her now, or null when no assignment was ever recorded. */
export function assignedCompanionId(childId: string): string | null {
  return readCompanionAssignments(childId).at(-1)?.companionId ?? null;
}

/**
 * Records that her companion changed. "blocked": there is no chart to write to (no chart folder, a stateless or
 * certification run); "duplicate": this exact row is already there, so a repeated confirm changes nothing.
 */
export function assignCompanion(childId: string, input: { companionId: string; fromCompanionId?: string; via: CompanionAssignment['via']; at?: string }): 'written' | 'duplicate' | 'blocked' | 'failed' {
  const blocked = companionChartWriteBlocked(childId);
  if (blocked) { console.log(` 🎮 [companion] [assignment] [blocked] child=${childId} reason=${blocked}`); return 'blocked'; }
  const payload: CompanionAssignment = { companionId: input.companionId.trim().toLowerCase(), ...(input.fromCompanionId && { fromCompanionId: input.fromCompanionId.trim().toLowerCase() }), via: input.via, at: input.at ?? new Date().toISOString() };
  let db: ReturnType<typeof openChart> | undefined;
  try {
    db = openChart(childId);
    if (db.sql.prepare('SELECT 1 FROM events WHERE event_id=?').get(factId(TYPE, payload))) return 'duplicate';
    recordFact(db, TYPE, payload, { occurred_at: payload.at });
    console.log(` 🎮 [companion] [assignment] [written] child=${childId} from=${payload.fromCompanionId ?? 'none'} to=${payload.companionId} via=${payload.via}`);
    return 'written';
  } catch (error) {
    console.error(` 🎮 [companion] [assignment] [failed] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return 'failed';
  } finally {
    db?.close();
  }
}
