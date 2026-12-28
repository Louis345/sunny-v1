import { STREAM_CEILING_MS } from "../engine/plannerTransport";
import { familyDay } from "../utils/familyCalendar";

/**
 * The stars behind every tutor door: the one rule, for math, spelling and any door made later (contract 85; owner,
 * 2026-12-27: "one source of truth"). A door says only what she earned and when; everything about stars is decided here.
 * Right answers fill a star and stay in it. A day lights one star at most, and what she does after it that day counts
 * for her tutor, not toward stars. Five stars open the challenge on a later day.
 */
export const METER_BARS = 5;
/** Right answers that fill one star. Every door, picture and companion reads it from here. */
export const BAR_RIGHT = 7;
/** What she earned at one moment: a part of a star, or a whole one. lesson: from a finished lesson. helped: she had help, so it fills a star and never lights one. */
export type Earned = { at: string; credit: number; lesson?: boolean; helped?: boolean };
export type DoorRule = {
  /** Work from before this moment was earned under the door's older rule, with no daily end; it stays hers. */
  oneADayFrom: string;
  /** Her last star waits for a finished lesson (after a challenge that was not yet a pass). */
  lastNeedsLesson?: boolean;
};
export type DoorStars = { filled: number; total: number; part: number; /** When the fifth star lit. */ fullAt: string | null; /** Today's star is lit: the door's light is off. */ earned: boolean; /** Full today: the challenge opens tomorrow. */ wrapped: boolean; /** The challenge is open. */ ready: boolean };

/** The most a star is filled before it is lit. */
export const ALMOST = (BAR_RIGHT - 1) / BAR_RIGHT;
const whole = (stars: number) => Math.floor(stars + 1e-6);

export function doorStars(earned: readonly Earned[], now: Date | string, rule: DoorRule): DoorStars {
  const today = familyDay(now);
  let sum = 0, day = "", next = 1, taught = false, fullAt: string | null = null;
  for (const row of [...earned].sort((a, b) => a.at.localeCompare(b.at))) {
    if (familyDay(row.at) !== day) { day = familyDay(row.at); next = whole(sum) + 1; }
    taught ||= row.lesson === true;
    const most = Math.min(row.at >= rule.oneADayFrom ? next : Infinity, rule.lastNeedsLesson && !taught ? METER_BARS - 1 : Infinity, row.helped ? whole(sum) + ALMOST : Infinity);
    sum = Math.max(sum, Math.min(sum + row.credit, most));
    if (!fullAt && whole(sum) >= METER_BARS) fullAt = row.at;
  }
  const filled = Math.min(METER_BARS, whole(sum)), fullOn = fullAt ? familyDay(fullAt) : "";
  return {
    filled, total: METER_BARS, part: filled < METER_BARS ? Math.round(Math.max(0, sum - filled) * 100) / 100 : 0, fullAt,
    earned: day === today && whole(sum) >= next, wrapped: Boolean(fullOn) && fullOn >= today, ready: Boolean(fullOn) && fullOn < today,
  };
}

/** Her next star as spots, one a right answer (contract 91). Absent when there is no star for right answers to fill now. */
export type StarSpots = { right: number; of: number };
export const starSpots = (part: number): StarSpots => ({ right: Math.round(part * BAR_RIGHT * 10) / 10, of: BAR_RIGHT });

/** How long a door may stay closed while a lesson is made (contract 91): the longest one AI call may run. Most lessons take about six minutes. */
export const MAKING_LIMIT_MS = STREAM_CEILING_MS;
export const stillMaking = (since: number, now: Date): boolean => now.getTime() - since < MAKING_LIMIT_MS;

/** What a door says once today's star is lit, or nothing: the light is off until tomorrow, and a tap is practice for no star. */
export function lightOff(stars: Pick<DoorStars, "earned">, now: Date) {
  return stars.earned ? { again: true as const, earnedToday: true as const, door: { state: "sleeping" as const, nextAt: tomorrow(now) } } : {};
}

export const tomorrow = (now: Date): string => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
