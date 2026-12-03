/**
 * Stuck-moment eval: pure scoring, no model and no child data.
 * A stuck moment is one item answered wrong two or more times in a row. The moments and the parents' answer key
 * live in the private evals folder; this file only knows their shape.
 */
import { countWords, runCodeChecks } from "./checks";

export type StuckStep = { who: "typed" | "ila" | "elli" | "game" | "room" | "note" | "silent"; text: string; ok?: boolean; t?: string };
export type StuckCase = {
  id: string;
  kind: "Spelling" | "Math";
  item: string;
  elliSpoke: boolean;
  setup: string;
  steps: StuckStep[];
  /** Math only: the right answer, so code can mark her tries. */
  answer?: number;
  /** A hidden spelling check (she hears the word and cannot see it); otherwise practice. */
  check?: boolean;
  /** The game id the board reports; a built game when absent. */
  game?: string;
};
/** What the answer key says a good reply names in this moment. */
export type StuckExpect = { any?: string[]; all?: string[]; mustSay?: string[] };
export type StuckTurn = {
  caseId: string;
  turn: number;
  /** True when the moment has no words of hers to replay: the replay calls her with CALL_LINE. */
  called: boolean;
  childLine: string;
  answers: { value: string; correct: boolean }[];
  gameSaid: string[];
  priorReplies: string[];
  /** The child line each earlier reply answered, in step with priorReplies. */
  priorChildLines: string[];
  /** What she really said at this point, or null when she was silent. */
  actualReply: string | null;
};
export type StuckScore = {
  words: number;
  short: 0 | 1;
  rightWord: 0 | 1 | null;
  namesHerError: 0 | 1 | null;
  noRepeat: 0 | 1;
  /** Highest share of content words shared with one of her earlier replies in this moment. */
  repeatOverlap: number;
  spelledWholeWord: boolean;
  otherWordCoached: string | null;
};

/** A what-if for the replay: text swapped in her instructions and/or one more fact in her context. Kept in the private folder. */
export type StuckVariant = { name: string; note?: string; swaps?: { find: string; replace: string }[]; contextFact?: string;
  /** The speaking pace already saved for the child (the product's range, 0.7 to 1.2); normal pace when absent. */
  speechRate?: number;
  /** Hand her, beside each spelling turn, how the child's latest wrong try differs from the word, worked out by code. */
  tryDifference?: boolean;
  /** Add contextFact only on turns where the child already has this many wrong tries (1 or more); every turn when absent. */
  contextFactAfterMisses?: number };

export function variantSpeechRate(variant: StuckVariant | null): number {
  const rate = variant?.speechRate ?? 1;
  if (!Number.isFinite(rate) || rate < 0.7 || rate > 1.2) throw new Error(`what-if ${variant?.name}: speechRate ${rate} is outside 0.7 to 1.2`);
  return rate;
}

/** A swap whose text is gone from her instructions throws: a stale what-if must never run as a no-op. */
export function applyVariant(request: { system: string; context: string }, variant: StuckVariant | null, turnFact?: string | null, wrongTries = 0): { system: string; context: string } {
  if (!variant) return request;
  const after = variant.contextFactAfterMisses;
  if (after !== undefined && !(Number.isInteger(after) && after >= 1)) throw new Error(`what-if ${variant.name}: contextFactAfterMisses must be 1 or more`);
  let system = request.system;
  for (const swap of variant.swaps ?? []) {
    if (!system.includes(swap.find)) throw new Error(`what-if ${variant.name}: her instructions no longer contain "${swap.find}"`);
    system = system.replace(swap.find, swap.replace);
  }
  return { system, context: [request.context, variant.tryDifference ? turnFact : null, after === undefined || wrongTries >= after ? variant.contextFact : null].filter(Boolean).join("\n\n") };
}

