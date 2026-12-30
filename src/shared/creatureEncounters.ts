import type { RewardRarity } from "./rewardCatalog";
import {
  CREATURE_CATALOG,
  type CapturedMonsterConfig,
  type CreatureStopKind,
} from "./capturedMonsterCatalog";
import type { Season as SparkOrbSeason, SkyMood as SparkOrbTimeOfDay } from "./skyClock";

/**
 * When a creature shows up (owner, 2026-11-08), after World of Warcraft. A reward that follows the learning:
 * it never chooses an educational step and never touches learning evidence.
 *
 * - The Planner chooses the moment: nothing appears unless it placed an encounter on the stop.
 * - Code keeps it scarce: at most ENCOUNTERS_PER_BOARD per board.
 * - New creatures come from their own source: the starter first; a milestone creature is guaranteed once
 *   earned; a weekly drop gets one try a week; a seasonal creature one try a day in its season. A miss uses
 *   the try and never raises the next chance (no pity).
 * - Otherwise she meets a familiar creature she has caught that is out right now.
 * - Rarer creatures need more answers to charge the orb: the stakes.
 */
export const ENCOUNTERS_PER_BOARD = 1;
export const WEEKLY_LOCKOUT_DAYS = 7;
export const CHARGES_BY_RARITY: Record<RewardRarity, number> = { common: 3, rare: 4, epic: 5, legendary: 6 };

const DAY_MS = 86_400_000;

export interface CreatureScene {
  season: SparkOrbSeason;
  timeOfDay: SparkOrbTimeOfDay;
}

export interface CreatureEncounterHistory {
  seenIds: readonly string[];
  caughtIds: readonly string[];
  boardsCompleted: number;
  encountersThisBoard: number;
  /** When each drop or seasonal creature was last tried for, by species id. */
  lastTryAt: Readonly<Record<string, string>>;
}

export type CreatureEncounterReason =
  | "not_placed"
  | "board_limit"
  | "none_out"
  | "starter"
  | "milestone"
  | "drop"
  | "seasonal"
  | "familiar";

export interface CreatureEncounterRoll {
  appeared: boolean;
  reason: CreatureEncounterReason;
  creature?: CapturedMonsterConfig;
  charges?: number;
  isNew: boolean;
  /** lastTryAt after this roll: every try spent, hit or miss, so the lockout holds. */
  tries: Record<string, string>;
}

export function creatureAppearsNow(
  species: CapturedMonsterConfig,
  context: CreatureScene & { stopKind?: CreatureStopKind },
): boolean {
  const { timesOfDay, seasons, stops } = species.habitat;
  if (timesOfDay?.length && !timesOfDay.includes(context.timeOfDay)) return false;
  if (seasons?.length && !seasons.includes(context.season)) return false;
  if (stops?.length && context.stopKind && !stops.includes(context.stopKind)) return false;
  return true;
}

function sameLocalDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

/** Whether this drop or seasonal creature has a try available now (its lockout has passed). */
function tryAvailable(species: CapturedMonsterConfig, lastTryAt: string | undefined, nowIso: string): boolean {
  if (!lastTryAt) return true;
  if (species.source.kind === "seasonal") return !sameLocalDay(lastTryAt, nowIso);
  if (species.source.kind === "weekly_drop") return Date.parse(nowIso) - Date.parse(lastTryAt) >= WEEKLY_LOCKOUT_DAYS * DAY_MS;
  return false;
}

function found(
  creature: CapturedMonsterConfig,
  reason: CreatureEncounterReason,
  history: CreatureEncounterHistory,
  tries: Record<string, string>,
): CreatureEncounterRoll {
  return {
    appeared: true,
    reason,
    creature,
    charges: CHARGES_BY_RARITY[creature.rarity],
    isNew: !history.caughtIds.includes(creature.id),
    tries,
  };
}

