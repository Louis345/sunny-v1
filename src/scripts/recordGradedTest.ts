/**
 * Records one graded paper in a child's chart (owner, 2026-12-02): the original is kept on Saori by its fingerprint
 * (never in the repo), then the document, the graded test, each teacher note and each AI reading of the paper are
 * written as rows that cite their source. Re-running the same file writes nothing new.
 *
 *   npx tsx src/scripts/recordGradedTest.ts --child=<id> --file=<transcription.json> --original=<paper.pdf>
 *   npx tsx src/scripts/recordGradedTest.ts --child=<id> --refile [--test=<testId> --homework=<homeworkId>] [--apply]
 *
 * The transcription is what a reader (today Claude, later a vision reader) wrote from the paper.
 */
import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openChart } from "../chart/db";
import { appendEvent } from "../chart/appendEvent";
import { exportEvents } from "../chart/exportEvents";
import { orderedFacts } from "../chart/spelling/projections";
import { factId } from "../chart/spelling/schemas";
import type { EventInput } from "../chart/eventTypes";
import { getLearningCycle } from "../engine/learningCycleRepository";
import { frozenSpellingWordMapping, recordConfirmedReturnedWork } from "../engine/longitudinalLearning";
import { conceptKey, paperConceptId, type PaperReadinessCall } from "../engine/readyOnPaper";

type Item = { n: string; teacherMark: string; skill?: string | null; prompt?: string | null; response?: string | null; help?: unknown[]; ownWork?: boolean;
  /** The Planner's concept for this item, and who confirmed the match (2026-12-09); both stay out of the chart row. */
  concept?: string | null; conceptConfirmedBy?: string | null };
export type Transcription = {
  document: { documentId: string; kind: string; subject: string | null; documentDate: string | null; author: string | null; pages: number };
  test: Record<string, unknown> & { testId: string; testDate: string; items: Item[]; score?: { points: number; max: number } | null;
    /** The homework weeks this paper grades, as the parent linked them; each week's cycle gets it as graded work. */
    homeworkIds?: string[] };
  notes?: Array<{ noteId: string; item: string | null; text: string; kind: string; skill: string | null }>;
  readings?: Array<{ item: string; readerMark: string; reason: string; modelId: string }>;
};
export type RecordGradedTestOptions = { chartDir?: string; archiveDir?: string; rootDir?: string; now?: Date };

export function recordGradedTest(input: { childId: string; transcription: Transcription; originalFile: string; fileName?: string }, opts: RecordGradedTestOptions = {}) {
  const { childId, transcription: t } = input;
  const bytes = fs.readFileSync(input.originalFile);
  const fileHash = crypto.createHash("sha256").update(bytes).digest("hex");
  const archiveDir = path.join(opts.archiveDir ?? path.join(os.homedir(), "SunnyData", "documents"), childId);
  fs.mkdirSync(archiveDir, { recursive: true, mode: 0o700 });
  const keptAt = path.join(archiveDir, `${fileHash}${path.extname(input.originalFile).toLowerCase()}`);
  if (!fs.existsSync(keptAt)) fs.copyFileSync(input.originalFile, keptAt, fs.constants.COPYFILE_EXCL);
  // The test happened on its date; noon New York stands for the school day.
  const occurred_at = `${t.test.testDate}T17:00:00.000Z`;
  const row = (type: EventInput["type"], actor: EventInput["actor"], payload: Record<string, unknown>, cites: string[]): EventInput =>
    ({ event_id: factId(type as never, payload), child_id: childId, type, occurred_at, actor, cites, payload });
  const db = openChart(childId, opts.chartDir ? { chartDir: opts.chartDir } : {});
  try {
    const document = appendEvent(db, row("document.ingested", "parent", { ...t.document, fileHash, fileName: input.fileName ?? path.basename(input.originalFile), keptAt }, []));
    const { homeworkIds: _links, ...chartTest } = t.test;
    const chartItems = t.test.items.map(({ concept: _concept, conceptConfirmedBy: _by, ...item }) => item);
    const test = appendEvent(db, row("graded_test.recorded", "parent", { ...chartTest, items: chartItems, documentId: t.document.documentId }, [document.event_id]));
    const notes = (t.notes ?? []).map(note => appendEvent(db, row("teacher.note", "parent",
      { noteId: note.noteId, documentId: t.document.documentId, testId: t.test.testId, item: note.item, text: note.text, kind: note.kind, skill: note.skill },
      [document.event_id, test.event_id])));
    const readings = (t.readings ?? []).map(reading => {
      const teacherMark = t.test.items.find(item => item.n === reading.item)?.teacherMark ?? "unmarked";
      return appendEvent(db, row("paper.read", "system", { testId: t.test.testId, item: reading.item, readerMark: reading.readerMark, teacherMark,
        disagrees: reading.readerMark !== teacherMark, reason: reading.reason, modelId: reading.modelId }, [test.event_id]));
    });
    const result = { keptAt, documentEventId: document.event_id, testEventId: test.event_id, noteEventIds: notes.map(n => n.event_id), readingEventIds: readings.map(r => r.event_id) };
    console.log(` 🎮 [graded-test] [recorded] child=${childId} test=${t.test.testId} subject=${String(t.test.subject)} items=${t.test.items.length} notes=${notes.length} readings=${readings.length} kept=${keptAt}`);
    for (const homeworkId of t.test.homeworkIds ?? []) fileIntoCycle(childId, homeworkId, t, fileHash, keptAt, opts);
    return result;
  } finally { db.sql.close(); }
}

