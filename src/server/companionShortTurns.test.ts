import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// Human-caught 2026-11-22: a companion talked too much and did not follow up. A shared short-turn default was added then.
// 2026-11-23 (owner): personas, no rules: no cap here. 2026-12-28 (owner): every companion inherits the shared page, so
// long replies are fixed there with a fact, never in one character's page (personaInheritance.test.ts checks them all).
const base = fs.readFileSync(path.join(process.cwd(), "src/souls/companion-base.md"), "utf8");

it("the shared base sets no length default or cap", () => {
  expect(base).not.toMatch(/Most turns are|sentences max|at most (one|two|three|\d) sentences|never more than/i);
});

// Human-caught 2026-12-19: a child complained that her companion talks too much. The shared base still sets no length; the
// persona is where it is fixed. Elli's sheet called her talk "fast and loose" and had her laugh at her own jokes,
// while another companion's sheet calls her brief by nature. Logs counted her words but compared them with nothing.
const elli = fs.readFileSync(path.join(process.cwd(), "src/prompts/companions/elli/personality.md"), "utf8");

it("Elli's persona is a listener who says a little and waits, not a fast talker", () => {
  expect(elli).not.toMatch(/fast and loose|laughs at her own jokes/i);
  expect(elli).toMatch(/then waits/i);
});

// Human-caught 2026-12-27: the same complaint about two other companions. The 12/20 fix lived in one persona, so it was
// lost the day the children chose new companions; replies went from about 25 words to about 70. The lab never compared
// reply length across companions. Now every companion is told a fact about talking aloud: what her words cost in time.
it("every companion knows how long her words take and that the child can only wait", () => {
  expect(base).toMatch(/words take about four seconds/i);
  expect(base).toMatch(/she can only wait/i);
});
