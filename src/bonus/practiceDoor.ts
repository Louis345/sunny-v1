import type { ChartEvent } from "../chart/eventTypes";
import { nextStop, treatments, type CheckSet } from "../engine/fixItRecord";
import { familyDay } from "../utils/familyCalendar";
import { BAR_RIGHT } from "./bonusPhase";
import { METER_BARS } from "./practiceLoop";

/**
 * A subject's own tutor door (contract 85, owner 2026-12-24: "each domain gets its own independent tutor door"). Pure:
 * everything here is counted from what she answered. Behind it: the lesson that is waiting (contract 82), then what she
 * once missed, coming back a day, a week and a month later. Right answers fill stars, one a day; five open a challenge on a later day.
 */
export const DOOR_SUBJECTS = ["spelling"] as const;
export type DoorSubject = (typeof DOOR_SUBJECTS)[number];
export type Tried = { word: string; at: string; correct: boolean; /** Nobody helped her. */ alone: boolean };
type Row = Record<string, unknown>;
export type OpenVisit = { id: string; kind: "words" | "challenge"; words: string[]; on: string };
export type Visit = { id: string; kind: "lesson"; lessonId: string; set: CheckSet } | { id: string; kind: "words" | "challenge"; words: string[] };

/** Days from a miss, and then from each later day she got it right alone, until it is asked again. */
const COMES_BACK = [1, 7, 30];
const WORDS_A_VISIT = BAR_RIGHT, CHALLENGE_WORDS = 10;
/** Said alone, these cannot be told from another word, so a right spelling could be marked wrong. */
const SOUNDS_ALIKE = new Set(("know no knew new night knight right write rode road rowed read red reed son sun sea see their there theyre to too two for four fore wait weight way weigh week weak whole hole "
  + "would wood wear where ware our hour one won ate eight blue blew by buy bye hear here meet meat piece peace plain plane tail tale made maid mail male pail pale pair pear pare rain reign rein sail sale "
  + "some sum steal steel threw through toe tow waist waste which witch wring ring wrap rap not knot nose knows flour flower cent sent scent dear deer be bee fair fare hair hare break brake great grate groan grown "
  + "heal heel hole in inn its led lead loan lone main mane miner minor pause paws principal principle role roll root route seam seem sew so sow stair stare gnu lamb lam climb clime").split(" "));

const key = (word: string) => word.normalize("NFC").trim().toLowerCase();
const plus = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/** Each word she ever missed: how many later days she has got it right alone, and when it is asked again. */
function missedWords(rows: readonly Tried[]) {
  const byWord = new Map<string, Tried[]>();
  for (const row of [...rows].sort((a, b) => a.at.localeCompare(b.at))) byWord.set(key(row.word), [...(byWord.get(key(row.word)) ?? []), row]);
  return [...byWord].flatMap(([id, all]) => {
    const missed = all.map((row) => row.correct).lastIndexOf(false);
    if (missed < 0 || SOUNDS_ALIKE.has(id.replace(/[^\p{L}]/gu, "")) || !/^\p{L}{2,24}$/u.test(id)) return [];
    const from = familyDay(all[missed]!.at), days = [...new Set(all.slice(missed + 1).filter((row) => row.alone).map((row) => familyDay(row.at)))].filter((day) => day > from);
    const wait = COMES_BACK[days.length];
    return [{ word: all.at(-1)!.word.trim(), days: days.length, last: familyDay(all.at(-1)!.at), ...(wait === undefined ? {} : { dueOn: plus(days.at(-1) ?? from, wait) }) }];
  });
}

/** What is due today, still wrong first and then the longest overdue; and what she has kept a month. */
export function wordsDue(rows: readonly Tried[], today: string): { due: { word: string; dueOn: string }[]; kept: string[]; nextOn?: string } {
  const all = missedWords(rows), open = all.flatMap((row) => row.dueOn ? [{ ...row, dueOn: row.dueOn }] : []);
  return { due: open.filter((row) => row.dueOn <= today).sort((a, b) => Math.sign(a.days) - Math.sign(b.days) || a.dueOn.localeCompare(b.dueOn)).map(({ word, dueOn }) => ({ word, dueOn })),
    kept: all.filter((row) => !row.dueOn).map((row) => row.word), nextOn: open.map((row) => row.dueOn).filter((day) => day > today).sort()[0] };
}

/** Words for the challenge, none she met today: those she got right on a later day first, the longest ago first. */
export const challengeWords = (rows: readonly Tried[], today: string): string[] => missedWords(rows).filter((row) => row.last < today)
  .sort((a, b) => Math.sign(b.days) - Math.sign(a.days) || a.last.localeCompare(b.last)).slice(0, CHALLENGE_WORDS).map((row) => row.word);

