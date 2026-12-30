import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import { familyDay } from "../utils/familyCalendar";
import { makeFixIt, nextToTeach } from "./fixIt";
import { CHECK_SETS, nextStop, treatments, type CheckSet, type Treatment } from "./fixItRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { readCanonicalCycles } from "./longitudinalLearning";
import { answersBetween, lookBack, problemList } from "./lookBack";
import { patternLookMissing } from "./patternLook";
import { sessionsNotLooked } from "./sessionLook";

/**
 * Contract 83 (owner, 2026-12-23: "we watch the watcher"). The loop is: look back, pick a problem, teach it, check it
 * again later. This compares what should have happened by now with what her records say did, and names only what is stuck.
 * Plain code, no AI, nothing written. A quiet week without homework is not a fault. One rule for every subject.
 */
export type Stuck = { kind: "no_look_back" | "untreated" | "left_off_board" | "answers_lost" | "waiting" | "lesson_not_made" | "needs_a_person" | "not_watched" | "no_pattern_look"; subject: string; text: string };
/** Starting choices: how long a due check may wait, and how many failed tries at a lesson are worth telling a parent. */
const WAITED_DAYS = 7, TRIES_TOLD = 2, WEEKLY_LATE_DAYS = 3;
const DAY_MS = 86_400_000;
const CHECK_NAME: Record<CheckSet, string> = { right_after: "lesson", next_day: "later-day check", week_later: "one-week check" };
const dayAfter = (day: string, days: number) => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
const looks = (events: readonly ChartEvent[]) => events.filter(event => event.type === "look_back.recorded" && !event.payload.by);

/** This homework should have had a look back over her answers and has none (contract 81 allows one per homework). */
export function lookMissing(events: readonly ChartEvent[], cycle: LearningCycleRecordV2, cycles: () => readonly LearningCycleRecordV2[], now: Date): boolean {
  const all = looks(events), mine = all.filter(event => event.payload.subject === cycle.domain), created = Date.parse(cycle.createdAt);
  // Homework from before the first look, or older than a look this subject already had, is not owed one.
  if (!all.length || !(created >= Math.min(...all.map(event => Date.parse(event.occurred_at)))) || mine.some(event => event.payload.homeworkId === cycle.homeworkId || Date.parse(event.occurred_at) > created)) return false;
  return answersBetween(cycles(), { subject: cycle.domain ?? "", now, events }).some(row => row.mark !== "right");
}

const dueOn = (lesson: Treatment, set: CheckSet) => set === "right_after" ? lesson.madeOn : dayAfter(lesson.sets.right_after.doneOn!, set === "next_day" ? 1 : 7);

export function watchLoop(input: { events: readonly ChartEvent[]; cycles: readonly LearningCycleRecordV2[]; now?: Date }): { stuck: Stuck[]; score: string } {
  const { events, cycles } = input, now = input.now ?? new Date(), today = familyDay(now), stuck: Stuck[] = [];
  const names = new Map(problemList(events).map(row => [row.problemId, row.name])), nameOf = (row: Treatment) => names.get(row.problemId) ?? row.title;
  for (const subject of new Set([...cycles.map(cycle => cycle.domain ?? ""), ...looks(events).map(event => String(event.payload.subject))].filter(Boolean))) {
    const say = (kind: Stuck["kind"], text: string) => { stuck.push({ kind, subject, text }); };
    const mine = cycles.filter(cycle => cycle.domain === subject), rows = treatments(events, subject);
    const boards = mine.flatMap(cycle => (cycle.boards ?? []).filter(board => board.publishedAt).map(board => ({ at: Date.parse(board.publishedAt!), day: familyDay(board.publishedAt!), nodes: cycle.nodes.filter(node => board.nodeIds.includes(node.nodeId)) })));

    // She finished a stop, which is when a failed look is tried again (afterStop), and there is still none.
    if (mine.some(cycle => cycle.nodes.some(node => node.state === "completed") && lookMissing(events, cycle, () => cycles, now))) say("no_look_back", `Sunny has not looked back over her answers for her newest ${subject} homework, and trying again did not help.`);

    const lost = boards.flatMap(board => board.nodes).find(node => node.fixIt && node.state === "completed" && rows.some(row => row.lessonId === node.fixIt!.lessonId && !row.sets[node.fixIt!.set].doneOn));
    const next = nextStop(rows, today);
    if (lost) say("answers_lost", `She finished the ${subject} stop "${lost.title}", but her answers did not all arrive.`);
    else if (next) {
      const due = dueOn(next.lesson, next.set), waited = Math.round((Date.parse(today) - Date.parse(due)) / DAY_MS), what = `Her ${CHECK_NAME[next.set]} for "${nameOf(next.lesson)}" (${subject})`;
      const placed = boards.some(board => board.nodes.some(node => node.fixIt?.lessonId === next.lesson.lessonId && node.fixIt.set === next.set));
      if (!placed && boards.some(board => board.day > due)) say("left_off_board", `${what} was due ${due}, and a new board went out without it.`);
      else if (waited >= WAITED_DAYS) say("waiting", `${what} has waited ${waited} days: ${placed ? "it is on her board and she has not opened it" : `there has been no new ${subject} board to put it on`}.`);
    }

    const failures = events.filter(event => event.type === "fix_it.not_made" && event.payload.subject === subject), lastMade = Math.max(0, ...events.filter(event => event.type === "fix_it.made" && event.payload.subject === subject).map(event => Date.parse(event.occurred_at)));
    const failing = failures.filter(event => event.payload.outcome === "failed" && Date.parse(event.occurred_at) > lastMade), teach = nextToTeach(events, subject, today);
    if (teach.needsPerson?.length) say("needs_a_person", `Sunny has run out of ways to teach ${teach.needsPerson.map(name => `"${name}"`).join(", ")} (${subject}). It needs a person.`);
    if (failing.length >= TRIES_TOLD) say("lesson_not_made", `Sunny tried to make a ${subject} lesson ${failing.length} times and could not: ${String(failing.at(-1)!.payload.reason).slice(0, 160)}`);
    else if ("problem" in teach) {
      // The maker runs whenever she finishes a stop, so a board that came out a day later means it had its chance.
      const last = Math.max(...events.filter(event => (event.type === "look_back.recorded" || event.type.startsWith("fix_it.")) && event.payload.subject === subject || event.type === "fix_it.answered" && rows.some(row => row.lessonId === event.payload.lessonId)).map(event => Date.parse(event.occurred_at)));
      if (boards.some(board => board.at > last + DAY_MS)) say("untreated", `"${teach.problem.name}" (${subject}) is on her list, she has kept working, and no lesson was made for it.`);
    }
  }
  const unseen = sessionsNotLooked(events).filter(id => events.some(event => event.payload.sessionId === id && now.getTime() - Date.parse(event.occurred_at) < WAITED_DAYS * DAY_MS));
  if (unseen.length) stuck.push({ kind: "not_watched", subject: "", text: `Sunny did not manage to look at ${unseen.length} of her sessions this week. ${String(events.filter(event => event.type === "session_look.failed" && unseen.includes(String(event.payload.sessionId))).at(-1)?.payload.reason ?? "It never started.").slice(0, 160)}` });
  const noLook = patternLookMissing(events, now, WEEKLY_LATE_DAYS);
  if (noLook) stuck.push({ kind: "no_pattern_look", subject: "", text: `Sunny's weekly look at her whole record has not happened. ${noLook}` });
  const all = treatments(events), passed = (set: CheckSet) => all.filter(row => row.sets[set].passed).length;
  return { stuck, score: all.length ? `${all.length} lesson${all.length === 1 ? "" : "s"} made: ${passed(CHECK_SETS[0]!)} taught it right after, ${passed(CHECK_SETS[1]!)} lasted a day, ${passed(CHECK_SETS[2]!)} lasted a week.` : "No lesson made yet." };
}

