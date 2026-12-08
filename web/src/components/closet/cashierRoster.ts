/** Characters who can stand behind the store counter (none of them is a child's companion); a different one each visit. */
export const CASHIER_IDS = ["hikari", "towa", "yukari", "tene", "melty"] as const;
export type CashierId = (typeof CASHIER_IDS)[number];
/** A move for the cashier; `n` changes every time so the same move can play twice in a row. */
export type CashierCue = { move: string; n: number };

/** The cashier for this visit: the next one in the roster after the last visit's, skipping her own companion. */
export function nextCashier(previous: CashierId | null, companionId: string): CashierId {
  const roster = CASHIER_IDS.filter((id) => id !== companionId);
  const at = previous ? roster.indexOf(previous as (typeof roster)[number]) : -1;
  return roster[(at + 1) % roster.length]!;
}
