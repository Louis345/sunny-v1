import fs from "fs";
import path from "path";
import type { LearningProfile } from "../context/schemas/learningProfile";
import {
  callSecondsOf,
  companionCareToTamagotchi,
  createStarterCompanionCarePlan,
} from "../engine/companionCareEngine";
import type { CompanionCarePlan, CompanionWearing } from "../shared/companionCareTypes";
import { normalizeCreatureState } from "../engine/creatureCareEngine";
import { resolveMatildaReadPath } from "./legacyHikariRead";
import { mirrorRewardReceipts } from "../engine/rewardLedger";
import { readJsonKeepingCorrupt, writeJsonAtomic } from "../utils/atomicJson";

export type CompanionCareChartInput = {
  childId: string;
  links: {
    companionCareDir: string;
    learningProfile: string;
  };
  companion: {
    presetId: string;
    /** The file her wallet has always been in. Set when a chart row assigns her a different companion, so it stays hers. */
    walletId?: string;
  };
  learningProfile: LearningProfile;
  economy: {
    coinBalance: number;
  };
};

export type LoadedCompanionCarePlan = {
  plan: CompanionCarePlan;
  filePath: string;
  created: boolean;
};

/**
 * Her coins, the things she owns and her saved looks are hers, whoever her companion is (companion swap). The care
 * file is named after the companion she had when it was created; it stays her one wallet when her companion changes.
 */
const walletIdOf = (chart: CompanionCareChartInput): string => chart.companion.walletId ?? chart.companion.presetId;

function carePlanPath(chart: CompanionCareChartInput): string {
  return path.join(
    chart.links.companionCareDir,
    `${walletIdOf(chart)}.json`,
  );
}

function readJson<T>(file: string): T | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

const writeJson = writeJsonAtomic;

function normalizeWearing(value: unknown): Record<string, CompanionWearing> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const text = (item: unknown) => (typeof item === "string" && item.trim() ? item.trim() : undefined);
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).flatMap(([companionId, entry]) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const raw = entry as Record<string, unknown>;
    const outfitItemId = text(raw.outfitItemId), accessoryItemId = text(raw.accessoryItemId), changedAt = text(raw.changedAt);
    return [[companionId, { ...(outfitItemId ? { outfitItemId } : {}), ...(accessoryItemId ? { accessoryItemId } : {}), ...(changedAt ? { changedAt } : {}) }]];
  }));
}

function normalizeLoadedPlan(
  plan: CompanionCarePlan,
  chart: CompanionCareChartInput,
): CompanionCarePlan {
  const coins = Math.max(0, Math.floor(Number(plan.economy?.coins ?? 0) || 0));
  // A memory block in an older file is not care data (Part 5b): it is moved to her chart and never read from here.
  const { memory: _legacyMemory, ...care } = plan as CompanionCarePlan & { memory?: unknown };
  return {
    ...care,
    version: 1,
    childId: chart.childId,
    companionId: walletIdOf(chart),
    economy: {
      coins,
      storeUnlocks: Array.isArray(plan.economy?.storeUnlocks)
        ? [...plan.economy.storeUnlocks]
        : [],
      purchaseReceipts: Array.isArray(plan.economy?.purchaseReceipts)
        ? [...plan.economy.purchaseReceipts]
        : [],
      videoCallTickets: Array.isArray(plan.economy?.videoCallTickets)
        ? plan.economy.videoCallTickets.map((ticket) => ({ ...ticket }))
        : [],
      bonusRewardReceipts: Array.isArray(plan.economy?.bonusRewardReceipts)
        ? plan.economy.bonusRewardReceipts.map((receipt) => ({ ...receipt }))
        : [],
      bossDrops: Array.isArray(plan.economy?.bossDrops)
        ? plan.economy.bossDrops.map((drop) => ({ ...drop }))
        : [],
      // Chest receipts keep "one chest per stop" true across restarts; minutes and pity are her balance.
      nodeChests: Array.isArray(plan.economy?.nodeChests)
        ? plan.economy.nodeChests.map((chest) => ({ ...chest, ...(chest.bonus ? { bonus: { ...chest.bonus } } : {}) }))
        : [],
      // Call time is saved in seconds (2026-11-10); legacy whole minutes are folded in here.
      callSeconds: callSecondsOf(plan.economy ?? {}),
      chestsSinceBonus: Math.max(0, Math.floor(Number(plan.economy?.chestsSinceBonus ?? 0) || 0)),
      // Arcade minutes and their receipts are her paid game time; dropping them would steal it.
      arcadeMinutes: Math.max(0, Math.floor(Number(plan.economy?.arcadeMinutes ?? 0) || 0)),
      arcadeMinuteReceipts: Array.isArray(plan.economy?.arcadeMinuteReceipts)
        ? plan.economy.arcadeMinuteReceipts.filter((id): id is string => typeof id === "string")
        : [],
      callMinuteReceipts: Array.isArray(plan.economy?.callMinuteReceipts)
        ? plan.economy.callMinuteReceipts.filter((id): id is string => typeof id === "string")
        : [],
      // Purchase receipts keep a double tap after a restart from paying twice.
      coinPurchases: Array.isArray(plan.economy?.coinPurchases)
        ? plan.economy.coinPurchases.map((row) => ({ ...row, offer: { ...row.offer } }))
        : [],
      // Unlocked goal items are earned by her work; dropping them would lock them again.
      unlockedItemIds: Array.isArray(plan.economy?.unlockedItemIds)
        ? plan.economy.unlockedItemIds.filter((id): id is string => typeof id === "string")
        : [],
    },
    // The pace her companion chose for its own talking; an out-of-range value is dropped, never the plan.
    ...(typeof plan.speechPace === "number" && plan.speechPace >= 0.7 && plan.speechPace <= 1.2 ? { speechPace: plan.speechPace } : {}),
    // Her creatures (den, seen, milestones, try lockouts); dropping them here would erase what she caught.
    ...(plan.creatures ? { creatures: normalizeCreatureState(plan.creatures) } : {}),
    inventory: {
      food: Array.isArray(plan.inventory?.food) ? plan.inventory.food : [],
      careItems: Array.isArray(plan.inventory?.careItems)
        ? plan.inventory.careItems
        : [],
      // Collection items found in chests; dropping them here would erase what she earned.
      rewards: Array.isArray(plan.inventory?.rewards)
        ? plan.inventory.rewards.filter((id): id is string => typeof id === "string")
        : [],
      // What each companion wears; a damaged entry is dropped, never the whole plan.
      ...(plan.inventory?.wearing ? { wearing: normalizeWearing(plan.inventory.wearing) } : {}),
    },
  };
}

