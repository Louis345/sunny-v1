/**
 * Air hockey, the rules alone: no pictures, no clock, no chance of its own. Metres and seconds, seen from above.
 * x runs left to right, z runs from her companion's end (-) to the child's end (+). Fixed steps; every contact inside a
 * step is found by sweeping, so nothing can pass through anything however fast it goes.
 */
export const W = 1.16, L = 2, PUCK = 0.066, PADDLE = 0.105, G = 0.26, CORNER = 0.2, STEP = 1 / 240, WIN = 5;
/** The fastest the puck may go, and the fastest a child's paddle may follow the finger. */
export const SPEED = 2.9, HAND = 6.5;
/** Her companion's limits: how far forward her arm goes, where she waits, how fast she is, how late she sees. */
export const HER = { front: -0.46, home: -0.7, quickest: 1.75, lateLeast: 0.13, lateMost: 0.3 };
const HX = W / 2, HZ = L / 2, WALL = 0.93, BOUNCE = 0.82, DRAG = 0.16, OWN = 1.1;

export type Side = "child" | "hers";
type Puck = { x: number; z: number; vx: number; vz: number };
type Paddle = Puck & { tx: number; tz: number; /** how long it has held the puck against a wall, and how long it must now back off */ hold: number; back: number };
export type Table = { puck: Puck; child: Paddle; hers: Paddle; score: Record<Side, number>; mode: "serve" | "play" | "goal" | "over"; wait: number; server: Side; quiet: number; half: number; halfOf: number };
export type Happening = { kind: "wall" | "hit" | "goal" | "serve" | "over"; by?: Side; x: number; z: number; force: number };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const paddle = (z: number): Paddle => ({ x: 0, z, vx: 0, vz: 0, tx: 0, tz: z, hold: 0, back: 0 });
export const newTable = (): Table => ({ puck: { x: 0, z: 0.3, vx: 0, vz: 0 }, child: paddle(0.72), hers: paddle(HER.home), score: { child: 0, hers: 0 }, mode: "serve", wait: 0.6, server: "child", quiet: 1, half: 0, halfOf: 1 });

/** Keeps a round thing of radius r on the table, rounded corners included. */
function inside(p: { x: number; z: number }, r: number, z0: number, z1: number) {
  p.x = clamp(p.x, r - HX, HX - r); p.z = clamp(p.z, z0, z1);
  const cx = HX - CORNER, cz = HZ - CORNER, dx = Math.abs(p.x) - cx, dz = Math.abs(p.z) - cz, d = Math.hypot(dx, dz);
  if (dx > 0 && dz > 0 && d > CORNER - r) { const k = (CORNER - r) / d; p.x = Math.sign(p.x) * (cx + dx * k); p.z = Math.sign(p.z) * (cz + dz * k); }
}
const insideFor = (side: Side, p: { x: number; z: number }) => side === "child" ? inside(p, PADDLE, PADDLE, HZ - PADDLE) : inside(p, PADDLE, PADDLE - HZ, HER.front);

/** Moves a paddle towards where its player wants it. The child's follows the finger; hers has her own slower arm. */
function reach(p: Paddle, side: Side, puck: Puck) {
  const fromX = p.x, fromZ = p.z, to = { x: p.tx, z: p.tz }; p.hold = Math.max(0, p.hold - STEP / 2);
  if (p.back > 0) { p.back -= STEP; const x = p.x - puck.x, z = p.z - puck.z, d = Math.hypot(x, z) || 1; to.x = p.x + x / d * 0.05; to.z = p.z + z / d * 0.05; } insideFor(side, to);
  const dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz), top = (side === "child" ? HAND : HER.quickest) * STEP, m = Math.min(d * (side === "child" ? 0.22 : 0.09), top);
  if (d > 1e-9) { p.x += dx / d * m; p.z += dz / d * m; } insideFor(side, p);
  p.vx = (p.x - fromX) / STEP; p.vz = (p.z - fromZ) / STEP; p.x = fromX; p.z = fromZ;
}

