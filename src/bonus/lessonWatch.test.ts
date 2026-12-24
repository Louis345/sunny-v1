import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { registerBonusRoutes } from "./bonusRoutes";
import { appendBonusEvent, readBonusState, writeBonusState, writeLesson } from "./bonusStore";
import { lookAtSession } from "../engine/sessionLook";
import { openChart } from "../chart/db";
import { recordFact } from "../chart/spelling/record";
import type { BonusState } from "./bonusPhase";
import { bonusPhase } from "./bonusPhase";
import { LESSON_CONTRACT, lessonContractProblems, lessonWishes } from "./bonusTutor";
import { lessonHistory, pageWithPlace, setLessonAside } from "./lessonWatch";

// OBSERVER-01 (2026-12-23): a lesson of 36 questions kept going while a child missed the same kind of step six times and
// said so out loud; she left, came back, and it began again at question 1.
const now = new Date("2026-12-10T20:00:00.000Z");
const state = (): BonusState => ({ childId: "lab", plan: { plannedBonuses: 2, spacingDays: [0, 3], why: "w", decidedAt: "2026-12-09T20:00:00.000Z" }, checks: [{ skill: "rounding", checkpoint: "day0", right: 6, total: 10, takenAt: "2026-12-09T20:00:00.000Z", answers: [] }],
  cycle: { childId: "lab", taughtSkill: "rounding", plannedBonuses: 2, prizeId: "game:chess", startedAt: "2026-12-09T20:00:00.000Z", finished: [] } as unknown as BonusState["cycle"],
  bonuses: [{ bonusId: "b1", builtAt: "2026-12-09T20:00:00.000Z", startedAt: "2026-12-10T19:50:00.000Z", finishedAt: null, costUsd: 1 }] });

