import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { appendEvent } from "../chart/appendEvent";
import { factId } from "../chart/spelling/schemas";
import { strictBudget } from "../engine/plannerTransport";
import { READ_PAPER_TOOL, mergePageText, paperReaderModel } from "./schoolPaperReader";
import { parsePaperName, resolveSunnyRoot, sortInbox, type PaperReader, type PaperReading } from "./schoolPaperSorter";

// Owner 2026-12-08: a parent drops a scanned paper into "Sunny Inbox"; Sunny files it in the child's chart (original,
// full text, per-question rows with skill codes) and in "Sunny Library", and parks anything unclear in "Needs a look"
// with one sentence. Why this exists: hand-ingested papers through chat loaded one twin's packet for the other.
// Never guess the child, never delete, re-running writes nothing new. All names and papers below are invented.
const CHILDREN = ["ada", "bea"];
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-paper-sorter-"));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks(); });

function setup() {
  const sunny = path.join(root, "Sunny");
  const inbox = path.join(sunny, "Sunny Inbox");
  fs.mkdirSync(inbox, { recursive: true });
  const dataDir = path.join(root, "SunnyData");
  const chartDir = path.join(dataDir, "charts");
  const incoming = (child: string) => path.join(root, "context", child, "homework", "incoming");
  return { sunny, inbox, dataDir, chartDir, incoming };
}
function drop(inbox: string, name: string, body = `%PDF invented ${name}`) {
  const file = path.join(inbox, name);
  fs.writeFileSync(file, body);
  const old = new Date(Date.now() - 5 * 60_000);
  fs.utimesSync(file, old, old);
  return file;
}
const reading = (over: Partial<PaperReading> = {}): PaperReading => ({
  readable: true, unreadableReason: null, nameOnPaper: "Ada", teacher: "Ms. Invented", title: "Lesson 6.1 Homework", paperDate: null,
  pages: [{ page: 1, text: "Name Ada. Lesson 6.1 Problem Solving. 1) 3 groups of 4 = 12" }],
  questions: [{ n: "1", page: 1, prompt: "3 groups of 4", response: "12", key: "12", skill: "equal groups", lesson: "6.1", standard: "3.OA.A.1",
    teacherMark: "unmarked", readerMark: "right", points: null, help: [] }],
  score: null, testDate: null, accommodations: [], dates: [], modelId: "fake-reader", ...over,
});
const reader = (r: PaperReading | ((files: string[]) => PaperReading)): PaperReader => async ({ files }) => typeof r === "function" ? r(files) : r;
const events = (chartDir: string, child: string) => {
  const db = openChart(child, { chartDir, readonly: true });
  try { return db.sql.prepare("SELECT type, payload FROM events ORDER BY sequence").all().map((row: any) => ({ type: row.type as string, payload: JSON.parse(row.payload) })); }
  finally { db.sql.close(); }
};

describe("parsePaperName", () => {
  it("reads the parent's naming contract, including newsletters without a subject and photo folders", () => {
    expect(parsePaperName("2026-12-09 Ada math homework.pdf", CHILDREN)).toEqual({ date: "2026-12-09", child: "ada", subject: "math", kind: "homework", label: null, ext: ".pdf" });
    expect(parsePaperName("2026-12-15 Bea newsletter.png", CHILDREN)).toMatchObject({ child: "bea", subject: null, kind: "newsletter", ext: ".png" });
    expect(parsePaperName("2026-11-20 Ada report card.pdf", CHILDREN)).toMatchObject({ kind: "report card", subject: null });
    expect(parsePaperName("2026-12-07 Bea math test", CHILDREN)).toMatchObject({ kind: "test", ext: null });
    expect(parsePaperName("2026-11-20 Ada writing 2.pdf", CHILDREN)).toMatchObject({ subject: "writing", kind: "other", label: "2" });
    expect(parsePaperName("2026-11-20 Ada IEP progress report.pdf", CHILDREN)).toMatchObject({ kind: "iep", label: "progress report" });
  });
  it("refuses a name it cannot read, and never guesses the child", () => {
    expect(parsePaperName("scan0001.pdf", CHILDREN)).toHaveProperty("error");
    expect(parsePaperName("2026-12-09 Cleo math homework.pdf", CHILDREN)).toHaveProperty("error");
    expect(parsePaperName("2026-13-40 Ada math homework.pdf", CHILDREN)).toHaveProperty("error");
    expect(parsePaperName("2026-12-09 Ada and Bea math.pdf", CHILDREN)).toHaveProperty("error");
    // Owner 2026-12-21: real names leave out the kind, shout the child, or put words anywhere. The paper says the rest.
    expect(parsePaperName("2026-12-09 ADA math .pdf", CHILDREN)).toMatchObject({ child: "ada", subject: "math", open: true });
    expect(parsePaperName("2026-12-09 Bea chapter 6 review for test.pdf", CHILDREN)).toMatchObject({ child: "bea", kind: "review", subject: null });
    expect(parsePaperName("2026-12-09 Ada math test review.pdf", CHILDREN)).toMatchObject({ kind: "review" });
    expect(parsePaperName("Ada's word list.pdf", CHILDREN, false, "2026-12-10")).toMatchObject({ child: "ada", date: "2026-12-10", open: true });
    // Backfill only: some older library names have a subject and no kind.
    expect(parsePaperName("2026-11-20 Ada writing.pdf", CHILDREN, true)).toMatchObject({ subject: "writing", kind: "other" });
  });
});

