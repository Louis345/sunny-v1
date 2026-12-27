import Anthropic from "@anthropic-ai/sdk";
import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import { recordFact } from "../chart/spelling/record";
import type { Payloads } from "../chart/spelling/schemas";
import { getChildChart } from "../profiles/childChart";
import { runWithUsageContext } from "../server/usageContext";
import { claudeCostUsd } from "../shared/aiPriceTable";
import { familyDay } from "../utils/familyCalendar";
import { treatmentLine, treatments } from "./fixItRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { tutorPersona } from "./learningPlannerInstructions";
import { readCanonicalCycles } from "./longitudinalLearning";
import { problemList } from "./lookBack";
import { observationNode } from "./observationNode";
import { assertPlannerResponseComplete, requestPlannerMessage } from "./plannerTransport";
import { everyAnswer, type RecordAnswer } from "./recordQuery";
import { notices } from "./sessionLook";

/**
 * Contract 88 (owner, 2026-12-25: "it really needs to look for patterns, right, and it needs to be measured"). Once a
 * week one tutor reads everything she ever answered, in every subject, with no board to make: only what it means. Each
 * idea is a bet with its next wrong answers written down; everyone who makes her next board or lesson is told it, and a
 * week later the tutor is asked whether it held. Nothing here knows a subject, a child or a pattern to look for.
 * Code owns which answers exist, every count and date, and that a verdict rests on answers she gave after the bet.
 */
const MODEL = process.env.SUNNY_PATTERN_MODEL ?? "claude-opus-5-6";
const STALL_MS = 300_000, DAY_MS = 86_400_000;
/** Starting choices: how often it looks, how much of her record one page holds, and how many ideas a teacher is told. */
export const LOOK_EVERY_DAYS = 7;
const RECORD_CHARS = 400_000, TOLD = 6, LEARNED_DAYS = 2;

type Look = Payloads["pattern_look.recorded"];
type Row = Look["ideas"][number];
export type PatternReply = { ideas: (Omit<Row, "ideaId" | "answers"> & { same_as: string; refs: number[] })[];
  earlier: { id: string; verdict: "held" | "broke" | "learned" | "no_chance_yet"; because: string; refs: number[] }[]; for_parent: string; could_not_tell: string };
export type Idea = Omit<Row, "answers"> & { state: "untested" | "held" | "broke" | "learned"; because_since: string;
  /** Counted by code from the answers it points at. */ tries: number; questions: number; days: number; first: string; last: string; foundAt: string };

const clean = (value: unknown, most = 500) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, most).trim();
const reasonOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const looksIn = (events: readonly ChartEvent[]) => events.filter(event => event.type === "pattern_look.recorded").map(event => ({ at: event.occurred_at, look: event.payload as Look }));

/** Every idea it ever had about her, oldest first, as it stands now. */
export function ideas(events: readonly ChartEvent[]): Idea[] {
  const found = new Map<string, { idea: Idea; answers: Map<string, Row["answers"][number]> }>();
  for (const { at, look } of looksIn(events)) {
    for (const row of look.earlier) { const known = found.get(row.ideaId); if (known && row.verdict !== "no_chance_yet") Object.assign(known.idea, { state: row.verdict, because_since: row.because }); }
    for (const { answers, ...row } of look.ideas) {
      const known = found.get(row.ideaId), all = known?.answers ?? new Map<string, Row["answers"][number]>();
      for (const answer of answers) all.set(answer.id, answer);
      const days = [...new Set([...all.values()].map(answer => answer.on))].sort(), state = known?.idea.state;
      found.set(row.ideaId, { answers: all, idea: { ...row, state: state === "held" ? "held" : "untested", because_since: known?.idea.because_since ?? "", tries: all.size, questions: new Set([...all.values()].map(answer => answer.asked)).size,
        days: days.length, first: days[0]!, last: days.at(-1)!, foundAt: known?.idea.foundAt ?? at } });
    }
  }
  return [...found.values()].map(row => row.idea);
}

const counted = (row: Idea) => `${row.tries} answers on ${row.questions} different questions over ${row.days} day${row.days === 1 ? "" : "s"}, ${row.first} to ${row.last}`;
const alsoLine = (row: Idea) => row.would_also.length ? ` If it is right she would also: ${row.would_also.map(next => `"${next.asked}" -> "${next.would_write}"`).join("; ")}.` : "";

