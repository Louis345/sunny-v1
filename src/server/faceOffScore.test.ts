import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { recordFaceOffRow } from "../chart/companionAssignment";
import { keepFaceOffLine } from "./faceOffMemory";
import { faceOffScores, sharedPhrase, stageVerdicts } from "./faceOffScore";

/** The battle's scorecard (owner, 2027-01-01): code counts it from her record, so the AI that makes a stage never marks its own work. */
const roots: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); roots.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })); });
const chart = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-face-off-score-")); roots.push(dir); vi.stubEnv("SUNNY_CHART_DIR", path.join(dir, "charts")); vi.stubEnv("SUNNY_STATELESS_RUN", "false"); return dir; };
const battle = { offerId: "a", currentId: "elli", challengerId: "hikari", winnerId: "hikari", starsCurrent: 4, starsChallenger: 5, at: "2027-01-10T16:00:00.000Z", seconds: 300 };
const asked = (count: number) => Array.from({ length: count }, () => ({ id: "who-knows-me", chosenBy: "the show", held: true, seconds: 30, question: "What do I love?" }));

describe("the scorecard", () => {
  it("finds a phrase both said, and spelling a word aloud is not a repeat", () => {
    expect(sharedPhrase("Garden, like a tiny green castle!", "A door like a tiny green castle")).toBe(true);
    expect(sharedPhrase("G-A-R-D-E-N, garden.", "Spell it: G-A-R-D-E-N.")).toBe(false);
  });

  it("is full for a close, fresh, talkative battle she finished", () => {
    const rootDir = chart();
    keepFaceOffLine({ childId: "tester", offerId: "a", companionId: "elli", moment: "why", text: "I bring tea and quiet songs" }, { rootDir });
    keepFaceOffLine({ childId: "tester", offerId: "a", companionId: "hikari", moment: "why", text: "Clouds follow me everywhere today" }, { rootDir });
    recordFaceOffRow("tester", { ...battle, stage: "sunny-garden", rounds: asked(5) });
    expect(faceOffScores("tester", { rootDir })).toEqual([expect.objectContaining({ offerId: "a", stage: "sunny-garden", finished: 100, close: 100, talked: 100, fresh: 100, score: 100 })]);
  });

  it("drops for a repeated line, a runaway and a quiet child, and a battle she left counts as zero", () => {
    const rootDir = chart(), say = (offerId: string, companionId: string, text: string) => keepFaceOffLine({ childId: "tester", offerId, companionId, moment: "teach", text }, { rootDir });
    say("a", "elli", "It is like a tiny green castle"); say("a", "hikari", "Oh, like a tiny green castle too"); say("left", "elli", "Hello there");
    recordFaceOffRow("tester", { ...battle, starsCurrent: 0, rounds: asked(1) });
    const scores = faceOffScores("tester", { rootDir }), held = scores.find((row) => row.offerId === "a"), left = scores.find((row) => row.offerId === "left");
    expect(held).toMatchObject({ stage: "neon-night", finished: 100, close: 0, talked: 20, fresh: 50 });
    expect(left).toMatchObject({ offerId: "left", finished: 0, score: 0 });
  });
});

it("leaves out a battle from before rounds were kept: unknown is not zero", () => {
  const rootDir = chart(); recordFaceOffRow("tester", battle);
  expect(faceOffScores("tester", { rootDir })).toEqual([]);
});

describe("what happens to a stage is a rule, not an opinion", () => {
  const on = (stage: string, ...scores: number[]) => scores.map((score) => ({ stage, score }));
  it("says too early until two battles, then keeps or retires it against the others", () => {
    const verdict = (rows: Array<{ stage: string; score: number }>) => Object.fromEntries(stageVerdicts(rows).map((row) => [row.stage, row.verdict]));
    expect(verdict([...on("old", 70, 70), ...on("new", 20)])).toEqual({ old: "keep", new: "too early" });
    expect(verdict([...on("old", 70, 70), ...on("new", 50, 50)])).toEqual({ old: "keep", new: "retire" });
    expect(verdict([...on("old", 70, 70), ...on("new", 66, 66)])).toEqual({ old: "keep", new: "keep" }); // a few points are chance
    expect(verdict(on("only", 10, 10))).toEqual({ only: "keep" }); // never the last one
  });
});
