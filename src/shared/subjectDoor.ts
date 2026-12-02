import type { HomeworkDomain } from "../context/schemas/learningProfile";

/** One of her subject doors (2026-12-01): a subject lane she has homework for, and whether its board can open. */
export type SubjectDoor = { domain: HomeworkDomain; ready: boolean; building: boolean; testDate: string | null; current: boolean };
