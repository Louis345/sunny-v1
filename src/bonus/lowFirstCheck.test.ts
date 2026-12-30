import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import type { BlindCheckSkill } from "./blindCheck";
import type { BonusState, CheckRecord } from "./bonusPhase";
import { readBonusEvents, readBonusState, writeBonusState } from "./bonusStore";
import type { TutorAsk } from "./bonusTutor";
import { classroomScriptProblems } from "../engine/classroomRoom";
import { proofRows } from "./classroomLesson";
import { proofVerdict } from "./classroomProof";
import { READY_LESSONS } from "./readyLessons";
import { checkPrompts, renderTutorDoorReport, tutorDoorReport } from "./tutorDoor";

/**
 * Owner, 2026-12-23: a very low first check means she has not met the idea, so the Classroom teaches it first; then she is
 * asked in the same way and in a different way; if it did not carry over, the lesson failed and is made again, not her.
 * Human-caught: a child got nothing right on a first check and the tutor went on to another skill.
 * Every child here is invented, the clock is fake, and no paid call is made.
 */
process.env.TZ = "America/New_York";
const SKILL: BlindCheckSkill = "area-of-rectangles";
const CHECKED = "2026-01-05T23:00:00.000Z";
const NOW = "2026-01-08T21:00:00.000Z";
const DAY = 24 * 60 * 60 * 1000;
const usage = { inputTokens: 1, outputTokens: 1 };
const bet = { plan: "p", why: "w", expectedScore: 7 };

const check = (skill: BlindCheckSkill, right: number, takenAt = CHECKED): CheckRecord => ({
  skill, checkpoint: "day0", right, total: 10, takenAt,
  answers: Array.from({ length: 10 }, (_, i) => ({ itemId: `${skill}-${i}`, prompt: `A rectangle is ${20 + i} units long and 13 units wide. What is its area in square units?`, response: "7", correct: i < right, transfer: i < 6 ? "near" as const : "far" as const })),
});
/** Her second run: no skill picked yet, and an old first check on area that nobody ever taught from. */
const state = (right: number, more: Partial<BonusState> = {}): BonusState => ({ childId: "child-a", skills: null, run: 2, cycle: null, plan: null, checks: [check(SKILL, right)], bonuses: [], ...more });

const script = (n: number) => ({ cause: `cause ${n}`, approach: `approach ${n}`, steps: [["say", "Look.", "warm"], ["showGrid", 2, 9], ["fillGrid"], ["askNumber", "How many squares?", 18], ["celebrate"]] as unknown[] });

