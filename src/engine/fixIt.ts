import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { FRAME_STEPS, ROOM_STEPS, WHAT_SHOWS, writtenLessonProblems } from "./classroomRoom";
import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import { recordFact } from "../chart/spelling/record";
import { getChildChart } from "../profiles/childChart";
import { speakWithElevenLabs, speechFileName } from "../server/narratorSpeech";
import { runWithUsageContext } from "../server/usageContext";
import { claudeCostUsd } from "../shared/aiPriceTable";
import { resolveChildContextDir } from "../utils/contextRoot";
import { familyDay } from "../utils/familyCalendar";
import { CHECK_SETS, failed, fixedOn, MAX_TRIES, nextStop, SETS, treatmentLine, treatments, type CheckSet, type Lesson } from "./fixItRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { libraryGameHtml } from "./libraryGames";
import { readCanonicalCycles } from "./longitudinalLearning";
import { hers, problemList, type Problem } from "./lookBack";
import { assertPlannerResponseComplete, requestPlannerMessage } from "./plannerTransport";
import { noticedForTeachers } from "./sessionLook";

/**
 * LOOKBACK-01 phase B, contract 82 (owner, 2026-12-23): the fix-it stop. One problem from her list at a time, an AI
 * reads what works for it, then writes one lesson for the Classroom and new questions to check it. Code puts the stop on
 * her next board, marks her first answers, checks again on later days and decides: a lesson that did not work is not used
 * again and the next one is told what happened; a problem closes only when it is still gone a week later.
 * The AI owns what to teach and how. Nothing here knows which child, subject or problem it is working on.
 */
const MODEL = process.env.SUNNY_FIXIT_MODEL ?? "claude-opus-5-6";
const STALL_MS = 180_000, SEARCHES = 4, ROUNDS = 3, VOICES_AT_ONCE = 3;
const SEARCH_PRICE = 0.01, WRONG_SHOWN = 60;

export type DraftQuestion = { kind: "word" | "number" | "cards"; ask: string; word?: string; sentence?: string; choices?: string[]; answer: string };
export type LessonDraft = { title: string; story: string; picture: string; cause: string; approach: string; why: string; steps: unknown[]; checks: Record<CheckSet, DraftQuestion[]> };
type Declined = { declined: string };
type Research = { notes: string; sources: { title: string; url: string }[]; costUsd?: number };
type Speak = (childId: string, text: string) => Promise<Buffer>;
const reasonOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const flat = (text: string) => (text.toLowerCase().match(/[\p{L}]+|\d+/gu) ?? []).join(" ");
const tokens = (text: string) => new Set(flat(text).split(" "));

// ---- what code checks before she sees a lesson ----
/** A sum the AI wrote, worked out by code, so a wrong key can never mark her wrong. */
function worked(sum: unknown): number | undefined {
  if (!/^[\d\s+\-*/().]{1,80}$/.test(String(sum))) return undefined;
  try { const value = Number(Function(`"use strict"; return (${String(sum)});`)()); return Number.isInteger(value) && value >= 0 && value <= 9999 ? value : undefined; } catch { return undefined; }
}
const stringsIn = (value: unknown): string[] => typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(stringsIn) : [];

/** The numbers a question is about, in any order: a sum told as a story is still the same sum. One number says too little. */
const numbersIn = (text: string) => { const found = text.match(/\d+/g) ?? []; return found.length > 1 ? [...found].sort().join(" ") : ""; };
/** Every question the lesson itself asks, either way it goes. */
const asksIn = (steps: unknown): string[] => !Array.isArray(steps) ? [] : steps.flatMap(step => !Array.isArray(step) ? [] : [...(step[0] === "askNumber" || step[0] === "ask" ? [String(step[1])] : []),
  ...step.filter(part => part && typeof part === "object" && !Array.isArray(part)).flatMap(part => Object.values(part as object).flatMap(asksIn))]);

