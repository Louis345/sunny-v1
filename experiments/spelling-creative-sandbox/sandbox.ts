import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { SANDBOX_CHILDREN, type SandboxChild } from "./cases";
import { askText, costFor, labelFor, PRICES, providerFor, type AskRequest, type AskResult } from "./providers";

export { PRICES };

/**
 * Spelling creative sandbox. Every model gets the same ask for the same fictional child (her profile and
 * her spelling words) and builds one playable spelling game. Code checks each game in a real browser
 * (it loads, reaches nothing outside, reports answers). One page shows the games side by side, blind, in
 * locked-down frames: the family plays them, code records every answer, each player picks a favorite, and
 * Reveal shows which model built which game, its cost, and how each player did. A model that wins here
 * reaches Sunny only on the owner's green light. Never touches a real child or Sunny's running code.
 */
export type Check = { name: string; passed: boolean; detail: string };
export type Variant = "plain" | "goal" | "painted" | "boss";
export type Candidate = { model: string; scene?: string; images?: number; html: string; inputTokens: number; outputTokens: number; costUsd: number; ms: number; error?: string; checks: Check[]; screenshot?: string; firstTry?: { costUsd: number; inputTokens: number; outputTokens: number; error?: string }; repair?: { costUsd: number; inputTokens: number; outputTokens: number; problems: string[]; firstChecks: Check[]; error?: string } };
export type Ask = { prompt: string; hash: string };
export type SandboxRun = { runId: string; createdAt: string; variant?: Variant; pickers: string[]; cases: Array<{ child: SandboxChild; ask: Ask; candidates: Candidate[] }> };

const EFFORT = "high"; // the same for every model, as Sunny's Planner uses
const REAL_CHILDREN = new Set(["ila", "reina"]);
// Games reach nothing outside the frame except a few public code libraries (three.js and the like, owner 2026-12-06).
export const LIBRARY_HOSTS = ["cdn.jsdelivr.net", "unpkg.com", "cdnjs.cloudflare.com"];
const LIBRARIES = LIBRARY_HOSTS.map(host => `https://${host}`).join(" ");
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' ${LIBRARIES}; connect-src ${LIBRARIES}; style-src 'unsafe-inline' ${LIBRARIES}; img-src data: blob: ${LIBRARIES}; media-src data: blob:; font-src data: ${LIBRARIES}; worker-src blob:">`;
const libraryUrl = (url: string) => { try { return LIBRARY_HOSTS.includes(new URL(url).host); } catch { return false; } };

const GOAL = `This should be the most exciting thing she sees today. When it opens she should gasp and want to go in.
Invent a world she has never seen, made for her: a real place with drama, light and danger, not an app screen. Choose your own colors and make them bold. Avoid the first idea anyone would have for this theme.
Keep her coming back, and help her spell these words without help.`;
const PAINTED_RULE = `No external files, no internet. A painter will make the background for your game: use it in CSS as var(--painting), for example background-image: var(--painting). Draw everything else with CSS, SVG, canvas or emoji.`;
const PAINTED_REPLY = `First write one line starting with SCENE: and one paragraph describing the painting. Then build the game on top of that painting. After the SCENE line, reply with only the HTML document.`;

const BOSS = `This is her Boss: the finale of her week in Sunny. She has already played her Quest; now everything she practiced this week comes together in one fight against a boss.
Make it intense and rewarding: real stakes, a boss she wants to beat, and a moment of triumph when she does. It should be the most exciting thing she plays all week, and she should want to play it again.
Impress her any way you can: graphics, 3D, motion, sound effects, story.`;
const LIBRARY_RULE = `You may load any public code library from ${LIBRARY_HOSTS.join(", ")} (for example three.js for 3D). Nothing else from outside: no other sites, no fetch, no image URLs; draw or generate everything else (CSS, SVG, canvas, WebGL, emoji, Web Audio).`;

/** What she must do in the game, by subject: the part every model must get right for her answers to count. */
function itemRules(child: SandboxChild): string {
  if (child.subject === "math") {
    const problems = child.problems ?? [];
    return `- Her ${problems.length} problems are in window.GAME_PARAMS.itemBindings: each has itemId, display and answer. She answers every problem at least once, alone, without help: never show the answer before she tries.
- After every answer, call window.fireAttemptEvent({domain: "math", target: "<the problem's itemId>", attemptedValue: "<what she entered>", correct: true or false}).`;
  }
  return `- She spells each of her ${child.words.length} words at least once, by typing or tapping letters. While she spells a word, do not show that word on screen; give a clue instead: Elli says it, a picture or emoji, or a sentence with a blank.
- After every spelling attempt, call window.fireAttemptEvent({domain: "spelling", target: "<the target word>", attemptedValue: "<what she typed>", correct: true or false}).`;
}

