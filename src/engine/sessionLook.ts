import Anthropic from "@anthropic-ai/sdk";
import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import { recordFact } from "../chart/spelling/record";
import type { Payloads } from "../chart/spelling/schemas";
import { runWithUsageContext } from "../server/usageContext";
import { claudeCostUsd } from "../shared/aiPriceTable";
import { familyDay, familyTimeZone } from "../utils/familyCalendar";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { readCanonicalCycles } from "./longitudinalLearning";
import { answersBetween } from "./lookBack";
import { observationNode } from "./observationNode";
import { assertPlannerResponseComplete, requestPlannerMessage } from "./plannerTransport";
import { recordProductIssue } from "./productIssues";

/**
 * Contract 84 (owner, 2026-12-23: "if I notice these issues, it should have"). After every session one AI is shown all of
 * it in order (what she was given, what she answered, how long it took, what the room heard) and asked one open question.
 * What it would change goes to whoever makes her next lesson or board; a fault in Sunny is filed; and next time it is
 * asked whether its own change helped. Nothing here knows a subject, a child or a problem to look for.
 * Code owns what happened: every count, time and quote. The AI owns the reading, which is a reading and not proof.
 */
const LOOK_MODEL = process.env.SUNNY_SESSION_LOOK_MODEL ?? "claude-opus-5-6";
const STALL_MS = 180_000, RETRY_MS = 20_000;
const MAX_TIMELINE = 120_000, MAX_GIVEN = 90_000, EARLIER_SHOWN = 12, TOLD = 8;

type Look = Payloads["session_look.recorded"];
export type LookRow = { at: string; text: string; heard?: boolean; answer?: { id: string; right: boolean } };
/** What one part of Sunny knows about a session that is not in her chart or her homework (the tutor door keeps its own files). */
export type LookEvidence = { rows: LookRow[]; given: string[]; subject?: string; openLesson?: string; /** One she finished in this session, with none open: it can still be taught another way. */ finishedLesson?: string; lessons?: Look["lessons"] };
export type LookHelper = { name: string; evidence: (childId: string, window: { from: string; to: string }) => LookEvidence;
  act: (childId: string, look: { lesson: Look["lesson"]; why: string; lookedUntil: string }) => Promise<void>;
  /** The look at her session has ended, with or without an answer: whoever waited for it before making her next lesson may go on. */
  looked?: (childId: string, until: string) => void };
export type LookReply = { feeling: Look["feeling"]; feeling_why: string;
  notices: { same_as: string; what: string; quote: string; rows: number[]; sure: "sure" | "likely" | "guess"; who: "teaching" | "app" | "person"; subject: string; change: string; expect: string }[];
  earlier: { id: string; verdict: "helped" | "did_not_help" | "no_chance_yet"; because: string }[]; helped_rows: number[]; lesson: Look["lesson"]; for_parent: string; could_not_tell: string };
export type Notice = Look["notices"][number] & { seen: number; firstOn: string; lastOn: string; failed: string[]; helped: boolean };

const helpers = new Map<string, LookHelper>();
export function registerLookHelper(helper: LookHelper): () => void { helpers.set(helper.name, helper); return () => { if (helpers.get(helper.name) === helper) helpers.delete(helper.name); }; }

const clean = (value: unknown, most = 400) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, most).trim();
const plain = (value: string) => value.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const reasonOf = (error: unknown) => error instanceof Error ? error.message : String(error);
const looksIn = (events: readonly ChartEvent[]) => events.filter(event => event.type === "session_look.recorded").map(event => ({ on: familyDay(event.occurred_at), look: event.payload as Look }));

