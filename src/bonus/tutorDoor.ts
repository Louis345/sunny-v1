import {
  BLIND_CHECK_SKILLS, generateBlindCheck, generateFreshCheck, isBlindCheckpoint, RETENTION_CHECKPOINTS,
  type BlindCheckItem, type BlindCheckSkill, type CheckpointId, type MasteryCheckpoint, type RetentionCheckpoint,
} from "./blindCheck";
import { bonusSkills, taken, type BonusPhase, type BonusState, type CheckRecord, type TutorLoop } from "./bonusPhase";
import type { TutorDoor } from "../shared/subjectDoor";

/**
 * The tutor door (TUTOR-01, docs/tickets/session-2026-12-19/TUTOR-01-the-tutor-door.md). Pure: state in, facts out.
 * Code owns the truth here: when the mastery test is due, its items, the pass rule, the 3-loop bound and the record.
 * The tutor owns the teaching: the skill, the lessons, the spacing, and when she is ready.
 */

/** The pass rule (owner, 2026-12-19): at least 8 of 10, including at least 3 of the 4 word problems. */
export const MASTERY_RULE = { right: 8, total: 10, wordRight: 3, wordTotal: 4 } as const;
/** At most 3 loops on one skill; then the tutor picks a different skill and the parent gets one alert (Law 2: bounded). */
export const MAX_LOOPS_PER_SKILL = 3;
export const RETENTION_DAYS: Record<RetentionCheckpoint, number> = { retain30: 30, retain60: 60 };
const DAY_MS = 24 * 60 * 60 * 1000;

export function masteryPassed(score: { right: number; farRight: number }): boolean {
  return score.right >= MASTERY_RULE.right && score.farRight >= MASTERY_RULE.wordRight;
}

export const masteryCheckpoint = (loop: number): MasteryCheckpoint => `mastery-${loop}`;
export const isMasteryCheckpoint = (checkpoint: string): checkpoint is MasteryCheckpoint => /^mastery-\d+$/.test(checkpoint);

const notYets = (state: BonusState, skill: BlindCheckSkill) => (state.loops ?? []).filter((row) => row.skill === skill && row.outcome === "not-yet").length;

/** Her loop on the skill being taught now: 1 + the tests on it that were not yet a pass. */
export function currentLoop(state: BonusState): number {
  const skill = state.cycle?.taughtSkill ?? bonusSkills(state)?.taught;
  return skill ? notYets(state, skill) + 1 : 1;
}

/** Skills that used all their loops; the tutor's pick menu leaves them out. */
export function exhaustedSkills(state: BonusState): BlindCheckSkill[] {
  return BLIND_CHECK_SKILLS.filter((skill) => notYets(state, skill) >= MAX_LOOPS_PER_SKILL);
}

export function tutorMenu(state: BonusState): BlindCheckSkill[] {
  const out = new Set(exhaustedSkills(state));
  return BLIND_CHECK_SKILLS.filter((skill) => !out.has(skill));
}

/** Due when no lesson is open and either the last planned lesson is done or the tutor said readyForTest on the one she just finished. */
export function masteryDue(state: BonusState): boolean {
  const cycle = state.cycle;
  if (!cycle || !state.plan || state.passed) return false;
  if (state.bonuses.some((row) => !row.finishedAt)) return false;
  if (cycle.finished.length >= cycle.plannedBonuses) return true;
  const last = cycle.finished[cycle.finished.length - 1];
  return Boolean(last && state.bonuses.find((row) => row.bonusId === last.bonusId)?.readyForTest);
}

/** After a pass: the next retention check that is due, or when the next one comes due; null = none left. */
export function retentionDue(state: BonusState, now: Date): { checkpoint: RetentionCheckpoint; skill: BlindCheckSkill } | { nextAt: number } | null {
  const passed = state.passed;
  if (!passed) return null;
  for (const checkpoint of RETENTION_CHECKPOINTS) {
    const dueAt = Date.parse(passed.passedAt) + RETENTION_DAYS[checkpoint] * DAY_MS;
    for (const skill of [passed.skill, passed.control]) {
      if (taken(state, checkpoint, skill)) continue;
      return now.getTime() >= dueAt ? { checkpoint, skill } : { nextAt: dueAt };
    }
  }
  return null;
}

/**
 * The items of a check, written by code. Day 0/7/14/30 are the blind checks as always; a mastery test or retention check
 * avoids every item she met on an earlier check of this skill. The check being taken is never in state.checks while she
 * takes it, so its items stay the same from her first answer to her last.
 */
export function checkItems(state: BonusState, skill: BlindCheckSkill, checkpoint: CheckpointId): BlindCheckItem[] {
  if (isBlindCheckpoint(checkpoint)) return generateBlindCheck({ childId: state.childId, skill, checkpoint }).items;
  const seen = new Set<string>();
  for (const row of state.checks) {
    if (row.skill !== skill || row.checkpoint === checkpoint) continue;
    if (isBlindCheckpoint(row.checkpoint)) for (const item of generateBlindCheck({ childId: state.childId, skill, checkpoint: row.checkpoint }).items) seen.add(item.prompt);
    else for (const answer of row.answers) if (answer.prompt) seen.add(answer.prompt);
  }
  return generateFreshCheck({ childId: state.childId, skill, checkpoint: checkpoint as MasteryCheckpoint | RetentionCheckpoint, seen }).items;
}

