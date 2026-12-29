import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { recordFact } from "../chart/spelling/record";
import { lookAtSession } from "../engine/sessionLook";
import { bonusPhase, type BonusState } from "./bonusPhase";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { appendBonusEvent, readBonusState, writeBonusState } from "./bonusStore";
import { askToTeachAgain, lessonEvidence, TEACH_AGAIN_IN_A_ROW } from "./lessonWatch";

/**
 * 2026-12-29: a child finished a lesson and missed most of it. The observer saw it and asked for another lesson, but it
 * could only change a lesson she had not finished, so her tutor was not called until the day the plan had set.
 * Rule: a finished lesson the observer says did not teach her is taught another way next, not on the planned day.
 */
const work = "2026-12-10T19:52:00.000Z", now = new Date("2026-12-10T20:00:00.000Z"), soon = new Date("2026-12-10T21:00:00.000Z");
const lesson = (id: string, over = {}) => ({ bonusId: id, builtAt: "2026-12-09T20:00:00.000Z", startedAt: "2026-12-10T19:50:00.000Z", finishedAt: work, costUsd: 1, ...over });
const state = (over: Partial<BonusState> = {}): BonusState => ({ childId: "lab", plan: { plannedBonuses: 3, spacingDays: [0, 3, 6], why: "w", decidedAt: "2026-12-09T20:00:00.000Z" }, checks: [{ skill: "rounding", checkpoint: "day0", right: 6, total: 10, takenAt: "2026-12-09T20:00:00.000Z", answers: [] }],
  cycle: { childId: "lab", taughtSkill: "rounding", plannedBonuses: 3, prizeId: "game:chess", startedAt: "2026-12-09T20:00:00.000Z", finished: [{ bonusId: "b1", finishedAt: work, score: { right: 1, total: 5 } }] } as unknown as BonusState["cycle"],
  bonuses: [lesson("b1")], ...over });
const ask = { now, lookedUntil: now.toISOString(), why: "Start from what she can count" };

