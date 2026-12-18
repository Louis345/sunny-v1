import { describe, expect, it } from "vitest";
import { childVerdict, featureVerdict, earlyStop, type ChildExperimentFacts } from "./bonusVerdict";
import thresholds from "./bonus-verdict.json";

/** Keep or kill is decided by code from records and thresholds fixed before day 0 (bonus-node ticket). */
const base: ChildExperimentFacts = {
  childId: "demo-child",
  taught: { day0: 3, day30: 9 },
  control: { day0: 4, day30: 4 },
  bonusesStarted: 3,
  bonusesFinished: 3,
  blockedSessions: 0,
  costPerBonusUsd: 1.2,
};

describe("thresholds file", () => {
  it("holds the numbers the owner approved", () => {
    expect(thresholds).toEqual({
      keepMinTaughtDay30: 8, keepMinGainOverControl: 3, keepMinFinishRate: 2 / 3, keepMaxCostPerBonusUsd: 3,
      killFinishRateBelow: 0.5, killCostPerBonusUsdAbove: 6, noTestDay0AtLeast: 8,
    });
  });
});

describe("earlyStop", () => {
  it("kills when she finishes fewer than half the bonuses she starts", () => {
    expect(earlyStop({ ...base, bonusesStarted: 4, bonusesFinished: 1 })).toBe("KILL");
  });
  it("kills on any blocked session", () => {
    expect(earlyStop({ ...base, blockedSessions: 1 })).toBe("KILL");
  });
  it("kills when cost per bonus is over the limit", () => {
    expect(earlyStop({ ...base, costPerBonusUsd: 6.5 })).toBe("KILL");
  });
  it("lets a healthy run continue", () => {
    expect(earlyStop(base)).toBeNull();
  });
});

describe("childVerdict", () => {
  it("KEEP when the taught skill is strong and beats the untouched skill by 3", () => {
    expect(childVerdict(base).verdict).toBe("KEEP");
  });
  it("KILL when the taught skill gains no more than the untouched skill", () => {
    expect(childVerdict({ ...base, taught: { day0: 3, day30: 5 }, control: { day0: 3, day30: 5 } }).verdict).toBe("KILL");
  });
  it("ONE MORE CYCLE when it beats the control but not by enough", () => {
    expect(childVerdict({ ...base, taught: { day0: 3, day30: 6 }, control: { day0: 4, day30: 5 } }).verdict).toBe("ONE MORE CYCLE");
  });
  it("NO TEST when a skill already scores 8 or more on day 0", () => {
    expect(childVerdict({ ...base, taught: { day0: 8, day30: 10 } }).verdict).toBe("NO TEST");
  });
  it("early-stop reasons win over day-30 numbers", () => {
    expect(childVerdict({ ...base, blockedSessions: 2 }).verdict).toBe("KILL");
  });
  it("is not decided before day 30 exists", () => {
    expect(childVerdict({ ...base, taught: { day0: 3 }, control: { day0: 4 } }).verdict).toBe("PENDING");
  });
});

describe("featureVerdict", () => {
  it("KEEP only when every child is KEEP", () => {
    expect(featureVerdict(["KEEP", "KEEP"])).toBe("KEEP");
    expect(featureVerdict(["KEEP", "ONE MORE CYCLE"])).toBe("ONE MORE CYCLE");
  });
  it("KILL when any child is KILL", () => {
    expect(featureVerdict(["KEEP", "KILL"])).toBe("KILL");
  });
  it("PENDING while any child is pending", () => {
    expect(featureVerdict(["KEEP", "PENDING"])).toBe("PENDING");
  });
});
