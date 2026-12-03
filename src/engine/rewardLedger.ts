/**
 * Contract 70: every reward receipt in a companion care plan (coins earned or spent, chests, Boss drops, purchases,
 * call and arcade time spent, calls earned and opened) is also one `reward.recorded` row in her chart, keyed by
 * companion and receipt, so a receipt is written once however often the plan is saved. Rewards are interaction facts,
 * never learning evidence. Nothing here throws into the caller.
 */
import fs from "node:fs";
import path from "node:path";
import type { CompanionCarePlan } from "../shared/companionCareTypes";
import { factId, type Payloads } from "../chart/spelling/schemas";
import { recordFact } from "../chart/spelling/record";
import { withLedgerChart } from "../chart/ledgerWrite";

export type RewardReceipt = Omit<Payloads["reward.recorded"], "companionId">;
const instant = (value: unknown): string | null => {
  const at = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};
/** JSON-only copy (no undefined, no functions), as the chart stores it. */
const plain = (value: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(value ?? {})) as Record<string, unknown>;
const spent = (kind: "call_seconds_spent" | "arcade_minute_spent", entry: unknown): RewardReceipt[] => {
  if (typeof entry !== "string" || !entry.trim()) return [];
  const [receiptId, seconds] = entry.split("@");
  return [{ receiptId: `${kind === "call_seconds_spent" ? "call" : "arcade"}:${entry}`, kind, at: null,
    receipt: { receiptId, ...(seconds !== undefined && Number.isFinite(Number(seconds)) ? { seconds: Number(seconds) } : {}) } }];
};

export function rewardReceipts(plan: Pick<CompanionCarePlan, "economy">): RewardReceipt[] {
  const economy = plan.economy ?? ({} as CompanionCarePlan["economy"]);
  return [
    ...(economy.bonusRewardReceipts ?? []).map(row => ({ receiptId: `bonus:${row.homeworkId}`, kind: "bonus_coins" as const, at: instant(row.awardedAt), receipt: plain(row) })),
    ...(economy.bossDrops ?? []).map(row => ({ receiptId: `boss:${row.homeworkId}:${row.bossNodeId}`, kind: "boss_drop" as const, at: instant(row.droppedAt), receipt: plain(row) })),
    ...(economy.nodeChests ?? []).map(row => ({ receiptId: `chest:${row.homeworkId}:${row.nodeId}`, kind: "chest_opened" as const, at: instant(row.droppedAt), receipt: plain(row) })),
    ...(economy.coinPurchases ?? []).map(row => ({ receiptId: `purchase:${row.receiptId}`, kind: "coin_purchase" as const, at: instant(row.purchasedAt), receipt: plain(row) })),
    ...(economy.purchaseReceipts ?? []).filter(id => typeof id === "string" && id.trim()).map(id => ({ receiptId: `store:${id}`, kind: "store_purchase" as const, at: null, receipt: { receiptId: id } })),
    ...(economy.callMinuteReceipts ?? []).flatMap(entry => spent("call_seconds_spent", entry)),
    ...(economy.arcadeMinuteReceipts ?? []).flatMap(entry => spent("arcade_minute_spent", entry)),
    ...(economy.videoCallTickets ?? []).flatMap(row => {
      const id = `${row.homeworkId}:${row.boardId ?? ""}:${row.earnedAt}`;
      const { openedAt, ...earned } = row;
      return [{ receiptId: `ticket:${id}`, kind: "video_call_earned" as const, at: instant(row.earnedAt), receipt: plain(earned) },
        ...(openedAt ? [{ receiptId: `ticket-opened:${id}`, kind: "video_call_opened" as const, at: instant(openedAt), receipt: plain(row) }] : [])];
    }),
  ].filter(row => row.receiptId.length <= 4096);
}

/** Writes this plan's receipts that her chart does not have yet. Returns how many were written. */
export function mirrorRewardReceipts(childId: string, companionId: string, plan: Pick<CompanionCarePlan, "economy">): number {
  try {
    const receipts = rewardReceipts(plan);
    if (!receipts.length) return 0;
    return withLedgerChart(childId, "reward.recorded", db => {
      const lookup = db.sql.prepare("SELECT 1 FROM events WHERE event_id=?");
      // Most saves add nothing new: look first, and take the write lock only when there is something to write.
      const missing = receipts.map(receipt => ({ companionId, ...receipt })).filter(payload => !lookup.get(factId("reward.recorded", payload)));
      if (!missing.length) return 0;
      db.sql.transaction(() => {
        for (const payload of missing) recordFact(db, "reward.recorded", payload, payload.at ? { occurred_at: payload.at } : {});
      }).immediate();
      const written = missing.length;
      if (written) console.log(` 🎮 [reward-ledger] [recorded] child=${childId} companion=${companionId} receipts=${written}`);
      return written;
    }) ?? 0;
  } catch (error) {
    console.error(` 🎮 [reward-ledger] [mirror] [failed] child=${childId} companion=${companionId} reason=${error instanceof Error ? error.message : String(error)}`);
    return 0;
  }
}

/** One-time backfill: every companion care file's receipts into her chart. Idempotent. */
export function backfillRewardReceipts(childId: string, companionCareDir: string): number {
  let written = 0;
  let files: string[] = [];
  try { files = fs.readdirSync(companionCareDir).filter(name => name.endsWith(".json")); } catch { return 0; }
  for (const name of files) {
    try {
      const plan = JSON.parse(fs.readFileSync(path.join(companionCareDir, name), "utf8")) as CompanionCarePlan;
      const companionId = typeof plan.companionId === "string" && plan.companionId.trim() ? plan.companionId.trim() : name.replace(/\.json$/, "");
      written += mirrorRewardReceipts(childId, companionId, plan);
    } catch (error) {
      console.error(` 🎮 [reward-ledger] [backfill] [unreadable] child=${childId} file=${name} reason=${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return written;
}
