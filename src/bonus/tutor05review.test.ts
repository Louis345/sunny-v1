import { describe, expect, it } from "vitest";
import { BLIND_CHECKPOINTS, generateBlindCheck } from "./blindCheck";
import { bonusPhase, PRIZES, type BonusState, type CheckRecord } from "./bonusPhase";
import { gameAudit, gameSkillOf } from "./gameAudit";
import { openSet, practiceOpen } from "./practiceLoop";
import { retentionDue, startRetention, upgradeBonusState } from "./retention";
import { renderTutorDoorReport, tutorDoorReport } from "./tutorDoor";

/**
 * TUTOR-05 review invariants (2026-12-21). An independent reviewer from another AI company read the change and found these by
 * building states by hand; the lab had tested only states the routes produce from a clean start, and nothing in the logs
 * would have shown any of them (each one looks like an ordinary saved answer, a quiet door or a normal report line).
 * Every child here is invented and the clock is fake.
 */
const DAY = 24 * 60 * 60 * 1000;
const PASS = new Date("2026-12-21T13:00:00.000Z");
const at = (days: number) => new Date(PASS.getTime() + days * DAY);
const check = (skill: CheckRecord["skill"], checkpoint: CheckRecord["checkpoint"], right = 6, takenAt = at(-2).toISOString(), extra: Partial<CheckRecord> = {}): CheckRecord => ({ skill, checkpoint, right, total: 10, takenAt, answers: [], ...extra });
const won = (extra: Partial<BonusState> = {}): BonusState => ({
  childId: "child-b", skills: null, cycle: null, plan: null, bonuses: [], run: 2,
  checks: [check("elapsed-time", "day0", 2), check("elapsed-time", "mastery-1", 10, PASS.toISOString())],
  prizes: Object.fromEntries(PRIZES.map((id) => [id, { grantedAt: PASS.toISOString(), ceremonyAt: PASS.toISOString() }])),
  retention: [startRetention({ runId: "r1", skill: "elapsed-time", passedAt: PASS.toISOString() })],
  loops: [{ runId: "r1", skill: "elapsed-time", loop: 1, why: "w", startedAt: at(-5).toISOString(), endedAt: PASS.toISOString(), outcome: "passed", test: { checkpoint: "mastery-1", right: 10, total: 10, nearRight: 6, nearTotal: 6, farRight: 4, farTotal: 4 }, bets: [], items: [] }] as unknown as BonusState["loops"],
  ...extra,
});

