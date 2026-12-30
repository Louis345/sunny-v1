import { CREATURE_CATALOG } from "../shared/capturedMonsterCatalog";
import type { CompanionCarePlan } from "../shared/companionCareTypes";
import { DEN_STARTING_BOND, MAX_BOND, canRecall } from "../shared/creatureDenRules";
import {
  FARM_FOODS, WORK_RECEIPTS_KEPT, bookChance, eat, newBody, nextDay, normalizeFarm, petStars,
  type FarmFoodId, type PetBody, type PetFarmState, type PetFarmView,
} from "../shared/petFarmRules";
import { creatureStateOf } from "./creatureCareEngine";

/**
 * Her pet farm inside the companion plan (owner, 2026-12-27). Finished schoolwork is a book; books walk her to the pet
 * she chose. Pure functions; the server saves the plan. Play and reward only: nothing here writes learning evidence.
 */

/** Her farm, with a body for every pet she has. */
export function farmOf(plan: CompanionCarePlan): PetFarmState {
  const state = creatureStateOf(plan), farm = normalizeFarm(state.farm);
  return { ...farm, bodies: Object.fromEntries(state.den.creatures.map(({ creatureId }) => [creatureId, farm.bodies[creatureId] ?? newBody()])) };
}

function withFarm(plan: CompanionCarePlan, farm: PetFarmState): CompanionCarePlan {
  return { ...plan, creatures: { ...creatureStateOf(plan), farm } };
}

/** One finished piece of schoolwork is one book. The same work never pays twice. */
export function recordFarmWork(plan: CompanionCarePlan, workId: string): CompanionCarePlan {
  const farm = farmOf(plan);
  if (farm.workIds.includes(workId)) return plan;
  return withFarm(plan, { ...farm, workIds: [...farm.workIds, workId].slice(-WORK_RECEIPTS_KEPT), waitingBooks: [...farm.waitingBooks, workId] });
}

/** The pet she is working toward: any in the shop. Null when she has it already or it does not exist. */
export function chooseDreamPet(plan: CompanionCarePlan, petId: string): CompanionCarePlan | null {
  const owned = creatureStateOf(plan).den.creatures.some((row) => row.creatureId === petId);
  if (owned || !CREATURE_CATALOG.some((row) => row.id === petId)) return null;
  return withFarm(plan, { ...farmOf(plan), dreamId: petId });
}

export type BookResult =
  | { kind: "none" | "choose_first"; plan: CompanionCarePlan }
  | { kind: "came_back" | "step" | "won"; petId: string; books: number; plan: CompanionCarePlan };

/** Her oldest waiting book lands: it brings back a pet that floated away, or walks her dream pet closer and may win it. */
export function placeFarmBook(plan: CompanionCarePlan, roll: () => number = Math.random): BookResult {
  const farm = farmOf(plan);
  if (!farm.waitingBooks.length) return { kind: "none", plan };
  const waitingBooks = farm.waitingBooks.slice(1);
  const lost = Object.keys(farm.bodies).find((id) => farm.bodies[id].gone);
  if (lost) {
    const body: PetBody = { food: 0.45, round: 0, thin: 0.3, gone: false };
    return { kind: "came_back", petId: lost, books: 0, plan: withFarm(plan, { ...farm, waitingBooks, bodies: { ...farm.bodies, [lost]: body } }) };
  }
  const state = creatureStateOf(plan);
  const pet = CREATURE_CATALOG.find((row) => row.id === farm.dreamId && !state.den.creatures.some((mine) => mine.creatureId === row.id));
  if (!pet) return { kind: "choose_first", plan };
  const books = (farm.steps[pet.id] ?? 0) + 1;
  const next = { ...farm, waitingBooks, steps: { ...farm.steps, [pet.id]: books } };
  if (books < pet.books && roll() >= bookChance(books, pet.books)) return { kind: "step", petId: pet.id, books, plan: withFarm(plan, next) };
  const creatures = [...state.den.creatures, { creatureId: pet.id, nickname: pet.defaultNickname, bond: DEN_STARTING_BOND, caughtAt: new Date().toISOString() }];
  const seenIds = state.seenIds.includes(pet.id) ? state.seenIds : [...state.seenIds, pet.id];
  return { kind: "won", petId: pet.id, books, plan: { ...plan, creatures: { ...state, seenIds, den: { ...state.den, creatures }, farm: { ...next, dreamId: null, bodies: { ...farm.bodies, [pet.id]: newBody() } } } } };
}