type Facts = { chart: readonly ChartEvent[]; events: readonly Row[]; subject: string; today: string };
const challenges = (facts: Facts) => facts.events.filter((row) => row.type === "mastery_test_graded" && row.skill === facts.subject);

/** Owner, 2026-12-24: the prize is spaced out, so a star is lit by right answers and only one a day. Before this moment a finished lesson was a star and there was no daily end; those stars stay hers. */
const ONE_A_DAY_FROM = "2026-12-24T19:00:00.000Z";
const whole = (stars: number) => Math.floor(stars + 1e-6);

/** Her stars since her last challenge: seven words she got right, or every new question of one lesson's test. earned: today's star is lit, so the door's light is off. */
export function doorMeter(facts: Facts): { filled: number; total: number; part: number; earned: boolean; wrapped: boolean; ready: boolean } {
  const since = String(challenges(facts).at(-1)?.at ?? ""), credits: { at: string; credit: number }[] = [];
  for (const row of facts.events) if (row.type === "practice_set_answer" && row.skill === facts.subject && row.correct === true && row.challenge !== true) credits.push({ at: String(row.at), credit: 1 / BAR_RIGHT });
  const lessons = new Map(treatments(facts.chart, facts.subject).map((row) => [row.lessonId, row])), done = new Map<string, number>();
  for (const event of facts.chart) {
    if (event.type !== "fix_it.answered") continue;
    const lesson = lessons.get(String(event.payload.lessonId)), set = event.payload.set as CheckSet;
    if (!lesson) continue;
    if (event.occurred_at >= ONE_A_DAY_FROM || set !== "right_after") { if (event.payload.correct === true) credits.push({ at: event.occurred_at, credit: event.occurred_at >= ONE_A_DAY_FROM ? 1 / Math.max(1, lesson.sets[set].of) : 1 / BAR_RIGHT }); continue; }
    const count = (done.get(lesson.lessonId) ?? 0) + 1;
    done.set(lesson.lessonId, count);
    if (count === lesson.sets.right_after.of) credits.push({ at: event.occurred_at, credit: 1 });
  }
  let sum = 0, day = "", next = 1, fullOn = "";
  for (const row of credits.filter((credit) => credit.at > since).sort((a, b) => a.at.localeCompare(b.at))) {
    if (familyDay(row.at) !== day) { day = familyDay(row.at); next = whole(sum) + 1; }
    sum = row.at >= ONE_A_DAY_FROM ? Math.max(sum, Math.min(sum + row.credit, next)) : sum + row.credit;
    if (!fullOn && whole(sum) >= METER_BARS) fullOn = day;
  }
  const filled = Math.min(METER_BARS, whole(sum));
  return { filled, total: METER_BARS, part: filled < METER_BARS ? Math.round(Math.max(0, sum - filled) * 100) / 100 : 0, earned: day === facts.today && whole(sum) >= next, wrapped: Boolean(fullOn) && fullOn >= facts.today, ready: Boolean(fullOn) && fullOn < facts.today };
}

/** What a tap on the door opens now, or nothing once today's star is lit: a challenge she left, her challenge, the waiting lesson or its later check, words she left, the words that are due. */
export function nextVisit(facts: Facts & { tries: readonly Tried[]; open?: OpenVisit }): Visit | undefined {
  const { open, today, subject } = facts, meter = doorMeter(facts), stop = nextStop(treatments(facts.chart, subject), today);
  if (open && (open.kind === "challenge" || open.on === today)) {
    const answered = new Set(facts.events.filter((row) => row.setId === open.id).map((row) => row.itemId)), words = open.words.filter((word) => !answered.has(word));
    if (words.length && (open.kind === "challenge" || (!meter.earned && (meter.ready || !stop)))) return { id: open.id, kind: open.kind, words };
  }
  if (meter.earned || meter.wrapped) return undefined;
  if (meter.ready) {
    const words = challengeWords(facts.tries, today);
    if (words.length) return { id: `${subject}-challenge-${challenges(facts).length + 1}`, kind: "challenge", words };
  }
  if (stop) return { id: `${subject}-${stop.set.replace(/_/g, "-")}-${treatments(facts.chart, subject).findIndex((row) => row.lessonId === stop.lesson.lessonId) + 1}`, kind: "lesson", lessonId: stop.lesson.lessonId, set: stop.set };
  const words = wordsDue(facts.tries, today).due.slice(0, WORDS_A_VISIT).map((row) => row.word);
  const sets = new Set(facts.events.filter((row) => row.type === "practice_set_answer" && row.skill === subject).map((row) => row.setId));
  return words.length ? { id: `${subject}-words-${today}-${sets.size + 1}`, kind: "words", words } : undefined;
}