/** For whoever makes her next board, lesson or practice, in one subject. Bets to test, never proof; empty when there are none. */
export function patternsForTeachers(events: readonly ChartEvent[], subject: string): string { return patternsText(ideas(events), subject); }
export function patternsText(all: readonly Idea[] | undefined, subject: string): string {
  const mine = (all ?? []).filter(row => row.kind !== "not_hers" && (!row.subjects.length || row.subjects.includes(subject))), open = mine.filter(row => row.state === "held" || row.state === "untested");
  const shown = open.sort((a, b) => Number(b.state === "held") - Number(a.state === "held") || b.foundAt.localeCompare(a.foundAt)).slice(0, TOLD), broke = mine.filter(row => row.state === "broke").slice(-3);
  if (!shown.length && !broke.length) return "";
  return ["What a tutor who read her whole record, every subject, thinks is going on (bets, not proof; the counts are code's). What you make next is how anyone finds out: where one fits, let her meet it hidden in the play, on questions she has not seen, and build on what works for her.",
    ...shown.map(row => row.kind === "works" ? `- Works for her${row.state === "held" ? " (held up since)" : ""}: ${row.idea} (${row.because} ${counted(row)}.) Do more of it: ${row.change}`
      : `- ${row.idea} ${row.because} Seen in ${counted(row)}; ${row.state === "held" ? "a later week bore it out" : `not tested yet, ${row.sure}`}.${alsoLine(row)} A way to find out: ${row.test} What to do about it: ${row.change}`),
    ...broke.map(row => `- Turned out wrong, so leave it: ${row.idea} (${row.because_since})`)].join("\n");
}

/** What she was given and how it went, one line a stop: what the tutor needs to see what works for her. */
function tried(cycles: readonly LearningCycleRecordV2[], events: readonly ChartEvent[], now: Date): string[] {
  const stops = cycles.flatMap(cycle => { const rows = new Map<string, { title: string; on: string; right: number; all: number; helped: number }>();
    for (const row of cycle.observations ?? []) { const node = observationNode(cycle, row); if (!node || Date.parse(row.observedAt) > now.getTime() || typeof row.result?.correct !== "boolean") continue;
      const stop = rows.get(node.nodeId) ?? { title: node.title, on: familyDay(row.observedAt), right: 0, all: 0, helped: 0 };
      stop.all++; if (row.result.correct) stop.right++; if (row.assistance?.status === "assisted") stop.helped++; rows.set(node.nodeId, stop); }
    return [...rows.values()].map(stop => ({ on: stop.on, text: `${stop.on} ${cycle.domain} "${stop.title}": ${stop.right} of ${stop.all} right${stop.helped ? `, ${stop.helped} with help` : ""}` })); });
  return [...stops, ...treatments(events).map(row => ({ on: row.madeOn, text: `${row.madeOn} ${row.subject} ${treatmentLine(row)}` }))].sort((a, b) => a.on.localeCompare(b.on)).map(row => row.text);
}

