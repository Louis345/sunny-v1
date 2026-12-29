import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bonusPhase, rescueDue, type BonusState } from "./bonusPhase";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { readBonusEvents, readBonusState, writeBonusState } from "./bonusStore";
import type { TutorAsk } from "./bonusTutor";
import { HARDER_QUESTIONS, harderDue, keptQuestions, ROUNDS_A_DAY, skillShown, workedOut, type HarderAsk } from "./harderRounds";
import { mathStars, type FinishedSet } from "./practiceLoop";

/**
 * 2026-12-28: a child was right on 19 of 20 and her door still held only more of the same, with another lesson on it
 * planned. A person had to say so. Rule: once a skill is shown, the tutor itself decides what harder thinking comes
 * next; code works out every answer; her stars, prize and challenge stay as they are. Every child here is invented.
 */
process.env.TZ = "America/New_York";
const NOW = "2026-12-20T20:00:00.000Z", usage = { inputTokens: 1, outputTokens: 1 };
const set = (n: number, right: number, more: Partial<FinishedSet> = {}): FinishedSet => ({ setId: `s${n}`, skill: "three-digit-addition", finishedAt: `2026-12-${17 + n}T20:00:00.000Z`, right, total: 10, overall: { right, total: 10 }, lit: right >= 7, last: { itemId: `s${n}:10`, correct: true }, ...more });
const child = (sets: FinishedSet[], more: Partial<BonusState> = {}): BonusState => ({
  childId: "lab", skills: { taught: "three-digit-addition", why: "w", pickedAt: "2026-12-16T20:00:00.000Z" }, checks: [{ skill: "three-digit-addition", checkpoint: "day0", right: 4, total: 10, takenAt: "2026-12-16T20:00:00.000Z", answers: [] }],
  plan: { plannedBonuses: 2, spacingDays: [0, 3], why: "w", decidedAt: "2026-12-16T21:00:00.000Z" },
  cycle: { childId: "lab", taughtSkill: "three-digit-addition", plannedBonuses: 2, prizeId: "game:chess", startedAt: "2026-12-16T21:00:00.000Z", finished: [{ bonusId: "b1", finishedAt: "2026-12-16T22:00:00.000Z", score: { right: 4, total: 5 } }] } as unknown as BonusState["cycle"],
  bonuses: [{ bonusId: "b1", builtAt: "2026-12-16T21:00:00.000Z", startedAt: "2026-12-16T21:30:00.000Z", finishedAt: "2026-12-16T22:00:00.000Z", costUsd: 1 }],
  practice: { started: sets.length, sets, open: null, carry: [], prompts: {}, reused: 0 }, ...more });
const question = (i: number) => ({ prompt: `Lab puzzle ${i}: a crate holds ${i + 10} jars. You have 3 crates and give away 4 jars. How many jars are left?`, working: `(${i + 10} * 3) - 4` });
const answerOf = (i: number) => (i + 10) * 3 - 4;
const round = (from = 0) => ({ idea: "two-step stories", why: "She is ready", aheadOfGrade: true, expectedRight: 5, questions: Array.from({ length: 10 }, (_, i) => question(from + i)), usage });

