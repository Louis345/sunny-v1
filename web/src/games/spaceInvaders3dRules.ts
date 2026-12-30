/**
 * The rules of the big Space Invaders: she and her companion keep a small world in colour. No pictures and no sound here,
 * so all of it can be tested. A slanted sheet of sky: x goes sideways, y goes up and away; the ships fly along y = 0, the
 * world is under it. Nobody is hurt: an invader touched by a star stops being gloomy and floats down to join the world.
 */
export const STEP = 1 / 60;
export const FIELD = { half: 9, top: 12.4, saucer: 13.4, land: 1.1, world: -1.5 };
/** Seconds in a bubble: with nobody to help, and with both friends caught. */
export const BUBBLE = { alone: 9, both: 2.4 };
/** Seconds of quicker stars for both after she frees her companion. */
export const TEAM_HELP = 5;
/** The great ball of gloom: how fast it falls, how near she must be to hold it, and how long the two push it back. */
export const GUARD = { from: 15, fall: 3.1, hold: 1.5, seconds: 1.5, fly: 12 };
/** A ship nobody steers stops shooting after this long: the game does not play itself. */
export const NAP = 5;
export const PET_POWERS = { frostkit: "ice", dewbun: "flowers", emberleaf: "comet" } as const;
export type Pet = keyof typeof PET_POWERS;
export type Shape = "rows" | "swoop" | "rings" | "boss";
/** What makes each wave its own: how it is laid out, how often a drop falls, how often one of them swoops. */
export const WAVES: ReadonlyArray<{ shape: Shape; /** How many squads fly in, one after the other. */ squads: number; dropEvery: number; diveEvery: number }> = [
  { shape: "rows", squads: 2, dropEvery: 1.45, diveEvery: 0 },
  { shape: "swoop", squads: 2, dropEvery: 1.6, diveEvery: 2.1 },
  { shape: "rings", squads: 2, dropEvery: 1.35, diveEvery: 0 },
  { shape: "boss", squads: 1, dropEvery: 2, diveEvery: 0 },
];
export type Who = "child" | "mate";
export type By = Who | "pet" | "boss";
export type Ship = { x: number; cool: number; /** Seconds spent in a bubble so far; 0 is free. */ bubble: number; safe: number; away: boolean };
export type Invader = { id: number; look: number; big: boolean; hp: number; x: number; y: number; row: number; home: { x: number; y: number; r: number; a: number }; dive: null | { t: number; x0: number; y0: number; aim: number; back: boolean; span: number } };
export type Shot = { id: number; x: number; y: number; vx: number; by: Who };
export type Drop = { id: number; x: number; y: number; vx: number; vy: number };
export type Shield = { x: number; cells: boolean[] };
export type Boss = { x: number; y: number; dir: number; hp: number; full: number; stage2: number; stage: 1 | 2 | 3; eye: number; held: number };
export type Phase = "arrive" | "play" | "cleared" | "lost" | "won";
export type Game = {
  t: number; wave: number; squad: number; phase: Phase; wait: number; ease: number; calm: boolean; colour: number; pick: Pet;
  child: Ship; mate: Ship & { want: number; think: number; taken: boolean }; team: number; /** Seconds since she last moved or tapped. */ still: number; triple: number; frozen: number;
  fleet: { x: number; y: number; dir: number; beat: number; n: number; full: number; turn: number };
  invaders: Invader[]; shots: Shot[]; drops: Drop[]; shields: Shield[]; saucer: null | { x: number; y: number; dir: number }; gift: null | { x: number; y: number; t: number };
  pet: { charge: number; token: null | { x: number } }; comet: number; /** The ball of gloom only her companion can hold up; once in the second wave and once in the third. */ guard: null | { x: number; y: number; held: number }; guarded: boolean; boss: Boss | null; meet: number; nextDrop: number; nextDive: number; nextSaucer: number; ids: number;
};
export type Input = { /** Where the pointer is. */ x?: number; /** Held arrow key. */ steer?: number; fire?: boolean };
export type Happening =
  | { kind: "beat"; n: number } | { kind: "turn" } | { kind: "shoot"; by: Who; x: number } | { kind: "drop"; x: number; y: number }
  | { kind: "freed"; id: number; look: number; big: boolean; x: number; y: number; by: By } | { kind: "dent"; id: number; x: number; y: number } | { kind: "split"; x: number; y: number }
  | { kind: "fizz"; x: number; y: number } | { kind: "crumble"; x: number; y: number; shield: number; cells: number[] } | { kind: "splat"; x: number } | { kind: "dive"; id: number }
  | { kind: "bubbled"; who: Who; x: number } | { kind: "unbubbled"; who: Who; by: Who | null; x: number }
  | { kind: "saucer" } | { kind: "saucerHit"; x: number; y: number } | { kind: "giftCaught" }
  | { kind: "petReady" } | { kind: "petCalled"; power: (typeof PET_POWERS)[Pet] }
  | { kind: "bossHit"; x: number; y: number; eye: boolean; left: number } | { kind: "mateTaken" } | { kind: "mateRescued" } | { kind: "bossAngry" } | { kind: "together" }
  | { kind: "danger"; x: number } | { kind: "held"; x: number } | { kind: "townSaved"; x: number }
  | { kind: "waveStart"; wave: number } | { kind: "waveReady"; wave: number } | { kind: "squad"; wave: number } | { kind: "cleared"; wave: number } | { kind: "lost"; wave: number } | { kind: "saved" };

