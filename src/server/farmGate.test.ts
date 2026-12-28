import express from "express";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStarterCompanionCarePlan } from "../engine/companionCareEngine";
import { farmOf } from "../engine/petFarmEngine";
import type { CompanionCarePlan } from "../shared/companionCareTypes";

/**
 * Human-caught 2026-12-28: a child went to her pet farm while her tutor doors were lit, and a parent had to get her out.
 * Why the human caught it: they were in the room. Why logs did not: a farm visit logs as a normal visit. Why the lab did
 * not: the farm and the tutor doors were each tested alone. The child here is invented.
 */
const saved: CompanionCarePlan[] = [];
vi.mock("../profiles/childChart", () => ({ getChildChart: vi.fn(() => ({ childId: "lab-child", companionCare: { plan: saved.at(-1) } })) }));
vi.mock("../profiles/companionCarePlan", () => ({ saveCompanionCarePlan: vi.fn((_chart, plan) => saved.push(plan)), mirrorCompanionCareToLearningProfile: vi.fn(), loadCompanionCarePlanForChart: vi.fn() }));
vi.mock("../chart/ledgerWrite", () => ({ withLedgerChart: vi.fn() }));
import { petFacts, registerCreatureRoutes } from "./creatureCare";
import { resetFarmGate, tutorDoorsLitBy } from "./farmGate";
import { setupGamePlayRoutes } from "./gamePlay";
import { registerPetFarmRoutes } from "./petFarm";

let lit: string[] = [], base = "", stop = () => {};
const den = (creatures: unknown[]) => { const starter = createStarterCompanionCarePlan({ childId: "lab-child", companionId: "elli" }); saved.splice(0, saved.length, { ...starter, creatures: { den: { creatures, sidekickId: null }, seenIds: [], boardsCompleted: 0, countedBoardIds: [], encounterBoardIds: [], lastTryAt: {}, pending: [], resolvedEncounterIds: [] } } as unknown as CompanionCarePlan); };
beforeEach(() => {
  resetFarmGate(); lit = [];
  tutorDoorsLitBy(() => lit);
  den([{ creatureId: "dewbun", nickname: "Pip", bond: 40, caughtAt: "2026-12-01T12:00:00.000Z", named: true }]);
  const app = express(); app.use(express.json());
  registerPetFarmRoutes(app); registerCreatureRoutes(app); setupGamePlayRoutes(app);
  const server = app.listen(0); stop = () => server.close(); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterEach(() => { stop(); resetFarmGate(); vi.useRealTimers(); vi.restoreAllMocks(); });
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const call = async (route: string, body?: unknown) => { const res = await fetch(`${base}${route}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as Json }; };
const closedBy = async (dark = "") => (await call(`/creatures/lab-child${dark && `?dark=${dark}`}`)).body.farmClosedBy;
const leave = () => call("/game-play/lab-child", { gameId: "pet-farm", from: "farm", endedBy: "left", startedAt: "2026-12-28T15:00:00.000Z", endedAt: "2026-12-28T15:01:00.000Z" });

describe("the farm waits for her tutor doors", () => {
  it("is closed while any tutor door is lit, on her screen and at the farm's own routes, and opens when none is", async () => {
    lit = ["math", "spelling"];
    expect(await closedBy()).toEqual(["math", "spelling"]);
    lit = ["a-later-door"];
    expect(await closedBy()).toEqual(["a-later-door"]);
    expect(await call("/pet-farm/lab-child/open", {})).toMatchObject({ status: 423, body: { ok: false, reason: "tutor_door_lit", closedBy: ["a-later-door"] } });
    expect((await call("/pet-farm/lab-child/act", { action: "dream", petId: "prismane" })).status).toBe(423);
    expect(farmOf(saved.at(-1)!).dreamId).toBeNull();
    lit = [];
    expect(await closedBy()).toEqual([]);
    expect((await call("/pet-farm/lab-child/open", {})).status).toBe(200);
  });

  it("never puts her out: a door that lights while she is inside waits until she leaves", async () => {
    expect((await call("/pet-farm/lab-child/open", {})).status).toBe(200);
    lit = ["math"];
    expect(await call("/pet-farm/lab-child/act", { action: "dream", petId: "prismane" })).toMatchObject({ status: 200, body: { ok: true } });
    expect(petFacts("lab-child")).not.toMatch(/farm is closed/);
    await leave();
    expect((await call("/pet-farm/lab-child/open", {})).status).toBe(423);
  });

  it("a visit that never said goodbye ends when her next session starts", async () => {
    await call("/pet-farm/lab-child/open", {});
    lit = ["math"];
    await call("/creatures/session-start", { childId: "lab-child" });
    expect((await call("/pet-farm/lab-child/open", {})).status).toBe(423);
  });

  it("does not count a door that is dark on her screen, so she is never kept out by a door she cannot open", async () => {
    lit = ["math", "spelling"];
    expect(await closedBy("math")).toEqual(["spelling"]);
    expect(await closedBy("math,spelling")).toEqual([]);
    expect((await call("/pet-farm/lab-child/open", {})).status).toBe(200);
    await leave();
    expect(await closedBy()).toEqual(["math", "spelling"]);
  });

  it("is open, and says so in the log, when the doors cannot be read or there are none", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {}), log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await closedBy()).toEqual([]);
    expect(log.mock.calls.flat().join("\n")).toMatch(/🎮 \[pet-farm\] \[gate\] \[open\] child=lab-child/);
    tutorDoorsLitBy(() => { throw new Error("chart locked"); });
    expect(await closedBy()).toEqual([]);
    expect(error.mock.calls.flat().join("\n")).toMatch(/🎮 \[pet-farm\] \[gate\] \[unreadable, open\] child=lab-child/);
    resetFarmGate();
    expect(await closedBy()).toEqual([]);
  });
});

describe("every companion knows whether the farm is open", () => {
  it("is told on every turn which lit door closes it, with or without pets, and that it opens by itself", async () => {
    lit = ["math"];
    expect(petFacts("lab-child")).toMatch(/pet farm is closed[^]*math tutor door[^]*opens by itself/);
    den([]);
    expect(petFacts("lab-child")).toMatch(/pet farm is closed/);
    expect(petFacts("lab-child", { farm: true })).toMatch(/pet farm is closed/);
    lit = [];
    await closedBy(); // her screen asks again whenever a door changes, and her companion hears the same answer
    expect(petFacts("lab-child", { farm: true })).toMatch(/pet farm is open/);
  });
});

describe("a pet is never lost to a closed farm", () => {
  /** One day each: she comes, and the farm is closed or open to her; nobody is fed. */
  const days = async (from: number, to: number, doors: string[]) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let n = from; n <= to; n++) { vi.setSystemTime(new Date(Date.UTC(2027, 0, n, 17))); lit = doors; await call("/creatures/session-start", { childId: "lab-child" }); await closedBy(); }
  };
  const pet = () => farmOf(saved.at(-1)!).bodies.dewbun!;
  it("days when it never opened make a pet hungry and pale, never gone", async () => {
    await days(1, 20, ["math"]);
    expect(pet()).toMatchObject({ food: 0, gone: false });
  });
  it("a day it did open counts as before, even when it began closed", async () => {
    for (let n = 1; n <= 9; n++) { await days(n, n, ["math"]); lit = []; await closedBy(); }
    expect(pet().gone).toBe(true);
  });
});
