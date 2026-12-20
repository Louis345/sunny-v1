import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// Reina, 2026-11-22: "it talks too much and doesn't follow up." A shared short-turn default was added for that.
// 2026-11-23 (owner): personas, no rules. How much a companion says is her persona's; the shared base states the
// situation and how Sunny works, nothing about length. If replies run long, the persona is where that is fixed.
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
