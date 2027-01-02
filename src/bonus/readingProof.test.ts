import { describe, expect, it } from "vitest";
import { soundsFor, groupsFrom, heldLetters, readingResult, readingVisit, SITTING, touches } from "./readingProof";

/** Does Sunny teach reading, or would she have learned it anyway? Invented answers on a moved calendar. */
type Row = Record<string, unknown>;
const at = (day: string, n = 0) => `${day}T20:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}.000Z`;
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T20:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** One whole sitting, as the door saves it. */
function sit(events: Row[], day: string, right: (word: string) => boolean): string[] {
  const visit = readingVisit(events, day); if (!visit?.words.length) return [];
  visit.words.forEach((word, i) => events.push({ type: "reading_check_answer", skill: "japanese", setId: visit.id, round: visit.round, itemId: word, correct: right(word), at: at(day, i) }));
  events.push({ type: "reading_check_done", skill: "japanese", setId: visit.id, round: visit.round, at: at(day, 100) });
  const groups = groupsFrom(events, () => true); if (groups) events.push({ type: "reading_groups", skill: "japanese", ...groups, at: at(day, 101) });
  return visit.words;
}
const beginner = (start = "2027-02-01") => { const events: Row[] = []; let day = start; for (let n = 0; n < 9 && !events.some((row) => row.type === "reading_groups"); n++, day = plus(day, 1)) sit(events, day, () => false); return { events, day: plus(day, -1), groups: events.find((row) => row.type === "reading_groups") as Row & { first: string[]; waiting: string[] } }; };

