import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { farmClosedBy, resetFarmGate } from "../server/farmGate";
import type { BonusState } from "./bonusPhase";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { appendBonusEvent, bonusDir, writeBonusState } from "./bonusStore";

/** Contract 55: the pet farm reads the real tutor doors, the same light the doors themselves show. The child is invented. */
let making: number | undefined, root = "", stop = () => {}, base = "", env: Record<string, string> = {};
const deliver = vi.fn(() => new Promise<never>(() => {})), alertParent = vi.fn(async () => {});
beforeEach(() => {
  resetFarmGate(); making = undefined; env = { SUNNY_BONUS_NODE: "lab" }; deliver.mockClear(); alertParent.mockClear();
  root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sunny-farm-doors-")), "src", "context"); fs.mkdirSync(root, { recursive: true });
  vi.stubEnv("SUNNY_CHART_DIR", fs.mkdtempSync(path.join(os.tmpdir(), "sunny-farm-doors-chart-"))); openChart("lab").close();
  writeBonusState({ childId: "lab", cycle: null, plan: null, checks: [], bonuses: [] } as BonusState, root);
  const app = express(); app.use(express.json());
  registerBonusRoutes(app, { contextRoot: root, env, now: () => new Date("2027-01-10T20:00:00.000Z"), loadChart: () => ({}), deliver, pickSkills: deliver, alertParent, grantPrize: vi.fn(), prizeReady: () => true, lessonBeingMade: () => making } as unknown as BonusRouteDeps);
  const server = app.listen(0); stop = () => server.close(); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/lab`;
});
afterEach(() => { stop(); resetFarmGate(); vi.unstubAllEnvs(); fs.rmSync(path.resolve(root, "..", ".."), { recursive: true, force: true }); });
const light = async (route = "") => ((await (await fetch(`${base}${route}`)).json()) as { door?: { state: string } }).door?.state;
const missedWord = () => { appendBonusEvent("lab", { type: "door_check_done", skill: "spelling", at: "2026-12-30T20:00:00.000Z" }, root); appendBonusEvent("lab", { type: "practice_set_answer", skill: "spelling", setId: "old", itemId: "blorn", prompt: "blorn", response: "zz", correct: false, at: "2027-01-09T20:00:00.000Z" }, root); };
const files = () => fs.readdirSync(bonusDir("lab", root)).sort().map((name) => [name, fs.readFileSync(path.join(bonusDir("lab", root), name), "utf8")]);

describe("the farm reads the tutor doors", () => {
  it("a door that glows with work for her closes it, and a sleeping door does not", async () => {
    expect(await light("/door/spelling")).toBeUndefined();
    writeBonusState({ childId: "lab", skills: { taught: "rounding", why: "lab", pickedAt: "2027-01-09T20:00:00.000Z" }, cycle: null, plan: null, checks: [], bonuses: [] } as unknown as BonusState, root);
    expect(await light()).toBe("glowing");
    expect(farmClosedBy("lab")).toEqual(["math"]);
    missedWord();
    expect(await light("/door/spelling")).toBe("glowing");
    expect(farmClosedBy("lab")).toEqual(["math", "spelling"]);
  });
  it("a door whose lesson is still being made has nothing for her to do yet, so it does not close the farm; the other door still does", async () => {
    expect(await light()).toBe("making"); // contract 91: not a lit door
    expect(((await (await fetch(base)).json()) as { phase: string }).phase).toBe("building");
    expect(farmClosedBy("lab")).toEqual([]);
    missedWord(); expect(farmClosedBy("lab")).toEqual(["spelling"]);
    making = Date.parse("2027-01-10T19:59:00.000Z"); expect(await light("/door/spelling")).toBe("making"); expect(farmClosedBy("lab")).toEqual([]);
  });
  it("asking changes nothing: no lesson is made, no prize is held, nobody is alerted", () => {
    missedWord();
    const before = files();
    farmClosedBy("lab");
    expect(files()).toEqual(before);
    expect(deliver).not.toHaveBeenCalled(); expect(alertParent).not.toHaveBeenCalled();
  });
  it("a child with no tutor doors has an open farm", () => {
    missedWord();
    env.SUNNY_BONUS_NODE = "";
    expect(farmClosedBy("lab")).toEqual([]);
  });
  it("a door that cannot be read leaves the farm open", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fs.writeFileSync(path.join(bonusDir("lab", root), "door-spelling.json"), "{broken");
    expect(farmClosedBy("lab")).toEqual([]);
  });
});