/** Everything it ever noticed about her, oldest first: how often, the change it asks for now, and what it tried that did not help. */
export function notices(events: readonly ChartEvent[]): Notice[] {
  const found = new Map<string, Notice>();
  for (const { on, look } of looksIn(events)) {
    for (const row of look.earlier) {
      const known = found.get(row.noticeId);
      if (!known || row.verdict === "no_chance_yet") continue;
      known.helped = row.verdict === "helped";
      if (row.verdict === "did_not_help" && known.change) { if (!known.failed.includes(known.change)) known.failed.push(known.change); known.change = ""; }
    }
    for (const row of look.notices) {
      const known = found.get(row.noticeId);
      found.set(row.noticeId, { ...row, quote: row.quote || known?.quote || "", change: known?.failed.includes(row.change) ? "" : row.change || known?.change || "", seen: (known?.seen ?? 0) + 1, firstOn: known?.firstOn ?? on, lastOn: on, failed: known?.failed ?? [], helped: false });
    }
  }
  return [...found.values()];
}

/** For whoever makes her next lesson or board, in one subject: what to do differently, what worked, and what did not. */
export function noticesText(all: readonly Notice[] | undefined, subject: string): string {
  const mine = (all ?? []).filter(row => row.who === "teaching" && (!row.subject || row.subject === subject)).slice(-TOLD);
  if (!mine.length) return "";
  return ["What an AI that watched her whole sessions noticed (a reading, not proof). What you make next is how it finds out whether it was right:", ...mine.map(row => row.helped ? `- Worked for her, keep it: ${row.change} (for: ${row.what})`
    : `- ${row.what} Seen in ${row.seen} session${row.seen === 1 ? "" : "s"}, last ${row.lastOn}, ${row.sure}.${row.quote ? ` Heard: "${row.quote}".` : ""} Do differently: ${row.change || "something new, your choice"}.${row.failed.length ? ` Already tried and did not help: ${row.failed.join("; ")}.` : ""}`)].join("\n");
}
export const noticedForTeachers = (events: readonly ChartEvent[], subject: string): string => noticesText(notices(events), subject);

export function lookQuestion(input: { rows: readonly LookRow[]; given: readonly string[]; earlier: readonly Notice[]; subjects: readonly string[]; openLesson?: string; finishedLesson?: string }): string {
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: familyTimeZone(), hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const lines = input.rows.map((row, index) => { const gap = index ? Math.max(0, Math.round((Date.parse(row.at) - Date.parse(input.rows[index - 1]!.at)) / 1000)) : 0;
    return { heard: row.heard, text: `${index + 1} | ${clock.format(new Date(row.at))} | +${gap} s | ${row.heard ? "heard in the room: " : ""}${row.text}` }; });
  // Over the limit, the oldest room talk goes first: what she did always stays.
  let size = lines.reduce((sum, line) => sum + line.text.length, 0);
  const kept = lines.filter(line => { if (size <= MAX_TIMELINE || !line.heard) return true; size -= line.text.length; return false; });
  return ["You watched one child's whole study session with Sunny, her learning app. Everything that was recorded is below, in order.",
    "Sunny is for learning that lasts, and she only learns while she is willing: when she is frustrated or lost, learning stops.",
    "What do you notice, and what would you do differently?",
    "Look at it as a person sitting beside her would. For each thing you notice: point at the rows that show it, copy the words that show it if there are any (exact words, or leave it empty), say how sure you are, and ask for one change. Say who can make it: teaching (whoever makes her next lesson or homework board), app (something in Sunny is broken or missing) or person (only her family can). Say what you expect to see next time if your change helps. Few and important beats many. Say nothing rather than guess what is not there.",
    `The microphone hears the whole room, roughly: a parent, a sister or a television may be speaking.${input.subjects.length ? ` Subjects in this session: ${input.subjects.join(", ")}; leave a notice's subject empty when it is true in all of them.` : ""}`,
    ...(input.openLesson ? [`She has a lesson she has not finished: ${input.openLesson}. In lesson, answer keep (she goes on from where she stopped) or change (it is put away, and a new one is made from what you say here).`] : input.finishedLesson ? [`She finished ${input.finishedLesson}. In lesson, answer none (it did its job, so the next one comes on its planned day) or change (it did not teach her this yet, so the next one teaches it another way, from what you say here, without waiting).`] : ["In lesson, answer none."]),
    ...(input.earlier.length ? ["What you noticed before, and the change you asked for. For each, say in earlier whether this session shows it helped, did not help, or had no chance yet. When you see one again, put its number in same_as. If a change did not help, ask for a different one, never the same again.",
      ...input.earlier.map((row, index) => `N${index + 1} (${row.who}, first seen ${row.firstOn}, last ${row.lastOn}): ${row.what} Change asked for: ${row.change || "none yet"}. Expected: ${row.expect || "not said"}.${row.helped ? " It helped last time." : ""}${row.failed.length ? ` Tried and did not help: ${row.failed.join("; ")}.` : ""}`)] : []),
    "", "THE SESSION: row | time | seconds since the row before | what happened", ...kept.map(line => line.text),
    ...(input.given.length ? ["", "WHAT SHE WAS GIVEN", input.given.join("\n\n").slice(0, MAX_GIVEN)] : [])].join("\n");
}