describe("a lesson that adapts", () => {
  it("puts away a lesson that is not working, lights no bar for it, and has a different one made now", () => {
    const after = setLessonAside(state(), { now, lastAnswerAt: null, lookedUntil: now.toISOString(), why: "the words got in the way" })!;
    expect(after.bonuses[0]).toMatchObject({ setAsideAt: now.toISOString(), setAsideWhy: "the words got in the way" });
    expect(after.cycle!.finished).toHaveLength(0); expect(bonusPhase(after, now)).toEqual({ phase: "needs-tutor" });
  });

  it("never takes a lesson away while she is in it, one she never opened, or more than two in a day", () => {
    const ask = { now, lastAnswerAt: null as string | null, lookedUntil: now.toISOString(), why: "x" };
    expect(setLessonAside(state(), { ...ask, lastAnswerAt: new Date(+now + 1000).toISOString() })).toBeNull();
    expect(setLessonAside({ ...state(), bonuses: [{ ...state().bonuses[0]!, startedAt: null }] }, ask)).toBeNull();
    const gone = (id: string) => ({ ...state().bonuses[0]!, bonusId: id, setAsideAt: now.toISOString(), setAsideWhy: "x" });
    expect(setLessonAside({ ...state(), bonuses: [gone("b1"), gone("b2"), { ...state().bonuses[0]!, bonusId: "b3" }] }, ask)).toBeNull();
  });

  it("opens where she left it", () => {
    const page = pageWithPlace("<!doctype html><html><head><title>x</title></head><body></body></html>", '{"step":7,"x":"</script>"}');
    expect(page).toMatch(/^<!doctype html><html><head><script>window\.sunnySaved=/);
    expect(page.match(/<\/script>/g)).toHaveLength(1);
    expect(pageWithPlace("<!doctype html><html><body>", null)).toMatch(/^<!doctype html><html><script>/);
    expect(pageWithPlace("<p>x</p>", null)).toContain("window.sunnySaved=null");
  });

  it("tells the tutor the shape of a lesson, and names the parts a page left out without refusing it", () => {
    expect(LESSON_CONTRACT).toMatch(/one idea.*about five questions/i); expect(LESSON_CONTRACT).toMatch(/bonus_save/); expect(LESSON_CONTRACT).toMatch(/bonus_answer[^\n]*response/);
    const bare = '<script>parent.postMessage({type:"bonus_complete",right:1,total:1},"*")</script>';
    expect(lessonContractProblems(bare)).toEqual([]);
    expect(lessonWishes(bare).join(" ")).toMatch(/bonus_save.*response/s);
    expect(lessonWishes(`${bare}<script>post({type:"bonus_save",state:s});post({type:"bonus_answer",response:r});window.sunnySaved</script>`)).toEqual([]);
  });

  it("tells the tutor how long she really stayed", () => {
    const rows = [0, 1, 2, 9].map(m => ({ type: "practice_answer", bonusId: "b1", at: new Date(+now + m * 60_000).toISOString(), correct: m > 1 }));
    expect(lessonHistory(rows, "b1")).toEqual({ answered: 4, firstTryRight: 2, minutes: 9 });
    expect(lessonHistory([], "b1")).toBeUndefined();
  });

  it("keeps her place at the server, and the observer's change reaches the tutor's next lesson", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-watch-")), charts = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-watch-chart-"));
    vi.stubEnv("SUNNY_CHART_DIR", charts);
    const db = openChart("lab"); recordFact(db, "session.started", { sessionId: "s1", childId: "lab", subject: null, homeworkId: null, companion: null, startedAt: "2026-12-10T19:49:00.000Z", gitCommit: null, host: null, userAgent: null, network: { interface: null, vpnLikely: null }, source: "live" }, { occurred_at: "2026-12-10T19:49:00.000Z" }); db.close();
    writeBonusState(state(), root); writeLesson("lab", "b1", "<!doctype html><html><head></head><body>FIRST LESSON</body></html>", root);
    const deliver = vi.fn(async () => ({ bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: '<script>parent.postMessage({type:"bonus_complete",right:1,total:1},"*")</script>', usage: { inputTokens: 1, outputTokens: 1 } }));
    const app = express(); app.use(express.json());
    registerBonusRoutes(app, { contextRoot: root, env: { SUNNY_BONUS_NODE: "lab" }, now: () => now, loadChart: () => ({}), deliver, grantPrize: vi.fn(), prizeReady: () => true });
    const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/lab`;
    const post = (route: string, body: unknown) => fetch(`${base}/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    try {
      expect((await post("place", { bonusId: "b1", state: { step: 4 } })).status).toBe(200);
      expect((await post("place", { bonusId: "nope", state: {} })).status).toBe(404);
      expect((await post("place", { bonusId: "b1", state: "x".repeat(100_001) })).status).toBe(413);
      expect(await (await fetch(`${base}/lesson/b1`)).text()).toContain('window.sunnySaved={"step":4}');
      appendBonusEvent("lab", { type: "practice_answer", bonusId: "b1", at: "2026-12-10T19:52:00.000Z", prompt: "4 + 4", response: "9", correct: false }, root);
      let asked = "";
      await lookAtSession({ childId: "lab", sessionId: "s1", heard: [], cycles: [], now, fault: () => {}, ask: async question => { asked = question; return { model: "lab", reply: { feeling: "frustrated", feeling_why: "w", earlier: [], helped_rows: [], lesson: "change", for_parent: "p", could_not_tell: "",
        notices: [{ same_as: "", what: "Too many new words", quote: "", rows: [2], sure: "sure", who: "teaching", subject: "math", change: "Use her own words", expect: "e" }] } }; } });
      expect(asked).toMatch(/"4 \+ 4" -> "9" wrong/); expect(asked).toContain("FIRST LESSON"); expect(asked).toContain("tutor lesson b1");
      expect(readBonusState("lab", root).bonuses[0]!.setAsideWhy).toContain("Use her own words");
      await vi.waitFor(() => expect(readBonusState("lab", root).bonuses).toHaveLength(2));
      const folder = (deliver.mock.calls as unknown as [{ folder: Record<string, unknown> }][])[0]![0].folder;
      expect(folder.watchedSessions).toContain("Do differently: Use her own words");
      expect(folder.yourOwnPastBonuses).toMatchObject([{ bonusId: "b1", finished: false, whatSheDid: { answered: 1, firstTryRight: 0 }, putAwayBecause: expect.stringContaining("Too many new words") }]);
    } finally { server.close(); vi.unstubAllEnvs(); }
  });
});
