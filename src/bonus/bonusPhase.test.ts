import { describe, expect, it } from "vitest";
import { bonusEnabledFor, bonusPhase, bonusSkills, type BonusState } from "./bonusPhase";

const empty: BonusState = { childId: "demo-child", cycle: null, plan: null, checks: [], bonuses: [] };
const now = new Date("2026-12-09T18:00:00.000Z");
const day = 24 * 60 * 60 * 1000;

const withCycle = (startedAt: Date, extra: Partial<BonusState> = {}): BonusState => ({
  ...empty,
  checks: [
    { skill: "rounding", checkpoint: "day0", right: 3, total: 10, takenAt: startedAt.toISOString(), answers: [] },
    { skill: "three-digit-subtraction", checkpoint: "day0", right: 4, total: 10, takenAt: startedAt.toISOString(), answers: [] },
  ],
  cycle: { childId: "demo-child", taughtSkill: "rounding", controlSkill: "three-digit-subtraction", plannedBonuses: 3, prizeId: "game:chess", startedAt: startedAt.toISOString(), finished: [] },
  plan: { plannedBonuses: 3, spacingDays: [0, 2, 4], why: "w", expectedScore: 7, decidedAt: startedAt.toISOString() },
  ...extra,
});

describe("bonusEnabledFor", () => {
  it("is on only for children listed in SUNNY_BONUS_NODE", () => {
    expect(bonusEnabledFor("child-a", { SUNNY_BONUS_NODE: "child-a,child-b" })).toBe(true);
    expect(bonusEnabledFor("child-b", { SUNNY_BONUS_NODE: " Child-A " })).toBe(false);
    expect(bonusEnabledFor("child-a", {})).toBe(false);
  });
});

describe("bonusPhase", () => {
  it("asks for the day-0 checks first, once her skills are picked", () => {
    const picked: BonusState = { ...empty, skills: { taught: "rounding", control: "three-digit-subtraction", why: "w", pickedAt: now.toISOString() } };
    expect(bonusPhase(picked, now)).toMatchObject({ phase: "check", checkpoint: "day0", skill: "rounding" });
    const half: BonusState = { ...picked, checks: [{ skill: "rounding", checkpoint: "day0", right: 2, total: 10, takenAt: now.toISOString(), answers: [] }] };
    expect(bonusPhase(half, now)).toMatchObject({ phase: "check", checkpoint: "day0", skill: "three-digit-subtraction" });
  });

  it("builds the first bonus once both day-0 checks are in", () => {
    const state: BonusState = { ...withCycle(now), cycle: null, plan: null };
    expect(bonusPhase(state, now).phase).toBe("needs-tutor");
  });

  it("offers a ready bonus when its day has come", () => {
    const state = withCycle(now, { bonuses: [{ bonusId: "b1", builtAt: now.toISOString(), startedAt: null, finishedAt: null, costUsd: 1 }] });
    expect(bonusPhase(state, now)).toMatchObject({ phase: "ready", bonusId: "b1" });
  });

  it("waits until the tutor's next spacing day", () => {
    const start = new Date(now.getTime() - 1 * day);
    const state = withCycle(start, { bonuses: [{ bonusId: "b1", builtAt: start.toISOString(), startedAt: start.toISOString(), finishedAt: start.toISOString(), costUsd: 1 }] });
    state.cycle = { ...state.cycle!, finished: [{ bonusId: "b1", finishedAt: start.toISOString(), score: { right: 5, total: 10 } }] };
    expect(bonusPhase(state, now)).toMatchObject({ phase: "waiting" });
    expect(bonusPhase(state, new Date(start.getTime() + 2 * day))).toMatchObject({ phase: "needs-tutor" });
  });

  it("puts a due checkpoint before anything else", () => {
    const start = new Date(now.getTime() - 8 * day);
    const state = withCycle(start);
    state.cycle = { ...state.cycle!, finished: [{ bonusId: "b1", finishedAt: start.toISOString(), score: { right: 5, total: 10 } }] };
    expect(bonusPhase(state, now)).toMatchObject({ phase: "check", checkpoint: "day7", skill: "rounding" });
  });

  /**
   * Lab invariant (2026-12-19): the day-7 check came due for a child who had not finished one lesson, because every clock
   * started when the tutor planned. Found by reading live state; the logs showed a normal due check, and every lab
   * child took her first lesson the day it was planned.
   */
  describe("the clocks start with teaching, not with the plan", () => {
    const planned = new Date(now.getTime() - 8 * day);
    const lesson = (bonusId: string, at: Date) => ({ bonusId, finishedAt: at.toISOString(), score: { right: 5, total: 10 } });

    it("no day-7 check before her first lesson is finished: the lesson is what is ready", () => {
      const state = withCycle(planned, { bonuses: [{ bonusId: "b1", builtAt: planned.toISOString(), startedAt: null, finishedAt: null, costUsd: 1 }] });
      expect(bonusPhase(state, now)).toEqual({ phase: "ready", bonusId: "b1" });
    });

    it("day 7 is counted from her first finished lesson", () => {
      const state = withCycle(planned);
      state.cycle = { ...state.cycle!, plannedBonuses: 1, finished: [lesson("b1", now)] };
      expect(bonusPhase(state, new Date(now.getTime() + 6.9 * day))).toEqual({ phase: "complete" }); // her one planned lesson is done; practice fills the meter
      expect(bonusPhase(state, new Date(now.getTime() + 7 * day))).toMatchObject({ phase: "check", checkpoint: "day7" });
    });

    it("a late lesson keeps the tutor's gap before the next one, so late lessons never bunch up", () => {
      const state = withCycle(planned);
      state.cycle = { ...state.cycle!, finished: [lesson("b1", now)] };
      expect(bonusPhase(state, now)).toEqual({ phase: "waiting", nextAt: new Date(now.getTime() + 2 * day).toISOString() });
      const late = new Date(now.getTime() + 5 * day);
      state.cycle = { ...state.cycle!, finished: [lesson("b1", now), lesson("b2", late)] };
      expect(bonusPhase(state, late)).toEqual({ phase: "waiting", nextAt: new Date(late.getTime() + 2 * day).toISOString() });
    });
  });

  // TUTOR-01: a full meter no longer is the prize; it opens the mastery test, and the pass is what unlocks it.
  // TUTOR-02: full = 5 bars, and the test opens on a later day than the one the meter filled.
  it("opens the mastery test when the meter is full and no checkpoint is due", () => {
    const start = new Date(now.getTime() - 2 * day);
    const state = withCycle(start);
    state.cycle = { ...state.cycle!, plannedBonuses: 5, finished: ["b1", "b2", "b3", "b4", "b5"].map((bonusId) => ({ bonusId, finishedAt: start.toISOString(), score: { right: 1, total: 10 } })) };
    expect(bonusPhase(state, now)).toEqual({ phase: "check", checkpoint: "mastery-1", skill: "rounding", kind: "mastery" });
  });
});