const str = (description: string) => ({ type: "string", description });
const TOOL = { name: "tell_what_you_noticed", description: "What you noticed and what you would do differently.", input_schema: { type: "object", additionalProperties: false,
  required: ["feeling", "feeling_why", "notices", "earlier", "helped_rows", "lesson", "for_parent", "could_not_tell"], properties: {
    feeling: { type: "string", enum: ["enjoying", "steady", "tired", "frustrated", "unclear"] }, feeling_why: str("What shows it, in a sentence."),
    notices: { type: "array", items: { type: "object", additionalProperties: false, required: ["same_as", "what", "quote", "rows", "sure", "who", "subject", "change", "expect"], properties: {
      same_as: str("N1, N2… when you noticed it before; empty when it is new."), what: str("One plain sentence a parent understands."), quote: str("Exact words from a row, or empty."), rows: { type: "array", items: { type: "integer" } },
      sure: { type: "string", enum: ["sure", "likely", "guess"] }, who: { type: "string", enum: ["teaching", "app", "person"] }, subject: str("One of the subjects, or empty for all."), change: str("The one change you ask for."), expect: str("What you expect to see next time if it helps.") } } },
    earlier: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "verdict", "because"], properties: { id: str("N1, N2…"), verdict: { type: "string", enum: ["helped", "did_not_help", "no_chance_yet"] }, because: str("What shows it.") } } },
    helped_rows: { type: "array", items: { type: "integer" }, description: "Answer rows where someone else gave or explained the answer first." },
    lesson: { type: "string", enum: ["none", "keep", "change"] }, for_parent: str("Two or three short plain sentences for her parent: what you saw and what changes."), could_not_tell: str("What the recording could not show you.") } } } as unknown as Anthropic.Messages.Tool;

async function askObserver(question: string): Promise<{ reply: LookReply; model: string; costUsd?: number }> {
  const message = await requestPlannerMessage(new Anthropic({ maxRetries: 0 }), { model: LOOK_MODEL, max_tokens: 32_000, tools: [TOOL], tool_choice: { type: "tool", name: TOOL.name }, messages: [{ role: "user", content: question }] }, { stallTimeout: STALL_MS, thinkingDisplay: "summarized" });
  assertPlannerResponseComplete(message);
  const block = message.content.find(part => part.type === "tool_use" && part.name === TOOL.name);
  if (!block || block.type !== "tool_use") throw new Error(`session_look_no_answer stop=${message.stop_reason}`);
  const used = message.usage, costUsd = claudeCostUsd(LOOK_MODEL, { input: used.input_tokens, output: used.output_tokens, cacheRead: used.cache_read_input_tokens ?? 0, cacheWrite: used.cache_creation_input_tokens ?? 0 });
  return { reply: block.input as LookReply, model: LOOK_MODEL, ...(costUsd === null ? {} : { costUsd }) };
}
/** One more try after a pause (Law 2: two in all). */
const askTwice = (question: string) => askObserver(question).catch(async (error: unknown) => { console.warn(` 🎮 [session-look] [trying-again] reason=${reasonOf(error)}`); await new Promise(resolve => setTimeout(resolve, RETRY_MS)); return askObserver(question); });

