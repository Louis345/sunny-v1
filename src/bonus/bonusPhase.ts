import { BLIND_CHECKPOINTS, type BlindCheckSkill, type BlindCheckpoint } from "./blindCheck";
import { meterView, type BonusCycle } from "./bonusCycle";
import { focusPhase, type BonusFocus, type PastFocus } from "./bonusFocus";

/**
 * What the bonus shows her right now (bonus-node ticket). Pure: state + clock in, one phase out.
 * Order: a due blind check comes first, then a ready bonus, then building the next one, else waiting.
 */
export type CheckRecord = {
  skill: BlindCheckSkill;
  checkpoint: BlindCheckpoint;
  right: number;
  total: number;
  takenAt: string;
  answers: { itemId: string; response: string; correct: boolean; answeredAt?: string }[];
};

/** A check she has started: each answer is saved the moment she gives it, so leaving loses nothing. */
export type PartialCheck = {
  skill: BlindCheckSkill;
  checkpoint: BlindCheckpoint;
  answers: { itemId: string; response: string; answeredAt: string }[];
};

export type TutorPlan = {
  plannedBonuses: number;
  /** Days after the cycle start for each bonus, chosen by the tutor (its review spacing). */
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
};

export type BonusPhase =
  | { phase: "check"; checkpoint: BlindCheckpoint; skill: BlindCheckSkill }
  | { phase: "transfer-check"; checkId: string }
  | { phase: "needs-tutor" }
  | { phase: "ready"; bonusId: string }
  | { phase: "waiting"; nextAt: string }
  | { phase: "complete" };

const DAY_MS = 24 * 60 * 60 * 1000;
export const CHECKPOINT_DAYS: Record<BlindCheckpoint, number> = { day0: 0, day7: 7, day14: 14, day30: 30 };

export function bonusEnabledFor(childId: string, env: Partial<Record<string, string | undefined>> = process.env): boolean {
  const list = (env.SUNNY_BONUS_NODE ?? "").split(",").map((id) => id.trim().toLowerCase()).filter(Boolean);
  return list.includes(childId.trim().toLowerCase());
}

const taken = (state: BonusState, checkpoint: BlindCheckpoint, skill: BlindCheckSkill) =>
  state.checks.some((row) => row.checkpoint === checkpoint && row.skill === skill);

/** The owner's first pick (2026-12-09). Only an experiment that started before BONUS-03 keeps it; it is never a fallback. */
export const FIRST_EXPERIMENT_SKILLS = { taught: "rounding", control: "three-digit-subtraction" } as const satisfies { taught: BlindCheckSkill; control: BlindCheckSkill };

/** Her two skills: the running cycle's, else the tutor's pick, else (checks taken before BONUS-03) the first pick; null = not picked. */
export function bonusSkills(state: BonusState): { taught: BlindCheckSkill; control: BlindCheckSkill } | null {
  if (state.cycle) return { taught: state.cycle.taughtSkill, control: state.cycle.controlSkill };
  if (state.skills) return { taught: state.skills.taught, control: state.skills.control };
  if (state.checks.length || state.partial) return { ...FIRST_EXPERIMENT_SKILLS };
  return null;
}

function dueCheck(state: BonusState, now: Date): { checkpoint: BlindCheckpoint; skill: BlindCheckSkill } | null {
  const skills = bonusSkills(state);
  if (!skills) return null;
  const start = state.cycle ? Date.parse(state.cycle.startedAt) : null;
  for (const checkpoint of BLIND_CHECKPOINTS) {
    if (checkpoint !== "day0") {
      if (start === null || now.getTime() < start + CHECKPOINT_DAYS[checkpoint] * DAY_MS) continue;
    }
    for (const skill of [skills.taught, skills.control]) if (!taken(state, checkpoint, skill)) return { checkpoint, skill };
  }
  return null;
}

export function bonusPhase(state: BonusState, now: Date): BonusPhase {
  if (state.focus) return focusPhase(state.focus, now);
  const check = dueCheck(state, now);
  if (check) return { phase: "check", ...check };
  if (!state.cycle || !state.plan) return { phase: "needs-tutor" };
  if (meterView(state.cycle).unlocked) return { phase: "complete" };
  const open = state.bonuses.find((row) => !row.finishedAt);
  if (open) return { phase: "ready", bonusId: open.bonusId };
  const next = state.cycle.finished.length;
  const offset = state.plan.spacingDays[next] ?? state.plan.spacingDays[state.plan.spacingDays.length - 1] ?? 0;
  const dueAt = Date.parse(state.cycle.startedAt) + offset * DAY_MS;
  if (now.getTime() >= dueAt) return { phase: "needs-tutor" };
  return { phase: "waiting", nextAt: new Date(dueAt).toISOString() };
}
