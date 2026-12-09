import { getChildChart } from "../profiles/childChart";
import { mirrorCompanionCareToLearningProfile, saveCompanionCarePlan } from "../profiles/companionCarePlan";
import type { CompanionCarePlan } from "../shared/companionCareTypes";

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
