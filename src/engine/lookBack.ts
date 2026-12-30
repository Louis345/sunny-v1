import Anthropic from "@anthropic-ai/sdk";
import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import { recordFact } from "../chart/spelling/record";
import type { Payloads } from "../chart/spelling/schemas";
import { runWithUsageContext } from "../server/usageContext";
import { familyDay } from "../utils/familyCalendar";
import { fixedOn, treatmentLine, treatments } from "./fixItRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { readCanonicalCycles } from "./longitudinalLearning";
import { SYNTHETIC } from "./plannerIntrospection";
import { assertPlannerResponseComplete, requestPlannerMessage } from "./plannerTransport";

/**
 * LOOKBACK-01, contract 81 (owner, 2026-12-23: "the same retrospection should be happening agnostically to any
 * domain"). At every new homework, before its Planner is asked anything, one AI reads her last two months of answers in
 * that subject and names what keeps going wrong. One loop for every child and subject: a subject brings only its saved
 * answers, and nothing here knows which subject it is reading.
 * Code owns the truth: which answers exist, every count and date, and that a problem stays on her list until later
 * proof closes it. The AI owns the names and its reading of them, which is a reading and not proof.
 */
export const LOOK_BACK_DAYS = 62;
const LOOK_BACK_MODEL = process.env.SUNNY_LOOKBACK_MODEL ?? "claude-opus-5-6";
const STALL_MS = 180_000;
const DAY_MS = 86_400_000;
const PROBLEMS_SHOWN = 8;
/** One cause that did not carry over: a problem reaches this many different questions, on this many days. Starting choices. */
const QUESTIONS_NEEDED = 3, DAYS_NEEDED = 2;

export type LookAnswer = { id: string; at: string; asked: string; wrote: string; mark: "right" | "wrong" | "not graded"; help: "alone" | "helped" | "help unknown" };
type Pattern = { same_as: string; name: string; seems_to: string; fault: "child" | "question" | "typing" | "unsure"; refs: number[] };
export type LookBackReply = { patterns: Pattern[] };
export type Problem = {
  problemId: string; subject: string; name: string; seemsTo: string; fault: Pattern["fault"];
  /** Counted by code from the answers the pattern points at. */
  tries: number; questions: number; days: number; first: string; last: string; examples: { asked: string; wrote: string }[];
  /** Every wrong answer the look-backs pointed at, oldest first (the lesson maker reads these). */
  wrong: { on: string; asked: string; wrote: string }[];
  foundOn: string; lastLookedOn: string;
  /** Contract 82: what was tried on it and how that went, the day it was proven gone (absent while open), and whether it was gone once and came back. */
  tried?: string; fixedOn?: string; cameBack?: boolean;
  /** Contract 87: a tutor's note that does not reach as far as a look-back's problem yet. Tutors see it; no lesson or board is made for it. */
  narrow?: boolean;
};

