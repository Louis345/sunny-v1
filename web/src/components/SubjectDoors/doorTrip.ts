/** The kind of door she is at, shared by her tutor door and her subject doors: the first one accepted has it alone. */
export type DoorClaim = "tutor" | "subject" | null;

/**
 * One trip from a subject door to her board (owner, 2026-12-19), in seconds from the accepted tap. The 3D hallway and the
 * flat picture doors both run this clock. The door swings, then one camera move carries her through the doorway; she
 * lands only when her board is known. Until then the clock eases to a hold in the doorway and eases on when it comes.
 */
export const GLIDE_START_S = 0.5, HOLD_S = 1.75, LAND_S = 2.6;
/** The flight's sound starts under the door's, which is nearly silent from half a second on. */
export const FLY_S = 0.3;
/** A waiting screen takes over while the doorway and its light are still around her, so she never faces an empty sky. */
export const CALM_LAND_S = 2.1;
/** No trip lives longer than this (Law 2): her board's request gives up at 15 s, her board's picture at 1.2 s. */
export const TRIP_LIMIT_MS = 20_000;
/** No flight (reduced motion, no such door, or already on a board): a crossfade this long. */
export const CROSSFADE_MS = 350;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** How far along the way she is, 0 at her place in the hallway and 1 on the board. She is still moving as she crosses. */
export function glide(t: number): number {
  const x = clamp01((t - GLIDE_START_S) / (LAND_S - GLIDE_START_S));
  return x * x * (2 - x);
}

export class TripClock {
  t = 0;
  /** 1 = moving at full pace, 0 = waiting in the doorway. */
  rate = 1;
  private handed = false;
  get done(): boolean { return this.t >= LAND_S; }
  advance(dt: number, ready: boolean): number {
    if (ready) this.rate += (1 - this.rate) * Math.min(1, dt * 6);
    else this.rate = Math.min(this.rate, clamp01((HOLD_S - this.t) / 0.35));
    this.t += dt * this.rate;
    return this.t;
  }
  /** True once, when she reaches `at`. */
  reaches(at: number): boolean {
    if (this.handed || this.t < at) return false;
    return (this.handed = true);
  }
}
