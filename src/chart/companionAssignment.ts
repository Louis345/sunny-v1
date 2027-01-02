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
/** A face-off she judged behind the big door: who faced whom, who won, and when. */
export type FaceOffRecord = Payloads['companion.face_off'];
/** One round of it: who got its star, and her own question when she asked one. */
export type FaceOffRound = NonNullable<FaceOffRecord['rounds']>[number];
/** The stage of every battle held before stages were recorded. */
export const FIRST_STAGE = 'neon-night';
/** The owner opened one face-off for her early. */
export type FaceOffGrant = Payloads['companion.face_off_granted'];
type RowType = 'companion.assigned' | 'companion.face_off' | 'companion.face_off_granted';
const chartReady = () => Boolean(process.env.SUNNY_CHART_DIR?.trim());
/** Her chart is read on every turn; rows only append, so they are decoded again only when one was added. */
const readCache = new Map<string, { key: string; rows: unknown[] }>();
const MAX_CACHED_CHARTS = 40;

/** Her rows of one kind, oldest first; empty when she has no chart or none was recorded. Never throws. */
function readRows<T extends RowType>(childId: string, type: T): Array<Payloads[T]> {
  if (!chartReady()) return [];
  let db: ReturnType<typeof openChart> | undefined;
  try {
    const file = chartPath(childId, {});
    if (!fs.existsSync(file)) return [];
    db = openChart(childId, { readonly: true });
    const head = db.sql.prepare('SELECT MAX(sequence) AS newest, COUNT(*) AS rows FROM events WHERE type = ?').get(type) as { newest: number | null; rows: number };
    const key = `${fs.statSync(file).ino}:${head.newest ?? 0}:${head.rows}`, slot = `${file}#${type}`;
    const cached = readCache.get(slot);
    if (cached?.key === key) return [...cached.rows] as Array<Payloads[T]>;
    const rows = db.sql.prepare('SELECT * FROM events WHERE type = ? ORDER BY sequence').all(type).map(decodeRow).map((event) => event.payload as Payloads[T]);
    readCache.delete(slot);
    if (readCache.size >= MAX_CACHED_CHARTS) readCache.delete(readCache.keys().next().value!);
    readCache.set(slot, { key, rows });
    return [...rows];
  } catch (error) {
    console.warn(` 🎮 [companion] [${type}] [read-unavailable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return [];
  } finally {
    db?.close();
  }
}

/** Writes one row unless this exact row is already there. Never throws. */
function writeRow<T extends RowType>(childId: string, type: T, payload: Payloads[T], at: string): 'written' | 'duplicate' | 'blocked' | 'failed' {
  const blocked = companionChartWriteBlocked(childId);
  if (blocked) { console.log(` 🎮 [companion] [${type}] [blocked] child=${childId} reason=${blocked}`); return 'blocked'; }
  let db: ReturnType<typeof openChart> | undefined;
  try {
    db = openChart(childId);
    if (db.sql.prepare('SELECT 1 FROM events WHERE event_id=?').get(factId(type, payload as never))) return 'duplicate';
    recordFact(db, type, payload as never, { occurred_at: at });
    return 'written';
  } catch (error) {
    console.error(` 🎮 [companion] [${type}] [failed] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return 'failed';
  } finally {
    db?.close();
  }
}

/** Every assignment she has had, oldest first. */
export const readCompanionAssignments = (childId: string): CompanionAssignment[] => readRows(childId, 'companion.assigned');
/** Every face-off she has judged, oldest first. */
export const readFaceOffs = (childId: string): FaceOffRecord[] => readRows(childId, 'companion.face_off');

/** Every face-off the owner opened for her early, oldest first. */
export const readFaceOffGrants = (childId: string): FaceOffGrant[] => readRows(childId, 'companion.face_off_granted');
/** Records the owner's grant. One row per offer id. */
export function grantFaceOffRow(childId: string, row: FaceOffGrant): 'written' | 'duplicate' | 'blocked' | 'failed' {
  const outcome = writeRow(childId, 'companion.face_off_granted', row, row.at);
  if (outcome === 'written') console.log(` 🎮 [companion] [face-off] [granted] child=${childId} offer=${row.offerId} by=${row.by}`);
  return outcome;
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
  const payload: CompanionAssignment = { companionId: input.companionId.trim().toLowerCase(), ...(input.fromCompanionId && { fromCompanionId: input.fromCompanionId.trim().toLowerCase() }), via: input.via, at: input.at ?? new Date().toISOString() };
  const outcome = writeRow(childId, 'companion.assigned', payload, payload.at);
  if (outcome === 'written') console.log(` 🎮 [companion] [assignment] [written] child=${childId} from=${payload.fromCompanionId ?? 'none'} to=${payload.companionId} via=${payload.via}`);
  return outcome;
}

/** Records a face-off she judged. One row per offer: a repeated write for the same offer is "duplicate". */
export function recordFaceOffRow(childId: string, row: FaceOffRecord): 'written' | 'duplicate' | 'blocked' | 'failed' {
  const outcome = writeRow(childId, 'companion.face_off', row, row.at);
  if (outcome === 'written') console.log(` 🎮 [companion] [face-off] [recorded] child=${childId} offer=${row.offerId} current=${row.currentId} challenger=${row.challengerId} winner=${row.winnerId} stars=${row.starsCurrent}-${row.starsChallenger}`);
  return outcome;
}
