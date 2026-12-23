/**
 * The school-paper sorter (owner, 2026-12-08). A parent drops a scanned paper into "Sunny Inbox", named
 * `YYYY-MM-DD <Child> <subject> <kind>` (the date she scanned it). Sunny reads it with a vision model, checks that the
 * name written on the paper is that child, backs up her chart, keeps the original by fingerprint, writes the document,
 * every page's text and every question with its skill codes into her chart, hands homework to the existing intake's
 * own inbox, and moves the paper into "Sunny Library". Anything unclear is moved to "Needs a look" with one sentence.
 * Never guesses the child, never deletes, and re-running the same paper writes nothing new.
 *
 *   npx tsx src/scripts/schoolPaperSorter.ts                 sort the inbox once (launchd runs this)
 *   npx tsx src/scripts/schoolPaperSorter.ts --dry-run       read and report, write nothing
 *   npx tsx src/scripts/schoolPaperSorter.ts --library --dry-run [--notes=<file.json>] [--only=<substring>]
 *                                                            backfill: the papers already in "Sunny Library", records only
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openChart, type ChartDatabase } from "../chart/db";
import { appendEvent } from "../chart/appendEvent";
import { decodeRow } from "../chart/exportEvents";
import { factId, type FactType } from "../chart/spelling/schemas";
import type { EventInput } from "../chart/eventTypes";
import { recordGradedTest, type Transcription } from "./recordGradedTest";
import { resolveChildContextDir } from "../utils/contextRoot";
import type { Doubt } from "./schoolPaperCheck";
import { readJson, writeJson } from "./schoolPaperQuestions";

export const SUBJECTS = ["math", "spelling", "reading", "writing"] as const;
/** In this order: a "test review" is a review, not a graded test. */
const KINDS: Array<[string, PaperKind]> = [["report card", "report card"], ["newsletter", "newsletter"], ["conference", "conference"], ["iep", "iep"],
  ["homework", "homework"], ["review", "review"], ["test", "test"], ["quiz", "test"], ["other", "other"]];
export type PaperKind = "homework" | "test" | "review" | "newsletter" | "report card" | "conference" | "iep" | "other";
export type PaperName = { date: string; child: string; subject: (typeof SUBJECTS)[number] | null; kind: PaperKind; label: string | null; ext: string | null;
  /** The name does not say what kind of paper it is; the paper itself does. */
  open?: boolean };
const PAPER_EXTENSIONS = new Set([".pdf", ".jpg", ".jpeg", ".png", ".heic", ".webp"]);
const SETTLE_MS = 60_000;

export type Mark = "right" | "wrong" | "partial" | "unmarked";
export type PaperReading = {
  readable: boolean; unreadableReason: string | null; nameOnPaper: string | null; teacher: string | null; title: string | null; paperDate: string | null;
  /** source: what read the page (an OCR engine or a model id); missing means the reading model. */
  pages: Array<{ page: number; text: string; source?: string }>;
  questions: Array<{ n: string; page: number | null; prompt: string | null; response: string | null; key: string | null; skill: string | null;
    lesson: string | null; standard: string | null; teacherMark: Mark; readerMark: "right" | "wrong" | "partial" | "unclear"; points: number | null;
    help: Array<{ kind: "prompted" | "told_to_redo" | "visual" | "reminders" | "broke_into_steps" | "read_aloud" | "other"; text: string }> }>;
  score: { points: number; max: number } | null; testDate: string | null; accommodations: string[];
  dates: Array<{ date: string; what: string; subject: string | null }>;
  modelId: string;
  /** What the page itself looks like, whatever the file is called. */
  paperKind?: PaperKind | "unsure"; paperSubject?: (typeof SUBJECTS)[number] | "unsure";
  /** The readers did not settle whose name is on it; not the same as no name. */
  nameUnclear?: boolean;
  /** Where the readers could not agree (schoolPaperCheck.ts). A paper with a doubt is not filed until a parent picks. */
  doubts?: Doubt[];
};
export type PaperReader = (input: { files: string[]; paper: PaperName; childNames: string[] }) => Promise<PaperReading>;
export type PlannedRow = { type: FactType; payload: Record<string, unknown> };
/** A paper only a parent can settle: whose it is, or which reading is right. */
export type PaperAsk = { why: "child" | "reading"; text: string; paper: PaperName; reading: PaperReading; childFrom?: ChildFrom };
export type SortResult = { item: string; outcome: "filed" | "would-file" | "needs-a-look" | "already-recorded" | "waiting"; ask?: PaperAsk; parkedAt?: string; paper?: PaperName; reading?: PaperReading; keptAt?: string; child?: string; reason?: string;
  note?: string; documentId?: string; rows?: PlannedRow[]; homeworkHandoff?: string };
