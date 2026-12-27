import { describe, expect, it } from "vitest";
import { CREATURE_CATALOG, LUMIPUFF_MONSTER } from "../../../src/shared/capturedMonsterCatalog";
import {
  CATCH_RATE_BY_RARITY,
  MAX_DRILL_ROUNDS,
  DRILL_GRACE_ROUNDS,
  CREATURE_MOVES,
  SKILL_CATCH_RATE,
  THROW_HIT_RADII,
  assistFor,
  creatureDrift,
  decideSkillCatch,
  judgeThrow,
  eggReadyToHatch,
  proveEggItem,
  CHARGES_BY_RARITY,
  PERFECT_THROW_BONUS,
  decideCatch,
  ENCOUNTERS_PER_BOARD,
  WEEKLY_LOCKOUT_DAYS,
  creatureAppearsNow,
  creatureDexView,
  rollCreatureEncounter,
  type CreatureEncounterHistory,
} from "../../../src/shared/creatureEncounters";

const AUTUMN_NIGHT = { season: "autumn" as const, timeOfDay: "night" as const };
const now = "2026-11-08T21:00:00.000Z";
const daysAgo = (days: number) => new Date(Date.parse(now) - days * 86_400_000).toISOString();
const seq = (...values: number[]) => {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
};
const history = (overrides: Partial<CreatureEncounterHistory> = {}): CreatureEncounterHistory => ({
  seenIds: ["lumipuff"],
  caughtIds: ["lumipuff"],
  boardsCompleted: 2,
  encountersThisBoard: 0,
  lastTryAt: {},
  ...overrides,
});
const speciesOf = (id: string) => CREATURE_CATALOG.find((species) => species.id === id)!;

describe("creature catalog (WoW model)", () => {
  it("numbers every species, uses the economy's rarity ladder, and says how each one is found", () => {
    expect(CREATURE_CATALOG[0]).toBe(LUMIPUFF_MONSTER);
    expect(LUMIPUFF_MONSTER.source.kind).toBe("starter");
    CREATURE_CATALOG.forEach((species, index) => {
      expect(species.dexNumber).toBe(index + 1);
      expect(["common", "rare", "epic", "legendary"]).toContain(species.rarity);
      expect(["starter", "milestone", "weekly_drop", "seasonal", "shop"]).toContain(species.source.kind);
    });
    expect(speciesOf("dewbun").source).toMatchObject({ kind: "milestone" });
    expect(speciesOf("pumpkit").source).toMatchObject({ kind: "seasonal" });
    expect(speciesOf("starwhal").source).toMatchObject({ kind: "weekly_drop" });
  });
});

