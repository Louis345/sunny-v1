import type { HomeworkDomain } from "../context/schemas/learningProfile";

/** One of her subject doors (2026-12-01): a subject lane she has homework for, and whether its board can open.
 * goal is the Planner's goal for that subject today (none: no arch); repsToday her own right answers today. */
export type SubjectDoor = { domain: HomeworkDomain; ready: boolean; building: boolean; testDate: string | null; current: boolean;
  goal?: { reps: number; why: string } | null; repsToday?: number;
  /** Her plan to the test: her own reps on this homework against the fewest reps any plan for it has asked (REPS-01; the count never grows). asked: the latest plan wants more. */
  testPlan?: { testDate: string; repsToPass: number; reps: number; asked?: number } | null;
  /** Present only when there is nothing worth doing behind the door until new homework: everything on it is played
   * (DONE-01), or her school test day for it is over (DONE-02). */
  done?: DoorDone };
export type DoorDone = "waiting_for_graded_work" | "assignment_complete" | "test_over";

/** Why a door is locked, in plain words for her companion and the parent (DONE-01, DONE-02). */
export function lockedWhy(done: DoorDone): string {
  return done === "test_over" ? "her school test day is over" : `all finished (${done.replace(/_/g, " ")})`;
}

/** What a door looks like, for every hallway and record (DONE-01): open, still being built, or locked (all played). */
export function doorState(door: Omit<SubjectDoor, "domain" | "done"> & { domain: string; done?: string }): "ready" | "building" | "locked" {
  return door.ready ? "ready" : door.done ? "locked" : "building";
}

/** The grand door's surprise room today: ready when her one bar is full (REPS-01); opened once a family day. */
export type SurpriseRoom = { day: string; ready: boolean; opened: boolean };

/** One section of her one bar to the tests (REPS-01): her own reps against its latest plan's reps to pass. */
export type BarSection = { domain: HomeworkDomain; reps: number; need: number; full: boolean };

/**
 * Her one bar (owner, 2026-12-12): a section per subject with a current test plan, in door order. One rule, in one
 * place: the big door opens only when every section is full, and with no section there is no bar and no open.
 */
export function barSections(doors: SubjectDoor[]): BarSection[] {
  return doors.flatMap((door) => door.testPlan && door.testPlan.repsToPass > 0
    ? [{ domain: door.domain, reps: Math.max(0, door.testPlan.reps), need: door.testPlan.repsToPass, full: door.testPlan.reps >= door.testPlan.repsToPass }] : []);
}

/** The whole bar is full: at least one section, and every section full. */
export const barFull = (sections: BarSection[]): boolean => sections.length > 0 && sections.every((section) => section.full);

/** For logs (never her screen): "math:12/30,spelling:3/10" or "none". */
export const barLog = (sections: BarSection[]): string => sections.map((s) => `${s.domain}:${s.reps}/${s.need}`).join(",") || "none";

/** The tutor door beside her subject doors (TUTOR-01): it glows when a tutor visit is due and sleeps (moon) until the next
 * one (nextAt), or is closed while her next lesson is made ("making", contract 91: not glowing, and nothing to do in it). Absent when the bonus is off for her. Its look only; the bonus routes decide what a visit holds. */
export type TutorDoor = { state: "glowing" | "sleeping" | "making"; nextAt?: string };
