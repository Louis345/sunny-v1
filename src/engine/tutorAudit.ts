import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import { recordFact } from "../chart/spelling/record";
import type { Payloads } from "../chart/spelling/schemas";
import { familyDay } from "../utils/familyCalendar";
import { treatments } from "./fixItRecord";
import type { GameVerdict } from "./gameTrackRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { observationNode } from "./observationNode";
import { toolFor, type PlannerTool, type ToolOutcome } from "./plannerToolLoop";
import type { RecordAnswer } from "./recordQuery";

/**
 * Contract 89 (owner, 2026-12-27): a tutor audits the teaching, the way a family takes a child to an outside tutor to ask
 * whether school is working. Code lists what school and Sunny taught and what the spacing calendar says is due; she decides
 * what to look at, and marks what stuck. A mark must point at answers the child gave alone, on a later day. No subject is named here.
 */
export type CalendarRow = { id: string; what: string; dueOn: string };
type Taught = { id: string; kind: "school" | "game" | "lesson" | "tutor's door"; title: string; /** The homework it was on. */ from?: string; lastOn: string; alone: { right: number; total: number }; asked: Set<string> };
type Audited = Payloads["tutor.audited"]["rows"][number];
export type AuditMark = { mark: GameVerdict; why: string; change: string; on: string; right: number; total: number };
const MARKS = ["reuse", "repair", "enhance", "retire", "watch"] as const, CHOICES = ["now", "later", "not needed"] as const;
/** Shown on her list at most, the newest; every one can still be marked. A starting choice. */
const SHOWN = 40, DUE_SHOWN = 12, ASKED_SHOWN = 3;

const clean = (value: unknown, most: number) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, most).trim();
const daysSince = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Everything taught in one subject, the newest first: each homework, each stop she finished on it, each lesson. */
function taughtTo(cycles: readonly LearningCycleRecordV2[], events: readonly ChartEvent[], answers: readonly RecordAnswer[], subject: string): Taught[] {
  const byId = new Map(answers.filter(row => row.subject === subject).map(row => [row.id, row])), found: Taught[] = [];
  const add = (piece: Pick<Taught, "id" | "kind" | "title" | "from">, rows: readonly RecordAnswer[]) => {
    const alone = rows.filter(row => row.help === "alone" && row.mark !== "not graded");
    if (rows.length) found.push({ ...piece, lastOn: rows.map(row => familyDay(row.at)).sort().at(-1)!, alone: { right: alone.filter(row => row.mark === "right").length, total: alone.length }, asked: new Set(rows.map(row => row.asked)) });
  };
  for (const cycle of cycles.filter(row => row.domain === subject)) {
    const title = clean(cycle.assignment?.title, 120) || cycle.homeworkId, rows = (cycle.observations ?? []).flatMap(row => { const answer = byId.get(row.observationId); return answer ? [{ answer, nodeId: observationNode(cycle, row)?.nodeId }] : []; });
    add({ id: cycle.homeworkId, kind: "school", title }, rows.map(row => row.answer));
    for (const node of cycle.nodes.filter(row => row.role !== "evaluation")) add({ id: `${cycle.homeworkId}/${node.nodeId}`, kind: "game", title: clean(node.title, 120), from: cycle.homeworkId }, rows.filter(row => row.nodeId === node.nodeId).map(row => row.answer));
  }
  const lessonOf = new Map(events.filter(event => event.type === "fix_it.answered").map(event => [event.event_id, String(event.payload.lessonId)]));
  for (const lesson of treatments(events, subject)) add({ id: lesson.lessonId, kind: "lesson", title: clean(lesson.title, 120) }, answers.filter(row => lessonOf.get(row.id) === lesson.lessonId));
  // A skill taught behind a tutor's own door counts as taught on the day it was picked (before picks were saved: the day she first practiced it).
  const picked = new Map(events.filter(event => event.type === "tutor.skills_picked").map(event => [String(event.payload.taught), familyDay(event.occurred_at)]));
  const skillOf = new Map(events.filter(event => event.type === "tutor.practice_answer").map(event => [event.event_id, String(event.payload.skill)]));
  for (const skill of new Set(skillOf.values())) { const rows = answers.filter(row => row.subject === subject && skillOf.get(row.id) === skill), day = picked.get(skill) ?? (rows[0] && familyDay(rows[0].at));
    if (day && skill !== subject) found.push({ id: `door:${skill}`, kind: "tutor's door", title: skill.replace(/-/g, " "), lastOn: day, alone: { right: 0, total: 0 }, asked: new Set(rows.map(row => row.asked)) }); }
  return found.sort((a, b) => b.lastOn.localeCompare(a.lastOn) || Number(Boolean(a.from)) - Number(Boolean(b.from)));
}