// ---------- shields: a little arch of blocks ----------
export const SHIELD = { cols: 7, rows: 4, cell: 0.36, y: 1.75 };
const arch = () => Array.from({ length: SHIELD.cols * SHIELD.rows }, (_, i) => { const c = i % SHIELD.cols, r = Math.floor(i / SHIELD.cols); return !(r === 0 && c > 1 && c < 5) && !(r === SHIELD.rows - 1 && (c === 0 || c === SHIELD.cols - 1)); });
export const cellAt = (s: Shield, i: number) => ({ x: s.x + ((i % SHIELD.cols) - (SHIELD.cols - 1) / 2) * SHIELD.cell, y: SHIELD.y + Math.floor(i / SHIELD.cols) * SHIELD.cell });
const newShields = (): Shield[] => [-6.6, -2.2, 2.2, 6.6].map((x) => ({ x, cells: arch() }));

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const edge = FIELD.half - 0.8;
/** Seconds between two steps of the march: quicker as fewer are left, slower for a child who has lost this wave. */
export const beatFor = (left: number, full: number, ease: number) => (0.15 + 0.5 * Math.pow(clamp(left / Math.max(1, full), 0, 1), 0.8)) * (1 + 0.22 * ease);

export function newGame(pick: Pet): Game {
  return { t: 0, wave: 0, squad: 0, phase: "arrive", wait: 0, ease: 0, calm: false, colour: 1, pick,
    child: { x: -2.4, cool: 0, bubble: 0, safe: 0, away: false }, mate: { x: 2.4, cool: 0, bubble: 0, safe: 0, away: false, want: 2.4, think: 0, taken: false }, team: 0, still: 0, triple: 0, frozen: 0,
    fleet: { x: 0, y: 0, dir: 1, beat: 0, n: 0, full: 0, turn: 0 }, invaders: [], shots: [], drops: [], shields: newShields(), saucer: null, gift: null,
    pet: { charge: 0.45, token: null }, comet: 0, guard: null, guarded: false, boss: null, meet: 0, nextDrop: 2, nextDive: 3, nextSaucer: 9, ids: 1 };
}

const add = (g: Game, look: number, row: number, home: Partial<Invader["home"]>, big = false, hp = big ? 12 : 1) => { g.invaders.push({ id: g.ids++, look, big, hp, x: 0, y: 0, row, home: { x: 0, y: 0, r: 0, a: 0, ...home }, dive: null }); };
/** How the marching squads stand, seen from the ships: the last line is the nearest. The second squad of wave one is a heart. */
const SQUADS: Record<"rows" | "swoop", readonly string[][]> = {
  rows: [["CCCCCCCC", "BBBBBBBB", "BBBBBBBB", "AAAAAAAA"], [".CC..CC.", "CBBCCBBC", "CBAAAABC", ".CBAABC.", "..CBBC.."]],
  swoop: [["AAAAAAAA", "CCCCCCCC", "CCCCCCCC", "BBBBBBBB"], ["BB....BB", "BBA..ABB", "CCAAAACC", "BBA..ABB", "BB....BB"]],
};
function lay(g: Game, squad: number): void {
  const { shape } = WAVES[g.wave]; g.squad = squad; g.fleet = { x: 0, y: 0, dir: squad % 2 ? -1 : 1, beat: 0.6, n: 0, full: 0, turn: 0 };
  if (shape === "rows" || shape === "swoop") SQUADS[shape][squad].forEach((line, i, all) => [...line].forEach((c, n) => { if (c !== ".") add(g, "ABC".indexOf(c), all.length - 1 - i, { x: (n - 3.5) * 1.72, y: 6.7 + (all.length - 1 - i) * 1.36 }); }));
  if (shape === "rings" && squad === 0) for (const s of [-1, 1]) { add(g, s < 0 ? 0 : 2, 1, { x: s * 3.7, y: 9.2 }, true); for (let i = 0; i < 10; i++) add(g, s < 0 ? 1 : 0, 0, { x: s * 3.7, y: 9.2, r: 2.75 * s, a: (i / 10) * Math.PI * 2 }, false, 3); }
  if (shape === "rings" && squad === 1) { add(g, 1, 1, { x: 0, y: 9 }, true); for (let i = 0; i < 6; i++) add(g, 2, 1, { y: 9, r: -2.3, a: (i / 6) * Math.PI * 2 }, false, 3); for (let i = 0; i < 14; i++) add(g, 0, 0, { y: 9, r: 3.9, a: (i / 14) * Math.PI * 2 }, false, 3); }
  g.fleet.full = g.invaders.length; place(g);
}
/** Lays a wave out in the sky and lets it fly in. */
export function startWave(g: Game, wave: number): void {
  const { shape } = WAVES[wave], hurt = g.wave === wave ? g.boss : null;
  Object.assign(g, { wave, phase: "arrive", wait: 2.6, colour: 1, invaders: [], shots: [], drops: [], shields: newShields(), saucer: null, gift: null, boss: null, frozen: 0, comet: 0, guard: null, guarded: false, meet: 0, team: 0, triple: 0, nextDrop: 1.6, nextDive: 2.2, nextSaucer: 8 });
  Object.assign(g.child, { bubble: 0, safe: 1 }); Object.assign(g.mate, { bubble: 0, safe: 1, taken: false });
  lay(g, 0);
  if (shape === "boss") {
    const full = 330, stage2 = 205, stage = hurt?.stage === 2 ? 2 : 1; g.boss = { x: 0, y: 9.6, dir: 1, full, stage2, hp: stage === 2 ? Math.min(stage2, hurt!.hp + 20) : full, stage, eye: 0, held: 0 };
    for (let i = 0; i < 6; i++) add(g, i % 3, 0, { r: 1, a: (i / 6) * Math.PI * 2 });
  }
  g.fleet.full = g.invaders.length; place(g);
}
/** Ends the flying-in: the wave plays from now on. */
export function readyToPlay(g: Game): void { g.phase = "play"; g.wait = 0; }

