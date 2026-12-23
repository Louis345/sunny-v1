/**
 * Anthropic first-party API list prices in USD per million tokens, as of AI_PRICE_TABLE_VERSION (contract 70).
 * Every saved cost names this version, so a later price change never rewrites what a past session cost.
 * Cache writes are priced at the 5-minute TTL (1.25x input); a 1-hour write costs 2x and is under-counted here.
 * A model not in this table is priced as null, never guessed. Voice providers are not priced (plan-dependent).
 */
export const AI_PRICE_TABLE_VERSION = "2026-12-23";

type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };
const standard = (input: number, output: number, cacheRead = input * 0.1): Price => ({ input, output, cacheRead, cacheWrite: input * 1.25 });

const PRICES: Record<string, Price> = {
  "claude-fable-5-1": standard(10, 50, 0.25),
  "claude-fable-5": standard(10, 50, 1),
  "claude-opus-5-6": standard(4, 20, 0.2),
  "claude-opus-5-5": standard(4, 20, 0.2),
  "claude-opus-5": standard(5, 25),
  "claude-opus-4-8": standard(5, 25),
  "claude-opus-4-7": standard(5, 25),
  "claude-opus-4-6": standard(5, 25),
  "claude-opus-4-5": standard(5, 25),
  "claude-opus-4-1": standard(15, 75),
  "claude-opus-4": standard(15, 75),
  "claude-sonnet-5-5": standard(2, 10, 0.2),
  "claude-sonnet-5": standard(2, 10),
  "claude-sonnet-4-6": standard(3, 15),
  "claude-sonnet-4-5": standard(3, 15),
  "claude-sonnet-4": standard(3, 15),
  "claude-haiku-5-5": standard(0.1, 0.5),
  "claude-haiku-4-5": standard(1, 5),
};
/** Claude Haiku 5.5 bills a prompt over 100K tokens at its higher tier. */
const HAIKU_5_5_LONG = standard(0.5, 2.5);

export type TokenUsage = { input: number; output: number; cacheRead: number; cacheWrite: number };

/** The table's name for a model id: date suffixes (`-20250929`, `-2026-05-27`) and provider prefixes removed. */
export function priceModelId(model: string): string {
  return model.trim().toLowerCase().replace(/^(us\.|eu\.)?anthropic\./, "").replace(/(-\d{4}-\d{2}-\d{2}|-\d{8})$/, "").replace(/@\d{8}$/, "");
}

/** Cost of one call in USD, or null when the model is not in the table. */
export function claudeCostUsd(model: string, usage: TokenUsage): number | null {
  const id = priceModelId(model);
  let price = PRICES[id];
  if (!price) return null;
  if (id === "claude-haiku-5-5" && usage.input + usage.cacheRead + usage.cacheWrite > 100_000) price = HAIKU_5_5_LONG;
  const cost = (usage.input * price.input + usage.output * price.output + usage.cacheRead * price.cacheRead + usage.cacheWrite * price.cacheWrite) / 1_000_000;
  return Math.round(cost * 1e8) / 1e8;
}