describe("a very low first check opens the Classroom, and the lesson is judged after it", () => {
  const roots: string[] = [];
  const servers: Array<{ close: () => void }> = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function start(first: BonusState) {
    const contextRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-low-"));
    roots.push(contextRoot);
    writeBonusState(first, contextRoot);
    const clock = { now: new Date(NOW) };
    let made = 1;
    const deliver = vi.fn(async (ask: TutorAsk) => ({
      bet, usage, ...(ask.firstBonus ? { plan: { plannedBonuses: 1, spacingDays: [0] } } : {}),
      ...(ask.classroom ? { classroom: script(++made) } : { lessonHtml: `<!doctype html><script>parent.postMessage({ type: "bonus_complete", right: 1, total: 1 }, "*")</script>` }),
    })) as unknown as BonusRouteDeps["deliver"] & ReturnType<typeof vi.fn>;
    const pickSkills = vi.fn(async () => ({ taught: "elapsed-time", why: "next", usage }));
    const alertParent = vi.fn(async () => {});
    const app = express();
    app.use(express.json());
    registerBonusRoutes(app, { contextRoot, env: { SUNNY_BONUS_NODE: "child-a" }, now: () => clock.now, loadChart: () => ({}), deliver, pickSkills, grantPrize: vi.fn(), prizeReady: () => true, alertParent });
    const server = app.listen(0);
    servers.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/child-a`;
    const post = async (route: string, body: unknown = {}) => { const res = await fetch(base + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as any }; };
    const now = () => readBonusState("child-a", contextRoot);
    const view = async () => {
      for (let i = 0; i < 80; i++) {
        const body = await (await fetch(base)).json() as any;
        if (body.phase !== "building") return body;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error("build never settled");
    };
    const play = async () => {
      const ready = await view();
      const id = ready.readyLesson.bonusId as string;
      await post("/start", { bonusId: id });
      await post("/finish", { bonusId: id, right: 1, total: 1 });
      return id;
    };
    /** She answers the six questions: which of them she gets right is decided by `right`. */
    const six = async (right: (way: "same" | "different") => boolean) => {
      const v = await view();
      expect(v).toMatchObject({ phase: "check", lessonCheck: true, skill: SKILL });
      expect(v.items).toHaveLength(6);
      const items = now().interventions!.at(-1)!.proof!.items;
      let last: any;
      for (const item of items) last = await post("/answer", { checkpoint: v.checkpoint, skill: v.skill, itemId: item.id, response: right(item.way) ? String(item.answer) : "1" });
      return { view: v, last: last.body };
    };
    return { contextRoot, clock, deliver, pickSkills, alertParent, post, now, view, play, six, events: () => readBonusEvents("child-a", contextRoot) };
  }

  it("the approved rectangle lesson passes the Classroom's own checker and holds no child's data", () => {
    const lesson = READY_LESSONS[SKILL]!;
    expect(classroomScriptProblems(lesson, { forbidden: checkPrompts(state(0), SKILL) })).toEqual([]);
    expect(lesson.steps.length).toBeGreaterThan(15);
  });

  it("nothing right on area: area is her next skill, not asked again, and the ready lesson opens with no paid call", async () => {
    const ctx = start(state(0));
    const ready = await ctx.view();
    expect(ready).toMatchObject({ phase: "ready", readyLesson: { bonusId: "b1", kind: "classroom" } });
    expect(ctx.pickSkills).not.toHaveBeenCalled();
    expect(ctx.deliver).not.toHaveBeenCalled();
    expect(ctx.now().skills).toMatchObject({ taught: SKILL });
    expect(ctx.now().checks.filter((row) => row.checkpoint === "day0@r2")).toMatchObject([{ skill: SKILL, right: 0, carriedFrom: "day0", takenAt: CHECKED }]);
    expect(ctx.now().interventions).toMatchObject([{ bonusId: "b1", version: 1, status: "ready", testBefore: { right: 0, total: 10 } }]);
    // No forecast is invented for a lesson the tutor did not bet on.
    expect(ctx.now().bonuses[0]!.bet).toBeUndefined();
    expect(ctx.now().bonuses[0]!.costUsd).toBe(0);
  });

  it("a first check that is not very low leaves the pick to the tutor", async () => {
    const ctx = start(state(5));
    await ctx.view();
    expect(ctx.pickSkills).toHaveBeenCalledTimes(1);
  });

  it("an old low check is not trusted: she is checked again before anything is taught", async () => {
    const ctx = start(state(0, { checks: [check(SKILL, 0, new Date(Date.parse(NOW) - 30 * DAY).toISOString())] }));
    await ctx.view();
    expect(ctx.now().checks.some((row) => row.carriedFrom)).toBe(false);
  });

  it("a skill she was already taught is never opened by this rule", async () => {
    const loop = { skill: SKILL, loop: 1, why: "", startedAt: CHECKED, endedAt: CHECKED, outcome: "not-yet" as const, test: { checkpoint: "mastery-1" as const, right: 1, total: 10, nearRight: 1, nearTotal: 6, farRight: 0, farTotal: 4 }, bets: [], items: [] };
    const ctx = start(state(0, { loops: [loop] }));
    await ctx.view();
    expect(ctx.pickSkills).toHaveBeenCalledTimes(1);
  });

  it("right after the lesson come six questions, before any practice, with no number from the lesson or her first check", async () => {
    const ctx = start(state(0));
    await ctx.play();
    const v = await ctx.view();
    expect(v).toMatchObject({ phase: "check", lessonCheck: true, practice: false });
    expect(JSON.stringify(v.items)).not.toMatch(/answer|"way"/);
    const facts = ctx.now().interventions![0]!.proof!.items.map((item) => (item.prompt.match(/\d+/g) ?? []).map(Number).sort((a, b) => a - b).join("x"));
    for (const used of ["3x5", "4x7", "3x8", "5x8"]) expect(facts).not.toContain(used);
    expect((await ctx.post("/set")).status).toBe(409);
  });

  it("she leaves halfway: her answers are kept and the same questions wait for her", async () => {
    const ctx = start(state(0));
    await ctx.play();
    const v = await ctx.view();
    await ctx.post("/answer", { checkpoint: v.checkpoint, skill: v.skill, itemId: v.items[0].id, response: "3" });
    const again = await ctx.view();
    expect(again.items).toEqual(v.items);
    expect(again.answered).toEqual([v.items[0].id]);
    // Her first real try is the one that counts, and a blank is not a try.
    expect((await ctx.post("/answer", { checkpoint: v.checkpoint, skill: v.skill, itemId: v.items[0].id, response: "4" })).status).toBe(409);
    expect((await ctx.post("/answer", { checkpoint: v.checkpoint, skill: v.skill, itemId: v.items[1].id, response: " " })).status).toBe(400);
  });

  it("both ways right: taught so far, practice opens, and the questions never come back", async () => {
    const ctx = start(state(0));
    await ctx.play();
    const { last } = await ctx.six(() => true);
    expect(last).toMatchObject({ finished: true, right: 6, total: 6 });
    expect(last.sheet).toHaveLength(6);
    const row = proofRows(ctx.now())[0]!;
    expect(row).toMatchObject({ version: 1, status: "finished", before: { right: 0, total: 10 } });
    expect(proofVerdict(row)).toBe("taught-so-far");
    expect(ctx.events().find((e) => e.type === "lesson_check_graded")).toMatchObject({ bonusId: "b1", sameRight: 3, differentRight: 3, result: "taught-so-far" });
    expect(await ctx.view()).toMatchObject({ practice: true });
    expect(ctx.deliver).not.toHaveBeenCalled();
    const met = checkPrompts(ctx.now(), SKILL);
    for (const item of ctx.now().interventions![0]!.proof!.items) expect(met).toContain(item.prompt);
  });

  it("right only when asked the same way: it did not carry over, so the tutor makes the lesson again, told what happened", async () => {
    const ctx = start(state(0));
    await ctx.play();
    await ctx.six((way) => way === "same");
    expect(proofVerdict(proofRows(ctx.now())[0]!)).toBe("no-transfer");
    expect(await ctx.view()).toMatchObject({ readyLesson: null, earnedToday: true, door: { state: "sleeping" } }); // contract 85: the new lesson waits for tomorrow
    ctx.clock.now = new Date(ctx.clock.now.getTime() + DAY);
    const ready = await ctx.view();
    expect(ready).toMatchObject({ readyLesson: { bonusId: "b2", kind: "classroom" }, practice: false }); // contract 91: the lesson made again comes before more rounds
    expect(ctx.deliver).toHaveBeenCalledTimes(1);
    const ask = ctx.deliver.mock.calls[0]![0] as any;
    expect(ask).toMatchObject({ classroom: true, skill: SKILL, firstBonus: false });
    expect(ask.folder.yourClassroomLessons[0].sixQuestionsRightAfter).toMatchObject({ sameWayRight: 3, differentWayRight: 0, result: "no-transfer" });
    expect(ask.folder.yourClassroomLessons[0].sixQuestionsRightAfter.missed).toHaveLength(3);
    expect(ctx.now().interventions).toMatchObject([{ version: 1 }, { version: 2 }]);
  });

  it("three lessons that did not teach it: no fourth, one alert to the parent", async () => {
    const ctx = start(state(0));
    for (let n = 1; n <= 3; n++) { expect(await ctx.play()).toBe(`b${n}`); await ctx.six(() => false); await ctx.view(); ctx.clock.now = new Date(ctx.clock.now.getTime() + DAY); }
    await ctx.view();
    await ctx.view();
    expect(ctx.now().interventions).toHaveLength(3);
    expect(ctx.deliver).toHaveBeenCalledTimes(2);
    expect(ctx.alertParent).toHaveBeenCalledTimes(1);
    expect((ctx.alertParent.mock.calls as unknown[][])[0]![0]).toMatchObject({ kind: "tutor_door_classroom_not_teaching" });
  });

  it("the report shows the lesson's own scoreboard", async () => {
    const ctx = start(state(0));
    await ctx.play();
    await ctx.six(() => true);
    const text = renderTutorDoorReport(tutorDoorReport(ctx.now(), ctx.events()));
    expect(text).toContain("Does the Classroom work?");
    expect(text).toMatch(/area-of-rectangles \| 1 \| 0\/10 \| same way 3\/3, different way 3\/3/);
  });
});