function place(g: Game): void {
  const turn = g.fleet.turn;
  for (const v of g.invaders) {
    if (v.dive) continue; const h = v.home;
    if (g.boss) { v.x = g.boss.x + Math.cos(h.a + turn) * 5.4; v.y = g.boss.y - 1.2 + Math.sin(h.a + turn) * 2.9; } else { v.x = g.fleet.x + h.x + (h.r ? Math.cos(h.a + turn * Math.sign(h.r)) * Math.abs(h.r) : 0); v.y = g.fleet.y + h.y + (h.r ? Math.sin(h.a + turn * Math.sign(h.r)) * Math.abs(h.r) : 0); }
    if (g.boss) v.x = clamp(v.x, -edge, edge);
  }
}

// ---------- one step of time ----------
export function step(g: Game, input: Input, chance: () => number): Happening[] {
  const out: Happening[] = [], dt = STEP; if (g.phase === "won") { g.t += dt; return out; }
  g.t += dt; for (const k of ["team", "triple", "frozen", "comet"] as const) g[k] = Math.max(0, g[k] - dt);
  g.still = input.fire || input.steer || (input.x !== undefined && Math.abs(input.x - g.child.x) > 0.15) ? 0 : g.still + dt; steer(g, input, dt); if (g.phase !== "play") { mateFlies(g, dt, chance); waiting(g, dt, out); move(g, dt, out, chance); return out; }
  g.colour = Math.min(1, g.colour + dt * 0.006); mateFlies(g, dt, chance); help(g, dt, out); shoot(g, input, dt, out);
  if (!g.frozen) { march(g, dt, out); if (g.boss) bossMoves(g, dt, out, chance); dives(g, dt, out, chance); if (!g.calm && g.boss?.stage !== 3) mischief(g, dt, out, chance); }
  move(g, dt, out, chance); gifts(g, dt, out); pets(g, dt, out); guarding(g, dt, out); const busy = Boolean(g.guard) || guardDue(g);
  if (g.boss?.stage === 3) { meeting(g, dt, out); return out; }
  if (!busy && !g.boss && !g.invaders.length && g.squad + 1 < WAVES[g.wave].squads) { lay(g, g.squad + 1); g.phase = "arrive"; g.wait = 2; g.drops = []; out.push({ kind: "squad", wave: g.wave }); return out; }
  if (!busy && !g.boss && !g.invaders.length) { g.phase = "cleared"; g.wait = 3.4; g.drops = []; g.gift = null; g.saucer = null; g.ease = 0; g.colour = 1; free(g); out.push({ kind: "cleared", wave: g.wave }); return out; }
  const landed = !g.boss && g.invaders.some((v) => !v.dive && v.y < FIELD.land); if (g.colour <= 0 || landed) { g.colour = 0; g.phase = "lost"; g.wait = 3.6; g.guard = null; g.drops = []; g.gift = null; g.saucer = null; free(g); out.push({ kind: "lost", wave: g.wave }); }
  return out;
}
const free = (g: Game) => { g.child.bubble = g.mate.bubble = 0; g.mate.taken = false; };

function waiting(g: Game, dt: number, out: Happening[]): void {
  g.wait -= dt; if (g.wait > 0) return;
  if (g.phase === "arrive") { readyToPlay(g); out.push({ kind: "waveReady", wave: g.wave }); return; }
  if (g.phase === "lost") g.ease = Math.min(4, g.ease + 1);
  startWave(g, g.phase === "cleared" ? g.wave + 1 : g.wave); out.push({ kind: "waveStart", wave: g.wave });
}