describe("rollCreatureEncounter: the Planner chooses the moment, code keeps it scarce", () => {
  it("nothing appears unless the Planner placed an encounter, and never twice on one board", () => {
    expect(rollCreatureEncounter({ plannerPlaced: false, stopKind: "common", scene: AUTUMN_NIGHT, nowIso: now, history: history() })).toMatchObject({ appeared: false, reason: "not_placed" });
    const full = history({ encountersThisBoard: ENCOUNTERS_PER_BOARD });
    expect(rollCreatureEncounter({ plannerPlaced: true, stopKind: "legendary", scene: AUTUMN_NIGHT, nowIso: now, history: full })).toMatchObject({ appeared: false, reason: "board_limit" });
  });

  it("her first encounter is always the starter, Lumipuff", () => {
    const result = rollCreatureEncounter({ plannerPlaced: true, stopKind: "common", scene: AUTUMN_NIGHT, nowIso: now, history: history({ seenIds: [], caughtIds: [] }) });
    expect(result).toMatchObject({ appeared: true, reason: "starter", isNew: true });
    expect(result.creature?.id).toBe("lumipuff");
    expect(result.charges).toBe(CHARGES_BY_RARITY.common);
  });

  it("a milestone creature is guaranteed once she has finished enough boards (effort, not luck)", () => {
    const dewbun = speciesOf("dewbun");
    if (dewbun.source.kind !== "milestone") throw Error("expected a milestone creature");
    const spring = { season: "spring" as const, timeOfDay: "day" as const };
    const early = rollCreatureEncounter({ plannerPlaced: true, stopKind: "common", scene: spring, nowIso: now, history: history({ boardsCompleted: dewbun.source.boards - 1 }), roll: seq(0.99) });
    expect(early.creature?.id).not.toBe("dewbun");
    const earned = rollCreatureEncounter({ plannerPlaced: true, stopKind: "common", scene: spring, nowIso: now, history: history({ boardsCompleted: dewbun.source.boards }), roll: seq(0.99) });
    expect(earned).toMatchObject({ appeared: true, reason: "milestone", isNew: true });
    expect(earned.creature?.id).toBe("dewbun");
  });

  it("a weekly drop gets one try a week: a miss uses the try, and the next one waits for the lockout", () => {
    const missed = rollCreatureEncounter({ plannerPlaced: true, stopKind: "legendary", scene: AUTUMN_NIGHT, nowIso: now, history: history(), roll: () => 0.999 });
    expect(missed.appeared).toBe(true);
    expect(missed.reason).toBe("familiar");
    expect(missed.isNew).toBe(false);
    expect(missed.tries.starwhal).toBe(now);
    expect(missed.tries.glowmoth).toBe(now);

    const lockedOut = rollCreatureEncounter({
      plannerPlaced: true, stopKind: "legendary", scene: AUTUMN_NIGHT, nowIso: now,
      history: history({ lastTryAt: { starwhal: daysAgo(WEEKLY_LOCKOUT_DAYS - 1), glowmoth: daysAgo(1), emberleaf: daysAgo(1) } }),
      roll: () => 0,
    });
    expect(lockedOut.creature?.id).not.toBe("starwhal");
    expect(lockedOut.reason).toBe("familiar");

    const freshWeek = rollCreatureEncounter({
      plannerPlaced: true, stopKind: "legendary", scene: AUTUMN_NIGHT, nowIso: now,
      history: history({ lastTryAt: { starwhal: daysAgo(WEEKLY_LOCKOUT_DAYS), glowmoth: daysAgo(1), emberleaf: daysAgo(1) } }),
      roll: () => 0,
    });
    expect(freshWeek).toMatchObject({ appeared: true, reason: "drop", isNew: true });
    expect(freshWeek.creature?.id).toBe("starwhal");
  });

  it("a seasonal creature only appears in its season, with one try a day", () => {
    const july = rollCreatureEncounter({ plannerPlaced: true, stopKind: "common", scene: { season: "summer", timeOfDay: "day" }, nowIso: now, history: history(), roll: () => 0 });
    expect(july.creature?.id).not.toBe("pumpkit");
    const halloween = { season: "halloween" as const, timeOfDay: "day" as const };
    const caught = rollCreatureEncounter({
      plannerPlaced: true, stopKind: "common", scene: halloween, nowIso: now,
      history: history({ lastTryAt: { emberleaf: daysAgo(1) } }),
      roll: () => 0,
    });
    expect(caught.creature?.id).toBe("pumpkit");
    expect(caught.reason).toBe("seasonal");
    const sameDay = rollCreatureEncounter({
      plannerPlaced: true, stopKind: "common", scene: halloween, nowIso: now,
      history: history({ lastTryAt: { pumpkit: now, emberleaf: now } }),
      roll: () => 0,
    });
    expect(sameDay.creature?.id).not.toBe("pumpkit");
  });

  it("familiar encounters only bring creatures she has caught that are out right now", () => {
    for (let index = 0; index < 20; index += 1) {
      const result = rollCreatureEncounter({
        plannerPlaced: true, stopKind: "common", scene: AUTUMN_NIGHT, nowIso: now,
        history: history({ caughtIds: ["lumipuff", "glowmoth"], seenIds: ["lumipuff", "glowmoth"], lastTryAt: { emberleaf: now, starwhal: now } }),
        roll: () => index / 20,
      });
      expect(["lumipuff", "glowmoth"]).toContain(result.creature?.id);
      expect(creatureAppearsNow(result.creature!, { ...AUTUMN_NIGHT, stopKind: "common" })).toBe(true);
    }
  });
});

describe("creatureDexView: every creature is a goal she can measure", () => {
  it("shows caught, seen and ??? entries, with how each is found and what is left to do", () => {
    const view = creatureDexView({
      history: history({ seenIds: ["lumipuff", "glowmoth"], caughtIds: ["lumipuff"], boardsCompleted: 3, lastTryAt: { glowmoth: daysAgo(2) } }),
      scene: AUTUMN_NIGHT,
      nowIso: now,
    });
    expect(view.entries).toHaveLength(CREATURE_CATALOG.length);
    expect(view.caught).toBe(1);
    const byId = Object.fromEntries(view.entries.map((entry) => [entry.species.id, entry]));
    expect(byId.lumipuff.status).toBe("caught");
    expect(byId.glowmoth.status).toBe("seen");
    expect(byId.frostkit.displayName).toBe("???");
    expect(byId.dewbun.goal).toMatch(/3 of 5 boards/);
    expect(byId.glowmoth.goal).toMatch(/Next try in 5 days/);
    expect(byId.starwhal.goal).toMatch(/1 try this week/);
    expect(byId.pumpkit.goal).toMatch(/Halloween/);
    view.entries.forEach((entry) => expect(entry.where.length).toBeGreaterThan(0));
  });

  it("flags who is out right now", () => {
    const night = creatureDexView({ history: history(), scene: AUTUMN_NIGHT, nowIso: now });
    const day = creatureDexView({ history: history(), scene: { season: "autumn", timeOfDay: "day" }, nowIso: now });
    expect(night.entries.find((entry) => entry.species.id === "glowmoth")!.outNow).toBe(true);
    expect(day.entries.find((entry) => entry.species.id === "glowmoth")!.outNow).toBe(false);
  });
});