const audits = (events: readonly ChartEvent[]) => events.filter(event => event.type === "tutor.audited").flatMap(event => (event.payload as Payloads["tutor.audited"]).rows.map(row => ({ on: familyDay(event.occurred_at), row })));
/** Her newest mark on each thing taught. */
export function auditMarks(events: readonly ChartEvent[]): Map<string, AuditMark> {
  return new Map(audits(events).flatMap(({ on, row }) => row.mark ? [[row.id, { mark: row.mark, why: row.why, change: row.change, on, right: row.answers.filter(answer => answer.right).length, total: row.answers.length }] as const] : []));
}
export const markLine = (row: AuditMark) => `${row.mark}: ${row.why}${row.change ? ` Change: ${row.change}` : ""} (${row.total ? `later, alone: ${row.right} of ${row.total} right` : "no later answers yet"}; ${row.on})`;
/** The outside tutor's marks for whoever builds her next game. Empty when her chart cannot be read. */
export const auditMarksOf = (childId: string): Map<string, AuditMark> => auditMarks(withLedgerChart(childId, "tutor-audit-read", exportEvents) ?? []);

const AUDIT = z.object({ rows: z.array(z.object({
  id: z.string().describe("Its id on the list."),
  mark: z.enum(["", ...MARKS]).describe("Did it stick and carry over? reuse: it worked; repair: one thing to fix; enhance: one thing to add; retire: it does not teach her; watch: cannot tell yet. Empty: no mark."),
  change: z.string().describe("For repair or enhance: the one thing to change. Else empty."),
  answers: z.array(z.object({ day: z.string().describe("YYYY-MM-DD"), asked: z.string(), wrote: z.string() }).strict()).describe("What the mark rests on: her answers on a later day, alone, right and wrong, copied exactly from her record. They may be to other questions on the same idea."),
  choice: z.enum(["", ...CHOICES]).describe("Whether you look at it now, later, or see no need. Empty: not decided."),
  why: z.string().describe("One sentence for the mark or the choice."),
}).strict()) }).strict();

const WHO = "You are also her outside tutor, the one a family goes to and asks: is the teaching working? School moves on whether she has it or not, and so can Sunny. You look at what was taught, find out whether it stuck and whether she can use it on something new, and say plainly what went well, what went wrong and what would make it better.";
const HOW = "audit_teaching saves your marks and choices; send only the rows you have something to say about. Whoever builds her next game reads the marks. The calendar only says when remembering is due for a check; you decide what matters most for her now, and that may be something on no list. What you put off stays here with your reason. Checks that code gives on set days go on by themselves.";