it("the reader's order form fits the strict tool limits, so the API enforces it", () => {
  const budget = strictBudget([READ_PAPER_TOOL]);
  expect(budget.unsupported).toEqual([]);
  expect(budget.unions).toBeLessThanOrEqual(16);
  expect(budget.optional).toBeLessThanOrEqual(24);
});

it("what the sorter writes besides records has a lifetime row: its chart backups and its run logs", async () => {
  const { STORAGE_POLICY } = await import("../server/storagePolicy");
  const rule = (folder: string) => STORAGE_POLICY.find(r => r.root === "home" && r.folder === folder);
  expect(rule("SunnyData/backups")?.removable("paper-sorter-ada-2026-12-09.db", true)).toBe(true);
  expect(rule("SunnyData/backups")?.removable("other-backup-20261203", true)).toBe(false);
  expect(rule("SunnyData/paper-sorter-logs")?.removable("2026-12-09.log", true)).toBe(true);
});

// Owner 2026-12-08: cheapest setup first, verify later. Free on-device OCR gives the page text; the vision model only
// transcribes a page OCR could not read. Every row names what read it, so a stronger model can re-read and compare.
it("page text comes from free OCR where it read the page, and from the model only where OCR came back empty", () => {
  const ocr = { engine: "apple-vision-ocr", pages: [{ page: 1, text: "Lesson 6.1 Problem Solving: Model Division with equal groups of counters" }, { page: 2, text: "" }] };
  expect(mergePageText(ocr, [{ page: 1, text: "model page one" }, { page: 2, text: "handwritten page two" }], "claude-haiku-5-5")).toEqual([
    { page: 1, text: ocr.pages[0]!.text, source: "apple-vision-ocr" },
    { page: 2, text: "handwritten page two", source: "claude-haiku-5-5" },
  ]);
  expect(mergePageText(null, [{ page: 1, text: "only the model" }], "m")).toEqual([{ page: 1, text: "only the model", source: "m" }]);
});

it("the reading model is one config value, Haiku 5.5 unless set", () => {
  expect(paperReaderModel({})).toBe("claude-haiku-5-5");
  expect(paperReaderModel({ SUNNY_PAPER_READER_MODEL: "claude-opus-5-5" })).toBe("claude-opus-5-5");
});

it("each page row names what read it: the OCR engine or the model", async () => {
  const s = setup();
  drop(s.inbox, "2026-12-09 Ada math homework.pdf");
  await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: reader(reading({ pages: [{ page: 1, text: "Name Ada", source: "apple-vision-ocr" }, { page: 2, text: "back page", source: "fake-reader" }] })) });
  const pages = events(s.chartDir, "ada").filter(r => r.type === "document.page_read").map(r => r.payload.modelId);
  expect(pages).toEqual(["apple-vision-ocr", "fake-reader"]);
});

