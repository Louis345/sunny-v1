import fs from "fs";
import path from "path";
import { resolveContextRoot } from "../utils/contextRoot";
import type { BonusState } from "./bonusPhase";
import { upgradeBonusState } from "./retention";
import { backfillTutorChart, mirrorTutorEvent } from "./tutorChart";

/**
 * The bonus keeps its own small record per child, beside her other files: state.json (current cycle),
 * events.ndjson (append-only history the verdict reads), and lessons/<bonusId>.html (what the tutor made).
 * A KILL removes the code, never these records.
 */
export function bonusDir(childId: string, contextRoot = resolveContextRoot()): string {
  return path.join(contextRoot, childId, "bonus");
}

export function readBonusState(childId: string, contextRoot?: string): BonusState {
  const file = path.join(bonusDir(childId, contextRoot), "state.json");
  if (!fs.existsSync(file)) return { childId, cycle: null, plan: null, checks: [], bonuses: [] };
  // A file from before TUTOR-02 runs is read as today's shape (retention.ts); the first save keeps it that way.
  return upgradeBonusState(JSON.parse(fs.readFileSync(file, "utf8")) as BonusState);
}

export function writeBonusState(state: BonusState, contextRoot?: string): void {
  const dir = bonusDir(state.childId, contextRoot);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "state.json");
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

export function appendBonusEvent(childId: string, event: Record<string, unknown>, contextRoot?: string): void {
  const dir = bonusDir(childId, contextRoot);
  fs.mkdirSync(dir, { recursive: true });
  const row = { at: new Date().toISOString(), ...event };
  fs.appendFileSync(path.join(dir, "events.ndjson"), `${JSON.stringify(row)}\n`);
  console.log(` 🎮 [bonus] [event] [recorded] child=${childId} type=${String(event.type)}`);
  mirrorTutorEvent(childId, row); // her chart gets the learning facts (INSPECT-01); never throws
}

/** The bonus event log, oldest first; an unreadable line is skipped and logged, never fatal. */
export function readBonusEvents(childId: string, contextRoot?: string): Array<Record<string, unknown>> {
  const file = path.join(bonusDir(childId, contextRoot), "events.ndjson");
  if (!fs.existsSync(file)) return [];
  const out: Array<Record<string, unknown>> = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line) as Record<string, unknown>); }
    catch { console.warn(` 🎮 [bonus] [event] [unreadable-line] child=${childId}`); }
  }
  return out;
}

export function lessonPath(childId: string, bonusId: string, contextRoot?: string): string {
  if (!/^[a-z0-9-]+$/i.test(bonusId)) throw new Error(`bonus_lesson_bad_id ${bonusId}`);
  return path.join(bonusDir(childId, contextRoot), "lessons", `${bonusId}.html`);
}

export function writeLesson(childId: string, bonusId: string, html: string, contextRoot?: string): void {
  const file = lessonPath(childId, bonusId, contextRoot);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}

/** A Classroom lesson is kept as its checked script; the page is built from it and the current engine when she opens it. */
export function classroomScriptPath(childId: string, bonusId: string, contextRoot?: string): string {
  return lessonPath(childId, bonusId, contextRoot).replace(/\.html$/, ".classroom.json");
}

export function writeClassroomScript(childId: string, bonusId: string, script: { steps: unknown[] }, contextRoot?: string): void {
  const file = classroomScriptPath(childId, bonusId, contextRoot);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ steps: script.steps })}\n`);
}

export function readClassroomScript(childId: string, bonusId: string, contextRoot?: string): { steps: unknown[] } {
  const script = JSON.parse(fs.readFileSync(classroomScriptPath(childId, bonusId, contextRoot), "utf8")) as { steps?: unknown };
  if (!Array.isArray(script.steps) || !script.steps.length) throw new Error(`classroom_script_empty ${bonusId}`);
  return { steps: script.steps };
}

// Her earlier tutor history into her chart, once (INSPECT-01 step 2):  npx tsx src/bonus/bonusStore.ts --backfill-chart <childId>
if (require.main === module && process.argv[2] === "--backfill-chart" && process.argv[3]) {
  const childId = process.argv[3].toLowerCase();
  backfillTutorChart(childId, readBonusEvents(childId));
}
