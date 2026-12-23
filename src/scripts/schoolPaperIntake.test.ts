import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { appendEvent } from "../chart/appendEvent";
import { factId } from "../chart/spelling/schemas";
import { answerQuestion, openQuestions } from "./schoolPaperQuestions";
import { doubleCheckedReader } from "./schoolPaperCheck";
import { runPaperIntake, type HomeworkStarter, type IntakeOptions } from "./schoolPaperIntake";
import type { PaperReader, PaperReading } from "./schoolPaperSorter";

// Owner 2026-12-21: a parent drops a scan in the shared folder and her homework starts by itself; Sunny asks only when
// it is unsure. Why a human caught it: he had to tell an AI about every new file, and one week's homework was never
// loaded at all. Why the logs missed it: a paper nobody loads writes nothing. Why the lab missed it: the sorter's tests
// used perfect file names and stopped before a board. All names, papers and dates below are invented.
const NOW = new Date("2030-04-08T20:00:00.000Z"); // a Monday
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-paper-intake-"));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks(); });

const word = (w: string) => ({ n: w, page: 1, prompt: w, response: null, key: w, skill: null, lesson: null, standard: null,
  teacherMark: "unmarked" as const, readerMark: "unclear" as const, points: null, help: [] });
const list = (over: Partial<PaperReading> = {}, words = ["lantern", "napkin", "goblin"]): PaperReading => ({
  readable: true, unreadableReason: null, nameOnPaper: "Ada", teacher: null, title: "Word list", paperDate: null, paperKind: "homework", paperSubject: "spelling",
  pages: [{ page: 1, text: words.join(" ") }], questions: words.map(word), score: null, testDate: null, accommodations: [], dates: [], modelId: "one", ...over });
const math = (prompts: string[], over: Partial<PaperReading> = {}) => list({ paperSubject: "math", title: "Sums", questions: prompts.map((p, i) => ({ ...word(String(i + 1)), prompt: p })), ...over });
const says = (reading: PaperReading | (() => PaperReading)): PaperReader => async () => structuredClone(typeof reading === "function" ? reading() : reading);

function lab(over: Partial<IntakeOptions> = {}) {
  const sunny = path.join(root, "Sunny"), inbox = path.join(sunny, "Sunny Inbox"), dataDir = path.join(root, "SunnyData"), chartDir = path.join(dataDir, "charts");
  fs.mkdirSync(inbox, { recursive: true });
  const sent: string[] = [], started: Array<Parameters<HomeworkStarter>[0]> = [], dates: Array<{ homeworkId: string; testDate: string; by: string }> = [];
  const options: IntakeOptions = {
    root: sunny, dataDir, chartDir, children: ["ada", "bea"], now: NOW, reader: says(list()), homeworkIncomingDir: child => path.join(root, "context", child, "incoming"),
    startHomework: async input => { started.push(input); return { homeworkId: `hw-${input.subject}-new` }; },
    homeworkNow: () => ({}), hasHomework: () => false, kioskQuiet: async () => true,
    setTestDate: (_child, homeworkId, testDate, by) => { dates.push({ homeworkId, testDate, by }); }, send: async text => { sent.push(text); }, ...over };
  const drop = (name: string, body = `%PDF ${name}`) => { const file = path.join(inbox, name); fs.writeFileSync(file, body); const old = new Date(NOW.getTime() - 86_400_000); fs.utimesSync(file, old, old); };
  const rows = (child: string) => { const file = path.join(chartDir, `${child}.db`); if (!fs.existsSync(file)) return [];
    const db = openChart(child, { chartDir, readonly: true }); try { return db.sql.prepare("SELECT type, payload FROM events ORDER BY sequence").all().map((r: any) => ({ type: r.type as string, payload: JSON.parse(r.payload) })); } finally { db.sql.close(); } };
  return { options, sent, started, dates, drop, rows, inbox, sunny, dataDir, chartDir, run: (more: Partial<IntakeOptions> = {}) => runPaperIntake({ ...options, ...more }), questions: () => openQuestions(dataDir) };
}