it("finds the Sunny folder in Google Drive when it is there, otherwise the Desktop, and an override wins", () => {
  const home = path.join(root, "home");
  expect(resolveSunnyRoot({}, home)).toBe(path.join(home, "Desktop", "Sunny"));
  const drive = path.join(home, "Library", "CloudStorage", "GoogleDrive-parent@example.com", "My Drive", "Sunny");
  fs.mkdirSync(drive, { recursive: true });
  expect(resolveSunnyRoot({}, home)).toBe(drive);
  expect(resolveSunnyRoot({ SUNNY_PAPERS_ROOT: "/x/y" }, home)).toBe("/x/y");
  // Owner 2026-12-21: the inbox the parent really shares sits at the top of the Drive.
  fs.mkdirSync(path.join(path.dirname(drive), "Sunny Inbox"));
  expect(resolveSunnyRoot({}, home)).toBe(path.dirname(drive));
});

it("files a homework paper: original kept by fingerprint, full text and per-question skill codes in her chart, library copy, inbox emptied, logs written", async () => {
  const s = setup();
  drop(s.inbox, "2026-12-09 Ada math homework.pdf");
  // The sorter's clock is fixed, so the dropped file must be older than it or it reads as still copying on any later day.
  const dropped = new Date("2026-12-09T19:00:00.000Z");
  fs.utimesSync(path.join(s.inbox, "2026-12-09 Ada math homework.pdf"), dropped, dropped);
  const results = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, reader: reader(reading()),
    homeworkIncomingDir: s.incoming, now: new Date("2026-12-09T20:00:00.000Z") });
  expect(results).toHaveLength(1);
  expect(results[0]).toMatchObject({ outcome: "filed", child: "ada" });
  const rows = events(s.chartDir, "ada");
  expect(rows.map(r => r.type)).toEqual(["document.ingested", "document.page_read", "paper.question"]);
  expect(rows[0]!.payload).toMatchObject({ kind: "homework", subject: "math", fileName: "2026-12-09 Ada math homework.pdf", pages: 1 });
  expect(fs.existsSync(rows[0]!.payload.keptAt)).toBe(true);
  expect(rows[0]!.payload.keptAt.startsWith(path.join(s.dataDir, "documents", "ada"))).toBe(true);
  expect(rows[1]!.payload).toMatchObject({ page: 1, text: expect.stringContaining("Lesson 6.1") });
  expect(rows[2]!.payload).toMatchObject({ n: "1", lesson: "6.1", standard: "3.OA.A.1", skill: "equal groups" });
  expect(fs.existsSync(path.join(s.sunny, "Sunny Library", "Ada", "Math", "2026-12-09 Ada math homework.pdf"))).toBe(true);
  expect(fs.readdirSync(s.inbox)).toEqual([]);
  // Homework goes to the existing intake's own inbox; the sorter never runs a second intake path.
  expect(fs.readdirSync(s.incoming("ada"))).toEqual(["2026-12-09 Ada math homework.pdf"]);
  expect(fs.readdirSync(path.join(s.dataDir, "backups")).some(name => name.startsWith("paper-sorter-"))).toBe(true);
  expect(fs.readFileSync(path.join(s.dataDir, "record-changes.log"), "utf8")).toMatch(/paper-sorter filed ada math homework/);
  expect(fs.readFileSync(path.join(s.dataDir, "daily-summary", "2026-12-09.txt"), "utf8")).toMatch(/Ada's math homework/);
});

it("re-sorting the same paper writes nothing new and parks the duplicate instead of deleting it", async () => {
  const s = setup();
  const opts = { root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, reader: reader(reading()), homeworkIncomingDir: s.incoming };
  drop(s.inbox, "2026-12-09 Ada math homework.pdf");
  await sortInbox(opts);
  const before = events(s.chartDir, "ada").length;
  drop(s.inbox, "2026-12-10 Ada math homework.pdf", "%PDF invented 2026-12-09 Ada math homework.pdf");
  const [again] = await sortInbox(opts);
  expect(again).toMatchObject({ outcome: "needs-a-look" });
  expect(events(s.chartDir, "ada")).toHaveLength(before);
  const parked = fs.readdirSync(path.join(s.sunny, "Needs a look"));
  expect(parked).toContain("2026-12-10 Ada math homework.pdf");
  expect(fs.readFileSync(path.join(s.sunny, "Needs a look", "2026-12-10 Ada math homework.txt"), "utf8")).toMatch(/already filed/);
});