export function rollCreatureEncounter(input: {
  plannerPlaced: boolean;
  stopKind: CreatureStopKind;
  scene: CreatureScene;
  nowIso: string;
  history: CreatureEncounterHistory;
  roll?: () => number;
  catalog?: readonly CapturedMonsterConfig[];
}): CreatureEncounterRoll {
  const roll = input.roll ?? Math.random;
  const catalog = input.catalog ?? CREATURE_CATALOG;
  const { history } = input;
  const tries: Record<string, string> = { ...history.lastTryAt };
  const nothing = (reason: CreatureEncounterReason): CreatureEncounterRoll => ({ appeared: false, reason, isNew: false, tries });
  if (!input.plannerPlaced) return nothing("not_placed");
  if (history.encountersThisBoard >= ENCOUNTERS_PER_BOARD) return nothing("board_limit");
  const context = { ...input.scene, stopKind: input.stopKind };
  const uncaught = catalog.filter((species) => !history.caughtIds.includes(species.id));

  const starter = uncaught.find((species) => species.source.kind === "starter");
  if (starter) return found(starter, "starter", history, tries);

  const earned = uncaught.find(
    (species) =>
      species.source.kind === "milestone" &&
      history.boardsCompleted >= species.source.boards &&
      creatureAppearsNow(species, context),
  );
  if (earned) return found(earned, "milestone", history, tries);

  for (const species of uncaught) {
    const source = species.source;
    if (source.kind !== "weekly_drop" && source.kind !== "seasonal") continue;
    if (!creatureAppearsNow(species, context) || !tryAvailable(species, tries[species.id], input.nowIso)) continue;
    tries[species.id] = input.nowIso;
    if (roll() < source.chance) return found(species, source.kind === "seasonal" ? "seasonal" : "drop", history, tries);
  }

  const familiar = catalog.filter(
    (species) => history.caughtIds.includes(species.id) && creatureAppearsNow(species, context),
  );
  if (!familiar.length) return nothing("none_out");
  const pick = familiar[Math.min(familiar.length - 1, Math.floor(roll() * familiar.length))];
  return found(pick, "familiar", history, tries);
}

export type CreatureDexStatus = "caught" | "seen" | "unknown";

export interface CreatureDexEntry {
  species: CapturedMonsterConfig;
  status: CreatureDexStatus;
  displayName: string;
  /** Where and when to look. */
  where: string;
  /** What is left to do: the measured goal (tries this week, boards to go, season). */
  goal: string;
  outNow: boolean;
}

const SEASON_NAME: Record<SparkOrbSeason, string> = {
  spring: "in spring",
  summer: "in summer",
  autumn: "in autumn",
  halloween: "at Halloween",
  holiday: "for the holidays",
  winter: "in winter",
};

function goalFor(species: CapturedMonsterConfig, history: CreatureEncounterHistory, nowIso: string, scene: CreatureScene): string {
  if (history.caughtIds.includes(species.id)) return "Caught";
  const source = species.source;
  switch (source.kind) {
    case "starter":
      return "Your first friend";
    case "shop":
      return "In the pet shop on your farm";
    case "milestone":
      return `Guaranteed after ${source.boards} boards: ${Math.min(history.boardsCompleted, source.boards)} of ${source.boards} boards`;
    case "weekly_drop": {
      const last = history.lastTryAt[species.id];
      if (!last || tryAvailable(species, last, nowIso)) return "1 try this week";
      const waitDays = Math.ceil((Date.parse(last) + WEEKLY_LOCKOUT_DAYS * DAY_MS - Date.parse(nowIso)) / DAY_MS);
      return `Next try in ${waitDays} day${waitDays === 1 ? "" : "s"}`;
    }
    case "seasonal": {
      const seasons = species.habitat.seasons ?? [];
      if (!seasons.length || seasons.includes(scene.season)) return "In season now · 1 try a day";
      return `Back ${SEASON_NAME[seasons[seasons.length - 1]]}`;
    }
    default: {
      const exhaustive: never = source;
      return exhaustive;
    }
  }
}

