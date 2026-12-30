import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { recordFact } from "../chart/spelling/record";
import { lookAtSession } from "../engine/sessionLook";
import type { BonusState } from "./bonusPhase";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { appendBonusEvent, readBonusEvents, readBonusState, writeBonusState } from "./bonusStore";
import { lessonEvidence, REVIEW_WAIT_MS, reviewOwed } from "./lessonWatch";

/**
 * 2026-12-24: a child finished a lesson and missed every question asked in a new way. The next lesson was already being
 * written while the observer was still reading the session, so it went on to harder numbers and was thrown away.
 * Rule: the session is looked at first, then the next lesson is made; a look that never comes does not hold it back.
 */
const work = "2026-12-10T19:52:00.000Z", now = new Date("2026-12-10T20:00:00.000Z");
const state = (): BonusState => ({ childId: "lab", plan: { plannedBonuses: 2, spacingDays: [0, 0], why: "w", decidedAt: "2026-12-09T20:00:00.000Z" }, checks: [{ skill: "rounding", checkpoint: "day0", right: 6, total: 10, takenAt: "2026-12-09T20:00:00.000Z", answers: [] }],
  cycle: { childId: "lab", taughtSkill: "rounding", plannedBonuses: 2, prizeId: "game:chess", startedAt: "2026-12-09T20:00:00.000Z", finished: [{ bonusId: "b1", finishedAt: work, score: { right: 3, total: 5 } }] } as unknown as BonusState["cycle"],
  bonuses: [{ bonusId: "b1", builtAt: "2026-12-09T20:00:00.000Z", startedAt: "2026-12-10T19:50:00.000Z", finishedAt: work, costUsd: 1 }] });
const answer = { type: "practice_answer", bonusId: "b1", at: work, prompt: "4 + 4", response: "9", correct: false };

describe("review first, then build", () => {
  it("owes a review after new work, until it is looked at or the wait is over", () => {
    const later = (ms: number) => new Date(Date.parse(work) + ms);
    expect(reviewOwed([], now)).toBe(false);
    expect(reviewOwed([answer], now)).toBe(true);
    expect(reviewOwed([answer, { type: "session_looked", at: now.toISOString(), until: later(1000).toISOString() }], now)).toBe(false);
    expect(reviewOwed([{ type: "session_looked", at: work, until: later(-1000).toISOString() }, answer], now)).toBe(true);
    expect(reviewOwed([answer], later(REVIEW_WAIT_MS))).toBe(false);
  });

  it("shows the observer what she answered on the questions right after a lesson", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-review-"));
    writeBonusState(state(), root);
    appendBonusEvent("lab", { type: "lesson_check_graded", at: work, bonusId: "b1", answers: [{ prompt: "What is halfway?", way: "different", response: "12", correct: false }] }, root);
    const { rows } = lessonEvidence("lab", { from: "2026-12-10T19:00:00.000Z", to: now.toISOString() }, root);
    expect(rows.map((row) => row.text)).toEqual([expect.stringMatching(/after tutor lesson b1.*"What is halfway\?" -> "12" wrong/)]);
    expect(rows.every((row) => row.answer)).toBe(true);
    fs.rmSync(root, { recursive: true, force: true });
  });

  const stop: Array<() => void> = [];
  afterEach(() => { for (const end of stop.splice(0)) end(); vi.unstubAllEnvs(); });
  function start(reviewFirst: boolean) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-review-")), charts = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-review-chart-"));
    vi.stubEnv("SUNNY_CHART_DIR", charts);
    const db = openChart("lab"); recordFact(db, "tutor.practice_answer", { correct: false, itemId: "s1:1", prompt: "Round 852 to the nearest hundred.", response: "800", reviewId: null, runId: "r1", setId: "s1", skill: "rounding", transfer: "near" }, { occurred_at: "2026-12-09T19:00:00.000Z" }); recordFact(db, "session.started", { sessionId: "s1", childId: "lab", subject: null, homeworkId: null, companion: null, startedAt: "2026-12-10T19:49:00.000Z", gitCommit: null, host: null, userAgent: null, network: { interface: null, vpnLikely: null }, source: "live" }, { occurred_at: "2026-12-10T19:49:00.000Z" }); db.close();
    writeBonusState(state(), root); appendBonusEvent("lab", answer, root);
    const clock = { now };
    const deliver = vi.fn(async () => ({ bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: '<script>parent.postMessage({type:"bonus_complete",right:1,total:1},"*")</script>', usage: { inputTokens: 1, outputTokens: 1 } }));
    const app = express(); app.use(express.json());
    registerBonusRoutes(app, { contextRoot: root, env: { SUNNY_BONUS_NODE: "lab" }, now: () => clock.now, loadChart: () => ({}), deliver, grantPrize: vi.fn(), prizeReady: () => true, reviewFirst } as BonusRouteDeps);
    const server = app.listen(0); stop.push(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }); });
    return { root, deliver, clock, view: async () => await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/lab`)).json() as Record<string, unknown> };
  }
  const look = (fail = false) => lookAtSession({ childId: "lab", sessionId: "s1", heard: [], cycles: [], now, fault: () => {}, ask: async () => { if (fail) throw new Error("no answer"); return { model: "lab", reply: { feeling: "steady", feeling_why: "w", earlier: [], helped_rows: [], lesson: "none", for_parent: "p", could_not_tell: "",
    notices: [{ same_as: "", what: "Halfway means nothing to her yet", quote: "", rows: [2], sure: "sure", who: "teaching", subject: "math", change: "Let her find the middle", expect: "e" }] } }; } });

  it("makes no lesson until the session was looked at, and then gives the tutor what was seen", async () => {
    const lab = start(true);
    expect(await lab.view()).toMatchObject({ phase: "not-ready", practice: true });
    expect(lab.deliver).not.toHaveBeenCalled();
    await look();
    await vi.waitFor(() => expect(readBonusState("lab", lab.root).bonuses).toHaveLength(2));
    const folder = (lab.deliver.mock.calls as unknown as [{ folder: Record<string, unknown> }][])[0]![0].folder;
    expect(folder.watchedSessions).toContain("Do differently: Let her find the middle");
    // 2026-12-25: a skill slipped for weeks and the tutor was handed a summary. It gets every answer she gave.
    expect(folder.everyAnswerSheGave).toEqual(['Round 852 to the nearest hundred. | 2026-12-09 "800" wrong']);
    expect(lab.deliver).toHaveBeenCalledTimes(1);
    // Contract 87: and the same lookup the Planner has, over her own chart, with her open problems.
    const { desk } = (lab.deliver.mock.calls as unknown as [{ desk: { look: { run: (state: null, input: unknown) => unknown }; text: () => string } }][])[0]![0];
    expect(desk.look.run(null, { sql: "SELECT asked, wrote FROM answers" })).toMatchObject({ ok: true, result: { rows: [{ asked: "Round 852 to the nearest hundred.", wrote: "800" }] } });
    expect(desk.text()).toMatch(/open problems/i);
  });

  it("goes on without the look when the look fails", async () => {
    const lab = start(true); await look(true);
    await vi.waitFor(() => expect(readBonusState("lab", lab.root).bonuses).toHaveLength(2));
    expect(readBonusEvents("lab", lab.root).some((row) => row.type === "session_looked")).toBe(true);
  });

  it("goes on without the look when none comes in time", async () => {
    const lab = start(true); lab.clock.now = new Date(Date.parse(work) + REVIEW_WAIT_MS);
    expect((await lab.view()).phase).toBe("building");
    await vi.waitFor(() => expect(lab.deliver).toHaveBeenCalledTimes(1));
  });
});