it("a name on the paper that is not the child in the file name is parked with one sentence, and her sister's chart is untouched", async () => {
  const s = setup();
  drop(s.inbox, "2026-12-09 Ada math homework.pdf");
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN,
    reader: reader(reading({ nameOnPaper: "Bea" })), homeworkIncomingDir: s.incoming });
  expect(result).toMatchObject({ outcome: "needs-a-look" });
  const why = fs.readFileSync(path.join(s.sunny, "Needs a look", "2026-12-09 Ada math homework.txt"), "utf8");
  expect(why).toMatch(/Bea/);
  expect(why.trim().split(/(?<=\.)\s+/)).toHaveLength(1);
  expect(fs.existsSync(path.join(s.chartDir, "ada.db"))).toBe(false);
  expect(fs.existsSync(path.join(s.chartDir, "bea.db"))).toBe(false);
  expect(fs.existsSync(path.join(s.sunny, "Needs a look", "2026-12-09 Ada math homework.pdf"))).toBe(true);
});

it("a paper with an unclear name, an unreadable paper, a bad file name or a reader failure is parked, and the next paper is still filed", async () => {
  const s = setup();
  drop(s.inbox, "2026-12-09 Ada spelling homework.pdf", "%PDF a");
  drop(s.inbox, "scan0001.pdf", "%PDF b");
  drop(s.inbox, "2026-12-09 Bea math homework.pdf", "%PDF c");
  drop(s.inbox, "2026-12-09 Bea reading homework.pdf", "%PDF d");
  const results = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: async ({ files }) => {
      const body = fs.readFileSync(files[0]!, "utf8");
      if (body === "%PDF a") return reading({ nameOnPaper: null, nameUnclear: true });
      if (body === "%PDF c") throw new Error("provider down");
      return reading({ nameOnPaper: "Bea" });
    } });
  expect(results.map(r => r.outcome).sort()).toEqual(["filed", "needs-a-look", "needs-a-look", "needs-a-look"]);
  expect(fs.readdirSync(s.inbox)).toEqual([]);
  expect(fs.readdirSync(path.join(s.sunny, "Needs a look")).filter(n => n.endsWith(".txt"))).toHaveLength(3);
});

// Owner 2026-12-21 (replaces 2026-12-08): a blank "Name" line or an online test is hers when the file name says so, and the
// record says the file name decided. A name the readers could not settle still waits for a parent, whose move into
// "Checked by parent" is the confirmation.
it("a paper with no name is filed for the child in the file name; an unclear name is parked until a parent moves it into \"Checked by parent\"", async () => {
  const s = setup();
  const opts = { root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming };
  drop(s.inbox, "2026-12-09 Ada spelling homework.pdf", "%PDF blank");
  expect(await sortInbox({ ...opts, reader: reader(reading({ nameOnPaper: null })) })).toMatchObject([{ outcome: "filed", child: "ada" }]);
  expect(events(s.chartDir, "ada")[0]!.payload).toMatchObject({ childFrom: "file_name" });

  drop(s.inbox, "2026-12-09 Ada math homework.pdf");
  const unclear = reader(reading({ nameOnPaper: null, nameUnclear: true }));
  expect(await sortInbox({ ...opts, reader: unclear })).toMatchObject([{ outcome: "needs-a-look" }]);
  const note = fs.readFileSync(path.join(s.sunny, "Needs a look", "2026-12-09 Ada math homework.txt"), "utf8");
  expect(note).toMatch(/Checked by parent/);
  expect(note.trim().split(/(?<=\.)\s+/)).toHaveLength(1);
  const checked = path.join(s.sunny, "Checked by parent");
  fs.renameSync(path.join(s.sunny, "Needs a look", "2026-12-09 Ada math homework.pdf"), path.join(checked, "2026-12-09 Ada math homework.pdf"));
  expect(await sortInbox({ ...opts, reader: unclear, now: new Date(Date.now() + 120_000) })).toMatchObject([{ outcome: "filed", child: "ada" }]);
  expect(events(s.chartDir, "ada").filter(r => r.type === "document.ingested").map(r => r.payload.childFrom)).toEqual(["file_name", "parent_checked"]);
  expect(fs.readdirSync(checked)).toEqual([]);
  expect(fs.existsSync(path.join(s.sunny, "Sunny Library", "Ada", "Math", "2026-12-09 Ada math homework.pdf"))).toBe(true);
});

