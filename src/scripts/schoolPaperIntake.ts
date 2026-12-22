/**
 * From a scan in the shared folder to her board, with nobody asked unless something is unclear (owner, 2026-12-21).
 * One run: act on what a parent answered, file new papers (schoolPaperSorter.ts), start homework through the existing
 * math and spelling intakes, and tell the parent. It adds no Planner call and no second intake path.
 * Test dates come only from that child's own papers or a parent; with neither, the intake's own guess stands and is asked about.
 */
import { execFile as execFileCallback } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { isTestDate, wordsOf, doubleCheckedReader } from "./schoolPaperCheck";
import { answeredQuestions, ask, closeQuestion, countClean, openQuestions, readJson, reportMistake, sendDue, tell, writeJson, type PaperQuestion } from "./schoolPaperQuestions";
import { appendLine, localDay, readEvents, resolveSunnyRoot, sortInbox, SUBJECTS, type SortOptions, type SortResult } from "./schoolPaperSorter";

const execFile = promisify(execFileCallback);
type Subject = "math" | "spelling";
export type HomeworkStarter = (input: { childId: string; subject: Subject; sourceFile: string; testDate: string | null; words: string[] }) => Promise<{ homeworkId: string }>;
/** Her homework in each subject now, and where its test date came from. */
export type HomeworkNow = Partial<Record<Subject, { homeworkId: string; testDate: string | null; from: "guess" | "paper" | "parent" }>>;
export type IntakeOptions = Omit<SortOptions, "answered" | "source"> & {
  startHomework: HomeworkStarter; homeworkNow: (childId: string) => HomeworkNow; hasHomework: (childId: string, subject: Subject, file: string) => boolean;
  /** No child and no board build has used the kiosk for a while: a new board never lands in the middle of a session. */
  kioskQuiet: () => Promise<boolean>;
  setTestDate: (childId: string, homeworkId: string, testDate: string, by: "paper" | "parent") => void;
  send: (text: string) => Promise<void>; link?: string | null;
};
type Start = { id: string; childId: string; subject: Subject; sourceFile: string; testDate: string | null; dateFrom: string | null; words: string[]; count: number; tries: number; unnamed?: boolean };
/** The one thing that could be wrong and nothing on the page can show it, so the message says it. */
const NO_NAME = "There is no name on it, so I went by the file name.";
const FRESH_DAYS = 7, DATE_AHEAD_DAYS = 21, MAX_TRIES = 3;