function steer(g: Game, input: Input, dt: number): void {
  const s = g.child; s.safe = Math.max(0, s.safe - dt); s.cool = Math.max(0, s.cool - dt); if (s.away) return;
  if (s.bubble) { s.x = clamp(s.x + Math.sin(g.t * 2) * dt * 0.5, -edge, edge); return; }
  if (input.steer) s.x += input.steer * 11 * dt; else if (input.x !== undefined) { const d = input.x - s.x; s.x += clamp(d * 16 * dt, -26 * dt, 26 * dt); } s.x = clamp(s.x, -edge, edge);
}

/** Her companion: first to a friend in a bubble, then out of the way of a drop, else after the invaders on the side the child is not on. */
function mateFlies(g: Game, dt: number, chance: () => number): void {
  const m = g.mate, c = g.child; m.safe = Math.max(0, m.safe - dt); m.cool = Math.max(0, m.cool - dt); if (m.away || m.taken) return;
  if (g.boss?.stage === 3) { m.x += clamp(m.want - m.x, -5 * dt, 5 * dt); return; }
  if (g.guard) { m.x += clamp(g.guard.x - m.x, -GUARD.fly * dt, GUARD.fly * dt); return; }
  if (m.bubble) { m.x = clamp(m.x + Math.sin(g.t * 1.7) * dt * 0.4, -edge, edge); return; }
  if (c.bubble) { m.want = c.x; m.x += clamp(m.want - m.x, -8 * dt, 8 * dt); return; }
  m.think -= dt;
  if (m.think <= 0) {
    m.think = 0.28 + chance() * 0.25; const side = c.x > 0.6 ? -1 : c.x < -0.6 ? 1 : m.x >= c.x ? 1 : -1;
    const mine = g.invaders.filter((v) => v.x * side > -0.5).sort((a, b) => a.y - b.y || Math.abs(a.x - m.x) - Math.abs(b.x - m.x)).slice(0, 4), aim = mine[Math.floor(chance() * mine.length)];
    m.want = aim ? aim.x + (chance() - 0.5) * 1.1 : g.boss ? g.boss.x + side * (1 + chance() * 2) : side * 5; if (m.want * side < 0.8) m.want = side * 0.8;
    const near = g.drops.find((d) => Math.abs(d.x - m.x) < 1.2 && d.y < 5 && d.y > 0); if (near && chance() < 0.72) { m.want = m.x + (near.x > m.x ? -2.2 : 2.2); m.think = 0.4; }
    if (Math.abs(m.want - c.x) < 2) m.want = c.x + side * 2; m.want = clamp(m.want, -edge, edge);
  }
  m.x += clamp((m.want - m.x) * 5 * dt, -6.5 * dt, 6.5 * dt);
}

/** In the second and third wave, once half of a squad is happy: her companion always gets to save the town. */
const guardDue = (g: Game) => !g.guarded && !g.mate.away && (WAVES[g.wave].shape === "swoop" || WAVES[g.wave].shape === "rings") && g.invaders.length <= g.fleet.full * 0.55;
/** A great ball of gloom falls on the town. Her companion dives under it, holds it up, and it bursts into colour. The child's stars slow it. */
function guarding(g: Game, dt: number, out: Happening[]): void {
  const m = g.mate, b = g.guard;
  if (!b) {
    if (!guardDue(g)) return; if (m.bubble && g.invaders.length) return; // the child frees her first
    m.bubble = 0; g.guarded = true; g.guard = { x: g.child.x > 0 ? -4.4 : 4.4, y: GUARD.from, held: 0 }; out.push({ kind: "danger", x: g.guard.x }); return;
  }
  m.safe = Math.max(m.safe, 0.3);
  if (!b.held) { b.y = Math.max(GUARD.hold, b.y - GUARD.fall * dt); if (b.y > GUARD.hold || Math.abs(m.x - b.x) > 0.4) return; b.held = dt; out.push({ kind: "held", x: b.x }); return; }
  b.held += dt; b.y += dt * 1.1; if (b.held < GUARD.seconds) return;
  g.guard = null; g.drops = []; g.colour = Math.min(1, g.colour + 0.3); g.team = TEAM_HELP; m.safe = 1; out.push({ kind: "townSaved", x: b.x });
}

/** Touching a bubble opens it. */
function help(g: Game, dt: number, out: Happening[]): void {
  const c = g.child, m = g.mate, both = c.bubble > 0 && m.bubble > 0, open = (who: Who, by: Who | null) => { const s = g[who]; s.bubble = 0; s.safe = 1.8; out.push({ kind: "unbubbled", who, by, x: s.x }); };
  for (const s of [c, m]) if (s.bubble) s.bubble += dt;
  if (both) { if (Math.min(c.bubble, m.bubble) > BUBBLE.both) { open("child", null); open("mate", null); } return; }
  const touching = Math.abs(c.x - m.x) < 1.25 && !m.away && !c.away && !m.taken;
  if (c.bubble && ((touching && c.bubble > 0.7) || c.bubble > (m.away || m.taken ? BUBBLE.both : 4))) open("child", touching ? "mate" : null);
  if (m.bubble && !m.taken) { if (touching && m.bubble > 0.25) { g.team = TEAM_HELP; open("mate", "child"); } else if (m.bubble > BUBBLE.alone) open("mate", null); }
}

