import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { BLIND_CHECK_SKILLS, factKey, generateFreshCheck, practiceDraft, type BlindCheckSkill } from "./blindCheck";
import { bonusPhase, bonusSkills, runCheckpoint, type BonusState, type CheckRecord } from "./bonusPhase";
import { readBonusEvents, readBonusState, writeBonusState, writeLesson } from "./bonusStore";
import { checkItems, missedPrompts, tutorMenu, withPick } from "./tutorDoor";
import { mathStars, openSet, SET_SIZE, testWait } from "./practiceLoop";
import { REVIEW_SIZE, reviewDue, startRetention, upgradeBonusState, type SkillRetention } from "./retention";

/**
 * TUTOR-02 parts 2 and 3 (docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md): after a pass the
 * tutor picks the next skill and a new run starts; the passed skill comes back in reviews (3, 7, 14 days) and full checks
 * at day 30 and day 60 until it is mastered; after a not-yet the tutor gets what she missed and one bar waits for a lesson.
 * Every child here is invented, and the clock is fake.
 */
process.env.TZ = "America/New_York";

const okLesson = `<!doctype html><html><body><script>parent.postMessage({ type: "bonus_complete", right: 4, total: 5 }, "*");</script></body></html>`;
const EVENING = "2026-12-20T01:00:00.000Z"; // 8 pm on the 19th, local
const D0 = Date.parse("2026-12-20T13:00:00.000Z"); // 8 am on the 20th, local
const DAY = 24 * 60 * 60 * 1000;
const day = (n: number) => new Date(D0 + n * DAY);
const day0 = (skill: BlindCheckSkill, checkpoint: CheckRecord["checkpoint"] = "day0"): CheckRecord => ({ skill, checkpoint, right: 3, total: 10, takenAt: "2026-12-19T15:00:00.000Z", answers: [] });
const passedCheck = (skill: BlindCheckSkill, checkpoint: CheckRecord["checkpoint"]): CheckRecord => ({ ...day0(skill, checkpoint), right: 10, nearRight: 6, nearTotal: 6, farRight: 4, farTotal: 4 });
const picked = (taught: BlindCheckSkill = "rounding", control: BlindCheckSkill = "three-digit-subtraction") => ({ taught, control, why: "from her chart", pickedAt: "2026-12-19T15:00:00.000Z" });
/** A child with both day-0 checks done and nothing else. */
const fresh = (childId: string): BonusState => ({ childId, skills: picked(), cycle: null, plan: null, checks: [day0("rounding"), day0("three-digit-subtraction")], bonuses: [] });
/** A skill she passed in run 1, `ago` days before D0, while run 2 teaches elapsed time. */
const retained = (over: Partial<SkillRetention> = {}, ago = 0): SkillRetention => ({ ...startRetention({ runId: "r1", skill: "rounding", control: "three-digit-subtraction", passedAt: day(-ago).toISOString() }), ...over });
const inRunTwo = (childId: string, retention: SkillRetention[], more: Partial<BonusState> = {}): BonusState => ({
  ...fresh(childId), run: 2, skills: picked("elapsed-time"), retention,
  checks: [day0("rounding"), day0("three-digit-subtraction"), day0("elapsed-time", "day0@r2")], ...more,
});

