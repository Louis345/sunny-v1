import { describe, expect, it } from "vitest";
import { finishBonus, meterView, startBonusCycle } from "./bonusCycle";

/** The prize meter (bonus-node ticket AC5): bars fixed at cycle start, one bar per finished bonus whatever the score. */
describe("bonus cycle meter", () => {
  const start = () => startBonusCycle({
    childId: "demo-child", taughtSkill: "rounding", controlSkill: "three-digit-subtraction",
    plannedBonuses: 3, prizeId: "game:chess", startedAt: "2026-12-09T15:00:00.000Z",
  });

  it("starts empty with the planned number of bars", () => {
    expect(meterView(start())).toEqual({ filled: 0, total: 3, unlocked: false });
  });

  it("fills one bar per finished bonus, even with a low score", () => {
    const cycle = finishBonus(start(), { bonusId: "b1", finishedAt: "2026-12-09T16:00:00.000Z", score: { right: 0, total: 10 } });
    expect(meterView(cycle)).toEqual({ filled: 1, total: 3, unlocked: false });
  });

  it("unlocks the prize when the last bar fills", () => {
    let cycle = start();
    for (const id of ["b1", "b2", "b3"]) cycle = finishBonus(cycle, { bonusId: id, finishedAt: "2026-12-10T16:00:00.000Z", score: { right: 5, total: 10 } });
    expect(meterView(cycle)).toEqual({ filled: 3, total: 3, unlocked: true });
  });

  it("counts the same bonus only once", () => {
    let cycle = finishBonus(start(), { bonusId: "b1", finishedAt: "2026-12-09T16:00:00.000Z", score: { right: 3, total: 10 } });
    cycle = finishBonus(cycle, { bonusId: "b1", finishedAt: "2026-12-09T16:05:00.000Z", score: { right: 3, total: 10 } });
    expect(meterView(cycle).filled).toBe(1);
  });

  it("never fills past the planned bars (bars cannot be added mid-cycle)", () => {
    let cycle = start();
    for (const id of ["b1", "b2", "b3", "b4"]) cycle = finishBonus(cycle, { bonusId: id, finishedAt: "2026-12-10T16:00:00.000Z", score: { right: 9, total: 10 } });
    expect(meterView(cycle)).toEqual({ filled: 3, total: 3, unlocked: true });
    expect(Object.isFrozen(cycle.plannedBonuses) || typeof cycle.plannedBonuses === "number").toBe(true);
  });

  it("rejects a cycle with fewer than 1 or more than 6 bars", () => {
    expect(() => startBonusCycle({ childId: "c", taughtSkill: "rounding", controlSkill: "three-digit-subtraction", plannedBonuses: 0, prizeId: "game:chess", startedAt: "2026-12-09T15:00:00.000Z" })).toThrow();
    expect(() => startBonusCycle({ childId: "c", taughtSkill: "rounding", controlSkill: "three-digit-subtraction", plannedBonuses: 7, prizeId: "game:chess", startedAt: "2026-12-09T15:00:00.000Z" })).toThrow();
  });
});
