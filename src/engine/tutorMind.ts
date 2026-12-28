import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import { recordFact } from "../chart/spelling/record";
import type { Payloads } from "../chart/spelling/schemas";
import { getChildChart } from "../profiles/childChart";
import { claudeCostUsd } from "../shared/aiPriceTable";
import { familyDay } from "../utils/familyCalendar";
import { treatments } from "./fixItRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { readCanonicalCycles } from "./longitudinalLearning";
import { problemLine, problemList, type Problem } from "./lookBack";
import { patternsForTeachers } from "./patternLook";
import { plannerToolDefinitions, toolFor, type PlannerTool, type ToolOutcome } from "./plannerToolLoop";
import { assertPlannerResponseComplete, requestPlannerMessage } from "./plannerTransport";
import { answersByQuestion, everyAnswer, queryRecordTool, type RecordAnswer } from "./recordQuery";
import { noticedForTeachers } from "./sessionLook";
import type { CalendarRow } from "./auditMarks";
import { auditDesk } from "./tutorAudit";

/**
 * Contract 87 (owner, 2026-12-27): the one mind every tutor has. Who she is, the file she starts with, looking anything up,
 * the list of open problems, and the check that each problem rests on real answers. A change here reaches every tutor. A
 * subject brings only the small value below, and nothing here names one.
 */
export type TutorSubject = { subject: string;
  /** How her answers are kept in this subject, in a sentence for the tutor. */ answersAre?: string;
  /** Whether two questions show the same mistake. Absent: only the same question does. */ sameQuestion?: (a: string, b: string) => boolean };

const flat = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim(), sameWords = (a: string, b: string) => flat(a) === flat(b);
const clean = (value: unknown, most: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, most).trim();
const reasonOf = (error: unknown) => error instanceof Error ? error.message : String(error);

// ---- her list of open problems: the look-back's own (contract 81), closed only by contract 82's checks ----
type NotedProblem = Payloads["look_back.recorded"]["problems"][number];
type Desk = { childId: string; tutor: TutorSubject; model: string; now: Date; answers: readonly RecordAnswer[] };
const evidence = (row: RecordAnswer): NotedProblem["answers"][number] => ({ id: row.id, on: familyDay(row.at), asked: row.asked, wrote: clean(row.wrote, 200) || "(left blank)" });

/** Rows on the list that no homework's look wrote: a tutor's, or code's own. One per subject. */
function addToList(db: Parameters<typeof exportEvents>[0], desk: Desk, by: "tutor" | "code", rows: readonly (NotedProblem & { subject: string })[]): void {
  const on = familyDay(desk.now);
  for (const subject of new Set(rows.map(row => row.subject))) recordFact(db, "look_back.recorded", { by, homeworkId: `${by}-${randomUUID()}`, subject, from: on, to: on, answers: desk.answers.length, wrong: desk.answers.filter(row => row.mark === "wrong").length,
    model: by === "code" ? "code" : desk.model, problems: rows.filter(row => row.subject === subject).map(({ subject: _subject, ...row }) => row) }, { occurred_at: desk.now.toISOString() });
}

/** A mistake that was gone and is back: code adds the new wrong answer, which opens the problem again for every reader of the list. */
function reopen(desk: Desk, events: readonly ChartEvent[]): boolean {
  const same = desk.tutor.sameQuestion ?? sameWords, lessons = treatments(events);
  const back = problemList(events, { subject: desk.tutor.subject }).filter(row => row.fixedOn).flatMap(row => {
    const shows = [...row.wrong.map(answer => answer.asked), ...lessons.filter(lesson => lesson.problemId === row.problemId).flatMap(lesson => lesson.questions.map(question => question.word ?? question.ask))];
    const answers = desk.answers.filter(answer => answer.subject === row.subject && answer.mark === "wrong" && familyDay(answer.at) > row.fixedOn! && answer.asked && shows.some(asked => same(asked, answer.asked))).map(evidence);
    return answers.length ? [{ subject: row.subject, problemId: row.problemId, name: row.name, seemsTo: row.seemsTo, fault: row.fault, answers }] : [];
  });
  if (!back.length) return false;
  withLedgerChart(desk.childId, "tutor-mind", db => addToList(db, desk, "code", back));
  console.log(` 🎮 [tutor-mind] [problem] [came-back] child=${desk.childId} problems=${back.map(row => row.problemId).join(",")}`);
  return true;
}

