import { describe, expect, it } from "vitest";
import { bonusPhase, PRIZES, prizeLocked, runCheckpoint, type BonusState, type CheckRecord } from "./bonusPhase";
import { practiceOpen, testWait, type FinishedSet } from "./practiceLoop";
import { startRetention } from "./retention";
import { closeLoop } from "./tutorDoor";
import { openEarly } from "./openChallengeEarly";
import { bonusBoardEventText } from "./bonusCompanion";

/**
 * TUTOR-04 lab invariant (human catch, 2026-12-20). A child filled all 5 bars and kept practising, because her tutor door
 * still glowed: practice could no longer bring the prize closer, and nothing said so. Her parent caught it by watching.
 * The log held it (bar=meter-already-full, twice) but nothing treats that as a fault. The lab missed it because every
 * test asked "may she practise?" and none asked "what does she believe if she keeps tapping?".
 * Rule: when nothing more can bring the prize closer today, the door sleeps.
 */
process.env.TZ = "America/New_York";
const EVENING = new Date("2026-12-20T01:00:00.000Z"); // 8 pm on the 19th, local
const NEXT_MORNING = new Date("2026-12-20T13:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const check = (checkpoint: CheckRecord["checkpoint"], skill: CheckRecord["skill"], right = 6): CheckRecord => ({ skill, checkpoint, right, total: 10, takenAt: "2026-12-19T15:00:00.000Z", answers: [] });
const set = (n: number): FinishedSet => ({ setId: `s${n}`, skill: "rounding", finishedAt: EVENING.toISOString(), right: 9, total: 10, lit: true, last: { itemId: "x", correct: true } });
const withBars = (bars: number): BonusState => ({
  childId: "child-a", skills: { taught: "rounding", control: "three-digit-subtraction", why: "w", pickedAt: "2026-12-19T15:00:00.000Z" }, cycle: null, plan: null, bonuses: [],
  checks: [check("day0", "rounding"), check("day0", "three-digit-subtraction")],
  practice: { started: bars, sets: Array.from({ length: bars }, (_, i) => set(i + 1)), open: null, carry: [], prompts: {}, reused: 0 },
});
const won = (extra: Partial<BonusState> = {}): BonusState => ({
  childId: "child-a", skills: null, cycle: null, plan: null, bonuses: [], checks: [check("day0", "rounding")], run: 2,
  prizes: Object.fromEntries(PRIZES.map((id) => [id, { grantedAt: EVENING.toISOString(), ceremonyAt: EVENING.toISOString() }])),
  retention: [startRetention({ runId: "r1", skill: "rounding", control: "three-digit-subtraction", passedAt: EVENING.toISOString() })], ...extra,
} as BonusState);

describe("five stars: she is done for today", () => {
  it("practice is open at 4 bars and closed at 5, until the challenge is taken", () => {
    expect(practiceOpen(withBars(4), EVENING)).toBe(true);
    expect(practiceOpen(withBars(5), EVENING)).toBe(false);
    expect(practiceOpen(withBars(5), NEXT_MORNING)).toBe(false);
  });
  it("nothing opens her door the same day, not even a ready lesson or a new one being built; her local midnight does", () => {
    const full = { ...withBars(5), bonuses: [{ bonusId: "b2", builtAt: EVENING.toISOString(), startedAt: null, finishedAt: null }] } as unknown as BonusState;
    expect(bonusPhase(full, EVENING)).toEqual({ phase: "waiting", nextAt: "2026-12-20T05:00:00.000Z" });
    expect(bonusPhase(withBars(5), EVENING).phase).toBe("waiting");
  });
  it("the next day it is the challenge", () => {
    expect(bonusPhase(withBars(5), NEXT_MORNING)).toMatchObject({ phase: "check", kind: "mastery", skill: "rounding" });
  });
});

describe("the owner can open one challenge early (2026-12-20)", () => {
  const fullAt = EVENING.toISOString();
  const early = { ...withBars(5), earlyTest: { fullAt, at: EVENING.toISOString(), by: "owner" as const } };
  it("the same day it is the challenge, and the door does not sleep", () => {
    expect(bonusPhase(early, EVENING)).toMatchObject({ phase: "check", kind: "mastery" });
    expect(practiceOpen(early, EVENING)).toBe(false);
  });
  it("only for the five stars it was given for: never without a full meter, nor for her next five", () => {
    expect(testWait({ ...withBars(4), earlyTest: early.earlyTest }, EVENING)).toBeNull();
    expect(testWait({ ...withBars(5), earlyTest: { ...early.earlyTest, fullAt: "2026-12-18T01:00:00.000Z" } }, EVENING)).toBe("tomorrow");
    expect(testWait(withBars(5), EVENING)).toBe("tomorrow");
  });
  it("the record says the test was the same day, so it is never read as next-day evidence", () => {
    const record = check("mastery-1", "rounding", 9);
    expect(closeLoop(early, record, EVENING).state.loops![0]!.sameDay).toBe(true);
    expect(closeLoop(withBars(5), record, NEXT_MORNING).state.loops![0]!.sameDay).toBeUndefined();
  });
  it("opens only a meter that is full and waiting, and changes nothing else", () => {
    const opened = openEarly(withBars(5), EVENING);
    expect(opened).toEqual({ ...withBars(5), earlyTest: { fullAt, at: EVENING.toISOString(), by: "owner" } });
    expect(() => openEarly(withBars(4), EVENING)).toThrow(/not waiting/);
    expect(() => openEarly(won(), EVENING)).toThrow(/not waiting/);
  });
});

describe("after she wins: the door sleeps until there is a new prize", () => {
  it("no practice, no new skill is picked (no paid call), and it rests until her first review (TUTOR-05), then day 30", () => {
    expect(prizeLocked(won())).toBe(true);
    expect(practiceOpen(won(), NEXT_MORNING)).toBe(false);
    expect(bonusPhase(won(), NEXT_MORNING)).toEqual({ phase: "waiting", nextAt: new Date(EVENING.getTime() + 3 * DAY).toISOString() });
    const reviewed = won();
    reviewed.retention = [{ ...reviewed.retention![0]!, reviewDueAt: new Date(EVENING.getTime() + 60 * DAY).toISOString() }];
    expect(bonusPhase(reviewed, NEXT_MORNING)).toEqual({ phase: "waiting", nextAt: new Date(EVENING.getTime() + 30 * DAY).toISOString() });
  });
  it("the day-30 check still opens it; a missed one starts its new round of checks even with the prize won (TUTOR-05 review)", () => {
    expect(bonusPhase(won(), new Date(EVENING.getTime() + 30 * DAY))).toMatchObject({ phase: "check", kind: "retention" });
    const missed = won();
    missed.retention = [{ ...missed.retention![0]!, round: 2 }];
    missed.checks = [...missed.checks, ...(["retain30", "retain60"] as const).map((cp) => check(runCheckpoint(cp, "r1"), "three-digit-subtraction"))];
    expect(bonusPhase(missed, new Date(EVENING.getTime() + 90 * DAY))).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain30@r1.2" });
  });
  it("another prize in her collection does not lock it, and urgent homework help still opens", () => {
    expect(prizeLocked(won({ prizes: { "game:other": { grantedAt: "x", ceremonyAt: "x" } } }))).toBe(false);
    expect(prizeLocked(won({ focus: { homeworkId: "h" } } as unknown as Partial<BonusState>))).toBe(false);
  });
});

describe("her companion is told only what is true", () => {
  const told = (moment: string) => bonusBoardEventText({ moment, prize: "Chess", filled: 5, total: 5 })!;
  it("a full meter: no more practice today, the challenge is next", () => {
    expect(told("wrapped")).toMatch(/done for today/i);
    expect(told("wrapped")).not.toMatch(/stays open/i);
  });
  it("the win: she can play it now, later on a call, and the door sleeps until a new prize", () => {
    expect(told("unlock")).toMatch(/Play button/);
    expect(told("unlock")).toMatch(/FaceTime/);
  });
});
