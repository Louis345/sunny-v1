/**
 * The parent's page for school papers (owner, 2026-12-21): what Sunny is unsure about, the paper itself, and buttons.
 * Reached only by the link in the message: the key in it is checked on every request, and a paper is served only by its
 * question's id. It saves the answer; the paper run acts on it (schoolPaperIntake.ts).
 */
import crypto from "node:crypto";
import express, { type Express, type Request, type Response } from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { answerQuestion, openQuestions, reportMistake } from "../scripts/schoolPaperQuestions";

const defaultDataDir = () => process.env.SUNNY_DATA_DIR?.trim() || path.join(os.homedir(), "SunnyData");
const keyFile = (dataDir: string) => path.join(dataDir, "paper-page.key");
export function paperLink(dataDir = defaultDataDir()): string {
  if (!fs.existsSync(keyFile(dataDir))) { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(keyFile(dataDir), crypto.randomBytes(18).toString("base64url"), { mode: 0o600, flag: "wx" }); }
  return `${process.env.SUNNY_PAPERS_URL?.trim() || `http://${os.hostname()}:${process.env.PORT ?? 3001}`}/papers?k=${fs.readFileSync(keyFile(dataDir), "utf8").trim()}`;
}
const safe = (text: unknown) => String(text ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const page = (body: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>School papers</title>
<style>body{font:17px/1.45 system-ui;margin:0 auto;max-width:640px;padding:20px;color:#1c1c1e;background:#fafafa}section{background:#fff;border:1px solid #ddd;border-radius:14px;padding:16px;margin:0 0 18px}
h1{font-size:22px}p{margin:0 0 12px}button{font:inherit;display:block;width:100%;text-align:left;padding:13px;margin:8px 0;border:1px solid #bbb;border-radius:10px;background:#fff;color:inherit;cursor:pointer}
button:hover{background:#eef4ff}input{font:inherit;padding:11px;border:1px solid #bbb;border-radius:10px;width:100%;box-sizing:border-box;background:#fff;color:inherit}label{display:block;margin-top:10px}</style>${body}`;

export function setupSchoolPaperRoutes(app: Express, dataDir = defaultDataDir()): void {
  const allowed = (req: Request) => {
    const given = Buffer.from(String(req.query.k ?? "")), key = fs.existsSync(keyFile(dataDir)) ? Buffer.from(fs.readFileSync(keyFile(dataDir), "utf8").trim()) : Buffer.alloc(0);
    return key.length > 0 && given.length === key.length && crypto.timingSafeEqual(given, key);
  };
  const guarded = (handle: (req: Request, res: Response) => unknown) => (req: Request, res: Response) => {
    if (!allowed(req)) return res.status(404).send("Not found");
    try { return handle(req, res); }
    catch (error) { console.error(` 🎮 [paper-page] [request] [failed] reason=${error instanceof Error ? error.message : String(error)}`); return res.status(400).send(page("<h1>That did not work</h1><p>It may already be answered.</p>")); }
  };
  const form = express.urlencoded({ extended: false, limit: "10kb" });
  app.get("/papers", guarded((req, res) => {
    const k = encodeURIComponent(String(req.query.k)), questions = openQuestions(dataDir);
    return res.set("Cache-Control", "no-store").send(page(`<h1>School papers</h1>${questions.map(q => `<section><p>${safe(q.text)}</p>${q.item ? `<p><a href="/papers/${q.id}/file?k=${k}">See the paper</a></p>` : ""}
<form method="post" action="/papers/${q.id}?k=${k}">${q.askDate ? `<label>Test day<input type="date" name="date"></label><button>Save this day</button>` : ""}</form>
<form method="post" action="/papers/${q.id}?k=${k}">${q.options.map(o => `<button name="option" value="${safe(o.id)}">${safe(o.label)}</button>`).join("")}</form></section>`).join("") || "<p>Nothing to answer.</p>"}
<section><form method="post" action="/papers/mistake?k=${k}"><label>Did a paper go in wrong?<input name="note" maxlength="300" required placeholder="What was wrong"></label><button>Tell Sunny</button></form></section>`));
  }));
  app.get("/papers/:id/file", guarded((req, res) => {
    let file = openQuestions(dataDir).find(q => q.id === req.params.id)?.item ?? "";
    if (file && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, fs.readdirSync(file).filter(n => !n.startsWith(".")).sort()[0] ?? "");
    if (!file || !fs.existsSync(file)) return res.status(404).send("Not found");
    return res.set("Cache-Control", "no-store").sendFile(file, { dotfiles: "allow" });
  }));
  app.post("/papers/mistake", form, guarded((req, res) => { reportMistake(dataDir, String(req.body?.note ?? "")); return res.send(page("<h1>Thank you</h1><p>It is written down, and you will hear about every paper again.</p>")); }));
  app.post("/papers/:id", form, guarded((req, res) => { answerQuestion(dataDir, String(req.params.id), { option: req.body?.option, date: req.body?.date }); return res.redirect(303, `/papers?k=${encodeURIComponent(String(req.query.k))}`); }));
}
