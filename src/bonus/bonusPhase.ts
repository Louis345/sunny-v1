import { BLIND_CHECKPOINTS, type BlindCheckSkill, type CheckpointId } from "./blindCheck";
import type { BonusCycle } from "./bonusCycle";
import { focusPhase, type BonusFocus, type PastFocus } from "./bonusFocus";
import { testWait, type PracticeState } from "./practiceLoop";
import { currentLoop, masteryCheckpoint, retentionDue } from "./tutorDoor";

/**
 * What the bonus shows her right now (bonus-node ticket). Pure: state + clock in, one phase out.
 * Order (TUTOR-02): a check she left partway, then the mastery test a full meter opened, then a due blind check, then a
 * ready lesson, then building the next one, else waiting. Practice sets are open beside all of these (practiceLoop.ts).
 */
export type CheckRecord = {
  skill: BlindCheckSkill;
  checkpoint: CheckpointId;
  right: number;
  total: number;
  takenAt: string;
  /** prompt and transfer are kept from TUTOR-01 on, so a later check can avoid every item she has met. */
  answers: { itemId: string; response: string; correct: boolean; answeredAt?: string; prompt?: string; transfer?: "near" | "far" }[];
  /** Drill (near) and word-problem (far) parts, reported on their own (TUTOR-01). */
  nearRight?: number;
  nearTotal?: number;
  farRight?: number;
  farTotal?: number;
};

/** A check she has started: each answer is saved the moment she gives it, so leaving loses nothing. */
export type PartialCheck = {
  skill: BlindCheckSkill;
  checkpoint: CheckpointId;
  answers: { itemId: string; response: string; answeredAt: string }[];
};

export type TutorPlan = {
  plannedBonuses: number;
  /** The tutor's review spacing, as days from the plan; the gaps between them run from the lesson she last finished. */
  spacingDays: number[];
  why: string;
  expectedScore: number;
  decidedAt: string;
};

export type BonusRecord = {
  bonusId: string;
  builtAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  costUsd: number;
  score?: { right: number; total: number };
  /** The tutor's own bet for this bonus: its plan, why, and expected score. */
  bet?: { plan: string; why: string; expectedScore: number };
};

/** TUTOR-01: one loop on one skill, closed by its mastery test (passed, or not yet). */
export type TutorLoop = {
  skill: BlindCheckSkill;
  control: BlindCheckSkill;
  loop: number;
  why: string;
  startedAt: string;
  endedAt: string;
  outcome: "passed" | "not-yet";
  test: { checkpoint: CheckpointId; right: number; total: number; nearRight: number; nearTotal: number; farRight: number; farTotal: number };
  /** The tutor's bet before each lesson of this loop, for its bet vs her result. */
  bets: { bonusId: string; expectedScore: number }[];
  /** Per item of the test, in order: drill or word problem, right or not (never the item itself). */
  items: { position: number; transfer: "near" | "far"; correct: boolean }[];
};

/** BONUS-03: what the tutor picked from her chart before her first check; the cycle copies it when it starts. */
export type SkillPick = { taught: BlindCheckSkill; control: BlindCheckSkill; why: string; pickedAt: string };

export type BonusState = {
  childId: string;
  skills?: SkillPick | null;
  cycle: BonusCycle | null;
  plan: TutorPlan | null;
  checks: CheckRecord[];
  bonuses: BonusRecord[];
  partial?: PartialCheck | null;
  blockedSessions?: number;
  /** BONUS-02: an urgent focus pauses the experiment above without touching it; absent or null = the experiment runs. */
  focus?: BonusFocus | null;
  pastFocuses?: PastFocus[];
  /** One row per prize ever granted, across every meter, so no prize is granted or celebrated twice (BONUS-02 review).
   * ceremonyAt null = granted late (its game was installed after the meter filled); the unlock still has to play. */
  prizes?: Record<string, { grantedAt: string; ceremonyAt: string | null }>;
  /** TUTOR-01: every closed loop, oldest first. */
  loops?: TutorLoop[];
  /** TUTOR-01: she passed a mastery test; retention checks follow at day 30 and day 60 after it. */
  passed?: { skill: BlindCheckSkill; control: BlindCheckSkill; loop: number; passedAt: string } | null;
  /** TUTOR-02: her practice sets (their own field, never cycle.finished). Absent in older files = none yet. */
  practice?: PracticeState;
  /** TUTOR-02: the big curtain show she has seen, by prize: it plays once per prize. */
  shows?: Record<string, string>;
};

export type BonusPhase =
  | { phase: "check"; checkpoint: CheckpointId; skill: BlindCheckSkill; kind?: "mastery" | "retention" }
  | { phase: "transfer-check"; checkId: string }
  | { phase: "needs-tutor" }
  | { phase: "ready"; bonusId: string }
  | { phase: "waiting"; nextAt: string }
  | { phase: "complete" };

const DAY_MS = 24 * 60 * 60 * 1000;
export const CHECKPOINT_DAYS: Record<(typeof BLIND_CHECKPOINTS)[number], number> = { day0: 0, day7: 7, day14: 14, day30: 30 };

