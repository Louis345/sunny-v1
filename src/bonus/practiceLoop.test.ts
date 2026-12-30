import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { BLIND_CHECKPOINTS, factKey, generateBlindCheck, type BlindCheckSkill } from "./blindCheck";
import { bonusPhase, type BonusState, type CheckRecord } from "./bonusPhase";
import { bonusDir, readBonusState, writeBonusState, writeLesson } from "./bonusStore";
import { startRetention } from "./retention";
import { checkItems, masteryCheckpoint } from "./tutorDoor";
import { BAR_RIGHT, mathStars, METER_BARS, SET_SIZE, testWait } from "./practiceLoop";

/**
 * TUTOR-02 part 1 (docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md): the door stays open for
 * practice sets written and graded by code; a set lights one of 5 bars; a full meter opens the test on a later local day.
 * Every child here is invented.
 */
process.env.TZ = "America/New_York"; // the kiosk's zone in these tests: local days, not UTC days

const okLesson = `<!doctype html><html><body><script>parent.postMessage({ type: "bonus_complete", right: 4, total: 5 }, "*");</script></body></html>`;
const EVENING = "2026-12-20T01:00:00.000Z"; // 8 pm on the 19th, local
const LATER_SAME_NIGHT = "2026-12-20T04:30:00.000Z"; // 11:30 pm on the 19th, local (the UTC day is already the 20th)
const NEXT_MORNING = "2026-12-20T13:00:00.000Z"; // 8 am on the 20th, local (the same UTC day as LATER_SAME_NIGHT)
const day0 = (skill: BlindCheckSkill, right = 3): CheckRecord => ({ skill, checkpoint: "day0", right, total: 10, takenAt: "2026-12-19T15:00:00.000Z", answers: [] });
const picked = (taught: BlindCheckSkill = "rounding", control: BlindCheckSkill = "three-digit-subtraction") => ({ taught, control, why: "from her chart", pickedAt: "2026-12-19T15:00:00.000Z" });

/** Child B: only her day-0 check on the taught skill is done; no plan, no cycle, the comparison check still owed. */
const childB = (childId = "child-b", taught: BlindCheckSkill = "rounding"): BonusState => ({ childId, skills: picked(taught), cycle: null, plan: null, checks: [day0(taught)], bonuses: [] });

