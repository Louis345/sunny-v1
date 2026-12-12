import { describe, expect, it } from "vitest";
import { bonusPhase, type BonusState } from "./bonusPhase";
import { clearFocus, numbersSeen, setUrgentFocus, urgentBrief } from "./bonusFocus";

const now = new Date("2026-12-12T18:00:00.000Z");
const day = 24 * 60 * 60 * 1000;

// Day-0 checks taken, no lesson yet: the state the rounding experiment was in when the urgent topic came up.
const paused: BonusState = {
  childId: "demo-child",
  cycle: null,
  plan: null,
  checks: [
    { skill: "rounding", checkpoint: "day0", right: 3, total: 10, takenAt: "2026-12-10T00:00:00.000Z", answers: [{ itemId: "rounding:day0:1", response: "40", correct: true }] },
    { skill: "three-digit-subtraction", checkpoint: "day0", right: 4, total: 10, takenAt: "2026-12-12T00:00:00.000Z", answers: [] },
  ],
  bonuses: [],
  partial: null,
};

describe("urgent focus record", () => {
  it("is set on top of the paused experiment without touching its cycle, plan, checks or lessons", () => {
    const next = setUrgentFocus(paused, { homeworkId: "hw-math-demo", why: "test soon", setBy: "owner" }, now);
    expect(next.focus).toMatchObject({ mode: "urgent", homeworkId: "hw-math-demo", why: "test soon", setBy: "owner", setAt: now.toISOString(), meter: null, lessons: [] });
    const { focus: _focus, ...rest } = next;
    expect(rest).toEqual(paused);
  });

  it("refuses a blank homework id or reason", () => {
    expect(() => setUrgentFocus(paused, { homeworkId: " ", why: "x", setBy: "owner" }, now)).toThrow("bonus_focus_homework_missing");
    expect(() => setUrgentFocus(paused, { homeworkId: "hw-1", why: "", setBy: "owner" }, now)).toThrow("bonus_focus_reason_missing");
  });

  it("clears into history and leaves the experiment exactly as it was", () => {
    const set = setUrgentFocus(paused, { homeworkId: "hw-math-demo", why: "test soon", setBy: "owner" }, now);
    const cleared = clearFocus(set, "owner", new Date(now.getTime() + day));
    expect(cleared.focus).toBeNull();
    expect(cleared.pastFocuses).toHaveLength(1);
    expect(cleared.pastFocuses?.[0]).toMatchObject({ homeworkId: "hw-math-demo", clearedBy: "owner" });
    const { focus: _f, pastFocuses: _p, ...rest } = cleared;
    expect(rest).toEqual(paused);
    expect(bonusPhase(cleared, now)).toEqual(bonusPhase(paused, now));
  });

  it("clearing with no focus set is a no-op", () => {
    expect(clearFocus(paused, "owner", now)).toBe(paused);
  });
});

describe("bonusPhase while urgent", () => {
  const set = (extra: Partial<NonNullable<BonusState["focus"]>> = {}): BonusState => {
    const base = setUrgentFocus({ ...paused, checks: [] }, { homeworkId: "hw-math-demo", why: "test soon", setBy: "owner" }, now);
    return { ...base, focus: { ...base.focus!, ...extra } };
  };
  it("skips every blind check (none taken here) and asks the tutor first", () => {
    expect(bonusPhase(set(), now)).toEqual({ phase: "needs-tutor" });
  });
  it("shows an unfinished urgent lesson", () => {
    const state = set({
      meter: { plannedBonuses: 2, prizeId: "game:chess", startedAt: now.toISOString(), spacingDays: [0, 1], finished: [] },
      lessons: [{ bonusId: "u1-1", builtAt: now.toISOString(), startedAt: null, finishedAt: null, costUsd: 1 }],
    });
    expect(bonusPhase(state, now)).toEqual({ phase: "ready", bonusId: "u1-1" });
  });
  it("waits for the tutor's next day, then builds, then completes on the last bar", () => {
    const lesson = { bonusId: "u1-1", builtAt: now.toISOString(), startedAt: now.toISOString(), finishedAt: now.toISOString(), costUsd: 1 };
    const finished = [{ bonusId: "u1-1", finishedAt: now.toISOString(), score: { right: 3, total: 4 } }];
    const state = set({ meter: { plannedBonuses: 2, prizeId: "game:chess", startedAt: now.toISOString(), spacingDays: [0, 1], finished }, lessons: [lesson] });
    expect(bonusPhase(state, now)).toEqual({ phase: "waiting", nextAt: new Date(now.getTime() + day).toISOString() });
    expect(bonusPhase(state, new Date(now.getTime() + day))).toEqual({ phase: "needs-tutor" });
    const done = set({ meter: { plannedBonuses: 1, prizeId: "game:chess", startedAt: now.toISOString(), spacingDays: [0], finished }, lessons: [lesson] });
    expect(bonusPhase(done, now)).toEqual({ phase: "complete" });
  });
});

