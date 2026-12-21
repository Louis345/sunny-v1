import { describe, expect, it } from "vitest";
import type { CheckRecord } from "./bonusPhase";
import { gameAudit, gameSkillOf } from "./gameAudit";

/**
 * TUTOR-05 lab invariant (owner, 2026-12-21: "did the division game transfer to a plain check?"). Every game reported
 * its own score and nothing ever set it beside a plain check on a later day, so a game that taught the game and not the
 * math looked the same as one that worked. Logs and the lab only ever asked whether the game ran.
 */
const answer = (homeworkId: string, correct: boolean, observedAt: string, extra: Partial<{ status: string; confounds: string[] }> = {}) => ({
  homeworkId, correct, observedAt, assistance: { status: extra.status ?? "unassisted" }, confounds: extra.confounds ?? ["first_try", "attempt:1"],
});
const check = (skill: CheckRecord["skill"], right: number, takenAt: string): CheckRecord => ({ skill, checkpoint: "day0@r2", right, total: 10, takenAt, answers: [] });
const division = { homeworkId: "hw-math-1", domain: "math", assignment: { title: "Chapter 6 Reteach: Divide by 2 through 12", targets: [] } };
const mixed = { homeworkId: "hw-math-2", domain: "math", assignment: { title: "Chapter 1 Reteach: Patterns, Rounding, Estimating, Adding & Subtracting" } };
const plays = Array.from({ length: 8 }, (_, i) => answer("hw-math-1", i < 7, `2026-12-10T15:0${i}:00.000Z`));

describe("which skill a game practised", () => {
  it("is named by its homework only when the homework names exactly one tutor skill", () => {
    expect(gameSkillOf(division.assignment.title)).toBe("division-facts");
    expect(gameSkillOf("Multiply with Multiples of 10")).toBe("multiply-by-tens");
    expect(gameSkillOf("Find the area of rectangles")).toBe("area-of-rectangles");
    expect(gameSkillOf(mixed.assignment.title)).toBeNull();
    expect(gameSkillOf("Spelling list 9")).toBeNull();
  });
});

describe("does a game agree with a plain check later?", () => {
  it("not enough yet with no plain check at least 3 days after her last play", () => {
    const rows = gameAudit({ cycles: [division, mixed], answers: plays, checks: [check("division-facts", 9, "2026-12-11T15:00:00.000Z")] });
    expect(rows).toEqual([expect.objectContaining({ skill: "division-facts", game: { right: 7, total: 8 }, check: null, verdict: "not enough yet" })]);
  });
  it("agrees when the later check says about the same, disagrees when it does not", () => {
    expect(gameAudit({ cycles: [division], answers: plays, checks: [check("division-facts", 8, "2026-12-14T15:00:00.000Z")] })[0]!.verdict).toBe("agrees");
    expect(gameAudit({ cycles: [division], answers: plays, checks: [check("division-facts", 3, "2026-12-14T15:00:00.000Z")] })[0]!.verdict).toBe("disagrees");
  });
  it("counts only first tries done alone: help and retries are left out", () => {
    const helped = [...plays, answer("hw-math-1", true, "2026-12-10T16:00:00.000Z", { status: "assisted" }), answer("hw-math-1", true, "2026-12-10T16:01:00.000Z", { confounds: ["attempt:2"] })];
    expect(gameAudit({ cycles: [division], answers: helped, checks: [] })[0]!.game).toEqual({ right: 7, total: 8 });
  });
  it("too few first tries is not enough to grade", () => {
    expect(gameAudit({ cycles: [division], answers: plays.slice(0, 3), checks: [check("division-facts", 9, "2026-12-14T15:00:00.000Z")] })[0]!.verdict).toBe("not enough yet");
  });
});
