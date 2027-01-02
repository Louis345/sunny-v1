import { describe, expect, it } from "vitest";
import prepared from "../lib/wardrobePrepared.generated.json";
import { LEDGER_ITEMS } from "../../../src/shared/itemLedger";
import { buyState, closetItems, closetShelf, companionWish, whoCanWear } from "../components/closet/closetItems";

/**
 * Wardrobe PR 2 (closet and store, 2026-12-07): the closet holds only what she owns; the store holds what she does
 * not own yet, each showing how to get it. Prices come from the item ledger.
 */
const ELLI_BODY = (prepared as Array<{ companionId: string; modelUrl: string }>).find(body => body.companionId === "elli")!.modelUrl;
const elli = { id: "elli", modelUrl: ELLI_BODY };
const items = closetItems({ testing: false });
const byId = (id: string) => items.find(item => item.id === id)!;

describe("closet and store shelves", () => {
  it("reads every price from the ledger; chest-only items have no price", () => {
    expect(byId("plum-ribbon-dress").price).toBe(150);
    expect(byId("santa-hat").price).toBeNull();
    expect(byId("sakura-kimono")).toMatchObject({ price: 1500, unlockedBy: "surprise room", tier: "legendary", slot: "clothes" });
    expect(byId("cat-ears")).toMatchObject({ slot: "head", shape: "cat" });
  });

  // Seen in the browser check 2026-12-07: an untinted garment (tint #ffffff = its own colours) drew white on white.
  it("draws an untinted garment in its own colour, never white on the white bubble", () => {
    for (const id of ["sleeveless-dress", "comet-hoodie", "constellation-blazer"]) expect(byId(id).colour.toLowerCase(), id).not.toBe("#ffffff");
  });

  it("never offers items awaiting a grown-up's try-on, except in testing mode", () => {
    const awaiting = LEDGER_ITEMS.filter(row => row.status === "awaiting_try_on").map(row => row.wardrobeItemId);
    for (const id of awaiting) expect(items.some(item => item.id === id), id).toBe(false);
    const testing = closetItems({ testing: true });
    for (const id of awaiting) expect(testing.some(item => item.id === id), id).toBe(true);
  });

  it("the closet holds only owned items; the store only items she does not own that fit her companion", () => {
    const owned = new Set(["cat-ears", "plum-ribbon-dress"]);
    const closet = closetShelf(items, { view: "closet", slot: "clothes", owned, companion: elli });
    expect(closet.map(entry => entry.item.id)).toEqual(["plum-ribbon-dress"]);
    const store = closetShelf(items, { view: "store", slot: "clothes", owned, companion: elli }).map(entry => entry.item.id);
    expect(store).not.toContain("plum-ribbon-dress");
    expect(store).toEqual(expect.arrayContaining(["teal-ribbon-dress", "comet-hoodie", "sakura-kimono"]));
  });

  it("shows an owned item that does not fit this companion dimmed, with who can wear it, never hidden", () => {
    const owned = new Set(["sakura-kimono"]);
    const onPrincessLess = closetShelf(items, { view: "closet", slot: "clothes", owned, companion: { id: "no-such-companion", modelUrl: "/companions/none.vrm" } });
    expect(onPrincessLess).toHaveLength(1);
    expect(onPrincessLess[0]).toMatchObject({ fits: false });
    expect(onPrincessLess[0].wornBy.map(row => row.id)).toContain("elli");
    expect(whoCanWear(byId("cat-ears"), "elli").length).toBeGreaterThan(0);
  });

  it("says how each store item is got: bought, short of coins, locked goal, or chest-only", () => {
    const her = { owned: new Set<string>(), unlocked: new Set<string>(), coins: 140 };
    expect(buyState(byId("teal-ribbon-dress"), her)).toBe("buy");
    expect(buyState(byId("plum-ribbon-dress"), her)).toBe("short");
    expect(buyState(byId("santa-hat"), her)).toBe("chest_only");
    expect(buyState(byId("sakura-kimono"), her)).toBe("locked");
    expect(buyState(byId("sakura-kimono"), { ...her, unlocked: new Set(["outfit:sakura-kimono"]), coins: 2000 })).toBe("buy");
    expect(buyState(byId("teal-ribbon-dress"), { ...her, owned: new Set(["teal-ribbon-dress"]) })).toBe("owned");
  });

  it("her wish is the first of her wishes she does not own yet", () => {
    expect(companionWish("elli", new Set())).toBe("plum-ribbon-dress");
    expect(companionWish("elli", new Set(["plum-ribbon-dress"]))).not.toBe("plum-ribbon-dress");
    expect(companionWish("nobody", new Set())).toBeNull();
  });
});
