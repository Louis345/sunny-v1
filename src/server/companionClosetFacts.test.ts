import { describe, expect, it } from "vitest";
import { closetFactLines, closetItemsNamed, resolveClosetFacts } from "./companionClosetFacts";

const facts = {
  screen: "store",
  coins: 240,
  wearing: { clothes: "Teal Ribbon Dress", head: null },
  tryingOn: ["Plum Ribbon Dress"],
  taste: { loves: ["sparkly", "purple"], dislikes: ["brown"] },
  wish: { name: "Plum Ribbon Dress", colour: "#c878ff", tier: "rare", price: 150 },
  items: [
    { name: "Plum Ribbon Dress", slot: "clothes", colour: "#c878ff", tier: "rare", price: 150, owned: false, styleTags: ["elegant", "purple"] },
    { name: "Cocoa Hoodie", slot: "clothes", colour: "#a0704a", tier: "common", price: 90, owned: false, styleTags: ["cozy", "brown"] },
    { name: "Aurora Gown", slot: "clothes", colour: "#8ff0ff", tier: "legendary", price: null, owned: false, styleTags: ["royal"] },
  ],
  event: "The child just tried the Plum Ribbon Dress on you.",
};

describe("closet facts for her talk (facts only, no scripted lines)", () => {
  it("accepts the closet facts a closet or store screen sends", () => {
    const resolved = resolveClosetFacts(facts);
    expect(resolved).toMatchObject({ screen: "store", coins: 240, tryingOn: ["Plum Ribbon Dress"] });
    expect(resolved?.items).toHaveLength(3);
    expect(resolved?.items[2].price).toBeNull();
  });

  it("is absent when not sent, and refused (null) when malformed", () => {
    expect(resolveClosetFacts(undefined)).toBeUndefined();
    expect(resolveClosetFacts({ ...facts, screen: "kitchen" })).toBeNull();
    expect(resolveClosetFacts({ ...facts, coins: -5 })).toBeNull();
    expect(resolveClosetFacts({ ...facts, items: "lots" })).toBeNull();
  });

  it("caps sizes so a screen cannot flood her prompt", () => {
    const many = Array.from({ length: 500 }, (_, index) => ({ ...facts.items[0], name: `Dress ${index}` }));
    expect(resolveClosetFacts({ ...facts, items: many })?.items.length).toBeLessThanOrEqual(80);
    expect(resolveClosetFacts({ ...facts, event: "x".repeat(2000) })?.event?.length).toBeLessThanOrEqual(240);
  });

  it("gives her every fact the brief lists: wearing, try-on, coins, taste, wish, each item with colour/tier/owned", () => {
    const text = closetFactLines(resolveClosetFacts(facts)!).join("\n");
    expect(text).toContain("Teal Ribbon Dress");
    expect(text).toContain("240");
    expect(text).toContain("sparkly");
    expect(text).toContain("brown");
    expect(text).toMatch(/wish[^\n]*Plum Ribbon Dress/i);
    expect(text).toMatch(/Cocoa Hoodie[^\n]*#a0704a[^\n]*common[^\n]*90[^\n]*not owned/);
    expect(text).toMatch(/Aurora Gown[^\n]*not for sale/);
    expect(text).toContain("The child just tried the Plum Ribbon Dress on you.");
  });

  it("holds no opinion of its own: no moods, verdicts or lines for her to say", () => {
    const text = closetFactLines(resolveClosetFacts(facts)!).join("\n").toLowerCase();
    for (const scripted of ["mood", "verdict", "say ", "you should", "you must", "i love this"]) expect(text).not.toContain(scripted);
  });

  it("names the items she mentioned, for the turn log", () => {
    expect(closetItemsNamed("Ooh, the plum ribbon dress! Not the cocoa hoodie though.", resolveClosetFacts(facts)!)).toEqual(["Plum Ribbon Dress", "Cocoa Hoodie"]);
  });
});

// Goal items (owner, 2026-12-02 reward goals): the kimono set is sold only after she unlocks it by her own work.
describe("locked goal items", () => {
  const withGoal = {
    ...facts,
    items: [...facts.items, { name: "Sakura Kimono", slot: "clothes", colour: "#ffb7d5", tier: "legendary", price: 1500, owned: false, styleTags: ["kimono"], locked: true }],
  };

  it("keeps the locked flag only when the screen sends true", () => {
    const resolved = resolveClosetFacts(withGoal);
    expect(resolved?.items[3].locked).toBe(true);
    expect(resolved?.items[0].locked).toBeUndefined();
    expect(resolveClosetFacts({ ...withGoal, items: [{ ...withGoal.items[3], locked: "yes" }] })?.items[0].locked).toBeUndefined();
  });

  it("says a locked item is unlocked by her own work first, then bought with coins", () => {
    const text = closetFactLines(resolveClosetFacts(withGoal)!).join("\n");
    expect(text).toMatch(/Sakura Kimono[^\n]*1500 coins[^\n]*locked: unlocked by the child's own work first, then bought with coins/);
    expect(text).not.toMatch(/Cocoa Hoodie[^\n]*locked/);
  });
});

describe("spending and coins", () => {
  it("states the child's real coins and that she controls spending", () => {
    const text = closetFactLines(resolveClosetFacts(facts)!).join("\n");
    expect(text).toContain("The child's coins (her real saved coins): 240.");
    expect(text).toMatch(/The child controls spending/);
    expect(text.toLowerCase()).not.toContain("demo coins");
  });
});