/** Her saved chart facts and homework answers in this session, one row each. */
function rowsFromRecords(events: readonly ChartEvent[], cycles: readonly LearningCycleRecordV2[], from: string, to: string): { rows: LookRow[]; given: string[]; subjects: string[] } {
  const inside = (at: string) => Date.parse(at) >= Date.parse(from) && Date.parse(at) <= Date.parse(to), rows: LookRow[] = [], subjects = new Set<string>(), played = new Set<string>();
  const answered = (at: string, id: string, asked: unknown, wrote: unknown, right: boolean | undefined, more = "") => rows.push({ at, text: `answered "${clean(asked)}" -> "${clean(wrote)}" ${right === undefined ? "not graded" : right ? "right" : "wrong"}${more}`, ...(right === undefined ? {} : { answer: { id, right } }) });
  for (const subject of new Set(cycles.map(cycle => cycle.domain ?? "").filter(Boolean))) for (const row of answersBetween(cycles, { subject, now: new Date(to), events })) if (inside(row.at)) {
    subjects.add(subject); played.add(row.id); answered(row.at, row.id, row.asked, row.wrote, row.mark === "not graded" ? undefined : row.mark === "right", row.help === "helped" ? " (marked as helped)" : ""); }
  for (const event of events) {
    if (!inside(event.occurred_at)) continue;
    const p = event.payload;
    if (event.type === "companion.turn") rows.push({ at: event.occurred_at, text: `she said to her companion: "${clean(p.childWords)}" and it answered: "${clean(p.companionWords)}"` });
    else if (event.type === "game.played") rows.push({ at: event.occurred_at, text: `finished playing ${clean(p.gameId)} (${clean(p.from)}): ${clean(p.outcome)}, ${Math.round(Number(p.ms) / 1000)} s` });
    else if (event.type === "tutor.practice_answer") answered(event.occurred_at, event.event_id, p.prompt, p.response, p.correct === true, " (tutor practice)");
    else if (event.type === "fix_it.answered") answered(event.occurred_at, event.event_id, p.asked, p.wrote, p.correct === true, " (fix-it lesson)");
    else if (event.type === "tutor.check_taken") rows.push({ at: event.occurred_at, text: `finished a tutor check on ${clean(p.skill)}: ${p.right} of ${p.total}` });
  }
  const given = cycles.flatMap(cycle => [...new Set((cycle.observations ?? []).filter(row => played.has(row.observationId)).flatMap(row => observationNode(cycle, row) ?? []))].map(node => `Homework stop (${cycle.domain}): "${node.title}", ${node.role}`));
  return { rows, given, subjects: [...subjects] };
}

