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
