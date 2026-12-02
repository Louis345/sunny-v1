/**
 * Her subject doors (owner, 2026-12-01): each child has homework in several subjects at once, one lane per subject.
 * She opens a subject herself, by tapping its picture door or by asking her companion. One rule, in one place: a door
 * opens only onto one of her own lanes whose board is published and playable. It moves only her selected subject (the
 * same lane writer the parent switch uses), never her learning records.
 */
import type { HomeworkDomain } from "../context/schemas/learningProfile";
import { HOMEWORK_DOMAINS, normalizeHomeworkDomain, selectHomeworkDomain } from "../engine/homeworkLanes";
import { getLearningCycle, type LearningCycleRecordV2 } from "../engine/learningCycleRepository";
import { listBoardInstances } from "../engine/learningBoardInstances";
import { getMathGenerationStatus } from "../engine/adaptiveMathDiscovery";
import { getChildChart, type ChildChart } from "../profiles/childChart";
import { boardBeingBuilt } from "./session-triggers";

export type SubjectDoor = { domain: HomeworkDomain; ready: boolean; building: boolean; testDate: string | null; current: boolean };
export type SubjectDoorVia = "tap" | "voice";
export type SubjectDoorRefusal = "unknown_subject" | "board_building" | "no_board";
export type SubjectDoorResult =
  | { ok: true; domain: HomeworkDomain; switched: boolean }
  | { ok: false; domain: HomeworkDomain | null; reason: SubjectDoorRefusal };

/** Math and spelling boards exist only on her canonical learning cycle; the board route enforces the same rule. */
export function requiresCanonicalCycle(domain: string | null | undefined): boolean {
  return domain === "math" || domain === "spelling";
}

type DoorChart = Pick<ChildChart, "childId" | "rootDir" | "homework"> & { sessionPlan: { waterfall: { activeByDomain: ChildChart["sessionPlan"]["waterfall"]["activeByDomain"] } } };

function laneCycle(chart: DoorChart, domain: HomeworkDomain, homeworkId: string): LearningCycleRecordV2 | null {
  try { return getLearningCycle(chart.childId, homeworkId, { rootDir: chart.rootDir }); }
  catch (error) {
    console.warn(` 🎮 [subject-door] [lane] [unreadable] child=${chart.childId} domain=${domain} reason=${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function laneBuildJob(chart: DoorChart, domain: HomeworkDomain, homeworkId: string): { phase?: string | null } | null {
  try { return getMathGenerationStatus(chart.childId, homeworkId, { rootDir: chart.rootDir }); }
  catch (error) {
    console.warn(` 🎮 [subject-door] [build-job] [unreadable] child=${chart.childId} domain=${domain} reason=${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** Her doors, from her chart's lanes: one per subject she has homework for, in a fixed subject order. */
export function subjectDoorsFromChart(chart: DoorChart): SubjectDoor[] {
  const lanes = chart.homework?.activeByDomain ?? {};
  return HOMEWORK_DOMAINS.flatMap((domain): SubjectDoor[] => {
    const lane = lanes[domain];
    if (!lane) return [];
    const homeworkId = lane.homeworkId ?? lane.weekOf;
    const cycle = homeworkId ? laneCycle(chart, domain, homeworkId) : null;
    const lanePlan = chart.sessionPlan?.waterfall?.activeByDomain?.[domain];
    // Published = she can play it now (a successor being prepared does not take away the board she has).
    const ready = cycle
      ? listBoardInstances(cycle).some((board) => board.publishedAt !== null)
      : !requiresCanonicalCycle(domain) && Boolean(lanePlan?.adventureBoard);
    const job = !ready && homeworkId ? laneBuildJob(chart, domain, homeworkId) : null;
    const building = !ready && (boardBeingBuilt(cycle, job) || (cycle != null && cycle.lifecycle !== "blocked"));
    return [{ domain, ready, building, testDate: lane.testDate ?? null, current: chart.homework?.selectedDomain === domain }];
  });
}

/** Opens one of her doors: moves her selected subject when its board is playable, or says why not. */
export function openSubjectDoor(
  childId: string,
  requested: unknown,
  opts: { via: SubjectDoorVia; words?: string; rootDir?: string },
): SubjectDoorResult {
  const domain = normalizeHomeworkDomain(requested) ?? null;
  const chart = getChildChart(childId, opts.rootDir ? { rootDir: opts.rootDir } : undefined);
  const door = domain ? subjectDoorsFromChart(chart).find((candidate) => candidate.domain === domain) : undefined;
  const words = opts.via === "voice" && opts.words?.trim() ? ` words=${JSON.stringify(opts.words.trim().slice(0, 200))}` : "";
  const reason: SubjectDoorRefusal | null = !door ? "unknown_subject" : door.ready ? null : door.building ? "board_building" : "no_board";
  if (!door || reason) {
    console.log(` 🎮 [subject-door] [refused] child=${chart.childId} domain=${domain ?? String(requested ?? "none").slice(0, 40)} via=${opts.via} reason=${reason}${words}`);
    return { ok: false, domain, reason: reason ?? "unknown_subject" };
  }
  if (!door.current) selectHomeworkDomain(chart.childId, door.domain, { rootDir: opts.rootDir, source: `subject door (${opts.via})` });
  console.log(` 🎮 [subject-door] [opened] child=${chart.childId} domain=${door.domain} via=${opts.via} switched=${!door.current}${words}`);
  return { ok: true, domain: door.domain, switched: !door.current };
}

/** The facts her companion gets about her subjects: which she has, whether each board is ready, test dates, which is open. */
export function describeSubjectDoorsForCompanion(doors: SubjectDoor[]): string {
  if (doors.length < 2) return "";
  const rows = doors.map((door) => [
    `- ${door.domain}: board ${door.ready ? "ready" : door.building ? "still being built" : "not made yet"}`,
    door.testDate ? `, school test ${door.testDate}` : "",
    door.current ? " (open now)" : "",
  ].join(""));
  return ["[Her subjects: each has its own door and its own board]", ...rows].join("\n");
}