export function creatureDexView(input: {
  history: CreatureEncounterHistory;
  scene: CreatureScene;
  nowIso: string;
  catalog?: readonly CapturedMonsterConfig[];
}): { entries: CreatureDexEntry[]; caught: number; seen: number; total: number } {
  const catalog = input.catalog ?? CREATURE_CATALOG;
  const { history } = input;
  const entries = catalog.map((species): CreatureDexEntry => {
    const status: CreatureDexStatus = history.caughtIds.includes(species.id)
      ? "caught"
      : history.seenIds.includes(species.id)
        ? "seen"
        : "unknown";
    return {
      species,
      status,
      displayName: status === "unknown" ? "???" : species.speciesName,
      where: species.habitat.hint,
      goal: goalFor(species, history, input.nowIso, input.scene),
      outNow: creatureAppearsNow(species, input.scene),
    };
  });
  return {
    entries,
    caught: entries.filter((entry) => entry.status === "caught").length,
    seen: entries.filter((entry) => entry.status !== "unknown").length,
    total: entries.length,
  };
}

/**
 * The shake catch (owner, 2026-11-08), like a claw machine: the result is decided the moment the orb lands,
 * and the shakes play it out (three shakes and a click, or a break-free after one or two). Rarer creatures
 * break free more often; a Perfect throw adds a little. Each catch uses fixed odds: no pity. Drafts to tune.
 */
export const CATCH_RATE_BY_RARITY: Record<RewardRarity, number> = { common: 0.9, rare: 0.65, epic: 0.45, legendary: 0.25 };
export const PERFECT_THROW_BONUS = 0.1;

export function decideCatch(input: {
  rarity: RewardRarity;
  hitQuality: "direct" | "near" | "wide" | undefined;
  roll?: () => number;
}): { caught: boolean; shakes: 1 | 2 | 3; chance: number } {
  const roll = input.roll ?? Math.random;
  const chance = Math.min(1, CATCH_RATE_BY_RARITY[input.rarity] + (input.hitQuality === "direct" ? PERFECT_THROW_BONUS : 0));
  if (roll() < chance) return { caught: true, shakes: 3, chance };
  return { caught: false, shakes: roll() < 0.5 ? 1 : 2, chance };
}

/**
 * A drill (owner, 2026-11-11): the Planner may set how many answered questions a catch should take, so an
 * encounter becomes repeated practice masked as a game. The plan is capped, so a drill never runs forever (Law 2).
 */
export const MAX_DRILL_ROUNDS = 12;
export const DRILL_GRACE_ROUNDS = 2;

/**
 * The skill throw (owner, 2026-12-02: "the kids complain it's too easy"). Skill first, a little luck on top:
 * where the orb lands on the moving creature sets the odds, the dice only break close calls, and a miss sails
 * past. Distances are world units from the creature's centre when the orb arrives. Drafts to tune with the kids.
 */
export type ThrowHit = "miss" | "graze" | "hit" | "perfect";
export const THROW_HIT_RADII = { perfect: 0.22, hit: 0.55, graze: 0.95 } as const;
export const SKILL_CATCH_RATE: Record<Exclude<ThrowHit, "miss">, number> = { graze: 0.33, hit: 0.66, perfect: 0.95 };

/** The helping hand: after misses in a row the creature slows and the target widens, then the orb homes in. */
export interface ThrowAssist {
  radiusScale: number;
  speedScale: number;
  homing: boolean;
}
export const MISSES_BEFORE_HELP = 2;
export const MISSES_BEFORE_HOMING = 4;

export function assistFor(missesInARow: number): ThrowAssist {
  if (missesInARow >= MISSES_BEFORE_HOMING) return { radiusScale: 1.5, speedScale: 0.5, homing: true };
  if (missesInARow >= MISSES_BEFORE_HELP) return { radiusScale: 1.5, speedScale: 0.5, homing: false };
  return { radiusScale: 1, speedScale: 1, homing: false };
}

const HIT_ORDER: ThrowHit[] = ["miss", "graze", "hit", "perfect"];

export function judgeThrow(input: { distance: number; golden?: boolean; assist?: ThrowAssist }): ThrowHit {
  const scale = input.assist?.radiusScale ?? 1;
  const judged: ThrowHit = input.assist?.homing
    ? "hit"
    : input.distance <= THROW_HIT_RADII.perfect * scale
      ? "perfect"
      : input.distance <= THROW_HIT_RADII.hit * scale
        ? "hit"
        : input.distance <= THROW_HIT_RADII.graze * scale
          ? "graze"
          : "miss";
  // A golden orb (answered on the beat) flies truer: one step up for any contact.
  if (!input.golden || judged === "miss") return judged;
  return HIT_ORDER[Math.min(HIT_ORDER.length - 1, HIT_ORDER.indexOf(judged) + 1)];
}

