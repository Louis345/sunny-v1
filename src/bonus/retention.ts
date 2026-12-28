import { RETENTION_CHECKPOINTS, type BlindCheckSkill, type CheckpointId, type RetentionCheckpoint } from "./blindCheck";
import { runCheckpoint, taken, withLessonsSetAside, type BonusState, type CheckRecord } from "./bonusPhase";
import { masteryPassed } from "./tutorDoor";
import { reviewSchedule } from "../algorithms/spacedRepetition";
import type { CalendarRow } from "../engine/auditMarks";
import { familyDay } from "../utils/familyCalendar";

/**
 * After she passes (TUTOR-02, "spaced repetition until it is mastered"). Pure: state in, state out. Each passed skill
 * has its own record beside the run being taught:
 * - Reviews: 3 questions inside a normal practice set, when the one spacing engine says (spacedRepetition.ts): each time
 *   all are right the wait grows, any wrong brings it back the next day. One she is not there for waits for her next set.
 * - Full checks 30, 60 and 180 days after the pass. All passed (the test's own pass rule) = mastered, and the reviews stop.
 * - One missed = a new round: reviews start again the next day, with new checks counted from that miss,
 *   and the tutor may pick the skill again. She keeps her prize.
 * TUTOR-05: the untaught comparison skill is retired: a record from before keeps its name, but it is never checked again.
 * A review that is due opens her door on its own when practice is closed (practiceLoop.ts), so a won prize never pauses it.
 */
export const REVIEW_SIZE = 3;
/** Where the review questions sit in a 10-question set, and their types: 2 drill and 1 word problem. */
export const REVIEW_PLACES = [3, 6, 9] as const;
export const REVIEW_TYPES = [0, 3, 6] as const;
export const RETENTION_DAYS: Record<RetentionCheckpoint, number> = { retain30: 30, retain60: 60, retain180: 180 };
const DAY_MS = 24 * 60 * 60 * 1000;

export type ReviewRow = {
  /** review-<n>@<run>: no two reviews share an identity. */
  id: string;
  setId: string;
  at: string;
  /** The wait she had before this review. */
  waitDays: number;
  right: number;
  total: number;
  answers: { prompt: string; response: string; correct: boolean }[];
};

export type SkillRetention = {
  /** The run that passed. */
  runId: string;
  skill: BlindCheckSkill;
  /** The untaught comparison of a run before TUTOR-05 (history only). */
  control?: BlindCheckSkill;
  passedAt: string;
  /** 1, plus one for each missed later check. */
  round: number;
  /** When this round's clocks started: the pass, or the missed check. */
  from: string;
  /** The wait before her next review. */
  waitDays: number;
  reviewDueAt: string;
  reviews: ReviewRow[];
  /** retaught = the tutor picked the skill again after a miss; its new run has its own record when she passes. */
  status: "reviewing" | "mastered" | "retaught";
  endedAt?: string;
};

const after = (at: string, days: number) => new Date(Date.parse(at) + days * DAY_MS).toISOString();

/** Her wait in this round, by the spacing engine. She learned it on an earlier day and passed it alone on a later one, so a pass is her second time right; a missed check is a miss. */
function waitNow(from: string, round: number, reviews: readonly ReviewRow[]): number {
  const start = round === 1 ? [{ day: familyDay(after(from, -1)), correct: true }, { day: familyDay(from), correct: true }] : [{ day: familyDay(from), correct: false }];
  return reviewSchedule([...start, ...reviews.filter((row) => row.at > from).map((row) => ({ day: familyDay(row.at), correct: row.right === row.total }))]).wait;
}

export function startRetention(input: { runId: string; skill: BlindCheckSkill; control?: BlindCheckSkill; passedAt: string }): SkillRetention {
  const waitDays = waitNow(input.passedAt, 1, []);
  return { ...input, round: 1, from: input.passedAt, waitDays, reviewDueAt: after(input.passedAt, waitDays), reviews: [], status: "reviewing" };
}

