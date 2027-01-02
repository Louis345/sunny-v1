import { familyDay } from "../utils/familyCalendar";
import { key, type Tried } from "../engine/wordsDue";
import type { OpeningItem } from "./openingCheck";

/**
 * The Japanese track's own content (docs/tickets/japanese-track/PLAN.md, owner 2027-01-01). Everything else is shared: the
 * tutor door, the one spacing engine, the stars, the record. An item is one letter or one word; she hears it and builds it
 * from letter tiles, and code marks it. Pure. The words are ordinary ones, the same for every child.
 */
export const learnsJapanese = (childId: string, env: Partial<Record<string, string | undefined>> = process.env): boolean =>
  (env.SUNNY_JAPANESE ?? "").split(",").map((id) => id.trim().toLowerCase()).filter(Boolean).includes(childId.trim().toLowerCase());

/** Hiragana in the order it is taught, a row at a time; then words; then the same sounds in katakana. を, ぢ and づ sound like another letter, so they cannot be marked by ear. */
const HIRAGANA = ["あいうえお", "かきくけこ", "さしすせそ", "たちつてと", "なにぬねの", "はひふへほ", "まみむめも", "やゆよ", "らりるれろ", "わん"];
const MARKED = ["がぎぐげご", "ざじずぜぞ", "だでど", "ばびぶべぼ", "ぱぴぷぺぽ"];
const WORDS = [["はな", "みず", "やま", "そら", "ゆき"], ["さかな", "くるま", "たまご", "てがみ", "ともだち"]];
export const toKatakana = (text: string): string => text.replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
export const toHiragana = (text: string): string => text.replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
export const JAPANESE_SYLLABUS: readonly (readonly string[])[] = [...HIRAGANA.map((row) => [...row]), WORDS[0]!, ...MARKED.map((row) => [...row]), WORDS[1]!, ...HIRAGANA.map((row) => [...toKatakana(row)])];

/** The dango mystery's words, and a partner of the same length for each that no game uses: what rises in one and not the other is the game's doing. */
export const MYSTERY_ID = "dango-mystery";
export const GAME_WORDS = ["いぬ", "ねこ", "うさぎ", "おふろ", "だんご", "あしあと"] as const;
export const PARTNER_WORDS = ["とり", "さる", "きつね", "おかし", "りんご", "くつした"] as const;
const PAIRS = GAME_WORDS.flatMap((word, i) => [word, PARTNER_WORDS[i]!]);

/** Letters a child takes for each other. Offered first as the wrong tiles, so a right answer means she can tell them apart. */
const LOOK_ALIKE = ["あおめぬ", "いりこに", "うらつ", "えんそ", "かがや", "きさちらぎ", "くへし", "けはほ", "すむ", "せさ", "たなに", "てとそ", "ねれわ", "のめぬ", "はほまけ", "ひい", "ふい", "まもほ", "みゆ", "るろ", "よま", "ばぱは", "びぴひ", "ぶぷふ", "べぺへ", "ぼぽほ", "ざさぜ", "じしぐ", "ずす", "ぞそ", "だた", "でて", "どと", "ごこ", "げけ", "ぐく",
  "アマヤ", "イト", "ウワフクラ", "エユコ", "カヤ", "キモ", "ケク", "サセ", "シツミ", "ソンリノ", "スヌフ", "タクケ", "チテ", "ナメ", "ニミ", "ネホ", "ハヘ", "ヒセ", "ムマ", "ルレ", "ロコ", "ヨユ"];
const hash = (text: string) => { let h = 2166136261; for (const ch of text) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 16777619) >>> 0; } return h; };
const mixed = (rows: readonly string[], seed: string) => [...rows].map((row, i) => [row, hash(`${seed}|${i}|${row}`)] as const).sort((a, b) => a[1] - b[1]).map(([row]) => row);
const isLetter = (word: string) => [...word].length === 1;

