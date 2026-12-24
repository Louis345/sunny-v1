import { BLIND_CHECKPOINTS, generateBlindCheck, gradeBlindAnswer, practiceDraft, type BlindCheckSkill } from "./blindCheck";
import { bonusSkills, openLesson, prizeLocked, runCheckpoint, runId, taken, type BonusRecord, type BonusState, BAR_RIGHT, setLightsBar } from "./bonusPhase";
export { BAR_RIGHT };
import { REVIEW_PLACES, REVIEW_TYPES, retentionDue, reviewDue, settleReview, type ReviewRow } from "./retention";
import { lessonCheckOpen } from "./classroomLesson";
import { checkPrompts, currentLoop, missedPrompts, notYets } from "./tutorDoor";

/**
 * Practice sets and the 5-bar meter (TUTOR-02 part 1, docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md).
 * Pure: state in, state out. Code writes and grades every practice question; no AI call. Every right answer
 * she gives in practice fills her next bar and stays there (owner, 2026-12-23: the bars reward coming back and working); a
 * set with 7 of 10 right lights one at once, a finished tutor lesson lights one, and a full meter opens the mastery test,
 * which alone says whether she learned it, on a later local day.
 * Sets live in their own field (state.practice), never in cycle.finished, so practice never moves the lesson gaps.
 * After a not-yet, practice lights only 4 of the 5 bars: one waits for a finished lesson (lessonOwed). When a passed
 * skill's review is due, 3 of a set's 10 questions are on that skill (retention.ts).
 */
export const METER_BARS = 5;
export const SET_SIZE = 10;
/** A set's question types in order: drill (slots 0-5) with the word problems (6-9) mixed in. */
const SLOT_ORDER = [0, 1, 6, 2, 3, 7, 4, 8, 5, 9];
/** A missed type comes back this many questions later, and opens her next set (at most MAX_CARRY of them). */
const RETURN_AFTER = 2;
const MAX_CARRY = 3;

export type PracticeItem = { id: string; slot: number; prompt: string; transfer: "near" | "far"; answer: number; /** A review question on a passed skill. */ review?: boolean };
export type OpenSet = {
  setId: string;
  skill: BlindCheckSkill;
  startedAt: string;
  /** The type (slot) of each of the 10 questions; a miss rewrites one further on. */
  slots: number[];
  /** The questions shown so far, the one on her screen last. The answers stay on the server. */
  items: PracticeItem[];
  answers: { itemId: string; response: string; correct: boolean; answeredAt: string }[];
  /** The passed skill reviewed in this set, and the places (0-based) of its 3 questions. Absent = no review. */
  review?: { id: string; runId: string; skill: BlindCheckSkill; at: number[] };
  /** TUTOR-05: a review visit: only the 3 review questions, opened while ordinary practice is closed. It lights no bar. */
  reviewOnly?: boolean;
};
export type FinishedSet = { setId: string; skill: BlindCheckSkill; finishedAt: string; right: number; total: number; overall?: { right: number; total: number }; lit: boolean; last: { itemId: string; correct: boolean }; review?: { id: string; skill: BlindCheckSkill; right: number; total: number }; reviewOnly?: boolean };
export type PracticeState = {
  /** Sets ever started (names the next one). */
  started: number;
  /** Finished sets of the current loop, one bar each; emptied by a not-yet. */
  sets: FinishedSet[];
  open: OpenSet | null;
  /** Missed types that open her next set. */
  carry: number[];
  /** Every practice question she has been shown, by skill: tests and later practice avoid them. */
  prompts: Partial<Record<BlindCheckSkill, string[]>>;
  /** Questions that had to reuse a fact because the skill ran out of new ones. */
  reused: number;
  /** Questions that repeated one she missed on a test. Counted on its own; expected to stay 0. */
  repeatedMissed?: number;
};
export type SetView = { setId: string; index: number; total: number; marks: boolean[]; item: { id: string; prompt: string; transfer: "near" | "far" } };

export const practiceOf = (state: BonusState): PracticeState => state.practice ?? { started: 0, sets: [], open: null, carry: [], prompts: {}, reused: 0 };