describe("which skills her checks are on (BONUS-03)", () => {
  const picked = { taught: "division-facts", control: "elapsed-time", why: "from her chart", pickedAt: now.toISOString() } as const;

  it("a new child has no check until the tutor has picked her skills", () => {
    expect(bonusPhase(empty, now)).toEqual({ phase: "needs-tutor" });
    expect(bonusSkills(empty)).toBeNull();
  });

  it("once picked, her day-0 checks are on the taught skill, then the comparison skill", () => {
    const state: BonusState = { ...empty, skills: picked };
    expect(bonusPhase(state, now)).toMatchObject({ phase: "check", checkpoint: "day0", skill: "division-facts" });
    const half: BonusState = { ...state, checks: [{ skill: "division-facts", checkpoint: "day0", right: 2, total: 10, takenAt: now.toISOString(), answers: [] }] };
    expect(bonusPhase(half, now)).toMatchObject({ phase: "check", checkpoint: "day0", skill: "elapsed-time" });
  });

  it("never asks a check on a skill that was not picked", () => {
    const both: BonusState = { ...empty, skills: picked, checks: [
      { skill: "division-facts", checkpoint: "day0", right: 2, total: 10, takenAt: now.toISOString(), answers: [] },
      { skill: "elapsed-time", checkpoint: "day0", right: 2, total: 10, takenAt: now.toISOString(), answers: [] },
    ] };
    expect(bonusPhase(both, now)).toEqual({ phase: "needs-tutor" });
  });

  it("an experiment that already started keeps its skills (no switch partway through)", () => {
    expect(bonusSkills(withCycle(now))).toMatchObject({ taught: "rounding", control: "three-digit-subtraction" });
    const checksOnly: BonusState = { ...withCycle(now), cycle: null, plan: null };
    expect(bonusSkills(checksOnly)).toMatchObject({ taught: "rounding", control: "three-digit-subtraction" });
    const halfOld: BonusState = { ...empty, checks: [{ skill: "rounding", checkpoint: "day0", right: 2, total: 10, takenAt: now.toISOString(), answers: [] }] };
    expect(bonusPhase(halfOld, now)).toMatchObject({ phase: "check", checkpoint: "day0", skill: "three-digit-subtraction" });
  });
});
