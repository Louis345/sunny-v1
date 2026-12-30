/**
 * What the Classroom can draw and whether a lesson can play in it, for every place a lesson runs: the tutor door and the
 * fix-it stop (contract 82) read the same steps and the same checks.
 */
export const MAX_CLASSROOM_STEPS = 60;
const MAX_LINE = 200;
export const MAX_NOTE = 600;
const MAX_CHALK = 16;
const MAX_BRANCH_DEPTH = 2;
const MAX_PROBLEMS = 12;
const MOODS = ["warm", "happy", "excited", "proud", "surprised", "thinking", "curious", "gentle", "sad", "neutral"];
const GESTURES = ["wave", "surprise_jump", "ponder_moment", "dance_victory", "silly_dancing"];
/** Steps that redraw the whole board or move the clock: a branch cannot use them, so the board after a question is the same either way. */
export const FRAME_STEPS = new Set(["clearBoard", "drawNumberLine", "showPlaceValue", "showClock", "moveClock", "showGrid", "showGroups", "showColumns"]);
const MAX_CLOCK_MOVE = 180;
const MAX_SIDE = 12;

/** Every step the room draws, as plumbing facts: the tutor door and the fix-it stop read the same list. */
export const ROOM_STEPS = [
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
];

export const WHAT_SHOWS = "- What counts as showing on the board: every number it has written. That is labels and counts, the clock's time (its hour, its minutes, and the two read together), a move's hop sizes, a grid's two side lengths, both numbers of showColumns, each written digit, the answer row as far as it reads from the ones, and carry or regroup marks. The clock face's own numerals, dots and squares do not count.";

type Columns = { a: number; op: "+" | "-"; b: number; /** Answer-row digits by column (0 = ones). */ written: Map<number, number> };
type Board = {
  line: { from: number; to: number } | null; houses: number[]; token: boolean; counts: { dist: number; target: number }[];
  /** The time on the clock in minutes (hour * 60 + minute), whether a grid is up, the column sum. One whole-board drawing at a time. */
  clock: number | null; grid: boolean; sum: Columns | null; text?: boolean;
  /** Numbers the board shows that are not houses. */ marks: Set<string>;
};
type Check = { problems: string[]; steps: number; graded: number; forbidden: string[]; /** Contract 82: the lesson may chalk words and ask for a typed word. */ writing?: boolean };
const emptyBoard = (): Board => ({ line: null, houses: [], token: false, counts: [], clock: null, grid: false, sum: null, text: false, marks: new Set() });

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

/** What follows her answer, either way it goes. */
function checkBranches(branches: unknown, board: Board, depth: number, at: string, check: Check, bad: (why: string) => void): void {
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
    board.text ||= copy.text;
    if (copy.counts.length > board.counts.length) board.counts = copy.counts;
    for (const [column, digit] of copy.sum?.written ?? []) board.sum?.written.set(column, digit);
  }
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
      case "showText": {
        if (!check.writing) { bad("the room has no such step"); return; }
        if (!count(2, 1)) return;
        const lines = Array.isArray(args[0]) ? args[0] : [args[0]];
        if (!lines.length || lines.length > 3 || !lines.every((text) => typeof text === "string" && text.trim() && text.length <= MAX_CHALK && !/[<>\u0000-\u001f]/.test(text))) { bad(`chalks 1 to 3 short lines of at most ${MAX_CHALK} characters`); return; }
        if (args[1] !== undefined && !(typeof args[1] === "string" && args[1] && lines.some((text) => (text as string).includes(args[1] as string)))) { bad("the lit part is written in one of its lines"); return; }
        // In a branch it may only replace other writing, so the board after the question is the same kind either way.
        if (depth > 0 && (board.line || board.clock !== null || board.grid || board.sum || board.marks.size && !board.text)) { bad("in a branch it needs an empty board or one with writing on it"); return; }
        if (depth === 0) Object.assign(board, emptyBoard());
        board.text = true;
        for (const text of lines as string[]) { board.marks.add(text.trim().toLowerCase()); for (const part of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) board.marks.add(part); }
        return;
      }
      case "askWord": {
        if (!check.writing) { bad("the room has no such step"); return; }
        if (!count(3, 1)) return;
        // The sentence may be left out before the branches.
        if (args.length === 2 && args[1] && typeof args[1] === "object") args.splice(1, 0, "");
        if (typeof args[0] !== "string" || !/^\p{L}{1,24}$/u.test(args[0])) { bad("takes one word, letters only"); return; }
        if (args[1] !== undefined && args[1] !== "" && !line(args[1])) { bad(`the sentence is at most ${MAX_LINE} characters of plain text`); return; }
        if (depth === 0) check.graded += 1;
        if (board.marks.has(args[0].toLowerCase())) bad(`the answer ${args[0]} is on the board when it is asked`);
        checkBranches(args[2], board, depth, at, check, bad);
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
        checkBranches(branches, board, depth, at, check, bad);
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

/** Contract 82: what is wrong with a lesson's steps in the room where a word can be chalked and typed. Empty = it can play. */
export function writtenLessonProblems(steps: unknown): string[] {
  const check: Check = { problems: [], steps: 0, graded: 0, forbidden: [], writing: true };
  checkSteps(steps, emptyBoard(), 0, "", check);
  if (check.steps > MAX_CLASSROOM_STEPS) check.problems.push(`more than ${MAX_CLASSROOM_STEPS} steps in all (${check.steps})`);
  if (!check.graded) check.problems.push("no question with an answer on the main path");
  return check.problems.slice(0, MAX_PROBLEMS);
}