const running = new Set<string>();
/** One look per session. Never throws, never waited for: a failure is written to her chart, where the daily check sees it. */
export async function lookAtSession(input: { childId: string; sessionId: string; heard: readonly { at: string; text: string }[]; now?: Date; rootDir?: string; cycles?: readonly LearningCycleRecordV2[];
  ask?: (question: string) => Promise<{ reply: LookReply; model: string; costUsd?: number }>; fault?: (row: { what: string; quote: string; change: string; sure: string }) => void }): Promise<Look | undefined> {
  const { childId, sessionId } = input, who = `child=${childId} session=${sessionId}`, now = input.now ?? new Date(), started = Date.now();
  if (running.has(sessionId)) return undefined;
  running.add(sessionId);
  let asked = false;
  try {
    const events = withLedgerChart(childId, "session-look", exportEvents);
    const start = events?.find(event => event.type === "session.started" && event.payload.sessionId === sessionId);
    if (!events || !start) { console.log(` 🎮 [session-look] [skipped] ${who} reason=${events ? "no_session_start" : "no_chart"}`); return undefined; }
    if (events.some(event => event.type === "session_look.recorded" && event.payload.sessionId === sessionId)) { console.log(` 🎮 [session-look] [reused] ${who}`); return undefined; }
    const from = start.occurred_at, to = now.toISOString();
    const saved = rowsFromRecords(events, input.cycles ?? readCanonicalCycles(childId, input.rootDir), from, to), given = [...saved.given], work = [...saved.rows], lessons: Look["lessons"] = [], subjects = new Set(saved.subjects);
    let openLesson: string | undefined, finishedLesson: string | undefined;
    for (const helper of helpers.values()) try {
      const more = helper.evidence(childId, { from, to });
      work.push(...more.rows); given.push(...more.given); lessons.push(...(more.lessons ?? [])); openLesson ??= more.openLesson; finishedLesson ??= more.finishedLesson;
      if (more.rows.length && more.subject) subjects.add(more.subject);
    } catch (error) { console.error(` 🎮 [session-look] [evidence] [failed] ${who} part=${helper.name} reason=${reasonOf(error)}`); }
    if (!work.some(row => row.answer || row.text.startsWith("finished playing")) && !lessons.length) { console.log(` 🎮 [session-look] [skipped] ${who} reason=no_work`); return undefined; }
    const rows: LookRow[] = [{ at: from, text: "session opened" }, ...[...work, ...input.heard.map(row => ({ ...row, heard: true }))].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))];
    const known = notices(events), earlier = known.slice(-EARLIER_SHOWN);
    console.log(` 🎮 [session-look] [asked] ${who} rows=${rows.length} heard=${input.heard.length} earlier=${earlier.length}`);
    asked = true;
    const { reply, model, costUsd } = await runWithUsageContext({ childId }, () => (input.ask ?? askTwice)(lookQuestion({ rows, given, earlier, subjects: [...subjects], ...(openLesson ? { openLesson } : {}), ...(finishedLesson ? { finishedLesson } : {}) })));

    const said = plain(rows.map(row => row.text).join(" ")), before = (id: unknown) => earlier[Number(/^N(\d+)$/.exec(String(id ?? "").trim())?.[1]) - 1];
    const kept = new Map<string, Look["notices"][number]>();
    (reply.notices ?? []).forEach((row, index) => {
      const what = clean(row.what), quote = clean(row.quote), heard = quote && said.includes(plain(quote));
      if (!what) return;
      if (quote && !heard) console.warn(` 🎮 [session-look] [quote] [not-heard] ${who} notice=${index + 1}`);
      const noticeId = before(row.same_as)?.noticeId ?? `${sessionId}:${index + 1}`;
      kept.set(noticeId, { noticeId, what, quote: heard ? quote : "", rows: [...new Set(row.rows ?? [])].flatMap(n => rows[n - 1] ? [clean(rows[n - 1]!.text) || "row"] : []), sure: row.sure, who: row.who,
        subject: subjects.has(clean(row.subject)) ? clean(row.subject) : "", change: clean(row.change), expect: clean(row.expect) });
    });
    const helped = new Set((reply.helped_rows ?? []).flatMap(n => rows[n - 1]?.answer ? [rows[n - 1]!.answer!.id] : [])), answers = rows.flatMap(row => row.answer ? [row.answer] : []), alone = answers.filter(row => !helped.has(row.id));
    const look: Look = { sessionId, from, to, model, costUsd: costUsd ?? null, answers: answers.length, right: answers.filter(row => row.right).length, alone: alone.length, aloneRight: alone.filter(row => row.right).length, helpedAnswers: [...helped],
      feeling: reply.feeling, feelingWhy: clean(reply.feeling_why), notices: [...kept.values()], lessons, lesson: openLesson ? reply.lesson : finishedLesson && reply.lesson === "change" ? "change" : "none", forParent: clean(reply.for_parent, 800), couldNotTell: clean(reply.could_not_tell),
      earlier: (reply.earlier ?? []).flatMap(row => { const notice = before(row.id); return notice ? [{ noticeId: notice.noticeId, verdict: row.verdict, because: clean(row.because) }] : []; }) };
    if (!withLedgerChart(childId, "session-look", db => recordFact(db, "session_look.recorded", look, { occurred_at: to }))) throw new Error("chart_write_failed");
    console.log(` 🎮 [session-look] [recorded] ${who} feeling=${look.feeling} notices=${look.notices.length} earlier=${look.earlier.map(row => row.verdict).join(",") || "none"} lesson=${look.lesson} cost_usd=${costUsd ?? "unknown"} ms=${Date.now() - started}`);

    const file = input.fault ?? ((row: { what: string; quote: string; change: string; sure: string }) => { recordProductIssue({ childId, sessionId, activityId: "session_look", issueType: "bug_report", severity: "medium", childUtterance: row.quote || row.what, evidenceText: `${row.what} Wanted: ${row.change}`,
      confidence: row.sure === "sure" ? 0.9 : row.sure === "likely" ? 0.7 : 0.4, source: "observed_behavior", createdAt: to }, input.rootDir ? { rootDir: input.rootDir } : {}); });
    for (const row of look.notices) if (row.who === "app" && !known.some(old => old.noticeId === row.noticeId)) try { file(row); } catch (error) { console.error(` 🎮 [session-look] [fault] [not-filed] ${who} reason=${reasonOf(error)}`); }
    if (look.lesson === "change") for (const helper of helpers.values()) await helper.act(childId, { lesson: "change", lookedUntil: to, why: look.notices.filter(row => row.who === "teaching").map(row => `${row.what} Do differently: ${row.change}`).join(" ") || look.feelingWhy })
      .catch((error: unknown) => console.error(` 🎮 [session-look] [act] [failed] ${who} part=${helper.name} reason=${reasonOf(error)}`));
    return look;
  } catch (error) {
    console.error(` 🎮 [session-look] [failed] ${who} ms=${Date.now() - started} reason=${reasonOf(error)}`);
    withLedgerChart(childId, "session-look", db => recordFact(db, "session_look.failed", { sessionId, reason: clean(reasonOf(error)) || "unknown" }));
    return undefined;
  } finally {
    running.delete(sessionId);
    if (asked) for (const helper of helpers.values()) try { helper.looked?.(childId, now.toISOString()); } catch (error) { console.error(` 🎮 [session-look] [looked] [failed] ${who} part=${helper.name} reason=${reasonOf(error)}`); }
  }
}

