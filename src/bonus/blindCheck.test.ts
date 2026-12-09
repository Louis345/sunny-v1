import { describe, expect, it } from "vitest";
import { BLIND_CHECK_SKILLS, generateBlindCheck, gradeBlindAnswer } from "./blindCheck";

/**
 * Blind checks are written by code, never by a tutor (bonus-node ticket AC13):
 * same inputs give the same items, every checkpoint gets new items, and each check mixes near and far transfer.
 */
describe("generateBlindCheck", () => {
  it("is deterministic for the same child, skill and checkpoint", () => {
    const a = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day0" });
    const b = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day0" });
    expect(a).toEqual(b);
  });

  it("gives 10 items: 6 near transfer and 4 far transfer", () => {
    for (const skill of BLIND_CHECK_SKILLS) {
      const check = generateBlindCheck({ childId: "demo-child", skill, checkpoint: "day0" });
      expect(check.items).toHaveLength(10);
      expect(check.items.filter((item) => item.transfer === "near")).toHaveLength(6);
      expect(check.items.filter((item) => item.transfer === "far")).toHaveLength(4);
    }
  });

  it("never repeats an item across the four checkpoints", () => {
    for (const skill of BLIND_CHECK_SKILLS) {
      const prompts = (["day0", "day7", "day14", "day30"] as const)
        .flatMap((checkpoint) => generateBlindCheck({ childId: "demo-child", skill, checkpoint }).items)
        .map((item) => item.prompt);
      expect(new Set(prompts).size).toBe(prompts.length);
    }
  });

  it("gives each child different items", () => {
    const a = generateBlindCheck({ childId: "child-a", skill: "rounding", checkpoint: "day0" });
    const b = generateBlindCheck({ childId: "child-b", skill: "rounding", checkpoint: "day0" });
    expect(a.items.map((item) => item.prompt)).not.toEqual(b.items.map((item) => item.prompt));
  });

  it("rounding answers are correct (half rounds up)", () => {
    const check = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day7" });
    for (const item of check.items.filter((row) => row.transfer === "near")) {
      const match = /Round (\d+) to the nearest (ten|hundred)/.exec(item.prompt);
      expect(match).not.toBeNull();
      const value = Number(match![1]);
      const place = match![2] === "ten" ? 10 : 100;
      expect(item.answer).toBe(Math.floor(value / place + 0.5) * place);
    }
  });

  it("subtraction answers are correct", () => {
    const check = generateBlindCheck({ childId: "demo-child", skill: "three-digit-subtraction", checkpoint: "day0" });
    for (const item of check.items.filter((row) => row.transfer === "near")) {
      const match = /(\d+) - (\d+)/.exec(item.prompt);
      expect(match).not.toBeNull();
      expect(item.answer).toBe(Number(match![1]) - Number(match![2]));
      expect(item.answer).toBeGreaterThan(0);
    }
  });
});

describe("gradeBlindAnswer", () => {
  const item = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day0" }).items[0]!;

  it("accepts the right number with spaces, commas or a dollar sign", () => {
    expect(gradeBlindAnswer(item, ` ${item.answer} `)).toBe(true);
    expect(gradeBlindAnswer(item, `$${item.answer.toLocaleString("en-US")}`)).toBe(true);
  });

  it("rejects a wrong number and an empty answer", () => {
    expect(gradeBlindAnswer(item, String(item.answer + 1))).toBe(false);
    expect(gradeBlindAnswer(item, "")).toBe(false);
  });
});