it("a homework sheet named only with the child and subject starts by itself, with the date from her own paper, and one receipt says so", async () => {
  const s = lab({ reader: says(list({ dates: [{ date: "2030-04-12", what: "Spelling test", subject: "spelling" }] })) });
  s.drop("2030-04-08 ADA spelling .pdf");
  await s.run();
  expect(s.started).toEqual([expect.objectContaining({ childId: "ada", subject: "spelling", testDate: "2030-04-12", words: ["lantern", "napkin", "goblin"] })]);
  expect(fs.existsSync(s.started[0]!.sourceFile)).toBe(true);
  expect(s.sent).toHaveLength(1);
  expect(s.sent[0]).toMatch(/Ada.*spelling.*3 words.*test Fri 4\/12.*this paper/is);
  expect(s.questions()).toEqual([]);
  await s.run();
  expect(s.started).toHaveLength(1);
  expect(s.sent).toHaveLength(1);
});

it("her newsletter gives the date for homework that shows none, and her sister's newsletter never does", async () => {
  const s = lab({ reader: async ({ paper }) => paper.kind === "newsletter"
    ? list({ nameOnPaper: null, paperKind: "newsletter", paperSubject: "unsure", questions: [], dates: [{ date: paper.child === "ada" ? "2030-04-11" : "2030-04-10", what: "Spelling test", subject: "spelling" }] }) : list() });
  s.drop("2030-04-08 Bea newsletter.pdf");
  await s.run();
  s.drop("2030-04-08 Ada spelling.pdf");
  await s.run();
  expect(s.started[0]).toMatchObject({ testDate: null }); // only her sister's date is known
  s.drop("2030-04-08 Ada newsletter.pdf");
  await s.run({ homeworkNow: child => child === "ada" ? { spelling: { homeworkId: "hw-spelling-new", testDate: "2030-04-12", from: "guess" } } : {} });
  expect(s.dates).toEqual([{ homeworkId: "hw-spelling-new", testDate: "2030-04-11", by: "paper" }]);
});

it("no date anywhere starts the board on Sunny's guess and asks for the date; the parent's answer is saved as the parent's", async () => {
  const s = lab();
  s.drop("2030-04-08 Ada spelling.pdf");
  await s.run();
  expect(s.started[0]).toMatchObject({ testDate: null });
  const [q] = s.questions();
  expect(q).toMatchObject({ kind: "test-date", child: "ada", askDate: true });
  answerQuestion(s.dataDir, q!.id, { date: "2030-04-11" });
  await s.run();
  expect(s.dates).toEqual([{ homeworkId: "hw-spelling-new", testDate: "2030-04-11", by: "parent" }]);
  expect(s.questions()).toEqual([]);
});

it("a date a parent gave is never replaced by a paper; Sunny asks", async () => {
  const s = lab({ reader: says(list({ nameOnPaper: null, paperKind: "newsletter", questions: [], dates: [{ date: "2030-04-11", what: "Spelling test", subject: "spelling" }] })),
    homeworkNow: () => ({ spelling: { homeworkId: "hw-old", testDate: "2030-04-12", from: "parent" } }) });
  s.drop("2030-04-08 Ada newsletter.pdf");
  await s.run();
  expect(s.dates).toEqual([]);
  expect(s.questions()[0]).toMatchObject({ kind: "date-changed" });
  answerQuestion(s.dataDir, s.questions()[0]!.id, { option: "yes" });
  await s.run();
  expect(s.dates).toEqual([{ homeworkId: "hw-old", testDate: "2030-04-11", by: "parent" }]);
});

