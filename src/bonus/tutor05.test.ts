import { describe, expect, it } from "vitest";
import { bonusPhase, bonusSkills, PRIZES, type BonusState, type CheckRecord } from "./bonusPhase";
import { answerSet, openSet, practiceOpen } from "./practiceLoop";
import { retentionDue, startRetention } from "./retention";
import { checkPrompts, closeLoop, renderTutorDoorReport, tutorDoorReport, tutorMenu, withPick } from "./tutorDoor";

/**
 * TUTOR-05 (docs/tickets/session-2026-12-21/TUTOR-05-prove-it-lasts.md). Lab invariants from a four-model review of the
 * live tutor door (human question, 2026-12-21: "what is the tutor for?"):
 * - A child was given a cold check on a skill the code would never let the tutor teach (the untaught comparison), and was
 *   due about four more. Logs showed the checks as ordinary `[check] [graded]` lines; no invariant asked "can this skill
 *   ever be taught?". The lab missed it because every test checked the experiment, none checked the child's next step.
 * - A child who won the prize had her 3-day review paused: reviews ride inside practice sets, and the won prize closes
 *   practice. Nothing logged a missed review; the lab only asked "may she practise?".
 */
const DAY = 24 * 60 * 60 * 1000;
const PASS = new Date("2026-12-21T13:00:00.000Z");
const at = (days: number) => new Date(PASS.getTime() + days * DAY);
const check = (skill: CheckRecord["skill"], checkpoint: CheckRecord["checkpoint"], right = 6, takenAt = at(-2).toISOString()): CheckRecord => ({ skill, checkpoint, right, total: 10, takenAt, answers: [] });

const teaching = (): BonusState => ({
  childId: "child-a",
  skills: { taught: "rounding", control: "three-digit-subtraction", why: "w", pickedAt: at(-10).toISOString() },
  cycle: { childId: "child-a", taughtSkill: "rounding", controlSkill: "three-digit-subtraction", plannedBonuses: 3, prizeId: PRIZES[0], startedAt: at(-10).toISOString(), finished: [{ bonusId: "b1", finishedAt: at(-10).toISOString(), score: { right: 1, total: 4 } }] },
  plan: { plannedBonuses: 3, spacingDays: [0, 30, 60], why: "w", expectedScore: 5, decidedAt: at(-10).toISOString() },
  checks: [check("rounding", "day0"), check("three-digit-subtraction", "day0")],
  bonuses: [{ bonusId: "b1", builtAt: at(-10).toISOString(), startedAt: at(-10).toISOString(), finishedAt: at(-10).toISOString(), costUsd: 1 }],
});

const won = (extra: Partial<BonusState> = {}): BonusState => ({
  childId: "child-b", skills: null, cycle: null, plan: null, bonuses: [], run: 2,
  checks: [check("elapsed-time", "day0"), check("area-of-rectangles", "day0", 0), check("elapsed-time", "mastery-1", 10, PASS.toISOString())],
  prizes: Object.fromEntries(PRIZES.map((id) => [id, { grantedAt: PASS.toISOString(), ceremonyAt: PASS.toISOString() }])),
  retention: [startRetention({ runId: "r1", skill: "elapsed-time", control: "area-of-rectangles", passedAt: PASS.toISOString() })],
  ...extra,
});

