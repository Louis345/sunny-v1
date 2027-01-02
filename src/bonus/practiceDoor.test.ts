import { describe, expect, it } from "vitest";
import type { ChartEvent } from "../chart/eventTypes";
import { challengeWords, doorMeter, nextVisit } from "./practiceDoor";
import { wordsDue, type Tried } from "../engine/wordsDue";
import { doorPrize, nextPrize, prizeLocked, type BonusState } from "./bonusPhase";

/** The spelling tutor door (contract 85): what she missed comes back a day, a week and a month later. Words are invented. */
process.env.SUNNY_FAMILY_TIME_ZONE = "America/New_York";
const at = (day: string, n = 0) => `${day}T15:${String(n).padStart(2, "0")}:00.000Z`;
const tried = (word: string, day: string, correct: boolean, alone = true): Tried => ({ word, at: at(day), correct, alone });
const due = (rows: Tried[], today: string) => wordsDue(rows, today, "spelling").due.map((row) => row.word);

describe("a missed word comes back", () => {
  it("when the spacing engine says, each wait longer, and is kept after a long one", () => {
    const rows = [tried("blorn", "2026-12-01", false)];
    expect(due(rows, "2026-12-01")).toEqual([]); expect(due(rows, "2026-12-02")).toEqual(["blorn"]);
    rows.push(tried("blorn", "2026-12-02", true));
    const asked = ["2026-12-02"];
    for (let i = 0; i < 9 && !wordsDue(rows, asked.at(-1)!, "spelling").kept.length; i++) { const on = wordsDue(rows, asked.at(-1)!, "spelling").nextOn!; expect(due(rows, on)).toEqual(["blorn"]); rows.push(tried("blorn", on, true)); asked.push(on); }
    expect(asked).toEqual(["2026-12-02", "2026-12-03", "2026-12-07", "2026-12-15", "2027-01-01", "2027-02-07"]);
    expect(wordsDue(rows, "2028-01-01", "spelling")).toMatchObject({ due: [], kept: ["blorn"] });
  });
  it("starts over after a miss, and help or a second go on the same day proves nothing", () => {
    expect(due([tried("blorn", "2026-12-01", true), tried("blorn", "2026-12-05", false), { ...tried("blorn", "2026-12-05", true), at: at("2026-12-05", 9) }], "2026-12-06")).toEqual(["blorn"]);
    expect(due([tried("blorn", "2026-12-01", false), tried("blorn", "2026-12-03", true, false)], "2026-12-04")).toEqual(["blorn"]);
  });
  it("leaves out a word she never missed and one that sounds like another word, and puts what is still wrong first", () => {
    expect(due([tried("fleam", "2026-12-01", true), tried("know", "2026-12-01", false)], "2026-12-20")).toEqual([]);
    expect(due([tried("old", "2026-11-01", false), tried("old", "2026-11-03", true), tried("glim", "2026-12-10", false)], "2026-12-20")).toEqual(["glim", "old"]);
  });
});

const word = (id: string, day: string, correct: boolean, set = "words-1") => ({ type: "practice_set_answer", skill: "spelling", setId: set, itemId: id, prompt: id, response: correct ? id : "x", correct, at: at(day) });
const many = (n: number, day: string, correct = true) => Array.from({ length: n }, (_, i) => word(`w${day.slice(-2)}${i}`, day, correct));
const lesson = { lessonId: "l1", subject: "spelling", problemId: "p", attempt: 1, title: "t", story: "s", picture: "p", cause: "c", approach: "a", why: "w", sources: [], model: "m", costUsd: 1, steps: [["say", "x"]],
  questions: [...[1, 2].map((n) => ({ id: `r${n}`, set: "right_after", kind: "word", ask: "", word: "abc", answer: "abc" })), { id: "n1", set: "next_day", kind: "word", ask: "", word: "abd", answer: "abd" }, { id: "w1", set: "week_later", kind: "word", ask: "", word: "abe", answer: "abe" }] };
const made = { type: "fix_it.made", occurred_at: at("2026-12-01"), payload: lesson } as unknown as ChartEvent;
const marked = (questionId: string, set: string, day: string, correct: boolean) => ({ type: "fix_it.answered", occurred_at: at(day), payload: { lessonId: "l1", set, questionId, asked: "abc", wrote: "abc", correct } }) as unknown as ChartEvent;
const meter = (chart: ChartEvent[], events: Record<string, unknown>[], today: string) => doorMeter({ chart, events, subject: "spelling", today });