describe("the reading check", () => {
  it("keeps only letters she missed on two different days, and splits them by chance in pairs of like difficulty", () => {
    const { events, day, groups } = beginner(); expect(day).toBe("2027-02-02");
    expect(groups.first).toHaveLength(8); expect(groups.waiting).toHaveLength(8); expect(new Set([...groups.first, ...groups.waiting]).size).toBe(16);
    for (const letter of [...groups.first, ...groups.waiting]) expect(new Set(events.filter((row) => row.itemId === letter && row.correct === false).map((row) => String(row.at).slice(0, 10))).size).toBe(2);
    const heads = groupsFrom(events.filter((row) => row.type !== "reading_groups"), () => true)!, tails = groupsFrom(events.filter((row) => row.type !== "reading_groups"), () => false)!;
    expect(heads.first).toEqual(tails.waiting);
  });
  it("asks at most one sitting a day, and never more than it says", () => {
    const events: Row[] = []; expect(sit(events, "2027-02-01", () => false)).toHaveLength(SITTING); expect(readingVisit(events, "2027-02-01")).toEqual(expect.objectContaining({ words: [] }));
    expect(readingVisit(events, "2027-02-02")!.words.length).toBeGreaterThan(0);
  });
  it("moves on to katakana when she can already read hiragana, without asking her all of it", () => {
    const events: Row[] = []; let day = "2027-02-01", asked: string[] = [];
    for (let n = 0; n < 6 && !events.some((row) => row.type === "reading_groups"); n++, day = plus(day, 1)) asked = [...asked, ...sit(events, day, (word) => /[\u3040-\u309f]/.test(word))];
    expect(asked.filter((word) => /[\u3040-\u309f]/.test(word)).length).toBeLessThanOrEqual(SITTING);
    expect((events.find((row) => row.type === "reading_groups") as unknown as { first: string[] }).first.every((word) => /[\u30a0-\u30ff]/.test(word))).toBe(true);
  });
  it("says it cannot test a child who reads both, and keeps nothing from her", () => {
    const events: Row[] = []; let day = "2027-02-01"; for (let n = 0; n < 9 && !events.some((row) => row.type === "reading_groups"); n++, day = plus(day, 1)) sit(events, day, () => true);
    expect(events.find((row) => row.type === "reading_groups")).toMatchObject({ tooFew: true, first: [], waiting: [] }); expect(heldLetters(events, day).size).toBe(0); expect(readingVisit(events, day)).toBeUndefined();
  });
  it("keeps a waiting letter away under every mark and in the other alphabet, and never longer than sixteen days", () => {
    const { events, day, groups } = beginner(), held = heldLetters(events, plus(day, 1)); expect([...held].sort()).toEqual([...groups.waiting].sort());
    expect(touches("がっこう", new Set(["か"]))).toBe(true); expect(touches("カ", new Set(["か"]))).toBe(true); expect(touches("き", new Set(["か"]))).toBe(false); expect(touches("か", new Set(["カ"]))).toBe(false);
    expect(heldLetters(events, plus(day, 16)).size).toBe(8); expect(heldLetters(events, plus(day, 17)).size).toBe(0);
  });
  it("asks both halves about two weeks later on two days, with new pairs of letters on the second, then gives the waiting ones back", () => {
    const { events, day, groups } = beginner(); expect(readingVisit(events, plus(day, 11))).toBeUndefined();
    const one = sit(events, plus(day, 12), () => false); expect([...one].sort()).toEqual([...groups.first, ...groups.waiting].sort());
    expect(heldLetters(events, plus(day, 13)).size).toBe(8);
    const two = sit(events, plus(day, 13), () => false), pairs = two.filter((word) => [...word].length === 2); expect(two).toHaveLength(22);
    expect(pairs.filter((word) => [...word].every((ch) => groups.first.includes(ch)))).toHaveLength(3); expect(pairs.filter((word) => [...word].every((ch) => groups.waiting.includes(ch)))).toHaveLength(3);
    expect(heldLetters(events, plus(day, 13)).size).toBe(0); expect(readingVisit(events, plus(day, 14))).toBeUndefined();
    expect(readingVisit(events, plus(day, 28))!.round).toBe("after");
  });
  const taught = (rows: Row[], letters: readonly string[], day: string) => letters.forEach((word, i) => rows.push({ type: "practice_set_answer", skill: "japanese", setId: `japanese-words-${day}-1`, itemId: word, correct: true, at: at(day, i) }));
  it("calls it ahead only when luck is unlikely, and counts a letter only when she read it on both days", () => {
    const run = (right: (word: string, turn: number, groups: { first: string[] }) => boolean, practise = true) => { const { events, day, groups } = beginner(); if (practise) taught(events, groups.first, plus(day, 3)); sit(events, plus(day, 12), (word) => right(word, 1, groups)); sit(events, plus(day, 13), (word) => right(word, 2, groups)); return readingResult(events, "middle")!; };
    expect(run((word, _turn, { first }) => first.includes([...word][0]!))).toMatchObject({ first: { read: 8, of: 8 }, waiting: { read: 0, of: 8 }, ahead: 8, behind: 0, verdict: "ahead", newPairs: { first: { read: 3, of: 3 }, waiting: { read: 0, of: 3 } } });
    expect(run(() => true)).toMatchObject({ verdict: "not-shown", ahead: 0, behind: 0 });
    expect(run((word, turn, { first }) => turn === 1 && first.includes(word))).toMatchObject({ first: { read: 0 }, verdict: "not-shown" });
    expect(run((word, _turn, { first }) => first.slice(0, 4).includes(word))).toMatchObject({ ahead: 4, verdict: "not-shown" });
    expect(run((word, _turn, { first }) => first.slice(0, 5).includes(word))).toMatchObject({ ahead: 5, verdict: "ahead" });
    expect(run((word, _turn, { first }) => first.includes([...word][0]!), false)).toMatchObject({ verdict: "not-tested", why: "too-little-practice" });
  });
  it("offers four different sounds with the right one among them, its place changing", () => {
    for (const word of ["あ", "シ", "けみ"]) { const rows = soundsFor(word, "s"); expect(new Set(rows).size).toBe(4); expect(rows).toContain(word); expect(rows.every((row) => [...row].length === [...word].length)).toBe(true); }
    expect(new Set(Array.from({ length: 30 }, (_, i) => soundsFor("あ", `v${i}`).indexOf("あ"))).size).toBe(4);
  });
});
