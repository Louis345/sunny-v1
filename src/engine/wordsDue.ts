import { reviewSchedule } from "../algorithms/spacedRepetition";
import { familyDay } from "../utils/familyCalendar";
import type { RecordAnswer } from "./recordQuery";
import type { CalendarRow } from "./auditMarks";

/** Words she once missed and when each is asked again (contract 85's one spacing engine), for her door and for her tutor's list. Pure. */
export type Tried = { word: string; at: string; correct: boolean; /** Nobody helped her. */ alone: boolean };

/** Said alone, these cannot be told from another word, so a right spelling could be marked wrong. */
const SOUNDS_ALIKE = new Set(("know no knew new night knight right write rode road rowed read red reed son sun sea see their there theyre to too two for four fore wait weight way weigh week weak whole hole "
  + "would wood wear where ware our hour one won ate eight blue blew by buy bye hear here meet meat piece peace plain plane tail tale made maid mail male pail pale pair pear pare rain reign rein sail sale "
  + "some sum steal steel threw through toe tow waist waste which witch wring ring wrap rap not knot nose knows flour flower cent sent scent dear deer be bee fair fare hair hare break brake great grate groan grown "
  + "heal heel hole in inn its led lead loan lone main mane miner minor pause paws principal principle role roll root route seam seem sew so sow stair stare gnu lamb lam climb clime weather whether mind mined past passed board bored sight site its allowed aloud").split(" "));

export const key = (word: string) => word.normalize("NFC").trim().toLowerCase();

/**
 * What may be asked again just as it was. Only a subject named here leaves anything out; every other one brings back all she missed.
 * Spelling says one word aloud, so a phrase or a word that sounds like another cannot be marked. Math comes back by skill (retention.ts).
 */
const ASKED_AGAIN: Readonly<Record<string, (id: string) => boolean>> = {
  spelling: (id) => /^\p{L}{2,24}$/u.test(id) && !SOUNDS_ALIKE.has(id),
  math: () => false,
};
/** Subjects where a right first answer is asked again too (owner, 2027-01-01: every Japanese word is spaced). Elsewhere a word comes back once she has missed it. */
const EVERY_ITEM: ReadonlySet<string> = new Set(["japanese"]);
const askedAgain = (id: string, subject: string) => id !== "" && (ASKED_AGAIN[subject]?.(id) ?? true);

/** Each word or question she ever missed: how many later days she has got it right alone, and when it is asked again. */
export function missedWords(rows: readonly Tried[], subject: string) {
  const byWord = new Map<string, Tried[]>();
  for (const row of [...rows].sort((a, b) => a.at.localeCompare(b.at))) byWord.set(key(row.word), [...(byWord.get(key(row.word)) ?? []), row]);
  return [...byWord].flatMap(([id, all]) => {
    const missed = all.map((row) => row.correct).lastIndexOf(false);
    if ((missed < 0 && !EVERY_ITEM.has(subject)) || !askedAgain(id, subject)) return [];
    const from = missed < 0 ? "" : familyDay(all[missed]!.at), days = [...new Set(all.slice(missed + 1).filter((row) => row.alone).map((row) => familyDay(row.at)))].filter((day) => day > from);
    // Right only with help so far (a letter just shown to her): that proves nothing yet, so it is asked the next day, as after a miss.
    const counted = all.filter((row) => row.alone || !row.correct), { dueOn } = reviewSchedule((counted.length ? counted : all.slice(-1)).map((row) => ({ day: familyDay(row.at), correct: counted.length > 0 && row.correct })));
    return [{ word: all.at(-1)!.word.trim(), days: days.length, last: familyDay(all.at(-1)!.at), ...(dueOn ? { dueOn } : {}) }];
  });
}

/** What is due today, still wrong first and then the longest overdue; what she still had right after a long wait; and what she missed that cannot be asked again as it was. */
export function wordsDue(rows: readonly Tried[], today: string, subject: string): { due: { word: string; dueOn: string }[]; kept: string[]; leftOut: string[]; nextOn?: string } {
  const all = missedWords(rows, subject), open = all.flatMap((row) => row.dueOn ? [{ ...row, dueOn: row.dueOn }] : []);
  return { due: open.filter((row) => row.dueOn <= today).sort((a, b) => Math.sign(a.days) - Math.sign(b.days) || a.dueOn.localeCompare(b.dueOn)).map(({ word, dueOn }) => ({ word, dueOn })),
    kept: all.filter((row) => !row.dueOn).map((row) => row.word), leftOut: [...new Set(rows.filter((row) => !row.correct && !askedAgain(key(row.word), subject)).map((row) => row.word.trim()))], nextOn: open.map((row) => row.dueOn).filter((day) => day > today).sort()[0] };
}

/** The same words for her tutor's list (contract 89). */
export function wordCalendar(answers: readonly RecordAnswer[], subject: string, now: Date): CalendarRow[] {
  const tries = answers.filter((row) => row.subject === subject && row.mark !== "not graded").map((row) => ({ word: row.asked, at: row.at, correct: row.mark === "right", alone: row.help === "alone" }));
  const { due, leftOut } = wordsDue(tries, familyDay(now), subject);
  if (leftOut.length) console.log(` 🎮 [spacing] [left-out] missed, but not asked again as it was: subject=${subject} count=${leftOut.length}`);
  return due.map(({ word, dueOn }) => ({ id: `word:${word}`, what: "she missed it once; asked again by the spacing engine", dueOn }));
}
