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
export const HIRAGANA = ["あいうえお", "かきくけこ", "さしすせそ", "たちつてと", "なにぬねの", "はひふへほ", "まみむめも", "やゆよ", "らりるれろ", "わん"];
const MARKED = ["がぎぐげご", "ざじずぜぞ", "だでど", "ばびぶべぼ", "ぱぴぷぺぽ"];
const WORDS = [["はな", "さかな", "やま", "そら", "ゆき"], ["みず", "くるま", "たまご", "てがみ", "ともだち"]];
export const toKatakana = (text: string): string => text.replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
export const toHiragana = (text: string): string => text.replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));

/** The dango mystery's words, and a partner of the same length for each that no game uses: what rises in one and not the other is the game's doing. */
export const MYSTERY_ID = "dango-mystery", MYSTERY_CLUES = 5;
export const GAME_WORDS = ["いぬ", "ねこ", "うさぎ", "おふろ", "だんご", "あしあと"] as const;
export const PARTNER_WORDS = ["とり", "さる", "きつね", "おかし", "りんご", "くつした"] as const;
const PAIRS = GAME_WORDS.flatMap((word, i) => [word, PARTNER_WORDS[i]!]);
/** Her rows in order. The mystery's words take their turn here too, once they are no longer kept for its test. */
export const JAPANESE_SYLLABUS: readonly (readonly string[])[] = [...HIRAGANA.map((row) => [...row]), WORDS[0]!, ...MARKED.map((row) => [...row]), WORDS[1]!, PAIRS.slice(0, 4), PAIRS.slice(4, 8), PAIRS.slice(8), ...HIRAGANA.map((row) => [...toKatakana(row)])];

/** Letters a child takes for each other. Offered first as the wrong tiles, so a right answer means she can tell them apart. */
const LOOK_ALIKE = ["あおめぬ", "いりこに", "うらつ", "えんそ", "かがや", "きさちらぎ", "くへし", "けはほ", "すむ", "せさ", "たなに", "てとそ", "ねれわ", "のめぬ", "はほまけ", "ひい", "ふい", "まもほ", "みゆ", "るろ", "よま", "ばぱは", "びぴひ", "ぶぷふ", "べぺへ", "ぼぽほ", "ざさぜ", "じしぐ", "ずす", "ぞそ", "だた", "でて", "どと", "ごこ", "げけ", "ぐく",
  "アマヤ", "イト", "ウワフクラ", "エユコ", "カヤ", "キモ", "ケク", "サセ", "シツミ", "ソンリノ", "スヌフ", "タクケ", "チテ", "ナメ", "ニミ", "ネホ", "ハヘ", "ヒセ", "ムマ", "ルレ", "ロコ", "ヨユ"];
const hash = (text: string) => { let h = 2166136261; for (const ch of text) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 16777619) >>> 0; } return h; };
export const mixed = (rows: readonly string[], seed: string) => [...rows].map((row, i) => [row, hash(`${seed}|${i}|${row}`)] as const).sort((a, b) => a[1] - b[1]).map(([row]) => row);
export const lookAlikes = (letter: string): string[] => LOOK_ALIKE.filter((row) => row.includes(letter)).flatMap((row) => [...row]);
const isLetter = (word: string) => [...word].length === 1;

/** The tiles for one item: its own letters and wrong ones. Mixed anew each visit, so she learns the letter and not its place; the same when she comes back to that visit. A word is never already laid out, and there are never two ways to build it. */
export function tilesFor(word: string, visit = "", never: (letter: string) => boolean = () => false): string[] {
  const mine = [...word], katakana = /^[\u30a0-\u30ff]/.test(word), all = [...HIRAGANA, ...(katakana ? [] : MARKED)].flatMap((row) => [...(katakana ? toKatakana(row) : row)]);
  const like = mixed([...new Set(mine.flatMap(lookAlikes))], word), others = mixed(all, word);
  const wrong = [...new Set([...like, ...others])].filter((letter) => !mine.includes(letter) && all.includes(letter) && !never(letter)).slice(0, isLetter(word) ? 5 : 4);
  for (let turn = 0; ; turn++) { const tiles = mixed([...mine, ...wrong], `${visit}${word}${turn}`); if (isLetter(word) || tiles.slice(0, mine.length).join("") !== word || turn > 9) return tiles; }
}
/** One question as the page asks it. */
export const askedOf = (word: string, visit = "", never?: (letter: string) => boolean) => ({ id: word, word, kind: "tiles" as const, tiles: tilesFor(word, visit, never), say: word });

const CHECK_LETTERS: readonly [string, readonly string[]][] = [["hiragana, first rows", ["あ", "き", "し"]], ["hiragana, middle rows", ["ぬ", "ほ", "も"]], ["hiragana, last rows and marks", ["る", "が", "ぷ"]], ["katakana", ["ア", "シ"]]];
/** The level check: easy letters to hard, then the twelve words, each game word beside its partner, short ones first. */
export const japaneseCheck = (): OpeningItem[] => [
  ...CHECK_LETTERS.flatMap(([pattern, letters]) => letters.map((word): OpeningItem => ({ id: word, kind: "letter", pattern, word }))),
  ...PAIRS.map((word): OpeningItem => ({ id: word, kind: "built", pattern: `words of ${[...word].length} letters`, word })),
];

