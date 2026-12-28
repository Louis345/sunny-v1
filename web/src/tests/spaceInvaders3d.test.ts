import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUBBLE, beatFor, FIELD, invaderFacts, newGame, PET_POWERS, readyToPlay, startWave, STEP, step, TEAM_HELP, WAVES,
  type Game, type Happening, type Input,
} from "../games/spaceInvaders3dRules";
import { playLikeAChild } from "../games/spaceInvaders3dBot";
import { climb } from "../games/spaceInvaders3dSound";

/** A repeatable stand-in for chance. */
const dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const run = (g: Game, seconds: number, input: Input | ((g: Game) => Input) = {}, chance = dice(1)): Happening[] => {
  const out: Happening[] = []; for (let i = 0; i < seconds / STEP; i++) out.push(...step(g, typeof input === "function" ? input(g) : input, chance)); return out;
};
const names = (events: Happening[]) => events.map((e) => e.kind);
/** A wave already in play, with nobody shooting back unless the test asks for it. */
const quiet = (wave = 0): Game => { const g = newGame("frostkit"); startWave(g, wave); readyToPlay(g); g.calm = true; g.mate.away = true; g.child.safe = g.mate.safe = 0; return g; };
const drop = (g: Game, x: number, y: number) => g.drops.push({ id: 9000 + g.drops.length, x, y, vx: 0, vy: -5 });

describe("the march", () => {
  it("goes sideways, steps down at the edge and turns round", () => {
    const g = quiet(); g.child.away = true; const y = g.fleet.y, dir = g.fleet.dir; let turned = 0;
    for (let i = 0; i < 20 / STEP && !turned; i++) if (names(step(g, {}, dice(1))).includes("turn")) turned++;
    expect(turned).toBe(1); expect(g.fleet.dir).toBe(-dir); expect(g.fleet.y).toBeLessThan(y);
    for (const v of g.invaders) expect(Math.abs(v.x)).toBeLessThanOrEqual(FIELD.half + 0.01);
  });
  it("beats faster as fewer are left, and never slower", () => {
    for (let left = 2; left <= 24; left++) expect(beatFor(left - 1, 24, 0)).toBeLessThanOrEqual(beatFor(left, 24, 0));
    expect(beatFor(1, 24, 0)).toBeLessThan(beatFor(24, 24, 0) / 2.5);
  });
  it("sounds higher as fewer are left, never lower, and stays within half an octave", () => {
    let before = 0; for (let k = 0; k <= 1.001; k += 0.05) { expect(climb(k)).toBeGreaterThanOrEqual(before); before = climb(k); }
    expect(climb(0)).toBe(1); expect(climb(1)).toBeGreaterThan(1.3); expect(climb(5)).toBeLessThan(1.42); expect(climb(-1)).toBe(1);
  });
  it("loses the wave when the fleet comes down to the ships", () => {
    const g = quiet(); g.child.away = true; g.fleet.y -= 6; const seen = names(run(g, 30)); expect(seen).toContain("lost"); expect(seen.filter((k) => k === "lost")).toHaveLength(1);
  });
});

describe("stars and drops", () => {
  it("a star frees the invader it touches, once, and is used up", () => {
    const g = quiet(), v = g.invaders[0], n = g.invaders.length; g.child.away = true; g.shots.push({ id: 1, x: v.x, y: v.y - 1, vx: 0, by: "child" });
    const freed = run(g, 0.2).filter((e) => e.kind === "freed"); expect(freed).toHaveLength(1); expect(freed[0]).toMatchObject({ id: v.id, by: "child" }); expect(g.invaders).toHaveLength(n - 1); expect(g.shots).toHaveLength(0);
  });
  it("shoots by itself in a steady rhythm, faster when she taps, never as fast as frames", () => {
    const rate = (input: Input) => { const g = quiet(); g.invaders.forEach((v) => { v.hp = 999; }); return names(run(g, 4, input)).filter((k) => k === "shoot").length / 4; };
    const alone = rate({}), tapping = rate({ fire: true }); expect(alone).toBeGreaterThan(2); expect(tapping).toBeGreaterThan(alone * 1.3); expect(tapping).toBeLessThan(8);
  });
  it("her own stars fly through the shields; drops crumble them", () => {
    const g = quiet(), s = g.shields[1], count = () => g.shields.flatMap((q) => q.cells).filter(Boolean).length, all = count(); g.child.away = true;
    g.shots.push({ id: 1, x: s.x, y: 0, vx: 0, by: "child" }); run(g, 0.3); expect(count()).toBe(all);
    drop(g, s.x + 0.2, 4); const seen = names(run(g, 1)); expect(seen).toContain("crumble"); expect(seen).not.toContain("splat"); expect(count()).toBeLessThan(all); expect(count()).toBeGreaterThan(all - 9);
  });
  it("a star pops a drop in the air", () => {
    const g = quiet(); g.child.away = true; drop(g, 0, 5); g.shots.push({ id: 1, x: 0, y: 3, vx: 0, by: "child" }); expect(names(run(g, 0.3))).toContain("fizz"); expect(g.drops).toHaveLength(0);
  });
  it("a drop that reaches the world takes some of its colour, and a world without colour loses the wave", () => {
    const g = quiet(); g.child.away = true; drop(g, 0, 0.5); const seen = names(run(g, 1)); expect(seen).toContain("splat"); expect(g.colour).toBeLessThan(1); expect(g.colour).toBeGreaterThan(0.8); expect(g.phase).toBe("play");
    g.colour = 0.01; drop(g, 0, 0.5); expect(names(run(g, 1))).toContain("lost");
  });
});