it("a paper in \"Checked by parent\" that shows her sister's name is still parked", async () => {
  const s = setup();
  fs.mkdirSync(path.join(s.sunny, "Checked by parent"), { recursive: true });
  drop(path.join(s.sunny, "Checked by parent"), "2026-12-09 Ada math homework.pdf");
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming, reader: reader(reading({ nameOnPaper: "Bea" })) });
  expect(result).toMatchObject({ outcome: "needs-a-look", reason: expect.stringContaining("Bea") });
  expect(fs.existsSync(path.join(s.chartDir, "ada.db"))).toBe(false);
});

it("the record says where the child came from: the name on the paper, or the file name for a newsletter", async () => {
  const s = setup();
  drop(s.inbox, "2026-12-09 Ada math homework.pdf");
  drop(s.inbox, "2026-12-09 Ada newsletter.pdf", "%PDF news");
  await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: async ({ paper }) => paper.kind === "newsletter" ? reading({ nameOnPaper: null, questions: [] }) : reading() });
  const docs = events(s.chartDir, "ada").filter(r => r.type === "document.ingested").map(r => [r.payload.kind, r.payload.childFrom]);
  expect(docs.sort()).toEqual([["homework", "name_on_paper"], ["newsletter", "file_name"]]);
});

it("a graded test goes through recordGradedTest with skill codes and the teacher's marks, the AI reading beside them, matched to her spelling list by content", async () => {
  const s = setup();
  const db = openChart("ada", { chartDir: s.chartDir });
  const assignment = { assignmentId: "hw-spelling-invented", words: ["cat", "dog", "sun"], testDate: null, sourcePhotoHash: "a".repeat(64) };
  appendEvent(db, { event_id: factId("assignment.ingested", assignment), child_id: "ada", type: "assignment.ingested", occurred_at: "2026-12-01T12:00:00.000Z", actor: "system", cites: [], payload: assignment });
  db.sql.close();
  drop(s.inbox, "2026-12-12 Ada spelling test.pdf");
  const test = reading({ title: "Spelling Test", testDate: "2026-12-11", score: { points: 2, max: 3 }, accommodations: ["read aloud"],
    questions: ["cat", "dog", "sun"].map((word, i) => ({ n: String(i + 1), page: 1, prompt: word, response: i === 2 ? "son" : word, key: word, skill: "short vowels",
      lesson: null, standard: "L.3.2.F", teacherMark: i === 2 ? "wrong" as const : "right" as const, readerMark: i === 1 ? "wrong" as const : i === 2 ? "wrong" as const : "right" as const, points: 1, help: [] })) });
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, reader: reader(test), homeworkIncomingDir: s.incoming });
  expect(result).toMatchObject({ outcome: "filed" });
  const rows = events(s.chartDir, "ada");
  const graded = rows.find(r => r.type === "graded_test.recorded")!.payload;
  expect(graded).toMatchObject({ assignmentId: "hw-spelling-invented", testDate: "2026-12-11", score: { points: 2, max: 3, markedBy: "teacher" }, accommodations: ["read aloud"] });
  expect(graded.items[2]).toMatchObject({ teacherMark: "wrong", standard: "L.3.2.F", response: "son" });
  expect(rows.filter(r => r.type === "paper.read").map(r => r.payload)).toEqual([expect.objectContaining({ item: "2", readerMark: "wrong", teacherMark: "right", disagrees: true })]);
  expect(rows.some(r => r.type === "paper.question")).toBe(false);
  expect(fs.existsSync(s.incoming("ada"))).toBe(false);
  expect(fs.existsSync(path.join(s.sunny, "Sunny Library", "Ada", "Spelling", "2026-12-12 Ada spelling test.pdf"))).toBe(true);
});

