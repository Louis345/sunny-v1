import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { recordGradedTest } from "./recordGradedTest";

// Owner 2026-12-02: a graded paper goes into her chart as rows (the test, the teacher's notes, an AI reading where it
// disagrees), with the original kept on Saori by its fingerprint, never in the repo. Sunny's paper reader read 0
// questions from a scanned quiz, so a transcription file is the input until a vision reader writes the same shape.
// All values below are synthetic.
const roots: string[] = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

it("keeps the original by fingerprint and writes the test, notes and readings in her chart, once", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-record-graded-")); roots.push(root);
  const original = path.join(root, "quiz.pdf"); fs.writeFileSync(original, "%PDF synthetic quiz");
  const transcription = {
    document: { documentId: "doc-quiz", kind: "graded_test", subject: "math", documentDate: "2026-12-01", author: "teacher", pages: 1 },
    test: { testId: "quiz-ch1", assignmentId: null, subject: "math", title: "Unit Quiz", testDate: "2026-12-01",
      score: { points: 1, max: 3, markedBy: "teacher" }, accommodations: ["test read aloud"],
      items: [{ n: "1", skill: "add", prompt: null, points: 1, response: "12", key: "12", teacherMark: "right", help: [], ownWork: true },
        { n: "2", skill: "subtract", prompt: null, points: 2, response: "91", key: "37", teacherMark: "unmarked", help: [], ownWork: true }] },
    notes: [{ noteId: "n1", item: "1", text: "used a number line", kind: "intervention", skill: null }],
    readings: [{ item: "2", readerMark: "wrong", reason: "added instead", modelId: "claude-opus-5-5" }],
  };
  const opts = { chartDir: path.join(root, "charts"), archiveDir: path.join(root, "documents") };
  const first = recordGradedTest({ childId: "lab-child", transcription, originalFile: original }, opts);
  const again = recordGradedTest({ childId: "lab-child", transcription, originalFile: original }, opts);
  expect(first).toEqual(again);
  expect(fs.existsSync(first.keptAt)).toBe(true);
  const db = openChart("lab-child", { chartDir: opts.chartDir, readonly: true });
  try {
    const types = db.sql.prepare("SELECT type FROM events ORDER BY sequence").all().map((row: any) => row.type);
    expect(types).toEqual(["document.ingested", "graded_test.recorded", "teacher.note", "paper.read"]);
    const reading = JSON.parse((db.sql.prepare("SELECT payload FROM events WHERE type='paper.read'").get() as any).payload);
    expect(reading).toMatchObject({ testId: "quiz-ch1", item: "2", teacherMark: "unmarked", readerMark: "wrong", disagrees: true });
  } finally { db.sql.close(); }
});
