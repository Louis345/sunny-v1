import { gradeBlindAnswer, type BlindCheckSkill, type CheckpointId } from "./blindCheck";
import { proofCheck, proofVerdict, type LessonProof, type ProofItem } from "./classroomProof";
import { bonusSkills, runCheckpoint, runId, type BonusState, type CheckRecord, type TutorLoop } from "./bonusPhase";
import { metPrompts } from "./practiceLoop";
import { currentLoop, masteryPassed, notYets, veryLow } from "./tutorDoor";
import { libraryGameHtml } from "../engine/libraryGames";

/**
 * The Classroom lesson after a very low first check (owner, 2026-12-23) or a not-yet (TUTOR-02 part 3, docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md,
 * "If she does not pass: the Classroom"). The tutor's one lesson call delivers a script of the room's own steps in place
 * of its page. Code owns the truth here: which steps exist, that the script is bounded, that no answer shows while she is
 * asked, that no test question comes back, and the record of each lesson (an intervention). What to teach and how is the
 * tutor's call. Pure, except classroomPage (it reads the engine page from disk).
 */
export const MAX_CLASSROOM_STEPS = 60;
const MAX_LINE = 200;
const MAX_NOTE = 600;
const MAX_BRANCH_DEPTH = 2;
const MAX_PROBLEMS = 12;
const MOODS = ["warm", "happy", "excited", "proud", "surprised", "thinking", "curious", "gentle", "sad", "neutral"];
const GESTURES = ["wave", "surprise_jump", "ponder_moment", "dance_victory", "silly_dancing"];
/** Steps that redraw the whole board or move the clock: a branch cannot use them, so the board after a question is the same either way. */
const FRAME_STEPS = new Set(["clearBoard", "drawNumberLine", "showPlaceValue", "showClock", "moveClock", "showGrid", "showGroups", "showColumns"]);
const MAX_CLOCK_MOVE = 180;
const MAX_SIDE = 12;

/** The room's real steps, as plumbing facts with one neutral example. Nothing about how to teach. Pinned by a test. */
export const CLASSROOM_CONTRACT = [
  "Technical facts about where this lesson runs (not teaching advice):",
  "- This lesson runs in the Classroom: a 3D room on Sunny's kiosk where her companion stands at a chalkboard, works the board, and your lines are read aloud with a caption in a narrator's voice, not her companion's. You deliver it as classroomLesson: cause (what you think is behind her misses), approach (how this lesson teaches it) and steps.",
  "- steps is a list. Each step is a list: the step's name, then its arguments. Steps play in order, one at a time. These are all the steps the room has:",
  `  ["say", line, mood?] the narrator says one line of at most ${MAX_LINE} characters. mood is one of: ${MOODS.join(", ")}.`,
  `  ["gesture", name] one of: ${GESTURES.join(", ")}.`,
  '  ["celebrate"] confetti and a dance.',
  '  ["clearBoard"] wipes the board.',
  '  ["drawNumberLine", from, to] chalks a number line on an empty board: whole numbers from 0 to 9999, at most 1000 apart. Its ticks carry no numbers.',
  '  ["placeHouse", n] a house labelled n on the line.',
  '  ["placeNumber", n] a marker labelled n on the line.',
  '  ["showTens", n] the marker\'s leading digits grow and a dotted line ties them to the lower house.',
  '  ["markHalfway", a, b] a flag labelled with the middle of a and b.',
  '  ["countSteps", n, target] chalk hops from n to target and a bubble with the count. Up to 12 steps are numbered one by one; more than 12 hop by tens, and then target is a multiple of 10.',
  '  ["showCloser", n] after two countSteps: lights the house with the smaller count.',
  '  ["walkTo", n, target] the marker hops to target, its label changes to target, and the board writes n -> target. More than 12 steps: target is a multiple of 10.',
  '  ["showPlaceValue", n, focus?] takes the whole board: n (0 to 999) in hundreds, tens and ones columns, each digit with its blocks. focus (100, 10 or 1) lights one column.',
  '  ["showClock", hour, minute] takes the whole board: an analog clock face with its numerals 1 to 12 and both hands at that time. hour is 1 to 12, minute is 0 to 59.',
  `  ["moveClock", minutes] after showClock: the hands sweep forward 1 to ${MAX_CLOCK_MOVE} minutes, and each hop leaves a chalk mark with its own size: first to the next hour when the move goes past it, then whole hours, then fives. The total is not written.`,
  `  ["showGrid", rows, columns] takes the whole board: a rectangle of unit squares, 1 to ${MAX_SIDE} each way, with its two side lengths written beside it. The number of squares is not written.`,
  '  ["fillGrid"] after showGrid: colours the squares in, one row at a time. It writes no numbers.',
  `  ["showGroups", groups, each] takes the whole board: that many circles (1 to ${MAX_SIDE}) with that many dots in each (1 to ${MAX_SIDE}). It writes no numbers.`,
  '  ["showColumns", a, op, b] takes the whole board: a over b, lined up by place, with a line and an empty answer row. op is "+" or "-"; a and b are whole numbers from 0 to 999, and for "-" b is not more than a.',
  '  ["writeDigit", place, digit] after showColumns: writes one digit (0 to 9, the true digit of the answer) in the answer row at place 1, 10 or 100 (and 1000 for "+"). When that column carries or regroups, the board marks it: a small 1 over the next column, or the crossed-out digits with their new values over them.',
  '  ["askNumber", question, answer, branches?] she types a whole number (up to 4 digits) on a number pad.',
  '  ["ask", question, choices, answer, branches?] she taps one of 2 to 4 cards. choices are whole numbers or short words; answer is one of them.',
  `  branches is optional: {"right": [steps], "wrong": [steps]}, played after her answer, at most two questions deep. A branch cannot use ${[...FRAME_STEPS].join(", ")}.`,
  "- The board draws only these pieces. It takes no free writing, no pictures, no drawing code and no video.",
  "- What counts as showing on the board: every number it has written. That is labels and counts, the clock's time (its hour, its minutes, and the two read together), a move's hop sizes, a grid's two side lengths, both numbers of showColumns, each written digit, the answer row as far as it reads from the ones, and carry or regroup marks. The clock face's own numerals, dots and squares do not count.",
  `- Code checks the script before she sees it, and returns it to you once if it finds: an unknown step or argument; more than ${MAX_CLASSROOM_STEPS} steps in all; no question with an answer on the main path; a typed question whose answer is showing on the board or in the question's own words; a card question whose answer is showing on the board (a house counts only when no other choice is a house too) or is the only choice its words name; a question from one of her tests or checks.`,
  "- Right after the lesson, before any practice, she answers 6 new questions on her own, written by code: 3 asked the way her checks ask, and 3 that ask for the same idea in a different way. Those 6, and her test on a later day, are how the lesson is judged. If it did not teach the idea or did not carry over, you are asked for a new version (at most 3 on a skill), with the questions she missed.",
  "- Each answer she gives is recorded as practice, never as a check. The lesson ends after the last step, and then lights one bar.",
  '- Example of the format only: [["say","Hello.","warm"],["drawNumberLine",20,30],["placeHouse",20],["placeHouse",30],["placeNumber",24],["askNumber","How many steps from 24 to 30?",6,{"right":[["say","Yes."]],"wrong":[["countSteps",24,30]]}],["celebrate"]]',
].join("\n");