const NOTE = z.object({ problems: z.array(z.object({
  same_as: z.string().describe("Its id when it is already on the list; empty when it is new."),
  name: z.string().describe("A short plain name for it. The web may be searched for it, so nothing about who she is."),
  seems_to: z.string().describe("One sentence: what she seems to do or believe."),
  answers: z.array(z.object({ day: z.string().describe("YYYY-MM-DD"), asked: z.string(), wrote: z.string() }).strict()).describe("The wrong answers that show it, copied exactly from her record. A new problem needs at least one; for one on the list, only what is new."),
}).strict()) }).strict();

function note(desk: Desk, noted: z.infer<typeof NOTE>["problems"]): ToolOutcome {
  const who = `child=${desk.childId} subject=${desk.tutor.subject}`, noteId = randomUUID().slice(0, 8), kept: string[] = [], refused: { name: string; why: string }[] = [];
  const saved = withLedgerChart(desk.childId, "tutor-mind", db => {
    const events = exportEvents(db), list = new Map(problemList(events).map(row => [row.problemId, row])), rows = new Map<string, NotedProblem & { subject: string }>();
    noted.forEach((row, index) => {
      const known = list.get(row.same_as.trim()), name = clean(row.name, 120);
      const real = desk.answers.filter(answer => answer.asked && answer.mark === "wrong" && row.answers.some(said => said.day.trim() === familyDay(answer.at) && clean(said.asked, 200) === clean(answer.asked, 200) && clean(said.wrote, 200) === clean(answer.wrote, 200)));
      const why = row.same_as.trim() && !known ? "no problem on the list has that id" : !name ? "it has no name" : !real.length && (!known || row.answers.length) ? "no mistake in her record matches the answers it points at" : undefined;
      if (why) { refused.push({ name, why }); console.warn(` 🎮 [tutor-mind] [note] [refused] ${who} reason="${why}" problem="${name.slice(0, 80)}"`); return; }
      const problemId = known?.problemId ?? `${real[0]!.subject}:note-${noteId}:${index + 1}`, before = rows.get(problemId)?.answers ?? [];
      // Only new words: the answers it already rests on stay with it.
      const answers = real.length ? real.map(evidence) : before.length ? [] : (events.flatMap(event => event.type === "look_back.recorded" ? (event.payload as Payloads["look_back.recorded"]).problems : []).filter(old => old.problemId === problemId).at(-1)!.answers);
      rows.set(problemId, { subject: known?.subject ?? real[0]!.subject, problemId, name, seemsTo: clean(row.seems_to, 400) || known?.seemsTo || "not said", fault: known?.fault ?? "child", answers: [...new Map([...before, ...answers].map(answer => [answer.id, answer])).values()] });
      if (!kept.includes(problemId)) kept.push(problemId);
    });
    addToList(db, desk, "tutor", [...rows.values()]);
    return true;
  });
  if (!saved) { console.error(` 🎮 [tutor-mind] [note] [failed] ${who} problems=${noted.length} reason=chart_write_failed`); return { ok: false, error: "the list could not be saved now; go on without it" }; }
  console.log(` 🎮 [tutor-mind] [note] [saved] ${who} kept=${kept.length} refused=${refused.length}`);
  return { ok: true, result: { kept, refused } };
}