describe("the two friends help each other", () => {
  it("a hit puts her in a bubble, not out of the game, and her companion flies over and frees her", () => {
    const g = quiet(); g.mate.away = false; g.mate.x = 6; g.child.x = -6; g.child.cool = 2; g.mate.cool = 2; drop(g, -6, 1); const seen = run(g, 4, { x: -6 }), k = names(seen);
    expect(seen.find((e) => e.kind === "bubbled")).toMatchObject({ who: "child" }); expect(seen.find((e) => e.kind === "unbubbled")).toMatchObject({ who: "child", by: "mate" }); expect(k).not.toContain("lost"); expect(g.child.bubble).toBe(0);
  });
  it("cannot shoot in a bubble, and cannot be hit again just after it", () => {
    const g = quiet(); g.child.bubble = 0.01; expect(names(run(g, 1))).not.toContain("shoot"); g.child.bubble = 0; g.child.safe = 1; drop(g, 0, 0.6); expect(names(run(g, 0.3))).not.toContain("bubbled");
  });
  it("her companion caught in a bubble is freed by flying to her, and both then shoot better for a while", () => {
    const g = quiet(); g.mate.away = false; g.mate.x = 5; g.mate.bubble = 0.01; const seen = run(g, 1.6, { x: 5 });
    expect(seen.find((e) => e.kind === "unbubbled")).toMatchObject({ who: "mate", by: "child" }); expect(g.team).toBeGreaterThan(0); expect(g.team).toBeLessThanOrEqual(TEAM_HELP);
  });
  it("a companion nobody helps still comes back, and so do two friends in bubbles at once", () => {
    const g = quiet(); g.mate.away = false; g.mate.x = 7; g.mate.bubble = 0.01; expect(names(run(g, BUBBLE.alone + 0.5, { x: -8 }))).toContain("unbubbled");
    g.child.bubble = g.mate.bubble = 0.01; g.child.x = -8; g.mate.x = 8; run(g, BUBBLE.both + 0.5); expect(g.child.bubble + g.mate.bubble).toBe(0);
  });
  it("covers the side the child is not on", () => {
    for (const side of [-1, 1]) { const g = quiet(); g.mate.away = false; g.invaders.forEach((v) => { v.hp = 999; }); let sum = 0, n = 0; run(g, 8, (now) => { if (now.t > 3) { sum += now.mate.x; n++; } return { x: side * 6 }; }); expect(Math.sign(sum / n)).toBe(-side); }
  });
  it("is a real helper but leaves most of the wave to the child", () => {
    let mate = 0, all = 0; for (let s = 1; s <= 8; s++) for (const e of playLikeAChild({ seed: s, waves: [0, 1] }).events) if (e.kind === "freed") { all++; if (e.by === "mate") mate++; }
    expect(mate / all).toBeGreaterThan(0.15); expect(mate / all).toBeLessThan(0.45);
  });
});

