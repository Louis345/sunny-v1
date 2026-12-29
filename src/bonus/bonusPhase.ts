import { BLIND_CHECKPOINTS, type BaseCheckpoint, type BlindCheckSkill, type CheckpointId } from "./blindCheck";
import type { BonusCycle } from "./bonusCycle";
import { focusPhase, type BonusFocus, type PastFocus } from "./bonusFocus";
import { testWait, type PracticeState } from "./practiceLoop";
import { nextRetentionAt, nextReviewAt, retentionDue, type SkillRetention } from "./retention";
import { currentLoop, masteryCheckpoint, tutorMenu } from "./tutorDoor";
import { BAR_RIGHT } from "./doorStars";
import { lessonCheckOpen, reworkDue, type Intervention } from "./classroomLesson";
import { harderDue, skillShown, type HarderRound } from "./harderRounds";

/**
 * What the bonus shows her right now (bonus-node ticket). Pure: state + clock in, one phase out.
 * Order (TUTOR-02): a check she left partway, then the mastery test a full meter opened, then her new skill's first
 * check (it opens practice), then a due day-30/60 check on a passed skill, then a due blind check, then a ready lesson,
 * then building the next one (or picking the next skill), else waiting. Practice sets are open beside all of these.
 */
export type CheckRecord = {
  skill: BlindCheckSkill;
  checkpoint: CheckpointId;
  right: number;
  total: number;
  takenAt: string;
  /** TUTOR-02: the run this check belongs to (absent in older files = the first run). */
  runId?: string;
  /** Items that had to reuse a fact because the skill ran out of new ones, and (never expected) ones that repeated a question she missed. */
  reusedFacts?: number;
  repeatedMissed?: number;
  /** prompt and transfer are kept from TUTOR-01 on, so a later check can avoid every item she has met. */
  /** readAloud (TUTOR-05): present only when her chart asks for read-aloud; true when the narrator read this question to her. */
  answers: { itemId: string; response: string; correct: boolean; answeredAt?: string; prompt?: string; transfer?: "near" | "far"; readAloud?: boolean }[];
  /** Drill (near) and word-problem (far) parts, reported on their own (TUTOR-01). */
  nearRight?: number;
  nearTotal?: number;
  farRight?: number;
  farTotal?: number;
  /** Her first check on this skill, taken in an earlier run when nobody taught it: it counts as this run's first check. */
  carriedFrom?: CheckpointId;
};

/** A check she has started: each answer is saved the moment she gives it, so leaving loses nothing. */
export type PartialCheck = {
  skill: BlindCheckSkill;
  checkpoint: CheckpointId;
  /** prompt (TUTOR-05 review): the question as she saw it, saved with each answer so a later change of questions never regrades it. */
  answers: { itemId: string; response: string; answeredAt: string; readAloud?: boolean; prompt?: string }[];
};

export type TutorPlan = {
  plannedBonuses: number;
  /** The tutor's review spacing, as days from the plan; the gaps between them run from the lesson she last finished. */
  spacingDays: number[];
  why: string;
  /** Absent when the first lesson was a ready one: the tutor made no forecast, and none is invented. */
  expectedScore?: number;
  decidedAt: string;
};

export type BonusRecord = {
  bonusId: string;
  builtAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  costUsd: number;
  /** #144: a rescue lesson, asked after two low sets in a row; one more lesson in the plan. */
  rescue?: boolean;
  /** Made again because the lesson before it did not teach the skill. */
  rework?: boolean;
  /** TUTOR-02: she had not finished it when its loop's test was graded, so it is set aside: never offered again, and it lights no bar. */
  setAsideAt?: string;
  /** Contract 84: why the observer put this lesson away. */
  setAsideWhy?: string;
  score?: { right: number; total: number };
  /** Her right answers in it so far: they fill her next bar before it is finished, and stay hers if it is put away. */
  right?: number;
  /** The tutor's own bet for this bonus: its plan, why, and expected score. */
  bet?: { plan: string; why: string; expectedScore: number };
  /** TUTOR-02 part 3: a Classroom lesson (a checked script the engine page plays); absent = the tutor's own page. */
  kind?: "classroom";
  /** Its page broke while she played it: set aside with it, so it lights no bar. */
  brokenAt?: string;
};

