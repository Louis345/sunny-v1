/**
 * The open problem's attempt facts for her companion (2026-11-10: Ila typed 34 three times while Elli did not know she
 * had tried). When the problem appeared, each answer in order and whether code scores it right, and her pace across
 * this homework from her chart. Facts only: whether to wait, hint or help is her companion's judgment.
 * In memory per child and game: a restart loses only the live view; every answer is saved separately.
 */
import { responseMs, type LearningCycleRecordV2, type ResponseTime } from "../engine/learningCycleRepository";
import { scoreMathResponse, scoreSpellingRecall } from "../engine/learningCycleRuntime";

type Answer = { value: string; at: number; correct?: boolean };
/** opened: the game opened this problem before any answer, so openedAt is when it became answerable (TIMING-01). */
type ItemState = { openedAt: number; answers: Answer[]; hintBeforeTry?: number; opened?: true };
const items = new Map<string, Map<string, ItemState>>();
const MAX_GAMES = 50, MAX_ANSWERS = 20;
const gameKey = (childId: string, nodeId: string) => `${childId}\u0000${nodeId}`;
const lastItem = new Map<string, string>();

function stateFor(childId: string, nodeId: string, itemId: string, at: number): ItemState {
  const key = gameKey(childId, nodeId);
  if (!items.has(key) && items.size >= MAX_GAMES) items.delete(items.keys().next().value!);
  const game = items.get(key) ?? new Map<string, ItemState>();
  items.set(key, game);
  const state = game.get(itemId) ?? { openedAt: at, answers: [] };
  game.set(itemId, state);
  lastItem.set(key, itemId);
  return state;
}

export function noteItemOpened(childId: string, nodeId: string, itemId: string, at = Date.now()): void {
  if (!items.get(gameKey(childId, nodeId))?.has(itemId)) console.log(` 🎮 [item-attempts] [opened] child=${childId} node=${nodeId} item=${itemId}`);
  const state = stateFor(childId, nodeId, itemId, at);
  if (!state.opened && !state.answers.length) Object.assign(state, { openedAt: at, opened: true });
}

/**
 * The problem this game last opened or answered (Ila 2026-11-29): a built game reports its open item here, not on the
 * screen report, so her companion reads the open problem from the game's own report.
 */
export function lastOpenedItem(childId: string, nodeId: string | undefined): string | undefined {
  return nodeId ? lastItem.get(gameKey(childId, nodeId)) : undefined;
}

/** Code scores the answer from the item's frozen contract; the game's own claim is never used. */
export function noteItemAnswer(childId: string, nodeId: string, itemId: string, value: string, readCycle: LearningCycleRecordV2 | null | undefined | (() => LearningCycleRecordV2 | null | undefined), at = Date.now()): void {
  const state = stateFor(childId, nodeId, itemId, at);
  let cycle: LearningCycleRecordV2 | null | undefined;
  try { cycle = typeof readCycle === "function" ? readCycle() : readCycle; }
  catch (error) { console.warn(` 🎮 [item-attempts] [chart-unavailable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`); }
  const node = cycle?.nodes.find(candidate => candidate.nodeId === nodeId);
  const math = node?.evidenceContract.itemContracts?.[itemId], word = node?.evidenceContract.spellingItems?.[itemId];
  const correct = math ? scoreMathResponse(math as never, value).correct : word ? scoreSpellingRecall(word, value).correct : undefined;
  if (state.answers.length < MAX_ANSWERS) state.answers.push({ value: value.slice(0, 60), at, ...(typeof correct === "boolean" ? { correct } : {}) });
  console.log(` 🎮 [item-attempts] [answer] child=${childId} node=${nodeId} item=${itemId} try=${state.answers.length} result=${correct === undefined ? "not-scored" : correct ? "right" : "not-right"}`);
}


/** She has already answered this problem right in this game: its answer is no longer private. */
export function itemAnsweredRight(childId: string, nodeId: string, itemId: string): boolean {
  return Boolean(items.get(gameKey(childId, nodeId))?.get(itemId)?.answers.some(answer => answer.correct === true));
}

/** The game showed her a hint on this problem: every later try on it is helped (BUGS.md 2026-11-08, owner 2026-11-13). */
export function noteItemHint(childId: string, nodeId: string, itemId: string, at = Date.now()): void {
  const state = stateFor(childId, nodeId, itemId, at);
  if (state.hintBeforeTry === undefined) state.hintBeforeTry = state.answers.length;
  console.log(` 🎮 [item-attempts] [hint] child=${childId} node=${nodeId} item=${itemId} before_try=${state.answers.length + 1}`);
}

/** Whether the game showed a hint on this word in this game, under any name it used: the item id, its short id or the
 * word itself (games report the word). Every later answer on it is helped (BUGS.md S30). */