// Owner, 2026-11-08: like a claw machine, the result is decided when the orb lands; the shakes play it out.
describe("decideCatch: the shake catch", () => {
  it("rarer creatures break free more often; a Perfect throw helps a little; no pity", () => {
    expect(CATCH_RATE_BY_RARITY.common).toBeGreaterThan(CATCH_RATE_BY_RARITY.rare);
    expect(CATCH_RATE_BY_RARITY.rare).toBeGreaterThan(CATCH_RATE_BY_RARITY.epic);
    expect(CATCH_RATE_BY_RARITY.epic).toBeGreaterThan(CATCH_RATE_BY_RARITY.legendary);
    const chance = CATCH_RATE_BY_RARITY.rare;
    expect(decideCatch({ rarity: "rare", hitQuality: "near", roll: seq(chance - 0.01) })).toMatchObject({ caught: true, shakes: 3 });
    expect(decideCatch({ rarity: "rare", hitQuality: "near", roll: seq(chance + 0.01, 0.2) })).toMatchObject({ caught: false, shakes: 1 });
    expect(decideCatch({ rarity: "rare", hitQuality: "near", roll: seq(chance + 0.01, 0.8) })).toMatchObject({ caught: false, shakes: 2 });
    expect(decideCatch({ rarity: "rare", hitQuality: "direct", roll: seq(chance + PERFECT_THROW_BONUS - 0.01) }).caught).toBe(true);
  });
});

// Owner, 2026-12-02: the kids said Orb Catcher was too easy. Skill first, a little luck on top: where the orb
// lands decides the odds, the dice only break close calls, and a miss sails past.
describe("judgeThrow: where the orb landed", () => {
  it("dead center is perfect, close is a hit, the edge is a graze, past the edge is a miss", () => {
    expect(judgeThrow({ distance: 0 })).toBe("perfect");
    expect(judgeThrow({ distance: THROW_HIT_RADII.perfect + 0.01 })).toBe("hit");
    expect(judgeThrow({ distance: THROW_HIT_RADII.hit + 0.01 })).toBe("graze");
    expect(judgeThrow({ distance: THROW_HIT_RADII.graze + 0.01 })).toBe("miss");
  });

  it("a golden orb (answered on the beat) lifts a contact one step, but cannot rescue a miss", () => {
    expect(judgeThrow({ distance: THROW_HIT_RADII.hit + 0.01, golden: true })).toBe("hit");
    expect(judgeThrow({ distance: THROW_HIT_RADII.perfect + 0.01, golden: true })).toBe("perfect");
    expect(judgeThrow({ distance: THROW_HIT_RADII.graze + 0.01, golden: true })).toBe("miss");
  });
});

describe("decideSkillCatch: skill sets the odds", () => {
  it("a better throw catches more often; a miss never shakes", () => {
    expect(SKILL_CATCH_RATE.perfect).toBeGreaterThan(SKILL_CATCH_RATE.hit);
    expect(SKILL_CATCH_RATE.hit).toBeGreaterThan(SKILL_CATCH_RATE.graze);
    expect(decideSkillCatch({ hit: "hit", round: 1, roll: seq(SKILL_CATCH_RATE.hit - 0.01) })).toMatchObject({ caught: true, shakes: 3, missed: false });
    expect(decideSkillCatch({ hit: "graze", round: 1, roll: seq(SKILL_CATCH_RATE.hit - 0.01, 0.2) })).toMatchObject({ caught: false, shakes: 1 });
    expect(decideSkillCatch({ hit: "miss", round: 1, roll: () => 0 })).toMatchObject({ caught: false, missed: true });
  });

  it("in a drill, break-frees before the planned round stay scheduled, with the shakes building", () => {
    expect(decideSkillCatch({ hit: "perfect", round: 1, plannedRounds: 4, roll: () => 0 })).toMatchObject({ caught: false, shakes: 1, scheduled: true });
    expect(decideSkillCatch({ hit: "perfect", round: 3, plannedRounds: 4, roll: () => 0 })).toMatchObject({ caught: false, shakes: 2, scheduled: true });
    expect(decideSkillCatch({ hit: "graze", round: 4, plannedRounds: 4, roll: () => 0.9 }).caught).toBe(false);
    expect(decideSkillCatch({ hit: "perfect", round: 4, plannedRounds: 4, roll: () => 0.9 }).caught).toBe(true);
  });

  it("never runs forever: any contact two rounds past the plan is caught, and the plan is capped", () => {
    expect(decideSkillCatch({ hit: "graze", round: 4 + DRILL_GRACE_ROUNDS, plannedRounds: 4, roll: () => 0.999 })).toMatchObject({ caught: true, shakes: 3 });
    expect(decideSkillCatch({ hit: "graze", round: MAX_DRILL_ROUNDS + DRILL_GRACE_ROUNDS, plannedRounds: 99, roll: () => 0.999 }).caught).toBe(true);
  });
});