/** The one ask every model gets for this child. Its fingerprint proves the comparison was fair. */
export function buildAsk(child: SandboxChild, variant: Variant = "plain", bar?: string): Ask {
  const math = child.subject === "math";
  const boss = variant === "boss";
  const goal = boss ? BOSS : variant === "plain" ? "Make it something she will want to play again, and that helps her spell these words without help." : GOAL;
  const drawing = boss ? LIBRARY_RULE : variant === "painted" ? PAINTED_RULE : "No external files, no internet, no image URLs; draw with CSS, SVG, canvas or emoji.";
  const reply = variant === "painted" ? PAINTED_REPLY : "Reply with only the HTML document.";
  const work = math
    ? `What this assignment teaches: ${child.skill ?? "(not given)"}
Her ${(child.problems ?? []).length} problems: ${(child.problems ?? []).map(problem => problem.display).join("; ")}`
    : `Her ${child.words.length} ${boss ? "words to spell, alone and without help" : "spelling words"}: ${child.words.join(", ")}
Words she missed on her first check: ${child.missedWords.join(", ") || "none"}`;
  const library = child.library?.length ? `\nQuest and Boss games she already has in Sunny. Do not repeat or copy them; invent something new for her:\n${child.library.map(game => `- ${game}`).join("\n")}\n` : "";
  const prompt = `Build one ${math ? "math" : "spelling"} ${boss ? "Boss game" : "game"} for a child. It runs inside Sunny, a study helper for kids.

About her (her own profile; empty means we know nothing yet):
${child.soul.trim() || "(no profile yet)"}
Grade: ${child.grade}
${work}
${child.history ? `\nHow she has played Sunny's games so far:\n${child.history.trim()}\n` : ""}${library}${bar ? `\nThe bar: below is a Sunny game she chooses to play again. Match its energy and polish, but do not copy it; invent something new for her.\n<bar-game>\n${bar}\n</bar-game>\n` : ""}
${goal}

How the game must work:
- One complete, self-contained HTML document: inline CSS and JavaScript. ${drawing} It runs in a sandboxed frame about 900×650 pixels, with mouse or touch.
- Sunny's game contract is already loaded in the page, the same one Sunny's own games use. ${math ? "window.GAME_PARAMS.itemBindings holds her problems." : "window.GAME_PARAMS.words holds her words."}
- Elli is her companion and speaks for the game. To say anything aloud (${math ? "a problem" : "a word"}, a clue, an instruction, a cheer), call parent.postMessage({type: "narration_request", text: "<what to say>", reason: "<why>"}, "*"). Do not use speechSynthesis.
- At big moments (a streak, a miss, a win), call window.fireCompanionEvent("<moment>", {${math ? "itemId" : "word"}: "<${math ? "itemId" : "word"}>"}) so Elli can react.
${itemRules(child)}
- When she finishes, call window.sendNodeComplete({completed: true}).
- Keep instructions short and have Elli say them. A wrong answer never ends the game.

${reply}`;
  return { prompt, hash: crypto.createHash("sha256").update(prompt).digest("hex") };
}

/** A child's ask must not carry anything that names her (names, birth dates, medical details). Whole words only. */
export function assertAnonymous(text: string, banned: readonly string[]): void {
  const hit = banned.map(term => term.trim()).filter(Boolean).find(term => new RegExp(`(^|[^\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(text));
  if (hit) throw new Error(`sandbox_not_anonymous:${hit}`);
}

/** The HTML document in a model's reply, with or without a code fence. */
export function extractHtml(text: string): string {
  const fenced = text.match(/```(?:html)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  if (fenced && /<html[\s>]|<!doctype html/i.test(fenced)) return fenced;
  const start = text.search(/<!doctype html|<html[\s>]/i), end = text.toLowerCase().lastIndexOf("</html>");
  return start >= 0 && end > start ? text.slice(start, end + 7) : "";
}

/** Facts readable from the source before anything runs. */
export function staticChecks(html: string, child: SandboxChild): Check[] {
  // Any address outside the approved code libraries (the SVG namespace is a name, not a request), and any
  // request the game makes itself.
  const addresses = (html.match(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)<>]*/gi) ?? []).filter(url => !/^(?:https?:)?\/\/www\.w3\.org\//i.test(url) && !libraryUrl(url.startsWith("//") ? `https:${url}` : url));
  const external = [...addresses, ...(html.match(/\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket/g) ?? [])];
  const math = child.subject === "math";
  // A game may carry its words or problems, or take them from Sunny's contract.
  const missing = math
    ? (/GAME_PARAMS\s*\??\.\s*itemBindings/.test(html) ? [] : (child.problems ?? []).map(problem => problem.display).filter(display => !html.includes(display)))
    : /GAME_PARAMS\s*\??\.\s*words/.test(html) ? [] : child.words.filter(word => !html.toLowerCase().includes(word.toLowerCase()));
  const items = math ? "problems" : "words";
  return [
    { name: "game in reply", passed: html.length > 0, detail: html.length ? `${Math.round(html.length / 1000)}k characters` : "no HTML document in the reply" },
    { name: "no internet", passed: external.length === 0, detail: external.length ? `reaches outside: ${[...new Set(external)].slice(0, 3).join(" ")}` : "nothing outside the page" },
    { name: "reports answers", passed: /fireAttemptEvent|spelling-answer/.test(html), detail: /fireAttemptEvent|spelling-answer/.test(html) ? "reports each attempt" : "never reports an attempt" },
    { name: "says when done", passed: /sendNodeComplete|spelling-done/.test(html), detail: /sendNodeComplete|spelling-done/.test(html) ? "says when she finishes" : "never says it is done" },
    { name: "Elli speaks", passed: html.includes("narration_request") && !/speechSynthesis/.test(html), detail: html.includes("narration_request") ? (/speechSynthesis/.test(html) ? "asks Elli, but also uses the browser voice" : "speech goes to Elli") : "no speech for Elli (browser voice or silent)" },
    { name: `all her ${items} in the game`, passed: missing.length === 0, detail: missing.length ? `missing: ${missing.join(", ")}` : `every one of her ${items} is in the game` },
  ];
}

// Sunny's own game contract, inlined so the game stays offline. It reads its parameters from the page address,
// which a sandboxed frame does not have, so the child's are filled in right after it loads.
const CONTRACT = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/public/games/_contract.js"), "utf8").replace(/<\/script/gi, "<\\/script");
const contractFor = (child: SandboxChild) => `<script>${CONTRACT}</script><script>Object.assign(window.GAME_PARAMS,${JSON.stringify({ words: child.words, ...(child.subject === "math" ? { itemBindings: child.problems ?? [] } : {}), childId: child.id, childName: child.name ?? child.id, companion: "elli", companionName: "Elli", nodeId: "sandbox", sessionId: "sandbox" }).replace(/</g, "\\u003c")});
// Games that still use the browser voice are heard in Elli's voice too.
if(window.speechSynthesis){speechSynthesis.speak=u=>parent.postMessage({type:"narration_request",text:String(u&&u.text||""),reason:"speech"},"*");speechSynthesis.cancel=()=>{};}</script>`;
export const frameDoc = (html: string, child: SandboxChild) => { const head = `${CSP}${contractFor(child)}`; return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, match => `${match}${head}`) : `${head}${html}`; };
const attr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Load the game in a real browser, framed exactly as on the play page, and let a robot try one answer. */
export async function browserCheck(html: string, child: SandboxChild): Promise<{ checks: Check[]; screenshot?: string }> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 940, height: 700 } });
    const requests: string[] = [], errors: string[] = [], messages: Array<{ type?: string }> = [];
    await page.route("**/*", route => { const url = route.request().url(); if (libraryUrl(url)) return route.continue(); if (!url.startsWith("about:") && !url.startsWith("data:")) requests.push(url); return route.abort(); });
    page.on("console", message => { if (message.type() === "error" && !/Content Security Policy/i.test(message.text())) errors.push(message.text().slice(0, 160)); });
    page.on("pageerror", error => errors.push(error.message.slice(0, 160)));
    await page.exposeFunction("__sandboxMessage", (data: { type?: string }) => { messages.push(data); });
    await page.setContent(`<!doctype html><html><body style="margin:0"><iframe id="game" sandbox="allow-scripts" style="width:900px;height:650px;border:0" srcdoc="${attr(frameDoc(html, child))}"></iframe><script>addEventListener("message",event=>window.__sandboxMessage(event.data))</script></body></html>`);
    await page.waitForTimeout(2500);
    const frame = page.frames().find(row => row !== page.mainFrame());
    const visible = frame ? (await frame.locator("body").innerText({ timeout: 2000 }).catch(() => "")).toLowerCase() : "";
    const shown = child.words.filter(word => new RegExp(`\\b${word}\\b`, "i").test(visible));
    const screenshot = `data:image/png;base64,${(await page.locator("#game").screenshot()).toString("base64")}`;
    // The robot: press a start-like button, type into the first text box, press Enter and a check-like button.
    if (frame) {
      const start = frame.getByRole("button", { name: /start|play|go|begin|let'?s|ready/i }).first();
      if (await start.isVisible().catch(() => false)) await start.click({ timeout: 2000 }).catch(() => undefined);
      await page.waitForTimeout(800);
      const answered = () => messages.some(row => row.type === "spelling-answer" || row.type === "attempt_event");
      const box = frame.locator("input[type=text], input:not([type]), textarea").first();
      if (await box.isVisible().catch(() => false)) {
        await box.fill("zzz", { timeout: 2000 }).catch(() => undefined);
        await box.press("Enter").catch(() => undefined);
      } else {
        // Tap-keyboard games: tap a letter key a few times, or type on the keyboard the game listens to.
        const key = frame.getByRole("button", { name: /^z$/i }).first();
        if (await key.isVisible().catch(() => false)) for (let tap = 0; tap < 12 && !answered(); tap++) await key.click({ timeout: 1000 }).catch(() => undefined);
        else { await frame.locator("body").click({ timeout: 1000 }).catch(() => undefined); await page.keyboard.type("zzzzzzzzzzzz"); }
        await page.keyboard.press("Enter").catch(() => undefined);
      }
      await page.waitForTimeout(700);
      const check = frame.getByRole("button", { name: /check|submit|enter|done|go|spell|attack|throw|fire|✓|➜|→/i }).first();
      if (!answered() && await check.isVisible().catch(() => false)) await check.click({ timeout: 2000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
    }
    const answered = messages.some(row => row.type === "spelling-answer" || row.type === "attempt_event");
    return { screenshot, checks: [
      { name: "loads", passed: errors.length === 0 && visible.trim().length > 0, detail: errors.length ? `errors while loading or while the robot played: ${errors.slice(0, 2).join(" | ")}` : visible.trim() ? "shows a screen with no errors" : "blank screen" },
      { name: "no requests", passed: requests.length === 0, detail: requests.length ? `tried: ${requests.slice(0, 2).join(" ")}` : "asked for nothing outside" },
      { name: "words hidden at start", passed: shown.length === 0, detail: shown.length ? `first screen has the word ${shown.join(", ")} somewhere (often ordinary text, like a wrestling "match"; look before trusting it)` : "no spelling word on the first screen" },
      { name: "robot got an answer through", passed: answered, detail: answered ? "a robot's typed answer arrived" : "the simple robot could not finish a word (start screens, tap keyboards and custom buttons beat it); play it to be sure" },
    ] };
  } finally { await browser.close(); }
}

/** How a model is asked: any provider, the same request shape. Tests and dry runs pass their own. */
export type Asker = (request: AskRequest) => Promise<AskResult>;

/** Grok paints the model's scene for a game. The picture goes into the game itself, so the game stays offline. */
async function paintScene(scene: string, dry: boolean): Promise<string> {
  if (dry) return `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="650"><rect width="900" height="650" fill="#402060"/></svg>')}`;
  const apiKey = process.env.GROK_API_KEY?.trim();
  if (!apiKey) throw new Error("sandbox_missing_grok_key");
  const response = await fetch("https://api.x.ai/v1/images/generations", { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: process.env.GROK_IMAGE_MODEL?.trim() || "grok-imagine-image", prompt: `${scene} Painted background for a children's game. No text, letters or numbers.`, n: 1 }) });
  if (!response.ok) throw new Error(`sandbox_painting_failed:${response.status}`);
  const url = ((await response.json()) as { data?: Array<{ url?: string }> }).data?.[0]?.url;
  if (!url) throw new Error("sandbox_painting_no_url");
  const image = await fetch(url);
  if (!image.ok) throw new Error(`sandbox_painting_download_failed:${image.status}`);
  return `data:${image.headers.get("content-type") ?? "image/jpeg"};base64,${Buffer.from(await image.arrayBuffer()).toString("base64")}`;
}
const withPainting = (html: string, painting: string) => { const style = `<style>:root{--painting:url("${painting}")}</style>`; return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, match => `${match}${style}`) : `${style}${html}`; };