describe("the pet", () => {
  const ready = (pet: keyof typeof PET_POWERS) => { const g = newGame(pet); startWave(g, 0); readyToPlay(g); g.calm = true; g.mate.away = true; g.pet.charge = 1; return g; };
  it("waits at the far side when it is ready, and only comes when she flies to it", () => {
    const g = ready("frostkit"); g.child.x = 5; const seen = names(run(g, 3, { x: 5 })); expect(seen).toContain("petReady"); expect(seen).not.toContain("petCalled"); expect(g.pet.token!.x).toBeLessThan(0);
    const later = names(run(g, 3, { x: g.pet.token!.x })); expect(later).toContain("petCalled"); expect(g.pet.token).toBeNull(); expect(g.pet.charge).toBeLessThan(1);
  });
  const call = (pet: keyof typeof PET_POWERS, before: (g: Game) => void = () => {}) => { const g = ready(pet); before(g); step(g, {}, dice(1)); g.child.x = g.pet.token!.x; g.child.away = true; g.child.away = false; const seen = [...step(g, { x: g.child.x }, dice(1))]; return { g, seen }; };
  it("ice: the whole fleet stands still for a few seconds, then marches on", () => {
    const { g } = call("frostkit"), x = g.fleet.x; g.child.away = true; expect(g.frozen).toBeGreaterThan(3); run(g, 2); expect(g.fleet.x).toBe(x); run(g, 5); expect(g.frozen).toBe(0); expect(g.fleet.x).not.toBe(x);
  });
  it("flowers: colour and shields come back", () => {
    const { g } = call("dewbun", (now) => { now.colour = 0.3; now.shields.forEach((s) => s.cells.fill(false)); drop(now, 0, 6); }); expect(g.colour).toBeGreaterThan(0.6); expect(g.shields.every((s) => s.cells.some(Boolean))).toBe(true); expect(g.drops).toHaveLength(0);
  });
  it("comet: sweeps the lowest row away", () => {
    const { g, seen } = call("emberleaf"), n = g.invaders.length; g.child.away = true; const freed = [...seen, ...run(g, 2)].filter((e) => e.kind === "freed" && e.by === "pet"); expect(freed.length).toBeGreaterThanOrEqual(6); expect(g.invaders.length).toBeLessThanOrEqual(n - freed.length);
  });
});

describe("the bonus saucer", () => {
  it("drops a present that gives three stars at once for a while", () => {
    const g = quiet(); g.saucer = { x: 0, y: FIELD.saucer, dir: 1 }; g.shots.push({ id: 1, x: 0, y: FIELD.saucer - 0.6, vx: 0, by: "child" });
    expect(names(run(g, 0.1))).toContain("saucerHit"); const seen = names(run(g, 5, (now) => ({ x: now.gift?.x ?? now.child.x }))); expect(seen).toContain("giftCaught"); expect(g.triple).toBeGreaterThan(0); g.shots = []; g.child.cool = 0; step(g, { fire: true }, dice(1)); expect(g.shots.filter((s) => s.by === "child")).toHaveLength(3);
  });
});

describe("every wave plays differently", () => {
  it("one marches, two swoops down, three turns in rings with big ones that split, four is the boss", () => {
    expect(WAVES.map((w) => w.shape)).toEqual(["rows", "swoop", "rings", "boss"]);
    const dives = (wave: number) => { const g = quiet(wave); g.calm = false; g.child.away = true; return names(run(g, 12)).filter((k) => k === "dive").length; }; expect(dives(0)).toBe(0); expect(dives(1)).toBeGreaterThan(2);
    const g = quiet(2), big = g.invaders.find((v) => v.big)!; expect(big).toBeTruthy(); const n = g.invaders.length; expect(n).toBeGreaterThan(15); big.hp = 1; g.child.away = true; g.shots.push({ id: 1, x: big.x, y: big.y - 0.2, vx: 0, by: "child" }); expect(names(run(g, 0.1))).toContain("split"); expect(g.invaders.length).toBe(n + 2);
  });
  it("sends a second squad, laid out another way, before a wave is over", () => {
    const g = quiet(0), first = g.invaders.length; g.child.away = true; g.invaders = []; const seen = names(run(g, 0.1)); expect(seen).toContain("squad"); expect(seen).not.toContain("cleared"); expect(g.invaders.length).toBeGreaterThan(15); expect(g.invaders.length).not.toBe(first);
    readyToPlay(g); g.invaders = []; expect(names(run(g, 0.1))).toContain("cleared");
  });
  it("in the rings everybody keeps moving round the big one", () => {
    const g = quiet(2), v = g.invaders.find((q) => !q.big)!, dx = v.x - g.fleet.x, dy = v.y - g.fleet.y; g.child.away = true; run(g, 2); expect(Math.hypot(v.x - g.fleet.x - dx, v.y - g.fleet.y - dy)).toBeGreaterThan(0.8);
  });
});

