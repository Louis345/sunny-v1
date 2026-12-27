import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { closeCall, freshMind, G, herTarget, HER, L, newTable, PADDLE, PUCK, SPEED, skillFor, STEP, step, W, WIN, type Mind, type Table } from "../games/airHockeyRules";

const HX = W / 2, HZ = L / 2;
/** A repeatable stand-in for chance. */
const dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const speedOf = (t: Table) => Math.hypot(t.puck.vx, t.puck.vz);
const live = (over: Partial<Table["puck"]> = {}): Table => { const t = newTable(); t.mode = "play"; Object.assign(t.puck, { x: 0, z: 0, vx: 0, vz: 0 }, over); t.child.x = t.child.tx = 0.4; t.hers.x = t.hers.tx = -0.4; return t; };
const run = (t: Table, seconds: number, each?: (t: Table) => void) => { const events: string[] = []; for (let i = 0; i < seconds / STEP; i++) { events.push(...step(t).map((e) => e.kind)); each?.(t); } return events; };
const legal = (t: Table) => {
  const { x, z } = t.puck, e = 1e-6, on = (p: { x: number; z: number }, near: number, far: number) => p.z >= near - e && p.z <= far + e && Math.abs(p.x) <= HX - PADDLE + e;
  const fine = Number.isFinite(x + z) && Math.abs(x) <= HX - PUCK + e && (Math.abs(z) <= HZ - PUCK + e || Math.abs(x) <= G + e) && on(t.child, PADDLE, HZ - PADDLE) && on(t.hers, PADDLE - HZ, HER.front);
  if (!fine) throw new Error(`off the table: ${JSON.stringify(t)}`);
};

