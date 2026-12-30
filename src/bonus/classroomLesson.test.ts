import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import { classroomScriptProblems, MAX_CLASSROOM_STEPS } from "../engine/classroomRoom";
import {
  CLASSROOM_CONTRACT, classroomDue, classroomPage, interventionFacts, startIntervention, withTestAfter,
  type Intervention,
} from "./classroomLesson";
import type { BonusState, CheckRecord, TutorLoop } from "./bonusPhase";
import { MASTERY_FACTS, lessonContractProblems, runTutor, tutorFolder } from "./bonusTutor";
import { startRetention } from "./retention";

/**
 * TUTOR-02 part 3 (docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md, "If she does not pass: the
 * Classroom"): after a not-yet the tutor's one lesson call delivers a Classroom script; code checks it before she sees
 * it; each Classroom lesson leaves one intervention record. Every child and number here is invented.
 */
const good = () => ({
  cause: "Counts on from the lower ten and stops early.",
  approach: "Number line: count the steps to each ten and compare.",
  steps: [
    ["say", "Let us look at 24.", "warm"],
    ["drawNumberLine", 20, 30], ["placeHouse", 20], ["placeHouse", 30], ["placeNumber", 24],
    ["ask", "Which ten is 24 closer to, 20 or 30?", [20, 30], 20, { right: [["say", "Yes."]], wrong: [["countSteps", 24, 20], ["countSteps", 24, 30], ["showCloser", 20]] }],
    ["clearBoard"],
    ["askNumber", "Round 67 to the nearest ten.", 70],
    ["celebrate"],
  ] as unknown[],
});
const problems = (steps: unknown[], forbidden: string[] = []) => classroomScriptProblems({ ...good(), steps }, { forbidden });