const log = (action: string, result: string, detail: string) => console.log(` 🎮 [paper-intake] [${action}] [${result}] ${detail}`);
const name = (child: string) => child.charAt(0).toUpperCase() + child.slice(1);
const nice = (day: string) => { const d = new Date(`${day}T12:00:00Z`); return `${d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const daysFrom = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
const isSubject = (value: unknown): value is Subject => value === "math" || value === "spelling";
type Noted = { date: string; what: string; subject: string | null };
const nextTest = (dates: Noted[], subject: Subject, today: string) => dates.filter(d => isTestDate(d.what) && (d.subject?.toLowerCase() === subject || new RegExp(`\\b${subject}\\b`, "i").test(d.what)))
  .map(d => d.date).filter(d => daysFrom(today, d) >= 0 && daysFrom(today, d) <= DATE_AHEAD_DAYS).sort()[0] ?? null;

/** Her next test in this subject: this paper's own date, else the newest of her papers that gives one. Never her sister's: each chart is one child's. */
function findTestDate(result: SortResult, subject: Subject, opts: IntakeOptions, today: string): { date: string; from: string } | null {
  // "Test 12/4" written on her math sheet is her math test.
  const own = nextTest(result.reading!.dates.map(d => ({ ...d, subject: d.subject ?? (SUBJECTS.some(s => new RegExp(`\\b${s}\\b`, "i").test(d.what)) ? null : subject) })), subject, today);
  if (own) return { date: own, from: "this paper" };
  const events = readEvents(opts.chartDir, result.child!);
  const documents = events.filter(e => e.type === "document.ingested").sort((a, b) => Date.parse(String(b.payload.fileName).slice(0, 10)) - Date.parse(String(a.payload.fileName).slice(0, 10)));
  for (const doc of documents) {
    const date = nextTest(events.filter(e => e.type === "school.date_noted" && e.payload.documentId === doc.payload.documentId).map(e => e.payload), subject, today);
    if (date) return { date, from: `"${path.parse(doc.payload.fileName).name}"` };
  }
  return null;
}

export async function runPaperIntake(opts: IntakeOptions): Promise<{ results: SortResult[] }> {
  if (opts.dryRun) return { results: await sortInbox(opts) };
  const now = opts.now ?? new Date(), today = localDay(now), { dataDir } = opts;
  const startsFile = path.join(dataDir, "homework-starts.json");
  let starts = readJson<Start[]>(startsFile, []);
  const save = () => writeJson(startsFile, starts);
  const queue = (start: Start) => { if (!starts.some(s => s.id === start.id)) { starts.push(start); save(); log("start", "queued", `child=${start.childId} subject=${start.subject}`); } };

  // 1. What a parent answered since the last run.
  const answered: NonNullable<SortOptions["answered"]> = [];
  for (const q of answeredQuestions(dataDir)) {
    const { option, date } = q.answer!;
    try {
      if (q.kind === "replace" && option === "yes") queue(q.data.start as Start);
      if (q.kind === "test-date" && date) opts.setTestDate(q.child, q.data.homeworkId, date, "parent");
      if (q.kind === "date-changed" && option === "yes") opts.setTestDate(q.child, q.data.homeworkId, q.data.date, "parent");
      if ((q.kind === "child" || q.kind === "reading") && option === "neither") { reportMistake(dataDir, `no reading was right: ${path.basename(q.item ?? "")}`); tell(dataDir, now, `OK. "${path.basename(q.item ?? "")}" stays in "Needs a look". A clearer scan in the Inbox will be read again.`); }
      else if (q.kind === "child") answered.push({ item: q.item!, paper: { ...q.data.paper, child: option! }, reading: q.data.reading, childFrom: "parent_checked" });
      else if (q.kind === "reading") {
        const [doubt, ...rest] = q.data.reading.doubts;
        answered.push({ item: q.item!, paper: q.data.paper, childFrom: q.data.childFrom, reading: { ...q.data.reading, ...doubt.options[Number(option)].patch, doubts: rest } });
      }
      log("answer", "applied", `id=${q.id} kind=${q.kind}`);
    } catch (error) {
      console.error(` 🎮 [paper-intake] [answer] [failed] id=${q.id} reason=${error instanceof Error ? error.message : String(error)}`);
      tell(dataDir, now, `I could not use your answer to: ${q.text}`, true);
    }
    closeQuestion(dataDir, q, now);
  }

  // 2. File papers: the ones just settled, then the new ones.
  const waiting = answered.filter(a => fs.existsSync(a.item));
  const results = [...(waiting.length ? await sortInbox({ ...opts, now, answered: waiting }) : []), ...await sortInbox({ ...opts, now })];

  // 3. What each paper means.
  for (const result of results) {
    if (result.outcome === "needs-a-look") {
      if (!result.ask) { tell(dataDir, now, `"${result.item}" needs a look: ${result.reason}`, true); continue; }
      const { why, text, paper, reading, childFrom } = result.ask;
      const base = { child: paper.child, item: result.parkedAt ?? null };
      if (why === "child") ask(dataDir, now, result.parkedAt!, { ...base, kind: "child", text: `Whose paper is "${result.item}"? ${reading.nameUnclear ? "I am not sure whose name is on it." : text}`,
        options: [...opts.children.map(id => ({ id, label: name(id) })), { id: "neither", label: "Neither" }], data: { paper, reading } });
      else ask(dataDir, now, `${result.parkedAt}|${text}`, { ...base, kind: "reading", text: `${name(paper.child)}'s paper "${result.item}": ${text === "only" ? "only one reader could read it. Is this right" : `which ${text} reading is right`}?`,
        options: [...reading.doubts![0]!.options.map((o, i) => ({ id: String(i), label: o.label })), { id: "neither", label: "None of these" }], data: { paper, reading, childFrom } });
      continue;
    }
    if (result.outcome !== "filed") continue;
    countClean(dataDir);
    const paper = result.paper!, reading = result.reading!, child = paper.child, current = opts.homeworkNow(child);
    const what = `${name(child)}'s ${[paper.subject, paper.kind === "other" ? paper.label ?? "paper" : paper.kind].filter(Boolean).join(" ")}`;
    const lines: string[] = [];
    const unnamed = paper.kind !== "newsletter" && result.rows?.[0]?.payload.childFrom === "file_name";
    // A date on any of her papers moves her current homework's test, unless a parent gave that date.
    if (paper.kind !== "test") for (const subject of ["math", "spelling"] as const) {
      const lane = current[subject], date = nextTest(reading.dates, subject, today);
      if (!lane || !date || date === lane.testDate || (lane.testDate && lane.testDate < today)) continue;
      if (lane.from === "parent") ask(dataDir, now, `${lane.homeworkId}|${date}`, { kind: "date-changed", child, text: `${what} says her ${subject} test is ${nice(date)}, but you told me ${nice(lane.testDate!)}. Change it to ${nice(date)}?`,
        options: [{ id: "yes", label: `Yes, ${nice(date)}` }, { id: "no", label: `No, keep ${nice(lane.testDate!)}` }], data: { homeworkId: lane.homeworkId, date } });
      else {
        opts.setTestDate(child, lane.homeworkId, date, "paper");
        for (const q of openQuestions(dataDir)) if (q.kind === "test-date" && q.data.homeworkId === lane.homeworkId) closeQuestion(dataDir, q, now);
        lines.push(`Her ${subject} test is now ${nice(date)}.`);
      }
    }
    const subject = paper.subject, words = subject === "spelling" ? wordsOf(reading) : [];
    const wants = result.homeworkHandoff && isSubject(subject) && reading.questions.length > 0;
    let start: Start | null = null;
    if (wants) {
      const file = fs.statSync(result.homeworkHandoff!).isDirectory() ? null : result.homeworkHandoff!;
      const known = subject === "spelling" ? readEvents(opts.chartDir, child).filter(e => e.type === "assignment.ingested").map(e => e.payload.words as string[]).filter(has => words.filter(w => has.includes(w)).length >= Math.ceil(words.length / 2)).at(-1) : undefined;
      const added = known ? words.filter(w => !known.includes(w)) : [];
      if (!file) lines.push("It is a folder of photos, so I cannot start her board from it. One PDF works.");
      else if (opts.hasHomework(child, subject, file) || known) lines.push(`She already has this homework, so no new board.${added.length ? ` These words are not on her list: ${added.join(", ")}.` : ""}`);
      else if (daysFrom(paper.date, today) > FRESH_DAYS) lines.push("It is more than a week old, so no new board.");
      else {
        const date = findTestDate(result, subject, opts, today);
        start = { id: result.documentId!, childId: child, subject, sourceFile: file, testDate: date?.date ?? null, dateFrom: date?.from ?? null, words, count: reading.questions.length, tries: 0, ...(unnamed ? { unnamed } : {}) };
      }
    }
    if (!start) { tell(dataDir, now, [`${what} is filed.`, ...(unnamed ? [NO_NAME] : []), ...lines, ...(result.note ? [result.note] : [])].join(" ")); continue; }
    if (lines.length) tell(dataDir, now, lines.join(" "));
    const busy = current[start.subject], queued = starts.some(s => s.childId === child && s.subject === start!.subject);
    if (queued || (busy?.testDate && busy.testDate >= today)) ask(dataDir, now, start.id, { kind: "replace", child, item: result.keptAt ?? null,
      text: `${what} came in${unnamed ? " (no name on it; the file name says it is hers)" : ""}, but she already has ${start.subject} homework${busy?.testDate ? ` for a test on ${nice(busy.testDate)}` : ""}. Switch her to the new one?`,
      options: [{ id: "yes", label: "Switch" }, { id: "no", label: "Keep the current one" }], data: { start } });
    else queue(start);
  }

  // 4. Start homework. Each try is counted before it runs, so a crash cannot make it endless; the intake resumes its own saved work.
  for (const start of starts.length && await opts.kioskQuiet() ? [...starts] : []) {
    start.tries += 1; save();
    const what = `${name(start.childId)}'s ${start.subject} homework`;
    try {
      const { homeworkId } = await opts.startHomework(start);
      starts = starts.filter(s => s.id !== start.id); save();
      log("start", "ok", `child=${start.childId} homework=${homeworkId}`);
      const size = start.subject === "spelling" ? `${start.words.length} words` : `${start.count} problems`;
      tell(dataDir, now, `${what} is in: ${size}${start.testDate ? `, test ${nice(start.testDate)} (from ${start.dateFrom})` : ""}. ${start.unnamed ? `${NO_NAME} ` : ""}Her board is on its way.`);
      if (!start.testDate) {
        const guess = opts.homeworkNow(start.childId)[start.subject]?.testDate;
        ask(dataDir, now, homeworkId, { kind: "test-date", child: start.childId, item: start.sourceFile, askDate: true, text: `When is ${name(start.childId)}'s ${start.subject} test? None of her papers say${guess ? `, so I am using ${nice(guess)}` : ""}.`,
          options: [{ id: "keep", label: guess ? `Keep ${nice(guess)}` : "I don't know yet" }], data: { homeworkId } });
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const done = start.tries >= MAX_TRIES || /confirmation_required/.test(reason);
      console.error(` 🎮 [paper-intake] [start] [failed] child=${start.childId} subject=${start.subject} try=${start.tries} final=${done} reason=${reason}`);
      if (done) { starts = starts.filter(s => s.id !== start.id); save(); tell(dataDir, now, `I could not start ${what}: ${reason.slice(0, 200)}`, true); }
    }
  }
  await sendDue(dataDir, now, opts.link ?? null, opts.send);
  return { results };
}