describe("air hockey, the puck", () => {
  it("bounces off a side wall like a mirror and loses only a little speed", () => {
    const t = live({ x: 0.2, z: 0.1, vx: 2, vz: 0.5 }), before = speedOf(t), events = run(t, 0.25);
    expect(events).toContain("wall"); expect(t.puck.vx).toBeLessThan(0); expect(t.puck.vz).toBeGreaterThan(0.4); expect(speedOf(t)).toBeGreaterThan(before * 0.8); expect(speedOf(t)).toBeLessThan(before);
  });
  it("comes back off the end wall beside the goal", () => {
    const t = live({ x: 0.42, z: 0.5, vz: 2 }), events = run(t, 0.4); expect(events).toContain("wall"); expect(events).not.toContain("goal"); expect(t.puck.vz).toBeLessThan(0);
  });
  it("is a goal through the middle of either end, for the right player, once", () => {
    for (const [vz, by] of [[2, "hers"], [-2, "child"]] as const) {
      const t = live({ vz }); let goals = 0; for (let i = 0; i < 1 / STEP; i++) for (const e of step(t)) if (e.kind === "goal") { goals++; expect(e.by).toBe(by); }
      expect(goals).toBe(1); expect(t.score[by]).toBe(1); expect(t.mode).toBe("goal");
    }
  });
  it("bounces off a goal post, never slips into the rail", () => { for (let x = G - PUCK; x < G + PUCK; x += 0.004) run(live({ x, z: 0.6, vz: 3 }), 0.6, legal); });
  it("never passes through a paddle, at any speed the game allows, from any side", () => {
    for (let n = 0; n < 60; n++) {
      const a = (n / 60) * Math.PI * 2, t = live(); Object.assign(t.child, { x: 0, z: 0.5, tx: 0, tz: 0.5 });
      const d = 0.32; Object.assign(t.puck, { x: Math.cos(a) * d, z: 0.5 + Math.sin(a) * d, vx: -Math.cos(a) * SPEED, vz: -Math.sin(a) * SPEED });
      let hit = false, near = 9; for (let i = 0; i < 0.13 / STEP; i++) { if (step(t).some((e) => e.kind === "hit")) hit = true; near = Math.min(near, Math.hypot(t.puck.x - t.child.x, t.puck.z - t.child.z)); }
      expect(hit).toBe(true); expect(near).toBeGreaterThan(PUCK + PADDLE - 1e-4);
    }
  });
  it("is not jumped over when the child whips the paddle across the table", () => {
    for (let k = 0; k < 40; k++) {
      const t = live({ x: 0, z: 0.4 + k * 0.004 }); Object.assign(t.child, { x: -0.45, z: 0.48, tx: 0.45, tz: 0.48 }); const side = () => Math.sign(t.puck.x - t.child.x); let hit = false;
      for (let i = 0; i < 0.12 / STEP; i++) { if (step(t).some((e) => e.kind === "hit")) hit = true; if (!hit) expect(side()).toBe(1); }
      expect(hit).toBe(true); expect(speedOf(t)).toBeLessThanOrEqual(SPEED + 1e-6);
    }
  });
  it("flies ahead of a paddle that is faster than the puck may go", () => {
    const t = live({ x: 0.05, z: 0.5 }); Object.assign(t.child, { x: 0.05, z: 0.85, tx: 0.05, tz: 0.12 }); let hits = 0; for (let i = 0; i < 0.45 / STEP; i++) hits += step(t).filter((e) => e.kind === "hit").length;
    expect(t.puck.z).toBeLessThan(-0.15); expect(hits).toBeLessThan(6);
  });
  it("is never crushed into a wall or a corner: the paddle gives way", () => {
    for (const [x, z] of [[HX - PUCK, 0.5], [0.44, HZ - PUCK], [HX - 0.11, HZ - 0.11]]) {
      const t = live({ x, z }); Object.assign(t.child, { x: x - 0.2, z: z - 0.2, tx: x, tz: z });
      run(t, 1, (now) => { legal(now); if (Math.hypot(now.puck.x - now.child.x, now.puck.z - now.child.z) < PUCK + PADDLE - 0.002) throw new Error("crushed"); });
    }
  });
  it("never gets stuck: left alone anywhere, it drifts to where a player can reach it", () => {
    for (const [x, z] of [[0, 0], [0.4, -0.2], [HX - 0.11, HZ - 0.11], [-HX + 0.11, -HZ + 0.11], [HX - PUCK, 0.02], [-0.4, HZ - PUCK]]) {
      const t = live({ x, z }); const off = x > 0 ? -0.45 : 0.45; Object.assign(t.child, { x: off, z: 0.88, tx: off, tz: 0.88 }); Object.assign(t.hers, { x: off, z: -0.85, tx: off, tz: -0.85 }); run(t, 12, legal);
      expect(Math.abs(t.puck.x)).toBeLessThan(0.2); expect(Math.abs(t.puck.z)).toBeGreaterThan(0.35); expect(Math.abs(t.puck.z)).toBeLessThan(0.75);
    }
    const side = live({ x: 0, z: 0, vx: 2.5 }); run(side, 14, legal); expect(Math.abs(side.puck.z)).toBeGreaterThan(0.2); // bouncing wall to wall for ever counts as stuck
  });
});

/** A child's hand: `reach` metres a second, looking `late` seconds back, aiming within `wobble`. */
function childHand(reach: number, late: number, wobble: number, chance: () => number) {
  const seen: Array<{ x: number; z: number; vz: number }> = []; let off = 0, n = 0;
  return (t: Table) => {
    seen.push({ x: t.puck.x, z: t.puck.z, vz: t.puck.vz }); if (seen.length > late / STEP) seen.shift(); if (n++ % 120 === 0) off = (chance() - 0.5) * 2 * wobble;
    const p = seen[0], c = t.child, attack = p.z > 0.05 && p.vz < 0.6, goal = attack ? [p.x + off, p.z - 0.04] : [p.x * 0.7 + off, 0.78], dx = goal[0] - c.x, dz = goal[1] - c.z, d = Math.hypot(dx, dz) || 1, m = Math.min(d, reach * 0.03);
    c.tx = c.x + dx / d * m; c.tz = c.z + dz / d * m;
  };
}
function match(seed: number, hand: (t: Table) => void, watch?: (t: Table, mind: Mind) => void) {
  const t = newTable(), chance = dice(seed), mind = freshMind(); let time = 0;
  while (t.mode !== "over" && time < 900) { hand(t); herTarget(t, mind, STEP, chance); step(t); time += STEP; watch?.(t, mind); }
  return { t, time };
}