const clean = (value: unknown, most = 200) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, most).trim();
const reasonOf = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Her saved answers in one subject inside the window, oldest first, each beside the question it answered. */
export function answersBetween(cycles: readonly LearningCycleRecordV2[], input: { subject: string; now: Date; events?: readonly ChartEvent[]; days?: number }): LookAnswer[] {
  const from = input.now.getTime() - (input.days ?? LOOK_BACK_DAYS) * DAY_MS;
  // Where the mark on a paper and Sunny's own reading of it differ, the reading is the one that looked at the answer.
  const reread = new Map((input.events ?? []).filter(event => event.type === "paper.read" && event.payload.disagrees === true)
    .map(event => [`${event.payload.testId}:${event.payload.item}`, event.payload.readerMark]));
  return cycles.filter(cycle => cycle.domain === input.subject).flatMap(cycle => {
    const asked = new Map<string, string>();
    for (const node of cycle.nodes) {
      for (const item of Object.values(node.evidenceContract?.itemContracts ?? {})) asked.set(item.id, item.prompt);
      for (const item of Object.values(node.evidenceContract?.spellingItems ?? {})) { asked.set(item.id, item.word); asked.set(item.constructId, item.word); }
    }
    return (cycle.observations ?? []).flatMap((row): LookAnswer[] => {
      const time = Date.parse(row.observedAt), wrote = clean(row.childResponse);
      const question = clean(row.prompt || asked.get(row.itemId) || asked.get(row.constructLinks?.find(link => link.role === "primary")?.constructId ?? ""));
      if (!wrote || !question || !(time >= from && time <= input.now.getTime()) || SYNTHETIC.test(`${row.observationId} ${row.sourceId}`)) return [];
      const again = reread.get(row.itemId);
      const correct = again === "wrong" ? false : again === "right" ? true : row.result?.correct;
      return [{ id: row.observationId, at: row.observedAt, asked: question, wrote, mark: correct === true ? "right" : correct === false ? "wrong" : "not graded",
        help: row.assistance?.status === "unassisted" ? "alone" : row.assistance?.status === "assisted" ? "helped" : "help unknown" }];
    });
  }).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** What the AI is asked: one line per question she met, each different wrong answer with a short number to point at. */
export function lookBackQuestion(rows: readonly LookAnswer[], open: readonly Problem[], subject: string): { question: string; refs: Map<number, LookAnswer[]> } {
  const refs = new Map<number, LookAnswer[]>(), byQuestion = new Map<string, LookAnswer[]>();
  for (const row of rows) byQuestion.set(row.asked, [...(byQuestion.get(row.asked) ?? []), row]);
  const lines = [...byQuestion].flatMap(([asked, all]) => {
    const right = all.filter(row => row.mark === "right"), wrote = new Map<string, LookAnswer[]>();
    for (const row of all) if (row.mark !== "right") { const key = `${row.mark}|${row.wrote}`; wrote.set(key, [...(wrote.get(key) ?? []), row]); }
    if (!wrote.size) return [];
    return [`"${asked}" | right ${right.length} of ${all.length}${right.length ? `, last right ${familyDay(right.at(-1)!.at)}${right.at(-1)!.help === "helped" ? " with help" : ""}` : ""} | ${[...wrote.values()].map(group => {
      const ref = refs.size + 1;
      refs.set(ref, group);
      return `#${ref} "${group[0]!.wrote}"${group[0]!.mark === "not graded" ? " (not graded)" : ""} ${group.map(row => `${familyDay(row.at)}${row.help === "helped" ? " helped" : ""}`).join(", ")}`;
    }).join(" ; ")}`];
  });
  return { refs, question: [
    `You are one child's tutor. A new ${subject} homework has arrived. Before anyone plans it, look back at her last two months of ${subject} answers and say what keeps going wrong.`,
    `Name what comes back, in your own words, by its cause: one cause that shows on at least ${QUESTIONS_NEEDED} different questions and on ${DAYS_NEEDED} or more days, because that is what is not carrying over. Join mistakes that share a cause; keep different causes apart. One question missed many times is a stuck question, not a problem here. A small cause that reaches many different questions still matters, so do not leave it out for being small. One answer may show two.`,
    `For each: point at every answer that shows it by its # number (Sunny counts them; do not count). Say what she seems to do or believe. Say whose fault it may be: hers, the question's, her typing's, or unsure. Put the one you would treat first at the top.`,
    ...(open.length ? [`Problems already on her list. When you see one again, answer with its number in same_as and point at the answers. They stay open whether or not you see them again:`,
      ...open.map((row, index) => `P${index + 1}: ${row.name} (${row.seemsTo})`)] : []),
    `Answer with the name_problems tool. Her answers, one question per line: the question | how often right | each other answer with its # number and dates.`,
    ...lines].join("\n") };
}

const TOOL: Anthropic.Messages.Tool = { name: "name_problems", description: "What keeps going wrong, the one to treat first at the top.", input_schema: { type: "object", additionalProperties: false, required: ["patterns"], properties: {
  patterns: { type: "array", items: { type: "object", additionalProperties: false, required: ["same_as", "name", "seems_to", "fault", "refs"], properties: {
    same_as: { type: "string", description: "P1, P2… when it is already on her list; empty when it is new." },
    name: { type: "string", description: "A short plain name a parent understands." },
    seems_to: { type: "string", description: "One sentence: what she seems to do or believe." },
    fault: { type: "string", enum: ["child", "question", "typing", "unsure"] },
    refs: { type: "array", items: { type: "integer" }, description: "The # number of every answer that shows it." },
  } } } } } };

async function askTutor(question: string): Promise<{ reply: LookBackReply; model: string }> {
  const message = await requestPlannerMessage(new Anthropic({ maxRetries: 0 }), { model: LOOK_BACK_MODEL, max_tokens: 32_000, tools: [TOOL], tool_choice: { type: "tool", name: TOOL.name },
    messages: [{ role: "user", content: question }] }, { stallTimeout: STALL_MS, thinkingDisplay: "summarized" });
  assertPlannerResponseComplete(message);
  const block = message.content.find(part => part.type === "tool_use" && part.name === TOOL.name);
  if (!block || block.type !== "tool_use") throw new Error(`look_back_no_answer stop=${message.stop_reason}`);
  return { reply: block.input as LookBackReply, model: LOOK_BACK_MODEL };
}

