/** A stand-in for a nine-year-old, to tune the game and to test it: she sees late, aims roughly and dodges only sometimes. */
import { newGame, readyToPlay, startWave, STEP, step, WAVES, type Game, type Happening, type Input, type Pet } from "./spaceInvaders3dRules";

export function childBot(seed: number, skill = 0.6): { chance: () => number; think: (g: Game) => Input } {
  const chance = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; let want = 0, next = 0;
  return { chance, think(g) {
    next -= STEP; if (next <= 0) {
      next = 0.5 - 0.25 * skill + chance() * 0.25; const c = g.child.x, wobble = (chance() - 0.5) * (2.6 - 1.8 * skill), danger = g.drops.find((d) => d.y < 5 && d.y > 0 && Math.abs(d.x - c) < 1.1);
      const near = [...g.invaders].sort((a, b) => Math.abs(a.x - c) + a.y * 0.4 - Math.abs(b.x - c) - b.y * 0.4)[0];
      if (g.boss?.stage === 3) want = g.mate.x; else if (danger && chance() < 0.35 + 0.5 * skill) want = c + (danger.x > c ? -2.2 : 2.2); else if (g.mate.bubble && !g.mate.taken && chance() < 0.7) want = g.mate.x;
      else if (g.pet.token && chance() < 0.5) want = g.pet.token.x; else if (g.gift && chance() < 0.6) want = g.gift.x; else if (g.saucer && chance() < 0.3) want = g.saucer.x + g.saucer.dir * 2; else if (g.boss) want = g.boss.x + wobble; else if (near) want = near.x + wobble;
    }
    return { x: want, fire: chance() < 0.02 + 0.06 * skill };
  } };
}
/** Plays the whole game, or only some waves, and says what happened. */
export function playLikeAChild(o: { seed: number; skill?: number; pet?: Pet; waves?: number[]; minutes?: number; each?: (g: Game) => void }): { game: Game; events: Happening[] } {
  const g = newGame(o.pet ?? "frostkit"), bot = childBot(o.seed * 7919, o.skill), events: Happening[] = [], last = o.waves ? Math.max(...o.waves) : WAVES.length - 1; startWave(g, o.waves?.[0] ?? 0); if (o.waves) readyToPlay(g);
  for (let i = 0; i < (o.minutes ?? 14) * 60 / STEP && g.phase !== "won" && g.wave <= last; i++) { events.push(...step(g, bot.think(g), bot.chance)); o.each?.(g); }
  return { game: g, events };
}
