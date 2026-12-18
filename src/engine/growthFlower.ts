import type { LearningObservation } from "./learningCycleRepository";

/**
 * The growth flower on the report card (owner 2026-12-08, docs/tickets/growth-flower-ticket.md). Read-only facts from
 * her learning record, the same for every subject: it only sees skills and her answers (Law 14: never writes evidence).
 * - height (progress): skills she has got right on her own at least once, over every skill she has been asked.
 * - bloom: every skill is hers and she still had each one on a later day.
 * - thirst: a skill she earned has gone unpractised (1), or long unpractised / forgotten on a later check (2).
 *   Thirst droops the flower; it never lowers its height, and nothing ever kills it.
 */
export type GrowthFlowerFacts = { progress: number; bloom: boolean; thirst: 0 | 1 | 2; beforeByBoard: Record<string, number> };

export const REVIEW_GAP_DAYS = 2;
export const WILT_GAP_DAYS = 5;
const DAY_MS = 86_400_000;

const skillOf = (row: LearningObservation) =>
  (row.constructLinks?.find(link => link.role === "primary") ?? row.constructLinks?.[0])?.constructId ?? row.itemId;
const dayOf = (row: LearningObservation) => row.observedAt.slice(0, 10);
/** Older or partial rows (no result or time) are skipped, never thrown on: the board must always load. */
const answered = (row: LearningObservation) => typeof row.result?.correct === "boolean" && typeof row.observedAt === "string";
const unassisted = (row: LearningObservation) => row.assistance?.status === "unassisted";
const own = (row: LearningObservation) => row.result?.correct === true && unassisted(row);

function progressOf(rows: readonly LearningObservation[]): number {
  const skills = new Set(rows.filter(answered).map(skillOf));
  if (!skills.size) return 0;
  return new Set(rows.filter(own).map(skillOf)).size / skills.size;
}

export function growthFlowerFacts(
  cycle: { observations?: readonly LearningObservation[]; boards?: ReadonlyArray<{ boardId: string; nodeIds: readonly string[] }> },
  now: Date,
): GrowthFlowerFacts | null {
  const rows = (cycle.observations ?? []).filter(answered).slice().sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const skills = [...new Set(rows.map(skillOf))];
  if (!skills.length) return null;

  const earned = skills.flatMap(skill => {
    const mine = rows.filter(row => skillOf(row) === skill);
    const first = mine.find(own);
    if (!first) return [];
    const last = mine.filter(unassisted).at(-1)!;
    const kept = mine.some(row => own(row) && dayOf(row) > dayOf(first));
    const forgot = last.result.correct === false && dayOf(last) > dayOf(first);
    const idleDays = Math.floor((now.getTime() - Date.parse(last.observedAt)) / DAY_MS);
    return [{ kept, forgot, idleDays }];
  });

  const due = earned.filter(skill => skill.forgot || skill.idleDays >= REVIEW_GAP_DAYS);
  const forgotten = earned.filter(skill => skill.forgot).length;
  const wilted = due.some(skill => skill.idleDays >= WILT_GAP_DAYS) || (forgotten > 0 && forgotten * 2 >= earned.length);
  const thirst: 0 | 1 | 2 = wilted ? 2 : due.length ? 1 : 0;

  const beforeByBoard = Object.fromEntries((cycle.boards ?? []).flatMap(board => {
    const mine = rows.filter(row => board.nodeIds.some(nodeId => row.sourceId.endsWith(`:${nodeId}`)));
    if (!mine.length) return [];
    return [[board.boardId, progressOf(rows.filter(row => row.observedAt < mine[0]!.observedAt))]];
  }));

  return {
    progress: earned.length / skills.length,
    bloom: earned.length === skills.length && earned.every(skill => skill.kept && !skill.forgot),
    thirst,
    beforeByBoard,
  };
}