export type SortOptions = {
  root: string; dataDir: string; chartDir?: string; children: string[]; reader: PaperReader; dryRun?: boolean; now?: Date;
  /** "inbox" files new papers; "library" records papers already in Sunny Library, in place, records only. */
  source?: "inbox" | "library";
  homeworkIncomingDir?: (childId: string) => string;
  /** A parent's note for a paper, by file name (backfill only). */
  notes?: Record<string, string>;
  only?: string;
  /** Papers a parent just settled: filed from where they wait, with the reading already made. */
  answered?: Array<{ item: string; paper: PaperName; reading: PaperReading; childFrom: ChildFrom }>;
};

const log = (action: string, result: string, detail: string) => console.log(` 🎮 [paper-sorter] [${action}] [${result}] ${detail}`);
const display = (child: string) => child.charAt(0).toUpperCase() + child.slice(1);
const realDate = (value: string) => { const time = Date.parse(`${value}T00:00:00.000Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value; };

/** Any name with one child in it (owner 2026-12-21). It never guesses the child; what else the name leaves out, the paper says.
 * `lenient` (backfill only): a subject with no kind, as some older library names have, is "other". */
export function parsePaperName(name: string, children: string[], lenient = false, scanDay?: string): PaperName | { error: string } {
  const rawExt = path.extname(name).toLowerCase();
  const ext = PAPER_EXTENSIONS.has(rawExt) ? rawExt : null;
  const stem = (ext ? name.slice(0, -ext.length) : name).trim();
  const written = stem.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  if (written && !realDate(written)) return { error: `The date "${written}" in the file name is not a real date.` };
  const date = written ?? scanDay;
  let words = stem.replace(written ?? "", " ").split(/[\s_]+/).filter(Boolean);
  const plain = (word: string) => word.toLowerCase().replace(/['’]s$/, "").replace(/[^a-z]/g, "");
  const named = children.filter(id => words.some(word => plain(word) === id.toLowerCase()));
  if (!date || named.length !== 1) return { error: `The file name needs one child's name (${children.map(display).join(" or ")}), like "2026-12-09 ${display(children[0] ?? "Child")} math homework".` };
  const child = named[0]!;
  words = words.filter(word => plain(word) !== child.toLowerCase());
  const subject = SUBJECTS.find(s => words.some(word => plain(word) === s)) ?? null;
  if (subject) words.splice(words.findIndex(word => plain(word) === subject), 1);
  const found = KINDS.find(([kind]) => ` ${words.join(" ").toLowerCase()} `.includes(` ${kind} `));
  const label = (found ? ` ${words.join(" ")} `.replace(new RegExp(` ${found[0]} `, "i"), " ") : words.join(" ")).trim().replace(/\s+/g, " ") || null;
  return { date, child, subject, kind: found ? found[1] : "other", label, ext, ...(!found && !lenient ? { open: true } : {}) };
}
/** What the name left out, from the paper. A "test" nobody marked that reads as something else is what it reads as. */
function settle(paper: PaperName, reading: PaperReading): PaperName {
  const { open, ...named } = paper;
  const saw = reading.paperKind && reading.paperKind !== "unsure" ? reading.paperKind : null;
  const unmarked = !reading.score && reading.questions.every(q => q.teacherMark === "unmarked");
  const kind = saw && (open || (paper.kind === "test" && saw !== "test" && unmarked)) ? saw : paper.kind;
  const subject = paper.subject ?? (reading.paperSubject && reading.paperSubject !== "unsure" && !["newsletter", "report card", "conference", "iep"].includes(kind) ? reading.paperSubject : null);
  if (kind !== paper.kind || subject !== paper.subject) log("kind", "from-paper", `child=${paper.child} kind=${kind} subject=${subject ?? "none"}`);
  return { ...named, kind, subject };
}

export function libraryFolder(paper: PaperName): string {
  if (paper.kind === "newsletter") return "School news";
  if (paper.kind === "report card" || paper.kind === "conference" || paper.kind === "iep") return "Report cards and conferences";
  if (paper.subject === "math") return "Math";
  if (paper.subject === "spelling") return "Spelling";
  if (paper.subject === "reading" || paper.subject === "writing") return "Reading and writing";
  return "Other";
}
function canonicalName(paper: PaperName): string {
  const kindWord = paper.kind === "test" ? "test" : paper.kind === "iep" ? "IEP" : paper.kind;
  const parts = [paper.date, display(paper.child), paper.subject, paper.kind === "other" && paper.label && paper.subject ? null : kindWord, paper.label];
  return `${parts.filter(Boolean).join(" ")}${paper.ext ?? ""}`;
}
const documentKind = (kind: PaperKind) => ({ homework: "homework", test: "graded_test", review: "other", newsletter: "newsletter", "report card": "report_card",
  conference: "conference", iep: "iep", other: "other" } as const)[kind];

/** The folder that holds Sunny Inbox. `SUNNY_PAPERS_ROOT` wins; then the inbox a parent shared at the top of Google Drive; then Google Drive for Desktop's `My Drive/Sunny`; then `~/Desktop/Sunny`. */
export function resolveSunnyRoot(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  if (env.SUNNY_PAPERS_ROOT?.trim()) return env.SUNNY_PAPERS_ROOT.trim();
  const cloud = path.join(home, "Library", "CloudStorage");
  if (fs.existsSync(cloud)) for (const name of fs.readdirSync(cloud).filter(n => n.startsWith("GoogleDrive-")).sort()) {
    const drive = path.join(cloud, name, "My Drive");
    if (fs.existsSync(path.join(drive, "Sunny Inbox"))) return drive;
    if (fs.existsSync(path.join(drive, "Sunny"))) return path.join(drive, "Sunny");
  }
  return path.join(home, "Desktop", "Sunny");
}

function sha256(bytes: Buffer | string) { return crypto.createHash("sha256").update(bytes).digest("hex"); }
function paperFiles(item: string): string[] {
  if (!fs.statSync(item).isDirectory()) return [item];
  return fs.readdirSync(item).filter(n => !n.startsWith(".") && PAPER_EXTENSIONS.has(path.extname(n).toLowerCase())).sort().map(n => path.join(item, n));
}
/** What a file is by its first bytes, for a scan saved without its ending. Throws when it cannot be opened. */
function endingOf(file: string): string | null {
  const head = Buffer.alloc(12), fd = fs.openSync(file, "r");
  try { fs.readSync(fd, head, 0, 12, 0); } finally { fs.closeSync(fd); }
  if (head.toString("latin1", 0, 4) === "%PDF") return ".pdf";
  if (head[0] === 0xff && head[1] === 0xd8) return ".jpg";
  if (head.toString("latin1", 1, 4) === "PNG") return ".png";
  return /^ftyp(heic|heix|mif1)$/.test(head.toString("latin1", 4, 12)) ? ".heic" : null;
}
function newestChange(item: string): number {
  const stat = fs.statSync(item);
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(stat.mtimeMs, ...fs.readdirSync(item).map(n => fs.statSync(path.join(item, n)).mtimeMs));
}
/** One fingerprint per paper: the file's bytes, or for a folder of photos the list of its photos' fingerprints. */
function fingerprint(item: string, files: string[]): { hash: string; manifest: string | null } {
  if (!fs.statSync(item).isDirectory()) return { hash: sha256(fs.readFileSync(item)), manifest: null };
  const manifest = JSON.stringify({ photos: files.map(file => ({ name: path.basename(file), sha256: sha256(fs.readFileSync(file)) })) });
  return { hash: sha256(manifest), manifest };
}
function freePath(target: string): string {
  if (!fs.existsSync(target)) return target;
  const ext = fs.existsSync(target) && fs.statSync(target).isDirectory() ? "" : path.extname(target);
  const base = target.slice(0, target.length - ext.length);
  for (let n = 2; n < 1000; n++) if (!fs.existsSync(`${base} (${n})${ext}`)) return `${base} (${n})${ext}`;
  throw new Error(`no_free_name:${target}`);
}
/** A move, never a delete: rename, or copy then remove the source when the folders are on different disks. */
function moveInto(item: string, folder: string, name = path.basename(item)): string {
  fs.mkdirSync(folder, { recursive: true });
  const target = freePath(path.join(folder, name));
  try { fs.renameSync(item, target); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    fs.cpSync(item, target, { recursive: true, errorOnExist: true, preserveTimestamps: true });
    fs.rmSync(item, { recursive: true });
  }
  return target;
}

export function readEvents(chartDir: string | undefined, child: string): Array<{ event_id: string; type: string; payload: any; sequence: number }> {
  try {
    const db = openChart(child, { ...(chartDir ? { chartDir } : {}), readonly: true });
    try { return db.sql.prepare("SELECT * FROM events ORDER BY sequence").all().map(decodeRow) as never; } finally { db.sql.close(); }
  } catch (error) {
    if (/SQLITE_CANTOPEN|unable to open|does not exist/i.test(String(error))) return [];
    throw error;
  }
}

/** Tests recorded before the sorter: chart rows, and the older graded-upload files on Saori. Matched by content. */
function knownTests(dataDir: string, events: ReturnType<typeof readEvents>, child: string) {
  const known: Array<{ id: string; subject: string; title: string; date: string | null }> = [];
  for (const e of events) {
    if (e.type === "graded_test.recorded") known.push({ id: e.payload.testId, subject: e.payload.subject, title: e.payload.title, date: e.payload.testDate });
    if (e.type === "school_test.recorded") known.push({ id: e.payload.assignmentId, subject: "spelling", title: "spelling test", date: e.payload.testDate });
  }
  for (const dir of [path.join(dataDir, "graded-uploads"), path.join(dataDir, "graded"), dataDir]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).filter(n => n.startsWith(`${child}-`) && n.endsWith(".json"))) {
      try {
        const body = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
        const subject = SUBJECTS.find(s => name.includes(s)) ?? (typeof body.subject === "string" ? body.subject : null);
        const date = (typeof body.testDate === "string" && body.testDate) || name.match(/\d{4}-\d{2}-\d{2}/)?.[0] || null;
        if (subject) known.push({ id: name, subject, title: typeof body.title === "string" ? body.title : name, date });
      } catch { /* not a record file */ }
    }
  }
  return known;
}
const chapterOf = (title: string | null) => title?.match(/\b(?:chapter|ch\.?|unit)(?:\s+(?:test|quiz))?\s*(\d+)/i)?.[1] ?? null;
const testWord = (title: string | null) => /quiz/i.test(title ?? "") ? "quiz" : "test";
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