it("a test already recorded by hand is recognised by content: the paper is kept, the test is not recorded twice", async () => {
  const s = setup();
  const db = openChart("bea", { chartDir: s.chartDir });
  const doc = { documentId: "bea-math-quiz", kind: "graded_test", subject: "math", documentDate: "2026-12-04", author: "teacher", fileHash: "b".repeat(64), fileName: "x.pdf", keptAt: "x", pages: 1 };
  const docRow = appendEvent(db, { event_id: factId("document.ingested", doc), child_id: "bea", type: "document.ingested", occurred_at: "2026-12-04T17:00:00.000Z", actor: "parent", cites: [], payload: doc });
  const test = { testId: "bea-ch5", assignmentId: null, subject: "math", title: "Chapter 5 Test", testDate: "2026-12-04", documentId: "bea-math-quiz", score: null, accommodations: [],
    items: [{ n: "1", skill: null, prompt: null, points: 1, response: "5", key: "5", teacherMark: "right", help: [], ownWork: true }] };
  appendEvent(db, { event_id: factId("graded_test.recorded", test), child_id: "bea", type: "graded_test.recorded", occurred_at: "2026-12-04T17:00:00.000Z", actor: "parent", cites: [docRow.event_id], payload: test });
  db.sql.close();
  drop(s.inbox, "2026-12-07 Bea math test.pdf");
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: reader(reading({ nameOnPaper: "Bea", title: "Chapter 5 Test", testDate: "2026-12-04", questions: [{ ...reading().questions[0]!, teacherMark: "right" }] })) });
  expect(result).toMatchObject({ outcome: "filed", note: expect.stringContaining("bea-ch5") });
  const rows = events(s.chartDir, "bea");
  expect(rows.filter(r => r.type === "graded_test.recorded")).toHaveLength(1);
  expect(rows.filter(r => r.type === "document.ingested")).toHaveLength(2);
});

it("a spelling test whose list already has its school result is recognised by its words, even with no date on the paper", async () => {
  const s = setup();
  const db = openChart("ada", { chartDir: s.chartDir });
  const assignment = { assignmentId: "hw-spelling-old", words: ["cat", "dog"], testDate: null, sourcePhotoHash: "c".repeat(64) };
  const a = appendEvent(db, { event_id: factId("assignment.ingested", assignment), child_id: "ada", type: "assignment.ingested", occurred_at: "2026-11-01T12:00:00.000Z", actor: "system", cites: [], payload: assignment });
  const school = { assignmentId: "hw-spelling-old", testDate: "2026-11-06", photoHash: "d".repeat(64), results: [{ word: "cat", correct: true, writtenResponse: "cat" }, { word: "dog", correct: true, writtenResponse: "dog" }] };
  appendEvent(db, { event_id: factId("school_test.recorded", school), child_id: "ada", type: "school_test.recorded", occurred_at: "2026-11-06T17:00:00.000Z", actor: "parent", cites: [a.event_id], payload: school });
  db.sql.close();
  drop(s.inbox, "2026-11-30 Ada spelling test.pdf");
  const words = ["cat", "dog"].map((w, i) => ({ ...reading().questions[0]!, n: String(i + 1), prompt: w, key: w, response: w, lesson: null, teacherMark: "right" as const }));
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: reader(reading({ title: "Spelling", testDate: null, questions: words })) });
  expect(result).toMatchObject({ outcome: "filed", note: expect.stringContaining("hw-spelling-old") });
  expect(events(s.chartDir, "ada").filter(r => r.type === "graded_test.recorded")).toHaveLength(0);
});

// 2026-12-08 sample run: a test recorded before the sorter (older upload file titled "Unit Test 3", dated two weeks
// earlier) was not recognised because "Unit Test 3" has a word between "Unit" and its number.
it("an older upload titled \"Unit Test 3\" is recognised as the same test as a paper titled \"Unit Test 3\"", async () => {
  const s = setup();
  fs.mkdirSync(path.join(s.dataDir, "graded-uploads"), { recursive: true });
  fs.writeFileSync(path.join(s.dataDir, "graded-uploads", "ada-spelling-unit3-test.json"), JSON.stringify({ title: "Ada Unit Test 3 spelling (graded)", testDate: "2026-11-06" }));
  drop(s.inbox, "2026-11-20 Ada spelling test.pdf");
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: reader(reading({ title: "Unit Test 3", testDate: null, questions: [{ ...reading().questions[0]!, lesson: null, teacherMark: "right" }] })) });
  expect(result).toMatchObject({ outcome: "filed", note: expect.stringContaining("ada-spelling-unit3-test.json") });
  expect(events(s.chartDir, "ada").filter(r => r.type === "graded_test.recorded")).toHaveLength(0);
});