export function bonusEnabledFor(childId: string, env: Partial<Record<string, string | undefined>> = process.env): boolean {
  const list = (env.SUNNY_BONUS_NODE ?? "").split(",").map((id) => id.trim().toLowerCase()).filter(Boolean);
  return list.includes(childId.trim().toLowerCase());
}

export const taken = (state: BonusState, checkpoint: CheckpointId, skill: BlindCheckSkill) =>
  state.checks.some((row) => row.checkpoint === checkpoint && row.skill === skill);

/** The owner's first pick (2026-12-09). Only an experiment that started before BONUS-03 keeps it; it is never a fallback. */
export const FIRST_EXPERIMENT_SKILLS = { taught: "rounding", control: "three-digit-subtraction" } as const satisfies { taught: BlindCheckSkill; control: BlindCheckSkill };

/** Her two skills: the running cycle's, else the tutor's pick, else (checks taken before BONUS-03) the first pick; null = not picked. */
export function bonusSkills(state: BonusState): { taught: BlindCheckSkill; control: BlindCheckSkill } | null {
  if (state.cycle) return { taught: state.cycle.taughtSkill, control: state.cycle.controlSkill };
  if (state.skills) return { taught: state.skills.taught, control: state.skills.control };
  // TUTOR-01: once a loop has closed, the skills are always the tutor's pick (after 3 loops it picks again).
  if ((state.checks.length || state.partial) && !state.loops?.length) return { ...FIRST_EXPERIMENT_SKILLS };
  return null;
}

/** When teaching began: her first finished lesson or practice set, whichever is first (TUTOR-02). The plan alone starts no clock. */
const teachingStart = (state: BonusState): number | null => {
  const firsts = [state.cycle?.finished[0]?.finishedAt, state.practice?.sets[0]?.finishedAt].filter((at): at is string => Boolean(at)).map((at) => Date.parse(at));
  return firsts.length ? Math.min(...firsts) : null;
};

function dueCheck(state: BonusState, now: Date): { checkpoint: CheckpointId; skill: BlindCheckSkill } | null {
  const skills = bonusSkills(state);
  if (!skills) return null;
  const start = teachingStart(state);
  for (const checkpoint of BLIND_CHECKPOINTS) {
    if (checkpoint !== "day0") {
      if (start === null || now.getTime() < start + CHECKPOINT_DAYS[checkpoint] * DAY_MS) continue;
    }
    for (const skill of [skills.taught, skills.control]) if (!taken(state, checkpoint, skill)) return { checkpoint, skill };
  }
  return null;
}

/** When the next experiment checkpoint (day 7/14/30 from her first finished lesson or set) comes due, if one is still to take. */
function nextCheckAt(state: BonusState): number | null {
  const skills = bonusSkills(state);
  const start = teachingStart(state);
  if (!skills || start === null) return null;
  const left = BLIND_CHECKPOINTS.filter((cp) => cp !== "day0" && [skills.taught, skills.control].some((skill) => !taken(state, cp, skill)));
  return left.length ? start + CHECKPOINT_DAYS[left[0]!] * DAY_MS : null;
}

export function bonusPhase(state: BonusState, now: Date): BonusPhase {
  if (state.focus) return focusPhase(state.focus, now);
  const check = dueCheck(state, now);
  const leftPartway = Boolean(check && state.partial?.checkpoint === check.checkpoint && state.partial.skill === check.skill);
  // TUTOR-02: only a full meter opens the test, on a later local day; it comes before a blind check she has not started.
  const test = testWait(state, now) === "open";
  if (check && (leftPartway || !test)) return { phase: "check", ...check };
  if (test) return { phase: "check", checkpoint: masteryCheckpoint(currentLoop(state)), skill: bonusSkills(state)!.taught, kind: "mastery" };
  // TUTOR-01: after a pass there is no more teaching on that skill; only its retention checks, at day 30 and day 60.
  if (state.passed) {
    const retention = retentionDue(state, now);
    if (retention && "checkpoint" in retention) return { phase: "check", ...retention, kind: "retention" };
    const times = [retention?.nextAt, nextCheckAt(state) ?? undefined].filter((t): t is number => typeof t === "number");
    return times.length ? { phase: "waiting", nextAt: new Date(Math.min(...times)).toISOString() } : { phase: "complete" };
  }
  if (!state.cycle || !state.plan) return { phase: "needs-tutor" };
  const open = state.bonuses.find((row) => !row.finishedAt);
  if (open) return { phase: "ready", bonusId: open.bonusId };
  // Every lesson of the tutor's plan is done: practice sets fill the rest of her meter.
  if (state.cycle.finished.length >= state.cycle.plannedBonuses) return { phase: "complete" };
  // The tutor's gap runs from the lesson she really finished, so a late lesson never bunches up with the next one.
  const { finished, startedAt } = state.cycle;
  const days = state.plan.spacingDays;
  const day = (index: number) => days[index] ?? days[days.length - 1] ?? 0;
  const last = finished[finished.length - 1];
  const dueAt = last
    ? Date.parse(last.finishedAt) + Math.max(0, day(finished.length) - day(finished.length - 1)) * DAY_MS
    : Date.parse(startedAt) + day(0) * DAY_MS;
  if (now.getTime() >= dueAt) return { phase: "needs-tutor" };
  return { phase: "waiting", nextAt: new Date(dueAt).toISOString() };
}
