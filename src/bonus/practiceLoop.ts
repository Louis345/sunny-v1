import { BLIND_CHECKPOINTS, generateBlindCheck, gradeBlindAnswer, isBlindCheckpoint, practiceDraft, type BlindCheckSkill } from "./blindCheck";
import { bonusSkills, taken, type BonusState } from "./bonusPhase";
import { notYets } from "./tutorDoor";

/**
 * Practice sets and the 5-bar meter (TUTOR-02 part 1, docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md).
 * Pure: state in, state out. Code writes and grades every practice question; no AI call. A finished set lights one bar,
 * a finished tutor lesson lights one bar, and a full meter opens the mastery test on a later local day.
 * Sets live in their own field (state.practice), never in cycle.finished, so practice never moves the lesson gaps.
 */
export const METER_BARS = 5;
export const SET_SIZE = 10;
/** A set's question types in order: drill (slots 0-5) with the word problems (6-9) mixed in. */
const SLOT_ORDER = [0, 1, 6, 2, 3, 7, 4, 8, 5, 9];
/** A missed type comes back this many questions later, and opens her next set (at most MAX_CARRY of them). */
const RETURN_AFTER = 2;
const MAX_CARRY = 3;

export type PracticeItem = { id: string; slot: number; prompt: string; transfer: "near" | "far"; answer: number };
export type OpenSet = {
  setId: string;
  skill: BlindCheckSkill;
  startedAt: string;
  /** The type (slot) of each of the 10 questions; a miss rewrites one further on. */
  slots: number[];
  /** The questions shown so far, the one on her screen last. The answers stay on the server. */
  items: PracticeItem[];
  answers: { itemId: string; response: string; correct: boolean; answeredAt: string }[];
};
export type FinishedSet = { setId: string; skill: BlindCheckSkill; finishedAt: string; right: number; total: number; lit: boolean; last: { itemId: string; correct: boolean } };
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
  /** Questions that had to reuse numbers because the skill ran out of new ones. */
  reused: number;
};
export type SetView = { setId: string; index: number; total: number; marks: boolean[]; item: { id: string; prompt: string; transfer: "near" | "far" } };

export const practiceOf = (state: BonusState): PracticeState => state.practice ?? { started: 0, sets: [], open: null, carry: [], prompts: {}, reused: 0 };

/** The calendar day in the kiosk's own time zone (the server runs on the kiosk). */
export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Her bars in the current loop: finished sets plus finished lessons, 5 at most; fullAt = when the fifth one lit. */
export function loopBars(state: BonusState): { filled: number; total: number; lessons: number; sets: number; fullAt: string | null } {
  const lessons = (state.cycle?.finished ?? []).map((row) => row.finishedAt);
  const sets = practiceOf(state).sets.map((row) => row.finishedAt);
  const times = [...lessons, ...sets].sort();
  return { filled: Math.min(METER_BARS, times.length), total: METER_BARS, lessons: lessons.length, sets: sets.length, fullAt: times[METER_BARS - 1] ?? null };
}

/**
 * Only a full meter opens the test. null = not full (or no test here: passed, urgent focus, no skill); "lesson" = full,
 * but after a not-yet this meter still needs one finished tutor lesson; "tomorrow" = full today, the test opens on a
 * later local day; "open" = the test is due.
 */
export function testWait(state: BonusState, now: Date): "open" | "tomorrow" | "lesson" | null {
  const skills = bonusSkills(state);
  if (!skills || state.passed || state.focus) return null;
  const bars = loopBars(state);
  if (bars.filled < METER_BARS || !bars.fullAt) return null;
  if (notYets(state, skills.taught) > 0 && bars.lessons < 1) return "lesson";
  return localDay(now) > localDay(new Date(bars.fullAt)) ? "open" : "tomorrow";
}

/** What her stage shows: always 5 bars; wrapped = full, waiting for tomorrow's test (never the win). */
export function prizeMeter(state: BonusState, now: Date): { filled: number; total: number; unlocked: boolean; wrapped: boolean } {
  const unlocked = Boolean(state.passed);
  return { filled: unlocked ? METER_BARS : loopBars(state).filled, total: METER_BARS, unlocked, wrapped: testWait(state, now) === "tomorrow" };
}

/**
 * Practice is open once her day-0 check on the taught skill is done (the comparison check may still be owed). Closed
 * during an urgent focus, on a passed skill, and while a check or test she left partway is waiting to be finished.
 */
