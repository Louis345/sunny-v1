import {
  BLIND_CHECK_SKILLS, checkpointBase, generateBlindCheck, generateFreshCheck, isBlindCheckpoint,
  type BlindCheckItem, type BlindCheckSkill, type CheckpointId, type MasteryCheckpoint,
  type RetentionCheckpoint,
} from "./blindCheck";
import { bonusSkills, runCheckpoint, runId, withLessonsSetAside, type BonusPhase, type BonusState, type CheckRecord, type SkillPick, type TutorLoop } from "./bonusPhase";
import { localDay, mathStars } from "./practiceLoop";
import { startRetention } from "./retention";
import { proofRows } from "./classroomLesson";
import { renderProofScoreboard, type LessonProof } from "./classroomProof";
import type { GameAuditRow } from "./gameAudit";
import type { TutorRecord } from "./bonusTutor";
import type { TutorDoor } from "../shared/subjectDoor";

/**
 * The tutor door (TUTOR-01, docs/tickets/session-2026-12-19/TUTOR-01-the-tutor-door.md). Pure: state in, facts out.
 * Code owns the truth here: the mastery test's items, the pass rule, the 3-loop bound and the record (when the test is
 * due is the meter's call, practiceLoop.ts; what follows a pass is retention.ts). The tutor owns the teaching: the skill,
 * the lessons and their spacing.
 */

/** The pass rule (owner, 2026-12-19): at least 8 of 10, including at least 3 of the 4 word problems. */
export const MASTERY_RULE = { right: 8, total: 10, wordRight: 3, wordTotal: 4 } as const;
/** At most 3 loops on one skill in a run; then the tutor picks a different skill and the parent gets one alert (Law 2: bounded). */
export const MAX_LOOPS_PER_SKILL = 3;

export function masteryPassed(score: { right: number; farRight: number }): boolean {
  return score.right >= MASTERY_RULE.right && score.farRight >= MASTERY_RULE.wordRight;
}

export const masteryCheckpoint = (loop: number, run = "r1"): CheckpointId => runCheckpoint(`mastery-${loop}` as MasteryCheckpoint, run);
export const isMasteryCheckpoint = (checkpoint: string): boolean => /^mastery-\d+$/.test(checkpointBase(checkpoint));

const runOf = (row: { runId?: string }) => row.runId ?? "r1";

/** Her not-yets on a skill in one run (the run being taught unless another is named). */
export const notYets = (state: BonusState, skill: BlindCheckSkill, run = runId(state)) =>
  (state.loops ?? []).filter((row) => row.skill === skill && runOf(row) === run && row.outcome === "not-yet").length;

/** Her loop on the skill being taught now: 1 + the tests on it in this run that were not yet a pass. */
export function currentLoop(state: BonusState): number {
  const skill = bonusSkills(state)?.taught;
  return skill ? notYets(state, skill) + 1 : 1;
}

/** Skills that used all their loops in some run; the tutor's pick menu leaves them out. */
export function exhaustedSkills(state: BonusState): BlindCheckSkill[] {
  return BLIND_CHECK_SKILLS.filter((skill) => (state.loops ?? []).some((row) => row.skill === skill && notYets(state, skill, runOf(row)) >= MAX_LOOPS_PER_SKILL));
}

/**
 * What the tutor may pick to teach: not a skill that used all its loops, and not a skill she passed, unless it has since
 * missed a day-30 or day-60 check (TUTOR-02: "the tutor can pick the skill again"). TUTOR-05: an old run's untaught
 * comparison skill is on the menu like any other; nothing is forever untaught.
 */
export function tutorMenu(state: BonusState): BlindCheckSkill[] {
  const out = new Set<BlindCheckSkill>(exhaustedSkills(state));
  // Records are oldest first, so the latest record of a skill decides.
  const latest = new Map((state.retention ?? []).map((row) => [row.skill, row]));
  for (const row of latest.values()) if (row.status === "mastered" || (row.status === "reviewing" && row.round === 1)) out.add(row.skill);
  return BLIND_CHECK_SKILLS.filter((skill) => !out.has(skill));
}

