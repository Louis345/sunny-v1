import { describe, expect, it } from "vitest";
import { checkLeft, CHECK_BANK, openingItems, openingResult, type OpeningAnswer } from "./openingCheck";
import { wordsDue } from "../engine/wordsDue";

/** The check before any teaching (contract 90, owner 2026-12-28: "I like the math door because you start with the evaluation"). */
const all = CHECK_BANK.flatMap((row) => [...row.spell.map(([word]) => word), ...(row.read ?? []).map((choices) => choices[0]!)]);
const run = (items: ReturnType<typeof openingItems>, right: (id: string) => boolean) => {
  const answers: OpeningAnswer[] = [];
  for (let n = 0; n < 40; n++) { const next = checkLeft(items, answers)[0]; if (!next) return answers; answers.push({ id: next.id, correct: right(next.id) }); }
  throw new Error("the check never ended");
};

describe("the opening check", () => {
  it("asks twenty at most, some to spell and some to read, easy patterns first, every spelled word in a sentence", () => {
    const items = openingItems([], "spelling");
    expect(items.length).toBe(20);
    expect(items.filter((row) => row.kind === "read").length).toBeGreaterThanOrEqual(3);
    const order = items.filter((row) => row.kind === "word").map((row) => CHECK_BANK.findIndex((band) => band.pattern === row.pattern));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const row of items) if (row.kind === "word") expect(row.sentence!.toLowerCase().split(/[^a-z]+/)).toContain(row.word);
  });

  it("never asks a word she has met, whatever its capitals, and still covers every pattern", () => {
    const first = openingItems([], "spelling"), met = first.map((row) => row.word.toUpperCase()), next = openingItems(met, "spelling");
    expect(next.filter((row) => first.some((old) => old.word === row.word))).toEqual([]);
    expect(new Set(next.map((row) => row.pattern))).toEqual(new Set(first.map((row) => row.pattern)));
  });

  it("stops spelling after five misses and reading after two, and one never stops the other", () => {
    const items = openingItems([], "spelling"), poor = run(items, () => false);
    expect(poor.filter((row) => !row.id.startsWith("read:"))).toHaveLength(5);
    expect(poor.filter((row) => row.id.startsWith("read:"))).toHaveLength(2);
    expect(run(items, () => true)).toHaveLength(items.length);
    expect(run(items, (id) => !id.startsWith("read:")).filter((row) => !row.id.startsWith("read:"))).toHaveLength(items.filter((row) => row.kind === "word").length);
  });

  it("says what she can do by pattern, and says nothing about a pattern she was never asked", () => {
    const items = openingItems([], "spelling"), answers = run(items, () => false), rows = openingResult(items, answers);
    expect(rows[0]).toMatchObject({ pattern: CHECK_BANK[0]!.pattern, right: 0 });
    expect(rows.every((row) => row.of > 0)).toBe(true);
    expect(rows.some((row) => row.pattern === CHECK_BANK.at(-1)!.pattern && row.kind === "word")).toBe(false);
  });

  it("has no word twice, and reading cards that differ and do not always hold the answer in one place", () => {
    expect(new Set(all).size).toBe(all.length);
    const places = openingItems([], "spelling").flatMap((row) => row.choices ? [row.choices.indexOf(row.word)] : []);
    expect(places.every((at) => at >= 0)).toBe(true);
    for (const band of CHECK_BANK) for (const choices of band.read ?? []) expect(new Set(choices).size).toBe(4);
    const everywhere = CHECK_BANK.flatMap((band) => (band.read ?? []).map((choices) => [...choices].sort().indexOf(choices[0]!)));
    expect(new Set(everywhere).size).toBeGreaterThan(1);
  });

  // A word said alone cannot be told from its twin, so it may be asked only with its sentence, and never comes back without one.
  it("a missed sound-alike word never comes back said alone", () => {
    const twins = CHECK_BANK.find((row) => row.pattern.startsWith("sounds like"))!;
    for (const [word] of twins.spell) expect(wordsDue([{ word, at: "2027-01-01T15:00:00.000Z", correct: false, alone: true }], "2027-01-09", "spelling").due).toEqual([]);
  });
});
