import { describe, expect, it } from "vitest";
import { CREATURE_CATALOG } from "../shared/capturedMonsterCatalog";
import { PET_PERSONALITY } from "../shared/petPersonality";

// Owner, 2027-01-02: each animal has its own personality; some like to be cuddled, like dogs.
describe("every pet has a personality of its own", () => {
  it("covers every kind of pet there is", () => {
    expect(Object.keys(PET_PERSONALITY).sort()).toEqual(CREATURE_CATALOG.map((row) => row.id).sort());
  });
  it("no two pets answer a tap the same way, and each says so in words for her companion", () => {
    const rows = Object.values(PET_PERSONALITY);
    expect(new Set(rows.map((row) => row.tap)).size).toBe(rows.length);
    expect(new Set(rows.map((row) => row.nature)).size).toBe(rows.length);
    for (const row of rows) { expect(row.nature).toMatch(/\w/); expect(row.nature.length).toBeLessThan(13); } // every turn carries it, so a word or two
  });
});