/** A first check older than this is taken again: too much can change. A starting choice, not a finding. */
const CARRY_DAYS = 14;
/**
 * Her first check on a skill nobody has taught her since, from an earlier run: it is this run's first check too, so she
 * is not asked the same thing twice. Null when there is none, it is old, or the skill was taught after it.
 */
function carriedCheck(state: BonusState, skill: BlindCheckSkill, at: string): CheckRecord | null {
  const checkpoint = runCheckpoint("day0", runId(state));
  if (state.checks.some((row) => row.skill === skill && row.checkpoint === checkpoint)) return null;
  if ((state.loops ?? []).some((row) => row.skill === skill) || (state.retention ?? []).some((row) => row.skill === skill)) return null;
  const row = [...state.checks].reverse().find((check) => check.skill === skill && checkpointBase(check.checkpoint) === "day0");
  if (!row || Date.parse(at) - Date.parse(row.takenAt) > CARRY_DAYS * 24 * 60 * 60 * 1000) return null;
  return { ...row, checkpoint, runId: runId(state), carriedFrom: row.checkpoint };
}

/** At most this share right on a first check: she has not met the idea, so it is taught first (owner, 2026-12-23). A starting choice. */
const VERY_LOW = 0.2;
export const veryLow = (check: { right: number; total: number }): boolean => check.total > 0 && check.right <= check.total * VERY_LOW;

/** A skill she got almost nothing right on, that nobody has taught her, with an approved lesson waiting: it is next, and no pick is asked for. */
export function waitingLesson(state: BonusState, ready: readonly BlindCheckSkill[], at: string): { skill: BlindCheckSkill; check: CheckRecord } | null {
  for (const skill of tutorMenu(state)) {
    const check = ready.includes(skill) ? carriedCheck(state, skill, at) : null;
    if (check && veryLow(check)) return { skill, check };
  }
  return null;
}

/** The tutor's pick starts the run's skill. Picking a passed skill again (after a miss) ends that skill's old reviews. */
export function withPick(state: BonusState, pick: SkillPick): BonusState {
  const carried = carriedCheck(state, pick.taught, pick.pickedAt);
  const retention = state.retention?.map((row) => (row.skill === pick.taught && row.status === "reviewing" ? { ...row, status: "retaught" as const, endedAt: pick.pickedAt } : row));
  return { ...state, skills: pick, ...(carried ? { checks: [...state.checks, carried] } : {}), ...(retention ? { retention } : {}) };
}

/**
 * Every question she has met on a check of this skill (any run), except the check being written. The questions saved with
 * her answers are what she saw; only an old blind check saved without them is written again from its seed (TUTOR-05: a
 * fairer check writer must not rewrite what she was shown).
 */
export function checkPrompts(state: BonusState, skill: BlindCheckSkill, except?: CheckpointId): string[] {
  const out: string[] = [];
  for (const row of state.checks) {
    if (row.skill !== skill || row.checkpoint === except) continue;
    const saved = row.answers.flatMap((answer) => (answer.prompt ? [answer.prompt] : []));
    if (saved.length || !isBlindCheckpoint(row.checkpoint)) out.push(...saved);
    else for (const item of generateBlindCheck({ childId: state.childId, skill, checkpoint: row.checkpoint }).items) out.push(item.prompt);
  }
  // The six questions after a Classroom lesson are met too.
  for (const row of state.interventions ?? []) if (row.skill === skill) out.push(...(row.proof?.items ?? []).map((item) => item.prompt));
  return out;
}

/** The exact questions she missed on a mastery test of this skill, from her saved checks: no later test or practice shows one again. */
export function missedPrompts(state: BonusState, skill: BlindCheckSkill): Set<string> {
  const out = new Set<string>();
  for (const row of state.checks) {
    if (row.skill !== skill || !isMasteryCheckpoint(row.checkpoint)) continue;
    for (const answer of row.answers) if (!answer.correct && answer.prompt) out.add(answer.prompt);
  }
  return out;
}