type Contact = { t: number; nx: number; nz: number; who?: Side };
/** When a point at (x,z) moving (vx,vz) first comes within r of the origin, while closing in. */
function meets(x: number, z: number, vx: number, vz: number, r: number, within: number): number {
  const b = x * vx + z * vz; if (b >= 0) return Infinity; const c = x * x + z * z - r * r; if (c <= 0) return 0;
  const a = vx * vx + vz * vz, q = b * b - a * c; if (q < 0) return Infinity; const t = (-b - Math.sqrt(q)) / a; return t <= within ? t : Infinity;
}
function firstContact(t: Table, within: number): Contact | null {
  const p = t.puck; let best: Contact | null = null; const offer = (c: Contact) => { if (c.t >= 0 && c.t <= within && (!best || c.t < best.t)) best = c; };
  const cx = HX - CORNER, cz = HZ - CORNER, sx = Math.sign(p.vx), sz = Math.sign(p.vz);
  if (sx) { const mouth = Math.abs(p.z) > HZ, at = Math.max(0, ((mouth ? G : HX) - PUCK - sx * p.x) / Math.abs(p.vx)); if (mouth || Math.abs(p.z + p.vz * at) <= cz) offer({ t: at, nx: -sx, nz: 0 }); }
  if (sz && Math.abs(p.z) <= HZ) { const at = Math.max(0, (HZ - PUCK - sz * p.z) / Math.abs(p.vz)), x = Math.abs(p.x + p.vx * at); if (x >= G && x <= cx) offer({ t: at, nx: 0, nz: -sz }); }
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const post = meets(p.x - a * G, p.z - b * HZ, p.vx, p.vz, PUCK, within);
    if (post < Infinity) { const nx = p.x + p.vx * post - a * G, nz = p.z + p.vz * post - b * HZ, d = Math.hypot(nx, nz) || 1; offer({ t: post, nx: nx / d, nz: nz / d }); }
    // The rounded corner is a bowl: the puck touches it from inside.
    const x = p.x - a * cx, z = p.z - b * cz, R = CORNER - PUCK, A = p.vx ** 2 + p.vz ** 2, B = x * p.vx + z * p.vz, q = B * B - A * (x * x + z * z - R * R);
    if (A > 1e-12 && q >= 0) { const at = Math.max(0, (-B + Math.sqrt(q)) / A), nx = x + p.vx * at, nz = z + p.vz * at; if (nx * a > 0 && nz * b > 0 && nx * p.vx + nz * p.vz > 0) { const d = Math.hypot(nx, nz) || 1; offer({ t: at, nx: -nx / d, nz: -nz / d }); } }
  }
  for (const who of ["child", "hers"] as Side[]) { const o = t[who], at = meets(p.x - o.x, p.z - o.z, p.vx - o.vx, p.vz - o.vz, PUCK + PADDLE, within); if (at < Infinity) { const nx = p.x + p.vx * at - o.x - o.vx * at, nz = p.z + p.vz * at - o.z - o.vz * at, d = Math.hypot(nx, nz) || 1; offer({ t: at, nx: nx / d, nz: nz / d, who }); } }
  return best;
}
const limit = (p: Puck) => { const s = Math.hypot(p.vx, p.vz); if (s > SPEED) { p.vx *= SPEED / s; p.vz *= SPEED / s; } };
/** Which way the wall the puck is touching faces, if it touches one. */
function wallAt(p: Puck): { x: number; z: number } | null {
  const near = 0.014, dx = Math.abs(p.x) - (HX - CORNER), dz = Math.abs(p.z) - (HZ - CORNER), d = Math.hypot(dx, dz), sx = Math.sign(p.x), sz = Math.sign(p.z);
  if (Math.abs(p.x) < G) { const x = p.x - sx * G, z = p.z - sz * HZ, post = Math.hypot(x, z); return post < PUCK + near && post > 0 ? { x: x / post, z: z / post } : null; }
  if (dx > 0 && dz > 0) return d > CORNER - PUCK - near ? { x: -sx * dx / d, z: -sz * dz / d } : null;
  if (dx > CORNER - PUCK - near) return { x: -sx, z: 0 }; return dz > CORNER - PUCK - near ? { x: 0, z: -sz } : null;
}
/** The last word after a step: the puck is on the table and clear of both paddles; a paddle that would crush it gives way. */
function settle(t: Table) {
  const p = t.puck, inMouth = Math.abs(p.z) > HZ - PUCK && Math.abs(p.x) <= G, keep = () => { if (!inMouth) inside(p, PUCK, PUCK - HZ, HZ - PUCK); };
  keep();
  for (const who of ["child", "hers"] as Side[]) {
    const o = t[who], R = PUCK + PADDLE; let dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz); if (d >= R) continue; if (d < 1e-6) { dx = 0; dz = who === "child" ? -1 : 1; d = 1; }
    p.x = o.x + dx / d * R; p.z = o.z + dz / d * R; keep(); dx = o.x - p.x; dz = o.z - p.z; d = Math.hypot(dx, dz) || 1;
    if (d < R) { o.x = p.x + dx / d * R; o.z = p.z + dz / d * R; insideFor(who, o); }
  }
  // Held for a fifth of a second, the paddle is bumped back. Pinched between a paddle and a wall it squirts out along the wall, as on a real table, instead of rattling there.
  const n = wallAt(p); if (!n) return;
  for (const o of [t.child, t.hers]) {
    const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz); if (d > PUCK + PADDLE + 0.014 || (dx * n.x + dz * n.z) / d > -0.25) continue;
    let tx = -n.z, tz = n.x; const away = (tx * dx + tz * dz) / d; if (Math.abs(away) > 0.05 ? away < 0 : tx * p.x + tz * p.z > 0) { tx = -tx; tz = -tz; }
    o.hold += STEP; if (o.hold > 0.2) { o.hold = 0; o.back = 0.3; if (tz * p.z > 0) { tx = -tx; tz = -tz; } }
    const slide = Math.max(1, p.vx * tx + p.vz * tz); p.vx = tx * slide; p.vz = tz * slide;
  }
}