/** What is wrong with a lesson, in words the AI can act on; with none, the steps and questions ready to save. */
export function checkDraft(draft: LessonDraft, seen: readonly string[]): { problems: string[]; steps: unknown[]; questions: Lesson["questions"] } {
  const problems: string[] = [];
  const solve = (steps: unknown): unknown => !Array.isArray(steps) ? steps : steps.map(step => {
    if (!Array.isArray(step)) return step;
    const row = step.map(part => part && typeof part === "object" && !Array.isArray(part) ? Object.fromEntries(Object.entries(part).map(([side, next]) => [side, solve(next)])) : part);
    if (row[0] === "askNumber") { const answer = worked(row[2]); if (answer === undefined) problems.push(`askNumber "${String(row[1])}": ${String(row[2])} does not give a whole number from 0 to 9999`); else row[2] = answer; }
    return row;
  });
  const steps = solve(draft.steps) as unknown[];
  for (const key of ["title", "story", "picture", "cause", "approach", "why"] as const) if (typeof draft[key] !== "string" || !draft[key].trim()) problems.push(`${key} is missing`);
  problems.push(...writtenLessonProblems(steps));
  const met = new Set(seen.map(flat)), taught = new Set(stringsIn(steps).map(flat)), taughtWords = tokens(stringsIn(steps).join(" ")), used = new Set<string>(), sums = new Set(asksIn(steps).map(numbersIn).filter(Boolean));
  const questions = CHECK_SETS.flatMap(set => {
    const rows = Array.isArray(draft.checks?.[set]) ? draft.checks[set] : [];
    if (rows.length !== SETS[set]) problems.push(`${set} has ${rows.length} questions and needs ${SETS[set]}`);
    return rows.map((row, index): Lesson["questions"][number] => {
      const word = row.kind === "word" ? String(row.word ?? "").trim() : "", ask = String(row.ask ?? "").trim(), at = `${set} question ${index + 1} (${word || ask})`;
      const key = flat(word || ask), answer = row.kind === "word" ? word : row.kind === "number" ? worked(row.answer) : String(row.answer ?? "").trim(), choices = (row.choices ?? []).map(String);
      if (row.kind === "word" ? !/^\p{L}{1,24}$/u.test(word) : !ask) problems.push(`${at}: ${row.kind === "word" ? "word is one word, letters only" : "ask is missing"}`);
      if (answer === undefined || answer === "") problems.push(`${at}: ${String(row.answer)} does not give a whole number from 0 to 9999`);
      if (row.kind === "cards" && (choices.length < 2 || choices.length > 4 || new Set(choices).size !== choices.length || !choices.includes(String(answer)))) problems.push(`${at}: 2 to 4 different choices, one of them the answer`);
      if (met.has(key)) problems.push(`${at}: she has seen it before`);
      if (used.has(key)) problems.push(`${at}: asked twice`);
      if (word ? taughtWords.has(key) : taught.has(key)) problems.push(`${at}: it is in the lesson, so it is not new`);
      if (!word && sums.has(numbersIn(ask))) problems.push(`${at}: the same numbers as a question in the lesson, so it is not new`);
      const said = tokens(ask), names = (text: string) => flat(text).split(" ").every(part => said.has(part));
      if (row.kind !== "word" && names(String(answer)) && !(row.kind === "cards" && choices.every(names))) problems.push(`${at}: the answer is in the question's own words`);
      used.add(key);
      return { id: `${set}-${index + 1}`, set, kind: row.kind, ask, ...(word ? { word, ...(row.sentence?.trim() ? { sentence: row.sentence.trim() } : {}) } : {}), ...(row.kind === "cards" ? { choices } : {}), answer: String(answer ?? "") };
    });
  });
  return { problems, steps, questions };
}

// ---- the two things the AI is asked ----
/** What works for this kind of problem. It is told the kind of problem and her grade, never who she is or what she wrote. */
export function researchQuestion(problem: Problem, grade: unknown, tried: readonly string[]): string {
  return [`A child in grade ${grade ?? "3 or so"} keeps making one kind of mistake in ${problem.subject}: ${problem.name}.`,
    ...(tried.length ? [`Ways already tried that did not hold: ${tried.join(" | ")}. Look for a different one.`] : []),
    `Search the web for what is known to work for this kind of mistake: research, reading and maths specialists, teachers' guides. Prefer evidence over popularity, and say when a popular method has little behind it.`,
    `Then write short notes for the tutor who will build one five-minute lesson: what usually causes it, two or three ways that work and why, what to avoid, and how a teacher checks it has really gone.`].join("\n");
}
const RESEARCH_TOOL = { type: "web_search_20260318", name: "web_search", max_uses: SEARCHES, allowed_callers: ["direct"] };

