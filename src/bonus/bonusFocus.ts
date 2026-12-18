import { generateTransferCheck, gradeBlindAnswer, type TransferItem, type TransferRule, type TransferSkill } from "./blindCheck";
import { finishBonus, meterView, type BonusFinish } from "./bonusCycle";
import type { BonusPhase, BonusRecord, BonusState } from "./bonusPhase";

/**
 * One answer on a code-made transfer check after an urgent lesson. Shaped to sit beside the Planner's own checks:
 * her first, unassisted try, tagged with who made the stop she just had (maker) and the homework it served.
 * provenance "independent_transfer_check" is a bonus-only label; in learning-cycle terms it is an independent probe,
 * but it is NOT written to the learning cycle (no new canonical evidence type).
 */
export type TransferAnswer = {
  itemId: string; rule: TransferRule; prompt: string; response: string; correct: boolean; answeredAt: string;
  assistance: "unassisted"; attempt: "first"; maker: "bonus-tutor"; homeworkId: string; provenance: "independent_transfer_check";
};
export type TransferCheckRecord = {
  checkId: string; skill: TransferSkill; afterBonusId: string; homeworkId: string; maker: "bonus-tutor"; createdAt: string;
  /** With answers: server-side only, never sent to the page. */
  items: TransferItem[];
  answers: TransferAnswer[];
  gradedAt: string | null; right?: number; total?: number;
};

/**
 * Urgent focus (BONUS-02): the owner points the bonus tutor at her current homework's main misconception for a while.
 * The rounding experiment is paused, never touched: its cycle, plan, checks and lessons stay as they are. Urgent
 * lessons and their prize bars live here; clearing the focus moves this record to history and the experiment resumes.
 */
export type FocusMeter = { plannedBonuses: number; prizeId: string; startedAt: string; spacingDays: number[]; finished: BonusFinish[] };

export type BonusFocus = {
  mode: "urgent";
  homeworkId: string;
  why: string;
  setBy: string;
  setAt: string;
  /** Set by the tutor's first urgent lesson (how many lessons, which days); null until then. */
  meter: FocusMeter | null;
  lessons: BonusRecord[];
  /** The code-made check given after each urgent lesson; null = none (the owner names it when setting the focus). */
  transferSkill?: TransferSkill | null;
  transferChecks?: TransferCheckRecord[];
};

export type PastFocus = BonusFocus & { clearedAt: string; clearedBy: string };

const DAY_MS = 24 * 60 * 60 * 1000;

export function setUrgentFocus(state: BonusState, input: { homeworkId: string; why: string; setBy: string; transferSkill?: TransferSkill | null }, now: Date): BonusState {
  const homeworkId = input.homeworkId.trim();
  const why = input.why.trim();
  if (!homeworkId) throw new Error("bonus_focus_homework_missing");
  if (!why) throw new Error("bonus_focus_reason_missing");
  if (state.focus) throw new Error(`bonus_focus_already_set homework=${state.focus.homeworkId}; clear it first`);
  return { ...state, focus: { mode: "urgent", homeworkId, why, setBy: input.setBy.trim() || "unknown", setAt: now.toISOString(), meter: null, lessons: [], transferSkill: input.transferSkill ?? null, transferChecks: [] } };
}

/** Every number above in her record for this homework (prompts, her answers, the worksheet) and in earlier checks. */
export function numbersSeen(input: {
  cycle: { assignment?: { rawText?: string }; observations?: Array<{ prompt?: string; childResponse?: string }> } | null;
  earlierChecks: Array<{ items: Array<{ prompt: string }> }>;
  /** The urgent lessons' HTML: their text and scripts (where lesson items live), not styles or attribute values. */
  lessons?: string[];
  /** Her practice answers inside those lessons. */
  practice?: Array<{ prompt?: string; response?: string }>;
}): Set<number> {
  // Scripts are kept whole (a "<" inside code must not eat numbers); the rest loses styles and tags with their attributes.
  const lessonText = (html: string) => {
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1] ?? "");
    const body = html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<[^>]*>/g, " ");
    return [body, ...scripts].join(" ");
  };
  const texts = [
    input.cycle?.assignment?.rawText ?? "",
    ...(input.cycle?.observations ?? []).flatMap((row) => [row.prompt ?? "", row.childResponse ?? ""]),
    ...input.earlierChecks.flatMap((check) => check.items.map((item) => item.prompt)),
    ...(input.lessons ?? []).map(lessonText),
    ...(input.practice ?? []).flatMap((row) => [row.prompt ?? "", row.response ?? ""]),
  ];
  const seen = new Set<number>();
  // "1,000,000" is one number but "[63,84]" in a script is two: keep both readings (seeing too much is the safe side).
  for (const text of texts) for (const match of text.match(/\d[\d,]*/g) ?? []) {
    seen.add(Number(match.replace(/,/g, "")));
    for (const part of match.split(",")) if (part) seen.add(Number(part));
  }
  return seen;
}

