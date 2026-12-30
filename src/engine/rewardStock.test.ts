import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createStarterCompanionCarePlan, grantNodeChest } from "./companionCareEngine";
import { DRY_RUN, LOW_STOCK, rewardStock } from "./rewardStock";
import { watchRewardStock } from "./sunnyHealth";
import { watchChildren } from "./loopWatch";
import { eligibleDrops } from "../shared/rewardCatalog";

// 2026-12-27, human-caught: a child asked why a game never came. Her chests had held only coins and call time for
// weeks, because she already owned everything her usual chests can give. The human caught it because she asked. The
// logs printed `bonus=none` for each chest, which is also what an unlucky chest prints, and nothing counted what was
// left. The lab tested that a chest drops an item from a full catalog, never what happens when the catalog runs out.
// Invariant: the parent is warned while items are still left, again when none are, and it never goes quiet.
const now = new Date("2026-10-07T16:00:00.000Z"); // a Wednesday, outside every season
const everyday = eligibleDrops("rare", [], now.toISOString()).map(item => item.id);
const child = "stock-child";
const planWith = (left: number, chestsSinceBonus = 0) => {
  const plan = createStarterCompanionCarePlan({ childId: child, companionId: "elli" });
  return { ...plan, inventory: { ...plan.inventory, rewards: everyday.slice(left) }, economy: { ...plan.economy, chestsSinceBonus } };
};
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete process.env.SUNNY_PARENT_ALERT_URL; });
const tempRoot = () => { const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-stock-")); roots.push(root); return root; };
const alerts = (rootDir: string) => fs.readdirSync(rootDir, { recursive: true }).map(String).filter(name => name.endsWith("parent-alerts.ndjson"))
  .flatMap(name => fs.readFileSync(path.join(rootDir, name), "utf8").trim().split("\n").map(line => JSON.parse(line) as { kind: string; text: string }));

it("warns before her usual chests run out, and says so when they have", () => {
  const many = createStarterCompanionCarePlan({ childId: child, companionId: "elli" });
  expect(everyday.length).toBeGreaterThanOrEqual(LOW_STOCK);
  expect(rewardStock(many, now)).toMatchObject({ state: "ok" });
  expect(rewardStock(many, now).text).toBeUndefined();
  expect(rewardStock(planWith(LOW_STOCK - 1), now)).toMatchObject({ state: "low" });
  expect(rewardStock(planWith(1), now).text).toMatch(/only 1 item left/i);
  expect(rewardStock(planWith(0, 14), now)).toMatchObject({ state: "empty", left: [], dry: 14 });
  expect(rewardStock(planWith(0, 14), now).text).toMatch(/14 chests/);
});

it("does not count what her usual chests cannot give: rarest-chest items, prizes, goals, a season that is over", () => {
  // Everything everyday is hers; the legendary, prize, goal and seasonal rows are still unowned.
  expect(rewardStock(planWith(0), now).state).toBe("empty");
  expect(rewardStock(planWith(0), new Date("2026-12-01T17:00:00.000Z")).state).toBe("ok"); // the Christmas window
  expect(rewardStock(planWith(0), new Date("2027-01-08T17:00:00.000Z")).state).toBe("empty"); // the day it matters
});

it("warns when items are left but a long run of chests gave none", () => {
  const full = createStarterCompanionCarePlan({ childId: child, companionId: "elli" });
  const chests = (n: number, droppedAt: string) => Array.from({ length: n }, (_, i) => ({ homeworkId: "h", nodeId: `${droppedAt}-${i}`, kind: "common" as const, rarity: "common" as const, coins: 5, bonusChance: 1, droppedAt }));
  const after = (nodeChests: ReturnType<typeof chests>, rewards: string[] = [], day = now) =>
    rewardStock({ ...full, inventory: { ...full.inventory, rewards }, economy: { ...full.economy, nodeChests, chestsSinceBonus: nodeChests.length } }, day);
  expect(after(chests(DRY_RUN - 1, now.toISOString())).state).toBe("ok");
  expect(after(chests(DRY_RUN, now.toISOString()))).toMatchObject({ state: "stuck" });
  // Chests opened when there was nothing to win say nothing about a new season's items on its first day.
  const before = chests(40, "2026-11-20T17:00:00.000Z"), opening = new Date("2026-11-27T20:00:00.000Z");
  expect(after(before, everyday, opening).state).toBe("ok");
  expect(after([...before, ...chests(DRY_RUN, opening.toISOString())], everyday, opening)).toMatchObject({ state: "stuck" });
  // By luck alone, with the engine's own odds, a run this long is under 1 in 500 for the plainest chest.
  let runs = 0;
  let seed = 7; const roll = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 800; i++) {
    let plan = full;
    for (let n = 0; n < DRY_RUN; n++) plan = grantNodeChest(plan, { homeworkId: "h", nodeId: `${i}-${n}`, kind: "common", nowIso: now.toISOString(), roll }).plan;
    if ((plan.economy.nodeChests ?? []).every(chest => !chest.bonus)) runs++;
  }
  expect(runs / 800).toBeLessThan(1 / 500);
});

it("tells the parent through the one alert path: once a week for the same stock, and again when it drops", async () => {
  const rootDir = tempRoot(), sent: string[] = [];
  process.env.SUNNY_PARENT_ALERT_URL = "https://alerts.example/topic";
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => { sent.push(init.body); return { ok: true } as Response; }));
  const log = vi.spyOn(console, "log");
  const watch = (left: number, day = now) => watchRewardStock(planWith(left), { rootDir, now: day });
  await watch(everyday.length);
  expect(alerts(rootDir)).toEqual([]);
  expect(log.mock.calls.flat().join("\n")).toContain(` 🎮 [reward-stock] [checked] [ok] child=${child} left=${everyday.length} dry=0`);
  await watch(2); await watch(2);
  expect(alerts(rootDir)).toHaveLength(1);
  await watch(1); await watch(0);
  expect(alerts(rootDir).map(row => row.kind)).toEqual(["reward_stock_low", "reward_stock_low", "reward_stock_empty"]);
  await watch(0);
  expect(alerts(rootDir)).toHaveLength(3);
  await watch(0, new Date(now.getTime() + 7 * 86_400_000)); // still empty a week later: never silent again
  expect(alerts(rootDir)).toHaveLength(4);
  expect(sent).toHaveLength(4);
});

it("never breaks what called it when her record is damaged", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(watchRewardStock({ childId: child } as never, { rootDir: tempRoot(), now })).resolves.toBeUndefined();
  expect(error.mock.calls.flat().join("\n")).toContain(" 🎮 [reward-stock] [failed]");
});

it("shows in the parent's daily check as a stuck line, and not at all when there is nothing to say", () => {
  const lines = (left: number) => watchChildren([child], () => ({ events: [], cycles: [], unreadable: [], rewards: rewardStock(planWith(left), now).text }));
  expect(lines(everyday.length)[0]).toMatch(/^WATCH stock-child OK/);
  expect(lines(0)[0]).toMatch(/^WATCH stock-child STUCK/);
  expect(lines(0)[1]).toMatch(/^WATCH stock-child - \[rewards\] Her treasure chests/);
});