async function searchWeb(question: string): Promise<Research> {
  const message = await requestPlannerMessage(new Anthropic({ maxRetries: 0 }), { model: MODEL, max_tokens: 16_000, tools: [RESEARCH_TOOL as unknown as Anthropic.Messages.Tool], messages: [{ role: "user", content: question }] }, { stallTimeout: STALL_MS, thinkingDisplay: "summarized" });
  const blocks = message.content as unknown as Array<{ type: string; text?: string; content?: unknown }>;
  const sources = new Map(blocks.filter(block => block.type === "web_search_tool_result" && Array.isArray(block.content)).flatMap(block => (block.content as { url?: string; title?: string }[]).filter(row => row.url).map(row => [row.url!, { title: (row.title || row.url!).slice(0, 200).trim(), url: row.url! }] as const)));
  const searches = (message.usage as { server_tool_use?: { web_search_requests?: number } }).server_tool_use?.web_search_requests ?? 0;
  // A long search can pause before its notes (stop_reason pause_turn); with no notes the lesson is made without them.
  return { notes: blocks.filter(block => block.type === "text").map(block => block.text ?? "").join("").trim(), sources: [...sources.values()].slice(0, 12), costUsd: (costOf(message) ?? 0) + searches * SEARCH_PRICE };
}

export function lessonQuestion(input: { problem: Problem; grade: unknown; aboutHer?: string; noticed?: string; tried: readonly string[]; learned: readonly string[]; research: string; seen: readonly string[] }): string {
  const { problem } = input;
  return [`You are one child's tutor. One mistake keeps coming back across her ${problem.subject} homework. Build one short lesson that fixes its cause, and the questions that will show whether it did.`,
    `The mistake: ${problem.name}. ${problem.seemsTo} ${problem.tries} wrong tries on ${problem.questions} questions over ${problem.days} days, ${problem.first} to ${problem.last}.`,
    `What she was asked -> what she wrote, oldest first: ${problem.wrong.slice(-WRONG_SHOWN).map(row => `${row.on} "${row.asked}" -> "${row.wrote}"`).join("; ")}`,
    `Her grade: ${input.grade ?? "unknown"}.${input.aboutHer ? `\nAbout her (for the story, only if it helps):\n${input.aboutHer}` : ""}${input.noticed ? `\n${input.noticed}` : ""}`,
    ...(input.tried.length ? [`Lessons already made for this same mistake. They did not hold. Do not repeat them: say why each did not work and teach it in a really different way:`, ...input.tried] : []),
    ...(input.learned.length ? [`Lessons made for her other mistakes, and how they went. Build on what worked for her:`, ...input.learned] : []),
    ...(input.research ? [`What another AI found on the web about this kind of mistake (notes to weigh, not orders):`, input.research] : []),
    `Where it runs: a 3D classroom. Her companion stands at a chalkboard and works the board while a narrator reads every line aloud with a caption. She may find reading hard: short lines, little text, show more than you tell. About three minutes of teaching, with her doing something every few steps. Teach one idea.`,
    `steps is a list. Each step is a list: the step's name, then its arguments. They play in order, one at a time. These are all the steps the room has:`,
    ...ROOM_STEPS,
    `  ["showText", line or [lines], lit?] takes the whole board: chalks 1 to 3 short lines (letters, words, numbers, emoji pictures; 16 characters each), written from left to right as a hand would. lit is a part of them to colour.`,
    `  ["askWord", word, sentence?, branches?] the narrator says the word, the sentence and the word again; nothing is written. She types it on letter keys.`,
    `  branches is optional: {"right": [steps], "wrong": [steps]}, played after her answer, at most two questions deep. A branch cannot use ${[...FRAME_STEPS].join(", ")}.`,
    `In askNumber give the answer as arithmetic in quotes ("12 / 4"); Sunny works it out, so a slip can never mark her wrong. The answer to ask may not be on the board or in the question when she is asked.`,
    WHAT_SHOWS, `With showText, every line and every word on it also counts as showing. Choices on cards are not read aloud.`,
    `checks are new questions she answers on her own, in silence, with nothing on the board: right_after (${SETS.right_after}, straight after the lesson), next_day (${SETS.next_day}) and week_later (${SETS.week_later}). Each must be one she could only get right if the mistake is gone, and wrong if it is not; mix in the opposite case so one habit cannot pass them all. Keep everything else in them easy for her, so that only this mistake can make her miss one. None may be in the lesson, ask one of its questions with the same numbers in other words, or be one she has met. kind word: word, sentence. kind number: ask, answer as arithmetic. kind cards: ask, choices, answer; use cards only when typing cannot show it, because a card can be guessed.`,
    ...(input.seen.length ? [`Questions she has met, so not in checks: ${input.seen.join(" | ")}`] : []),
    `Deliver it with the deliver_lesson tool. If a lesson in this room cannot treat this mistake, use cannot_teach and say why.`].join("\n");
}
const string = (description: string) => ({ type: "string", description });
const QUESTION = { type: "object", required: ["kind"], properties: { kind: { type: "string", enum: ["word", "number", "cards"] }, ask: string("number and cards: the question, read aloud and shown."), word: string("word: the word she types."), sentence: string("word: a sentence using it, read aloud."),
  choices: { type: "array", items: { type: "string" } }, answer: string("number: arithmetic, like 12 / 4. cards: the right choice.") } };