describe("after the test (TUTOR-02 parts 2 and 3), at the routes", () => {
  const roots: string[] = [];
  const servers: Array<{ close: () => void }> = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function start(overrides: Partial<BonusRouteDeps> = {}) {
    const contextRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-after-test-"));
    roots.push(contextRoot);
    const clock = { now: new Date(EVENING) };
    const alertParent = vi.fn(async (_input: { childId: string; kind: string; text: string }, _once: string) => {});
    const pickSkills = vi.fn(async (_input: { menu: readonly BlindCheckSkill[]; control?: BlindCheckSkill }) => ({ taught: "elapsed-time" as string, control: "three-digit-subtraction" as string, why: "next need", usage: { inputTokens: 1, outputTokens: 1 } }));
    const deliver = vi.fn(async ({ firstBonus }: { firstBonus: boolean }) => ({
      ...(firstBonus ? { plan: { plannedBonuses: 2, spacingDays: [0, 0] } } : {}),
      bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: okLesson, usage: { inputTokens: 1, outputTokens: 1 },
    }));
    const deps = {
      contextRoot, env: { SUNNY_BONUS_NODE: "child-a,child-b,child-c" }, now: () => clock.now, loadChart: () => ({}),
      deliver, pickSkills, grantPrize: vi.fn(), prizeReady: () => true, alertParent, ...overrides,
    } satisfies BonusRouteDeps;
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
    const events = (childId: string) => readBonusEvents(childId, contextRoot);
    /** The view once no build or pick is running. */
    const view = async (childId: string) => {
      for (let i = 0; i < 80; i++) {
        const res = await get(`/api/bonus/${childId}`);
        expect(res.status).toBe(200);
        if (res.body.phase !== "building") return res.body;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error("build never settled");
    };
    const rightAnswer = (childId: string) => { const open = state(childId).practice!.open!; return String(open.items[open.answers.length]!.answer); };
    /** One whole set, every answer right unless `wrongAt` (0-based places) says otherwise. Returns the last reply. */
    const playSet = async (childId: string, wrongAt: number[] = []) => {
      const opened = await post(`/api/bonus/${childId}/set`);
      expect(opened.status).toBe(200);
      let current = opened.body.set;
      let last: any = null;
      for (let i = current.index; i < SET_SIZE && !last?.finished; i++) { // a review visit is only 3 questions (TUTOR-05)
        const res = await post(`/api/bonus/${childId}/set/answer`, { setId: current.setId, itemId: current.item.id, response: wrongAt.includes(i) ? "999999" : rightAnswer(childId) });
        expect(res.status).toBe(200);
        expect(JSON.stringify(res.body)).not.toContain("\"answer\"");
        last = res.body;
        if (!res.body.finished) current = res.body.set;
      }
      expect(last.finished).toBe(true);
      return last;
    };
    /** Every item of the check on her screen, all right or all wrong. Returns the last reply. */
    const take = async (childId: string, v: any, right = true) => {
      expect(v.phase).toBe("check");
      const items = checkItems(state(childId), v.skill, v.checkpoint);
      let last: any = null;
      for (const item of items) last = await post(`/api/bonus/${childId}/answer`, { checkpoint: v.checkpoint, skill: v.skill, itemId: item.id, response: right ? String(item.answer) : "999999" });
      expect(last.status).toBe(200);
      return last.body;
    };
    /** Fills her meter with sets (and her ready lesson when one is owed), then takes the test on the next local day. */
    const loop = async (childId: string, right: boolean) => {
      const before = await view(childId);
      if (before.readyLesson) await post(`/api/bonus/${childId}/finish`, { bonusId: before.readyLesson.bonusId, right: 1, total: 1 });
      for (let n = 0; n < 12 && (await view(childId)).meter.filled < 5; n++) (await view(childId)).earnedToday ? clock.now = new Date(clock.now.getTime() + DAY) : await playSet(childId); // one star a day
      clock.now = new Date(clock.now.getTime() + DAY);
      const due = await view(childId);
      expect(due).toMatchObject({ phase: "check", kind: "mastery" });
      return take(childId, due, right);
    };
    const reviewAnswers = (childId: string, setId: string) => events(childId).filter((e) => e.type === "practice_set_answer" && e.setId === setId && e.review === true);
    return { deps, get, post, seed, state, events, view, clock, contextRoot, playSet, take, loop, reviewAnswers, alertParent, pickSkills, deliver };
  }

  it("END TO END: pass -> next skill -> practice the same session -> reviews with longer waits -> day 30 -> day 60 -> day 180 -> mastered", async () => {
    const log = vi.spyOn(console, "log");
    const ctx = start({ prizeReady: () => false }); // a prize is still to come; with it won the door locks (TUTOR-04, below)
    ctx.seed(fresh("child-a"));
    for (let n = 0; n < 5; n++) await ctx.playSet("child-a");
    ctx.clock.now = day(0);
    const passed = await ctx.take("child-a", await ctx.view("child-a"));
    expect(passed).toMatchObject({ outcome: "passed", unlocked: false });

    // The passed skill has its own retention record, tied to run 1; run 2 starts with nothing carried over.
    let s = ctx.state("child-a");
    expect(s.retention).toHaveLength(1);
    expect(s.retention![0]).toMatchObject({ runId: "r1", skill: "rounding", control: "three-digit-subtraction", status: "reviewing", round: 1, waitDays: 4 });
    expect(s.run).toBe(2);
    expect(s.loops![0]).toMatchObject({ runId: "r1", outcome: "passed" });
    expect(s.practice!.sets).toEqual([]);

    // The door goes straight on: the tutor picks the next skill, then its own day-0 check. TUTOR-05: no comparison is
    // carried, and the old comparison skill is on the menu like any other.
    const next = await ctx.view("child-a");
    expect(ctx.pickSkills).toHaveBeenCalledTimes(1);
    const asked = ctx.pickSkills.mock.calls[0]![0];
    expect(asked).not.toHaveProperty("control");
    expect(asked.menu).not.toContain("rounding"); // passed, being reviewed
    expect(asked.menu).toContain("three-digit-subtraction");
    expect(next).toMatchObject({ phase: "check", checkpoint: "day0@r2", skill: "elapsed-time", practice: false, meter: { filled: 0, total: 5, unlocked: false, wrapped: false }, door: { state: "glowing" } });
    expect((await ctx.post("/api/bonus/child-a/set")).status).toBe(409); // practice opens after its day-0 check
    await ctx.take("child-a", next, false);
    const open = await ctx.view("child-a");
    expect(open.practice).toBe(true);
    const first = await ctx.playSet("child-a"); // the same session: the clock has not moved
    expect(first).toMatchObject({ lit: true, meter: { filled: 1, total: 5 } });
    expect(ctx.reviewAnswers("child-a", "s6")).toHaveLength(0); // no review before it is due
    s = ctx.state("child-a");
    expect(s.checks.map((row) => `${row.skill}:${row.checkpoint}`)).toEqual(expect.arrayContaining(["rounding:day0", "rounding:mastery-1", "elapsed-time:day0@r2"]));
    expect(bonusSkills(s)).toEqual({ taught: "elapsed-time" });

    // Reviews: 3 questions on the passed skill inside a normal set, each wait longer than the last (the one spacing engine).
    const waits = [[4, 11], [15, 32]] as const;
    for (const [n, [at, nextWait]] of waits.entries()) {
      ctx.clock.now = day(at - 1);
      expect(reviewDue(ctx.state("child-a"), ctx.clock.now)).toBeNull(); // not a day early
      ctx.clock.now = day(at);
      const done = await ctx.playSet("child-a");
      expect(done.lit).toBe(true);
      const setId = `s${7 + n}`;
      const review = ctx.reviewAnswers("child-a", setId);
      expect(review).toHaveLength(REVIEW_SIZE);
      expect(review.every((e) => e.skill === "rounding")).toBe(true);
      const row = ctx.state("child-a").retention![0]!;
      expect(row.reviews).toHaveLength(n + 1);
      expect(row.reviews[n]).toMatchObject({ id: `review-${n + 1}@r1`, setId, right: 3, total: 3 });
      expect(row.waitDays).toBe(nextWait);
      expect(Date.parse(row.reviewDueAt)).toBe(day(at + nextWait).getTime());
    }
    expect(new Set(ctx.state("child-a").retention![0]!.reviews.map((r) => r.id)).size).toBe(2);

    // Day 30 after the pass: a full check on the passed skill, ahead of anything else due (no comparison check: TUTOR-05).
    ctx.clock.now = day(30);
    const d30 = await ctx.view("child-a");
    expect(d30).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain30", skill: "rounding" });
    expect(d30.items).toHaveLength(10);
    await ctx.take("child-a", d30);
    expect(ctx.state("child-a").retention![0]!.status).toBe("reviewing");
    expect((await ctx.view("child-a")).skill).not.toBe("three-digit-subtraction");

    // Day 60 passed too: held, and not called mastered before six months (owner, 2026-12-27).
    ctx.clock.now = day(60);
    const d60 = await ctx.view("child-a");
    expect(d60).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain60", skill: "rounding" });
    await ctx.take("child-a", d60);
    expect(ctx.state("child-a").retention![0]).toMatchObject({ status: "reviewing", round: 1 });
    ctx.clock.now = day(180);
    const d180 = await ctx.view("child-a");
    expect(d180).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain180", skill: "rounding" });
    await ctx.take("child-a", d180);
    expect(ctx.state("child-a").retention![0]).toMatchObject({ status: "mastered", round: 1 });
    expect(log.mock.calls.map((c) => String(c[0])).some((l) => l.includes("[retention] [mastered] child=child-a skill=rounding run=r1"))).toBe(true);
    expect(reviewDue(ctx.state("child-a"), day(200))).toBeNull();
    ctx.clock.now = day(181);
    await ctx.playSet("child-a");
    expect(ctx.reviewAnswers("child-a", "s9")).toHaveLength(0);
    expect(tutorMenu(ctx.state("child-a"))).not.toContain("rounding"); // mastered: never picked again
  });

  it("a missed review comes back the next day, and never enters the taught skill's carried misses", async () => {
    const ctx = start();
    ctx.clock.now = day(20);
    ctx.seed(inRunTwo("child-b", [retained({ waitDays: 14, reviewDueAt: day(19).toISOString() }, 20)]));
    const opened = await ctx.post("/api/bonus/child-b/set");
    const places = ctx.state("child-b").practice!.open!.review!.at;
    expect(places).toHaveLength(REVIEW_SIZE);
    const slotsBefore = [...ctx.state("child-b").practice!.open!.slots];
    expect(opened.status).toBe(200);
    await ctx.playSet("child-b", [places[0]!]);
    let s = ctx.state("child-b");
    expect(s.retention![0]).toMatchObject({ waitDays: 1, status: "reviewing" });
    expect(s.retention![0]!.reviews[0]).toMatchObject({ right: 2, total: 3 });
    expect(Date.parse(s.retention![0]!.reviewDueAt)).toBe(day(21).getTime());
    expect(s.practice!.carry).toEqual([]); // the review miss is not a miss on the skill being taught
    const asked = ctx.events("child-b").filter((e) => e.type === "practice_set_answer" && e.setId === "s1");
    expect(asked.map((e) => Boolean(e.review))).toEqual(slotsBefore.map((_, i) => places.includes(i))); // and it did not come back later in the set

    // Twice more wrong: the next day each time.
    for (const [at, wait] of [[21, 1], [22, 1]] as const) {
      ctx.clock.now = day(at);
      await ctx.post("/api/bonus/child-b/set");
      await ctx.playSet("child-b", [ctx.state("child-b").practice!.open!.review!.at[1]!]);
      expect(ctx.state("child-b").retention![0]!.waitDays).toBe(wait);
    }
    s = ctx.state("child-b");
    expect(s.retention![0]!.reviews.map((r) => r.id)).toEqual(["review-1@r1", "review-2@r1", "review-3@r1"]);
  });

  it("a missed day-60 check restarts the reviews the next day with new day-30 and day-60 checks counted from the miss", async () => {
    const ctx = start();
    ctx.clock.now = day(0);
    const state = inRunTwo("child-c", [retained({ waitDays: 14, reviewDueAt: day(5).toISOString() }, 60)]);
    ctx.seed({ ...state, checks: [...state.checks, passedCheck("rounding", "retain30"), passedCheck("three-digit-subtraction", "retain30")] });
    const d60 = await ctx.view("child-c");
    expect(d60).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain60", skill: "rounding" });
    await ctx.take("child-c", d60, false);
    let row = ctx.state("child-c").retention![0]!;
    expect(row).toMatchObject({ status: "reviewing", round: 2, waitDays: 1, from: day(0).toISOString(), reviewDueAt: day(1).toISOString() });
    expect(tutorMenu(ctx.state("child-c"))).toContain("rounding"); // the tutor may pick it again
    expect((await ctx.view("child-c")).kind).toBeUndefined(); // the old round's checks are not asked again, nor a comparison's

    ctx.clock.now = day(3);
    await ctx.playSet("child-c");
    expect(ctx.reviewAnswers("child-c", "s1")).toHaveLength(REVIEW_SIZE);

    ctx.clock.now = day(29);
    expect((await ctx.view("child-c")).kind).not.toBe("retention");
    ctx.clock.now = day(30);
    const again30 = await ctx.view("child-c");
    expect(again30).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain30@r1.2", skill: "rounding" });
    const earlier = new Set(ctx.state("child-c").checks.filter((r) => r.skill === "rounding").flatMap((r) => r.answers.map((a) => a.prompt)));
    expect(again30.items.some((item: { prompt: string }) => earlier.has(item.prompt))).toBe(false);
    await ctx.take("child-c", again30);
    ctx.clock.now = day(60);
    const again60 = await ctx.view("child-c");
    expect(again60).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain60@r1.2", skill: "rounding" });
    await ctx.take("child-c", again60);
    ctx.clock.now = day(180);
    await ctx.take("child-c", await ctx.view("child-c"));
    row = ctx.state("child-c").retention![0]!;
    expect(row).toMatchObject({ status: "mastered", round: 2 });
    const ids = ctx.state("child-c").checks.map((r) => `${r.skill}:${r.checkpoint}`);
    expect(new Set(ids).size).toBe(ids.length); // every check kept under its own identity
  });

  it("not yet -> the tutor gets each missed question with her answer and her practice answers -> 4-bar cap -> lesson -> a new test without those questions", async () => {
    const ctx = start();
    ctx.seed(fresh("child-a"));
    await ctx.playSet("child-a", [0, 4]);
    for (let n = 0; n < 4; n++) await ctx.playSet("child-a");
    ctx.clock.now = day(0);
    const notYet = await ctx.take("child-a", await ctx.view("child-a"), false);
    expect(notYet.outcome).toBe("not-yet");
    expect(ctx.deps.grantPrize).not.toHaveBeenCalled();
    const missed = ctx.state("child-a").checks.find((row) => row.checkpoint === "mastery-1")!.answers.map((a) => a.prompt!);

    const ready = await ctx.view("child-a");
    expect(ready).toMatchObject({ phase: "ready", practice: true, meter: { filled: 0, total: 5 } });
    const ask = ctx.deliver.mock.calls[ctx.deliver.mock.calls.length - 1]![0] as any;
    expect(ask.folder.yourMasteryTests).toHaveLength(1);
    expect(ask.folder.yourMasteryTests[0].missed).toHaveLength(10);
    expect(ask.folder.yourMasteryTests[0].missed[0]).toEqual({ question: missed[0], herAnswer: "999999", kind: "drill" });
    const practice = ask.folder.herPracticeSetsThisRun;
    expect(practice).toMatchObject({ skill: "rounding", answered: 50, right: 48 });
    expect(practice.missed).toHaveLength(2);
    expect(practice.missed[0]).toMatchObject({ herAnswer: "999999" });
    expect(typeof practice.missed[0].question).toBe("string");
    expect(practice.latest.length).toBeLessThanOrEqual(30); // bounded
    expect(JSON.stringify(practice).length).toBeLessThan(12000);

    // Practice lights only 4 of the 5 bars until a lesson is finished in this meter.
    for (let n = 1; n <= 4; n++) expect(await ctx.playSet("child-a")).toMatchObject({ lit: true, meter: { filled: n } });
    expect(await ctx.playSet("child-a")).toMatchObject({ lit: false, meter: { filled: 4, total: 5, wrapped: false } });
    ctx.clock.now = day(1);
    const waiting = await ctx.view("child-a");
    expect(waiting.kind).toBeUndefined();
    expect(waiting).toMatchObject({ practice: true, meter: { filled: 4, total: 5, wrapped: false }, readyLesson: { bonusId: ready.bonusId } });
    const lesson = await ctx.post("/api/bonus/child-a/finish", { bonusId: ready.bonusId, right: 1, total: 1 });
    expect(lesson.body).toMatchObject({ before: { filled: 4 }, meter: { filled: 5, wrapped: true } });
    expect((await ctx.view("child-a")).kind).toBeUndefined(); // full today: the test is tomorrow
    ctx.clock.now = day(2);
    const second = await ctx.view("child-a");
    expect(second).toMatchObject({ phase: "check", kind: "mastery", checkpoint: "mastery-2", skill: "rounding" });
    expect(second.items.some((item: { prompt: string }) => missed.includes(item.prompt))).toBe(false);
  });

  it("a lesson she had not finished before the test is set aside: the lesson that fills the bar is one made from that test", async () => {
    const ctx = start();
    ctx.seed(fresh("child-a"));
    const old = await ctx.view("child-a");
    expect(old).toMatchObject({ phase: "ready", bonusId: "b1" });
    for (let n = 0; n < 5; n++) await ctx.playSet("child-a");
    ctx.clock.now = day(0);
    await ctx.take("child-a", await ctx.view("child-a"), false);
    const next = await ctx.view("child-a");
    expect(next).toMatchObject({ phase: "ready", bonusId: "b2", readyLesson: { bonusId: "b2" } });
    expect(ctx.state("child-a").bonuses[0]).toMatchObject({ bonusId: "b1", finishedAt: null, setAsideAt: day(0).toISOString() });
    expect((await ctx.post("/api/bonus/child-a/finish", { bonusId: "b1", right: 1, total: 1 })).body).toMatchObject({ meter: { filled: 0 } });
    expect((await ctx.post("/api/bonus/child-a/finish", { bonusId: "b2", right: 1, total: 1 })).body).toMatchObject({ meter: { filled: 1 } });
  });

  it("when the lesson cannot be built, practice may light the last bar, so she is never stuck", async () => {
    const log = vi.spyOn(console, "log");
    const ctx = start({ deliver: vi.fn(async () => { throw new Error("tutor down"); }) });
    ctx.seed(fresh("child-a"));
    for (let n = 0; n < 5; n++) await ctx.playSet("child-a");
    ctx.clock.now = day(0);
    await ctx.take("child-a", await ctx.view("child-a"), false);
    const view = await ctx.view("child-a");
    expect(view).toMatchObject({ phase: "not-ready", practice: true, door: { state: "glowing" } });
    expect(ctx.state("child-a").noLesson).toMatchObject({ runId: "r1", loop: 2 });
    expect(log.mock.calls.map((c) => String(c[0])).some((l) => l.includes("[bonus] [lesson] [none-this-loop] child=child-a"))).toBe(true);
    for (let n = 1; n <= 5; n++) expect(await ctx.playSet("child-a")).toMatchObject({ lit: true, meter: { filled: n } });
    ctx.clock.now = day(1);
    expect(await ctx.view("child-a")).toMatchObject({ phase: "check", kind: "mastery", checkpoint: "mastery-2" });
  });

  it("three not-yets -> one alert, a new skill in a new run (no comparison carried: TUTOR-05), and no lesson rule on the fresh skill", async () => {
    const ctx = start();
    ctx.seed(fresh("child-a"));
    for (let n = 1; n <= 3; n++) expect((await ctx.loop("child-a", false)).outcome).toBe("not-yet");
    const next = await ctx.view("child-a");
    expect(ctx.alertParent).toHaveBeenCalledTimes(1);
    expect(ctx.alertParent.mock.calls[0]![0]).toMatchObject({ childId: "child-a", kind: "tutor_door_loops" });
    expect(ctx.pickSkills).toHaveBeenCalledTimes(1);
    expect(ctx.pickSkills.mock.calls[0]![0]).not.toHaveProperty("control");
    expect(ctx.pickSkills.mock.calls[0]![0].menu).not.toContain("rounding");
    expect(next).toMatchObject({ phase: "check", checkpoint: "day0@r2", skill: "elapsed-time", meter: { filled: 0, total: 5, unlocked: false } });
    const s = ctx.state("child-a");
    expect(s.run).toBe(2);
    expect(s.loops!.map((row) => `${row.runId}:${row.loop}:${row.outcome}`)).toEqual(["r1:1:not-yet", "r1:2:not-yet", "r1:3:not-yet"]);
    expect(s.retention ?? []).toEqual([]);
    await ctx.take("child-a", next);
    for (let n = 1; n <= 5; n++) { expect(await ctx.playSet("child-a")).toMatchObject({ lit: true, meter: { filled: n } }); ctx.clock.now = new Date(ctx.clock.now.getTime() + DAY); } // 5 of 5 by practice alone, a star a day
    expect(await ctx.view("child-a")).toMatchObject({ phase: "check", kind: "mastery", checkpoint: "mastery-1@r2", skill: "elapsed-time" });
    expect(ctx.alertParent).toHaveBeenCalledTimes(1);
  });

  it("TUTOR-04: she wins, and the door sleeps: no practice, no new skill picked, the owner hears once; a due review (TUTOR-05) and day 30 open it", async () => {
    const ctx = start();
    // The other prizes are already hers, so chess is the last one there is.
    ctx.seed({ ...fresh("child-a"), prizes: Object.fromEntries(["game:sea-battle", "game:air-hockey", "game:space-invaders-3d"].map((id) => [id, { grantedAt: day(-1).toISOString(), ceremonyAt: day(-1).toISOString() }])) });
    for (let n = 0; n < 5; n++) await ctx.playSet("child-a");
    expect((await ctx.post("/api/bonus/child-a/set")).status).toBe(409); // five stars: done for today
    ctx.clock.now = day(0);
    const passed = await ctx.take("child-a", await ctx.view("child-a"));
    expect(passed).toMatchObject({ outcome: "passed", unlocked: true, owned: true });
    expect(await ctx.view("child-a")).toMatchObject({ phase: "waiting", practice: false, readyLesson: null, meter: { unlocked: true }, door: { state: "sleeping" } });
    expect((await ctx.post("/api/bonus/child-a/set")).status).toBe(409);
    ctx.clock.now = day(2);
    expect((await ctx.view("child-a")).door.state).toBe("sleeping");
    // TUTOR-05: her first review opens the door for the review alone: 3 questions, no bar, the same owned prize.
    ctx.clock.now = day(4);
    expect(await ctx.view("child-a")).toMatchObject({ practice: true, meter: { filled: 0, unlocked: true }, door: { state: "glowing" } });
    const review = await ctx.playSet("child-a");
    expect(review).toMatchObject({ finished: true, lit: false, meter: { filled: 0, unlocked: true } });
    expect(ctx.state("child-a").retention![0]!.reviews).toHaveLength(1);
    expect(await ctx.view("child-a")).toMatchObject({ practice: false, door: { state: "sleeping" } });
    expect((await ctx.post("/api/bonus/child-a/set")).status).toBe(409);
    expect(ctx.pickSkills).not.toHaveBeenCalled();
    expect(ctx.deliver).not.toHaveBeenCalled();
    expect(ctx.deps.grantPrize).toHaveBeenCalledTimes(1);
    const alerts = ctx.alertParent.mock.calls.filter(([input]) => input.kind === "tutor_door_no_next_prize");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]![1]).toBe("tutor_door_no_next_prize:game:space-invaders-3d");
    ctx.clock.now = day(30);
    const check = await ctx.view("child-a");
    expect(check).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain30", skill: "rounding", practice: false, door: { state: "glowing" } });
    expect(await ctx.take("child-a", check, false)).toMatchObject({ finished: true }); // missed: the prize stays hers, and no new round starts
    expect(ctx.state("child-a").prizes!["game:chess"]).toBeTruthy();
  });

  it("a pass whose prize game is not installed yet: nothing is granted now, and the late unlock is owed once", async () => {
    let installed = false;
    const ctx = start({ prizeReady: () => installed });
    ctx.seed(fresh("child-a"));
    for (let n = 0; n < 5; n++) await ctx.playSet("child-a");
    ctx.clock.now = day(0);
    expect(await ctx.take("child-a", await ctx.view("child-a"))).toMatchObject({ outcome: "passed", unlocked: false, owned: false });
    expect(ctx.deps.grantPrize).not.toHaveBeenCalled();
    installed = true;
    expect(await ctx.view("child-a")).toMatchObject({ prizeCeremony: true, prizeCeremonyId: "game:chess" });
    await ctx.view("child-a");
    expect(ctx.deps.grantPrize).toHaveBeenCalledTimes(1);
  });

  it("if the pick fails after a pass: no crash, a clear log, her due checks still open, and the pick is tried again later", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const pickSkills = vi.fn(async () => { throw new Error("pick down"); });
    const ctx = start({ pickSkills, prizeReady: () => false }); // a prize is still to come
    ctx.seed(fresh("child-a"));
    for (let n = 0; n < 5; n++) await ctx.playSet("child-a");
    ctx.clock.now = day(0);
    await ctx.take("child-a", await ctx.view("child-a"));
    const stuck = await ctx.view("child-a");
    expect(stuck).toMatchObject({ enabled: true, phase: "not-ready", practice: false, meter: { filled: 0, total: 5 } });
    expect(pickSkills).toHaveBeenCalledTimes(2); // one retry, bounded
    expect(error.mock.calls.map((c) => String(c[0])).some((l) => l.includes("[bonus] [tutor] [not-ready] child=child-a"))).toBe(true);
    expect((await ctx.post("/api/bonus/child-a/set")).status).toBe(409);
    await ctx.view("child-a");
    expect(pickSkills).toHaveBeenCalledTimes(2); // not hammered
    // Her day-30 check on the passed skill still opens with no skill picked.
    ctx.clock.now = day(30);
    pickSkills.mockImplementation(async () => ({ taught: "elapsed-time", why: "w", usage: { inputTokens: 1, outputTokens: 1 } }) as never);
    const later = await ctx.view("child-a");
    expect(later).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain30", skill: "rounding" });
    await ctx.take("child-a", later); // no comparison check follows it (TUTOR-05)
    expect(await ctx.view("child-a")).toMatchObject({ phase: "check", checkpoint: "day0@r2", skill: "elapsed-time" }); // tried again, and it worked
  });

  it("with no skill left to pick: no call, a clear log, no crash, and the door rests until a check is due", async () => {
    const log = vi.spyOn(console, "log");
    const ctx = start();
    const others = [...BLIND_CHECK_SKILLS]; // TUTOR-05: an old comparison skill is on the menu too, so every skill is mastered here
    const all = others.map((skill, i) => ({ ...retained({ skill, runId: `r${i + 1}`, status: "mastered" as const }, 100) }));
    ctx.clock.now = day(0);
    ctx.seed({ childId: "child-a", cycle: null, plan: null, skills: null, bonuses: [], run: others.length + 1, retention: all, checks: all.flatMap((row) => (["retain30", "retain60"] as const).map((base) => passedCheck(row.skill, runCheckpoint(base, row.runId)))) });
    const view = await ctx.view("child-a");
    expect(view).toMatchObject({ enabled: true, phase: "complete", practice: false, door: { state: "sleeping" } });
    expect(ctx.pickSkills).not.toHaveBeenCalled();
    expect(log.mock.calls.map((c) => String(c[0])).some((l) => l.includes("[bonus] [skills] [none-left] child=child-a"))).toBe(true);
  });

  it("a finished urgent homework lesson no longer grants the prize; one granted before stays hers", async () => {
    const ctx = start();
    const urgent = (childId: string): BonusState => ({
      ...fresh(childId),
      focus: { mode: "urgent", homeworkId: "hw-demo", why: "test soon", setAt: "2026-12-19T15:00:00.000Z", setBy: "owner", meter: { plannedBonuses: 2, prizeId: "game:chess", startedAt: "2026-12-19T15:00:00.000Z", spacingDays: [0, 0], finished: [] }, lessons: [{ bonusId: "u1-1", builtAt: "2026-12-19T15:00:00.000Z", startedAt: null, finishedAt: null, costUsd: 1 }] } as BonusState["focus"],
    });
    writeLesson("child-a", "u1-1", okLesson, ctx.contextRoot);
    ctx.seed(urgent("child-a"));
    const done = await ctx.post("/api/bonus/child-a/finish", { bonusId: "u1-1", right: 1, total: 1 });
    expect(done.body).toMatchObject({ meter: { filled: 1, total: 2, unlocked: false }, unlocked: false });
    await ctx.view("child-a");
    expect(ctx.deps.grantPrize).not.toHaveBeenCalled();
    expect(ctx.state("child-a").prizes ?? {}).toEqual({});

    const had = { "game:chess": { grantedAt: "2026-12-12T00:00:00.000Z", ceremonyAt: "2026-12-12T00:00:00.000Z" } };
    ctx.seed({ ...urgent("child-b"), prizes: had });
    expect((await ctx.view("child-b")).meter).toMatchObject({ unlocked: true });
    expect(ctx.state("child-b").prizes).toEqual(had);
    expect(ctx.deps.grantPrize).not.toHaveBeenCalled();
  });

  describe("saved files from before this change keep working", () => {
    it("a part-1 file with a set in progress: she keeps her place, the bar lights, and her carried miss opens the next set", async () => {
      const ctx = start();
      ctx.seed(fresh("child-a"));
      await ctx.playSet("child-a");
      const opened = await ctx.post("/api/bonus/child-a/set");
      await ctx.post("/api/bonus/child-a/set/answer", { setId: "s2", itemId: opened.body.set.item.id, response: "999999" });
      // Exactly what part 1 wrote: no run, no retention, no review on the open set.
      const file = ctx.state("child-a");
      expect(file.run).toBeUndefined();
      expect(file.practice!.open).toMatchObject({ setId: "s2" });
      expect(file.practice!.open!.review).toBeUndefined();
      const part1 = JSON.parse(JSON.stringify(file)) as BonusState;
      for (const item of part1.practice!.open!.items) delete (item as { review?: boolean }).review;
      ctx.seed(part1);
      const again = await ctx.post("/api/bonus/child-a/set");
      expect(again.body.set).toMatchObject({ setId: "s2", index: 1 });
      expect(await ctx.playSet("child-a")).toMatchObject({ lit: true, meter: { filled: 2, total: 5 } });
      const carried = ctx.state("child-a").practice!.carry;
      expect(carried).toHaveLength(1);
      await ctx.post("/api/bonus/child-a/set");
      expect(ctx.state("child-a").practice!.open!.slots[0]).toBe(carried[0]);
    });

    it("a part-1 file after a not-yet with 5 lit sets and no lesson: 4 bars count, the lesson is the fifth, and the test is the day after", async () => {
      const ctx = start();
      ctx.seed(fresh("child-a"));
      for (let n = 0; n < 5; n++) await ctx.playSet("child-a");
      ctx.clock.now = day(0);
      await ctx.take("child-a", await ctx.view("child-a"), false);
      const ready = await ctx.view("child-a");
      const s = ctx.state("child-a");
      const set = (n: number) => ({ setId: `s${5 + n}`, skill: "rounding" as const, finishedAt: day(0).toISOString(), right: 10, total: 10, lit: true, last: { itemId: `s${5 + n}:10`, correct: true } });
      ctx.seed({ ...s, practice: { ...s.practice!, started: 10, sets: [1, 2, 3, 4, 5].map(set) } });
      ctx.clock.now = day(1);
      expect(await ctx.view("child-a")).toMatchObject({ meter: { filled: 4, total: 5, wrapped: false }, practice: true });
      expect((await ctx.view("child-a")).kind).toBeUndefined();
      await ctx.post("/api/bonus/child-a/finish", { bonusId: ready.bonusId, right: 1, total: 1 });
      expect(await ctx.view("child-a")).toMatchObject({ meter: { filled: 5, wrapped: true } }); // full today, not on the day of the sets
      ctx.clock.now = day(2);
      expect(await ctx.view("child-a")).toMatchObject({ phase: "check", kind: "mastery", checkpoint: "mastery-2" });
    });

    it("a file where she had already passed (one passed skill, no runs): its day-30 check keeps its name, and the next skill starts", async () => {
      const ctx = start();
      const old = { ...fresh("child-a"), passed: { skill: "rounding", control: "three-digit-subtraction", loop: 1, passedAt: day(-10).toISOString() }, bonuses: [{ bonusId: "b1", builtAt: day(-12).toISOString(), startedAt: null, finishedAt: null, costUsd: 1 }] } as BonusState;
      ctx.seed(old);
      ctx.clock.now = day(0);
      const next = await ctx.view("child-a");
      expect(next).toMatchObject({ phase: "check", checkpoint: "day0@r2", skill: "elapsed-time", readyLesson: null }); // the old skill's unfinished lesson is not offered
      const s = ctx.state("child-a");
      expect(s.retention![0]).toMatchObject({ runId: "r1", skill: "rounding", status: "reviewing", passedAt: day(-10).toISOString() });
      expect(s.run).toBe(2);
      expect((s as { passed?: unknown }).passed).toBeUndefined();
      ctx.clock.now = day(20);
      expect(await ctx.view("child-a")).toMatchObject({ phase: "check", checkpoint: "day0@r2" }); // her new skill's first check gates practice, so it comes first
      await ctx.take("child-a", await ctx.view("child-a"));
      expect(await ctx.view("child-a")).toMatchObject({ phase: "check", kind: "retention", checkpoint: "retain30", skill: "rounding" });
    });
  });
});

