import { describe, expect, it } from "vitest";
import { BLIND_CHECK_SKILLS, generateBlindCheck, generateTransferCheck, gradeBlindAnswer } from "./blindCheck";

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

// BONUS-02: after an urgent lesson, code checks the RULE on numbers she has never seen, including very large ones.
describe("division-rules transfer check", () => {
  const base = { seed: "demo-child|hw-math-demo|t1-1", checkId: "t1-1", skill: "division-rules" as const };
  const seen = new Set([4, 3, 11, 13, 2000000, 8000]);
  const items = generateTransferCheck({ ...base, seenNumbers: seen });
  const numbers = (prompt: string) => (prompt.match(/\d[\d,]*/g) ?? []).map((n) => Number(n.replace(/,/g, "")));

  it("has six items covering n÷n, n÷1, 0÷n, n÷?=n and two huge numbers, each with the right answer", () => {
    expect(items).toHaveLength(6);
    expect(items.map((i) => i.rule)).toEqual(["n/n", "n/1", "0/n", "n/?=n", "huge n/n", "0/huge"]);
    for (const item of items) {
      const [a, b] = numbers(item.prompt).length >= 2 ? numbers(item.prompt) : [0, numbers(item.prompt)[0]];
      if (item.rule === "n/n" || item.rule === "huge n/n" || item.rule === "n/?=n") expect(item.answer).toBe(1);
      if (item.rule === "n/1") expect(item.answer).toBe(a);
      if (item.rule === "0/n" || item.rule === "0/huge") expect(item.answer).toBe(0);
      expect(String(item.answer).length).toBeLessThanOrEqual(6); // her answer pad takes six digits
      expect(b).not.toBe(0);
    }
    expect(items.filter((i) => numbers(i.prompt).some((n) => n >= 1000)).length).toBeGreaterThanOrEqual(2);
    expect(items.every((i) => i.id.startsWith("division-rules:t1-1:"))).toBe(true);
  });

  it("never uses a number she has already seen (other than 0 and 1)", () => {
    for (const item of items) for (const n of numbers(item.prompt)) if (n > 1) expect(seen.has(n)).toBe(false);
  });

  it("picks the one number left when she has seen every other one (dense: fails if the seen guard is removed)", () => {
    const dense = new Set(Array.from({ length: 98 }, (_, i) => i + 2).filter((n) => n !== 57)); // 2..99 except 57
    const out = generateTransferCheck({ ...base, seenNumbers: dense });
    expect(out[0]!.prompt).toBe("57 ÷ 57 = ?");
    for (const item of out) for (const n of numbers(item.prompt)) if (n > 1) expect(dense.has(n)).toBe(false);
  });

  it("falls back to wider ranges instead of failing when every small number is seen", () => {
    const all = new Set(Array.from({ length: 999 }, (_, i) => i + 1));
    const out = generateTransferCheck({ ...base, seenNumbers: new Set([...all, 1000000, 2000000]) });
    expect(out).toHaveLength(6);
    for (const item of out) for (const n of numbers(item.prompt)) if (n > 1) expect(all.has(n) || n === 1000000 || n === 2000000).toBe(false);
  });

  it("is the same for the same seed and different for a new check", () => {
    expect(generateTransferCheck({ ...base, seenNumbers: seen })).toEqual(items);
    expect(generateTransferCheck({ ...base, seed: "demo-child|hw-math-demo|t1-2", checkId: "t1-2", seenNumbers: seen }).map((i) => i.prompt)).not.toEqual(items.map((i) => i.prompt));
  });

  it("grades with the same rule as the blind check", () => {
    expect(gradeBlindAnswer(items[0]!, "1")).toBe(true);
    expect(gradeBlindAnswer(items[0]!, String(numbers(items[0]!.prompt)[0]))).toBe(false);
  });
});

