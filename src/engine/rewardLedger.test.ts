import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { saveCompanionCarePlan } from "../profiles/companionCarePlan";
import { backfillRewardReceipts, mirrorRewardReceipts, rewardReceipts } from "./rewardLedger";

// Contract 70: every reward receipt (coins earned or spent, chests, purchases, call time) is also a row in her chart.
let root: string;
const CHILD = "lab-child";
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "reward-ledger-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
  openChart(CHILD).close();
});
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });
const rows = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db).filter(e => e.type === "reward.recorded"); } finally { db.close(); } };

const plan = (extra: Record<string, unknown> = {}) => ({ childId: CHILD, companionId: "elli", updatedAt: "2026-12-03T15:00:00.000Z", economy: {
  coins: 40, storeUnlocks: [], purchaseReceipts: ["store-1"],
  bonusRewardReceipts: [{ homeworkId: "hw-1", amount: 10, awardedAt: "2026-12-01T15:00:00.000Z" }],
  bossDrops: [{ homeworkId: "hw-1", bossNodeId: "boss", tier: "rare", coins: 30, droppedAt: "2026-12-01T16:00:00.000Z" }],
  nodeChests: [{ homeworkId: "hw-1", nodeId: "n1", kind: "common", rarity: "common", coins: 5, bonusChance: 0.1, callSeconds: 20, droppedAt: "2026-12-01T15:30:00.000Z" }],
  coinPurchases: [{ receiptId: "buy-1", offer: { kind: "outfit", itemId: "kimono" }, price: 1500, purchasedAt: "2026-12-02T15:00:00.000Z" }],
  callMinuteReceipts: ["tick-1@60"], arcadeMinuteReceipts: ["arcade-1"],
  videoCallTickets: [{ homeworkId: "hw-1", boardId: "b1", earnedAt: "2026-12-01T17:00:00.000Z", openedAt: "2026-12-01T18:00:00.000Z" }],
  ...extra } });

it("reads every kind of receipt from a companion care plan", () => {
  const kinds = rewardReceipts(plan() as never).map(row => row.kind).sort();
  expect(kinds).toEqual(["arcade_minute_spent", "bonus_coins", "boss_drop", "call_seconds_spent", "chest_opened", "coin_purchase", "store_purchase", "video_call_earned", "video_call_opened"]);
  expect(rewardReceipts(plan() as never).find(row => row.kind === "call_seconds_spent")?.receipt).toEqual({ receiptId: "tick-1", seconds: 60 });
});

it("mirrors receipts into her chart once, however often the plan is saved", () => {
  expect(mirrorRewardReceipts(CHILD, "elli", plan() as never)).toBe(9);
  expect(mirrorRewardReceipts(CHILD, "elli", plan() as never)).toBe(0);
  const purchase = rows().find(row => row.payload.kind === "coin_purchase");
  expect(purchase?.payload).toEqual({ companionId: "elli", receiptId: "purchase:buy-1", kind: "coin_purchase", at: "2026-12-02T15:00:00.000Z",
    receipt: { receiptId: "buy-1", offer: { kind: "outfit", itemId: "kimono" }, price: 1500, purchasedAt: "2026-12-02T15:00:00.000Z" } });
  expect(rows()).toHaveLength(9);
});

it("saving a companion care plan writes its new receipts to the chart", () => {
  const dir = path.join(root, "context", CHILD, "companion_care");
  saveCompanionCarePlan({ childId: CHILD, links: { companionCareDir: dir, learningProfile: "" }, companion: { presetId: "elli" } } as never, plan() as never);
  expect(rows()).toHaveLength(9);
});

it("the one-time backfill mirrors every companion's saved receipts and is safe to run twice", () => {
  const dir = path.join(root, "context", CHILD, "companion_care");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "elli.json"), JSON.stringify(plan()));
  fs.writeFileSync(path.join(dir, "hikari.json"), JSON.stringify({ ...plan(), companionId: "hikari" }));
  fs.writeFileSync(path.join(dir, "broken.json"), "{");
  expect(backfillRewardReceipts(CHILD, dir)).toBe(18);
  expect(backfillRewardReceipts(CHILD, dir)).toBe(0);
});
