/**
 * Her pet farm (owner, 2026-12-27): what the food does, how a pet changes when it is fed or forgotten, and how finished
 * schoolwork wins the pet she wants. Pure numbers in one place, to tune by earn rates. Nothing here is learning evidence.
 */
export type FarmFoodId = "candy" | "berry" | "carrot" | "soup";
/** energy: how much of a full tummy it gives. sugar: cubes shown on the shelf; more than one makes a pet round. */
export const FARM_FOODS: Record<FarmFoodId, { energy: number; sugar: number; price: number; bond: number }> = {
  candy: { energy: 0.25, sugar: 3, price: 5, bond: 1 },
  berry: { energy: 0.5, sugar: 1, price: 15, bond: 3 },
  carrot: { energy: 0.75, sugar: 0, price: 20, bond: 5 },
  soup: { energy: 1, sugar: 0, price: 35, bond: 8 },
};
export const isFarmFood = (id: unknown): id is FarmFoodId => typeof id === "string" && Object.prototype.hasOwnProperty.call(FARM_FOODS, id);

/** How one pet is doing, every number 0..1. gone: it floated away ("kieru") until schoolwork brings it back. */
export interface PetBody { food: number; round: number; thin: number; gone: boolean;
  /** She has not seen it float away yet; the farm shows her once. */ unseen?: true }
export interface PetFarmState {
  /** The pet in the shop she is working toward. */
  dreamId: string | null;
  /** Books already on each pet's road, kept when she changes her mind. */
  steps: Record<string, number>;
  /** Finished work whose book she has not seen land yet, oldest first. */
  waitingBooks: string[];
  /** Work already paid (receipts, newest last). */
  workIds: string[];
  food: Record<FarmFoodId, number>;
  bodies: Record<string, PetBody>;
  /** The last family day she was in Sunny, counted for hunger. */
  day?: string;
  /** A day she was in Sunny and the farm never opened to her (contract 55): no pet is counted as forgotten for it. */
  closedOn?: string;
}

const clamp = (value: unknown, fallback = 0) => { const n = Number(value ?? fallback); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0; };
const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));
const near = (n: number) => Math.round(n * 1000) / 1000;
/** Receipts are capped so the saved plan cannot grow without bound. */
export const WORK_RECEIPTS_KEPT = 200;

export const newBody = (): PetBody => ({ food: 0.6, round: 0, thin: 0, gone: false });
/** What her first visit holds, so the first pet can be fed before she has bought anything. */
const FIRST_FOOD: Record<FarmFoodId, number> = { candy: 1, berry: 2, carrot: 2, soup: 0 };

/** The saved farm, cleaned up on load; a damaged part falls back and never takes the rest with it. */
export function normalizeFarm(raw: unknown): PetFarmState {
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const record = (part: unknown) => (part && typeof part === "object" && !Array.isArray(part) ? part as Record<string, unknown> : {});
  const ids = (part: unknown) => (Array.isArray(part) ? part.filter((id): id is string => typeof id === "string") : []);
  const food = value.food === undefined ? FIRST_FOOD : record(value.food);
  return {
    dreamId: typeof value.dreamId === "string" ? value.dreamId : null,
    steps: Object.fromEntries(Object.entries(record(value.steps)).map(([id, n]) => [id, whole(n)])),
    waitingBooks: ids(value.waitingBooks),
    workIds: ids(value.workIds).slice(-WORK_RECEIPTS_KEPT),
    food: { candy: whole(food.candy), berry: whole(food.berry), carrot: whole(food.carrot), soup: whole(food.soup) },
    bodies: Object.fromEntries(Object.entries(record(value.bodies)).map(([id, part]) => {
      const body = record(part);
      return [id, { food: clamp(body.food), round: clamp(body.round), thin: clamp(body.thin), gone: body.gone === true, ...(body.unseen === true ? { unseen: true as const } : {}) }];
    })),
    ...(typeof value.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.day) ? { day: value.day } : {}),
    ...(typeof value.closedOn === "string" ? { closedOn: value.closedOn } : {}),
  };
}

/** The chance this book wins the pet now: small at first, larger with each book, certain on the last. */
export const bookChance = (books: number, needs: number): number => (books >= needs ? 1 : 0.35 * (books / needs) ** 2);

/** Stars and wings a pet has grown, from the bond her care built. */
export const petStars = (bond: number): 0 | 1 | 2 | 3 => (bond >= 95 ? 3 : bond >= 75 ? 2 : bond >= 50 ? 1 : 0);

export function eat(body: PetBody, foodId: FarmFoodId): PetBody {
  const { energy, sugar } = FARM_FOODS[foodId];
  return { ...body, food: near(clamp(body.food + energy)), thin: near(clamp(body.thin - energy * 0.8)), round: near(clamp(body.round + (sugar > 1 ? 0.34 : sugar ? 0 : -0.3))) };
}

const HUNGER_PER_DAY = 0.25;
/** An empty tummy on a day she was in Sunny and did not feed it. Four of these and it floats away. */
const THIN_AFTER_IGNORED = 0.25;
/** An empty tummy on a day she was not in Sunny (sick, a trip): it waits, pale, and never leaves. */
const THIN_AWAY = 0.2, THIN_AWAY_MOST = 0.6;

/** One night. ignored: she was in Sunny the day before it, and could go to her farm. */
export function nextDay(body: PetBody, ignored: boolean): PetBody {
  if (body.gone) return body;
  const thin = body.food > 0 ? body.thin : ignored ? clamp(body.thin + THIN_AFTER_IGNORED) : Math.max(body.thin, Math.min(THIN_AWAY_MOST, body.thin + THIN_AWAY));
  return { food: near(clamp(body.food - HUNGER_PER_DAY)), round: near(clamp(body.round - 0.1)), thin: near(thin), gone: thin >= 1, ...(thin >= 1 ? { unseen: true as const } : {}) };
}

export type FarmPetView = { id: string; name: string; bond: number; stars: number; along: boolean; canCome: boolean } & PetBody;
/** What the farm screen shows, all from her care plan. */
export interface PetFarmView {
  coins: number;
  pets: FarmPetView[];
  shop: Array<{ id: string; books: number; needs: number }>;
  dreamId: string | null;
  waitingBooks: number;
  food: Record<FarmFoodId, number>;
  prices: Record<FarmFoodId, number>;
}