/** Every day-30/60 check still to take, with when it is due: the passed skill's, of its current round. */
function retentionChecks(state: BonusState): Array<{ at: number; checkpoint: CheckpointId; skill: BlindCheckSkill }> {
  const out: Array<{ at: number; checkpoint: CheckpointId; skill: BlindCheckSkill }> = [];
  for (const row of state.retention ?? []) {
    const next = (skill: BlindCheckSkill, round: number, from: string) => {
      // Day 30 before day 60: only the first one not yet taken is listed.
      const base = RETENTION_CHECKPOINTS.find((cp) => !taken(state, runCheckpoint(cp, row.runId, round), skill));
      if (base) out.push({ at: Date.parse(from) + RETENTION_DAYS[base] * DAY_MS, checkpoint: runCheckpoint(base, row.runId, round), skill });
    };
    // TUTOR-05 review: a missed check starts its new round even with the prize won (contract 80 needs day-60 evidence).
    if (row.status === "reviewing") next(row.skill, row.round, row.from);
  }
  return out.sort((a, b) => a.at - b.at);
}

/** The day-30/60 check that is due now, the most overdue first; null = none. */
export function retentionDue(state: BonusState, now: Date): { checkpoint: CheckpointId; skill: BlindCheckSkill } | null {
  const due = retentionChecks(state).find((row) => row.at <= now.getTime());
  return due ? { checkpoint: due.checkpoint, skill: due.skill } : null;
}

/** What her tutor sees on the calendar for the skills she passed (contract 89): the next review and the next full check. Code still gives both. */
export function retentionCalendar(state: BonusState): CalendarRow[] {
  return [...(state.retention ?? []).filter((row) => row.status === "reviewing").map((row) => ({ id: `review:${row.skill}`, what: `${row.skill.replace(/-/g, " ")}, passed ${familyDay(row.passedAt)}: a short review`, dueOn: familyDay(row.reviewDueAt) })),
    ...retentionChecks(state).map((row) => ({ id: `check:${row.checkpoint}:${row.skill}`, what: `${row.skill.replace(/-/g, " ")}: a full check, given by code`, dueOn: familyDay(new Date(row.at)) }))];
}

export function nextRetentionAt(state: BonusState, now: Date): number | null {
  return retentionChecks(state).find((row) => row.at > now.getTime())?.at ?? null;
}

/** When her next review comes due (TUTOR-05: a sleeping door says so); null = none. */
export function nextReviewAt(state: BonusState, now: Date): number | null {
  const times = (state.retention ?? []).filter((row) => row.status === "reviewing").map((row) => Date.parse(row.reviewDueAt)).filter((t) => t > now.getTime());
  return times.length ? Math.min(...times) : null;
}

/** The passed skill whose review is due, the most overdue first; null = none. One skill per set, so never more than 3 review questions. */
export function reviewDue(state: BonusState, now: Date): SkillRetention | null {
  const due = (state.retention ?? []).filter((row) => row.status === "reviewing" && Date.parse(row.reviewDueAt) <= now.getTime());
  return due.sort((a, b) => Date.parse(a.reviewDueAt) - Date.parse(b.reviewDueAt))[0] ?? null;
}

/** Her 3 review answers are in: the spacing engine sets the next wait. */
export function settleReview(state: BonusState, input: { runId: string; id: string; setId: string; answers: ReviewRow["answers"] }, now: Date): { state: BonusState; row: ReviewRow | null; waitDays: number | null } {
  const record = (state.retention ?? []).find((row) => row.runId === input.runId && row.status === "reviewing");
  if (!record) return { state, row: null, waitDays: null };
  const right = input.answers.filter((a) => a.correct).length;
  const at = now.toISOString();
  const row: ReviewRow = { id: input.id, setId: input.setId, at, waitDays: record.waitDays, right, total: input.answers.length, answers: input.answers }, waitDays = waitNow(record.from, record.round, [...record.reviews, row]);
  const next: SkillRetention = { ...record, waitDays, reviewDueAt: after(at, waitDays), reviews: [...record.reviews, row] };
  return { state: { ...state, retention: state.retention!.map((r) => (r === record ? next : r)) }, row, waitDays };
}