/** All transfer checks this child has had, in every focus, so no item ever comes back. */
export function allTransferChecks(state: BonusState): TransferCheckRecord[] {
  return [...(state.pastFocuses ?? []).flatMap((row) => row.transferChecks ?? []), ...(state.focus?.transferChecks ?? [])];
}

/** After an urgent lesson finishes: the code-made check on numbers she has never seen (when the owner named one). */
export function startTransferCheck(state: BonusState, afterBonusId: string, seenNumbers: ReadonlySet<number>, now: Date): BonusState {
  const focus = state.focus;
  if (!focus?.transferSkill) return state;
  const earlier = focus.transferChecks ?? [];
  if (earlier.some((row) => row.afterBonusId === afterBonusId)) return state;
  const checkId = `t${(state.pastFocuses?.length ?? 0) + 1}-${earlier.length + 1}`;
  const items = generateTransferCheck({ seed: `${state.childId}|${focus.homeworkId}|${checkId}`, checkId, skill: focus.transferSkill, seenNumbers });
  const record: TransferCheckRecord = { checkId, skill: focus.transferSkill, afterBonusId, homeworkId: focus.homeworkId, maker: "bonus-tutor", createdAt: now.toISOString(), items, answers: [], gradedAt: null };
  return { ...state, focus: { ...focus, transferChecks: [...earlier, record] } };
}

/** Saves one answer as she gives it (first try only); grades the check when every item has one. */
export function answerTransferItem(state: BonusState, input: { checkId: string; itemId: string; response: string }, now: Date):
  | { ok: true; state: BonusState; record: TransferCheckRecord; finished: boolean }
  | { ok: false; error: "transfer_check_not_due" | "transfer_check_bad_item" | "transfer_check_already_answered" } {
  const focus = state.focus;
  const record = focus?.transferChecks?.find((row) => row.checkId === input.checkId && !row.gradedAt);
  if (!focus || !record) return { ok: false, error: "transfer_check_not_due" };
  const item = record.items.find((row) => row.id === input.itemId);
  if (!item) return { ok: false, error: "transfer_check_bad_item" };
  if (record.answers.some((row) => row.itemId === item.id)) return { ok: false, error: "transfer_check_already_answered" };
  const answer: TransferAnswer = {
    itemId: item.id, rule: item.rule, prompt: item.prompt, response: input.response, correct: gradeBlindAnswer(item, input.response), answeredAt: now.toISOString(),
    assistance: "unassisted", attempt: "first", maker: "bonus-tutor", homeworkId: record.homeworkId, provenance: "independent_transfer_check",
  };
  const answers = [...record.answers, answer];
  const finished = answers.length >= record.items.length;
  const next: TransferCheckRecord = finished
    ? { ...record, answers, gradedAt: now.toISOString(), right: answers.filter((row) => row.correct).length, total: record.items.length }
    : { ...record, answers };
  const transferChecks = (focus.transferChecks ?? []).map((row) => (row.checkId === record.checkId ? next : row));
  return { ok: true, state: { ...state, focus: { ...focus, transferChecks } }, record: next, finished };
}

export function clearFocus(state: BonusState, clearedBy: string, now: Date): BonusState {
  if (!state.focus) return state;
  const past: PastFocus = { ...state.focus, clearedAt: now.toISOString(), clearedBy: clearedBy.trim() || "unknown" };
  return { ...state, focus: null, pastFocuses: [...(state.pastFocuses ?? []), past] };
}

/** Lesson ids for urgent lessons: u<focus number>-<lesson number>, never the same as an experiment lesson (b<n>). */
export function nextFocusLessonId(state: BonusState): string {
  return `u${(state.pastFocuses?.length ?? 0) + 1}-${(state.focus?.lessons.length ?? 0) + 1}`;
}

/** While urgent there are no blind checks: an open lesson first, then the tutor's next day, else complete. */
export function focusPhase(focus: BonusFocus, now: Date): BonusPhase {
  const pending = focus.transferChecks?.find((row) => !row.gradedAt);
  if (pending) return { phase: "transfer-check", checkId: pending.checkId };
  const meter = focus.meter;
  if (!meter) return { phase: "needs-tutor" };
  if (meterView(meter).unlocked) return { phase: "complete" };
  const open = focus.lessons.find((row) => !row.finishedAt);
  if (open) return { phase: "ready", bonusId: open.bonusId };
  const next = meter.finished.length;
  const offset = meter.spacingDays[next] ?? meter.spacingDays[meter.spacingDays.length - 1] ?? 0;
  const dueAt = Date.parse(meter.startedAt) + offset * DAY_MS;
  if (now.getTime() >= dueAt) return { phase: "needs-tutor" };
  return { phase: "waiting", nextAt: new Date(dueAt).toISOString() };
}

/**
 * CHESS-01 (owner, 2026-12-12): in urgent focus the prize is the reward for finishing a tutor session, so one finished
 * urgent lesson earns it; the remaining lessons still fill their bars. The experiment's meter keeps its last-bar rule.
 */
export const FOCUS_PRIZE_AFTER_LESSONS = 1;
export function focusPrizeEarned(meter: FocusMeter | null | undefined): meter is FocusMeter {
  return Boolean(meter && meter.finished.length >= FOCUS_PRIZE_AFTER_LESSONS);
}