describe("practice sets, the 5-bar meter and the next-day test (TUTOR-02 part 1)", () => {
  const roots: string[] = [];
  const servers: Array<{ close: () => void }> = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
    for (const root of roots.splice(0)) { fs.chmodSync(root, 0o755); fs.rmSync(root, { recursive: true, force: true }); }
  });

  function start(overrides: Partial<BonusRouteDeps> = {}) {
    const contextRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-practice-"));
    roots.push(contextRoot);
    const clock = { now: new Date(EVENING) };
    const deps: BonusRouteDeps = {
      contextRoot,
      env: { SUNNY_BONUS_NODE: "child-a,child-b" },
      now: () => clock.now,
      loadChart: () => ({}),
      deliver: vi.fn(async ({ firstBonus }) => ({
        ...(firstBonus ? { plan: { plannedBonuses: 3, spacingDays: [0, 0, 0] } } : {}),
        bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: okLesson, usage: { inputTokens: 1, outputTokens: 1 },
      })),
      pickSkills: vi.fn(async () => ({ taught: "rounding" as const, control: "three-digit-subtraction" as const, why: "w", usage: { inputTokens: 1, outputTokens: 1 } })),
      grantPrize: vi.fn(),
      prizeReady: () => true,
      ...overrides,
    };
    const app = express();
    app.use(express.json());
    registerBonusRoutes(app, deps);
    const server = app.listen(0);
    servers.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const get = async (route: string) => { const res = await fetch(base + route); return { status: res.status, body: await res.json() as any }; };
    const post = async (route: string, body: unknown = {}) => { const res = await fetch(base + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as any }; };
    const seed = (state: BonusState) => writeBonusState(state, contextRoot);
    const state = (childId: string) => readBonusState(childId, contextRoot);
    /** The view once no build is running. */
    const view = async (childId: string) => {
      for (let i = 0; i < 50; i++) {
        const res = await get(`/api/bonus/${childId}`);
        if (res.body.phase !== "building") return res.body;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error("build never settled");
    };
    /** The right answer of the question on her screen, read from the server's own record (never from a response). */
    const rightAnswer = (childId: string) => { const open = state(childId).practice!.open!; return String(open.items[open.answers.length]!.answer); };
    /** One whole set, every answer right unless `wrongAt` (0-based positions) says otherwise. Returns the last response. */
    const playSet = async (childId: string, wrongAt: number[] = []) => {
      const opened = await post(`/api/bonus/${childId}/set`);
      expect(opened.status).toBe(200);
      expect(JSON.stringify(opened.body)).not.toContain("\"answer\"");
      let current = opened.body.set;
      let last: any = null;
      for (let i = current.index; i < SET_SIZE; i++) {
        const response = wrongAt.includes(i) ? "999999" : rightAnswer(childId);
        const res = await post(`/api/bonus/${childId}/set/answer`, { setId: current.setId, itemId: current.item.id, response });
        expect(res.status).toBe(200);
        expect(res.body.correct).toBe(!wrongAt.includes(i));
        expect(JSON.stringify(res.body)).not.toContain("\"answer\"");
        last = res.body;
        if (!res.body.finished) current = res.body.set;
      }
      expect(last.finished).toBe(true);
      return last;
    };
    const takeTest = async (childId: string, v: any) => {
      const items = checkItems(state(childId), v.skill, v.checkpoint);
      let last: any = null;
      for (const item of items) last = await post(`/api/bonus/${childId}/answer`, { checkpoint: v.checkpoint, skill: v.skill, itemId: item.id, response: String(item.answer) });
      return last;
    };
    return { deps, get, post, seed, state, view, clock, contextRoot, playSet, takeTest, rightAnswer };
  }

  // Lab invariant (2026-12-21, a kiosk session): a child did several sets in a row with most answers wrong, every set lit a bar, and
  // her test opened for the next day. A human caught it reading the log; the log said test=tomorrow and nothing looked
  // wrong, and the lab only ever played sets with most answers right. A bar now means she is ready, not that she finished.
  const lowSet = [0, 1, 2, 3, 4, 5, 6, 7]; // 8 wrong
  const doneLesson = (bonusId: string, at: string) => ({ bonusId, builtAt: at, startedAt: at, finishedAt: at, costUsd: 1 });
  const planDone = (childId: string): BonusState => ({
    childId, skills: picked(), checks: [day0("rounding")],
    cycle: { childId, taughtSkill: "rounding", plannedBonuses: 1, prizeId: "game:chess", startedAt: "2026-12-18T15:00:00.000Z", finished: [{ bonusId: "b1", finishedAt: "2026-12-18T16:00:00.000Z", score: { right: 3, total: 5 } }] },
    plan: { plannedBonuses: 1, spacingDays: [0], why: "w", expectedScore: 7, decidedAt: "2026-12-19T15:00:00.000Z" },
    bonuses: [doneLesson("b1", "2026-12-18T16:00:00.000Z")],
  });

  it(`a set lights a bar at once only at ${BAR_RIGHT} of ${SET_SIZE} right: four low sets add up to one bar, never four, and no test opens`, async () => {
    const ctx = start();
    ctx.seed({ ...planDone("child-a"), rescueAskedAt: EVENING }); // today's lesson for low sets was asked already
    for (let n = 0; n < 4; n++) {
      const done = await ctx.playSet("child-a", lowSet);
      expect(done).toMatchObject({ finished: true, lit: n === 3, meter: { filled: n === 3 ? 2 : 1, total: 5, unlocked: false } }); // the lesson's bar, then the 8 right of 40
    }
    expect(ctx.state("child-a").practice!.sets.map((row) => row.lit)).toEqual([false, false, false, true]);
    expect(mathStars(ctx.state("child-a")).filled).toBe(2);
    ctx.clock.now = new Date(NEXT_MORNING);
    expect((await ctx.view("child-a")).kind).toBeUndefined(); // no test the next day
  });

  it(`${BAR_RIGHT} right lights a bar and ${BAR_RIGHT - 1} does not`, async () => {
    const ctx = start();
    ctx.seed(planDone("child-a"));
    expect(await ctx.playSet("child-a", [0, 1, 2])).toMatchObject({ lit: true, meter: { filled: 2 } });
    expect(await ctx.playSet("child-a", [0, 1, 2, 3])).toMatchObject({ lit: false, meter: { filled: 2 } });
  });

  it("two low sets in a row bring the tutor back with a lesson on what she missed, at most once a day", async () => {
    const ctx = start();
    ctx.seed(planDone("child-a"));
    await ctx.playSet("child-a", lowSet);
    expect((await ctx.view("child-a")).readyLesson ?? null).toBeNull(); // one low set is not a pattern
    await ctx.playSet("child-a", lowSet);
    const v = await ctx.view("child-a");
    expect(v.readyLesson).toMatchObject({ bonusId: "b2" });
    expect(v.practice).toBe(false); // contract 91: that lesson comes before another set
    const asked = (ctx.deps.deliver as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0];
    expect(asked).toMatchObject({ skill: "rounding", firstBonus: false });
    expect(JSON.stringify(asked.folder)).toContain("999999"); // her wrong answers reach the tutor
    // The same day, two more low sets: no second lesson (Law 2: one tutor call a day for this).
    const lesson = await ctx.post("/api/bonus/child-a/finish", { bonusId: "b2", right: 1, total: 5 });
    expect(lesson.status).toBe(200);
    await ctx.playSet("child-a", lowSet);
    await ctx.playSet("child-a", lowSet);
    await ctx.view("child-a");
    expect(ctx.deps.deliver).toHaveBeenCalledTimes(1);
    expect(ctx.state("child-a").bonuses.map((row) => row.bonusId)).toEqual(["b1", "b2"]);
  });

  // #144 review (another company's reviewer): the rescue lesson, built after the plan was done, earned no bar and never
  // reset her low sets, so the same two misses asked for a new paid lesson every day.
  it("a finished rescue lesson lights its own bar and clears the low sets that asked for it", async () => {
    const ctx = start();
    ctx.seed(planDone("child-a"));
    await ctx.playSet("child-a", lowSet);
    await ctx.playSet("child-a", lowSet);
    const v = await ctx.view("child-a");
    expect(v.readyLesson).toMatchObject({ bonusId: "b2" });
    const done = await ctx.post("/api/bonus/child-a/finish", { bonusId: "b2", right: 1, total: 5 });
    expect(done.body.meter.filled).toBe(2); // b1 and the rescue
    const state = ctx.state("child-a");
    expect(state.cycle!.finished.map((row) => row.bonusId)).toEqual(["b1", "b2"]);
    expect(state.bonuses.find((row) => row.bonusId === "b2")).toMatchObject({ rescue: true });
    ctx.clock.now = new Date(NEXT_MORNING);
    await ctx.view("child-a");
    expect(ctx.deps.deliver).toHaveBeenCalledTimes(1); // no new low sets since the rescue: no new lesson
  });

  it("a rescue whose build fails is asked again on a later day, never twice the same day, even after a restart", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const deliver = vi.fn(async () => { throw new Error("tutor down"); });
      const ctx = start({ deliver });
      ctx.seed(planDone("child-a"));
      await ctx.playSet("child-a", lowSet);
      await ctx.playSet("child-a", lowSet);
      const first = await ctx.view("child-a");
      expect(first.practice).toBe(true); // a failed lesson never blocks practice
      const calls = deliver.mock.calls.length;
      expect(calls).toBeGreaterThan(0);
      expect(ctx.state("child-a").noLesson ?? null).toBeNull(); // a failed rescue is not "no lesson this loop"
      const again = start({ deliver, contextRoot: ctx.contextRoot } as Partial<BonusRouteDeps>); // a restart, the same evening
      again.clock.now = ctx.clock.now;
      await again.view("child-a");
      expect(deliver.mock.calls.length).toBe(calls);
      again.clock.now = new Date(NEXT_MORNING);
      await again.view("child-a");
      expect(deliver.mock.calls.length).toBeGreaterThan(calls);
    } finally { err.mockRestore(); warn.mockRestore(); }
  });

  it("a bar means 7 of all 10 answers, review questions included", async () => {
    const ctx = start();
    const state = planDone("child-a");
    ctx.seed({ ...state, retention: [{ ...startRetention({ runId: "r0", skill: "division-facts", passedAt: "2026-11-01T15:00:00.000Z" }), reviewDueAt: "2026-12-01T15:00:00.000Z" }] });
    const opened = await ctx.post("/api/bonus/child-a/set");
    expect(opened.status).toBe(200);
    const review = ctx.state("child-a").practice!.open!.review!.at;
    expect(review).toHaveLength(3);
    const taughtWrong = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].filter((i) => !review.includes(i)).slice(0, 2);
    let current = opened.body.set;
    let last: any = null;
    for (let i = 0; i < SET_SIZE; i++) {
      const wrong = review.includes(i) || taughtWrong.includes(i);
      last = (await ctx.post("/api/bonus/child-a/set/answer", { setId: current.setId, itemId: current.item.id, response: wrong ? "999999" : ctx.rightAnswer("child-a") })).body;
      if (!last.finished) current = last.set;
    }
    expect(last).toMatchObject({ finished: true, lit: false }); // 5 of 7 on the taught skill, 5 of 10 in all
  });

  it("sets saved before the rule that were low count only their right answers, whatever they were marked", () => {
    const low = (n: number) => ({ setId: `s${n}`, skill: "rounding" as const, finishedAt: `2026-12-19T2${n}:00:00.000Z`, right: 2, total: 10, lit: true, last: { itemId: "x", correct: false } });
    const state: BonusState = { ...planDone("child-a"), practice: { started: 4, sets: [low(1), low(2), low(3), low(4)], open: null, carry: [], prompts: {}, reused: 0 } } as BonusState;
    expect(mathStars(state).filled).toBe(2); // the lesson's bar, and one for 8 right of 40
    expect(testWait(state, new Date(NEXT_MORNING))).not.toBe("open");
  });

  it("END TO END, two children: check or lesson, 5 sets, full meter, refused the same day, the test the next day", async () => {
    const ctx = start({ pickSkills: vi.fn(async () => ({ taught: "elapsed-time" as const, control: "three-digit-subtraction" as const, why: "next", usage: { inputTokens: 1, outputTokens: 1 } })) });
    // Child A: an old state file (no practice field), a running cycle with a plan of 5 and a ready lesson she has not started.
    writeLesson("child-a", "b1", okLesson, ctx.contextRoot);
    ctx.seed({
      childId: "child-a", skills: picked(), checks: [day0("rounding"), day0("three-digit-subtraction", 4)],
      cycle: { childId: "child-a", taughtSkill: "rounding", controlSkill: "three-digit-subtraction", plannedBonuses: 5, prizeId: "game:chess", startedAt: "2026-12-19T15:00:00.000Z", finished: [] },
      plan: { plannedBonuses: 5, spacingDays: [0, 2, 4, 6, 8], why: "w", expectedScore: 7, decidedAt: "2026-12-19T15:00:00.000Z" },
      bonuses: [{ bonusId: "b1", builtAt: "2026-12-19T15:00:00.000Z", startedAt: null, finishedAt: null, costUsd: 1 }],
    });
    ctx.seed(childB());

    // A: her lesson is ready, practice is open beside it, and the meter is 0 of 5.
    let a = await ctx.view("child-a");
    expect(a).toMatchObject({ phase: "ready", bonusId: "b1", practice: true, readyLesson: { bonusId: "b1" }, meter: { filled: 0, total: 5, unlocked: false, wrapped: false }, door: { state: "glowing" } });
    const lesson = await ctx.post("/api/bonus/child-a/finish", { bonusId: "b1", right: 4, total: 5 });
    expect(lesson.body).toMatchObject({ before: { filled: 0, total: 5 }, meter: { filled: 1, total: 5 }, unlocked: false });
    // B: her day-0 check is in and no lesson is planned yet; practice is open and the meter shows 0 of 5 with no plan at all.
    // (TUTOR-05: an old pick's comparison skill is owed no check.)
    let b = await ctx.view("child-b");
    expect(b).toMatchObject({ practice: true, meter: { filled: 0, total: 5 }, door: { state: "glowing" } });
    expect(b.phase).not.toBe("check");

    for (const [childId, sets, from] of [["child-a", 4, 1], ["child-b", 5, 0]] as const) {
      for (let n = 1; n <= sets; n++) {
        const done = await ctx.playSet(childId);
        expect(done).toMatchObject({ lit: true, before: { filled: from + n - 1, total: 5 }, meter: { filled: from + n, total: 5, unlocked: false } });
      }
      const full = await ctx.view(childId);
      expect(full.meter).toEqual({ filled: 5, total: 5, unlocked: false, wrapped: true }); // the wrapped prize, never the win
      expect(full).toMatchObject({ practice: false, door: { state: "sleeping" } }); // TUTOR-04: done for today
      expect((await ctx.post(`/api/bonus/${childId}/set`)).status).toBe(409);
      expect(full.kind).toBeUndefined();
    }
    expect(ctx.state("child-a").cycle!.finished).toHaveLength(1); // sets never enter the lessons' own list
    expect(ctx.state("child-b").cycle?.finished ?? []).toHaveLength(0); // her first lesson may be built; sets never fill its list

    // The same local day (though already tomorrow in UTC): the test is refused for both.
    ctx.clock.now = new Date(LATER_SAME_NIGHT);
    for (const childId of ["child-a", "child-b"]) {
      expect((await ctx.view(childId)).kind).toBeUndefined();
      const early = await ctx.post(`/api/bonus/${childId}/answer`, { checkpoint: "mastery-1", skill: "rounding", itemId: "rounding:mastery-1:1", response: "1" });
      expect(early.status).toBe(409);
    }
    expect(ctx.deps.grantPrize).not.toHaveBeenCalled();

    // The next local day: the test opens first for both, ahead of a ready lesson, and a pass wins the prize.
    ctx.clock.now = new Date(NEXT_MORNING);
    for (const childId of ["child-a", "child-b"]) {
      const due = await ctx.view(childId);
      expect(due).toMatchObject({ phase: "check", kind: "mastery", checkpoint: "mastery-1", skill: "rounding", meter: { filled: 5, total: 5, wrapped: false } });
      expect(due.items).toHaveLength(10);
      const result = await ctx.takeTest(childId, due);
      expect(result.body).toMatchObject({ finished: true, outcome: "passed", unlocked: true });
      // After the pass: the prize is won and her road starts again toward the next one (2026-12-23), with a new skill.
      const after = await ctx.view(childId);
      expect(after).toMatchObject({ prize: { id: "game:sea-battle" }, meter: { filled: 0, total: 5, unlocked: false, wrapped: false } });
      expect((await ctx.post(`/api/bonus/${childId}/set`)).status).toBe(409);
    }
    expect(ctx.deps.grantPrize).toHaveBeenCalledTimes(1 + 1);
  });

  it("shows right or wrong after each answer, grades on the server, and never sends the right answer", async () => {
    const ctx = start();
    ctx.seed(childB());
    const opened = await ctx.post("/api/bonus/child-b/set");
    expect(opened.body.set).toMatchObject({ index: 0, total: 10, marks: [] });
    expect(Object.keys(opened.body.set.item).sort()).toEqual(["id", "prompt", "transfer"]);
    const wrong = await ctx.post("/api/bonus/child-b/set/answer", { setId: opened.body.set.setId, itemId: opened.body.set.item.id, response: "999999" });
    expect(wrong.body).toMatchObject({ correct: false, finished: false, set: { index: 1, marks: [false] } });
    const right = await ctx.post("/api/bonus/child-b/set/answer", { setId: wrong.body.set.setId, itemId: wrong.body.set.item.id, response: ctx.rightAnswer("child-b") });
    expect(right.body).toMatchObject({ correct: true, set: { index: 2, marks: [false, true] } });
  });

  it("a blank answer is not accepted and she stays on the question", async () => {
    const ctx = start();
    ctx.seed(childB());
    const { set } = (await ctx.post("/api/bonus/child-b/set")).body;
    for (const response of ["", "   ", undefined]) {
      expect((await ctx.post("/api/bonus/child-b/set/answer", { setId: set.setId, itemId: set.item.id, response })).status).toBe(400);
    }
    expect(ctx.state("child-b").practice!.open!.answers).toHaveLength(0);
    expect((await ctx.post("/api/bonus/child-b/set")).body.set).toMatchObject({ index: 0, item: set.item });
  });

  it("a missed type returns with new numbers 2 questions later, and again at the start of her next set", async () => {
    const ctx = start();
    ctx.seed(childB());
    await ctx.playSet("child-b", [1]);
    const first = ctx.state("child-b").practice!;
    expect(first.carry).toHaveLength(1);
    const missed = first.carry[0]!;
    const { set } = (await ctx.post("/api/bonus/child-b/set")).body;
    const open = ctx.state("child-b").practice!.open!;
    expect(open.items[0]!.slot).toBe(missed); // the start of her next set
    expect(set.item.prompt).toBe(open.items[0]!.prompt);

    // Inside one set: miss question 3, and the same type is question 5 with other numbers.
    const other = start();
    other.seed(childB());
    const opened = (await other.post("/api/bonus/child-b/set")).body.set;
    let current = opened;
    const seen: Array<{ slot: number; prompt: string }> = [];
    for (let i = 0; i < 5; i++) {
      const item = other.state("child-b").practice!.open!.items[i]!;
      seen.push({ slot: item.slot, prompt: item.prompt });
      if (i === 4) break;
      const res = await other.post("/api/bonus/child-b/set/answer", { setId: current.setId, itemId: current.item.id, response: i === 2 ? "999999" : String(item.answer) });
      current = res.body.set;
    }
    expect(seen[4]!.slot).toBe(seen[2]!.slot);
    expect(seen[4]!.prompt).not.toBe(seen[2]!.prompt);
    expect(factKey(seen[4]!.prompt)).not.toBe(factKey(seen[2]!.prompt));
  });

  it("a set lights exactly one bar, once, also when the last answer is sent again", async () => {
    const ctx = start();
    ctx.seed(childB());
    const opened = (await ctx.post("/api/bonus/child-b/set")).body.set;
    let current = opened;
    let lastSent: any = null;
    let last: any = null;
    for (let i = 0; i < SET_SIZE; i++) {
      lastSent = { setId: current.setId, itemId: current.item.id, response: ctx.rightAnswer("child-b") };
      last = (await ctx.post("/api/bonus/child-b/set/answer", lastSent)).body;
      if (!last.finished) current = last.set;
    }
    expect(last).toMatchObject({ finished: true, lit: true, meter: { filled: 1 } });
    const again = await ctx.post("/api/bonus/child-b/set/answer", lastSent);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ finished: true, correct: true, meter: { filled: 1 } });
    expect(ctx.state("child-b").practice!.sets).toHaveLength(1);
    expect((await ctx.view("child-b")).meter.filled).toBe(1);
    // An earlier answer sent again mid-set changes nothing either.
    const next = (await ctx.post("/api/bonus/child-b/set")).body.set;
    const answer = { setId: next.setId, itemId: next.item.id, response: ctx.rightAnswer("child-b") };
    await ctx.post("/api/bonus/child-b/set/answer", answer);
    expect((await ctx.post("/api/bonus/child-b/set/answer", answer)).body).toMatchObject({ correct: true, finished: false, set: { index: 1 } });
    expect(ctx.state("child-b").practice!.open!.answers).toHaveLength(1);
  });

  it("leaving partway keeps her place", async () => {
    const ctx = start();
    ctx.seed(childB());
    let current = (await ctx.post("/api/bonus/child-b/set")).body.set;
    for (let i = 0; i < 3; i++) current = (await ctx.post("/api/bonus/child-b/set/answer", { setId: current.setId, itemId: current.item.id, response: ctx.rightAnswer("child-b") })).body.set;
    const back = (await ctx.post("/api/bonus/child-b/set")).body.set;
    expect(back).toEqual(current);
    expect(back).toMatchObject({ index: 3, marks: [true, true, true] });
  });

  it("when saving fails she stays on the question and can try again", async () => {
    const ctx = start();
    ctx.seed(childB());
    const { set } = (await ctx.post("/api/bonus/child-b/set")).body;
    const answer = { setId: set.setId, itemId: set.item.id, response: ctx.rightAnswer("child-b") };
    const dir = bonusDir("child-b", ctx.contextRoot);
    fs.chmodSync(dir, 0o555); // her record cannot be written
    const failed = await ctx.post("/api/bonus/child-b/set/answer", answer);
    fs.chmodSync(dir, 0o755);
    expect(failed.status).toBe(500);
    expect(failed.body.set).toBeUndefined();
    expect(ctx.state("child-b").practice!.open!.answers).toHaveLength(0);
    expect((await ctx.post("/api/bonus/child-b/set/answer", answer)).body).toMatchObject({ correct: true, set: { index: 1 } });
  });

  it("practice is closed before her day-0 check on the taught skill, during an urgent focus, and while a check is partway", async () => {
    const ctx = start();
    ctx.seed({ ...childB(), checks: [] });
    expect((await ctx.view("child-b")).practice).toBe(false);
    expect((await ctx.post("/api/bonus/child-b/set")).status).toBe(409);
    ctx.seed({ ...childB(), partial: { skill: "rounding", checkpoint: "mastery-1", answers: [{ itemId: "rounding:mastery-1:1", response: "1", answeredAt: EVENING }] } });
    expect((await ctx.view("child-b")).practice).toBe(false); // the check she left is finished first
    expect((await ctx.post("/api/bonus/child-b/set")).status).toBe(409);
    ctx.seed({ ...childB(), focus: { homeworkId: "hw-1", why: "test soon", setAt: EVENING, lessons: [] } as never });
    expect((await ctx.post("/api/bonus/child-b/set")).status).toBe(409);
  });

  it("practice waits while a lesson is built; one that failed, or one she left, never blocks it", async () => {
    const failing = start({ deliver: vi.fn(async () => { throw new Error("tutor down"); }) });
    failing.seed({ ...childB(), checks: [day0("rounding"), day0("three-digit-subtraction")] });
    const first = await failing.get("/api/bonus/child-b");
    expect(first.body).toMatchObject({ phase: "building", practice: false, door: { state: "making" } });
    const broken = await failing.view("child-b");
    expect(broken).toMatchObject({ phase: "not-ready", practice: true, door: { state: "glowing" } });
    await failing.playSet("child-b");
    expect(failing.deps.deliver).toHaveBeenCalled(); // building still started when it does today

    const left = start();
    writeLesson("child-b", "b1", okLesson, left.contextRoot);
    left.seed({
      ...childB(), checks: [day0("rounding"), day0("three-digit-subtraction")],
      cycle: { childId: "child-b", taughtSkill: "rounding", controlSkill: "three-digit-subtraction", plannedBonuses: 3, prizeId: "game:chess", startedAt: EVENING, finished: [] },
      plan: { plannedBonuses: 3, spacingDays: [0, 0, 0], why: "w", expectedScore: 7, decidedAt: EVENING },
      bonuses: [{ bonusId: "b1", builtAt: EVENING, startedAt: EVENING, finishedAt: null, costUsd: 1 }],
    });
    expect(await left.view("child-b")).toMatchObject({ phase: "ready", practice: true, readyLesson: { bonusId: "b1" } });
    expect((await left.playSet("child-b")).meter.filled).toBe(1);
  });

  it("freshness: practice avoids the day 0/7/14/30 numbers, and the test avoids every practice question", async () => {
    const ctx = start();
    ctx.seed(childB());
    for (let n = 0; n < 5; n++) await ctx.playSet("child-b", [n]);
    const state = ctx.state("child-b");
    const practiced = state.practice!.prompts.rounding!;
    expect(practiced.length).toBeGreaterThanOrEqual(50); // every practice prompt is saved in her state
    const pools = new Set(BLIND_CHECKPOINTS.flatMap((checkpoint) => generateBlindCheck({ childId: "child-b", skill: "rounding", checkpoint }).items.map((item) => factKey(item.prompt))));
    expect(practiced.filter((prompt) => pools.has(factKey(prompt)))).toEqual([]);
    expect(new Set(practiced.map(factKey)).size).toBe(practiced.length); // and never the same numbers twice
    const practicedKeys = new Set(practiced.map(factKey));
    const test = checkItems(state, "rounding", masteryCheckpoint(1));
    expect(test.filter((item) => practicedKeys.has(factKey(item.prompt)))).toEqual([]);
    expect(state.practice!.reused).toBe(0);
  });

  it("swapped operands are the same fact", () => {
    expect(factKey("3 × 7 = ?")).toBe(factKey("7 × 3 = ?"));
    expect(factKey("3 × 7 = ?")).not.toBe(factKey("3 × 8 = ?"));
  });

  it("when a small pool runs out (times tables), reuse is allowed, counted and logged: never an error or an endless loop", async () => {
    const ctx = start();
    ctx.seed(childB("child-b", "multiplication-facts"));
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let n = 0; n < 5; n++) expect((await ctx.playSet("child-b")).finished).toBe(true);
    const state = ctx.state("child-b");
    expect(state.practice!.reused).toBeGreaterThan(0);
    expect(log.mock.calls.some(([line]) => String(line).includes("[practice] [item] [reused-fact]"))).toBe(true);
    expect(checkItems(state, "multiplication-facts", masteryCheckpoint(1))).toHaveLength(10); // the test still gets written
    log.mockRestore();
  });

  it("after a not-yet the bars reset, and practice lights only 4 of the new 5: one waits for a finished tutor lesson", async () => {
    const ctx = start();
    ctx.seed(childB());
    for (let n = 0; n < 5; n++) await ctx.playSet("child-b");
    ctx.clock.now = new Date(NEXT_MORNING);
    const due = await ctx.view("child-b");
    const items = checkItems(ctx.state("child-b"), due.skill, due.checkpoint);
    let last: any = null;
    for (const item of items) last = await ctx.post("/api/bonus/child-b/answer", { checkpoint: due.checkpoint, skill: due.skill, itemId: item.id, response: "999999" });
    expect(last.body).toMatchObject({ outcome: "not-yet" });
    expect(ctx.deps.grantPrize).not.toHaveBeenCalled();
    expect(ctx.state("child-b").practice!.sets).toEqual([]);
    expect((await ctx.get("/api/bonus/child-b")).body.meter).toMatchObject({ filled: 0, total: 5 });

    // Finish her owed comparison check so the tutor can build, then fill all 5 bars with sets only.
    for (const item of generateBlindCheck({ childId: "child-b", skill: "three-digit-subtraction", checkpoint: "day0" }).items) {
      await ctx.post("/api/bonus/child-b/answer", { checkpoint: "day0", skill: "three-digit-subtraction", itemId: item.id, response: "1" });
    }
    for (let n = 0; n < 5; n++) await ctx.playSet("child-b");
    ctx.clock.now = new Date("2026-12-21T13:00:00.000Z");
    const waiting = await ctx.view("child-b");
    expect(waiting.kind).toBeUndefined(); // 5 sets, but no lesson yet: 4 bars and no test
    expect(waiting).toMatchObject({ phase: "ready", practice: true, meter: { filled: 4, total: 5, wrapped: false } });
    await ctx.post("/api/bonus/child-b/finish", { bonusId: waiting.bonusId, right: 1, total: 1 });
    expect(await ctx.view("child-b")).toMatchObject({ meter: { filled: 5, total: 5, wrapped: true } }); // the lesson is the fifth bar
    ctx.clock.now = new Date("2026-12-22T13:00:00.000Z");
    expect(await ctx.view("child-b")).toMatchObject({ phase: "check", kind: "mastery", checkpoint: "mastery-2" });
  });

  it("the big curtain show is remembered on the server, once per prize; a child who already used the door has seen it", async () => {
    const ctx = start();
    ctx.seed({ childId: "child-a", cycle: null, plan: null, checks: [], bonuses: [] });
    expect((await ctx.get("/api/bonus/child-a")).body.showSeen).toBe(false);
    expect((await ctx.post("/api/bonus/child-a/show-seen", { prizeId: "game:chess" })).status).toBe(200);
    expect((await ctx.get("/api/bonus/child-a")).body.showSeen).toBe(true);
    ctx.seed(childB()); // an old state file: she has answered a check, so she has opened the door before
    expect((await ctx.view("child-b")).showSeen).toBe(true);
  });
});