describe("losing is gentle", () => {
  it("the same wave starts again by itself, with a full world, and is easier each time", () => {
    const g = quiet(1); g.colour = 0.001; g.child.away = true; drop(g, 0, 0.4); const at = g.t, seen = run(g, 12), k = names(seen); expect(k).toContain("lost"); expect(k).toContain("waveStart"); expect(g.wave).toBe(1); expect(g.ease).toBe(1); expect(g.colour).toBe(1); expect(g.child.bubble).toBe(0);
    expect(seen.findIndex((e) => e.kind === "waveStart")).toBeGreaterThan(-1); expect(g.t - at).toBeLessThan(13); expect(beatFor(10, 24, 1)).toBeGreaterThan(beatFor(10, 24, 0));
  });
  it("a boss that wins a round comes back as hurt as it was, not whole", () => {
    const g = quiet(3); g.boss!.hp = g.boss!.stage2 - 3; g.boss!.stage = 2; g.colour = 0; g.child.away = true; run(g, 8); expect(g.wave).toBe(3); expect(g.boss!.hp).toBeLessThanOrEqual(g.boss!.stage2);
  });
});

describe("the boss", () => {
  it("takes her companion away; hitting its eye brings the companion back", () => {
    const g = quiet(3); g.mate.away = false; g.boss!.hp = g.boss!.stage2 + 1; const x = () => g.boss!.x; g.shots.push({ id: 1, x: x(), y: g.boss!.y - 1, vx: 0, by: "child" });
    const k = names(run(g, 12, () => ({ x: x() }))); expect(k).toContain("mateTaken"); expect(k).toContain("mateRescued"); expect(k.indexOf("mateRescued")).toBeGreaterThan(k.indexOf("mateTaken")); expect(g.mate.taken).toBe(false);
  });
  it("at the end the two ships must meet; that saves the world, and it is said once", () => {
    const g = quiet(3); g.mate.away = false; g.boss!.stage = 2; g.boss!.hp = 1; g.shots.push({ id: 1, x: g.boss!.x, y: g.boss!.y - 1, vx: 0, by: "child" }); const k = names(run(g, 9, () => ({ x: g.mate.x })));
    expect(k).toContain("together"); expect(k.filter((n) => n === "saved")).toHaveLength(1); expect(g.phase).toBe("won"); expect(names(run(g, 5))).not.toContain("lost");
  });
});

describe("her companion saves the town", () => {
  /** The second wave, thinned out enough for the great gloom ball to come. */
  const danger = (): Game => { const g = quiet(1); g.mate.away = false; g.child.away = true; g.invaders.length = 8; g.invaders.forEach((v) => { v.hp = 999; }); return g; };
  it("a great ball of gloom falls on the town, she dives under it, holds it up and the world gets colour back", () => {
    const g = danger(); g.colour = 0.5; const seen = run(g, 9), kinds = names(seen);
    expect(kinds.filter((k) => k === "danger" || k === "held" || k === "townSaved")).toEqual(["danger", "held", "townSaved"]);
    expect(g.colour).toBeGreaterThan(0.7); expect(g.guard).toBeNull(); expect(kinds).not.toContain("splat");
  });
  it("reaches it from the other end of the sky, and nothing can catch her while she holds it", () => {
    const g = danger(); run(g, 0.1); expect(g.guard).not.toBeNull(); g.mate.x = g.guard!.x > 0 ? -8 : 8; let caught = false;
    for (let i = 0; i < 9 / STEP; i++) { if (g.guard) drop(g, g.mate.x, 0.6); caught ||= step(g, {}, dice(3)).some((e) => e.kind === "bubbled" && e.who === "mate"); if (names(step(g, {}, dice(4))).includes("townSaved")) break; }
    expect(caught).toBe(false); expect(g.guard).toBeNull();
  });
  it("the child's stars slow the ball but cannot stop it: they do it together", () => {
    const far = (help: boolean) => { const g = danger(); run(g, 0.05); for (let i = 0; i < 1.5 / STEP; i++) { if (help && i % 25 === 0) g.shots.push({ id: 5000 + i, x: g.guard!.x, y: g.guard!.y - 1.6, vx: 0, by: "child" }); step(g, {}, dice(1)); } return g.guard!.y; };
    expect(far(true)).toBeGreaterThan(far(false)); expect(far(true)).toBeLessThan(FIELD.top);
  });
  it("comes at most once in a wave, and a wave never ends while she is holding it", () => {
    const g = danger(); run(g, 4); expect(g.guard).not.toBeNull(); g.invaders = []; g.squad = 1; step(g, {}, dice(1)); expect(g.phase).toBe("play"); const kinds = names(run(g, 5)); expect(kinds.filter((k) => k === "townSaved")).toHaveLength(1); expect(kinds).toContain("cleared");
  });
  it("she saves the town and the child saves her in every whole game, however well or badly it is played", () => {
    for (const skill of [0.2, 0.6, 1]) for (let seed = 1; seed <= 6; seed++) { const kinds = names(playLikeAChild({ seed, skill }).events); expect(kinds.filter((k) => k === "townSaved").length, `skill ${skill} seed ${seed}`).toBeGreaterThanOrEqual(1); expect(kinds).toContain("mateRescued"); expect(kinds).toContain("saved"); }
  });
});