function shoot(g: Game, input: Input, dt: number, out: Happening[]): void {
  void dt; if (g.boss?.stage === 3) return; const quick = g.team ? 0.62 : 1;
  if (!g.child.away && !g.child.bubble && (g.still < NAP || input.fire) && g.child.cool <= (input.fire ? 0.16 : 0)) {
    g.child.cool = 0.42 * quick; const spread = g.triple ? [-3.2, 0, 3.2] : [0]; for (const vx of spread) g.shots.push({ id: g.ids++, x: g.child.x, y: 0.9, vx, by: "child" }); out.push({ kind: "shoot", by: "child", x: g.child.x });
  }
  const m = g.mate; if (m.away || m.bubble || m.taken || m.cool > 0 || g.child.bubble || g.still > NAP * 2) return;
  const lined = g.invaders.some((v) => Math.abs(v.x - m.x) < 0.75) || (g.boss && Math.abs(g.boss.x - m.x) < 3.4); if (!lined) return;
  m.cool = (g.boss ? 1.1 : 0.95) * quick; g.shots.push({ id: g.ids++, x: m.x, y: 0.9, vx: 0, by: "mate" }); out.push({ kind: "shoot", by: "mate", x: m.x });
}

// ---------- the fleet ----------
function march(g: Game, dt: number, out: Happening[]): void {
  const f = g.fleet; if (WAVES[g.wave].shape === "rings" || g.boss) f.turn += dt * (g.boss ? 0.9 : 0.55); place(g); const left = g.invaders.length; if (!left) return;
  f.beat -= dt; if (f.beat > 0) return; f.beat += beatFor(left, f.full, g.ease); out.push({ kind: "beat", n: f.n++ }); if (g.boss) return;
  // how far each one reaches sideways, wherever it is on its ring or in its swoop
  const reach = g.invaders.map((v) => v.home.x + Math.sign(f.dir) * Math.abs(v.home.r)), far = f.dir > 0 ? Math.max(...reach) : Math.min(...reach), stride = 0.42;
  if (Math.abs(f.x + far + f.dir * stride) > FIELD.half - 0.75) { f.dir = -f.dir; f.y -= 0.55; out.push({ kind: "turn" }); } else f.x += f.dir * stride; place(g);
}

function dives(g: Game, dt: number, out: Happening[], chance: () => number): void {
  for (const v of g.invaders) {
    const d = v.dive; if (!d) continue; d.t += dt / d.span;
    if (!d.back) {
      const k = d.t, side = Math.sign(d.aim - d.x0) || 1; v.x = clamp(d.x0 + (d.aim - d.x0) * k * k * (3 - 2 * k) - Math.sin(k * Math.PI) * 2.4 * side, -FIELD.half, FIELD.half); v.y = d.y0 + Math.sin(Math.min(1, k * 2.2) * Math.PI) * 0.9 - (d.y0 + 2) * Math.pow(k, 1.7);
      if (k < 0.55) d.aim += clamp(g.child.x - d.aim, -2.2 * dt, 2.2 * dt);
      for (const who of ["child", "mate"] as const) { const s = g[who]; if (!s.away && !s.bubble && !s.safe && !(who === "mate" && g.mate.taken) && Math.hypot(s.x - v.x, v.y) < 1.05) catchShip(g, who, out); }
      if (k >= 1) { splat(g, v.x, out, 0.5); d.back = true; d.t = 0; d.x0 = v.x; d.y0 = FIELD.top + 3; d.span = 1.3; v.y = d.y0; }
    } else {
      const h = v.home, k = Math.min(1, d.t), tx = g.boss ? g.boss.x + Math.cos(h.a + g.fleet.turn) * 5.4 : g.fleet.x + h.x, ty = g.boss ? g.boss.y - 1.2 + Math.sin(h.a + g.fleet.turn) * 2.9 : g.fleet.y + h.y;
      v.x = d.x0 + (tx - d.x0) * k; v.y = d.y0 + (ty - d.y0) * k; if (k >= 1) v.dive = null;
    }
  }
  const { diveEvery } = WAVES[g.wave], every = diveEvery || (g.boss?.stage === 2 ? 3.6 : 0); if (g.calm || !every) return;
  g.nextDive -= dt; if (g.nextDive > 0) return; g.nextDive = every * (0.75 + chance() * 0.5) * (1 + 0.35 * g.ease);
  const here = g.invaders.filter((v) => !v.dive && !v.big); if (!here.length || g.invaders.length - here.length >= (g.ease ? 1 : 2)) return;
  swoop(g, here[Math.floor(chance() * here.length)], out);
}
const swoop = (g: Game, v: Invader, out: Happening[]) => { v.dive = { t: 0, x0: v.x, y0: v.y, aim: g.child.x, back: false, span: 2.7 * (1 + 0.15 * g.ease) }; out.push({ kind: "dive", id: v.id }); };

