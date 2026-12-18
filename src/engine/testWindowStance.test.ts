import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TEST_WINDOW } from "./learningCycleRuntime";

// Owner 2026-12-03: before a test the Planner gave a strong child one short Boss ("she's ready, keep it light"); the
// owner expected her to practise everything the test covers and, once she shows mastery, to be stretched. Why the lab
// missed it: the next-board question named the test date but said nothing of what a tutor does with it.
describe("the next-board tutor knows what a test ahead means", () => {
  it("says it plainly, as a tutor would", () => {
    expect(TEST_WINDOW).toMatch(/everything the test covers/);
    expect(TEST_WINDOW).toMatch(/stretch/);
  });
  it("reaches the spelling and the math next-board question", () => {
    const source = readFileSync(resolve(__dirname, "learningCycleRuntime.ts"), "utf8");
    // REL-01: both subjects ask through the one tutor opening; each goal line carries the test window.
    const prompts = source.split("openingFor(\"").slice(1);
    expect(prompts.map(prompt => prompt.slice(0, 5))).toEqual(["math\"", "spell"]);
    for (const prompt of prompts) expect(prompt.slice(0, 400)).toContain("${TEST_WINDOW}");
  });
});