/** Her problem list in her chart, as it stood on a day: every problem ever named, counted over all its answers. */
export function problemList(events: readonly ChartEvent[], input: { subject?: string; asOf?: Date } = {}): Problem[] {
  const looks = events.filter(event => event.type === "look_back.recorded" && (!input.asOf || Date.parse(event.occurred_at) <= input.asOf.getTime()))
    .map(event => ({ on: familyDay(event.occurred_at), look: event.payload as Payloads["look_back.recorded"] })).filter(({ look }) => !input.subject || look.subject === input.subject);
  const found = new Map<string, { problem: Problem; answers: Map<string, { on: string; asked: string; wrote: string }>; order: [number, number]; look: boolean }>();
  looks.forEach(({ on, look }, index) => look.problems.forEach((row, rank) => {
    const known = found.get(row.problemId), answers = known?.answers ?? new Map();
    for (const answer of row.answers) answers.set(answer.id, answer);
    const list = [...answers.values()].sort((a, b) => a.on.localeCompare(b.on)), examples = new Map(list.map(answer => [answer.asked, answer]));
    // A tutor's note never moves a problem up the list; a new one goes after the looks' own.
    found.set(row.problemId, { answers, look: !look.by || Boolean(known?.look), order: look.by ? known?.order ?? [1, index] : [-index, rank], problem: { problemId: row.problemId, subject: look.subject, name: row.name, seemsTo: row.seemsTo, fault: row.fault,
      tries: list.length, questions: examples.size, days: new Set(list.map(answer => answer.on)).size, first: list[0]!.on, last: list.at(-1)!.on,
      examples: [...examples.values()].slice(-3).map(({ asked, wrote }) => ({ asked, wrote })), wrong: list.map(({ on, asked, wrote }) => ({ on, asked, wrote })), foundOn: known?.problem.foundOn ?? on, lastLookedOn: on } });
  }));
  return [...found.values()].sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1]).map(({ problem, look }) => {
    const mine = treatments(events.filter(event => !input.asOf || Date.parse(event.occurred_at) <= input.asOf.getTime()), problem.subject).filter(row => row.problemId === problem.problemId), gone = fixedOn(mine, problem.problemId, problem.last);
    return { ...problem, ...(mine.length ? { tried: mine.map(treatmentLine).join(" Then ") } : {}), ...(gone ? { fixedOn: gone } : mine.some(row => row.state === "fixed") ? { cameBack: true } : {}),
      ...(!look && (problem.questions < QUESTIONS_NEEDED || problem.days < DAYS_NEEDED) ? { narrow: true } : {}) };
  });
}

export const problemLine = (row: Problem) => `${row.name}: ${row.tries} wrong tries on ${row.questions} different questions over ${row.days} days, ${row.first} to ${row.last}. What it looks like: ${row.seemsTo} For example ${row.examples.map(({ asked, wrote }) => `"${asked}" -> "${wrote}"`).join("; ")}${row.tried ? `. Sunny's fix-it stop for it: ${row.tried}` : ""}`;

/** A cause the AI put down to the question or the typing is a fault to fix in Sunny, not a gap to teach. */
export const hers = (row: Problem) => row.fault === "child" || row.fault === "unsure";

/** Page one of any subject's Planner: her open problems, as facts to weigh. Empty when she has none. */
export function problemsForPlanner(problems: readonly Problem[] | undefined, subject: string): string {
  const mine = (problems ?? []).filter(row => row.subject === subject && hers(row) && !row.fixedOn && !row.narrow);
  if (!mine.length) return "";
  return [`What keeps going wrong for her in ${subject}, across all her lists (an AI looked back over two months and named these; the counts are code's; the names are a reading, not proof). They stay open until she gets new questions right on later days:`,
    ...mine.slice(0, PROBLEMS_SHOWN).map((row, index) => `${index + 1}. ${problemLine(row)}`), ...(mine.length > PROBLEMS_SHOWN ? [`${mine.length - PROBLEMS_SHOWN} more are in her record (look_back.recorded).`] : [])].join("\n");
}