/** The report's lines; `rewards` is her chest warning (rewardStock.ts), if there is one. A child whose records cannot be read is STUCK: a check that cannot see must never say all is well. */
export function watchChildren(childIds: readonly string[], read: (childId: string) => { events: readonly ChartEvent[]; cycles: readonly LearningCycleRecordV2[]; unreadable: readonly string[]; rewards?: string } | undefined): string[] {
  let seen = 0;
  const lines = childIds.flatMap(childId => {
    try {
      const records = read(childId);
      if (!records) return [`WATCH ${childId} NO RECORDS`];
      const { stuck, score } = watchLoop(records), chests = records.rewards ? [`WATCH ${childId} - [rewards] ${records.rewards}`] : [], blind = records.unreadable.length ? [`WATCH ${childId} - [unreadable] These homework records could not be read: ${records.unreadable.join(", ")}`] : [];
      seen++;
      return [`WATCH ${childId} ${stuck.length || blind.length || chests.length ? "STUCK" : "OK"} ${score}`, ...blind, ...stuck.map(row => `WATCH ${childId} - [${row.kind}] ${row.text}`), ...chests];
    } catch (error) { return [`WATCH ${childId} STUCK her records could not be read: ${error instanceof Error ? error.message : String(error)}`]; }
  });
  return [...lines, `WATCH DONE read=${seen}`];
}

const running = new Set<string>();
/** After she finishes a stop: a look back that failed is tried again first, then her next lesson is made if one is due. Never throws, never waited for. */
export async function afterStop(input: { childId: string; cycle: LearningCycleRecordV2; cycles?: () => readonly LearningCycleRecordV2[]; events?: () => readonly ChartEvent[] | undefined;
  lookBack?: typeof lookBack; makeFixIt?: typeof makeFixIt }): Promise<void> {
  const { childId, cycle } = input, subject = cycle.domain ?? "", who = `${childId}/${cycle.homeworkId}`;
  if (running.has(who)) return;
  running.add(who);
  try {
    const events = (input.events ?? (() => withLedgerChart(childId, "loop-watch", exportEvents)))();
    if (events && lookMissing(events, cycle, input.cycles ?? (() => readCanonicalCycles(childId)), new Date())) {
      console.log(` 🎮 [look-back] [trying-again] child=${childId} subject=${subject} homework=${cycle.homeworkId}`);
      await (input.lookBack ?? lookBack)({ childId, subject, homeworkId: cycle.homeworkId });
    }
    await (input.makeFixIt ?? makeFixIt)({ childId, subject });
  } catch (error) { console.error(` 🎮 [loop-watch] [after-stop] [failed] child=${childId} subject=${subject} reason=${error instanceof Error ? error.message : String(error)}`); }
  finally { running.delete(who); }
}