describe("transfer check after an urgent lesson (BONUS-02)", () => {
  it("is set with the focus only when a code-made check skill is named", () => {
    const withCheck = setUrgentFocus(paused, { homeworkId: "hw-1", why: "w", setBy: "owner", transferSkill: "division-rules" }, now);
    expect(withCheck.focus?.transferSkill).toBe("division-rules");
    expect(setUrgentFocus(paused, { homeworkId: "hw-1", why: "w", setBy: "owner" }, now).focus?.transferSkill ?? null).toBeNull();
  });

  it("comes before the next lesson and before the finale", () => {
    const base = setUrgentFocus({ ...paused, checks: [] }, { homeworkId: "hw-1", why: "w", setBy: "owner", transferSkill: "division-rules" }, now);
    const finished = [{ bonusId: "u1-1", finishedAt: now.toISOString(), score: { right: 1, total: 1 } }];
    const pending = { checkId: "t1-1", skill: "division-rules" as const, afterBonusId: "u1-1", homeworkId: "hw-1", maker: "bonus-tutor" as const, createdAt: now.toISOString(), items: [], answers: [], gradedAt: null };
    const state: BonusState = { ...base, focus: { ...base.focus!, meter: { plannedBonuses: 1, prizeId: "game:chess", startedAt: now.toISOString(), spacingDays: [0], finished }, lessons: [{ bonusId: "u1-1", builtAt: now.toISOString(), startedAt: now.toISOString(), finishedAt: now.toISOString(), costUsd: 1 }], transferChecks: [pending] } };
    expect(bonusPhase(state, now)).toEqual({ phase: "transfer-check", checkId: "t1-1" });
    const graded = { ...state, focus: { ...state.focus!, transferChecks: [{ ...pending, gradedAt: now.toISOString(), right: 0, total: 0 }] } };
    expect(bonusPhase(graded, now)).toEqual({ phase: "complete" });
  });

  it("knows every number she has seen: her answered items, the worksheet text, and earlier checks", () => {
    const seen = numbersSeen({
      cycle: { assignment: { rawText: "Solve 3,000,000 ÷ 3,000,000 and 8 ÷ 8." }, observations: [{ prompt: "4 ÷ 4 = ?", childResponse: "1" }, { prompt: "0 ÷ 4", childResponse: "0" }] },
      earlierChecks: [{ items: [{ prompt: "45 ÷ 1 = ?" }] }],
    });
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 3, 4, 8, 45, 3000000]); // "3,000,000" also counts its parts: seeing too much is the safe side
  });

  it("also knows the numbers in the lesson she just had (its text and scripts, not its styles or attributes) and her practice answers", () => {
    const seen = numbersSeen({
      cycle: null, earlierChecks: [],
      lessons: [`<html><head><style>.card{width:37px;margin:13px}</style></head><body><div data-step="41" style="top:29px">Try 52 ÷ 52</div><script>const items=[[63,63],[0,84]];</script></body></html>`],
      practice: [{ prompt: "74 ÷ 1", response: "74" }, { prompt: "zero shared", response: "66" }],
    });
    for (const n of [52, 63, 84, 74, 66]) expect(seen.has(n)).toBe(true);
    for (const n of [37, 13, 41, 29]) expect(seen.has(n)).toBe(false);
  });
});