/**
 * A check, written by code. The first run's day 0/7/14/30 checks are the blind checks as always; every other check (a
 * mastery test, a day-30/60 check, any check of a later run) avoids every fact she met on an earlier check of this skill
 * and in practice, and never repeats a question she missed on a test. The check being taken is never in state.checks
 * while she takes it, and practice is closed while it is partway, so its items stay the same throughout.
 */
export function writeCheck(state: BonusState, skill: BlindCheckSkill, checkpoint: CheckpointId): { items: BlindCheckItem[]; reused: number; repeated: number } {
  if (isBlindCheckpoint(checkpoint)) return { items: generateBlindCheck({ childId: state.childId, skill, checkpoint }).items, reused: 0, repeated: 0 };
  const seen = new Set<string>([...(state.practice?.prompts[skill] ?? []), ...checkPrompts(state, skill, checkpoint)]);
  return generateFreshCheck({ childId: state.childId, skill, checkpoint, seen, never: missedPrompts(state, skill) });
}

export const checkItems = (state: BonusState, skill: BlindCheckSkill, checkpoint: CheckpointId): BlindCheckItem[] => writeCheck(state, skill, checkpoint).items;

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
 * Her mastery test is graded: the loop closes. Passed: the skill gets its own retention record, the run ends and the
 * next one starts with nothing carried over (the tutor picks its skill; the routes grant the prize). Not yet: the bars
 * reset on the same skill (lessons and practice sets both) and the tutor plans again; after MAX_LOOPS_PER_SKILL the run
 * ends the same way without a retention record (exhausted = the routes raise the one parent alert). The comparison skill
 * is kept in every case. A meter filled by practice alone has no cycle yet (TUTOR-02); the loop closes the same.
 */
export function closeLoop(state: BonusState, record: CheckRecord, now: Date): { state: BonusState; outcome: "passed" | "not-yet"; exhausted: boolean } {
  const cycle = state.cycle;
  const skills = bonusSkills(state);
  if (!skills) throw new Error("tutor_door_no_skill_to_close");
  const run = runId(state);
  const { fullAt } = mathStars(state, now);
  const startedAt = cycle?.startedAt ?? state.practice?.sets[0]?.finishedAt ?? now.toISOString();
  const score = recordScore(state, record);
  const outcome = masteryPassed(score) ? "passed" as const : "not-yet" as const;
  const loop = currentLoop(state);
  const lessonIds = new Set((cycle?.finished ?? []).map((row) => row.bonusId));
  const row: TutorLoop = {
    runId: run, skill: skills.taught, ...(skills.control ? { control: skills.control } : {}), loop, why: state.skills?.why ?? state.plan?.why ?? "",
    startedAt, endedAt: now.toISOString(), outcome, ...(fullAt && localDay(new Date(fullAt)) === localDay(now) ? { sameDay: true } : {}),
    test: { checkpoint: record.checkpoint, ...score },
    bets: state.bonuses.flatMap((b) => (lessonIds.has(b.bonusId) && b.bet ? [{ bonusId: b.bonusId, expectedScore: b.bet.expectedScore }] : [])),
    items: record.answers.map((a, index) => ({ position: index + 1, transfer: a.transfer ?? "near", correct: a.correct })),
  };
  const base: BonusState = { ...state, partial: null, cycle: null, plan: null, bonuses: withLessonsSetAside(state.bonuses, now.toISOString()), checks: [...state.checks, { ...record, ...score, runId: run }], loops: [...(state.loops ?? []), row] };
  const exhausted = outcome === "not-yet" && notYets(base, skills.taught) >= MAX_LOOPS_PER_SKILL;
  if (outcome === "not-yet" && !exhausted) {
    const pick = { ...skills, why: state.skills?.why ?? row.why, pickedAt: state.skills?.pickedAt ?? startedAt };
    return { state: { ...base, skills: pick, ...(state.practice ? { practice: { ...state.practice, sets: [] } } : {}) }, outcome, exhausted };
  }
  // The run is over: the next one has its own id, an empty meter, and no set, carried miss or lesson rule from this one.
  const ended: BonusState = {
    ...base, skills: null, noLesson: null, run: (state.run ?? 1) + 1,
    ...(state.practice ? { practice: { ...state.practice, sets: [], open: null, carry: [] } } : {}),
    ...(outcome === "passed" ? { retention: [...(state.retention ?? []), startRetention({ runId: run, skill: skills.taught, ...(skills.control ? { control: skills.control } : {}), passedAt: now.toISOString() })] } : {}),
  };
  return { state: ended, outcome, exhausted };
}

