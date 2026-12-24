import { gradeBlindAnswer, type BlindCheckSkill, type CheckpointId } from "./blindCheck";
import { proofCheck, proofVerdict, type LessonProof, type ProofItem } from "./classroomProof";
import { bonusSkills, runCheckpoint, runId, type BonusState, type CheckRecord, type TutorLoop } from "./bonusPhase";
import { metPrompts } from "./practiceLoop";
import { currentLoop, masteryPassed, notYets, veryLow } from "./tutorDoor";
import { FRAME_STEPS, MAX_CLASSROOM_STEPS, MAX_NOTE, ROOM_STEPS, WHAT_SHOWS } from "../engine/classroomRoom";
import { libraryGameHtml } from "../engine/libraryGames";

/**
 * The Classroom lesson after a very low first check (owner, 2026-12-23) or a not-yet (TUTOR-02 part 3, docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md,
 * "If she does not pass: the Classroom"). The tutor's one lesson call delivers a script of the room's own steps in place
 * of its page. Code owns the truth here: which steps exist, that the script is bounded, that no answer shows while she is
 * asked, that no test question comes back, and the record of each lesson (an intervention). What to teach and how is the
 * tutor's call. Pure, except classroomPage (it reads the engine page from disk).
 */
/** The room's real steps, as plumbing facts with one neutral example. Nothing about how to teach. Pinned by a test. */
export const CLASSROOM_CONTRACT = [
  "Technical facts about where this lesson runs (not teaching advice):",
  "- This lesson runs in the Classroom: a 3D room on Sunny's kiosk where her companion stands at a chalkboard, works the board, and your lines are read aloud with a caption in a narrator's voice, not her companion's. You deliver it as classroomLesson: cause (what you think is behind her misses), approach (how this lesson teaches it) and steps.",
  "- steps is a list. Each step is a list: the step's name, then its arguments. Steps play in order, one at a time. These are all the steps the room has:",
  ...ROOM_STEPS,
  `  branches is optional: {"right": [steps], "wrong": [steps]}, played after her answer, at most two questions deep. A branch cannot use ${[...FRAME_STEPS].join(", ")}.`,
  "- The board draws only these pieces. It takes no free writing, no pictures, no drawing code and no video.",
  WHAT_SHOWS,
  `- Code checks the script before she sees it, and returns it to you once if it finds: an unknown step or argument; more than ${MAX_CLASSROOM_STEPS} steps in all; no question with an answer on the main path; a typed question whose answer is showing on the board or in the question's own words; a card question whose answer is showing on the board (a house counts only when no other choice is a house too) or is the only choice its words name; a question from one of her tests or checks.`,
  "- Right after the lesson, before any practice, she answers 6 new questions on her own, written by code: 3 asked the way her checks ask, and 3 that ask for the same idea in a different way. Those 6, and her test on a later day, are how the lesson is judged. If it did not teach the idea or did not carry over, you are asked for a new version (at most 3 on a skill), with the questions she missed.",
  "- Each answer she gives is recorded as practice, never as a check. The lesson ends after the last step, and then lights one bar.",
  '- Example of the format only: [["say","Hello.","warm"],["drawNumberLine",20,30],["placeHouse",20],["placeHouse",30],["placeNumber",24],["askNumber","How many steps from 24 to 30?",6,{"right":[["say","Yes."]],"wrong":[["countSteps",24,30]]}],["celebrate"]]',
].join("\n");

export type ClassroomScript = { cause: string; approach: string; steps: unknown[] };

/** Shown in the door when her lesson's data cannot be read: it tells the door at once, and plays nothing. */
export const CLASSROOM_BROKEN_PAGE = `<!doctype html><html><body><script>parent.postMessage({ type: "bonus_broken", reason: "lesson_unavailable" }, "*");</script></body></html>`;