describe("the right next step: nothing is forever untaught", () => {
  it("the old comparison skill is on the tutor's menu", () => {
    expect(tutorMenu(teaching())).toContain("three-digit-subtraction");
    expect(tutorMenu(won())).toContain("area-of-rectangles");
  });
  it("no further cold check is given on the old comparison skill: only the taught skill's", () => {
    const taughtTaken = { ...teaching(), checks: [...teaching().checks, ...(["day7", "day14", "day30"] as const).map((cp) => check("rounding", cp))] };
    for (const days of [8, 15, 31, 61]) expect(bonusPhase(taughtTaken, at(days)).phase, `day ${days}`).not.toBe("check");
    // Each due day-30/60 check is on the taught skill; none is ever on the old comparison skill.
    expect(retentionDue(won(), at(30))).toMatchObject({ skill: "elapsed-time", checkpoint: "retain30" });
    const after30 = { ...won(), checks: [...won().checks, check("elapsed-time", "retain30", 10, at(30).toISOString())] };
    expect(retentionDue(after30, at(31))).toBeNull();
    expect(retentionDue(after30, at(60))).toMatchObject({ skill: "elapsed-time", checkpoint: "retain60" });
  });
  it("a new pick has no comparison skill, and its run closes without one", () => {
    const picked = withPick(won({ prizes: {} }), { taught: "area-of-rectangles", why: "she has not learned it", pickedAt: at(1).toISOString() });
    expect(bonusSkills(picked)).toEqual({ taught: "area-of-rectangles" });
    const record = check("area-of-rectangles", "mastery-1@r2", 9, at(5).toISOString());
    record.answers = Array.from({ length: 10 }, (_, i) => ({ itemId: `x${i}`, response: "1", correct: i < 9, transfer: i < 6 ? "near" as const : "far" as const }));
    const closed = closeLoop({ ...picked, checks: [...picked.checks, check("area-of-rectangles", "day0@r2", 0)] }, record, at(5));
    expect(closed.outcome).toBe("passed");
    expect(closed.state.retention!.at(-1)).toMatchObject({ skill: "area-of-rectangles" });
    expect(closed.state.retention!.at(-1)!.control).toBeUndefined();
  });
  it("the report shows before, after and day 30 for a skill taught with no comparison", () => {
    const passed = withPick(won({ prizes: {} }), { taught: "area-of-rectangles", why: "w", pickedAt: at(1).toISOString() });
    const state: BonusState = {
      ...passed, skills: null, run: 3,
      checks: [...passed.checks, check("area-of-rectangles", "day0@r2", 0), check("area-of-rectangles", "retain30@r2", 8)],
      retention: [...passed.retention!, startRetention({ runId: "r2", skill: "area-of-rectangles", passedAt: at(5).toISOString() })],
    };
    state.loops = [{ runId: "r2", skill: "area-of-rectangles", loop: 1, why: "w", startedAt: at(1).toISOString(), endedAt: at(5).toISOString(), outcome: "passed", test: { checkpoint: "mastery-1@r2", right: 9, total: 10, nearRight: 6, nearTotal: 6, farRight: 3, farTotal: 4 }, bets: [], items: [] }] as unknown as BonusState["loops"];
    const report = tutorDoorReport(state);
    expect(report.retention.at(-1)).toMatchObject({ before: { right: 0, total: 10 }, passedTest: { right: 9, total: 10 } });
    expect(report.retention.at(-1)!.day30).toMatchObject({ before: 0, taught: 8, gain: 8 });
    expect(renderTutorDoorReport(report)).toMatch(/Before teaching 0\/10; passed 9\/10/);
    expect(renderTutorDoorReport(report)).toMatch(/area-of-rectangles.*before teaching 0\/10.*day 30 8\/10/s);
  });
});

describe("a before and after you can trust", () => {
  it("what she saw on a check is the questions saved with her answers, not a regenerated guess", () => {
    const record = check("elapsed-time", "day0");
    record.answers = [{ itemId: "elapsed-time:day0:1", response: "20", correct: true, prompt: "From 3:10 to 3:30 is how many minutes?", transfer: "near" }];
    const state = { ...won(), checks: [record] };
    expect(checkPrompts(state, "elapsed-time")).toEqual(["From 3:10 to 3:30 is how many minutes?"]);
  });
});

describe("reviews that stop the skill from fading", () => {
  it("with her prize won and a review due, the door opens for a 3-question review and nothing else", () => {
    expect(practiceOpen(won(), at(1))).toBe(false);
    expect(practiceOpen(won(), at(4))).toBe(true);
    const opened = openSet(won(), at(4)).state;
    expect(opened.practice!.open).toMatchObject({ skill: "elapsed-time", slots: [0, 3, 6], review: { skill: "elapsed-time", at: [0, 1, 2] } });
    let state = opened;
    for (let i = 0; i < 3; i++) {
      const item = state.practice!.open!.items[i]!;
      const out = answerSet(state, { setId: state.practice!.open!.setId, itemId: item.id, response: String(item.answer) }, at(4));
      if (!out.ok) throw new Error(out.error);
      state = out.state;
      expect(out.finished).toBe(i === 2);
      if (out.finished) {
        expect(out.lit).toBe(false);
        expect(out.review?.row).toMatchObject({ right: 3, total: 3 });
      }
    }
    expect(state.retention![0]!.reviews).toHaveLength(1);
    expect(state.retention![0]!.waitDays).toBe(11);
    expect(practiceOpen(state, at(4))).toBe(false);
  });
  it("the sleeping door says when the next review is, not only the day-30 check", () => {
    expect(bonusPhase(won(), at(1))).toEqual({ phase: "waiting", nextAt: at(4).toISOString() });
  });
});
