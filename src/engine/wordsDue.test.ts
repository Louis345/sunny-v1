import { describe, expect, it, vi } from "vitest";
import type { RecordAnswer } from "./recordQuery";
import { wordCalendar, wordsDue, type Tried } from "./wordsDue";

const miss = (word: string): Tried => ({ word, at: "2027-01-01T15:00:00.000Z", correct: false, alone: true });
const back = (subject: string, ...words: string[]) => wordsDue(words.map(miss), "2027-01-05", subject).due.map((row) => row.word);

describe("what she misses comes back, whatever the subject (contract 85)", () => {
  it.each([
    ["one letter", "あ"], ["one character", "猫"], ["a word", "ねこ"], ["two words", "el perro"], ["an English sound-alike", "red"], ["a word of 30 letters", "a".repeat(30)],
    ["a whole question", "Why did the fox leave the den?"], ["a question in Japanese", "ねこは どこに いますか。"],
  ])("a new subject: %s", (_name, item) => expect(back("a-new-subject", item)).toEqual([item]));

  it("nothing she misses is lost: everything is due, kept, waiting or named as left out", () => {
    const asked = ["あ", "ice cream", "blorn", "red", "   "];
    for (const subject of ["a-new-subject", "spelling"]) {
      const { due, kept, leftOut } = wordsDue(asked.map(miss), "2027-01-05", subject);
      expect([...due.map((row) => row.word), ...kept, ...leftOut].sort()).toEqual([...asked].map((word) => word.trim()).sort());
    }
  });

  it("spelling still asks only one word she can hear: no phrase, and no word that sounds like another", () =>
    expect(back("spelling", "blorn", "red", "ice cream", "x", "Spell the word you hear.")).toEqual(["blorn"]));

  it("math comes back by skill, never as the same old problem", () => expect(back("math", "34 + 58", "seven")).toEqual([]));

  it("her tutor's list holds it too, and what is left out is said in the log", () => {
    const row = (asked: string, subject: string) => ({ id: asked, at: miss(asked).at, asked, wrote: "x", mark: "wrong", help: "alone", subject, homework: "h" }) as RecordAnswer;
    const now = new Date("2027-01-05T21:00:00.000Z"), log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      expect(wordCalendar([row("あ", "a-new-subject")], "a-new-subject", now)).toMatchObject([{ id: "word:あ" }]);
      expect(log).not.toHaveBeenCalled();
      expect(wordCalendar([row("red", "spelling")], "spelling", now)).toEqual([]);
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/\[spacing\] \[left-out\].*subject=spelling count=1/));
    } finally { log.mockRestore(); }
  });
});