it("two readers that agree need no third; one that disagrees calls the referee, and two matching readings win", async () => {
  const referee = vi.fn(says(list({ modelId: "three" })));
  const input = { files: [], paper: { date: "2030-04-08", child: "ada", subject: "spelling", kind: "homework", label: null, ext: ".pdf" } as never, childNames: ["Ada", "Bea"] };
  const same = await doubleCheckedReader(says(list()), says(list({ modelId: "two" }, ["goblin", "Napkin", "lantern"])), referee)(input);
  expect(same.doubts).toEqual([]);
  expect(referee).not.toHaveBeenCalled();
  const settled = await doubleCheckedReader(says(list({}, ["lantern", "napkln", "goblin"])), says(list({ modelId: "two" })), referee)(input);
  expect(referee).toHaveBeenCalledTimes(1);
  expect(settled.doubts).toEqual([]);
  expect(settled.questions.map(q => q.prompt)).toEqual(["lantern", "napkin", "goblin"]);
});

it("math problems agree by their numbers, not their wording, and a different number is a doubt", async () => {
  const input = { files: [], paper: { date: "2030-04-08", child: "ada", subject: "math", kind: "homework", label: null, ext: ".pdf" } as never, childNames: ["Ada", "Bea"] };
  const third = says(math(["5 + 9"]));
  expect((await doubleCheckedReader(says(math(["Tom has 12 pens in 3 cups."])), says(math(["Tom has 12 pens, 3 cups"])), third)(input)).doubts).toEqual([]);
  expect((await doubleCheckedReader(says(math(["12 pens in 3 cups"])), says(math(["12 pens in 8 cups"])), third)(input)).doubts).toHaveLength(1);
});

// Real papers, 2026-12-21: a reader sometimes lists no problems at all, and two of those "agreed" that a full sheet was
// empty. Finding nothing is not an answer while another reader found something. Splitting a problem in two is not a misread.
it("a reader that found nothing never outvotes one that did, and problems split differently still agree", async () => {
  const input = (subject: string) => ({ files: [], paper: { date: "2030-04-08", child: "ada", subject, kind: "homework", label: null, ext: ".pdf" } as never, childNames: ["Ada", "Bea"] });
  const sheet = ["4 + 9", "6 + 8", "15 - 7", "13 - 5"];
  const found = await doubleCheckedReader(says(math([])), says(math([])), says(math(sheet)))(input("math"));
  expect(found.questions).toHaveLength(4); expect(found.doubts).toEqual([]);
  const split = await doubleCheckedReader(says(math([...sheet, "a) 13", "b) 5"])), says(math(sheet)), async () => { throw new Error("not needed"); })(input("math"));
  expect(split.questions).toHaveLength(6); expect(split.doubts).toEqual([]);
  // A spelling list only one reader could see is asked about: a wrong word would be taught.
  expect((await doubleCheckedReader(says(list({}, [])), says(list({}, [])), says(list()))(input("spelling"))).doubts).toHaveLength(1);
  // A choice sheet with no words on it: everybody finds nothing, and that is the answer.
  expect((await doubleCheckedReader(says(list({}, [])), says(list({}, [])), says(list({}, [])))(input("spelling"))).doubts).toEqual([]);
});

// Real paper, 2026-12-21: two readers saw a test day handwritten on a practice sheet; it was lost because the third called the sheet a test.
it("one reader mistaking a practice sheet for a test does not lose the test day the others read, and a bare \"Test\" on her math sheet is her math test", async () => {
  const dated = math(["4 + 9"], { paperKind: "review", dates: [{ date: "2030-04-12", what: "Test", subject: null }] });
  const s = lab({ reader: doubleCheckedReader(says(math(["4 + 9"], { paperKind: "test" })), says(dated), says(dated)) });
  s.drop("2030-04-08 Ada math.pdf"); await s.run();
  expect(s.started).toEqual([expect.objectContaining({ subject: "math", testDate: "2030-04-12" })]);
});

it("a graded test keeps the fullest reading that has the agreed score, with the teacher's marks", async () => {
  const input = { files: [], paper: { date: "2030-04-08", child: "ada", subject: "math", kind: "test", label: null, ext: ".pdf" } as never, childNames: ["Ada", "Bea"] };
  const graded = (n: number, mark: "right" | "unmarked") => math(Array(n).fill("2 + 2"), { paperKind: "test", score: { points: 3, max: 3 } , questions: Array.from({ length: n }, (_, i) => ({ ...word(String(i + 1)), teacherMark: mark })) });
  const kept = await doubleCheckedReader(says(graded(3, "unmarked")), says(graded(3, "right")), says(graded(0, "right")))(input);
  expect(kept.questions.map(q => q.teacherMark)).toEqual(["right", "right", "right"]);
});