/** One game per model and child: the same ask, the same effort, whichever company made the model. */
export async function askModel(asker: Asker, model: string, ask: Ask, maxOutput = 64_000): Promise<Candidate> {
  const started = Date.now();
  try {
    const answer = await asker({ model, maxOutput, effort: EFFORT, messages: [{ role: "user", content: ask.prompt }] });
    const { text, inputTokens, outputTokens } = answer;
    const costUsd = costFor(model, inputTokens, outputTokens);
    const html = extractHtml(text);
    console.log(` 🎮 [spelling-sandbox] [game] [received] model=${model} chars=${html.length} tokens=${inputTokens + outputTokens} cost_usd=${costUsd.toFixed(3)} stop=${answer.stop}`);
    const scene = text.match(/^\s*SCENE:\s*(.+)$/m)?.[1]?.trim();
    return { model, ...(scene ? { scene } : {}), html, inputTokens, outputTokens, costUsd, ms: Date.now() - started, checks: [], ...(html ? {} : { error: `no game in the reply (stop=${answer.stop})` }) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(` 🎮 [spelling-sandbox] [game] [failed] model=${model} reason=${reason}`);
    return { model, html: "", inputTokens: 0, outputTokens: 0, costUsd: 0, ms: Date.now() - started, error: reason, checks: [] };
  }
}

/** A small working game, for a $0 run: proves the checks and the play page without any model. */
export function dryGame(child: SandboxChild): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font:22px system-ui;text-align:center;background:#fef3c7;margin:0;padding:24px}button,input{font:inherit;padding:8px 14px;border-radius:10px}#clue{font-size:64px}</style></head><body>
<h1>Practice game</h1><p>Listen, then spell the word.</p><div id="clue">🔊</div><p><button id="say">Hear it</button></p><p><input id="box" autocomplete="off"> <button id="check">Check</button></p><p id="note"></p>
<script>const words=window.GAME_PARAMS.words;let i=0;const say=()=>parent.postMessage({type:"narration_request",text:words[i],reason:"spelling_word"},"*");
document.getElementById("say").onclick=say;const check=()=>{const box=document.getElementById("box"),typed=box.value.trim(),correct=typed.toLowerCase()===words[i];
window.fireAttemptEvent({domain:"spelling",target:words[i],attemptedValue:typed,correct});if(!correct)window.fireCompanionEvent("miss",{word:words[i]});document.getElementById("note").textContent=correct?"Yes!":"Nice try, next one.";box.value="";i++;
if(i>=words.length){window.sendNodeComplete({completed:true});document.getElementById("note").textContent="All done!";}};
document.getElementById("check").onclick=check;document.getElementById("box").addEventListener("keydown",e=>{if(e.key==="Enter")check()});</script></body></html>`;
}

/** A small working math game, for a $0 run. */
export function dryMathGame(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font:22px system-ui;text-align:center;background:#dbeafe;margin:0;padding:24px}button,input{font:inherit;padding:8px 14px;border-radius:10px}#problem{font-size:56px}</style></head><body>
<h1>Practice boss</h1><div id="problem"></div><p><input id="box" inputmode="numeric" autocomplete="off"> <button id="check">Check</button></p><p id="note"></p>
<script>const items=window.GAME_PARAMS.itemBindings;let i=0;const show=()=>{document.getElementById("problem").textContent=items[i].display;parent.postMessage({type:"narration_request",text:items[i].display,reason:"problem"},"*")};
const check=()=>{const box=document.getElementById("box"),typed=box.value.trim(),correct=typed===String(items[i].answer);
window.fireAttemptEvent({domain:"math",target:items[i].itemId,attemptedValue:typed,correct});if(!correct)window.fireCompanionEvent("miss",{itemId:items[i].itemId});document.getElementById("note").textContent=correct?"Hit!":"Missed, next one.";box.value="";i++;
if(i>=items.length){window.sendNodeComplete({completed:true});document.getElementById("note").textContent="Boss down!";}else show()};
document.getElementById("check").onclick=check;document.getElementById("box").addEventListener("keydown",e=>{if(e.key==="Enter")check()});show();</script></body></html>`;
}

