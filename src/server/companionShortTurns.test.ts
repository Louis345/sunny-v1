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
