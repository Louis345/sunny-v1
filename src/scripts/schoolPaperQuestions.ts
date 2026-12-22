/**
 * What Sunny asks a parent about a school paper, and what she tells them (owner, 2026-12-21: ask only when unsure).
 * One small file per question under SunnyData, so an answer survives a restart. The parent's page writes only the
 * answer; the next paper run acts on it.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type PaperQuestion = {
  id: string; kind: "reading" | "child" | "replace" | "test-date" | "date-changed"; child: string; text: string;
  options: Array<{ id: string; label: string }>; askDate?: boolean; item?: string | null; askedAt: string; remindedAt?: string;
  answer?: { option?: string; date?: string }; closedAt?: string; data: Record<string, any>;
};
const QUIET_AFTER = 20, REMIND_MS = 20 * 3_600_000, EVENING = 19;
const log = (action: string, result: string, detail: string) => console.log(` 🎮 [paper-questions] [${action}] [${result}] ${detail}`);
const folder = (dataDir: string) => path.join(dataDir, "paper-questions");
export function readJson<T>(file: string, fallback: T): T { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) as T : fallback; }
export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 }); fs.renameSync(temporary, file);
}
const fileOf = (dataDir: string, id: string) => { if (!/^[a-f0-9]{12}$/.test(id)) throw new Error("question_not_found"); return path.join(folder(dataDir), `${id}.json`); };
function all(dataDir: string): PaperQuestion[] {
  if (!fs.existsSync(folder(dataDir))) return [];
  return fs.readdirSync(folder(dataDir)).filter(name => /^[a-f0-9]{12}\.json$/.test(name)).map(name => readJson<PaperQuestion>(path.join(folder(dataDir), name), null as never))
    .sort((a, b) => a.askedAt.localeCompare(b.askedAt));
}
export const openQuestions = (dataDir: string) => all(dataDir).filter(q => !q.closedAt && !q.answer);
export const answeredQuestions = (dataDir: string) => all(dataDir).filter(q => !q.closedAt && q.answer);

/** The same question is never asked twice: its id is what it is about. */
export function ask(dataDir: string, now: Date, about: string, question: Omit<PaperQuestion, "id" | "askedAt">): PaperQuestion | null {
  const id = crypto.createHash("sha256").update(`${question.kind}|${question.child}|${about}`).digest("hex").slice(0, 12);
  if (fs.existsSync(fileOf(dataDir, id))) return null;
  const asked = { ...question, id, askedAt: now.toISOString(), remindedAt: now.toISOString() };
  writeJson(fileOf(dataDir, id), asked);
  log("ask", question.kind, `id=${id} child=${question.child}`);
  tell(dataDir, now, question.text, true);
  return asked;
}
export function answerQuestion(dataDir: string, id: string, answer: { option?: string; date?: string }): void {
  const file = fileOf(dataDir, id), question = readJson<PaperQuestion | null>(file, null);
  if (!question || question.closedAt) throw new Error("question_not_found");
  const dated = question.askDate && /^\d{4}-\d{2}-\d{2}$/.test(answer.date ?? "") && !Number.isNaN(Date.parse(`${answer.date}T00:00:00Z`));
  if (!dated && !question.options.some(o => o.id === answer.option)) throw new Error("answer_not_offered");
  writeJson(file, { ...question, answer: dated ? { date: answer.date } : { option: answer.option } });
  log("answer", "saved", `id=${id} kind=${question.kind}`);
}
export function closeQuestion(dataDir: string, question: PaperQuestion, now: Date): void { writeJson(fileOf(dataDir, question.id), { ...question, closedAt: now.toISOString() }); }

/** Papers in a row nobody corrected. Twenty, and receipts become one evening message; a mistake starts the count again. */
const trustFile = (dataDir: string) => path.join(dataDir, "paper-trust.json");
export function countClean(dataDir: string): void { const { clean } = readJson(trustFile(dataDir), { clean: 0 }); writeJson(trustFile(dataDir), { clean: clean + 1 }); }
export function reportMistake(dataDir: string, note: string): void {
  writeJson(trustFile(dataDir), { clean: 0 });
  fs.appendFileSync(path.join(dataDir, "record-changes.log"), `${new Date().toISOString()} paper-intake a parent reported a mistake: ${note.replace(/\s+/g, " ").slice(0, 300)}\n`);
  log("mistake", "reported", "receipts=every_paper");
}

type Message = { at: string; text: string; now: boolean };
const outbox = (dataDir: string) => path.join(dataDir, "paper-outbox.json");
export function tell(dataDir: string, now: Date, text: string, urgent = false): void {
  writeJson(outbox(dataDir), [...readJson<Message[]>(outbox(dataDir), []), { at: now.toISOString(), text, now: urgent }]);
}
/** One message for everything due. A failed send keeps it all for the next run. */
export async function sendDue(dataDir: string, now: Date, link: string | null, send: (text: string) => Promise<void>): Promise<void> {
  for (const q of openQuestions(dataDir)) if (now.getTime() - Date.parse(q.remindedAt ?? q.askedAt) > REMIND_MS) {
    writeJson(fileOf(dataDir, q.id), { ...q, remindedAt: now.toISOString() });
    tell(dataDir, now, `Still waiting: ${q.text}`, true);
  }
  const waiting = readJson<Message[]>(outbox(dataDir), []);
  const quiet = readJson(trustFile(dataDir), { clean: 0 }).clean >= QUIET_AFTER && now.getHours() < EVENING;
  const due = waiting.filter(m => m.now || !quiet);
  if (!due.length) return;
  try {
    await send(`${due.map(m => m.text).join("\n\n")}${link ? `\n\n${due.some(m => m.now) ? "Answer" : "See or correct"}: ${link}` : ""}`);
    writeJson(outbox(dataDir), waiting.filter(m => !due.includes(m)));
    log("send", "ok", `messages=${due.length}`);
  } catch (error) { console.error(` 🎮 [paper-questions] [send] [failed] kept=${due.length} reason=${error instanceof Error ? error.message : String(error)}`); }
}