/** The calendar day in the kiosk's own time zone (the server runs on the kiosk). */
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * After a not-yet, one bar of this meter waits for a finished lesson (TUTOR-02): practice lights only 4. Scoped to the
 * skill and loop being taught, so a first loop and a fresh skill are never held. It lets go, so she is never stuck, when
 * no lesson could be built for this loop (state.noLesson), or when she opened the lesson on an earlier day and it never
 * finished (a page that broke while she played it).
 */
export function lessonOwed(state: BonusState, now?: Date): boolean {
  const skills = bonusSkills(state);
  if (!skills || notYets(state, skills.taught) === 0 || (state.cycle?.finished.length ?? 0) > 0) return false;
  if (state.noLesson?.runId === runId(state) && state.noLesson.loop === currentLoop(state)) return false;
  const left = openLesson(state)?.startedAt;
  return !(left && now && localDay(new Date(left)) < localDay(now));
}

/** What fills a bar: 7 right in practice, on her own. In a lesson she is being helped, so a right answer there counts a third, and never a whole bar. */
const SOLO = 3, HELPED = 1;
// Asked for when used: this file and bonusPhase.ts load each other, so at load time BAR_RIGHT may not be there yet.
const bar = () => BAR_RIGHT * SOLO, almost = () => bar() - SOLO;
const lessonCredit = (row: BonusRecord) => Math.min(almost(), (row.right ?? 0) * HELPED);

/**
 * The bars her practice lit, in order, and what is left toward the next. A low set adds its right answers; the set that
 * makes up a whole bar lights it. A lesson that was put away keeps what she earned in it, from that day on.
 */
function earned(state: BonusState): { lit: string[]; left: number } {
  const lit: string[] = [];
  let left = 0;
  const away = state.cycle ? state.bonuses.filter((row) => row.setAsideAt && !row.finishedAt && row.builtAt >= state.cycle!.startedAt) : [];
  const steps = [...practiceOf(state).sets.filter((row) => !row.reviewOnly).map((row) => ({ at: row.finishedAt, row })), ...away.map((row) => ({ at: row.setAsideAt!, credit: lessonCredit(row) }))]
    .sort((a, b) => a.at.localeCompare(b.at));
  for (const step of steps) {
    if ("credit" in step) { left += step.credit; continue; }
    if (setLightsBar(step.row)) { if (step.row.lit) lit.push(step.at); continue; }
    left += (step.row.overall ?? step.row).right * SOLO;
    if (left >= bar()) { lit.push(step.at); left -= bar(); }
  }
  return { lit, left };
}

/** How full her next bar is, 0 to just under 1: it is drawn full only once it is lit. While the last bar waits for a lesson, only the lesson fills it. */
function nextBarPart(state: BonusState, now: Date, filled: number): number {
  if (filled >= METER_BARS) return 0;
  const lesson = openLesson(state), open = practiceOf(state).open;
  const inLesson = lesson ? lessonCredit(lesson) : 0;
  const inPractice = lessonOwed(state, now) && filled === METER_BARS - 1 ? 0 : earned(state).left + (open && !open.reviewOnly ? open.answers.filter((row) => row.correct).length * SOLO : 0);
  return Math.round(Math.min(almost(), inLesson + inPractice) / bar() * 100) / 100;
}

/** Her bars in the current loop: finished lessons plus the bars her practice lit, 5 at most; fullAt = when the fifth one lit. */
export function loopBars(state: BonusState, now?: Date): { filled: number; total: number; lessons: number; sets: number; fullAt: string | null } {
  const lessons = (state.cycle?.finished ?? []).map((row) => row.finishedAt);
  const { lit } = earned(state);
  const sets = lessonOwed(state, now) ? lit.slice(0, METER_BARS - 1) : lit;
  // After a not-yet the meter is full only once the lesson is in: sets finished before it fill 4 bars at most.
  const first = lessons.length && skillNotYets(state) > 0 ? [...lessons].sort()[0]! : null;
  const counted = first ? [...sets.filter((at) => at <= first).slice(0, METER_BARS - 1), ...sets.filter((at) => at > first)] : sets;
  const times = [...lessons, ...counted].sort();
  return { filled: Math.min(METER_BARS, times.length), total: METER_BARS, lessons: lessons.length, sets: counted.length, fullAt: times[METER_BARS - 1] ?? null };
}

