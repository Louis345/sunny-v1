import type { ChartEvent } from "../chart/eventTypes";
import type { Payloads } from "../chart/spelling/schemas";
import { familyDay } from "../utils/familyCalendar";

/**
 * Contract 82: what was tried on each of her listed problems and whether it worked, read from her chart. Pure: every
 * verdict here is counted by code from her first answers to questions she had not seen. One rule for every subject.
 */
export const SETS = { right_after: 5, next_day: 5, week_later: 10 } as const;
export type CheckSet = keyof typeof SETS;
export const CHECK_SETS = Object.keys(SETS) as CheckSet[];
/** Starting choices: 8 of 10 passes a check; the last check waits this many days; a problem gets this many lessons. */
const PASS = 0.8, WEEK = 7;
export const MAX_TRIES = 3;

export type Lesson = Payloads["fix_it.made"];
export type SetResult = { answered: number; right: number; of: number; doneOn?: string; passed?: boolean; missed: { asked: string; wrote: string }[] };
export type TreatmentState = "ready" | "did not teach it" | "taught it" | "did not last a day" | "lasted a day" | "did not last a week" | "fixed";
export type Treatment = Lesson & { madeOn: string; sets: Record<CheckSet, SetResult>; state: TreatmentState };

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
export const failed = (row: Treatment) => row.state.startsWith("did not");

/** Every lesson made for her, oldest first, each with how its three checks went. */
export function treatments(events: readonly ChartEvent[], subject?: string): Treatment[] {
  return events.filter(event => event.type === "fix_it.made" && (!subject || event.payload.subject === subject)).map(event => {
    const lesson = event.payload as Lesson, answers = events.filter(row => row.type === "fix_it.answered" && row.payload.lessonId === lesson.lessonId);
    const sets = Object.fromEntries(CHECK_SETS.map(set => {
      const rows = answers.filter(row => row.payload.set === set), of = lesson.questions.filter(row => row.set === set).length, right = rows.filter(row => row.payload.correct === true).length;
      const done = of > 0 && rows.length >= of;
      return [set, { answered: rows.length, right, of, missed: rows.filter(row => row.payload.correct !== true).map(row => ({ asked: String(row.payload.asked), wrote: String(row.payload.wrote) })),
        ...(done ? { doneOn: familyDay(rows.at(-1)!.occurred_at), passed: right / of >= PASS } : {}) } satisfies SetResult];
    })) as Record<CheckSet, SetResult>;
    const { right_after: first, next_day: second, week_later: last } = sets;
    const state: TreatmentState = first.passed === undefined ? "ready" : !first.passed ? "did not teach it" : second.passed === undefined ? "taught it" : !second.passed ? "did not last a day"
      : last.passed === undefined ? "lasted a day" : last.passed ? "fixed" : "did not last a week";
    return { ...lesson, madeOn: familyDay(event.occurred_at), sets, state };
  });
}

/** The one stop her next board gets: a later check that is due, else the lesson that is waiting. A lesson that did not work is still asked about a week later (contract 90): without it, only the lessons that worked would be counted. That check never changes its verdict. */
export function nextStop(rows: readonly Treatment[], today: string): { lesson: Treatment; set: CheckSet } | undefined {
  for (const lesson of rows) {
    if (lesson.state === "taught it" && today > lesson.sets.right_after.doneOn!) return { lesson, set: "next_day" };
    if ((lesson.state === "lasted a day" || (failed(lesson) && !lesson.sets.week_later.doneOn)) && daysBetween(lesson.sets.right_after.doneOn!, today) >= WEEK) return { lesson, set: "week_later" };
  }
  const waiting = rows.find(row => row.state === "ready");
  return waiting && { lesson: waiting, set: "right_after" };
}

const scores = (row: Treatment) => CHECK_SETS.flatMap(set => row.sets[set].doneOn ? [`${row.sets[set].right} of ${row.sets[set].of} ${{ right_after: "right after", next_day: "on a later day", week_later: "a week later" }[set]}`] : []).join(", ");
/** One lesson as a fact for an AI or a parent. */
export const treatmentLine = (row: Treatment) => `lesson ${row.attempt}, made ${row.madeOn}: ${row.state === "ready" ? "waiting for her" : row.state}${scores(row) ? ` (new questions: ${scores(row)})` : ""}. What the AI thought was behind it: ${row.cause} How it taught: ${row.approach}`;

/** The day a problem was proven gone, unless it has come back since. */
export const fixedOn = (rows: readonly Treatment[], problemId: string, lastSeen: string): string | undefined => {
  const day = rows.filter(row => row.problemId === problemId).at(-1);
  return day?.state === "fixed" && lastSeen <= day.sets.week_later.doneOn! ? day.sets.week_later.doneOn : undefined;
};

/** For a parent, months later: every problem treated, what was tried, in order, and what happened. */
export function fixItReport(events: readonly ChartEvent[]): string {
  const rows = treatments(events), cost = rows.reduce((sum, row) => sum + (row.costUsd ?? 0), 0);
  const names = new Map(events.filter(event => event.type === "look_back.recorded").flatMap(event => (event.payload as Payloads["look_back.recorded"]).problems.map(row => [row.problemId, row.name] as const)));
  if (!rows.length) return "No fix-it lesson made yet.";
  return [...[...new Set(rows.map(row => row.problemId))].flatMap(id => { const mine = rows.filter(row => row.problemId === id);
    return [`${mine[0]!.subject}: ${names.get(id) ?? id} - ${mine.at(-1)!.state === "ready" ? "waiting for her" : mine.at(-1)!.state}`, ...mine.flatMap(row => [`  ${treatmentLine(row)}`, ...(row.sources.length ? [`    read: ${row.sources.map(source => source.url).join(" ")}`] : [])])]; }),
  `${rows.length} lesson(s) made, about $${cost.toFixed(2)}.`].join("\n");
}
