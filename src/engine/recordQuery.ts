import Database from "better-sqlite3";
import { z } from "zod";
import { openChart } from "../chart/db";
import { EVENT_TYPES } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { familyDay } from "../utils/familyCalendar";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { readCanonicalCycles } from "./longitudinalLearning";
import { answersBetween, type LookAnswer } from "./lookBack";
import type { ChartEvent } from "../chart/eventTypes";
import { toolFor, type PlannerTool } from "./plannerToolLoop";

/** Rows returned at most per query, and characters of JSON at most, so one query can't flood the question. */
export const QUERY_ROW_LIMIT = 100;
const QUERY_CHAR_LIMIT = 30_000;

/** Longer than any childhood. */
const ALL_DAYS = 36_500;
export type RecordAnswer = LookAnswer & { subject: string; homework: string };
/** Every answer on her record, every subject, however old: her homework, her papers, her tutor door and her lessons. The
 * one list behind the `answers` table and the tutor's record, read the same way the look-back reads it. */
export function everyAnswer(cycles: readonly LearningCycleRecordV2[], events: readonly ChartEvent[], now: Date): RecordAnswer[] {
  const text = (value: unknown) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const lesson = (id: unknown) => String(id ?? "").split(":")[0] ?? "";
  const other = events.flatMap((event): RecordAnswer[] => {
    const row = event.payload as Record<string, unknown>, base = { id: event.event_id, at: event.occurred_at, mark: row.correct === true ? "right" as const : "wrong" as const, help: "alone" as const };
    if (Date.parse(event.occurred_at) > now.getTime()) return [];
    if (event.type === "tutor.practice_answer") return [{ ...base, asked: text(row.prompt), wrote: text(row.response), subject: row.skill === "spelling" || row.skill === "reading" || row.skill === "japanese" ? row.skill : "math", homework: String(row.setId).endsWith("-opening-check") ? "opening check" : "tutor door" }];
    if (event.type === "fix_it.answered") return [{ ...base, asked: text(row.asked), wrote: text(row.wrote), subject: lesson(row.lessonId), homework: "lesson" }];
    return [];
  });
  return [...cycles.flatMap(cycle => answersBetween([cycle], { subject: cycle.domain ?? "", now, events, days: ALL_DAYS }).map(row => ({ ...row, subject: cycle.domain ?? "", homework: cycle.homeworkId }))), ...other]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** The same answers for the file the door's tutor starts with: a line per question, newest questions
 * kept when they do not all fit, and what was left out is said. */
export function answersByQuestion(rows: readonly RecordAnswer[], subject: string, budget = 32_000): string[] {
  const byQuestion = new Map<string, RecordAnswer[]>();
  for (const row of rows) if (row.subject === subject) byQuestion.set(row.asked, [...(byQuestion.get(row.asked) ?? []), row]);
  const lines = [...byQuestion].sort((a, b) => Date.parse(b[1].at(-1)!.at) - Date.parse(a[1].at(-1)!.at))
    .map(([asked, all]) => `${asked} | ${all.map(row => `${familyDay(row.at)} "${row.wrote}" ${row.mark}${row.help === "alone" ? "" : ` (${row.help})`}`).join("; ")}`);
  let used = 0, shown = 0;
  while (shown < lines.length && (used += lines[shown]!.length + 1) <= budget) shown += 1;
  const left = lines.length - shown;
  return [...lines.slice(0, shown), ...(left ? [`(${left} more questions not shown, all last answered before these)`] : [])];
}

/**
 * query_record (owner, 2026-11-11: "the planner can see everything with an SQL query"). One read-only SELECT over her
 * own chart database file, as it stood when the question was asked: temp views over `sequence <= asOf` shadow the
 * tables, so a restart gets the same rows. One child's file only; it can never see her sister or write anything.
 *
 * 2026-12-25: `answers` is every answer in every subject beside its question and whether it was right, because an answer
 * event carries neither. An empty or hollow result says so, to the Planner and in the log. */
export function queryRecordTool<S>(childId: string, asOfSequence: number, opts: { cycles?: () => readonly LearningCycleRecordV2[]; rootDir?: string; now?: Date } = {}): PlannerTool<S> {
  const now = opts.now ?? new Date();
  let saved: RecordAnswer[] | undefined;
  return toolFor<S>()({ name: "query_record",
    description: `Ask her whole record anything with one read-only SQLite SELECT (at most ${QUERY_ROW_LIMIT} rows back). Start with answers(day TEXT, at TEXT, subject, homework, asked, wrote, mark 'right'|'wrong'|'not graded', help 'alone'|'helped'|'help unknown'): every answer she has given, in every subject, since her record began, each beside its question. It is the table for seeing a pattern: group it by month, by kind of question, by what she wrote. Everything else is in events(sequence INTEGER, event_id TEXT, type TEXT, occurred_at TEXT UTC ISO, recorded_at TEXT, actor TEXT, cites TEXT JSON array of event_ids, payload TEXT JSON) and event_citations(source_id, target_id); read a payload with json_extract(payload,'$.field'), and select one whole payload first to see its fields. Types: ${EVENT_TYPES.join(", ")}. Your decisions and boards are in read_past_weeks, not here.`,
    schema: z.object({ sql: z.string().min(1).max(4000).describe("One SELECT (or WITH … SELECT) statement.") }).strict(),
    run: (_state, input) => {
      const sql = input.sql.trim().replace(/;\s*$/, "");
      const words = sql.replace(/'(?:[^']|'')*'/g, "''").toUpperCase();
      // REL-01: her record is read-only to the Planner; a statement that would change it is not permitted.
      if (/\b(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|ATTACH|DETACH|VACUUM|REINDEX|LOAD_EXTENSION)\b/.test(words)) return { ok: false, code: "not_permitted", error: "her record is read-only: only one SELECT (or WITH … SELECT) statement" };
      if (!/^(SELECT|WITH)\b/.test(words)) return { ok: false, error: "only one SELECT (or WITH … SELECT) statement" };
      if (/\b(RECURSIVE|PRAGMA)\b/.test(words)) return { ok: false, error: "read-only SELECT only; recursive queries and pragmas are not allowed" };
      let db: Database.Database | undefined;
      try {
        // openChart checks the child's own file (guard, schema, child id); the query runs in a scratch database that
        // attaches that file read only and shows it through views frozen at asOf.
        const chart = openChart(childId, { readonly: true });
        const file = chart.path;
        try { saved ??= everyAnswer(opts.cycles?.() ?? readCanonicalCycles(childId, opts.rootDir), exportEvents(chart).filter(event => event.sequence <= asOfSequence), now); }
        catch (error) { console.error(` 🎮 [record-query] [answers-unavailable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`); }
        finally { chart.close(); }
        db = new Database(":memory:");
        db.prepare("ATTACH DATABASE ? AS chart").run(file);
        db.exec(`CREATE TEMP VIEW events AS SELECT sequence, event_id, child_id, type, occurred_at, recorded_at, actor, cites, payload FROM chart.events WHERE sequence <= ${Math.trunc(asOfSequence)};
          CREATE TEMP VIEW event_citations AS SELECT c.source_id, c.target_id FROM chart.event_citations c JOIN chart.events e ON e.event_id = c.source_id WHERE e.sequence <= ${Math.trunc(asOfSequence)};`);
        db.exec("CREATE TEMP TABLE answers (day TEXT, at TEXT, subject TEXT, homework TEXT, asked TEXT, wrote TEXT, mark TEXT, help TEXT)");
        const add = db.prepare("INSERT INTO answers VALUES (?,?,?,?,?,?,?,?)");
        db.transaction((rows: readonly RecordAnswer[]) => { for (const row of rows) add.run(familyDay(row.at), row.at, row.subject, row.homework, row.asked, row.wrote, row.mark, row.help); })(saved ?? []);
        // From here on this connection cannot write anything, the attached chart included.
        db.pragma("query_only = ON");
        const statement = db.prepare(sql);
        if (!statement.reader || !statement.readonly) return { ok: false, code: "not_permitted", error: "read-only SELECT only" };
        const rows: unknown[] = [];
        let truncated = false;
        for (const row of statement.iterate()) {
          if (rows.length === QUERY_ROW_LIMIT) { truncated = true; break; }
          rows.push(row);
        }
        let json = JSON.stringify(rows);
        while (json.length > QUERY_CHAR_LIMIT && rows.length > 1) { rows.splice(Math.floor(rows.length / 2)); truncated = true; json = JSON.stringify(rows); }
        // How far back it looked is what shows whether the tutor looks for patterns or only at yesterday.
        const oldest = json.match(/"(?:20\d\d-\d\d-\d\d)/g)?.sort()[0]?.slice(1);
        const daysBack = oldest ? Math.max(0, Math.round((Date.parse(familyDay(now)) - Date.parse(oldest)) / 86_400_000)) : "none";
        console.log(` 🎮 [record-query] [answered] child=${childId} rows=${rows.length} truncated=${truncated} answers=${/\bANSWERS\b/.test(words)} days_back=${daysBack} asOf=${asOfSequence}`);
        const hollow = rows.length ? Object.keys(rows[0] as object).filter(key => rows.every(row => (row as Record<string, unknown>)[key] === null)) : [];
        const note = !rows.length ? "Nothing matched. This says nothing about her: the filter may name a field these rows do not have. Every answer, with its question and mark, is in answers."
          : hollow.length ? `${hollow.join(", ")} came back empty on every row: these rows do not carry it. Every answer, with its question and mark, is in answers.` : undefined;
        if (note) console.log(` 🎮 [record-query] [${rows.length ? "hollow" : "empty"}] child=${childId} fields=${hollow.join(",") || "none"}`);
        return { ok: true, result: { rowCount: rows.length, truncated, rows, ...(note ? { note } : {}) } };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.warn(` 🎮 [record-query] [refused] child=${childId} reason=${reason}`);
        return { ok: false, error: reason };
      } finally {
        db?.close();
      }
    } });
}