/** Drops and the bonus saucer. A child whose world has gone pale gets fewer drops. */
function mischief(g: Game, dt: number, out: Happening[], chance: () => number): void {
  g.nextDrop -= dt;
  if (g.nextDrop <= 0) {
    g.nextDrop = WAVES[g.wave].dropEvery * (0.6 + chance() * 0.8) * (1 + 0.4 * g.ease) * (g.colour < 0.4 ? 1.7 : 1); const speed = 4.4 / (1 + 0.12 * g.ease);
    const front = g.invaders.filter((v) => !v.dive && !g.invaders.some((o) => o !== v && !o.dive && Math.abs(o.x - v.x) < 0.6 && o.y < v.y - 0.3));
    if (g.boss) { for (const vx of g.boss.stage === 2 ? [-2.2, 0, 2.2] : [-1.2, 1.2]) letFall(g, g.boss.x + vx * 0.7, g.boss.y - 2, vx, -speed, out); }
    else if (front.length) { const aim = chance() < 0.45 ? g.child.x : chance() < 0.4 ? g.mate.x : null, v = aim === null ? front[Math.floor(chance() * front.length)] : [...front].sort((a, b) => Math.abs(a.x - aim) - Math.abs(b.x - aim))[0]; letFall(g, v.x, v.y - 0.6, 0, -speed, out); }
  }
  if (g.saucer) { g.saucer.x += g.saucer.dir * 3.6 * dt; if (Math.abs(g.saucer.x) > FIELD.half + 4) g.saucer = null; }
  else { g.nextSaucer -= dt; if (g.nextSaucer <= 0 && !g.gift) { const dir = chance() < 0.5 ? 1 : -1; g.saucer = { x: -dir * (FIELD.half + 3.5), y: FIELD.saucer, dir }; g.nextSaucer = 17; out.push({ kind: "saucer" }); } }
}
const letFall = (g: Game, x: number, y: number, vx: number, vy: number, out: Happening[]) => { if (g.drops.length >= 9) return; g.drops.push({ id: g.ids++, x, y, vx, vy }); out.push({ kind: "drop", x, y }); };

// ---------- everything that flies ----------
const catchShip = (g: Game, who: Who, out: Happening[]) => { g[who].bubble = STEP; g.colour = Math.max(0, g.colour - 0.03); out.push({ kind: "bubbled", who, x: g[who].x }); };
const splat = (g: Game, x: number, out: Happening[], k = 1) => { if (g.phase !== "play" || g.boss?.stage === 3) return; g.colour = Math.max(0, g.colour - 0.075 * k * (1 - 0.13 * g.ease)); out.push({ kind: "splat", x: clamp(x, -FIELD.half, FIELD.half) }); };
function letGo(g: Game, v: Invader, by: By, out: Happening[], chance: () => number): void {
  g.invaders.splice(g.invaders.indexOf(v), 1); out.push({ kind: "freed", id: v.id, look: v.look, big: v.big, x: v.x, y: v.y, by }); if (by === "child") g.pet.charge = Math.min(1, g.pet.charge + 0.022);
  if (!v.big) return; out.push({ kind: "split", x: v.x, y: v.y });
  for (const s of [-1, 0, 1]) { g.invaders.push({ id: g.ids++, look: v.look, big: false, hp: 1, x: v.x + s * 1.1, y: v.y, row: 0, home: { x: clamp(v.home.x + s * 1.6, -5.4, 5.4), y: v.home.y + Math.abs(s) * 0.5, r: 0, a: 0 }, dive: null }); swoop(g, g.invaders[g.invaders.length - 1], out); g.invaders[g.invaders.length - 1].dive!.span += (s + 1) * 0.5; }
  void chance;
}