it("a practice sheet that repeats her list but adds words names the new ones", async () => {
  const s = lab({ reader: says(list({}, ["lantern", "napkin", "velvet"])) }); const db = openChart("ada", { chartDir: s.chartDir });
  const assignment = { assignmentId: "hw-spelling-invented", words: ["lantern", "napkin", "goblin"], testDate: null, sourcePhotoHash: "a".repeat(64) };
  appendEvent(db, { event_id: factId("assignment.ingested", assignment), child_id: "ada", type: "assignment.ingested", occurred_at: "2030-04-07T12:00:00.000Z", actor: "system", cites: [], payload: assignment });
  db.sql.close();
  s.drop("2030-04-08 Ada spelling.pdf"); await s.run();
  expect(s.started).toEqual([]);
  expect(s.sent[0]).toMatch(/not on her list: velvet/);
});

it("a second reader that fails is replaced by the third; one reading alone is a doubt", async () => {
  const input = { files: [], paper: { date: "2030-04-08", child: "ada", subject: "spelling", kind: "homework", label: null, ext: ".pdf" } as never, childNames: ["Ada", "Bea"] };
  const down: PaperReader = async () => { throw new Error("provider down"); };
  expect((await doubleCheckedReader(says(list()), down, says(list()))(input)).doubts).toEqual([]);
  expect((await doubleCheckedReader(says(list()), down, down)(input)).doubts).toHaveLength(1);
});

it("readings that never agree write nothing and start nothing until the parent picks one; the pick is what gets filed", async () => {
  const s = lab({ reader: doubleCheckedReader(says(list({}, ["lantern", "napkln"])), says(list({}, ["lantern", "napkin"])), says(list({}, ["lantern"]))) });
  s.drop("2030-04-08 Ada spelling.pdf");
  await s.run();
  expect(s.rows("ada")).toEqual([]);
  expect(s.started).toEqual([]);
  const [q] = s.questions();
  expect(q!.kind).toBe("reading");
  const pick = q!.options.find(o => /^Has "napkin"/.test(o.label))!;
  answerQuestion(s.dataDir, q!.id, { option: pick.id });
  await s.run({ reader: async () => { throw new Error("must not read again"); } });
  expect(s.rows("ada").filter(r => r.type === "paper.question").map(r => r.payload.prompt)).toEqual(["lantern", "napkin"]);
  expect(s.started[0]).toMatchObject({ words: ["lantern", "napkin"] });
  expect(fs.readdirSync(s.inbox)).toEqual([]);
});

// Owner 2026-12-21: many sheets have a blank name line, so the file name is enough, and the message says that is what was used.
it("a paper with no name goes to the child in the file name, and the message says so", async () => {
  const s = lab({ reader: says(list({ nameOnPaper: null })) });
  s.drop("2030-04-08 Ada spelling.pdf");
  await s.run();
  expect(s.questions().filter(q => q.kind === "child")).toEqual([]);
  expect(s.rows("ada")[0]!.payload).toMatchObject({ childFrom: "file_name" });
  expect(s.rows("bea")).toEqual([]);
  expect(s.started[0]).toMatchObject({ childId: "ada" });
  expect(s.sent.join("\n")).toMatch(/no name on it.*file name/i);
});

it("no name is not the same as an unclear name: when any reader saw her sister's name, or no two agree, Sunny still asks", async () => {
  for (const [first, second, third] of [[null, "Bea", null], ["Ada", "Bea", null]] as const) {
    const s = lab({ reader: doubleCheckedReader(says(list({ nameOnPaper: first })), says(list({ nameOnPaper: second })), says(list({ nameOnPaper: third }))) });
    s.drop("2030-04-08 Ada spelling.pdf");
    await s.run();
    expect([...s.rows("ada"), ...s.rows("bea")]).toEqual([]);
    expect(s.started).toEqual([]);
    expect(s.questions()).toEqual([expect.objectContaining({ kind: "child", text: expect.stringMatching(/not sure/i) })]);
    fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root);
  }
});