/** The page she plays: the existing Classroom engine with her checked steps inside as JSON, marked for the tutor door. */
export function classroomPage(input: { childId: string; bonusId: string; steps: unknown[]; rootDir?: string }): string {
  const lessonJson = JSON.stringify({ door: true, lessonId: input.bonusId, steps: input.steps });
  return libraryGameHtml({ id: "elli-classroom", childId: input.childId, nodeId: `tutor-door-${input.bonusId}`, items: [], lessonJson, ...(input.rootDir ? { rootDir: input.rootDir } : {}) }).html;
}

// ---- the intervention record: one per Classroom lesson ----

type TestRef = { checkpoint: CheckpointId; right: number; total: number; wordRight: number; wordTotal: number };
export type Intervention = {
  bonusId: string;
  runId: string;
  loop: number;
  skill: BlindCheckSkill;
  builtAt: string;
  /** ready = made, not finished yet; set-aside = she had not finished it when the next test was graded. */
  status: "ready" | "finished" | "broken" | "set-aside";
  /** What she missed on the test before, with the answer she gave. */
  misses: { question: string; herAnswer: string; kind: "drill" | "word problem" }[];
  /** The tutor's reading of what is behind the misses, and how its lesson taught it. The tutor's view, not a finding. */
  cause: string;
  approach: string;
  testBefore: TestRef;
  finishedAt?: string;
  /** Her answers inside the lesson, as the lesson counted them: practice, never a check. */
  ownScore?: { right: number; total: number };
  brokenAt?: string;
  brokenReason?: string;
  /** The next test on this skill in this run, once graded. Absent = not known. Only a finished lesson gets one. */
  testAfter?: TestRef & { outcome: "passed" | "not-yet" };
  /** What else happened between the two tests, so a better score is never read as the lesson's alone. */
  practiceSetsBetweenTests?: number;
  otherLessonsBetweenTests?: string[];
  /** 1 for her first Classroom lesson on this skill, then one more for each new one. Absent in older records. */
  version?: number;
  costUsd?: number;
  /** The six questions right after the lesson and her first-try answers (classroomProof.ts). Absent = this skill has no different-way questions yet. */
  proof?: { items: ProofItem[]; answers: ProofReply[]; gradedAt?: string };
};
export type ProofReply = { itemId: string; response: string; correct: boolean; answeredAt: string; readAloud?: boolean };

const testRef = (test: Pick<TutorLoop["test"], "checkpoint" | "right" | "total" | "farRight" | "farTotal">): TestRef => ({ checkpoint: test.checkpoint, right: test.right, total: test.total, wordRight: test.farRight, wordTotal: test.farTotal });
const runOf = (row: { runId?: string }) => row.runId ?? "r1";

/** Her first check of this run on the skill being taught. */
const firstCheck = (state: BonusState): CheckRecord | undefined => {
  const skill = bonusSkills(state)?.taught;
  return state.checks.find((row) => row.skill === skill && row.checkpoint === runCheckpoint("day0", runId(state)));
};
/** Law 2: at most this many Classroom lessons on one skill in a run; then the parent hears, and the lesson is not made a fourth time. */
export const MAX_LESSON_VERSIONS = 3;
const onSkill = (state: BonusState): Intervention[] => {
  const skill = bonusSkills(state)?.taught;
  return (state.interventions ?? []).filter((row) => row.skill === skill && row.runId === runId(state));
};
export const lessonVersion = (state: BonusState): number => (state.interventions ?? []).filter((row) => row.skill === bonusSkills(state)?.taught).length + 1;
const classroomOff = (state: BonusState) => state.noClassroom?.runId === runId(state) && state.noClassroom.loop === currentLoop(state);

/**
 * The Classroom is the lesson after a very low first check (she has not met the idea), and after a not-yet: the first
 * lesson of that loop, once. A lesson its six questions say did not teach it, or did not carry over, is made again.
 */
export function classroomDue(state: BonusState): boolean {
  const skills = bonusSkills(state);
  if (!skills || state.focus || classroomOff(state)) return false;
  if (reworkDue(state)) return true;
  const first = firstCheck(state);
  const finished = state.cycle?.finished.length ?? 0;
  if (notYets(state, skills.taught) === 0 && !(first && veryLow(first) && finished === 0)) return false;
  return !onSkill(state).some((row) => row.loop === currentLoop(state));
}