/** One run at a time: a lock file holding the running process id; a dead process's lock is taken over. */
function withLock<T>(dataDir: string, run: () => Promise<T>): Promise<T | null> {
  fs.mkdirSync(dataDir, { recursive: true });
  const lock = path.join(dataDir, "paper-sorter.lock");
  try { fs.writeFileSync(lock, String(process.pid), { flag: "wx" }); }
  catch {
    const pid = Number(fs.readFileSync(lock, "utf8"));
    let alive = false;
    try { if (pid) { process.kill(pid, 0); alive = true; } } catch { alive = false; }
    if (alive) { log("run", "skipped", `reason=another_run pid=${pid}`); return Promise.resolve(null); }
    fs.writeFileSync(lock, String(process.pid));
  }
  return run().finally(() => fs.rmSync(lock, { force: true }));
}

/** A text from this Mac's own Messages app to the parent named in the environment. The text is an argument, never script. */
async function sendMessage(text: string): Promise<void> {
  const to = process.env.SUNNY_PARENT_MESSAGE_TO?.trim();
  if (!to) throw new Error("SUNNY_PARENT_MESSAGE_TO_not_set");
  await execFile("osascript", ["-e", "on run argv", "-e", 'tell application "Messages" to send (item 2 of argv) to participant (item 1 of argv) of (1st account whose service type = iMessage)', "-e", "end run", to, text], { timeout: 60_000 });
}

