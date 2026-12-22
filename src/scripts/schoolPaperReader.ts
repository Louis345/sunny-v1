/**
 * The school-paper sorter's reader (owner, 2026-12-08): one vision call per paper that writes down what is on it —
 * the name written on it, every page's full text, every question with its Go Math lesson and state standard, the
 * teacher's own marks and Sunny's separate reading, and any dates it announces. Code decides what to do with it.
 * Owner 2026-12-08, cheapest setup first and verify later: page text comes from macOS's free on-device OCR
 * (scripts/paper-sorter/ocr.js, Apple Vision); the model reads names, questions, codes, marks and dates, and
 * transcribes only pages OCR could not read. Model: SUNNY_PAPER_READER_MODEL, default claude-haiku-5-5. Every row
 * names what read it, so a stronger model can re-read any paper later and show where they disagree.
 */
import Anthropic from "@anthropic-ai/sdk";
import { execFile as execFileCallback } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { requestForModel, strictTool } from "../engine/plannerTransport";
import { isWeakExtractedText } from "../engine/assignmentSourceExtraction";
import type { PaperReader, PaperReading } from "./schoolPaperSorter";

const execFile = promisify(execFileCallback);
export const paperReaderModel = (env: NodeJS.ProcessEnv = process.env) => env.SUNNY_PAPER_READER_MODEL?.trim() || "claude-haiku-5-5";
type OcrResult = { engine: string; pages: Array<{ page: number; text: string }> };
const weakPage = (text: string) => isWeakExtractedText(text);

/** OCR's text where it read the page; the model's transcription only where OCR came back empty or near-empty. */
export function mergePageText(ocr: OcrResult | null, modelPages: Array<{ page: number; text: string }>, modelId: string) {
  const byPage = new Map(modelPages.map(p => [p.page, p.text]));
  if (!ocr?.pages.length) return modelPages.map(p => ({ page: p.page, text: p.text, source: modelId }));
  return ocr.pages.map(p => !weakPage(p.text) || !byPage.has(p.page)
    ? { page: p.page, text: p.text, source: ocr.engine }
    : { page: p.page, text: byPage.get(p.page)!, source: modelId });
}

/** One OCR result for the whole paper: a PDF's pages, or one page per photo, numbered in order. A failure is logged and the model reads instead. */
async function scanPaper(files: string[]): Promise<OcrResult | null> {
  const script = path.resolve(__dirname, "../../scripts/paper-sorter/ocr.js");
  const pages: OcrResult["pages"] = [];
  let engine = "apple-vision-ocr";
  try {
    for (const file of files) {
      const { stdout } = await execFile("osascript", ["-l", "JavaScript", script, file], { maxBuffer: 1024 * 1024 * 20, timeout: 300_000 });
      const result = JSON.parse(stdout) as OcrResult;
      engine = result.engine;
      for (const p of result.pages) pages.push({ page: pages.length + 1, text: p.text });
    }
    console.log(` 🎮 [paper-reader] [ocr] [ok] engine=${engine} pages=${pages.length} weak=${pages.filter(p => weakPage(p.text)).length}`);
    return { engine, pages };
  } catch (error) {
    console.error(` 🎮 [paper-reader] [ocr] [failed] reason=${error instanceof Error ? error.message.split("\n")[0] : String(error)} fallback=model`);
    return null;
  }
}
/** Every reader of one paper shares one scan of it. */
const scans = new Map<string, Promise<OcrResult | null>>();
function ocrPaper(files: string[]): Promise<OcrResult | null> {
  const key = files.join("\n"), scan = scans.get(key) ?? scanPaper(files);
  scans.clear(); scans.set(key, scan);
  return scan;
}
const MAX_EDGE = 1800;
const nullable = (type: string, description?: string) => ({ type: [type, "null"], ...(description ? { description } : {}) });
const MARK = ["right", "wrong", "partial", "unmarked"];
const HELP = ["prompted", "told_to_redo", "visual", "reminders", "broke_into_steps", "read_aloud", "other"];