/** Food she paid for (the coins are taken by purchaseWithCoins, her one till). */
export function addFarmFood(plan: CompanionCarePlan, foodId: FarmFoodId): CompanionCarePlan {
  const farm = farmOf(plan);
  return withFarm(plan, { ...farm, food: { ...farm.food, [foodId]: farm.food[foodId] + 1 } });
}

export function feedFarmPet(plan: CompanionCarePlan, petId: string, foodId: FarmFoodId):
  { ok: true; plan: CompanionCarePlan } | { ok: false; reason: "no_food" | "not_here" } {
  const farm = farmOf(plan), body = farm.bodies[petId];
  if (!body || body.gone) return { ok: false, reason: "not_here" };
  if (!farm.food[foodId]) return { ok: false, reason: "no_food" };
  const fed = withFarm(plan, { ...farm, food: { ...farm.food, [foodId]: farm.food[foodId] - 1 }, bodies: { ...farm.bodies, [petId]: eat(body, foodId) } });
  const state = creatureStateOf(fed);
  const creatures = state.den.creatures.map((row) => (row.creatureId === petId ? { ...row, bond: Math.min(MAX_BOND, row.bond + FARM_FOODS[foodId].bond) } : row));
  return { ok: true, plan: { ...fed, creatures: { ...state, den: { ...state.den, creatures } } } };
}

/** She watched it float away: the farm does not play that again. */
export function sawPetLeave(plan: CompanionCarePlan, petId: string): CompanionCarePlan {
  const farm = farmOf(plan), body = farm.bodies[petId];
  if (!body?.unseen) return plan;
  const { unseen: _seen, ...rest } = body;
  return withFarm(plan, { ...farm, bodies: { ...farm.bodies, [petId]: rest } });
}

/** Longer than any pet's hunger can change, so a clock set wrong cannot loop for years. */
const DAYS_COUNTED = 30;

/** Her farm began this day closed to her, or has opened after all. */
export function farmClosedOn(plan: CompanionCarePlan, today: string, closed: boolean): CompanionCarePlan {
  const { closedOn, ...farm } = farmOf(plan);
  if ((closedOn === today) === closed) return plan;
  return withFarm(plan, closed ? { ...farm, closedOn: today } : farm);
}

/** The nights since she was last in Sunny. Only the first one follows a day she was here, and only a day her farm was open counts as forgetting. Counted once per day. */
export function farmDay(plan: CompanionCarePlan, today: string): CompanionCarePlan {
  const farm = farmOf(plan);
  if (!farm.day) return withFarm(plan, { ...farm, day: today });
  const nights = Math.min(DAYS_COUNTED, Math.round((Date.parse(today) - Date.parse(farm.day)) / 86_400_000));
  if (!(nights > 0)) return plan;
  const bodies = Object.fromEntries(Object.entries(farm.bodies).map(([id, body]) => {
    for (let night = 0; night < nights; night++) body = nextDay(body, night === 0 && farm.closedOn !== farm.day);
    return [id, body];
  }));
  const next = withFarm(plan, { ...farm, day: today, bodies }), state = creatureStateOf(next);
  const left = Object.keys(bodies).filter((id) => bodies[id].gone && !farm.bodies[id].gone);
  if (left.length) console.log(` 🎮 [pet-farm] [floated-away] pets=${left.join(",")} day=${today}`);
  return state.den.sidekickId && bodies[state.den.sidekickId]?.gone ? { ...next, creatures: { ...state, den: { ...state.den, sidekickId: null } } } : next;
}

export function farmView(plan: CompanionCarePlan): PetFarmView {
  const farm = farmOf(plan), { den } = creatureStateOf(plan);
  return {
    coins: Math.max(0, Math.floor(plan.economy.coins)),
    pets: den.creatures.map((row) => ({ id: row.creatureId, name: row.nickname, bond: row.bond, stars: petStars(row.bond), along: den.sidekickId === row.creatureId, canCome: canRecall(row), ...farm.bodies[row.creatureId] })),
    shop: CREATURE_CATALOG.filter((row) => !farm.bodies[row.id]).map((row) => ({ id: row.id, books: farm.steps[row.id] ?? 0, needs: row.books })),
    dreamId: farm.dreamId && !farm.bodies[farm.dreamId] ? farm.dreamId : null,
    waitingBooks: farm.waitingBooks.length,
    food: farm.food,
    prices: { candy: FARM_FOODS.candy.price, berry: FARM_FOODS.berry.price, carrot: FARM_FOODS.carrot.price, soup: FARM_FOODS.soup.price },
  };
}
