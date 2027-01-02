import { describe, expect, it } from "vitest";
import { GAME_WORDS, JAPANESE_SYLLABUS, MYSTERY_ID, PARTNER_WORDS, heldWords, japaneseCheck, learnsJapanese, newItems, recallDue, recallResult, tilesFor } from "./japaneseTrack";
import { checkLeft, openingFrom, openingItems } from "./openingCheck";
import { wordsDue, type Tried } from "../engine/wordsDue";

const at = (day: string) => `${day}T20:00:00.000Z`;
const tried = (word: string, day: string, correct = true): Tried => ({ word, at: at(day), correct, alone: true });
const done = (day: string) => ({ type: "track_game_done", game: MYSTERY_ID, at: at(day) });
const checkDone = (day: string) => ({ type: "door_check_done", skill: "japanese", at: at(day) });

describe("the setting", () => {
  it("is off for everyone until her id is named", () => {
    expect(learnsJapanese("lab", {})).toBe(false); expect(learnsJapanese("lab", { SUNNY_JAPANESE: "other" })).toBe(false); expect(learnsJapanese("lab", { SUNNY_JAPANESE: "other, Lab" })).toBe(true);
  });
});

describe("one question: hear it, build it from tiles", () => {
  const every = [...JAPANESE_SYLLABUS.flat(), ...GAME_WORDS, ...PARTNER_WORDS];
  it("can always be answered, and never by tapping what is there", () => {
    for (const word of every) {
      const tiles = tilesFor(word), left = [...tiles];
      for (const letter of word) { const i = left.indexOf(letter); expect(i, `${letter} of ${word}`).toBeGreaterThanOrEqual(0); left.splice(i, 1); }
      expect(tiles.length, word).toBeGreaterThanOrEqual(6); expect(tiles.length - [...word].length, word).toBeGreaterThanOrEqual(4);
      expect(left.some((letter) => word.includes(letter)), `a second way to build ${word}`).toBe(false);
      if ([...word].length > 1) expect(tiles.slice(0, [...word].length).join(""), word).not.toBe(word);
    }
  });
  it("is the same after she leaves and comes back, and mixed anew the next time, so she learns the letter and not its place", () => {
    expect(tilesFor("うさぎ", "a")).toEqual(tilesFor("うさぎ", "a"));
    const places = new Set(Array.from({ length: 40 }, (_, i) => tilesFor("あ", `visit-${i}`).indexOf("あ"))); expect(places.size).toBe(6);
  });
  it("never offers two letters that sound the same", () => { for (const word of every) for (const letter of "をぢづヲヂヅ") expect(tilesFor(word)).not.toContain(letter); });
  it("asks each thing once in the list, with no letter that sounds like another", () => { const all = JAPANESE_SYLLABUS.flat(); expect(new Set(all).size).toBe(all.length); expect(JAPANESE_SYLLABUS.every((row) => row.length <= 5)).toBe(true); });
});

describe("the level check is Japanese, and spelling keeps its own", () => {
  it("asks letters, then words, and no English", () => {
    const items = openingItems([], "japanese");
    expect(items).toEqual(japaneseCheck()); expect(items.every((row) => /^[\u3040-\u30ff]+$/.test(row.word))).toBe(true);
    expect(items.slice(0, 11).every((row) => row.kind === "letter")).toBe(true);
    expect(openingFrom(items.map((row) => row.id), "japanese")).toEqual(items);
    expect(openingItems([], "spelling")[0]!.word).toBe("grub");
  });
  it("asks a game word beside its partner, so stopping early leaves both sides equal", () =>
    expect(openingItems([], "japanese").slice(11).map((row) => row.word)).toEqual(GAME_WORDS.flatMap((word, i) => [word, PARTNER_WORDS[i]!])));
  it("pairs words of the same length", () => expect(GAME_WORDS.map((word) => word.length)).toEqual(PARTNER_WORDS.map((word) => word.length)));
  it("ends each part by itself when it is too hard", () => {
    const items = openingItems([], "japanese"), letters = items.filter((row) => row.kind === "letter").slice(0, 4).map((row) => ({ id: row.id, correct: false }));
    const left = checkLeft(items, letters); expect(left.some((row) => row.kind === "letter")).toBe(false); expect(left.length).toBe(12);
    expect(checkLeft(items, [...letters, ...left.slice(0, 4).map((row) => ({ id: row.id, correct: false }))])).toEqual([]);
  });
});

describe("every word is spaced, also one she had right the first time (owner, 2027-01-01)", () => {
  const due = (day: string, ...rows: Tried[]) => wordsDue(rows, day, "japanese").due.map((row) => row.word);
  it("brings back a right answer the next day, then later and later", () => {
    const rows = [tried("ねこ", "2027-01-01")];
    expect(due("2027-01-01", ...rows)).toEqual([]); expect(due("2027-01-02", ...rows)).toEqual(["ねこ"]);
    rows.push(tried("ねこ", "2027-01-02")); expect(due("2027-01-03", ...rows)).toEqual([]); expect(due("2027-01-06", ...rows)).toEqual(["ねこ"]);
  });
  it("starts over after a miss", () => expect(due("2027-01-03", tried("ねこ", "2027-01-01"), tried("ねこ", "2027-01-02", false))).toEqual(["ねこ"]));
  it("leaves spelling as it is: only what she missed", () => expect(wordsDue([tried("blorn", "2027-01-01")], "2027-02-01", "spelling").due).toEqual([]));
});