describe("the Classroom script check (code, before she sees it)", () => {
  it("accepts a script made of the room's own steps", () => {
    expect(classroomScriptProblems(good(), { forbidden: [] })).toEqual([]);
  });

  it("the contract's own example passes the check, so the tutor is shown a format that works", () => {
    const example = JSON.parse(CLASSROOM_CONTRACT.split("\n").find((line) => line.includes("Example of the format"))!.replace(/^[^[]*/, "")) as unknown[];
    expect(classroomScriptProblems({ cause: "c", approach: "a", steps: example }, { forbidden: [] })).toEqual([]);
  });

  it("refuses unknown steps, wrong argument shapes, and anything that is not a list of steps", () => {
    expect(problems([["teleport", 3], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/step 1.*teleport/);
    expect(problems([["say", 12], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/step 1/);
    expect(problems([["say", "Hi", "furious"], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/mood/);
    expect(problems([["gesture", "backflip"], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/gesture/);
    expect(problems([["placeHouse", 20], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/number line/);
    expect(problems([["ask", "Up or down?", ["up"], "up"]]).join(" ")).toMatch(/2 to 4/);
    expect(problems([["ask", "Up or down?", ["up", "down"], "sideways"]]).join(" ")).toMatch(/one of its choices/);
    expect(problems([["say", "<b>Hi</b>"], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/step 1/);
    expect(classroomScriptProblems({ ...good(), steps: "say hi" as never }, { forbidden: [] }).length).toBeGreaterThan(0);
    expect(classroomScriptProblems(null, { forbidden: [] }).length).toBeGreaterThan(0);
    expect(classroomScriptProblems({ ...good(), cause: "" }, { forbidden: [] }).join(" ")).toMatch(/cause/);
  });

  it("refuses custom drawing code, pieces, clips and recorded voice from the tutor", () => {
    expect(problems([["showPiece", "p1", {}], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/showPiece/);
    expect(problems([["playClip", "c1"], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/playClip/);
    for (const key of ["pieces", "clips", "voice"]) {
      expect(classroomScriptProblems({ ...good(), [key]: { p1: "g.fillRect(0,0,9,9)" } }, { forbidden: [] }).join(" ")).toContain(key);
    }
  });

  it("is bounded: at most MAX_CLASSROOM_STEPS steps counting branches, and branches only two deep", () => {
    const many = Array.from({ length: MAX_CLASSROOM_STEPS }, () => ["say", "One more."]);
    expect(problems([...many, ["askNumber", "How many?", 4]]).join(" ")).toMatch(/more than/);
    const deep = ["askNumber", "How many?", 4, { wrong: [["askNumber", "And now?", 5, { wrong: [["askNumber", "Again?", 6, { wrong: [["say", "ok"]] }]] }]] }];
    expect(problems([deep]).join(" ")).toMatch(/deep/);
    // Law 2: a count of more than 12 steps hops by tens, which only ends on a multiple of ten.
    expect(problems([["drawNumberLine", 200, 300], ["countSteps", 278, 295], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/multiple of 10/);
    expect(problems([["drawNumberLine", 200, 300], ["placeNumber", 278], ["walkTo", 278, 295], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/multiple of 10/);
    expect(problems([["drawNumberLine", 0, 5000], ["askNumber", "How many?", 4]]).join(" ")).toMatch(/number line/);
  });

  it("needs at least one question with an answer that she answers on the main path", () => {
    expect(problems([["say", "Just talk."]]).join(" ")).toMatch(/question/);
    expect(problems([["askNumber", "What do you think?", null]]).join(" ")).toMatch(/question/);
  });

  it("refuses a typed question whose answer is showing on the board or in its own words", () => {
    const line = [["drawNumberLine", 80, 90], ["placeHouse", 80], ["placeHouse", 90], ["placeNumber", 87]];
    expect(problems([...line, ["askNumber", "Which ten is closer?", 90]]).join(" ")).toMatch(/90.*board/);
    expect(problems([...line, ["askNumber", "What number is on the line?", 87]]).join(" ")).toMatch(/87.*board/);
    expect(problems([...line, ["countSteps", 87, 90], ["askNumber", "How many steps to the next ten?", 3]]).join(" ")).toMatch(/3.*board/);
    expect(problems([...line, ["walkTo", 87, 90], ["clearBoard"], ["askNumber", "Where did 87 land?", 90]])).toEqual([]);
    expect(problems([["showPlaceValue", 278, 10], ["askNumber", "Which digit is in the tens place?", 7]]).join(" ")).toMatch(/7.*board/);
    expect(problems([["askNumber", "Is the answer 70?", 70]]).join(" ")).toMatch(/70.*words/);
    expect(problems([["drawNumberLine", 80, 90], ["markHalfway", 80, 90], ["askNumber", "What is halfway?", 85]]).join(" ")).toMatch(/85.*board/);
  });

  it("refuses a card question whose answer is singled out: on the board alone, or the only choice named in the question", () => {
    const line = [["drawNumberLine", 80, 90], ["placeHouse", 80], ["placeHouse", 90], ["placeNumber", 87]];
    expect(problems([...line, ["ask", "Which house is closer?", [80, 90], 90]])).toEqual([]); // both choices are houses
    expect(problems([...line, ["walkTo", 87, 90], ["ask", "Which house is closer?", [80, 90], 90]]).join(" ")).toMatch(/90.*board/);
    expect(problems([...line, ["countSteps", 87, 80], ["countSteps", 87, 90], ["showCloser", 90], ["ask", "Which house is closer?", [80, 90], 90]]).join(" ")).toMatch(/90.*board/);
    expect(problems([["drawNumberLine", 80, 90], ["placeHouse", 90], ["ask", "Which ten?", [80, 90], 90]]).join(" ")).toMatch(/90.*board/);
    expect(problems([["ask", "Do we round up?", ["up", "down"], "up"]]).join(" ")).toMatch(/up.*words/);
    expect(problems([["ask", "Do we round up or down?", ["up", "down"], "up"]])).toEqual([]);
    // Inside a branch too: what the branch put on the board counts.
    expect(problems([...line, ["ask", "Which house is closer?", [80, 90], 90, { wrong: [["countSteps", 87, 90], ["askNumber", "How many steps was that?", 3]] }]]).join(" ")).toMatch(/3.*board/);
  });

  it("refuses a question she met on a test or check, however it is spaced or cased", () => {
    const met = ["Round 67 to the nearest ten.", "A shop has 124 apples and sells 38. About how many are left?"];
    expect(problems([["askNumber", "round 67 to the  nearest ten", 70]], met).join(" ")).toMatch(/test or check/);
    expect(problems([["askNumber", "Listen: a shop has 124 apples and sells 38. About how many are left? Round first.", 90]], met).join(" ")).toMatch(/test or check/);
    expect(problems([["askNumber", "Round 63 to the nearest ten.", 60]], met)).toEqual([]);
  });
});

describe("the page she plays (the existing engine, no demo)", () => {
  const page = classroomPage({ childId: "child-a", bonusId: "b2", steps: good().steps });

  it("embeds only the checked steps as JSON, marked for the tutor door, with her own companion asked for by child", () => {
    const json = JSON.parse(/<script type="application\/json" id="classroom-lesson">([\s\S]*?)<\/script>/.exec(page)![1]!) as Record<string, unknown>;
    expect(json).toEqual({ door: true, lessonId: "b2", steps: good().steps });
    expect(/<script type="application\/json" id="sunny-game-config">([\s\S]*?)<\/script>/.exec(page)![1]).toContain('"childId":"child-a"');
  });

  it("meets the door's page contract: one completion message, and the engine never speaks with the browser voice", () => {
    expect(lessonContractProblems(page).filter((p) => !/speechSynthesis/.test(p))).toEqual([]);
    const engine = fs.readFileSync(path.join(process.cwd(), "web/public/games/cookoff/elli-classroom/index.html"), "utf8");
    expect(engine).not.toMatch(/speechSynthesis|SpeechSynthesisUtterance/);
    for (const message of ["bonus_say", "bonus_said", "bonus_answer", "bonus_complete", "bonus_progress", "bonus_broken"]) expect(engine).toContain(message);
  });

  it("has no built-in lesson to fall back on: missing or broken lesson data fails, it never plays a demo", () => {
    const engine = fs.readFileSync(path.join(process.cwd(), "web/public/games/cookoff/elli-classroom/index.html"), "utf8");
    expect(engine).not.toContain("Let's find a home for 87.");
    expect(engine).not.toMatch(/let script = LESSON/);
    expect(engine).toContain("[lesson] [missing]");
  });
});

describe("the board's other drawings: clock, grid, groups, columns (code knows what each one shows)", () => {
  const engine = fs.readFileSync(path.join(process.cwd(), "web/public/games/cookoff/elli-classroom/index.html"), "utf8");
  const ask = (question: string, answer: number) => ["askNumber", question, answer];

  it("accepts a short lesson on each: elapsed time, area, groups, column subtraction", () => {
    expect(problems([["showClock", 2, 15], ["moveClock", 35], ask("How many minutes went by?", 35)])).toEqual([]);
    expect(problems([["showGrid", 3, 6], ["fillGrid"], ask("How many squares are inside?", 18)])).toEqual([]);
    expect(problems([["showGroups", 4, 5], ask("How many dots in all?", 20), ask("How many circles?", 4)])).toEqual([]);
    expect(problems([["showColumns", 352, "-", 127], ask("What is 12 take away 7?", 5, ), ["writeDigit", 1, 5], ["writeDigit", 10, 2], ask("What goes in the hundreds place of the answer?", 2)]).join(" ")).toMatch(/2.*board/);
    expect(problems([["showColumns", 352, "-", 127], ask("What is 12 take away 7?", 5), ["writeDigit", 1, 5], ["writeDigit", 10, 2], ask("What is 352 take away 127 in all?", 225)])).toEqual([]);
  });

  it("refuses bad arguments, and a follow-up step with nothing to follow", () => {
    const bad = (step: unknown[]) => problems([step, ask("How many?", 4)]).join(" ");
    for (const step of [["showClock", 0, 15], ["showClock", 13, 0], ["showClock", 3, 60], ["showClock", 3], ["showClock", 2.5, 10]]) expect(bad(step)).toMatch(/step 1 \(showClock\)/);
    for (const step of [["showGrid", 0, 4], ["showGrid", 13, 4], ["showGrid", 4, 13], ["showGrid", 4]]) expect(bad(step)).toMatch(/step 1 \(showGrid\)/);
    for (const step of [["showGroups", 0, 3], ["showGroups", 13, 3], ["showGroups", 3, 13], ["showGroups", 3, 0]]) expect(bad(step)).toMatch(/step 1 \(showGroups\)/);
    for (const step of [["showColumns", 1000, "+", 1], ["showColumns", 12, "x", 3], ["showColumns", 120, "-", 300], ["showColumns", 12, "+"], ["showColumns", -4, "+", 3]]) expect(bad(step)).toMatch(/step 1 \(showColumns\)/);
    expect(bad(["moveClock", 20])).toMatch(/showClock/);
    expect(bad(["fillGrid"])).toMatch(/showGrid/);
    expect(bad(["writeDigit", 1, 4])).toMatch(/showColumns/);
    const after = (first: unknown[], step: unknown[]) => problems([first, step, ask("How many?", 4)]).join(" ");
    for (const minutes of [0, 181, 2.5, "ten"]) expect(after(["showClock", 3, 0], ["moveClock", minutes])).toMatch(/step 2 \(moveClock\)/);
    expect(after(["showColumns", 300, "-", 127], ["writeDigit", 1000, 1])).toMatch(/step 2 \(writeDigit\)/);
    expect(after(["showColumns", 300, "-", 127], ["writeDigit", 5, 1])).toMatch(/step 2 \(writeDigit\)/);
    expect(after(["showColumns", 300, "-", 127], ["writeDigit", 1, 10])).toMatch(/step 2 \(writeDigit\)/);
    expect(after(["showColumns", 700, "+", 427], ["writeDigit", 1000, 1])).toBe("");
    // A drawing that takes the whole board ends the one before it: the clock is gone once the grid is up.
    expect(problems([["showClock", 3, 0], ["showGrid", 2, 2], ["moveClock", 10], ask("How many?", 4)]).join(" ")).toMatch(/showClock/);
  });

  it("refuses a written digit that is not the true one, on the main path and in a branch", () => {
    const sum = ["showColumns", 524, "-", 168];
    const q = ask("What is the answer?", 356);
    for (const [place, digit] of [[1, 6], [10, 5], [100, 3]]) expect(problems([sum, ["writeDigit", place, digit], q])).toEqual([]);
    for (const [place, digit] of [[1, 4], [10, 4], [100, 4]]) expect(problems([sum, ["writeDigit", place, digit], q]).join(" ")).toMatch(/step 2 \(writeDigit\).*not the digit/);
    expect(problems([["showColumns", 999, "+", 999], ["writeDigit", 1000, 1], ["writeDigit", 10, 9], q])).toEqual([]);
    expect(problems([sum, ["askNumber", "What is 14 take away 8?", 6, { wrong: [["writeDigit", 1, 7]] }]]).join(" ")).toMatch(/writeDigit.*not the digit/);
    expect(CLASSROOM_CONTRACT).toContain("the true digit");
  });

  it("refuses a question whose answer the drawing already shows: the clock's time, the side lengths, the written answer row", () => {
    expect(problems([["showClock", 3, 45], ask("What hour is the short hand on?", 3)]).join(" ")).toMatch(/3.*board/);
    expect(problems([["showClock", 3, 45], ask("How many minutes past the hour?", 45)]).join(" ")).toMatch(/45.*board/);
    expect(problems([["showClock", 3, 45], ask("Type the time with no dots.", 345)]).join(" ")).toMatch(/345.*board/);
    expect(problems([["showClock", 3, 45], ["moveClock", 20], ask("Type the time now with no dots.", 405)]).join(" ")).toMatch(/405.*board/);
    expect(problems([["showClock", 3, 45], ["moveClock", 20], ask("How many minutes was the first hop?", 15)]).join(" ")).toMatch(/15.*board/);
    expect(problems([["showClock", 3, 45], ["moveClock", 20], ask("How many minutes went by?", 20)])).toEqual([]);
    // A single hop would write the total, so one move never is one: it goes in fives.
    expect(problems([["showClock", 3, 40], ["moveClock", 20], ask("How many minutes went by?", 20)])).toEqual([]);
    expect(problems([["showGrid", 3, 6], ask("How many rows?", 3)]).join(" ")).toMatch(/3.*board/);
    expect(problems([["showGrid", 3, 6], ask("How long is the long side?", 6)]).join(" ")).toMatch(/6.*board/);
    expect(problems([["showGrid", 3, 6], ["clearBoard"], ask("A rectangle had 3 rows of 6. How many squares?", 18)])).toEqual([]);
    const sum = [["showColumns", 248, "+", 375]];
    expect(problems([...sum, ask("What number is on top?", 248)]).join(" ")).toMatch(/248.*board/);
    expect(problems([...sum, ["writeDigit", 1, 3], ask("What is 8 and 5? Type only its ones.", 3)]).join(" ")).toMatch(/3.*board/);
    expect(problems([...sum, ["writeDigit", 1, 3], ask("What do we carry to the tens?", 1)]).join(" ")).toMatch(/1.*board/);
    expect(problems([...sum, ["writeDigit", 1, 3], ["writeDigit", 10, 2], ["writeDigit", 100, 6], ask("What is the sum?", 623)]).join(" ")).toMatch(/623.*board/);
    expect(problems([...sum, ["writeDigit", 1, 3], ["writeDigit", 10, 2], ask("What is the sum?", 623)])).toEqual([]);
    expect(problems([...sum, ["writeDigit", 1, 3], ["writeDigit", 10, 2], ask("What do the last two digits say?", 23)]).join(" ")).toMatch(/23.*board/);
    // Regrouping writes the new values over the crossed digits: 300 - 127 shows 10, 9 and 2.
    const take = [["showColumns", 300, "-", 127], ["writeDigit", 1, 3]];
    for (const shown of [10, 9, 2]) expect(problems([...take, ask("What does the board say now?", shown)]).join(" ")).toMatch(/board/);
    expect(problems([...take, ask("What is 9 take away 2?", 7)])).toEqual([]);
    // A digit written in a branch counts as showing afterwards.
    expect(problems([...sum, ["askNumber", "What is 8 and 5? Type only its ones.", 3, { wrong: [["writeDigit", 1, 3]] }], ask("Again: the ones of 8 and 5?", 3)]).join(" ")).toMatch(/3.*board/);
  });

  it("allows counting questions: dots and squares are the work, and nothing is written beside them", () => {
    expect(problems([["showGroups", 3, 7], ask("How many dots in each circle?", 7), ask("How many circles?", 3), ask("How many dots?", 21)])).toEqual([]);
    expect(problems([["showGrid", 4, 5], ["fillGrid"], ask("How many squares?", 20)])).toEqual([]);
  });

  it("a branch cannot swap the drawing or move the clock, so the board after a question is the same either way", () => {
    for (const step of [["showClock", 3, 0], ["showGrid", 2, 2], ["showGroups", 2, 2], ["showColumns", 1, "+", 1], ["moveClock", 5]]) {
      expect(problems([["showClock", 1, 0], ["askNumber", "How many?", 4, { wrong: [step] }]]).join(" ")).toMatch(/inside a branch/);
    }
    expect(problems([["showGrid", 2, 3], ["askNumber", "How many squares?", 6, { wrong: [["fillGrid"]] }], ["fillGrid"]])).toEqual([]);
  });

  it("the engine draws every step the contract names, and the contract says what counts as showing", () => {
    for (const [, step] of CLASSROOM_CONTRACT.matchAll(/^ {2}\["(\w+)"/gm)) expect(engine).toMatch(new RegExp(`\\basync ${step}\\(`));
    for (const step of ["showClock", "moveClock", "showGrid", "fillGrid", "showGroups", "showColumns", "writeDigit"]) expect(CLASSROOM_CONTRACT).toContain(`["${step}"`);
    expect(CLASSROOM_CONTRACT).toMatch(/counts as showing/);
  });

  it("code and the engine agree on the clock's hops and on what regrouping writes (the engine's own functions, run here)", () => {
    const fn = (name: string) => new Function(`${new RegExp(`function ${name}\\([\\s\\S]*?\\n}`).exec(engine)![0]}; return ${name};`)() as (...args: number[]) => unknown;
    const clockHops = fn("clockHops") as (t: number, minutes: number) => number[];
    for (const [hour, minute, minutes] of [[3, 45, 20], [2, 15, 35], [2, 15, 45], [9, 0, 150], [11, 17, 180], [12, 58, 7], [1, 0, 60], [4, 30, 5], [6, 59, 1]] as const) {
      const hops = clockHops(hour * 60 + minute, minutes);
      expect(hops.reduce((a, b) => a + b, 0)).toBe(minutes);
      expect(hops.length).toBeLessThanOrEqual(20);
      if (minutes > 5 && minutes !== 60) expect(hops.length).toBeGreaterThan(1); // the total is never a hop
      for (const hop of new Set(hops)) expect(problems([["showClock", hour, minute], ["moveClock", minutes], ask("How long was that hop?", hop === 60 ? 1 : hop)]).join(" ")).toMatch(/board/);
    }
    expect(clockHops(225, 20)).toEqual([15, 5]);
    expect(clockHops(135, 130)).toEqual([45, 60, 5, 5, 5, 5, 5]);
    const regroup = fn("regroup") as unknown as (a: number, op: string, b: number, i: number) => Array<[number, string]>;
    expect(regroup(300, "-", 127, 0)).toEqual([[0, "10"], [1, "9"], [2, "2"]]);
    expect(regroup(352, "-", 127, 0)).toEqual([[0, "12"], [1, "4"]]);
    expect(regroup(352, "-", 127, 1)).toEqual([]);
    // One trade at a time: the ones of 524 - 168 take a ten (14, and 1 ten left); the tens then take a hundred (11, and 4).
    expect(regroup(524, "-", 168, 0)).toEqual([[0, "14"], [1, "1"]]);
    expect(regroup(524, "-", 168, 1)).toEqual([[1, "11"], [2, "4"]]);
    expect(regroup(300, "-", 127, 1)).toEqual([]); // that zero is already a 9 from the ones' trade
    expect(regroup(248, "+", 375, 0)).toEqual([[1, "1"]]);
    expect(regroup(248, "+", 375, 2)).toEqual([]);
    for (const [a, op, b] of [[300, "-", 127], [904, "-", 586], [248, "+", 375], [999, "+", 999], [520, "-", 78], [524, "-", 168], [1, "+", 9], [100, "-", 1]] as const) for (const i of [0, 1, 2]) {
      for (const [, text] of regroup(a, op, b, i)) expect(problems([["showColumns", a, op, b], ["writeDigit", 10 ** i, Math.floor((op === "+" ? a + b : a - b) / 10 ** i) % 10], ask("What does the small number say?", Number(text))]).join(" ")).toMatch(/board/);
    }
  });
});

// ---- the intervention record ----
const day0 = (skill: "rounding" | "three-digit-subtraction"): CheckRecord => ({ skill, checkpoint: "day0", right: 3, total: 10, takenAt: "2026-01-05T15:00:00.000Z", answers: [] });
const loopRow = (loop: number, outcome: "passed" | "not-yet", right: number, farRight: number): TutorLoop => ({
  runId: "r1", skill: "rounding", control: "three-digit-subtraction", loop, why: "", startedAt: "2026-01-05T15:00:00.000Z", endedAt: "2026-01-06T15:00:00.000Z", outcome,
  test: { checkpoint: loop === 1 ? "mastery-1" : `mastery-${loop}` as never, right, total: 10, nearRight: right - farRight, nearTotal: 6, farRight, farTotal: 4 }, bets: [], items: [],
});
const afterNotYet = (): BonusState => ({
  childId: "child-a", skills: { taught: "rounding", control: "three-digit-subtraction", why: "w", pickedAt: "2026-01-05T15:00:00.000Z" }, cycle: null, plan: null, bonuses: [],
  checks: [day0("rounding"), day0("three-digit-subtraction"), { skill: "rounding", checkpoint: "mastery-1", right: 5, total: 10, takenAt: "2026-01-06T15:00:00.000Z",
    answers: [{ itemId: "m1", prompt: "Round 45 to the nearest ten.", response: "40", correct: false, transfer: "near" }, { itemId: "m2", prompt: "Round 12 to the nearest ten.", response: "10", correct: true, transfer: "near" }] }],
  loops: [loopRow(1, "not-yet", 5, 1)],
});

describe("when the Classroom is the lesson", () => {
  it("is due for the first lesson after a not-yet on this run, and never on a first loop, in an urgent focus, or twice in one loop", () => {
    const state = afterNotYet();
    expect(classroomDue(state)).toBe(true);
    expect(classroomDue({ ...state, loops: [] })).toBe(false);
    expect(classroomDue({ ...state, focus: { homeworkId: "hw", why: "", setAt: "", lessons: [] } as never })).toBe(false);
    expect(classroomDue({ ...state, noClassroom: { runId: "r1", loop: 2, reason: "script-unusable", at: "" } })).toBe(false);
    expect(classroomDue({ ...state, noClassroom: { runId: "r1", loop: 1, reason: "script-unusable", at: "" } })).toBe(true);
    const made = startIntervention(state, { bonusId: "b1", cause: "c", approach: "a", builtAt: "2026-01-06T16:00:00.000Z" });
    expect(classroomDue({ ...state, interventions: [made] })).toBe(false);
  });
});

describe("the intervention record (one per Classroom lesson)", () => {
  it("starts with the run, the loop, what she missed, the tutor's reading and approach, and the test before by id and score", () => {
    const made = startIntervention(afterNotYet(), { bonusId: "b1", cause: "Rounds down every time.", approach: "Number line.", builtAt: "2026-01-06T16:00:00.000Z" });
    expect(made).toEqual({
      bonusId: "b1", runId: "r1", loop: 2, skill: "rounding", builtAt: "2026-01-06T16:00:00.000Z", status: "ready",
      misses: [{ question: "Round 45 to the nearest ten.", herAnswer: "40", kind: "drill" }],
      cause: "Rounds down every time.", approach: "Number line.",
      testBefore: { checkpoint: "mastery-1", right: 5, total: 10, wordRight: 1, wordTotal: 4 }, version: 1, costUsd: 0,
    });
  });

  const finished = (): Intervention => ({ ...startIntervention(afterNotYet(), { bonusId: "b1", cause: "c", approach: "a", builtAt: "2026-01-06T16:00:00.000Z" }), status: "finished", finishedAt: "2026-01-06T17:00:00.000Z", ownScore: { right: 2, total: 2 } });
  const set = (n: number) => ({ setId: `s${n}`, skill: "rounding" as const, finishedAt: "2026-01-06T18:00:00.000Z", right: 9, total: 10, lit: true, last: { itemId: "x", correct: true } });

  it("gets the next test on the skill by id and score, with the practice sets and other lessons in between", () => {
    const before: BonusState = {
      ...afterNotYet(), interventions: [finished()],
      cycle: { childId: "child-a", taughtSkill: "rounding", controlSkill: "three-digit-subtraction", plannedBonuses: 2, prizeId: "p", startedAt: "", finished: [{ bonusId: "b1", finishedAt: "x" }, { bonusId: "b2", finishedAt: "y" }] } as never,
      practice: { started: 3, sets: [set(1), set(2), set(3)], open: null, carry: [], prompts: {}, reused: 0 },
    };
    const row = loopRow(2, "passed", 8, 3);
    const after = withTestAfter(before, { ...before, loops: [...before.loops!, row] }, row);
    expect(after.interventions![0]).toMatchObject({
      testAfter: { checkpoint: "mastery-2", right: 8, total: 10, wordRight: 3, wordTotal: 4, outcome: "passed" },
      practiceSetsBetweenTests: 3, otherLessonsBetweenTests: ["b2"],
    });
  });

  it("a lesson she never finished gets no test after: it is set aside, and its outcome stays unknown", () => {
    const ready = { ...finished(), status: "ready" as const, finishedAt: undefined, ownScore: undefined };
    const before: BonusState = { ...afterNotYet(), interventions: [ready] };
    const row = loopRow(2, "not-yet", 6, 2);
    const after = withTestAfter(before, before, row);
    expect(after.interventions![0]!.status).toBe("set-aside");
    expect(after.interventions![0]!.testAfter).toBeUndefined();
  });

  it("the tutor's facts keep unknown as unknown, and tie day 30 and day 60 to the pass of that run, not to the lesson", () => {
    const base = afterNotYet();
    // Still in the loop: nothing after the lesson is known.
    const open = interventionFacts({ ...base, interventions: [finished()] })[0]!;
    expect(open).toMatchObject({ lesson: "b1", run: "r1", loop: 2, skill: "rounding", status: "finished", nextTestAfter: "unknown", practiceSetsBetweenTheTests: "unknown", otherLessonsBetweenTheTests: "unknown", afterThatRunWasPassed: "unknown" });
    expect(open.testBefore).toEqual({ id: "mastery-1", right: 5, total: 10, wordProblemsRight: 1, wordProblemsTotal: 4 });
    // The run passed: day 30 is known once taken, day 60 is not yet.
    const settled: Intervention = { ...finished(), testAfter: { checkpoint: "mastery-2", right: 8, total: 10, wordRight: 3, wordTotal: 4, outcome: "passed" }, practiceSetsBetweenTests: 3, otherLessonsBetweenTests: [] };
    const passed: BonusState = {
      ...base, run: 2, skills: null, interventions: [settled],
      retention: [startRetention({ runId: "r1", skill: "rounding", control: "three-digit-subtraction", passedAt: "2026-01-07T15:00:00.000Z" })],
      checks: [...base.checks, { skill: "rounding", checkpoint: "retain30", right: 9, total: 10, farRight: 4, farTotal: 4, takenAt: "2026-02-06T15:00:00.000Z", answers: [] }],
    };
    const facts = interventionFacts(passed)[0]!;
    expect(facts.nextTestAfter).toEqual({ id: "mastery-2", right: 8, total: 10, wordProblemsRight: 3, wordProblemsTotal: 4, outcome: "passed" });
    expect(facts.afterThatRunWasPassed).toEqual({ passedAt: "2026-01-07T15:00:00.000Z", day30AfterThePass: { id: "retain30", right: 9, total: 10, held: true }, day60AfterThePass: "unknown" });
    // The run ended without a pass (the skill was switched): said so, never guessed.
    expect(interventionFacts({ ...base, run: 2, skills: null, interventions: [finished()] })[0]!.afterThatRunWasPassed).toBe("that run ended without a pass");
    expect(JSON.stringify(interventionFacts(passed))).not.toMatch(/proof|proved|proves/i);
  });

  it("is bounded: the tutor gets the latest records only", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...finished(), bonusId: `b${i + 1}` }));
    const facts = interventionFacts({ ...afterNotYet(), interventions: many });
    expect(facts.length).toBeLessThanOrEqual(6);
    expect(facts.at(-1)!.lesson).toBe("b20");
  });
});

describe("the tutor's one call", () => {
  const sentBy = async (classroom: boolean, repairNotes?: string[]) => {
    const sent: Array<{ messages: Array<{ content: string }>; tools: Array<{ input_schema: { properties: Record<string, unknown>; required: string[] } }> }> = [];
    const input = classroom
      ? { cyclePlan: { plannedBonuses: 1, spacingDays: [0] }, bet: { plan: "p", why: "w", expectedScore: 7 }, classroomLesson: good() }
      : { cyclePlan: { plannedBonuses: 1, spacingDays: [0] }, bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: "<html>bonus_complete postMessage(</html>" };
    const message = { id: "m", stop_reason: "tool_use", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "tool_use", name: "deliver_bonus", input }] };
    const stream = vi.fn((request: (typeof sent)[number]) => { sent.push(request); return { on: () => {}, finalMessage: async () => message }; });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const folder = tutorFolder({ chart: {}, skill: "rounding", day0: null, ownHistory: [], classroomLessons: interventionFacts({ ...afterNotYet(), interventions: [startIntervention(afterNotYet(), { bonusId: "b1", cause: "c", approach: "a", builtAt: "t" })] }) });
      const out = await runTutor({ client: { messages: { stream } } as never, skill: "rounding", folder, firstBonus: true, ...(classroom ? { classroom: true } : {}), ...(repairNotes ? { repairNotes } : {}) });
      return { out, sent, stream };
    } finally { log.mockRestore(); }
  };

  it("after a not-yet the same one call asks for a Classroom script in place of the page, with the room's steps as facts", async () => {
    const { out, sent, stream } = await sentBy(true);
    expect(stream).toHaveBeenCalledTimes(1);
    const schema = sent[0]!.tools[0]!.input_schema;
    expect(schema.properties).toHaveProperty("classroomLesson");
    expect(schema.properties).not.toHaveProperty("lessonHtml");
    expect(schema.required).toContain("classroomLesson");
    const text = sent[0]!.messages[0]!.content;
    expect(text).toContain(CLASSROOM_CONTRACT);
    expect(text).toContain(MASTERY_FACTS);
    expect(text).not.toContain("Deliver the lesson as one complete HTML page");
    expect(out.classroom).toEqual(good());
    expect(out.lessonHtml).toBeUndefined();
  });

  it("a first lesson keeps today's page format", async () => {
    const { out, sent } = await sentBy(false);
    const schema = sent[0]!.tools[0]!.input_schema;
    expect(schema.properties).toHaveProperty("lessonHtml");
    expect(schema.properties).not.toHaveProperty("classroomLesson");
    expect(sent[0]!.messages[0]!.content).not.toContain(CLASSROOM_CONTRACT);
    expect(out.lessonHtml).toContain("bonus_complete");
  });

  it("the tutor gets its Classroom records as facts in her folder, and is never told a better score is proof", async () => {
    const { sent } = await sentBy(false);
    expect(sent[0]!.messages[0]!.content).toContain("yourClassroomLessons");
    expect(MASTERY_FACTS).toMatch(/yourClassroomLessons/);
    expect(MASTERY_FACTS).toMatch(/not proof/);
    expect(MASTERY_FACTS).not.toMatch(/\b(must|always|should)\b/i);
  });

  it("names every step the room has, gives one example, and no teaching advice", () => {
    for (const step of ["say", "gesture", "celebrate", "clearBoard", "drawNumberLine", "placeHouse", "placeNumber", "showTens", "markHalfway", "countSteps", "showCloser", "walkTo", "showPlaceValue", "showClock", "moveClock", "showGrid", "fillGrid", "showGroups", "showColumns", "writeDigit", "askNumber", "ask"]) {
      expect(CLASSROOM_CONTRACT).toContain(`["${step}"`);
    }
    expect(CLASSROOM_CONTRACT.match(/Example of the format/g)).toHaveLength(1);
    expect(CLASSROOM_CONTRACT).not.toMatch(/\b(should|always|best|try to|make sure|remember to|engaging|fun)\b/i);
    expect(CLASSROOM_CONTRACT).not.toMatch(/showPiece|playClip/);
  });

  it("a rejected script goes back with what code found", async () => {
    const { sent } = await sentBy(true, ["step 3: the answer 90 is on the board when it is asked"]);
    expect(sent[0]!.messages[0]!.content).toContain("Your last Classroom script was not accepted because: step 3: the answer 90 is on the board when it is asked");
  });
});
