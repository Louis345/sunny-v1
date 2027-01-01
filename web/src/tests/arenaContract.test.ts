import { describe, expect, it, vi } from "vitest";
import { playShow, resolveShowSlot, runEvent, type ArenaApi, type ArenaEvent, type ArenaShow } from "../components/arena/contract";
import { asContestant, boardUrlFromFaceOff, faceOffUrl, hallwayMayAskForFaceOff, verdictBody } from "../components/arena/faceOffEntry";

/**
 * The Arena's contract (companion swap). A round can only act through ArenaApi, and rounds, shows and looks are data
 * files, so adding a round is adding a file. These tests fail if a round reaches around the contract or a data file
 * names something that does not exist.
 */
const events = new Map(Object.values(import.meta.glob<ArenaEvent>("../components/arena/events/*.json", { eager: true, import: "default" })).map((event) => [event.id, event]));
const shows = Object.values(import.meta.glob<ArenaShow>("../components/arena/shows/*.json", { eager: true, import: "default" }));
const api = (over: Partial<ArenaApi> = {}): ArenaApi => ({ sayBoth: vi.fn(async () => true), act: vi.fn(), race: vi.fn(async () => null), ask: vi.fn(async () => "a question"), wait: vi.fn(async () => {}), ...over });
const talk: ArenaEvent = { id: "t", kind: "talk", icon: "x", name: "Talk", serves: "relationship", moment: "why" };

describe("a round acts only through the Arena", () => {
  it("a talk round has both speak and leaves the star to her", async () => {
    const arena = api();
    expect(await runEvent(talk, arena, 0)).toBeNull();
    expect(arena.sayBoth).toHaveBeenCalledWith("L", "why", {});
    expect(await runEvent(talk, api(), 1)).toBeNull();
  });

  it("alternates who speaks first", async () => {
    const arena = api(); await runEvent(talk, arena, 1);
    expect(arena.sayBoth).toHaveBeenCalledWith("R", "why", {});
  });

  it("is skipped, with no star, when nobody had anything to say", async () => {
    expect(await runEvent(talk, api({ sayBoth: vi.fn(async () => false) }), 0)).toBe("skip");
  });

  it("her question round carries her own words, and is skipped when she asked nothing", async () => {
    const question: ArenaEvent = { ...talk, moment: "answer", asksHer: true }, arena = api();
    await runEvent(question, arena, 0);
    expect(arena.sayBoth).toHaveBeenCalledWith("L", "answer", { question: "a question" });
    const silent = api({ ask: vi.fn(async () => "") });
    expect(await runEvent(question, silent, 0)).toBe("skip");
    expect(silent.sayBoth).not.toHaveBeenCalled();
  });

  it("a language round names its language", async () => {
    const arena = api(); await runEvent({ ...talk, moment: "language", language: "ja" }, arena, 0);
    expect(arena.sayBoth).toHaveBeenCalledWith("L", "language", { language: "ja" });
  });

  it("a performance has both act, then stand again", async () => {
    const arena = api();
    expect(await runEvent({ id: "d", kind: "perform", icon: "x", name: "Dance", serves: "reward", clip: "dance", seconds: 3 }, arena, 0)).toBeNull();
    expect(vi.mocked(arena.act).mock.calls).toEqual([["L", "dance"], ["R", "dance"], ["L", "idle_stand"], ["R", "idle_stand"]]);
  });

  it("a race takes its own winner, and too close to call is hers to decide", async () => {
    const race: ArenaEvent = { id: "p", kind: "race", icon: "x", name: "Race", serves: "reward" };
    expect(await runEvent(race, api({ race: vi.fn(async () => "R" as const) }), 0)).toBe("R");
    expect(await runEvent(race, api(), 0)).toBeNull();
  });
});

describe("who chooses each round", () => {
  const pick = { her: vi.fn(async (pool: ArenaEvent[]) => pool[1] ?? pool[0]), chance: vi.fn(async (pool: ArenaEvent[]) => pool[0]) };
  const pool = ["japanese", "dance-off", "swim-race"];

  it("a fixed round and the Planner's round are the show's", async () => {
    expect(await resolveShowSlot("why-pick-me", events, new Set(), pick)).toMatchObject({ event: { id: "why-pick-me" }, chosenBy: "the show" });
    expect(await resolveShowSlot({ slot: "planner", event: "teach-me" }, events, new Set(), pick)).toMatchObject({ event: { id: "teach-me" }, chosenBy: "the Planner" });
  });

  it("she picks from the cards, chance draws the mystery, and a round is never played twice", async () => {
    expect(await resolveShowSlot({ slot: "her", from: pool }, events, new Set(), pick)).toMatchObject({ event: { id: "dance-off" }, chosenBy: "her" });
    expect(await resolveShowSlot({ slot: "mystery", from: pool }, events, new Set(["japanese"]), pick)).toMatchObject({ event: { id: "dance-off" }, chosenBy: "chance" });
    expect(await resolveShowSlot({ slot: "her", from: pool }, events, new Set(pool), pick)).toBeNull();
    expect(await resolveShowSlot("why-pick-me", events, new Set(["why-pick-me"]), pick)).toBeNull();
  });
});