describe("the order", () => {
  it("never asks a word before the rows with its letters", () => {
    const met = new Set<string>(); for (const row of JAPANESE_SYLLABUS) for (const item of row) { if ([...item].length === 1) met.add(item); else for (const letter of item) expect(met.has(letter), `${letter} of ${item}`).toBe(true); }
  });
  it("gives the mystery's words their turn once they are free, even if she never played it", () => {
    const rows = JAPANESE_SYLLABUS.slice(0, 18).flat().filter((word) => !([...GAME_WORDS, ...PARTNER_WORDS] as string[]).includes(word) && !/[\u30a0-\u30ff]/.test(word)).map((word) => tried(word, "2027-01-01"));
    const next = newItems(rows, "2027-03-01", new Set()); expect(next.length).toBeGreaterThan(0); expect(next.every((word) => ([...GAME_WORDS, ...PARTNER_WORDS] as string[]).includes(word))).toBe(true);
  });
});

describe("new letters", () => {
  it("gives one row of five, and another only when that row went well", () => {
    expect(newItems([], "2027-01-03", new Set())).toEqual(["あ", "い", "う", "え", "お"]);
    const row = ["あ", "い", "う", "え", "お"].map((word) => tried(word, "2027-01-03"));
    expect(newItems(row, "2027-01-03", new Set())).toEqual(["か", "き", "く", "け", "こ"]);
    const hard = row.map((one, i) => ({ ...one, correct: i > 1 }));
    expect(newItems(hard, "2027-01-03", new Set())).toEqual([]); expect(newItems(hard, "2027-01-04", new Set())).toEqual(["か", "き", "く", "け", "こ"]);
  });
  it("skips what she has met, and never gives a word that is being kept for the recall test", () => {
    expect(newItems([tried("あ", "2027-01-01")], "2027-01-03", new Set(["い"]))).toEqual(["う", "え", "お"]);
  });
});

describe("does the game teach, or is it only fun?", () => {
  it("keeps the game's words and their partners out of practice until she has been asked", () => {
    expect(heldWords([checkDone("2027-01-01")], "2027-01-05").size).toBe(12);
    expect(heldWords([checkDone("2027-01-01"), done("2027-01-02"), { type: "game_recall_graded", game: MYSTERY_ID, at: at("2027-01-05") }], "2027-01-05").size).toBe(0);
  });
  it("gives them back after two weeks when the game or its test never came", () => {
    expect(heldWords([checkDone("2027-01-01")], "2027-01-16").size).toBe(0);
    expect(heldWords([checkDone("2027-01-01"), done("2027-01-10")], "2027-01-16").size).toBe(12);
    expect(heldWords([checkDone("2027-01-01"), done("2027-01-10")], "2027-01-25").size).toBe(0);
    expect(heldWords([checkDone("2027-01-01"), done("2027-01-20")], "2027-01-21").size, "once given back, never taken away again").toBe(0);
  });
  it("is asked three days after she finished it, once, game words and partners alike", () => {
    expect(recallDue([done("2027-01-02")], "2027-01-04")).toBeUndefined();
    const due = recallDue([done("2027-01-02"), done("2027-01-04")], "2027-01-05")!;
    expect([...due.words].sort()).toEqual([...GAME_WORDS, ...PARTNER_WORDS].sort());
    expect(due.words.slice(0, 2).filter((word) => (GAME_WORDS as readonly string[]).includes(word))).toHaveLength(1);
    expect(recallDue([done("2027-01-02"), { type: "game_recall_graded", game: MYSTERY_ID, at: at("2027-01-05") }], "2027-01-06")).toBeUndefined();
  });
  it("compares the same words before and after, and says when that is too few", () => {
    const answer = (setId: string, itemId: string, correct: boolean, day: string) => ({ type: "practice_set_answer", skill: "japanese", setId, itemId, prompt: itemId, correct, at: at(day) });
    const events = [answer("japanese-opening-check", "いぬ", false, "2027-01-01"), answer("japanese-opening-check", "とり", true, "2027-01-01"), done("2027-01-02"),
      ...GAME_WORDS.map((word) => answer("japanese-recall-1", word, true, "2027-01-05")), ...PARTNER_WORDS.map((word, i) => answer("japanese-recall-1", word, i < 2, "2027-01-05"))];
    expect(recallResult(events, "japanese-recall-1")).toEqual({ game: MYSTERY_ID, days: 3, gameWords: { before: { right: 0, asked: 1 }, after: { right: 1, asked: 1 } }, partnerWords: { before: { right: 1, asked: 1 }, after: { right: 1, asked: 1 } },
      notAskedBefore: { gameWords: { right: 5, asked: 5 }, partnerWords: { right: 1, asked: 5 } }, spoiled: [], enough: false });
    const all = [...GAME_WORDS, ...PARTNER_WORDS].map((word) => answer("japanese-opening-check", word, false, "2027-01-01")), after = events.filter((row) => (row as { setId?: string }).setId === "japanese-recall-1");
    expect(recallResult([...all, done("2027-01-02"), ...after], "japanese-recall-1")).toMatchObject({ gameWords: { before: { right: 0, asked: 6 }, after: { right: 6, asked: 6 } }, enough: true });
  });
  it("marks a comparison that practice or a second play has spoiled, and calls it not enough", () => {
    const answer = (setId: string, itemId: string, day: string) => ({ type: "practice_set_answer", skill: "japanese", setId, itemId, prompt: itemId, correct: true, at: at(day) }), words = [...GAME_WORDS, ...PARTNER_WORDS];
    const before = words.map((word) => answer("japanese-opening-check", word, "2027-01-01")), after = words.map((word) => answer("japanese-recall-1", word, "2027-01-20"));
    expect(recallResult([...before, done("2027-01-02"), answer("japanese-words-x", "ねこ", "2027-01-18"), { type: "track_game_opened", game: MYSTERY_ID, at: at("2027-01-19") }, ...after], "japanese-recall-1")).toMatchObject({ spoiled: ["practised", "played-again"], enough: false });
  });
});