function move(g: Game, dt: number, out: Happening[], chance: () => number): void {
  g.shots = g.shots.filter((s) => {
    s.y += 20 * dt; s.x += s.vx * dt; if (s.y > FIELD.saucer + 2 || Math.abs(s.x) > FIELD.half + 3) return false; if (g.phase !== "play") return true;
    const d = g.drops.findIndex((q) => Math.hypot(q.x - s.x, q.y - s.y) < 0.55); if (d >= 0) { const [q] = g.drops.splice(d, 1); out.push({ kind: "fizz", x: q.x, y: q.y }); return false; }
    const b = g.guard; if (b && Math.hypot(b.x - s.x, b.y - s.y) < 1.5) { if (!b.held) b.y = Math.min(GUARD.from, b.y + 0.3); out.push({ kind: "fizz", x: s.x, y: s.y }); return false; }
    const v = g.invaders.find((q) => Math.abs(q.x - s.x) < (q.big ? 1.45 : 0.85) && Math.abs(q.y - s.y) < (q.big ? 1.2 : 0.62)); if (v) { v.hp--; if (v.hp <= 0) letGo(g, v, s.by, out, chance); else out.push({ kind: "dent", id: v.id, x: s.x, y: s.y }); return false; }
    if (g.saucer && Math.hypot(g.saucer.x - s.x, g.saucer.y - s.y) < 1.15) { out.push({ kind: "saucerHit", x: g.saucer.x, y: g.saucer.y }); g.gift = { x: clamp(g.saucer.x, -edge, edge), y: g.saucer.y, t: 0 }; g.saucer = null; return false; }
    if (g.boss && g.boss.stage < 3 && Math.abs(s.x - g.boss.x) < 3.9 && Math.abs(s.y - g.boss.y) < 1.9) { hitBoss(g, s, out); return false; }
    return true;
  });
  if (g.frozen) return;
  g.drops = g.drops.filter((d) => {
    d.x = clamp(d.x + d.vx * dt, -FIELD.half, FIELD.half); d.y += d.vy * dt; if (g.phase !== "play") return d.y > FIELD.world;
    for (let n = 0; n < g.shields.length; n++) { const s = g.shields[n], i = s.cells.findIndex((on, k) => { if (!on) return false; const c = cellAt(s, k); return Math.abs(c.x - d.x) < 0.34 && Math.abs(c.y - d.y) < 0.24; });
      if (i < 0) continue; const at = cellAt(s, i), gone = s.cells.flatMap((on, k) => { const c = cellAt(s, k); return on && (k === i || (Math.hypot(c.x - at.x, c.y - at.y) < SHIELD.cell * 1.5 && chance() < 0.62)) ? [k] : []; }); for (const k of gone) s.cells[k] = false; out.push({ kind: "crumble", x: d.x, y: d.y, shield: n, cells: gone }); return false; }
    for (const who of ["child", "mate"] as const) { const s = g[who]; if (s.away || s.bubble || s.safe || (who === "mate" && g.mate.taken)) continue; if (Math.hypot(s.x - d.x, d.y) < 0.82) { catchShip(g, who, out); return false; } }
    if (d.y > FIELD.world) return true; splat(g, d.x, out); return false;
  });
}

// ---------- presents and the pet: whatever glows can be caught by flying to it ----------
function gifts(g: Game, dt: number, out: Happening[]): void {
  const q = g.gift; if (!q) return; if (q.y > 0) q.y = Math.max(0, q.y - 5 * dt); else q.t += dt; if (q.t > 7) { g.gift = null; return; }
  if (q.y < 0.8 && !g.child.bubble && !g.child.away && Math.abs(g.child.x - q.x) < 1.1) { g.gift = null; g.triple = 9; out.push({ kind: "giftCaught" }); }
}
function pets(g: Game, dt: number, out: Happening[]): void {
  const p = g.pet; if (g.boss?.stage === 3) { p.token = null; return; }
  if (g.comet) sweep(g, out);
  if (!p.token) { p.charge = Math.min(1, p.charge + dt / 60); if (p.charge >= 1) { p.token = { x: g.child.x > 0 ? -7.4 : 7.4 }; out.push({ kind: "petReady" }); } return; }
  if (g.child.bubble || g.child.away || Math.abs(g.child.x - p.token.x) > 0.9) return;
  p.token = null; p.charge = 0; const power = PET_POWERS[g.pick]; out.push({ kind: "petCalled", power });
  if (power === "ice") g.frozen = 5; if (power === "flowers") { g.colour = Math.min(1, g.colour + 0.45); g.shields = newShields(); g.drops = []; } if (power === "comet") { g.comet = 1.2; g.drops = []; if (g.boss) for (let i = 0; i < 14; i++) hitBoss(g, { x: g.boss.x - 3 + i * 0.5, y: g.boss.y - 0.8 }, out); }
}
/** The comet flies along the lowest invaders, from the left to the right. */
function sweep(g: Game, out: Happening[]): void {
  const x = -FIELD.half + (1 - g.comet / 1.2) * FIELD.half * 2, low = Math.min(...g.invaders.map((v) => v.y)); for (const v of g.invaders.filter((q) => q.y < low + 1.3 && Math.abs(q.x - x) < 0.8)) { v.hp -= 4; if (v.hp <= 0) letGo(g, v, "pet", out, () => 0); }
}