const FAILED: ReadonlySet<string> = new Set(["did-not-teach", "no-transfer"]);
/** Her latest lesson on the skill was judged and did not do its job. The lesson is at fault, never her. */
export function reworkDue(state: BonusState): boolean {
  if (!bonusSkills(state) || state.focus || classroomOff(state)) return false;
  const rows = onSkill(state);
  const last = rows.at(-1);
  return Boolean(last && rows.length < MAX_LESSON_VERSIONS && last.loop === currentLoop(state) && last.proof?.gradedAt && FAILED.has(proofVerdict(proofRow(state, last))));
}

/** The lesson whose six questions she still has to answer: it comes before any practice. */
export const lessonCheckOpen = (state: BonusState): Intervention | undefined =>
  (state.focus ? undefined : onSkill(state).find((row) => row.status === "finished" && row.proof && !row.proof.gradedAt));

/** Every fact the lesson itself showed: its lines and questions, each rectangle or group of dots, and its size with either side. */
function lessonFacts(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((step): string[] => {
    if (!Array.isArray(step)) return step && typeof step === "object" ? Object.values(step).flatMap(lessonFacts) : typeof step === "string" ? [step] : [];
    const [name, a, b] = step as [unknown, unknown, unknown];
    if ((name === "showGrid" || name === "showGroups") && typeof a === "number" && typeof b === "number") return [`${a} ${b}`, `${a * b} ${a}`, `${a * b} ${b}`];
    return lessonFacts(step);
  });
}

/** She finished the lesson: its six questions are written now, avoiding everything she met on checks, in practice and in the lesson. */
export function withLessonCheck(state: BonusState, bonusId: string, steps: unknown[]): BonusState {
  return withIntervention(state, bonusId, (row) => {
    if (row.status !== "finished" || row.proof) return row;
    const items = proofCheck({ childId: state.childId, skill: row.skill, lessonId: bonusId, seen: new Set([...metPrompts(state, row.skill), ...lessonFacts(steps)]) });
    return items ? { ...row, proof: { items, answers: [] } } : row;
  });
}

/** One answer on the six questions: her first real try, saved as she gives it. */
export function answerLessonCheck(state: BonusState, input: { itemId: string; response: string; readAloud?: boolean }, now: Date):
  { ok: true; state: BonusState; row: Intervention; finished: boolean } | { ok: false; status: number; error: string } {
  const open = lessonCheckOpen(state);
  const item = open?.proof!.items.find((row) => row.id === input.itemId);
  if (!open || !item) return { ok: false, status: open ? 400 : 409, error: open ? "bonus_check_bad_item" : "bonus_check_not_due" };
  if (!input.response.trim()) return { ok: false, status: 400, error: "bonus_check_empty_answer" };
  if (open.proof!.answers.some((row) => row.itemId === item.id)) return { ok: false, status: 409, error: "bonus_check_already_answered" };
  const at = now.toISOString();
  const answers = [...open.proof!.answers, { itemId: item.id, response: input.response, correct: gradeBlindAnswer(item, input.response), answeredAt: at, ...(input.readAloud === undefined ? {} : { readAloud: input.readAloud }) }];
  const finished = answers.length === open.proof!.items.length;
  const row: Intervention = { ...open, proof: { ...open.proof!, answers, ...(finished ? { gradedAt: at } : {}) } };
  return { ok: true, state: withIntervention(state, open.bonusId, () => row), row, finished };
}