it("the other child's name on the paper is a question, and nothing is written to either chart before the answer", async () => {
  const s = lab({ reader: says(list({ nameOnPaper: "Bea" })) });
  s.drop("2030-04-08 Ada spelling.pdf");
  await s.run();
  expect([...s.rows("ada"), ...s.rows("bea")]).toEqual([]);
  const [q] = s.questions();
  expect(q!.options.map(o => o.id)).toEqual(["ada", "bea", "neither"]);
  answerQuestion(s.dataDir, q!.id, { option: "bea" });
  await s.run();
  expect(s.rows("ada")).toEqual([]);
  expect(s.rows("bea")[0]!.payload).toMatchObject({ childFrom: "parent_checked" });
  expect(s.started[0]).toMatchObject({ childId: "bea" });
});

it("homework already loaded, the same word list again, a graded test, a practice menu with no words and an old scan never start a board", async () => {
  const loaded = lab({ hasHomework: () => true });
  loaded.drop("2030-04-08 Ada spelling.pdf"); await loaded.run();
  expect(loaded.started).toEqual([]);

  const old = lab(); fs.rmSync(old.inbox, { recursive: true }); fs.mkdirSync(old.inbox, { recursive: true });
  old.drop("2030-03-01 Ada spelling.pdf", "%PDF old"); await old.run();
  expect(old.started).toEqual([]);

  const menu = lab({ reader: says(list({ questions: [] })) });
  menu.drop("2030-04-08 Ada word study menu.pdf", "%PDF menu"); await menu.run();
  expect(menu.started).toEqual([]);

  const test = lab({ reader: says(list({ paperKind: "test", testDate: "2030-04-05", score: { points: 3, max: 3 } })) });
  test.drop("2030-04-08 Ada spelling test.pdf", "%PDF test"); await test.run();
  expect(test.started).toEqual([]);

  const again = lab(); const db = openChart("ada", { chartDir: again.chartDir });
  const assignment = { assignmentId: "hw-spelling-invented", words: ["lantern", "napkin", "goblin"], testDate: null, sourcePhotoHash: "a".repeat(64) };
  if (!db.sql.prepare("SELECT 1 FROM events WHERE type='assignment.ingested'").get()) appendEvent(db, { event_id: factId("assignment.ingested", assignment), child_id: "ada", type: "assignment.ingested", occurred_at: "2030-04-07T12:00:00.000Z", actor: "system", cites: [], payload: assignment });
  db.sql.close();
  again.drop("2030-04-08 Ada spelling.pdf", "%PDF again"); await again.run();
  expect(again.started).toEqual([]);
});

it("\"math test review\" is a review, never a graded test", async () => {
  const s = lab({ reader: says(math(["7 + 6", "9 + 8"], { paperKind: "review" })) });
  s.drop("2030-04-08 Ada math test review.pdf");
  await s.run();
  expect(s.rows("ada").some(r => r.type === "graded_test.recorded")).toBe(false);
  expect(s.started).toEqual([expect.objectContaining({ subject: "math" })]);
});

it("a second paper while her test in that subject is still ahead asks before replacing her homework", async () => {
  const s = lab({ homeworkNow: () => ({ spelling: { homeworkId: "hw-current", testDate: "2030-04-12", from: "paper" } }) });
  s.drop("2030-04-08 Ada spelling.pdf");
  await s.run();
  expect(s.started).toEqual([]);
  expect(s.rows("ada").length).toBeGreaterThan(0);
  expect(s.questions()[0]).toMatchObject({ kind: "replace" });
  answerQuestion(s.dataDir, s.questions()[0]!.id, { option: "yes" });
  await s.run();
  expect(s.started).toHaveLength(1);
});