/** A $0 stand-in for every provider: the right practice game for whichever child the ask is about. */
const dryAsker = (children: SandboxChild[]): Asker => async request => {
  const prompt = String(request.messages[0]?.content ?? "");
  const child = children.find(row => row.subject === "math" ? (row.problems ?? []).every(problem => prompt.includes(problem.display)) && prompt.includes("math") : row.words.length > 0 && prompt.includes(row.words.join(", ")));
  if (!child) throw new Error("sandbox_dry_child_not_found");
  return { text: `${prompt.includes("SCENE:") ? "SCENE: A purple practice hall.\n" : ""}${child.subject === "math" ? dryMathGame() : dryGame(child)}`, inputTokens: 0, outputTokens: 0, stop: "end_turn" };
};

/** A fixed shuffle per run and child, so A, B and C never follow the order the models were asked in. */
export function blindOrder<T>(runId: string, caseId: string, items: T[]): T[] {
  const key = (index: number) => crypto.createHash("sha256").update(`${runId}:${caseId}:${index}`).digest("hex");
  return items.map((item, index) => ({ item, key: key(index) })).sort((a, b) => a.key.localeCompare(b.key)).map(row => row.item);
}

export const playable = (candidate: Candidate) => !candidate.error && candidate.html.length > 0 && candidate.checks.filter(check => ["game in reply", "no internet", "reports answers"].includes(check.name)).every(check => check.passed);

