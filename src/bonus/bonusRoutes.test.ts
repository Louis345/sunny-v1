import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { generateBlindCheck } from "./blindCheck";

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
    const deps: BonusRouteDeps = {
      contextRoot,
      env: { SUNNY_BONUS_NODE: "demo-child" },
      now: () => new Date("2026-12-09T18:00:00.000Z"),
      loadChart: () => ({ identity: { displayName: "Kid" }, childVoice: { said: ["likes chess"] } }),
      deliver: vi.fn(async ({ firstBonus }) => ({
        ...(firstBonus ? { plan: { plannedBonuses: 3, spacingDays: [0, 0, 0] } } : {}),
        bet: { plan: "p", why: "w", expectedScore: 7 },
        lessonHtml: okLesson,
        usage: { inputTokens: 1000, outputTokens: 2000 },
      })),
      grantPrize: vi.fn(),
      ...overrides,
    };
    const app = express();
    app.use(express.json({ limit: "2mb" }));
    registerBonusRoutes(app, deps);
    const server = app.listen(0);
    servers.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const get = async (route: string) => { const res = await fetch(base + route); return { status: res.status, body: res.headers.get("content-type")?.includes("json") ? await res.json() as any : await res.text() }; };
    const post = async (route: string, body: unknown) => { const res = await fetch(base + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as any }; };
    return { deps, get, post, contextRoot };
  }

  async function answerDay0(post: (r: string, b: unknown) => Promise<{ status: number; body: any }>) {
    for (const skill of ["rounding", "three-digit-subtraction"] as const) {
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
    const res = await get("/api/bonus/demo-child");
    expect(res.body).toMatchObject({ enabled: true, phase: "check", checkpoint: "day0", skill: "rounding" });
    expect(res.body.items).toHaveLength(10);
    expect(JSON.stringify(res.body.items)).not.toContain("answer");
  });

  it("grades a check, refuses the wrong one, then builds the first bonus", async () => {
    const { get, post, deps } = start();
    const wrong = await post("/api/bonus/demo-child/answer", { checkpoint: "day0", skill: "three-digit-subtraction", itemId: "three-digit-subtraction:day0:1", response: "5" });
    expect(wrong.status).toBe(409);
    await answerDay0(post);
    const ready = await settle(get);
    expect(ready.body).toMatchObject({ phase: "ready", meter: { filled: 0, total: 3, unlocked: false }, prize: { id: "game:chess" } });
    expect(ready.body.lessonUrl).toMatch(/^\/api\/bonus\/demo-child\/lesson\//);
    expect(deps.deliver).toHaveBeenCalledTimes(1);
    const lesson = await get(ready.body.lessonUrl);
    expect(lesson.body).toContain("bonus_complete");
  });

  it("saves each answer as she gives it, so leaving halfway loses nothing", async () => {
    const { get, post, contextRoot } = start();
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
    expect((await get("/api/bonus/demo-child")).body).toMatchObject({ phase: "check", skill: "three-digit-subtraction", answered: [] });
  });

  it("fills one bar per finished bonus whatever the score and grants chess once on the last bar", async () => {
    const { get, post, deps } = start();
    await answerDay0(post);
    for (let i = 1; i <= 3; i++) {
      const ready = await settle(get);
      expect(ready.body.phase).toBe("ready");
      const done = await post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 0, total: 5 });
      expect(done.status).toBe(200);
      expect(done.body.meter.filled).toBe(i);
    }
    const end = await get("/api/bonus/demo-child");
    expect(end.body).toMatchObject({ phase: "complete", meter: { filled: 3, total: 3, unlocked: true } });
    expect(deps.grantPrize).toHaveBeenCalledTimes(1);
    expect(deps.grantPrize).toHaveBeenCalledWith("demo-child", "game:chess");
  });

  it("gives the tutor one repair round, then shows not ready instead of breaking", async () => {
    const deliver = vi.fn(async () => ({ plan: { plannedBonuses: 3, spacingDays: [0, 1, 2] }, bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: "<html>no report</html>", usage: { inputTokens: 1, outputTokens: 1 } }));
    const { get, post } = start({ deliver });
    await answerDay0(post);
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
    await answerDay0(post);
    const ready = await settle(get);
    await post("/api/bonus/demo-child/finish", { bonusId: ready.body.bonusId, right: 2, total: 5 });
    const events = fs.readFileSync(path.join(contextRoot, "demo-child", "bonus", "events.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l).type);
    expect(events).toEqual(["check_taken", "check_taken", "bonus_built", "bonus_finished"]);
  });
});