/** One 240th of a second. Returns what happened, for the sounds and the pictures. */
export function step(t: Table): Happening[] {
  const out: Happening[] = [], p = t.puck; reach(t.child, "child", p); reach(t.hers, "hers", p);
  if (t.mode !== "play") {
    for (const who of ["child", "hers"] as Side[]) { t[who].x += t[who].vx * STEP; t[who].z += t[who].vz * STEP; }
    if (t.mode === "over") return out;
    t.wait -= STEP;
    if (t.mode === "goal" && t.wait <= 0) { Object.assign(p, { x: 0, z: t.server === "child" ? 0.3 : -0.42, vx: 0, vz: 0 }); t.mode = "serve"; t.wait = 0.45; out.push({ kind: "serve", by: t.server, x: 0, z: p.z, force: 0 }); }
    else if (t.mode === "serve" && t.wait <= 0) { t.mode = "play"; t.quiet = 1; t.half = 0; }
    if (t.mode === "serve") settle(t);
    return out;
  }
  let left = STEP;
  for (let guard = 0; guard < 8 && left > 0; guard++) {
    const c = firstContact(t, left), go = c ? c.t : left;
    for (const o of [p, t.child, t.hers]) { o.x += o.vx * go; o.z += o.vz * go; } left -= go; if (!c) break;
    const o = c.who ? t[c.who] : null, ux = o ? o.vx * 0.8 : 0, uz = o ? o.vz * 0.8 : 0, closing = (p.vx - ux) * c.nx + (p.vz - uz) * c.nz;
    if (closing < 0) { const k = (1 + (o ? BOUNCE : WALL)) * closing; p.vx -= k * c.nx; p.vz -= k * c.nz; if (o) { const s = p.vx * c.nx + p.vz * c.nz, u = o.vx * c.nx + o.vz * c.nz; if (s < u) { p.vx += (u - s) * c.nx; p.vz += (u - s) * c.nz; } } limit(p); if (c.who === "child" && p.vz > OWN) p.vz = OWN; } // her own knock towards her own goal is a slow one
    if (o) { const gap = (o.vx - p.vx) * c.nx + (o.vz - p.vz) * c.nz; if (gap > -1e-6) { o.vx -= (gap + 1e-6) * c.nx; o.vz -= (gap + 1e-6) * c.nz; } } // the puck is at top speed: the paddle pushes it, never into it
    if (closing < -0.04) { if (!c.who || t.quiet > 0.05) out.push({ kind: c.who ? "hit" : "wall", by: c.who, x: p.x - c.nx * PUCK, z: p.z - c.nz * PUCK, force: -closing }); if (c.who) t.quiet = 0; }
  }
  if (Math.abs(p.z) > HZ) {
    const by: Side = p.z > 0 ? "hers" : "child"; t.score[by]++; t.server = by === "hers" ? "child" : "hers"; out.push({ kind: "goal", by, x: p.x, z: p.z, force: Math.abs(p.vz) });
    if (t.score[by] >= WIN) { t.mode = "over"; out.push({ kind: "over", by, x: p.x, z: p.z, force: 0 }); } else { t.mode = "goal"; t.wait = 2.3; } return out;
  }
  if (left > 1e-9 && t.quiet < 0.1) (p.z > 0 ? t.child : t.hers).back = 0.15; // jammed: whoever is holding it is bumped back
  insideFor("child", t.child); insideFor("hers", t.hers); settle(t);
  // Never stuck: a puck nobody has touched for a while, or that crawls about in one half, floats to a spot its player can reach.
  const drag = Math.exp(-DRAG * STEP); p.vx *= drag; p.vz *= drag; t.quiet += STEP; const side = p.z >= 0 ? 1 : -1; t.half = side === t.halfOf ? t.half + STEP : 0; t.halfOf = side;
  if (t.quiet > 3.5 || (t.half > 6 && Math.hypot(p.vx, p.vz) < 0.5)) { const k = 1 - Math.exp(-3 * STEP); p.vx += (-p.x * 1.2 - p.vx) * k; p.vz += ((side * 0.5 - p.z) * 1.2 - p.vz) * k; }
  return out;
}

