import { randomInt } from "node:crypto";
import { familyDay } from "../utils/familyCalendar";
import { HIRAGANA, lookAlikes, mixed, toHiragana, toKatakana } from "./japaneseTrack";

/**
 * Does Sunny teach her to read, or would she have learned it anyway (owner, 2027-01-02)? Measured behind the tutor door, with no
 * grown-up in it. She sees a letter with no sound and picks its sound: the other way round from her practice. Letters missed on
 * two days are paired, and chance picks which of each pair is taught first. About two weeks later both halves are asked again.
 * Home and growing older act on both halves; only Sunny acts on one. Pure. Every number here is a starting choice.
 */
type Row = Record<string, unknown>;
export type Round = "before" | "middle" | "after";
export type Groups = { pairs: [string, string][]; first: string[]; waiting: string[]; tooFew?: true };
export const SITTING = 20;
const PAIRS_MOST = 8, PAIRS_LEAST = 6, MIDDLE_FROM = 12, WAIT_MOST = 16, AFTER_FROM = 28, NEW_PAIRS = 3, UNLIKELY = 0.05;
const KNOWS = { asked: 12, missed: 2 };
const TEACHING_ORDER = HIRAGANA.flatMap((row) => [...row]), KATAKANA = TEACHING_ORDER.map(toKatakana).filter((letter) => !"ヘリ".includes(letter)); // these two look the same in hiragana
const isHiragana = (letter: string) => /[\u3040-\u309f]/.test(letter);
const daysFrom = (day: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
const on = (row: Row) => familyDay(String(row.at));
const answersOf = (events: readonly Row[], round: Round) => events.filter((row) => row.type === "reading_check_answer" && row.round === round);
const sittingsOf = (events: readonly Row[], round: Round) => events.filter((row) => row.type === "reading_check_done" && row.round === round);
const groupsOf = (events: readonly Row[]) => events.find((row) => row.type === "reading_groups") as (Row & Groups) | undefined;

/** What the first sittings say so far: missed on two days, missed on one, and letters not asked yet. One right answer takes a letter out. */
function before(events: readonly Row[]) {
  const answers = answersOf(events, "before"), days = new Map<string, Set<string>>(), right = new Set(answers.filter((row) => row.correct === true).map((row) => String(row.itemId)));
  for (const row of answers) days.set(String(row.itemId), (days.get(String(row.itemId)) ?? new Set()).add(on(row)));
  const missed = (enough: (n: number) => boolean) => [...days].filter(([letter, seen]) => !right.has(letter) && enough(seen.size)).map(([letter]) => letter);
  const first = [...days.keys()].filter(isHiragana), reads = first.length >= KNOWS.asked && first.filter((letter) => !right.has(letter)).length <= KNOWS.missed;
  const unasked = [...(reads ? [] : mixed(TEACHING_ORDER, "read")), ...mixed(KATAKANA, "read")].filter((letter) => !days.has(letter));
  return { twice: missed((n) => n >= 2), once: missed((n) => n === 1), unasked };
}

/** The split, once there are enough letters or none left to ask. Pairs are neighbours in the teaching order, so both halves are about as hard. */
export function groupsFrom(events: readonly Row[], flip: () => boolean = () => randomInt(2) === 1): Groups | undefined {
  if (groupsOf(events) || !sittingsOf(events, "before").length) return undefined;
  const { twice, once, unasked } = before(events);
  if (twice.length < PAIRS_MOST * 2 && (once.length || unasked.length)) return undefined;
  const order = [...TEACHING_ORDER, ...KATAKANA], rows = [...twice].sort((a, b) => order.indexOf(a) - order.indexOf(b)).slice(0, PAIRS_MOST * 2);
  if (rows.length < PAIRS_LEAST * 2) return { pairs: [], first: [], waiting: [], tooFew: true };
  const pairs = Array.from({ length: Math.floor(rows.length / 2) }, (_, i): [string, string] => flip() ? [rows[i * 2]!, rows[i * 2 + 1]!] : [rows[i * 2 + 1]!, rows[i * 2]!]);
  return { pairs, first: pairs.map(([a]) => a), waiting: pairs.map(([, b]) => b) };
}

/** Nothing is taught until the split is made, or there would be nothing to compare with. */
export const readingPending = (events: readonly Row[]): boolean => !groupsOf(events);
/** The letters that wait: until both halves were asked again, and never longer than sixteen days. */
export function heldLetters(events: readonly Row[], today: string): Set<string> {
  const groups = groupsOf(events);
  return new Set(!groups || sittingsOf(events, "middle").length >= 2 || daysFrom(on(groups), today) > WAIT_MOST ? [] : groups.waiting);
}
const bare = (letter: string) => letter.normalize("NFD")[0]!;
/** Whether a word, tile or letter would show her a waiting letter: also under a mark (か in が), and a hiragana one in its katakana form. */
export const touches = (word: string, held: ReadonlySet<string>): boolean => held.size > 0 && [...word].map(bare).some((letter) => held.has(letter) || held.has(toHiragana(letter)));
/** Taught before the ordinary rows: first one half, and the other as soon as its wait is over. */
export function readFirst(events: readonly Row[], today: string): string[] {
  const groups = groupsOf(events);
  return groups ? [...groups.first, ...(heldLetters(events, today).size ? [] : groups.waiting)] : [];
}

/** Today's sitting; no words = it is done for today and the next is another day; undefined = none is due. */
export function readingVisit(events: readonly Row[], today: string): { id: string; round: Round; words: string[] } | undefined {
  const groups = groupsOf(events), since = groups ? daysFrom(on(groups), today) : 0;
  if (groups?.tooFew) return undefined;
  const middle = sittingsOf(events, "middle").length, round: Round | undefined = !groups ? "before" : middle < 2 && since >= MIDDLE_FROM && since <= WAIT_MOST ? "middle" : since >= AFTER_FROM && sittingsOf(events, "after").length < 2 ? "after" : undefined;
  if (!round) return undefined;
  const id = `japanese-read-${round}-${today}`, done = sittingsOf(events, round), said = new Set(answersOf(events, round).filter((row) => row.setId === id).map((row) => row.itemId));
  if (done.some((row) => on(row) === today)) return { id, round, words: [] };
  if (groups) {
    const fresh = round === "middle" && done.length === 1 ? [groups.first, groups.waiting].flatMap((half) => Array.from({ length: NEW_PAIRS }, (_, i) => half[i * 2]! + half[i * 2 + 1]!)) : [];
    return { id, round, words: [...mixed([...groups.first, ...groups.waiting], id), ...mixed(fresh, id)].filter((word) => !said.has(word)) };
  }
  const { twice, once, unasked } = before(events), again = once.filter((letter) => !said.has(letter)), need = Math.max(0, SITTING - twice.length - once.length);
  // A few more than are needed, since some of those missed once will be right the next time. Nothing new is asked when there are plenty.
  return { id, round, words: [...mixed(again, id), ...unasked.slice(0, need)].slice(0, SITTING - said.size) };
}

/** Four sounds to choose from, the right one among them: letters she could take for it first. Two letters: the same two the other way round, and each changed. */
export function soundsFor(word: string, visit: string): string[] {
  const letters = [...word], all = isHiragana(word) ? TEACHING_ORDER : TEACHING_ORDER.map(toKatakana), not = (letter: string) => [...new Set([...mixed(lookAlikes(letter), letter), ...mixed(all, letter)])].filter((row) => all.includes(row) && !letters.includes(row));
  const wrong = letters.length === 1 ? not(word).slice(0, 3) : [[...letters].reverse().join(""), letters[0]! + not(letters[1]!)[0]!, not(letters[0]!)[0]! + letters[1]!];
  return mixed([word, ...wrong], `${visit}|${word}`);
}

/** How likely so many of the split pairs fall this way by luck alone. */
const byLuck = (ahead: number, split: number) => { let ways = 0, choose = 1; for (let k = 0; k <= split; k++) { if (k >= ahead) ways += choose; choose = choose * (split - k) / (k + 1); } return ways / 2 ** split; };
/** Both sittings of a round: a letter is read when she had it right on both days. Only pairs where she reads one and not the other say anything. */
export function readingResult(events: readonly Row[], round: "middle" | "after") {
  const groups = groupsOf(events), done = sittingsOf(events, round);
  if (!groups || groups.tooFew || done.length < 2) return undefined;
  const answers = answersOf(events, round), sets = done.slice(0, 2).map((row) => row.setId), read = (letter: string) => sets.every((set) => answers.some((row) => row.setId === set && row.itemId === letter && row.correct === true));
  const side = (letters: readonly string[]) => ({ read: letters.filter(read).length, of: letters.length }), ahead = groups.pairs.filter(([a, b]) => read(a) && !read(b)).length, behind = groups.pairs.filter(([a, b]) => !read(a) && read(b)).length;
  const made = answers.filter((row) => [...String(row.itemId)].length === 2), news = (half: readonly string[]) => { const rows = made.filter((row) => [...String(row.itemId)].every((ch) => half.includes(ch))); return { read: rows.filter((row) => row.correct === true).length, of: rows.length }; };
  const practised = (letters: readonly string[]) => letters.filter((letter) => events.some((row) => row.type === "practice_set_answer" && String(row.setId).startsWith("japanese-words") && row.itemId === letter && String(row.at) < String(done[0]!.at))).length;
  const taught = practised(groups.first), leaked = round === "middle" ? practised(groups.waiting) : 0, why = round === "after" ? "both-halves-taught" : taught < groups.first.length / 2 ? "too-little-practice" : leaked ? "waiting-letters-seen" : undefined;
  return { round, first: side(groups.first), waiting: side(groups.waiting), ahead, behind, newPairs: { first: news(groups.first), waiting: news(groups.waiting) }, practised: taught,
    verdict: why ? "not-tested" as const : byLuck(ahead, ahead + behind) <= UNLIKELY ? "ahead" as const : "not-shown" as const, ...(why ? { why } : {}) };
}