export function loadCompanionCarePlanForChart(
  chart: CompanionCareChartInput,
  opts: { nowIso?: string; persistOnCreate?: boolean } = {},
): LoadedCompanionCarePlan {
  const filePath = carePlanPath(chart);
  // Matilda's plan saved as hikari.json during the 11/10 merge is read as hers; saves go to matilda.json.
  const existing = readJsonKeepingCorrupt<CompanionCarePlan>(
    resolveMatildaReadPath(chart.childId, walletIdOf(chart), filePath),
    "companion-care",
  );
  if (existing) {
    return {
      plan: normalizeLoadedPlan(existing, chart),
      filePath,
      created: false,
    };
  }
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const plan = createStarterCompanionCarePlan({
    childId: chart.childId,
    companionId: walletIdOf(chart),
    nowIso,
    seed: chart.learningProfile.tamagotchi,
    coinBalance: chart.economy.coinBalance,
  });
  if (opts.persistOnCreate !== false) {
    writeJson(filePath, plan);
  }
  return { plan, filePath, created: true };
}

export function saveCompanionCarePlan(
  chart: CompanionCareChartInput,
  plan: CompanionCarePlan,
): void {
  const filePath = carePlanPath(chart);
  // A care save changes coins, vitals, inventory and pets only. Companion memory lives in her chart (Part 5b); a memory
  // block an older file still holds is kept exactly as it is (moved to the chart once, never written again).
  const latest = readJsonKeepingCorrupt<{ memory?: unknown }>(
    resolveMatildaReadPath(chart.childId, walletIdOf(chart), filePath),
    "companion-care",
  );
  const { memory: _noMemory, ...care } = plan as CompanionCarePlan & { memory?: unknown };
  writeJson(filePath, {
    ...care,
    ...(latest?.memory !== undefined && { memory: latest.memory }),
    childId: chart.childId,
    companionId: walletIdOf(chart),
    updatedAt: new Date().toISOString(),
  });
  // Contract 70: new reward receipts also go into her chart (never throws; a failure is logged).
  mirrorRewardReceipts(chart.childId, walletIdOf(chart), plan);
}

export function mirrorCompanionCareToLearningProfile(
  chart: CompanionCareChartInput,
  plan: CompanionCarePlan,
): LearningProfile {
  const existing = readJson<LearningProfile>(chart.links.learningProfile);
  if (!existing) {
    throw new Error(`Learning profile not found for child: ${chart.childId}`);
  }
  const next: LearningProfile = {
    ...existing,
    tamagotchi: companionCareToTamagotchi(plan),
    companionCurrency: Math.max(0, Math.floor(Number(plan.economy.coins) || 0)),
    lastUpdated: new Date().toISOString(),
  };
  writeJson(chart.links.learningProfile, next);
  return next;
}
