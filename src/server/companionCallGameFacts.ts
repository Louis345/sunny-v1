/**
 * The game open on her call screen, told to her companion (2026-12-23). The game states its own facts in plain words
 * (`companionFacts` in its game_state_update) and the call page passes them on; code here only bounds them. There is
 * nothing per game on the server, and no lines for her to say: what she makes of the game is her own.
 */
export type ShowroomCallGame = { name: string; fullScreen: boolean; facts: string[] };

const MAX_FACTS = 12;
const MAX_FACT = 400;

const clean = (value: unknown, max: number): string =>
  // eslint-disable-next-line no-control-regex
  typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** A broken report is dropped and logged; it never stops the call. */
export function resolveCallGame(value: unknown): ShowroomCallGame | undefined {
  if (value == null) return undefined;
  const raw = value as Record<string, unknown>;
  const name = clean(raw.name, 40);
  if (!name) {
    console.warn(" 🎮 [call-game] [facts] [dropped] reason=no_game_name");
    return undefined;
  }
  const facts = Array.isArray(raw.facts) ? raw.facts.map((fact) => clean(fact, MAX_FACT)).filter(Boolean).slice(0, MAX_FACTS) : [];
  return { name, fullScreen: raw.fullScreen === true, facts };
}

export function callGameLines(game: ShowroomCallGame): string[] {
  return [
    `Game open on the call right now: ${game.name}.${game.fullScreen ? " It covers the whole call screen; the only call control showing is the house picture at the top left, which goes back to her games." : ""}`,
    ...(game.facts.length
      ? ["What the game itself reports, as of this moment:", ...game.facts, "You cannot see anything of the game beyond these facts."]
      : ["This game reports nothing about its play, so you cannot see what is happening in it."]),
  ];
}