const openLine = (row: Problem) => { const newest = row.wrong.at(-1)!;
  return `- ${row.problemId} (${row.subject}) ${problemLine(row)}; newest: ${newest.on} "${newest.asked}" -> "${newest.wrote}".${row.fault === "child" ? "" : ` It may be the ${row.fault === "unsure" ? "question or the typing" : row.fault}, not her.`}${row.cameBack ? " It was gone and came back." : row.tried ? "" : " Cannot tell yet whether she still has it: no new questions have been made for it."}`; };

// ---- what she sits down with ----
const WHO = "You have taught for many years. You see many children, so you never trust your memory of one: you open her file and read your own notes first. When something there does not add up, you go and read what she really wrote, because a summary never shows how a child thinks, and you stop when you know enough to teach her. You are as glad to find that a note was wrong as to find that it was right.";
const NOTES = "query_record opens her whole record. note_problems keeps the list of what she does not understand yet, shared by all her tutors, for the next time one of you sits down with her. Both are there if you want them. Only she can close a problem: right on her own on new questions, after a lesson, on a later day and a week later. Code marks that, and opens it again when the mistake comes back.";

/** Her notes as text, the Planner's own lookup, and the pen. */
export type TutorDesk = { childId: string; text: () => string; look: PlannerTool<null>; note: PlannerTool<null>; /** Contract 89: her marks on what was taught. */ audit: PlannerTool<null> };
type ChildFile = { demographics?: { grade?: unknown } | null; childVoice?: { aboutHer?: string | null; favorites?: readonly string[] }; teachingNotes?: readonly { date: string; text: string }[] };
/** The file every tutor starts with. Each part that cannot be read is empty and logged; without a desk she is asked once, as before. */
export type StartFile = { grade?: unknown; aboutHer: string; familyNotes: string[]; /** Every answer in her subject, a line a question. */ answers: string[]; noticed: string; patterns: string; desk?: TutorDesk };

export function sitDown(input: { childId: string; tutor: TutorSubject; model: string; now: Date; rootDir?: string; cycles?: readonly LearningCycleRecordV2[]; events?: readonly ChartEvent[]; child?: () => ChildFile; /** What the spacing engine says is due in this subject. */ calendar?: (answers: readonly RecordAnswer[]) => readonly CalendarRow[]; /** A draft for a parent to read: nothing is written in her chart. */ readOnly?: boolean }): StartFile {
  const { childId, tutor, now } = input, who = `child=${childId} subject=${tutor.subject}`;
  const part = <T>(what: string, read: () => T, otherwise: T): T => { try { return read(); } catch (error) { console.error(` 🎮 [tutor-mind] [${what}] [unavailable] ${who} reason=${reasonOf(error)}`); return otherwise; } };
  const chart = () => withLedgerChart(childId, "tutor-mind", exportEvents);
  const child = part("about-her", input.child ?? (() => getChildChart(childId, { rootDir: input.rootDir }) as ChildFile), {});
  const events = input.events ?? chart(), cycles = part("homework", () => input.cycles ?? readCanonicalCycles(childId, input.rootDir), undefined), answers = part("answers", () => cycles && everyAnswer(cycles, events ?? [], now), undefined);
  const desk = part("desk", (): TutorDesk | undefined => {
    if (!events || !cycles || !answers) return undefined;
    const mine: Desk = { childId, tutor, model: input.model, now, answers };
    if (!input.readOnly) reopen(mine, events);
    const auditor = auditDesk({ ...mine, subject: tutor.subject, cycles, events, calendar: input.calendar?.(answers) });
    return { childId, audit: auditor.tool, look: queryRecordTool<null>(childId, events.at(-1)?.sequence ?? 0, { cycles: () => cycles, now }),
      note: toolFor<null>()({ name: "note_problems", description: "The list of open problems her tutors keep: add one, say one better, or add answers to one. Nothing can be taken off it here. It answers which were kept and which had no mistake of hers behind them.", schema: NOTE, run: (_state, said) => input.readOnly ? { ok: false, error: "nothing is saved for a draft; go on without it" } : note(mine, said.problems) }),
      text: () => { const all = problemList(chart() ?? events), open = all.filter(row => !row.fixedOn);
        console.log(` 🎮 [tutor-mind] [problems] [read] ${who} open=${open.length} closed=${all.length - open.length} came_back=${open.filter(row => row.cameBack).length}`);
        return [WHO, NOTES, ...(tutor.answersAre ? [`In her record: ${tutor.answersAre}`] : []), "", open.length ? "Her open problems, all of them. These are notes: where they and her record disagree, the record is right." : "Her list of open problems is empty.", ...open.map(openLine), "", auditor.text(chart() ?? events)].join("\n"); } };
  }, undefined);
  const lines = answersByQuestion(answers ?? [], tutor.subject);
  console.log(` 🎮 [tutor-mind] [file] [made] ${who} questions=${lines.length} chars=${lines.join("").length} desk=${Boolean(desk)}`);
  return { grade: child.demographics?.grade, aboutHer: child.childVoice?.aboutHer ?? child.childVoice?.favorites?.join(", ") ?? "", familyNotes: (child.teachingNotes ?? []).map(row => `${row.date}: ${row.text}`), answers: lines,
    noticed: part("noticed", () => noticedForTeachers(events ?? [], tutor.subject), ""), patterns: part("patterns", () => patternsForTeachers(events ?? [], tutor.subject), ""), ...(desk ? { desk } : {}) };
}

