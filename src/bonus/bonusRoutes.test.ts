import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { BLIND_CHECK_SKILLS, generateBlindCheck, type BlindCheckSkill } from "./blindCheck";
import { clearFocus, setUrgentFocus } from "./bonusFocus";
import { readBonusState, writeBonusState } from "./bonusStore";

const okLesson = `<!doctype html><html><body><script>parent.postMessage({ type: "bonus_complete", right: 4, total: 5 }, "*");</script></body></html>`;

describe("bonus routes", () => {
  const roots: string[] = [];
  const servers: Array<{ close: () => void }> = [];
  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  function start(overrides: Partial<BonusRouteDeps> = {}) {
    const contextRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-bonus-"));
    roots.push(contextRoot);
    const clock = { now: new Date("2026-12-09T18:00:00.000Z") };
    const deps: BonusRouteDeps = {
      contextRoot,
      env: { SUNNY_BONUS_NODE: "demo-child" },
      now: () => clock.now,
      loadChart: () => ({ identity: { displayName: "Kid" }, childVoice: { said: ["likes chess"] } }),
      deliver: vi.fn(async ({ firstBonus }) => ({
        ...(firstBonus ? { plan: { plannedBonuses: 3, spacingDays: [0, 0, 0] } } : {}),
        bet: { plan: "p", why: "w", expectedScore: 7 },
        lessonHtml: okLesson,
        usage: { inputTokens: 1000, outputTokens: 2000 },
      })),
      pickSkills: vi.fn(async () => ({ taught: "rounding", why: "from her chart", usage: { inputTokens: 100, outputTokens: 50 } })),
      grantPrize: vi.fn(),
      prizeReady: () => true,
      ...overrides,
    };
    const app = express();
    app.use(express.json({ limit: "2mb" }));
    registerBonusRoutes(app, deps);
    const server = app.listen(0);
    servers.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const get = async (route: string) => { const res = await fetch(base + route); return { status: res.status, body: res.headers.get("content-type")?.includes("json") ? await res.json() as any : await res.text() }; };
    const post = async (route: string, body: unknown) => { const res = await fetch(base + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: res.headers.get("content-type")?.includes("json") ? await res.json() as any : await res.text() }; };
    return { deps, get, post, contextRoot, clock };
  }

  async function answerDay0(post: (r: string, b: unknown) => Promise<{ status: number; body: any }>, get: (r: string) => Promise<{ status: number; body: any }>, skills: readonly BlindCheckSkill[] = ["rounding"]) {
    await settle(get); // BONUS-03: the tutor picks her skills before her first check
    for (const skill of skills) {
      const check = generateBlindCheck({ childId: "demo-child", skill, checkpoint: "day0" });
      for (const [i, item] of check.items.entries()) {
        const res = await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill, itemId: item.id, response: i < 3 ? String(item.answer) : "0" });
        expect(res.status).toBe(200);
      }
    }
  }

  async function settle(get: (r: string) => Promise<{ status: number; body: any }>) {
    for (let i = 0; i < 20; i++) {
      const res = await get("/api/bonus/demo-child");
      if (res.body.phase !== "building") return res;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("bonus build never settled");
  }

  it("is off for a child not listed in SUNNY_BONUS_NODE", async () => {
    const { get } = start();
    expect((await get("/api/bonus/other-child")).body).toEqual({ enabled: false });
  });

  it("starts with the day-0 rounding check and never sends answers to the page", async () => {
    const { get } = start();
    const res = await settle(get);
    expect(res.body).toMatchObject({ enabled: true, phase: "check", checkpoint: "day0", skill: "rounding" });
    expect(res.body.items).toHaveLength(10);
    expect(JSON.stringify(res.body.items)).not.toContain("answer");
  });

  it("grades a check, refuses the wrong one, then builds the first bonus", async () => {
    const { get, post, deps } = start();
    const wrong = await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "three-digit-subtraction", itemId: "three-digit-subtraction:day0:1", response: "5" });
    expect(wrong.status).toBe(409);
    await answerDay0(post, get);
    const ready = await settle(get);
    expect(ready.body).toMatchObject({ phase: "ready", meter: { filled: 0, total: 5, unlocked: false }, prize: { id: "game:chess" } });
    expect(ready.body.lessonUrl).toMatch(/^\/api\/bonus\/demo-child\/lesson\//);
    expect(deps.deliver).toHaveBeenCalledTimes(1);
    const lesson = await get(ready.body.lessonUrl);
    expect(lesson.body).toContain("bonus_complete");
  });

  // 2026-12-19 human catch: a child finished her check and saw nothing about how she did. She gets a score sheet.
  it("the last answer returns her score sheet: each question, her answer, right or wrong, never the right answer", async () => {
    const { get, post } = start();
    await settle(get);
    const items = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day0" }).items;
    let last: { body: any } = { body: null };
    for (const [i, item] of items.entries()) last = await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "rounding", itemId: item.id, response: i === 0 ? String(item.answer) : "0" });
    expect(last.body.finished).toBe(true);
    expect(last.body.sheet).toHaveLength(items.length);
    expect(last.body.sheet[0]).toEqual({ prompt: items[0].prompt, response: String(items[0].answer), correct: true });
    expect(last.body.sheet[1]).toEqual({ prompt: items[1].prompt, response: "0", correct: false });
  });

  it("saves each answer as she gives it, so leaving halfway loses nothing", async () => {
    const { get, post, contextRoot } = start();
    await settle(get);
    const items = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day0" }).items;
    const first = await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "rounding", itemId: items[0].id, response: String(items[0].answer) });
    expect(first.body).toMatchObject({ saved: true, finished: false });
    const back = await get("/api/bonus/demo-child");
    expect(back.body).toMatchObject({ phase: "check", skill: "rounding", answered: [items[0].id] });
    const stray = await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "rounding", itemId: "not-an-item", response: "1" });
    expect(stray.status).toBe(400);
    for (const item of items.slice(1)) await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "rounding", itemId: item.id, response: "0" });
    const state = JSON.parse(fs.readFileSync(path.join(contextRoot, "demo-child", "bonus", "state.json"), "utf8"));
    expect(state.partial ?? null).toBeNull();
    expect(state.checks[0]).toMatchObject({ skill: "rounding", checkpoint: "day0", right: 1, total: 10 });
    expect(state.checks[0].answers[0]).toMatchObject({ itemId: items[0].id, correct: true });
    expect(typeof state.checks[0].answers[0].answeredAt).toBe("string");
    expect((await get("/api/bonus/demo-child")).body.phase).not.toBe("check"); // TUTOR-05: no comparison check follows
  });

  // TUTOR-02: the meter always has 5 bars; lessons and practice sets fill it, and the full meter opens the test the next day.
  it("fills one bar per finished bonus whatever the score; the full meter opens the mastery test the next day, not the prize", async () => {
    const ctx = start();
    const { get, post, deps } = ctx;
    await answerDay0(post, get);
    await playLessons(get, post, 3);
    expect((await settle(get)).body).toMatchObject({ phase: "complete", practice: true, meter: { filled: 3, total: 5, unlocked: false }, door: { state: "glowing" } });
    expect(deps.deliver).toHaveBeenCalledTimes(3); // no lesson beyond the tutor's plan
    await fillMeter(ctx);
    const end = await get("/api/bonus/demo-child");
    expect(end.body).toMatchObject({ phase: "check", checkpoint: "mastery-1", skill: "rounding", meter: { filled: 5, total: 5, unlocked: false }, door: { state: "glowing" } });
    expect(end.body.items).toHaveLength(10);
    expect(JSON.stringify(end.body.items)).not.toContain("answer");
    expect(deps.grantPrize).not.toHaveBeenCalled();
  });

  async function playLessons(get: (r: string) => Promise<{ status: number; body: any }>, post: (r: string, b: unknown) => Promise<{ status: number; body: any }>, count: number) {
    for (let i = 1; i <= count; i++) {
      const ready = await settle(get);
      expect(ready.body.phase).toBe("ready");
      const done = await post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 0, total: 5 });
      expect(done.status).toBe(200);
      expect(done.body.unlocked).toBe(false);
    }
  }

  /** The tutor's 3 lessons light 3 bars; practice sets light the rest, and the test opens the day after the meter fills. */
  async function fillMeter(ctx: ReturnType<typeof start>) {
    for (let bars = (await settle(ctx.get)).body.meter.filled; bars < 5; bars++) {
      let set = (await ctx.post("/api/bonus/demo-child/set", {})).body.set;
      for (let i = 0; i < 10; i++) {
        const open = readBonusState("demo-child", ctx.contextRoot).practice!.open!;
        const res = await ctx.post("/api/bonus/demo-child/set/answer", { setId: set.setId, itemId: set.item.id, response: String(open.items[open.answers.length]!.answer) });
        expect(res.status).toBe(200);
        set = res.body.set;
      }
    }
    ctx.clock.now = new Date(ctx.clock.now.getTime() + 24 * 60 * 60 * 1000);
  }

  /** Answers the due mastery test: the first `near` drills and the first `far` word problems right. */
  async function takeMastery(get: (r: string) => Promise<{ status: number; body: any }>, post: (r: string, b: unknown) => Promise<{ status: number; body: any }>, contextRoot: string, near: number, far: number) {
    const due = await settle(get);
    expect(due.body).toMatchObject({ phase: "check" });
    expect(String(due.body.checkpoint)).toMatch(/^mastery-\d$/);
    const { checkItems } = await import("./tutorDoor");
    const items = checkItems(readBonusState("demo-child", contextRoot), due.body.skill, due.body.checkpoint);
    let n = near, f = far, last: any = null;
    for (const item of items) {
      const right = item.transfer === "near" ? n-- > 0 : f-- > 0;
      last = await post("/api/bonus/demo-child/answer", { checkpoint: due.body.checkpoint, skill: due.body.skill, itemId: item.id, response: right ? String(item.answer) : "1" });
      expect(last.status).toBe(200);
    }
    return last.body;
  }

  describe("the tutor door (TUTOR-01)", () => {
    it("a pass grants the prize once and plays the unlock; she is never sent a score; then the next skill opens, for the next prize", async () => {
      const pickSkills = vi.fn()
        .mockResolvedValueOnce({ taught: "rounding", why: "w", usage: { inputTokens: 1, outputTokens: 1 } })
        .mockResolvedValue({ taught: "elapsed-time", why: "next", usage: { inputTokens: 1, outputTokens: 1 } });
      const ctx = start({ pickSkills });
      const { get, post, deps, contextRoot } = ctx;
      await answerDay0(post, get);
      await playLessons(get, post, 3);
      await fillMeter(ctx);
      const result = await takeMastery(get, post, contextRoot, 6, 3);
      expect(result).toMatchObject({ saved: true, finished: true, outcome: "passed", unlocked: true });
      expect(result).not.toHaveProperty("right"); // her score sheet marks each answer (12/19); still no total
      expect(Array.isArray((result as any).sheet)).toBe(true);
      expect(deps.grantPrize).toHaveBeenCalledTimes(1);
      expect(deps.grantPrize).toHaveBeenCalledWith("demo-child", "game:chess");
      const after = await settle(get);
      // 2026-12-23: there is a next prize, so her door does not close after the first win.
      expect(after.body).toMatchObject({ prize: { id: "game:sea-battle" }, meter: { filled: 0, total: 5, unlocked: false }, door: { state: "glowing" } });
      expect(pickSkills).toHaveBeenCalledTimes(2);
      expect(deps.grantPrize).toHaveBeenCalledTimes(1);
    });

    it("a high drill score with too few word problems is not yet: bars reset, the tutor plans again with the miss", async () => {
      const ctx = start();
      const { get, post, deps, contextRoot } = ctx;
      await answerDay0(post, get);
      await playLessons(get, post, 3);
      await fillMeter(ctx);
      const result = await takeMastery(get, post, contextRoot, 6, 2); // 8 of 10, but only 2 of 4 word problems
      expect(result).toMatchObject({ saved: true, finished: true, outcome: "not-yet" });
      expect(result).not.toHaveProperty("right"); // her score sheet marks each answer (12/19); still no total
      expect(Array.isArray((result as any).sheet)).toBe(true);
      expect(JSON.stringify(result)).not.toMatch(/right|total|score/);
      expect(deps.grantPrize).not.toHaveBeenCalled();
      const again = await settle(get);
      expect(again.body).toMatchObject({ phase: "ready", meter: { filled: 0, total: 5, unlocked: false } });
      const asks = (deps.deliver as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[0]);
      const replan = asks[asks.length - 1]!;
      expect(replan.firstBonus).toBe(true); // a new plan for the whole loop
      expect(replan.folder.yourMasteryTests).toEqual([expect.objectContaining({ loop: 1, right: 8, farRight: 2, farTotal: 4, passed: false })]);
      // TUTOR-02: each question she missed reaches the tutor with her answer; the ones she got right do not.
      expect(replan.folder.yourMasteryTests[0].missed).toHaveLength(2);
      expect(replan.folder.yourMasteryTests[0].missed[0]).toMatchObject({ herAnswer: "1", kind: "word problem" });
    });

    it("the tutor has no shortcut to the test (TUTOR-02): only a full meter opens it, whatever a delivery says", async () => {
      const deliver = vi.fn(async ({ firstBonus }: { firstBonus: boolean }) => ({
        ...(firstBonus ? { plan: { plannedBonuses: 3, spacingDays: [0, 0, 0] } } : {}),
        bet: { plan: "p", why: "w", expectedScore: 9 }, readyForTest: true, lessonHtml: okLesson, usage: { inputTokens: 1, outputTokens: 1 },
      }));
      const { get, post, clock } = start({ deliver });
      await answerDay0(post, get);
      await playLessons(get, post, 1);
      clock.now = new Date(clock.now.getTime() + 24 * 60 * 60 * 1000);
      const next = (await settle(get)).body;
      expect(next).toMatchObject({ phase: "ready", meter: { filled: 1, total: 5 } });
      expect(next.kind).toBeUndefined();
    });

    it("after 3 loops on one skill the tutor picks a different skill, and the parent gets one alert", async () => {
      const alertParent = vi.fn(async (_input: { childId: string; kind: string; text: string }, _once: string) => {});
      const pickSkills = vi.fn()
        .mockResolvedValueOnce({ taught: "rounding", why: "w", usage: { inputTokens: 1, outputTokens: 1 } })
        .mockResolvedValue({ taught: "elapsed-time", why: "a new need", usage: { inputTokens: 1, outputTokens: 1 } });
      const ctx = start({ alertParent, pickSkills });
      const { get, post, contextRoot } = ctx;
      await answerDay0(post, get);
      for (let loop = 1; loop <= 3; loop++) {
        await playLessons(get, post, 3);
        await fillMeter(ctx);
        await takeMastery(get, post, contextRoot, 2, 0);
      }
      const next = await settle(get);
      expect(pickSkills).toHaveBeenCalledTimes(2);
      expect(pickSkills.mock.calls[1]![0].menu).not.toContain("rounding");
      expect(next.body).toMatchObject({ phase: "check", checkpoint: "day0@r2", skill: "elapsed-time" });
      expect(alertParent).toHaveBeenCalledTimes(1);
      expect(alertParent.mock.calls[0]![0]).toMatchObject({ childId: "demo-child", kind: "tutor_door_loops" });
    });

    it("records each time she opens the door, and whether her homework doors were all locked", async () => {
      const { post, contextRoot } = start();
      expect((await post("/api/bonus/demo-child/door-opened", { homeworkLocked: true })).status).toBe(200);
      const events = fs.readFileSync(path.join(contextRoot, "demo-child", "bonus", "events.ndjson"), "utf8");
      expect(events).toContain("\"type\":\"tutor_door_opened\"");
      expect(events).toContain("\"homeworkLocked\":true");
    });
  });

  it("gives the tutor one repair round, then shows not ready instead of breaking", async () => {
    const deliver = vi.fn(async () => ({ plan: { plannedBonuses: 3, spacingDays: [0, 1, 2] }, bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: "<html>no report</html>", usage: { inputTokens: 1, outputTokens: 1 } }));
    const { get, post } = start({ deliver });
    await answerDay0(post, get);
    const res = await settle(get);
    expect(res.body).toMatchObject({ phase: "not-ready" });
    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it("speaks a lesson line in her companion's ElevenLabs voice and caches it", async () => {
    const speak = vi.fn(async () => Buffer.from("ID3-fake-mp3"));
    const { contextRoot } = start({ speak });
    const app = express(); app.use(express.json());
    registerBonusRoutes(app, { contextRoot, env: { SUNNY_BONUS_NODE: "demo-child" }, now: () => new Date(), loadChart: () => ({}), deliver: vi.fn(), grantPrize: vi.fn(), speak });
    const server = app.listen(0); servers.push(server);
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/demo-child/say`;
    const say = () => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Bo hops to the closest house." }) });
    const first = await say();
    expect(first.headers.get("content-type")).toContain("audio/mpeg");
    expect(Buffer.from(await first.arrayBuffer()).toString()).toBe("ID3-fake-mp3");
    await say();
    expect(speak).toHaveBeenCalledTimes(1);
    const empty = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "" }) });
    expect(empty.status).toBe(400);
  });

  it("records each check and bonus in the event log the verdict reads", async () => {
    const { get, post, contextRoot } = start();
    await answerDay0(post, get);
    const ready = await settle(get);
    await post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 2, total: 5 });
    const events = fs.readFileSync(path.join(contextRoot, "demo-child", "bonus", "events.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l).type);
    expect(events).toEqual(["skills_picked", "check_taken", "bonus_built", "bonus_finished"]);
  });

  it("retries a failed tutor call once (BONUS-02), then shows not ready", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      let calls = 0;
      const flaky = vi.fn(async () => {
        calls++;
        if (calls === 1) throw new Error("planner_stream_stalled silent_ms=120000");
        return { plan: { plannedBonuses: 3, spacingDays: [0, 0, 0] }, bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: okLesson, usage: { inputTokens: 1, outputTokens: 1 } };
      });
      const first = start({ deliver: flaky });
      await answerDay0(first.post, first.get);
      expect((await settle(first.get)).body.phase).toBe("ready");
      expect(flaky).toHaveBeenCalledTimes(2);

      const dead = vi.fn(async () => { throw new Error("Request was aborted."); });
      const second = start({ deliver: dead });
      await answerDay0(second.post, second.get);
      expect((await settle(second.get)).body.phase).toBe("not-ready");
      expect(dead).toHaveBeenCalledTimes(2);
    } finally { err.mockRestore(); }
  });

  describe("urgent focus (BONUS-02)", () => {
    const cycle = {
      homeworkId: "hw-math-demo", domain: "math",
      assignment: { title: "Chapter practice", targets: ["round to tens"] },
      observations: [{ observationId: "o1", sourceId: "node-a", itemId: "i1", prompt: "Round 47 to the nearest ten", childResponse: "40", result: { correct: false }, provenance: "independent_probe", observedAt: "2026-12-11T10:00:00.000Z" }],
      decisionHistory: [{ decisionId: "d1", reason: "rounds 5-9 down", createdAt: "2026-12-11T00:00:00.000Z" }],
      nodes: [{ nodeId: "node-a", title: "Halfway Hop", focus: "rounds up from 5", state: "completed" }],
    };

    async function focused(overrides: Partial<BonusRouteDeps> = {}) {
      const loadCycle = vi.fn(() => cycle as never);
      const ctx = start({ loadCycle, ...overrides });
      const state = setUrgentFocus(readBonusState("demo-child", ctx.contextRoot), { homeworkId: "hw-math-demo", why: "test soon", setBy: "owner" }, new Date("2026-12-09T17:00:00.000Z"));
      writeBonusState(state, ctx.contextRoot);
      return { ...ctx, loadCycle };
    }

    it("skips the blind checks and asks the tutor with her homework record", async () => {
      const log = vi.spyOn(console, "log");
      try {
        const { get, deps, loadCycle } = await focused();
        const ready = await settle(get);
        expect(ready.body).toMatchObject({ phase: "ready", bonusId: "u1-1", meter: { filled: 0, total: 3 } });
        expect(loadCycle).toHaveBeenCalledWith("demo-child", "hw-math-demo");
        const ask = (deps.deliver as ReturnType<typeof vi.fn>).mock.calls[0]![0];
        expect(ask.urgent.wrongAnswers[0]).toMatchObject({ prompt: "Round 47 to the nearest ten", herAnswer: "40" });
        expect(ask.urgent.why).toBe("test soon");
        const lines = log.mock.calls.map((c) => String(c[0]));
        expect(lines.some((l) => l.includes("[bonus] [tutor] [building] child=demo-child focus=urgent homework=hw-math-demo"))).toBe(true);
        expect(lines.some((l) => l.includes("[bonus] [tutor] [ready] child=demo-child bonus=u1-1 focus=urgent"))).toBe(true);
      } finally { log.mockRestore(); }
    });

    it("refuses a check answer while urgent: no extra checks for her", async () => {
      const { post } = await focused();
      const item = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day0" }).items[0]!;
      expect((await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "rounding", itemId: item.id, response: "1" })).status).toBe(409);
    });

    // TUTOR-02 (owner, 2026-12-19): the prize is won only by passing its test. CHESS-01's grant on the first finished
    // urgent lesson is gone; the lessons still fill their bars.
    it("fills one bar per finished urgent lesson, grants no prize, and leaves the experiment untouched", async () => {
      const { get, post, deps, contextRoot } = await focused();
      const before = readBonusState("demo-child", contextRoot);
      for (let i = 1; i <= 3; i++) {
        const ready = await settle(get);
        expect(ready.body.phase).toBe("ready");
        await post("/api/bonus/demo-child/start", { bonusId: ready.body.bonusId });
        const done = await post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 1, total: 4 });
        expect(done.body.meter.filled).toBe(i);
        expect(done.body.unlocked).toBe(false);
        expect((await get("/api/bonus/demo-child")).body.prizeCeremony).toBeFalsy();
      }
      expect((await get("/api/bonus/demo-child")).body).toMatchObject({ phase: "complete", meter: { filled: 3, total: 3, unlocked: false } });
      expect(deps.grantPrize).not.toHaveBeenCalled();
      const after = readBonusState("demo-child", contextRoot);
      expect({ cycle: after.cycle, plan: after.plan, checks: after.checks, bonuses: after.bonuses }).toEqual({ cycle: before.cycle, plan: before.plan, checks: before.checks, bonuses: before.bonuses });
      expect(after.focus?.lessons.map((l) => l.bonusId)).toEqual(["u1-1", "u1-2", "u1-3"]);
    });

    it("records practice answers as practice from the bonus tutor, never as checks", async () => {
      const { get, post, contextRoot } = await focused();
      const ready = await settle(get);
      const res = await post("/api/bonus/demo-child/practice", { bonusId: ready.body.bonusId, correct: false, prompt: "Round 47", response: "40", itemId: "i1" });
      expect(res.status).toBe(200);
      const events = fs.readFileSync(path.join(contextRoot, "demo-child", "bonus", "events.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
      expect(events.find((e) => e.type === "practice_answer")).toMatchObject({ provenance: "practice", source: "bonus-tutor", bonusId: "u1-1", homeworkId: "hw-math-demo", correct: false, response: "40", itemId: "i1" });
      expect(readBonusState("demo-child", contextRoot).checks).toEqual([]);
    });

    it("after the lesson, a code-made transfer check on never-seen numbers, saved one answer at a time, first try only, tagged by its maker", async () => {
      const log = vi.spyOn(console, "log");
      try {
        const divisionCycle = { ...cycle, observations: [
          { observationId: "o1", sourceId: "node-a", itemId: "i1", prompt: "4 ÷ 4 = ?", childResponse: "1", result: { correct: true }, provenance: "practice", observedAt: "2026-12-11T10:00:00.000Z" },
          { observationId: "o2", sourceId: "node-a", itemId: "i2", prompt: "3 ÷ 3 = ?", childResponse: "5", result: { correct: false }, provenance: "independent_probe", observedAt: "2026-12-11T10:01:00.000Z" },
        ] };
        const ctx = start({ loadCycle: vi.fn(() => divisionCycle as never) });
        writeBonusState(setUrgentFocus(readBonusState("demo-child", ctx.contextRoot), { homeworkId: "hw-math-demo", why: "test soon", setBy: "owner", transferSkill: "division-rules" }, new Date("2026-12-09T17:00:00.000Z")), ctx.contextRoot);
        const ready = await settle(ctx.get);
        const done = await ctx.post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 3, total: 3 });
        expect(done.body.meter.filled).toBe(1); // prize credit unchanged: the lesson fills the bar
        const check = await ctx.get("/api/bonus/demo-child");
        expect(check.body).toMatchObject({ phase: "check", checkpoint: "t1-1", skill: "division-rules", answered: [] });
        expect(check.body.items).toHaveLength(6);
        expect(JSON.stringify(check.body.items)).not.toContain("answer");
        for (const item of check.body.items as Array<{ prompt: string }>) expect(item.prompt).not.toMatch(/(^|\D)[34] ÷/);

        const items = check.body.items as Array<{ id: string }>;
        const first = await ctx.post("/api/bonus/demo-child/answer", { checkpoint: "t1-1", skill: "division-rules", itemId: items[0]!.id, response: "1" });
        expect(first.body).toMatchObject({ saved: true, finished: false });
        const again = await ctx.post("/api/bonus/demo-child/answer", { checkpoint: "t1-1", skill: "division-rules", itemId: items[0]!.id, response: "5" });
        expect(again.status).toBe(409); // first try only
        expect((await ctx.get("/api/bonus/demo-child")).body.answered).toEqual([items[0]!.id]);
        for (const item of items.slice(1)) await ctx.post("/api/bonus/demo-child/answer", { checkpoint: "t1-1", skill: "division-rules", itemId: item.id, response: "0" });

        const state = readBonusState("demo-child", ctx.contextRoot);
        const record = state.focus!.transferChecks![0]!;
        expect(record).toMatchObject({ checkId: "t1-1", afterBonusId: "u1-1", homeworkId: "hw-math-demo", maker: "bonus-tutor", total: 6 });
        expect(record.answers[0]).toMatchObject({ response: "1", correct: true, assistance: "unassisted", attempt: "first", maker: "bonus-tutor", homeworkId: "hw-math-demo", provenance: "independent_transfer_check" });
        expect(state.checks).toEqual([]); // never mixed into the experiment's blind checks
        const lines = log.mock.calls.map((c) => String(c[0]));
        expect(lines.some((l) => new RegExp(`\\[bonus\\] \\[transfer-check\\] \\[graded\\] child=demo-child maker=bonus-tutor right=${record.right}/6`).test(l))).toBe(true);
        const events = fs.readFileSync(path.join(ctx.contextRoot, "demo-child", "bonus", "events.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
        expect(events.find((e) => e.type === "transfer_check_graded")).toMatchObject({ maker: "bonus-tutor", homeworkId: "hw-math-demo", checkId: "t1-1", right: record.right, total: 6 });
        expect((await settle(ctx.get)).body.phase).toBe("ready"); // then the next urgent lesson
      } finally { log.mockRestore(); }
    });

    it("an urgent transfer check is read aloud too when her chart asks for it (TUTOR-05 review)", async () => {
      const divisionCycle = { ...cycle, observations: [
        { observationId: "o1", sourceId: "node-a", itemId: "i1", prompt: "4 ÷ 4 = ?", childResponse: "1", result: { correct: true }, provenance: "practice", observedAt: "2026-12-11T10:00:00.000Z" },
        { observationId: "o2", sourceId: "node-a", itemId: "i2", prompt: "3 ÷ 3 = ?", childResponse: "5", result: { correct: false }, provenance: "independent_probe", observedAt: "2026-12-11T10:01:00.000Z" },
      ] };
      const ctx = start({ loadCycle: vi.fn(() => divisionCycle as never), loadChart: () => ({ learningProfile: { readingProfile: { dyslexiaMode: true } } }), speak: vi.fn(async () => Buffer.from("mp3")) });
      writeBonusState(setUrgentFocus(readBonusState("demo-child", ctx.contextRoot), { homeworkId: "hw-math-demo", why: "test soon", setBy: "owner", transferSkill: "division-rules" }, new Date("2026-12-09T17:00:00.000Z")), ctx.contextRoot);
      const ready = await settle(ctx.get);
      await ctx.post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 3, total: 3 });
      const check = await ctx.get("/api/bonus/demo-child");
      expect(check.body).toMatchObject({ phase: "check", transferCheck: true, readAloud: true });
      const items = check.body.items as Array<{ id: string; prompt: string }>;
      await ctx.post("/api/bonus/demo-child/say", { text: items[0]!.prompt });
      await ctx.post("/api/bonus/demo-child/answer", { checkpoint: "t1-1", skill: "division-rules", itemId: items[0]!.id, response: "1", readAloud: true });
      await ctx.post("/api/bonus/demo-child/answer", { checkpoint: "t1-1", skill: "division-rules", itemId: items[1]!.id, response: "1", readAloud: true });
      const answers = readBonusState("demo-child", ctx.contextRoot).focus!.transferChecks![0]!.answers;
      expect(answers.map((a) => (a as { readAloud?: boolean }).readAloud)).toEqual([true, false]);
    });

    it("never asks a transfer item with a number from the lesson she just had", async () => {
      const inLesson = Array.from({ length: 98 }, (_, i) => i + 2).filter((n) => n !== 57); // 2..99 except 57
      const lessonHtml = `<html><body><script>const items=${JSON.stringify(inLesson)};parent.postMessage({ type: "bonus_complete", right: 1, total: 1 }, "*");</script></body></html>`;
      const deliver = vi.fn(async () => ({ plan: { plannedBonuses: 3, spacingDays: [0, 0, 0] }, bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml, usage: { inputTokens: 1, outputTokens: 1 } }));
      const ctx = start({ deliver, loadCycle: vi.fn(() => cycle as never) });
      writeBonusState(setUrgentFocus(readBonusState("demo-child", ctx.contextRoot), { homeworkId: "hw-math-demo", why: "w", setBy: "owner", transferSkill: "division-rules" }, new Date("2026-12-09T17:00:00.000Z")), ctx.contextRoot);
      const ready = await settle(ctx.get);
      await ctx.post("/api/bonus/demo-child/practice", { bonusId: ready.body.bonusId, correct: true, prompt: "practice", response: "57000" });
      await ctx.post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 1, total: 1 });
      const check = await ctx.get("/api/bonus/demo-child");
      expect(check.body.items[0].prompt).toBe("57 ÷ 57 = ?");
    });

    it("ignores an empty answer on the transfer check", async () => {
      const ctx = start({ loadCycle: vi.fn(() => cycle as never) });
      writeBonusState(setUrgentFocus(readBonusState("demo-child", ctx.contextRoot), { homeworkId: "hw-math-demo", why: "w", setBy: "owner", transferSkill: "division-rules" }, new Date("2026-12-09T17:00:00.000Z")), ctx.contextRoot);
      const ready = await settle(ctx.get);
      await ctx.post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 1, total: 1 });
      const check = await ctx.get("/api/bonus/demo-child");
      const empty = await ctx.post("/api/bonus/demo-child/answer", { checkpoint: check.body.checkpoint, skill: check.body.skill, itemId: check.body.items[0].id, response: "  " });
      expect(empty.status).toBe(400);
      expect((await ctx.get("/api/bonus/demo-child")).body.answered).toEqual([]);
    });

    describe("an urgent lesson and the prize", () => {
      const oneLesson = vi.fn(async () => ({ plan: { plannedBonuses: 1, spacingDays: [0] }, bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: okLesson, usage: { inputTokens: 1, outputTokens: 1 } }));

      it("a full urgent meter grants nothing, also once the prize's game is installed (a passed test is what grants it; see afterTheTest.test.ts)", async () => {
        let installed = false;
        const ctx = start({ deliver: oneLesson, prizeReady: () => installed });
        writeBonusState(setUrgentFocus(readBonusState("demo-child", ctx.contextRoot), { homeworkId: "hw-math-demo", why: "w", setBy: "owner" }, new Date("2026-12-09T17:00:00.000Z")), ctx.contextRoot);
        const ready = await settle(ctx.get);
        const done = await ctx.post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 1, total: 1 });
        expect(done.body).toMatchObject({ meter: { filled: 1, total: 1, unlocked: false }, unlocked: false });
        installed = true;
        expect((await ctx.get("/api/bonus/demo-child")).body.prizeCeremony).toBeFalsy();
        expect(ctx.deps.grantPrize).not.toHaveBeenCalled();
      });

      it("never grants for a focus with no finished lesson", async () => {
        const ctx = await focused();
        await settle(ctx.get);
        await ctx.get("/api/bonus/demo-child");
        expect(ctx.deps.grantPrize).not.toHaveBeenCalled();
      });

      it("never plays the unlock twice for the same prize across the two meters", async () => {
        const ctx = start({ deliver: oneLesson });
        const state = setUrgentFocus(readBonusState("demo-child", ctx.contextRoot), { homeworkId: "hw-math-demo", why: "w", setBy: "owner" }, new Date("2026-12-09T17:00:00.000Z"));
        writeBonusState({ ...state, prizes: { "game:chess": { grantedAt: "2026-12-01T00:00:00.000Z", ceremonyAt: "2026-12-01T00:00:00.000Z" } } }, ctx.contextRoot);
        const ready = await settle(ctx.get);
        const done = await ctx.post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 1, total: 1 });
        expect(done.body.unlocked).toBe(false);
        expect(ctx.deps.grantPrize).not.toHaveBeenCalled();
        expect((await ctx.get("/api/bonus/demo-child")).body.prizeCeremony).toBeFalsy();
      });
    });

    it("resumes the rounding flow exactly when the focus is cleared", async () => {
      const { get, contextRoot } = await focused();
      await settle(get);
      writeBonusState(clearFocus(readBonusState("demo-child", contextRoot), "owner", new Date()), contextRoot);
      expect((await settle(get)).body).toMatchObject({ phase: "check", checkpoint: "day0", skill: "rounding", meter: { filled: 0, total: 5 } });
    });
  });
  // TUTOR-05 lab invariant: the checks were text only, so a child whose chart asks for read-aloud was measured on reading
  // as much as on the skill. Logs showed nothing (she answered); the lab never asked how the question reached her.
  describe("read-aloud on her checks (TUTOR-05)", () => {
    const readingChart = (dyslexiaMode: boolean) => () => ({ identity: { displayName: "Kid" }, learningProfile: { readingProfile: { dyslexiaMode } } });

    it("the check view says read it aloud only when her chart asks for it", async () => {
      expect((await settle(start({ loadChart: readingChart(true) }).get)).body).toMatchObject({ phase: "check", readAloud: true });
      expect((await settle(start({ loadChart: readingChart(false) }).get)).body.readAloud).toBeUndefined();
      expect((await settle(start().get)).body.readAloud).toBeUndefined();
    });

    it("each answer records whether its question was read to her, and the check event counts them", async () => {
      const { get, post, contextRoot } = start({ loadChart: readingChart(true), speak: vi.fn(async () => Buffer.from("mp3")) });
      await settle(get);
      const items = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day0" }).items;
      for (const [i, item] of items.entries()) {
        if (i < 7) expect((await post("/api/bonus/demo-child/say", { text: item.prompt })).status).toBe(200);
        // TUTOR-05 review: the page claims every question was read; only the 7 the narrator voiced count.
        await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "rounding", itemId: item.id, response: "0", readAloud: true });
      }
      const check = readBonusState("demo-child", contextRoot).checks[0]!;
      expect(check.answers.filter((a) => a.readAloud === true)).toHaveLength(7);
      const taken = fs.readFileSync(path.join(contextRoot, "demo-child", "bonus", "events.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((e) => e.type === "check_taken");
      expect(taken.readAloud).toBe(7);
    });

    it("saves each question with her half-done answer, so a later change of questions never regrades it", async () => {
      const { get, post, contextRoot } = start();
      await settle(get);
      const item = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day0" }).items[0]!;
      await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "rounding", itemId: item.id, response: "0" });
      expect(readBonusState("demo-child", contextRoot).partial!.answers[0]).toMatchObject({ itemId: item.id, prompt: item.prompt });
    });

    it("a page that claims read-aloud for a child whose chart does not ask for it records nothing", async () => {
      const { get, post, contextRoot } = start();
      await settle(get);
      const items = generateBlindCheck({ childId: "demo-child", skill: "rounding", checkpoint: "day0" }).items;
      for (const item of items) await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "rounding", itemId: item.id, response: "0", readAloud: true });
      const check = readBonusState("demo-child", contextRoot).checks[0]!;
      expect(check.answers.some((a) => "readAloud" in a)).toBe(false);
    });
  });

  describe("the tutor picks her skills (BONUS-03)", () => {
    const pick = (taught: string) => vi.fn(async () => ({ taught, why: "her chart shows it", usage: { inputTokens: 100, outputTokens: 50 } }));

    it("a new child: the tutor picks from her chart, its record of her and the menu, then her day-0 check is on that skill", async () => {
      const pickSkills = pick("division-facts");
      const { get, post, deps, contextRoot } = start({ pickSkills });
      const first = await settle(get);
      expect(first.body).toMatchObject({ phase: "check", checkpoint: "day0", skill: "division-facts" });
      expect(pickSkills).toHaveBeenCalledTimes(1);
      const asked = (pickSkills.mock.calls[0] as unknown as [{ childId: string; chart: unknown; menu: readonly string[]; record: unknown }])[0];
      expect(asked.record).toEqual({ checks: [], passed: [] });
      expect(asked.childId).toBe("demo-child");
      expect(asked.chart).toMatchObject({ childVoice: { said: ["likes chess"] } });
      expect([...asked.menu].sort()).toEqual([...BLIND_CHECK_SKILLS].sort());
      expect(deps.deliver).not.toHaveBeenCalled();
      const state = readBonusState("demo-child", contextRoot);
      expect(state.skills).toMatchObject({ taught: "division-facts", why: "her chart shows it" });
      await answerDay0(post, get, ["division-facts"]);
      const ready = await settle(get);
      expect(ready.body.phase).toBe("ready");
      const cycle = readBonusState("demo-child", contextRoot).cycle!;
      expect(cycle).toMatchObject({ taughtSkill: "division-facts" });
      expect(cycle.controlSkill).toBeUndefined();
      expect((deps.deliver as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toMatchObject({ skill: "division-facts" });
      const events = fs.readFileSync(path.join(contextRoot, "demo-child", "bonus", "events.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
      expect(events[0]).toMatchObject({ type: "skills_picked", taught: "division-facts", why: "her chart shows it" });
      expect(events[0].control).toBeUndefined();
      expect(typeof events[0].costUsd).toBe("number");
    });

    it("an off-menu pick is retried once, then shows not ready: no check, and never a silent fallback to rounding", async () => {
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        for (const bad of [pick("long-division"), pick("")]) {
          const { get, contextRoot } = start({ pickSkills: bad });
          expect((await settle(get)).body.phase).toBe("not-ready");
          expect(bad).toHaveBeenCalledTimes(2);
          expect(readBonusState("demo-child", contextRoot).skills ?? null).toBeNull();
          expect(readBonusState("demo-child", contextRoot).checks).toEqual([]);
        }
      } finally { err.mockRestore(); warn.mockRestore(); }
    });

    it("an experiment that already started is never re-picked", async () => {
      const pickSkills = pick("division-facts");
      const { get, post, contextRoot } = start({ pickSkills });
      const legacy = { ...readBonusState("demo-child", contextRoot), checks: [{ skill: "rounding" as const, checkpoint: "day0" as const, right: 3, total: 10, takenAt: "2026-12-09T17:00:00.000Z", answers: [] }] };
      writeBonusState(legacy, contextRoot);
      await settle(get);
      expect(readBonusState("demo-child", contextRoot).cycle).toMatchObject({ taughtSkill: "rounding" });
      expect(pickSkills).not.toHaveBeenCalled();
      void post;
    });
  });
});