describe("assistFor: a helping hand after misses in a row", () => {
  it("two misses in a row slow the creature and widen the target; four make the orb home in", () => {
    expect(assistFor(0)).toEqual({ radiusScale: 1, speedScale: 1, homing: false });
    expect(assistFor(1)).toEqual({ radiusScale: 1, speedScale: 1, homing: false });
    expect(assistFor(2).radiusScale).toBeGreaterThan(1);
    expect(assistFor(2).speedScale).toBeLessThan(1);
    expect(assistFor(2).homing).toBe(false);
    expect(assistFor(4).homing).toBe(true);
  });

  it("Law 2: with the helping hand, misses in a row stop at four whatever she does", () => {
    let missesInARow = 0;
    let throwsTaken = 0;
    // She throws as wide as possible every time.
    while (throwsTaken < 10) {
      throwsTaken += 1;
      const hit = judgeThrow({ distance: 99, assist: assistFor(missesInARow) });
      if (hit !== "miss") break;
      missesInARow += 1;
    }
    expect(missesInARow).toBe(4);
    expect(throwsTaken).toBe(5);
  });

  it("a wider target turns a near miss into a graze", () => {
    expect(judgeThrow({ distance: THROW_HIT_RADII.graze + 0.1 })).toBe("miss");
    expect(judgeThrow({ distance: THROW_HIT_RADII.graze + 0.1, assist: assistFor(2) })).toBe("graze");
  });
});

describe("creatureDrift: the creature moves, rarer ones more", () => {
  it("stays inside its range and rarer creatures roam wider and faster", () => {
    for (const rarity of ["common", "rare", "epic", "legendary"] as const) {
      for (let t = 0; t < 30; t += 0.37) expect(Math.abs(creatureDrift(rarity, t).x)).toBeLessThanOrEqual(CREATURE_MOVES[rarity].range + 1e-9);
    }
    expect(CREATURE_MOVES.legendary.range).toBeGreaterThan(CREATURE_MOVES.common.range);
    expect(CREATURE_MOVES.legendary.speed).toBeGreaterThan(CREATURE_MOVES.common.speed);
  });

  it("actually moves (not a statue) and is the same at the same moment", () => {
    expect(Math.abs(creatureDrift("common", 1.5).x - creatureDrift("common", 0).x)).toBeGreaterThan(0.2);
    expect(creatureDrift("rare", 2)).toEqual(creatureDrift("rare", 2));
  });
});

describe("creature egg: mastery hatches it", () => {
  const egg = { itemIds: ["s:carnival", "s:pardon"], drilledOn: "2026-11-11", proven: [] as string[] };

  it("counts only an unassisted right answer on a later day", () => {
    expect(proveEggItem(egg, { itemId: "s:carnival", right: true, hinted: false, on: "2026-11-11" }).reason).toBe("same-day");
    expect(proveEggItem(egg, { itemId: "s:carnival", right: true, hinted: true, on: "2026-11-12" }).reason).toBe("hinted");
    expect(proveEggItem(egg, { itemId: "s:carnival", right: false, hinted: false, on: "2026-11-12" }).reason).toBe("not-yet");
    expect(proveEggItem(egg, { itemId: "s:other", right: true, hinted: false, on: "2026-11-12" }).reason).toBe("not-an-egg-item");
    const first = proveEggItem(egg, { itemId: "s:carnival", right: true, hinted: false, on: "2026-11-12" });
    expect(first.counted).toBe(true);
    expect(proveEggItem(first.egg, { itemId: "s:carnival", right: true, hinted: false, on: "2026-11-13" }).reason).toBe("already");
  });

  it("hatches only when every drilled item is proven", () => {
    const one = proveEggItem(egg, { itemId: "s:carnival", right: true, hinted: false, on: "2026-11-12" }).egg;
    expect(eggReadyToHatch(one)).toBe(false);
    const both = proveEggItem(one, { itemId: "s:pardon", right: true, hinted: false, on: "2026-11-12" }).egg;
    expect(eggReadyToHatch(both)).toBe(true);
    expect(eggReadyToHatch({ ...egg, itemIds: [] })).toBe(false);
  });
});
