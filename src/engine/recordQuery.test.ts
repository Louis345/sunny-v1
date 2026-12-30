import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordAssignment, recordFact, recordPresentation, recordResponse } from "../chart/spelling/record";
import { readPastWeeks } from "./pastWeeks";
import { answersByQuestion, queryRecordTool } from "./recordQuery";
import { spellingSuccessorToolkit, type SuccessorFacts } from "./spellingSuccessorTools";

// 2026-11-11 owner: "the planner can see everything with an SQL query". Her whole chart database, read only, one
// child's file, as it stood when the question was asked (a restart asks the same question and gets the same rows).
let rootDir: string;
const answer = (db: ReturnType<typeof openChart>, word: string, wrote: string) => {
  const shown = recordPresentation(db, { assignmentId: "wk1", sessionId: "s1", itemId: word, word, acceptedForms: [word], instrument: "discovery", role: "measure", protocolVersion: 1, shown: { lettersVisible: false, hint: false, companionHelp: false } });
  recordResponse(db, { assignmentId: "wk1", sessionId: "s1", itemId: word, attempt: 1, rawResponse: wrote, status: "answered", support: { audioReplays: 0, spellingShown: false, hint: false, companionHelp: false } }, { cites: [shown.event_id] });
};
beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "record-query-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "charts"));
  const db = openChart("lab-query");
  recordAssignment(db, { assignmentId: "wk1", words: ["carnivore", "pardon"], testDate: null, sourcePhotoHash: "a".repeat(64) });
  recordAssignment(db, { assignmentId: "wk2", words: ["tribe"], testDate: null, sourcePhotoHash: "b".repeat(64) });
  answer(db, "carnivore", "carnivor");
  db.close();
});
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(rootDir, { recursive: true, force: true }); });

const run = (asOf: number, sql: string) => queryRecordTool<object>("lab-query", asOf).run({}, { sql } as never);
const asOfNow = () => { const db = openChart("lab-query", { readonly: true }); const max = Math.max(...exportEvents(db).map(e => e.sequence)); db.close(); return max; };

it("answers a SELECT over her events with json_extract, as of the frozen point", () => {
  const asOf = asOfNow();
  const db = openChart("lab-query"); answer(db, "pardon", "pardon"); db.close();
  const result = run(asOf, "SELECT json_extract(payload,'$.rawResponse') AS wrote FROM events WHERE type='response.observed' ORDER BY sequence");
  expect(result).toMatchObject({ ok: true, result: { rows: [{ wrote: "carnivor" }], rowCount: 1, truncated: false } });
});

it("refuses anything that is not one read-only SELECT", () => {
  const asOf = asOfNow();
  for (const sql of ["DELETE FROM events", "SELECT 1; DROP TABLE events", "PRAGMA table_info(events)", "ATTACH DATABASE '/tmp/x.db' AS x", "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n) SELECT i FROM n", "CREATE TEMP VIEW v AS SELECT 1"]) {
    expect(run(asOf, sql), sql).toMatchObject({ ok: false });
  }
  const db = openChart("lab-query", { readonly: true });
  expect(exportEvents(db).length).toBeGreaterThan(0);
  db.close();
});

it("caps rows at 100 and says so", () => {
  const result = run(asOfNow(), "WITH a(x) AS (VALUES (1),(2),(3),(4),(5),(6),(7),(8),(9),(10)) SELECT a.x, b.x AS y, c.x AS z FROM a, a AS b, a AS c");
  expect(result).toMatchObject({ ok: true, result: { rowCount: 100, truncated: true } });
});

it("is offered beside read_past_weeks when her chart is there, frozen with the archive", () => {
  const archive = readPastWeeks("lab-query", { rootDir, excludeHomeworkIds: ["wk2"] });
  expect(archive.claims?.asOfSequence).toBe(asOfNow());
  const facts: SuccessorFacts = { builtIns: [], activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }], rerunnable: () => true, evaluationIds: [], allowedActions: ["generate_support"], idPrefix: "next",
    pastWeeks: { ...archive, weeks: [{ homeworkId: "wk1", title: "Words", domain: "spelling", started: "2026-11-02" } as never] } };
  expect(spellingSuccessorToolkit(facts).tools.map(tool => tool.name)).toContain("query_record");
});

