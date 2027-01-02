import type { CompanionCarePlan } from "../shared/companionCareTypes";
import { eligibleDrops, type RewardItem, type RewardRarity } from "../shared/rewardCatalog";

/**
 * Is there still something to win in her treasure chests? (owner, 2026-12-27: for weeks they gave only coins and call
 * time, because she already owned all her usual chests can drop, and nothing said so.) Plain code, no AI, nothing
 * written and no rate changed. It reads the drop rule the chests themselves use, so the two cannot disagree.
 */
/** Her usual chests are common or rare; an epic or legendary one is roughly 1 in 12 (CHEST_RARITY_ODDS). */
const USUAL_CHEST: RewardRarity = "rare";
/** Fewer than this many items left warns: about a busy week's drops, time to have new ones approved. */
export const LOW_STOCK = 5;
/** This many chests in a row without an item, while items are left, is under 1 in 500 by luck (pity included). */
export const DRY_RUN = 8;

export type RewardStock = { state: "ok" | "low" | "empty" | "stuck"; left: RewardItem[]; dry: number; /** For the parent; absent when all is well. */ text?: string };

export function rewardStock(plan: CompanionCarePlan, now = new Date()): RewardStock {
  const owned = [...(plan.inventory.rewards ?? []), ...(plan.economy.unlockedItemIds ?? [])], at = now.toISOString(), dry = plan.economy.chestsSinceBonus ?? 0;
  const left = eligibleDrops(USUAL_CHEST, owned, at), rarer = eligibleDrops("legendary", owned, at).length - left.length;
  // The latest chests that held no item although this kind of chest had one to give that day (seasons open and close).
  const unlucky = [...(plan.economy.nodeChests ?? [])].reverse().findIndex(chest => chest.bonus?.kind === "item" || !eligibleDrops(chest.rarity, owned, chest.droppedAt).length);
  const run = unlucky < 0 ? (plan.economy.nodeChests ?? []).length : unlucky;
  const state = !left.length ? "empty" : left.length < LOW_STOCK ? "low" : run >= DRY_RUN ? "stuck" : "ok";
  if (state === "ok") return { state, left, dry };
  const names = left.map(item => item.name).join(", "), items = `${left.length} item${left.length === 1 ? "" : "s"}`;
  const since = dry ? ` Her last ${dry} chest${dry === 1 ? "" : "s"} held no item.` : "";
  const rare = rarer ? ` ${rarer} more can come only from the rarest chests.` : "";
  return { state, left, dry, text: {
    empty: `Her treasure chests have run out: she owns everything her usual chests can give, so they hold only coins and call time.${since}${rare} Add new items.`,
    low: `Her treasure chests are running out: only ${items} left for her usual chests (${names}).${since}${rare} Add new items.`,
    stuck: `Her treasure chests may be broken: ${items} are left to win, but her last ${run} chests held none. If items were added only in the last few days, wait for her next few chests.`,
  }[state] };
}
