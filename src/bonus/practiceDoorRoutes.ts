import fs from "node:fs";
import path from "node:path";
import type { Express, Request, Response } from "express";
import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import { answerFixIt, fixItSteps } from "../engine/fixIt";
import { treatments } from "../engine/fixItRecord";
import { readCanonicalCycles } from "../engine/longitudinalLearning";
import { answersBetween } from "../engine/lookBack";
import { familyDay } from "../utils/familyCalendar";
import { doorPrize, trackPrizes, type PrizeId } from "./bonusPhase";
import { askedOf, metBefore, MYSTERY_CLUES, MYSTERY_ID, recallResult } from "./japaneseTrack";
import { groupsFrom, heldLetters, readingPending, readingResult, soundsFor, touches } from "./readingProof";
import { appendBonusEvent, bonusDir, readBonusEvents, readBonusState, writeBonusState } from "./bonusStore";
import { CLASSROOM_BROKEN_PAGE, classroomPage } from "./classroomLesson";
import { leftRow, MAX_PLACE, pageWithPlace, readPlace, writePlace } from "./lessonWatch";
import { METER_BARS, starSpots, stillMaking, tomorrow, type StarSpots } from "./doorStars";
import { wordsDue, type Tried } from "../engine/wordsDue";
import { checkLeft, openingFrom, openingResult } from "./openingCheck";
import { checkIsFresh, DOOR_SUBJECTS, doorMeter, nextVisit, openingAnswers, type DoorSubject, type OpenVisit, type Visit } from "./practiceDoor";

/**
 * A subject's own tutor door at the kiosk (contract 85). Every visit is one Classroom page, so the lesson, the words that
 * come back and the challenge look and sound the same. Code marks every answer and counts every star from her records;
 * the page is given no result. What this file saves is only where she is: what she left, and the shows she has seen.
 */
type DoorFile = { open?: OpenVisit; lesson?: { id: string; lessonId: string }; before?: { id: string; filled: number; spots?: StarSpots }; shows?: Record<string, string> };
export type PracticeDoorDeps = {
  root?: string; now: () => Date; enabled: (childId: string) => boolean; /** Whether this child learns this subject at all. Missing = yes. */ learns?: (childId: string, subject: DoorSubject) => boolean; prizeShow: (id: PrizeId) => Record<string, unknown>;
  /** Grants a prize once; true when it was granted just now. */
  settlePrize: (childId: string, prizeId: string, extra: Record<string, unknown>) => boolean;
  /** Makes her next lesson in this subject if one is due (contract 82: one a day, three on a problem). */
  nextLesson?: (childId: string, subject: string) => Promise<unknown>;
  /** When the lesson being made for her here now was begun; undefined = none is. */
  lessonBeingMade?: (childId: string, subject: string) => number | undefined;
  /** She finished a visit: her pet farm counts it. */
  workFinished?: (childId: string, door: DoorSubject, now: Date) => void;
};
const PASS = 0.8;
/** The subjects a tutor writes lessons for. Japanese has none yet: a lesson made for spelling would teach English. */
const LESSON_SUBJECTS = DOOR_SUBJECTS.filter((subject) => subject !== "japanese");
/** Her opening check, said aloud: some of it is meant to be too hard. */
const HELLO_CHECK = "Show me what you know! Some are easy, and some are really tricky. Just try your best.", THANKS = "All done. Thank you for showing me!";
const HELLO_READ = "Now look at each letter, and tap the speakers to find its sound. If you do not know, tap the question mark. That is a good answer too.";
const log = (action: string, childId: string, more: string) => console.log(` 🎮 [practice-door] [${action}] child=${childId} ${more}`);