const skillNotYets = (state: BonusState) => { const skills = bonusSkills(state); return skills ? notYets(state, skills.taught) : 0; };

/**
 * Only a full meter opens the test. null = not full (or no test here: urgent focus, no skill); "tomorrow" = full today,
 * the test opens on a later local day; "open" = the test is due (or the owner opened this one meter's test early).
 */
export function testWait(state: BonusState, now: Date): "open" | "tomorrow" | null {
  if (!bonusSkills(state) || state.focus) return null;
  const bars = loopBars(state, now);
  if (bars.filled < METER_BARS || !bars.fullAt) return null;
  return localDay(now) > localDay(new Date(bars.fullAt)) || state.earlyTest?.fullAt === bars.fullAt ? "open" : "tomorrow";
}

/** What her stage shows: always 5 bars; unlocked = she already owns this prize; wrapped = full, waiting for tomorrow's test (never the win); part = how full her next bar is, when she has earned some of it. */
export function prizeMeter(state: BonusState, now: Date, owned: boolean): { filled: number; total: number; unlocked: boolean; wrapped: boolean; part?: number } {
  const { filled } = loopBars(state, now), part = nextBarPart(state, now, filled);
  return { filled, total: METER_BARS, unlocked: owned, wrapped: testWait(state, now) === "tomorrow", ...(part ? { part } : {}) };
}

/**
 * Practice is open once her day-0 check on the skill of this run is done (the comparison check may still be owed). Closed
 * during an urgent focus, with no skill picked, and while a check or test she left partway is waiting to be finished.
 * TUTOR-04: closed too with a full meter, until the challenge is taken, and after she has won the prize: more practice
 * cannot bring it closer then, so the door never invites it.
 */
export function practiceOpen(state: BonusState, now?: Date): boolean {
  return ordinaryPracticeOpen(state, now) || reviewVisit(state, now);
}

function ordinaryPracticeOpen(state: BonusState, now?: Date): boolean {
  const skills = bonusSkills(state);
  if (prizeLocked(state) || loopBars(state, now).filled >= METER_BARS) return false;
  // The six questions after a Classroom lesson come first: practice in between would hide whether the lesson taught it.
  return Boolean(skills && !state.focus && !state.partial && !lessonCheckOpen(state) && taken(state, runCheckpoint("day0", runId(state)), skills.taught));
}

/**
 * TUTOR-05 (human question 12/21, "reviews that stop the skill from fading"): a review rides inside a practice set, so
 * when ordinary practice is closed (her prize won, or no skill being taught) a due review would wait forever.
 * Then her door opens for the review alone: 3 questions, no bar, no prize promised. Never during an urgent focus or a
 * check she left partway. A review visit she started stays open until she finishes it.
 */
export function reviewVisit(state: BonusState, now?: Date): boolean {
  if (state.focus || state.partial) return false;
  // A half-done review goes on only while its skill is still being reviewed and no day-30/60 check is due ahead of it.
  if (state.practice?.open?.reviewOnly) return !now || (!retentionDue(state, now) && reviewDue(state, now) !== null);
  if (!now || state.practice?.open || ordinaryPracticeOpen(state, now)) return false;
  // Five stars today means done for today (TUTOR-04): a review then waits for tomorrow's ordinary set.
  if (!prizeLocked(state) && bonusSkills(state)) return false;
  // A due day-30/60 check comes first; the review waits for the visit after it.
  if (retentionDue(state, now)) return false;
  return reviewDue(state, now) !== null;
}

/** Everything a practice question on this skill avoids: her checks on it, all earlier practice, and (first run) the day 0/7/14/30 pools still to come. */
export function metPrompts(state: BonusState, skill: BlindCheckSkill): Set<string> {
  const met = new Set<string>([...(practiceOf(state).prompts[skill] ?? []), ...checkPrompts(state, skill)]);
  if (runId(state) === "r1" && skill === bonusSkills(state)?.taught) {
    for (const checkpoint of BLIND_CHECKPOINTS) for (const item of generateBlindCheck({ childId: state.childId, skill, checkpoint }).items) met.add(item.prompt);
  }
  return met;
}

