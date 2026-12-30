import { describe, expect, it } from "vitest";
import { factKey } from "./blindCheck";
import { proofCheck, proofScoreboard, proofVerdict, renderProofScoreboard, type LessonProof } from "./classroomProof";

const answers = (same: boolean[], different: boolean[]) => [
  ...same.map((correct) => ({ way: "same" as const, correct })), ...different.map((correct) => ({ way: "different" as const, correct })),
];
const T = true, F = false;
const lesson = (over: Partial<LessonProof> = {}): LessonProof => ({
  lessonId: "b1", skill: "area-of-rectangles", version: 1, status: "finished", before: { right: 0, total: 10 }, costUsd: 0.5,
  after: answers([T, T, T], [T, T, F]), ...over,
});
const passed = { right: 9, total: 10, passed: true }, missed = { right: 5, total: 10, passed: false };

describe("the check right after a Classroom lesson", () => {
  const check = (over: Partial<Parameters<typeof proofCheck>[0]> = {}) => proofCheck({ childId: "kid", skill: "area-of-rectangles", lessonId: "b1", seen: new Set(), ...over })!;

  it("asks 3 questions the same way as the first check and 3 in a different way", () => {
    const items = check();
    expect(items.map((i) => i.way)).toEqual(["same", "different", "same", "different", "same", "different"]);
    expect(new Set(items.map((i) => i.prompt)).size).toBe(6);
  });

  it("the different ways are rows of tiles, a missing side, and two parts together, each with the true answer", () => {
    // Many lessons, so the arithmetic is checked on many numbers (Law 2: a fixed count).
    for (let n = 0; n < 60; n++) {
      const [rows, side, parts] = check({ lessonId: `b${n}` }).filter((i) => i.way === "different");
      const nums = (i: { prompt: string }) => i.prompt.match(/\d+/g)!.map(Number);
      const r = nums(rows!), s = nums(side!), p = nums(parts!);
      expect(rows!.answer).toBe(r[0]! * r[1]!);
      expect(side!.answer * s[1]!).toBe(s[0]);
      expect(parts!.answer).toBe(p[0]! * p[1]! + p[2]! * p[3]!);
      expect(s).not.toContain(side!.answer); // the question never shows its own answer
      // Multiplying the first two numbers she sees must not solve a missing side or two parts.
      for (const [item, q] of [[side!, s], [parts!, p]] as const) expect(item.answer).not.toBe(q[0]! * q[1]!);
    }
  });

  it("never repeats a fact she has met on a same-way question, and gives the same questions after a restart", () => {
    const first = check();
    const again = check({ seen: new Set(first.map((i) => i.prompt)) });
    const met = new Set(first.map((i) => factKey(i.prompt)));
    for (const item of again) expect(met.has(factKey(item.prompt))).toBe(false);
    expect(check()).toEqual(first);
  });

  it("has no check for a skill with no different-way questions yet, instead of a pretend one", () => {
    expect(proofCheck({ childId: "kid", skill: "elapsed-time", lessonId: "b1", seen: new Set() })).toBeNull();
  });
});

describe("did the lesson work?", () => {
  it.each([
    ["taught, waiting for the later test", lesson(), "taught-so-far"],
    ["right after and on the later test", lesson({ nextTest: passed }), "worked"],
    ["right after, but gone on the later test", lesson({ nextTest: missed }), "did-not-hold"],
    ["not right after, waiting", lesson({ after: answers([F, F, T], [F, F, F]) }), "did-not-teach"],
    ["not right after, though a later test passed: practice gets the credit", lesson({ after: answers([F, F, T], [F, F, F]), nextTest: passed }), "practice-did-it"],
    ["not right after and not later", lesson({ after: answers([F, F, T], [F, F, F]), nextTest: missed }), "did-not-teach"],
    ["only the questions she was taught: memorized, no transfer", lesson({ after: answers([T, T, T], [T, F, F]) }), "no-transfer"],
    ["no transfer, though a later test of the same kind passed", lesson({ after: answers([T, T, T], [F, F, F]), nextTest: passed }), "no-transfer"],
    ["the lesson broke", lesson({ status: "broken", after: [] }), "cannot-tell"],
    ["she left before the check was done", lesson({ after: answers([T, T], [T]) }), "cannot-tell"],
    ["she could already do it", lesson({ before: { right: 8, total: 10 } }), "cannot-tell"],
    ["still in the lesson", lesson({ status: "ready", after: [] }), "not-measured-yet"],
    ["finished, check not taken", lesson({ after: [] }), "not-measured-yet"],
  ] as const)("%s", (_name, row, expected) => { expect(proofVerdict(row)).toBe(expected); });

  it("does not count an answer she got help with as hers", () => {
    const helped = answers([T, T, T], [T, T, F]).map((a) => ({ ...a, helped: true }));
    expect(proofVerdict(lesson({ after: helped, nextTest: passed }))).toBe("cannot-tell");
  });

  it("day 30 and day 60 say whether it lasted, and a miss takes the word worked away", () => {
    expect(proofVerdict(lesson({ nextTest: passed, day30: passed }))).toBe("worked");
    expect(proofVerdict(lesson({ nextTest: passed, day30: missed }))).toBe("did-not-last");
    expect(proofVerdict(lesson({ nextTest: passed, day30: passed, day60: missed }))).toBe("did-not-last");
  });
});

