import { expect, it } from "vitest";
import { projectSchoolNotes } from "../chart/schoolRecord";
import { teachingNotesSection } from "./teachingNotes";

// Owner 2026-12-02: "everyone's in sync": what her teacher saw on a graded test reaches the tutor as outside knowledge,
// with its source. Before this, a teacher's notes on a graded paper never reached the tutor. All values are synthetic.
const row = (type: string, payload: Record<string, unknown>, sequence: number) =>
  ({ event_id: `e${sequence}`, child_id: "lab", type, occurred_at: "2026-12-01T17:00:00.000Z", recorded_at: "2026-12-02T18:00:00.000Z", actor: "parent", cites: [], payload, sequence });

it("turns a graded test, the teacher's notes and a disagreeing AI reading into dated notes with their source", () => {
  const notes = projectSchoolNotes([
    row("graded_test.recorded", { testId: "q1", assignmentId: null, subject: "math", title: "Unit Quiz", testDate: "2026-12-01", documentId: "d",
      score: { points: 7, max: 10, markedBy: "teacher" }, accommodations: ["test read aloud", "visuals"],
      items: [{ n: "2", skill: "estimate a sum", prompt: null, points: 1, response: "70", key: "80", teacherMark: "wrong",
        help: [{ kind: "prompted", text: "reminded to line up the digits" }], ownWork: false },
      { n: "5", skill: "subtract", prompt: null, points: 2, response: "91", key: "37", teacherMark: "unmarked", help: [], ownWork: true }] }, 1),
    row("teacher.note", { noteId: "n1", documentId: "d", testId: "q1", item: "4", text: "used counters to check", kind: "intervention", skill: null }, 2),
    row("paper.read", { testId: "q1", item: "5", readerMark: "wrong", teacherMark: "unmarked", disagrees: true, reason: "64 - 27 = 37; added instead", modelId: "m" }, 3),
    row("paper.read", { testId: "q1", item: "2", readerMark: "wrong", teacherMark: "wrong", disagrees: false, reason: "same", modelId: "m" }, 4),
  ] as never);
  const section = teachingNotesSection(notes);
  expect(section).toContain("2026-12-01, teacher (graded test): math Unit Quiz: 7 of 10 points, marked by the teacher. Accommodations: test read aloud, visuals.");
  expect(section).toContain("Q2 helped (not her own): reminded to line up the digits");
  expect(section).toContain("2026-12-01, teacher (note on Unit Quiz, Q4): used counters to check");
  expect(section).toContain("2026-12-01, AI reading of the paper (Unit Quiz, Q5): wrong, but the teacher left it unmarked. 64 - 27 = 37; added instead");
  expect(section).not.toContain("same");
});