/** One lesson as the scoreboard judges it. Only the newest finished lesson of a loop gets the test that closed the loop. */
export function proofRow(state: BonusState, row: Intervention): LessonProof {
  const way = new Map((row.proof?.items ?? []).map((item) => [item.id, item.way]));
  const later = (base: "retain30" | "retain60") => {
    const taken = state.checks.find((c) => c.skill === row.skill && c.checkpoint === runCheckpoint(base, row.runId));
    return taken ? { right: taken.right, total: taken.total, passed: masteryPassed({ right: taken.right, farRight: taken.farRight ?? 0 }) } : undefined;
  };
  const newest = (state.interventions ?? []).filter((other) => other.skill === row.skill && other.runId === row.runId && other.loop === row.loop && other.status === "finished").at(-1);
  const day30 = later("retain30"), day60 = later("retain60");
  return {
    childId: state.childId, lessonId: row.bonusId, skill: row.skill, version: row.version ?? 1,
    status: row.status === "finished" ? "finished" : row.status === "broken" ? "broken" : "ready",
    before: { right: row.testBefore.right, total: row.testBefore.total },
    after: row.proof?.gradedAt ? row.proof.answers.map((a) => ({ way: way.get(a.itemId)!, correct: a.correct })) : [],
    ...(row.testAfter && newest?.bonusId === row.bonusId ? { nextTest: { right: row.testAfter.right, total: row.testAfter.total, passed: row.testAfter.outcome === "passed" } } : {}),
    ...(day30 ? { day30 } : {}), ...(day60 ? { day60 } : {}),
    costUsd: row.costUsd ?? 0,
  };
}
export const proofRows = (state: BonusState): LessonProof[] => (state.interventions ?? []).map((row) => proofRow(state, row));

/** The record of a Classroom lesson that was just made, from the not-yet before it or, with none, her very low first check. */
export function startIntervention(state: BonusState, input: { bonusId: string; cause: string; approach: string; builtAt: string; costUsd?: number }): Intervention {
  const skill = bonusSkills(state)!.taught;
  const run = runId(state);
  const notYet = [...(state.loops ?? [])].reverse().find((row) => row.skill === skill && runOf(row) === run && row.outcome === "not-yet")?.test;
  const first = firstCheck(state);
  const before = notYet ?? (first ? { checkpoint: first.checkpoint, right: first.right, total: first.total, farRight: first.farRight ?? 0, farTotal: first.farTotal ?? 0 } : null);
  if (!before) throw new Error("classroom_no_test_before");
  const answers = state.checks.find((check) => check.skill === skill && check.checkpoint === before.checkpoint)?.answers ?? [];
  return {
    bonusId: input.bonusId, runId: run, loop: currentLoop(state), skill, builtAt: input.builtAt, status: "ready",
    misses: answers.filter((a) => !a.correct && a.prompt).map((a) => ({ question: a.prompt!.slice(0, 200), herAnswer: a.response.slice(0, 20), kind: a.transfer === "far" ? "word problem" as const : "drill" as const })),
    cause: input.cause.trim().slice(0, MAX_NOTE), approach: input.approach.trim().slice(0, MAX_NOTE),
    testBefore: testRef(before), version: lessonVersion(state), costUsd: input.costUsd ?? 0,
  };
}

const withIntervention = (state: BonusState, bonusId: string, change: (row: Intervention) => Intervention): BonusState =>
  (state.interventions?.some((row) => row.bonusId === bonusId) ? { ...state, interventions: state.interventions.map((row) => (row.bonusId === bonusId ? change(row) : row)) } : state);

export const interventionFinished = (state: BonusState, bonusId: string, at: string, ownScore: { right: number; total: number }): BonusState =>
  withIntervention(state, bonusId, (row) => (row.status === "ready" ? { ...row, status: "finished", finishedAt: at, ownScore } : row));

export const interventionBroken = (state: BonusState, bonusId: string, at: string, reason: string): BonusState =>
  withIntervention(state, bonusId, (row) => (row.status === "ready" ? { ...row, status: "broken", brokenAt: at, brokenReason: reason } : row));

/**
 * Her next test on the skill is graded (`loop` = the loop it closed; `before` = her state as she took it, `closed` = after).
 * A finished Classroom lesson of that loop gets the test by id and score, with the practice sets and other lessons between
 * the two tests. One she never finished is set aside; a broken one stays as it is. Neither gets a test after.
 */