/**
 * The catch for one throw. `round` counts throws that touched the creature (a miss is not a round). In a drill,
 * break-frees before the planned round stay scheduled (the shakes build toward it); from it the throw's own odds
 * apply; two rounds past it any contact catches.
 */
export function decideSkillCatch(input: {
  hit: ThrowHit;
  round: number;
  plannedRounds?: number;
  roll?: () => number;
}): { caught: boolean; shakes: 1 | 2 | 3; chance: number; scheduled: boolean; missed: boolean } {
  if (input.hit === "miss") return { caught: false, shakes: 1, chance: 0, scheduled: false, missed: true };
  const roll = input.roll ?? Math.random;
  if (input.plannedRounds !== undefined) {
    const planned = Math.max(1, Math.min(MAX_DRILL_ROUNDS, Math.floor(input.plannedRounds)));
    if (input.round < planned) return { caught: false, shakes: input.round >= planned - 1 ? 2 : 1, chance: 0, scheduled: true, missed: false };
    if (input.round >= planned + DRILL_GRACE_ROUNDS) return { caught: true, shakes: 3, chance: 1, scheduled: false, missed: false };
  }
  const chance = SKILL_CATCH_RATE[input.hit];
  if (roll() < chance) return { caught: true, shakes: 3, chance, scheduled: false, missed: false };
  return { caught: false, shakes: roll() < 0.5 ? 1 : 2, chance, scheduled: false, missed: false };
}

/** How each creature roams while she aims: rarer ones roam wider and faster (difficulty from the creature, not the dice). */
export const CREATURE_MOVES: Record<RewardRarity, { range: number; speed: number }> = {
  common: { range: 0.9, speed: 0.55 },
  rare: { range: 1.3, speed: 0.8 },
  epic: { range: 1.7, speed: 1.05 },
  legendary: { range: 2.1, speed: 1.3 },
};

/** Where the creature is at motion-time t, as an offset from its home: two mixed waves, so it is learnable but not a metronome. */
export function creatureDrift(rarity: RewardRarity, t: number): { x: number; y: number } {
  const { range, speed } = CREATURE_MOVES[rarity];
  return {
    x: range * (0.7 * Math.sin(speed * t) + 0.3 * Math.sin(2.3 * speed * t + 1.1)),
    y: range * 0.12 * Math.sin(1.7 * speed * t + 0.4),
  };
}

/**
 * The egg (owner, 2026-11-11): practice catches the creature, mastery hatches it. A caught creature arrives
 * as an egg holding the items she drilled; each item is proven only by an unassisted right answer on a later
 * day than the drill, so the hatch means she kept it, not that she just saw it.
 */
export interface CreatureEgg {
  itemIds: string[];
  drilledOn: string;
  proven: string[];
}

export function proveEggItem(
  egg: CreatureEgg,
  check: { itemId: string; right: boolean; hinted: boolean; on: string },
): { egg: CreatureEgg; counted: boolean; reason: "proven" | "already" | "not-an-egg-item" | "same-day" | "hinted" | "not-yet" } {
  if (!egg.itemIds.includes(check.itemId)) return { egg, counted: false, reason: "not-an-egg-item" };
  if (egg.proven.includes(check.itemId)) return { egg, counted: false, reason: "already" };
  if (check.on <= egg.drilledOn) return { egg, counted: false, reason: "same-day" };
  if (check.hinted) return { egg, counted: false, reason: "hinted" };
  if (!check.right) return { egg, counted: false, reason: "not-yet" };
  return { egg: { ...egg, proven: [...egg.proven, check.itemId] }, counted: true, reason: "proven" };
}

export function eggReadyToHatch(egg: CreatureEgg): boolean {
  return egg.itemIds.length > 0 && egg.itemIds.every((id) => egg.proven.includes(id));
}
