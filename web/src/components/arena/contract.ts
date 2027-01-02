/**
 * The Arena contract (companion swap). The Arena is its own world for a face-off between two companions. It owns the
 * world, the two companions, their voices, the stars and her judge seat. A round never touches those: it can only ask
 * for the few things in ArenaApi. Rounds, looks and shows are data files in this folder, found automatically, so
 * adding a round is adding a file.
 */
import type { ChartWearing } from "../../lib/wardrobeWallet";

export type SideId = "L" | "R";

/** A companion as the Arena needs her: who she is, her body and what she wears, her colour on the stage and how she celebrates a win. Her own dance is a file in dances/. */
export type Contestant = { id: string; name: string; body: string; wearing?: ChartWearing | null; win: string; color: number };

/** The moments of a round the server can hand a companion facts for (src/server/faceOffLines.ts). */
export type RoundMoment = "why" | "teach" | "language" | "answer";

/** The only things a round may ask the Arena to do. */
export type ArenaApi = {
  /** Both companions speak for themselves about the same moment, one after the other. False when neither had anything to say (the round cannot be held). */
  sayBoth(first: SideId, moment: RoundMoment, extra?: { language?: string; question?: string }): Promise<boolean>;
  /** This companion plays one of her animation clips. */
  act(side: SideId, clip: string): void;
  /** The two swim a race she can cheer in; resolves with the winner, or null when it was too close to call. */
  race(): Promise<SideId | null>;
  /** She asks her own question, out loud when the browser can hear her. Empty when she asked nothing. */
  ask(): Promise<string>;
  /** The child sends this companion on: resolves when she taps go. */
  go(side: SideId): Promise<void>;
  /** This companion dances her own dance, alone in the light, to her own music; resolves when it is over. */
  dance(side: SideId): Promise<void>;
};

/**
 * A round. Three kinds, all plain data:
 * - talk: each companion says her own words about a moment (the facts come from the server);
 * - dance: each dances her own dance when the child says go, one after the other, no words;
 * - race: the two swim; the first to the wall gets the star (swimRules.ts).
 * `serves` says what the round is for (Law 11): a learning round and a reward round are never confused.
 */
export type ArenaEvent =
  | { id: string; kind: "talk"; icon: string; name: string; serves: string; moment: RoundMoment; language?: string; asksHer?: boolean }
  | { id: string; kind: "dance"; icon: string; name: string; serves: string }
  | { id: string; kind: "race"; icon: string; name: string; serves: string };

/**
 * One place in a show. A plain id is a fixed round. "her": she picks from picture cards. "mystery": drawn by chance.
 * "planner": the round is fixed; what it is about comes from her chart on the server.
 */
export type ShowSlot = string | { slot: "her" | "mystery"; from: string[] } | { slot: "planner"; event: string };

/**
 * A show: every round once, one star each, then its finale: she asks questions about herself, one star each, until one
 * companion has filled `starsToWin`. At least one question is always asked (2026-12-22: a show that stopped early never
 * reached her questions).
 */
export type ArenaShow = { id: string; name: string; events: ShowSlot[]; finale: string; starsToWin: number; opening: boolean; closing: boolean };

/** One round as it went, for the record: "held: false" is a round nobody could play, or a question she did not ask. */
export type RoundRecord = { id: string; chosenBy: string; held: boolean; star?: SideId; decidedBy?: "race" | "her"; seconds: number; question?: string };
export type ShowResult = { stage?: string; winner: SideId; stars: Record<SideId, number>; rounds: RoundRecord[]; seconds: number };

/** How a round runs: only through the Arena's api. "skip": the round could not be held, so nobody gets a star. */
export async function runEvent(event: ArenaEvent, api: ArenaApi, index: number): Promise<SideId | null | "skip"> {
  if (event.kind === "talk") {
    const question = event.asksHer ? await api.ask() : undefined;
    if (event.asksHer && !question) return "skip";
    const held = await api.sayBoth(index % 2 === 0 ? "L" : "R", event.moment, { ...(event.language && { language: event.language }), ...(question && { question }) });
    return held ? null : "skip"; // she judges
  }
  if (event.kind === "dance") { for (const side of index % 2 === 0 ? ["L", "R"] as const : ["R", "L"] as const) { await api.go(side); await api.dance(side); } return null; }
  return api.race(); // the wall decides, or she does when it is too close to call
}