describe("the skill menu the tutor picks from (BONUS-03)", () => {
  const checkpoints = ["day0", "day7", "day14", "day30"] as const;
  const near = (skill: (typeof BLIND_CHECK_SKILLS)[number], checkpoint: (typeof checkpoints)[number] = "day0") =>
    generateBlindCheck({ childId: "demo-child", skill, checkpoint }).items.filter((item) => item.transfer === "near");

  it("holds eight grade-3 skills, each with code-written checks", () => {
    expect([...BLIND_CHECK_SKILLS].sort()).toEqual([
      "area-of-rectangles", "division-facts", "elapsed-time", "multiplication-facts", "multiply-by-tens",
      "rounding", "three-digit-addition", "three-digit-subtraction",
    ]);
  });

  it("gives whole-number answers and unique item ids at every checkpoint for every skill", () => {
    for (const skill of BLIND_CHECK_SKILLS) {
      for (const checkpoint of checkpoints) {
        const items = generateBlindCheck({ childId: "demo-child", skill, checkpoint }).items;
        expect(new Set(items.map((item) => item.id)).size).toBe(10);
        for (const item of items) expect(Number.isInteger(item.answer) && item.answer >= 0).toBe(true);
      }
    }
  });

  it("three-digit addition: sums are right and need regrouping", () => {
    for (const checkpoint of checkpoints) for (const item of near("three-digit-addition", checkpoint)) {
      const m = /^(\d+) \+ (\d+) = \?$/.exec(item.prompt)!;
      expect(m).not.toBeNull();
      const [a, b] = [Number(m[1]), Number(m[2])];
      expect(item.answer).toBe(a + b);
      expect((a % 10) + (b % 10)).toBeGreaterThanOrEqual(10);
      expect(a + b).toBeLessThanOrEqual(999);
    }
  });

  it("multiplication facts: factors 2 to 10, products right", () => {
    for (const checkpoint of checkpoints) for (const item of near("multiplication-facts", checkpoint)) {
      const m = /^(\d+) × (\d+) = \?$/.exec(item.prompt)!;
      expect(m).not.toBeNull();
      const [a, b] = [Number(m[1]), Number(m[2])];
      for (const f of [a, b]) expect(f >= 2 && f <= 10).toBe(true);
      expect(item.answer).toBe(a * b);
    }
  });

  it("division facts: divide evenly, quotients 2 to 10", () => {
    for (const checkpoint of checkpoints) for (const item of near("division-facts", checkpoint)) {
      const m = /^(\d+) ÷ (\d+) = \?$/.exec(item.prompt)!;
      expect(m).not.toBeNull();
      const [n, d] = [Number(m[1]), Number(m[2])];
      expect(n % d).toBe(0);
      expect(item.answer).toBe(n / d);
      expect(item.answer >= 2 && item.answer <= 10).toBe(true);
    }
  });

  it("multiplying by multiples of ten: products right", () => {
    for (const checkpoint of checkpoints) for (const item of near("multiply-by-tens", checkpoint)) {
      const m = /^(\d+) × (\d+) = \?$/.exec(item.prompt)!;
      expect(m).not.toBeNull();
      const [a, b] = [Number(m[1]), Number(m[2])];
      expect(b % 10).toBe(0);
      expect(item.answer).toBe(a * b);
    }
  });

  it("area of rectangles: length times width", () => {
    for (const checkpoint of checkpoints) for (const item of near("area-of-rectangles", checkpoint)) {
      const m = /(\d+) units long and (\d+) units wide/.exec(item.prompt)!;
      expect(m).not.toBeNull();
      expect(item.answer).toBe(Number(m[1]) * Number(m[2]));
    }
  });

  it("elapsed time: minutes between two clock times, across the hour too", () => {
    let crossed = false;
    for (const checkpoint of checkpoints) for (const item of near("elapsed-time", checkpoint)) {
      const m = /From (\d+):(\d\d) to (\d+):(\d\d)/.exec(item.prompt)!;
      expect(m).not.toBeNull();
      const start = Number(m[1]) * 60 + Number(m[2]);
      const end = Number(m[3]) * 60 + Number(m[4]);
      expect(item.answer).toBe(end - start);
      expect(item.answer > 0 && item.answer < 60).toBe(true);
      if (m[1] !== m[3]) crossed = true;
    }
    expect(crossed).toBe(true);
  });
});

describe("TUTOR-05: a fair check spreads its answers", () => {
  const children = Array.from({ length: 40 }, (_, i) => `child-${i}`);
  it("an elapsed-time check of any checkpoint draws answers from the whole 10-55 minute range", () => {
    for (const checkpoint of ["day0", "day7", "day14", "day30"] as const) {
      const answers = new Set(children.flatMap((childId) => generateBlindCheck({ childId, skill: "elapsed-time", checkpoint }).items.map((item) => item.answer)));
      expect(answers.size, checkpoint).toBeGreaterThanOrEqual(8);
      for (const childId of children.slice(0, 10)) {
        const one = new Set(generateBlindCheck({ childId, skill: "elapsed-time", checkpoint }).items.map((item) => item.answer));
        expect(one.size, `${childId} ${checkpoint}`).toBeGreaterThanOrEqual(4);
      }
    }
  });
  it("some elapsed-time questions cross the hour", () => {
    const items = children.flatMap((childId) => generateBlindCheck({ childId, skill: "elapsed-time", checkpoint: "day0" }).items);
    const crossing = items.filter((item) => { const [a, b] = item.prompt.match(/\d+:\d\d/g)!; return a!.split(":")[0] !== b!.split(":")[0]; });
    expect(crossing.length).toBeGreaterThan(items.length / 10);
  });
  it("every skill's check has at least 4 different answers", () => {
    for (const skill of BLIND_CHECK_SKILLS) {
      for (const childId of children.slice(0, 10)) {
        const answers = new Set(generateBlindCheck({ childId, skill, checkpoint: "day0" }).items.map((item) => item.answer));
        expect(answers.size, `${skill} ${childId}`).toBeGreaterThanOrEqual(4);
      }
    }
  });
});
