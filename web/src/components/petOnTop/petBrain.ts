import { PET_PERSONALITY, type PetTrick } from "../../../../src/shared/petPersonality";

/** The page it lives on, in pixels. `rest` is the quiet spot by her companion; `free` says nothing she can press is there. */
export interface PetWorld { width: number; height: number; rest: { x: number; y: number }; free: (x: number, y: number) => boolean }
export type PetState = "coming" | "resting" | "walking" | "asleep" | "cheering" | "leaving" | PetTrick;
/** What to draw now. x, y is where its feet are; lift is how far it is above them. Turns are in radians: 0 faces her. */
export interface PetNow { x: number; y: number; lift: number; turn: number; roll: number; squash: number; size: number; alpha: number; moving: boolean; speed: number; asleep: boolean }

const TRICK_SECONDS: Record<PetTrick, number> = { cuddle: 2.6, hide: 3, doze: 4, bounce: 2.2, race: 2.6, boo: 2.2, loop: 2.8, twirl: 2 };
const CHEER_SECONDS = 1.4;
export const PET_HOME_SECONDS = 1.5;
const EDGE = 70; // half a pet and a little
const { sin, cos, PI, min, max, abs, hypot } = Math;
const ease = (t: number) => { const u = min(1, max(0, t)); return u * u * (3 - 2 * u); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * How one pet behaves, with no drawing in it. It comes in from outside the page, then rests, wanders a little and rests
 * again; `calm` (schoolwork is open) lays it down by her companion until the work is over.
 */
export function createPetBrain(id: string, random: () => number = Math.random) {
  const nature = PET_PERSONALITY[id] ?? PET_PERSONALITY.lumipuff, floats = nature.gait === "swim" || nature.gait === "fly";
  let state: PetState = "coming", clock = 0, rest = 0, quiet = false, over = false;
  let x = -EDGE * 2, y = 0, turn = 1.2, from = { x: 0, y: 0 }, to = { x: 0, y: 0 }, road: Array<{ x: number; y: number }> | null = null, seconds = 1;
  const go = (next: PetState) => { state = next; clock = 0; };
  const settle = () => { rest = mix(13, 5, nature.energy) * (0.7 + 0.6 * random()); go("resting"); };
  const walkTo = (spot: { x: number; y: number }, speed = mix(95, 170, nature.energy)) => { from = { x, y }; to = spot; seconds = max(0.5, hypot(to.x - x, to.y - y) / speed); go("walking"); };
  /** The way in: hoppers bounce up over the page, swimmers and flyers sweep across it, the rest run in along the bottom. */
  const wayIn = (world: PetWorld) => {
    const { width: w, height: h } = world, end = world.rest.x > w / 2 ? 1 : 0, at = (u: number, v: number) => ({ x: (end ? u : 1 - u) * w, y: v * h });
    if (floats) return [at(-0.15, 0.7), at(0.2, 0.42), at(0.62, 0.3), at(0.88, 0.42), at(0.6, 0.66), { ...world.rest }];
    if (nature.gait === "hop") return [at(-0.1, 0.9), at(0.12, 0.8), at(0.24, 0.52), at(0.4, 0.72), at(0.54, 0.55), at(0.68, 0.85), { ...world.rest }];
    return [at(-0.1, 0.97), { ...world.rest }];
  };
  const wander = (world: PetWorld) => {
    for (let i = 0; i < 12; i++) {
      const reach = mix(160, 480, nature.energy), spot = { x: min(world.width - EDGE, max(EDGE, x + (random() * 2 - 1) * reach)), y: world.height * (floats ? mix(0.62, 0.94, random()) : mix(0.9, 0.97, random())) };
      if (abs(spot.x - x) > 60 && world.free(spot.x, spot.y)) { walkTo(spot); return; }
    }
    if (!world.free(x, y) && hypot(world.rest.x - x, world.rest.y - y) > 8) walkTo({ ...world.rest }); else settle();
  };
  return {
    state: () => state,
    gone: () => over,
    tap: () => { if (!["coming", "leaving"].includes(state)) go(nature.tap); },
    cheer: () => { if (!["coming", "leaving"].includes(state)) go("cheering"); },
    calm: (on: boolean) => { if (quiet === on) return; quiet = on; if (state === "asleep" || state === "resting" || state === "walking") { rest = 0; go("resting"); } },
    goHome: () => { if (state !== "leaving") go("leaving"); },
    tick(dt: number, world: PetWorld): PetNow {
      clock += dt;
      const now: PetNow = { x, y, lift: 0, turn, roll: 0, squash: 0, size: 1, alpha: 1, moving: false, speed: 0, asleep: false }, was = { x, y };
      let face: number | null = null;
      if (state === "coming") {
        road ??= wayIn(world);
        const long = floats ? 4.6 : nature.gait === "hop" ? 4.2 : 3.4, u = min(1, clock / long), legs = road.length - 1, k = min(legs - 1, Math.floor(u * legs)), f = u * legs - k;
        if (floats) { // one smooth curve through the points
          const p = [road[max(0, k - 1)], road[k], road[k + 1], road[min(legs, k + 2)]], c = (a: "x" | "y") => 0.5 * (2 * p[1][a] + (p[2][a] - p[0][a]) * f + (2 * p[0][a] - 5 * p[1][a] + 4 * p[2][a] - p[3][a]) * f * f + (3 * p[1][a] - p[0][a] - 3 * p[2][a] + p[3][a]) * f ** 3);
          x = c("x"); y = c("y"); now.size = mix(nature.gait === "swim" ? 1.9 : 1.25, 1, ease(u));
        } else { x = mix(road[k].x, road[k + 1].x, f); y = mix(road[k].y, road[k + 1].y, f); if (nature.gait === "hop") { now.lift = sin(f * PI) * 90; now.squash = f < 0.12 ? -0.2 * (1 - f / 0.12) : 0.1 * sin(f * PI); } }
        now.moving = true; if (u >= 1) go("cheering");
      } else if (state === "walking") {
        const u = min(1, clock / seconds); x = mix(from.x, to.x, ease(u)); y = mix(from.y, to.y, ease(u)); now.moving = true; if (u >= 1) settle();
      } else if (state === "resting") {
        face = 0.25 * sin(clock * 0.7);
        if (quiet) { if (hypot(world.rest.x - x, world.rest.y - y) > 8) walkTo({ ...world.rest }, 260); else go("asleep"); }
        else if (clock > rest) wander(world);
      } else if (state === "asleep") { face = 0.45; now.asleep = true; if (!quiet) settle(); }
      else if (state === "cheering") { face = 0; now.lift = abs(sin(clock * PI / 0.47)) * 42; if (clock > CHEER_SECONDS) settle(); }
      else if (state === "leaving") { const u = clock / PET_HOME_SECONDS; now.lift = 20 + u * u * 260; turn += dt * (4 + 14 * u); now.size = 1 - 0.9 * ease((u - 0.35) / 0.65); now.alpha = 1 - ease((u - 0.6) / 0.4); if (u >= 1) over = true; }
      else {
        const u = min(1, clock / TRICK_SECONDS[state]), swell = sin(u * PI); face = 0;
        if (state === "cuddle") { now.size = 1 + 0.3 * ease(swell * 1.6); now.roll = 0.22 * sin(clock * 5) * swell; now.squash = -0.06 * swell; }
        if (state === "hide") { const down = u < 0.2 ? ease(u / 0.2) : u < 0.5 ? 1 : 1 - ease((u - 0.5) / 0.4) * (u < 0.72 ? 0.55 : 1); now.squash = -0.75 * down; now.size = 1 - 0.25 * down; now.alpha = 1 - 0.55 * down; }
        if (state === "doze") { now.asleep = u > 0.3; now.size = 1 + 0.12 * sin(min(1, u / 0.3) * PI); now.roll = 0.1 * sin(clock * 1.5); }
        if (state === "bounce") { const hop = abs(sin(u * PI * 4)); now.lift = hop * 70; now.squash = 0.14 * hop - 0.1; }
        if (state === "race") { const side = x > world.width / 2 ? -1 : 1, run = sin(u * PI); now.x = x + side * run * min(420, world.width * 0.35); face = (cos(u * PI) > 0 ? side : -side) * 1.3; now.moving = true; now.speed = 420; }
        if (state === "boo") { now.size = u < 0.12 ? 1 - u / 0.12 : u < 0.5 ? 0.01 : 1 + 0.45 * sin(min(1, (u - 0.5) / 0.3) * PI); now.alpha = u < 0.5 && u > 0.1 ? 0 : 1; }
        if (state === "loop") { const a = ease(u) * 2 * PI; now.x = x + sin(a) * 90; now.lift = (1 - cos(a)) * 80; now.roll = -a; face = 1.2 * swell; now.speed = 150; }
        if (state === "twirl") { now.squash = u < 0.25 ? -0.16 * sin((u / 0.25) * PI) : 0; now.lift = u > 0.25 ? sin(((u - 0.25) / 0.75) * PI) * 36 : 0; face = null; turn = u < 0.25 ? turn * 0.85 : ease((u - 0.25) / 0.75) * 4 * PI; }
        if (u >= 1) { if (state === "twirl") turn = 0; settle(); }
      }
      if (now.moving && state !== "race" && dt > 0) { now.speed = hypot(x - was.x, y - was.y) / dt; if (abs(x - was.x) > 0.2) face = Math.sign(x - was.x) * (floats ? 1.15 : 1.25); }
      if (face !== null) turn += (face - turn) * min(1, dt * 8);
      if (now.x === was.x) now.x = x;
      now.y = y; now.turn = turn;
      return now;
    },
  };
}