describe("the observer can have a finished lesson taught another way", () => {
  it("waits for the planned day when nobody asked, and calls the tutor at once when the observer did", () => {
    expect(bonusPhase(state(), soon)).toMatchObject({ phase: "waiting" });
    const asked = askToTeachAgain(state(), ask)!;
    expect(asked.teachAgain).toMatchObject({ after: "b1", why: "Start from what she can count" });
    expect(bonusPhase(asked, soon)).toEqual({ phase: "needs-tutor" });
  });

  it("is over once the new lesson is there, and the plan's own wait comes back after it", () => {
    const asked = askToTeachAgain(state(), ask)!, made = { ...asked, bonuses: [...asked.bonuses, lesson("b2", { startedAt: null, finishedAt: null, rework: true })] };
    expect(bonusPhase(made, soon)).toEqual({ phase: "ready", bonusId: "b2" });
    const done = { ...made, bonuses: made.bonuses.map(row => ({ ...row, finishedAt: row.finishedAt ?? soon.toISOString() })), cycle: { ...made.cycle!, finished: [...made.cycle!.finished, { ...made.cycle!.finished[0]!, bonusId: "b2", finishedAt: soon.toISOString() }] } };
    expect(bonusPhase(done, soon)).toMatchObject({ phase: "waiting" });
  });

  it("comes before harder rounds on a skill she has shown", () => {
    const shown = state({ checks: [{ skill: "rounding", checkpoint: "day0", right: 10, total: 10, takenAt: "2026-12-09T20:00:00.000Z", answers: [] }] });
    expect(bonusPhase({ ...askToTeachAgain(shown, ask)!, harder: [{ id: "h1", runId: "r1" }] as unknown as BonusState["harder"] }, soon)).toEqual({ phase: "needs-tutor" });
  });

  it("asks nothing about a lesson she finished after the look, while another waits, or for homework that is urgent", () => {
    expect(askToTeachAgain(state(), { ...ask, lookedUntil: "2026-12-10T19:51:00.000Z" })).toBeNull();
    expect(askToTeachAgain(state({ bonuses: [lesson("b1"), lesson("b2", { startedAt: null, finishedAt: null })] }), ask)).toBeNull();
    expect(askToTeachAgain(state({ focus: { lessons: [] } as unknown as BonusState["focus"] }), ask)).toBeNull();
    expect(askToTeachAgain(state({ cycle: null }), ask)).toBeNull();
    expect(askToTeachAgain(askToTeachAgain(state(), ask)!, ask)).toBeNull();
  });

  it("stops after three in a row, so it can never go round for ever", () => {
    expect(TEACH_AGAIN_IN_A_ROW).toBe(3);
    const again = ["b2", "b3", "b4"].map(id => lesson(id, { rework: true }));
    const after = (rows: typeof again) => state({ bonuses: [lesson("b1"), ...rows], cycle: { ...state().cycle!, finished: ["b1", ...rows.map(row => row.bonusId)].map(id => ({ ...state().cycle!.finished[0]!, bonusId: id })) } });
    expect(askToTeachAgain(after(again.slice(0, 2)), ask)).not.toBeNull();
    expect(askToTeachAgain(after(again), ask)).toBeNull();
  });

  const stop: Array<() => void> = [];
  afterEach(() => { for (const end of stop.splice(0)) end(); vi.unstubAllEnvs(); });
  async function session(answer: "none" | "change", window = { from: "2026-12-10T19:49:00.000Z" }) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-again-")), charts = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-again-chart-"));
    vi.stubEnv("SUNNY_CHART_DIR", charts);
    const db = openChart("lab"); recordFact(db, "session.started", { sessionId: "s1", childId: "lab", subject: null, homeworkId: null, companion: null, startedAt: window.from, gitCommit: null, host: null, userAgent: null, network: { interface: null, vpnLikely: null }, source: "live" }, { occurred_at: window.from }); db.close();
    writeBonusState(state(), root); appendBonusEvent("lab", { type: "practice_answer", bonusId: "b1", at: "2026-12-10T19:51:00.000Z", prompt: "4 + 4", response: "9", correct: false }, root);
    const deliver = vi.fn(async (_ask: unknown) => ({ bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: '<script>parent.postMessage({type:"bonus_complete",right:1,total:1},"*")</script>', usage: { inputTokens: 1, outputTokens: 1 } }));
    const app = express(); app.use(express.json());
    registerBonusRoutes(app, { contextRoot: root, env: { SUNNY_BONUS_NODE: "lab" }, now: () => now, loadChart: () => ({}), deliver, grantPrize: vi.fn(), prizeReady: () => true, reviewFirst: true } as unknown as BonusRouteDeps);
    const server = app.listen(0), url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/lab`;
    stop.push(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(charts, { recursive: true, force: true }); });
    let question = "";
    const look = await lookAtSession({ childId: "lab", sessionId: "s1", heard: [], cycles: [], now, fault: () => {}, ask: async text => { question = text; return { model: "lab", reply: { feeling: "steady", feeling_why: "w", earlier: [], helped_rows: [], lesson: answer, for_parent: "p", could_not_tell: "",
      notices: [{ same_as: "", what: "She counted by ones", quote: "", rows: [2], sure: "sure", who: "teaching", subject: "math", change: "Start from what she can count", expect: "e" }] } }; } });
    return { root, deliver, question, look, view: async () => await (await fetch(url)).json() as Record<string, unknown> };
  }

  it("asks the observer whether the finished lesson did its job, and makes the next one from what it says", async () => {
    const lab = await session("change");
    expect(lab.question).toMatch(/She finished tutor lesson b1/); expect(lab.question).not.toMatch(/In lesson, answer none\./);
    expect(lab.look).toMatchObject({ lesson: "change" });
    await vi.waitFor(() => expect(readBonusState("lab", lab.root).bonuses).toHaveLength(2));
    const saved = readBonusState("lab", lab.root);
    expect(saved.bonuses[1]).toMatchObject({ bonusId: "b2", rework: true });
    expect(saved.cycle).toMatchObject({ plannedBonuses: 4 }); expect(saved.cycle!.finished).toHaveLength(1);
    expect((lab.deliver.mock.calls[0]![0] as { folder: Record<string, unknown> }).folder.watchedSessions).toContain("Do differently: Start from what she can count");
    expect(await lab.view()).toMatchObject({ phase: "ready", bonusId: "b2" });
    expect(lab.deliver).toHaveBeenCalledTimes(1);
  });

  it("changes nothing when the lesson did its job", async () => {
    const lab = await session("none");
    expect(lab.look).toMatchObject({ lesson: "none" });
    expect(readBonusState("lab", lab.root).teachAgain).toBeUndefined();
    expect(await lab.view()).toMatchObject({ phase: "waiting" }); expect(lab.deliver).not.toHaveBeenCalled();
  });

  it("asks only about a lesson finished in the session it watched", async () => {
    const lab = await session("change", { from: "2026-12-10T19:55:00.000Z" });
    expect(lab.question).not.toMatch(/She finished/);
    expect(lessonEvidence("lab", { from: "2026-12-10T19:55:00.000Z", to: now.toISOString() }, lab.root).finishedLesson).toBeUndefined();
    expect(readBonusState("lab", lab.root).teachAgain).toBeUndefined();
  });
});