/** Five stars, one a day: 4 to 8 January. */
const fiveDays = ["04", "05", "06", "07", "08"].flatMap((day) => many(7, `2027-01-${day}`));

describe("the door's stars", () => {
  it("fills them with her right answers, never her wrong ones", () => {
    expect(meter([], [...many(5, "2027-01-02"), ...many(3, "2027-01-03", false)], "2027-01-03")).toMatchObject({ filled: 0, part: 0.71, earned: false, wrapped: false, ready: false });
    expect(meter([], many(7, "2027-01-02"), "2027-01-02")).toMatchObject({ filled: 1, part: 0, earned: true });
  });
  // 2026-12-24: a person saw a child rush for the prize. A finished lesson paid a whole star whatever she got right, and
  // one sitting could fill all five. The log showed the stars, and every test here agreed with them.
  it("pays a lesson's test by what she got right, not for finishing it, and its later checks the same way", () => {
    const day = "2027-01-02", half = [made, marked("r1", "right_after", day, false), marked("r2", "right_after", day, true)];
    expect(meter([made, marked("r1", "right_after", day, false), marked("r2", "right_after", day, false)], [], day)).toMatchObject({ filled: 0, part: 0 });
    expect(meter(half, [], day)).toMatchObject({ filled: 0, part: 0.5, earned: false });
    expect(meter([...half, marked("n1", "next_day", "2027-01-03", true)], [], "2027-01-03")).toMatchObject({ filled: 1, part: 0, earned: true });
  });
  it("lights one star a day, however much she does, so five take five days", () => {
    expect(meter([], many(35, "2027-01-02"), "2027-01-02")).toMatchObject({ filled: 1, part: 0, earned: true, wrapped: false });
    expect(meter([], many(35, "2027-01-02"), "2027-01-03")).toMatchObject({ filled: 1, earned: false });
    expect(meter([], fiveDays, "2027-01-08")).toMatchObject({ filled: 5 });
    expect(meter([], fiveDays.slice(0, 28), "2027-01-08")).toMatchObject({ filled: 4, ready: false });
  });
  it("keeps the stars she lit before that rule, and counts one lit that day as that day's star", () => {
    const old = many(14, "2026-12-24");
    expect(meter([], old, "2026-12-24")).toMatchObject({ filled: 2, earned: true });
    expect(meter([], [...old, ...many(7, "2026-12-25")], "2026-12-25")).toMatchObject({ filled: 3, earned: true });
    expect(meter([made, marked("r1", "right_after", "2026-12-02", false), marked("r2", "right_after", "2026-12-02", true)], [], "2026-12-03")).toMatchObject({ filled: 1, part: 0, earned: false });
  });
  it("sleeps when all five are lit, opens the challenge the next day, and starts again after it", () => {
    expect(meter([], fiveDays, "2027-01-08")).toMatchObject({ filled: 5, wrapped: true, ready: false });
    expect(meter([], fiveDays, "2027-01-09")).toMatchObject({ filled: 5, wrapped: false, ready: true });
    expect(meter([], [...fiveDays, { type: "mastery_test_graded", skill: "spelling", at: at("2027-01-09") }], "2027-01-09")).toMatchObject({ filled: 0, ready: false });
    // Her maths challenge is another door's.
    expect(meter([], [...fiveDays, { type: "mastery_test_graded", skill: "rounding", at: at("2027-01-09") }], "2027-01-09")).toMatchObject({ ready: true });
  });
});

