import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeSM2, freshTrack, reviewSchedule, SM2_DEFAULTS } from "../algorithms/spacedRepetition";
import { familyDay } from "../utils/familyCalendar";
import { wordsDue } from "../engine/wordsDue";
import { reviewDue, settleReview, startRetention } from "./retention";
import type { BonusState } from "./bonusPhase";

/**
 * One spacing engine for homework, spelling and math (owner, 2026-12-27). Lab invariant: a word right on three days in a
 * row was called kept for a month, and three right answers in one evening counted as three spaced reviews. A person asked
 * how mastery could be spaced if it can be crammed; no log compared a review with its due day, and no test crammed.
 */
process.env.SUNNY_FAMILY_TIME_ZONE = "America/New_York";
const day = (n: number) => new Date(Date.UTC(2027, 0, n)).toISOString().slice(0, 10);
const at = (n: number, hour = 15) => new Date(Date.UTC(2027, 0, n, hour)).toISOString();
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("the wait grows only when she remembers after waiting", () => {
  it("cramming in one evening is one review, whoever asks", () => {
    vi.setSystemTime(new Date(at(1)));
    let track = computeSM2(freshTrack(day(1)), 5, SM2_DEFAULTS, familyDay(new Date()));
    for (let i = 0; i < 5; i++) track = computeSM2(track, 5, SM2_DEFAULTS, familyDay(new Date()));
    expect(track).toMatchObject({ interval: 1, repetition: 1, mastered: false, nextReviewDate: day(2) });
  });
  it("an evening is still that day for the family, not tomorrow", () => {
    vi.setSystemTime(new Date("2027-01-03T01:30:00.000Z")); // 8:30 pm on the 2nd
    expect(computeSM2(freshTrack(day(1)), 5, SM2_DEFAULTS, familyDay(new Date())).nextReviewDate).toBe(day(3));
  });
  it("right each time it is due: the wait grows, and it is kept only after a wait of more than three weeks", () => {
    const tries = [{ day: day(1), correct: false }], waits: number[] = [];
    for (let i = 0; i < 12 && !reviewSchedule(tries).kept; i++) { const next = reviewSchedule(tries); waits.push(next.wait); tries.push({ day: next.dueOn!, correct: true }); }
    expect(waits.at(-1)).toBeGreaterThan(21);
    expect(waits).toEqual([...waits].sort((a, b) => a - b));
  });
  it("a miss brings it back the next day", () => {
    expect(reviewSchedule([{ day: day(1), correct: true }, { day: day(2), correct: true }, { day: day(6), correct: false }])).toMatchObject({ dueOn: day(7), kept: false });
  });
});

describe("both doors ask that engine", () => {
  it("spelling: three days in a row is not kept", () => {
    const rows = [1, 2, 3, 4].map((n) => ({ word: "blarp", at: at(n), correct: n > 1, alone: true }));
    const { kept, nextOn } = wordsDue(rows, day(4), "spelling"), engine = reviewSchedule([1, 2, 3, 4].map((n) => ({ day: day(n), correct: n > 1 })));
    expect(kept).toEqual([]); expect(nextOn).toBe(engine.dueOn);
  });
  it("math: a passed skill's reviews get longer waits, and a miss brings it back soon", () => {
    let state = { childId: "child-a", retention: [startRetention({ runId: "r1", skill: "rounding", passedAt: at(1) })] } as unknown as BonusState;
    const review = (correct: boolean) => {
      const due = state.retention![0]!, now = new Date(due.reviewDueAt);
      expect(reviewDue(state, now)).not.toBeNull();
      const out = settleReview(state, { runId: "r1", id: "x", setId: "s", answers: [1, 2, 3].map(() => ({ prompt: "p", response: "1", correct })) }, now);
      state = out.state; return out.waitDays!;
    };
    const first = state.retention![0]!.waitDays, second = review(true), third = review(true);
    expect([first < second, second < third]).toEqual([true, true]);
    expect(review(false)).toBeLessThan(third / 3);
  });
});
