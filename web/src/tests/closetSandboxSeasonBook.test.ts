import { describe, expect, it } from "vitest";
import { bookState, releasedToStore, spreadOf, type BookPage } from "../closetSandbox/seasonBookRules";

// The season book's two barriers (owner and family, 2026-12-07): a book item drops from her board first, then the store sells it.
const pages: BookPage[] = [
  { id: "winter", name: "Winter", icon: "snow", colours: ["#000", "#fff"], items: ["frost", "cocoa"] },
  { id: "christmas", name: "Christmas", icon: "tree", colours: ["#000", "#fff"], items: ["holly"] },
  { id: "kimono", name: "Kimono", icon: "blossom", colours: ["#000", "#fff"], items: ["sakura"] },
];

describe("season book rules", () => {
  it("keeps a book item out of the store until it drops; items outside the book are always released", () => {
    expect(releasedToStore("frost", pages, new Set())).toBe(false);
    expect(releasedToStore("frost", pages, new Set(["frost"]))).toBe(true);
    expect(releasedToStore("navy-dress", pages, new Set())).toBe(true);
  });

  it("shows waiting, in the store, or hers", () => {
    expect(bookState("frost", new Set(), new Set())).toBe("waiting");
    expect(bookState("frost", new Set(), new Set(["frost"]))).toBe("in-store");
    expect(bookState("frost", new Set(["frost"]), new Set())).toBe("owned");
  });

  it("finds an item's spread, two pages to a spread", () => {
    expect(spreadOf(pages, "cocoa")).toBe(0);
    expect(spreadOf(pages, "holly")).toBe(0);
    expect(spreadOf(pages, "sakura")).toBe(1);
    expect(spreadOf(pages, "missing")).toBe(0);
  });
});