export type ClassroomScript = { cause: string; approach: string; steps: unknown[] };

type Columns = { a: number; op: "+" | "-"; b: number; /** Answer-row digits by column (0 = ones). */ written: Map<number, number> };
type Board = {
  line: { from: number; to: number } | null; houses: number[]; token: boolean; counts: { dist: number; target: number }[];
  /** The time on the clock in minutes (hour * 60 + minute), whether a grid is up, the column sum. One whole-board drawing at a time. */
  clock: number | null; grid: boolean; sum: Columns | null;
  /** Numbers the board shows that are not houses. */ marks: Set<string>;
};
type Check = { problems: string[]; steps: number; graded: number; forbidden: string[] };
const emptyBoard = (): Board => ({ line: null, houses: [], token: false, counts: [], clock: null, grid: false, sum: null, marks: new Set() });

// ---- what the clock and the column sum write. The same arithmetic as the engine page (clockHops, regroup); a test runs both. ----
/** A move as the hops the board marks: to the next hour when the move goes past it, then whole hours, then fives. */
function clockHops(from: number, minutes: number): number[] {
  const hops: number[] = [];
  let t = from, left = minutes;
  const hop = (n: number) => { hops.push(n); t += n; left -= n; };
  const toHour = (60 - (t % 60)) % 60;
  if (toHour && left > toHour) hop(toHour);
  // Law 2: every hop is at least one minute, so at most `minutes` turns; the guard is the bound on a move.
  for (let i = 0; left > 0 && i < MAX_CLOCK_MOVE; i++) hop(left >= 60 && t % 60 === 0 ? 60 : Math.min(left, 5 - (t % 5)));
  return hops;
}
/** The clock's time as she could read or type it: the hour, the minutes, and the two together. */
function timeMarks(t: number): string[] {
  const hour = ((Math.floor(t / 60) + 11) % 12) + 1, minute = String(t % 60).padStart(2, "0");
  return [String(hour), String(t % 60), `${hour}${minute}`, `${hour} ${minute}`];
}
const digitAt = (n: number, column: number) => Math.floor(n / 10 ** column) % 10;
/** What writing the answer digit of `column` adds besides the digit: the carried 1, or a trade (this column's new value, the lender's, and 9 on each zero it passes through). */
function regroupMarks(sum: Columns, column: number): string[] {
  const into = [0]; // the carry (or the borrow) into each column
  for (let j = 0; j < 4; j++) into.push(sum.op === "+" ? +(digitAt(sum.a, j) + digitAt(sum.b, j) + into[j]! >= 10) : +(digitAt(sum.a, j) - into[j]! < digitAt(sum.b, j)));
  if (!into[column + 1] || digitAt(sum.a, column) < into[column]!) return []; // no carry or trade here, or an earlier trade already made this zero a 9
  if (sum.op === "+") return ["1"];
  const out = [String(digitAt(sum.a, column) - into[column]! + 10)];
  for (let j = column + 1; j < 4; j++) { out.push(String(digitAt(sum.a, j) ? digitAt(sum.a, j) - 1 : 9)); if (digitAt(sum.a, j)) break; }
  return out;
}
const whole = (value: unknown, min = 0, max = 9999): value is number => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
const line = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= MAX_LINE && !/[<>\u0000-\u001f]/.test(value);
const words = (text: string): string[] => text.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
const flat = (text: string): string => words(text).join(" ");

