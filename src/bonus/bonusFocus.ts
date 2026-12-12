import { finishBonus, meterView, type BonusFinish } from "./bonusCycle";
import type { BonusPhase, BonusRecord, BonusState } from "./bonusPhase";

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
};

export type PastFocus = BonusFocus & { clearedAt: string; clearedBy: string };

const DAY_MS = 24 * 60 * 60 * 1000;

export function setUrgentFocus(state: BonusState, input: { homeworkId: string; why: string; setBy: string }, now: Date): BonusState {
  const homeworkId = input.homeworkId.trim();
  const why = input.why.trim();
  if (!homeworkId) throw new Error("bonus_focus_homework_missing");
  if (!why) throw new Error("bonus_focus_reason_missing");
  if (state.focus) throw new Error(`bonus_focus_already_set homework=${state.focus.homeworkId}; clear it first`);
  return { ...state, focus: { mode: "urgent", homeworkId, why, setBy: input.setBy.trim() || "unknown", setAt: now.toISOString(), meter: null, lessons: [] } };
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
