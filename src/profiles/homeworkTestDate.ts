import fs from "node:fs";
import path from "node:path";
import { resolveChildContextDir } from "../utils/contextRoot";
import { openChart, type ChartDatabase } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { factId } from "../chart/spelling/schemas";
import { recordFact } from "../chart/spelling/record";
import { projectTestSchedule } from "../chart/spelling/schedule";
import { shouldPersistSessionData } from "../utils/runtimeMode";

export type TestDateRow = { homeworkId?: string | null; testDate?: string | null; testDateSource?: string | null; testDateConfirmed?: boolean | null };
type Row = TestDateRow | null | undefined;

/**
 * A test date is assumed when the intake inferred it and nobody has confirmed it: not given by a parent, not read from
 * the sheet, not corrected by the child. Any subject's intake marks its guess the same way (an `inferred...` source,
 * unconfirmed).
 */
/** The date Sunny assumed for this homework, if the one on it is still only a guess; null when a date was given or there is none. */
export function assumedTestDateOf(homework: { waterfall?: { current?: Row } | null; activeByDomain?: Partial<Record<string, Row>> | null; pending?: Row } | null | undefined, homeworkId: string): string | null {
  const rows = [homework?.waterfall?.current, ...Object.values(homework?.activeByDomain ?? {}), homework?.pending];
  return rows.find(row => row?.homeworkId === homeworkId && isAssumedTestDate(row))?.testDate ?? null;
}

export function isAssumedTestDate(row: Row): boolean {
  return Boolean(row?.testDate) && row?.testDateConfirmed !== true && typeof row?.testDateSource === "string" && row.testDateSource.startsWith("inferred");
}
type HomeworkFile = { current?: Row; pending?: Row; activeByDomain?: Record<string, Row> };

/**
 * A parent's school test date for a homework week that already exists (owner, 2026-11-12: Reina's Monday math test
 * was unknown to the Planner). Written to every row of homework/current.json that names that homework, which is where
 * the Planner reads it (schoolTestFacts), and logged with the before and after. Only what the parent gave.
 * `by: "child"` is the child's own correction of an assumed date, told to her companion: marked as hers on the row
 * and in the chart; a parent's later call replaces it like any other date.
 * `by: "paper"` was read from a school paper a parent sent in: the row says "extracted", never that a parent confirmed it.
 */
export type ChartTestDateResult = { chart: "recorded" | "already" | "skipped" | "refused" };
export function setHomeworkTestDate(childId: string, homeworkId: string, testDate: string, source: string, opts: { rootDir?: string; chart?: ChartDatabase; by?: "parent" | "child" | "paper" } = {}): ChartTestDateResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(testDate) || Number.isNaN(Date.parse(`${testDate}T00:00:00Z`))) throw new Error("test_date_must_be_yyyy_mm_dd");
  if (!source.trim()) throw new Error("source_required");
  const dir = resolveChildContextDir(childId, { rootDir: opts.rootDir });
  const file = path.join(dir, "homework", "current.json");
  const json = (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {}) as HomeworkFile;
  const rows = [json.current, json.pending, ...Object.values(json.activeByDomain ?? {})].filter((row): row is NonNullable<Row> => row?.homeworkId === homeworkId);
  if (!rows.length) throw new Error(`homework_not_found:${homeworkId}`);
  const from = rows[0].testDate ?? null, by = opts.by ?? "parent";
  for (const row of rows) Object.assign(row, { testDate, testDateSource: by === "child" ? "child_corrected" : by === "paper" ? "extracted" : "human_confirmed", testDateConfirmed: by !== "paper" });
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(json, null, 2)}\n`); fs.renameSync(`${file}.tmp`, file);
  const log = path.join(dir, "sunny_health", "profile-changes.ndjson");
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), source: source.trim(), homeworkId, changes: { testDate: { from, to: testDate } } })}\n`);
  console.log(` 🎮 [homework-test-date] [set] child=${childId} homework=${homeworkId} testDate=${testDate} from=${from ?? "none"} rows=${rows.length} by=${by}`);
  return { chart: recordTestDateInChart(childId, homeworkId, testDate, by, opts.chart) };
}

/**
 * The same date as a parent fact in her chart (2026-12-02 chart clock): the chart dates every lock against it and refuses
 * one made on or after the test day. Weeks not in the chart (math) are skipped and said so; a refusal is logged, never
 * thrown, because the date the Planner reads is already saved. Re-running with the same date adds nothing, so this is
 * also the backfill for a date that is in homework/current.json but not yet in the chart.
 */
function recordTestDateInChart(childId: string, homeworkId: string, testDate: string, by: "parent" | "child" | "paper", given?: ChartDatabase): ChartTestDateResult["chart"] {
  const tag = `child=${childId} homework=${homeworkId} testDate=${testDate}`;
  if (!given && !(process.env.SUNNY_CHART_DIR?.trim() && shouldPersistSessionData() && !process.env.SUNNY_CERTIFICATION_RUN_ID)) {
    console.log(` 🎮 [homework-test-date] [chart] [skipped] ${tag} reason=chart_writes_disabled`);
    return "skipped";
  }
  let db: ChartDatabase | undefined;
  try {
    db = given ?? openChart(childId);
    if (!db.sql.prepare("SELECT 1 FROM events WHERE event_id=?").get(factId("assignment.ingested", { assignmentId: homeworkId }))) {
      console.log(` 🎮 [homework-test-date] [chart] [skipped] ${tag} reason=assignment_not_in_chart`);
      return "skipped";
    }
    const schedule = projectTestSchedule(exportEvents(db), homeworkId);
    if (schedule.scheduleFactId !== null && schedule.testDate === testDate) {
      console.log(` 🎮 [homework-test-date] [chart] [already] ${tag} fact=${schedule.scheduleFactId}`);
      return "already";
    }
    const at = new Date().toISOString();
    const fact = recordFact(db, "test_schedule.set", { changeId: `homework-test-date:${by === "paper" ? "school-paper:" : ""}${homeworkId}:${testDate}:${at}`, kind: "assignment", assignmentId: homeworkId, testDate }, { actor: by === "paper" ? "parent" : by, occurred_at: at });
    console.log(` 🎮 [homework-test-date] [chart] [recorded] ${tag} from=${schedule.testDate ?? "none"} by=${by} fact=${fact.event_id}`);
    return "recorded";
  } catch (error) {
    console.error(` 🎮 [homework-test-date] [chart] [refused] ${tag} reason=${error instanceof Error ? error.message : String(error)}`);
    return "refused";
  } finally {
    if (!given) db?.close();
  }
}
