// 2026-11-25: a Boss problem's own words held its answer (a picture put into words, holding the number asked for).
// Code knows a problem's wording and its answer, so code measures whether she could read the answer off the screen.
// The Planner decides what to do about it; this only reports.

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** The English words for a whole number up to 100, as children's problems write it ("twenty-four", "a hundred"). */
function numberWords(value: number): string[] {
  if (!Number.isInteger(value) || value < 0 || value > 100) return [];
  if (value === 100) return ["one hundred", "a hundred", "hundred"];
  if (value < 20) return [ONES[value]!];
  const tens = TENS[Math.floor(value / 10)]!, ones = value % 10;
  return ones ? [`${tens}-${ONES[ones]}`, `${tens} ${ONES[ones]}`] : [tens];
}

/** A place the question names as a unit ("nearest ten", "tens place") is not a number she could read off. */
const PLACE_NAMED = /\b(?:nearest\s+(?:ten|hundred|thousand|10|100|1,?000)|(?:ones|tens|hundreds|thousands)\s+place)\b/gi;

/** The text in the wording that shows the answer (a number or its word), or null when the answer is not in it. */
export function answerInWording(wording: string, expected: number): string | null {
  if (!Number.isFinite(expected)) return null;
  const prompt = wording.replace(PLACE_NAMED, " ");
  const digits = String(expected).replace(".", "\\.");
  const number = new RegExp(`(?<![\\d.,])${digits}(?![\\d]|[.,]\\d)`).exec(prompt);
  if (number) return number[0];
  for (const word of numberWords(expected)) {
    const found = new RegExp(`(?<![a-z-])${word.replace(" ", "[ -]")}(?![a-z-])`, "i").exec(prompt);
    if (found) return found[0];
  }
  return null;
}

/**
 * Issue #61 (12/1): a question like "Which one is quick + ly?" spelled its own answer. The answer was on her screen when she
 * answered: the whole word, its parts joined ("sudden + ly"), or its letters in order ("n-i-g-h-t", "N I G H T"); for
 * a number, the wording holds it (answerInWording). Lines that are just one word each, two or more of them, are her
 * choices: a choice is where a spelling belongs, so the word among them is not a leak. Label only: it never blocks.
 */
export type AnswerShown = { where: "question" | "screen"; shown: string };
/** The one label: her answer is saved as help with this scaffold, never as her own work. */
export const ANSWER_SHOWN = "answer_shown";
export function logAnswerShown(itemId: string, label: AnswerShown): void {
  console.log(` 🎮 [answer-shown] [flagged] item=${itemId} where=${label.where} shown=${JSON.stringify(label.shown.slice(0, 60))}`);
}
type ShownItem = { kind: "spelling"; word: string; wording: string } | { kind: "number"; expected: number; wording: string };

const LONE_WORD = /^[\p{L}'’-]+$/u;
/** The ways a line can write a word out: as it is, its parts joined, its letters run together. */
function readings(line: string): string[] {
  const joined = line.replace(/(\p{L})\s*[+·]\s*(?=\p{L})/gu, "$1");
  const letters = line.replace(/(?<![\p{L}])((?:\p{L}[\s.,–-]+){2,}\p{L})(?![\p{L}])/gu, (run) => run.replace(/[\s.,–-]+/g, ""));
  return [...new Set([line, joined, letters])];
}

export function answerShown(item: ShownItem): AnswerShown | null {
  if (item.kind === "number") {
    const shown = answerInWording(item.wording, item.expected);
    return shown === null ? null : { where: "question", shown };
  }
  const word = item.word.normalize("NFC").trim().toLowerCase();
  if (word.length < 2) return null;
  const lines = item.wording.normalize("NFC").split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const choices = lines.filter((line) => LONE_WORD.test(line)).length >= 2;
  const pattern = new RegExp(`(?<![\\p{L}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u");
  for (const line of lines) {
    if (choices && LONE_WORD.test(line)) continue;
    if (!readings(line).some((reading) => pattern.test(reading.toLowerCase()))) continue;
    const shown = line.match(new RegExp(word.split("").map((letter) => letter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s.,·+–-]*"), "iu"))?.[0] ?? word;
    return { where: line.includes("?") ? "question" : "screen", shown };
  }
  return null;
}