/**
 * What the tutor gets about its earlier tests on this skill in this run: the score, drill vs word problem, and each
 * question she missed with the answer she gave, from her saved checks (TUTOR-02). Those questions are never shown again.
 */
export function masteryMisses(state: BonusState) {
  const skill = bonusSkills(state)?.taught;
  return (state.loops ?? []).filter((row) => row.skill === skill && runOf(row) === runId(state)).map((row) => ({
    loop: row.loop, skill: row.skill, passed: row.outcome === "passed",
    right: row.test.right, total: row.test.total, nearRight: row.test.nearRight, nearTotal: row.test.nearTotal,
    farRight: row.test.farRight, farTotal: row.test.farTotal, items: row.items,
    missed: (state.checks.find((check) => check.skill === row.skill && check.checkpoint === row.test.checkpoint)?.answers ?? [])
      .filter((a) => !a.correct && a.prompt)
      .map((a) => ({ question: a.prompt!, herAnswer: a.response, kind: a.transfer === "far" ? "word problem" as const : "drill" as const })),
  }));
}

/** The door's look: it glows when a visit is due, and sleeps (with when) when the next one is days away. */
export function tutorDoorView(phase: BonusPhase | { phase: "building" | "not-ready" }): TutorDoor {
  if (phase.phase === "waiting") return { state: "sleeping", nextAt: phase.nextAt };
  if (phase.phase === "building") return { state: "making" };
  if (phase.phase === "complete" || phase.phase === "not-ready") return { state: "sleeping" };
  return { state: "glowing" };
}

// ---- valueReport --tutor-door: is it long-term skill, not a good day? ----

/** Her score on the taught skill before teaching and at day N; with an old run's untaught comparison, its change is taken off. */
type Gain = { before: number; taught: number; control: number | null; gain: number; wordGain: number | null; drillOnly: boolean; reused: number };
export type TutorDoorReport = {
  childId: string;
  skills: { taught: BlindCheckSkill; control?: BlindCheckSkill } | null;
  why: string | null;
  loops: Array<Pick<TutorLoop, "loop" | "skill" | "control" | "why" | "outcome" | "bets" | "test" | "startedAt" | "endedAt"> & { meanBet: number | null }>;
  /** Each skill she passed, oldest first; before teaching, then the first day-30 and day-60 checks after the pass. */
  retention: Array<{ runId: string; skill: BlindCheckSkill; control?: BlindCheckSkill; passedAt: string; status: string; round: number; reviews: number; reviewsRight: number; reviewsTotal: number; before: { right: number; total: number } | null; passedTest: { right: number; total: number } | null; day30: Gain | null; day60: Gain | null; day180: Gain | null; }>;
  /** The 30-day check: days she opened the tutor door, and of those, days her homework doors were all locked. */
  doorDays: { opened: number; homeworkLocked: number };
  /** TUTOR-05: questions she left blank on checks, counted on their own ("not answered"), never hidden inside the score. */
  unanswered: number;
  /** TUTOR-05: does a game's own score agree with a plain check of the skill on a later day? (gameAudit.ts) */
  games: GameAuditRow[];
  /** One row per Classroom lesson: did it teach the skill, did it carry over, did it last? (classroomProof.ts) */
  classroom: LessonProof[];
};