type Plan = { child: string; paper: PaperName; reading: PaperReading; hash: string; documentId: string; fileName: string; note: string | null;
  testMatch: string | null; assignmentId: string | null; rows: PlannedRow[]; dateChanges: Array<{ what: string; from: string; to: string }> };

function plan(paper: PaperName, reading: PaperReading, hash: string, fileName: string, events: ReturnType<typeof readEvents>, dataDir: string, parentNote: string | null, childFrom: ChildFrom): Plan {
  const child = paper.child;
  const documentId = `${child}-${paper.subject ?? paper.kind.replace(/\s+/g, "-")}-${paper.kind.replace(/\s+/g, "-")}-${paper.date}-${hash.slice(0, 8)}`;
  const modelId = reading.modelId;
  const document: Record<string, unknown> = { documentId, kind: documentKind(paper.kind), subject: paper.subject, documentDate: reading.paperDate,
    author: reading.teacher, fileHash: hash, fileName, keptAt: "", pages: Math.max(1, reading.pages.length), childFrom, ...(parentNote ? { parentNote } : {}) };
  const rows: PlannedRow[] = [{ type: "document.ingested", payload: document }];
  for (const page of reading.pages) rows.push({ type: "document.page_read", payload: { documentId, fileHash: hash, page: page.page, text: page.text, modelId: page.source ?? modelId } });
  let testMatch: string | null = null, assignmentId: string | null = null;
  if (paper.kind === "test") {
    const testDate = reading.testDate ?? reading.paperDate ?? paper.date;
    if (paper.subject === "spelling") {
      const words = new Set(reading.questions.map(q => (q.key ?? q.prompt ?? "").trim().toLowerCase()).filter(Boolean));
      let best = 0;
      for (const e of events.filter(e => e.type === "assignment.ingested")) {
        const overlap = (e.payload.words as string[]).filter(w => words.has(w)).length;
        if (overlap > best && overlap >= Math.ceil(words.size / 2)) { best = overlap; assignmentId = e.payload.assignmentId; }
      }
    }
    // Content first: a spelling list that already has its school test; then the same date, or the same chapter and
    // quiz/test. With no date on the paper only the scan date is known, and a test is taken before it is scanned.
    const sameList = assignmentId ? events.find(e => (e.type === "school_test.recorded" || e.type === "graded_test.recorded") && e.payload.assignmentId === assignmentId) : undefined;
    const nearDate = (known: string) => reading.testDate ? daysApart(known, testDate) <= 3 : Date.parse(known) <= Date.parse(paper.date) && daysApart(known, paper.date) <= 10;
    const match = sameList ? { id: String(sameList.payload.testId ?? sameList.payload.assignmentId) } : knownTests(dataDir, events, child).find(k => k.subject === paper.subject && (
      (k.date && nearDate(k.date)) || (chapterOf(k.title) && chapterOf(k.title) === chapterOf(reading.title) && testWord(k.title) === testWord(reading.title))));
    testMatch = match?.id ?? null;
    if (!testMatch) {
      rows.push({ type: "graded_test.recorded", payload: { testId: documentId, assignmentId, subject: paper.subject ?? "other", title: reading.title ?? `${paper.subject ?? ""} test`.trim(),
        testDate, documentId, score: reading.score ? { ...reading.score, markedBy: "teacher" } : null, accommodations: reading.accommodations,
        items: reading.questions.map(q => ({ n: q.n, skill: q.skill, prompt: q.prompt, points: q.points, response: q.response, key: q.key, teacherMark: q.teacherMark,
          lesson: q.lesson, standard: q.standard, help: q.help, ownWork: q.help.length === 0 })) } });
      for (const q of reading.questions) if (q.readerMark !== q.teacherMark)
        rows.push({ type: "paper.read", payload: { testId: documentId, item: q.n, readerMark: q.readerMark, teacherMark: q.teacherMark, disagrees: true,
          reason: `AI reading of the paper (${q.response ?? "no answer read"})`, modelId } });
    }
  } else {
    for (const q of reading.questions) rows.push({ type: "paper.question", payload: { documentId, n: q.n, page: q.page, prompt: q.prompt, response: q.response, key: q.key,
      skill: q.skill, lesson: q.lesson, standard: q.standard, readerMark: q.readerMark, modelId } });
  }
  const dateChanges: Plan["dateChanges"] = [];
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  for (const d of reading.dates) {
    rows.push({ type: "school.date_noted", payload: { documentId, date: d.date, what: d.what, subject: d.subject, modelId } });
    const earlier = events.filter(e => e.type === "school.date_noted" && norm(e.payload.what) === norm(d.what)).at(-1);
    if (earlier && earlier.payload.date !== d.date) dateChanges.push({ what: d.what, from: earlier.payload.date, to: d.date });
  }
  const note = testMatch ? `This test is already in her record as ${testMatch}; the paper and its text are kept, the test is not recorded twice.` : null;
  return { child, paper, reading, hash, documentId, fileName, note, testMatch, assignmentId, rows, dateChanges };
}