export function registerPracticeDoorRoutes(app: Express, deps: PracticeDoorDeps): { looked: (childId: string) => void; lit: (childId: string) => DoorSubject[] } {
  const lateSaid = new Set<string>();
  const { root } = deps;
  const has = (childId: string, subject: DoorSubject) => deps.enabled(childId) && (deps.learns?.(childId, subject) ?? true);
  const file = (childId: string, subject: string) => path.join(bonusDir(childId, root), `door-${subject}.json`);
  const readDoor = (childId: string, subject: string): DoorFile => { const at = file(childId, subject); return fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, "utf8")) as DoorFile : {}; };
  const writeDoor = (childId: string, subject: string, door: DoorFile): void => { const at = file(childId, subject); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(`${at}.tmp`, `${JSON.stringify(door)}\n`); fs.renameSync(`${at}.tmp`, at); };

  /** Every word she was asked to spell, on any board, in a lesson's questions or behind this door. */
  function triesOf(childId: string, subject: string, chart: readonly ChartEvent[], events: readonly Record<string, unknown>[]): Tried[] {
    const mine = new Set(treatments(chart, subject).map((row) => row.lessonId));
    return [...answersBetween(readCanonicalCycles(childId, root ? path.resolve(root, "..", "..") : undefined), { subject, now: deps.now(), events: chart, days: Infinity }).filter((row) => row.mark !== "not graded").map((row) => ({ word: row.asked, at: row.at, correct: row.mark === "right", alone: row.help === "alone" })),
      ...chart.filter((row) => row.type === "fix_it.answered" && mine.has(String(row.payload.lessonId))).map((row) => ({ word: String(row.payload.asked), at: row.occurred_at, correct: row.payload.correct === true, alone: true })),
      ...events.filter((row) => row.type === "practice_set_answer" && row.skill === subject).map((row) => ({ word: String(row.prompt), at: String(row.at), correct: row.correct === true, alone: row.shown !== true }))];
  }

  /**
   * A test ends with two saves: her last answer, then that it is done. When only the first one landed, the second is written here,
   * dated by that answer, each time the door is looked at. Without it a level check never opened the big door, and a recall test came back empty every day.
   */
  function settle(childId: string, subject: DoorSubject, open: OpenVisit | undefined): Record<string, unknown>[] {
    const events = readBonusEvents(childId, root), rows = events.filter((row) => (row.type === "practice_set_answer" || row.type === "reading_check_answer") && row.setId === open?.id), at = String(rows.at(-1)?.at ?? "");
    if (!open || !rows.length) return events;
    if (open.kind === "recall" && open.words.every((word) => rows.some((row) => row.itemId === word)) && !events.some((row) => row.type === "game_recall_graded" && row.setId === open.id)) {
      const found = recallResult(events, open.id);
      appendBonusEvent(childId, { at, type: "game_recall_graded", door: subject, setId: open.id, ...found }, root);
      log("game-recall", childId, `subject=${subject} ${JSON.stringify(found)}`);
    } else if (open.kind === "read" && open.words.every((word) => rows.some((row) => row.itemId === word))) return settleReading(childId, subject, open.id, String(rows[0]!.round), at);
    else if (open.kind === "check" && !events.some((row) => row.type === "door_check_done" && row.skill === subject)) {
      const items = openingFrom(open.words, subject), answers = openingAnswers(events, subject);
      if (checkLeft(items, answers).length) return events;
      const found = openingResult(items, answers);
      appendBonusEvent(childId, { at, type: "door_check_done", skill: subject, setId: open.id, found }, root);
      log("check-done", childId, `subject=${subject} asked=${answers.length}/${items.length} right=${answers.filter((row) => row.correct).length} found=${JSON.stringify(found)}`);
    } else return events;
    return readBonusEvents(childId, root);
  }

  /** A sitting is over: that it is done, then the split once there are enough letters, then the result of a round. Each is written once, in this order, so a lost save is made up the next time. */
  function settleReading(childId: string, door: DoorSubject, setId: string, round: string, at: string): Record<string, unknown>[] {
    const read = () => readBonusEvents(childId, root), save = (row: Record<string, unknown>) => { appendBonusEvent(childId, { at, door, skill: door, ...row }, root); log(String(row.type).replace(/_/g, "-"), childId, `subject=${door} ${JSON.stringify(row)}`); };
    if (!read().some((row) => row.type === "reading_check_done" && row.setId === setId)) save({ type: "reading_check_done", setId, round });
    const groups = groupsFrom(read()); if (groups) save({ type: "reading_groups", ...groups });
    for (const when of ["middle", "after"] as const) { const found = readingResult(read(), when); if (found && !read().some((row) => row.type === "reading_proof_graded" && row.round === when)) save({ type: "reading_proof_graded", ...found }); }
    return read();
  }

  function look(childId: string, subject: DoorSubject) {
    const chart = withLedgerChart(childId, "practice-door", exportEvents) ?? [], door = readDoor(childId, subject), events = settle(childId, subject, door.open), today = familyDay(deps.now());
    const tries = triesOf(childId, subject, chart, events), facts = { chart, events, subject, today };
    return { chart, door, meter: doorMeter(facts), fresh: checkIsFresh(facts), visit: nextVisit({ ...facts, tries, open: door.open }), words: wordsDue(tries, today, subject), any: subject === "japanese" || tries.some((row) => !row.correct) || treatments(chart, subject).length > 0 };
  }

  /** With the light off: her last lesson, or her last words when she has had none, to play again for no star and no mark. */
  const hidden = (childId: string) => { const held = heldLetters(readBonusEvents(childId, root), familyDay(deps.now())); return (letter: string) => touches(letter, held); };
  function againOf(childId: string, subject: string, chart: readonly ChartEvent[], door: DoorFile): { id: string; steps: unknown[] } | undefined {
    const rows = treatments(chart, subject), last = rows.map((row) => row.sets.right_after.answered > 0).lastIndexOf(true);
    if (last >= 0) return { id: `${subject}-again-${last + 1}`, steps: rows[last]!.steps };
    return door.open?.kind === "words" ? { id: `${subject}-again-words`, steps: [["sheet", "practice", 0], ...door.open.words.map((word) => ["practice", subject === "japanese" ? askedOf(word, "", hidden(childId)) : { id: word, word }])] } : undefined;
  }
  const isAgain = (subject: string, id: unknown) => String(id ?? "").startsWith(`${subject}-again-`);

  /** The prize this door plays for, held from the first time she can see it; a new one only when she owns that one. */
  function prizeOf(childId: string, subject: string, hold = true): { id: PrizeId; owned: boolean } | null {
    const state = readBonusState(childId, root), { [subject]: held, ...others } = state.doorPrizes ?? {};
    const id = held && !state.prizes?.[held] ? held : doorPrize({ prizes: state.prizes, doorPrizes: others }, subject) ?? held ?? null;
    if (hold && id && id !== held) { writeBonusState({ ...state, doorPrizes: { ...others, [subject]: id } }, root); log("prize-held", childId, `subject=${subject} prize=${id}`); }
    return id ? { id, owned: Boolean(state.prizes?.[id]) } : null;
  }
  /** Two prizes to pick from, until she has picked; left and right are mixed per child, so we do not measure which side she taps. */
  function choiceOf(childId: string, subject: string): PrizeId[] | undefined {
    const state = readBonusState(childId, root), left = trackPrizes(subject).filter((id) => !state.prizes?.[id]);
    return left.length < 2 || state.doorPrizes?.[subject] ? undefined : [...childId].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 2 ? left.reverse() : left;
  }
  /** Her level check is done, so the big door may open: before that nothing behind it could be measured. */
  const seen = (childId: string) => readBonusEvents(childId, root).some((row) => row.type === "door_check_done" && row.skill === "japanese");
  const meterView = (meter: ReturnType<typeof doorMeter>, owned: boolean, fresh: boolean) => ({ filled: meter.filled, total: meter.total, unlocked: owned, wrapped: meter.wrapped, ...(meter.part && !fresh ? { part: meter.part } : {}), ...(owned || fresh || meter.earned || meter.filled >= METER_BARS ? {} : { spots: starSpots(meter.part) }) });
  /** Contract 91: her next lesson here is being made, so no more words until it is there. A lesson that takes too long gives them back. */
  const beingMade = (childId: string, subject: DoorSubject): boolean => {
    const since = deps.lessonBeingMade?.(childId, subject);
    if (since === undefined || stillMaking(since, deps.now())) return since !== undefined;
    const key = `${childId}:${subject}:${since}`;
    if (!lateSaid.has(key)) { lateSaid.add(key); console.warn(` 🎮 [practice-door] [rounds-open-again] child=${childId} subject=${subject} reason=lesson-late`); }
    return false;
  };

  const stepsOf = (childId: string, visit: Visit, chart: readonly ChartEvent[], door: DoorFile): unknown[] => {
    if (visit.kind === "lesson") return fixItSteps(treatments(chart).find((row) => row.lessonId === visit.lessonId)!, visit.set, new Set(chart.filter((row) => row.type === "fix_it.answered" && row.payload.lessonId === visit.lessonId).map((row) => String(row.payload.questionId))));
    // The page waits for the answer to each question, because a part that has become too hard ends there. It is told what not to ask, never why.
    if (visit.kind === "check") return [["sheet", "test", visit.items.length - visit.left.length], ...(visit.items.length === visit.left.length ? [["say", HELLO_CHECK, "warm"]] : []), ...visit.left.map(({ id, kind, word, sentence, choices }) => ["check", kind === "letter" || kind === "built" ? { ...askedOf(word, visit.id), wait: true } : { id, kind, word, ...(sentence ? { sentence } : {}), ...(choices ? { choices } : {}), wait: true }]), ["say", THANKS, "proud"]];
    // A letter with no sound, and four sounds to pick from.
    if (visit.kind === "read") { const done = door.open?.id === visit.id ? door.open.words.length - visit.words.length : 0; return [["sheet", "test", done], ...(done ? [] : [["say", HELLO_READ, "warm"]]), ...visit.words.map((word) => ["check", { id: word, word, kind: "sound", sounds: soundsFor(word, visit.id), wait: true }])]; }
    const never = hidden(childId), japanese = visit.id.startsWith("japanese-"), words = visit.words.map((word) => japanese ? askedOf(word, visit.id, never) : { id: word, word }), done = door.open?.id === visit.id ? door.open.words.length - words.length : 0;
    // What is new to her is shown, said and built with it in view, all of it, before the first of it is asked. Her own list decides what is new, never the page.
    const known = japanese ? metBefore(readBonusEvents(childId, root)) : undefined, fresh = known ? visit.words.filter((word) => !known.has(word)) : [];
    return visit.kind === "words" ? [["sheet", "practice", done], ...fresh.map((word) => ["meet", askedOf(word, `${visit.id}|meet`, never)]), ...words.map((row) => ["practice", row])] : [["sheet", "test", done], ...words.map((row) => ["check", { kind: "word", ...row }])];
  };

  /** One route: the child and subject checked, and a failure said and logged. */
  const at = (method: "get" | "post", route: string, run: (childId: string, subject: DoorSubject, req: Request, res: Response) => unknown) => app[method](`/api/bonus/:childId/door/:subject${route}`, (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase(), subject = DOOR_SUBJECTS.find((row) => row === req.params.subject);
    if (!childId || !subject || !has(childId, subject)) return res.status(404).json({ error: "door_off" });
    try { return run(childId, subject, req, res); }
    catch (error) { console.error(` 🎮 [practice-door] [${route || "view"}] [failed] child=${childId} subject=${subject}`, error); return res.status(500).json({ error: "practice_door_failed" }); }
  });

  /** The door as she finds it now: while her next lesson is being made there are no words behind it. */
  const lookAt = (childId: string, subject: DoorSubject) => {
    const seen = look(childId, subject), { meter, visit } = seen, making = !meter.earned && !meter.wrapped && (!visit || visit.kind === "words") && beingMade(childId, subject);
    return { ...seen, making, visit: making ? undefined : visit };
  };

  at("get", "", (childId, subject, _req, res) => {
    const { chart, meter, words, any, door, fresh, making, visit } = lookAt(childId, subject);
    const again = visit || making ? undefined : againOf(childId, subject, chart, door), choose = choiceOf(childId, subject), prize = any ? prizeOf(childId, subject, !choose) : null;
    if (!prize) return res.json({ enabled: false });
    const today = familyDay(deps.now()), next = tomorrow(deps.now());
    const nextAt = meter.earned || meter.wrapped || (subject === "japanese" && !visit && !making && readingPending(readBonusEvents(childId, root))) || (words.nextOn && words.nextOn <= familyDay(next)) ? next : undefined;
    const opens = visit?.id ?? again?.id, lesson = opens ? { bonusId: opens, lessonUrl: `/api/bonus/${encodeURIComponent(childId)}/door/${subject}/lesson/${opens}`, kind: "classroom" as const } : null;
    log("view", childId, `subject=${subject} day=${today} next=${visit?.kind ?? (again ? "again" : "none")} light=${making ? "making" : visit ? "on" : "off"} today=${meter.earned ? "earned" : "open"} stars=${meter.filled}/${meter.total} due=${words.due.length} kept=${words.kept.length}`);
    return res.json({ enabled: true, phase: making ? "building" : visit ? "ready" : "waiting", everyVisit: true, readyLesson: lesson, ...(visit ? { visit: visit.kind === "recall" || visit.kind === "read" || (visit.kind === "lesson" && visit.set !== "right_after") ? "check" : visit.kind } : {}), ...(again ? { again: true } : {}), ...(meter.earned ? { earnedToday: true } : {}), ...(visit?.kind === "challenge" ? { challenge: true } : {}),
      ...(choose ? { choose: choose.map(deps.prizeShow) } : {}), ...(subject === "japanese" ? { bigDoor: { open: seen(childId) } } : {}), meter: meterView(meter, prize.owned, fresh), prize: deps.prizeShow(prize.id), showSeen: Boolean(door.shows?.[prize.id]), door: { state: making ? "making" : visit ? "glowing" : "sleeping", ...(visit || making || !nextAt ? {} : { nextAt }) } });
  });

  at("get", "/lesson/:visitId", (childId, subject, req, res) => {
    const { visit, chart, meter, door } = look(childId, subject), id = String(req.params.visitId);
    res.type("html").set("Cache-Control", "no-store");
    const again = !visit && isAgain(subject, id) ? againOf(childId, subject, chart, door) : undefined;
    if (again?.id === id) { log("opened", childId, `subject=${subject} visit=${id} kind=again`); return res.send(pageWithPlace(classroomPage({ childId, bonusId: id, steps: again.steps }), null)); }
    if (!visit || visit.id !== id) { console.warn(` 🎮 [practice-door] [lesson] [not-due] child=${childId} asked=${id} due=${visit?.id ?? "none"}`); return res.send(CLASSROOM_BROKEN_PAGE); }
    const { open: _left, lesson: _last, ...kept } = door;
    writeDoor(childId, subject, { ...kept, before: door.before?.id === id ? door.before : { id, filled: meter.filled, ...(meter.filled < METER_BARS ? { spots: starSpots(meter.part) } : {}) },
      ...(visit.kind === "lesson" ? { lesson: { id, lessonId: visit.lessonId } } : { open: door.open?.id === id ? door.open : { id, kind: visit.kind, words: visit.kind === "check" ? visit.items.map((row) => row.id) : visit.words, on: familyDay(deps.now()) } }) });
    // A saved place counts the steps of the teaching. Once she is on its new questions, the answers themselves say where she is.
    const begun = visit.kind !== "lesson" || chart.some((row) => row.type === "fix_it.answered" && row.payload.lessonId === visit.lessonId);
    log("opened", childId, `subject=${subject} visit=${id} kind=${visit.kind}`);
    return res.send(pageWithPlace(classroomPage({ childId, bonusId: id, steps: stepsOf(childId, visit, chart, door) }), begun ? null : readPlace(childId, id, root)));
  });

  // Her first try at one question. Code marks it; the page is not told how it went.
  at("post", "/check", (childId, subject, req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>, visitId = String(body.visitId ?? ""), id = String(body.id ?? ""), wrote = String(body.wrote ?? "").normalize("NFC").trim().slice(0, 200), door = readDoor(childId, subject);
    if (isAgain(subject, visitId)) return res.json({ saved: false, reason: "again" });
    if (door.lesson?.id === visitId) return res.json(answerFixIt({ childId, lessonId: door.lesson.lessonId, questionId: id, wrote, now: deps.now() }));
    if (door.open?.id !== visitId || !door.open.words.includes(id) || !wrote) return res.status(404).json({ error: "door_question_unknown" });
    if (door.open.kind === "read") {
      const events = readBonusEvents(childId, root);
      if (events.some((row) => row.type === "reading_check_answer" && row.setId === visitId && row.itemId === id)) return res.json({ saved: false, reason: "already_answered" });
      if (wrote !== "?" && !soundsFor(id, visitId).includes(wrote)) return res.status(400).json({ error: "door_sound_unknown" });
      const round = visitId.split("-")[2];
      appendBonusEvent(childId, { at: deps.now().toISOString(), type: "reading_check_answer", provenance: "independent_transfer_check", source: "practice-door", skill: subject, setId: visitId, round, itemId: id, prompt: `see ${id}, pick its sound`, response: wrote, correct: wrote === id }, root);
      log("answer", childId, `subject=${subject} visit=${visitId} correct=${wrote === id}${wrote === "?" ? " said=do-not-know" : ""}`);
      settle(childId, subject, door.open);
      return res.json({ saved: true });
    }
    const items = door.open.kind === "check" ? openingFrom(door.open.words, subject) : [], item = items.find((row) => row.id === id), word = item?.word ?? id;
    const skip = () => { const answers = openingAnswers(readBonusEvents(childId, root), subject), left = new Set(checkLeft(items, answers).map((row) => row.id)), said = new Set(answers.map((row) => row.id)); return items.filter((row) => !left.has(row.id) && !said.has(row.id)).map((row) => row.id); };
    if (readBonusEvents(childId, root).some((row) => row.type === "practice_set_answer" && row.setId === visitId && row.itemId === id)) return res.json({ saved: false, reason: "already_answered", ...(item ? { skip: skip() } : {}) });
    const correct = wrote.toLowerCase() === word.normalize("NFC").toLowerCase(), shown = subject === "japanese" && door.open.kind === "words" && !metBefore(readBonusEvents(childId, root)).has(id);
    appendBonusEvent(childId, { at: deps.now().toISOString(), type: "practice_set_answer", provenance: "practice", source: "practice-door", runId: subject, skill: item?.kind === "read" ? "reading" : subject, setId: visitId, itemId: id, prompt: word, response: wrote, correct, ...(door.open.kind === "challenge" ? { challenge: true } : {}), ...(shown ? { /** She was shown it earlier in this same visit. */ shown: true } : {}) }, root);
    log("answer", childId, `subject=${subject} visit=${visitId} correct=${correct}`);
    settle(childId, subject, door.open);
    if (!item) return res.json({ saved: true });
    return res.json({ saved: true, skip: skip() });
  });

  at("post", "/finish", (childId, subject, req, res) => {
    const id = String((req.body ?? {}).bonusId ?? ""), door = readDoor(childId, subject), prize = prizeOf(childId, subject);
    if (!prize || door.before?.id !== id) return res.status(404).json({ error: "door_visit_unknown" });
    let result: Record<string, unknown> = {};
    const answers = readBonusEvents(childId, root).filter((row) => row.type === "practice_set_answer" && row.setId === id);
    if (door.open?.id === id && door.open.kind === "challenge" && answers.length >= door.open.words.length) {
      const right = answers.filter((row) => row.correct === true).length, total = answers.length, outcome = right >= Math.ceil(total * PASS) ? "passed" : "not-yet";
      const first = !readBonusEvents(childId, root).some((row) => row.type === "mastery_test_graded" && row.checkpoint === id);
      if (first) appendBonusEvent(childId, { at: deps.now().toISOString(), type: "mastery_test_graded", runId: subject, skill: subject, checkpoint: id, right, total, outcome, provenance: "independent_transfer_check" }, root);
      const unlocked = first && outcome === "passed" && deps.settlePrize(childId, prize.id, { door: subject });
      result = { outcome, unlocked, owned: prize.owned, prize: deps.prizeShow(prize.id) };
      log("challenge", childId, `subject=${subject} right=${right}/${total} outcome=${outcome} unlocked=${unlocked}`);
    }
    const { meter, chart, fresh } = look(childId, subject);
    // After a test she sees each one with her answer, right or wrong, as after the tutor's checks. Practice marked each as she went.
    const taken = door.lesson?.id === id ? treatments(chart, subject).find((row) => row.lessonId === door.lesson!.lessonId) : undefined, asked = new Set(taken?.questions.filter((row) => id.includes(`-${row.set.replace(/_/g, "-")}-`)).map((row) => row.id));
    const sheet = taken ? chart.filter((row) => row.type === "fix_it.answered" && row.payload.lessonId === taken.lessonId && asked.has(String(row.payload.questionId))).map((row) => ({ prompt: row.payload.asked, response: row.payload.wrote, correct: row.payload.correct === true }))
      : door.open?.id === id && door.open.kind === "challenge" ? answers.map((row) => ({ prompt: row.prompt, response: row.response, correct: row.correct === true })) : [];
    log("finished", childId, `subject=${subject} visit=${id} stars=${meter.filled}/${meter.total}`);
    deps.workFinished?.(childId, subject, deps.now());
    // What she did, for her result (contract 91). Only a round of words is counted out to her there: a test has its score sheet, her opening check has nothing.
    const kind = door.open?.id === id ? door.open.kind : undefined, what = kind === "words" ? "practice" : kind ? "check" : id.includes("-right-after-") ? "lesson" : "check";
    return res.json({ before: { filled: door.before.filled, ...(door.before.spots && !fresh ? { spots: door.before.spots } : {}) }, meter: meterView(meter, prize.owned || result.unlocked === true, fresh), what, ...(kind === "words" ? { round: { right: answers.filter((row) => row.correct === true).length, asked: answers.length } } : {}), ...result, ...(sheet.length ? { sheet } : {}) });
  });

  at("post", "/prize", (childId, subject, req, res) => {
    const offered = choiceOf(childId, subject), prizeId = trackPrizes(subject).find((id) => id === (req.body ?? {}).prizeId);
    if (!prizeId) return res.status(400).json({ error: "door_prize_unknown" });
    if (!offered?.includes(prizeId)) return res.status(409).json({ error: "door_prize_already_picked" });
    const state = readBonusState(childId, root);
    // Her choice first: if the second save fails she is asked again, and no choice is ever held without being on record.
    appendBonusEvent(childId, { at: deps.now().toISOString(), type: "prize_picked", door: subject, prizeId, offered }, root);
    writeBonusState({ ...state, doorPrizes: { ...state.doorPrizes, [subject]: prizeId } }, root);
    log("prize-picked", childId, `subject=${subject} prize=${prizeId} offered=${offered.join(",")}`);
    return res.json({ ok: true });
  });
  // She opened it: kept so that a second play after solving it, or one she left, can be seen.
  at("post", "/game-opened", (childId, subject, req, res) => {
    if (subject !== "japanese" || (req.body ?? {}).game !== MYSTERY_ID) return res.status(400).json({ error: "door_game_unknown" });
    appendBonusEvent(childId, { at: deps.now().toISOString(), type: "track_game_opened", door: subject, game: MYSTERY_ID }, root);
    log("game-opened", childId, `subject=${subject} game=${MYSTERY_ID}`);
    return res.json({ ok: true });
  });
  // She finished the game behind the big door. It proves nothing by itself: the recall test a few days later does.
  at("post", "/game-done", (childId, subject, req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (subject !== "japanese" || body.game !== MYSTERY_ID) return res.status(400).json({ error: "door_game_unknown" });
    if (!seen(childId)) return res.status(409).json({ error: "door_check_first" });
    const playId = String(body.playId ?? "").slice(0, 60);
    if (playId && readBonusEvents(childId, root).some((row) => row.type === "track_game_done" && row.playId === playId)) return res.json({ ok: true, already: true });
    const clues = (Array.isArray(body.clues) ? body.clues : []).slice(0, 12).map((row: Record<string, unknown>) => ({ id: String(row?.id ?? "").slice(0, 40), firstTry: row?.firstTry === true, helped: row?.helped === true, fast: row?.fast === true }));
    if (clues.length < MYSTERY_CLUES) return res.status(400).json({ error: "door_game_not_finished" });
    appendBonusEvent(childId, { at: deps.now().toISOString(), type: "track_game_done", door: subject, game: MYSTERY_ID, playId, clues }, root);
    log("game-done", childId, `subject=${subject} game=${MYSTERY_ID} first_try=${clues.filter((row) => row.firstTry).length}/${clues.length}`);
    return res.json({ ok: true });
  });
  at("post", "/start", (childId, _subject, req, res) => { appendBonusEvent(childId, { at: deps.now().toISOString(), type: "bonus_opened", bonusId: String((req.body ?? {}).bonusId ?? "").slice(0, 80) }, root); return res.json({ ok: true }); });
  at("post", "/left", (childId, _subject, req, res) => { appendBonusEvent(childId, leftRow(childId, req.body, deps.now()), root); return res.json({ ok: true }); });
  at("post", "/door-opened", (childId, subject, _req, res) => { appendBonusEvent(childId, { at: deps.now().toISOString(), type: "tutor_door_opened", door: subject }, root); return res.json({ ok: true }); });
  at("post", "/show-seen", (childId, subject, req, res) => { const door = readDoor(childId, subject); writeDoor(childId, subject, { ...door, shows: { ...door.shows, [String((req.body ?? {}).prizeId ?? "").slice(0, 80)]: deps.now().toISOString() } }); return res.json({ ok: true }); });
  at("post", "/place", (childId, subject, req, res) => {
    const { bonusId, state } = (req.body ?? {}) as { bonusId?: unknown; state?: unknown }, text = JSON.stringify(state ?? null);
    if (isAgain(subject, bonusId)) return res.json({ saved: false });
    if (typeof bonusId !== "string" || readDoor(childId, subject).before?.id !== bonusId) return res.status(404).json({ error: "door_visit_unknown" });
    if (text.length > MAX_PLACE) return res.status(413).json({ error: "bonus_place_too_big" });
    writePlace(childId, bonusId, text, root); return res.json({ saved: true });
  });
  // What she answered inside the lesson itself, where she is being taught: practice, for the observer to read.
  at("post", "/practice", (childId, _subject, req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>, text = (value: unknown) => typeof value === "string" ? value.slice(0, 300) : undefined;
    if (typeof body.correct !== "boolean") return res.status(400).json({ error: "bonus_practice_bad_answer" });
    appendBonusEvent(childId, { at: deps.now().toISOString(), type: "practice_answer", provenance: "practice", source: "practice-door", bonusId: text(body.bonusId), correct: body.correct, prompt: text(body.prompt), response: text(body.response) }, root);
    return res.json({ saved: true });
  });
  at("post", "/lesson-broken", (childId, subject, req, res) => {
    const reason = String((req.body ?? {}).reason ?? "").slice(0, 200), bonusId = String((req.body ?? {}).bonusId ?? "").slice(0, 80);
    console.error(` 🎮 [practice-door] [lesson] [broken] child=${childId} subject=${subject} visit=${bonusId} reason=${reason}`);
    appendBonusEvent(childId, { at: deps.now().toISOString(), type: "classroom_lesson_broken", bonusId, door: subject, reason }, root); return res.json({ ok: true });
  });

  /** The doors whose light is on; a lit one always has a visit to open. Reads only: a door with no prize to play for is not shown (`prizeOf`), so it is not lit. */
  const lit = (childId: string) => DOOR_SUBJECTS.filter((subject) => { if (!has(childId, subject)) return false; const { any, visit } = lookAt(childId, subject); return any && Boolean(visit) && Boolean(prizeOf(childId, subject, false)); });
  // The observer has looked at her session, so what it saw reaches the next lesson.
  return { lit, looked: (childId) => {
    for (const subject of LESSON_SUBJECTS) if (readBonusState(childId, root).doorPrizes?.[subject]) void deps.nextLesson?.(childId, subject).catch((error: unknown) => console.error(` 🎮 [practice-door] [next-lesson] [failed] child=${childId} subject=${subject}`, error));
  } };
}