/**
 * Owner 2026-12-09: the Planner's per-concept calls (ready_on_paper) are scored from the homework cycle, which this
 * recorder never wrote, so ~130 math calls went unscored. A linked paper is filed into each week's cycle as graded work.
 * An item carries its concept only when the Planner named that concept in this cycle, a person confirmed the match, and
 * she did it on her own; otherwise it is recorded without one and scores no call. Spelling weeks keep their own bond.
 * A week's cycle takes a paper once, so concepts are confirmed before the paper is filed; a re-run says it was skipped.
 */
function fileIntoCycle(childId: string, homeworkId: string, t: Transcription, fileHash: string, keptAt: string, opts: RecordGradedTestOptions, dryRun = false): string {
  const tag = `child=${childId} test=${t.test.testId} homework=${homeworkId}`;
  const cycle = getLearningCycle(childId, homeworkId, { rootDir: opts.rootDir });
  const skip = !cycle ? "cycle_missing" : frozenSpellingWordMapping(cycle) ? "spelling_uses_chart_bond"
    : cycle.evidenceSources.some(source => source.fileFingerprint === fileHash) ? "already_filed" : null;
  if (!cycle || skip) { console.warn(` 🎮 [graded-test] [cycle] [skipped] ${tag} reason=${skip}`); return skip!; }
  if (dryRun) { console.log(` 🎮 [graded-test] [cycle] [would-file] ${tag} items=${t.test.items.length} score=${t.test.score ? `${t.test.score.points}/${t.test.score.max}` : "none"}`); return "would_file"; }
  const named = new Set(cycle.decisionHistory.flatMap(row => (row as { readyOnPaper?: PaperReadinessCall[] }).readyOnPaper ?? []).map(call => conceptKey(call.concept)));
  const conceptOf = (item: Item) => item.concept?.trim() && item.conceptConfirmedBy?.trim() && item.ownWork === true && !item.help?.length && named.has(conceptKey(item.concept)) ? item.concept.trim() : null;
  const items = t.test.items.map(item => {
    const concept = conceptOf(item);
    return { itemId: `${t.test.testId}:${item.n}`, prompt: item.prompt?.trim() || `${t.test.testId} #${item.n}`,
      ...(item.response ? { childResponse: item.response } : {}), ...(item.teacherMark === "unmarked" ? {} : { correct: item.teacherMark === "right" }),
      extractionConfidence: 1,
      constructLinks: [{ constructId: item.skill?.trim() ? `skill:${conceptKey(item.skill)}` : `${t.test.testId}:${item.n}`, role: "primary" as const, confidence: 1 },
        ...(concept ? [{ constructId: paperConceptId(concept), role: "secondary" as const, confidence: 1 }] : [])] };
  });
  // Only the teacher's printed score judges the whole-test forecasts; without one there is no score (review 2026-12-09).
  recordConfirmedReturnedWork({ childId, homeworkId,
    source: { sourceId: `graded-test:${fileHash.slice(0, 20)}:${homeworkId}`, type: "graded_work", fileFingerprint: fileHash, sourceFile: keptAt, provenance: "caregiver",
      capturedAt: (opts.now ?? new Date()).toISOString(), testDate: t.test.testDate,
      assignmentLink: { homeworkId, method: "explicit_selection", confidence: 1, confirmedBy: "caregiver" }, status: "confirmed" },
    ...(t.test.score ? { score: { earned: t.test.score.points, possible: t.test.score.max } } : {}),
    items }, { rootDir: opts.rootDir, now: opts.now });
  const linked = items.filter(item => item.constructLinks.length > 1).length;
  console.log(` 🎮 [graded-test] [cycle] [filed] ${tag} items=${items.length} concepts_linked=${linked} concepts_pending=${items.length - linked}`);
  return "filed";
}

