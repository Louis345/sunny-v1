import { describe, expect, it } from "vitest";
import type { BonusRecord, BonusState } from "./bonusPhase";
import { answerSet, mathStars, METER_BARS, openSet, practiceOf, prizeMeter, testWait, type FinishedSet } from "./practiceLoop";
import { bonusBoardEventText } from "./bonusCompanion";

/**
 * Credit she earned (owner, 2026-12-23: the stars reward coming back and working; only the test says whether it was
 * learned). Lab invariant: a child worked through a lesson that was then replaced, and her road showed nothing. A human
 * caught it; the log said the lesson was set aside and the lab only looked at finished work. Every child here is invented.
 */
const at = (day: number, hour = 15) => `2026-12-${String(day).padStart(2, "0")}T${hour}:00:00.000Z`;
const now = new Date(at(12, 18));
const set = (n: number, right: number, more: Partial<FinishedSet> = {}): FinishedSet => ({ setId: `s${n}`, skill: "rounding", finishedAt: at(n), right, total: 10, overall: { right, total: 10 }, lit: right >= 7, last: { itemId: `s${n}:10`, correct: true }, ...more });
const lesson = (bonusId: string, more: Partial<BonusRecord> = {}): BonusRecord => ({ bonusId, builtAt: at(2), startedAt: at(2), finishedAt: null, costUsd: 1, ...more });
const child = (sets: FinishedSet[], bonuses: BonusRecord[] = [], more: Partial<BonusState> = {}): BonusState => ({
  childId: "child-a", skills: { taught: "rounding", why: "w", pickedAt: at(1) }, plan: null, bonuses,
  checks: [{ skill: "rounding", checkpoint: "day0", right: 3, total: 10, takenAt: at(1), answers: [] }],
  cycle: { childId: "child-a", taughtSkill: "rounding", plannedBonuses: 3, prizeId: "game:chess", startedAt: at(2), finished: [] },
  practice: { ...practiceOf({} as BonusState), started: sets.length, sets }, ...more,
});
const meter = (state: BonusState) => prizeMeter(state, now, false);

describe("right answers fill her next star and stay there", () => {
  it("a hard set still moves her closer, and the next one starts from there", () => {
    expect(meter(child([set(3, 5)]))).toMatchObject({ filled: 0, part: 0.71 });
    expect(meter(child([set(3, 5), set(4, 4)]))).toMatchObject({ filled: 1, part: 0.29 }); // 9 right on two days: one star, two left over
  });
  it("a set with 7 right lights its own star and leaves what she had", () => {
    expect(meter(child([set(3, 3), set(4, 9)]))).toMatchObject({ filled: 1, part: 0.43 });
  });
  it("racing through with almost everything wrong earns almost nothing", () => {
    const raced = child([set(3, 1), set(4, 2), set(5, 0), set(6, 1)]);
    expect(meter(raced)).toMatchObject({ filled: 0, part: 0.57 });
    expect(testWait(raced, now)).toBeNull();
  });
  it("nothing right is nothing filled, and a review visit is not part of it", () => {
    expect(meter(child([]))).toEqual({ filled: 0, total: METER_BARS, unlocked: false, wrapped: false, spots: { right: 0, of: 7 } });
    expect(meter(child([set(3, 3, { reviewOnly: true })]))).not.toHaveProperty("part");
  });
  it("the set that fills the star is the one that lights it, once", () => {
    let state = child([set(3, 6)]);
    state = openSet(state, now).state;
    let last = null as ReturnType<typeof answerSet> | null;
    for (let i = 0; i < 10; i++) {
      const open = state.practice!.open!, item = open.items[i]!;
      last = answerSet(state, { setId: open.setId, itemId: item.id, response: i === 0 ? String(item.answer) : "999999" }, now);
      if (!last.ok) throw new Error(last.error);
      state = last.state;
      if (i < 9) expect(meter(state)).toMatchObject({ filled: 0, part: 0.86 }); // never drawn full before it is lit
    }
    expect(last).toMatchObject({ finished: true, lit: true });
    expect(mathStars(state, now).filled).toBe(1);
    expect(meter(state)).not.toHaveProperty("part");
  });
});

describe("a lesson counts before it is finished", () => {
  it("its right answers fill the star as she goes, and finishing it lights the star", () => {
    expect(meter(child([], [lesson("b1", { right: 8 })]))).toMatchObject({ filled: 0, part: 0.38 });
    const open = child([], [lesson("b1", { right: 8, finishedAt: at(3) })]);
    const done = { ...open, cycle: { ...open.cycle!, finished: [{ bonusId: "b1", finishedAt: at(3), score: { right: 8, total: 11 } }] } };
    expect(meter(done)).toEqual({ filled: 1, total: METER_BARS, unlocked: false, wrapped: false, spots: { right: 0, of: 7 } });
  });
  it("a lesson that was put away keeps what she earned in it", () => {
    expect(meter(child([], [lesson("b1", { right: 8, setAsideAt: at(3) }), lesson("b2", { builtAt: at(3), startedAt: null })]))).toMatchObject({ filled: 0, part: 0.38 });
  });
  it("an unfinished lesson never lights a star by itself, however long it was", () => {
    expect(meter(child([], [lesson("b1", { right: 90, setAsideAt: at(3) })]))).toMatchObject({ filled: 0, part: 0.86 });
  });
  it("credit from before her last test does not come along", () => {
    expect(meter(child([], [lesson("b1", { right: 8, builtAt: at(1), setAsideAt: at(2) })]))).not.toHaveProperty("part");
  });
  it("credit put away later never lights a star back in time", () => {
    expect(meter(child([set(3, 6)], [lesson("b1", { right: 9, setAsideAt: at(5) })]))).toMatchObject({ filled: 0, part: 0.86 });
  });
});

describe("the last star after a not-yet waits for the lesson", () => {
  const owed = (bonuses: BonusRecord[]) => child([3, 4, 5, 6].map((n) => set(n, 8)).concat(set(7, 5)), bonuses, { loops: [{ skill: "rounding", loop: 1, why: "w", startedAt: at(1), endedAt: at(2), outcome: "not-yet", test: { checkpoint: "mastery-1", right: 4, total: 10, nearRight: 3, nearTotal: 6, farRight: 1, farTotal: 4 }, bets: [], items: [] }] });
  it("practice does not look as if it fills it; the lesson does", () => {
    expect(meter(owed([lesson("b2", { startedAt: null })]))).toEqual({ filled: 4, total: METER_BARS, unlocked: false, wrapped: false, needsLesson: true });
    expect(meter(owed([lesson("b2", { right: 6, startedAt: at(12) })]))).toMatchObject({ filled: 4, part: 0.29 });
  });
});

it("her companion hears that a star is partly filled, as a fact", () => {
  expect(bonusBoardEventText({ moment: "progress", prize: "Chess", filled: 0, total: 5, part: 0.38 })).toMatch(/next bar is partly filled/);
  expect(bonusBoardEventText({ moment: "progress", prize: "Chess", filled: 0, total: 5 })).not.toMatch(/partly/);
});
