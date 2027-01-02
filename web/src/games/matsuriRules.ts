/**
 * The rules of the two festival prize games, with no drawing in them: a ninja cat running over night roofs, and
 * goldfish scooping. Both always end well: the run reaches its last roof and the bowl gets full, however she plays.
 * Drawn by ninjaNeko.ts and kingyoSukui.ts.
 */
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export type Scene = "door" | "play" | "end";

// ---------- ninja neko ----------
export const LEN = 11, GAP = 3.4, STEP = LEN + GAP, SPEED = 8.5, STAND = 0.17, ROOFS = 34, COINS = 5, COINS_IN_ALL = (ROOFS - 1) * COINS;
const BRAKE = 8;
/** One run. The cat stays at z = 0 and the roofs come to it: the middle of roof k is at `dist - k * STEP`. */
export type Run = { roofs: number; dist: number; speed: number; y: number; vy: number; air: boolean; edge: number; got: Set<number>; jumps: number; falls: number; tumble: number; over: boolean };
export type RunEvent = { kind: "coin"; coin: number; y: number } | { kind: "fall" } | { kind: "over" };
export const newRun = (roofs = ROOFS): Run => ({ roofs, dist: -4, speed: 0, y: STAND, vy: 0, air: false, edge: LEN / 2, got: new Set(), jumps: 0, falls: 0, tumble: 0, over: false });
/** Coin i of a roof, measured from the roof's middle: an arc over the gap in front of it. The first roof has none. */
export const coinAt = (i: number) => ({ y: 2.35 - (i - 2) ** 2 * 0.3, z: LEN / 2 + GAP / 2 - (i - 2) * 1.15 });
export function jump(r: Run): boolean { if (r.air || r.over) return false; r.air = true; r.vy = 9.4; r.jumps++; return true; }
export function stepRun(r: Run, dt: number): RunEvent[] {
  if (r.over) return [];
  const events: RunEvent[] = [], end = (r.roofs - 1) * STEP, left = end - r.dist;
  r.speed = Math.min(SPEED, r.speed + 7 * dt, Math.sqrt(2 * BRAKE * Math.max(0, left)) + 0.15); r.dist = Math.min(end, r.dist + r.speed * dt);
  const near = Math.round(r.dist / STEP), z = r.dist - near * STEP, onRoof = Math.abs(z) < LEN / 2 + 0.25; r.edge = near >= r.roofs - 1 ? 99 : LEN / 2 - z > 0 ? LEN / 2 - z : 99;
  for (const k of [near, near + 1]) if (k >= 1 && k < r.roofs) for (let i = 0; i < COINS; i++) { const id = k * COINS + i, c = coinAt(i); if (!r.got.has(id) && Math.abs(r.dist - k * STEP + c.z) < 0.55 && Math.abs(c.y - (r.y + 0.9)) < 1.15) { r.got.add(id); events.push({ kind: "coin", coin: id, y: c.y }); } }
  if (r.air || !onRoof) { r.air = true; r.vy -= 21 * dt; r.y += r.vy * dt; if (onRoof && r.vy < 0 && r.y <= STAND && r.y > -1) { r.y = STAND; r.vy = 0; r.air = false; } else if (r.y < -2.6 && r.vy < 0) { r.vy = 13.5; r.tumble = 0.5; r.falls++; events.push({ kind: "fall" }); } }
  r.tumble = Math.max(0, r.tumble - dt);
  if (r.dist >= end && !r.air) { r.over = true; r.speed = 0; events.push({ kind: "over" }); }
  return events;
}
export const ninjaFacts = (scene: Scene, r: Run): string[] => scene === "door" ? ["A ninja cat runs over night roofs; a tap makes it jump over the gaps and take gold coins.", "The child has not started yet."]
  : [`The cat is ${scene === "end" ? "on the last roof: the run is finished" : `about ${Math.round(r.dist / ((r.roofs - 1) * STEP) * 100)}% of the way to the red gate on the last roof`}.`, `The child has ${r.got.size} gold coins.`, ...(r.falls ? [`The cat slipped into a gap ${r.falls} times and bounced back up each time.`] : [])];