/**
 * TRACK-02: a paper recorded before linked filing is in her chart but not in its week's cycle, so its forecasts were
 * never scored. This refiles it from the chart rows through the same fileIntoCycle: every graded paper whose row names
 * its homework (or one named with test + homework). Dry run unless opts.apply; a filed paper is skipped, never counted twice.
 */
export function refileGradedTests(childId: string, opts: RecordGradedTestOptions & { apply?: boolean; testId?: string; homeworkId?: string } = {}) {
  const db = openChart(childId, { readonly: true, ...(opts.chartDir ? { chartDir: opts.chartDir } : {}) });
  let facts: ReturnType<typeof orderedFacts>;
  try { facts = orderedFacts(exportEvents(db)); } finally { db.sql.close(); }
  const docs = new Map(facts.filter(e => e.type === "document.ingested").map(e => [String(e.payload.documentId), e.payload as Record<string, unknown>]));
  return facts.filter(e => e.type === "graded_test.recorded" && (!opts.testId || e.payload.testId === opts.testId)).flatMap(e => {
    const test = e.payload as Transcription["test"] & { documentId: string; assignmentId: string | null };
    const homeworkId = (opts.testId && opts.homeworkId) || test.assignmentId, doc = docs.get(test.documentId);
    if (!homeworkId || !doc) { console.warn(` 🎮 [graded-test] [refile] [skipped] child=${childId} test=${test.testId} reason=${homeworkId ? "document_missing" : "no_homework"}`); return []; }
    const status = fileIntoCycle(childId, homeworkId, { document: doc as Transcription["document"], test }, String(doc.fileHash), String(doc.keptAt), opts, !opts.apply);
    return [{ testId: test.testId, homeworkId, status }];
  });
}

if (process.argv[1]?.endsWith("recordGradedTest.ts")) {
  const arg = (name: string) => process.argv.slice(2).find(part => part.startsWith(`--${name}=`))?.slice(name.length + 3);
  const childId = arg("child"), file = arg("file"), original = arg("original");
  const refile = process.argv.includes("--refile");
  if (!childId || (!refile && (!file || !original))) { console.error("usage: --child=<id> --file=<transcription.json> --original=<paper file> | --child=<id> --refile [--test=<id> --homework=<id>] [--apply]"); process.exit(2); }
  try {
    if (refile) console.log(JSON.stringify(refileGradedTests(childId, { apply: process.argv.includes("--apply"), testId: arg("test"), homeworkId: arg("homework") })));
    else recordGradedTest({ childId, transcription: JSON.parse(fs.readFileSync(file!, "utf8")), originalFile: original! });
  } catch (error) { console.error(` 🎮 [graded-test] [failed] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`); process.exit(1); }
}