// ---------- the boss ----------
function hitBoss(g: Game, s: { x: number; y: number }, out: Happening[]): void {
  const b = g.boss!, eye = Math.abs(s.x - b.x) < 1.15; if (g.mate.taken) { if (!eye) { out.push({ kind: "bossHit", x: s.x, y: s.y, eye, left: b.hp }); return; } b.eye++; out.push({ kind: "bossHit", x: s.x, y: s.y, eye, left: b.hp }); if (b.eye >= 7) letMateGo(g, out); return; }
  b.hp = Math.max(b.stage === 1 ? b.stage2 : 0, b.hp - (eye ? 2 : 1)); out.push({ kind: "bossHit", x: s.x, y: s.y, eye, left: b.hp }); g.pet.charge = Math.min(1, g.pet.charge + 0.003);
  if (b.stage === 1 && b.hp <= b.stage2) { b.stage = 2; b.eye = 0; b.held = 0; out.push({ kind: "bossAngry" }); if (!g.mate.away) { g.mate.taken = true; g.mate.bubble = STEP; g.drops = []; out.push({ kind: "mateTaken" }); } }
  else if (b.stage === 2 && b.hp <= 0) { b.stage = 3; g.drops = []; g.gift = null; g.saucer = null; g.child.bubble = g.mate.bubble = 0; g.meet = 0; g.mate.want = g.child.x > b.x ? b.x - 3.4 : b.x + 3.4; for (const v of [...g.invaders]) letGo(g, v, "boss", out, () => 0); g.invaders = []; out.push({ kind: "together" }); }
}
const letMateGo = (g: Game, out: Happening[]) => { g.mate.taken = false; g.mate.bubble = 0; g.mate.safe = 2; g.mate.x = clamp(g.boss!.x, -edge, edge); g.team = TEAM_HELP; g.boss!.held = 0; out.push({ kind: "mateRescued" }); };
function bossMoves(g: Game, dt: number, out: Happening[], chance: () => number): void {
  const b = g.boss!; if (b.stage === 3) { b.x += -b.x * dt * 1.5; return; } void chance;
  if (g.mate.taken) { b.held += dt; g.mate.x = b.x; if (b.held > 14) letMateGo(g, out); }
  b.x += b.dir * (g.mate.taken ? 1.1 : b.stage === 2 ? 2.7 : 1.9) * dt / (1 + 0.15 * g.ease); if (Math.abs(b.x) > 3.9) { b.x = 3.9 * Math.sign(b.x); b.dir = -Math.sign(b.x); }
  b.y = 9.6 + Math.sin(g.t * 0.9) * 0.45;
}
/** The boss is beaten when the two friends fly side by side. If the child does not come, her companion does. */
function meeting(g: Game, dt: number, out: Happening[]): void {
  g.meet += dt; const near = Math.abs(g.child.x - g.mate.x) < 1.9; if (g.meet > 7 && !g.mate.away) g.mate.want = g.child.x;
  if (g.meet < 1.2 || !near) return; g.phase = "won"; g.colour = 1; free(g); out.push({ kind: "saved" });
}

// ---------- for her companion's voice ----------
/** The moments a companion may want to say something about. The game never speaks; it says what just happened. */
export type Moment = "waveStart" | "mateCaught" | "mateFreed" | "childCaught" | "childFreed" | "petReady" | "petCame" | "saucerHit" | "cleared" | "lost" | "bossCame" | "danger" | "townSaved" | "mateTaken" | "mateRescued" | "together" | "saved";
const SAID: Record<Moment, string> = {
  waveStart: "A new wave has just flown in.", mateCaught: "You are caught in a bubble. The child can free you by flying to you.", mateFreed: "The child just flew over and freed you from a bubble. Now you both shoot faster for a few seconds.",
  childCaught: "The child is caught in a bubble. Your ship is flying over to help.", childFreed: "You just freed the child from a bubble.", petReady: "The pet is ready. A glowing paw is waiting at the side; the child calls the pet by flying to it.",
  petCame: "The child just called the pet and it is helping.", saucerHit: "The child just hit the golden saucer. A present is falling.", cleared: "The wave is over. Every invader is happy now and floated down to the world.", lost: "The world lost its colour. The same wave starts again by itself and is a little easier.",
  danger: "A great ball of gloom is falling on the town. You are diving under it to hold it up.", townSaved: "You just caught the great ball of gloom and saved the town. The child's stars slowed it down for you.",
  bossCame: "The giant boss has arrived.", mateTaken: "The boss has pulled you up with its light. The child can free you by hitting its eye.", mateRescued: "The child just rescued you from the boss.", together: "The boss is nearly beaten. The child must fly right next to you, so that you two can finish it together.", saved: "You two saved the world. The boss was only a lost little alien, and now everyone is dancing.",
};
/** What her companion is told on a call, said to the companion ("you"): what both players can see, and only when it changes. */
export function invaderFacts(now: { scene: "door" | "play" | "end"; game: Pick<Game, "wave" | "colour" | "pick">; last?: Moment }): string[] {
  if (now.scene === "door") return ["You and the child are about to protect a small floating world from gloomy space invaders. The game has not started yet.", "The child picks which pet comes along by clicking it."];
  if (now.scene === "end") return [SAID.saved, "The game is over and everyone is safe."];
  const { wave, colour } = now.game;
  return ["You and the child are playing Space Invaders together, each in your own ship. Stars turn gloomy invaders happy.", wave === WAVES.length - 1 ? `This is wave ${wave + 1} of ${WAVES.length}: the boss.` : `This is wave ${wave + 1} of ${WAVES.length}.`,
    colour > 0.7 ? "The world below is full of colour." : colour > 0.35 ? "The world below has lost some of its colour." : "The world below is almost grey.", ...(now.last ? [SAID[now.last]] : []), "The game flies your ship for you. You are not told where things are."];
}