// ---- how she is asked ----
/** Where looking things up ends (Law 2): this many uses of a tool, or this much money, whichever is first. Starting choices. */
export const LOOKS = { calls: 12, usd: 0.6 } as const;
type Message = Anthropic.Messages.MessageParam;
type Tool = Anthropic.Messages.Tool;
type Blocks = Anthropic.Messages.ContentBlockParam[];
type Delivery = { name: string; input: unknown };
type Ask = { client: Anthropic; model: string; question: string; /** Each way she may answer. */ deliver: Tool[]; maxTokens: number; stallMs: number; desk?: TutorDesk; /** The error when nothing is delivered. */ missing: string };
type Send = (messages: Message[], tools: Tool[]) => Promise<{ message: Anthropic.Messages.Message; answer?: Delivery }>;

/** The one way a tutor asks the AI for anything. With a desk she may look things up and note problems before she delivers;
 * past the bound she delivers with what she has. Any trouble on the way: she is asked once, as before there was a desk. */
export async function askTutor(input: Ask): Promise<{ answer: Delivery; usage: { inputTokens: number; outputTokens: number }; costUsd: number }> {
  const { desk, deliver } = input, usage = { inputTokens: 0, outputTokens: 0 };
  let costUsd = 0;
  const send: Send = async (messages, tools) => {
    const message = await requestPlannerMessage(input.client, { model: input.model, max_tokens: input.maxTokens, tools, messages,
      tool_choice: tools.length > deliver.length ? { type: "auto" } : deliver.length > 1 ? { type: "any" } : { type: "tool", name: deliver[0]!.name } }, { stallTimeout: input.stallMs, thinkingDisplay: "summarized", onPlan: true });
    const used = message.usage, read = used?.cache_read_input_tokens ?? 0, write = used?.cache_creation_input_tokens ?? 0;
    // Input kept from the turn before costs about a tenth, and keeping it a quarter more: counted as full-price tokens.
    usage.inputTokens += Math.round((used?.input_tokens ?? 0) + read * 0.1 + write * 1.25);
    usage.outputTokens += used?.output_tokens ?? 0;
    costUsd += claudeCostUsd(input.model, { input: used?.input_tokens ?? 0, output: used?.output_tokens ?? 0, cacheRead: read, cacheWrite: write }) ?? 0;
    const block = message.content.find(part => part.type === "tool_use" && deliver.some(tool => tool.name === part.name));
    return { message, ...(block?.type === "tool_use" ? { answer: { name: block.name, input: block.input } } : {}) };
  };
  if (desk) {
    try {
      const answer = await lookThenDeliver(desk, input, send, () => costUsd);
      if (answer) return { answer, usage, costUsd };
      console.warn(` 🎮 [tutor-mind] [looks-set-aside] child=${desk.childId} reason=no_delivery asked once, as before`);
    } catch (error) { console.warn(` 🎮 [tutor-mind] [looks-set-aside] child=${desk.childId} reason=${reasonOf(error)} asked once, as before`); }
  }
  const { message, answer } = await send([{ role: "user", content: input.question }], deliver);
  if (!answer) throw new Error(`${input.missing} stop=${message.stop_reason}`);
  return { answer, usage, costUsd };
}