describe("a whole game", () => {
  it("played like a child it is won in three to five minutes, for every pet, and never gets stuck", () => {
    const times: number[] = [], losses: number[] = [];
    for (const pet of Object.keys(PET_POWERS) as (keyof typeof PET_POWERS)[]) for (let s = 1; s <= 6; s++) { const r = playLikeAChild({ seed: s, pet }); expect(r.game.phase).toBe("won"); times.push(r.game.t); losses.push(r.events.filter((e) => e.kind === "lost").length); }
    const mean = times.reduce((a, b) => a + b) / times.length; console.log(` 🎮 [space-invaders-3d] [bot] minutes=${times.map((t) => (t / 60).toFixed(1)).join(" ")} losses=${losses.join("")}`);
    expect(mean / 60).toBeGreaterThan(3); expect(mean / 60).toBeLessThan(5); expect(losses.reduce((a, b) => a + b) / losses.length).toBeLessThan(1);
  });
  it("is still won by a slow, clumsy player, because it gets easier", () => {
    for (let s = 1; s <= 5; s++) { const r = playLikeAChild({ seed: s, skill: 0.25 }); expect(r.game.phase).toBe("won"); expect(r.game.t / 60).toBeLessThan(9); }
  });
  it("a ship nobody steers stops shooting", () => { const g = quiet(); run(g, 6, { x: 0 }); expect(names(run(g, 3, { x: 0 }))).not.toContain("shoot"); expect(names(run(g, 1, { x: 4 }))).toContain("shoot"); });
  it("cannot be won by leaving it alone, but never ends either: it keeps offering the first wave", () => {
    const g = newGame("dewbun"); startWave(g, 0); const k = names(run(g, 400, {}, dice(3))); expect(k).not.toContain("saved"); expect(k.filter((n) => n === "lost").length).toBeGreaterThan(0);
  });
  it("keeps every number sane through a whole game", () => {
    playLikeAChild({ seed: 5, each: (g) => { const all = [g.colour, g.child.x, g.mate.x, ...g.invaders.flatMap((v) => [v.x, v.y]), ...g.drops.flatMap((d) => [d.x, d.y])]; if (!all.every(Number.isFinite) || g.colour < 0 || g.colour > 1 || Math.abs(g.child.x) > FIELD.half + 0.01 || g.shots.length > 60 || g.drops.length > 16) throw new Error("not sane"); } });
  });
});

describe("what her companion is told", () => {
  it("names each big moment in plain words, says nothing about learning, and only what both can see", () => {
    const g = quiet(1); const facts = invaderFacts({ scene: "play", game: g, last: "mateFreed" }).join(" "); expect(facts).toContain("wave 2 of 4"); expect(facts).toMatch(/freed you/); expect(facts).not.toMatch(/score|accuracy|lesson|word/i);
    expect(invaderFacts({ scene: "door", game: g }).join(" ")).toContain("not started");
  });
});

// Owner, 2026-12-28: "This should be her spelling." It is a prize behind a tutor door, like air hockey.
describe("the big Space Invaders, in the kiosk", () => {
  const read = (file: string) => readFileSync(resolve(__dirname, "../..", file), "utf8"), game = read("src/games/spaceInvaders3d.ts"), page = read("public/games/space-invaders-3d.html");
  it("asks only who her companion is, and never speaks", () => {
    expect(game.match(/\/api\/[\w/-]*/g)).toEqual(["/api/companion/current/"]); expect(game).not.toMatch(/speechSynthesis|SpeechSynthesis/);
  });
  it("reports one finished game through the shared contract, as play with nothing graded", () => {
    expect(game).toContain("spaceInvaders3dComplete"); expect(page).toContain("window.spaceInvaders3dComplete"); expect(page).toContain("sendNodeComplete({"); expect(page).toContain("flaggedWords: []"); expect(page).toContain("/games/_contract.js");
  });
  it("is built with the site, where its page looks for it, and has its clip and picture for the curtain", () => {
    expect(read("package.json")).toContain("vite.space-invaders-3d.config.ts"); expect(read("vite.space-invaders-3d.config.ts")).toContain("dist/games/space-invaders-3d"); expect(page).toContain('src="/games/space-invaders-3d/game.js"');
    for (const file of ["demo.webm", "demo.mp4", "poster.jpg"]) expect(existsSync(resolve(__dirname, "../../public/bonus/curtain/prize", `space-invaders-3d-${file}`)), file).toBe(true);
  });
});