/** TUTOR-01: one loop on one skill, closed by its mastery test (passed, or not yet). */
export type TutorLoop = {
  /** TUTOR-02: the run this loop belongs to (absent in older files = the first run). */
  runId?: string;
  skill: BlindCheckSkill;
  /** The untaught comparison of runs before TUTOR-05; absent after. */
  control?: BlindCheckSkill;
  loop: number;
  why: string;
  startedAt: string;
  endedAt: string;
  outcome: "passed" | "not-yet";
  /** The owner opened this test on the day the meter filled, so it is not next-day evidence. */
  sameDay?: boolean;
  test: { checkpoint: CheckpointId; right: number; total: number; nearRight: number; nearTotal: number; farRight: number; farTotal: number };
  /** The tutor's bet before each lesson of this loop, for its bet vs her result. */
  bets: { bonusId: string; expectedScore: number }[];
  /** Per item of the test, in order: drill or word problem, right or not (never the item itself). */
  items: { position: number; transfer: "near" | "far"; correct: boolean }[];
};

/**
 * BONUS-03: what the tutor picked from her chart before her first check; the cycle copies it when it starts. `control` is
 * the untaught comparison of picks before TUTOR-05 (history only: it is never checked again, and the tutor may teach it).
 */
export type SkillPick = { taught: BlindCheckSkill; control?: BlindCheckSkill; why: string; pickedAt: string };

export type BonusState = {
  childId: string;
  skills?: SkillPick | null;
  cycle: BonusCycle | null;
  plan: TutorPlan | null;
  checks: CheckRecord[];
  bonuses: BonusRecord[];
  partial?: PartialCheck | null;
  /** Contract 95: the observer says the lesson she finished last did not teach her, so the next one teaches it another way. */
  teachAgain?: { after: string; at: string; why: string };
  /** #144: when the tutor was last asked for a rescue lesson (two low sets in a row); one ask a day, kept across restarts. */
  rescueAskedAt?: string;
  blockedSessions?: number;
  /** BONUS-02: an urgent focus pauses the experiment above without touching it; absent or null = the experiment runs. */
  focus?: BonusFocus | null;
  pastFocuses?: PastFocus[];
  /** One row per prize ever granted, across every meter, so no prize is granted or celebrated twice (BONUS-02 review).
   * ceremonyAt null = granted late (its game was installed after the meter filled); the unlock still has to play. */
  prizes?: Record<string, { grantedAt: string; ceremonyAt: string | null }>;
  /** Contract 85: the prize each subject's own tutor door plays for. */
  doorPrizes?: Record<string, PrizeId>;
  /** TUTOR-01: every closed loop, oldest first. */
  loops?: TutorLoop[];
  /**
   * TUTOR-02: which run she is on (absent = 1). A run is one skill from its pick to its pass, or to its third not-yet.
   * Each run names its own checks (runCheckpoint), so a later run never inherits or overwrites an earlier run's scores.
   */
  run?: number;
  /** TUTOR-02: every skill she passed, each with its own reviews and day-30/60 checks (retention.ts), beside the run being taught. */
  retention?: SkillRetention[];
  /** TUTOR-02: no lesson could be built for this loop (the attempts are used up), so practice may light its last bar. */
  noLesson?: { runId: string; loop: number; at: string } | null;
  /** TUTOR-02: her practice sets (their own field, never cycle.finished). Absent in older files = none yet. */
  practice?: PracticeState;
  /** Contract 94: every harder round her tutor wrote, oldest first; the one without a set waits for her. */
  harder?: HarderRound[];
  /** TUTOR-02: the big curtain show she has seen, by prize: it plays once per prize. */
  shows?: Record<string, string>;
  /** The owner opened one challenge on the day her meter filled (openChallengeEarly.ts). It fits only that meter: fullAt names it. */
  earlyTest?: { fullAt: string; at: string; by: "owner" };
  /** TUTOR-02 part 3: one record per Classroom lesson (an intervention), oldest first (classroomLesson.ts). */
  interventions?: Intervention[];
  /** TUTOR-02 part 3: no Classroom lesson (any more) in this loop, so the tutor's usual page takes its place. */
  noClassroom?: { runId: string; loop: number; reason: "script-unusable" | "broke-in-play"; at: string } | null;
};

