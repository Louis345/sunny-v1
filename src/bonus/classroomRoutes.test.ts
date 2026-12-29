import { pageWithPlace } from "./lessonWatch";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import type { BlindCheckSkill } from "./blindCheck";
import type { BonusState, CheckRecord } from "./bonusPhase";
import { classroomScriptPath, readBonusEvents, readBonusState, writeBonusState } from "./bonusStore";
import type { TutorAsk } from "./bonusTutor";
import { checkItems } from "./tutorDoor";
import { SET_SIZE } from "./practiceLoop";

/**
 * TUTOR-02 part 3 at the routes, with a fake tutor (no paid call): not yet -> Classroom script -> she plays it -> the bar
 * lights -> the next test -> the intervention record is filled. A script code refuses goes back once, then the tutor's
 * usual page takes its place. A page that breaks while she plays is recorded, and she is never stuck.
 * Every child here is invented, and the clock is fake.
 */
process.env.TZ = "America/New_York";

const okLesson = `<!doctype html><html><body><script>parent.postMessage({ type: "bonus_complete", right: 4, total: 5 }, "*");</script></body></html>`;
const EVENING = "2026-01-06T01:00:00.000Z";
const D0 = Date.parse("2026-01-06T13:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const day = (n: number) => new Date(D0 + n * DAY);
const day0 = (skill: BlindCheckSkill, checkpoint: CheckRecord["checkpoint"] = "day0"): CheckRecord => ({ skill, checkpoint, right: 3, total: 10, takenAt: "2026-01-05T15:00:00.000Z", answers: [] });
const fresh = (childId: string): BonusState => ({
  childId, skills: { taught: "rounding", control: "three-digit-subtraction", why: "from her chart", pickedAt: "2026-01-05T15:00:00.000Z" },
  cycle: null, plan: null, checks: [day0("rounding"), day0("three-digit-subtraction")], bonuses: [],
});
const script = () => ({
  cause: "Counts on from the lower ten and stops early.",
  approach: "Number line: count the steps to each ten and compare.",
  steps: [
    ["say", "Let us look at 24.", "warm"],
    ["drawNumberLine", 20, 30], ["placeHouse", 20], ["placeHouse", 30], ["placeNumber", 24],
    ["ask", "Which ten is 24 closer to, 20 or 30?", [20, 30], 20],
    ["clearBoard"], ["askNumber", "How many ones are in 24?", 4], ["celebrate"],
  ] as unknown[],
});
const bet = { plan: "p", why: "w", expectedScore: 7 };
const usage = { inputTokens: 1, outputTokens: 1 };
const plan = (ask: TutorAsk) => (ask.firstBonus ? { plan: { plannedBonuses: 1, spacingDays: [0] } } : {});
/** A tutor that answers each ask in the format it was asked for. */
const goodTutor = async (ask: TutorAsk) => (ask.classroom ? { ...plan(ask), bet, classroom: script(), usage } : { ...plan(ask), bet, lessonHtml: okLesson, usage });

describe("the Classroom lesson after a not-yet (TUTOR-02 part 3), at the routes", () => {
  const roots: string[] = [];
  const servers: Array<{ close: () => void }> = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function start(tutor: (ask: TutorAsk) => Promise<unknown> = goodTutor) {
    const contextRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-classroom-"));
    roots.push(contextRoot);
    const clock = { now: new Date(EVENING) };
    const deliver = vi.fn(tutor as BonusRouteDeps["deliver"]);
    const pickSkills = vi.fn(async () => ({ taught: "elapsed-time", control: "three-digit-subtraction", why: "next need", usage }));
    const deps = {
      contextRoot, env: { SUNNY_BONUS_NODE: "child-a" }, now: () => clock.now, loadChart: () => ({}),
      deliver, pickSkills, grantPrize: vi.fn(), prizeReady: () => true, alertParent: vi.fn(async () => {}),
    } satisfies BonusRouteDeps;
    const app = express();
    app.use(express.json());
    registerBonusRoutes(app, deps);
    const server = app.listen(0);
    servers.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const get = async (route: string) => { const res = await fetch(base + route); return { status: res.status, body: await res.json() as any }; };
    const text = async (route: string) => { const res = await fetch(base + route); return { status: res.status, body: await res.text() }; };
    const post = async (route: string, body: unknown = {}) => { const res = await fetch(base + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as any }; };
    const state = () => readBonusState("child-a", contextRoot);
    const events = () => readBonusEvents("child-a", contextRoot);
    const view = async () => {
      for (let i = 0; i < 80; i++) {
        const res = await get("/api/bonus/child-a");
        expect(res.status).toBe(200);
        if (res.body.phase !== "building") return res.body;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error("build never settled");
    };
    const playSet = async () => {
      const opened = await post("/api/bonus/child-a/set");
      expect(opened.status).toBe(200);
      let current = opened.body.set;
      let last: any = null;
      for (let i = current.index; i < SET_SIZE; i++) {
        const open = state().practice!.open!;
        last = (await post("/api/bonus/child-a/set/answer", { setId: current.setId, itemId: current.item.id, response: String(open.items[open.answers.length]!.answer) })).body;
        if (!last.finished) current = last.set;
      }
      return last;
    };
    const take = async (right: boolean | number) => {
      const v = await view();
      expect(v).toMatchObject({ phase: "check" });
      let last: any = null;
      for (const [i, item] of checkItems(state(), v.skill, v.checkpoint).entries()) last = await post("/api/bonus/child-a/answer", { checkpoint: v.checkpoint, skill: v.skill, itemId: item.id, response: (typeof right === "number" ? i < right : right) ? String(item.answer) : "999999" });
      return last.body;
    };
    /** A fresh child who fills her meter with practice and does not pass her first test. */
    const toNotYet = async () => {
      writeBonusState({ ...fresh("child-a"), noLesson: { runId: "r1", loop: 1, at: EVENING } }, contextRoot); // no lesson in loop 1: practice fills it
      for (let n = 0; n < 5; n++) await playSet();
      clock.now = day(0);
      expect((await take(false)).outcome).toBe("not-yet");
    };
    const asks = () => deliver.mock.calls.map((call) => call[0] as TutorAsk);
    return { deps, get, text, post, state, events, view, clock, contextRoot, playSet, take, toNotYet, deliver, asks };
  }

  it("END TO END: not yet -> Classroom script -> she plays it -> the bar lights -> the next test -> the record is filled -> the tutor reads it", async () => {
    const log = vi.spyOn(console, "log");
    const ctx = start();
    await ctx.toNotYet();
    const missed = ctx.state().checks.find((row) => row.checkpoint === "mastery-1")!.answers.map((a) => a.prompt!);

    // The same one lesson call, asked for a Classroom script.
    const ready = await ctx.view();
    expect(ready).toMatchObject({ phase: "ready", practice: true, readyLesson: { bonusId: "b1", kind: "classroom" } });
    expect(ctx.deliver).toHaveBeenCalledTimes(1);
    expect(ctx.asks()[0]).toMatchObject({ classroom: true, firstBonus: true, skill: "rounding" });
    expect((ctx.asks()[0] as any).folder.yourMasteryTests[0].missed).toHaveLength(10);
    expect(log.mock.calls.map((c) => String(c[0])).some((l) => l.includes("[bonus] [classroom] [ready] child=child-a bonus=b1"))).toBe(true);

    // One intervention record, in her bonus record: run, loop, the misses, the tutor's reading, the approach, the test before.
    expect(ctx.state().interventions).toHaveLength(1);
    expect(ctx.state().interventions![0]).toMatchObject({
      bonusId: "b1", runId: "r1", loop: 2, skill: "rounding", status: "ready", cause: script().cause, approach: script().approach,
      testBefore: { checkpoint: "mastery-1", right: 0, total: 10, wordRight: 0, wordTotal: 4 },
    });
    expect(ctx.state().interventions![0]!.misses.map((m) => m.question)).toEqual(missed);
    expect(ctx.state().interventions![0]!.testAfter).toBeUndefined();

    // The page is the existing engine with her checked steps inside, and nothing else from the tutor.
    const page = await ctx.text(ready.readyLesson.lessonUrl);
    expect(page.status).toBe(200);
    const embedded = JSON.parse(/<script type="application\/json" id="classroom-lesson">([\s\S]*?)<\/script>/.exec(page.body)![1]!);
    expect(embedded).toEqual({ door: true, lessonId: "b1", steps: script().steps });
    expect(page.body).toContain("Elli's Classroom");

    // She plays it: each answer is saved as practice from the tutor; the finished lesson lights the bar practice cannot.
    await ctx.post("/api/bonus/child-a/start", { bonusId: "b1" });
    await ctx.post("/api/bonus/child-a/practice", { bonusId: "b1", correct: true, prompt: "Which ten is 24 closer to, 20 or 30?", response: "20" });
    await ctx.post("/api/bonus/child-a/practice", { bonusId: "b1", correct: false, prompt: "Which ten is 27 closer to, 20 or 30?", response: "20" });
    expect(ctx.state().bonuses.find((row) => row.bonusId === "b1")!.right).toBe(1); // a right answer counts before the lesson is finished
    expect((await ctx.view()).meter).toMatchObject({ filled: 0, part: 0.05 });
    for (let n = 1; n <= 4; n++) expect(await ctx.playSet()).toMatchObject({ lit: true, meter: { filled: n } });
    expect(await ctx.playSet()).toMatchObject({ lit: false, meter: { filled: 4 } });
    const finished = await ctx.post("/api/bonus/child-a/finish", { bonusId: "b1", right: 2, total: 2 });
    expect(finished.body).toMatchObject({ before: { filled: 4 }, meter: { filled: 5, wrapped: true } });
    expect(ctx.state().interventions![0]).toMatchObject({ status: "finished", ownScore: { right: 2, total: 2 } });

    // The six questions right after the lesson come next, before any practice or test (owner, 2026-12-23).
    expect(await ctx.view()).toMatchObject({ phase: "check", lessonCheck: true, checkpoint: "after-b1", practice: false });
    expect((await ctx.post("/api/bonus/child-a/set")).status).toBe(409);
    for (const item of ctx.state().interventions![0]!.proof!.items) {
      expect((await ctx.post("/api/bonus/child-a/answer", { checkpoint: "after-b1", skill: "rounding", itemId: item.id, response: String(item.answer) })).status).toBe(200);
    }

    // The next test on the skill fills the record by id and score, with what happened in between.
    ctx.clock.now = day(1);
    expect((await ctx.take(true)).outcome).toBe("passed");
    expect(ctx.state().interventions).toHaveLength(1);
    expect(ctx.state().interventions![0]).toMatchObject({
      testAfter: { checkpoint: "mastery-2", right: 10, total: 10, wordRight: 4, wordTotal: 4, outcome: "passed" },
      practiceSetsBetweenTests: 5, otherLessonsBetweenTests: [],
    });
    expect(ctx.events().filter((e) => e.type === "classroom_lesson_outcome")).toHaveLength(1);

    // Her next skill's first lesson is a page again, and the tutor gets the record as facts before it.
    await ctx.take(6); // the new skill's first check, not all right: a skill she already has gets no lesson (contract 94)
    const next = await ctx.view();
    expect(next).toMatchObject({ phase: "ready" });
    expect(next.readyLesson.kind).toBeUndefined();
    const last = ctx.asks().at(-1) as any;
    expect(last.classroom).toBeUndefined();
    expect(last.folder.yourClassroomLessons).toHaveLength(1);
    expect(last.folder.yourClassroomLessons[0]).toMatchObject({
      lesson: "b1", run: "r1", loop: 2, status: "finished", whatYouThoughtWasBehindIt: script().cause, howYouTaughtIt: script().approach,
      nextTestAfter: { id: "mastery-2", right: 10, total: 10, outcome: "passed" }, practiceSetsBetweenTheTests: 5,
      afterThatRunWasPassed: { day30AfterThePass: "unknown", day60AfterThePass: "unknown" },
    });
  });

  it("a first lesson of a run keeps the page format: no Classroom is asked for before any test", async () => {
    const ctx = start();
    writeBonusState(fresh("child-a"), ctx.contextRoot);
    const ready = await ctx.view();
    expect(ready).toMatchObject({ phase: "ready", readyLesson: { bonusId: "b1" } });
    expect(ready.readyLesson.kind).toBeUndefined();
    expect(ctx.asks()[0]!.classroom).toBeUndefined();
    expect(ctx.state().interventions ?? []).toEqual([]);
  });

  it("a script code refuses goes back once; fixed, it is used", async () => {
    let n = 0;
    const ctx = start(async (ask) => {
      if (!ask.classroom) return goodTutor(ask);
      n += 1;
      return n === 1 ? { ...plan(ask), bet, classroom: { ...script(), steps: [["drawNumberLine", 20, 30], ["placeHouse", 30], ["askNumber", "Which ten?", 30]] }, usage } : goodTutor(ask);
    });
    await ctx.toNotYet();
    expect(await ctx.view()).toMatchObject({ phase: "ready", readyLesson: { bonusId: "b1", kind: "classroom" } });
    expect(ctx.deliver).toHaveBeenCalledTimes(2);
    expect(ctx.asks()[1]).toMatchObject({ classroom: true });
    expect(ctx.asks()[1]!.repairNotes!.join(" ")).toMatch(/30.*board/);
    expect(ctx.events().filter((e) => e.type === "classroom_script_rejected")).toHaveLength(1);
  });

  it("still refused after the repair round -> the tutor's usual page takes its place, and it lights the bar", async () => {
    const warn = vi.spyOn(console, "warn");
    const ctx = start(async (ask) => (ask.classroom ? { ...plan(ask), bet, classroom: { ...script(), steps: [["showPiece", "mine", {}], ["say", "no question"]], pieces: { mine: "g.fillRect(0,0,9,9)" } }, usage } : goodTutor(ask)));
    await ctx.toNotYet();
    const ready = await ctx.view();
    expect(ready).toMatchObject({ phase: "ready", readyLesson: { bonusId: "b1" } });
    expect(ready.readyLesson.kind).toBeUndefined();
    // Two Classroom asks (the script, one repair), then the usual page: every call bounded, none of them a new role.
    expect(ctx.asks().map((ask) => Boolean(ask.classroom))).toEqual([true, true, false]);
    expect(ctx.state().noClassroom).toMatchObject({ runId: "r1", loop: 2, reason: "script-unusable" });
    expect(ctx.state().interventions ?? []).toEqual([]);
    expect(fs.existsSync(classroomScriptPath("child-a", "b1", ctx.contextRoot))).toBe(false);
    expect(ctx.events().filter((e) => e.type === "classroom_script_rejected")).toHaveLength(2);
    expect(ctx.events().some((e) => e.type === "classroom_fallback" && e.reason === "script-unusable")).toBe(true);
    expect(warn.mock.calls.map((c) => String(c[0])).some((l) => l.includes("[bonus] [classroom] [fallback] child=child-a"))).toBe(true);
    expect((await ctx.text(ready.readyLesson.lessonUrl)).body).toBe(pageWithPlace(okLesson, null));
    for (let n = 0; n < 4; n++) await ctx.playSet();
    expect((await ctx.post("/api/bonus/child-a/finish", { bonusId: "b1", right: 1, total: 1 })).body).toMatchObject({ meter: { filled: 5 } });
  });

  it("a script that asks one of her test questions again is refused", async () => {
    let missed: string[] = [];
    const ctx = start(async (ask) => (ask.classroom && !ask.repairNotes
      ? { ...plan(ask), bet, classroom: { ...script(), steps: [["askNumber", missed[0]!, 1234]] }, usage } : goodTutor(ask)));
    await ctx.toNotYet();
    missed = ctx.state().checks.find((row) => row.checkpoint === "mastery-1")!.answers.map((a) => a.prompt!);
    expect(await ctx.view()).toMatchObject({ phase: "ready", readyLesson: { kind: "classroom" } });
    expect(ctx.asks()[1]!.repairNotes!.join(" ")).toMatch(/test or check/);
  });

  it("the page breaks while she plays -> recorded as broken, logged, and the usual lesson lights the fifth bar", async () => {
    const error = vi.spyOn(console, "error");
    const ctx = start();
    await ctx.toNotYet();
    expect(await ctx.view()).toMatchObject({ readyLesson: { bonusId: "b1", kind: "classroom" } });
    await ctx.post("/api/bonus/child-a/start", { bonusId: "b1" });
    const broken = await ctx.post("/api/bonus/child-a/lesson-broken", { bonusId: "b1", reason: "no_progress_signal" });
    expect(broken).toMatchObject({ status: 200, body: { ok: true } });
    expect(ctx.state().bonuses[0]).toMatchObject({ bonusId: "b1", kind: "classroom", finishedAt: null, brokenAt: day(0).toISOString(), setAsideAt: day(0).toISOString() });
    expect(ctx.state().interventions![0]).toMatchObject({ status: "broken", brokenReason: "no_progress_signal" });
    expect(ctx.state().noClassroom).toMatchObject({ runId: "r1", loop: 2, reason: "broke-in-play" });
    expect(ctx.events().some((e) => e.type === "classroom_lesson_broken" && e.bonusId === "b1" && e.reason === "no_progress_signal")).toBe(true);
    expect(error.mock.calls.map((c) => String(c[0])).some((l) => l.includes("[bonus] [classroom] [broken] child=child-a bonus=b1"))).toBe(true);
    // Reported twice (the page and the watchdog both saw it): still one record.
    expect((await ctx.post("/api/bonus/child-a/lesson-broken", { bonusId: "b1", reason: "again" })).status).toBe(200);
    expect(ctx.events().filter((e) => e.type === "classroom_lesson_broken")).toHaveLength(1);
    // It cannot be finished for a bar any more; the tutor's usual page is built in its place and can.
    expect((await ctx.post("/api/bonus/child-a/finish", { bonusId: "b1", right: 1, total: 1 })).body).toMatchObject({ meter: { filled: 0 } });
    const next = await ctx.view();
    expect(next).toMatchObject({ phase: "ready", practice: true, readyLesson: { bonusId: "b2" } });
    expect(next.readyLesson.kind).toBeUndefined();
    expect(ctx.asks().map((ask) => Boolean(ask.classroom))).toEqual([true, false]);
    for (let n = 1; n <= 4; n++) expect(await ctx.playSet()).toMatchObject({ lit: true, meter: { filled: n } });
    expect((await ctx.post("/api/bonus/child-a/finish", { bonusId: "b2", right: 1, total: 1 })).body).toMatchObject({ meter: { filled: 5 } });
    // The broken lesson's record gets no "test after": its effect stays unknown.
    ctx.clock.now = day(1);
    await ctx.take(true);
    expect(ctx.state().interventions![0]).toMatchObject({ status: "broken" });
    expect(ctx.state().interventions![0]!.testAfter).toBeUndefined();
  });

  it("broken, and the usual lesson cannot be built either -> practice lights the last bar, so she is never stuck", async () => {
    const ctx = start(async (ask) => { if (ask.classroom) return goodTutor(ask); throw new Error("tutor down"); });
    await ctx.toNotYet();
    await ctx.view();
    await ctx.post("/api/bonus/child-a/lesson-broken", { bonusId: "b1", reason: "script_error" });
    expect(await ctx.view()).toMatchObject({ phase: "not-ready", practice: true, door: { state: "glowing" } });
    expect(ctx.state().noLesson).toMatchObject({ runId: "r1", loop: 2 });
    for (let n = 1; n <= 5; n++) expect(await ctx.playSet()).toMatchObject({ lit: true, meter: { filled: n } });
  });

  it("only a Classroom lesson can be reported broken", async () => {
    const ctx = start();
    writeBonusState(fresh("child-a"), ctx.contextRoot);
    await ctx.view();
    expect((await ctx.post("/api/bonus/child-a/lesson-broken", { bonusId: "b1", reason: "x" })).status).toBe(404);
    expect((await ctx.post("/api/bonus/child-a/lesson-broken", { bonusId: "nope", reason: "x" })).status).toBe(404);
  });

  it("missing lesson data fails clearly: the page tells the door it is broken, and never plays a built-in lesson", async () => {
    const error = vi.spyOn(console, "error");
    const ctx = start();
    await ctx.toNotYet();
    const ready = await ctx.view();
    fs.rmSync(classroomScriptPath("child-a", "b1", ctx.contextRoot));
    const page = await ctx.text(ready.readyLesson.lessonUrl);
    expect(page.body).toContain("bonus_broken");
    expect(page.body).not.toContain("classroom-lesson");
    expect(page.body.length).toBeLessThan(600);
    expect(error.mock.calls.map((c) => String(c[0])).some((l) => l.includes("[bonus] [classroom] [page-failed] child=child-a bonus=b1"))).toBe(true);
  });
});