export function patternQuestion(input: { childName: string; about?: string; answers: readonly RecordAnswer[]; tried: readonly string[]; noticed: string; problems: string; earlier: readonly Idea[]; budget?: number }): { question: string; refs: Map<number, RecordAnswer[]> } {
  const refs = new Map<number, RecordAnswer[]>(), byQuestion = new Map<string, RecordAnswer[]>();
  for (const row of input.answers) { const key = `${row.subject} | ${row.asked}`; byQuestion.set(key, [...(byQuestion.get(key) ?? []), row]); }
  const lines = [...byQuestion].map(([asked, all]) => { const same = new Map<string, RecordAnswer[]>();
    for (const row of all) { const key = `${row.mark}|${row.wrote}`; same.set(key, [...(same.get(key) ?? []), row]); }
    return { last: all.at(-1)!.at, text: `${asked.replace(" | ", " | \"")}" | ${[...same.values()].map(group => { const ref = refs.size + 1; refs.set(ref, group);
      return `#${ref} "${group[0]!.wrote}" ${group[0]!.mark} ${group.map(row => `${familyDay(row.at)}${row.help === "helped" ? " helped" : row.help === "alone" ? "" : " help unknown"}`).join(", ")}`; }).join(" ; ")}` }; });
  // Too long for one page: the questions she met last stay, and what is missing is said.
  let size = 0;
  const kept = new Set([...lines].sort((a, b) => b.last.localeCompare(a.last)).filter(line => (size += line.text.length + 1) <= (input.budget ?? RECORD_CHARS))), left = lines.length - kept.size;
  return { refs, question: [`${tutorPersona(input.childName)} Once a week you put lesson planning aside and read everything she has ever answered.`,
    ...(input.about ? [`About her: ${input.about}`] : []),
    "There is no homework to plan here. What do you see that nobody has said yet? What does she not understand yet, underneath the mistakes; what is it that works for her?",
    "Read down the months and across the subjects, right answers as well as wrong ones. For each idea: say it plainly, say what ties it together, and point at every answer that shows it by its # number (Sunny counts them). Say whether other children go through the same thing and what is known to help them, if you know. Then put yourself on the line: write questions she has not been asked and exactly what she would write if you are right, how someone could find out inside a game without her noticing, and the one thing you would change.",
    "kind is not_yet for something she does not understand yet, works for something that helps her and deserves more, not_hers when Sunny's question, the typing or the marking made her look wrong. A few ideas that explain a lot beat many that explain little, and a small one that keeps coming back counts. Say guess when it is a guess.",
    ...(input.earlier.length ? ["What you thought before. For each, say in earlier whether her answers since then bore it out (held), went against it (broke), show she has it now (learned), or gave it no chance yet, and point at those later answers. When you see an old one again, put its number in same_as. When one broke, the better idea is a new one.",
      ...input.earlier.map((row, index) => `I${index + 1} (${row.kind}, written ${familyDay(row.foundAt)}, ${row.state}): ${row.idea}${alsoLine(row)}`)] : []),
    ...(input.problems ? ["", "Mistakes already named in her record, by quicker looks at one subject at a time:", input.problems] : []), ...(input.noticed ? ["", "Noticed while she worked:", input.noticed] : []),
    ...(input.tried.length ? ["", "WHAT SHE WAS GIVEN AND HOW IT WENT, oldest first", ...input.tried] : []),
    "", "EVERYTHING SHE ANSWERED: subject | the question | each different answer with its # number, right or wrong, and its days. A day with no word after it was on her own.", ...(left ? [`(${left} older question${left === 1 ? "" : "s"} not shown.)`] : []), ...lines.filter(line => kept.has(line)).map(line => line.text)].join("\n") };
}

const str = (description: string) => ({ type: "string", description }), REFS = { type: "array", items: { type: "integer" }, description: "The # number of every answer that shows it." };
const object = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
export const PATTERN_TOOL = { name: "say_what_you_see", description: "What you see in her whole record, the idea that explains the most at the top.", input_schema: object({
  ideas: { type: "array", items: object({ same_as: str("I1, I2… when it is one you had before; empty when it is new."), kind: { type: "string", enum: ["not_yet", "works", "not_hers"] }, idea: str("One or two plain sentences a parent understands."), because: str("What ties these answers together."),
    others: str("What is known about other children like this and what helps them; empty if you do not know."), subjects: { type: "array", items: { type: "string" }, description: "The subjects it reaches, as they are written in her record." }, refs: REFS, sure: { type: "string", enum: ["sure", "likely", "guess"] },
    would_also: { type: "array", items: object({ asked: str("A question she has not been asked."), would_write: str("Exactly what she would write if you are right.") }) }, test: str("How to find out inside a game."), change: str("The one thing to change in what she is given.") }) },
  earlier: { type: "array", items: object({ id: str("I1, I2…"), verdict: { type: "string", enum: ["held", "broke", "learned", "no_chance_yet"] }, because: str("What shows it."), refs: REFS }) },
  for_parent: str("Three or four short plain sentences for her parent: what you see and what changes."), could_not_tell: str("What her record could not show you.") }) } as unknown as Anthropic.Messages.Tool;

async function askTutor(question: string): Promise<{ reply: PatternReply; model: string; costUsd?: number }> {
  const message = await requestPlannerMessage(new Anthropic({ maxRetries: 0 }), { model: MODEL, max_tokens: 32_000, tools: [PATTERN_TOOL], tool_choice: { type: "tool", name: PATTERN_TOOL.name }, messages: [{ role: "user", content: question }] }, { stallTimeout: STALL_MS, thinkingDisplay: "summarized" });
  assertPlannerResponseComplete(message);
  const block = message.content.find(part => part.type === "tool_use" && part.name === PATTERN_TOOL.name);
  if (!block || block.type !== "tool_use") throw new Error(`pattern_look_no_answer stop=${message.stop_reason}`);
  const used = message.usage, costUsd = claudeCostUsd(MODEL, { input: used.input_tokens, output: used.output_tokens, cacheRead: used.cache_read_input_tokens ?? 0, cacheWrite: used.cache_creation_input_tokens ?? 0 });
  return { reply: block.input as PatternReply, model: MODEL, ...(costUsd === null ? {} : { costUsd }) };
}

const daysSince = (at: string, now: Date) => Math.round((Date.parse(familyDay(now)) - Date.parse(familyDay(at))) / DAY_MS);
/** A week has passed since the last look, and a failed one was not already tried today. */
export function patternLookDue(events: readonly ChartEvent[], now: Date): boolean {
  const last = looksIn(events).at(-1), failed = events.filter(event => event.type === "pattern_look.failed").at(-1);
  return !(last && daysSince(last.at, now) < LOOK_EVERY_DAYS) && !(failed && daysSince(failed.occurred_at, now) < 1);
}

const running = new Set<string>();
/** The weekly look, if one is due. Never throws and nothing waits for it: a failure is in her chart, where the daily check sees it. */
export async function patternLook(input: { childId: string; now?: Date; rootDir?: string; force?: boolean; cycles?: readonly LearningCycleRecordV2[]; answers?: readonly RecordAnswer[];
  ask?: (question: string) => Promise<{ reply: PatternReply; model: string; costUsd?: number }> }): Promise<Look | undefined> {
  const { childId } = input, who = `child=${childId}`, now = input.now ?? new Date(), started = Date.now(), today = familyDay(now);
  if (running.has(childId)) return undefined;
  running.add(childId);
  try {
    const events = withLedgerChart(childId, "pattern-look", exportEvents)?.filter(event => Date.parse(event.occurred_at) <= now.getTime());
    if (!events) { console.log(` 🎮 [pattern-look] [skipped] ${who} reason=no_chart`); return undefined; }
    if (!input.force && !patternLookDue(events, now)) { console.log(` 🎮 [pattern-look] [not-due] ${who}`); return undefined; }
    const cycles = input.cycles ?? readCanonicalCycles(childId, input.rootDir), answers = input.answers ?? everyAnswer(cycles, events, now), before = ideas(events);
    if (!answers.some(row => row.mark === "wrong")) { console.log(` 🎮 [pattern-look] [skipped] ${who} reason=nothing_to_read answers=${answers.length}`); return undefined; }
    const about = (() => { try { const child = getChildChart(childId, { rootDir: input.rootDir }); return [child.demographics?.grade ? `grade ${child.demographics.grade}.` : "", clean(child.childVoice.aboutHer ?? child.childVoice.favorites.join(", "), 2000)].filter(Boolean).join(" "); }
      catch (error) { console.warn(` 🎮 [pattern-look] [about-her] [unavailable] ${who} reason=${reasonOf(error)}`); return ""; } })();
    const { question, refs } = patternQuestion({ childName: "this child", about, answers, tried: tried(cycles, events, now), earlier: before,
      problems: problemList(events).map(row => `- ${row.subject}: ${row.name}. ${row.seemsTo}${row.fixedOn ? ` Gone since ${row.fixedOn}.` : ""}`).join("\n"), noticed: notices(events).filter(row => row.who === "teaching").map(row => `- ${row.lastOn}: ${row.what}`).join("\n") });
    console.log(` 🎮 [pattern-look] [asked] ${who} answers=${answers.length} since=${familyDay(answers[0]!.at)} earlier=${before.length} chars=${question.length}`);
    const { reply, model, costUsd } = await runWithUsageContext({ childId }, () => (input.ask ?? askTutor)(question));
    const old = (id: unknown) => before[Number(/^I(\d+)$/.exec(String(id ?? "").trim())?.[1]) - 1], pointed = (numbers: readonly number[] | undefined) => [...new Set(numbers ?? [])].flatMap(ref => refs.get(ref) ?? []), subjects = new Set(answers.map(row => row.subject));
    const kept = new Map<string, Row>();
    (reply.ideas ?? []).forEach((row, index) => {
      const rows = pointed(row.refs), idea = clean(row.idea), ideaId = old(row.same_as)?.ideaId ?? `${today}:${index + 1}`;
      if (!rows.length || !idea) { console.warn(` 🎮 [pattern-look] [idea] [no-proof] ${who} idea="${idea.slice(0, 80)}"`); return; }
      kept.set(ideaId, { ideaId, kind: row.kind, idea, because: clean(row.because), others: clean(row.others), subjects: (row.subjects ?? []).map(name => clean(name)).filter(name => subjects.has(name)), sure: row.sure,
        would_also: (row.would_also ?? []).map(next => ({ asked: clean(next.asked), would_write: clean(next.would_write) })).filter(next => next.asked && next.would_write), test: clean(row.test), change: clean(row.change),
        answers: rows.map(answer => ({ id: answer.id, on: familyDay(answer.at), subject: answer.subject, asked: answer.asked, wrote: answer.wrote, mark: answer.mark })) });
    });
    const earlier = (reply.earlier ?? []).flatMap((row): Look["earlier"] => {
      const idea = old(row.id);
      if (!idea) return [];
      // A bet is only settled by what she did after it was made; she has it when she was right on her own on more than one day.
      const since = pointed(row.refs).filter(answer => Date.parse(answer.at) > Date.parse(idea.foundAt)), alone = since.filter(answer => answer.mark === "right" && answer.help === "alone");
      const settled = row.verdict === "learned" ? new Set(alone.map(answer => familyDay(answer.at))).size >= LEARNED_DAYS : since.length > 0;
      if (row.verdict !== "no_chance_yet" && !settled) console.warn(` 🎮 [pattern-look] [verdict] [no-proof] ${who} idea=${idea.ideaId} said=${row.verdict}`);
      return [{ ideaId: idea.ideaId, verdict: settled ? row.verdict : "no_chance_yet", because: clean(row.because), answers: since.map(answer => answer.id) }];
    });
    const look: Look = { on: today, model, costUsd: costUsd ?? null, answers: answers.length, from: familyDay(answers[0]!.at), ideas: [...kept.values()], earlier, forParent: clean(reply.for_parent, 1200), couldNotTell: clean(reply.could_not_tell) };
    if (!withLedgerChart(childId, "pattern-look", db => recordFact(db, "pattern_look.recorded", look, { occurred_at: now.toISOString() }))) throw new Error("chart_write_failed");
    console.log(` 🎮 [pattern-look] [recorded] ${who} ideas=${look.ideas.length} earlier=${earlier.map(row => row.verdict).join(",") || "none"} cost_usd=${costUsd ?? "unknown"} ms=${Date.now() - started}`);
    return look;
  } catch (error) {
    console.error(` 🎮 [pattern-look] [failed] ${who} ms=${Date.now() - started} reason=${reasonOf(error)}`);
    withLedgerChart(childId, "pattern-look", db => recordFact(db, "pattern_look.failed", { on: today, reason: clean(reasonOf(error)) || "unknown" }, { occurred_at: now.toISOString() }));
    return undefined;
  } finally { running.delete(childId); }
}

/** The day her last look was due and did not happen, though she has worked since (the daily check's question). */
export function patternLookMissing(events: readonly ChartEvent[], now: Date, waitDays: number): string | undefined {
  const last = looksIn(events).at(-1), first = events.find(event => event.type.startsWith("pattern_look."));
  if (!first || last && daysSince(last.at, now) < LOOK_EVERY_DAYS + waitDays || !last && daysSince(first.occurred_at, now) < waitDays) return undefined;
  if (!events.some(event => event.type === "session.started" && Date.parse(event.occurred_at) > Date.parse(last?.at ?? first.occurred_at) + (last ? LOOK_EVERY_DAYS * DAY_MS : 0))) return undefined;
  return clean(events.filter(event => event.type === "pattern_look.failed").at(-1)?.payload.reason, 160) || "It never started.";
}

/** Counted for the owner: how its bets are doing. The verdicts are its reading; the answers they rest on are hers. */
export function patternProgress(events: readonly ChartEvent[]) {
  const all = ideas(events).filter(row => row.kind !== "not_hers"), looks = looksIn(events), of = (state: Idea["state"]) => all.filter(row => row.state === state).length;
  return { looks: looks.length, ideas: all.length, held: of("held"), broke: of("broke"), learned: of("learned"), untested: of("untested"), costUsd: Math.round(looks.reduce((sum, { look }) => sum + (look.costUsd ?? 0), 0) * 100) / 100 };
}

/** For a parent: what it thinks now, idea by idea. */
export function patternReport(events: readonly ChartEvent[]): string {
  const last = looksIn(events).at(-1);
  if (!last) return "No weekly look yet.";
  return [`Weekly look, ${last.look.on}: ${last.look.forParent}`, ...ideas(events).map(row => `- [${row.kind}, ${row.state}] ${row.idea} Seen in ${counted(row)}.${alsoLine(row)}${row.because_since ? ` Since: ${row.because_since}` : ""}`), `Could not tell: ${last.look.couldNotTell || "nothing said"}`, `So far: ${JSON.stringify(patternProgress(events))}`].join("\n");
}