/** The kids' page: a name, one game at a time, a pick by picture. Reveal lives behind the grown-ups door. */
/** What it took to get this game: a first try that built nothing, a repair, and what each cost. */
const notesFor = (candidate: Candidate) => [
  ...(candidate.firstTry ? [`First try built nothing (${candidate.firstTry.error ?? "no game"}), $${candidate.firstTry.costUsd.toFixed(2)}; this is the second try.`] : []),
  ...(candidate.repair ? [`${candidate.repair.error ? "Repair failed" : "Repaired once"} ($${candidate.repair.costUsd.toFixed(2)}). First try had: ${candidate.repair.problems.join("; ")}`] : ["Worked as built, no repair."]),
];

export function renderPage(run: SandboxRun): string {
  const reveal: Record<string, unknown> = {};
  const rounds = run.cases.map(({ child, candidates }) => {
    const cards = blindOrder(run.runId, child.id, candidates).map((candidate, index) => {
      const card = `${child.id}:${String.fromCharCode(65 + index)}`;
      reveal[card] = { model: candidate.model, tokens: candidate.inputTokens + candidate.outputTokens, costUsd: Math.round(candidate.costUsd * 1000) / 1000, seconds: Math.round(candidate.ms / 1000), images: candidate.images ?? 0, scene: candidate.scene ?? null, error: candidate.error ?? null, checks: candidate.checks, notes: notesFor(candidate) };
      return { card, candidate };
    });
    // The kids see each maker's name (owner, 2026-12-06): they judge the game, not the brand.
    return { id: child.id, player: child.player ?? null, subject: child.subject ?? "spelling", all: cards.map(row => row.card), games: cards.filter(row => playable(row.candidate)).map(row => ({ card: row.card, label: labelFor(row.candidate.model), html: frameDoc(row.candidate.html, child), shot: row.candidate.screenshot ?? null })) };
  });
  const data = JSON.stringify({ runId: run.runId, variant: run.variant ?? "plain", players: run.pickers, rounds, reveal }).replace(/</g, "\\u003c");
  const template = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "play-page.html"), "utf8");
  return template.replace("/*DATA*/null", () => data);
}