export const READ_PAPER_TOOL = strictTool({
  name: "record_school_paper",
  description: "Write down exactly what is on this school paper. Copy, do not guess: anything you cannot read is null.",
  input_schema: {
    type: "object", additionalProperties: false,
    required: ["readable", "unreadableReason", "nameOnPaper", "teacher", "title", "paperDate", "pages", "questions", "score", "testDate", "accommodations", "dates", "paperKind", "paperSubject"],
    properties: {
      paperKind: { type: "string", enum: ["homework", "test", "review", "newsletter", "report card", "conference", "iep", "other", "unsure"],
        description: "What the page itself shows. homework: practice sheets and word lists to study. review: practice for a coming test. test: a test or quiz the child took and handed in." },
      paperSubject: { type: "string", enum: ["math", "spelling", "reading", "writing", "unsure"], description: "What the page itself is about. Word study, phonics and spelling lists are spelling." },
      readable: { type: "boolean", description: "false only if the paper cannot be read at all (blank, blurred, wrong file)." },
      unreadableReason: nullable("string", "One short reason when readable is false."),
      nameOnPaper: nullable("string", "The student name exactly as handwritten or printed on the paper, or null if no student name is written. Never infer it from the file name."),
      teacher: nullable("string", "The teacher or class name printed on the paper, if any."),
      title: nullable("string", "The paper's own title, e.g. \"Lesson 6.1 Homework\" or \"Chapter 5 Test\"."),
      paperDate: nullable("string", "A date written on the paper itself, as YYYY-MM-DD, or null."),
      pages: { type: "array", description: "Only the pages you are asked to transcribe, each in full (printed text, the child's handwriting, and teacher marks in [brackets]).",
        items: { type: "object", additionalProperties: false, required: ["page", "text"], properties: { page: { type: "integer" }, text: { type: "string" } } } },
      questions: { type: "array", description: "Every numbered question or spelling word the child answered or was asked. Empty for newsletters and report cards.",
        items: { type: "object", additionalProperties: false,
          required: ["n", "page", "prompt", "response", "key", "skill", "lesson", "standard", "teacherMark", "readerMark", "points", "help"],
          properties: {
            n: { type: "string", description: "The question number as printed; for a lesson page use \"<lesson>-<n>\", e.g. \"6.1-3\", so numbers are unique across pages." },
            page: { type: "integer", description: "The page it is on, counting from 1; 0 if unknown." },
            prompt: nullable("string", "The question as printed (for spelling, the word that was called out if known)."),
            response: nullable("string", "What the child wrote, exactly, including misspellings."),
            key: nullable("string", "The correct answer if printed or obvious; null if unsure."),
            skill: nullable("string", "The skill in a few plain words, e.g. \"divide using equal groups\"."),
            lesson: nullable("string", "The Go Math lesson number shown on the page, e.g. \"6.1\", or null."),
            standard: nullable("string", "The state standard code printed on the page or for that lesson (e.g. \"3.OA.A.2\", \"L.3.2.F\"), or null if unsure."),
            teacherMark: { type: "string", enum: MARK, description: "Only a mark the TEACHER wrote (check, X, circle, points). \"unmarked\" if no teacher mark." },
            readerMark: { type: "string", enum: ["right", "wrong", "partial", "unclear"], description: "Your own judgment of the child's answer." },
            points: nullable("number"),
            help: { type: "array", description: "Help the teacher wrote down for this item (e.g. \"read aloud\", \"prompted\").",
              items: { type: "object", additionalProperties: false, required: ["kind", "text"], properties: { kind: { type: "string", enum: HELP }, text: { type: "string" } } } },
          } } },
      score: { anyOf: [{ type: "null" }, { type: "object", additionalProperties: false, required: ["points", "max"], properties: { points: { type: "number" }, max: { type: "number" } } }],
        description: "The score the teacher wrote, as points of max (a percent is points of 100). null if none." },
      testDate: nullable("string", "For a test, the day it was taken if written on it, YYYY-MM-DD."),
      accommodations: { type: "array", items: { type: "string" }, description: "Testing accommodations written on the paper (e.g. \"read aloud\")." },
      dates: { type: "array", description: "Upcoming tests, quizzes or due dates the paper announces (newsletters especially).",
        items: { type: "object", additionalProperties: false, required: ["date", "what", "subject"],
          properties: { date: { type: "string", description: "YYYY-MM-DD" }, what: { type: "string", description: "e.g. \"Chapter 6 math test\"" }, subject: { type: "string", description: "math, spelling, reading, writing, or \"\" if none" } } } },
    },
  },
});