export function tutorDoorReport(state: BonusState, events: Array<Record<string, unknown>> = [], games: GameAuditRow[] = []): TutorDoorReport {
  const opens = events.filter((e) => e.type === "tutor_door_opened" && typeof e.at === "string");
  const days = (rows: typeof opens) => new Set(rows.map((e) => String(e.at).slice(0, 10))).size;
  const loops = (state.loops ?? []).map(({ loop, skill, control, why, outcome, bets, test, startedAt, endedAt }) => ({
    loop, skill, ...(control ? { control } : {}), why, outcome, bets, test, startedAt, endedAt,
    meanBet: bets.length ? Math.round((bets.reduce((sum, bet) => sum + bet.expectedScore, 0) / bets.length) * 10) / 10 : null,
  }));
  const find = (skill: BlindCheckSkill, checkpoint: CheckpointId) => state.checks.find((row) => row.skill === skill && row.checkpoint === checkpoint);
  // gain = taught at day N after the pass - taught at day 0; an old run with an untaught comparison takes its change off
  // ((tN - t0) - (cN - c0)). The word problems on their own.
  const gainAt = (passed: { runId: string; skill: BlindCheckSkill; control?: BlindCheckSkill }, base: RetentionCheckpoint): Gain | null => {
    const checkpoint = runCheckpoint(base, passed.runId);
    const t0 = find(passed.skill, runCheckpoint("day0", passed.runId)), tN = find(passed.skill, checkpoint);
    if (!t0 || !tN) return null;
    const c0 = passed.control ? find(passed.control, "day0") : undefined, cN = passed.control ? find(passed.control, checkpoint) : undefined;
    const paired = Boolean(c0 && cN);
    const rows = paired ? [t0, tN, c0!, cN!] : [t0, tN];
    const parts = rows.map((row) => recordScore(state, row));
    const gain = (tN.right - t0.right) - (paired ? cN!.right - c0!.right : 0);
    const known = parts.every((part) => part.farTotal > 0);
    const wordGain = known ? (parts[1]!.farRight - parts[0]!.farRight) - (paired ? parts[3]!.farRight - parts[2]!.farRight : 0) : null;
    return { before: t0.right, taught: tN.right, control: paired ? cN!.right : null, gain, wordGain, drillOnly: gain > 0 && wordGain !== null && wordGain <= 0, reused: tN.reusedFacts ?? 0 };
  };
  return {
    childId: state.childId,
    skills: bonusSkills(state),
    why: state.skills?.why ?? null,
    loops,
    doorDays: { opened: days(opens), homeworkLocked: days(opens.filter((e) => e.homeworkLocked === true)) },
    unanswered: state.checks.filter((row) => !row.carriedFrom).reduce((sum, row) => sum + row.answers.filter((a) => !a.response.trim()).length, 0),
    games,
    classroom: proofRows(state),
    retention: (state.retention ?? []).map((row) => ({
      runId: row.runId, skill: row.skill, ...(row.control ? { control: row.control } : {}), passedAt: row.passedAt, status: row.status, round: row.round,
      reviews: row.reviews.length, reviewsRight: row.reviews.reduce((sum, r) => sum + r.right, 0), reviewsTotal: row.reviews.reduce((sum, r) => sum + r.total, 0),
      before: find(row.skill, runCheckpoint("day0", row.runId)) ? { right: find(row.skill, runCheckpoint("day0", row.runId))!.right, total: find(row.skill, runCheckpoint("day0", row.runId))!.total } : null,
      passedTest: (() => { const loop = (state.loops ?? []).find((l) => l.runId === row.runId && l.skill === row.skill && l.outcome === "passed"); return loop ? { right: loop.test.right, total: loop.test.total } : null; })(),
      day30: gainAt(row, "retain30"), day60: gainAt(row, "retain60"), day180: gainAt(row, "retain180"),
    })),
  };
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function renderTutorDoorReport(report: TutorDoorReport): string {
  const lines = [`# Tutor door: ${report.childId}`, ""];
  lines.push(report.skills ? `Skill now: ${report.skills.taught}${report.skills.control ? ` (old untaught comparison: ${report.skills.control}, no longer checked)` : ""}${report.why ? `. Why: ${report.why}` : ""}` : "Skill now: not picked yet");
  lines.push("", "| loop | skill | why | outcome | test | drill | word problems | tutor's bets (mean) |", "|---|---|---|---|---|---|---|---|");
  for (const row of report.loops) {
    lines.push(`| ${row.loop} | ${row.skill} | ${row.why.replace(/\|/g, "/").slice(0, 120)} | ${row.outcome} | ${row.test.right}/${row.test.total} | ${row.test.nearRight}/${row.test.nearTotal} | ${row.test.farRight}/${row.test.farTotal} | ${row.bets.map((b) => b.expectedScore).join(", ") || "none"} (${row.meanBet ?? "n/a"}) |`);
  }
  if (!report.loops.length) lines.push("| - | - | - | no mastery test yet | - | - | - | - |");
  lines.push("");
  if (!report.retention.length) lines.push("Retention: no pass yet, so no day 30 or day 60 check.");
  for (const r of report.retention) {
    lines.push(`Does it last? ${r.skill}, passed ${r.passedAt.slice(0, 10)} (${r.status}, round ${r.round}; reviews: ${r.reviews}${r.reviews ? `, ${r.reviewsRight}/${r.reviewsTotal} right` : ""}):`);
    lines.push(`- Before teaching ${r.before ? `${r.before.right}/${r.before.total}` : "not on file"}; passed ${r.passedTest ? `${r.passedTest.right}/${r.passedTest.total}` : "test not on file"} on its mastery test.`);
    for (const [label, gain] of [["Day 30", r.day30], ["Day 60", r.day60], ["Day 180", r.day180]] as const) {
      const day = label.toLowerCase();
      lines.push(gain
        ? `- ${label}: before teaching ${gain.before}/10, ${day} ${gain.taught}/10, done alone on ${gain.reused ? `new questions (${gain.reused} of 10 questions reused facts she had seen)` : "fresh questions"}; ${gain.control === null ? `change ${signed(gain.gain)}` : `retention gain ${signed(gain.gain)} beside the old untaught comparison (${gain.control}/10)`}; word problems ${gain.wordGain === null ? "not known" : signed(gain.wordGain)}${gain.drillOnly ? " FLAG: drill gain with no word-problem gain" : ""}`
        : `- ${label}: not taken yet (too early to judge).`);
    }
  }
  if (report.unanswered) lines.push("", `Not answered: ${report.unanswered} check question(s) left blank, scored as not right and counted here on their own.`);
  lines.push("", "Do the games teach? (a game's own first tries alone, beside a plain check of the skill at least 3 days later)");
  if (!report.games.length) lines.push("- No game this report can tie to one tutor skill yet.");
  for (const g of report.games) {
    lines.push(`- ${g.title}: ${g.skill}; game ${g.game.right}/${g.game.total} first tries alone; ${g.check ? `plain check ${g.check.right}/${g.check.total} on ${g.check.takenAt.slice(0, 10)}` : "no plain check since"}: ${g.verdict}.`);
  }
  if (report.classroom.length) lines.push("", renderProofScoreboard(report.classroom));
  lines.push("", `Door: opened on ${report.doorDays.opened} day(s); ${report.doorDays.homeworkLocked} of them with every homework door locked.`);
  lines.push("", "Not in this report: her graded school work on the skill after the pass (from intake).");
  lines.push("What this cannot show: there are two children, no child was held back from teaching for comparison, and seeing a skill again can raise a score by itself.");
  return lines.join("\n");
}

/** TUTOR-05: what the tutor door has seen of her, for the tutor's pick: every check, and each skill she passed with its reviews. */
export function tutorRecord(state: BonusState): TutorRecord {
  return {
    checks: state.checks.filter((row) => !row.carriedFrom).map((row) => ({ skill: row.skill, checkpoint: row.checkpoint, right: row.right, total: row.total, notAnswered: row.answers.filter((a) => !a.response.trim()).length, takenAt: row.takenAt })),
    passed: (state.retention ?? []).map((row) => ({
      skill: row.skill, passedAt: row.passedAt, status: row.status,
      reviewsRight: row.reviews.reduce((sum, r) => sum + r.right, 0), reviewsTotal: row.reviews.reduce((sum, r) => sum + r.total, 0),
    })),
  };
}

/** A new cycle's skills: an old run's comparison is copied only when the run already had one. */
export const cycleSkills = (skills: { taught: BlindCheckSkill; control?: BlindCheckSkill }) => ({ taughtSkill: skills.taught, ...(skills.control ? { controlSkill: skills.control } : {}) });
