import type { BlindCheckSkill } from "./blindCheck";

/**
 * One bonus cycle per child (bonus-node ticket): the prize meter has a fixed number of bars set when the cycle
 * starts; each finished bonus fills one bar whatever the score; the prize unlocks when the last bar fills.
 */
export type BonusFinish = { bonusId: string; finishedAt: string; score: { right: number; total: number } };

export type BonusCycle = {
  readonly childId: string;
  readonly taughtSkill: BlindCheckSkill;
  /** The untaught comparison skill of runs from before TUTOR-05; absent for every later run (the comparison is retired). */
  readonly controlSkill?: BlindCheckSkill;
  readonly plannedBonuses: number;
  readonly prizeId: string;
  readonly startedAt: string;
  readonly finished: readonly BonusFinish[];
};

export const MIN_BONUS_BARS = 1;
export const MAX_BONUS_BARS = 6;

export function startBonusCycle(input: Omit<BonusCycle, "finished">): BonusCycle {
  if (!Number.isInteger(input.plannedBonuses) || input.plannedBonuses < MIN_BONUS_BARS || input.plannedBonuses > MAX_BONUS_BARS) {
    throw new Error(`bonus_cycle_bad_bar_count planned=${input.plannedBonuses}`);
  }
  if (input.taughtSkill === input.controlSkill) throw new Error("bonus_cycle_taught_equals_control");
  return Object.freeze({ ...input, finished: Object.freeze([]) });
}

type Meter = Pick<BonusCycle, "plannedBonuses" | "finished">;

export function finishBonus<T extends Meter>(cycle: T, finish: BonusFinish): T {
  if (cycle.finished.some((row) => row.bonusId === finish.bonusId)) return cycle;
  if (cycle.finished.length >= cycle.plannedBonuses) return cycle;
  return Object.freeze({ ...cycle, finished: Object.freeze([...cycle.finished, finish]) });
}

export function meterView(cycle: Meter): { filled: number; total: number; unlocked: boolean } {
  const filled = Math.min(cycle.finished.length, cycle.plannedBonuses);
  return { filled, total: cycle.plannedBonuses, unlocked: filled >= cycle.plannedBonuses };
}