// 2026-12-22: the show stopped at three stars, so a child's battle ended before the round where she asks her own
// question. The log showed a finished show; nothing said a round was never reached. Now every round is played, then she
// asks about herself until one companion has filled her five stars.
describe("every round, then her questions, until five stars", () => {
  const fun = ["japanese", "dance-off", "swim-race"];
  const show: ArenaShow = { id: "s", name: "S", events: ["why-pick-me", { slot: "planner", event: "teach-me" }, { slot: "her", from: fun }, { slot: "her", from: fun }, { slot: "mystery", from: fun }], finale: "who-knows-me", starsToWin: 5, opening: false, closing: false };
  const stage = (stars: string, over: Partial<ArenaApi> = {}) => {
    const begun: string[] = [], arena = api({ race: vi.fn(async () => null), ...over }); let given = 0;
    const judge = vi.fn(async () => (stars[given++] ?? "L") as "L" | "R");
    const pick = { her: vi.fn(async (pool: ArenaEvent[]) => pool[0]), chance: vi.fn(async (pool: ArenaEvent[]) => pool[0]) };
    return { begun, arena, judge, pick, hooks: { api: arena, pick, judge, begin: async (event: ArenaEvent) => { begun.push(event.id); }, star: vi.fn(async () => {}), ended: vi.fn(), finale: vi.fn(async () => {}) } };
  };

  it("plays all five rounds once, then asks until one has five", async () => {
    const run = stage("LRLRLRLRL");
    expect(await playShow(show, events, run.hooks)).toEqual({ L: 5, R: 4 });
    expect([...run.begun.slice(0, 5)].sort()).toEqual(["dance-off", "japanese", "swim-race", "teach-me", "why-pick-me"]);
    expect(run.begun.slice(5)).toEqual(Array(4).fill("who-knows-me"));
  });

  it("she picks the order of the fun rounds, and the last one left needs no pick", async () => {
    const run = stage("LRLRLLL"); await playShow(show, events, run.hooks);
    expect(run.pick.her).toHaveBeenCalledTimes(2);
    expect(run.pick.chance).not.toHaveBeenCalled();
  });

  it("the one who is behind can still win on her questions", async () => {
    expect(await playShow(show, events, stage("LLLLRRRRR").hooks)).toEqual({ L: 4, R: 5 });
  });

  it("five stars from the rounds alone: she still asks one question, and no star is given that cannot count", async () => {
    const run = stage("LLLLL");
    expect(await playShow(show, events, run.hooks)).toEqual({ L: 5, R: 0 });
    expect(run.arena.ask).toHaveBeenCalledTimes(1);
    expect(run.judge).toHaveBeenCalledTimes(5);
  });

  it("ends when she has no more to ask", async () => {
    const run = stage("LLRLRR", { ask: vi.fn(async () => "").mockResolvedValueOnce("What do I love?") });
    expect(await playShow(show, events, run.hooks)).toEqual({ L: 3, R: 3 });
  });

  // 2026-12-22: only the final stars were kept, so nobody could see afterwards which round won it or what she asked.
  it("every round is reported once, with who chose it, who got the star and her own question", async () => {
    const run = stage("LRLRLRR", { ask: vi.fn(async () => "").mockResolvedValueOnce("What do I love?") });
    await playShow(show, events, run.hooks);
    const ended = vi.mocked(run.hooks.ended).mock.calls.map(([round]) => round);
    expect(ended).toHaveLength(7);
    expect(ended[0]).toMatchObject({ id: "why-pick-me", chosenBy: "the show", held: true, star: "L", decidedBy: "her", seconds: expect.any(Number) });
    expect(ended[2]).toMatchObject({ chosenBy: "her" });
    expect(ended[5]).toMatchObject({ id: "who-knows-me", question: "What do I love?", star: "R" });
    expect(ended[6]).toMatchObject({ id: "who-knows-me", held: false });
    expect(ended[6]).not.toHaveProperty("star");
  });

  it("the saved result names the companions, not the sides", () => {
    expect(verdictBody({ offerId: "o", currentId: "elli", challengerId: "hikari" }, { stage: "sunny-garden", winner: "R", stars: { L: 1, R: 5 }, seconds: 300, rounds: [{ id: "swim-race", chosenBy: "her", held: true, star: "R", decidedBy: "race", seconds: 20 }, { id: "teach-me", chosenBy: "the Planner", held: false, seconds: 3 }] }))
      .toEqual({ stage: "sunny-garden", offerId: "o", challengerId: "hikari", winnerId: "hikari", stars: { current: 1, challenger: 5 }, seconds: 300, rounds: [{ id: "swim-race", chosenBy: "her", held: true, star: "challenger", decidedBy: "race", seconds: 20 }, { id: "teach-me", chosenBy: "the Planner", held: false, seconds: 3 }] });
  });

  it("the stage knows when she is judging her own question, so she can tell them the answer", async () => {
    const run = stage("LRLRLL"); await playShow(show, events, run.hooks);
    expect(run.judge.mock.calls[0]).toEqual([undefined]);
    expect(run.judge.mock.calls.at(-1)).toEqual(["a question"]);
  });

  it("never asks forever, even when no answer brings a star", async () => {
    const run = stage("LR", { race: vi.fn(async () => "R" as const) }), limit = 9;
    await playShow({ ...show, events: [], starsToWin: 5 }, events, { ...run.hooks, judge: async () => (run.begun.length % 2 ? "L" : "R") });
    expect(run.begun.length).toBeLessThanOrEqual(limit);
  });
});