/**
 * Which round fills a slot. A round is never played twice in one show. `her` and `chance` are how she picks from
 * picture cards and how a mystery round is drawn; both are handed in, so this stays plain logic.
 */
export async function resolveShowSlot(slot: ShowSlot, events: ReadonlyMap<string, ArenaEvent>, used: ReadonlySet<string>,
  pick: { her(pool: ArenaEvent[]): Promise<ArenaEvent>; chance(pool: ArenaEvent[]): Promise<ArenaEvent> }): Promise<{ event: ArenaEvent; chosenBy: "the show" | "the Planner" | "her" | "chance" } | null> {
  if (typeof slot === "string") { const event = events.get(slot); return event && !used.has(event.id) ? { event, chosenBy: "the show" } : null; }
  if (slot.slot === "planner") { const event = events.get(slot.event); return event && !used.has(event.id) ? { event, chosenBy: "the Planner" } : null; }
  const pool = slot.from.map((id) => events.get(id)).filter((event): event is ArenaEvent => Boolean(event) && !used.has(event!.id));
  if (!pool.length) return null;
  if (pool.length === 1) return { event: pool[0], chosenBy: "the show" }; // one left: nothing to pick
  return slot.slot === "her" ? { event: await pick.her(pool), chosenBy: "her" } : { event: await pick.chance(pool), chosenBy: "chance" };
}

/** What a show needs from the stage while it runs. */
export type ShowHooks = {
  api: ArenaApi;
  pick: { her(pool: ArenaEvent[]): Promise<ArenaEvent>; chance(pool: ArenaEvent[]): Promise<ArenaEvent> };
  begin(event: ArenaEvent, chosenBy: string): Promise<void>;
  /** She gives her star. After her own question the stage gets it, so she can tell them the real answer first. */
  judge(question?: string): Promise<SideId>;
  star(winner: SideId, stars: Record<SideId, number>, event: ArenaEvent, decidedBy: "race" | "her"): Promise<void>;
  /** A round is over, held or not: the one place it is reported. */
  ended(round: RoundRecord): void;
  /** The rounds are over and her questions are next: she is told how it works. */
  finale(): Promise<void>;
};

/** The whole show: every round, then her questions about herself until one has filled her stars. Returns the stars. */
export async function playShow(show: ArenaShow, events: ReadonlyMap<string, ArenaEvent>, stage: ShowHooks): Promise<Record<SideId, number>> {
  const stars: Record<SideId, number> = { L: 0, R: 0 }, used = new Set<string>();
  const won = () => Math.max(stars.L, stars.R) >= show.starsToWin;
  let played = 0;
  const round = async (event: ArenaEvent, chosenBy: string): Promise<boolean> => {
    const from = performance.now(); let question = "";
    const ended = (held: boolean, given?: { star: SideId; decidedBy: "race" | "her" }) =>
      stage.ended({ id: event.id, chosenBy, held, ...given, seconds: Math.round((performance.now() - from) / 1000), ...(question && { question }) });
    await stage.begin(event, chosenBy);
    const decided = await runEvent(event, { ...stage.api, ask: async () => (question = await stage.api.ask()) }, played);
    if (decided === "skip") { ended(false); return false; }
    played += 1;
    if (won()) { ended(true); return true; } // her stars are already full: no star is given that cannot count
    const winner = decided ?? await stage.judge(question || undefined);
    stars[winner] += 1;
    await stage.star(winner, { ...stars }, event, decided ? "race" : "her");
    ended(true, { star: winner, decidedBy: decided ? "race" : "her" });
    return true;
  };
  for (const slot of show.events) {
    const resolved = await resolveShowSlot(slot, events, used, stage.pick);
    if (!resolved) continue;
    used.add(resolved.event.id);
    await round(resolved.event, resolved.chosenBy);
  }
  const last = events.get(show.finale);
  if (!last) throw new Error(`unknown finale ${show.finale}`);
  await stage.finale();
  const most = 2 * (show.starsToWin - 1) + 1; // Law 2: by then one of the two has filled her stars
  for (let asked = 0; asked < most; asked++) if (!await round(last, "the show") || won()) break; // or she has no more to ask
  return stars;
}