describe("every clock check is fair on its own", () => {
  const hours = (prompt: string) => [...prompt.matchAll(/(\d+):\d\d/g)].map((m) => Number(m[1]));
  it("each check has 10 different answers and at least 3 questions that cross the hour", () => {
    for (let n = 0; n < 300; n++) for (const checkpoint of BLIND_CHECKPOINTS) {
      const items = generateBlindCheck({ childId: `demo-${n}`, skill: "elapsed-time", checkpoint }).items;
      expect(new Set(items.map((i) => i.answer)).size, `demo-${n} ${checkpoint}`).toBe(10);
      expect(items.filter((i) => { const [a, b] = hours(i.prompt); return a !== b; }).length, `demo-${n} ${checkpoint}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("old saved work loads safely", () => {
  const teaching = (partial: BonusState["partial"]): BonusState => ({
    childId: "child-a", skills: { taught: "rounding", control: "three-digit-subtraction", why: "w", pickedAt: at(-10).toISOString() },
    cycle: null, plan: null, bonuses: [], checks: [check("rounding", "day0")], partial,
  });
  it("a half-done clock check from before the fair questions is restarted, never graded against new questions", () => {
    const old = upgradeBonusState({ ...won(), partial: { skill: "elapsed-time", checkpoint: "retain30", answers: [{ itemId: "elapsed-time:retain30:1", response: "40", answeredAt: at(1).toISOString() }] } });
    expect(old.partial ?? null).toBeNull();
    const saved = { skill: "elapsed-time" as const, checkpoint: "retain30" as const, answers: [{ itemId: "elapsed-time:retain30:1", response: "40", answeredAt: at(1).toISOString(), prompt: "From 3:40 to 4:20 is how many minutes?" }] };
    expect(upgradeBonusState({ ...won(), partial: saved }).partial).toEqual(saved);
  });
  it("a half-done check on an old comparison skill is set aside, so it never blocks her practice", () => {
    const up = upgradeBonusState(teaching({ skill: "three-digit-subtraction", checkpoint: "day0", answers: [{ itemId: "three-digit-subtraction:day0:1", response: "1", answeredAt: at(-9).toISOString() }] }));
    expect(up.partial ?? null).toBeNull();
    const own = { skill: "rounding" as const, checkpoint: "day7" as const, answers: [{ itemId: "rounding:day7:1", response: "1", answeredAt: at(-9).toISOString() }] };
    expect(upgradeBonusState(teaching(own)).partial).toEqual(own);
  });
});

describe("a review respects everything else going on", () => {
  const reviewing = () => openSet(won(), at(3)).state;
  it("a half-done review does not open past urgent homework help or a half-done check", () => {
    expect(practiceOpen(reviewing(), at(3))).toBe(true);
    expect(practiceOpen({ ...reviewing(), focus: { homeworkId: "h" } } as unknown as BonusState, at(3))).toBe(false);
    expect(practiceOpen({ ...reviewing(), partial: { skill: "elapsed-time", checkpoint: "retain30", answers: [] } }, at(3))).toBe(false);
  });
  it("a half-done review on a skill that is now mastered does not open", () => {
    const state = reviewing();
    expect(practiceOpen({ ...state, retention: state.retention!.map((r) => ({ ...r, status: "mastered" as const })) }, at(3))).toBe(false);
  });
  it("a missed day-30 check with the prize won still gets its new day-30 and day-60 checks (contract 80 needs day-60 evidence)", () => {
    const missed = won({ retention: [{ ...won().retention![0]!, round: 2, from: at(30).toISOString() }], checks: [...won().checks, check("elapsed-time", "retain30", 2, at(30).toISOString())] });
    expect(retentionDue(missed, at(60))).toMatchObject({ checkpoint: "retain30@r1.2", skill: "elapsed-time" });
    expect(bonusPhase(missed, at(60))).toMatchObject({ phase: "check", kind: "retention" });
  });
});

describe("the games column counts honestly", () => {
  const answer = (correct: boolean, observedAt: string, extra: { status?: string; confounds?: string[]; scaffolds?: string[]; nodeId?: string } = {}) => ({
    homeworkId: "hw-math-1", nodeId: extra.nodeId ?? "n1", correct, observedAt, assistance: { status: extra.status ?? "unassisted", scaffolds: extra.scaffolds ?? [] }, confounds: extra.confounds ?? [],
  });
  const division = { homeworkId: "hw-math-1", domain: "math", assignment: { title: "Divide by 2 through 12", targets: [] } };
  const fives = Array.from({ length: 5 }, (_, i) => answer(true, `2026-12-01T15:0${i}:00.000Z`));
  const later = [check("division-facts", "day0@r2", 8, "2026-12-09T15:00:00.000Z")];
  it("answers shown on screen and retries are never first tries", () => {
    for (const odd of [{ confounds: ["answer_shown"] }, { confounds: ["answer_exposure"] }, { scaffolds: ["answer_shown"] }, { confounds: ["retry"] }, { confounds: ["repeated_attempt"] }, { confounds: ["attempt:2"] }]) {
      const rows = gameAudit({ cycles: [division], answers: [...fives, answer(true, "2026-12-01T15:09:00.000Z", odd)], checks: later });
      expect(rows[0]!.game.total, JSON.stringify(odd)).toBe(5);
      expect(rows[0]!.verdict).toBe("not enough yet");
    }
  });
  it("the 3 days run from her last play of any kind, helped or not", () => {
    const helpedLate = answer(true, "2026-12-07T15:00:00.000Z", { status: "assisted" });
    const rows = gameAudit({ cycles: [division], answers: [...fives, answer(true, "2026-12-01T15:08:00.000Z"), helpedLate], checks: [check("division-facts", "day0@r2", 8, "2026-12-08T15:00:00.000Z")] });
    expect(rows[0]!.lastPlayAt).toBe("2026-12-07T15:00:00.000Z");
    expect(rows[0]!.check).toBeNull();
  });
  it("two games under one homework are graded apart", () => {
    const two = [...Array.from({ length: 3 }, (_, i) => answer(true, `2026-12-01T15:0${i}:00.000Z`, { nodeId: "n1" })), ...Array.from({ length: 3 }, (_, i) => answer(true, `2026-12-01T16:0${i}:00.000Z`, { nodeId: "n2" }))];
    const rows = gameAudit({ cycles: [division], answers: two, checks: later });
    expect(rows.map((r) => [r.nodeId, r.game.total, r.verdict])).toEqual([["n1", 3, "not enough yet"], ["n2", 3, "not enough yet"]]);
  });
  it("the skill comes from the title alone, and a title about fractions or telling time names none", () => {
    expect(gameSkillOf("Adding fractions")).toBeNull();
    expect(gameSkillOf("Telling time to the hour")).toBeNull();
    expect(gameAudit({ cycles: [{ homeworkId: "hw-math-1", domain: "math", assignment: { title: "Chapter 6 practice", targets: ["divide"] } }], answers: fives, checks: later })).toEqual([]);
  });
  it("exactly 20 points apart agrees", () => {
    const six = Array.from({ length: 10 }, (_, i) => answer(i < 6, `2026-12-01T15:0${i}:00.000Z`));
    expect(gameAudit({ cycles: [division], answers: six, checks: later })[0]!.verdict).toBe("agrees");
  });
});

describe("the report says only what the record shows", () => {
  it("shows her before and passed scores before any day-30 check, says when questions were reused, and names its limits", () => {
    const text = renderTutorDoorReport(tutorDoorReport(won()));
    expect(text).toMatch(/elapsed-time.*before teaching 2\/10.*passed 10\/10/is);
    const reused = won({ checks: [...won().checks, check("elapsed-time", "retain30", 9, at(30).toISOString(), { reusedFacts: 3 })] });
    const day30 = renderTutorDoorReport(tutorDoorReport(reused));
    expect(day30).toMatch(/day 30 9\/10/);
    expect(day30).toMatch(/3 of 10 questions reused/);
    expect(day30).not.toMatch(/fresh questions/);
    expect(text).toMatch(/two children/i);
    expect(text).toMatch(/no child was held back/i);
    expect(text).toMatch(/seeing a skill again/i);
  });
});
