import { describe, expect, it } from "vitest";
import { BLIND_CHECK_SKILLS, generateBlindCheck, generateFreshCheck } from "./blindCheck";
import { bonusPhase, bonusSkills, type BonusState, type CheckRecord } from "./bonusPhase";
import {
  checkItems, closeLoop, currentLoop, exhaustedSkills, MASTERY_RULE, masteryCheckpoint, masteryMisses, masteryPassed,
  MAX_LOOPS_PER_SKILL, renderTutorDoorReport, scoreCheck, tutorDoorReport, tutorDoorView, tutorMenu,
} from "./tutorDoor";

/**
 * TUTOR-01 (docs/tickets/session-2026-12-19/TUTOR-01-the-tutor-door.md). Lab invariant: a child whose homework doors were
 * all locked had nothing to do, and the bonus star could not reach her (it only dropped after a finished board stop).
 * Logs showed `[subject-door] [refused]`, which looks correct; no invariant said a hallway offers an open door while
 * review is due. The door below is that invariant's server half; SubjectDoorsGate's test is its kiosk half.
 */
const now = new Date("2026-12-19T18:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const at = (days: number) => new Date(now.getTime() + days * DAY).toISOString();

const day0 = (skill: CheckRecord["skill"], right: number): CheckRecord => ({ skill, checkpoint: "day0", right, total: 10, takenAt: at(0), answers: [] });

function started(extra: Partial<BonusState> = {}): BonusState {
  return {
    childId: "demo-child",
    skills: { taught: "division-facts", control: "elapsed-time", why: "from her chart", pickedAt: at(0) },
    checks: [day0("division-facts", 3), day0("elapsed-time", 4)],
    cycle: { childId: "demo-child", taughtSkill: "division-facts", controlSkill: "elapsed-time", plannedBonuses: 3, prizeId: "game:chess", startedAt: at(0), finished: [] },
    plan: { plannedBonuses: 3, spacingDays: [0, 2, 4], why: "spaced review", expectedScore: 8, decidedAt: at(0) },
    bonuses: [],
    ...extra,
  };
}

function finishedLessons(state: BonusState, ids: string[]): BonusState {
  return {
    ...state,
    bonuses: ids.map((bonusId) => ({ bonusId, builtAt: at(0), startedAt: at(0), finishedAt: at(0), costUsd: 1, bet: { plan: "p", why: "w", expectedScore: 7 } })),
    cycle: { ...state.cycle!, finished: ids.map((bonusId) => ({ bonusId, finishedAt: at(0), score: { right: 1, total: 1 } })) },
  };
}

/** A graded mastery test: `right` right in all, `farRight` of them word problems. */
function masteryRecord(state: BonusState, right: number, farRight: number): CheckRecord {
  const items = checkItems(state, "division-facts", masteryCheckpoint(currentLoop(state)));
  let near = right - farRight;
  let far = farRight;
  const answers = items.map((item) => {
    const correct = item.transfer === "near" ? near-- > 0 : far-- > 0;
    return { itemId: item.id, prompt: item.prompt, transfer: item.transfer, response: correct ? String(item.answer) : "1", correct, answeredAt: at(5) };
  });
  return { skill: "division-facts", checkpoint: masteryCheckpoint(currentLoop(state)), right, total: 10, takenAt: at(5), answers, ...scoreCheck(answers) };
}

describe("the pass rule (code, never the tutor)", () => {
  it("is at least 8 of 10 including at least 3 of the 4 word problems", () => {
    expect(MASTERY_RULE).toEqual({ right: 8, total: 10, wordRight: 3, wordTotal: 4 });
    expect(masteryPassed({ right: 8, farRight: 3 })).toBe(true);
    expect(masteryPassed({ right: 10, farRight: 4 })).toBe(true);
    expect(masteryPassed({ right: 7, farRight: 4 })).toBe(false);
    // A high score on drills alone is not mastery.
    expect(masteryPassed({ right: 8, farRight: 2 })).toBe(false);
  });
});

describe("the mastery test trigger", () => {
  // TUTOR-02: only a full meter (5 bars: finished lessons + practice sets) opens the test, on a later local day.
  const five = () => finishedLessons({ ...started(), cycle: { ...started().cycle!, plannedBonuses: 5 } }, ["b1", "b2", "b3", "b4", "b5"]);

  it("is due the day after her fifth bar lit, never the same day", () => {
    expect(bonusPhase(five(), now)).not.toMatchObject({ kind: "mastery" });
    expect(bonusPhase(five(), new Date(at(1)))).toMatchObject({ phase: "check", checkpoint: "mastery-1", skill: "division-facts", kind: "mastery" });
  });

  it("is not due when every planned lesson is done but bars are left: practice fills the rest", () => {
    expect(bonusPhase(finishedLessons(started(), ["b1", "b2", "b3"]), new Date(at(1)))).toEqual({ phase: "complete" });
  });

  it("comes before a ready lesson, and a check she left partway comes before it", () => {
    const open = { ...five(), bonuses: [...five().bonuses, { bonusId: "b6", builtAt: at(0), startedAt: null, finishedAt: null, costUsd: 1 }] };
    expect(bonusPhase(open, new Date(at(1)))).toMatchObject({ phase: "check", kind: "mastery" });
    const week = finishedLessons({ ...started(), cycle: { ...started().cycle!, plannedBonuses: 5 } }, ["b1", "b2", "b3", "b4", "b5"]);
    const partway = { ...week, partial: { skill: "division-facts" as const, checkpoint: "day7" as const, answers: [{ itemId: "division-facts:day7:1", response: "1", answeredAt: at(7) }] } };
    expect(bonusPhase(partway, new Date(at(7)))).toMatchObject({ phase: "check", checkpoint: "day7", skill: "division-facts" });
    expect(bonusPhase(week, new Date(at(7)))).toMatchObject({ phase: "check", kind: "mastery" });
  });

  it("uses 10 new code-written items: 6 drill and 4 word problems, none she saw on an earlier check", () => {
    const state = finishedLessons(started(), ["b1", "b2", "b3"]);
    const items = checkItems(state, "division-facts", "mastery-1");
    expect(items).toHaveLength(10);
    expect(items.filter((item) => item.transfer === "near")).toHaveLength(6);
    expect(items.filter((item) => item.transfer === "far")).toHaveLength(4);
    const seen = new Set(generateBlindCheck({ childId: "demo-child", skill: "division-facts", checkpoint: "day0" }).items.map((item) => item.prompt));
    for (const item of items) expect(seen.has(item.prompt)).toBe(false);
    expect(checkItems(state, "division-facts", "mastery-1")).toEqual(items); // same state, same items
  });

  it("never repeats an item inside a fresh check, for every skill on the menu", () => {
    for (const skill of BLIND_CHECK_SKILLS) {
      const items = generateFreshCheck({ childId: "demo-child", skill, checkpoint: "mastery-1", seen: new Set() }).items;
      expect(new Set(items.map((item) => item.prompt)).size).toBe(10);
    }
  });
});

describe("pass and not yet", () => {
  it("a pass ends the run: the skill gets its own retention record, the next run starts, and its checks come at day 30 and day 60", () => {
    const base = finishedLessons(started(), ["b1", "b2", "b3"]);
    const out = closeLoop(base, masteryRecord(base, 9, 3), new Date(at(5)));
    expect(out.outcome).toBe("passed");
    expect(out.state.retention).toHaveLength(1);
    expect(out.state.retention![0]).toMatchObject({ runId: "r1", skill: "division-facts", control: "elapsed-time", status: "reviewing", passedAt: at(5) });
    expect(out.state.run).toBe(2);
    expect(out.state.loops![0]).toMatchObject({ runId: "r1", outcome: "passed" });
    expect(bonusSkills(out.state)).toBeNull();
    expect(bonusPhase(out.state, new Date(at(6)))).toEqual({ phase: "needs-tutor" }); // the door goes on: the tutor picks the next skill
    expect(tutorMenu(out.state)).not.toContain("division-facts");
    expect(bonusPhase(out.state, new Date(at(35)))).toMatchObject({ phase: "check", checkpoint: "retain30", skill: "division-facts", kind: "retention" });
    const r30 = [{ ...day0("division-facts", 9), checkpoint: "retain30" as const }, { ...day0("elapsed-time", 4), checkpoint: "retain30" as const }];
    expect(bonusPhase({ ...out.state, checks: [...out.state.checks, ...r30] }, new Date(at(40)))).toEqual({ phase: "needs-tutor" });
    expect(bonusPhase({ ...out.state, checks: [...out.state.checks, ...r30] }, new Date(at(65)))).toMatchObject({ phase: "check", checkpoint: "retain60", skill: "division-facts", kind: "retention" });
  });

  it("not yet: the bars reset on the same skill, the tutor plans again, and she gets a new test next time", () => {
    const state = finishedLessons(started(), ["b1", "b2", "b3"]);
    const out = closeLoop(state, masteryRecord(state, 9, 2), new Date(at(5)));
    expect(out.outcome).toBe("not-yet");
    expect(out.exhausted).toBe(false);
    expect(out.state.cycle).toBeNull();
    expect(out.state.plan).toBeNull();
    expect(bonusSkills(out.state)).toEqual({ taught: "division-facts", control: "elapsed-time" });
    expect(bonusPhase(out.state, new Date(at(5)))).toEqual({ phase: "needs-tutor" });
    expect(currentLoop(out.state)).toBe(2);
    expect(out.state.bonuses.map((row) => row.bonusId)).toEqual(["b1", "b2", "b3"]); // lesson ids keep counting, nothing overwritten
  });

  it("the tutor gets the miss: drill vs word problem, and each question she missed with her answer (TUTOR-02)", () => {
    const state = finishedLessons(started(), ["b1", "b2", "b3"]);
    const record = masteryRecord(state, 6, 1);
    const out = closeLoop(state, record, new Date(at(5)));
    const misses = masteryMisses(out.state);
    expect(misses).toHaveLength(1);
    expect(misses[0]).toMatchObject({ loop: 1, skill: "division-facts", right: 6, total: 10, nearRight: 5, nearTotal: 6, farRight: 1, farTotal: 4, passed: false });
    expect(misses[0]!.items).toHaveLength(10);
    expect(misses[0]!.items[0]).toEqual({ position: 1, transfer: "near", correct: true });
    const wrong = record.answers.filter((a) => !a.correct);
    expect(misses[0]!.missed).toEqual(wrong.map((a) => ({ question: a.prompt, herAnswer: "1", kind: a.transfer === "far" ? "word problem" : "drill" })));
    const text = JSON.stringify(misses[0]!.missed);
    for (const answer of record.answers.filter((a) => a.correct)) expect(text).not.toContain(String(answer.prompt)); // only what she missed
  });

  it(`after ${MAX_LOOPS_PER_SKILL} loops on one skill the tutor must pick a different skill`, () => {
    let state = finishedLessons(started(), ["b1", "b2", "b3"]);
    let out = closeLoop(state, masteryRecord(state, 5, 1), new Date(at(5)));
    for (let loop = 2; loop <= MAX_LOOPS_PER_SKILL; loop++) {
      state = finishedLessons({ ...out.state, cycle: { ...started().cycle!, startedAt: at(loop * 5) }, plan: started().plan }, ["b1", "b2", "b3"]);
      out = closeLoop(state, masteryRecord(state, 5, 1), new Date(at(loop * 5 + 5)));
    }
    expect(out.exhausted).toBe(true);
    expect(exhaustedSkills(out.state)).toEqual(["division-facts"]);
    expect(out.state.skills ?? null).toBeNull();
    expect(bonusSkills(out.state)).toBeNull(); // never back to the first experiment's skills
    expect(tutorMenu(out.state)).not.toContain("division-facts");
    expect(tutorMenu(out.state)).toContain("elapsed-time"); // TUTOR-05: an old comparison skill can be taught
    expect(tutorMenu(out.state)).toHaveLength(BLIND_CHECK_SKILLS.length - 1);
    expect(out.state.run).toBe(2);
  });
});

describe("the door's look", () => {
  it("glows when a visit is due and sleeps when the next visit is days away", () => {
    expect(tutorDoorView({ phase: "ready", bonusId: "b1" })).toEqual({ state: "glowing" });
    expect(tutorDoorView({ phase: "needs-tutor" })).toEqual({ state: "glowing" });
    expect(tutorDoorView({ phase: "check", checkpoint: "day0", skill: "rounding" })).toEqual({ state: "glowing" });
    expect(tutorDoorView({ phase: "waiting", nextAt: at(2) })).toEqual({ state: "sleeping", nextAt: at(2) });
    expect(tutorDoorView({ phase: "complete" })).toEqual({ state: "sleeping" });
  });
});

describe("valueReport --tutor-door", () => {
  it("prints per loop: skill, why, test near/far, the tutor's bets, and retention gain at day 30 and 60", () => {
    let state = finishedLessons(started(), ["b1", "b2", "b3"]);
    state = closeLoop(state, masteryRecord(state, 6, 1), new Date(at(5))).state;
    state = finishedLessons({ ...state, cycle: { ...started().cycle!, startedAt: at(6) }, plan: started().plan }, ["b4", "b5"]);
    state = closeLoop(state, masteryRecord(state, 9, 4), new Date(at(12))).state;
    const retain = (checkpoint: "retain30" | "retain60", taught: number, control: number): CheckRecord[] => [
      { ...day0("division-facts", taught), checkpoint, answers: [...Array(10)].map((_, i) => ({ itemId: `x${i}`, response: "", correct: i < taught, transfer: i < 6 ? "near" as const : "far" as const })) },
      { ...day0("elapsed-time", control), checkpoint, answers: [] },
    ];
    state = { ...state, checks: [...state.checks, ...retain("retain30", 8, 5), ...retain("retain60", 7, 4)] };
    const opened = [
      { type: "tutor_door_opened", at: "2026-12-20T10:00:00.000Z", homeworkLocked: true },
      { type: "tutor_door_opened", at: "2026-12-20T16:00:00.000Z", homeworkLocked: true },
      { type: "tutor_door_opened", at: "2026-12-21T10:00:00.000Z", homeworkLocked: false },
    ];
    const report = tutorDoorReport(state, opened);
    expect(report.doorDays).toEqual({ opened: 2, homeworkLocked: 1 });
    expect(report.loops).toHaveLength(2);
    expect(report.loops[0]).toMatchObject({ loop: 1, skill: "division-facts", outcome: "not-yet", test: { right: 6, nearRight: 5, farRight: 1 } });
    expect(report.loops[1]).toMatchObject({ loop: 2, outcome: "passed", test: { right: 9, farRight: 4 }, bets: [{ bonusId: "b4", expectedScore: 7 }, { bonusId: "b5", expectedScore: 7 }] });
    // gain = (taught at day N - taught day 0) - (untaught at day N - untaught day 0)
    expect(report.retention).toHaveLength(1);
    expect(report.retention[0]).toMatchObject({ runId: "r1", status: "reviewing", skill: "division-facts", control: "elapsed-time", day30: { gain: (8 - 3) - (5 - 4) }, day60: { gain: (7 - 3) - (4 - 4) } });
    const text = renderTutorDoorReport(report);
    expect(text).toContain("division-facts");
    expect(text).toContain("from her chart");
    expect(text).toMatch(/day 30.*\+4/i);
  });

  it("says plainly when a retention check is not due yet", () => {
    const text = renderTutorDoorReport(tutorDoorReport(started()));
    expect(text).toMatch(/no pass yet/i);
  });
});