export function practiceOpen(state: BonusState): boolean {
  const skills = bonusSkills(state);
  return Boolean(skills && !state.focus && !state.passed && !state.partial && taken(state, "day0", skills.taught));
}

/** Everything a practice question on this skill avoids: the day 0/7/14/30 pools, her other tests, and all earlier practice. */
function metPrompts(state: BonusState, skill: BlindCheckSkill): Set<string> {
  const met = new Set<string>(practiceOf(state).prompts[skill] ?? []);
  for (const checkpoint of BLIND_CHECKPOINTS) for (const item of generateBlindCheck({ childId: state.childId, skill, checkpoint }).items) met.add(item.prompt);
  for (const row of state.checks) if (row.skill === skill && !isBlindCheckpoint(row.checkpoint)) for (const answer of row.answers) if (answer.prompt) met.add(answer.prompt);
  return met;
}

/** Writes the question for the set's next place and saves its prompt; a reuse is counted and logged, never an error. */
function withNextItem(state: BonusState, practice: PracticeState, open: OpenSet): PracticeState {
  const index = open.items.length;
  const slot = open.slots[index]!;
  const draft = practiceDraft({ childId: state.childId, skill: open.skill, tag: `${open.setId}|${index}`, slot, seen: metPrompts({ ...state, practice }, open.skill) });
  if (draft.reused) console.warn(` 🎮 [practice] [item] [reused] child=${state.childId} skill=${open.skill} set=${open.setId} question=${index + 1} reused_total=${practice.reused + 1}`);
  const item: PracticeItem = { id: `${open.setId}:${index + 1}`, slot, prompt: draft.prompt, transfer: draft.transfer, answer: draft.answer };
  return {
    ...practice,
    open: { ...open, items: [...open.items, item] },
    prompts: { ...practice.prompts, [open.skill]: [...(practice.prompts[open.skill] ?? []), draft.prompt] },
    reused: practice.reused + (draft.reused ? 1 : 0),
  };
}

export function setView(open: OpenSet): SetView {
  const item = open.items[open.answers.length]!;
  return { setId: open.setId, index: open.answers.length, total: SET_SIZE, marks: open.answers.map((a) => a.correct), item: { id: item.id, prompt: item.prompt, transfer: item.transfer } };
}

/** Her set in progress (she keeps her place), or a new one: the types she missed last time come first. */
export function openSet(state: BonusState, now: Date): { state: BonusState; started: boolean } {
  const practice = practiceOf(state);
  if (practice.open) return { state, started: false };
  const skill = bonusSkills(state)!.taught;
  const carry = [...new Set(practice.carry)].filter((slot) => SLOT_ORDER.includes(slot));
  const open: OpenSet = { setId: `s${practice.started + 1}`, skill, startedAt: now.toISOString(), slots: [...carry, ...SLOT_ORDER.filter((slot) => !carry.includes(slot))], items: [], answers: [] };
  return { state: { ...state, practice: withNextItem(state, { ...practice, started: practice.started + 1, carry: [] }, open) }, started: true };
}

export type SetAnswer =
  | { ok: false; status: 400 | 409; error: string }
  | { ok: true; state: BonusState; changed: boolean; correct: boolean; finished: false; set: SetView }
  | { ok: true; state: BonusState; changed: boolean; correct: boolean; finished: true; lit: boolean; done: FinishedSet };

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
  if (!correct) {
    if (index + RETURN_AFTER < SET_SIZE) slots[index + RETURN_AFTER] = item.slot;
    carry = [...carry.filter((slot) => slot !== item.slot), item.slot].slice(-MAX_CARRY);
  }
  if (answers.length < SET_SIZE) {
    const next = withNextItem(state, { ...practice, carry }, { ...open, slots, answers });
    return { ok: true, state: { ...state, practice: next }, changed: true, correct, finished: false, set: setView(next.open!) };
  }
  const row: FinishedSet = {
    setId: open.setId, skill: open.skill, finishedAt: now.toISOString(), right: answers.filter((a) => a.correct).length, total: SET_SIZE,
    lit: loopBars(state).filled < METER_BARS, last: { itemId: item.id, correct },
  };
  return { ok: true, state: { ...state, practice: { ...practice, carry, open: null, sets: [...practice.sets, row] } }, changed: true, correct, finished: true, lit: row.lit, done: row };
}