const LESSON_TOOL = { name: "deliver_lesson", description: "The lesson and its checks.", input_schema: { type: "object", required: ["title", "story", "picture", "cause", "approach", "why", "steps", "checks"], properties: {
  title: string("The short name she sees on her map, two to four words."), story: string("One or two sentences her companion can say as it opens."), picture: string("What this stop's picture on her map shows, for the illustrator."),
  cause: string("What you think is behind the mistake, in one or two plain sentences."), approach: string("How this lesson teaches it, in one or two plain sentences a parent understands."), why: string("Why you chose this way for her, and what you are building on or changing."),
  steps: { type: "array", items: { type: "array", items: {} } }, checks: { type: "object", required: CHECK_SETS, properties: Object.fromEntries(CHECK_SETS.map(set => [set, { type: "array", items: QUESTION }])) } } } } as unknown as Anthropic.Messages.Tool;
const DECLINE_TOOL = { name: "cannot_teach", description: "This mistake cannot be treated by a lesson in this room.", input_schema: { type: "object", required: ["reason"], properties: { reason: string("Why, in a sentence.") } } } as unknown as Anthropic.Messages.Tool;
const costOf = (message: Anthropic.Messages.Message) => claudeCostUsd(MODEL, { input: message.usage.input_tokens, output: message.usage.output_tokens, cacheRead: message.usage.cache_read_input_tokens ?? 0, cacheWrite: message.usage.cache_creation_input_tokens ?? 0 });