/** Defensive clean-up of what the reader wrote: codes that are not codes become null, repeated question numbers keep the first. */
function tidy(reading: PaperReading, scanDate: string): PaperReading {
  const seen = new Set<string>();
  const questions = reading.questions.filter(q => q.n?.trim() && !seen.has(q.n) && seen.add(q.n)).map(q => ({ ...q, n: q.n.trim(),
    lesson: q.lesson && /^\d{1,2}\.\d{1,2}$/.test(q.lesson.trim()) ? q.lesson.trim() : null, standard: q.standard?.trim() || null, skill: q.skill?.trim() || null,
    page: Number.isInteger(q.page) && (q.page as number) >= 1 ? q.page : null, points: typeof q.points === "number" && q.points >= 0 ? q.points : null,
    help: (q.help ?? []).filter(h => h.text?.trim()) }));
  const pages = reading.pages.filter(p => Number.isInteger(p.page) && p.page >= 1 && p.page <= 500);
  // A school paper announces dates within its school year, and papers rarely write the year: code sets it to the same
  // month and day nearest the scan day (the reader guessed past years). A date that cannot be placed is left out.
  const seenDates = new Set<string>();
  const dates = reading.dates.flatMap(d => {
    const year = Number(scanDate.slice(0, 4));
    const placed = realDate(d.date) && d.what?.trim() ? [year - 1, year, year + 1].map(y => `${y}${d.date.slice(4)}`).filter(realDate)
      .sort((a, b) => daysApart(a, scanDate) - daysApart(b, scanDate))[0] : undefined;
    if (!placed || daysApart(placed, scanDate) > 200) { log("date-dropped", "logged", `scan=${scanDate} date=${d.date} what=${JSON.stringify(d.what)}`); return []; }
    if (placed !== d.date) log("date-year-set", "logged", `scan=${scanDate} from=${d.date} to=${placed} what=${JSON.stringify(d.what)}`);
    const what = d.what.trim(), key = `${placed}|${what.toLowerCase()}`;
    if (seenDates.has(key)) return [];
    seenDates.add(key);
    return [{ date: placed, what, subject: d.subject?.trim() || null }];
  });
  const score = reading.score && reading.score.max > 0 && reading.score.points >= 0 && reading.score.points <= reading.score.max ? reading.score : null;
  return { ...reading, questions, pages, dates, score, testDate: reading.testDate && realDate(reading.testDate) ? reading.testDate : null,
    paperDate: reading.paperDate && realDate(reading.paperDate) ? reading.paperDate : null, accommodations: reading.accommodations.filter(a => a?.trim()) };
}

