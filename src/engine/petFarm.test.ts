import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { loadCompanionCarePlanForChart, saveCompanionCarePlan } from "../profiles/companionCarePlan";
import { CREATURE_CATALOG } from "../shared/capturedMonsterCatalog";
import { DEN_STARTING_BOND } from "../shared/creatureDenRules";
import type { CompanionCarePlan } from "../shared/companionCareTypes";
import { FARM_FOODS, bookChance, petStars } from "../shared/petFarmRules";
import { createStarterCompanionCarePlan, purchaseWithCoins } from "./companionCareEngine";
import { denStateOf, recallPlanSidekick } from "./creatureCareEngine";
import { addFarmFood, chooseDreamPet, farmDay, farmOf, farmView, feedFarmPet, placeFarmBook, recordFarmWork } from "./petFarmEngine";

const at = "2026-12-27T18:00:00.000Z";
const never = () => 0.999;
const always = () => 0;

function owning(...ids: string[]): CompanionCarePlan {
  const plan = createStarterCompanionCarePlan({ childId: "lab-child", companionId: "elli" });
  return {
    ...plan,
    economy: { ...plan.economy, coins: 100 },
    creatures: {
      den: { creatures: ids.map((creatureId) => ({ creatureId, nickname: creatureId, bond: DEN_STARTING_BOND, caughtAt: at })), sidekickId: null },
      seenIds: ids, boardsCompleted: 0, countedBoardIds: [], encounterBoardIds: [], lastTryAt: {}, pending: [], resolvedEncounterIds: [],
    },
  };
}
const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}`;
const work = (plan: CompanionCarePlan, n: number) => Array.from({ length: n }).reduce<CompanionCarePlan>((p, _, i) => recordFarmWork(p, `board:${i}`), plan);

describe("a book is a finished piece of schoolwork", () => {
  it("the same work never pays twice, and a book waits until she is at the farm to see it land", () => {
    const once = recordFarmWork(owning("dewbun"), "board:a");
    expect(farmOf(recordFarmWork(once, "board:a")).waitingBooks).toEqual(["board:a"]);
  });

  it("with no dream pet chosen the book is kept, never lost", () => {
    const result = placeFarmBook(recordFarmWork(owning("dewbun"), "board:a"), never);
    expect(result.kind).toBe("choose_first");
    expect(farmOf(result.plan).waitingBooks).toHaveLength(1);
  });

  it("starts at zero books, and the last book always wins the pet", () => {
    let plan = chooseDreamPet(owning("dewbun"), "prismane")!;
    const books = CREATURE_CATALOG.find((row) => row.id === "prismane")!.books;
    expect(farmOf(plan).steps.prismane ?? 0).toBe(0);
    plan = work(plan, books);
    for (let i = 1; i < books; i++) {
      const step = placeFarmBook(plan, never);
      expect(step).toMatchObject({ kind: "step", petId: "prismane", books: i });
      plan = step.plan;
    }
    const won = placeFarmBook(plan, never);
    expect(won).toMatchObject({ kind: "won", petId: "prismane" });
    expect(denStateOf(won.plan).creatures.map((row) => row.creatureId)).toEqual(["dewbun", "prismane"]);
    expect(farmOf(won.plan).dreamId).toBeNull();
  });

  it("each book makes an early win likelier, and an early win is a real win", () => {
    const odds = Array.from({ length: 10 }, (_, i) => bookChance(i + 1, 10));
    expect(odds).toEqual([...odds].sort((a, b) => a - b));
    expect(odds[0]).toBeLessThan(0.01);
    expect(odds[9]).toBe(1);
    const plan = recordFarmWork(chooseDreamPet(owning(), "pumpkit")!, "board:a");
    expect(placeFarmBook(plan, always).kind).toBe("won");
  });

  it("books stay on a pet when she changes her mind", () => {
    let plan = placeFarmBook(recordFarmWork(chooseDreamPet(owning(), "pumpkit")!, "board:a"), never).plan;
    plan = chooseDreamPet(plan, "starwhal")!;
    expect(farmOf(plan).steps.pumpkit).toBe(1);
  });

  it("a pet she has, or one that does not exist, cannot be her dream pet", () => {
    expect(chooseDreamPet(owning("dewbun"), "dewbun")).toBeNull();
    expect(chooseDreamPet(owning("dewbun"), "nope")).toBeNull();
  });
});

describe("food", () => {
  it("is bought with her one coin balance, once per tap, and never on credit", () => {
    const bought = purchaseWithCoins(owning("dewbun"), { receiptId: "r1", offer: { kind: "pet_food", foodId: "carrot" }, nowIso: at });
    if (!bought.ok) throw Error(bought.reason);
    expect(bought.plan.economy.coins).toBe(100 - FARM_FOODS.carrot.price);
    expect(farmOf(bought.plan).food.carrot).toBe(farmOf(owning("dewbun")).food.carrot + 1);
    expect(purchaseWithCoins(bought.plan, { receiptId: "r1", offer: { kind: "pet_food", foodId: "carrot" }, nowIso: at })).toMatchObject({ ok: true, duplicate: true });
    const poor = { ...owning("dewbun"), economy: { ...owning("dewbun").economy, coins: 4 } };
    expect(purchaseWithCoins(poor, { receiptId: "r2", offer: { kind: "pet_food", foodId: "candy" }, nowIso: at })).toMatchObject({ ok: false, reason: "not_enough_coins" });
    expect(purchaseWithCoins(owning(), { receiptId: "r3", offer: { kind: "pet_food", foodId: "gold" as never }, nowIso: at })).toMatchObject({ ok: false, reason: "unknown_offer" });
  });

  it("only sugar makes a pet round, and food without sugar brings it back", () => {
    let plan = owning("dewbun");
    plan = addFarmFood(addFarmFood(plan, "candy"), "candy");
    for (let i = 0; i < 3; i++) plan = (feedFarmPet(plan, "dewbun", "candy") as { plan: CompanionCarePlan }).plan;
    expect(farmOf(plan).bodies.dewbun.round).toBeGreaterThan(0.9);
    const better = feedFarmPet(plan, "dewbun", "carrot");
    if (!better.ok) throw Error(better.reason);
    expect(farmOf(better.plan).bodies.dewbun.round).toBeLessThan(farmOf(plan).bodies.dewbun.round);
    expect(feedFarmPet(plan, "dewbun", "candy")).toMatchObject({ ok: false, reason: "no_food" });
    expect(feedFarmPet(plan, "pumpkit", "berry")).toMatchObject({ ok: false, reason: "not_here" });
  });

  it("good food grows the bond more than candy, and bond is what lights the stars", () => {
    const candy = feedFarmPet(owning("dewbun"), "dewbun", "candy"), carrot = feedFarmPet(owning("dewbun"), "dewbun", "carrot");
    if (!candy.ok || !carrot.ok) throw Error("fed");
    const bond = (plan: CompanionCarePlan) => denStateOf(plan).creatures[0].bond;
    expect(bond(carrot.plan)).toBeGreaterThan(bond(candy.plan));
    expect([petStars(DEN_STARTING_BOND), petStars(50), petStars(75), petStars(95)]).toEqual([0, 1, 2, 3]);
  });
});

describe("forgetting", () => {
  /** She comes to Sunny every day and never feeds it. */
  const visitDaily = (plan: CompanionCarePlan, from: number, to: number) => {
    for (let n = from; n <= to; n++) plan = farmDay(plan, day(n));
    return plan;
  };

  it("a pet she ignores on days she is here goes hungry, then thin, then floats away, after about a week", () => {
    const early = visitDaily(owning("dewbun"), 1, 4);
    expect(farmOf(early).bodies.dewbun).toMatchObject({ food: 0, gone: false });
    expect(farmOf(visitDaily(owning("dewbun"), 1, 6)).bodies.dewbun.gone).toBe(false);
    expect(farmOf(visitDaily(owning("dewbun"), 1, 8)).bodies.dewbun.gone).toBe(true);
  });

  it("days away from Sunny (sick, a trip) never make a pet leave", () => {
    const back = farmDay(farmDay(owning("dewbun"), day(1)), "2027-03-01");
    expect(farmOf(back).bodies.dewbun).toMatchObject({ food: 0, gone: false });
    expect(farmOf(back).bodies.dewbun.thin).toBeLessThan(0.7);
  });

  it("the same day counts once, and a clock that goes backwards changes nothing", () => {
    const plan = farmDay(owning("dewbun"), day(10));
    expect(farmDay(plan, day(10))).toBe(plan);
    expect(farmDay(plan, day(9))).toBe(plan);
  });

  it("no pet is lost for good: the next book brings one back before it moves her dream pet", () => {
    const gone = visitDaily(chooseDreamPet(owning("dewbun"), "pumpkit")!, 1, 9);
    expect(denStateOf(gone).creatures).toHaveLength(1);
    expect(denStateOf(recallPlanSidekick(gone, "dewbun")).sidekickId).toBeNull();
    const back = placeFarmBook(recordFarmWork(gone, "board:a"), always);
    expect(back).toMatchObject({ kind: "came_back", petId: "dewbun" });
    expect(farmOf(back.plan).bodies.dewbun).toMatchObject({ gone: false });
    expect(farmOf(back.plan).bodies.dewbun.food).toBeGreaterThan(0);
    expect(farmOf(back.plan).steps.pumpkit ?? 0).toBe(0);
  });

  it("a pet that floated away stops walking beside her companion", () => {
    let plan = recallPlanSidekick(owning("dewbun"), "dewbun");
    expect(denStateOf(plan).sidekickId).toBe("dewbun");
    plan = visitDaily(plan, 1, 9);
    expect(denStateOf(plan).sidekickId).toBeNull();
  });
});

describe("the farm record", () => {
  it("survives being saved and loaded, and a damaged one never takes her pets", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "pet-farm-"));
    const chart = { childId: "lab-child", links: { companionCareDir: root }, companion: { presetId: "elli" }, learningProfile: {}, economy: { coinBalance: 0 } } as never;
    try {
      let plan = placeFarmBook(recordFarmWork(chooseDreamPet(farmDay(owning("dewbun"), day(3)), "pumpkit")!, "board:a"), never).plan;
      plan = recordFarmWork(plan, "board:b");
      saveCompanionCarePlan(chart, plan);
      const loaded = loadCompanionCarePlanForChart(chart).plan;
      expect(farmOf(loaded)).toEqual(farmOf(plan));
      const damaged = { ...plan, creatures: { ...plan.creatures!, farm: { bodies: { dewbun: { food: "x", round: 9 } }, waitingBooks: 4 } as never } };
      expect(farmOf(damaged).bodies.dewbun).toMatchObject({ food: 0, round: 1, gone: false });
      expect(farmOf(damaged).waitingBooks).toEqual([]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it("the shop shows every pet she does not have, with how many books each one takes", () => {
    const view = farmView(owning("dewbun"));
    expect(view.pets.map((pet) => pet.id)).toEqual(["dewbun"]);
    expect(view.shop.map((pet) => pet.id).sort()).toEqual(CREATURE_CATALOG.map((row) => row.id).filter((id) => id !== "dewbun").sort());
    expect(view.shop.every((pet) => pet.needs > 0 && pet.books === 0)).toBe(true);
    expect(view.coins).toBe(100);
  });
});