describe("air hockey, a match", () => {
  it("ends at five, for one winner, and then nothing moves the score", () => {
    const { t } = match(3, childHand(1.6, 0.12, 0.05, dice(5))); expect(t.mode).toBe("over"); expect(Math.max(t.score.child, t.score.hers)).toBe(WIN); expect(WIN).toBe(5); expect(Math.min(t.score.child, t.score.hers)).toBeLessThan(WIN);
    const was = { ...t.score }; run(t, 3); expect(t.score).toEqual(was);
  });
  it("gives the puck to whoever let the goal in", () => { const t = live({ vz: 2 }); run(t, 4); expect(t.mode).toBe("play"); expect(t.puck.z).toBeGreaterThan(0.2); });
  it("forgives a clumsy hand: a puck she knocks towards her own goal goes there slowly", () => {
    const t = live({ x: 0, z: 0.45 }); Object.assign(t.child, { x: 0, z: 0.15, tx: 0, tz: 0.6 }); let fastest = 0; for (let i = 0; i < 0.25 / STEP; i++) { step(t); fastest = Math.max(fastest, t.puck.vz); if (t.puck.z > 0.8) break; } expect(fastest).toBeGreaterThan(0.2); expect(fastest).toBeLessThan(1.3);
  });
  it("stays legal through whole matches", () => { for (let s = 1; s <= 6; s++) match(s, childHand(3, 0.05, 0.12, dice(s + 50)), legal); });
  it("is fair: a careful child mostly wins, a wild one still scores", () => {
    let careful = 0, goals = 0, longest = 0; const N = 24;
    for (let s = 1; s <= N; s++) { const a = match(s, childHand(1.5, 0.14, 0.05, dice(s + 9))); if (a.t.score.child === WIN) careful++; longest = Math.max(longest, a.time); goals += match(s, childHand(0.9, 0.28, 0.12, dice(s + 99))).t.score.child; }
    console.log(` 🎮 [air-hockey] [fairness] careful child wins ${careful}/${N}, slow child scores ${(goals / N).toFixed(1)} a match, longest match ${longest.toFixed(0)}s`);
    expect(careful / N).toBeGreaterThan(0.5); expect(goals / N).toBeGreaterThan(1); expect(longest).toBeLessThan(600);
  });
});

describe("air hockey, her companion", () => {
  it("is slower than a hand, keeps to the end she can reach, and sees the puck late", () => {
    match(8, childHand(2, 0.1, 0.08, dice(4)), (t) => { expect(Math.hypot(t.hers.vx, t.hers.vz)).toBeLessThanOrEqual(HER.quickest + 1e-6); });
    const t = live({ x: 0.3, z: 0.6 }), mind = freshMind(); for (let i = 0; i < 1 / STEP; i++) { herTarget(t, mind, STEP, dice(1)); } const before = t.hers.tx;
    Object.assign(t.puck, { x: -0.3, z: 0.2, vx: 0, vz: -3 }); herTarget(t, mind, STEP, dice(1)); expect(Math.abs(t.hers.tx - before)).toBeLessThan(0.02); expect(HER.lateLeast).toBeGreaterThanOrEqual(0.12);
  });
  it("eases off when she leads and tries harder when she trails, always a little", () => {
    expect(skillFor({ child: 0, hers: 4 })).toBeLessThan(skillFor({ child: 0, hers: 0 })); expect(skillFor({ child: 4, hers: 0 })).toBeGreaterThan(skillFor({ child: 0, hers: 0 }));
    for (let c = 0; c < 5; c++) for (let h = 0; h < 5; h++) { const s = skillFor({ child: c, hers: h }); expect(s).toBeGreaterThanOrEqual(0.2); expect(s).toBeLessThanOrEqual(0.8); if (c) expect(Math.abs(s - skillFor({ child: c - 1, hers: h }))).toBeLessThanOrEqual(0.1 + 1e-9); }
  });
  it("sometimes lets a shot on goal through", () => {
    let through = 0; const N = 120, chance = dice(77);
    for (let n = 0; n < N; n++) { const t = live({ x: (chance() - 0.5) * 0.8, z: 0.4, vz: -2.2 }); t.puck.vx = -t.puck.x * 1.4; Object.assign(t.hers, { x: 0, z: HER.home, tx: 0, tz: HER.home }); const mind = freshMind(); for (let i = 0; i < 0.9 / STEP; i++) { herTarget(t, mind, STEP, chance); if (step(t).some((e) => e.kind === "goal" && e.by === "child")) { through++; break; } } }
    expect(through / N).toBeGreaterThan(0.1); expect(through / N).toBeLessThan(0.7);
  });
});

