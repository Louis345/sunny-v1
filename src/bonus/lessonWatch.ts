import fs from "node:fs";
import path from "node:path";
import type { LookEvidence, LookRow } from "../engine/sessionLook";
import { openLesson, type BonusState } from "./bonusPhase";
import { classroomScriptPath, lessonPath, readBonusEvents, readBonusState } from "./bonusStore";

/**
 * OBSERVER-01 (contract 84): the tutor door's side of the observer. What she did in a lesson, for the AI that watches the
 * session; a lesson it wants changed is put away so the tutor makes another; and her place in a lesson is kept.
 */
const CHANGES_A_DAY = 2;
export const MAX_PLACE = 100_000;
type Row = Record<string, unknown>;
const at = (row: Row) => String(row.at ?? "");
const answersIn = (events: readonly Row[], bonusId: string) => events.filter(row => row.type === "practice_answer" && row.bonusId === bonusId);

/** How far she got and how long she stayed, for the tutor. Nothing answered is nothing known. */
export function lessonHistory(events: readonly Row[], bonusId: string): { answered: number; firstTryRight: number; minutes: number } | undefined {
  const rows = answersIn(events, bonusId);
  if (!rows.length) return undefined;
  // A long gap is her being away, not her attention.
  const minutes = rows.slice(1).reduce((sum, row, index) => sum + Math.min(10 * 60_000, Math.max(0, Date.parse(at(row)) - Date.parse(at(rows[index]!)))), 0) / 60_000;
  return { answered: rows.length, firstTryRight: rows.filter(row => row.correct === true).length, minutes: Math.round(minutes) };
}

/** Her work that the observer reads before the next lesson is made, and how long that lesson waits for a look that never comes. */
const REVIEWED = new Set(["practice_answer", "practice_set_answer", "bonus_finished", "lesson_check_graded", "mastery_test_graded"]);
export const REVIEW_WAIT_MS = 30 * 60_000;
/** She worked, and nobody has looked at it yet (2026-12-24: a lesson was made while the observer was still reading, and had to be thrown away). */
export function reviewOwed(events: readonly Row[], now: Date): boolean {
  const work = events.filter(row => REVIEWED.has(String(row.type))).at(-1), looked = events.filter(row => row.type === "session_looked").at(-1);
  if (!work || now.getTime() - Date.parse(at(work)) >= REVIEW_WAIT_MS) return false;
  return !looked || Date.parse(String(looked.until)) < Date.parse(at(work));
}

/** The lesson she has open is put away and another is made now. Null when it must stay: she went on with it, never opened it, or two were changed today. */
export function setLessonAside(state: BonusState, input: { now: Date; lastAnswerAt: string | null; lookedUntil: string; why: string }): BonusState | null {
  const open = openLesson(state), today = input.now.toDateString();
  if (!open?.startedAt || state.focus || (input.lastAnswerAt && Date.parse(input.lastAnswerAt) > Date.parse(input.lookedUntil))) return null;
  if (state.bonuses.filter(row => row.setAsideWhy && row.setAsideAt && new Date(row.setAsideAt).toDateString() === today).length >= CHANGES_A_DAY) return null;
  return { ...state, bonuses: state.bonuses.map(row => row === open ? { ...row, setAsideAt: input.now.toISOString(), setAsideWhy: input.why.slice(0, 1200) } : row) };
}

/** Contract 95: this many lessons made again in a row, then the plan goes on (Law 2). */
export const TEACH_AGAIN_IN_A_ROW = 3;
/** The lesson she finished last did not teach her, says the observer, so the tutor is called now and not on the planned day. Null when there is nothing to ask. */
export function askToTeachAgain(state: BonusState, input: { now: Date; lookedUntil: string; why: string }): BonusState | null {
  const last = state.cycle?.finished.at(-1);
  if (!last || state.focus || openLesson(state) || state.teachAgain?.after === last.bonusId || Date.parse(last.finishedAt) > Date.parse(input.lookedUntil)) return null;
  const row = state.cycle!.finished.slice(-TEACH_AGAIN_IN_A_ROW);
  if (row.length === TEACH_AGAIN_IN_A_ROW && row.every(done => state.bonuses.find(made => made.bonusId === done.bonusId)?.rework)) return null;
  return { ...state, teachAgain: { after: last.bonusId, at: input.now.toISOString(), why: input.why.slice(0, 1200) } };
}

/** The lesson page with her saved place inside, before any of its own code runs. */
export function pageWithPlace(html: string, place: string | null): string {
  const script = `<script>window.sunnySaved=${(place ?? "null").replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")};</script>`;
  // Never before the doctype: that would change how the browser lays the page out.
  const head = /<head[^>]*>/i.exec(html) ?? /<html[^>]*>/i.exec(html) ?? /<!doctype[^>]*>/i.exec(html);
  return head ? html.slice(0, head.index + head[0].length) + script + html.slice(head.index + head[0].length) : script + html;
}