export const localDay = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
/** An unreachable reader is retried for a day of runs, then the paper is parked like any other failure. */
function firstTries(opts: SortOptions, hash: string): boolean {
  if (opts.dryRun) return false;
  const file = path.join(opts.dataDir, "paper-read-tries.json");
  const tries = readJson<Record<string, number>>(file, {});
  tries[hash] = (tries[hash] ?? 0) + 1;
  writeJson(file, tries);
  return tries[hash]! <= 288;
}

export const CHECKED_FOLDER = "Checked by parent";
export type ChildFrom = "name_on_paper" | "parent_checked" | "file_name";
/** Never guess the child: a name on the paper must be hers and not her sister's. A paper with no name is hers when the
 * file name says so (owner 2026-12-21); one whose name is unclear waits for a parent. */
function whoseIs(paper: PaperName, reading: PaperReading, children: string[], parentChecked: boolean): { problem: string; ask?: true } | { childFrom: ChildFrom } {
  if (!reading.readable) return { problem: `Sunny could not read this paper${reading.unreadableReason ? `: ${reading.unreadableReason.replace(/\.$/, "")}` : ""}.` };
  const written = reading.nameOnPaper?.trim();
  if (!written) {
    if (parentChecked) return { childFrom: "parent_checked" };
    if (!reading.nameUnclear || paper.kind === "newsletter") return { childFrom: "file_name" };
    return { problem: `Sunny is not sure whose name is on this paper; if it is ${display(paper.child)}'s, move it into the "${CHECKED_FOLDER}" folder.`, ask: true };
  }
  const words = written.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const others = children.filter(c => c !== paper.child && words.includes(c.toLowerCase()));
  if (others.length || !words.includes(paper.child.toLowerCase()))
    return { problem: `The name written on the paper is "${written}", but the file name says ${display(paper.child)}.`, ask: true };
  return { childFrom: "name_on_paper" };
}