if (process.argv[1]?.endsWith("schoolPaperIntake.ts")) {
  void (async () => {
    await import("dotenv/config");
    const args = process.argv.slice(2);
    const arg = (key: string) => args.find(part => part.startsWith(`--${key}=`))?.slice(key.length + 3);
    const dryRun = args.includes("--dry-run"), library = args.includes("--library"), recordsOnly = args.includes("--records-only");
    const root = resolveSunnyRoot(), dataDir = process.env.SUNNY_DATA_DIR?.trim() || path.join(os.homedir(), "SunnyData");
    const { listIngestChildIds, runSpellingDiscoveryIntake } = await import("./ingestHomework");
    const { paperReaderModel, schoolPaperReader } = await import("./schoolPaperReader");
    const { paperLink } = await import("../server/schoolPaperRoutes");
    const { isAssumedTestDate, setHomeworkTestDate } = await import("../profiles/homeworkTestDate");
    const { assignmentSourceFileHash } = await import("../engine/assignmentSourceExtraction");
    const { getLearningCycle } = await import("../engine/learningCycleRepository");
    const { getChildChart } = await import("../profiles/childChart");
    const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();
    const notes = arg("notes") ? JSON.parse(fs.readFileSync(arg("notes")!, "utf8")) as Record<string, string> : undefined;
    const sort: SortOptions = { root, dataDir, chartDir: process.env.SUNNY_CHART_DIR, children: listIngestChildIds().filter(id => /^[a-z]+$/.test(id)), dryRun,
      reader: doubleCheckedReader(schoolPaperReader(paperReaderModel()), schoolPaperReader(process.env.SUNNY_PAPER_SECOND_MODEL?.trim() || "claude-sonnet-5-5", true), schoolPaperReader(process.env.SUNNY_PAPER_REFEREE_MODEL?.trim() || "claude-opus-5-5", true)),
      ...(notes ? { notes } : {}), ...(arg("only") ? { only: arg("only") } : {}) };
    const run = async () => library || recordsOnly ? sortInbox({ ...sort, source: library ? "library" : "inbox" }) : (await runPaperIntake({ ...sort, link: dryRun ? null : paperLink(dataDir), send: sendMessage,
      startHomework: async ({ childId, subject, sourceFile, testDate, words }) => {
        if (subject === "math") return (await import("./itemsIntake")).runItemsIntake({ childId, sourceFile, testDate, testDateBy: "paper" });
        const { launchAdaptiveMathWorker } = await import("../server/routes");
        return runSpellingDiscoveryIntake({ childId, sourceFile, testDate, testDateBy: "paper" }, { startTargetedWorker: launchAdaptiveMathWorker, reviewer: "two paper readings",
          // The Planner is unsure of a word: the checked reading settles it only when the whole list is the same.
          confirmCapture: async capture => same(capture.words.map(w => w.word.normalize("NFC").trim().toLowerCase()), words) });
      },
      homeworkNow: child => Object.fromEntries(Object.entries(getChildChart(child).homework.activeByDomain).flatMap(([subject, lane]) => lane?.homeworkId ? [[subject, { homeworkId: lane.homeworkId, testDate: lane.testDate ?? null,
        from: isAssumedTestDate(lane as never) ? "guess" : lane.testDateSource === "extracted" ? "paper" : "parent" }]] : [])),
      hasHomework: (child, subject, file) => Boolean(getLearningCycle(child, `hw-${subject}-${assignmentSourceFileHash(file).slice(0, 8)}`)),
      kioskQuiet: async () => { const { stdout } = await execFile("bash", ["scripts/saori-idle-minutes.sh"]); const quiet = Number(stdout) >= 10; log("kiosk", quiet ? "quiet" : "in-use", `minutes=${stdout.trim()}`); return quiet; },
      setTestDate: (child, homeworkId, date, by) => { setHomeworkTestDate(child, homeworkId, date, by === "paper" ? "her school paper" : "parent, papers page", { by }); appendLine(path.join(dataDir, "record-changes.log"), `${new Date().toISOString()} paper-intake test date ${child} ${homeworkId} ${date} by=${by}`); },
    })).results;
    log("run", "started", `root=${JSON.stringify(root)} dry_run=${dryRun} mode=${library ? "library" : recordsOnly ? "records-only" : "intake"}`);
    const results = dryRun ? await run() : await withLock(dataDir, run);
    if (arg("out") && results) fs.writeFileSync(arg("out")!, `${JSON.stringify(results, null, 2)}\n`);
    log("run", "done", `items=${results?.length ?? 0} filed=${results?.filter(r => /file/.test(r.outcome)).length ?? 0} parked=${results?.filter(r => r.outcome === "needs-a-look").length ?? 0}`);
  })().catch(error => { console.error(` 🎮 [paper-intake] [run] [failed] reason=${error instanceof Error ? error.message : String(error)}`); process.exit(1); });
}
