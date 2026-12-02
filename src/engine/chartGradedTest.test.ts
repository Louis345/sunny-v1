import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { openChart, type ChartDatabase } from "../chart/db";
import { appendEvent } from "../chart/appendEvent";
import { factId } from "../chart/spelling/schemas";
import type { EventInput } from "../chart/eventTypes";

// Owner 2026-12-02: every graded test, of any subject, goes in her chart with what the teacher marked, the help she
// was given and the teacher's notes, and an AI reading of the paper is kept beside the teacher's mark when they
// disagree. Before this the chart held only spelling words right or wrong: a math quiz's points, help and teacher
// notes had no place, so the tutor never saw what her teacher saw. All values below are synthetic.
let db: ChartDatabase | undefined; let root = "";
afterEach(() => { db?.sql.close(); db = undefined; if (root) fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks(); });
const AT = "2026-12-01T17:00:00.000Z";
const event = (type: EventInput["type"], actor: EventInput["actor"], payload: Record<string, unknown>, cites: string[] = []): EventInput =>
  ({ event_id: factId(type as never, payload), child_id: "lab-child", type, occurred_at: AT, actor, cites, payload });

const document = { documentId: "doc-quiz", kind: "graded_test", subject: "math", documentDate: "2026-12-01", author: "teacher",
  fileHash: "a".repeat(64), fileName: "quiz.pdf", keptAt: "~/SunnyData/documents/lab-child/aaaa.pdf", pages: 5 };
const test = (items: unknown[]) => ({ testId: "quiz-ch1", assignmentId: "hw-math-lab", subject: "math", title: "Unit Quiz", testDate: "2026-12-01",
  documentId: "doc-quiz", score: { points: 7, max: 10, markedBy: "teacher" }, accommodations: ["test read aloud", "visuals"], items });
const helped = { n: "2", skill: "estimate a sum", prompt: null, points: 1, response: "70", key: "80", teacherMark: "wrong",
  help: [{ kind: "prompted", text: "reminded to line up the digits" }], ownWork: false };
const unmarked = { n: "5", skill: "subtract", prompt: null, points: 2, response: "91", key: "37", teacherMark: "unmarked", help: [], ownWork: true };

function lab() {
  vi.spyOn(console, "error").mockImplementation(() => {});
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-graded-test-"));
  db = openChart("lab-child", { chartDir: root });
  const doc = appendEvent(db, event("document.ingested", "parent", document));
  return { db, doc };
}

it("records a graded test of any subject with its document, teacher notes and an AI reading that disagrees", () => {
  const { db, doc } = lab();
  const graded = appendEvent(db, event("graded_test.recorded", "parent", test([helped, unmarked]), [doc.event_id]));
  const note = appendEvent(db, event("teacher.note", "parent", { noteId: "note-8a", documentId: "doc-quiz", testId: "quiz-ch1", item: "4",
    text: "used counters to check", kind: "intervention", skill: "estimate a sum" }, [doc.event_id, graded.event_id]));
  const reading = appendEvent(db, event("paper.read", "system", { testId: "quiz-ch1", item: "5", readerMark: "wrong", teacherMark: "unmarked",
    disagrees: true, reason: "64 - 27 = 37; added instead", modelId: "claude-opus-5-5" }, [graded.event_id]));
  expect([graded.type, note.type, reading.type]).toEqual(["graded_test.recorded", "teacher.note", "paper.read"]);
});

it("never counts an answer the teacher helped with as her own work", () => {
  const { db, doc } = lab();
  expect(() => appendEvent(db, event("graded_test.recorded", "parent", test([{ ...helped, ownWork: true }]), [doc.event_id]))).toThrow(/own work/);
});

it("refuses a test, note or reading that does not cite where it came from", () => {
  const { db, doc } = lab();
  expect(() => appendEvent(db, event("graded_test.recorded", "parent", test([helped])))).toThrow(/graded_test_document/);
  const graded = appendEvent(db, event("graded_test.recorded", "parent", test([helped, unmarked]), [doc.event_id]));
  expect(() => appendEvent(db, event("teacher.note", "parent", { noteId: "n", documentId: "doc-quiz", testId: "quiz-ch1", item: "2",
    text: "reminded", kind: "intervention", skill: null }, [doc.event_id]))).toThrow(/teacher_note_test/);
  expect(() => appendEvent(db, event("paper.read", "system", { testId: "quiz-ch1", item: "9", readerMark: "wrong", teacherMark: "unmarked",
    disagrees: true, reason: "x", modelId: "m" }, [graded.event_id]))).toThrow(/paper_read_item/);
  expect(() => appendEvent(db, event("paper.read", "system", { testId: "quiz-ch1", item: "5", readerMark: "wrong", teacherMark: "right",
    disagrees: true, reason: "x", modelId: "m" }, [graded.event_id]))).toThrow(/paper_read_teacher_mark/);
});
