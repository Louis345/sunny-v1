import type { SideId } from "./contract";

/**
 * Who wins the swim race (owner, 2026-12-23). Both swim at the same speed: no luck and no favourite. Each cheer from the
 * child gives that companion one burst, and the first to touch the wall gets the star. Too close to call, for example
 * when she cheered for both the same, has no winner here: the star is hers to give.
 */
export const POOL_LENGTH = 24.25;
const PACE = 1.62, BURST = 0.75, BURST_FADES = 0.9, STEP = 1 / 60;
/** A cheer counts once the last burst is nearly used up, so hammering the button is no better than cheering in time. */
const NEXT_CHEER_AT = 0.2;
/** Closer than this at the wall is too close to call (metres; one cheer is worth about 0.4). */
const TOO_CLOSE = 0.12;

export type Lane = { x: number; boost: number; cheers: number };
export type Race = { lanes: Record<SideId, Lane>; seconds: number; over: boolean; winner: SideId | null };
export const newRace = (): Race => ({ lanes: { L: { x: 0, boost: 0, cheers: 0 }, R: { x: 0, boost: 0, cheers: 0 } }, seconds: 0, over: false, winner: null });

/** She cheers for one of them. False when it changed nothing. */
export function cheer(race: Race, side: SideId): boolean {
  const lane = race.lanes[side];
  if (race.over || lane.boost > NEXT_CHEER_AT) return false;
  lane.boost = 1; lane.cheers += 1;
  return true;
}

/** Moves the race on, in small even steps, so a slow screen swims the same race. After the finish the last one still swims in. */
export function raceStep(race: Race, dt: number): void {
  for (let left = Math.min(dt, 1); left > 1e-6; left -= STEP) {
    const step = Math.min(STEP, left), { L, R } = race.lanes;
    if (!race.over) race.seconds += step;
    for (const lane of [L, R]) { lane.x += step * (PACE + BURST * lane.boost); lane.boost = Math.max(0, lane.boost - step * BURST_FADES); }
    if (!race.over && Math.max(L.x, R.x) >= POOL_LENGTH) { race.over = true; race.winner = Math.abs(L.x - R.x) < TOO_CLOSE ? null : L.x > R.x ? "L" : "R"; }
    for (const lane of [L, R]) lane.x = Math.min(POOL_LENGTH, lane.x);
  }
}

/** The referee: anyone who is not swimming, drawn by chance. Null when there is nobody left. */
export function refereeFor<T extends { id: string }>(everyone: readonly T[], swimming: readonly string[], random: () => number = Math.random): T | null {
  const free = everyone.filter((companion) => !swimming.includes(companion.id));
  return free[Math.min(free.length - 1, Math.floor(random() * free.length))] ?? null;
}

/** 0 to 1: how full the ring around her button is. A cheer counts when it is full. */
export const cheerReady = (lane: Lane): number => (lane.boost <= NEXT_CHEER_AT ? 1 : Math.max(0, (1 - lane.boost) / (1 - NEXT_CHEER_AT)));

/**
 * Before the race she tries each cheer once (owner, 2026-12-23: "don't make me think"): a hand points at a button until
 * she taps it or a few seconds have passed, then at the other one. That is the whole explanation; nothing is written.
 */
const WAITS = 5;
export type Practice = { tried: Record<SideId, boolean>; pointsAt: SideId | null; waited: number };
export const newPractice = (): Practice => ({ tried: { L: false, R: false }, pointsAt: "L", waited: 0 });
export function practiceTap(practice: Practice, side: SideId): void {
  if (practice.tried[side]) return;
  practice.tried[side] = true; practice.waited = 0; practice.pointsAt = !practice.tried.L ? "L" : !practice.tried.R ? "R" : null;
}
export function practiceStep(practice: Practice, dt: number): void {
  practice.waited += dt;
  if (practice.pointsAt && practice.waited >= WAITS) practiceTap(practice, practice.pointsAt);
}