const isReview = (open: OpenSet, index: number) => Boolean(open.review?.at.includes(index));

/** Writes the question for the set's next place and saves its prompt; a reused fact is counted and logged, never an error. */
function withNextItem(state: BonusState, practice: PracticeState, open: OpenSet): PracticeState {
  const index = open.items.length;
  const slot = open.slots[index]!;
  const review = isReview(open, index);
  const skill = review ? open.review!.skill : open.skill;
  const draft = practiceDraft({ childId: state.childId, skill, tag: `${open.setId}|${index}`, slot, seen: metPrompts({ ...state, practice }, skill), never: missedPrompts(state, skill) });
  if (draft.reused) console.warn(` 🎮 [practice] [item] [reused-fact] child=${state.childId} skill=${skill} set=${open.setId} question=${index + 1} reused_total=${practice.reused + 1}`);
  if (draft.repeated) console.error(` 🎮 [practice] [item] [repeated-missed-question] child=${state.childId} skill=${skill} set=${open.setId} question=${index + 1}`);
  const item: PracticeItem = { id: `${open.setId}:${index + 1}`, slot, prompt: draft.prompt, transfer: draft.transfer, answer: draft.answer, ...(review ? { review: true } : {}) };
  return {
    ...practice,
    open: { ...open, items: [...open.items, item] },
    prompts: { ...practice.prompts, [skill]: [...(practice.prompts[skill] ?? []), draft.prompt] },
    reused: practice.reused + (draft.reused ? 1 : 0),
    ...(draft.repeated ? { repeatedMissed: (practice.repeatedMissed ?? 0) + 1 } : {}),
  };
}

export function setView(open: OpenSet): SetView {
  const item = open.items[open.answers.length]!;
  return { setId: open.setId, index: open.answers.length, total: open.slots.length, marks: open.answers.map((a) => a.correct), item: { id: item.id, prompt: item.prompt, transfer: item.transfer } };
}

/**
 * Her set in progress (she keeps her place), or a new one: the types she missed last time come first. When a passed
 * skill's review is due (the most overdue one), 3 of the 10 places are review questions on it.
 */
export function openSet(state: BonusState, now: Date): { state: BonusState; started: boolean } {
  const practice = practiceOf(state);
  if (practice.open) return { state, started: false };
  if (reviewVisit(state, now)) {
    const due = reviewDue(state, now)!;
    const review = { id: `review-${due.reviews.length + 1}@${due.runId}`, runId: due.runId, skill: due.skill, at: REVIEW_PLACES.map((_, i) => i) };
    const open: OpenSet = { setId: `s${practice.started + 1}`, skill: due.skill, startedAt: now.toISOString(), slots: [...REVIEW_TYPES], items: [], answers: [], review, reviewOnly: true };
    return { state: { ...state, practice: withNextItem(state, { ...practice, started: practice.started + 1 }, open) }, started: true };
  }
  const skill = bonusSkills(state)!.taught;
  const carry = [...new Set(practice.carry)].filter((slot) => SLOT_ORDER.includes(slot));
  const types = [...carry, ...SLOT_ORDER.filter((slot) => !carry.includes(slot))];
  const due = reviewDue(state, now);
  const review = due ? { id: `review-${due.reviews.length + 1}@${due.runId}`, runId: due.runId, skill: due.skill, at: [...REVIEW_PLACES] as number[] } : undefined;
  const slots = review ? Array.from({ length: SET_SIZE }, (_, i) => (review.at.includes(i) ? REVIEW_TYPES[review.at.indexOf(i)]! : types.shift()!)) : types;
  const open: OpenSet = { setId: `s${practice.started + 1}`, skill, startedAt: now.toISOString(), slots, items: [], answers: [], ...(review ? { review } : {}) };
  return { state: { ...state, practice: withNextItem(state, { ...practice, started: practice.started + 1, carry: [] }, open) }, started: true };
}

