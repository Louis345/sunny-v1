/** Characters who can stand behind the store counter (none of them is a child's companion); a different one each visit. */
export const CASHIER_IDS = ["hikari", "towa", "yukari", "tene", "melty", "doozy"] as const;
export type CashierId = (typeof CASHIER_IDS)[number];
/** A move for the cashier; `n` changes every time so the same move can play twice in a row. */
export type CashierCue = { move: string; n: number };

/** The cashier for this visit: the next one in the roster after the last visit's, skipping her own companion. */
export function nextCashier(previous: CashierId | null, companionId: string): CashierId {
  const roster = CASHIER_IDS.filter((id) => id !== companionId);
  const at = previous ? roster.indexOf(previous as (typeof roster)[number]) : -1;
  return roster[(at + 1) % roster.length]!;
}

/** Space above the head joint, as a share of the hips-to-head height. Human-shaped characters share one value. */
const HEADROOM = 0.45;
const HEADROOM_FOR: Readonly<Record<string, number>> = { doozy: 0.92 };

/** The waist-up view behind the counter, in the model's own height: head top to just below the hips. */
export function cashierFrame(id: string, headY: number, hipsY: number): { top: number; bottom: number } {
  const torso = headY - hipsY;
  return { top: headY + torso * (HEADROOM_FOR[id] ?? HEADROOM), bottom: hipsY - torso * 0.12 };
}