describe("is the Classroom worth keeping?", () => {
  const on = (skill: LessonProof["skill"], over: Partial<LessonProof> = {}) => lesson({ skill, lessonId: `x-${skill}`, ...over });
  const fail = { after: answers([F, F, F], [F, F, F]) };

  it("says it is too early below 3 measured skills", () => {
    expect(proofScoreboard([on("area-of-rectangles", { nextTest: passed }), on("elapsed-time", { nextTest: passed })]).decision).toBe("too-early");
  });

  it("keeps it when more than half of the measured skills worked", () => {
    const board = proofScoreboard([on("area-of-rectangles", { nextTest: passed }), on("elapsed-time", { nextTest: passed }), on("rounding", fail)]);
    expect(board).toMatchObject({ measured: 3, worked: 2, decision: "keep" });
  });

  it("turns it off when none of 3 measured skills worked, and asks the owner in between", () => {
    expect(proofScoreboard([on("area-of-rectangles", fail), on("elapsed-time", fail), on("rounding", fail)]).decision).toBe("turn-off");
    expect(proofScoreboard([on("area-of-rectangles", { nextTest: passed }), on("elapsed-time", fail), on("rounding", fail)]).decision).toBe("owner-decides");
  });

  it("counts a skill once, by its newest measured version, but adds up what every version cost", () => {
    const board = proofScoreboard([on("area-of-rectangles", fail), on("area-of-rectangles", { version: 2, nextTest: passed }), on("area-of-rectangles", { version: 3, status: "ready", after: [] })]);
    expect(board).toMatchObject({ measured: 1, worked: 1, costUsd: 1.5 });
  });

  it("a skill that is only taught so far is waiting, not a success", () => {
    expect(proofScoreboard([on("area-of-rectangles")])).toMatchObject({ measured: 0, worked: 0, waiting: 1 });
  });

  it("keeps two children apart: the same skill is measured once for each", () => {
    const rows = [on("area-of-rectangles", { childId: "a", nextTest: passed }), on("area-of-rectangles", { childId: "b", ...fail })];
    expect(proofScoreboard(rows)).toMatchObject({ measured: 2, worked: 1 });
  });

  it("prints before, right after, later and the verdict in plain words", () => {
    const text = renderProofScoreboard([on("area-of-rectangles", { nextTest: passed })]);
    expect(text).toContain("0/10");
    expect(text).toContain("same way 3/3, different way 2/3");
    expect(text).toContain("9/10");
    expect(text).toContain("It worked");
    expect(text).toContain("Too early to say");
  });
});

describe("rounding, asked a different way", () => {
  it("six new questions, three of them different, with the right answers and none she has met", () => {
    for (let n = 0; n < 200; n++) {
      const items = proofCheck({ childId: `kid-${n}`, skill: "rounding", lessonId: "b1", seen: new Set() })!;
      expect(items.map((i) => i.way)).toEqual(["same", "different", "same", "different", "same", "different"]);
      expect(new Set(items.map((i) => i.prompt)).size).toBe(6);
      const [smallest, half, moved] = items.filter((i) => i.way === "different").map((i) => ({ ...i, numbers: i.prompt.match(/\d+/g)!.map(Number) }));
      const toTen = (x: number) => Math.floor((x + 5) / 10) * 10;
      expect(toTen(smallest!.answer)).toBe(smallest!.numbers[0]);
      expect(toTen(smallest!.answer - 1)).not.toBe(smallest!.numbers[0]);
      expect(half!.answer * 2).toBe(half!.numbers[0]! + half!.numbers[1]!);
      expect(Math.abs(toTen(moved!.numbers[0]!) - moved!.numbers[0]!)).toBe(moved!.answer);
    }
  });
});