export type BonusPhase =
  | { phase: "check"; checkpoint: CheckpointId; skill: BlindCheckSkill; kind?: "mastery" | "retention" }
  | { phase: "transfer-check"; checkId: string }
  /** The six questions right after a Classroom lesson (classroomProof.ts): did the lesson teach it? */
  | { phase: "lesson-check"; bonusId: string }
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

export const runId = (state: Pick<BonusState, "run">): string => `r${state.run ?? 1}`;

/**
 * A check's identity in a run: the first run keeps the plain names (files from before runs existed); a later run, and a
 * repeat round of day-30/60 checks after a miss, carry a tag, so every check ever taken keeps its own record.
 */
export function runCheckpoint(base: BaseCheckpoint, run: string, round = 1): CheckpointId {
  return run === "r1" && round === 1 ? base : `${base}@${run}${round > 1 ? `.${round}` : ""}`;
}

export const taken = (state: BonusState, checkpoint: CheckpointId, skill: BlindCheckSkill) =>
  state.checks.some((row) => row.checkpoint === checkpoint && row.skill === skill);

/** The owner's first pick (2026-12-09). Only an experiment that started before BONUS-03 keeps it; it is never a fallback. */
export const FIRST_EXPERIMENT_SKILLS = { taught: "rounding", control: "three-digit-subtraction" } as const satisfies { taught: BlindCheckSkill; control: BlindCheckSkill };

export type RunSkills = { taught: BlindCheckSkill; control?: BlindCheckSkill };
const withControl = (taught: BlindCheckSkill, control: BlindCheckSkill | undefined): RunSkills => (control ? { taught, control } : { taught });

/** Her skill (and an old run's comparison): the running cycle's, else the tutor's pick, else (checks taken before BONUS-03) the first pick; null = not picked. */
export function bonusSkills(state: BonusState): RunSkills | null {
  if (state.cycle) return withControl(state.cycle.taughtSkill, state.cycle.controlSkill);
  if (state.skills) return withControl(state.skills.taught, state.skills.control);
  // TUTOR-01: once a loop has closed or a run has ended, the skills are always the tutor's pick.
  if ((state.checks.length || state.partial) && !state.loops?.length && !state.retention?.length && !state.run) return { ...FIRST_EXPERIMENT_SKILLS };
  return null;
}

/** Her lesson that is ready or that she left. One left over from before a test is set aside, so the lesson after a not-yet is one made from that test. */
export const openLesson = (state: BonusState): BonusRecord | undefined => state.bonuses.find((row) => !row.finishedAt && !row.setAsideAt);

export const withLessonsSetAside = (bonuses: BonusRecord[], at: string): BonusRecord[] =>
  bonuses.map((row) => (row.finishedAt || row.setAsideAt ? row : { ...row, setAsideAt: at }));

/** The tutor door's prizes in the order they are won, one for each skill she passes; a new one here opens the door again (TUTOR-04). */
export const PRIZES = ["game:chess", "game:sea-battle", "game:air-hockey", "game:space-invaders-3d"] as const;
export type PrizeId = (typeof PRIZES)[number];

/** The prize she plays for now: the first she does not own, or the last one once she owns them all. */
export const nextPrize = (state: Pick<BonusState, "prizes" | "doorPrizes">): PrizeId => PRIZES.find((id) => !state.prizes?.[id] && !heldPrize(state, id)) ?? [...PRIZES].reverse().find((id) => state.prizes?.[id] && !heldPrize(state, id)) ?? PRIZES[PRIZES.length - 1]!;
/** Another subject's door plays for this prize (contract 85): two doors never promise the same one. */
const heldPrize = (state: Pick<BonusState, "doorPrizes">, id: PrizeId): boolean => Object.values(state.doorPrizes ?? {}).includes(id);
/** The prize a subject's own door plays for: the one it holds, else the first that is neither won nor played for here. Null = none left. */
export const doorPrize = (state: Pick<BonusState, "prizes" | "doorPrizes">, subject: string): PrizeId | null =>
  state.doorPrizes?.[subject] ?? PRIZES.find((id) => !state.prizes?.[id] && !heldPrize(state, id) && id !== nextPrize(state)) ?? null;

