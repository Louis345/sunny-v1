/** The rules of sea battle, without a picture: two seas of 7 by 5, four ships each, and a hit fires again. */
export type Spot = { n: number; c: number; r: number; v: boolean };
export type Shot = "hit" | "miss";
export const W = 7, H = 5, SHIPS = [4, 3, 2, 2];

export const cells = (s: Spot) => Array.from({ length: s.n }, (_, i) => [s.c + (s.v ? 0 : i), s.r + (s.v ? i : 0)] as const);
export const fits = (s: Spot, others: readonly Spot[]) => cells(s).every(([c, r]) => c >= 0 && c < W && r >= 0 && r < H && !others.some((o) => cells(o).some(([a, b]) => a === c && b === r)));

/** A fleet laid out by chance, no two ships on the same square. */
export function layFleet(random: () => number = Math.random): Spot[] {
  for (let whole = 0; whole < 50; whole++) {
    const all: Spot[] = [];
    for (const n of SHIPS) for (let k = 0; k < 200; k++) {
      const s = { n, c: Math.floor(random() * W), r: Math.floor(random() * H), v: random() < 0.45 };
      if (fits(s, all)) { all.push(s); break; }
    }
    if (all.length === SHIPS.length) return all;
  }
  throw new Error("no room for a fleet");
}

/** Her companion's next square. It is given only what a fair player sees: where it fired and what those shots did. Never the ships. */
export function herPick(seen: ReadonlyMap<string, Shot>, sunk: ReadonlySet<string>, random: () => number = Math.random): readonly [number, number] {
  const open = (c: number, r: number) => c >= 0 && c < W && r >= 0 && r < H && !seen.has(`${c},${r}`), one = <T,>(all: T[]) => all[Math.floor(random() * all.length)]!;
  const hits = [...seen].filter(([k, v]) => v === "hit" && !sunk.has(k)).map(([k]) => k.split(",").map(Number)), near: Array<[number, number]> = [];
  for (const [c, r] of hits) for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (open(c! + x!, r! + y!)) {
    near.push([c! + x!, r! + y!]);
    if (hits.some(([a, b]) => a === c! - x! && b === r! - y!)) near.push([c! + x!, r! + y!], [c! + x!, r! + y!], [c! + x!, r! + y!]);
  }
  if (near.length && random() < 0.8) return one(near);
  const all: Array<[number, number]> = [];
  for (let c = 0; c < W; c++) for (let r = 0; r < H; r++) if (open(c, r)) all.push([c, r]);
  return one(all);
}

export type SeaCount = { shots: number; hits: number; sunk: number };
/** What her companion is told on a call: only what both players can see. It is handed counts, so it cannot say where a ship is. */
export function seaFacts(sea: { phase: "place" | "mine" | "hers" | "busy" | "over"; won?: boolean; atHers: SeaCount; atMine: SeaCount; last?: { by: "child" | "you"; result: Shot | "sunk"; size?: number } }): string[] {
  if (sea.phase === "place") return ["The child is placing her four ships. No shots yet.", "You cannot see where the child's ships are."];
  const passed = sea.phase === "hers" && sea.last?.by === "you" && sea.last.result === "miss"; // the ball is still falling, but the turn has moved
  const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`, { last } = sea;
  return [
    ...(sea.phase === "over" ? [sea.won ? "The round is over. The child won." : "The round is over. You won."] : sea.phase === "mine" || passed ? ["It is the child's turn to fire at your ships."] : sea.phase === "hers" ? ["It is your turn; the game fires for you."] : []),
    ...(last ? [`Last shot: ${last.by === "child" ? "the child" : "you"} ${last.result === "miss" ? "missed" : last.result === "hit" ? `hit one of ${last.by === "child" ? "your" : "the child's"} ships` : `sank ${last.by === "child" ? "your" : "the child's"} ship of ${last.size} squares`}.`] : []),
    `The child has fired ${many(sea.atHers.shots, "shot")} at your ships: ${many(sea.atHers.hits, "hit")}, ${sea.atHers.sunk} of your 4 ships sunk.`,
    `You have fired ${many(sea.atMine.shots, "shot")} at the child's ships: ${many(sea.atMine.hits, "hit")}, ${sea.atMine.sunk} of the child's 4 ships sunk.`,
    "A hit fires again. You cannot see where the child's ships are.",
  ];
}
