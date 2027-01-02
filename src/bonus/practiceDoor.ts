import type { ChartEvent } from "../chart/eventTypes";
import { nextStop, treatments, type CheckSet } from "../engine/fixItRecord";
import { key, missedWords, wordsDue, type Tried } from "../engine/wordsDue";
import { familyDay } from "../utils/familyCalendar";
import { BAR_RIGHT, doorStars, type DoorStars, type Earned } from "./doorStars";
import { heldWords, newItems, recallDue } from "./japaneseTrack";
import { heldLetters, readFirst, readingPending, readingVisit, touches } from "./readingProof";
import { checkLeft, openingFrom, openingItems, type OpeningItem } from "./openingCheck";

/**
 * A subject's own tutor door (contract 85, owner 2026-12-24: "each domain gets its own independent tutor door"). Pure:
 * everything here is counted from what she answered. Behind it: the lesson that is waiting (contract 82), then what she
 * once missed, coming back when the one spacing engine says (spacedRepetition.ts). Right answers fill stars, one a day; five open a challenge on a later day.
 */
export const DOOR_SUBJECTS = ["spelling", "japanese"] as const;
export type DoorSubject = (typeof DOOR_SUBJECTS)[number];
type Row = Record<string, unknown>;
export type OpenVisit = { id: string; kind: "words" | "challenge" | "check" | /** Japanese: what a game left behind, a few days later. */ "recall" | /** Japanese: she sees a letter and picks its sound. */ "read"; /** check: the ids of its questions. */ words: string[]; on: string };
export type Visit = { id: string; kind: "lesson"; lessonId: string; set: CheckSet } | { id: string; kind: "words" | "challenge" | "recall" | "read"; words: string[] } | { id: string; kind: "check"; items: OpeningItem[]; left: OpeningItem[] };

const WORDS_A_VISIT = BAR_RIGHT, NEW_A_VISIT = 3, CHALLENGE_WORDS = 10;
/** Words for the challenge, none she met today: those she got right on a later day first, the longest ago first. */
export const challengeWords = (rows: readonly Tried[], today: string, subject: string): string[] => missedWords(rows, subject).filter((row) => row.last < today)
  .sort((a, b) => Math.sign(b.days) - Math.sign(a.days) || a.last.localeCompare(b.last)).slice(0, CHALLENGE_WORDS).map((row) => row.word);

type Facts = { chart: readonly ChartEvent[]; events: readonly Row[]; subject: string; today: string };
const challenges = (facts: Facts) => facts.events.filter((row) => row.type === "mastery_test_graded" && row.skill === facts.subject);

/** Owner, 2026-12-24: the prize is spaced out, so a star is lit by right answers and only one a day. Before this moment a finished lesson was a star and there was no daily end; those stars stay hers. */
const ONE_A_DAY_FROM = "2026-12-24T19:00:00.000Z";

/** Her stars since her last challenge: seven words she got right, or every new question of one lesson's test. earned: today's star is lit, so the door's light is off. */
export function doorMeter(facts: Facts): DoorStars {
  const since = String(challenges(facts).at(-1)?.at ?? ""), credits: Earned[] = [];
  for (const row of facts.events) if ((row.type === "practice_set_answer" || row.type === "reading_check_answer") && row.skill === facts.subject && row.correct === true && row.challenge !== true) credits.push({ at: String(row.at), credit: 1 / BAR_RIGHT });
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
  return doorStars(credits.filter((credit) => credit.at > since), facts.today, { oneADayFrom: ONE_A_DAY_FROM });
}

/** Her opening check (contract 90): once per door, before any teaching. The same questions when she left it. */
export const openingId = (subject: string) => `${subject}-opening-check`;
export const openingAnswers = (events: readonly Row[], subject: string) => events.filter((row) => row.type === "practice_set_answer" && row.setId === openingId(subject)).map((row) => ({ id: String(row.itemId), correct: row.correct === true }));
function openingVisit({ chart, events, subject, tries, open }: Facts & { tries: readonly Tried[]; open?: OpenVisit }): Visit | undefined {
  if (events.some((row) => row.type === "door_check_done" && row.skill === subject)) return undefined;
  const id = openingId(subject), met = [...tries.map((row) => row.word), ...treatments(chart, subject).flatMap((row) => row.questions.map((question) => question.word ?? ""))];
  const items = open?.id === id ? openingFrom(open.words, subject) : openingItems(met, subject), left = checkLeft(items, openingAnswers(events, subject));
  return left.length ? { id, kind: "check", items, left } : undefined;
}

