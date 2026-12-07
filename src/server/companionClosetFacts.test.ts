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

describe("season book facts (owner and family pick, 12/7: new items drop from her board first, then she buys them)", () => {
  const withBook = {
    ...facts,
    screen: "book",
    items: [
      ...facts.items,
      { name: "Frost Ribbon Dress", slot: "clothes", colour: "#bfe3ff", tier: "rare", price: 160, owned: false, styleTags: ["icy"], book: { page: "Winter", dropped: false } },
      { name: "Holly Halo", slot: "head", colour: "#3fbf6f", tier: "epic", price: 120, owned: false, styleTags: ["festive"], book: { page: "Christmas", dropped: true } },
    ],
  };

  it("accepts the book screen and each book item's page and drop state", () => {
    const resolved = resolveClosetFacts(withBook);
    expect(resolved?.screen).toBe("book");
    expect(resolved?.items[3].book).toEqual({ page: "Winter", dropped: false });
    expect(resolved?.items[4].book).toEqual({ page: "Christmas", dropped: true });
    expect(resolved?.items[0].book).toBeUndefined();
  });

  it("tells her which book items have not dropped yet and which are in the store now", () => {
    const text = closetFactLines(resolveClosetFacts(withBook)!).join("\n");
    expect(text).toMatch(/Frost Ribbon Dress[^\n]*season book \(Winter\)[^\n]*not dropped yet/);
    expect(text).toMatch(/Holly Halo[^\n]*season book \(Christmas\)[^\n]*dropped, in the store/);
    expect(text).toMatch(/drops? at random[^\n]*nodes/i);
  });
});