/** Child files (`<id>.json`, shaped like SandboxChild) from a folder outside the repo. The owner copies them
 * there; the sandbox never opens Sunny's charts, and never writes back. */
export function loadChildren(directory: string): SandboxChild[] {
  if (path.resolve(directory).startsWith(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."))) throw new Error(`sandbox_children_inside_repo:${directory}`);
  return fs.readdirSync(directory).filter(file => file.endsWith(".json") && !file.startsWith("_")).sort().map(file => JSON.parse(fs.readFileSync(path.join(directory, file), "utf8")) as SandboxChild);
}

/** Terms that must never reach a model (names, birth dates, medical details): `_banned.json` beside the child files. */
export function loadBanned(directory: string): string[] {
  const file = path.join(directory, "_banned.json");
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as string[]) : [];
}

export async function runSandbox(input: { models: string[]; variant?: Variant; caseIds?: string[]; childrenDir?: string; maxOutput?: number; bar?: string; pickers?: string[]; dry?: boolean; maxTokens?: number; maxCostUsd?: number; outputRoot?: string; asker?: Asker; skipBrowser?: boolean }): Promise<{ run: SandboxRun; file: string }> {
  const pool = input.childrenDir ? loadChildren(input.childrenDir) : SANDBOX_CHILDREN;
  const children = pool.filter(child => !input.caseIds?.length || input.caseIds.includes(child.id));
  // Children are anonymous (owner, 2026-12-06): a real child's id is refused from any source.
  for (const child of children) if (REAL_CHILDREN.has(child.id.toLowerCase())) throw new Error(`sandbox_real_child_refused:${child.id}`);
  // Every model is known and priced before anything is spent.
  for (const model of input.models) { providerFor(model); costFor(model, 0, 0); }
  const bar = input.bar ? fs.readFileSync(input.bar, "utf8") : undefined;
  // Every ask is built and checked for names before any model is asked.
  const banned = input.childrenDir ? loadBanned(input.childrenDir) : [];
  const asks = new Map(children.map(child => [child.id, buildAsk(child, input.variant ?? "plain", bar)]));
  for (const ask of asks.values()) assertAnonymous(ask.prompt, banned);
  console.log(` 🎮 [spelling-sandbox] [asks] [anonymous] children=${children.length} banned_terms=${banned.length}`);
  const cap = input.maxTokens ?? 200_000, variant = input.variant ?? "plain";
  const runId = new Date().toISOString().replace(/[:.]/g, "-") + `-${variant}` + (input.dry ? "-dry" : "");
  const run: SandboxRun = { runId, createdAt: new Date().toISOString(), variant, pickers: input.pickers ?? ["Ila", "Reina", "Saori"], cases: [] };
  const asker = input.asker ?? (input.dry ? dryAsker(children) : (request: AskRequest) => askText(request));
  let tokens = 0, spent = 0;
  for (const child of children) {
    const ask = asks.get(child.id)!, candidates: Candidate[] = [];
    // The models build in parallel for one child; both caps are checked before each child.
    const stop = tokens >= cap ? `token cap ${cap} reached; not asked` : input.maxCostUsd !== undefined && spent >= input.maxCostUsd ? `cost cap $${input.maxCostUsd} reached; not asked` : "";
    if (stop) console.log(` 🎮 [spelling-sandbox] [child] [skipped] child=${child.id} reason=${stop}`);
    const asked = stop
      ? input.models.map(model => ({ model, html: "", inputTokens: 0, outputTokens: 0, costUsd: 0, ms: 0, error: stop, checks: [] } as Candidate))
      : await Promise.all(input.models.map(model => askModel(asker, model, ask, input.maxOutput)));
    for (const candidate of asked) {
      tokens += candidate.inputTokens + candidate.outputTokens;
      spent += candidate.costUsd;
      if (candidate.html && variant === "painted") {
        try {
          if (!candidate.scene) throw new Error("no SCENE line in the reply");
          candidate.html = withPainting(candidate.html, await paintScene(candidate.scene, Boolean(input.dry)));
          candidate.images = 1;
          console.log(` 🎮 [spelling-sandbox] [painting] [added] model=${candidate.model} child=${child.id}`);
        } catch (error) { console.error(` 🎮 [spelling-sandbox] [painting] [skipped] model=${candidate.model} child=${child.id} reason=${error instanceof Error ? error.message : error}`); }
      }
      if (candidate.html) {
        candidate.checks = staticChecks(candidate.html, child);
        if (!input.skipBrowser) {
          const browser = await browserCheck(candidate.html, child).catch(error => ({ checks: [{ name: "loads", passed: false, detail: `browser check failed: ${error instanceof Error ? error.message : error}` }], screenshot: undefined }));
          candidate.checks.push(...browser.checks);
          candidate.screenshot = browser.screenshot;
        }
        console.log(` 🎮 [spelling-sandbox] [checks] [${candidate.checks.every(check => check.passed) ? "all-passed" : "some-failed"}] model=${candidate.model} child=${child.id} ${candidate.checks.filter(check => !check.passed).map(check => check.name).join(",")}`);
      }
      candidates.push(candidate);
    }
    run.cases.push({ child, ask, candidates });
  }
  const directory = path.join(input.outputRoot ?? path.join(process.cwd(), "outputs/spelling-creative-sandbox"), runId);
  fs.mkdirSync(directory, { recursive: true });
  for (const { child, candidates } of run.cases) for (const candidate of candidates) if (candidate.html) fs.writeFileSync(path.join(directory, `${child.id}-${candidate.model}.html`), candidate.html);
  fs.writeFileSync(path.join(directory, "run.json"), JSON.stringify({ ...run, cases: run.cases.map(row => ({ ...row, candidates: row.candidates.map(({ html: _html, screenshot: _shot, ...rest }) => rest) })) }, null, 2));
  const file = path.join(directory, "index.html");
  fs.writeFileSync(file, renderPage(run));
  console.log(` 🎮 [spelling-sandbox] [page] [written] file=${file} cases=${run.cases.length} models=${input.models.length} tokens=${tokens} cost_usd=${spent.toFixed(2)}`);
  return { run, file };
}

/** Re-run the checks on a finished run's saved games and rewrite its page. No model is called. */
export async function recheckRun(directory: string): Promise<string> {
  const saved = JSON.parse(fs.readFileSync(path.join(directory, "run.json"), "utf8")) as SandboxRun;
  for (const { child, candidates } of saved.cases) for (const candidate of candidates) {
    const file = path.join(directory, `${child.id}-${candidate.model}.html`);
    candidate.html = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    if (!candidate.html) continue;
    const browser = await browserCheck(candidate.html, child);
    candidate.checks = [...staticChecks(candidate.html, child), ...browser.checks];
    candidate.screenshot = browser.screenshot;
    console.log(` 🎮 [spelling-sandbox] [recheck] [${candidate.checks.every(check => check.passed) ? "all-passed" : "some-failed"}] model=${candidate.model} child=${child.id} ${candidate.checks.filter(check => !check.passed).map(check => check.name).join(",")}`);
  }
  fs.writeFileSync(path.join(directory, "run.json"), JSON.stringify({ ...saved, cases: saved.cases.map(row => ({ ...row, candidates: row.candidates.map(({ html: _html, screenshot: _shot, ...rest }) => rest) })) }, null, 2));
  const page = path.join(directory, "index.html");
  fs.writeFileSync(page, renderPage(saved));
  console.log(` 🎮 [spelling-sandbox] [page] [rewritten] file=${page}`);
  return page;
}

// Problems code can see for itself. The robot's clumsiness is not one: it cannot play every game.
const REPAIRABLE = ["game in reply", "no internet", "reports answers", "says when done", "loads", "no requests"];
const PAINTING = /<style>:root\{--painting:url\("[^"]*"\)\}<\/style>/;

/** Each inline script that will not even parse, with its line, so a model can find it. */
export function scriptErrors(html: string): string[] {
  return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].flatMap((match, index) => {
    try { new vm.Script(match[1]!); return []; } catch (error) {
      const line = Number(String((error as Error).stack ?? "").match(/evalmachine\.<anonymous>:(\d+)/)?.[1] ?? 0);
      const text = line ? match[1]!.split("\n")[line - 1]?.trim().slice(0, 200) : "";
      return [`script ${index + 1} does not parse: ${(error as Error).message}${text ? ` at: ${text}` : ""}`];
    }
  });
}

/** One repair round, the same rule for every model: a game with a problem code can see goes back to the model
 * that built it, with its own game, the problems and a screenshot, and comes back whole. */
export async function repairRun(directory: string, maxOutput = 64_000, asker: Asker = request => askText(request)): Promise<string> {
  const saved = JSON.parse(fs.readFileSync(path.join(directory, "run.json"), "utf8")) as SandboxRun;
  for (const { child, ask, candidates } of saved.cases) for (const candidate of candidates) {
    const file = path.join(directory, `${child.id}-${candidate.model}.html`);
    candidate.html = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    if (!candidate.html || candidate.repair) continue;
    const browser = await browserCheck(candidate.html, child);
    const checks = [...staticChecks(candidate.html, child), ...browser.checks];
    const problems = [...checks.filter(check => !check.passed && REPAIRABLE.includes(check.name)).map(check => `${check.name}: ${check.detail}`), ...scriptErrors(candidate.html)];
    if (!problems.length) continue;
    const painting = candidate.html.match(PAINTING)?.[0];
    const game = candidate.html.replace(PAINTING, "");
    const feedback = `Sunny tested your game in a browser. It has these problems:\n${problems.map(row => `- ${row}`).join("\n")}\n\nThe screenshot is its first screen. Fix the problems and keep everything else. ${painting ? "The painting is still provided as var(--painting). " : ""}Reply with only the whole fixed HTML document.`;
    const shot = browser.screenshot?.replace(/^data:image\/png;base64,/, "");
    const started = Date.now();
    try {
      const answer = await asker({ model: candidate.model, maxOutput, effort: EFFORT, messages: [
        { role: "user", content: ask.prompt },
        { role: "assistant", content: game },
        { role: "user", content: [...(shot ? [{ type: "image" as const, pngBase64: shot }] : []), { type: "text" as const, text: feedback }] },
      ] });
      const { text, inputTokens, outputTokens } = answer;
      const costUsd = costFor(candidate.model, inputTokens, outputTokens);
      const fixed = extractHtml(text);
      candidate.repair = { costUsd, inputTokens, outputTokens, problems, firstChecks: checks, ...(fixed ? {} : { error: `no game in the reply (stop=${answer.stop})` }) };
      if (fixed) { candidate.html = painting ? withPainting(fixed, painting.match(/url\("([^"]*)"\)/)![1]!) : fixed; fs.writeFileSync(file, candidate.html); }
      console.log(` 🎮 [spelling-sandbox] [repair] [${fixed ? "received" : "empty"}] model=${candidate.model} child=${child.id} problems=${problems.length} cost_usd=${costUsd.toFixed(3)} seconds=${Math.round((Date.now() - started) / 1000)}`);
    } catch (error) {
      candidate.repair = { costUsd: 0, inputTokens: 0, outputTokens: 0, problems, firstChecks: checks, error: error instanceof Error ? error.message : String(error) };
      console.error(` 🎮 [spelling-sandbox] [repair] [failed] model=${candidate.model} child=${child.id} reason=${candidate.repair.error}`);
    }
  }
  for (const { candidates } of saved.cases) for (const candidate of candidates) delete (candidate as Partial<Candidate>).html;
  fs.writeFileSync(path.join(directory, "run.json"), JSON.stringify(saved, null, 2));
  return recheckRun(directory);
}

if (process.argv.some(value => value.startsWith("--repair="))) {
  const target = path.resolve(process.argv.find(value => value.startsWith("--repair="))!.split("=").slice(1).join("="));
  const max = process.argv.find(value => value.startsWith("--max-output="));
  repairRun(target, max ? Number(max.split("=")[1]) : undefined).catch(error => { console.error(` 🎮 [spelling-sandbox] [repair] [failed] reason=${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
} else if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href && process.argv.some(value => value.startsWith("--recheck="))) {
  recheckRun(path.resolve(process.argv.find(value => value.startsWith("--recheck="))!.split("=").slice(1).join("="))).catch(error => { console.error(` 🎮 [spelling-sandbox] [recheck] [failed] reason=${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
} else if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const arg = (name: string) => process.argv.find(value => value.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
  const list = (value: string | undefined) => value?.split(",").map(row => row.trim()).filter(Boolean);
  runSandbox({
    models: list(arg("models")) ?? ["claude-sonnet-5", "claude-sonnet-5-5", "claude-opus-5-5"],
    variant: (arg("set") ?? "plain") as Variant,
    caseIds: list(arg("cases")),
    childrenDir: arg("children"),
    maxOutput: arg("max-output") ? Number(arg("max-output")) : undefined,
    bar: arg("bar"),
    pickers: list(arg("pickers")),
    dry: process.argv.includes("--dry"),
    maxTokens: arg("max-tokens") ? Number(arg("max-tokens")) : undefined,
    maxCostUsd: arg("max-cost-usd") ? Number(arg("max-cost-usd")) : undefined,
  }).catch(error => { console.error(` 🎮 [spelling-sandbox] [run] [failed] reason=${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
}