describe("when a skill is shown", () => {
  const at = new Date(NOW);
  it("takes two rounds in a row at nine of ten, or a first check at nine", () => {
    expect(skillShown(child([set(1, 9), set(2, 10)]))).toBe(true);
    expect(skillShown(child([set(1, 9), set(2, 8)]))).toBe(false);
    expect(skillShown(child([set(1, 10)]))).toBe(false);
    const first = child([]); first.checks[0]!.right = 9;
    expect(skillShown(first)).toBe(true);
    expect(skillShown(child([set(1, 9), set(2, 9, { reviewOnly: true })]))).toBe(false);
  });

  it("calls the tutor instead of the next planned lesson on the same skill", () => {
    expect(bonusPhase(child([set(1, 9), set(2, 10)]), at)).toEqual({ phase: "needs-tutor" });
    const ready = child([set(1, 9), set(2, 10)], { harder: [{ id: "h1", runId: "r1", madeAt: NOW, idea: "i", why: "w", aheadOfGrade: false, expectedRight: 5, costUsd: 0, questions: [] }] });
    // Three days after the first lesson the plan's second one would be due: she has shown the skill, so it is not made.
    expect(bonusPhase(ready, new Date("2026-12-21T20:00:00.000Z"))).not.toEqual({ phase: "needs-tutor" });
  });

  it("lets the lesson after a not-yet come first, so her last star can light", () => {
    const again = child([set(1, 9), set(2, 10)], { loops: [{ skill: "three-digit-addition", loop: 1, outcome: "not-yet", runId: "r1" }] as unknown as BonusState["loops"], cycle: null, plan: null });
    expect(skillShown(again)).toBe(false);
    expect(bonusPhase(again, at)).toEqual({ phase: "needs-tutor" });
  });

  it("makes at most a few rounds a day and none while one waits", () => {
    const shown = child([set(1, 9), set(2, 10)]), made = (id: string, setId?: string) => ({ id, runId: "r1", madeAt: NOW, idea: "i", why: "w", aheadOfGrade: false, expectedRight: 5, costUsd: 0, questions: [], ...(setId ? { setId } : {}) });
    expect(harderDue(shown, at)).toBe(true);
    expect(harderDue({ ...shown, harder: [made("h1")] }, at)).toBe(false);
    expect(harderDue({ ...shown, harder: [made("h1", "s3")] }, at)).toBe(true);
    expect(harderDue({ ...shown, harder: Array.from({ length: ROUNDS_A_DAY }, (_, i) => made(`h${i}`, `s${i}`)) }, at)).toBe(false);
  });

  it("teaches after one hard round with under half right, never more of the same", () => {
    const low = child([set(1, 9), set(2, 10), set(3, 3, { total: 8, overall: { right: 3, total: 8 }, lit: false, harder: "two-step stories" })]);
    expect(rescueDue(low, at)).toBe(true);
    expect(rescueDue(child([set(1, 9), set(2, 10), set(3, 5, { total: 8, overall: { right: 5, total: 8 }, lit: false, harder: "x" })]), at)).toBe(false);
  });

  it("keeps one price for a star: seven right", () => {
    const six = child([set(3, 6, { total: 8, overall: { right: 6, total: 8 }, harder: "x" })]);
    expect(mathStars(six, at)).toMatchObject({ filled: 1, part: 0.86 }); // the lesson's star, and six of seven
  });
});

describe("the answers", () => {
  it("are worked out by code", () => {
    expect(workedOut("(402 - 171) * 2")).toBe(462);
    expect(workedOut("7 × 6 ÷ 2")).toBe(21);
    expect(workedOut("3 + 4 * (2 - 1) / 2")).toBe(5);
    for (const bad of ["12", "10 / 4", "3 - 9", "2 ** 3", "process.exit()", "(1 + 2", "1 / 0", "", "999999 * 2"]) expect(workedOut(bad), bad).toBeNull();
  });

  it("must match a reader who never saw them; unclear, repeated and changed ones are dropped", () => {
    const questions = [question(0), question(1), question(2), question(2), { prompt: "Lab: no sum here?", working: "7" }];
    const { kept, dropped } = keptQuestions(questions, [answerOf(0), 999, null, answerOf(2), 7], new Set([question(0).prompt.toUpperCase()]));
    expect(kept).toEqual([]);
    expect(dropped).toHaveLength(5);
    expect(keptQuestions([question(0)], [answerOf(0)], new Set()).kept).toEqual([{ prompt: question(0).prompt, answer: answerOf(0) }]);
  });
});