type Row = Record<string, unknown>;
const daysFrom = (day: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
const first = (events: readonly Row[], type: string, more: (row: Row) => boolean = () => true) => events.find((row) => row.type === type && more(row));
/** What she has met: practised (which shows it), or already right in a test. A miss in a test showed her nothing, so that one is still new to her. */
export const metBefore = (events: readonly Row[]): Set<string> => new Set(events.filter((row) => row.type === "practice_set_answer" && row.skill === "japanese" && (row.correct === true || String(row.setId).startsWith("japanese-words"))).map((row) => String(row.itemId)));
const mine = (row: Row) => row.game === MYSTERY_ID;
const finished = (events: readonly Row[]) => first(events, "track_game_done", mine), asked = (events: readonly Row[]) => first(events, "game_recall_graded", mine);

/** Starting choices, not findings: one row a day unless it was easy, a recall test after three days, and no word kept from her longer than two weeks. */
const NEW_MISSES = 2, RECALL_AFTER = 3, HOLD_DAYS = 14;

/** Words kept out of her practice, so that the game is the only thing that could have taught them. Once given back they are never taken away again. */
export function heldWords(events: readonly Row[], today: string): Set<string> {
  const check = first(events, "door_check_done", (row) => row.skill === "japanese"), over = (from: Row, day: string) => daysFrom(familyDay(String(from.at)), day) > HOLD_DAYS;
  const done = finished(events), from = done && !(check && over(check, familyDay(String(done.at)))) ? done : check;
  return new Set(asked(events) || (from && over(from, today)) ? [] : PAIRS);
}

/** The next row she has not met. Another one the same day only while today's new ones go well. */
export function newItems(tries: readonly Tried[], today: string, held: Pick<ReadonlySet<string>, "has">, /** Taught before the rows, five at most a day. */ ahead: readonly string[] = []): string[] {
  const met = new Map<string, Tried>();
  for (const row of tries) { const was = met.get(key(row.word)); if (!was || row.at < was.at) met.set(key(row.word), row); }
  if ([...met.values()].filter((row) => familyDay(row.at) === today && !row.correct).length >= NEW_MISSES) return [];
  const now = ahead.filter((word) => !met.has(key(word)) && !held.has(word)).slice(0, 5);
  return now.length ? now : JAPANESE_SYLLABUS.map((row) => row.filter((word) => !met.has(key(word)) && !held.has(word))).find((row) => row.length) ?? [];
}

/** The twelve words, once, a few days after she finished the mystery. */
export function recallDue(events: readonly Row[], today: string): { id: string; words: string[] } | undefined {
  const done = finished(events);
  return done && !asked(events) && daysFrom(familyDay(String(done.at)), today) >= RECALL_AFTER ? { id: "japanese-recall-1", words: [...PAIRS] } : undefined;
}

/** Fewer matched words than this on either side says nothing. My guess, to tune. */
const ENOUGH = 4;
/**
 * The game's words and their partners, before the game and now. Only a word asked both times is compared; the rest stand apart.
 * Spoiled: practice asked one of these words in between, or she opened the game again after solving it. Then, or with too few words, it is not enough to say anything.
 */
export function recallResult(events: readonly Row[], setId: string) {
  const done = finished(events)!, answers = events.filter((row) => row.type === "practice_set_answer" && row.skill === "japanese"), now = answers.filter((row) => row.setId === setId), end = String(now.at(-1)?.at ?? done.at);
  const last = (word: string, rows: readonly Row[]) => rows.filter((row) => row.itemId === word).at(-1), earlier = answers.filter((row) => String(row.at) < String(done.at));
  const count = (words: readonly string[], rows: readonly Row[]) => ({ right: words.filter((word) => last(word, rows)?.correct === true).length, asked: words.filter((word) => last(word, rows)).length });
  const both = (words: readonly string[]) => words.filter((word) => last(word, earlier) && last(word, now)), rest = (words: readonly string[]) => count(words.filter((word) => !last(word, earlier)), now);
  const side = (words: readonly string[]) => ({ before: count(both(words), earlier), after: count(both(words), now) });
  const practised = answers.some((row) => String(row.setId).startsWith("japanese-words") && PAIRS.some((word) => word === row.itemId) && String(row.at) < end), again = events.some((row) => row.type === "track_game_opened" && mine(row) && String(row.at) > String(done.at) && String(row.at) < end);
  const spoiled = [...(practised ? ["practised"] : []), ...(again ? ["played-again"] : [])];
  return { game: MYSTERY_ID, days: daysFrom(familyDay(String(done.at)), familyDay(end)), gameWords: side(GAME_WORDS), partnerWords: side(PARTNER_WORDS), notAskedBefore: { gameWords: rest(GAME_WORDS), partnerWords: rest(PARTNER_WORDS) },
    spoiled, enough: !spoiled.length && both(GAME_WORDS).length >= ENOUGH && both(PARTNER_WORDS).length >= ENOUGH };
}