describe("air hockey, in the kiosk", () => {
  const read = (file: string) => readFileSync(resolve(__dirname, "../..", file), "utf8"), game = read("src/games/airHockey.ts"), page = read("public/games/air-hockey.html");
  it("asks her chart who plays and what she wears, asks for nothing else, and never speaks", () => {
    expect(game.match(/\/api\/[\w/-]*/g)).toEqual(["/api/companion/current/"]); expect(game).toContain("seatRival(card,"); expect(read("src/games/airHockeyRival.ts")).toMatch(/loadDressedBody\([^;]*wearing/s);
    expect(game).not.toMatch(/q\.get\("companion|companionName|speechSynthesis|SpeechSynthesis|\/companions\/princess/);
  });
  it("reports one finished game through the shared contract, as play with nothing graded", () => {
    expect(game).toContain("airHockeyComplete"); expect(page).toContain("sendNodeComplete({"); expect(page).toContain("flaggedWords: []"); expect(page).toContain("/games/_contract.js");
  });
  it("is built with the site, where its page looks for it", () => {
    expect(read("package.json")).toContain("vite.air-hockey.config.ts"); expect(read("vite.air-hockey.config.ts")).toContain("dist/games/air-hockey"); expect(page).toContain('src="/games/air-hockey/game.js"');
  });
  it("has its clip and picture for the curtain at her door", () => {
    for (const file of ["demo.webm", "demo.mp4", "poster.jpg"]) expect(existsSync(resolve(__dirname, "../../public/bonus/curtain/prize", `air-hockey-${file}`)), file).toBe(true);
  });
  it("tells her companion of goals and posts, never of a hit or a bounce", () => {
    const happened = game.slice(game.indexOf("function happened"), game.indexOf("play.onclick"));
    for (const line of happened.split("\n").filter((l) => /tell\(\)/.test(l))) expect(line).not.toMatch(/kind === "(hit|serve)"/);
    expect(happened.match(/tell\(\)/g)!.length).toBeLessThanOrEqual(3);
  });
  it("a whole match tells her companion only a few times", () => {
    for (let s = 1; s <= 6; s++) {
      const t = newTable(), chance = dice(s), mind = freshMind(), hand = childHand(1.5, 0.14, 0.05, dice(s + 9)); let told = 0, seconds = 0;
      while (t.mode !== "over" && seconds < 900) { hand(t); herTarget(t, mind, STEP, chance); for (const e of step(t)) if (e.kind === "goal" || closeCall(e)) told++; seconds += STEP; }
      expect(told).toBeGreaterThanOrEqual(WIN); expect(told / seconds).toBeLessThan(0.5);
    }
  });
  it("a post is a close call for the player who was shooting at that goal; the plain end wall is not", () => {
    const at = (x: number, z: number, kind: "wall" | "hit" = "wall") => closeCall({ kind, x, z, force: 1 });
    expect(at(G, -HZ)).toBe("child"); expect(at(-G, HZ)).toBe("hers"); expect(at(G + 0.12, -HZ)).toBeNull(); expect(at(HX, 0)).toBeNull(); expect(at(G, -HZ, "hit")).toBeNull();
    const t = live({ x: G, z: -0.6, vz: -2 }), seen = new Set<string>(); for (let i = 0; i < 0.4 / STEP; i++) for (const e of step(t)) { const c = closeCall(e); if (c) seen.add(c); } expect([...seen]).toEqual(["child"]);
  });
});
