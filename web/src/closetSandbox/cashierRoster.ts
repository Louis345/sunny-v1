/** SANDBOX ONLY. Characters who can stand behind the store counter (none of them is a child's companion). */
export const CASHIER_IDS = ["hikari", "towa", "yukari", "tene", "melty"] as const;
export type CashierId = (typeof CASHIER_IDS)[number];
/** A move for the cashier; `n` changes every time so the same move can play twice in a row. */
export type CashierCue = { move: string; n: number };