/** Right in all, and the drill (near) and word-problem (far) parts on their own. */
export function scoreCheck(answers: Array<{ correct: boolean; transfer?: "near" | "far" }>) {
  const part = (kind: "near" | "far") => answers.filter((a) => a.transfer === kind);
  return {
    nearRight: part("near").filter((a) => a.correct).length, nearTotal: part("near").length,
    farRight: part("far").filter((a) => a.correct).length, farTotal: part("far").length,
  };
}

/** A check's score with its parts; an older record without transfers gets them from its regenerated blind items. */
function recordScore(state: BonusState, record: CheckRecord) {
  if (record.answers.some((a) => a.transfer) || !isBlindCheckpoint(record.checkpoint)) return { right: record.right, total: record.total, ...scoreCheck(record.answers) };
  const kinds = new Map(generateBlindCheck({ childId: state.childId, skill: record.skill, checkpoint: record.checkpoint }).items.map((item) => [item.id, item.transfer]));
  return { right: record.right, total: record.total, ...scoreCheck(record.answers.map((a) => ({ correct: a.correct, transfer: kinds.get(a.itemId) }))) };
}

/**
 * Her mastery test is graded: the loop closes. Passed: retention checks follow and the prize can unlock (the routes grant
 * it). Not yet: the bars reset on the same skill and the tutor plans again; after MAX_LOOPS_PER_SKILL on one skill the
 * pick is cleared, so the tutor picks a different skill (exhausted = the routes raise the one parent alert).
 */
export function closeLoop(state: BonusState, record: CheckRecord, now: Date): { state: BonusState; outcome: "passed" | "not-yet"; exhausted: boolean } {
  const cycle = state.cycle;
  if (!cycle) throw new Error("tutor_door_no_cycle_to_close");
  const score = recordScore(state, record);
  const outcome = masteryPassed(score) ? "passed" as const : "not-yet" as const;
  const loop = currentLoop(state);
  const lessonIds = new Set(cycle.finished.map((row) => row.bonusId));
  const row: TutorLoop = {
    skill: cycle.taughtSkill, control: cycle.controlSkill, loop, why: state.skills?.why ?? state.plan?.why ?? "",
    startedAt: cycle.startedAt, endedAt: now.toISOString(), outcome,
    test: { checkpoint: record.checkpoint, ...score },
    bets: state.bonuses.filter((b) => lessonIds.has(b.bonusId)).map((b) => ({ bonusId: b.bonusId, expectedScore: b.bet?.expectedScore ?? 0 })),
    items: record.answers.map((a, index) => ({ position: index + 1, transfer: a.transfer ?? "near", correct: a.correct })),
  };
  const base: BonusState = { ...state, partial: null, checks: [...state.checks, { ...record, ...score }], loops: [...(state.loops ?? []), row] };
  if (outcome === "passed") {
    return { state: { ...base, passed: { skill: cycle.taughtSkill, control: cycle.controlSkill, loop, passedAt: now.toISOString() } }, outcome, exhausted: false };
  }
  const exhausted = notYets(base, cycle.taughtSkill) >= MAX_LOOPS_PER_SKILL;
  const skills = exhausted ? null : { taught: cycle.taughtSkill, control: cycle.controlSkill, why: state.skills?.why ?? row.why, pickedAt: state.skills?.pickedAt ?? cycle.startedAt };
  return { state: { ...base, cycle: null, plan: null, skills }, outcome, exhausted };
}

/** What the tutor gets about its earlier tests on this skill: which items she missed, drill vs word problem; never the items. */
export function masteryMisses(state: BonusState) {
  const skill = bonusSkills(state)?.taught;
  return (state.loops ?? []).filter((row) => row.skill === skill).map((row) => ({
    loop: row.loop, skill: row.skill, passed: row.outcome === "passed",
    right: row.test.right, total: row.test.total, nearRight: row.test.nearRight, nearTotal: row.test.nearTotal,
    farRight: row.test.farRight, farTotal: row.test.farTotal, items: row.items,
  }));
}

/** The door's look: it glows when a visit is due, and sleeps (with when) when the next one is days away. */
export function tutorDoorView(phase: BonusPhase | { phase: "building" | "not-ready" }): TutorDoor {
  if (phase.phase === "waiting") return { state: "sleeping", nextAt: phase.nextAt };
  if (phase.phase === "complete" || phase.phase === "not-ready") return { state: "sleeping" };
  return { state: "glowing" };
}

// ---- valueReport --tutor-door: is it long-term skill, not a good day? ----