/** One question, checked against what is on screen when it is asked: the board, the cards, and its own words. */
function questionProblems(at: string, board: Board, question: string, answer: string | number, choices: Array<string | number> | null): string[] {
  const out: string[] = [];
  const shown = String(answer).toLowerCase();
  const said = new Set(words(question));
  const named = (choice: string | number) => { const parts = words(String(choice)); return parts.length > 0 && parts.every((part) => said.has(part)); };
  const isHouse = (choice: string | number) => board.houses.includes(Number(choice));
  if (board.marks.has(shown)) out.push(`${at}: the answer ${shown} is on the board when it is asked`);
  else if (isHouse(answer) && !(choices ?? []).some((choice) => String(choice) !== String(answer) && isHouse(choice))) out.push(`${at}: the answer ${shown} is on the board when it is asked (a house, with no other choice beside it)`);
  if (named(answer) && !(choices && choices.every(named))) out.push(`${at}: the answer ${shown} is in the question's own words`);
  return out;
}

function checkSteps(steps: unknown, board: Board, depth: number, where: string, check: Check): void {
  if (!Array.isArray(steps)) { check.problems.push(`${where || "steps"}: not a list of steps`); return; }
  steps.forEach((step, index) => {
    const at = `${where}step ${index + 1}`;
    check.steps += 1;
    if (!Array.isArray(step) || typeof step[0] !== "string") { check.problems.push(`${at}: not a list that starts with a step name`); return; }
    const [name, ...args] = step as [string, ...unknown[]];
    const bad = (why: string) => { check.problems.push(`${at} (${name}): ${why}`); };
    const count = (max: number, min = max) => (args.length < min || args.length > max ? (bad(`takes ${min === max ? max : `${min} to ${max}`} argument(s)`), false) : true);
    const onLine = (n: unknown): n is number => whole(n) && board.line !== null && n >= board.line.from && n <= board.line.to;
    const needLine = () => (board.line ? true : (bad("needs a number line on the board first"), false));
    if (depth > 0 && FRAME_STEPS.has(name)) { bad("cannot be used inside a branch"); return; }
    switch (name) {
      case "say":
        if (!count(2, 1)) return;
        if (!line(args[0])) bad(`the line is 1 to ${MAX_LINE} characters of plain text`);
        if (args[1] !== undefined && !MOODS.includes(args[1] as string)) bad(`mood is one of ${MOODS.join(", ")}`);
        return;
      case "gesture":
        if (count(1) && !GESTURES.includes(args[0] as string)) bad(`gesture is one of ${GESTURES.join(", ")}`);
        return;
      case "celebrate":
        count(0);
        return;
      case "clearBoard":
        if (count(0)) Object.assign(board, emptyBoard());
        return;
      case "drawNumberLine": {
        if (!count(2)) return;
        const [from, to] = args;
        if (!whole(from) || !whole(to) || to <= from || to - from > 1000) { bad("a number line runs between two whole numbers from 0 to 9999, at most 1000 apart"); return; }
        if (board.line) { bad("the board already has a number line; clearBoard first"); return; }
        Object.assign(board, emptyBoard(), { line: { from, to } });
        return;
      }
      case "placeHouse":
        if (!count(1) || !needLine()) return;
        if (!onLine(args[0])) { bad("the house is a whole number on the number line"); return; }
        if (board.houses.length >= 4) { bad("the number line holds at most 4 houses"); return; }
        board.houses.push(args[0]);
        return;
      case "placeNumber":
        if (!count(1) || !needLine()) return;
        if (!onLine(args[0])) { bad("the number is a whole number on the number line"); return; }
        board.token = true;
        board.marks.add(String(args[0]));
        return;
      case "showTens":
        if (!count(1) || !needLine()) return;
        if (!board.token || !board.houses.length) bad("needs a placed number and a house first");
        return;
      case "markHalfway":
        if (!count(2) || !needLine()) return;
        if (!onLine(args[0]) || !onLine(args[1]) || args[0] === args[1]) { bad("takes two different whole numbers on the number line"); return; }
        board.marks.add(String((args[0] + args[1]) / 2));
        return;
      case "countSteps":
      case "walkTo": {
        if (!count(2) || !needLine()) return;
        const [n, target] = args;
        if (!onLine(n) || !onLine(target) || n === target) { bad("takes two different whole numbers on the number line"); return; }
        const dist = Math.abs(target - n);
        // Law 2: more than 12 steps hop by tens in the engine, and that only ends on a multiple of ten.
        if (dist > 12 && target % 10 !== 0) { bad("more than 12 steps hop by tens, so the target is a multiple of 10"); return; }
        if (name === "walkTo") {
          if (!board.token) { bad("needs a placed number first"); return; }
          board.marks.add(String(n)).add(String(target));
          return;
        }
        if (board.counts.length >= 6) { bad("the board holds at most 6 counts; clearBoard first"); return; }
        board.counts.push({ dist, target });
        board.marks.add(String(dist));
        if (dist <= 12) for (let hop = 1; hop <= dist; hop++) board.marks.add(String(hop));
        return;
      }
      case "showCloser": {
        if (!count(1)) return;
        const [a, b] = board.counts.slice(-2);
        if (!a || !b) { bad("needs two countSteps first"); return; }
        board.marks.add(String((a.dist <= b.dist ? a : b).target));
        return;
      }
      case "showPlaceValue": {
        if (!count(2, 1)) return;
        if (!whole(args[0], 0, 999)) { bad("takes a whole number from 0 to 999"); return; }
        if (args[1] !== undefined && ![100, 10, 1].includes(args[1] as number)) { bad("focus is 100, 10 or 1"); return; }
        const digits = String(args[0]);
        Object.assign(board, emptyBoard());
        board.marks.add(digits);
        for (const digit of digits) board.marks.add(digit);
        for (const place of ["1", "10", "100"].slice(0, digits.length)) board.marks.add(place);
        return;
      }
      case "showClock":
        if (!count(2)) return;
        if (!whole(args[0], 1, 12) || !whole(args[1], 0, 59)) { bad("hour is 1 to 12 and minute is 0 to 59"); return; }
        Object.assign(board, emptyBoard(), { clock: args[0] * 60 + args[1] });
        for (const mark of timeMarks(board.clock!)) board.marks.add(mark);
        return;
      case "moveClock":
        if (!count(1)) return;
        if (board.clock === null) { bad("needs showClock first"); return; }
        if (!whole(args[0], 1, MAX_CLOCK_MOVE)) { bad(`moves 1 to ${MAX_CLOCK_MOVE} whole minutes`); return; }
        for (const hop of clockHops(board.clock, args[0])) board.marks.add(String(hop === 60 ? 1 : hop));
        board.clock += args[0];
        for (const mark of timeMarks(board.clock)) board.marks.add(mark);
        return;
      case "showGrid":
      case "showGroups":
        if (!count(2)) return;
        if (!whole(args[0], 1, MAX_SIDE) || !whole(args[1], 1, MAX_SIDE)) { bad(`takes two whole numbers from 1 to ${MAX_SIDE}`); return; }
        Object.assign(board, emptyBoard(), { grid: name === "showGrid" });
        if (board.grid) board.marks.add(String(args[0])).add(String(args[1]));
        return;
      case "fillGrid":
        if (count(0) && !board.grid) bad("needs showGrid first");
        return;
      case "showColumns": {
        if (!count(3)) return;
        const [a, op, b] = args;
        if (!whole(a, 0, 999) || !whole(b, 0, 999) || (op !== "+" && op !== "-") || (op === "-" && b > a)) { bad('takes a, "+" or "-", b: whole numbers from 0 to 999, and for "-" b is not more than a'); return; }
        Object.assign(board, emptyBoard(), { sum: { a, op, b, written: new Map() } });
        board.marks.add(String(a)).add(String(b));
        return;
      }
      case "writeDigit": {
        if (!count(2)) return;
        const sum = board.sum;
        if (!sum) { bad("needs showColumns first"); return; }
        const column = [1, 10, 100, 1000].indexOf(args[0] as number);
        if (column < 0 || (column === 3 && sum.op !== "+") || !whole(args[1], 0, 9)) { bad('takes a place (1, 10 or 100, and 1000 for "+") and a digit from 0 to 9'); return; }
        if (args[1] !== digitAt(sum.op === "+" ? sum.a + sum.b : sum.a - sum.b, column)) { bad(`${args[1]} is not the digit that ${sum.a} ${sum.op} ${sum.b} has there`); return; }
        sum.written.set(column, args[1]);
        board.marks.add(String(args[1]));
        for (const mark of regroupMarks(sum, column)) board.marks.add(mark);
        // The answer row as far as it reads from the ones: 3, then 23, then 623.
        for (let j = 0, row = ""; sum.written.has(j); j++) { row = sum.written.get(j) + row; board.marks.add(String(Number(row))).add(row); }
        return;
      }
      case "ask":
      case "askNumber": {
        const typed = name === "askNumber";
        if (!count(typed ? 3 : 4, typed ? 2 : 3)) return;
        const question = args[0];
        const answer = typed ? args[1] : args[2];
        const branches = typed ? args[2] : args[3];
        if (!line(question)) { bad(`the question is 1 to ${MAX_LINE} characters of plain text`); return; }
        let choices: Array<string | number> | null = null;
        if (!typed) {
          const raw = args[1];
          const fine = (choice: unknown): choice is string | number => whole(choice) || (typeof choice === "string" && /^[\p{L}\p{N} '-]{1,24}$/u.test(choice) && choice.trim().length > 0);
          if (!Array.isArray(raw) || raw.length < 2 || raw.length > 4 || !raw.every(fine) || new Set(raw.map(String)).size !== raw.length) { bad("choices are 2 to 4 different whole numbers or short words"); return; }
          choices = raw;
          if (answer != null && !choices.some((choice) => String(choice) === String(answer))) { bad("the answer is one of its choices"); return; }
        } else if (answer != null && !whole(answer)) { bad("the answer is a whole number from 0 to 9999"); return; }
        if (answer != null) {
          if (depth === 0) check.graded += 1;
          check.problems.push(...questionProblems(`${at} (${name})`, board, question, answer as string | number, choices));
        }
        const asked = flat(question);
        if (check.forbidden.some((met) => met === asked || (met.length >= 12 && asked.includes(met)) || (asked.length >= 12 && met.includes(asked)))) bad("this question is from a test or check she took");
        if (branches === undefined) return;
        if (!branches || typeof branches !== "object" || Array.isArray(branches) || Object.keys(branches).some((key) => key !== "right" && key !== "wrong")) { bad('branches is {"right": [steps], "wrong": [steps]}'); return; }
        if (depth >= MAX_BRANCH_DEPTH) { bad(`branches go at most ${MAX_BRANCH_DEPTH} questions deep`); return; }
        // Each branch starts from the board as asked; what either one adds counts as showing afterwards.
        for (const side of ["right", "wrong"] as const) {
          const next = (branches as Record<string, unknown>)[side];
          if (next === undefined) continue;
          const copy: Board = { ...board, houses: [...board.houses], counts: [...board.counts], marks: new Set(board.marks), sum: board.sum && { ...board.sum, written: new Map(board.sum.written) } };
          checkSteps(next, copy, depth + 1, `${at} ${side} `, check);
          for (const mark of copy.marks) board.marks.add(mark);
          for (const house of copy.houses) if (!board.houses.includes(house)) board.houses.push(house);
          board.token ||= copy.token;
          if (copy.counts.length > board.counts.length) board.counts = copy.counts;
          for (const [column, digit] of copy.sum?.written ?? []) board.sum?.written.set(column, digit);
        }
        return;
      }
      default:
        bad(name === "showPiece" || name === "playClip" ? `${name} is not available in the tutor door` : "the room has no such step");
    }
  });
}

/** Why code will not play this script; empty = it can play. `forbidden` = every question she met on a test or check of this skill. */
export function classroomScriptProblems(lesson: unknown, input: { forbidden: string[] }): string[] {
  if (!lesson || typeof lesson !== "object" || Array.isArray(lesson)) return ["classroomLesson is missing"];
  const raw = lesson as Record<string, unknown>;
  const check: Check = { problems: [], steps: 0, graded: 0, forbidden: input.forbidden.map(flat).filter(Boolean) };
  for (const key of ["cause", "approach"] as const) {
    if (typeof raw[key] !== "string" || !raw[key].trim() || raw[key].length > MAX_NOTE) check.problems.push(`${key} is 1 to ${MAX_NOTE} characters of text`);
  }
  for (const key of Object.keys(raw)) if (!["cause", "approach", "steps"].includes(key)) check.problems.push(`${key} is not accepted: the lesson is cause, approach and steps only`);
  checkSteps(raw.steps, emptyBoard(), 0, "", check);
  if (check.steps > MAX_CLASSROOM_STEPS) check.problems.push(`more than ${MAX_CLASSROOM_STEPS} steps in all (${check.steps})`);
  if (Array.isArray(raw.steps) && !check.graded) check.problems.push("no question with an answer on the main path");
  return check.problems.slice(0, MAX_PROBLEMS);
}

/** Shown in the door when her lesson's data cannot be read: it tells the door at once, and plays nothing. */
export const CLASSROOM_BROKEN_PAGE = `<!doctype html><html><body><script>parent.postMessage({ type: "bonus_broken", reason: "lesson_unavailable" }, "*");</script></body></html>`;

/** The page she plays: the existing Classroom engine with her checked steps inside as JSON, marked for the tutor door. */
export function classroomPage(input: { childId: string; bonusId: string; steps: unknown[]; rootDir?: string }): string {
  const lessonJson = JSON.stringify({ door: true, lessonId: input.bonusId, steps: input.steps });
  return libraryGameHtml({ id: "elli-classroom", childId: input.childId, nodeId: `tutor-door-${input.bonusId}`, items: [], lessonJson, ...(input.rootDir ? { rootDir: input.rootDir } : {}) }).html;
}

// ---- the intervention record: one per Classroom lesson ----

type TestRef = { checkpoint: CheckpointId; right: number; total: number; wordRight: number; wordTotal: number };
export type Intervention = {
  bonusId: string;
  runId: string;
  loop: number;
  skill: BlindCheckSkill;
  builtAt: string;
  /** ready = made, not finished yet; set-aside = she had not finished it when the next test was graded. */
  status: "ready" | "finished" | "broken" | "set-aside";
  /** What she missed on the test before, with the answer she gave. */
  misses: { question: string; herAnswer: string; kind: "drill" | "word problem" }[];
  /** The tutor's reading of what is behind the misses, and how its lesson taught it. The tutor's view, not a finding. */
  cause: string;
  approach: string;
  testBefore: TestRef;
  finishedAt?: string;
  /** Her answers inside the lesson, as the lesson counted them: practice, never a check. */
  ownScore?: { right: number; total: number };
  brokenAt?: string;
  brokenReason?: string;
  /** The next test on this skill in this run, once graded. Absent = not known. Only a finished lesson gets one. */
  testAfter?: TestRef & { outcome: "passed" | "not-yet" };
  /** What else happened between the two tests, so a better score is never read as the lesson's alone. */
  practiceSetsBetweenTests?: number;
  otherLessonsBetweenTests?: string[];
  /** 1 for her first Classroom lesson on this skill, then one more for each new one. Absent in older records. */
  version?: number;
  costUsd?: number;
  /** The six questions right after the lesson and her first-try answers (classroomProof.ts). Absent = this skill has no different-way questions yet. */
  proof?: { items: ProofItem[]; answers: ProofReply[]; gradedAt?: string };
};
export type ProofReply = { itemId: string; response: string; correct: boolean; answeredAt: string; readAloud?: boolean };

const testRef = (test: Pick<TutorLoop["test"], "checkpoint" | "right" | "total" | "farRight" | "farTotal">): TestRef => ({ checkpoint: test.checkpoint, right: test.right, total: test.total, wordRight: test.farRight, wordTotal: test.farTotal });
const runOf = (row: { runId?: string }) => row.runId ?? "r1";

/** Her first check of this run on the skill being taught. */
const firstCheck = (state: BonusState): CheckRecord | undefined => {
  const skill = bonusSkills(state)?.taught;
  return state.checks.find((row) => row.skill === skill && row.checkpoint === runCheckpoint("day0", runId(state)));
};
/** Law 2: at most this many Classroom lessons on one skill in a run; then the parent hears, and the lesson is not made a fourth time. */
export const MAX_LESSON_VERSIONS = 3;
const onSkill = (state: BonusState): Intervention[] => {
  const skill = bonusSkills(state)?.taught;
  return (state.interventions ?? []).filter((row) => row.skill === skill && row.runId === runId(state));
};
export const lessonVersion = (state: BonusState): number => (state.interventions ?? []).filter((row) => row.skill === bonusSkills(state)?.taught).length + 1;
const classroomOff = (state: BonusState) => state.noClassroom?.runId === runId(state) && state.noClassroom.loop === currentLoop(state);

/**
 * The Classroom is the lesson after a very low first check (she has not met the idea), and after a not-yet: the first
 * lesson of that loop, once. A lesson its six questions say did not teach it, or did not carry over, is made again.
 */
export function classroomDue(state: BonusState): boolean {
  const skills = bonusSkills(state);
  if (!skills || state.focus || classroomOff(state)) return false;
  if (reworkDue(state)) return true;
  const first = firstCheck(state);
  const finished = state.cycle?.finished.length ?? 0;
  if (notYets(state, skills.taught) === 0 && !(first && veryLow(first) && finished === 0)) return false;
  return !onSkill(state).some((row) => row.loop === currentLoop(state));
}

const FAILED: ReadonlySet<string> = new Set(["did-not-teach", "no-transfer"]);
/** Her latest lesson on the skill was judged and did not do its job. The lesson is at fault, never her. */
export function reworkDue(state: BonusState): boolean {
  if (!bonusSkills(state) || state.focus || classroomOff(state)) return false;
  const rows = onSkill(state);
  const last = rows.at(-1);
  return Boolean(last && rows.length < MAX_LESSON_VERSIONS && last.loop === currentLoop(state) && last.proof?.gradedAt && FAILED.has(proofVerdict(proofRow(state, last))));
}

/** The lesson whose six questions she still has to answer: it comes before any practice. */
export const lessonCheckOpen = (state: BonusState): Intervention | undefined =>
  (state.focus ? undefined : onSkill(state).find((row) => row.status === "finished" && row.proof && !row.proof.gradedAt));

/** Every fact the lesson itself showed: its lines and questions, each rectangle or group of dots, and its size with either side. */
function lessonFacts(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((step): string[] => {
    if (!Array.isArray(step)) return step && typeof step === "object" ? Object.values(step).flatMap(lessonFacts) : typeof step === "string" ? [step] : [];
    const [name, a, b] = step as [unknown, unknown, unknown];
    if ((name === "showGrid" || name === "showGroups") && typeof a === "number" && typeof b === "number") return [`${a} ${b}`, `${a * b} ${a}`, `${a * b} ${b}`];
    return lessonFacts(step);
  });
}

/** She finished the lesson: its six questions are written now, avoiding everything she met on checks, in practice and in the lesson. */
export function withLessonCheck(state: BonusState, bonusId: string, steps: unknown[]): BonusState {
  return withIntervention(state, bonusId, (row) => {
    if (row.status !== "finished" || row.proof) return row;
    const items = proofCheck({ childId: state.childId, skill: row.skill, lessonId: bonusId, seen: new Set([...metPrompts(state, row.skill), ...lessonFacts(steps)]) });
    return items ? { ...row, proof: { items, answers: [] } } : row;
  });
}

/** One answer on the six questions: her first real try, saved as she gives it. */
export function answerLessonCheck(state: BonusState, input: { itemId: string; response: string; readAloud?: boolean }, now: Date):
  { ok: true; state: BonusState; row: Intervention; finished: boolean } | { ok: false; status: number; error: string } {
  const open = lessonCheckOpen(state);
  const item = open?.proof!.items.find((row) => row.id === input.itemId);
  if (!open || !item) return { ok: false, status: open ? 400 : 409, error: open ? "bonus_check_bad_item" : "bonus_check_not_due" };
  if (!input.response.trim()) return { ok: false, status: 400, error: "bonus_check_empty_answer" };
  if (open.proof!.answers.some((row) => row.itemId === item.id)) return { ok: false, status: 409, error: "bonus_check_already_answered" };
  const at = now.toISOString();
  const answers = [...open.proof!.answers, { itemId: item.id, response: input.response, correct: gradeBlindAnswer(item, input.response), answeredAt: at, ...(input.readAloud === undefined ? {} : { readAloud: input.readAloud }) }];
  const finished = answers.length === open.proof!.items.length;
  const row: Intervention = { ...open, proof: { ...open.proof!, answers, ...(finished ? { gradedAt: at } : {}) } };
  return { ok: true, state: withIntervention(state, open.bonusId, () => row), row, finished };
}

/** One lesson as the scoreboard judges it. Only the newest finished lesson of a loop gets the test that closed the loop. */
export function proofRow(state: BonusState, row: Intervention): LessonProof {
  const way = new Map((row.proof?.items ?? []).map((item) => [item.id, item.way]));
  const later = (base: "retain30" | "retain60") => {
    const taken = state.checks.find((c) => c.skill === row.skill && c.checkpoint === runCheckpoint(base, row.runId));
    return taken ? { right: taken.right, total: taken.total, passed: masteryPassed({ right: taken.right, farRight: taken.farRight ?? 0 }) } : undefined;
  };
  const newest = (state.interventions ?? []).filter((other) => other.skill === row.skill && other.runId === row.runId && other.loop === row.loop && other.status === "finished").at(-1);
  const day30 = later("retain30"), day60 = later("retain60");
  return {
    childId: state.childId, lessonId: row.bonusId, skill: row.skill, version: row.version ?? 1,
    status: row.status === "finished" ? "finished" : row.status === "broken" ? "broken" : "ready",
    before: { right: row.testBefore.right, total: row.testBefore.total },
    after: row.proof?.gradedAt ? row.proof.answers.map((a) => ({ way: way.get(a.itemId)!, correct: a.correct })) : [],
    ...(row.testAfter && newest?.bonusId === row.bonusId ? { nextTest: { right: row.testAfter.right, total: row.testAfter.total, passed: row.testAfter.outcome === "passed" } } : {}),
    ...(day30 ? { day30 } : {}), ...(day60 ? { day60 } : {}),
    costUsd: row.costUsd ?? 0,
  };
}
export const proofRows = (state: BonusState): LessonProof[] => (state.interventions ?? []).map((row) => proofRow(state, row));

/** The record of a Classroom lesson that was just made, from the not-yet before it or, with none, her very low first check. */
export function startIntervention(state: BonusState, input: { bonusId: string; cause: string; approach: string; builtAt: string; costUsd?: number }): Intervention {
  const skill = bonusSkills(state)!.taught;
  const run = runId(state);
  const notYet = [...(state.loops ?? [])].reverse().find((row) => row.skill === skill && runOf(row) === run && row.outcome === "not-yet")?.test;
  const first = firstCheck(state);
  const before = notYet ?? (first ? { checkpoint: first.checkpoint, right: first.right, total: first.total, farRight: first.farRight ?? 0, farTotal: first.farTotal ?? 0 } : null);
  if (!before) throw new Error("classroom_no_test_before");
  const answers = state.checks.find((check) => check.skill === skill && check.checkpoint === before.checkpoint)?.answers ?? [];
  return {
    bonusId: input.bonusId, runId: run, loop: currentLoop(state), skill, builtAt: input.builtAt, status: "ready",
    misses: answers.filter((a) => !a.correct && a.prompt).map((a) => ({ question: a.prompt!.slice(0, 200), herAnswer: a.response.slice(0, 20), kind: a.transfer === "far" ? "word problem" as const : "drill" as const })),
    cause: input.cause.trim().slice(0, MAX_NOTE), approach: input.approach.trim().slice(0, MAX_NOTE),
    testBefore: testRef(before), version: lessonVersion(state), costUsd: input.costUsd ?? 0,
  };
}

const withIntervention = (state: BonusState, bonusId: string, change: (row: Intervention) => Intervention): BonusState =>
  (state.interventions?.some((row) => row.bonusId === bonusId) ? { ...state, interventions: state.interventions.map((row) => (row.bonusId === bonusId ? change(row) : row)) } : state);

export const interventionFinished = (state: BonusState, bonusId: string, at: string, ownScore: { right: number; total: number }): BonusState =>
  withIntervention(state, bonusId, (row) => (row.status === "ready" ? { ...row, status: "finished", finishedAt: at, ownScore } : row));

export const interventionBroken = (state: BonusState, bonusId: string, at: string, reason: string): BonusState =>
  withIntervention(state, bonusId, (row) => (row.status === "ready" ? { ...row, status: "broken", brokenAt: at, brokenReason: reason } : row));

/**
 * Her next test on the skill is graded (`loop` = the loop it closed; `before` = her state as she took it, `closed` = after).
 * A finished Classroom lesson of that loop gets the test by id and score, with the practice sets and other lessons between
 * the two tests. One she never finished is set aside; a broken one stays as it is. Neither gets a test after.
 */
export function withTestAfter(before: BonusState, closed: BonusState, loop: TutorLoop): BonusState {
  if (!closed.interventions?.length) return closed;
  const lessons = (before.cycle?.finished ?? []).map((row) => row.bonusId);
  return {
    ...closed,
    interventions: closed.interventions.map((row) => {
      if (row.runId !== runOf(loop) || row.loop !== loop.loop || row.skill !== loop.skill) return row;
      if (row.status === "ready") return { ...row, status: "set-aside" as const };
      if (row.status !== "finished" || row.testAfter) return row;
      return { ...row, testAfter: { ...testRef(loop.test), outcome: loop.outcome }, practiceSetsBetweenTests: before.practice?.sets.length ?? 0, otherLessonsBetweenTests: lessons.filter((id) => id !== row.bonusId) };
    }),
  };
}

const MAX_FACTS = 6;
const UNKNOWN = "unknown" as const;
const testFact = (test: TestRef) => ({ id: test.checkpoint, right: test.right, total: test.total, wordProblemsRight: test.wordRight, wordProblemsTotal: test.wordTotal });

/** The six questions as the tutor gets them: how she did each way, and what she missed. */
function sixFacts(state: BonusState, row: Intervention) {
  if (!row.proof?.gradedAt) return UNKNOWN;
  const items = row.proof.items.map((item) => ({ ...item, reply: row.proof!.answers.find((a) => a.itemId === item.id)! }));
  const right = (way: ProofItem["way"]) => items.filter((item) => item.way === way && item.reply.correct).length;
  return {
    sameWayRight: right("same"), differentWayRight: right("different"), askedEachWay: items.length / 2,
    missed: items.filter((item) => !item.reply.correct).map((item) => ({ question: item.prompt, herAnswer: item.reply.response.slice(0, 20), asked: item.way === "same" ? "the way her checks ask" : "in a different way" })),
    result: proofVerdict(proofRow(state, row)),
  };
}

/**
 * The records as the tutor gets them before its next lesson: facts, the latest few. What was not observed is "unknown".
 * Day 30 and day 60 are her checks after the pass of that run (retention.ts), never days counted from the lesson.
 */
export function interventionFacts(state: BonusState) {
  const check = (row: Intervention, base: "retain30" | "retain60") => {
    const taken: CheckRecord | undefined = state.checks.find((c) => c.skill === row.skill && c.checkpoint === runCheckpoint(base, row.runId));
    return taken ? { id: taken.checkpoint, right: taken.right, total: taken.total, held: masteryPassed({ right: taken.right, farRight: taken.farRight ?? 0 }) } : UNKNOWN;
  };
  return (state.interventions ?? []).slice(-MAX_FACTS).map((row) => {
    const passed = (state.retention ?? []).find((r) => r.runId === row.runId && r.skill === row.skill);
    return {
      lesson: row.bonusId, run: row.runId, loop: row.loop, skill: row.skill, status: row.status,
      whatSheMissed: row.misses.slice(0, 10), whatYouThoughtWasBehindIt: row.cause, howYouTaughtIt: row.approach,
      herAnswersInTheLesson: row.ownScore ?? UNKNOWN,
      version: row.version ?? 1,
      testBefore: testFact(row.testBefore),
      sixQuestionsRightAfter: sixFacts(state, row),
      nextTestAfter: row.testAfter ? { ...testFact(row.testAfter), outcome: row.testAfter.outcome } : UNKNOWN,
      practiceSetsBetweenTheTests: row.practiceSetsBetweenTests ?? UNKNOWN,
      otherLessonsBetweenTheTests: row.otherLessonsBetweenTests ?? UNKNOWN,
      afterThatRunWasPassed: passed ? { passedAt: passed.passedAt, day30AfterThePass: check(row, "retain30"), day60AfterThePass: check(row, "retain60") }
        : row.runId === runId(state) ? UNKNOWN : "that run ended without a pass" as const,
    };
  });
}
export type InterventionFacts = ReturnType<typeof interventionFacts>;
