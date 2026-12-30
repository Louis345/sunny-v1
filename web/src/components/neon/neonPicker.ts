/**
 * The Neon FaceTime picker (owner, 2026-12-02): a neon arcade stage with her companions on a turntable. It replaces the
 * showroom's picker; the call screen stays the one that exists. `?picker=classic` keeps the old picker for comparison.
 */

/** Space between neighbours on the turntable, in metres (it reads well with five; any roster keeps it). */
export const NEON_NEIGHBOUR_GAP = 3.4;

export function neonTurntableRadius(count: number): number {
  return count < 2 ? 0 : NEON_NEIGHBOUR_GAP / (2 * Math.sin(Math.PI / count));
}

/** Where each companion stands. `angle` turns the table: angle = selectedIndex × step puts the selected one in front. */
export function neonTurntableLayout(count: number, selectedIndex: number, angle = selectedIndex * ((Math.PI * 2) / Math.max(1, count))): Array<{ x: number; z: number; a: number }> {
  const radius = neonTurntableRadius(count), step = (Math.PI * 2) / Math.max(1, count);
  return Array.from({ length: count }, (_, i) => {
    const a = i * step - angle;
    return { x: Math.sin(a) * radius, z: -radius + Math.cos(a) * radius, a };
  });
}

/** One calm press turns the table in this long; a press right after another in the shorter one. */
export const NEON_TURN_S = { calm: 1.05, quick: 0.35 } as const;
/** She has stopped on someone once this long has passed since her last press. */
export const NEON_SETTLE_S = 0.6;
const easeOutBack = (x: number) => 1 + 1.6 * Math.pow(x - 1, 3) + 0.6 * Math.pow(x - 1, 2);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);

/**
 * Turning the table (owner, 2026-12-28: the children want to cycle very fast). Every press moves on at once from
 * wherever the table is, so none is lost and none waits; the name, voice and lights belong to the one she stops at.
 */
export type NeonTurns = {
  readonly sel: number; readonly quick: boolean; readonly settled: boolean; readonly count: number;
  press(dir: 1 | -1, t: number): void;
  /** The page asks for a companion. False when there is nothing to do, or she is still choosing. */
  goTo(index: number, t: number): boolean;
  angle(t: number): number;
  /** True once, on the first look after she has stopped. */
  settle(t: number): boolean;
  stop(): void;
};

export function createNeonTurns(count: number, initial: number): NeonTurns {
  const step = (Math.PI * 2) / Math.max(1, count);
  let sel = initial, from = initial * step, to = from, start = -10, quick = false, settled = true, presses = 0;
  const angle = (t: number) => {
    const k = Math.max(0, Math.min(1, (t - start) / (quick ? NEON_TURN_S.quick : NEON_TURN_S.calm)));
    return from + (to - from) * (quick ? easeOut(k) : easeOutBack(k));
  };
  const turn = (delta: number, t: number, nextQuick: boolean) => {
    from = angle(t); to += delta * step; start = t; quick = nextQuick; presses++;
    sel = (((sel + delta) % count) + count) % count;
  };
  return {
    get sel() { return sel; }, get quick() { return quick; }, get settled() { return settled; }, get count() { return presses; },
    press(dir, t) { turn(dir, t, !settled && t - start < NEON_SETTLE_S); settled = false; },
    goTo(index, t) {
      if (index === sel || index < 0 || index >= count || (!settled && t - start < NEON_SETTLE_S)) return false;
      let delta = index - sel; if (delta > count / 2) delta -= count; if (delta < -count / 2) delta += count;
      turn(delta, t, false); settled = true; return true;
    },
    angle,
    settle(t) { if (settled || t - start < NEON_SETTLE_S - 1e-6) return false; settled = true; return true; },
    stop() { settled = true; },
  };
}

export function resolveShowroomPickerMode(search: string): "neon" | "classic" {
  return new URLSearchParams(search).get("picker")?.trim().toLowerCase() === "classic" ? "classic" : "neon";
}

/** The neon stage's own call moment is the ring, so its call opens answered; the classic button still rings. */
export function showroomCallOpeningPhase(source: "neon" | "button"): "calling" | "answered" {
  return source === "neon" ? "answered" : "calling";
}

/**
 * Adaptive resolution: hold ~60 fps on any machine without going soft. Start at 1.75x, floor 1.5x (owner, 12/2: the
 * picture went soft at 1x; sharpness matters more than the last few frames), one notch
 * (0.1) per 30-frame window; a step up that fails within 8 s sets a lower ceiling, and that busy moment is forgotten
 * after 20 s. Never resizes during the call moment or the first 4 s (load hitch). Bounded: at most 60 changes.
 */
export type NeonQuality = {
  pr: number; min: number; max: number; ceil: number; lastFail: number; win: number[];
  goodFor: number; probeAt: number; changes: number; patience: number; lastAvg: number;
};

export function createNeonQuality(devicePixelRatio: number): NeonQuality {
  const max = Math.min(devicePixelRatio, 2);
  return { pr: Math.min(devicePixelRatio, 1.75), min: Math.min(1.5, devicePixelRatio), max, ceil: max, lastFail: -1e9, win: [], goodFor: 0, probeAt: -1, changes: 0, patience: 2, lastAvg: 0 };
}

/** Feed one frame. Returns the new pixel ratio when it should change (already stored on `q`), else null. */
export function stepNeonQuality(q: NeonQuality, rawDt: number, t: number, callMoment: boolean): number | null {
  if (q.changes >= 60 || t < 4) return null;
  if (callMoment) { q.win.length = 0; return null; }
  q.win.push(rawDt); if (q.win.length < 30) return null;
  const avg = q.win.reduce((a, b) => a + b, 0) / q.win.length; q.win.length = 0; q.lastAvg = avg;
  let next = q.pr;
  if (avg > 0.0195) {
    if (q.probeAt > 0 && t - q.probeAt < 8) { q.ceil = Math.max(q.min, q.pr - 0.1); q.patience = Math.min(8, q.patience * 2); q.lastFail = t; }
    next = Math.max(q.min, q.pr - 0.1); q.goodFor = 0;
  } else if (avg < 0.0175) {
    q.goodFor += avg * 30;
    if (t - q.lastFail > 20) { q.ceil = q.max; q.patience = 2; }
    if (q.goodFor > q.patience && q.pr + 0.1 <= q.ceil + 1e-3) { next = q.pr + 0.1; q.probeAt = t; q.goodFor = 0; }
  }
  if (Math.abs(next - q.pr) <= 1e-3) return null;
  q.changes++; q.pr = next;
  return next;
}