// 2026-12-25 audit of real boards: 20 of 50 saved lookups came back empty and the rest had no word and no right or wrong
// on them, because the guide named fields an answer does not carry. A human asked for the audit; no log said "empty", and
// the lab only ever tested rawResponse. One readable table for every subject, from the same reading the look-back uses.
const DAY = (day: string) => `${day}T15:00:00.000Z`;
const saveCycle = (homeworkId: string, domain: string, rows: Array<[asked: string, wrote: string, correct: boolean, at: string, help?: string]>) => ({ schemaVersion: 2, childId: "lab-query", homeworkId, domain, createdAt: rows[0]![3], assignment: { title: homeworkId, targets: [] },
  nodes: [{ nodeId: "n", title: "Stop", evidenceContract: { itemContracts: Object.fromEntries(rows.map(([asked]) => [`${homeworkId}:${asked}`, { id: `${homeworkId}:${asked}`, prompt: asked }])) } }],
  observations: rows.map(([asked, wrote, correct, at, help = "unassisted"], i) => ({ observationId: `${homeworkId}-${i}`, sourceId: "activity:n", itemId: `${homeworkId}:${asked}`, childResponse: wrote, constructLinks: [], result: { correct }, assistance: { status: help, scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt: at, confounds: [] })) }) as never;
const CYCLES = [
  saveCycle("hw-old", "math", [["Round 47 to the nearest ten.", "50", true, DAY("2026-02-03")]]),
  saveCycle("hw-new", "math", [["Round 163 to the nearest ten.", "200", false, DAY("2026-10-20")], ["What is 3 x 4?", "12", true, DAY("2026-10-20"), "assisted"]]),
  saveCycle("hw-words", "spelling", [["cabin", "cadin", false, DAY("2026-10-21")]]),
];
const ask = (sql: string, cycles = CYCLES) => queryRecordTool<object>("lab-query", asOfNow(), { cycles: () => cycles, now: new Date(DAY("2026-10-22")) }).run({}, { sql } as never) as { ok: boolean; result: { rows: Record<string, unknown>[]; note?: string } };

it("answers: every answer in every subject, with the question, what she wrote, right or wrong, and help, however old", () => {
  const found = ask("SELECT day, subject, homework, asked, wrote, mark, help FROM answers ORDER BY at");
  expect(found.result.rows).toEqual([
    { day: "2026-02-03", subject: "math", homework: "hw-old", asked: "Round 47 to the nearest ten.", wrote: "50", mark: "right", help: "alone" },
    { day: "2026-10-20", subject: "math", homework: "hw-new", asked: "Round 163 to the nearest ten.", wrote: "200", mark: "wrong", help: "alone" },
    { day: "2026-10-20", subject: "math", homework: "hw-new", asked: "What is 3 x 4?", wrote: "12", mark: "right", help: "helped" },
    { day: "2026-10-21", subject: "spelling", homework: "hw-words", asked: "cabin", wrote: "cadin", mark: "wrong", help: "alone" },
  ]);
  expect(ask("SELECT substr(day,1,7) AS month, sum(mark='right') AS ok, count(*) AS n FROM answers WHERE asked LIKE 'Round%' GROUP BY 1").result.rows)
    .toEqual([{ month: "2026-02", ok: 1, n: 1 }, { month: "2026-10", ok: 0, n: 1 }]);
});

it("answers: her tutor door's practice is there too", () => {
  const db = openChart("lab-query");
  recordFact(db, "tutor.practice_answer", { correct: false, itemId: "s1:1", prompt: "Round 852 to the nearest hundred.", response: "800", reviewId: null, runId: "r1", setId: "s1", skill: "rounding", transfer: "near" }, { occurred_at: DAY("2026-10-21") });
  db.close();
  expect(ask("SELECT asked, wrote, mark, homework FROM answers WHERE asked LIKE '%852%'").result.rows).toEqual([{ asked: "Round 852 to the nearest hundred.", wrote: "800", mark: "wrong", homework: "tutor door" }]);
});

it("answers: words practised at the spelling door are spelling, not math", () => {
  const db = openChart("lab-query");
  recordFact(db, "tutor.practice_answer", { correct: false, itemId: "velvet", prompt: "velvet", response: "velvit", reviewId: null, runId: "spelling", setId: "spelling-words-1", skill: "spelling", transfer: null }, { occurred_at: DAY("2026-10-21") });
  db.close();
  expect(ask("SELECT subject, homework FROM answers WHERE asked='velvet'").result.rows).toEqual([{ subject: "spelling", homework: "tutor door" }]);
});

it("an empty or hollow result says so to the tutor and in the log, never silently", () => {
  const lines: string[] = [], spy = vi.spyOn(console, "log").mockImplementation(line => { lines.push(String(line)); });
  try {
    expect(ask("SELECT * FROM events WHERE json_extract(payload,'$.word')='nope'").result.note).toContain("answers");
    expect(ask("SELECT json_extract(payload,'$.word') AS w, json_extract(payload,'$.rawResponse') AS r FROM events WHERE type='response.observed'").result.note).toContain("w");
    expect(lines.filter(line => line.includes("[record-query] [empty]"))).toHaveLength(1);
    expect(lines.filter(line => line.includes("[record-query] [hollow]"))).toHaveLength(1);
  } finally { spy.mockRestore(); }
});

it("records how far back each lookup reached, so looking across months can be measured", () => {
  const lines: string[] = [], spy = vi.spyOn(console, "log").mockImplementation(line => { lines.push(String(line)); });
  try { ask("SELECT day, asked FROM answers ORDER BY at"); } finally { spy.mockRestore(); }
  expect(lines.find(line => line.includes("[record-query] [answered]"))).toContain("days_back=261");
});

it("cannot read the answers and lose the rest: unreadable homework leaves events working", () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const tool = queryRecordTool<object>("lab-query", asOfNow(), { cycles: () => { throw new Error("disk gone"); } });
  expect(tool.run({}, { sql: "SELECT count(*) AS n FROM events" } as never)).toMatchObject({ ok: true });
  expect(spy.mock.calls.flat().join(" ")).toContain("[record-query] [answers-unavailable]");
  spy.mockRestore();
});