/** Contract 90: she is never told how her opening check went, so until the next day the door draws no count of what she has right. */
export const checkIsFresh = ({ events, subject, today }: Facts): boolean => openingAnswers(events, subject).length > 0 && !events.some((row) => row.type === "door_check_done" && row.skill === subject && familyDay(String(row.at)) < today)
  || events.some((row) => row.type === "door_check_done" && row.skill === subject && familyDay(String(row.at)) === today);

/** What a tap on the door opens now, or nothing once today's star is lit: a challenge she left, her challenge, her opening check, the waiting lesson or its later check, words she left, the words that are due. */
export function nextVisit(given: Facts & { tries: readonly Tried[]; open?: OpenVisit }): Visit | undefined {
  const japanese = given.subject === "japanese", kept = japanese ? heldWords(given.events, given.today) : new Set<string>(), letters = japanese ? heldLetters(given.events, given.today) : new Set<string>(), held = { has: (word: string) => kept.has(word) || touches(word, letters) };
  const facts = japanese ? { ...given, tries: given.tries.filter((row) => !held.has(row.word)) } : given, { open, today, subject } = facts, meter = doorMeter(facts), stop = nextStop(treatments(facts.chart, subject), today);
  if (open && open.kind !== "check" && open.kind !== "recall" && open.kind !== "read" && (open.kind === "challenge" || open.on === today)) {
    const answered = new Set(facts.events.filter((row) => row.setId === open.id).map((row) => row.itemId)), words = open.words.filter((word) => !answered.has(word));
    if (words.length && (open.kind === "challenge" || (!meter.earned && (meter.ready || !stop)))) return { id: open.id, kind: open.kind, words };
  }
  // A level check she has begun is finished first, also when its right answers already lit today's star.
  const opening = openingVisit(facts);
  if (opening && opening.kind === "check" && opening.left.length < opening.items.length) return opening;
  if (meter.earned || meter.wrapped) return undefined;
  if (meter.ready) {
    const words = challengeWords(facts.tries, today, subject);
    if (words.length) return { id: `${subject}-challenge-${challenges(facts).length + 1}`, kind: "challenge", words };
  }
  if (opening) return opening;
  if (stop) return { id: `${subject}-${stop.set.replace(/_/g, "-")}-${treatments(facts.chart, subject).findIndex((row) => row.lessonId === stop.lesson.lessonId) + 1}`, kind: "lesson", lessonId: stop.lesson.lessonId, set: stop.set };
  // Her reading, before anything is taught and again two and four weeks later. Until the first is done there is nothing to practise.
  const read = japanese ? readingVisit(facts.events, today) : undefined;
  if (read) { const left = open?.id === read.id ? open.words.filter((word) => !facts.events.some((row) => row.setId === read.id && row.itemId === word)) : read.words; if (left.length) return { id: read.id, kind: "read", words: left }; }
  if (japanese && readingPending(facts.events)) return undefined;
  const recall = japanese ? recallDue(facts.events, today) : undefined;
  if (recall) { const said = new Set(facts.events.filter((row) => row.setId === recall.id).map((row) => row.itemId)); return { id: recall.id, kind: "recall", words: recall.words.filter((word) => !said.has(word)) }; }
  // The letters chance gave her first always have room: words that come back once filled every place, and the half being measured was never taught (2027-01-02).
  const ahead = readFirst(facts.events, today), news = japanese && !checkIsFresh(facts) ? newItems(given.tries, today, held, ahead) : [], lead = news.filter((word) => ahead.includes(word)).slice(0, NEW_A_VISIT);
  const words = [...new Set([...lead, ...wordsDue(facts.tries, today, subject).due.map((row) => row.word), ...news])].slice(0, WORDS_A_VISIT);
  const sets = new Set(facts.events.filter((row) => row.type === "practice_set_answer" && row.skill === subject).map((row) => row.setId));
  return words.length ? { id: `${subject}-words-${today}-${sets.size + 1}`, kind: "words", words } : undefined;
}