/**
 * A graded day-30, day-60 or day-180 check on a passed skill. Passed them all = mastered. Missed = a new round from now. null = this
 * check decides nothing here (the comparison skill's, or any other check).
 */
export function settleRetentionCheck(state: BonusState, record: CheckRecord, now: Date): { state: BonusState; row: SkillRetention; result: "held" | "mastered" | "missed" } | null {
  const row = (state.retention ?? []).find((r) => r.status === "reviewing" && r.skill === record.skill
    && RETENTION_CHECKPOINTS.some((base) => runCheckpoint(base, r.runId, r.round) === record.checkpoint));
  if (!row) return null;
  const at = now.toISOString();
  const held = masteryPassed({ right: record.right, farRight: record.farRight ?? 0 });
  const last = record.checkpoint === runCheckpoint(RETENTION_CHECKPOINTS.at(-1)!, row.runId, row.round);
  const next: SkillRetention = !held
    ? { ...row, round: row.round + 1, from: at, waitDays: waitNow(at, row.round + 1, []), reviewDueAt: after(at, waitNow(at, row.round + 1, [])) }
    : last ? { ...row, status: "mastered", endedAt: at } : row;
  return { state: { ...state, retention: state.retention!.map((r) => (r === row ? next : r)) }, row: next, result: !held ? "missed" : last ? "mastered" : "held" };
}

/**
 * A file from before runs (TUTOR-01): one passed skill held the whole door. It becomes that skill's retention record, and
 * the door goes on to the next skill. Nothing is dropped; a file without `passed` is returned as it is.
 */
export function upgradeBonusState(input: BonusState): BonusState {
  const state = retireStalePartial(input);
  const { passed, ...rest } = state as BonusState & { passed?: { skill: BlindCheckSkill; control: BlindCheckSkill; passedAt: string } | null };
  if (!passed) return passed === null ? rest : state;
  return {
    ...rest, cycle: null, plan: null, skills: null, run: (state.run ?? 1) + 1, bonuses: withLessonsSetAside(state.bonuses, passed.passedAt),
    retention: [...(state.retention ?? []), startRetention({ runId: `r${state.run ?? 1}`, skill: passed.skill, control: passed.control, passedAt: passed.passedAt })],
    ...(state.practice ? { practice: { ...state.practice, sets: [], open: null, carry: [] } } : {}),
  };
}

/**
 * TUTOR-05 review: a half-done check is set aside (logged, never graded) when the door will never ask it again (an old
 * untaught comparison skill) or when its questions changed under it (clock checks before the fair questions saved no
 * question with each answer, and their questions are written differently now).
 */
function retireStalePartial(state: BonusState): BonusState {
  const partial = state.partial;
  if (!partial) return state;
  const taught = state.skills?.taught ?? state.cycle?.taughtSkill;
  const controls = new Set([state.skills?.control, state.cycle?.controlSkill, ...(state.retention ?? []).map((r) => r.control)].filter(Boolean));
  const retained = (state.retention ?? []).some((r) => r.skill === partial.skill);
  const comparison = controls.has(partial.skill) && partial.skill !== taught && !retained && !state.focus;
  const changed = partial.skill === "elapsed-time" && partial.answers.some((a) => !a.prompt);
  if (!comparison && !changed) return state;
  console.warn(` 🎮 [bonus] [check] [set-aside] child=${state.childId} ${partial.checkpoint} ${partial.skill} answers=${partial.answers.length} reason=${comparison ? "comparison-retired" : "questions-changed"}`);
  return { ...state, partial: null };
}