/** Sessions where she worked and nobody looked, since the first look ever (the daily check's question). */
export function sessionsNotLooked(events: readonly ChartEvent[]): string[] {
  const looked = new Set(looksIn(events).map(({ look }) => look.sessionId)), first = events.find(event => event.type.startsWith("session_look."))?.occurred_at;
  if (!first) return [];
  return [...new Set(events.flatMap(event => event.type === "session_look.failed" || event.type === "session.ended" && Date.parse(event.occurred_at) >= Date.parse(first) && Number((event.payload.stops as { played?: number } | null)?.played) > 0 ? [String(event.payload.sessionId)] : []))].filter(id => !looked.has(id));
}

/** Counted by code for the owner, from a day on. A verdict is the observer's reading; only answers alone are hers. */
export function lookProgress(events: readonly ChartEvent[], since: string) {
  const mine = events.filter(event => familyDay(event.occurred_at) >= since), looks = looksIn(mine), missed = sessionsNotLooked(events).filter(id => mine.some(event => event.payload.sessionId === id));
  const verdicts = looks.flatMap(({ look }) => look.earlier.map(row => row.verdict)), lessons = new Map<string, boolean>();
  for (const { look } of looks) for (const row of look.lessons) lessons.set(row.id, row.finished || lessons.get(row.id) === true);
  return { sessions: looks.length + missed.length, looks: looks.length, frustrated: looks.filter(({ look }) => look.feeling === "frustrated").length, changes: new Set(looks.flatMap(({ look }) => look.notices.filter(row => row.who === "teaching" && row.change).map(row => `${row.noticeId}|${row.change}`))).size,
    helped: verdicts.filter(row => row === "helped").length, didNotHelp: verdicts.filter(row => row === "did_not_help").length, lessonsOpened: lessons.size, lessonsFinished: [...lessons.values()].filter(Boolean).length,
    answersAlone: looks.reduce((sum, { look }) => sum + look.alone, 0), rightAlone: looks.reduce((sum, { look }) => sum + look.aloneRight, 0), costUsd: Math.round(looks.reduce((sum, { look }) => sum + (look.costUsd ?? 0), 0) * 100) / 100,
    faults: [...new Set(looks.flatMap(({ look }) => look.notices.filter(row => row.who === "app").map(row => row.what)))] };
}