const placePath = (childId: string, bonusId: string, root?: string) => lessonPath(childId, bonusId, root).replace(/\.html$/, ".place.json");
export function readPlace(childId: string, bonusId: string, root?: string): string | null {
  const file = placePath(childId, bonusId, root);
  if (!fs.existsSync(file)) return null;
  try { const text = fs.readFileSync(file, "utf8"); JSON.parse(text); return text; }
  catch (error) { console.error(` 🎮 [bonus] [place] [unreadable] child=${childId} bonus=${bonusId} ${error instanceof Error ? error.message : String(error)}`); return null; }
}
export function writePlace(childId: string, bonusId: string, place: string, root?: string): void {
  const file = placePath(childId, bonusId, root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, place); fs.renameSync(`${file}.tmp`, file);
}

/** She left a lesson, words or a test before its end: how soon, and with how many answers. A screen she leaves at once with none is one she did not understand. */
export function leftRow(childId: string, body: unknown, now: Date): Record<string, unknown> {
  const { bonusId, seconds, answers } = (body ?? {}) as Record<string, unknown>, count = (value: unknown) => Math.min(86_400, Math.max(0, Math.round(Number(value)) || 0));
  const row = { at: now.toISOString(), type: "bonus_left", bonusId: String(bonusId ?? "").slice(0, 80), seconds: count(seconds), answers: count(answers) };
  console[row.answers ? "log" : "warn"](` 🎮 [bonus] [lesson] [left] child=${childId} bonus=${row.bonusId} seconds=${row.seconds} answers=${row.answers}`);
  return row;
}

/** Everything in the tutor door during one session, for the observer. */
export function lessonEvidence(childId: string, window: { from: string; to: string }, root?: string): LookEvidence {
  const events = readBonusEvents(childId, root), state = readBonusState(childId, root), quoted = (value: unknown) => typeof value === "string" && value ? `"${value}"` : "not saved";
  const mine = events.filter(row => Date.parse(at(row)) >= Date.parse(window.from) && Date.parse(at(row)) <= Date.parse(window.to));
  type Asked = { prompt?: unknown; response?: unknown; correct?: unknown };
  const answered = (row: Row, where: string, asked: Asked, id: string): LookRow => ({ at: at(row), text: `${where}: answered ${quoted(asked.prompt)} -> ${quoted(asked.response)} ${asked.correct ? "right" : "wrong"}`, answer: { id, right: asked.correct === true } });
  const rows = mine.flatMap((row, index): LookRow[] => row.type === "lesson_check_graded" && Array.isArray(row.answers) ? (row.answers as Asked[]).map((asked, n) => answered(row, `new questions on her own after tutor lesson ${String(row.bonusId)}`, asked, `${String(row.bonusId)}:check:${n}`))
    : row.type === "practice_answer" ? [{ at: at(row), text: `tutor lesson ${String(row.bonusId)}: answered ${quoted(row.prompt)} -> ${quoted(row.response)} ${row.correct ? "right" : "wrong"}`, answer: { id: `${String(row.bonusId)}:${at(row)}:${index}`, right: row.correct === true } }]
    : row.type === "bonus_started" || row.type === "bonus_opened" ? [{ at: at(row), text: `opened tutor lesson ${String(row.bonusId)}${row.resumed ? " and went on from her saved place" : ""}` }]
    : row.type === "bonus_finished" ? [{ at: at(row), text: `finished tutor lesson ${String(row.bonusId)}` }]
    : row.type === "bonus_left" ? [{ at: at(row), text: `left tutor lesson ${String(row.bonusId)} after ${String(row.seconds)} s with ${row.answers ? `${String(row.answers)} answer${row.answers === 1 ? "" : "s"}` : "no answers"}` }]
    : row.type === "tutor_door_opened" ? [{ at: at(row), text: "opened the tutor door" }] : []);
  const ids = [...new Set(mine.filter(row => ["practice_answer", "bonus_started", "bonus_opened"].includes(String(row.type))).map(row => String(row.bonusId)))];
  const given = ids.flatMap(id => [lessonPath(childId, id, root), classroomScriptPath(childId, id, root)].filter(file => fs.existsSync(file)).map(file => `Tutor lesson ${id}, the whole lesson as it was made:\n${fs.readFileSync(file, "utf8")}`));
  const open = openLesson(state), last = state.cycle?.finished.at(-1);
  return { rows, given, subject: "math", lessons: ids.map(id => ({ id, answered: lessonHistory(events, id)?.answered ?? 0, minutes: lessonHistory(events, id)?.minutes ?? 0, finished: state.bonuses.some(row => row.bonusId === id && Boolean(row.finishedAt)) })),
    ...(open?.startedAt && ids.includes(open.bonusId) ? { openLesson: `tutor lesson ${open.bonusId}` } : {}),
    ...(!open && !state.focus && last && ids.includes(last.bonusId) && Date.parse(last.finishedAt) >= Date.parse(window.from) ? { finishedLesson: `tutor lesson ${last.bonusId}` } : {}) };
}