describe("after the test: the rules on their own (pure)", () => {
  const now = day(0);

  it("with several skills due for review, the most overdue one is taken, and a set never has more than 3 review questions", () => {
    const rows = [
      retained({ skill: "rounding", runId: "r1", reviewDueAt: day(-2).toISOString() }, 30),
      retained({ skill: "division-facts", runId: "r2", reviewDueAt: day(-9).toISOString() }, 30),
      retained({ skill: "area-of-rectangles", runId: "r3", reviewDueAt: day(4).toISOString() }, 30),
    ];
    const state = { ...inRunTwo("child-a", rows), run: 4, checks: [day0("elapsed-time", "day0@r4")] };
    expect(reviewDue(state, now)).toMatchObject({ skill: "division-facts" });
    const opened = openSet(state, now).state.practice!.open!;
    expect(opened.review).toMatchObject({ skill: "division-facts", runId: "r2" });
    expect(opened.review!.at).toHaveLength(REVIEW_SIZE);
    expect(opened.slots).toHaveLength(SET_SIZE);
  });

  it("each run has its own checkpoint names, so a later run never reads or overwrites an earlier run's checks", () => {
    expect(runCheckpoint("day0", "r1")).toBe("day0");
    expect(runCheckpoint("day0", "r2")).toBe("day0@r2");
    expect(runCheckpoint("retain30", "r1", 2)).toBe("retain30@r1.2");
    // Run 3 teaches rounding again (it was missed at day 60): its day-0 check is due although run 1's is on file.
    const state: BonusState = { ...fresh("child-a"), run: 3, skills: picked("rounding"), checks: [day0("rounding"), day0("three-digit-subtraction"), day0("elapsed-time", "day0@r2")] };
    expect(bonusPhase(state, now)).toMatchObject({ phase: "check", checkpoint: "day0@r3", skill: "rounding" });
    const again = checkItems(state, "rounding", "day0@r3").map((item) => item.prompt);
    const first = checkItems(state, "rounding", "day0").map((item) => item.prompt);
    expect(again.filter((prompt) => first.includes(prompt))).toEqual([]);
    expect(bonusPhase({ ...state, checks: [...state.checks, day0("rounding", "day0@r3")] }, now).phase).toBe("needs-tutor");
  });

  it("the tutor's menu: an old comparison skill like any other (TUTOR-05), never a passed skill until it misses a day-30 or day-60 check; picking it again ends its old reviews", () => {
    const reviewing = inRunTwo("child-a", [retained()], { skills: null });
    expect(tutorMenu(reviewing)).not.toContain("rounding");
    expect(tutorMenu(reviewing)).toContain("three-digit-subtraction");
    const missed = inRunTwo("child-a", [retained({ round: 2 })], { skills: null });
    expect(tutorMenu(missed)).toContain("rounding");
    const repicked = withPick(missed, { taught: "rounding", why: "missed day 60", pickedAt: now.toISOString() });
    expect(repicked.retention![0]!.status).toBe("retaught");
    expect(reviewDue(repicked, day(400))).toBeNull();
    expect(bonusSkills(repicked)).toEqual({ taught: "rounding" });
  });

  it("the lesson bar is scoped to the skill and loop: a first loop and a fresh skill are never held at 4", () => {
    const sets = (n: number) => Array.from({ length: n }, (_, i) => ({ setId: `s${i + 1}`, skill: "rounding" as const, finishedAt: day(0).toISOString(), right: 10, total: 10, lit: true, last: { itemId: "x", correct: true } }));
    const practice = { started: 5, sets: sets(5), open: null, carry: [], prompts: {}, reused: 0 };
    const notYet = { skill: "rounding" as const, control: "three-digit-subtraction" as const, loop: 1, why: "", startedAt: "", endedAt: "", outcome: "not-yet" as const, test: { checkpoint: "mastery-1" as const, right: 1, total: 10, nearRight: 1, nearTotal: 6, farRight: 0, farTotal: 4 }, bets: [], items: [] };
    expect(mathStars({ ...fresh("child-a"), practice }).filled).toBe(5);
    expect(mathStars({ ...fresh("child-a"), practice, loops: [notYet] }).filled).toBe(4);
    expect(testWait({ ...fresh("child-a"), practice, loops: [notYet] }, day(3))).toBeNull();
    // The same history, but she is now on a fresh skill in run 2.
    expect(mathStars({ ...inRunTwo("child-a", []), practice, loops: [notYet, notYet, notYet] }).filled).toBe(5);
    // A lesson she opened on an earlier day and could not finish (a broken page) no longer holds the bar.
    const broken = { ...fresh("child-a"), practice, loops: [notYet], bonuses: [{ bonusId: "b1", builtAt: day(0).toISOString(), startedAt: day(0).toISOString(), finishedAt: null, costUsd: 1 }] };
    expect(mathStars(broken, day(0)).filled).toBe(4);
    expect(mathStars(broken, day(1)).filled).toBe(5);
  });

  it("a question she missed on a test never comes back, even when the skill has no new facts left; same-fact reuse is counted on its own", () => {
    const skill = "multiplication-facts" as const;
    const everyFact = new Set<string>();
    for (let a = 2; a <= 10; a++) for (let b = 2; b <= 10; b++) everyFact.add(`${a} × ${b} = ?`);
    const test = generateFreshCheck({ childId: "child-a", skill, checkpoint: "mastery-1", seen: new Set() }).items;
    const missed = new Set(test.map((item) => item.prompt));
    let reused = 0;
    for (let n = 0; n < 30; n++) {
      for (let slot = 0; slot < 10; slot++) {
        const draft = practiceDraft({ childId: "child-a", skill, tag: `s${n}|${slot}`, slot, seen: everyFact, never: missed });
        expect(missed.has(draft.prompt)).toBe(false);
        expect(draft.repeated).toBe(false);
        if (draft.reused) reused += 1;
      }
    }
    expect(reused).toBe(300); // every one reuses a fact (there are only 45), and says so
    const again = generateFreshCheck({ childId: "child-a", skill, checkpoint: "mastery-2", seen: everyFact, never: missed });
    expect(again.items.some((item) => missed.has(item.prompt))).toBe(false);
    expect(new Set(again.items.map((item) => item.prompt)).size).toBe(10);
    expect(again).toMatchObject({ reused: 10, repeated: 0 });
    expect(new Set([...everyFact].map(factKey)).size).toBe(45);
  });

  it("missed test questions are read from her saved checks, for every test on the skill", () => {
    const row: CheckRecord = { ...day0("rounding", "mastery-1"), answers: [{ itemId: "a", response: "1", correct: false, prompt: "Round 111 to the nearest ten.", transfer: "near" }, { itemId: "b", response: "2", correct: true, prompt: "Round 222 to the nearest ten.", transfer: "near" }] };
    expect([...missedPrompts({ ...fresh("child-a"), checks: [row] }, "rounding")]).toEqual(["Round 111 to the nearest ten."]);
  });

  it("a file where she had already passed is upgraded once, without losing a record", () => {
    const old = { ...fresh("child-a"), passed: { skill: "rounding", control: "three-digit-subtraction", loop: 1, passedAt: day(-1).toISOString() } } as BonusState;
    const up = upgradeBonusState(old);
    expect(up.retention).toHaveLength(1);
    expect(up.checks).toEqual(old.checks);
    expect(upgradeBonusState(up)).toEqual(up);
    expect(upgradeBonusState(fresh("child-b"))).toEqual(fresh("child-b"));
  });
});