async function imageBlock(file: string, scratch: string): Promise<Anthropic.ImageBlockParam> {
  const ext = path.extname(file).toLowerCase();
  // Phone photos are large and HEIC is not accepted: sips (macOS) makes a bounded JPEG; elsewhere the original is sent.
  let sendable = file, media: "image/jpeg" | "image/png" | "image/webp" = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  try {
    const out = path.join(scratch, `${path.basename(file, ext)}-${fs.readdirSync(scratch).length}.jpg`);
    await execFile("sips", ["-s", "format", "jpeg", "-Z", String(MAX_EDGE), file, "--out", out]);
    sendable = out; media = "image/jpeg";
  } catch (error) {
    if (ext === ".heic") throw new Error(`heic_needs_sips:${error instanceof Error ? error.message : String(error)}`);
  }
  return { type: "image", source: { type: "base64", media_type: media, data: fs.readFileSync(sendable).toString("base64") } };
}

/** A second or third reader is shown only the paper: never the OCR text or what another model said. */
export const schoolPaperReader = (model: string, alone = false): PaperReader => async ({ files, paper, childNames }) => {
  const ocr = await ocrPaper(files);
  const weak = ocr ? ocr.pages.filter(p => weakPage(p.text)).map(p => p.page) : null;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-paper-read-"));
  try {
    const content: Anthropic.MessageParam["content"] = [];
    for (const file of files) {
      if (path.extname(file).toLowerCase() === ".pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: fs.readFileSync(file).toString("base64") } });
      else content.push(await imageBlock(file, scratch));
    }
    content.push({ type: "text", text: [
      `This is one school paper from a grade 3 student (${files.length} file${files.length === 1 ? "" : "s"}). ${alone ? "" : `The parent labelled it as ${[paper.subject, paper.open ? paper.label : paper.kind].filter(Boolean).join(" ") || "a school paper"}. `}It was scanned on ${paper.date}; dates written without a year belong to the school year around that day.`,
      `The students in this family are ${childNames.join(" and ")}. Report the student name written on the paper exactly as written; if none is written, say null. Do not use the parent's label to decide whose paper it is.`,
      ocr && !alone ? `Text read from each page by OCR (it cannot see handwriting well or teacher marks; trust the images over it):\n${ocr.pages.map(p => `--- page ${p.page} ---\n${p.text}`).join("\n")}` : "",
      !ocr ? "Transcribe every page in full in pages." : weak!.length ? `In pages, transcribe only page${weak!.length === 1 ? "" : "s"} ${weak!.join(", ")} (OCR could not read ${weak!.length === 1 ? "it" : "them"}); leave the rest out.` : "OCR read every page: return pages as an empty list.",
      "For a spelling list or spelling practice sheet, list each spelling word once as its own question (prompt = the word, exactly as spelled); leave out words that only appear in directions or examples.",
      "questions must hold every problem, item or word on every page, answered or blank; it is empty only for newsletters and report cards.",
      "List every question with its lesson and standard codes where the page shows them. Record teacher marks only where the teacher actually marked; give your own reading separately.",
      "Call record_school_paper once.",
    ].join("\n") });
    const client = new Anthropic();
    const started = Date.now();
    console.log(` 🎮 [paper-reader] [request] [sent] model=${model} files=${files.length}`);
    // The one door for model differences (src/engine/modelRequestShape.test.ts).
    const message = await client.messages.stream(requestForModel({ model, max_tokens: 16000, tools: [READ_PAPER_TOOL], tool_choice: { type: "tool", name: READ_PAPER_TOOL.name },
      messages: [{ role: "user", content }] } as Anthropic.Messages.MessageCreateParamsNonStreaming), { timeout: 600_000, maxRetries: 2 }).finalMessage();
    console.log(` 🎮 [paper-reader] [request] [received] model=${model} elapsed_ms=${Date.now() - started} stop=${message.stop_reason} input_tokens=${message.usage.input_tokens} output_tokens=${message.usage.output_tokens}`);
    const call = message.content.find((block): block is Anthropic.ToolUseBlock => block.type === "tool_use" && block.name === READ_PAPER_TOOL.name);
    if (!call) throw new Error(`reader_no_record:stop=${message.stop_reason}`);
    const input = call.input as Omit<PaperReading, "modelId">;
    return { ...input, pages: mergePageText(ocr, input.pages, model), modelId: model };
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
};
