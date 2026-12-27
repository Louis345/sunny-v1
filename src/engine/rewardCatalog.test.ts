import { describe, expect, it } from "vitest";
import { CHEST_TABLE, ITEM_SHARE, PRICE_LIST, REWARD_CATALOG, eligibleDrops, dropChance, collectionView } from "../shared/rewardCatalog";
import { REWARD_GAMES } from "../shared/gameRegistry.generated";
/** Outside any seasonal window, so these odds are the everyday catalog. */
const NOW = "2026-11-20T12:00:00.000Z";

// Owner, 2026-11-07: one catalog of everything she can earn, shown greyed out until she finds it in a chest,
// so new content is one more entry, never new plumbing.
describe("reward catalog", () => {
  it("lists each collectible once, and every game is a registered reward game", () => {
    const ids = REWARD_CATALOG.map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of REWARD_CATALOG.filter(row => row.kind === "game")) expect(REWARD_GAMES[item.gameId!], item.id).toBeTruthy();
    expect(REWARD_CATALOG.some(item => item.kind === "outfit")).toBe(true);
  });

  // CHESS-01 (owner, 2026-12-12): chess is the bonus-round prize, a real reward game that no chest ever drops.
  it("lists chess as a registered prize game that no chest drops", () => {
    expect(REWARD_CATALOG.find(item => item.id === "game:chess")).toMatchObject({ kind: "game", gameId: "chess", prize: true });
    expect(REWARD_GAMES.chess?.url).toBe("/games/chess.html");
    for (const chest of ["common", "rare", "epic", "legendary"] as const) {
      expect(eligibleDrops(chest, [], NOW).map(item => item.id)).not.toContain("game:chess");
    }
  });

  it("drops only items she does not own, no rarer than the chest", () => {
    const fromRare = eligibleDrops("rare", [], NOW).map(item => item.rarity);
    expect(fromRare.length).toBeGreaterThan(0);
    expect(fromRare.every(rarity => rarity === "common" || rarity === "rare")).toBe(true);
    const owned = eligibleDrops("legendary", [], NOW).map(item => item.id);
    expect(eligibleDrops("legendary", owned, NOW)).toEqual([]);
  });

  it("shows the real chance a chest drops an item, and none for an item she owns or a chest too plain for it", () => {
    const legendaryItem = REWARD_CATALOG.find(item => item.rarity === "legendary")!;
    expect(dropChance(legendaryItem, "rare", [], NOW)).toBe(0);
    const commonItem = REWARD_CATALOG.find(item => item.rarity === "common")!;
    const pool = eligibleDrops("epic", [], NOW).length;
    expect(dropChance(commonItem, "epic", [], NOW)).toBeCloseTo(CHEST_TABLE.epic.bonusChance * ITEM_SHARE / pool);
    expect(dropChance(commonItem, "epic", [commonItem.id], NOW)).toBe(0);
  });

  it("builds the collection: everything, owned first in colour, the rest locked with where to find them", () => {
    const owned = [REWARD_CATALOG[0].id];
    const view = collectionView(owned);
    expect(view).toHaveLength(REWARD_CATALOG.length);
    expect(view.find(row => row.item.id === owned[0])).toMatchObject({ owned: true });
    const locked = view.find(row => !row.owned)!;
    expect(locked.bestChest).toBeTruthy();
    expect(locked.bestChance).toBeGreaterThan(0);
  });
});

// Owner, 2026-11-07 (option B, tuned on a replay of the girls' real history): a typical session earns a
// treat or two (a call top-up or a game) but never a dress; a dress is a goal she saves for over the week.
it("a typical session pays for a small treat but not a dress", () => {
  const typicalSession = 5 * CHEST_TABLE.common.coins + CHEST_TABLE.rare.coins;
  expect(typicalSession).toBeGreaterThanOrEqual(PRICE_LIST.callMinutes5);
  expect(typicalSession).toBeGreaterThanOrEqual(PRICE_LIST.gamePlay);
  const cheapestDress = Math.min(...REWARD_CATALOG.filter(item => item.name.includes("Dress") && item.price).map(item => item.price!));
  expect(cheapestDress).toBeGreaterThanOrEqual(2 * typicalSession);
  const outfitTotal = REWARD_CATALOG.reduce((sum, item) => sum + (item.price ?? 0), 0);
  expect(outfitTotal).toBeGreaterThanOrEqual(10 * typicalSession);
});

// Owner 2026-11-08 ("the World of Warcraft model ... to get them hooked"): coins every chest, and an item
// often enough that opening a chest is a real "what did I get" moment; junk often, great things rarely.
describe("loot drops often enough to hook her", () => {
  const itemChance = (chest: "common" | "rare" | "epic") => eligibleDrops(chest, [], NOW).reduce((sum, item) => sum + dropChance(item, chest, [], NOW), 0);
  it("drops an item from about a third of common chests, half of rare and three quarters of epic", () => {
    expect(itemChance("common")).toBeCloseTo(1 / 3, 1);
    expect(itemChance("rare")).toBeCloseTo(1 / 2, 1);
    expect(itemChance("epic")).toBeCloseTo(3 / 4, 1);
  });
  // Owner, 2026-12-27: ordinary chests had run dry for both children, so everyday dresses drop there; the grand ones do not.
  it("drops everyday dresses in ordinary chests and keeps the grand ones for epic and legendary", () => {
    const dresses = (chest: "common" | "rare") => eligibleDrops(chest, [], NOW).filter(item => item.name.includes("Dress"));
    expect(dresses("common").length).toBeGreaterThan(0);
    expect([...dresses("common"), ...dresses("rare")].filter(item => item.rarity === "epic" || item.rarity === "legendary")).toEqual([]);
  });
});