function dayFile(dataDir: string, now: Date) { return path.join(dataDir, "daily-summary", `${now.toISOString().slice(0, 10)}.txt`); }
export function appendLine(file: string, line: string) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, `${line}\n`); }

function backupChart(chartDir: string | undefined, dataDir: string, child: string, now: Date): string | null {
  const db = openChart(child, chartDir ? { chartDir } : {});
  try {
    const dir = path.join(dataDir, "backups");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const target = path.join(dir, `paper-sorter-${child}-${now.toISOString().replace(/[:.]/g, "-")}.db`);
    if (!fs.existsSync(target)) db.sql.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    log("backup", "ok", `child=${child} to=${target}`);
    return target;
  } finally { db.sql.close(); }
}

/** Write the plan into her chart. A test goes through recordGradedTest, the one path for graded tests. */
function write(p: Plan, item: string, files: string[], manifest: string | null, opts: SortOptions): string {
  const archiveDir = path.join(opts.dataDir, "documents", p.child);
  fs.mkdirSync(archiveDir, { recursive: true, mode: 0o700 });
  let original = item;
  if (manifest) {
    for (const file of files) {
      const kept = path.join(archiveDir, `${sha256(fs.readFileSync(file))}${path.extname(file).toLowerCase()}`);
      if (!fs.existsSync(kept)) fs.copyFileSync(file, kept, fs.constants.COPYFILE_EXCL);
    }
    original = path.join(archiveDir, `${p.hash}.json`);
    if (!fs.existsSync(original)) fs.writeFileSync(original, manifest, { flag: "wx" });
  }
  const keptAt = path.join(archiveDir, `${p.hash}${manifest ? ".json" : path.extname(item).toLowerCase()}`);
  const occurred = `${p.paper.date}T17:00:00.000Z`;
  const docPayload = { ...p.rows[0]!.payload, keptAt };
  const test = p.rows.find(r => r.type === "graded_test.recorded");
  let documentEventId: string;
  if (test) {
    const t = test.payload as Transcription["test"];
    const result = recordGradedTest({ childId: p.child, originalFile: original, fileName: p.fileName, transcription: {
      document: docPayload as unknown as Transcription["document"], test: t,
      readings: p.rows.filter(r => r.type === "paper.read").map(r => ({ item: String(r.payload.item), readerMark: String(r.payload.readerMark), reason: String(r.payload.reason), modelId: String(r.payload.modelId) })),
    } }, { ...(opts.chartDir ? { chartDir: opts.chartDir } : {}), archiveDir: path.join(opts.dataDir, "documents") });
    documentEventId = result.documentEventId;
  } else {
    if (!manifest && !fs.existsSync(keptAt)) fs.copyFileSync(item, keptAt, fs.constants.COPYFILE_EXCL);
    documentEventId = "";
  }
  const db: ChartDatabase = openChart(p.child, opts.chartDir ? { chartDir: opts.chartDir } : {});
  try {
    const row = (type: FactType, payload: Record<string, unknown>, cites: string[], actor: EventInput["actor"]): EventInput =>
      ({ event_id: factId(type, payload), child_id: p.child, type, occurred_at: occurred, actor, cites, payload });
    db.sql.transaction(() => {
      if (!test) documentEventId = appendEvent(db, row("document.ingested", docPayload, [], "parent")).event_id;
      for (const r of p.rows) if (r.type === "document.page_read" || r.type === "paper.question" || r.type === "school.date_noted")
        appendEvent(db, row(r.type, r.payload, [documentEventId], "system"));
    })();
  } finally { db.sql.close(); }
  return keptAt;
}

function summaryLine(p: Plan): string {
  const who = `${display(p.child)}'s`;
  const what = p.paper.kind === "newsletter" ? "newsletter" : `${p.paper.subject ? `${p.paper.subject} ` : ""}${p.paper.kind}`;
  const questions = p.reading.questions.length;
  const lessons = [...new Set(p.reading.questions.map(q => q.lesson).filter(Boolean))].sort();
  const parts = [`${who} ${what} (scanned ${p.paper.date}) is filed`];
  if (questions) parts.push(`${questions} question${questions === 1 ? "" : "s"}${lessons.length ? `, lessons ${lessons.join(", ")}` : ""}`);
  if (p.paper.kind === "test" && !p.testMatch && p.reading.score) parts.push(`teacher's score ${p.reading.score.points} of ${p.reading.score.max}`);
  let line = `${parts.join(": ")}.`;
  if (p.note) line += ` ${p.note}`;
  for (const d of p.reading.dates) line += ` Date noted: ${d.what} on ${d.date}.`;
  for (const c of p.dateChanges) line += ` The ${c.what} date changed from ${c.from} to ${c.to}.`;
  return line;
}