it("a start waits while a child is using the kiosk, and a start that keeps failing stops after three tries and says so", async () => {
  const s = lab({ kioskQuiet: async () => false });
  s.drop("2030-04-08 Ada spelling.pdf");
  await s.run();
  expect(s.started).toEqual([]);
  let calls = 0;
  const broken: HomeworkStarter = async () => { calls += 1; throw new Error("provider down"); };
  for (let i = 0; i < 5; i += 1) await s.run({ kioskQuiet: async () => true, startHomework: broken });
  expect(calls).toBe(3);
  expect(s.sent.filter(text => /could not start/i.test(text))).toHaveLength(1);
});

it("after twenty papers with no correction receipts become one evening message; a reported mistake brings them back; questions always go out at once", async () => {
  const s = lab();
  fs.mkdirSync(s.dataDir, { recursive: true });
  fs.writeFileSync(path.join(s.dataDir, "paper-trust.json"), JSON.stringify({ clean: 20 }));
  const dated = says(list({ dates: [{ date: "2030-04-12", what: "Spelling test", subject: "spelling" }] }));
  s.drop("2030-04-08 Ada spelling.pdf");
  await s.run({ reader: dated, now: new Date(2030, 3, 8, 12) });
  expect(s.sent).toEqual([]);
  await s.run({ now: new Date(2030, 3, 8, 19, 30) });
  expect(s.sent).toHaveLength(1);
  const { reportMistake } = await import("./schoolPaperQuestions");
  reportMistake(s.dataDir, "wrong word");
  s.drop("2030-04-08 Bea spelling.pdf", "%PDF bea");
  await s.run({ reader: says(list({ nameOnPaper: "Bea", dates: [{ date: "2030-04-12", what: "Spelling test", subject: "spelling" }] }, ["velvet", "magnet"])) });
  expect(s.sent).toHaveLength(2);
});

it("a message that cannot be sent is kept and sent on the next run", async () => {
  const s = lab({ reader: says(list({ dates: [{ date: "2030-04-12", what: "Spelling test", subject: "spelling" }] })) });
  s.drop("2030-04-08 Ada spelling.pdf");
  await s.run({ send: async () => { throw new Error("offline"); } });
  await s.run();
  expect(s.sent).toHaveLength(1);
});

it("a dry run asks nothing, starts nothing and sends nothing", async () => {
  const s = lab();
  s.drop("2030-04-08 Ada spelling.pdf");
  const { results } = await s.run({ dryRun: true });
  expect(results[0]).toMatchObject({ outcome: "would-file" });
  expect(s.started).toEqual([]); expect(s.sent).toEqual([]); expect(fs.existsSync(s.dataDir)).toBe(false);
});

// 2026-12-23, first scheduled run on the kiosk: launchd gives a bare PATH, and `status` is read-only in zsh, so nothing ran and the log blamed neither.
it.skipIf(!fs.existsSync("/bin/zsh"))("the scheduled runner finds Homebrew's tools from a bare environment and logs a failed run with its code", () => {
  const script = path.join(process.cwd(), "scripts/paper-sorter/run-sorter.sh"), repo = path.join(root, "repo"), home = path.join(root, "home"), bin = path.join(root, "bin");
  for (const dir of [repo, home, bin]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(bin, "npx"), "#!/bin/sh\necho ran \"$@\"\nexit 3\n", { mode: 0o755 });
  const run = spawnSync("/bin/zsh", ["-f", script], { env: { HOME: home, SUNNY_REPO: repo, SUNNY_TOOLS: bin, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
  expect(run.stderr).toBe("");
  expect(run.status).toBe(3);
  const logs = path.join(home, "SunnyData", "paper-sorter-logs"), log = fs.readFileSync(path.join(logs, fs.readdirSync(logs)[0]!), "utf8");
  expect(log).toMatch(/ran tsx src\/scripts\/schoolPaperIntake\.ts/);
  expect(log).toMatch(/\[failed\] exit=3/);
});