// 2026-12-08 sample run: the reader wrote a newsletter's "12/4" as 2024-12-04, then 2025-12-04 even when told the scan
// date. Code owns the year: the same month and day nearest the scan day, logged. A date that cannot be placed is left out.
it("a misread year is set by code to the one nearest the scan date, and logged", async () => {
  const s = setup();
  drop(s.inbox, "2026-12-01 Bea newsletter.pdf");
  await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: reader(reading({ nameOnPaper: null, questions: [], dates: [{ date: "2024-12-04", what: "Unit 5 math test", subject: "math" }, { date: "2026-12-04", what: "Unit 5 math test", subject: "math" }, { date: "2026-13-01", what: "bad", subject: null }] })) });
  expect(events(s.chartDir, "bea").filter(r => r.type === "school.date_noted").map(r => r.payload.date)).toEqual(["2026-12-04"]);
  const logged = vi.mocked(console.log).mock.calls.flat().join("\n");
  expect(logged).toMatch(/date-year-set.*from=2024-12-04 to=2026-12-04/);
  expect(logged).toMatch(/date-dropped.*2026-13-01/);
});

it("a newsletter keeps its text and notes test dates as facts; a changed date is logged, never silently overwritten", async () => {
  const s = setup();
  const opts = { root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming };
  drop(s.inbox, "2026-12-01 Bea newsletter.pdf", "%PDF one");
  await sortInbox({ ...opts, reader: reader(reading({ nameOnPaper: null, questions: [], dates: [{ date: "2026-12-11", what: "Chapter 6 math test", subject: "math" }] })) });
  drop(s.inbox, "2026-12-08 Bea newsletter.pdf", "%PDF two");
  await sortInbox({ ...opts, reader: reader(reading({ nameOnPaper: null, questions: [], dates: [{ date: "2026-12-12", what: "Chapter 6 math test", subject: "math" }] })) });
  const dates = events(s.chartDir, "bea").filter(r => r.type === "school.date_noted").map(r => r.payload.date);
  expect(dates).toEqual(["2026-12-11", "2026-12-12"]);
  expect(fs.readFileSync(path.join(s.dataDir, "record-changes.log"), "utf8")).toMatch(/test date changed .*2026-12-11 -> 2026-12-12/);
  expect(fs.existsSync(path.join(s.sunny, "Sunny Library", "Bea", "School news", "2026-12-08 Bea newsletter.pdf"))).toBe(true);
  expect(fs.existsSync(path.join(s.chartDir, "ada.db"))).toBe(false);
});

it("an inbox at the top of a Drive keeps everything inside the shared folder, and never reads its own folders as papers", async () => {
  const s = setup(), drive = path.join(root, "My Drive"), inbox = path.join(drive, "Sunny Inbox");
  fs.mkdirSync(inbox, { recursive: true }); drop(inbox, "2026-12-09 Ada math homework.pdf"); drop(inbox, "scan0001.pdf");
  const opts = { root: drive, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming, reader: reader(reading()) };
  await sortInbox(opts);
  expect(fs.readdirSync(drive)).toEqual(["Sunny Inbox"]);
  expect(fs.existsSync(path.join(inbox, "Sunny Library", "Ada", "Math", "2026-12-09 Ada math homework.pdf"))).toBe(true);
  expect(await sortInbox({ ...opts, now: new Date(Date.now() + 600_000) })).toEqual([]);
});

it("readers nobody can reach leave the paper in the inbox for the next run", async () => {
  const s = setup(); drop(s.inbox, "2026-12-09 Ada math homework.pdf");
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: async () => { throw Object.assign(new Error("offline"), { retry: true }); } });
  expect(result).toMatchObject({ outcome: "waiting" });
  expect(fs.readdirSync(s.inbox)).toEqual(["2026-12-09 Ada math homework.pdf"]);
});

it("a folder of photos is one paper: each photo kept by fingerprint, the folder filed whole", async () => {
  const s = setup();
  const folder = path.join(s.inbox, "2026-12-07 Bea math test");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "b.jpg"), "photo b"); fs.writeFileSync(path.join(folder, "a.png"), "photo a");
  const old = new Date(Date.now() - 5 * 60_000);
  for (const target of [path.join(folder, "a.png"), path.join(folder, "b.jpg"), folder]) fs.utimesSync(target, old, old);
  let seen: string[] = [];
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: reader(files => { seen = files.map(f => path.basename(f)); return reading({ nameOnPaper: "Bea", title: "Online test", testDate: "2026-12-05",
      questions: [{ ...reading().questions[0]!, teacherMark: "right" }] }); }) });
  expect(seen).toEqual(["a.png", "b.jpg"]);
  expect(result).toMatchObject({ outcome: "filed" });
  expect(fs.readdirSync(path.join(s.dataDir, "documents", "bea")).length).toBe(3);
  expect(fs.readdirSync(path.join(s.sunny, "Sunny Library", "Bea", "Math", "2026-12-07 Bea math test")).sort()).toEqual(["a.png", "b.jpg"]);
});