export function itemWasHinted(childId: string, nodeId: string, names: string[]): boolean {
  const game = items.get(gameKey(childId, nodeId));
  return names.some(name => Boolean(name) && game?.get(name)?.hintBeforeTry !== undefined);
}

// A finished game's tries wait here for its completion to save them; the companion's live view starts clean.
const finished = new Map<string, Map<string, ItemState>>();

/** The game ended: its tries are held for saving, not dropped (clearing raced the completion, BUGS.md 2026-11-13). */
export function finishItemAttempts(childId: string, nodeId: string): void {
  const key = gameKey(childId, nodeId), game = items.get(key);
  items.delete(key);
  if (!game) return;
  if (finished.size >= MAX_GAMES) finished.delete(finished.keys().next().value!);
  finished.set(key, game);
}

/** The games she has answered in and not ended, with how many tries each holds in memory. */
export function openTryCounts(childId: string): Map<string, number> {
  const prefix = gameKey(childId, "");
  return new Map([...items].filter(([key]) => key.startsWith(prefix))
    .map(([key, game]) => [key.slice(prefix.length), [...game.values()].reduce((sum, state) => sum + state.answers.length, 0)] as const)
    .filter(([, count]) => count > 0));
}

export const childrenWithOpenGames = (): string[] => [...new Set([...items.keys()].map(key => key.split("\u0000")[0]!))];

/** Every try code saw on this game, per problem in order, taken once at completion (BUGS.md 2026-11-13). */
export type ServerTry = { attemptedValue: string; hinted?: true; responseTime?: ResponseTime };
/** TIMING-01: Sunny's server clock, never the game's: problem opened to her first try, then try to try. */
function serverTime(state: ItemState, index: number): ResponseTime | undefined {
  const since = index ? "previous_try" : state.opened ? "item_opened" : undefined;
  const ms = since && responseMs(state.answers[index]!.at - (index ? state.answers[index - 1]!.at : state.openedAt), "sunny_server");
  return since && ms !== undefined ? { ms, since, measuredBy: "sunny_server" } : undefined;
}
/** unfinishedOnly: a game closed without ending; a finished game's tries stay for its completion. */
export function takeServerTries(childId: string, nodeId: string, opts: { unfinishedOnly?: boolean } = {}): Map<string, ServerTry[]> {
  const key = gameKey(childId, nodeId);
  const game = opts.unfinishedOnly ? items.get(key) : items.get(key) ?? finished.get(key);
  items.delete(key);
  if (!opts.unfinishedOnly) finished.delete(key);
  return new Map([...(game ?? new Map<string, ItemState>()).entries()].filter(([, state]) => state.answers.length).map(([itemId, state]) =>
    [itemId, state.answers.map((answer, index) => { const responseTime = serverTime(state, index);
      return { attemptedValue: answer.value, ...(state.hintBeforeTry !== undefined && index >= state.hintBeforeTry ? { hinted: true as const } : {}), ...(responseTime ? { responseTime } : {}) }; })]));
}

type TriedRow = { target: string; attemptedValue?: string; tries?: Array<{ attemptedValue?: string; hinted?: boolean }> } & Record<string, unknown>;
/**
 * A built game's summary can list fewer tries than she made (Reina 2026-11-13: 6, 6, 8 saved as one right first try)
 * and never knows which came after a hint. Code's own record wins when it saw more tries, or as many with a hint shown;
 * the game's wins only when it saw more than code did.
 */
export function withServerTries<T extends TriedRow>(rows: T[], serverTries: ReadonlyMap<string, ServerTry[]>): T[] {
  return rows.map(row => {
    const seen = serverTries.get(row.target);
    const reported = Array.isArray(row.tries) ? row.tries.length : 1;
    if (!seen || seen.length < reported || (seen.length === reported && !seen.some(entry => entry.hinted))) return row;
    console.log(` 🎮 [item-attempts] [tries-restored] item=${row.target} game_reported=${reported} code_saw=${seen.length} hinted=${seen.filter(entry => entry.hinted).length}`);
    return { ...row, tries: seen.map(({ responseTime: _time, ...entry }) => entry) };
  });
}

/**
 * TIMING-01: Sunny's clock for each try of the rows to be saved (after withServerTries), keyed by problem, in try order.
 * A try is timed only when code saw the same answer at the same place; the rest stay untimed. A Map, so nothing a
 * kiosk sends as JSON can claim to be Sunny's clock.
 */
