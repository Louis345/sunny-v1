/**
 * The Arena contract (companion swap). The Arena is its own world for a face-off between two companions. It owns the
 * world, the two companions, their voices, the stars and her judge seat. A round never touches those: it can only ask
 * for the few things in ArenaApi. Rounds, looks and shows are data files in this folder, found automatically, so
 * adding a round is adding a file.
 */
export type SideId = "L" | "R";

/** A companion as the Arena needs her: who she is, her body, her colour on the stage and her own dance. */
export type Contestant = { id: string; name: string; body: string; dance: string; color: number };

/** The moments of a round the server can hand a companion facts for (src/server/faceOffLines.ts). */
export type RoundMoment = "why" | "teach" | "language" | "answer";

/** The only things a round may ask the Arena to do. */
export type ArenaApi = {
  /** Both companions speak for themselves about the same moment, one after the other. False when neither had anything to say (the round cannot be held). */
  sayBoth(first: SideId, moment: RoundMoment, extra?: { language?: string; question?: string }): Promise<boolean>;
  /** This companion plays one of her animation clips ("dance" means her own dance). */
  act(side: SideId, clip: string): void;
  /** Put a page on the big screen; resolves with the side the page reports, or null when it reports none. */
  show(url: string, seconds: number): Promise<SideId | null>;
  /** She asks her own question, out loud when the browser can hear her. Empty when she asked nothing. */
  ask(): Promise<string>;
  wait(seconds: number): Promise<void>;
};

/**
 * A round. Three kinds, all plain data:
 * - talk: each companion says her own words about a moment (the facts come from the server);
 * - perform: each plays a clip, no words;
 * - page: a self-contained page on the big screen decides the round itself and reports "L" or "R".
 * `serves` says what the round is for (Law 11): a learning round and a reward round are never confused.
 */
export type ArenaEvent =
  | { id: string; kind: "talk"; icon: string; name: string; serves: string; moment: RoundMoment; language?: string; asksHer?: boolean }
  | { id: string; kind: "perform"; icon: string; name: string; serves: string; clip: string; seconds: number }
  | { id: string; kind: "page"; icon: string; name: string; serves: string; url: string; seconds: number };

/**
 * One place in a show. A plain id is a fixed round. "her": she picks from picture cards. "mystery": drawn by chance.
 * "planner": the round is fixed; what it is about comes from her chart on the server.
 */
export type ShowSlot = string | { slot: "her" | "mystery"; from: string[] } | { slot: "planner"; event: string };

/** A show: its rounds in order, how many stars win, and whether the companions speak before and after. */
export type ArenaShow = { id: string; name: string; events: ShowSlot[]; starsToWin: number; opening: boolean; closing: boolean };

/** A look for the Arena: colours only, so a new theme is a new file. */
export type ArenaSkin = { id: string; name: string; sky: number; fog: number; floor: number; ring: number; crowd: number; screen: string; bloom: number };

export type ShowResult = { winner: SideId; stars: Record<SideId, number> };

/** How a round runs: only through the Arena's api. "skip": the round could not be held, so nobody gets a star. */
export async function runEvent(event: ArenaEvent, api: ArenaApi, index: number): Promise<SideId | null | "skip"> {
  if (event.kind === "talk") {
    const question = event.asksHer ? await api.ask() : undefined;
    if (event.asksHer && !question) return "skip";
    const held = await api.sayBoth(index % 2 === 0 ? "L" : "R", event.moment, { ...(event.language && { language: event.language }), ...(question && { question }) });
    return held ? null : "skip"; // she judges
  }
  if (event.kind === "perform") { api.act("L", event.clip); api.act("R", event.clip); await api.wait(event.seconds); api.act("L", "idle_stand"); api.act("R", "idle_stand"); return null; }
  return api.show(event.url, event.seconds); // the page decides, or she judges when it reports nothing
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
  return slot.slot === "her" ? { event: await pick.her(pool), chosenBy: "her" } : { event: await pick.chance(pool), chosenBy: "chance" };
}
