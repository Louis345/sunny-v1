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
import type { SubjectDoor } from "../shared/subjectDoor";

export type { SubjectDoor };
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

const DOOR_EVENT_ACTIONS = new Set(["shown", "chosen", "home", "refused", "renderer"]);
const short = (value: unknown, max = 200) => (typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : undefined);
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined);

/** A kiosk door moment as saved in her session record: known actions and fields only. */
export function subjectDoorEventRecord(event: Record<string, unknown>): { action: string; fields: Record<string, unknown>; logLine: string } | null {
  const action = String(event.action ?? "");
  if (!DOOR_EVENT_ACTIONS.has(action)) return null;
  const subjects = Array.isArray(event.subjects)
    ? event.subjects.flatMap((row) => {
      const domain = normalizeHomeworkDomain((row as Record<string, unknown>)?.domain);
      return domain ? [{ domain, ready: (row as Record<string, unknown>).ready === true, building: (row as Record<string, unknown>).building === true }] : [];
    })
    : undefined;
  const raw: Record<string, unknown> = {
    subjects, domain: normalizeHomeworkDomain(event.domain), from: normalizeHomeworkDomain(event.from),
    order: count(event.order), msToChoose: count(event.msToChoose), via: event.via === "voice" || event.via === "tap" ? event.via : undefined,
    words: event.via === "voice" ? short(event.words) : undefined, stopsDone: count(event.stopsDone), reason: short(event.reason, 60),
    renderer: event.renderer === "3d" || event.renderer === "flat" ? event.renderer : undefined, fps: count(event.fps),
    level: typeof event.level === "number" && Number.isInteger(event.level) && event.level >= 0 && event.level <= 3 ? event.level : undefined,
  };
  const fields = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined));
  if (action === "renderer") {
    const drawn = fields.renderer === "flat" ? "[flat-fallback]" : `[${fields.renderer ?? "unknown"}]`;
    return { action, fields, logLine: `${drawn} fps=${fields.fps ?? "unknown"}${fields.level !== undefined ? ` level=${fields.level}` : ""}` };
  }
  const detail = [
    subjects ? `subjects=${subjects.map((row) => `${row.domain}:${row.ready ? "ready" : row.building ? "building" : "none"}`).join(",")}` : "",
    fields.domain ? `domain=${fields.domain}` : "", fields.from ? `from=${fields.from}` : "", fields.via ? `via=${fields.via}` : "",
    fields.order !== undefined ? `order=${fields.order}` : "", fields.msToChoose !== undefined ? `ms=${fields.msToChoose}` : "",
    fields.stopsDone !== undefined ? `stopsDone=${fields.stopsDone}` : "", fields.reason ? `reason=${fields.reason}` : "",
    fields.renderer ? `renderer=${fields.renderer}` : "", fields.fps !== undefined ? `fps=${fields.fps}` : "",
  ].filter(Boolean).join(" ");
  return { action, fields, logLine: detail };
}
