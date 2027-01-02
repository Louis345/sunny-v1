import { describe, expect, it } from "vitest";
import { getChildChart } from "../profiles/childChart";
import { rewardDropSystemEvent } from "../server/bossDropAward";
import { eligibleDrops, LEDGER_ITEMS, needsUnlock } from "../shared/rewardCatalog";
import { grantNodeChest, purchaseWithCoins } from "./companionCareEngine";

// Owner, 2027-01-01: a complete outfit takes two steps. She wins it from a chest, then she buys it. Until she has won it
// she can see it and try it on in the store, but not buy it.
const nowIso = "2027-02-10T18:00:00.000Z", LOOKS = LEDGER_ITEMS.filter((row) => row.wonFirst).map((row) => row.id);
const others = LEDGER_ITEMS.map((row) => row.id).filter((id) => !LOOKS.includes(id));
const start = () => { const plan = getChildChart("creator").companionCare.plan; return { ...plan, inventory: { ...plan.inventory, rewards: others }, economy: { ...plan.economy, coins: 2000, unlockedItemIds: [], nodeChests: [], coinPurchases: [] } }; };
const chest = (plan: ReturnType<typeof start>, nodeId: string) => grantNodeChest(plan, { homeworkId: "h", nodeId, kind: "epic", nowIso, roll: () => 0 });
const buy = (plan: ReturnType<typeof start>, itemId: string) => purchaseWithCoins(plan, { receiptId: `r-${itemId}`, offer: { kind: "outfit", itemId }, nowIso });

describe("an outfit that is won first, then bought", () => {
  it("is every complete outfit, and the chests she really gets can hold them", () => {
    expect(LOOKS.length).toBeGreaterThanOrEqual(9);
    // 124 chests in 30 days held not one legendary: as legendary items these could never have been won.
    expect(eligibleDrops("epic", others, nowIso).map((item) => item.id).sort()).toEqual([...LOOKS].sort());
  });

  it("is refused while she has not won it, however many coins she has", () => {
    for (const id of LOOKS) expect(buy(start(), id), id).toMatchObject({ ok: false, reason: "locked" });
  });

  it("a chest wins her the right to buy it, not the outfit itself", () => {
    const won = chest(start(), "n1"), id = (won.chest.bonus as { itemId: string }).itemId;
    expect(LOOKS).toContain(id);
    expect(won.plan.economy.unlockedItemIds).toEqual([id]);
    expect(won.plan.inventory.rewards).not.toContain(id);
    const bought = buy(won.plan as ReturnType<typeof start>, id);
    expect(bought).toMatchObject({ ok: true });
    if (bought.ok) expect(bought.plan.inventory.rewards).toContain(id);
  });

  it("is never won twice, and a chest opened again changes nothing", () => {
    let plan = start(); const won: string[] = [];
    for (let n = 0; n < LOOKS.length; n++) { const next = chest(plan, `n${n}`); won.push((next.chest.bonus as { itemId: string }).itemId); plan = next.plan as typeof plan; }
    expect(new Set(won).size).toBe(LOOKS.length);
    expect(chest(plan, "one-more").chest.bonus).toBeUndefined();
    expect(chest(plan, "n0")).toMatchObject({ granted: false });
  });

  it("an ordinary outfit from a chest is still hers at once", () => {
    const plan = start(), dress = "outfit:mint-ribbon-dress"; plan.inventory.rewards = [...others.filter((id) => id !== dress), ...LOOKS];
    const won = chest(plan, "n1");
    expect(won.plan.inventory.rewards).toContain(dress); expect(won.plan.economy.unlockedItemIds).toEqual([]);
  });

  it("her companion is told the truth: won, and still to be bought", () => {
    const told = rewardDropSystemEvent(chest(start(), "n1").chest)!;
    expect(told).toMatch(/store/); expect(told).toMatch(/coins to buy/); expect(told).not.toMatch(/now in her collection/);
  });

  it("the kimonos still come from the surprise room, never from a chest", () => {
    const kimono = LEDGER_ITEMS.find((row) => row.id === "outfit:sakura-kimono")!;
    expect(needsUnlock(kimono)).toBe(true); expect(eligibleDrops("legendary", [], nowIso)).not.toContain(kimono);
  });
});