describe("urgentBrief", () => {
  const cycle = {
    homeworkId: "hw-math-demo",
    domain: "math",
    assignment: { title: "Chapter test practice", targets: ["round to the nearest ten"], rawText: "Round 47 to the nearest ten." },
    observations: [
      { observationId: "o1", sourceId: "node-a", itemId: "i1", prompt: "Round 47 to the nearest ten", childResponse: "40", result: { correct: false, observedErrorType: "rounded down" }, provenance: "independent_probe", assistance: { status: "unassisted", scaffolds: [] }, observedAt: "2026-12-11T10:00:00.000Z" },
      { observationId: "o2", sourceId: "node-a", itemId: "i2", prompt: "Round 52 to the nearest ten", childResponse: "50", result: { correct: true }, provenance: "practice", assistance: { status: "unassisted", scaffolds: [] }, observedAt: "2026-12-11T10:01:00.000Z" },
    ],
    decisionHistory: [
      { decisionId: "d1", reason: "older reason", createdAt: "2026-12-10T00:00:00.000Z", experiment: { trying: "number line", why: "w", conclusionOnLast: "none yet" } },
      { decisionId: "d2", reason: "She rounds 5-9 down; next board drills the halfway rule", nextAction: "build board 3", createdAt: "2026-12-11T00:00:00.000Z", experiment: { trying: "halfway markers", why: "w", conclusionOnLast: "number line helped on near items only" }, selfReview: { whatITried: "number line", whatHappened: "2 of 5", why: "w", whatIChangeNow: "halfway markers" } },
    ],
    nodes: [{ nodeId: "node-a", title: "Halfway Hop", focus: "rounds up from 5", state: "completed" }],
  };
  const chart = {
    identity: { displayName: "Kid" },
    childVoice: { said: ["likes chess"] },
    homework: { pending: null, activeByDomain: { math: { homeworkId: "hw-math-demo", testDate: "2026-03-02", weekOf: "2026-02-23", wordList: [] } } },
  };

  it("holds her wrong answers with what she answered, the items, the Planner's latest reason and stop focus, what was tried, and the test date", () => {
    const brief = urgentBrief({ homeworkId: "hw-math-demo", why: "test soon", chart, cycle });
    expect(brief.homework).toMatchObject({ homeworkId: "hw-math-demo", title: "Chapter test practice", testDate: "2026-03-02" });
    expect(brief.wrongAnswers).toEqual([expect.objectContaining({ itemId: "i1", prompt: "Round 47 to the nearest ten", herAnswer: "40", errorType: "rounded down" })]);
    expect(brief.items.map((i) => i.itemId)).toEqual(["i1", "i2"]);
    expect(brief.plannerLatest).toMatchObject({ reason: "She rounds 5-9 down; next board drills the halfway rule", nextAction: "build board 3" });
    expect(brief.stopFocus).toEqual([{ nodeId: "node-a", title: "Halfway Hop", focus: "rounds up from 5", state: "completed" }]);
    expect(brief.tried.map((t) => t.trying)).toEqual(["number line", "halfway markers"]);
    expect(brief.tried[1]).toMatchObject({ conclusionOnLast: "number line helped on near items only", whatHappened: "2 of 5" });
    expect(brief.resultsByStop).toEqual({ "node-a": { right: 1, total: 2 } });
    expect(brief.why).toBe("test soon");
    expect(JSON.stringify(brief.student)).toContain("likes chess");
  });

  it("says plainly when the homework record is missing instead of inventing one", () => {
    const brief = urgentBrief({ homeworkId: "hw-missing", why: "x", chart, cycle: null });
    expect(brief.homework).toMatchObject({ homeworkId: "hw-missing", recordFound: false });
    expect(brief.wrongAnswers).toEqual([]);
  });
});