/** She has won every prize and there is no next one: no practice, no new skill, until there is (owner, 2026-12-20). An urgent focus still opens. */
export const prizeLocked = (state: BonusState): boolean => !state.focus && PRIZES.every((id) => state.prizes?.[id] || heldPrize(state, id));

/** When teaching began: her first finished lesson or practice set, whichever is first (TUTOR-02). The plan alone starts no clock. */
const teachingStart = (state: BonusState): number | null => {
  const firsts = [state.cycle?.finished[0]?.finishedAt, state.practice?.sets[0]?.finishedAt].filter((at): at is string => Boolean(at)).map((at) => Date.parse(at));
  return firsts.length ? Math.min(...firsts) : null;
};

/**
 * The blind checks of the run being taught, in order, on the taught skill under this run's names. TUTOR-05: the untaught
 * comparison skill is retired, so it gets no more cold checks (a child was given a check on a skill the tutor could never
 * teach); its checks already taken stay in her record.
 */
function blindChecks(state: BonusState): Array<{ base: (typeof BLIND_CHECKPOINTS)[number]; checkpoint: CheckpointId; skill: BlindCheckSkill }> {
  const skills = bonusSkills(state);
  if (!skills) return [];
  return BLIND_CHECKPOINTS.map((base) => ({ base, checkpoint: runCheckpoint(base, runId(state)), skill: skills.taught }))
    .filter((row) => !taken(state, row.checkpoint, row.skill));
}

function dueCheck(state: BonusState, now: Date): { checkpoint: CheckpointId; skill: BlindCheckSkill } | null {
  const start = teachingStart(state);
  const due = blindChecks(state).find((row) => row.base === "day0" || (start !== null && now.getTime() >= start + CHECKPOINT_DAYS[row.base] * DAY_MS));
  return due ? { checkpoint: due.checkpoint, skill: due.skill } : null;
}

/** When the next experiment checkpoint (day 7/14/30 from her first finished lesson or set) comes due, if one is still to take. */
function nextCheckAt(state: BonusState): number | null {
  const start = teachingStart(state);
  const left = blindChecks(state).find((row) => row.base !== "day0");
  return left && start !== null ? start + CHECKPOINT_DAYS[left.base] * DAY_MS : null;
}

/** Contract 95. Over by itself: once the new lesson is there it is open, and once that is finished `after` is no longer her last one. */
export const teachAgainDue = (state: BonusState): boolean => Boolean(!state.focus && state.teachAgain && !openLesson(state) && state.cycle?.finished.at(-1)?.bonusId === state.teachAgain.after);

