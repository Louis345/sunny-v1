import type { CompanionStoreItem } from "./companionCareTypes";
import { CHEST_TABLE, ITEM_SHARE, REWARD_CATALOG, SEASON_WINDOWS, type RewardItem, type RewardRarity } from "./itemLedger";

// The tables live in the item ledger (one source of truth); these names point at the ledger's own objects.
export { CALL_TIME_LOOT, CHEST_RARITY_ODDS, CHEST_TABLE, CHRISTMAS_2026, ITEM_SHARE, LEDGER_ITEMS, PRICE_LIST, REWARD_CATALOG, SEASON_WINDOWS, ledgerItemForWardrobe } from "./itemLedger";
export type { LedgerItem, RewardItem, RewardRarity } from "./itemLedger";

/** The family's calendar day (the kiosk is in New York), so the window opens at their midnight, not UTC's. */
function familyDay(nowIso: string): string {
  return new Date(nowIso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}
/** Whether a chest can drop this item now. Items with no season are always in. */
export function inSeason(item: RewardItem, nowIso: string): boolean {
  const season = item.season ? SEASON_WINDOWS[item.season] : undefined;
  if (!season) return item.season === undefined;
  const day = familyDay(nowIso);
  return day >= season.from && day <= season.until;
}
/** A season that has ended: what she never won leaves her collection; what she won stays. */
function seasonOver(item: RewardItem, nowIso: string): boolean {
  const season = item.season ? SEASON_WINDOWS[item.season] : undefined;
  return Boolean(season && familyDay(nowIso) > season.until);
}
/** Whether she must earn the right to buy this item first: a goal item from the surprise room, a complete outfit from a chest. */
export const needsUnlock = (item: RewardItem): boolean => item.goal === true || item.wonFirst === true;
/** Goal items in unlock order: each full-goal day's surprise room unlocks the next one she has not unlocked. */
export const GOAL_ITEM_IDS: readonly string[] = REWARD_CATALOG.filter(item => item.goal).map(item => item.id);
export type GoalItemState = "locked" | "unlocked" | "owned";
/** A goal item's state for her; null for an item that is not a goal item. */
export function goalItemState(itemId: string, her: { owned: readonly string[]; unlocked: readonly string[] }): GoalItemState | null {
  if (!GOAL_ITEM_IDS.includes(itemId)) return null;
  return her.owned.includes(itemId) ? "owned" : her.unlocked.includes(itemId) ? "unlocked" : "locked";
}

/** The earned call (owner, 2026-11-07): finishing a board opens the call; the call burns the call time she has
 * earned (CALL_TIME_LOOT) and more costs coins, so she wants to come back and earn again. No free minutes per
 * board (2026-11-10: they piled up into 10-minute calls), no cap, no daily limit: earn rates alone set the time. */
// 11/22: warn at 30 s left, not 60; with 25-60 s saved per call, 60 meant the call opened with a time warning.
export const CALL_RULES = { warnAtSecondsLeft: 30 } as const;
/** Reward games are timed (owner, 2026-11-08): one game play (PRICE_LIST.gamePlay) buys these minutes on the
 * same paid-minute meter as the call; at time up she inserts another coin or goes back to her map.
 * A reward stop's first play is earned by the stops before it (2026-11-10): earnedMinutesFirstPlay are free;
 * replaying a finished reward stop is paid on the same meter. */
export const ARCADE_RULES = { minutesPerPlay: 3, earnedMinutesFirstPlay: 3, warnAtSecondsLeft: 60 } as const;

const RANK: Record<RewardRarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3 };
const CHESTS: RewardRarity[] = ["common", "rare", "epic", "legendary"];

/** Items a chest of this rarity can drop now: ones she has not got (owned, or already won and waiting in the store), no rarer than the chest, in season. */
export function eligibleDrops(chest: RewardRarity, gotIds: readonly string[], nowIso: string): RewardItem[] {
  return REWARD_CATALOG.filter(item => !item.goal && !item.prize && !gotIds.includes(item.id) && RANK[item.rarity] <= RANK[chest] && inSeason(item, nowIso));
}

/** The chance one chest drops this item now, before any pity bonus. */
export function dropChance(item: RewardItem, chest: RewardRarity, ownedIds: readonly string[], nowIso: string): number {
  const pool = eligibleDrops(chest, ownedIds, nowIso);
  if (!pool.some(row => row.id === item.id)) return 0;
  return CHEST_TABLE[chest].bonusChance * ITEM_SHARE / pool.length;
}

export type CollectionEntry = { item: RewardItem; owned: boolean; bestChest?: RewardRarity; bestChance?: number };

/** Her collection: everything, owned first, then the rest by rarity with the chest most likely to drop each.
 * A seasonal item shows greyed before and during its season; after it, only what she won stays. */
export function collectionView(ownedIds: readonly string[], nowIso: string = new Date().toISOString()): CollectionEntry[] {
  return REWARD_CATALOG.filter(item => ownedIds.includes(item.id) || !seasonOver(item, nowIso)).map(item => {
    if (ownedIds.includes(item.id)) return { item, owned: true };
    const [bestChest, bestChance] = CHESTS.map(chest => [chest, dropChance(item, chest, ownedIds, nowIso)] as const)
      .reduce((best, row) => row[1] > best[1] ? row : best);
    return { item, owned: false, bestChest, bestChance };
  }).sort((a, b) => Number(b.owned) - Number(a.owned) || RANK[a.item.rarity] - RANK[b.item.rarity]);
}

/** Food in the store (Elli and her creatures eat the same food), by price. */
export const COMPANION_STORE_ITEMS: readonly CompanionStoreItem[] = [
  { id: "apple_bite", label: "Apple Bite", cost: 25, rarity: "common" },
  { id: "star_candy", label: "Star Candy", cost: 50, rarity: "uncommon" },
  { id: "mystery_snack", label: "Mystery Snack", cost: 100, rarity: "rare" },
];