describe("the data files", () => {
  it("every round says what it is for, and there is one race", () => {
    expect(events.size).toBeGreaterThan(0);
    for (const event of events.values()) {
      expect(event.serves.trim().length, event.id).toBeGreaterThan(8);
      expect(event.icon, event.id).toBeTruthy();
    }
    expect([...events.values()].filter((event) => event.kind === "race").map((event) => event.id)).toEqual(["swim-race"]);
  });

  it("every show names only rounds that exist, and has a learning round", () => {
    for (const show of shows) {
      const named = show.events.flatMap((slot) => (typeof slot === "string" ? [slot] : slot.slot === "planner" ? [slot.event] : slot.from));
      for (const id of named) expect(events.has(id), `${show.id}: ${id}`).toBe(true);
      expect(named.some((id) => events.get(id)?.serves.startsWith("learning")), show.id).toBe(true);
      expect(events.get(show.finale), show.id).toMatchObject({ kind: "talk", asksHer: true });
      expect(show.starsToWin, show.id).toBe(5);
      const fun = [...events.values()].filter((event) => event.id !== show.finale).map((event) => event.id);
      expect(show.events.length, `${show.id}: a place for every round`).toBe(fun.length);
      for (const id of fun) expect(named, `${show.id}: ${id} is played`).toContain(id);
    }
  });
});

describe("getting to the face-off and back", () => {
  it("keeps the child and the kiosk token both ways", () => {
    expect(faceOffUrl("Tester", "?child=tester&sunnyKioskToken=abc&x=1")).toBe("/face-off?child=tester&sunnyKioskToken=abc");
    expect(boardUrlFromFaceOff("?child=tester&sunnyKioskToken=abc")).toBe("/?child=tester&sunnyKioskToken=abc");
    expect(boardUrlFromFaceOff("")).toBeNull();
  });

  it("the hallway asks only when the door's own ceremony is not on screen, whether or not the door is open", () => {
    const calm = { inHallway: true, onWay: false, finale: false, chestShown: false, goalCardShown: false };
    expect(hallwayMayAskForFaceOff(calm)).toBe(true);
    for (const busy of [{ inHallway: false }, { onWay: true }, { finale: true }, { chestShown: true }, { goalCardShown: true }]) expect(hallwayMayAskForFaceOff({ ...calm, ...busy })).toBe(false);
  });

  it("gives every companion a stage colour and a dance", () => {
    expect(asContestant({ id: "elli", name: "Elli", body: "/companions/sample.vrm" }, 0)).toMatchObject({ dance: "silly_dancing" });
    expect(asContestant({ id: "someone-new", name: "New", body: "/x.vrm" }, 9).dance).toBe("salsa_dancing");
  });
});
