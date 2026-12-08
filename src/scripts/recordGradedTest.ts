/**
 * Records one graded paper in a child's chart (owner, 2026-12-02): the original is kept on Saori by its fingerprint
 * (never in the repo), then the document, the graded test, each teacher note and each AI reading of the paper are
 * written as rows that cite their source. Re-running the same file writes nothing new.
 *
 *   npx tsx src/scripts/recordGradedTest.ts --child=ila --file=<transcription.json> --original=<paper.pdf>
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
import { factId } from "../chart/spelling/schemas";
import type { EventInput } from "../chart/eventTypes";

export type Transcription = {
  document: { documentId: string; kind: string; subject: string | null; documentDate: string | null; author: string | null; pages: number };
  test: Record<string, unknown> & { testId: string; testDate: string; items: Array<{ n: string; teacherMark: string }> };
  notes?: Array<{ noteId: string; item: string | null; text: string; kind: string; skill: string | null }>;
  readings?: Array<{ item: string; readerMark: string; reason: string; modelId: string }>;
};
export type RecordGradedTestOptions = { chartDir?: string; archiveDir?: string };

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
    const test = appendEvent(db, row("graded_test.recorded", "parent", { ...t.test, documentId: t.document.documentId }, [document.event_id]));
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
    return result;
  } finally { db.sql.close(); }
}

if (process.argv[1]?.endsWith("recordGradedTest.ts")) {
  const arg = (name: string) => process.argv.slice(2).find(part => part.startsWith(`--${name}=`))?.slice(name.length + 3);
  const childId = arg("child"), file = arg("file"), original = arg("original");
  if (!childId || !file || !original) { console.error("usage: --child=<id> --file=<transcription.json> --original=<paper file>"); process.exit(2); }
  try { recordGradedTest({ childId, transcription: JSON.parse(fs.readFileSync(file, "utf8")), originalFile: original }); }
  catch (error) { console.error(` 🎮 [graded-test] [failed] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`); process.exit(1); }
}