type Gain = { taught: number; control: number; gain: number; wordGain: number | null; drillOnly: boolean };
export type TutorDoorReport = {
  childId: string;
  skills: { taught: BlindCheckSkill; control: BlindCheckSkill } | null;
  why: string | null;
  loops: Array<Pick<TutorLoop, "loop" | "skill" | "control" | "why" | "outcome" | "bets" | "test" | "startedAt" | "endedAt"> & { meanBet: number | null }>;
  retention: { skill: BlindCheckSkill; control: BlindCheckSkill; passedAt: string; day30: Gain | null; day60: Gain | null } | null;
  /** The 30-day check: days she opened the tutor door, and of those, days her homework doors were all locked. */
  doorDays: { opened: number; homeworkLocked: number };
};

export function tutorDoorReport(state: BonusState, events: Array<Record<string, unknown>> = []): TutorDoorReport {
  const opens = events.filter((e) => e.type === "tutor_door_opened" && typeof e.at === "string");
  const days = (rows: typeof opens) => new Set(rows.map((e) => String(e.at).slice(0, 10))).size;
  const loops = (state.loops ?? []).map(({ loop, skill, control, why, outcome, bets, test, startedAt, endedAt }) => ({
    loop, skill, control, why, outcome, bets, test, startedAt, endedAt,
    meanBet: bets.length ? Math.round((bets.reduce((sum, bet) => sum + bet.expectedScore, 0) / bets.length) * 10) / 10 : null,
  }));
  const find = (skill: BlindCheckSkill, checkpoint: CheckpointId) => state.checks.find((row) => row.skill === skill && row.checkpoint === checkpoint);
  const passed = state.passed;
  // gain = (taught at day N after the pass - taught at day 0) - (untaught at day N - untaught at day 0); the word problems on their own.
  const gainAt = (checkpoint: RetentionCheckpoint): Gain | null => {
    if (!passed) return null;
    const t0 = find(passed.skill, "day0"), c0 = find(passed.control, "day0"), tN = find(passed.skill, checkpoint), cN = find(passed.control, checkpoint);
    if (!t0 || !c0 || !tN || !cN) return null;
    const gain = (tN.right - t0.right) - (cN.right - c0.right);
    const parts = [t0, c0, tN, cN].map((row) => recordScore(state, row));
    const known = parts.every((part) => part.farTotal > 0);
    const wordGain = known ? (parts[2]!.farRight - parts[0]!.farRight) - (parts[3]!.farRight - parts[1]!.farRight) : null;
    return { taught: tN.right, control: cN.right, gain, wordGain, drillOnly: gain > 0 && wordGain !== null && wordGain <= 0 };
  };
  return {
    childId: state.childId,
    skills: bonusSkills(state),
    why: state.skills?.why ?? null,
    loops,
    doorDays: { opened: days(opens), homeworkLocked: days(opens.filter((e) => e.homeworkLocked === true)) },
    retention: passed ? { skill: passed.skill, control: passed.control, passedAt: passed.passedAt, day30: gainAt("retain30"), day60: gainAt("retain60") } : null,
  };
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function renderTutorDoorReport(report: TutorDoorReport): string {
  const lines = [`# Tutor door: ${report.childId}`, ""];
  lines.push(report.skills ? `Skill now: ${report.skills.taught} (untaught comparison: ${report.skills.control})${report.why ? `. Why: ${report.why}` : ""}` : "Skill now: not picked yet");
  lines.push("", "| loop | skill | why | outcome | test | drill | word problems | tutor's bets (mean) |", "|---|---|---|---|---|---|---|---|");
  for (const row of report.loops) {
    lines.push(`| ${row.loop} | ${row.skill} | ${row.why.replace(/\|/g, "/").slice(0, 120)} | ${row.outcome} | ${row.test.right}/${row.test.total} | ${row.test.nearRight}/${row.test.nearTotal} | ${row.test.farRight}/${row.test.farTotal} | ${row.bets.map((b) => b.expectedScore).join(", ") || "none"} (${row.meanBet ?? "n/a"}) |`);
  }
  if (!report.loops.length) lines.push("| - | - | - | no mastery test yet | - | - | - | - |");
  lines.push("");
  if (!report.retention) {
    lines.push("Retention: no pass yet, so no day 30 or day 60 check.");
  } else {
    const r = report.retention;
    lines.push(`Retention after the pass on ${r.passedAt.slice(0, 10)} (${r.skill} taught, ${r.control} untaught):`);
    for (const [label, gain] of [["Day 30", r.day30], ["Day 60", r.day60]] as const) {
      lines.push(gain
        ? `- ${label}: retention gain ${signed(gain.gain)} (taught ${gain.taught}/10, untaught ${gain.control}/10); word problems ${gain.wordGain === null ? "not known" : signed(gain.wordGain)}${gain.drillOnly ? " FLAG: drill gain with no word-problem gain" : ""}`
        : `- ${label}: not taken yet (too early to judge).`);
    }
  }
  lines.push("", `Door: opened on ${report.doorDays.opened} day(s); ${report.doorDays.homeworkLocked} of them with every homework door locked.`);
  lines.push("", "Not in this report: her graded school work on the skill after the pass (from intake).");
  return lines.join("\n");
}
