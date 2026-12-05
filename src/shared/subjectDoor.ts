import type { HomeworkDomain } from "../context/schemas/learningProfile";

/** One of her subject doors (2026-12-01): a subject lane she has homework for, and whether its board can open.
 * goal is the Planner's goal for that subject today (none: no arch); repsToday her own right answers today. */
export type SubjectDoor = { domain: HomeworkDomain; ready: boolean; building: boolean; testDate: string | null; current: boolean;
  goal?: { reps: number; why: string } | null; repsToday?: number };

/** The grand door's surprise room today: ready when every subject with a goal today is full; opened once a family day. */
export type SurpriseRoom = { day: string; ready: boolean; opened: boolean };