async function askForLesson(question: string): Promise<{ reply: LessonDraft | Declined; costUsd?: number }> {
  const message = await requestPlannerMessage(new Anthropic({ maxRetries: 0 }), { model: MODEL, max_tokens: 32_000, tools: [LESSON_TOOL, DECLINE_TOOL], tool_choice: { type: "any" }, messages: [{ role: "user", content: question }] }, { stallTimeout: STALL_MS, thinkingDisplay: "summarized", onPlan: true });
  assertPlannerResponseComplete(message);
  const block = message.content.find(part => part.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new Error(`fix_it_no_lesson stop=${message.stop_reason}`);
  return { reply: block.name === DECLINE_TOOL.name ? { declined: String((block.input as { reason?: unknown }).reason ?? "no reason given") } : block.input as LessonDraft, costUsd: costOf(message) ?? undefined };
}

// ---- making one ----
const chart = (childId: string): ChartEvent[] | undefined => withLedgerChart(childId, "fix-it", exportEvents);

/** Which problem the next lesson is for, or why there is none now. A lesson that failed is followed up before anything new. */
export function nextToTeach(events: readonly ChartEvent[], subject: string, today: string, pick?: string): ({ problem: Problem; attempt: number } | { none: string }) & { needsPerson?: string[] } {
  const all = treatments(events, subject), list = problemList(events, { subject }).filter(hers), notMade = events.filter(event => event.type === "fix_it.not_made" && event.payload.subject === subject);
  if (all.some(row => row.state === "ready")) return { none: "one_is_waiting" };
  if (!pick && (all.some(row => row.madeOn === today) || notMade.some(event => event.payload.on === today))) return { none: "one_a_day" };
  const rows = list.map(problem => ({ problem, mine: all.filter(row => row.problemId === problem.problemId), stuck: notMade.filter(event => event.payload.problemId === problem.problemId) }));
  const open = rows.filter(({ problem, mine }) => !fixedOn(mine, problem.problemId, problem.last) && (!mine.length || failed(mine.at(-1)!) || mine.at(-1)!.state === "fixed"));
  const left = open.filter(({ mine, stuck }) => mine.length < MAX_TRIES && !stuck.some(event => event.payload.outcome === "declined") && stuck.length < MAX_TRIES);
  const next = pick ? rows.find(row => row.problem.problemId === pick) : left.find(row => row.mine.length) ?? left[0];
  const needsPerson = open.filter(row => !left.includes(row)).map(row => row.problem.name);
  return { ...(next ? { problem: next.problem, attempt: next.mine.length + 1 } : { none: pick ? "no_such_problem" : list.length ? "nothing_to_teach" : "no_problems" }), ...(needsPerson.length ? { needsPerson } : {}) };
}

const making = new Set<string>();
export type FixItInput = { childId: string; subject: string; /** A parent's pick; absent = the look-back's order. */ problemId?: string; /** Make it and hand it back without giving it to her. */ draftOnly?: boolean; now?: Date; rootDir?: string;
  cycles?: readonly LearningCycleRecordV2[]; research?: (question: string) => Promise<Research>; write?: (question: string) => Promise<LessonDraft | Declined>; speak?: Speak };
/** Make the next lesson if one is due. Never throws and never holds up her board. */
export async function makeFixIt(input: FixItInput): Promise<Lesson | undefined> {
  const { childId, subject } = input, who = `child=${childId} subject=${subject}`, now = input.now ?? new Date(), today = familyDay(now), started = Date.now();
  if (making.has(who)) { console.log(` 🎮 [fix-it] [skipped] ${who} reason=being_made`); return undefined; }
  making.add(who);
  let problem: Problem | undefined;
  const notMade = (reason: string, declined: boolean) => {
    console.error(` 🎮 [fix-it] [not-made] ${who} problem="${problem?.name ?? ""}" declined=${declined} ms=${Date.now() - started} reason=${reason}`);
    if (problem && !input.draftOnly) withLedgerChart(childId, "fix-it", db => recordFact(db, "fix_it.not_made", { subject, problemId: problem!.problemId, on: today, outcome: declined ? "declined" : "failed", reason: reason.slice(0, 500).trim() }, { occurred_at: now.toISOString() }));
  };
  try {
    const events = chart(childId);
    if (!events) return undefined;
    const next = nextToTeach(events, subject, today, input.problemId);
    if (next.needsPerson) console.warn(` 🎮 [fix-it] [needs-a-person] ${who} problems=${JSON.stringify(next.needsPerson)}`);
    if ("none" in next) { console.log(` 🎮 [fix-it] [skipped] ${who} reason=${next.none}`); return undefined; }
    problem = next.problem;
    const all = treatments(events), mine = all.filter(row => row.problemId === problem!.problemId), others = all.filter(row => row.problemId !== problem!.problemId && row.state !== "ready");
    const misses = (row: typeof all[number]) => CHECK_SETS.flatMap(set => row.sets[set].missed).map(miss => `"${miss.asked}" -> "${miss.wrote}"`).join("; ");
    const cycles = input.cycles ?? readCanonicalCycles(childId, input.rootDir);
    const seen = [...new Set([...cycles.filter(cycle => cycle.domain === subject).flatMap(cycle => cycle.nodes.flatMap(node => [...Object.values(node.evidenceContract?.itemContracts ?? {}).map(item => item.prompt), ...Object.values(node.evidenceContract?.spellingItems ?? {}).map(item => item.word)])),
      ...all.filter(row => row.subject === subject).flatMap(row => row.questions.map(question => question.word ?? question.ask))])];
    const about = (() => { try { const child = getChildChart(childId, { rootDir: input.rootDir }); return { grade: child.demographics?.grade, aboutHer: child.childVoice.aboutHer ?? child.childVoice.favorites.join(", ") }; }
      catch (error) { console.warn(` 🎮 [fix-it] [about-her] [unavailable] ${who} reason=${reasonOf(error)}`); return { grade: undefined, aboutHer: "" }; } })();
    console.log(` 🎮 [fix-it] [asked] ${who} problem="${problem.name}" attempt=${next.attempt} seen=${seen.length}`);
    let costUsd = 0;
    return await runWithUsageContext({ childId }, async () => {
      const research = await (input.research ?? searchWeb)(researchQuestion(problem!, about.grade, mine.map(row => row.approach)))
        .catch((error: unknown): Research => { console.warn(` 🎮 [fix-it] [research] [unavailable] ${who} reason=${reasonOf(error)}`); return { notes: "", sources: [] }; });
      costUsd += research.costUsd ?? 0;
      console.log(` 🎮 [fix-it] [research] [read] ${who} sources=${research.sources.length} chars=${research.notes.length}`);
      const question = lessonQuestion({ problem: problem!, ...about, noticed: noticedForTeachers(events, subject), tried: mine.map(row => `- ${treatmentLine(row)} She still wrote: ${misses(row) || "nothing wrong"}`), learned: others.map(row => `- ${row.subject}, ${treatmentLine(row)}`), research: research.notes, seen });
      let again = "";
      for (let round = 1; round <= ROUNDS; round++) {
        const told = question + again;
        const { reply, costUsd: cost } = input.write ? { reply: await input.write(told), costUsd: 0 } : await askForLesson(told);
        costUsd += cost ?? 0;
        if ("declined" in reply) { notMade(reply.declined, true); return undefined; }
        const checked = checkDraft(reply, seen);
        if (checked.problems.length) {
          console.warn(` 🎮 [fix-it] [lesson] [sent-back] ${who} round=${round} problems=${JSON.stringify(checked.problems.slice(0, 6))}`);
          again = `\n\nYou delivered this, and code could not use it yet. Fix only what is listed and deliver the whole lesson again.\n${checked.problems.map(row => `- ${row}`).join("\n")}\nWhat you delivered: ${JSON.stringify(reply)}`;
          continue;
        }
        const made: Lesson = { lessonId: `${problem!.problemId}:lesson-${next.attempt}`, subject, problemId: problem!.problemId, attempt: next.attempt,
          ...(Object.fromEntries((["title", "story", "picture", "cause", "approach", "why"] as const).map(key => [key, reply[key].trim()])) as Pick<Lesson, "title" | "story" | "picture" | "cause" | "approach" | "why">),
          sources: research.sources, model: MODEL, costUsd: Math.round(costUsd * 1e4) / 1e4, steps: checked.steps, questions: checked.questions };
        console.log(` 🎮 [fix-it] [lesson] [written] ${who} lesson=${made.lessonId} title="${made.title}" rounds=${round} cost_usd=${made.costUsd} ms=${Date.now() - started}`);
        if (!input.draftOnly) await saveFixIt({ childId, made, now, rootDir: input.rootDir, speak: input.speak });
        return made;
      }
      notMade(`still not usable after ${ROUNDS} rounds`, false);
      return undefined;
    });
  } catch (error) { notMade(reasonOf(error), false); return undefined; } finally { making.delete(who); }
}

// ---- her page ----
/** How a stop on her board ends. Behind her tutor door the test is the last thing: her score sheet and her star follow. */
const BOARD_END = [["sheet", null], ["say", "All done. Thank you for showing me!", "proud"], ["celebrate"]];
const NEW_ONES = "Now some new ones, all by yourself.", HELLO_AGAIN = "Let's see what stuck. All by yourself!";
/** How a word is asked: said, used, said again. The page builds the same line (a test runs both). */
export const wordLine = (word: string, sentence = "") => [`${word}.`, sentence.trim(), `${word}.`].filter(Boolean).join(" ");
const linesOf = (steps: readonly unknown[]): string[] => steps.flatMap(step => {
  if (!Array.isArray(step)) return [];
  const [name, first, second] = step as [string, unknown, unknown], next = step.filter(part => part && typeof part === "object" && !Array.isArray(part)).flatMap(part => Object.values(part as object).flatMap(side => Array.isArray(side) ? linesOf(side) : []));
  return [...(name === "say" || name === "ask" || name === "askNumber" ? [String(first)] : name === "askWord" ? [wordLine(String(first), typeof second === "string" ? second : "")] : []), ...next];
});
const questionLine = (row: Lesson["questions"][number]) => row.word ? wordLine(row.word, row.sentence) : row.ask;
const voiceDir = (childId: string, rootDir?: string) => path.join(resolveChildContextDir(childId, { rootDir }), "fix-it", "voice");
const voiceFile = (text: string) => `fix-it-${speechFileName(text)}`;

/** Give her a lesson: its lines in the narrator's voice, then its row in her chart. A line that cannot be recorded is asked for when it plays. */
export async function saveFixIt(input: { childId: string; made: Lesson; now?: Date; rootDir?: string; speak?: Speak }): Promise<void> {
  const { childId, made } = input, problems = writtenLessonProblems(made.steps);
  if (problems.length) throw new Error(`fix_it_lesson_unusable:${problems[0]}`);
  const speak: Speak = input.speak ?? speakWithElevenLabs;
  const dir = voiceDir(childId, input.rootDir), lines = [...new Set([...linesOf(made.steps), ...made.questions.map(questionLine), NEW_ONES, HELLO_AGAIN, ...linesOf(BOARD_END)])].filter(text => !fs.existsSync(path.join(dir, voiceFile(text))));
  fs.mkdirSync(dir, { recursive: true });
  let lost = 0;
  const work = async () => { for (let text = lines.pop(); text; text = lines.pop()) { try { const audio = await speak(childId, text); fs.writeFileSync(path.join(dir, voiceFile(text)), audio); } catch (error) { if (!lost++) console.warn(` 🎮 [fix-it] [voice] [not-recorded] child=${childId} reason=${reasonOf(error)}`); } } };
  await Promise.all(Array.from({ length: VOICES_AT_ONCE }, work));
  const saved = withLedgerChart(childId, "fix-it", db => recordFact(db, "fix_it.made", made, { occurred_at: (input.now ?? new Date()).toISOString() }));
  if (!saved) throw new Error("chart_write_failed");
  console.log(` 🎮 [fix-it] [saved] child=${childId} lesson=${made.lessonId} voice_lines_missing=${lost}`);
}

export type FixItStop = { lessonId: string; set: CheckSet; title: string; story: string; picture: string; purpose: string };
/** The fix-it stop her next board in this subject gets, if one is due. Never throws: no chart, no stop. */
export function fixItStop(childId: string, subject: string, now = new Date()): FixItStop | undefined {
  try {
    const next = nextStop(treatments(chart(childId) ?? [], subject), familyDay(now));
    if (!next) return undefined;
    const { lesson, set } = next, teach = set === "right_after";
    return { lessonId: lesson.lessonId, set, title: teach ? lesson.title : `${lesson.title} Again`, story: lesson.story, picture: lesson.picture, purpose: teach ? "Learn one thing that keeps tripping you up." : "See what stuck." };
  } catch (error) { console.error(` 🎮 [fix-it] [stop] [failed] child=${childId} subject=${subject} reason=${reasonOf(error)}`); return undefined; }
}

/** What she plays: the lesson and its new questions, or a later day's questions alone. The same on her board and behind her tutor door, where the ones she answered before she left are not asked again. */
export function fixItSteps(lesson: Lesson, set: CheckSet, answered: ReadonlySet<string> = new Set()): unknown[] {
  const asked = lesson.questions.filter(row => row.set === set && !answered.has(row.id));
  const done = lesson.questions.filter(row => row.set === set).length - asked.length, sheet = ["sheet", "test", done]; // the tutor's own test screen, never more classroom
  const begun = done > 0; // she was past the teaching when she left
  return [...(set === "right_after" ? [...(begun ? [] : lesson.steps), sheet, ["say", NEW_ONES]] : [sheet, ["say", HELLO_AGAIN]]),
    ...asked.map(({ set: _set, answer: _answer, ...question }) => ["check", question])];
}

/** The page for one stop: the Classroom with this lesson and its questions inside, or a later day's questions alone. No answer to a number or card is in it. */
export function fixItPage(input: { childId: string; homeworkId: string; nodeId: string; lessonId: string; set: CheckSet; rootDir?: string }): { html: string; assets: { from: string; name: string }[] } {
  const lesson = treatments(chart(input.childId) ?? []).find(row => row.lessonId === input.lessonId);
  if (!lesson) throw new Error(`fix_it_lesson_missing:${input.lessonId}`);
  const asked = lesson.questions.filter(row => row.set === input.set), steps = [...fixItSteps(lesson, input.set), ...BOARD_END];
  const dir = voiceDir(input.childId, input.rootDir), lines = [...new Set([...linesOf(steps), ...asked.map(questionLine)])].filter(text => fs.existsSync(path.join(dir, voiceFile(text))));
  const voice = Object.fromEntries(lines.map(text => [text, `/api/homework/game/${encodeURIComponent(input.childId)}/${encodeURIComponent(input.homeworkId)}/${voiceFile(text)}`]));
  const { html } = libraryGameHtml({ id: "elli-classroom", childId: input.childId, nodeId: input.nodeId, homeworkId: input.homeworkId, items: [], rootDir: input.rootDir, lessonJson: JSON.stringify({ lessonId: lesson.lessonId, title: lesson.title, fixIt: true, steps, voice }) });
  return { html, assets: lines.map(text => ({ from: path.join(dir, voiceFile(text)), name: voiceFile(text) })) };
}

/** Her answer to one check question: the first counts, code marks it, and the page is not told how it went. */
export function answerFixIt(input: { childId: string; lessonId: string; questionId: string; wrote: string; now?: Date }): { saved: boolean; reason?: string } {
  const who = `child=${input.childId} lesson=${input.lessonId} question=${input.questionId}`, events = chart(input.childId) ?? [];
  const question = treatments(events).find(row => row.lessonId === input.lessonId)?.questions.find(row => row.id === input.questionId), wrote = input.wrote.normalize("NFC").trim().slice(0, 200).trim();
  const refused = !question ? "unknown_question" : !wrote ? "empty" : events.some(event => event.type === "fix_it.answered" && event.payload.lessonId === input.lessonId && event.payload.questionId === input.questionId) ? "already_answered" : undefined;
  if (refused || !question) { console.log(` 🎮 [fix-it] [answer] [not-saved] ${who} reason=${refused}`); return { saved: false, reason: refused }; }
  const correct = question.kind === "number" ? Number(wrote) === Number(question.answer) : wrote.toLowerCase() === question.answer.normalize("NFC").toLowerCase();
  const saved = withLedgerChart(input.childId, "fix-it", db => recordFact(db, "fix_it.answered", { lessonId: input.lessonId, set: question.set, questionId: question.id, asked: question.word ?? question.ask, wrote, correct }, { occurred_at: (input.now ?? new Date()).toISOString() }));
  if (!saved) throw new Error("chart_write_failed");
  const row = treatments(chart(input.childId) ?? []).find(lesson => lesson.lessonId === input.lessonId)!;
  console.log(` 🎮 [fix-it] [answer] [saved] ${who} correct=${correct} set=${question.set} answered=${row.sets[question.set].answered}/${row.sets[question.set].of} state="${row.state}"`);
  return { saved: true };
}