export function withTestAfter(before: BonusState, closed: BonusState, loop: TutorLoop): BonusState {
  if (!closed.interventions?.length) return closed;
  const lessons = (before.cycle?.finished ?? []).map((row) => row.bonusId);
  return {
    ...closed,
    interventions: closed.interventions.map((row) => {
      if (row.runId !== runOf(loop) || row.loop !== loop.loop || row.skill !== loop.skill) return row;
      if (row.status === "ready") return { ...row, status: "set-aside" as const };
      if (row.status !== "finished" || row.testAfter) return row;
      return { ...row, testAfter: { ...testRef(loop.test), outcome: loop.outcome }, practiceSetsBetweenTests: before.practice?.sets.length ?? 0, otherLessonsBetweenTests: lessons.filter((id) => id !== row.bonusId) };
    }),
  };
}

const MAX_FACTS = 6;
const UNKNOWN = "unknown" as const;
const testFact = (test: TestRef) => ({ id: test.checkpoint, right: test.right, total: test.total, wordProblemsRight: test.wordRight, wordProblemsTotal: test.wordTotal });

/** The six questions as the tutor gets them: how she did each way, and what she missed. */
function sixFacts(state: BonusState, row: Intervention) {
  if (!row.proof?.gradedAt) return UNKNOWN;
  const items = row.proof.items.map((item) => ({ ...item, reply: row.proof!.answers.find((a) => a.itemId === item.id)! }));
  const right = (way: ProofItem["way"]) => items.filter((item) => item.way === way && item.reply.correct).length;
  return {
    sameWayRight: right("same"), differentWayRight: right("different"), askedEachWay: items.length / 2,
    missed: items.filter((item) => !item.reply.correct).map((item) => ({ question: item.prompt, herAnswer: item.reply.response.slice(0, 20), asked: item.way === "same" ? "the way her checks ask" : "in a different way" })),
    result: proofVerdict(proofRow(state, row)),
  };
}

/**
 * The records as the tutor gets them before its next lesson: facts, the latest few. What was not observed is "unknown".
 * Day 30 and day 60 are her checks after the pass of that run (retention.ts), never days counted from the lesson.
 */
export function interventionFacts(state: BonusState) {
  const check = (row: Intervention, base: "retain30" | "retain60") => {
    const taken: CheckRecord | undefined = state.checks.find((c) => c.skill === row.skill && c.checkpoint === runCheckpoint(base, row.runId));
    return taken ? { id: taken.checkpoint, right: taken.right, total: taken.total, held: masteryPassed({ right: taken.right, farRight: taken.farRight ?? 0 }) } : UNKNOWN;
  };
  return (state.interventions ?? []).slice(-MAX_FACTS).map((row) => {
    const passed = (state.retention ?? []).find((r) => r.runId === row.runId && r.skill === row.skill);
    return {
      lesson: row.bonusId, run: row.runId, loop: row.loop, skill: row.skill, status: row.status,
      whatSheMissed: row.misses.slice(0, 10), whatYouThoughtWasBehindIt: row.cause, howYouTaughtIt: row.approach,
      herAnswersInTheLesson: row.ownScore ?? UNKNOWN,
      version: row.version ?? 1,
      testBefore: testFact(row.testBefore),
      sixQuestionsRightAfter: sixFacts(state, row),
      nextTestAfter: row.testAfter ? { ...testFact(row.testAfter), outcome: row.testAfter.outcome } : UNKNOWN,
      practiceSetsBetweenTheTests: row.practiceSetsBetweenTests ?? UNKNOWN,
      otherLessonsBetweenTheTests: row.otherLessonsBetweenTests ?? UNKNOWN,
      afterThatRunWasPassed: passed ? { passedAt: passed.passedAt, day30AfterThePass: check(row, "retain30"), day60AfterThePass: check(row, "retain60") }
        : row.runId === runId(state) ? UNKNOWN : "that run ended without a pass" as const,
    };
  });
}
export type InterventionFacts = ReturnType<typeof interventionFacts>;