describe("at her door", () => {
  const stop: Array<() => void> = [];
  afterEach(() => { for (const end of stop.splice(0)) end(); });
  function start(state: BonusState, solve = (prompts: readonly string[]) => prompts.map((p) => answerOf(Number(/puzzle (\d+)/.exec(p)![1])))) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-harder-"));
    writeBonusState(state, root);
    let from = -10;
    const makeHarder = vi.fn(async (_ask: HarderAsk) => round(from += 10)), solveBlind = vi.fn(async (prompts: readonly string[]) => ({ answers: solve(prompts), usage }));
    const deliver = vi.fn(async (_ask: TutorAsk) => ({ bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: '<script>parent.postMessage({type:"bonus_complete",right:1,total:1},"*")</script>', usage }));
    const app = express(); app.use(express.json());
    registerBonusRoutes(app, { contextRoot: root, env: { SUNNY_BONUS_NODE: "lab" }, now: () => new Date(NOW), loadChart: () => ({}), deliver, makeHarder, solveBlind, grantPrize: vi.fn(), prizeReady: () => true } as BonusRouteDeps);
    const server = app.listen(0); stop.push(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/lab`;
    const post = async (route: string, body: unknown = {}) => await (await fetch(base + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json() as any;
    const settled = async () => { for (let i = 0; i < 100; i++) { const view = await (await fetch(base)).json() as any; if (view.phase !== "building") return view; await new Promise((r) => setTimeout(r, 10)); } throw new Error("never settled"); };
    const play = async (right: number) => { let { set } = await post("/set"), out: any = null; const total = set.total as number;
      for (let i = 0; i < total; i++) { const n = Number(/puzzle (\d+)/.exec(set.item.prompt)?.[1]); out = await post("/set/answer", { setId: set.setId, itemId: set.item.id, response: i < right ? String(answerOf(n)) : "1" }); set = out.set; }
      return { total, out }; };
    return { root, makeHarder, solveBlind, deliver, post, settled, play, state: () => readBonusState("lab", root) };
  }

  it("asks the tutor by itself, and her next round is what the tutor chose", async () => {
    const lab = start(child([set(1, 9), set(2, 10)]));
    expect(await lab.settled()).toMatchObject({ practice: true });
    expect(lab.makeHarder).toHaveBeenCalledTimes(1);
    expect(lab.makeHarder.mock.calls[0]![0].folder).toHaveProperty("student");
    expect(lab.solveBlind.mock.calls[0]![0].join(" ")).not.toMatch(/\* 3/); // the reader never sees the working
    const { total, out } = await lab.play(6);
    expect(total).toBe(HARDER_QUESTIONS);
    expect(out).toMatchObject({ finished: true, round: { right: 6, asked: 8 } });
    const rows = readBonusEvents("lab", lab.root).filter((row) => row.type === "practice_set_answer");
    expect(new Set(rows.map((row) => row.skill))).toEqual(new Set(["harder: two-step stories"])); // never counted as the plain skill
    expect(lab.state().harder![0]).toMatchObject({ setId: "s3" });
    // The next one is made with what she did in this one.
    await lab.settled();
    expect(lab.makeHarder).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(lab.makeHarder.mock.calls[1]![0].rounds)).toMatch(/two-step stories.*Lab puzzle/);
  });

  it("gives a lesson on the idea after a round she could not do", async () => {
    const lab = start(child([set(1, 9), set(2, 10)]));
    await lab.settled(); await lab.play(2); await lab.settled();
    expect(lab.deliver).toHaveBeenCalledTimes(1);
    expect(lab.deliver.mock.calls[0]![0]).toMatchObject({ idea: "two-step stories" });
    expect(lab.makeHarder).toHaveBeenCalledTimes(1);
  });

  it("falls back to her ordinary round when too few questions hold up, and says so", async () => {
    const lab = start(child([set(1, 9), set(2, 10)]), (prompts) => prompts.map(() => null as unknown as number));
    expect(await lab.settled()).toMatchObject({ practice: true, door: { state: "glowing" } });
    expect(lab.makeHarder).toHaveBeenCalledTimes(2); // one repair, then stop
    expect(lab.makeHarder.mock.calls[1]![0].repairNotes?.length).toBeGreaterThan(0);
    expect((await lab.post("/set")).set.item.prompt).toMatch(/\d+ \+ \d+/);
    await lab.settled(); expect(lab.makeHarder).toHaveBeenCalledTimes(2);
  });
});