export function bonusPhase(state: BonusState, now: Date): BonusPhase {
  if (state.focus) return focusPhase(state.focus, now);
  const skills = bonusSkills(state);
  // TUTOR-02: only a full meter opens the test, on a later local day.
  const test = skills && testWait(state, now) === "open"
    ? { phase: "check" as const, checkpoint: masteryCheckpoint(currentLoop(state), runId(state)), skill: skills.taught, kind: "mastery" as const } : null;
  const blindDue = dueCheck(state, now);
  const blind = blindDue ? { phase: "check" as const, ...blindDue } : null;
  const retentionCheck = retentionDue(state, now);
  const retention = retentionCheck ? { phase: "check" as const, ...retentionCheck, kind: "retention" as const } : null;
  // Her new skill's first check opens practice, so it comes before a day-30/60 check on a skill she passed.
  const firstCheck = blind && skills && blind.skill === skills.taught && blind.checkpoint === runCheckpoint("day0", runId(state));
  const due = (firstCheck ? [test, blind, retention] : [test, retention, blind]).filter((row): row is NonNullable<typeof row> => row !== null);
  const leftPartway = due.find((row) => row.checkpoint === state.partial?.checkpoint && row.skill === state.partial.skill);
  // TUTOR-04: she has won and there is no new prize. Only the day-30/60 checks open the door, and no tutor call is made.
  // TUTOR-05: a due review opens it too (practiceOpen), so the door says when the next one of either is.
  if (prizeLocked(state)) {
    const times = [nextRetentionAt(state, now), nextReviewAt(state, now)].filter((t): t is number => typeof t === "number");
    return retention ?? (times.length ? { phase: "waiting", nextAt: new Date(Math.min(...times)).toISOString() } : { phase: "complete" });
  }
  // Right after a Classroom lesson, before anything else can help her: the six questions that judge it.
  const judged = lessonCheckOpen(state);
  if (judged) return { phase: "lesson-check", bonusId: judged.bonusId };
  if (leftPartway) return leftPartway;
  // TUTOR-04: five stars, so she is done for today; the challenge opens at her next local midnight.
  if (skills && testWait(state, now) === "tomorrow") return { phase: "waiting", nextAt: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString() };
  if (due[0]) return due[0];
  const rest = (): BonusPhase => {
    const times = [nextRetentionAt(state, now), nextCheckAt(state)].filter((t): t is number => typeof t === "number");
    return times.length ? { phase: "waiting", nextAt: new Date(Math.min(...times)).toISOString() } : { phase: "complete" };
  };
  // No skill is being taught (her first visit, after a pass, after 3 not-yets): the tutor picks one, unless none is left.
  if (!skills) return tutorMenu(state).length ? { phase: "needs-tutor" } : rest();
  // Contract 94: she has shown the skill, so her tutor writes harder rounds and no more lessons of the old plan; a lesson
  // that is ready, made again or asked for by a hard round still comes first.
  if (skillShown(state) && !openLesson(state) && !reworkDue(state) && !teachAgainDue(state) && !rescueDue(state, now)) return harderDue(state, now) ? { phase: "needs-tutor" } : { phase: "complete" };
  if (!state.cycle || !state.plan) return { phase: "needs-tutor" };
  const open = openLesson(state);
  if (open) return { phase: "ready", bonusId: open.bonusId };
  // The lesson did not teach it, so the lesson is made again (at most 3 on a skill in a run).
  if (reworkDue(state) || teachAgainDue(state)) return { phase: "needs-tutor" };
  // Two low sets in a row since her last lesson: the tutor comes back with a lesson on what she missed (once a day).
  if (rescueDue(state, now)) return { phase: "needs-tutor" };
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

/**
 * A bar means she is ready, not that she finished (human catch 2026-12-21: several sets with most answers wrong lit bars and
 * opened her test). A practice set lights a bar at once at BAR_RIGHT of every BAR_OF questions right; a lower one only adds
 * its right answers toward the next bar (practiceLoop.ts), and two low ones in a row still bring the tutor back.
 */
export { BAR_RIGHT };
const BAR_OF = 10;
export function setLightsBar(row: { right: number; total: number; overall?: { right: number; total: number }; harder?: string }): boolean {
  // All of her answers in the set count, review questions included (#144 review): 7 of 10 means 7 of 10.
  const score = row.overall ?? row;
  // A harder round has fewer questions; a star costs seven right answers there too.
  if (row.harder) return score.right >= BAR_RIGHT;
  return score.total > 0 && score.right * BAR_OF >= BAR_RIGHT * score.total;
}

/** One harder round with under half right, or two low sets in a row, on the taught skill since her last finished lesson, and no lesson built today (Law 2 bound). */
export function rescueDue(state: BonusState, now: Date): boolean {
  const skills = bonusSkills(state);
  if (!skills || !state.cycle) return false;
  const finished = state.cycle.finished;
  const since = Date.parse(finished.length ? finished[finished.length - 1]!.finishedAt : state.cycle.startedAt);
  const sets = (state.practice?.sets ?? []).filter((row) => row.skill === skills.taught && !row.reviewOnly && Date.parse(row.finishedAt) > since);
  const lastTwo = sets.slice(-2), last = lastTwo[lastTwo.length - 1];
  if (last?.harder ? last.right * 2 >= last.total : lastTwo.length < 2 || lastTwo.some(setLightsBar)) return false;
  // Once a day, counting a rescue that was asked and failed (saved, so a restart does not ask again).
  const today = (at: string) => new Date(at).toDateString() === now.toDateString();
  return !(state.rescueAskedAt && today(state.rescueAskedAt)) && !state.bonuses.some((row) => today(row.builtAt));
}