export type SetAnswer =
  | { ok: false; status: 400 | 409; error: string }
  | { ok: true; state: BonusState; changed: boolean; correct: boolean; finished: false; set: SetView }
  | { ok: true; state: BonusState; changed: boolean; correct: boolean; finished: true; lit: boolean; done: FinishedSet; review?: { row: ReviewRow; skill: BlindCheckSkill; waitDays: number } };

/**
 * One answer, graded here. Blank is refused. The same answer sent again changes nothing and gets the same reply, so a
 * finished set lights its bar once. The next question is written in the same step, so it shows only after the save.
 */
export function answerSet(state: BonusState, input: { setId: string; itemId: string; response: string }, now: Date): SetAnswer {
  const practice = practiceOf(state);
  const done = practice.sets.find((row) => row.setId === input.setId);
  if (done) {
    if (done.last.itemId !== input.itemId) return { ok: false, status: 409, error: "bonus_practice_set_finished" };
    return { ok: true, state, changed: false, correct: done.last.correct, finished: true, lit: done.lit, done };
  }
  const open = practice.open;
  if (!open || open.setId !== input.setId) return { ok: false, status: 409, error: "bonus_practice_no_such_set" };
  if (!input.response.trim()) return { ok: false, status: 400, error: "bonus_practice_empty_answer" };
  const before = open.answers.find((a) => a.itemId === input.itemId);
  if (before) return { ok: true, state, changed: false, correct: before.correct, finished: false, set: setView(open) };
  const index = open.answers.length;
  const item = open.items[index];
  if (!item || item.id !== input.itemId) return { ok: false, status: 409, error: "bonus_practice_bad_item" };
  const correct = gradeBlindAnswer(item, input.response);
  const answers = [...open.answers, { itemId: item.id, response: input.response.trim().slice(0, 20), correct, answeredAt: now.toISOString() }];
  const slots = [...open.slots];
  let carry = practice.carry;
  // A miss on the skill being taught comes back (never in a review's place). A review miss is not one of those.
  if (!correct && !isReview(open, index)) {
    const back = slots.findIndex((_, i) => i >= index + RETURN_AFTER && !isReview(open, i));
    if (back >= 0) slots[back] = item.slot;
    carry = [...carry.filter((slot) => slot !== item.slot), item.slot].slice(-MAX_CARRY);
  }
  if (answers.length < open.slots.length) {
    const next = withNextItem(state, { ...practice, carry }, { ...open, slots, answers });
    return { ok: true, state: { ...state, practice: next }, changed: true, correct, finished: false, set: setView(next.open!) };
  }
  const taught = answers.filter((_, i) => !isReview(open, i));
  // Her review answers settle the passed skill's next wait; they are not part of this set's score on the taught skill.
  const reviewed = open.review
    ? settleReview(state, { runId: open.review.runId, id: open.review.id, setId: open.setId, answers: open.review.at.map((i) => ({ prompt: open.items[i]!.prompt, response: answers[i]!.response, correct: answers[i]!.correct })) }, now)
    : null;
  const barsBefore = loopBars(state, now).filled;
  const row: FinishedSet = {
    setId: open.setId, skill: open.skill, finishedAt: now.toISOString(), right: taught.filter((a) => a.correct).length, total: taught.length,
    overall: { right: answers.filter((a) => a.correct).length, total: answers.length },
    lit: true, last: { itemId: item.id, correct },
    ...(reviewed?.row ? { review: { id: reviewed.row.id, skill: open.review!.skill, right: reviewed.row.right, total: reviewed.row.total } } : {}),
    ...(open.reviewOnly ? { reviewOnly: true } : {}),
  };
  const next = (lit: boolean): BonusState => ({ ...(reviewed?.state ?? state), practice: { ...practice, carry, open: null, sets: [...practice.sets, { ...row, lit }] } });
  // One rule for the bar (loopBars): the set lit one if the meter grew with it.
  const lit = !open.reviewOnly && loopBars(next(true), now).filled > barsBefore;
  return {
    ok: true, state: next(lit), changed: true, correct, finished: true, lit, done: { ...row, lit },
    ...(reviewed?.row ? { review: { row: reviewed.row, skill: open.review!.skill, waitDays: reviewed.waitDays! } } : {}),
  };
}