describe("the meter and the clocks (pure)", () => {
  const set = (n: number, finishedAt: string) => ({ setId: `s${n}`, skill: "rounding" as const, finishedAt, right: 10, total: 10, lit: true, last: { itemId: "x", correct: true } });
  const withSets = (times: string[]): BonusState => ({ ...childB(), practice: { started: times.length, sets: times.map((t, i) => set(i + 1, t)), open: null, carry: [], prompts: {}, reused: 0 } });

  it("always has 5 bars: finished sets plus finished lessons of the current loop, and never more than 5", () => {
    expect(METER_BARS).toBe(5);
    expect(mathStars(childB())).toMatchObject({ filled: 0, total: 5, fullAt: null });
    const seven = withSets(Array.from({ length: 7 }, (_, i) => `2026-12-19T1${i}:00:00.000Z`));
    expect(mathStars(seven)).toMatchObject({ filled: 5, total: 5, fullAt: "2026-12-19T14:00:00.000Z" });
  });

  it("the test waits for a later local day than the one the meter filled", () => {
    const full = withSets(Array.from({ length: 5 }, () => EVENING));
    expect(testWait(full, new Date(EVENING))).toBe("tomorrow");
    expect(testWait(full, new Date(LATER_SAME_NIGHT))).toBe("tomorrow");
    expect(testWait(full, new Date(NEXT_MORNING))).toBe("open");
    expect(testWait(withSets([EVENING]), new Date(NEXT_MORNING))).toBeNull();
  });

  it("the day 7/14/30 clock starts at her first finished lesson or set, whichever is first", () => {
    const both = [day0("rounding"), day0("three-digit-subtraction")];
    const practiced: BonusState = { ...withSets([EVENING]), checks: both };
    const week = new Date(Date.parse(EVENING) + 7 * 24 * 60 * 60 * 1000);
    expect(bonusPhase(practiced, new Date(week.getTime() - 60_000))).not.toMatchObject({ phase: "check" });
    expect(bonusPhase(practiced, week)).toMatchObject({ phase: "check", checkpoint: "day7", skill: "rounding" });
    expect(bonusPhase({ ...childB(), checks: both }, week)).not.toMatchObject({ phase: "check" }); // no set, no lesson: no clock
  });
});
