import { getChildChart } from "../profiles/childChart";
import { mirrorCompanionCareToLearningProfile, saveCompanionCarePlan } from "../profiles/companionCarePlan";
import type { CompanionCarePlan } from "../shared/companionCareTypes";
import { REWARD_GAMES } from "../shared/gameRegistry.generated";
import { REWARD_CATALOG } from "../shared/rewardCatalog";

/**
 * The prize's game is installed when the reward catalog lists it and the game registry has that game (BONUS-02 review:
 * chess is not installed yet, so its meter fills but the unlock waits).
 */
export function prizeGameInstalled(prizeId: string): boolean {
  const item = REWARD_CATALOG.find((row) => row.id === prizeId) as { gameId?: string } | undefined;
  return Boolean(item?.gameId && item.gameId in REWARD_GAMES);
}

/** Adds the prize to what she owns, once. Pure, so the "only once" rule has a test. */
export function withPrize(plan: CompanionCarePlan, prizeId: string): { plan: CompanionCarePlan; granted: boolean } {
  const owned = plan.inventory.rewards ?? [];
  if (owned.includes(prizeId)) return { plan, granted: false };
  return { plan: { ...plan, inventory: { ...plan.inventory, rewards: [...owned, prizeId] } }, granted: true };
}

/** The bonus prize is hers when the last bar fills (bonus-node ticket); saved the same way a chest item is. */
export function grantBonusPrize(childId: string, prizeId: string): void {
  const chart = getChildChart(childId);
  const { plan, granted } = withPrize(chart.companionCare.plan, prizeId);
  if (granted) {
    saveCompanionCarePlan(chart, plan);
    mirrorCompanionCareToLearningProfile(chart, plan);
  }
  console.log(` 🎮 [bonus] [prize] [${granted ? "granted" : "already-owned"}] child=${childId} prize=${prizeId}`);
}
