import { classroomScriptProblems } from "../engine/classroomRoom";
import { speakWithElevenLabs, speechFileName } from "../server/narratorSpeech";
import fs from "fs";
import path from "path";
import type { Express, Request, Response } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { BLIND_CHECKPOINTS, generateBlindCheck, gradeBlindAnswer, type BlindCheckSkill } from "./blindCheck";
import { finishBonus, meterView, startBonusCycle } from "./bonusCycle";
import { checkPrompts, closeLoop, currentLoop, cycleSkills, isMasteryCheckpoint, masteryMisses, scoreCheck, tutorDoorView, tutorMenu, tutorRecord, waitingLesson, withPick, writeCheck } from "./tutorDoor";
import { READY_LESSONS } from "./readyLessons";
import { proofVerdict } from "./classroomProof";
import { HARDER_QUESTIONS, harderDue, keptQuestions, playedRounds, solveBlind, writeHarderRound, type BlindSolve, type HarderAsk, type HarderDelivery } from "./harderRounds";
import { answerLessonCheck, CLASSROOM_BROKEN_PAGE, classroomDue, classroomPage, interventionBroken, interventionFacts, interventionFinished, lessonCheckOpen, lessonVersion, MAX_LESSON_VERSIONS, proofRow, reworkDue, startIntervention, withLessonCheck, withTestAfter } from "./classroomLesson";
import { localDay, mathStars, answerSet, openSet, practiceOpen, prizeMeter, setView, testWait } from "./practiceLoop";
import { lightOff, starSpots, stillMaking } from "./doorStars";
import { settleRetentionCheck, retentionCalendar } from "./retention";
import { raiseParentAlert } from "../engine/sunnyHealth";
import { nextPrize, PRIZES, TRACK_PRIZES, type PrizeId, prizeLocked, rescueDue, setLightsBar, bonusEnabledFor, bonusPhase, bonusSkills, FIRST_EXPERIMENT_SKILLS, openLesson, runCheckpoint, runId, type BonusState, type CheckRecord } from "./bonusPhase";
import { appendBonusEvent, bonusDir, lessonPath, readBonusEvents, readBonusState, readClassroomScript, writeBonusState, writeClassroomScript, writeLesson } from "./bonusStore";
import { sitDown, type TutorDesk } from "../engine/tutorMind";
import { tutorSubject } from "../engine/tutorSubjects";
import { lessonContractProblems, lessonWishes, practiceFacts, runSkillPick, runTutor, SKILL_LABELS, TUTOR_MODEL, tutorCostUsd, tutorFolder, type Day0Summary, type SkillPickDelivery, type TutorAsk, type TutorDelivery, type TutorRecord } from "./bonusTutor";
import { childVerdict, type ChildExperimentFacts, type SkillScores } from "./bonusVerdict";
import { grantBonusPrize, prizeGameInstalled } from "./bonusPrize";
import { allTransferChecks, answerTransferItem, finishFocusLesson, nextFocusLessonId, numbersSeen, startTransferCheck, urgentBrief } from "./bonusFocus";
import { leftRow, lessonEvidence, lessonHistory, MAX_PLACE, pageWithPlace, readPlace, setLessonAside, writePlace, reviewOwed } from "./lessonWatch";
import { registerLookHelper } from "../engine/sessionLook";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import { getChildChart } from "../profiles/childChart";
import { fixItSince, makeFixIt } from "../engine/fixIt";
import { tutorDoorsLitBy } from "../server/farmGate";
import { recordTutorWorkForFarm } from "../server/petFarm";
import { learnsJapanese } from "./japaneseTrack";
import { isJapanese, japaneseRecording } from "./japaneseVoice";
import { registerPracticeDoorRoutes } from "./practiceDoorRoutes";
import { getLearningCycle } from "../engine/learningCycleRepository";

/**
 * The bonus routes (bonus-node ticket). Everything the bonus needs goes through here; it never edits a
 * published board. Phases: check -> building -> ready -> (finish) -> waiting/building -> ... -> complete.
 */
export type BonusRouteDeps = {
  contextRoot?: string;
  env?: Partial<Record<string, string | undefined>>;
  now: () => Date;
  loadChart: (childId: string) => Record<string, unknown>;
  deliver: (input: TutorAsk) => Promise<TutorDelivery>;
  /** BONUS-03: the tutor picks the skill to teach from her chart, its own record of her, and the menu (TUTOR-05: no comparison skill). */
  pickSkills?: (input: { childId: string; chart: Record<string, unknown>; menu: readonly BlindCheckSkill[]; record: TutorRecord; desk?: TutorDesk }) => Promise<SkillPickDelivery>;
  /** Contract 94: her tutor writes the next harder round, and a second reader solves it unseen. Missing = her ordinary rounds go on. */
  makeHarder?: (input: HarderAsk) => Promise<HarderDelivery>;
  solveBlind?: (prompts: readonly string[]) => Promise<BlindSolve>;
  /** BONUS-02: her homework's learning cycle, through the existing repository (no new store). */
  loadCycle?: (childId: string, homeworkId: string) => unknown;
  grantPrize: (childId: string, prizeId: string) => void;
  /** Whether the prize's game is installed; a full meter waits until it is (BONUS-02 review). Missing = installed. */
  prizeReady?: (prizeId: string) => boolean;
  /** The narrator's ElevenLabs voice for a lesson line; never a browser voice (owner rule 2026-12-09). */
  speak?: (childId: string, text: string) => Promise<Buffer>;
  /** The existing parent-alert path: one alert when a skill used all its loops (TUTOR-01), one when no next prize is ready (TUTOR-02). Missing = no alert (logged). */
  alertParent?: (input: { childId: string; kind: string; text: string }, once: string) => Promise<void>;
  /** The next lesson waits until the observer has looked at the work she just did (contract 84). Missing = it is made at once. */
  reviewFirst?: boolean;
  /** Contract 85: makes her next lesson for a subject's own tutor door, if one is due. */
  nextLesson?: (childId: string, subject: string) => Promise<unknown>;
  /** When the lesson being made for that door now was begun; undefined = none is. */
  lessonBeingMade?: (childId: string, subject: string) => number | undefined;
  /** She finished work behind a tutor door (a lesson, a practice set, a visit): her pet farm counts it. Missing = not counted. */
  workFinished?: (childId: string, door: "math" | "spelling" | "japanese", now: Date) => void;
};

const MAX_SAY_CHARS = 600;

/** Each prize as her stage shows it. icon: its picture at the end of the road (TUTOR-04); the text form, so the stage paints it gold. */
const PRIZE_SHOW: Record<PrizeId, { name: string; icon: string; clip: string }> = {
  "game:chess": { name: "Chess", icon: "\u265E\uFE0E", clip: "chess" },
  "game:sea-battle": { name: "Sea Battle", icon: "\u2693\uFE0E", clip: "sea-battle" },
  "game:air-hockey": { name: "Air Hockey", icon: "\u25C9\uFE0E", clip: "air-hockey" },
  "game:space-invaders-3d": { name: "Space Invaders 3D", icon: "\u2604\uFE0E", clip: "space-invaders-3d" },
  "game:ninja-neko": { name: "Ninja Neko", icon: "\u2605\uFE0E", clip: "ninja-neko" },
  "game:kingyo-sukui": { name: "Kingyo Sukui", icon: "\u25D0\uFE0E", clip: "kingyo-sukui" },
};
const prizeShow = (id: PrizeId) => ({ id, name: PRIZE_SHOW[id].name, icon: PRIZE_SHOW[id].icon, previewVideo: `/bonus/curtain/prize/${PRIZE_SHOW[id].clip}-demo.webm`, poster: `/bonus/curtain/prize/${PRIZE_SHOW[id].clip}-poster.jpg` });
const isPrize = (id: string | undefined): id is PrizeId => [...PRIZES, ...Object.values(TRACK_PRIZES).flat()].some((row) => row === id);
/** What a build ends with: the tutor's delivery, or a ready lesson (no forecast: the tutor did not write it). */
type MadeLesson = Omit<TutorDelivery, "bet"> & { bet?: TutorDelivery["bet"] };
const MAX_BUILD_ATTEMPTS = 2; // the tutor's page plus one repair round (Law 2: bounded)
/** A failed skill pick is tried again after this long, so a bad minute never leaves her without a next skill. */
const PICK_RETRY_MS = 10 * 60 * 1000;

export function defaultBonusDeps(): BonusRouteDeps {
  const client = new Anthropic();
  return {
    now: () => new Date(),
    loadChart: (childId) => getChildChart(childId) as unknown as Record<string, unknown>,
    loadCycle: (childId, homeworkId) => getLearningCycle(childId, homeworkId),
    deliver: (input) => runTutor({ client, ...input }),
    pickSkills: (input) => runSkillPick({ client, chart: input.chart, menu: input.menu, record: input.record, desk: input.desk }),
    makeHarder: (input) => writeHarderRound(client, TUTOR_MODEL, input),
    solveBlind: (prompts) => solveBlind(client, TUTOR_MODEL, prompts),
    grantPrize: grantBonusPrize,
    prizeReady: prizeGameInstalled,
    speak: (childId, text) => speakWithElevenLabs(childId, text),
    alertParent: (input, once) => raiseParentAlert(input, { once }),
    reviewFirst: true,
    nextLesson: (childId, subject) => makeFixIt({ childId, subject }),
    lessonBeingMade: fixItSince,
    workFinished: recordTutorWorkForFarm,
  };
}

const childParam = (req: Request) => (typeof req.params.childId === "string" ? req.params.childId.trim().toLowerCase() : "");

function day0Summary(state: BonusState, skill: BlindCheckSkill): Day0Summary | null {
  const record = state.checks.find((row) => row.checkpoint === runCheckpoint("day0", runId(state)) && row.skill === skill);
  if (!record) return null;
  // Older records carry no drill/word-problem mark on their answers: the first run's blind items give it.
  const items = generateBlindCheck({ childId: state.childId, skill, checkpoint: "day0" }).items;
  const kind = (a: CheckRecord["answers"][number]) => a.transfer ?? items.find((item) => item.id === a.itemId)?.transfer;
  const near = record.answers.filter((a) => kind(a) === "near");
  const far = record.answers.filter((a) => kind(a) === "far");
  return {
    right: record.right, total: record.total,
    nearRight: near.filter((a) => a.correct).length, nearTotal: near.length,
    farRight: far.filter((a) => a.correct).length, farTotal: far.length,
  };
}

