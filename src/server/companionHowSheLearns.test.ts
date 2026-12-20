import { expect, it } from "vitest";
import { formatCompanionChildFacts, readCompanionChildFacts } from "./companionChildFacts";

// Human-caught 2026-12-19: a child complained that her companion talks too much.
// Why the human caught it: the owner heard her frustration at the kiosk. Why logs did not: every reply logged
// `[companion] [reply] [said] words=N` as a success and nothing compared N with what the child can take in. Why the
// lab missed it: no lab gave the companion a child whose chart says long spoken explanations do not work. The chart
// already held "what works" and "what doesn't work" for her and the Planner read them; her companion was handed only
// her favorite things. Invariant: what works and what does not work for the child, from her chart, reaches her companion.

const chartWith = (aboutHer: string | null) => ({
  identity: { displayName: "Kit", ttsName: "Kit" },
  demographics: { age: 9, grade: 3 },
  childVoice: { favorites: [], aboutHer, recentSignals: [] },
}) as never;

const ABOUT_KIT = [
  "## What Works", "", "- **One instruction at a time** — never stack directions", "- Short sentences", "",
  "## What Doesn't Work", "", "- Long spoken explanations: she drifts after the first sentence", "",
  "## Favorite Things", "", "- Shows: Doraemon", "",
].join("\n");

it("her companion is told what works and what does not work for her, from her chart", () => {
  const facts = formatCompanionChildFacts(readCompanionChildFacts("kit", { chart: chartWith(ABOUT_KIT) })) ?? "";
  expect(facts).toContain("One instruction at a time");
  expect(facts).toContain("Short sentences");
  expect(facts).toContain("Long spoken explanations: she drifts after the first sentence");
  expect(facts).toContain("Doraemon");
  expect(facts).not.toContain("**");
});

it("a chart without those sections adds no line about them", () => {
  const facts = formatCompanionChildFacts(readCompanionChildFacts("kit", { chart: chartWith("## Favorite Things\n\n- Shows: Doraemon\n") })) ?? "";
  expect(facts).toContain("Doraemon");
  expect(facts).not.toMatch(/what works|does not work/i);
});