export async function sortInbox(opts: SortOptions): Promise<SortResult[]> {
  const now = opts.now ?? new Date();
  const source = opts.source ?? "inbox";
  const inbox = path.join(opts.root, "Sunny Inbox");
  // At the top of a parent's Drive, everything stays inside the one folder they shared.
  const home = path.basename(opts.root) === "My Drive" ? inbox : opts.root;
  const parked = path.join(home, "Needs a look");
  const checkedDir = path.join(home, CHECKED_FOLDER);
  const library = path.join(home, "Sunny Library");
  const ours = new Set([parked, checkedDir, library]);
  const results: SortResult[] = [];
  const items: string[] = [];
  if (opts.answered) items.push(...opts.answered.map(a => a.item));
  else if (source === "inbox") {
    for (const dir of [inbox, checkedDir]) if (fs.existsSync(dir)) items.push(...fs.readdirSync(dir).filter(n => !n.startsWith(".")).sort().map(n => path.join(dir, n)).filter(p => !ours.has(p)));
  } else if (fs.existsSync(library)) {
    for (const child of fs.readdirSync(library).filter(n => !n.startsWith(".")).sort()) for (const folder of fs.readdirSync(path.join(library, child)).filter(n => !n.startsWith(".")).sort()) {
      const dir = path.join(library, child, folder);
      if (fs.statSync(dir).isDirectory()) items.push(...fs.readdirSync(dir).filter(n => !n.startsWith(".")).sort().map(n => path.join(dir, n)));
    }
  }
  const backedUp = new Set<string>();
  for (let item of items.filter(i => !opts.only || path.basename(i).includes(opts.only))) {
    let name = path.basename(item);
    const settled = opts.answered?.find(a => a.item === item);
    if (!settled && now.getTime() - newestChange(item) < SETTLE_MS) { log("wait", "copying", `item=${JSON.stringify(name)}`); continue; }
    if (source === "inbox" && !opts.dryRun && !settled) try {
      // Opening a cloud paper downloads it. Not here yet (offline, or refused): it waits in the inbox and the next run tries again.
      const [ending] = paperFiles(item).map(endingOf);
      if (ending && fs.statSync(item).isFile() && !PAPER_EXTENSIONS.has(path.extname(name).toLowerCase())) {
        item = moveInto(item, path.dirname(item), `${name.trim()}${ending}`);
        log("ending", "added", `item=${JSON.stringify(name)} now=${JSON.stringify(path.basename(item))}`); name = path.basename(item);
      }
    } catch (error) {
      console.error(` 🎮 [paper-sorter] [open] [failed] item=${JSON.stringify(name)} reason=${error instanceof Error ? error.message : String(error)}`);
      if (firstTries(opts, `open:${name}`)) { log("wait", "not-downloaded", `item=${JSON.stringify(name)}`); results.push({ item: name, outcome: "waiting" }); continue; }
    }
    const park = (reason: string, child?: string, ask?: PaperAsk): void => {
      log("needs-a-look", source === "inbox" && !opts.dryRun ? "moved" : "reported", `item=${JSON.stringify(name)} reason=${JSON.stringify(reason)}`);
      results.push({ item: name, outcome: "needs-a-look", reason, ...(child ? { child } : {}), ...(ask ? { ask } : {}) });
      if (opts.dryRun || source !== "inbox") return;
      const moved = path.dirname(item) === parked ? item : moveInto(item, parked);
      results.at(-1)!.parkedAt = moved;
      const stem = fs.statSync(moved).isDirectory() ? path.basename(moved) : path.basename(moved, path.extname(moved));
      fs.writeFileSync(freePath(path.join(parked, `${stem}.txt`)), `${reason}\n`);
      fs.mkdirSync(checkedDir, { recursive: true });
      appendLine(dayFile(opts.dataDir, now), `${name} needs a look: ${reason}`);
    };
    try {
      let paper = settled?.paper ?? parsePaperName(name, opts.children, source === "library", localDay(new Date(newestChange(item))));
      if ("error" in paper) { park(paper.error); continue; }
      const files = paperFiles(item);
      if (!files.length || (!paper.ext && !fs.statSync(item).isDirectory())) { park("Sunny can only read PDF files, photos, or a folder of photos."); continue; }
      const { hash, manifest } = fingerprint(item, files);
      const events = readEvents(opts.chartDir, paper.child);
      const already = events.find(e => e.type === "document.ingested" && e.payload.fileHash === hash);
      if (already) {
        if (source === "inbox") park(`This exact paper is already filed as "${already.payload.fileName}"; nothing new was written.`, paper.child);
        else { log("already-recorded", "skipped", `item=${JSON.stringify(name)} document=${already.payload.documentId}`);
          results.push({ item: name, outcome: "already-recorded", child: paper.child, documentId: already.payload.documentId, note: `Already in her record as ${already.payload.documentId}.` }); }
        continue;
      }
      let reading: PaperReading;
      try { reading = settled?.reading ?? tidy(await opts.reader({ files, paper, childNames: opts.children.map(display) }), paper.date); }
      catch (error) {
        // Nobody could be reached (the Mac was offline): the paper waits where it is and the next run reads it.
        if ((error as { retry?: boolean }).retry && firstTries(opts, hash)) { log("wait", "reader-unreachable", `item=${JSON.stringify(name)}`); results.push({ item: name, outcome: "waiting", child: paper.child }); continue; }
        park(`Sunny could not read this paper this time (${error instanceof Error ? error.message : String(error)}); put it back in the Inbox to try again.`, paper.child); continue;
      }
      paper = settle(paper, reading);
      const whose = settled ? { childFrom: settled.childFrom } : whoseIs(paper, reading, opts.children, path.dirname(item) === checkedDir);
      if ("problem" in whose) { park(whose.problem, paper.child, whose.ask ? { why: "child", text: whose.problem, paper, reading } : undefined); continue; }
      if (source === "inbox" && reading.doubts?.length) {
        park(`Sunny is not sure about the ${reading.doubts[0]!.what} on this paper.`, paper.child, { why: "reading", text: reading.doubts[0]!.what, paper, reading, childFrom: whose.childFrom });
        continue;
      }
      if (paper.kind === "test" && !reading.questions.length) { park("Sunny could not read any questions on this test.", paper.child); continue; }
      const fileName = source === "inbox" ? canonicalName(paper) : name;
      const p = plan(paper, reading, hash, fileName, events, opts.dataDir, opts.notes?.[name] ?? null, whose.childFrom);
      if (opts.dryRun) {
        log("would-file", "ok", `item=${JSON.stringify(name)} child=${p.child} rows=${p.rows.length}${p.testMatch ? ` already=${p.testMatch}` : ""}`);
        results.push({ item: name, outcome: "would-file", paper, reading, child: p.child, documentId: p.documentId, rows: p.rows, ...(p.note ? { note: p.note } : {}) });
        continue;
      }
      let backup: string | null = null;
      if (!backedUp.has(p.child)) { backup = backupChart(opts.chartDir, opts.dataDir, p.child, now); backedUp.add(p.child); }
      const keptAt = write(p, item, files, manifest, opts);
      let handoff: string | null = null;
      if (source === "inbox" && (paper.kind === "homework" || paper.kind === "review") && paper.subject) {
        const incoming = (opts.homeworkIncomingDir ?? defaultIncomingDir)(p.child);
        fs.mkdirSync(incoming, { recursive: true });
        handoff = freePath(path.join(incoming, fileName));
        fs.cpSync(item, handoff, { recursive: true, errorOnExist: true });
        log("homework", "queued", `child=${p.child} subject=${paper.subject} file=${JSON.stringify(handoff)} `);
      }
      if (settled) fs.rmSync(path.join(parked, `${path.basename(item, path.extname(item))}.txt`), { force: true });
      if (source === "inbox") moveInto(item, path.join(library, display(p.child), libraryFolder(paper)), fileName);
      const changes = path.join(opts.dataDir, "record-changes.log");
      appendLine(changes, `${now.toISOString()} paper-sorter filed ${p.child} ${paper.subject ?? ""} ${paper.kind} ${paper.date} doc=${p.documentId} rows=${p.rows.length}${p.testMatch ? ` test-already=${p.testMatch}` : ""}${backup ? ` backup=${backup}` : ""} (sorter)`.replace(/\s+/g, " "));
      for (const c of p.dateChanges) {
        appendLine(changes, `${now.toISOString()} paper-sorter test date changed ${p.child} "${c.what}" ${c.from} -> ${c.to} (from ${fileName}; both dates stay in her record) (sorter)`);
        log("test-date", "changed", `child=${p.child} what=${JSON.stringify(c.what)} from=${c.from} to=${c.to}`);
      }
      appendLine(dayFile(opts.dataDir, now), summaryLine(p));
      log("filed", "ok", `item=${JSON.stringify(name)} child=${p.child} document=${p.documentId} rows=${p.rows.length}`);
      results.push({ item: name, outcome: "filed", paper, reading, keptAt, child: p.child, documentId: p.documentId, rows: p.rows, ...(p.note ? { note: p.note } : {}), ...(handoff ? { homeworkHandoff: handoff } : {}) });
    } catch (error) {
      // No blocking checks: one bad paper is parked and the next one is still filed.
      const reason = `Sunny hit an error filing this paper (${error instanceof Error ? error.message : String(error)}); nothing was deleted.`;
      log("failed", "parked", `item=${JSON.stringify(name)} reason=${JSON.stringify(reason)}`);
      try { if (fs.existsSync(item)) park(reason); } catch (inner) { log("failed", "left-in-place", `item=${JSON.stringify(name)} reason=${String(inner)}`); }
    }
  }
  return results;
}

/** The existing homework intake's own inbox for this child (ingestHomework reads `homework/incoming`). */
function defaultIncomingDir(childId: string): string {
  return path.join(resolveChildContextDir(childId), "homework", "incoming");
}