/** The blind-check scores of the run being taught: the taught skill under this run's names, the comparison skill under the plain ones. */
export function experimentFacts(state: BonusState): ChildExperimentFacts {
  const skills = bonusSkills(state) ?? FIRST_EXPERIMENT_SKILLS;
  const scores = (skill: BlindCheckSkill, run: string): SkillScores => Object.fromEntries(
    BLIND_CHECKPOINTS.flatMap((base) => { const row = state.checks.find((check) => check.skill === skill && check.checkpoint === runCheckpoint(base, run)); return row ? [[base, row.right]] : []; }),
  );
  const finished = state.bonuses.filter((row) => row.finishedAt).length;
  const started = Math.max(finished, state.bonuses.filter((row) => row.startedAt || row.finishedAt).length);
  const costs = state.bonuses.map((row) => row.costUsd);
  return {
    childId: state.childId,
    taught: scores(skills.taught, runId(state)),
    control: skills.control ? scores(skills.control, "r1") : {},
    bonusesStarted: started,
    bonusesFinished: finished,
    blockedSessions: state.blockedSessions ?? 0,
    costPerBonusUsd: costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : 0,
  };
}

export function registerBonusRoutes(app: Express, deps: BonusRouteDeps = defaultBonusDeps()): void {
  /** When each running build began. */
  const building = new Map<string, number>();
  const notReady = new Map<string, { key: string; at: number }>();
  /** Said once per server run (the parent alert's own `once` key keeps it to one for good). */
  const said = new Set<string>();
  const root = deps.contextRoot;
  const enabled = (childId: string) => bonusEnabledFor(childId, deps.env ?? process.env);

  /** Which ask a build or a not-ready belongs to: one urgent focus (BONUS-02), a skill pick, or the lessons of one loop. */
  const askKey = (state: BonusState) => (state.focus ? `focus:${state.focus.homeworkId}:${state.focus.setAt}`
    : bonusSkills(state) ? (rescueDue(state, deps.now()) ? `rescue:${runId(state)}:${deps.now().toDateString()}` : reworkDue(state) ? `rework:${runId(state)}:${lessonVersion(state)}` : !openLesson(state) && harderDue(state, deps.now()) ? `harder:${runId(state)}:${deps.now().toDateString()}` : `lesson:${runId(state)}:${currentLoop(state)}`) : `pick:${runId(state)}`);
  const isNotReady = (childId: string, state: BonusState) => {
    const failed = notReady.get(childId);
    if (!failed || failed.key !== askKey(state)) return false;
    return !(failed.key.startsWith("pick:") && deps.now().getTime() - failed.at >= PICK_RETRY_MS);
  };

  /** Her practice-set answers on the skill of this run, from the event log (every one a first try). */
  function practiceThisRun(childId: string, state: BonusState, skill: BlindCheckSkill) {
    const rows = readBonusEvents(childId, root)
      .filter((e) => e.type === "practice_set_answer" && e.skill === skill && e.review !== true && (e.runId ?? "r1") === runId(state) && typeof e.prompt === "string")
      .map((e) => ({ question: String(e.prompt), herAnswer: String(e.response ?? ""), correct: e.correct === true }));
    return practiceFacts(skill, rows);
  }

  /** TUTOR-05 review: lines the narrator voiced for each child since this server started; read-aloud counts only these. */
  const voiced = new Map<string, Set<string>>();
  const sayKey = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, MAX_SAY_CHARS);
  const wasVoiced = (childId: string, prompt: string) => voiced.get(childId)?.has(sayKey(prompt)) === true;

  /** TUTOR-05: her chart asks for her questions to be read to her (the reading profile's existing read-aloud setting). */
  function readAloudOn(childId: string): boolean {
    try {
      const chart = deps.loadChart(childId) as { learningProfile?: { readingProfile?: { dyslexiaMode?: unknown } } };
      return chart.learningProfile?.readingProfile?.dyslexiaMode === true;
    } catch (error) {
      console.warn(` 🎮 [bonus] [read-aloud] [chart-unavailable] child=${childId} ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /** The file this door's tutor starts with, from the mind every tutor shares (contract 87). */
  const herFile = (childId: string, chart: Record<string, unknown>) => sitDown({ childId, tutor: tutorSubject("math"), model: TUTOR_MODEL, now: deps.now(), rootDir: root ? path.resolve(root, "..", "..") : undefined, child: () => chart, calendar: () => retentionCalendar(readBonusState(childId, root)) });

  async function build(childId: string): Promise<void> {
    const state = readBonusState(childId, root);
    const focus = state.focus ?? null;
    const firstBonus = focus ? !focus.meter : !state.cycle;
    let chart: Record<string, unknown> = {};
    try { chart = deps.loadChart(childId); }
    catch (error) { console.warn(` 🎮 [bonus] [tutor] [chart-unavailable] child=${childId} ${error instanceof Error ? error.message : String(error)}`); }
    const skills = bonusSkills(state);
    if (!focus && !skills) return pick(childId, chart);
    const taught = (skills ?? FIRST_EXPERIMENT_SKILLS).taught;
    let ask: TutorAsk;
    const { answers, noticed, patterns, desk } = herFile(childId, chart);
    let rescue = false;
    const rework = !focus && reworkDue(state);
    if (focus) {
      let cycle: unknown = null;
      try { cycle = deps.loadCycle?.(childId, focus.homeworkId) ?? null; }
      catch (error) { console.warn(` 🎮 [bonus] [tutor] [homework-unavailable] child=${childId} homework=${focus.homeworkId} ${error instanceof Error ? error.message : String(error)}`); }
      ask = { urgent: urgentBrief({ homeworkId: focus.homeworkId, why: focus.why, chart, cycle: cycle as Parameters<typeof urgentBrief>[0]["cycle"] }), firstBonus, desk };
    } else {
      const events = readBonusEvents(childId, root), stayed = (id: string) => lessonHistory(events, id);
      const folder = tutorFolder({
        everyAnswer: answers,
        watchedSessions: noticed,
        wholeRecordLook: patterns,
        chart, skill: taught, day0: day0Summary(state, taught),
        ownHistory: state.bonuses.map((row) => ({ bonusId: row.bonusId, ...(row.bet ? { bet: row.bet } : {}), finished: Boolean(row.finishedAt), ...(row.score ? { ownScore: row.score } : {}), ...(stayed(row.bonusId) ? { whatSheDid: stayed(row.bonusId)! } : {}), ...(row.setAsideWhy ? { putAwayBecause: row.setAsideWhy } : {}) })),
        masteryTests: masteryMisses(state),
        practice: practiceThisRun(childId, state, taught),
        classroomLessons: interventionFacts(state),
        harderRounds: playedRounds(state, events),
      });
      ask = { skill: taught, folder, firstBonus, desk };
      if (!rework && !rescueDue(state, deps.now()) && !openLesson(state) && harderDue(state, deps.now())) return harder(childId, { skill: taught, label: SKILL_LABELS[taught], folder, rounds: playedRounds(state, events), desk }, answers);
      const hard = state.practice?.sets.at(-1)?.harder;
      if (hard) ask = { ...ask, idea: hard };
      if (!rework && rescueDue(state, deps.now())) {
        rescue = true;
        writeBonusState({ ...state, rescueAskedAt: deps.now().toISOString() }, root); // before the call: one ask a day, even if it fails
        console.log(` 🎮 [bonus] [rescue] [asked] child=${childId} skill=${taught} ${state.practice?.sets.at(-1)?.harder ? "a harder round with under half right" : "two low sets in a row since her last lesson"}`);
      }
    }
    let costUsd = 0;
    type Made = { delivery: MadeLesson; attempt: number } | { delivery: null; callError?: string; notes: string[] };
    /** One ask, at most MAX_BUILD_ATTEMPTS calls in all (Law 2), whether a call failed or code refused what it made. */
    const make = async (asked: TutorAsk, problemsOf: (delivery: TutorDelivery) => string[], onRefused: (attempt: number, problems: string[]) => void): Promise<Made> => {
      let repairNotes: string[] | undefined;
      let callError: string | undefined;
      for (let attempt = 1; attempt <= MAX_BUILD_ATTEMPTS; attempt++) {
        let delivery: TutorDelivery;
        try { delivery = await deps.deliver({ ...asked, ...(repairNotes ? { repairNotes } : {}) }); }
        catch (error) {
          callError = error instanceof Error ? error.message : String(error);
          console.warn(` 🎮 [bonus] [tutor] [call-failed] child=${childId} attempt=${attempt}/${MAX_BUILD_ATTEMPTS} ${callError}`);
          continue;
        }
        callError = undefined;
        costUsd += tutorCostUsd(delivery.usage, deps.env ?? process.env);
        const problems = problemsOf(delivery);
        if (!problems.length) return { delivery, attempt };
        onRefused(attempt, problems);
        repairNotes = problems;
      }
      return { delivery: null, ...(callError ? { callError } : {}), notes: repairNotes ?? [] };
    };
    // After a very low first check or a not-yet the same call delivers a Classroom script (TUTOR-02 part 3). Code checks it; a refused script goes
    // back once; still refused, the tutor's usual page takes its place, so she is never stuck.
    let made: Made | null = null;
    if (!focus && ask.skill && classroomDue(state)) {
      const forbidden = [...checkPrompts(state, taught), ...(runId(state) === "r1" ? BLIND_CHECKPOINTS.flatMap((checkpoint) => generateBlindCheck({ childId, skill: taught, checkpoint }).items.map((item) => item.prompt)) : [])];
      // Her first Classroom lesson on a skill with an approved one: that lesson, and no call at all.
      const ready = lessonVersion(state) === 1 ? READY_LESSONS[taught] : undefined;
      const readyProblems = ready ? classroomScriptProblems(ready, { forbidden }) : [];
      if (readyProblems.length) console.warn(` 🎮 [bonus] [classroom] [ready-lesson-refused] child=${childId} skill=${taught} problems=${readyProblems.join("; ")}`);
      if (ready && !readyProblems.length) {
        console.log(` 🎮 [bonus] [classroom] [ready-lesson] child=${childId} skill=${taught} no call`);
        made = { delivery: { classroom: ready, plan: { plannedBonuses: 1, spacingDays: [0] }, usage: { inputTokens: 0, outputTokens: 0 } }, attempt: 0 };
      } else made = await make({ ...ask, classroom: true }, (delivery) => classroomScriptProblems(delivery.classroom, { forbidden }), (attempt, problems) => {
        console.warn(` 🎮 [bonus] [classroom] [script-rejected] child=${childId} attempt=${attempt}/${MAX_BUILD_ATTEMPTS} problems=${problems.join("; ")}`);
        appendBonusEvent(childId, { type: "classroom_script_rejected", runId: runId(state), loop: currentLoop(state), attempt, problems }, root);
      });
      if (!made.delivery) {
        if (made.callError) throw new Error(made.callError);
        const at = deps.now().toISOString();
        const fresh = readBonusState(childId, root);
        writeBonusState({ ...fresh, noClassroom: { runId: runId(state), loop: currentLoop(state), reason: "script-unusable", at } }, root);
        appendBonusEvent(childId, { type: "classroom_fallback", runId: runId(state), loop: currentLoop(state), reason: "script-unusable", problems: made.notes }, root);
        console.warn(` 🎮 [bonus] [classroom] [fallback] child=${childId} run=${runId(state)} loop=${currentLoop(state)} reason=script-unusable the tutor's usual page takes its place`);
        made = null;
      }
    }
    const script = made?.delivery?.classroom;
    made ??= await make(ask, (delivery) => lessonContractProblems(delivery.lessonHtml ?? ""), (attempt, problems) => {
      console.warn(` 🎮 [bonus] [tutor] [page-rejected] child=${childId} attempt=${attempt} problems=${problems.join("; ")}`);
    });
    if (!made.delivery) throw new Error(made.callError ?? `bonus_tutor_page_unusable ${made.notes.join("; ")}`);
    const { delivery, attempt } = made;
    const now = deps.now().toISOString();
    const fresh = readBonusState(childId, root);
    if (focus) {
      saveFocusLesson(childId, fresh, focus.setAt, delivery, { now, costUsd, attempt });
      return;
    }
    let next: BonusState = fresh;
    if (!fresh.cycle) {
      const { planned, spacingDays } = normalizedPlan(delivery);
      next = {
        ...fresh,
        cycle: startBonusCycle({ childId, ...cycleSkills(bonusSkills(fresh) ?? FIRST_EXPERIMENT_SKILLS), plannedBonuses: planned, prizeId: nextPrize(fresh), startedAt: now }),
        plan: { plannedBonuses: planned, spacingDays, why: delivery.bet?.why ?? script?.cause ?? "", ...(delivery.bet ? { expectedScore: delivery.bet.expectedScore } : {}), decidedAt: now },
      };
    }
    // A rescue or a lesson made again is one more lesson in the plan, right after the last one: it lights its own bar and the plan's next lesson keeps its gap.
    if ((rescue || rework) && next.cycle && next.plan) {
      const place = next.cycle.finished.length;
      const days = [...next.plan.spacingDays];
      days.splice(place, 0, days[place - 1] ?? days[place] ?? 0);
      next = { ...next, cycle: { ...next.cycle, plannedBonuses: next.cycle.plannedBonuses + 1 }, plan: { ...next.plan, plannedBonuses: next.plan.plannedBonuses + 1, spacingDays: days } };
    }
    const bonusId = `b${next.bonuses.length + 1}`;
    // A Classroom lesson is kept as its checked steps, with one intervention record; a page is kept as the page.
    const record = script ? startIntervention(fresh, { bonusId, cause: script.cause, approach: script.approach, builtAt: now, costUsd }) : null;
    if (script) writeClassroomScript(childId, bonusId, script, root);
    else writeLesson(childId, bonusId, delivery.lessonHtml!, root);
    const missing = script ? [] : lessonWishes(delivery.lessonHtml!);
    if (missing.length) console.warn(` 🎮 [bonus] [tutor] [page-lacks] child=${childId} bonus=${bonusId} ${missing.join("; ")}`);
    next = {
      ...next, bonuses: [...next.bonuses, { bonusId, builtAt: now, startedAt: null, finishedAt: null, costUsd, ...(delivery.bet ? { bet: delivery.bet } : {}), ...(rescue ? { rescue: true } : {}), ...(rework ? { rework: true } : {}), ...(script ? { kind: "classroom" as const } : {}) }],
      ...(record ? { interventions: [...(next.interventions ?? []), record] } : {}),
    };
    writeBonusState(next, root);
    appendBonusEvent(childId, { type: "bonus_built", bonusId, attempts: attempt, costUsd, bet: delivery.bet, ...(firstBonus ? { plan: next.plan } : {}), ...(record ? { kind: "classroom", runId: record.runId, loop: record.loop, cause: record.cause, approach: record.approach, testBefore: record.testBefore } : {}) }, root);
    console.log(script ? ` 🎮 [bonus] [classroom] [ready] child=${childId} bonus=${bonusId} run=${record!.runId} loop=${record!.loop} steps=${script.steps.length}` : ` 🎮 [bonus] [tutor] [ready] child=${childId} bonus=${bonusId}`);
    notReady.delete(childId);
  }

  /** Contract 94: her next harder round. One repair, then her ordinary rounds go on until tomorrow. */
  async function harder(childId: string, asked: HarderAsk, answers: readonly string[]): Promise<void> {
    if (!deps.makeHarder || !deps.solveBlind) throw new Error("bonus_harder_round_unavailable");
    const before = readBonusState(childId, root), run = runId(before);
    const met = new Set([...answers.map((line) => line.split(" | ")[0]!), ...Object.values(before.practice?.prompts ?? {}).flat()]);
    let costUsd = 0, repairNotes: string[] | undefined, problem = "";
    for (let attempt = 1; attempt <= MAX_BUILD_ATTEMPTS; attempt++) {
      try {
        const got = await deps.makeHarder({ ...asked, ...(repairNotes ? { repairNotes } : {}) });
        costUsd += tutorCostUsd(got.usage, deps.env ?? process.env);
        const read = await deps.solveBlind(got.questions.map((row) => row.prompt));
        costUsd += tutorCostUsd(read.usage, deps.env ?? process.env);
        const { kept, dropped } = keptQuestions(got.questions, read.answers, met);
        for (const why of dropped) console.warn(` 🎮 [harder] [question] [dropped] child=${childId} ${why}`);
        if (kept.length < HARDER_QUESTIONS) { repairNotes = dropped; problem = `bonus_harder_round_unusable kept=${kept.length}/${HARDER_QUESTIONS}`; continue; }
        const fresh = readBonusState(childId, root), madeAt = deps.now().toISOString();
        if (runId(fresh) !== run || !harderDue(fresh, deps.now())) { console.warn(` 🎮 [harder] [round] [discarded] child=${childId} reason=changed_while_making`); return; }
        const id = `h${(fresh.harder?.length ?? 0) + 1}`, { idea, why, aheadOfGrade, expectedRight } = got;
        writeBonusState({ ...fresh, harder: [...(fresh.harder ?? []), { id, runId: run, madeAt, idea, why, aheadOfGrade, expectedRight, costUsd, questions: kept.slice(0, HARDER_QUESTIONS) }] }, root);
        appendBonusEvent(childId, { type: "harder_round_made", roundId: id, runId: run, after: asked.skill, idea, why, aheadOfGrade, expectedRight, dropped: dropped.length, attempts: attempt, costUsd }, root);
        console.log(` 🎮 [harder] [round] [ready] child=${childId} round=${id} idea="${idea}" ahead_of_grade=${aheadOfGrade} expected=${expectedRight}/${HARDER_QUESTIONS} dropped=${dropped.length} cost=$${costUsd.toFixed(2)}`);
        notReady.delete(childId);
        return;
      } catch (error) {
        problem = error instanceof Error ? error.message : String(error);
        console.warn(` 🎮 [harder] [round] [call-failed] child=${childId} attempt=${attempt}/${MAX_BUILD_ATTEMPTS} ${problem}`);
      }
    }
    throw new Error(problem);
  }

  /**
   * BONUS-03: the tutor picks her skills from the menu. Her first pick is both skills; every later one (TUTOR-02: after a
   * pass or 3 not-yets) is only the skill to teach, with the same comparison skill. Code checks the pick against the
   * menus; one retry, then not ready (thrown). Never a silent fallback to the first experiment's skills.
   */
  async function pick(childId: string, chart: Record<string, unknown>): Promise<void> {
    const before = readBonusState(childId, root);
    // Off her menu: a skill that used all its loops, and a passed skill that has not missed a check.
    const menu = tutorMenu(before);
    if (!menu.length) return; // nothing left to teach: the view says so, and no call is made
    // She got almost nothing right on a skill nobody has taught her, and an approved lesson is waiting: teach that, no call.
    const pickedAt = deps.now().toISOString();
    const waiting = waitingLesson(before, Object.keys(READY_LESSONS) as BlindCheckSkill[], pickedAt);
    if (waiting) {
      const why = `Her first check on it was ${waiting.check.right} of ${waiting.check.total}, it has not been taught, and an approved Classroom lesson is ready.`;
      writeBonusState(withPick(before, { taught: waiting.skill, why, pickedAt }), root);
      appendBonusEvent(childId, { type: "skills_picked", by: "very-low-first-check", runId: runId(before), taught: waiting.skill, why, costUsd: 0, attempts: 0 }, root);
      console.log(` 🎮 [bonus] [skills] [very-low-first-check] child=${childId} run=${runId(before)} taught=${waiting.skill} check=${waiting.check.right}/${waiting.check.total}`);
      return;
    }
    if (!deps.pickSkills) throw new Error("bonus_skill_pick_unavailable");
    const { answers: answered, desk } = herFile(childId, chart);
    let problem = "";
    for (let attempt = 1; attempt <= MAX_BUILD_ATTEMPTS; attempt++) {
      let got: SkillPickDelivery;
      try { got = await deps.pickSkills({ childId, chart, menu, record: { ...tutorRecord(before), ...(answered.length ? { everyAnswerSheGave: answered } : {}) }, desk }); }
      catch (error) {
        problem = error instanceof Error ? error.message : String(error);
        console.warn(` 🎮 [bonus] [skills] [call-failed] child=${childId} attempt=${attempt}/${MAX_BUILD_ATTEMPTS} ${problem}`);
        continue;
      }
      const taught = (menu as readonly string[]).includes(got.taught) ? got.taught as BlindCheckSkill : null;
      if (!taught) {
        problem = `bonus_skill_pick_invalid taught=${got.taught}`;
        console.warn(` 🎮 [bonus] [skills] [rejected] child=${childId} attempt=${attempt}/${MAX_BUILD_ATTEMPTS} ${problem}`);
        continue;
      }
      const costUsd = tutorCostUsd(got.usage, deps.env ?? process.env);
      const pickedAt = deps.now().toISOString();
      const fresh = readBonusState(childId, root);
      if (bonusSkills(fresh)) return; // picked or started meanwhile: keep what is there
      writeBonusState(withPick(fresh, { taught, why: got.why, pickedAt }), root);
      appendBonusEvent(childId, { type: "skills_picked", runId: runId(fresh), taught, why: got.why, costUsd, attempts: attempt }, root);
      console.log(` 🎮 [bonus] [skills] [picked] child=${childId} run=${runId(fresh)} taught=${taught} cost=$${costUsd.toFixed(2)}`);
      notReady.delete(childId);
      return;
    }
    throw new Error(problem || "bonus_skill_pick_failed");
  }

  /** The tutor's lesson count and days, clamped to what the meter supports. */
  function normalizedPlan(delivery: Pick<TutorDelivery, "plan">): { planned: number; spacingDays: number[] } {
    const planned = delivery.plan!.plannedBonuses;
    const raw = delivery.plan!.spacingDays.slice(0, planned).map((d) => Math.max(0, Math.min(30, Math.round(d))));
    while (raw.length < planned) raw.push(raw[raw.length - 1] ?? 0);
    return { planned, spacingDays: [...raw].sort((a, b) => a - b) };
  }

  /** An urgent lesson goes into the focus record only; the experiment's cycle, plan and lessons are never touched. */
  function saveFocusLesson(childId: string, fresh: BonusState, setAt: string, delivery: MadeLesson, info: { now: string; costUsd: number; attempt: number }): void {
    if (!fresh.focus || fresh.focus.setAt !== setAt) {
      console.warn(` 🎮 [bonus] [tutor] [discarded] child=${childId} reason=focus_changed_while_building`);
      return;
    }
    let focus = fresh.focus;
    if (!focus.meter) {
      const { planned, spacingDays } = normalizedPlan(delivery);
      focus = { ...focus, meter: { plannedBonuses: planned, prizeId: nextPrize(fresh), startedAt: info.now, spacingDays, finished: [] } };
    }
    const bonusId = nextFocusLessonId(fresh);
    writeLesson(childId, bonusId, delivery.lessonHtml!, root);
    focus = { ...focus, lessons: [...focus.lessons, { bonusId, builtAt: info.now, startedAt: null, finishedAt: null, costUsd: info.costUsd, bet: delivery.bet }] };
    writeBonusState({ ...fresh, focus }, root);
    appendBonusEvent(childId, { type: "bonus_built", bonusId, focus: "urgent", homeworkId: focus.homeworkId, attempts: info.attempt, costUsd: info.costUsd, bet: delivery.bet, meter: focus.meter }, root);
    console.log(` 🎮 [bonus] [tutor] [ready] child=${childId} bonus=${bonusId} focus=urgent homework=${focus.homeworkId}`);
    notReady.delete(childId);
  }

  function kick(childId: string, state: BonusState): void {
    if (building.has(childId) || isNotReady(childId, state)) return;
    const key = askKey(state);
    console.log(` 🎮 [bonus] [tutor] [building] child=${childId}${state.focus ? ` focus=urgent homework=${state.focus.homeworkId}` : ""}`);
    building.set(childId, deps.now().getTime());
    void build(childId)
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        notReady.set(childId, { key, at: deps.now().getTime() });
        console.error(` 🎮 [bonus] [tutor] [not-ready] child=${childId} ask=${key} ${reason}`);
        if (bonusSkills(state)) console.log(` 🎮 [bonus] [door] [rounds-open-again] child=${childId} reason=lesson-not-made`);
        try {
          appendBonusEvent(childId, { type: "bonus_not_ready", ask: key, reason }, root);
          // No lesson can be built for this loop (the attempts are used up): practice may light its last bar (TUTOR-02).
          const fresh = readBonusState(childId, root);
          if (key.startsWith("lesson:") && askKey(fresh) === key) {
            writeBonusState({ ...fresh, noLesson: { runId: runId(fresh), loop: currentLoop(fresh), at: deps.now().toISOString() } }, root);
            console.log(` 🎮 [bonus] [lesson] [none-this-loop] child=${childId} run=${runId(fresh)} loop=${currentLoop(fresh)} practice may light the last bar`);
          }
        }
        catch (logError) { console.error(" 🎮 [bonus] [event] [failed]", logError); }
      })
      .finally(() => building.delete(childId));
  }

  /**
   * Contract 91: a lesson on her skill comes before another round of it. "making": it is being made now. "ready": the
   * lesson a hard round (or a lesson that did not teach) brought waits for her. What decides that a lesson is made is
   * unchanged (bonusPhase); this only keeps her from doing the same round meanwhile.
   */
  function lessonComing(childId: string, state: BonusState): "making" | "ready" | null {
    const now = deps.now(), since = building.get(childId);
    if (since !== undefined) {
      if (stillMaking(since, now)) return "making";
      if (!said.has(`late:${childId}:${since}`)) { said.add(`late:${childId}:${since}`); console.warn(` 🎮 [bonus] [door] [rounds-open-again] child=${childId} reason=lesson-late minutes=${Math.round((now.getTime() - since) / 60_000)}`); }
    }
    const open = openLesson(state);
    // Opened on an earlier day and never finished: its page may be broken, so it holds nothing any more (as lessonOwed).
    return open && (open.rescue || open.rework) && !(open.startedAt && localDay(new Date(open.startedAt)) < localDay(now)) ? "ready" : null;
  }
  /** Only rounds of the skill the lesson is on: a short review of a passed skill goes on. */
  const roundsWait = (childId: string, state: BonusState) => Boolean(bonusSkills(state) && lessonComing(childId, state));

  /** Never for an urgent homework focus, nor after a hard round (contract 91: her door is closed until it is made). */
  const waitsForLook = (childId: string, state: BonusState) => Boolean(deps.reviewFirst && !state.focus && !rescueDue(state, deps.now()) && !building.has(childId) && reviewOwed(readBonusEvents(childId, root), deps.now()));

  const owns = (state: BonusState, prizeId: string) => Boolean(state.prizes?.[prizeId]);
  /** Her 5 bars; unlocked = she already owns the prize (it is won only by passing its test, never by a full meter). */
  const meterOf = (state: BonusState) => prizeMeter(state, deps.now(), owns(state, nextPrize(state)));

  /** With no next prize ready her stage shows the one she already won and promises nothing new: the owner hears once. */
  function noNextPrize(childId: string, state: BonusState): void {
    const last = nextPrize(state);
    if (!owns(state, last) || said.has(`prize:${childId}`)) return;
    said.add(`prize:${childId}`);
    console.log(` 🎮 [bonus] [prize] [no-next-prize] child=${childId} owned=${last}`);
    if (!deps.alertParent) { console.warn(` 🎮 [bonus] [parent-alert] [unavailable] child=${childId} kind=tutor_door_no_next_prize`); return; }
    const alert = { childId, kind: "tutor_door_no_next_prize", text: `${childId} already won ${PRIZE_SHOW[last].name} and no next prize is ready. Her tutor door sleeps until there is a new prize (it still opens for her short reviews, her day-30 and day-60 checks, and urgent homework help). Add the next prize game when you can.` };
    void deps.alertParent(alert, `tutor_door_no_next_prize:${last}`)
      .catch((error: unknown) => console.error(` 🎮 [bonus] [parent-alert] [failed] child=${childId}`, error));
  }

  /** peek: only to know the door's light (her pet farm waits for it); nothing is granted, said or built. */
  function view(childId: string, peek = false) {
    const saved = readBonusState(childId, root), state = peek ? saved : grantWaitingPrize(childId, saved);
    if (!peek) noNextPrize(childId, state);
    const owed = Object.entries(state.prizes ?? {}).find(([, row]) => !row.ceremonyAt)?.[0];
    // TUTOR-02: always 5 bars (finished sets + finished lessons). An urgent focus keeps its own bars; no lesson wins the prize.
    const meter = state.focus
      ? { ...(state.focus.meter ? meterView(state.focus.meter) : { filled: 0, total: 0 }), unlocked: owns(state, state.focus.meter?.prizeId ?? nextPrize(state)) }
      : meterOf(state);
    const phase = bonusPhase(state, deps.now());
    // Practice goes on meanwhile, except after a hard round. The look's end starts the build; so does her next visit once the wait is over.
    if (phase.phase === "needs-tutor" && !isNotReady(childId, state) && !waitsForLook(childId, state) && !peek) kick(childId, state);
    const making = lessonComing(childId, state) === "making", mayPractise = practiceOpen(state, deps.now()), practice = mayPractise && !roundsWait(childId, state);
    const { again, ...light } = !state.focus && mayPractise ? lightOff(mathStars(state, deps.now()), deps.now()) : {} as Partial<ReturnType<typeof lightOff>>;
    const off = { ...light, ...(again && practice ? { again } : {}) };
    // TUTOR-04: five stars or a won prize: the door rests, so a lesson that is ready waits too.
    const resting = again || prizeLocked(state) || testWait(state, deps.now()) === "tomorrow";
    const waiting = state.focus || resting ? undefined : openLesson(state);
    const base = {
      enabled: true, meter, prize: prizeShow(nextPrize(state)), practice, urgent: Boolean(state.focus), showSeen: showSeen(state, nextPrize(state)),
      // A lesson that is ready (or that she left) is offered whatever else is due; it never blocks practice.
      readyLesson: waiting ? { bonusId: waiting.bonusId, lessonUrl: `/api/bonus/${childId}/lesson/${waiting.bonusId}`, ...(waiting.kind ? { kind: waiting.kind } : {}) } : null,
      ...(owed ? { prizeCeremony: true, prizeCeremonyId: owed, ...(isPrize(owed) ? { ceremonyPrize: prizeShow(owed) } : {}) } : {}),
    };
    // The door glows whenever there is something for her to do, and practice is something to do.
    const withDoor = <T extends { phase: string }>(out: T) => ({ ...out, door: practice ? { state: "glowing" as const } : tutorDoorView(out as Parameters<typeof tutorDoorView>[0]), ...(out.phase === "check" ? {} : off) });
    if (making && !resting) return withDoor({ ...base, phase: "building" as const });
    if (!state.focus && !prizeLocked(state) && !bonusSkills(state) && phase.phase !== "needs-tutor" && phase.phase !== "check" && !said.has(`none-left:${childId}`)) {
      said.add(`none-left:${childId}`);
      console.log(` 🎮 [bonus] [skills] [none-left] child=${childId} run=${runId(state)} no skill is left to pick; her door rests until a check on a passed skill is due`);
    }
    if (phase.phase === "needs-tutor") return withDoor({ ...base, phase: making ? "building" as const : "not-ready" as const });
    if (phase.phase === "check") {
      const { items } = writeCheck(state, phase.skill, phase.checkpoint);
      const partial = state.partial?.checkpoint === phase.checkpoint && state.partial.skill === phase.skill ? state.partial : null;
      return withDoor({ ...base, ...phase, items: items.map(({ id, prompt, transfer }) => ({ id, prompt, transfer })), answered: partial?.answers.map((a) => a.itemId) ?? [], ...(readAloudOn(childId) ? { readAloud: true } : {}) });
    }
    if (phase.phase === "lesson-check") {
      // The six questions right after her Classroom lesson, shown like any check; the answers and which way each is asked stay here.
      const row = lessonCheckOpen(state)!;
      return withDoor({ ...base, phase: "check" as const, lessonCheck: true, checkpoint: `after-${row.bonusId}`, skill: row.skill, items: row.proof!.items.map(({ id, prompt }) => ({ id, prompt, transfer: "far" as const })), answered: row.proof!.answers.map((a) => a.itemId), ...(readAloudOn(childId) ? { readAloud: true } : {}) });
    }
    if (phase.phase === "transfer-check") {
      // Shown and answered exactly like a blind check; the answers stay on the server.
      const record = state.focus!.transferChecks!.find((row) => row.checkId === phase.checkId)!;
      return withDoor({ ...base, phase: "check" as const, transferCheck: true, checkpoint: record.checkId, skill: record.skill, items: record.items.map(({ id, prompt, transfer }) => ({ id, prompt, transfer })), answered: record.answers.map((a) => a.itemId), ...(readAloudOn(childId) ? { readAloud: true } : {}) });
    }
    if (phase.phase === "ready") return withDoor({ ...base, ...phase, lessonUrl: `/api/bonus/${childId}/lesson/${phase.bonusId}` });
    return withDoor({ ...base, ...phase });
  }

  app.get("/api/bonus/:childId", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.json({ enabled: false });
    try { res.json(view(childId)); }
    catch (error) {
      console.error(` 🎮 [bonus] [view] [failed] child=${childId}`, error);
      res.status(500).json({ enabled: true, phase: "not-ready", error: error instanceof Error ? error.message : String(error) });
    }
  });

  /** Her score sheet when a check ends (human catch 12/19): each question, her answer, right or wrong; never the right answer. */
  const scoreSheet = (record: CheckRecord) => record.answers.map((a) => ({ prompt: a.prompt, response: a.response, correct: a.correct }));

  // One answer at a time, saved as she gives it; the check is graded once every item has an answer.
  app.post("/api/bonus/:childId/answer", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const body = (req.body ?? {}) as { checkpoint?: string; skill?: string; itemId?: string; response?: string; readAloud?: unknown };
    const state = readBonusState(childId, root);
    if (state.focus) return answerTransfer(childId, state, body, res);
    const phase = bonusPhase(state, deps.now());
    if (phase.phase === "lesson-check") return answerSix(childId, state, body, res);
    if (phase.phase !== "check" || phase.checkpoint !== body.checkpoint || phase.skill !== body.skill) {
      return res.status(409).json({ error: "bonus_check_not_due", due: phase });
    }
    const { checkpoint, skill } = phase;
    const written = writeCheck(state, skill, checkpoint);
    const items = written.items;
    const itemId = String(body.itemId ?? "");
    if (!items.some((item) => item.id === itemId)) return res.status(400).json({ error: "bonus_check_bad_item" });
    const now = deps.now().toISOString();
    const earlier = state.partial?.checkpoint === checkpoint && state.partial.skill === skill ? state.partial.answers : [];
    // Whether the narrator read this question to her is kept only for a child whose chart asks for read-aloud.
    // TUTOR-05 review: the page's word is not enough; the narrator must have voiced this very question for her.
    const prompt = items.find((item) => item.id === itemId)!.prompt;
    const heard = readAloudOn(childId) ? { readAloud: body.readAloud === true && wasVoiced(childId, prompt) } : {};
    const answers = [...earlier.filter((a) => a.itemId !== itemId), { itemId, response: String(body.response ?? ""), answeredAt: now, prompt, ...heard }];
    if (answers.length < items.length) {
      writeBonusState({ ...state, partial: { checkpoint, skill, answers } }, root);
      console.log(` 🎮 [bonus] [answer] [saved] child=${childId} ${checkpoint} ${skill} ${answers.length}/${items.length}`);
      return res.json({ saved: true, finished: false, answered: answers.length, total: items.length });
    }
    const given = new Map(answers.map((a) => [a.itemId, a]));
    const graded = items.map((item) => {
      const a = given.get(item.id)!;
      return { itemId: item.id, prompt: item.prompt, transfer: item.transfer, response: a.response, correct: gradeBlindAnswer(item, a.response), answeredAt: a.answeredAt, ...(typeof a.readAloud === "boolean" ? { readAloud: a.readAloud } : {}) };
    });
    // Same-fact reuse (a small skill ran out of new facts) is counted on its own; a repeat of a question she missed is an error.
    const reuse = { ...(written.reused ? { reusedFacts: written.reused } : {}), ...(written.repeated ? { repeatedMissed: written.repeated } : {}) };
    if (written.reused) console.warn(` 🎮 [bonus] [check] [reused-facts] child=${childId} ${checkpoint} ${skill} reused=${written.reused}`);
    if (written.repeated) console.error(` 🎮 [bonus] [check] [repeated-missed-question] child=${childId} ${checkpoint} ${skill} repeated=${written.repeated}`);
    // The run is in the check's own name (plain names are the first run's, and the comparison skill's in every run).
    const record: CheckRecord = { skill, checkpoint, runId: checkpoint.split("@")[1]?.split(".")[0] ?? "r1", right: graded.filter((a) => a.correct).length, total: items.length, takenAt: now, answers: graded, ...scoreCheck(graded), ...reuse };
    if (isMasteryCheckpoint(checkpoint)) return gradeMastery(childId, state, record, res);
    // A day-30 or day-60 check on a passed skill decides its retention: held, mastered, or missed (reviews start again).
    const settled = settleRetentionCheck({ ...state, partial: null, checks: [...state.checks, record] }, record, deps.now());
    writeBonusState(settled?.state ?? { ...state, partial: null, checks: [...state.checks, record] }, root);
    appendBonusEvent(childId, { type: "check_taken", skill, checkpoint, right: record.right, total: record.total, nearRight: record.nearRight, farRight: record.farRight, ...reuse, ...readAloudCount(record), ...(settled ? { retention: settled.result, runId: settled.row.runId, round: settled.row.round } : {}) }, root);
    console.log(` 🎮 [bonus] [check] [graded] child=${childId} ${checkpoint} ${skill} ${record.right}/${record.total}`);
    if (settled) console.log(` 🎮 [retention] [${settled.result}] child=${childId} skill=${skill} run=${settled.row.runId} round=${settled.row.round}${settled.result === "missed" ? ` reviews start again, next in ${settled.row.waitDays} days` : ""}`);
    res.json({ saved: true, finished: true, right: record.right, total: record.total, sheet: scoreSheet(record) });
  });

  /**
   * Her mastery test is graded and the loop closes. A pass is the only thing that wins the prize (granted once, as always),
   * moves the skill to its own retention record and starts the next run; not yet resets her bars for the tutor's new plan.
   * Her screen gets the outcome only, never a score. `unlocked` = the prize was granted just now; `owned` = it is hers.
   */
  function gradeMastery(childId: string, state: BonusState, record: CheckRecord, res: Response) {
    const graded = closeLoop(state, record, deps.now());
    const loop = graded.state.loops![graded.state.loops!.length - 1]!;
    const run = loop.runId!;
    // A Classroom lesson of this loop gets this test as its "test after" (its intervention record), by id and score.
    const closed = { ...graded, state: withTestAfter(state, graded.state, loop) };
    writeBonusState(closed.state, root);
    for (const row of closed.state.interventions ?? []) {
      if (row.runId !== run || row.loop !== loop.loop || !row.testAfter) continue;
      appendBonusEvent(childId, { type: "classroom_lesson_outcome", bonusId: row.bonusId, runId: run, loop: row.loop, skill: row.skill, testBefore: row.testBefore, testAfter: row.testAfter, practiceSetsBetweenTests: row.practiceSetsBetweenTests, otherLessonsBetweenTests: row.otherLessonsBetweenTests }, root);
      console.log(` 🎮 [bonus] [classroom] [test-after] child=${childId} bonus=${row.bonusId} before=${row.testBefore.right}/${row.testBefore.total} after=${row.testAfter.right}/${row.testAfter.total} sets_between=${row.practiceSetsBetweenTests} other_lessons=${row.otherLessonsBetweenTests?.length ?? 0} (a sign, not proof)`);
    }
    appendBonusEvent(childId, { type: "mastery_test_graded", runId: run, skill: record.skill, loop: loop.loop, outcome: closed.outcome, ...(loop.sameDay ? { sameDay: true } : {}), ...loop.test, ...readAloudCount(record), bets: loop.bets }, root);
    console.log(` 🎮 [bonus] [mastery] [${closed.outcome}] child=${childId} run=${run} skill=${record.skill} loop=${loop.loop} right=${record.right}/${record.total} word=${loop.test.farRight}/${loop.test.farTotal}${loop.sameDay ? " same-day=owner-opened" : ""}`);
    if (closed.outcome === "passed") {
      // The prize she was playing for; a plan made before she won that one plays for the next.
      const promised = state.cycle?.prizeId;
      const prizeId = isPrize(promised) && !owns(state, promised) ? promised : nextPrize(state);
      const unlocked = settlePrize(childId, prizeId, { via: "mastery_test", runId: run, skill: record.skill, loop: loop.loop });
      appendBonusEvent(childId, { type: "tutor_run_ended", runId: run, skill: record.skill, outcome: "passed", nextRun: runId(closed.state) }, root);
      console.log(` 🎮 [bonus] [run] [passed] child=${childId} run=${run} skill=${record.skill} retention=started next_run=${runId(closed.state)}`);
      return res.json({ saved: true, finished: true, outcome: "passed", unlocked, owned: owns(readBonusState(childId, root), prizeId), prize: prizeShow(prizeId), sheet: scoreSheet(record) });
    }
    appendBonusEvent(childId, { type: "tutor_loop_reset", runId: run, skill: record.skill, loop: loop.loop, exhausted: closed.exhausted, ...(closed.exhausted ? { nextRun: runId(closed.state) } : {}) }, root);
    console.log(` 🎮 [bonus] [loop] [${closed.exhausted ? "skill-exhausted" : "reset"}] child=${childId} run=${run} skill=${record.skill} loop=${loop.loop}`);
    if (closed.exhausted) {
      const alert = { childId, kind: "tutor_door_loops", text: `${childId}'s tutor taught ${record.skill} for ${loop.loop} loops without a pass on the mastery test, so the tutor is picking a different skill. You may want to look at ${record.skill} with her.` };
      if (!deps.alertParent) console.warn(` 🎮 [bonus] [parent-alert] [unavailable] child=${childId} kind=tutor_door_loops`);
      else void deps.alertParent(alert, `tutor_door_loops:${record.skill}${run === "r1" ? "" : `:${run}`}`)
        .catch((error: unknown) => console.error(` 🎮 [bonus] [parent-alert] [failed] child=${childId}`, error));
    }
    return res.json({ saved: true, finished: true, outcome: "not-yet", sheet: scoreSheet(record) });
  }

  // TUTOR-01: she opened the tutor door; whether her homework doors were all locked then is the 30-day check's question.
  app.post("/api/bonus/:childId/door-opened", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    try {
      appendBonusEvent(childId, { type: "tutor_door_opened", homeworkLocked: (req.body ?? {}).homeworkLocked === true }, root);
      res.json({ ok: true });
    } catch (error) {
      console.error(` 🎮 [bonus] [door] [record-failed] child=${childId}`, error);
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post("/api/bonus/:childId/start", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const bonusId = String((req.body ?? {}).bonusId ?? "");
    const state = readBonusState(childId, root);
    const focusRow = state.focus?.lessons.find((b) => b.bonusId === bonusId);
    if (state.focus && focusRow) {
      if (!focusRow.startedAt) {
        const lessons = state.focus.lessons.map((b) => (b.bonusId === bonusId ? { ...b, startedAt: deps.now().toISOString() } : b));
        writeBonusState({ ...state, focus: { ...state.focus, lessons } }, root);
        appendBonusEvent(childId, { type: "bonus_started", bonusId, focus: "urgent", homeworkId: state.focus.homeworkId }, root);
      }
      return res.json({ ok: true });
    }
    const row = state.bonuses.find((b) => b.bonusId === bonusId);
    if (!row) return res.status(404).json({ error: "bonus_missing" });
    if (!row.startedAt) {
      writeBonusState({ ...state, bonuses: state.bonuses.map((b) => (b.bonusId === bonusId ? { ...b, startedAt: deps.now().toISOString() } : b)) }, root);
      appendBonusEvent(childId, { type: "bonus_started", bonusId }, root);
    } else appendBonusEvent(childId, { type: "bonus_opened", bonusId, resumed: readPlace(childId, bonusId, root) !== null }, root);
    res.json({ ok: true });
  });

  app.post("/api/bonus/:childId/left", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    if (!enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    appendBonusEvent(childId, leftRow(childId, req.body, deps.now()), root);
    return res.json({ ok: true });
  });

  app.post("/api/bonus/:childId/finish", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const body = (req.body ?? {}) as { bonusId?: string; right?: number; total?: number };
    const state = readBonusState(childId, root);
    const focusRow = state.focus?.lessons.find((b) => b.bonusId === body.bonusId);
    if (state.focus?.meter && focusRow) return finishUrgent(childId, state, focusRow.bonusId, body, res);
    const row = state.bonuses.find((b) => b.bonusId === body.bonusId);
    if (!row || !state.cycle) return res.status(404).json({ error: "bonus_missing" });
    // TUTOR-02: a finished lesson lights one of her 5 bars; a full meter opens the test on a later day; only a pass unlocks the prize.
    const before = meterOf(state);
    if (row.finishedAt || row.setAsideAt) return res.json({ before, meter: before, unlocked: false });
    const now = deps.now().toISOString();
    const score = { right: Math.max(0, Number(body.right) || 0), total: Math.max(0, Number(body.total) || 0) };
    const cycle = finishBonus(state.cycle, { bonusId: row.bonusId, finishedAt: now, score });
    const after = interventionFinished({ ...state, cycle, bonuses: state.bonuses.map((b) => (b.bonusId === row.bonusId ? { ...b, startedAt: b.startedAt ?? now, finishedAt: now, score } : b)) }, row.bonusId, now, score);
    const judged = row.kind === "classroom" ? withSixQuestions(childId, after, row.bonusId) : after;
    writeBonusState(judged, root);
    const meter = meterOf(judged);
    appendBonusEvent(childId, { type: "bonus_finished", bonusId: row.bonusId, ownScore: score, meter, ...(row.kind ? { kind: row.kind } : {}) }, root);
    console.log(` 🎮 [bonus] [lesson] [finished] child=${childId} bonus=${row.bonusId} meter=${meter.filled}/${meter.total} test=${testWait(judged, deps.now()) ?? "meter-not-full"}`);
    deps.workFinished?.(childId, "math", deps.now());
    res.json({ before, meter, unlocked: false });
  });

  /** Her finished Classroom lesson gets its six questions. If they cannot be made the lesson still counts, and stays "not measured". */
  function withSixQuestions(childId: string, state: BonusState, bonusId: string): BonusState {
    try {
      const next = withLessonCheck(state, bonusId, readClassroomScript(childId, bonusId, root).steps);
      const made = lessonCheckOpen(next);
      console.log(made ? ` 🎮 [bonus] [lesson-check] [ready] child=${childId} bonus=${bonusId} items=${made.proof!.items.length}`
        : ` 🎮 [bonus] [lesson-check] [none] child=${childId} bonus=${bonusId} this skill has no different-way questions yet`);
      return next;
    } catch (error) {
      console.error(` 🎮 [bonus] [lesson-check] [not-made] child=${childId} bonus=${bonusId}`, error);
      return state;
    }
  }

  // TUTOR-02: her practice set. Opens the one she left (she keeps her place) or starts a new one. The answers stay here.
  app.post("/api/bonus/:childId/set", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    try {
      const state = readBonusState(childId, root);
      if (!practiceOpen(state, deps.now())) return res.status(409).json({ error: "bonus_practice_closed" });
      if (roundsWait(childId, state)) { console.log(` 🎮 [practice] [set] [lesson-first] child=${childId}`); return res.status(409).json({ error: "bonus_practice_lesson_first" }); }
      const opened = openSet(state, deps.now());
      const open = opened.state.practice!.open!;
      if (opened.started) {
        writeBonusState(opened.state, root);
        console.log(` 🎮 [practice] [set] [started] child=${childId} set=${open.setId} skill=${open.skill}${open.review ? ` review=${open.review.id} review_skill=${open.review.skill}` : ""} lesson_being_made=${building.has(childId) ? "yes" : "no"}`);
        try { appendBonusEvent(childId, { type: "practice_set_started", at: deps.now().toISOString(), setId: open.setId, skill: open.skill, lessonBeingMade: building.has(childId) }, root); }
        catch (error) { console.error(" 🎮 [practice] [set] [record-failed]", error); }
      }
      res.json({ set: setView(open), meter: meterOf(opened.state) });
    } catch (error) {
      console.error(` 🎮 [practice] [set] [failed] child=${childId}`, error);
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  // One practice answer: graded here and saved before the reply carries the next question. A failed save sends no next
  // question, so she stays where she is and can try again. The same answer sent twice never lights a second bar.
  app.post("/api/bonus/:childId/set/answer", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const body = (req.body ?? {}) as { setId?: unknown; itemId?: unknown; response?: unknown };
    try {
      const state = readBonusState(childId, root);
      const out = answerSet(state, { setId: String(body.setId ?? ""), itemId: String(body.itemId ?? ""), response: typeof body.response === "string" ? body.response : "" }, deps.now());
      if (!out.ok) return res.status(out.status).json({ error: out.error });
      // A repeat of an answer already saved is answered from the record; a new one needs practice to be open.
      if (out.changed && !practiceOpen(state, deps.now())) return res.status(409).json({ error: "bonus_practice_closed" });
      if (out.changed) {
        writeBonusState(out.state, root);
        // Each practice answer is kept as practice (never a check): the question, what she wrote, right or wrong.
        const set = state.practice?.open;
        const asked = set?.items.find((item) => item.id === body.itemId);
        try { appendBonusEvent(childId, { type: "practice_set_answer", provenance: "practice", source: "practice-set", runId: runId(state), setId: body.setId, itemId: body.itemId, skill: asked?.review ? set?.review?.skill : set?.harder ? `harder: ${set.harder.idea}` : set?.skill, ...(asked?.review ? { review: true, reviewId: set?.review?.id } : {}), transfer: asked?.transfer, prompt: asked?.prompt, response: String(body.response).trim().slice(0, 20), correct: out.correct }, root); }
        catch (error) { console.error(` 🎮 [practice] [event] [failed] child=${childId}`, error); }
      }
      const meter = meterOf(out.state);
      if (!out.finished) {
        if (out.changed) console.log(` 🎮 [practice] [answer] [saved] child=${childId} set=${out.set.setId} ${out.set.index}/${out.set.total} correct=${out.correct}`);
        return res.json({ correct: out.correct, finished: false, set: out.set, meter });
      }
      const before = { ...meter, filled: out.lit ? meter.filled - 1 : meter.filled, ...(out.part !== undefined && (out.lit || meter.spots) ? { spots: starSpots(out.part) } : {}) };
      if (out.changed) {
        console.log(` 🎮 [practice] [set] [finished] child=${childId} set=${out.done.setId} right=${out.done.right}/${out.done.total} bar=${out.lit ? "lit" : !out.done.reviewOnly && !setLightsBar(out.done) ? `adds-to-next(${meter.part ?? 0})` : meter.filled < meter.total ? "waits-for-lesson" : "meter-already-full"} meter=${meter.filled}/${meter.total} test=${testWait(out.state, deps.now()) ?? "meter-not-full"}`);
        deps.workFinished?.(childId, "math", deps.now());
        try {
          appendBonusEvent(childId, { type: "practice_set_finished", provenance: "practice", source: "practice-set", runId: runId(state), setId: out.done.setId, skill: out.done.harder ? `harder: ${out.done.harder}` : out.done.skill, right: out.done.right, total: out.done.total, lit: out.lit, meter }, root);
          if (out.review) {
            const { row, skill, waitDays } = out.review;
            appendBonusEvent(childId, { type: "review_taken", provenance: "practice", source: "practice-set", reviewId: row.id, setId: row.setId, skill, right: row.right, total: row.total, waitBefore: row.waitDays, waitNext: waitDays }, root);
            console.log(` 🎮 [retention] [review] child=${childId} skill=${skill} review=${row.id} right=${row.right}/${row.total} wait=${row.waitDays}d->${waitDays}d`);
          }
        }
        catch (error) { console.error(` 🎮 [practice] [event] [failed] child=${childId}`, error); }
      }
      // A hard round's lesson is begun now, with this round already in her record, and not when she next looks at the door.
      if (out.changed && rescueDue(out.state, deps.now()) && bonusPhase(out.state, deps.now()).phase === "needs-tutor") kick(childId, out.state);
      res.json({ correct: out.correct, finished: true, lit: out.lit, before, meter, round: { ...(({ right, total }) => ({ right, asked: total }))(out.done.overall ?? out.done) } });
    } catch (error) {
      console.error(` 🎮 [practice] [answer] [failed] child=${childId}`, error);
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  /** She has seen the big curtain show for this prize: recorded, or (the first prize, files from before TUTOR-02) she has used the door. */
  const showSeen = (state: BonusState, prizeId: string) => Boolean(state.shows?.[prizeId] || (prizeId === PRIZES[0] && usedDoor(state)));
  const usedDoor = (state: BonusState) => Boolean(
    state.checks.length || state.partial || state.bonuses.some((row) => row.startedAt)
    || state.focus?.lessons.some((row) => row.startedAt) || state.pastFocuses?.length || Object.keys(state.prizes ?? {}).length,
  );

  // The big curtain show played: it is remembered here, so it plays once per prize on any screen.
  app.post("/api/bonus/:childId/show-seen", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const prizeId = String((req.body ?? {}).prizeId ?? "").slice(0, 80);
    if (!prizeId) return res.status(400).json({ error: "bonus_show_no_prize" });
    try {
      const state = readBonusState(childId, root);
      if (!state.shows?.[prizeId]) {
        writeBonusState({ ...state, shows: { ...(state.shows ?? {}), [prizeId]: deps.now().toISOString() } }, root);
        console.log(` 🎮 [bonus] [show] [seen] child=${childId} prize=${prizeId}`);
      }
      res.json({ ok: true });
    } catch (error) {
      console.error(` 🎮 [bonus] [show] [record-failed] child=${childId}`, error);
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  // The page played a late prize's unlock ceremony: it is never owed again.
  app.post("/api/bonus/:childId/ceremony-shown", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const prizeId = String((req.body ?? {}).prizeId ?? "");
    const state = readBonusState(childId, root);
    const row = state.prizes?.[prizeId];
    if (!row) return res.status(404).json({ error: "bonus_prize_not_granted" });
    if (!row.ceremonyAt) {
      writeBonusState({ ...state, prizes: { ...state.prizes, [prizeId]: { ...row, ceremonyAt: deps.now().toISOString() } } }, root);
      appendBonusEvent(childId, { type: "prize_ceremony_shown", prizeId }, root);
    }
    res.json({ ok: true });
  });

  /** An urgent lesson fills one bar of the focus meter whatever the score. It grants no prize (TUTOR-02): the prize is won only by passing its test. */
  function finishUrgent(childId: string, state: BonusState, bonusId: string, body: { right?: number; total?: number }, res: Response) {
    const focus = state.focus!;
    const bars = (meter: NonNullable<typeof focus.meter>) => ({ ...meterView(meter), unlocked: owns(state, meter.prizeId) });
    const before = bars(focus.meter!);
    if (focus.lessons.find((b) => b.bonusId === bonusId)?.finishedAt) return res.json({ before, meter: before, unlocked: false });
    const now = deps.now().toISOString();
    const score = { right: Math.max(0, Number(body.right) || 0), total: Math.max(0, Number(body.total) || 0) };
    const next = finishFocusLesson(focus, { bonusId, finishedAt: now, score });
    const meter = bars(next.meter!);
    let after: BonusState = { ...state, focus: next };
    if (next.transferSkill) {
      let cycle: unknown = null;
      try { cycle = deps.loadCycle?.(childId, focus.homeworkId) ?? null; }
      catch (error) { console.warn(` 🎮 [bonus] [transfer-check] [homework-unavailable] child=${childId} ${error instanceof Error ? error.message : String(error)}`); }
      try {
        // Everything she has met: her homework record, earlier checks, these urgent lessons and her practice answers in them.
        const lessonIds = new Set(next.lessons.map((row) => row.bonusId));
        const lessons = [...lessonIds].map((id) => { const file = lessonPath(childId, id, root); return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : ""; });
        const practice = readBonusEvents(childId, root)
          .filter((e) => e.type === "practice_answer" && typeof e.bonusId === "string" && lessonIds.has(e.bonusId))
          .map((e) => ({ prompt: typeof e.prompt === "string" ? e.prompt : undefined, response: typeof e.response === "string" ? e.response : undefined }));
        const seen = numbersSeen({ cycle: cycle as Parameters<typeof numbersSeen>[0]["cycle"], earlierChecks: allTransferChecks(after), lessons, practice });
        after = startTransferCheck(after, bonusId, seen, new Date(now));
        const made = after.focus?.transferChecks?.find((row) => row.afterBonusId === bonusId);
        if (made) console.log(` 🎮 [bonus] [transfer-check] [ready] child=${childId} check=${made.checkId} maker=bonus-tutor items=${made.items.length} seen_numbers=${seen.size}`);
      } catch (error) {
        // No check is better than a check on numbers she has seen; the lesson still counts.
        console.error(` 🎮 [bonus] [transfer-check] [not-made] child=${childId}`, error);
      }
    }
    writeBonusState(after, root);
    appendBonusEvent(childId, { type: "bonus_finished", bonusId, focus: "urgent", homeworkId: focus.homeworkId, ownScore: score, meter }, root);
    console.log(` 🎮 [bonus] [lesson] [finished] child=${childId} bonus=${bonusId} focus=urgent meter=${meter.filled}/${meter.total}`);
    deps.workFinished?.(childId, "math", deps.now());
    return res.json({ before, meter, unlocked: false });
  }

  const prizeReady = (prizeId: string) => (deps.prizeReady ? deps.prizeReady(prizeId) : true);

  /**
   * She passed her test. The prize is granted (and its unlock plays) only once, and only when its game is installed;
   * otherwise it waits, and view() grants it later with a ceremony owed. Returns: granted just now, so the unlock plays.
   */
  function settlePrize(childId: string, prizeId: string, extra: Record<string, unknown> = {}): boolean {
    const state = readBonusState(childId, root);
    if (state.prizes?.[prizeId]) {
      console.log(` 🎮 [bonus] [prize] [already-granted] prize=${prizeId} child=${childId}`);
      return false;
    }
    if (!prizeReady(prizeId)) {
      console.log(` 🎮 [bonus] [prize] [waiting] prize=${prizeId} reason=game_not_installed child=${childId}`);
      appendBonusEvent(childId, { type: "prize_waiting", prizeId, reason: "game_not_installed", ...extra }, root);
      return false;
    }
    try {
      deps.grantPrize(childId, prizeId);
    } catch (error) {
      console.error(` 🎮 [bonus] [prize] [grant-failed] child=${childId}`, error);
      return false;
    }
    const now = deps.now().toISOString();
    writeBonusState({ ...state, prizes: { ...(state.prizes ?? {}), [prizeId]: { grantedAt: now, ceremonyAt: now } } }, root);
    appendBonusEvent(childId, { type: "prize_granted", prizeId, ...extra }, root);
    return true;
  }

  /** A prize she won by passing a test while its game was not installed: granted now, once, with the unlock ceremony still owed. */
  function grantWaitingPrize(childId: string, state: BonusState): BonusState {
    const prizeId = nextPrize(state);
    // One pass wins one prize: a pass that already won an earlier prize never wins this one.
    const passes = (state.loops ?? []).filter((row) => row.outcome === "passed").length;
    if (passes <= PRIZES.filter((id) => owns(state, id)).length || owns(state, prizeId) || !prizeReady(prizeId)) return state;
    try {
      deps.grantPrize(childId, prizeId);
    } catch (error) {
      console.error(` 🎮 [bonus] [prize] [grant-failed] child=${childId}`, error);
      return state;
    }
    const granted = { ...state, prizes: { ...(state.prizes ?? {}), [prizeId]: { grantedAt: deps.now().toISOString(), ceremonyAt: null } } };
    writeBonusState(granted, root);
    appendBonusEvent(childId, { type: "prize_granted", prizeId, late: true }, root);
    console.log(` 🎮 [bonus] [prize] [granted-late] prize=${prizeId} child=${childId}`);
    return granted;
  }

  /** One answer on the six questions right after a Classroom lesson. The last one says whether the lesson taught it. */
  function answerSix(childId: string, state: BonusState, body: { checkpoint?: string; itemId?: string; response?: string; readAloud?: unknown }, res: Response) {
    const open = lessonCheckOpen(state)!;
    if (body.checkpoint !== `after-${open.bonusId}`) return res.status(409).json({ error: "bonus_check_not_due" });
    const item = open.proof!.items.find((row) => row.id === body.itemId);
    const heard = readAloudOn(childId) && item ? { readAloud: body.readAloud === true && wasVoiced(childId, item.prompt) } : {};
    const out = answerLessonCheck(state, { itemId: String(body.itemId ?? ""), response: String(body.response ?? ""), ...heard }, deps.now());
    if (!out.ok) return res.status(out.status).json({ error: out.error });
    writeBonusState(out.state, root);
    const { items, answers } = out.row.proof!;
    console.log(` 🎮 [bonus] [lesson-check] [answer-saved] child=${childId} bonus=${open.bonusId} ${answers.length}/${items.length}`);
    if (!out.finished) return res.json({ saved: true, finished: false, answered: answers.length, total: items.length });
    const reply = (id: string) => answers.find((a) => a.itemId === id)!;
    const right = (way: "same" | "different") => items.filter((row) => row.way === way && reply(row.id).correct).length;
    const result = proofVerdict(proofRow(out.state, out.row));
    const version = out.row.version ?? 1;
    appendBonusEvent(childId, { type: "lesson_check_graded", provenance: "independent_transfer_check", bonusId: open.bonusId, runId: open.runId, skill: open.skill, version, before: open.testBefore, sameRight: right("same"), differentRight: right("different"), total: items.length, result, answers: items.map((row) => ({ prompt: row.prompt, way: row.way, response: reply(row.id).response, correct: reply(row.id).correct })) }, root);
    console.log(` 🎮 [bonus] [classroom] [judged] child=${childId} bonus=${open.bonusId} skill=${open.skill} version=${version} same=${right("same")}/3 different=${right("different")}/3 result=${result}`);
    const failed = result === "did-not-teach" || result === "no-transfer";
    if (failed && !reworkDue(out.state)) {
      const alert = { childId, kind: "tutor_door_classroom_not_teaching", text: `${childId}'s Classroom lessons on ${open.skill} did not teach it (${version} of at most ${MAX_LESSON_VERSIONS} made). No new one will be made on its own; she can still practise.` };
      if (!deps.alertParent) console.warn(` 🎮 [bonus] [parent-alert] [unavailable] child=${childId} kind=${alert.kind}`);
      else void deps.alertParent(alert, `${alert.kind}:${open.skill}:${open.runId}`).catch((error: unknown) => console.error(` 🎮 [bonus] [parent-alert] [failed] child=${childId}`, error));
    }
    return res.json({ saved: true, finished: true, right: answers.filter((a) => a.correct).length, total: items.length, sheet: items.map((row) => ({ prompt: row.prompt, response: reply(row.id).response, correct: reply(row.id).correct })) });
  }

  /** One answer on the transfer check after an urgent lesson: saved as she gives it, first try only. */
  function answerTransfer(childId: string, state: BonusState, body: { checkpoint?: string; skill?: string; itemId?: string; response?: string; readAloud?: unknown }, res: Response) {
    const pending = state.focus?.transferChecks?.find((row) => !row.gradedAt);
    if (!pending || pending.checkId !== body.checkpoint || pending.skill !== body.skill) return res.status(409).json({ error: "bonus_check_not_due", due: bonusPhase(state, deps.now()) });
    // An empty ✓ is not her answer: ignored, so her first real try still counts.
    if (!String(body.response ?? "").trim()) return res.status(400).json({ error: "bonus_check_empty_answer" });
    const item = pending.items.find((row) => row.id === String(body.itemId ?? ""));
    const heard = readAloudOn(childId) && item ? { readAloud: body.readAloud === true && wasVoiced(childId, item.prompt) } : {};
    const out = answerTransferItem(state, { checkId: pending.checkId, itemId: String(body.itemId ?? ""), response: String(body.response ?? ""), ...heard }, deps.now());
    if (!out.ok) return res.status(out.error === "transfer_check_bad_item" ? 400 : 409).json({ error: out.error });
    writeBonusState(out.state, root);
    const { record } = out;
    console.log(` 🎮 [bonus] [transfer-check] [answer-saved] child=${childId} check=${record.checkId} ${record.answers.length}/${record.items.length}`);
    if (!out.finished) return res.json({ saved: true, finished: false, answered: record.answers.length, total: record.items.length });
    appendBonusEvent(childId, {
      type: "transfer_check_graded", maker: record.maker, homeworkId: record.homeworkId, checkId: record.checkId, afterBonusId: record.afterBonusId,
      skill: record.skill, right: record.right, total: record.total, provenance: "independent_transfer_check", answers: record.answers,
    }, root);
    console.log(` 🎮 [bonus] [transfer-check] [graded] child=${childId} maker=${record.maker} right=${record.right}/${record.total}`);
    return res.json({ saved: true, finished: true, right: record.right, total: record.total });
  }

  // A practice answer from a lesson (BONUS-02): saved as practice from the bonus tutor, never as a check or evidence.
  app.post("/api/bonus/:childId/practice", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const body = (req.body ?? {}) as { bonusId?: unknown; correct?: unknown; prompt?: unknown; response?: unknown; itemId?: unknown };
    if (typeof body.bonusId !== "string" || typeof body.correct !== "boolean") return res.status(400).json({ error: "bonus_practice_bad_answer" });
    const state = readBonusState(childId, root);
    const urgent = state.focus?.lessons.some((b) => b.bonusId === body.bonusId) ? state.focus : null;
    const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 300) : undefined);
    try {
      appendBonusEvent(childId, {
        type: "practice_answer", provenance: "practice", source: "bonus-tutor", bonusId: body.bonusId, correct: body.correct,
        prompt: text(body.prompt), response: text(body.response), itemId: text(body.itemId),
        ...(urgent ? { focus: "urgent", homeworkId: urgent.homeworkId } : {}),
      }, root);
      if (body.correct && state.bonuses.some((row) => row.bonusId === body.bonusId && !row.finishedAt && !row.setAsideAt)) {
        const next = { ...state, bonuses: state.bonuses.map((row) => (row.bonusId === body.bonusId ? { ...row, right: (row.right ?? 0) + 1 } : row)) };
        writeBonusState(next, root);
        console.log(` 🎮 [bonus] [credit] [earned] child=${childId} bonus=${body.bonusId} right=${next.bonuses.find((row) => row.bonusId === body.bonusId)!.right} next_star=${meterOf(next).part ?? 0}`);
      }
      res.json({ saved: true });
    } catch (error) {
      console.error(` 🎮 [bonus] [practice] [failed] child=${childId}`, error);
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  // Contract 84: where she is in her lesson, saved after each step, so leaving never starts her again from the beginning.
  app.post("/api/bonus/:childId/place", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const { bonusId, state: place } = (req.body ?? {}) as { bonusId?: unknown; state?: unknown };
    const state = readBonusState(childId, root), text = JSON.stringify(place ?? null);
    if (typeof bonusId !== "string" || ![...state.bonuses, ...(state.focus?.lessons ?? [])].some((row) => row.bonusId === bonusId)) return res.status(404).json({ error: "bonus_missing" });
    if (text.length > MAX_PLACE) { console.warn(` 🎮 [bonus] [place] [too-big] child=${childId} bonus=${bonusId} chars=${text.length}`); return res.status(413).json({ error: "bonus_place_too_big" }); }
    try { writePlace(childId, bonusId, text, root); res.json({ saved: true }); }
    catch (error) { console.error(` 🎮 [bonus] [place] [failed] child=${childId} bonus=${bonusId}`, error); res.status(500).json({ error: "bonus_place_failed" }); }
  });

  const doors = registerPracticeDoorRoutes(app, { root, now: deps.now, enabled, learns: (childId, subject) => subject !== "japanese" || learnsJapanese(childId, deps.env ?? process.env), prizeShow, settlePrize, nextLesson: deps.nextLesson, lessonBeingMade: deps.lessonBeingMade, workFinished: deps.workFinished });
  // Contract 55: her pet farm is closed while any of these is lit. A door whose lesson is being made is not (contract 91).
  tutorDoorsLitBy((childId) => enabled(childId) ? [...(view(childId, true).door.state === "glowing" ? ["math"] : []), ...doors.lit(childId)] : []);

  // Contract 84: the observer asks what happened in here, and may ask for a different lesson.
  registerLookHelper({ name: "tutor-door", evidence: (childId, window) => enabled(childId) ? lessonEvidence(childId, window, root) : { rows: [], given: [] }, act: async (childId, look) => {
    if (!enabled(childId)) return;
    const state = readBonusState(childId, root), id = openLesson(state)?.bonusId, last = readBonusEvents(childId, root).filter((row) => row.type === "practice_answer" && row.bonusId === id).at(-1);
    const next = setLessonAside(state, { now: deps.now(), lastAnswerAt: last ? String(last.at) : null, lookedUntil: look.lookedUntil, why: look.why });
    if (!next) { console.log(` 🎮 [bonus] [lesson] [kept] child=${childId} bonus=${id ?? "none"}`); return; }
    writeBonusState(next, root);
    appendBonusEvent(childId, { type: "bonus_set_aside", bonusId: id, by: "observer", reason: look.why }, root);
    console.log(` 🎮 [bonus] [lesson] [set-aside] child=${childId} bonus=${id} by=observer`);
    if (bonusPhase(next, deps.now()).phase === "needs-tutor") kick(childId, next);
  }, looked: (childId, until) => {
    if (!enabled(childId)) return;
    appendBonusEvent(childId, { type: "session_looked", until }, root);
    doors.looked(childId);
    const state = readBonusState(childId, root);
    if (bonusPhase(state, deps.now()).phase !== "needs-tutor") return;
    console.log(` 🎮 [bonus] [tutor] [reviewed-first] child=${childId} until=${until}`);
    kick(childId, state);
  } });

  app.get("/api/bonus/:childId/lesson/:bonusId", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).send("bonus off");
    const bonusId = String(req.params.bonusId);
    try {
      // A Classroom lesson is the existing engine page with her checked steps inside. Lesson data that cannot be read
      // fails clearly: the page tells the door it is broken, and nothing plays.
      if (readBonusState(childId, root).bonuses.find((row) => row.bonusId === bonusId)?.kind === "classroom") {
        try { return res.type("html").set("Cache-Control", "no-store").send(pageWithPlace(classroomPage({ childId, bonusId, steps: readClassroomScript(childId, bonusId, root).steps }), readPlace(childId, bonusId, root))); }
        catch (error) {
          console.error(` 🎮 [bonus] [classroom] [page-failed] child=${childId} bonus=${bonusId} ${error instanceof Error ? error.message : String(error)}`);
          return res.type("html").send(CLASSROOM_BROKEN_PAGE);
        }
      }
      const file = lessonPath(childId, bonusId, root);
      if (!fs.existsSync(file)) return res.status(404).send("lesson missing");
      res.type("html").set("Cache-Control", "no-store").send(pageWithPlace(fs.readFileSync(file, "utf8"), readPlace(childId, bonusId, root)));
    } catch (error) {
      console.error(` 🎮 [bonus] [lesson] [failed] child=${childId}`, error);
      res.status(400).send("bad lesson id");
    }
  });

  // Her Classroom lesson's page broke while she played it (a load or script error, or no progress signal): recorded once,
  // set aside so it lights no bar, and the tutor's usual page is built in its place (no lesson at all: practice fills the bar).
  app.post("/api/bonus/:childId/lesson-broken", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const bonusId = String((req.body ?? {}).bonusId ?? "");
    const reason = String((req.body ?? {}).reason ?? "unknown").replace(/\s+/g, " ").slice(0, 200);
    try {
      const state = readBonusState(childId, root);
      const row = state.bonuses.find((b) => b.bonusId === bonusId);
      if (!row || row.kind !== "classroom") return res.status(404).json({ error: "bonus_missing" });
      if (row.finishedAt || row.setAsideAt) return res.json({ ok: true });
      const now = deps.now().toISOString();
      const mine = state.interventions?.find((i) => i.bonusId === bonusId);
      const current = mine && mine.runId === runId(state) && mine.loop === currentLoop(state);
      writeBonusState(interventionBroken({
        ...state, bonuses: state.bonuses.map((b) => (b.bonusId === bonusId ? { ...b, brokenAt: now, setAsideAt: now } : b)),
        ...(current ? { noClassroom: { runId: mine.runId, loop: mine.loop, reason: "broke-in-play" as const, at: now } } : {}),
      }, bonusId, now, reason), root);
      appendBonusEvent(childId, { type: "classroom_lesson_broken", bonusId, reason, ...(mine ? { runId: mine.runId, loop: mine.loop } : {}) }, root);
      console.error(` 🎮 [bonus] [classroom] [broken] child=${childId} bonus=${bonusId} reason=${reason} the tutor's usual lesson takes its place`);
      res.json({ ok: true });
    } catch (error) {
      console.error(` 🎮 [bonus] [classroom] [broken-record-failed] child=${childId} bonus=${bonusId}`, error);
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  // A lesson line read by the narrator; each distinct line is made once and kept.
  app.post("/api/bonus/:childId/say", async (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId || !enabled(childId)) return res.status(404).json({ error: "bonus_off" });
    const text = String((req.body ?? {}).text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_SAY_CHARS);
    if (!text) return res.status(400).json({ error: "bonus_say_empty" });
    // Japanese is only ever said by a recording that was checked: the English narrator gives a word the wrong melody.
    if (isJapanese(text)) {
      const recorded = japaneseRecording(text);
      if (!recorded) { console.error(` 🎮 [bonus] [say] [no-japanese-recording] child=${childId} text=${text}`); return res.status(502).json({ error: "japanese_recording_missing" }); }
      return res.type("audio/mpeg").send(fs.readFileSync(recorded));
    }
    if (!deps.speak) return res.status(503).json({ error: "bonus_voice_unavailable" });
    // A lesson's lines were recorded when it was made (contract 82): play those, so she never waits in silence for one.
    const name = speechFileName(text), made = path.join(bonusDir(childId, root), "..", "fix-it", "voice", `fix-it-${name}`);
    const file = fs.existsSync(made) ? made : path.join(bonusDir(childId, root), "speech", name);
    try {
      if (!fs.existsSync(file)) {
        const audio = await deps.speak(childId, text);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, audio);
        console.log(` 🎮 [bonus] [say] [recorded] child=${childId} chars=${text.length}`);
      }
      const audio = fs.readFileSync(file);
      voiced.set(childId, (voiced.get(childId) ?? new Set<string>()).add(text));
      res.type("audio/mpeg").send(audio);
    } catch (error) {
      console.error(` 🎮 [bonus] [say] [failed] child=${childId}`, error);
      res.status(502).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get("/api/bonus/:childId/verdict", (req: Request, res: Response) => {
    const childId = childParam(req);
    if (!childId) return res.status(400).json({ error: "Missing childId" });
    const facts = experimentFacts(readBonusState(childId, root));
    res.json({ facts, ...childVerdict(facts) });
  });
}

/** TUTOR-05: how many of a check's questions the narrator read to her; absent when read-aloud is off for her. */
function readAloudCount(record: CheckRecord): { readAloud?: number } {
  if (!record.answers.some((a) => typeof a.readAloud === "boolean")) return {};
  return { readAloud: record.answers.filter((a) => a.readAloud === true).length };
}