async function lookThenDeliver(desk: TutorDesk, { question, deliver }: Ask, send: Send, spent: () => number): Promise<Delivery | undefined> {
  const messages: Message[] = [{ role: "user", content: [{ type: "text", text: `${desk.text()}\n\n${question}` }] }];
  // Her file and the newest turn are kept by the provider, so each turn pays full price only for what is new.
  const kept = () => messages.map((row, i) => i && i < messages.length - 1 ? row : { ...row, content: (row.content as Blocks).map((block, at, all) => at < all.length - 1 ? block : { ...block, cache_control: { type: "ephemeral" } }) as Blocks });
  let calls = 0, failed = 0, closing = 0;
  for (let turn = 1; turn <= LOOKS.calls + 2; turn++) {
    const open = closing === 0 ? [desk.look, desk.note, desk.audit] : closing === 1 ? [desk.note, desk.audit] : [];
    const { message, answer } = await send(kept(), [...plannerToolDefinitions(open), ...deliver]);
    const results = message.content.flatMap((use): Blocks => {
      if (use.type !== "tool_use" || deliver.some(tool => tool.name === use.name)) return [];
      const outcome = used(open.find(tool => tool.name === use.name), use.input, use.name === desk.look.name && calls >= LOOKS.calls);
      calls++;
      if (!outcome.ok) failed++;
      console[outcome.ok ? "log" : "warn"](` 🎮 [tutor-mind] [look] [${outcome.ok ? "ok" : "failed"}] child=${desk.childId} turn=${turn} tool=${use.name}${outcome.ok ? "" : ` reason=${outcome.error}`}`);
      return [{ type: "tool_result", tool_use_id: use.id, ...(outcome.ok ? {} : { is_error: true }), content: JSON.stringify(outcome.ok ? outcome.result : { error: outcome.error }) }];
    });
    if (answer) { console.log(` 🎮 [tutor-mind] [delivered] child=${desk.childId} turns=${turn} calls=${calls} failed=${failed} usd=${spent().toFixed(3)} bound=${closing > 0}`); return answer; }
    assertPlannerResponseComplete(message);
    if (!results.length) return undefined;
    if (closing || calls >= LOOKS.calls || spent() >= LOOKS.usd) closing++;
    if (closing) results.push({ type: "text", text: closing === 1 ? "That was the last look. Note what you want to keep, if anything, and deliver with what you have." : "Deliver now, with what you have." });
    messages.push({ role: "assistant", content: message.content }, { role: "user", content: results });
  }
  return undefined;
}

/** One use of a tool. Whatever goes wrong is an answer she can go on from. */
function used(tool: PlannerTool<null> | undefined, input: unknown, past: boolean): { ok: true; result: unknown } | { ok: false; error: string } {
  if (!tool || past) return { ok: false, error: past ? "that was the last look" : "not offered now" };
  try {
    const asked = tool.schema.safeParse(input);
    if (!asked.success) return { ok: false, error: `invalid input: ${asked.error.issues.map(row => `${row.path.join(".")} ${row.message}`).join("; ")}` };
    const out = tool.run(null, asked.data);
    return out.ok ? out : { ok: false, error: typeof out.error === "string" ? out.error : out.error.message };
  } catch (error) { return { ok: false, error: reasonOf(error) }; }
}