describe("what a tap on the door opens", () => {
  const visit = (chart: ChartEvent[], events: Record<string, unknown>[], tries: Tried[], today: string, open?: Parameters<typeof nextVisit>[0]["open"]) => nextVisit({ chart, events: [checked, ...events], tries, subject: "spelling", today, open });
  /** She has taken her opening check (contract 90); openingCheck.test.ts and the routes test it. */
  const checked = { type: "door_check_done", skill: "spelling", at: at("2026-11-01") };
  const missed = ["aa", "bb", "cc", "dd", "ee", "ff", "gg", "hh", "ii"].map((name) => tried(name, "2026-12-01", false));
  it("is the waiting lesson first, then the words that are due, a star's worth at a time", () => {
    expect(visit([made], [], missed, "2026-12-02")).toMatchObject({ kind: "lesson", lessonId: "l1", set: "right_after" });
    const words = visit([], [], missed, "2026-12-02");
    expect(words).toMatchObject({ kind: "words" }); expect(words).toHaveProperty("words.length", 7);
    expect(visit([], [], missed, "2026-12-01")).toBeUndefined();
  });
  it("goes back to the words she left, without the ones she did", () => {
    const open = { id: "words-9", kind: "words" as const, words: ["aa", "bb"], on: "2026-12-02" };
    expect(visit([], [word("aa", "2026-12-02", true, "words-9")], missed, "2026-12-02", open)).toMatchObject({ id: "words-9", words: ["bb"] });
    expect(visit([], [word("aa", "2026-12-02", true, "words-9")], missed, "2026-12-05", open)!.id).not.toBe("words-9");
  });
  // 2026-12-24: a child's next lesson waited behind words she had left. The log showed it; no test had both waiting at once.
  it("puts a waiting lesson before the words she left, but never before a challenge she left", () => {
    const left = { id: "words-9", kind: "words" as const, words: ["aa", "bb"], on: "2026-12-02" };
    expect(visit([made], [], missed, "2026-12-02", left)).toMatchObject({ kind: "lesson", lessonId: "l1" });
    expect(visit([made], [], missed, "2026-12-02", { ...left, id: "c-1", kind: "challenge" })).toMatchObject({ id: "c-1", kind: "challenge" });
  });
  it("is the challenge when it is ready, and nothing on the day the last star lit", () => {
    expect(visit([made], fiveDays, missed, "2027-01-08")).toBeUndefined();
    const challenge = visit([made], fiveDays, [...missed, tried("jj", "2026-12-01", false), tried("kk", "2026-12-01", false)], "2027-01-09");
    expect(challenge).toMatchObject({ kind: "challenge", id: "spelling-challenge-1" }); expect(challenge).toHaveProperty("words.length", 10);
  });
  it("is nothing once today's star is lit, whatever is waiting, and that is there again tomorrow", () => {
    const day = many(7, "2027-01-02"), left = { id: "words-9", kind: "words" as const, words: ["aa"], on: "2027-01-02" };
    expect(visit([made], day, missed, "2027-01-02", left)).toBeUndefined();
    expect(visit([made], day, missed, "2027-01-03")).toMatchObject({ kind: "lesson", lessonId: "l1" });
  });
  it("asks in the challenge for words she got right behind the door, the longest ago first, and none from today", () => {
    const rows = [tried("never", "2026-11-01", false), tried("late", "2026-11-01", false), tried("late", "2026-12-03", true), tried("early", "2026-11-01", false), tried("early", "2026-12-02", true), tried("today", "2026-11-01", false), tried("today", "2026-12-04", true)];
    expect(challengeWords(rows, "2026-12-04", "spelling")).toEqual(["early", "late", "never"]);
  });
});

describe("each door has its own prize", () => {
  const won = { grantedAt: "x", ceremonyAt: "x" };
  const state = (over: object) => ({ prizes: {}, ...over }) as unknown as BonusState;
  it("never plays for the prize the other door plays for", () => {
    expect(doorPrize(state({}), "spelling")).toBe("game:sea-battle");
    expect(doorPrize(state({ prizes: { "game:chess": won } }), "spelling")).toBe("game:air-hockey");
    expect(doorPrize(state({ prizes: { "game:chess": won, "game:sea-battle": won } }), "spelling")).toBe("game:space-invaders-3d");
    expect(doorPrize(state({ prizes: { "game:chess": won, "game:sea-battle": won, "game:space-invaders-3d": won } }), "spelling")).toBeNull();
    const held = state({ prizes: { "game:chess": won, "game:air-hockey": won, "game:space-invaders-3d": won }, doorPrizes: { spelling: "game:sea-battle" } });
    expect(doorPrize(held, "spelling")).toBe("game:sea-battle");
    expect(prizeLocked(held)).toBe(true); expect(nextPrize(held)).toBe("game:space-invaders-3d");
    const free = state({ prizes: { "game:chess": won }, doorPrizes: { spelling: "game:sea-battle" } });
    expect(prizeLocked(free)).toBe(false); expect(nextPrize(free)).toBe("game:air-hockey");
  });
});