// ---------- kingyo sukui ----------
export const W = 3.5, D = 2.15, FISH_GOAL = 15, FISH = 18, SCOOP_S = 0.55;
export const BOWL = { x: 2.45, y: 0.34, z: 1.2 };
export type Fish = { x: number; z: number; a: number; s: number; ph: number; size: number; state: "swim" | "up" | "bowl"; k: number; bowl: number; from: { x: number; y: number; z: number } };
export type Pond = { fish: Fish[]; net: { x: number; y: number; z: number }; aim: { x: number; z: number }; dip: number; got: number; landed: number; scoops: number; endless: boolean; over: boolean };
export type PondEvent = { kind: "catch"; nth: number } | { kind: "miss" } | { kind: "over" };
export function newPond(chance: () => number, endless = false): Pond {
  const r = (a: number, b: number) => a + chance() * (b - a);
  return { net: { x: 0, y: 0.55, z: 0.4 }, aim: { x: 0, z: 0.4 }, dip: -1, got: 0, landed: 0, scoops: 0, endless, over: false,
    fish: Array.from({ length: FISH }, () => ({ x: r(-3, 3), z: r(-1.6, 1.6), a: r(0, 6.28), s: r(0.35, 0.75), ph: r(0, 6), size: r(1.05, 1.5), state: "swim", k: 0, bowl: 0, from: { x: 0, y: 0, z: 0 } })) };
}
export function aimNet(p: Pond, x: number, z: number): void { p.aim.x = clamp(x, 0.4 - W, W - 0.4); p.aim.z = clamp(z, 0.4 - D, D - 0.4); }
export function scoop(p: Pond): boolean { if (p.dip >= 0 || p.over) return false; p.dip = 0; p.scoops++; return true; }
/** Where fish n rests in the bowl, going slowly round. */
export const inBowl = (n: number, t: number) => { const a = n * 2.4 + t * 0.8, r = 0.16 + (n % 4) * 0.065; return { x: BOWL.x + Math.cos(a) * r, y: BOWL.y + 0.31 + (n % 3) * 0.035, z: BOWL.z + Math.sin(a) * r, a }; };
export function stepPond(p: Pond, t: number, dt: number, chance: () => number): PondEvent[] {
  const events: PondEvent[] = [], n = p.net, pull = Math.min(1, dt * 16); n.x += (p.aim.x - n.x) * pull; n.z += (p.aim.z - n.z) * pull; n.y = 0.55 + Math.sin(t * 2) * 0.03;
  if (p.dip >= 0) {
    const was = p.dip; p.dip += dt / SCOOP_S; n.y = 0.55 - Math.sin(Math.min(1, p.dip) * Math.PI) * 0.75;
    if (was < 0.5 && p.dip >= 0.5) { let c = 0; for (const f of p.fish) if (f.state === "swim" && c < 2 && (p.endless || p.got < FISH_GOAL) && Math.hypot(f.x - n.x, f.z - n.z) < 0.52) { f.state = "up"; f.k = 0; f.from = { x: f.x, y: -0.17, z: f.z }; f.bowl = p.got++; c++; events.push({ kind: "catch", nth: p.got }); } if (!c) events.push({ kind: "miss" }); }
    if (p.dip >= 1) p.dip = -1;
  }
  for (const f of p.fish) {
    if (f.state === "swim") {
      const scared = n.y < 0.3 && Math.hypot(f.x - n.x, f.z - n.z) < 1.1; f.a += Math.sin(t * 0.6 + f.ph) * 0.7 * dt;
      if (Math.abs(f.x) > W - 0.55 || Math.abs(f.z) > D - 0.5) { const want = Math.atan2(-f.x, -f.z); f.a += Math.atan2(Math.sin(want - f.a), Math.cos(want - f.a)) * dt * 3; }
      const go = f.s * (scared ? 2.6 : 1) * dt; f.x = clamp(f.x + Math.sin(f.a) * go, 0.25 - W, W - 0.25); f.z = clamp(f.z + Math.cos(f.a) * go, 0.25 - D, D - 0.25);
    } else if (f.state === "up") { f.k += dt / 0.75; if (f.k >= 1) { f.state = "bowl"; f.k = 0; p.landed++; } }
    else if (p.endless) { f.k += dt; if (f.k > 9) { f.state = "swim"; f.x = -3 + chance() * 2; f.z = -1.5 + chance() * 3; } }
  }
  if (!p.endless && !p.over && p.landed >= FISH_GOAL) { p.over = true; events.push({ kind: "over" }); }
  return events;
}
export const pondFacts = (scene: Scene, p: Pond): string[] => scene === "door" ? ["Goldfish scooping at a night festival: a tap dips a round paper net into the pool, and caught fish hop into a white bowl.", "The child has not started yet."]
  : [scene === "end" ? "The bowl is full: the game is finished." : `The bowl is full at ${FISH_GOAL} fish.`, `The child has caught ${p.got} goldfish.`];
