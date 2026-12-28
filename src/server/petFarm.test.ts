import express from "express";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStarterCompanionCarePlan } from "../engine/companionCareEngine";
import { farmOf } from "../engine/petFarmEngine";
import type { CompanionCarePlan } from "../shared/companionCareTypes";

const saved: CompanionCarePlan[] = [];
vi.mock("../profiles/childChart", () => ({ getChildChart: vi.fn(() => ({ childId: "lab-child", companionCare: { plan: saved.at(-1) } })) }));
vi.mock("../profiles/companionCarePlan", () => ({ saveCompanionCarePlan: vi.fn((_chart, plan) => saved.push(plan)), mirrorCompanionCareToLearningProfile: vi.fn(), loadCompanionCarePlanForChart: vi.fn() }));
import { countBoardForCreatures, petFacts, summonPetForChild } from "./creatureCare";
import { discoverGames } from "./games/registryDiscover";
import { farmAction, recordTutorWorkForFarm, registerPetFarmRoutes } from "./petFarm";

const noLuck = () => 0.999;
const plan = () => saved.at(-1)!;
beforeEach(() => {
  const starter = createStarterCompanionCarePlan({ childId: "lab-child", companionId: "elli" });
  saved.splice(0, saved.length, { ...starter, economy: { ...starter.economy, coins: 30 }, creatures: {
    den: { creatures: [{ creatureId: "dewbun", nickname: "Pip", bond: 40, caughtAt: "2026-12-01T12:00:00.000Z", named: true }], sidekickId: null },
    seenIds: ["dewbun"], boardsCompleted: 0, countedBoardIds: [], encounterBoardIds: [], lastTryAt: {}, pending: [], resolvedEncounterIds: [] } });
});
afterEach(() => vi.clearAllMocks());

describe("the farm is a reward, not a homework game", () => {
  it("its page is never offered as a game or a tool", () => {
    const games = discoverGames();
    expect(Object.keys({ ...games.tools, ...games.rewards })).not.toContain("pet-farm");
    expect(Object.keys(games.rewards)).toContain("sea-battle");
  });
});

describe("what earns a book", () => {
  it("a finished board earns one, however often it is reported", () => {
    const cycle = { childId: "lab-child", homeworkId: "hw", nodes: [] } as never;
    countBoardForCreatures(cycle, "hw:n1");
    countBoardForCreatures(cycle, "hw:n2");
    expect(farmOf(plan()).waitingBooks).toHaveLength(1);
  });
  it("each tutor door earns one a day, so many easy sets cannot buy a pet", () => {
    const today = new Date("2026-12-27T15:00:00Z"), tomorrow = new Date("2026-12-28T15:00:00Z");
    for (let i = 0; i < 6; i++) recordTutorWorkForFarm("lab-child", "math", today);
    expect(farmOf(plan()).waitingBooks).toHaveLength(1);
    recordTutorWorkForFarm("lab-child", "spelling", today);
    recordTutorWorkForFarm("lab-child", "math", tomorrow);
    expect(farmOf(plan()).waitingBooks).toHaveLength(3);
  });
});

describe("what she does on her farm", () => {
  it("choose, land a book, buy, feed and bring along are all saved; the answer is what is saved", () => {
    recordTutorWorkForFarm("lab-child", "math");
    expect(farmAction("lab-child", { action: "dream", petId: "prismane" })!.view.dreamId).toBe("prismane");
    expect(farmAction("lab-child", { action: "book" }, noLuck)).toMatchObject({ ok: true, book: { kind: "step", petId: "prismane", books: 1 }, view: { waitingBooks: 0 } });
    expect(farmAction("lab-child", { action: "buy", foodId: "carrot", receiptId: "tap-1" })!.view.coins).toBe(10);
    expect(farmAction("lab-child", { action: "buy", foodId: "carrot", receiptId: "tap-1" })!.view.coins).toBe(10);
    expect(farmAction("lab-child", { action: "buy", foodId: "carrot", receiptId: "tap-2" })).toMatchObject({ ok: false, reason: "not_enough_coins", view: { coins: 10 } });
    expect(farmAction("lab-child", { action: "feed", petId: "dewbun", foodId: "carrot" })!.view.pets[0]).toMatchObject({ food: 1, bond: 45 });
    expect(farmAction("lab-child", { action: "along", petId: "dewbun" })!.view.pets[0].along).toBe(true);
    expect(farmAction("lab-child", { action: "stay" })!.view.pets[0].along).toBe(false);
  });
  it("a refusal changes nothing, and an unknown action is no action", () => {
    const before = saved.length;
    expect(farmAction("lab-child", { action: "feed", petId: "prismane", foodId: "berry" })).toMatchObject({ ok: false, reason: "not_here" });
    expect(farmAction("lab-child", { action: "dream", petId: "dewbun" })).toMatchObject({ ok: false, reason: "not_in_shop" });
    expect(farmAction("lab-child", { action: "constructor" })).toBeNull();
    expect(saved).toHaveLength(before);
  });
  it("answers over HTTP, and refuses a name that is not a child id", async () => {
    const app = express();
    app.use(express.json());
    registerPetFarmRoutes(app);
    const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/pet-farm`;
    try {
      const open = await (await fetch(`${base}/lab-child/open`, { method: "POST" })).json() as { view: { pets: unknown[] } };
      expect(open.view.pets).toHaveLength(1);
      expect((await fetch(`${base}/..%2Fx/open`, { method: "POST" })).status).toBe(400);
    } finally { server.close(); }
  });
});

describe("her companion knows the farm", () => {
  it("can say how a pet is won, which one she is working toward, and how each pet is doing", () => {
    farmAction("lab-child", { action: "dream", petId: "prismane" });
    saved.push({ ...plan(), creatures: { ...plan().creatures!, farm: { ...farmOf(plan()), bodies: { dewbun: { food: 0.1, round: 0, thin: 0, gone: false } } } } });
    const facts = petFacts("lab-child", { farm: true });
    expect(facts).toContain("Prismane, 0 of 10 books");
    expect(facts).toContain("It is hungry.");
    expect(facts).toMatch(/last one wins it for sure/);
    // Every turn carries only how her pets are; the explanation is looked up, so her replies stay quick.
    expect(petFacts("lab-child")).toContain("It is hungry.");
    expect(petFacts("lab-child")).not.toMatch(/last one wins it/);
  });
  it("can explain the farm to a child who has no pet yet", () => {
    saved.push({ ...plan(), creatures: { ...plan().creatures!, den: { creatures: [], sidekickId: null } } });
    expect(petFacts("lab-child")).toBe("");
    expect(petFacts("lab-child", { farm: true })).toMatch(/won with schoolwork/);
  });
  it("a pet that floated away cannot be brought out, and the companion hears the true reason", () => {
    saved.push({ ...plan(), creatures: { ...plan().creatures!, farm: { ...farmOf(plan()), bodies: { dewbun: { food: 0, round: 0, thin: 1, gone: true } } } } });
    expect(summonPetForChild("lab-child", { action: "bring", name: "Pip" })).toMatchObject({ ok: false, reason: expect.stringContaining("floated_away") });
    expect(petFacts("lab-child")).toContain("next finished schoolwork brings it back");
  });
});