it("the guide names only fields that exist", () => {
  const text = queryRecordTool<object>("lab-query", 1).description;
  expect(text).toContain("answers(");
  expect(text).not.toMatch(/Useful payload fields/);
});

it("a tutor with no lookup of its own gets the same answers, a line per question, oldest day first, and is told what was left out", () => {
  const rows = [["2026-02-03", "50", "right"], ["2026-10-20", "40", "wrong"]].map(([day, wrote, mark], i) => ({ id: `${i}`, at: DAY(day!), asked: "Round 47 to the nearest ten.", wrote: wrote!, mark: mark as "right", help: "alone" as const, subject: "math", homework: "hw" }));
  expect(answersByQuestion(rows, "math")).toEqual(['Round 47 to the nearest ten. | 2026-02-03 "50" right; 2026-10-20 "40" wrong']);
  expect(answersByQuestion(rows, "spelling")).toEqual([]);
  const many = Array.from({ length: 400 }, (_, i) => ({ ...rows[0]!, id: `m${i}`, asked: `Made-up question number ${i} about shells` }));
  const lines = answersByQuestion(many, "math", 5_000);
  expect(lines.join("\n").length).toBeLessThan(5_200);
  expect(lines.at(-1)).toMatch(/^\(\d+ more questions not shown/);
});