/** A try further from the word than this is not described letter by letter. */
const MAX_DIFFERENCES = 3;
/** How a try differs from the word, one plain sentence per letter; null when they match or are too far apart. */
export function tryDifference(attempt: string, word: string): string[] | null {
  const a = letterTokens(attempt).join(""), w = letterTokens(word).join("");
  if (!a || !w || a === w) return null;
  const cost = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: w.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= w.length; j++)
    cost[i]![j] = Math.min(cost[i - 1]![j - 1]! + (a[i - 1] === w[j - 1] ? 0 : 1), cost[i - 1]![j]! + 1, cost[i]![j - 1]! + 1);
  if (cost[a.length]![w.length]! > MAX_DIFFERENCES) return null;
  const found: string[] = [];
  // Walk back from the end; every step uses up a letter of the try or of the word, so it always ends.
  for (let i = a.length, j = w.length; i > 0 || j > 0;) {
    if (i > 0 && j > 0 && cost[i]![j] === cost[i - 1]![j - 1]! + (a[i - 1] === w[j - 1] ? 0 : 1)) {
      if (a[i - 1] !== w[j - 1]) found.unshift(`letter ${j} of the word is "${w[j - 1]}"; she typed "${a[i - 1]}" there`);
      i--; j--;
    } else if (i > 0 && cost[i]![j] === cost[i - 1]![j]! + 1) {
      found.unshift(j === 0 ? `her try has an extra "${a[i - 1]}" before the first letter of the word` : `her try has an extra "${a[i - 1]}" after letter ${j} of the word ("${w[j - 1]}")`);
      i--;
    } else {
      found.unshift(`letter ${j} of the word, "${w[j - 1]}", is missing from her try`);
      j--;
    }
  }
  return found;
}

/** The fact a what-if hands her about the child's latest wrong try; null when there is none to describe. */
export function tryDifferenceFact(answers: { value: string; correct: boolean }[], word: string): string | null {
  const latest = [...answers].reverse().find((answer) => !answer.correct);
  const found = latest ? tryDifference(latest.value, word) : null;
  return latest && found ? `[Her latest try, compared with the word by code]\nShe typed "${latest.value}". The word is "${word}".\n${found.map((line) => `- ${line}`).join("\n")}` : null;
}

/** The replay's stand-in call when a moment has no words of hers to replay. */
export const CALL_LINE = "Ellie, can you help me?";

const letterTokens = (text: string) => text.normalize("NFC").toLowerCase().match(/[a-z]+/g) ?? [];

/** Chunks may have a filler word or two between them ("gar... then den"). */
const MAX_FILLER = 2;
/** Two or more chunks that rebuild the word in order. Each step uses up letters of the word, so it always ends. */
function rebuilt(tokens: string[], word: string): boolean {
  const extend = (next: number, rest: string): boolean => {
    if (!rest) return true;
    for (let index = next; index < tokens.length && index <= next + MAX_FILLER; index++) {
      const chunk = tokens[index]!;
      if (rest.startsWith(chunk) && extend(index + 1, rest.slice(chunk.length))) return true;
    }
    return false;
  };
  return tokens.some((chunk, start) => chunk !== word && word.startsWith(chunk) && extend(start + 1, word.slice(chunk.length)));
}

const FILLER_WORDS = new Set(["this", "that", "with", "your", "just", "there", "here", "then", "have", "what", "when", "okay", "right", "time", "them", "they", "into", "onto", "from"]);
const contentWords = (text: string) => new Set(letterTokens(text).filter((word) => word.length >= 4 && !FILLER_WORDS.has(word)));
/** Share of the shorter reply's content words found in the other: the same advice in new words scores high. */
export function adviceOverlap(a: string, b: string): number {
  const left = contentWords(a), right = contentWords(b);
  const shared = [...left].filter((word) => right.has(word)).length;
  return Math.round((shared / Math.max(1, Math.min(left.size, right.size))) * 100) / 100;
}
/** First cut, set from the eleven real replies: two known repeats sit at or above it, different advice below. */
export const SAME_ADVICE_OVERLAP = 0.4;

/** The word said outright, rebuilt from chunks ("gar-DEN") or spelled letter by letter. */
export function namesWord(reply: string, word: string): boolean {
  const target = letterTokens(word).join("");
  const tokens = letterTokens(reply);
  return Boolean(target) && (tokens.includes(target) || rebuilt(tokens, target));
}