export function serverResponseTimes(rows: TriedRow[], serverTries: ReadonlyMap<string, ServerTry[]>): Map<string, Array<ResponseTime | null>> {
  const times = new Map<string, Array<ResponseTime | null>>();
  for (const row of rows) {
    const seen = serverTries.get(row.target);
    // The tries the completion saves, as it reads them: only tries with an answer, in order (learningCycleRuntime triesOf).
    const answered = (Array.isArray(row.tries) ? row.tries : []).flatMap(entry => typeof entry?.attemptedValue === "string" ? [entry.attemptedValue.slice(0, 200)] : []).slice(0, 20);
    const values = answered.length ? answered : [row.attemptedValue];
    const timed = values.map((value, index) => { const at = seen?.[index]; return at && at.attemptedValue === value ? at.responseTime ?? null : null; });
    if (!timed.some(Boolean)) continue;
    times.set(row.target, timed);
    console.log(` 🎮 [item-attempts] [times-kept] item=${row.target} timed=${timed.filter(Boolean).length} of=${values.length}`);
  }
  return times;
}

const span = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 120 ? `${s} second${s === 1 ? "" : "s"}` : `${Math.round(s / 60)} minutes`; };

export function itemAttemptFacts(childId: string, nodeId: string | undefined, itemId: string | undefined, now = Date.now()): string {
  const state = nodeId && itemId ? items.get(gameKey(childId, nodeId))?.get(itemId) : undefined;
  if (!state) return "";
  const open = `This problem: on her screen ${span(now - state.openedAt)}`;
  if (!state.answers.length) return `${open}; she has not answered it yet.`;
  const list = state.answers.map(answer => `${answer.value} (${answer.correct === undefined ? "not scored" : answer.correct ? "right" : "not right"})`).join(", ");
  const last = state.answers.at(-1)!, before = state.answers.at(-2);
  return `${open}; her answers so far: ${list}; her last answer ${span(now - last.at)} ago${before ? `, ${span(last.at - before.at)} after the one before` : ""}.`;
}

/** A try further from the word than this is not described letter by letter. */
const MAX_DIFFERENCES = 3;
const lettersOf = (text: string) => (text.normalize("NFC").toLowerCase().match(/[a-z]+/g) ?? []).join("");
/** How a try differs from the word, one plain sentence per letter; null when they match or are too far apart. */
export function tryDifference(attempt: string, word: string): string[] | null {
  const a = lettersOf(attempt), w = lettersOf(word);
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

/**
 * Her latest try on the open spelling word, compared with the word by code (parent, 2026-12-02: help on a repeated miss
 * did not point at the letter she had wrong). A fact only: what to say about it is her companion's. Nothing before a
 * try, once she has it right, or when the try is too far from the word to describe.
 */
export function itemTryDifferenceFact(childId: string, nodeId: string | undefined, itemId: string | undefined, word: string | undefined): string {
  const last = nodeId && itemId ? items.get(gameKey(childId, nodeId))?.get(itemId)?.answers.at(-1) : undefined;
  const found = last?.correct === false && word ? tryDifference(last.value, word) : null;
  if (!last || !found) return "";
  console.log(` 🎮 [item-attempts] [try-difference] child=${childId} node=${nodeId} item=${itemId} differences=${found.length}`);
  return `[Her latest try, compared with the word by code]\nShe typed "${last.value}". The word is "${word}".\n${found.map(line => `- ${line}`).join("\n")}`;
}

/** Her pace facts from her chart: recorded traits and how she has answered on this homework, counted by code. */
export function childPaceFacts(demographics: { diagnoses?: string[]; attentionSpan?: string } | undefined, cycle: Pick<LearningCycleRecordV2, "observations"> | null | undefined): string {
  const lines: string[] = [];
  if (demographics) lines.push(`Her chart: diagnoses ${demographics.diagnoses?.length ? demographics.diagnoses.join(", ") : "none recorded"}; attention span ${demographics.attentionSpan ?? "not recorded"}.`);
  const rows = (cycle?.observations ?? []).filter(row => row.confounds.includes("first_try") || row.confounds.includes("retry"));
  if (rows.length) {
    const first = rows.filter(row => row.confounds.includes("first_try"));
    const retried = new Set(rows.filter(row => row.confounds.includes("retry")).map(row => row.itemId));
    const repeatedWrong = new Set(rows.flatMap((row, index) => {
      const previous = rows.slice(0, index).reverse().find(candidate => candidate.itemId === row.itemId);
      return previous && previous.result.correct === false && row.result.correct === false && previous.childResponse === row.childResponse ? [row.itemId] : [];
    }));
    lines.push(`On this homework so far: first tries ${first.length}, right ${first.filter(row => row.result.correct === true).length}; she tried again after her first try on ${retried.size} problem${retried.size === 1 ? "" : "s"}; the same wrong answer twice in a row on ${repeatedWrong.size} problem${repeatedWrong.size === 1 ? "" : "s"}.`);
  }
  return lines.length ? ["[Her pace, from her chart]", ...lines].join("\n") : "";
}
