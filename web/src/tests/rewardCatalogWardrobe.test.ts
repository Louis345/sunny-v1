import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { LEDGER_ITEMS, REWARD_CATALOG, ledgerItemForWardrobe } from "../../../src/shared/itemLedger";
import { AWAITING_TRY_ON_ITEM_IDS, WARDROBE_STORE_CATALOG } from "../lib/wardrobeStore";
import { closetItems, closetShelf } from "../components/closet/closetItems";
import prepared from "../lib/wardrobePrepared.generated.json";

const ELLI_BODY = (prepared as Array<{ companionId: string; modelUrl: string }>).find(body => body.companionId === "elli")!.modelUrl;

// The reward catalog names wardrobe items by id instead of copying them: this fails if one stops matching.
it("every outfit she can earn is a real wardrobe store item", () => {
  const wardrobeIds = new Set(WARDROBE_STORE_CATALOG.map(item => item.id));
  for (const item of REWARD_CATALOG.filter(row => row.kind === "outfit")) expect(wardrobeIds.has(item.wardrobeItemId!), item.id).toBe(true);
});

// Wardrobe PR 1 (2026-12-07): the store keeps no price of its own; every price is read from the item ledger, so
// the price she sees is the price she is charged (BUGS.md: a second price list hid the hoodie and blazer).
it("the store keeps no price list: every store price is the ledger's", () => {
  for (const item of WARDROBE_STORE_CATALOG) expect(item.price, item.id).toBe(ledgerItemForWardrobe(item.id)?.price ?? 0);
  const source = readFileSync(`${process.cwd()}/src/lib/wardrobeStore.ts`, "utf8");
  expect(source).not.toMatch(/\bprice:\s*\d/);
});

it("items awaiting a try-on are the ledger's held-back rows", () => {
  expect(AWAITING_TRY_ON_ITEM_IDS).toEqual(LEDGER_ITEMS.filter(row => row.status === "awaiting_try_on").map(row => row.wardrobeItemId));
});

it("every ledger outfit is a real wardrobe store item", () => {
  const wardrobeIds = new Set(WARDROBE_STORE_CATALOG.map(item => item.id));
  for (const item of LEDGER_ITEMS.filter(row => row.kind === "outfit")) expect(wardrobeIds.has(item.wardrobeItemId!), item.id).toBe(true);
});

// Seasonal items (Christmas 2026) are chest-only on purpose: no price, so coins can never buy them. Every other item
// the kids can earn has a price, so none is hidden from the shelf.
it("every non-seasonal earnable item is priced; seasonal items are chest-only", () => {
  for (const item of REWARD_CATALOG.filter(row => row.kind === "outfit")) {
    if (item.season) expect(item.price, item.id).toBeUndefined();
    else expect(item.price, item.id).toBeGreaterThan(0);
  }
});

it("the hoodie, the blazer and at least seven distinct dress colours are on Elli's shelf", () => {
  const shelf = closetShelf(closetItems({ testing: false }), { view: "store", slot: "clothes", owned: new Set(), companion: { id: "elli", modelUrl: ELLI_BODY } }).filter(entry => entry.item.price !== null).map(entry => entry.item.id);
  expect(shelf).toEqual(expect.arrayContaining(["comet-hoodie", "constellation-blazer"]));
  const dresses = WARDROBE_STORE_CATALOG.filter(item => item.templateId === "ribbon-dress" && shelf.includes(item.id));
  expect(dresses.length).toBeGreaterThanOrEqual(7);
  expect(new Set(dresses.map(item => item.asset.kind === "outfit" ? item.asset.materialVariant.tint.toLowerCase() : "")).size).toBe(dresses.length);
});