export function auditDesk(input: { childId: string; subject: string; model: string; now: Date; cycles: readonly LearningCycleRecordV2[]; events: readonly ChartEvent[]; answers: readonly RecordAnswer[]; calendar?: readonly CalendarRow[] }): { text: (events: readonly ChartEvent[]) => string; tool: PlannerTool<null> } {
  const { childId, subject, answers } = input, today = familyDay(input.now), who = `child=${childId} subject=${subject}`;
  const taught = taughtTo(input.cycles, input.events, answers, subject), due = (input.calendar ?? []).filter(row => row.dueOn <= today), refs = new Map(taught.map((row, i) => [row.id, `T${i + 1}`])), known = new Map(taught.flatMap(row => [[row.id, row], [refs.get(row.id)!, row]] as const));
  const mine = answers.filter(row => row.subject === subject && row.help === "alone" && row.mark !== "not graded");
  const run = (rows: z.infer<typeof AUDIT>["rows"]): ToolOutcome => {
    const kept: Audited[] = [], refused: { id: string; why: string }[] = [];
    for (const row of rows) {
      const piece = known.get(row.id.trim()), id = piece?.id ?? row.id.trim(), why = clean(row.why, 400);
      const later = piece ? mine.filter(answer => familyDay(answer.at) > piece.lastOn && row.answers.some(said => said.day.trim() === familyDay(answer.at) && clean(said.asked, 200) === clean(answer.asked, 200) && clean(said.wrote, 200) === clean(answer.wrote, 200))) : [];
      const wrong = !piece && !due.some(item => item.id === id) ? "nothing on the list has that id" : !row.mark && !row.choice ? "no mark and no choice" : !why ? "it has no reason"
        : row.mark && !piece ? "only something taught can be marked" : row.mark && row.mark !== "watch" && !later.length ? "no answer she gave alone on a later day matches what it points at; until there is one, only watch can be said" : undefined;
      if (wrong) { refused.push({ id, why: wrong }); console.warn(` 🎮 [tutor-audit] [row] [refused] ${who} id=${id.slice(0, 80)} reason="${wrong}"`); continue; }
      kept.push({ id, mark: row.mark || null, choice: row.choice || null, why, change: clean(row.change, 400), answers: later.map(answer => ({ id: answer.id, on: familyDay(answer.at), asked: clean(answer.asked, 200), wrote: clean(answer.wrote, 200) || "(left blank)", right: answer.mark === "right" })) });
    }
    if (kept.length && !withLedgerChart(childId, "tutor-audit", db => recordFact(db, "tutor.audited", { auditId: randomUUID(), subject, model: input.model, rows: kept }, { occurred_at: input.now.toISOString() }))) {
      console.error(` 🎮 [tutor-audit] [failed] ${who} rows=${kept.length} reason=chart_write_failed`); return { ok: false, error: "the marks could not be saved now; go on without them" }; }
    console.log(` 🎮 [tutor-audit] [saved] ${who} marks=${kept.filter(row => row.mark).length} choices=${kept.filter(row => row.choice).length} refused=${refused.length}`);
    return { ok: true, result: { kept: kept.map(row => row.id), refused } };
  };
  const text = (events: readonly ChartEvent[]) => {
    const marks = auditMarks(events), choices = new Map(audits(events).flatMap(({ on, row }) => row.choice ? [[row.id, { on, choice: row.choice, why: row.why }] as const] : []));
    const said = (id: string) => { const row = choices.get(id); return !row ? "" : row.choice === "later" ? ` You put it off ${daysSince(row.on, today)} days ago: ${row.why}` : ` On ${row.on} you said ${row.choice}: ${row.why}`; };
    const line = (row: Taught) => { const again = mine.filter(answer => row.asked.has(answer.asked) && familyDay(answer.at) > row.lastOn), mark = marks.get(row.id);
      return `- ${refs.get(row.id)} (${row.kind}${row.from ? `, from ${refs.get(row.from)}` : ""}) "${row.title}", last ${row.lastOn}, ${row.alone.total ? `alone ${row.alone.right} of ${row.alone.total} right` : "nothing done alone"}${row.kind === "game" ? `; it asked: ${[...row.asked].slice(0, ASKED_SHOWN).map(asked => `"${clean(asked, 45)}"`).join(", ")}${row.asked.size > ASKED_SHOWN ? ` and ${row.asked.size - ASKED_SHOWN} more` : ""}` : ""}; the same questions alone since: ${again.length ? `${again.filter(answer => answer.mark === "right").length} of ${again.length} right` : "none"}; ${mark ? `your mark: ${markLine(mark)}` : "not marked yet"}.${said(row.id)}`; };
    console.log(` 🎮 [tutor-audit] [list] [read] ${who} taught=${taught.length} marked=${taught.filter(row => marks.has(row.id)).length} due=${due.length}`);
    return [WHO, HOW, "", taught.length ? "What was taught, the newest first (the counts are code's):" : "Nothing taught is on her record yet.", ...taught.slice(0, SHOWN).map(line), ...(taught.length > SHOWN ? [`${taught.length - SHOWN} older ones are not shown.`] : []),
      ...(due.length ? ["", "On the calendar:", ...due.slice(0, DUE_SHOWN).map(row => `- ${row.id} ${row.what}, due ${row.dueOn}.${said(row.id)}`), ...(due.length > DUE_SHOWN ? [`${due.length - DUE_SHOWN} more are due.`] : [])] : [])].join("\n");
  };
  return { text, tool: toolFor<null>()({ name: "audit_teaching", description: "Your marks on what school and Sunny taught her, and your choices about the list. It answers which rows were kept, and why the others were not.", schema: AUDIT, run: (_state, said) => run(said.rows) }) };
}
