import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerBonusRoutes } from "./bonusRoutes";
import { nextPrize, PRIZES, prizeLocked, type BonusState } from "./bonusPhase";
import { prizeGameInstalled } from "./bonusPrize";
import { readBonusState, writeBonusState } from "./bonusStore";
import { checkItems } from "./tutorDoor";

/** Owner, 2026-12-23: prizes are won one after another, each by passing a new skill. Invented children, a fake clock, no paid call. */
process.env.TZ = "America/New_York";
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-01-08T15:00:00.000Z");
const at = (days: number) => new Date(NOW + days * DAY).toISOString();
const won = { grantedAt: at(-3), ceremonyAt: at(-3) };
const passedLoop = (n: number) => ({ runId: `r${n}`, skill: "elapsed-time" as const, loop: 1, why: "", startedAt: at(-5), endedAt: at(-3), outcome: "passed" as const, test: { checkpoint: "mastery-1" as const, right: 10, total: 10, nearRight: 6, nearTotal: 6, farRight: 4, farTotal: 4 }, bets: [], items: [] });
/** Five lit bars yesterday on a skill, so today is her challenge. */
const ready = (over: Partial<BonusState>): BonusState => ({
  childId: "child-a", run: 1, skills: { taught: "rounding", why: "w", pickedAt: at(-2) }, cycle: null, plan: null, bonuses: [],
  checks: [{ skill: "rounding", checkpoint: "day0", right: 5, total: 10, takenAt: at(-2), answers: [] }],
  practice: { started: 5, open: null, carry: [], prompts: {}, reused: 0, sets: [1, 2, 3, 4, 5].map((n) => ({ setId: `s${n}`, skill: "rounding" as const, finishedAt: at(-1), right: 10, total: 10, lit: true, last: { itemId: "x", correct: true } })) },
  ...over,
});

describe("the prizes, one after another", () => {
  const roots: string[] = [], servers: Array<{ close: () => void }> = [];
  afterEach(() => { for (const s of servers.splice(0)) s.close(); for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
  function start(state: BonusState, prizeReady: (id: string) => boolean = () => true) {
    const contextRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-ladder-"));
    roots.push(contextRoot);
    writeBonusState(state, contextRoot);
    const grantPrize = vi.fn();
    const app = express();
    app.use(express.json());
    registerBonusRoutes(app, { contextRoot, env: { SUNNY_BONUS_NODE: "child-a" }, now: () => new Date(NOW), loadChart: () => ({}), deliver: vi.fn(async () => { throw new Error("no paid call in this test"); }), grantPrize, prizeReady, alertParent: vi.fn(async () => {}) });
    const server = app.listen(0);
    servers.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/child-a`;
    const view = async () => await (await fetch(base)).json() as any;
    const pass = async () => {
      const v = await view();
      expect(v).toMatchObject({ phase: "check", kind: "mastery" });
      let last: any;
      for (const item of checkItems(readBonusState("child-a", contextRoot), v.skill, v.checkpoint)) {
        last = await (await fetch(`${base}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ checkpoint: v.checkpoint, skill: v.skill, itemId: item.id, response: String(item.answer) }) })).json();
      }
      return last;
    };
    return { view, pass, grantPrize, state: () => readBonusState("child-a", contextRoot) };
  }

  it("chess first, then sea battle; her door rests only when she owns them all", () => {
    expect(PRIZES).toEqual(["game:chess", "game:sea-battle"]);
    expect(nextPrize({})).toBe("game:chess");
    expect(nextPrize({ prizes: { "game:chess": won } })).toBe("game:sea-battle");
    expect(prizeLocked({ prizes: { "game:chess": won } } as unknown as BonusState)).toBe(false);
    expect(prizeLocked({ prizes: Object.fromEntries(PRIZES.map((id) => [id, won])) } as unknown as BonusState)).toBe(true);
  });

  it("every prize's game is installed, so a win can always be played", () => {
    for (const id of PRIZES) expect(prizeGameInstalled(id), id).toBe(true);
  });

  it("a child who owns chess sees sea battle at the end of her road, not won, and the show that introduces it is still to come", async () => {
    const ctx = start(ready({ prizes: { "game:chess": won }, loops: [passedLoop(0)] }));
    expect(await ctx.view()).toMatchObject({ prize: { id: "game:sea-battle" }, meter: { unlocked: false }, showSeen: false });
  });

  it("an old pass that already won chess never wins the next prize by itself", async () => {
    const ctx = start(ready({ prizes: { "game:chess": won }, loops: [passedLoop(0)] }));
    await ctx.view();
    expect(ctx.grantPrize).not.toHaveBeenCalled();
    expect(ctx.state().prizes!["game:sea-battle"]).toBeUndefined();
  });

  it("the win names the prize she won, never the one after it", async () => {
    const ctx = start(ready({}));
    expect(await ctx.pass()).toMatchObject({ outcome: "passed", unlocked: true, prize: { id: "game:chess" } });
    expect(await ctx.view()).toMatchObject({ prize: { id: "game:sea-battle" } });
  });

  it("the second pass wins sea battle", async () => {
    const ctx = start(ready({ prizes: { "game:chess": won }, loops: [passedLoop(0)] }));
    expect(await ctx.pass()).toMatchObject({ outcome: "passed", unlocked: true, prize: { id: "game:sea-battle" } });
    expect(ctx.grantPrize).toHaveBeenCalledWith("child-a", "game:sea-battle");
  });

  it("a prize granted late plays its own unlock, with its own picture", async () => {
    const ctx = start(ready({ practice: undefined, loops: [passedLoop(0)] }));
    expect(await ctx.view()).toMatchObject({ prizeCeremony: true, prizeCeremonyId: "game:chess", ceremonyPrize: { id: "game:chess", name: "Chess" }, prize: { id: "game:sea-battle" } });
  });
});