/** For a parent: her problem list on a day, beside today's. */
export function problemReport(events: readonly ChartEvent[], asOf?: Date): string {
  const subjects = [...new Set(events.filter(event => event.type === "look_back.recorded").map(event => String(event.payload.subject)))].sort();
  return subjects.flatMap(subject => { const list = problemList(events, { subject, asOf }); const theirs = list.filter(row => !hers(row));
    return [`${subject}${asOf ? ` on ${familyDay(asOf.toISOString())}` : ""}`, ...(list.length ? list.filter(row => hers(row) && !row.fixedOn).map((row, index) => `  ${index + 1}. ${problemLine(row)}`) : ["  nothing recorded yet"]),
      ...(list.some(row => row.fixedOn) ? ["  Gone, and still gone a week after its lesson:", ...list.filter(row => row.fixedOn).map(row => `  - ${problemLine(row)}`)] : []),
      ...(theirs.length ? ["  May not be her (the question or the typing):", ...theirs.map(row => `  - ${problemLine(row)}`)] : [])]; }).join("\n") || "No look-back recorded yet.";
}

/** One look per homework. Never throws and never blocks the homework: a failure is logged and her list stays as it was. */
export async function lookBack(input: { childId: string; subject: string; homeworkId: string; rootDir?: string; now?: Date;
  cycles?: readonly LearningCycleRecordV2[]; ask?: (question: string) => Promise<{ reply: LookBackReply; model: string }> }): Promise<void> {
  const who = `child=${input.childId} subject=${input.subject} homework=${input.homeworkId}`, now = input.now ?? new Date(), started = Date.now();
  try {
    const events = withLedgerChart(input.childId, "look-back", exportEvents);
    if (!events) { console.log(` 🎮 [look-back] [skipped] ${who} reason=no_chart`); return; }
    if (events.some(event => event.type === "look_back.recorded" && event.payload.homeworkId === input.homeworkId && event.payload.subject === input.subject)) { console.log(` 🎮 [look-back] [reused] ${who}`); return; }
    const saved = answersBetween(input.cycles ?? readCanonicalCycles(input.childId, input.rootDir), { subject: input.subject, now, events });
    const wrong = saved.filter(row => row.mark !== "right").length;
    if (!wrong) { console.log(` 🎮 [look-back] [skipped] ${who} reason=no_wrong_answers answers=${saved.length}`); return; }
    const open = problemList(events, { subject: input.subject });
    const { question, refs } = lookBackQuestion(saved, open, input.subject);
    console.log(` 🎮 [look-back] [asked] ${who} answers=${saved.length} wrong=${wrong} open=${open.length}`);
    const { reply, model } = await runWithUsageContext({ childId: input.childId }, () => (input.ask ?? askTutor)(question));
    const problems = new Map<string, Payloads["look_back.recorded"]["problems"][number]>();
    (reply.patterns ?? []).forEach((pattern, index) => {
      const known = open[Number(/^P(\d+)$/.exec(pattern.same_as?.trim() ?? "")?.[1]) - 1];
      const problemId = known?.problemId ?? `${input.subject}:${input.homeworkId}:${index + 1}`;
      const answers = new Map((problems.get(problemId)?.answers ?? []).map(row => [row.id, row]));
      for (const ref of new Set(pattern.refs ?? [])) {
        if (!refs.has(ref)) console.log(` 🎮 [look-back] [ref] [unknown] ${who} ref=${ref} pattern="${clean(pattern.name, 80)}"`);
        for (const row of refs.get(ref) ?? []) answers.set(row.id, { id: row.id, on: familyDay(row.at), asked: row.asked, wrote: row.wrote });
      }
      const rows = [...answers.values()];
      if (!rows.length || (!known && (new Set(rows.map(row => row.asked)).size < QUESTIONS_NEEDED || new Set(rows.map(row => row.on)).size < DAYS_NEEDED))) {
        console.log(` 🎮 [look-back] [pattern] [too-narrow] ${who} tries=${rows.length} pattern="${clean(pattern.name, 80)}"`); return; }
      problems.set(problemId, { problemId, name: known?.name ?? clean(pattern.name, 120), seemsTo: clean(pattern.seems_to, 400) || "not said", fault: pattern.fault, answers: rows });
    });
    const written = withLedgerChart(input.childId, "look-back", db => recordFact(db, "look_back.recorded", { homeworkId: input.homeworkId, subject: input.subject, from: familyDay(new Date(now.getTime() - LOOK_BACK_DAYS * DAY_MS).toISOString()),
      to: familyDay(now.toISOString()), answers: saved.length, wrong, model, problems: [...problems.values()] }, { occurred_at: now.toISOString() }));
    if (!written) throw new Error("chart_write_failed");
    console.log(` 🎮 [look-back] [recorded] ${who} problems=${problems.size} new=${[...problems.keys()].filter(id => !open.some(row => row.problemId === id)).length} ms=${Date.now() - started}`);
  } catch (error) { console.error(` 🎮 [look-back] [failed] ${who} ms=${Date.now() - started} reason=${reasonOf(error)}`); }
}