/** One finished urgent lesson fills one bar of the focus meter, whatever the score (same rule as the experiment). */
export function finishFocusLesson(focus: BonusFocus, finish: BonusFinish): BonusFocus {
  if (!focus.meter) return focus;
  const meter = finishBonus(focus.meter, finish);
  return {
    ...focus,
    meter: { ...meter, finished: [...meter.finished] },
    lessons: focus.lessons.map((row) => (row.bonusId === finish.bonusId ? { ...row, startedAt: row.startedAt ?? finish.finishedAt, finishedAt: finish.finishedAt, score: finish.score } : row)),
  };
}

// ---- What the tutor is given for an urgent focus: her current homework record, read through the chart. ----

type Obs = { observationId?: string; sourceId?: string; itemId?: string; prompt?: string; childResponse?: string; result?: { correct?: boolean; observedErrorType?: string; teacherNote?: string }; provenance?: string; assistance?: { status?: string }; observedAt?: string };
type Decision = { reason?: string; nextAction?: string; testNext?: string[]; createdAt?: string; experiment?: { trying?: string; why?: string; conclusionOnLast?: string }; selfReview?: { whatITried?: string; whatHappened?: string; whatIChangeNow?: string } };
type CycleLike = { homeworkId?: string; domain?: string; assignment?: { title?: string; targets?: string[]; rawText?: string }; observations?: Obs[]; decisionHistory?: Decision[]; nodes?: Array<{ nodeId?: string; title?: string; focus?: string; state?: string }> };
type HomeworkLike = { homeworkId?: string; weekOf?: string; testDate?: string | null };

const MAX_ROWS = 40;
const MAX_TEXT = 3000;
const STUDENT_KEYS = ["identity", "demographics", "childVoice", "teachingNotes", "attention", "latestAttentionVitals"] as const;
const clip = (text: string | undefined) => (text && text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);

function testDateFor(chart: Record<string, unknown>, homeworkId: string): string | null {
  const homework = chart.homework as { pending?: HomeworkLike | null; activeByDomain?: Record<string, HomeworkLike> } | undefined;
  const all = [homework?.pending, ...Object.values(homework?.activeByDomain ?? {})].filter(Boolean) as HomeworkLike[];
  const match = all.find((row) => (row.homeworkId ?? row.weekOf) === homeworkId);
  return match?.testDate ?? null;
}

export function urgentBrief(input: { homeworkId: string; why: string; chart: Record<string, unknown>; cycle: CycleLike | null }) {
  const { cycle } = input;
  const observations = cycle?.observations ?? [];
  const items = new Map<string, { itemId: string; prompt?: string }>();
  for (const row of observations) if (row.itemId && !items.has(row.itemId)) items.set(row.itemId, { itemId: row.itemId, prompt: row.prompt });
  const resultsByStop: Record<string, { right: number; total: number }> = {};
  for (const row of observations) {
    if (!row.sourceId || typeof row.result?.correct !== "boolean") continue;
    const tally = (resultsByStop[row.sourceId] ??= { right: 0, total: 0 });
    tally.total++;
    if (row.result.correct) tally.right++;
  }
  const decisions = cycle?.decisionHistory ?? [];
  const latest = decisions[decisions.length - 1] ?? null;
  const student: Record<string, unknown> = {};
  for (const key of STUDENT_KEYS) if (input.chart[key] !== undefined) student[key] = input.chart[key];
  return {
    why: input.why,
    homework: {
      homeworkId: input.homeworkId,
      recordFound: Boolean(cycle),
      title: cycle?.assignment?.title ?? null,
      domain: cycle?.domain ?? null,
      targets: cycle?.assignment?.targets ?? [],
      text: clip(cycle?.assignment?.rawText) ?? null,
      testDate: testDateFor(input.chart, input.homeworkId),
    },
    wrongAnswers: observations.filter((row) => row.result?.correct === false).slice(-MAX_ROWS).map((row) => ({
      itemId: row.itemId, prompt: row.prompt, herAnswer: row.childResponse, errorType: row.result?.observedErrorType, teacherNote: row.result?.teacherNote,
      provenance: row.provenance, assistance: row.assistance?.status, at: row.observedAt,
    })),
    items: [...items.values()].slice(-MAX_ROWS),
    plannerLatest: latest ? { reason: clip(latest.reason), nextAction: latest.nextAction, testNext: latest.testNext, at: latest.createdAt } : null,
    stopFocus: (cycle?.nodes ?? []).filter((node) => node.focus).map((node) => ({ nodeId: node.nodeId, title: node.title, focus: node.focus, state: node.state })),
    tried: decisions.filter((row) => row.experiment?.trying).slice(-10).map((row) => ({
      trying: row.experiment!.trying, why: row.experiment!.why, conclusionOnLast: row.experiment!.conclusionOnLast, whatHappened: row.selfReview?.whatHappened, at: row.createdAt,
    })),
    resultsByStop,
    student,
  };
}

export type UrgentBrief = ReturnType<typeof urgentBrief>;