/** The tiles for one item: its own letters and wrong ones, mixed, the same each time. Never the answer already laid out, and never two ways to build it. */
export function tilesFor(word: string): string[] {
  const mine = [...word], katakana = /^[\u30a0-\u30ff]/.test(word), all = [...HIRAGANA, ...(katakana ? [] : MARKED)].flatMap((row) => [...(katakana ? toKatakana(row) : row)]);
  const like = mixed([...new Set(mine.flatMap((letter) => LOOK_ALIKE.filter((row) => row.includes(letter)).flatMap((row) => [...row])))], word), others = mixed(all, word);
  const wrong = [...new Set([...like, ...others])].filter((letter) => !mine.includes(letter) && all.includes(letter)).slice(0, isLetter(word) ? 5 : 4);
  for (let turn = 0; ; turn++) { const tiles = mixed([...mine, ...wrong], `${word}${turn}`); if (tiles.slice(0, mine.length).join("") !== word || turn > 9) return tiles; }
}
/** One question as the page asks it. */
export const askedOf = (word: string) => ({ id: word, word, kind: "tiles" as const, tiles: tilesFor(word), say: word });

const CHECK_LETTERS: readonly [string, readonly string[]][] = [["hiragana, first rows", ["あ", "き", "し"]], ["hiragana, middle rows", ["ぬ", "ほ", "も"]], ["hiragana, last rows and marks", ["る", "が", "ぷ"]], ["katakana", ["ア", "シ"]]];
/** The level check: easy letters to hard, then the twelve words, each game word beside its partner, short ones first. */
export const japaneseCheck = (): OpeningItem[] => [
  ...CHECK_LETTERS.flatMap(([pattern, letters]) => letters.map((word): OpeningItem => ({ id: word, kind: "letter", pattern, word }))),
  ...PAIRS.map((word): OpeningItem => ({ id: word, kind: "built", pattern: `words of ${[...word].length} letters`, word })),
];

type Row = Record<string, unknown>;
const daysFrom = (day: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
const first = (events: readonly Row[], type: string, more: (row: Row) => boolean = () => true) => events.find((row) => row.type === type && more(row));
const mine = (row: Row) => row.game === MYSTERY_ID;
const finished = (events: readonly Row[]) => first(events, "track_game_done", mine), asked = (events: readonly Row[]) => first(events, "game_recall_graded", mine);

/** Starting choices, not findings: one row a day unless it was easy, a recall test after three days, and no word kept from her longer than two weeks. */
const NEW_MISSES = 2, RECALL_AFTER = 3, HOLD_DAYS = 14;

/** Words kept out of her practice, so that the game is the only thing that could have taught them. */
export function heldWords(events: readonly Row[], today: string): Set<string> {
  const from = finished(events) ?? first(events, "door_check_done", (row) => row.skill === "japanese");
  return new Set(asked(events) || (from && daysFrom(familyDay(String(from.at)), today) > HOLD_DAYS) ? [] : PAIRS);
}

/** The next row she has not met. Another one the same day only while today's new ones go well. */
export function newItems(tries: readonly Tried[], today: string, held: ReadonlySet<string>): string[] {
  const met = new Map<string, Tried>();
  for (const row of tries) { const was = met.get(key(row.word)); if (!was || row.at < was.at) met.set(key(row.word), row); }
  if ([...met.values()].filter((row) => familyDay(row.at) === today && !row.correct).length >= NEW_MISSES) return [];
  return JAPANESE_SYLLABUS.map((row) => row.filter((word) => !met.has(key(word)) && !held.has(word))).find((row) => row.length) ?? [];
}

/** The twelve words, once, a few days after she finished the mystery. */
export function recallDue(events: readonly Row[], today: string): { id: string; words: string[] } | undefined {
  const done = finished(events);
  return done && !asked(events) && daysFrom(familyDay(String(done.at)), today) >= RECALL_AFTER ? { id: "japanese-recall-1", words: [...PAIRS] } : undefined;
}

/** Both sides, before the game and now. A word she was never asked before is not counted as wrong. */
export function recallResult(events: readonly Row[], setId: string) {
  const done = finished(events)!, answers = events.filter((row) => row.type === "practice_set_answer" && row.skill === "japanese"), now = answers.filter((row) => row.setId === setId);
  const count = (words: readonly string[], rows: readonly Row[]) => { const last = words.flatMap((word) => rows.filter((row) => row.itemId === word).slice(-1)); return { right: last.filter((row) => row.correct === true).length, asked: last.length }; };
  const side = (words: readonly string[]) => ({ before: count(words, answers.filter((row) => String(row.at) < String(done.at))), after: count(words, now) });
  return { game: MYSTERY_ID, days: daysFrom(familyDay(String(done.at)), familyDay(String(now.at(-1)?.at ?? done.at))), gameWords: side(GAME_WORDS), partnerWords: side(PARTNER_WORDS) };
}
