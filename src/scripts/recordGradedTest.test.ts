import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { createLearningCycle, getLearningCycle } from "../engine/learningCycleRepository";
import { scoreReadyCalls } from "../engine/readyOnPaper";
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

// Owner 2026-12-09: the Planner had made ~130 per-concept math calls (ready_on_paper) and none was ever scored,
// because this recorder wrote graded math papers only to the chart while the scorer reads the homework cycle. Now a
// paper the parent links to its homework weeks also lands in each week's cycle as graded work. An item's concept counts
// only when it is one the Planner named and a person confirmed it (matching a question to a concept is a
// classification, so a human checks it); an unconfirmed tag, an unknown concept, or an item done with help scores nothing.
it("files a linked graded math paper into its homework cycle so the Planner's concept calls are scored", () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-record-graded-cycle-")); roots.push(root);
  const homeworkId = "hw-math-lab";
  createLearningCycle(mathCycle(homeworkId), { rootDir: root });
  // Test-only seeding: one saved Planner decision with concept calls, the day before the test.
  const file = path.join(root, "src", "context", "lab-child", "homework", "cycles", `${homeworkId}.json`);
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  saved.decisionHistory = [...(saved.decisionHistory ?? []), { decisionId: "d1", eventType: "theory_decided", reason: "r", evidenceIds: [],
    fromLifecycle: "baseline_evaluating", toLifecycle: "baseline_ready", createdAt: "2026-12-03T20:00:00.000Z",
    readyOnPaper: [{ concept: "Equal groups", chance: 0.8, why: "w", proof: "p" }, { concept: "Rules for 0 and 1", chance: 0.6, why: "w", proof: "p" }] }];
  fs.writeFileSync(file, JSON.stringify(saved));
  const original = path.join(root, "test.pdf"); fs.writeFileSync(original, "%PDF synthetic chapter test");
  const item = (n: string, mark: string, concept: string, extra: Record<string, unknown> = {}) =>
    ({ n, skill: "s", prompt: `problem ${n}`, points: 1, response: "r", key: "k", teacherMark: mark, help: [], ownWork: true, concept, conceptConfirmedBy: "parent", ...extra });
  const transcription = {
    document: { documentId: "doc-ch", kind: "graded_test", subject: "math", documentDate: "2026-12-04", author: "teacher", pages: 1 },
    test: { testId: "ch-test", assignmentId: null, homeworkIds: [homeworkId], subject: "math", title: "Chapter test", testDate: "2026-12-04",
      score: { points: 3, max: 5, markedBy: "teacher" }, accommodations: [],
      items: [
        item("1", "right", "Equal groups"),
        item("2", "wrong", " equal GROUPS "),
        item("3", "right", "Rules for 0 and 1", { help: [{ kind: "prompted", text: "prompted" }], ownWork: false }),
        item("4", "right", "Rules for 0 and 1", { conceptConfirmedBy: null }),
        item("5", "right", "Something the Planner never named"),
      ] },
  };
  const opts = { chartDir: path.join(root, "charts"), archiveDir: path.join(root, "documents"), rootDir: root };
  recordGradedTest({ childId: "lab-child", transcription, originalFile: original }, opts);
  recordGradedTest({ childId: "lab-child", transcription, originalFile: original }, opts);
  const cycle = getLearningCycle("lab-child", homeworkId, { rootDir: root })!;
  expect(cycle.observations.filter(row => row.provenance === "graded_work")).toHaveLength(5);
  const scored = scoreReadyCalls(cycle);
  expect(scored.find(row => row.concept === "Equal groups")!.paper).toMatchObject({ kind: "school_test", right: 1, total: 2 });
  expect(scored.find(row => row.concept === "Rules for 0 and 1")!.paper).toBeUndefined();
});

// Review 2026-12-09: a paper already filed in a week's cycle is not filed again, so a re-run (for example after a
// parent confirms more concepts) changes nothing there; it must say so instead of logging "filed". And a paper
// with no printed score must not judge the Planner's whole-test forecasts with a percentage code made up.
it("says a paper is already filed instead of claiming it filed again, and invents no score", () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-record-graded-rerun-")); roots.push(root);
  const homeworkId = "hw-math-rerun";
  createLearningCycle(mathCycle(homeworkId), { rootDir: root });
  const original = path.join(root, "quiz.pdf"); fs.writeFileSync(original, "%PDF synthetic quiz without a score");
  const transcription = {
    document: { documentId: "doc-q", kind: "graded_test", subject: "math", documentDate: "2026-12-04", author: "teacher", pages: 1 },
    test: { testId: "q-test", assignmentId: null, homeworkIds: [homeworkId], subject: "math", title: "Quiz", testDate: "2026-12-04",
      score: null, accommodations: [],
      items: [{ n: "1", skill: "s", prompt: "p1", points: 1, response: "r", key: "k", teacherMark: "right", help: [], ownWork: true },
        { n: "2", skill: null, prompt: "p2", points: 1, response: "r", key: "k", teacherMark: "unmarked", help: [], ownWork: true }] },
  };
  const opts = { chartDir: path.join(root, "charts"), archiveDir: path.join(root, "documents"), rootDir: root };
  recordGradedTest({ childId: "lab-child", transcription, originalFile: original }, opts);
  expect(getLearningCycle("lab-child", homeworkId, { rootDir: root })!.calibrations?.at(-1)?.score).toBeNull();
  recordGradedTest({ childId: "lab-child", transcription, originalFile: original }, opts);
  expect(warn.mock.calls.some(call => String(call[0]).includes("[cycle] [skipped]") && String(call[0]).includes("reason=already_filed"))).toBe(true);
});

function mathCycle(homeworkId: string) {
  return {
    childId: "lab-child", homeworkId, domain: "math",
    assignment: { title: "Division", contentFingerprint: `fingerprint:${homeworkId}`, capturedEvidenceIds: [`assignment:${homeworkId}`], targets: ["math.division.equal_groups"] },
    academicTheory: { theoryId: `${homeworkId}:theory`, revision: 1, hypothesis: "h", supportCriteria: ["s"], reviseCriteria: ["r"], falsifyCriteria: ["f"] },
    engagementTheory: null,
    nodes: [{
      nodeId: `${homeworkId}:practice`, role: "baseline" as const, title: "Lab", state: "ready" as const,
      academicTarget: { domain: "math", skill: "equal groups", targets: ["12 ÷ 3"] }, algorithmOwner: "ai_tutor",
      theoryId: `${homeworkId}:theory`, experimentId: `${homeworkId}:experiment`, mechanic: "m", theme: "t",
      openingScreen: { title: "Lab", purpose: "p" }, generationPrompt: null,
      prediction: { claim: "c", createdAt: "2026-12-01T12:00:00.000Z", evidenceLimit: "practice_only" as const },
      artifactBinding: null, artwork: { status: "placeholder" as const, localPath: null, prompt: null }, sfxContract: [],
      companionContract: { events: [] }, evidenceContract: { academic: true, engagement: true, companionObservations: true }, evidenceIds: [],
    }],
    academicPredictions: [],
  };
}