/** The puck hit a goal post: a close call for the player shooting at that goal. */
export const closeCall = (e: Happening): Side | null => e.kind === "wall" && Math.abs(e.z) > HZ - 0.02 && Math.abs(e.x) < G + 0.02 ? (e.z < 0 ? "child" : "hers") : null;
/** What her companion is told on a call, said to the companion ("you"): what both players can see, and only when it changes. */
export function hockeyFacts(game: { scene: "door" | "play" | "end"; score: Record<Side, number>; last?: { what: "goal" | "post"; by: Side } }): string[] {
  const { child, hers } = game.score, { last } = game, lead = Math.abs(child - hers);
  if (game.scene === "door") return ["You and the child are at an air hockey table. The game has not started yet.", `The first to ${WIN} goals wins.`];
  return [
    game.scene === "end" ? `The game is over. ${child > hers ? "The child" : "You"} won ${Math.max(child, hers)} to ${Math.min(child, hers)}.` : `You and the child are playing air hockey. The first to ${WIN} goals wins.`,
    ...(game.scene === "end" ? [] : [`Score: The child ${child}, you ${hers}.`, lead ? `${child > hers ? "The child is" : "You are"} ahead by ${lead}.` : "The score is level."]),
    ...(last?.what === "goal" ? [`The last goal: ${last.by === "child" ? "the child scored on you" : "you scored on the child"}.`] : []),
    ...(last?.what === "post" ? [`The last close call: the puck hit the post of ${last.by === "child" ? "your goal, almost a goal for the child" : "the child's goal, almost a goal for you"}.`] : []),
    "The game moves your paddle for you. You are not told where the puck is.",
  ];
}

// ---------- her companion's side of the table ----------
/** How well she plays, 0 to 1: a touch better when the child leads, softer when she leads herself. */
export const skillFor = (s: Record<Side, number>) => clamp(0.55 + (s.child > s.hers ? 0.04 : 0.09) * (s.child - s.hers), 0.2, 0.75);
export type Mind = { seen: Puck[]; slip: number; aim: number; coming: boolean; plan: "wait" | "guard" | "strike"; tired: number };
export const freshMind = (): Mind => ({ seen: [], slip: 0, aim: 0, coming: false, plan: "wait", tired: 0 });
/** Decides where she wants her paddle, from the puck as it was a moment ago. `chance` is 0 to 1. */
export function herTarget(t: Table, m: Mind, dt: number, chance: () => number): void {
  const skill = skillFor(t.score), late = HER.lateMost - (HER.lateMost - HER.lateLeast) * skill, h = t.hers; m.seen.push({ ...t.puck }); while (m.seen.length > Math.max(1, late / dt)) m.seen.shift();
  if (t.mode !== "play") { m.seen = []; m.plan = "wait"; m.coming = false; if (t.mode !== "goal" || t.wait < 0.9) { h.tx = 0; h.tz = HER.home; } return; }
  const p = m.seen[0], coming = p.vz < -0.35; m.tired = Math.max(0, m.tired - dt);
  if (coming && !m.coming) m.slip = (chance() < 0.55 - 0.3 * skill ? 0.16 + 0.12 * chance() : 0.05 * chance()) * (chance() < 0.5 ? -1 : 1); // one shot, one judgement: sometimes a bad one
  m.coming = coming;
  if (coming && p.z > HER.home - 0.1) {
    let x = p.x + p.vx * Math.min(1.2, (p.z - HER.home) / -p.vz); const edge = HX - PUCK; for (let i = 0; i < 4 && Math.abs(x) > edge; i++) x = Math.sign(x) * 2 * edge - x; // she reads one bank shot off the wall
    m.plan = "guard"; h.tx = clamp(x, -0.34, 0.34) + m.slip; h.tz = HER.home; return;
  }
  if (p.z < HER.front + 0.12 && p.z > PADDLE - HZ && !m.tired) {
    if (m.plan !== "strike") { m.plan = "strike"; m.aim = (chance() - 0.5) * (1.3 - 0.8 * skill); }
    const ax = m.aim - p.x, az = HZ - p.z, d = Math.hypot(ax, az), bx = p.x - ax / d * 0.24, bz = p.z - az / d * 0.24; // the spot behind the puck, seen from where she aims
    const ready = h.z < p.z - 0.09 && Math.hypot(h.x - bx, h.z - Math.max(bz, PADDLE - HZ)) < 0.09;
    if (ready) { h.tx = p.x + ax / d * 0.22; h.tz = p.z + az / d * 0.22; m.tired = 0.32; } else if (h.z > p.z - 0.05) { h.tx = p.x + (h.x > p.x ? 0.2 : -0.2); h.tz = p.z - 0.2; } else { h.tx = bx; h.tz = bz; }
    return;
  }
  if (m.tired) return; // follow through
  m.plan = "wait"; h.tx = clamp(p.x * 0.4, -0.2, 0.2); h.tz = HER.home;
}
