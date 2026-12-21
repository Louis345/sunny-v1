import { describe, expect, it } from "vitest";
import type { LearningObservation } from "./learningCycleRepository";
import { testPlanProgress, type TestPlan } from "./testPlan";

// The big door's chains (owner, 2030-04-05): one link is one of her own right answers still needed on a homework.
// The count she has seen may shrink but never grows: a later plan that asks for more leaves the door as it is, and
// what the Planner asked for is kept beside it so the miss can be read back. Human-caught in review of real plans:
// one homework's count went up the night before its test; logs showed each "[test-plan] [locked]" but nothing compared
// one plan with the last; the lab only ever locked one plan per homework.
const TODAY = "2030-04-05";
const plan = (repsToPass: number, lockedAt: string): TestPlan => ({ planId: `p-${lockedAt}`, stage: "next-board", lockedAt, why: "w",
  testDate: "2030-04-09", repsToPass, testScore: { min: 0.5, max: 0.8 }, days: [] });
const none: LearningObservation[] = [];

describe("the door's count never grows", () => {
  it("a later plan that asks for more leaves the door's count, and says what was asked", () => {
    const progress = testPlanProgress({ testPlans: [plan(30, "2030-04-02T20:00:00.000Z"), plan(45, "2030-04-04T20:00:00.000Z")], observations: none }, TODAY);
    expect(progress).toEqual({ testDate: "2030-04-09", repsToPass: 30, reps: 0, asked: 45 });
  });

  it("a later plan that asks for fewer lowers it", () => {
    const progress = testPlanProgress({ testPlans: [plan(30, "2030-04-02T20:00:00.000Z"), plan(20, "2030-04-04T20:00:00.000Z")], observations: none }, TODAY);
    expect(progress).toEqual({ testDate: "2030-04-09", repsToPass: 20, reps: 0 });
  });

  it("once lowered it does not climb back", () => {
    const plans = [plan(30, "2030-04-02T20:00:00.000Z"), plan(20, "2030-04-03T20:00:00.000Z"), plan(40, "2030-04-04T20:00:00.000Z")];
    expect(testPlanProgress({ testPlans: plans, observations: none }, TODAY)).toEqual({ testDate: "2030-04-09", repsToPass: 20, reps: 0, asked: 40 });
  });
});
