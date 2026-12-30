import { describe, expect, it } from "vitest";
import type { BonusRecord, BonusState } from "./bonusPhase";
import { mathStars, practiceOf, practiceOpen, prizeMeter, testWait, type FinishedSet } from "./practiceLoop";
import { DOOR_SUBJECTS, doorMeter } from "./practiceDoor";
import { lightOff } from "./doorStars";
import { familyDay } from "../utils/familyCalendar";
import { bonusBoardEventText } from "./bonusCompanion";
import { describeScreenForCompanion, normalizeScreenReport } from "../server/screenReport";

/**
 * One star a day behind the math door too (owner, 2026-12-27; spelling had it from 12/24). Lab invariant: a child who had
 * just earned her star went on for the next ones until she was worn out, because the door stayed lit and every set paid.
 * A person saw it; the log showed only stars lighting as the rule said, and the lab tested that rule, never what a child
 * would do with it. Every child here is invented.
 */
const at = (day: number, hour = 15) => new Date(2027, 0, day, hour).toISOString();
const set = (n: number, day: number, hour: number, right = 8, more: Partial<FinishedSet> = {}): FinishedSet => ({ setId: `s${n}`, skill: "rounding", finishedAt: at(day, hour), right, total: 10, overall: { right, total: 10 }, lit: right >= 7, last: { itemId: `s${n}:10`, correct: true }, ...more });
const child = (sets: FinishedSet[], finished: string[] = [], bonuses: BonusRecord[] = []): BonusState => ({
  childId: "child-a", skills: { taught: "rounding", why: "w", pickedAt: at(1) }, plan: null, bonuses,
  checks: [{ skill: "rounding", checkpoint: "day0", right: 3, total: 10, takenAt: at(1), answers: [] }],
  cycle: { childId: "child-a", taughtSkill: "rounding", plannedBonuses: 3, prizeId: "game:chess", startedAt: at(1), finished: finished.map((finishedAt, i) => ({ bonusId: `b${i}`, finishedAt, score: { right: 8, total: 10 } })) },
  practice: { ...practiceOf({} as BonusState), started: sets.length, sets },
});
const meter = (state: BonusState, now: string) => prizeMeter(state, new Date(now), false);

/**
 * The owner's rules, run on every door there is. A new subject joins DOOR_SUBJECTS and is checked here with no new test.
 * Each door is given the same good work (7 right) at the same moments; only the shape of its records differs.
 */
type Door = { name: string; stars: (work: string[], now: string) => ReturnType<typeof doorMeter> };
const DOORS: Door[] = [
  { name: "math", stars: (work, now) => mathStars(child(work.map((finishedAt, i) => ({ ...set(i, 1, 1, 7), finishedAt }))), new Date(now)) },
  ...DOOR_SUBJECTS.map((subject) => ({ name: subject, stars: (work: string[], now: string) => doorMeter({ subject, chart: [], today: familyDay(now), events: work.flatMap((when) => Array.from({ length: 7 }, () => ({ type: "practice_set_answer", skill: subject, correct: true, at: when }))) }) })),
];

describe.each(DOORS)("the rules every door keeps: $name", ({ stars }) => {
  const spree = [9, 10, 11, 12, 13, 14].map((hour) => at(5, hour)), week = [5, 6, 7, 8, 9].map((day) => at(day));
  it("a day lights one star however much she does, and nothing piles up for tomorrow", () => {
    expect(stars(spree, at(5, 20))).toMatchObject({ filled: 1, part: 0, earned: true, ready: false });
    expect(stars(spree, at(6))).toMatchObject({ filled: 1, part: 0, earned: false });
  });
  it("the light says the truth: off once today's star is lit, on again tomorrow", () => {
    expect(lightOff(stars([at(5)], at(5, 20)), new Date(at(5, 20)))).toMatchObject({ again: true, door: { state: "sleeping" } });
    expect(lightOff(stars([at(5)], at(6)), new Date(at(6)))).toEqual({});
  });
  it("five days are five stars, and the challenge opens on a later day", () => {
    expect(stars(week, at(9, 20))).toMatchObject({ filled: 5, wrapped: true, ready: false });
    expect(stars(week, at(10))).toMatchObject({ filled: 5, wrapped: false, ready: true });
  });
});

describe("the math door's own records", () => {
  it("lights one star however many good sets she does in a day, and nothing piles up for tomorrow", () => {
    const spree = child([1, 2, 3, 4, 5, 6].map((n) => set(n, 5, 9 + n)));
    expect(meter(spree, at(5, 20))).toEqual({ filled: 1, total: 5, unlocked: false, wrapped: false });
    expect(testWait(spree, new Date(at(6)))).toBeNull();
  });
  it("a lesson and a set on the same day are one star too, whichever came first", () => {
    expect(meter(child([set(1, 5, 16)], [at(5, 15)]), at(5, 20)).filled).toBe(1);
    expect(meter(child([set(1, 5, 14)], [at(5, 15)]), at(5, 20)).filled).toBe(1);
  });
  it("low sets still add up to the day's star, then stop", () => {
    expect(meter(child([set(1, 5, 14, 4), set(2, 5, 15, 5)]), at(5, 20))).toEqual({ filled: 1, total: 5, unlocked: false, wrapped: false });
    expect(meter(child([set(1, 5, 14, 4), set(2, 5, 15, 5), set(3, 5, 16, 6)]), at(5, 20))).toEqual({ filled: 1, total: 5, unlocked: false, wrapped: false });
  });
  it("five days are five stars, and the challenge opens the day after", () => {
    const week = child([5, 6, 7, 8, 9].map((day, i) => set(i, day, 15)));
    expect(mathStars(week).filled).toBe(5);
    expect(testWait(week, new Date(at(9, 20)))).toBe("tomorrow");
    expect(testWait(week, new Date(at(10)))).toBe("open");
  });
  it("stars from before the rule stay", () => {
    const old = [1, 2, 3].map((n) => ({ ...set(n, 5, 10 + n), finishedAt: new Date(2026, 11, 20, 10 + n).toISOString() }));
    expect(meter({ ...child(old), cycle: { ...child(old).cycle!, startedAt: new Date(2026, 11, 19).toISOString() } }, at(5)).filled).toBe(3);
  });
  it("knows today's star is lit, keeps practice open, and forgets it tomorrow", () => {
    const state = child([set(1, 5, 14)]);
    expect(mathStars(state, new Date(at(5, 20))).earned).toBe(true);
    expect(practiceOpen(state, new Date(at(5, 20)))).toBe(true);
    expect(mathStars(state, new Date(at(6))).earned).toBe(false);
    expect(mathStars(child([set(1, 5, 14, 3)]), new Date(at(5, 20))).earned).toBe(false);
  });
});

it("her companion can say why the light is off, for both doors", () => {
  const report = normalizeScreenReport({ screen: "hallway", tutor: { stage: "door", door: "sleeping", light: "earned", spellingDoor: "glowing" } });
  const said = describeScreenForCompanion({ report, boards: {} as never, activityContext: "", activityNodeId: undefined });
  expect(said).toMatch(/Her tutor door is there too: its light is off because she already lit today's star/);
  for (const door of [undefined, "spelling"]) expect(bonusBoardEventText({ moment: "bar", door, prize: "Kite", filled: 1, total: 5 })).toMatch(/at most one star a day/);
});