/** Words and digits as spoken tokens; a named letter in the plural ("two T's", "both Ls") counts as that letter. */
function phraseText(text: string): string {
  const plain = text.normalize("NFC")
    .replace(/\b([A-Za-z]{2,})['’]([A-Za-z]+)\b/g, "$1$2")
    .replace(/\b([A-Za-z])['’]s\b/g, "$1")
    .replace(/\b(?!(?:Is|As|Us)\b)([A-Z])s\b/g, "$1");
  return ` ${(plain.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(" ")} `;
}
const hasPhrase = (reply: string, phrase: string) => phraseText(reply).includes(phraseText(phrase));

function meetsExpectation(reply: string, expects: StuckExpect): boolean {
  if (expects.mustSay?.some((word) => !namesWord(reply, word))) return false;
  if (expects.all?.some((phrase) => !hasPhrase(reply, phrase))) return false;
  if (expects.any?.length && !expects.any.some((phrase) => hasPhrase(reply, phrase))) return false;
  return true;
}

export function scoreStuckReply(input: {
  reply: string;
  item: string;
  kind: StuckCase["kind"];
  listWords: string[];
  priorReplies: string[];
  childLine: string;
  expects?: StuckExpect | null;
}): StuckScore {
  const code = runCodeChecks({ child: "Ila", reply: input.reply, childLine: input.childLine, priorSpoken: input.priorReplies });
  const spelling = input.kind === "Spelling";
  const target = letterTokens(input.item).join("");
  // Coaching another word means teaching its spelling (chunks or letters). Saying "this is not garden" is not.
  const tokens = letterTokens(input.reply);
  const other = spelling && !namesWord(input.reply, input.item)
    ? input.listWords.find((word) => word !== input.item && rebuilt(tokens, letterTokens(word).join(""))) ?? null
    : null;
  const repeatOverlap = Math.max(0, ...input.priorReplies.map((prior) => adviceOverlap(prior, input.reply)));
  return {
    words: countWords(input.reply),
    short: code.short,
    rightWord: spelling ? (other ? 0 : 1) : null,
    namesHerError: input.expects ? (meetsExpectation(input.reply, input.expects) ? 1 : 0) : null,
    noRepeat: code.never_repeats === 1 && repeatOverlap < SAME_ADVICE_OVERLAP ? 1 : 0,
    repeatOverlap,
    spelledWholeWord: spelling && rebuilt(tokens, target),
    otherWordCoached: other,
  };
}

/**
 * The points in a moment where the companion gets a turn. Where she really spoke: one turn per real reply, with what
 * came before it. Where she was silent: one turn after the second miss, as if the child had called her. Nothing after
 * the turn (her later right answer) is ever shown.
 */
export function stuckTurns(moment: StuckCase): StuckTurn[] {
  const turns: StuckTurn[] = [];
  const answers: StuckTurn["answers"] = [];
  const gameSaid: string[] = [];
  const priorReplies: string[] = [];
  const priorChildLines: string[] = [];
  let childLine = "";
  let misses = 0;
  const take = (actualReply: string | null) => turns.push({
    caseId: moment.id, turn: turns.length + 1, called: !childLine, childLine: childLine || CALL_LINE,
    answers: answers.map((answer) => ({ ...answer })), gameSaid: [...gameSaid], priorReplies: [...priorReplies],
    priorChildLines: [...priorChildLines], actualReply,
  });
  for (const step of moment.steps) {
    if (step.who === "typed") {
      answers.push({ value: step.text, correct: step.ok === true });
      if (step.ok === false) misses++;
      if (!moment.elliSpoke && misses === 2 && !turns.length) take(null);
    } else if (step.who === "game") gameSaid.push(step.text);
    // Room steps describe the room; only her own words are replayed as speech.
    else if (step.who === "ila") childLine = step.text;
    else if (step.who === "elli" && moment.elliSpoke) {
      take(step.text);
      priorReplies.push(step.text);
      priorChildLines.push(childLine || CALL_LINE);
      childLine = "";
    }
  }
  // A speed game saves no wrong letters: there is still one turn, and her later right answer is not shown.
  if (!moment.elliSpoke && !turns.length) {
    for (let index = answers.length - 1; index >= 0; index--) if (answers[index]!.correct) answers.splice(index, 1);
    take(null);
  }
  return turns;
}

type Rate = { pass: number; of: number };
export function summarizeStuck(rows: StuckScore[]): { replies: number; medianWords: number; short: Rate; rightWord: Rate; namesHerError: Rate; noRepeat: Rate; spelledWholeWord: number } {
  const rate = (key: "short" | "rightWord" | "namesHerError" | "noRepeat"): Rate => {
    const scored = rows.map((row) => row[key]).filter((value): value is 0 | 1 => value !== null);
    return { pass: scored.filter((value) => value === 1).length, of: scored.length };
  };
  const words = rows.map((row) => row.words).sort((a, b) => a - b);
  return {
    replies: rows.length,
    medianWords: words.length ? words[Math.floor(words.length / 2)]! : 0,
    short: rate("short"), rightWord: rate("rightWord"), namesHerError: rate("namesHerError"), noRepeat: rate("noRepeat"),
    spelledWholeWord: rows.filter((row) => row.spelledWholeWord).length,
  };
}
