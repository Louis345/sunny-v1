import { describe, expect, it } from "vitest";
import {
  CALL_TIME_LOOT, CHEST_RARITY_ODDS, CHEST_TABLE, ITEM_SHARE, LEDGER_ITEMS, PRICE_LIST, REWARD_CATALOG, ledgerItemForWardrobe,
} from "../shared/itemLedger";
import * as catalog from "../shared/rewardCatalog";
import { createStarterCompanionCarePlan, purchaseWithCoins } from "./companionCareEngine";

/**
 * Wardrobe PR 1 (the item ledger): every price, tier, season and odds table lives in one file. These pins hold
 * today's values unchanged, so moving the tables changes nothing a child sees or earns.
 */
describe("item ledger holds today's values", () => {
  it("keeps the chest, odds, call-time and price tables exactly as they were", () => {
    expect(CHEST_TABLE).toEqual({
      common: { coins: 8, coinRange: [5, 11], bonusChance: 0.45 },
      rare: { coins: 16, coinRange: [12, 20], bonusChance: 0.67 },
      epic: { coins: 30, coinRange: [24, 36], bonusChance: 1 },
      legendary: { coins: 60, coinRange: [50, 70], bonusChance: 1 },
    });
    expect(CHEST_RARITY_ODDS).toEqual([
      { rarity: "common", below: 0.7 }, { rarity: "rare", below: 0.92 }, { rarity: "epic", below: 0.99 }, { rarity: "legendary", below: Infinity },
    ]);
    expect(CALL_TIME_LOOT).toEqual([
      { tier: "common", seconds: 10, below: 0.35 }, { tier: "common", seconds: 15, below: 0.65 },
      { tier: "common", seconds: 20, below: 0.92 }, { tier: "rare", seconds: 60, below: Infinity },
    ]);
    expect(PRICE_LIST).toEqual({ gamePlay: 25, callMinutes5: 30 });
    expect(ITEM_SHARE).toBe(0.75);
  });

  it("keeps every sold item's price and tier", () => {
    const priced = Object.fromEntries(REWARD_CATALOG.filter(item => item.price !== undefined).map(item => [item.id, [item.price, item.rarity]]));
    expect(priced).toEqual({
      "outfit:cat-ears": [40, "common"], "outfit:royal-crown": [50, "common"], "outfit:star-halo": [60, "rare"],
      "outfit:comet-hoodie": [110, "rare"], "outfit:constellation-blazer": [120, "epic"],
      "outfit:navy-ribbon-dress": [130, "epic"], "outfit:teal-ribbon-dress": [130, "epic"], "outfit:plum-ribbon-dress": [150, "epic"],
      "outfit:rose-ribbon-dress": [150, "legendary"], "outfit:sky-ribbon-dress": [130, "epic"],
      "outfit:sunflower-ribbon-dress": [140, "epic"], "outfit:sunset-ribbon-dress": [140, "epic"],
      "outfit:mint-ribbon-dress": [130, "common"], "outfit:lavender-ribbon-dress": [130, "common"],
      "outfit:ruby-ribbon-dress": [140, "rare"], "outfit:snow-ribbon-dress": [140, "rare"],
      "outfit:sakura-kimono": [1500, "legendary"], "outfit:wave-kimono": [1500, "legendary"],
      "outfit:sakura-pin": [500, "epic"], "outfit:fan-clip": [500, "epic"], "outfit:fox-mask": [500, "epic"],
      // The fashion show looks (owner, 2027-01-01): complete outfits at premium prices.
      "outfit:ice-queen": [600, "epic"], "outfit:midnight-bat": [600, "epic"], "outfit:cloud-wishes": [600, "epic"],
      "outfit:animal-island": [600, "epic"], "outfit:chess-rival": [600, "epic"], "outfit:strawberry-tower": [500, "epic"],
      "outfit:city-lights": [500, "epic"], "outfit:endless-scarf": [500, "epic"], "outfit:museum-of-treasure": [500, "epic"],
    });
  });

  it("keeps the kimono set as goal items", () => {
    for (const id of ["outfit:sakura-kimono", "outfit:wave-kimono", "outfit:sakura-pin", "outfit:fan-clip", "outfit:fox-mask"]) {
      expect(REWARD_CATALOG.find(item => item.id === id), id).toMatchObject({ goal: true });
    }
  });

  it("is the one place the tables live: the catalog's names are the ledger's own objects", () => {
    expect(catalog.REWARD_CATALOG).toBe(REWARD_CATALOG);
    expect(catalog.CHEST_TABLE).toBe(CHEST_TABLE);
    expect(catalog.PRICE_LIST).toBe(PRICE_LIST);
    expect(catalog.CALL_TIME_LOOT).toBe(CALL_TIME_LOOT);
    expect(catalog.CHEST_RARITY_ODDS).toBe(CHEST_RARITY_ODDS);
  });

  // 2026-12-27: every year-round dress sat in the epic or legendary tier, so an ordinary chest could never give one and
  // the chests ran dry unseen. The owner caught it by asking about a game; no test asked which chest can give a dress.
  it("puts the next dresses where an ordinary chest can give them", () => {
    const dresses = ["mint", "lavender", "ruby", "snow"].map(name => REWARD_CATALOG.find(item => item.id === `outfit:${name}-ribbon-dress`)?.rarity);
    expect(dresses).toEqual(["common", "common", "rare", "rare"]); // in the catalog: the family approved them the same day
  });

  it("charges exactly the ledger price (the price shown is the price charged)", () => {
    const nowIso = "2026-12-07T12:00:00.000Z";
    for (const item of REWARD_CATALOG.filter(row => row.kind === "outfit" && row.price !== undefined && !row.goal)) {
      const start = createStarterCompanionCarePlan({ childId: "ledger-test", companionId: "elli", nowIso, coinBalance: 5000 });
      if (item.wonFirst) start.economy.unlockedItemIds = [item.id]; // won from a chest, so it can be bought
      const bought = purchaseWithCoins(start, { receiptId: `r-${item.id}`, offer: { kind: "outfit", itemId: item.id }, nowIso });
      expect(bought, item.id).toMatchObject({ ok: true, price: ledgerItemForWardrobe(item.wardrobeItemId!)!.price });
    }
  });
});