it("dry run reads and reports but writes nothing anywhere", async () => {
  const s = setup();
  drop(s.inbox, "2026-12-09 Ada math homework.pdf");
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, reader: reader(reading()), homeworkIncomingDir: s.incoming, dryRun: true });
  expect(result).toMatchObject({ outcome: "would-file", child: "ada", rows: expect.arrayContaining([expect.objectContaining({ type: "paper.question" })]) });
  expect(fs.readdirSync(s.inbox)).toEqual(["2026-12-09 Ada math homework.pdf"]);
  expect(fs.existsSync(s.dataDir)).toBe(false);
  expect(fs.existsSync(path.join(s.sunny, "Sunny Library"))).toBe(false);
});

it("library mode (backfill) files old papers in place as records only: no move, no homework hand-off, and a parent note can be attached", async () => {
  const s = setup();
  const lib = path.join(s.sunny, "Sunny Library", "Ada", "Math");
  fs.mkdirSync(lib, { recursive: true });
  drop(lib, "2026-12-02 Ada math homework.pdf");
  const [result] = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, reader: reader(reading()), homeworkIncomingDir: s.incoming,
    source: "library", notes: { "2026-12-02 Ada math homework.pdf": "An older record was built from another copy of these pages." } });
  expect(result).toMatchObject({ outcome: "filed" });
  expect(fs.existsSync(path.join(lib, "2026-12-02 Ada math homework.pdf"))).toBe(true);
  expect(fs.existsSync(s.incoming("ada"))).toBe(false);
  expect(events(s.chartDir, "ada")[0]!.payload).toMatchObject({ parentNote: "An older record was built from another copy of these pages." });
});

// 2026-12-23, found on the first real run: a scan saved without ".pdf" was set aside as "not a PDF".
it("a scan whose name lost its ending is read as what it is; a file that is not a paper is still set aside", async () => {
  const s = setup();
  drop(s.inbox, "2026-12-09 Ada math homework ", "%PDF-1.4 scan");
  drop(s.inbox, "2026-12-09 Ada lesson 6.1 math homework", "%PDF-1.4 other scan");
  drop(s.inbox, "2026-12-09 Bea note", "just some words");
  const seen: string[] = [];
  const results = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming,
    reader: reader(files => { seen.push(...files); return reading(); }) });
  expect(results.map(r => r.outcome).sort()).toEqual(["filed", "filed", "needs-a-look"]);
  expect(seen.every(file => file.endsWith(".pdf"))).toBe(true);
  expect(fs.existsSync(path.join(s.sunny, "Sunny Library", "Ada", "Math", "2026-12-09 Ada math homework.pdf"))).toBe(true);
});

// 2026-12-23, first scheduled run: macOS would not download Google Drive papers for a background job, and both were set aside.
it("a paper that cannot be opened yet stays in the inbox and is filed once it can be; the scheduled job may download cloud files", async () => {
  const s = setup();
  drop(s.inbox, "2026-12-09 Ada math homework.pdf");
  const file = path.join(s.inbox, "2026-12-09 Ada math homework.pdf");
  const opts = { root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, homeworkIncomingDir: s.incoming, reader: reader(reading()) };
  fs.chmodSync(file, 0o000);
  expect(await sortInbox(opts)).toMatchObject([{ outcome: "waiting" }]);
  expect(fs.existsSync(file)).toBe(true);
  fs.chmodSync(file, 0o600);
  expect(await sortInbox(opts)).toMatchObject([{ outcome: "filed", child: "ada" }]);
  expect(fs.readFileSync("scripts/paper-sorter/com.sunny.paper-sorter.plist", "utf8")).toMatch(/<key>MaterializeDatalessFiles<\/key><true\/>/);
});

it("a paper still being copied in (changed in the last minute) waits for the next run", async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.inbox, "2026-12-09 Ada math homework.pdf"), "%PDF fresh");
  const results = await sortInbox({ root: s.sunny, dataDir: s.dataDir, chartDir: s.chartDir, children: CHILDREN, reader: reader(reading()), homeworkIncomingDir: s.incoming });
  expect(results).toEqual([]);
  expect(fs.readdirSync(s.inbox)).toEqual(["2026-12-09 Ada math homework.pdf"]);
});
