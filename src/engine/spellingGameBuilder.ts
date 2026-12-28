import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import vm from "vm";
import { thumbnailUrlForActivity } from "../shared/activityPresentation";
import { getChildChart, type ChildChart } from "../profiles/childChart";
import { mathItemBindings } from "../profiles/childExperiencePacket";
import { resolveChildContextDir } from "../utils/contextRoot";
import { runMathProviderStage } from "./adaptiveMathDiscovery";
import { engagementTheoryEvidenceContext } from "./engagementTheory";
import { requestForModel } from "./plannerTransport";
import { childFeedbackLines } from "./plannerIntrospection";
import { chromium } from "playwright";
import { collectGameLayout, layoutCoverageProblems } from "../shared/layoutCoverage";
import { captureGame } from "./prebuiltBoard";
import { childCycles, encounterHistory, gameTrackRecord } from "./gameTrackRecord";
import { boardOwningNode } from "./learningBoardInstances";
import { currentUsageContext, runWithUsageContext, type UsageContext } from "../server/usageContext";
import {
  getLearningCycle,
  transitionLearningCycle,
  type LearningCycleNodeContract,
  type LearningCycleRecordV2,
  type LearningCycleRepositoryOptions,
} from "./learningCycleRepository";

/**
 * Builds the spelling game Sunny makes for one child, from her chart and the Planner's story for the stop.
 * It is the spelling sandbox's builder (PR #51), which won the 2026-11-03 dinner test, moved into Sunny:
 * one ask, the checks code can see, one repair round. Code owns the measurement: it loads Sunny's game
 * contract, keeps the game off the internet, and requires every word to open through `openSpellingItem`
 * so each answer binds to her frozen item. Everything else about the game is the model's.
 */
export type SpellingGameClient = { messages: { stream: (request: Anthropic.Messages.MessageStreamParams) => {
  finalMessage: () => Promise<Anthropic.Messages.Message>; abort?: () => void; on?: (event: "streamEvent", listener: () => void) => unknown } } };

/** The builder for every generated game except a Quest or Boss; swap it with SUNNY_SPELLING_GAME_MODEL (see AGENTS.md). */
export const spellingGameModel = () => process.env.SUNNY_SPELLING_GAME_MODEL?.trim() || "claude-sonnet-5-5";
/** Owner 2026-12-07, after a five-model Boss bench both children loved: Opus 5.5 builds every Quest and Boss
 * (swap it with SUNNY_QUEST_BOSS_MODEL); Sonnet 5.5 builds everything else. */
export const gameBuilderModel = (node: { role: string }) => node.role === "quest" || node.role === "boss"
  ? process.env.SUNNY_QUEST_BOSS_MODEL?.trim() || "claude-opus-5-5" : spellingGameModel();
const MAX_OUTPUT = 128_000;
const CONTRACT_TAG = '<script src="/games/_contract.js"></script>';
/** A game's own security rule removed, whatever version wrote it: games saved before 2026-12-07 carry one that allows no
 * library, and a rebuild must never keep it (Sunny adds the current one when it binds the game). */
export const withoutSecurityRule = (html: string) => html.replace(/<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*>/gi, "");
/** Public code libraries (npm packages such as three.js) a game may load; nothing else outside the page (owner, 2026-12-07). */
export const LIBRARY_HOSTS = ["https://cdn.jsdelivr.net", "https://unpkg.com", "https://cdnjs.cloudflare.com"] as const;
const hosts = LIBRARY_HOSTS.join(" ");
export const GAME_CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline' ${hosts}; style-src 'self' 'unsafe-inline' ${hosts}; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: ${hosts}; connect-src 'none'">`;
/** What a Quest or Boss is for, said to its builder as facts (FREE-01: what it is and how it is done are the builder's). */
const OWNER_WISH = "Owner, 2026-12-15: wants Quest and Boss to be big ordeals; leaves what they are, how they are done and how they are tracked to you. He liked the 3D games.";
export const ENCOUNTER_GOAL = {
  quest: `This is her Quest: a surprise she did not know was coming, and a check of what she can now do on her own with things she has not seen before.\n${OWNER_WISH}`,
  boss: `This is her Boss: the finale, where everything she practiced comes together, checked on her own.\n${OWNER_WISH}`,
} as const;
/** The kiosk's screen in CSS pixels (Saori, 2026-12-12: 2940×1846 device pixels at 2×). */
export const KIOSK_SCREEN = { width: 1470, height: 923 } as const;
/** GAME-01 (2026-12-12): "a frame about 900×650" made a game that used 43% of her screen. The game owns the whole window. */
const WHOLE_WINDOW = `It fills the whole window, with mouse or touch: her kiosk screen is ${KIOSK_SCREEN.width}×${KIOSK_SCREEN.height}.`;
const LIBRARY_RULE = `You may load any public code library (npm packages, for example three.js for 3D) from ${LIBRARY_HOSTS.join(", ")}. Nothing else from outside: no other sites, no fetch, no image URLs; draw or generate everything else (CSS, SVG, canvas, WebGL, emoji, Web Audio).`;

/** Her demographics as her records state them (GAME-01): an empty list or an unset flag is a default, not a fact,
 * and stating it ("diagnoses: []", "iepActive: false") contradicted the records about her in the same brief. */
export function statedDemographics(facts: ChildChart["demographics"]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(facts ?? {}).filter(([, value]) => value !== false && value !== null && value !== undefined && value !== ""
    && !(Array.isArray(value) && value.length === 0)));
}

/** What her chart says about her, how she has played this homework's games so far, and what she said about Sunny's games. */
function childFacts(cycle: LearningCycleRecordV2, rootDir: string) {
  const chart = getChildChart(cycle.childId, { rootDir });
  // Each game she played with its track record and her tutor's keep / fix / retire note (2026-11-10).
  const played = gameTrackRecord(cycle, { rootDir }).map(row => ({ stop: row.title, game: row.game, answers: row.answers, correct: row.right,
    minutesToFirstAnswer: row.minutesToFirstAnswer, ...(row.tutorNote ? { tutorNote: row.tutorNote } : {}), ...(row.outsideTutor ? { outsideTutor: row.outsideTutor } : {}) }));
  // Her latest wrong answers on this homework, as she gave them: the bench games that worked aimed at exactly these (2026-12-07).
  const missesThisHomework = cycle.observations.filter(row => row.result?.correct === false && typeof row.childResponse === "string")
    .slice(-15).map(row => ({ item: row.prompt?.slice(0, 200) || row.itemId, sheGave: row.childResponse!.slice(0, 80) }));
  return { identity: chart.identity, demographics: statedDemographics(chart.demographics), childVoice: chart.childVoice, engagementEvidence: engagementTheoryEvidenceContext(chart.engagementTheory), playedThisHomework: played, missesThisHomework, whatSheSaidAboutSunnysGames: childFeedbackLines(cycle, { rootDir }) };
}

/** The game a step builds from, when the Planner named one (owner, 2026-11-09: a game she loved keeps its mechanic): a node
 * on this homework, or `<homeworkId>/<nodeId>` from her shelf (contract 64), for any stop, Quest and Boss included (FREE-01). */
function gameSource(cycle: LearningCycleRecordV2, ref: string | undefined, rootDir: string): { source: LearningCycleNodeContract; file: string } | undefined {
  if (!ref) return undefined;
  const slash = ref.indexOf("/");
  let owner: LearningCycleRecordV2 | undefined = cycle, nodeId = ref;
  if (slash > 0) {
    const file = path.join(resolveChildContextDir(cycle.childId, { rootDir }), "homework", "cycles", `${ref.slice(0, slash)}.json`);
    try { owner = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) as LearningCycleRecordV2 : undefined; } catch { owner = undefined; }
    if (owner && owner.childId !== cycle.childId) owner = undefined;
    nodeId = ref.slice(slash + 1);
  }
  const source = owner?.nodes.find(row => row.nodeId === nodeId);
  const local = source?.artifactBinding?.localArtifactPath;
  const file = local ? path.join(resolveChildContextDir(cycle.childId, { rootDir }), local) : "";
  return source && file && fs.existsSync(file) ? { source, file } : undefined;
}

export function buildFromSection(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; rootDir: string }, content: string): string {
  const found = gameSource(input.cycle, input.node.buildFrom, input.rootDir);
  if (!found) {
    if (input.node.buildFrom) console.log(` 🎮 [spelling-game] [build-from] [missing] node=${input.node.nodeId} from=${input.node.buildFrom}`);
    return "";
  }
  const { source, file } = found;
  const html = withoutSecurityRule(fs.readFileSync(file, "utf8")).replace(CONTRACT_TAG, "");
  const change = input.node.repairChange?.trim();
  console.log(` 🎮 [spelling-game] [build-from] [included] node=${input.node.nodeId} from=${input.node.buildFrom} chars=${html.length}${change ? " repair=yes" : ""}`);
  // Contract 64: a repair is the same game with one change her tutor named; everything else stays as she knows it.
  const repair = change ? ` Her tutor ordered one repair to it for her: "${change}". Make that change, and change only this: keep everything else she knows exactly as it is.` : "";
  return `

Start from "${source.title}", a game she already played. She knows how it works, so keep its mechanic, its look and its steps; change what is behind each door and put in ${content}. Its old content was written for other ${content.includes("problem") ? "problems" : "words"}: replace all of it.${repair} Her tutor's story and aim for this stop (above) still apply. The game she played:
${html}`;
}

/** The companion door, said to every game builder (owner, 2026-12-13: "feel free to use the companion in any type of game if
 * it's warranted. Be creative, be thoughtful."). Code keeps one truth rule: her words are hers, spoken in her own voice. */
export const companionDoor = (companion: string) => `${companion} is her companion and part of Sunny; she sees each step and moment, and window.GAME_PARAMS.companionName holds her name. Feel free to use her in the game if it is warranted: a character in your world, a rival, a guide, a cameo, or no part at all. Be creative, be thoughtful. Anything you want her to say or react to goes through window.fireCompanionEvent("<moment>", {...}): she answers in her own words and voice, so never write her lines on screen.`;

export function buildSpellingGameAsk(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; rootDir: string }): string {
  const { node } = input;
  const words = node.academicTarget.targets;
  const companion = getChildChart(input.cycle.childId, { rootDir: input.rootDir }).companion.displayName || "her companion";
  return `Build one spelling game for a child. It runs inside Sunny, her study helper.

About her, from her chart:
${JSON.stringify(childFacts(input.cycle, input.rootDir), null, 2)}
Children and their parents count each dash or box on screen as one letter: a box still empty after the whole word is typed reads as a missing letter.

Her ${words.length} words for this game: ${words.join(", ")}
This stop on her map, as her tutor wrote it:
- Title: ${node.title}
- Story: ${node.theme}
- What it is for: ${node.openingScreen.purpose}${node.focus ? `\n- What this game is aimed at: ${node.focus}` : ""}${buildFromSection(input, "her words for this game")}

${goalSection(input, "The goal: it helps her spell these words without help.")}

How the game must work:
- One complete HTML document with inline CSS and JavaScript. ${LIBRARY_RULE} ${WHOLE_WINDOW}
- Sunny's game contract is already loaded in the page. Her words arrive at play time in window.GAME_PARAMS.words. Read them from there, never write them into the game's code: the words above are this time's, and Sunny can bring the game back later with new words.
- Before she spells each word, call window.openSpellingItem("<the word>", "<progress, like Lantern 2 of 8>"). The narrator then says the word for her.
- While she spells a word, do not show that word on screen.
- After every spelling attempt, call window.fireAttemptEvent({domain: "spelling", target: "<the word>", attemptedValue: "<what she typed>", correct: true or false}).
- Sunny has a narrator voice, separate from ${companion}, that can read text on screen aloud. Whether the game uses it, and for what, is your choice. To have on-screen text read, show it, report it with window.reportStep, then call parent.postMessage({type: "narration_request", text: "<the same on-screen text>", reason: "<why>"}, "*"). The page's speechSynthesis is not Sunny's voice.
- ${companionDoor(companion)}
- She spells each word at least once.
- Each time she reaches a new step, call window.reportStep("<short step name>", "<the instruction on screen>"). Her companion and her session retro see the step.
- Nothing covers what she needs: put data-sunny-key on the pieces she must read to play (a rule sign, a target), and never let instruction text, banners or overlays sit on top of them or of any button or input. Sunny renders your game and sends it back if anything is covered.
- Each time the game shows her a hint, a worked example or part of the word, call window.reportHint("<the word>", "<what the hint showed her>") first. Answers after a hint are saved as helped, so her own answers stay honest. A game that shows no hints at all puts data-sunny-no-help on its <body> instead.
- When she finishes, call window.sendNodeComplete({completed: true}). ${MECHANIC_LINE}

Reply with only the HTML document.`;
}

const askFileIn = (draftDir: string) => path.join(draftDir, "provider-receipts", "generated-game-1.ask.txt");
const MECHANIC_LINE = `If you like, say in one line what she does in the game on <body data-sunny-mechanic="...">; Sunny records it.`;
/** A Quest or Boss is told what it is for and, as facts from her record, the Quest and Boss games she already had. */
function goalSection(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; rootDir: string }, practiceGoal: string): string {
  const role = input.node.role;
  if (role !== "quest" && role !== "boss") return practiceGoal;
  const had = encounterHistory(childCycles(input.cycle.childId, { rootDir: input.rootDir }), { childId: input.cycle.childId, domain: input.cycle.domain });
  return `${ENCOUNTER_GOAL[role]}${had.length ? `\n\nHer earlier Quest and Boss games, from her record:\n${had.map(card => `- ${JSON.stringify(card)}`).join("\n")}` : ""}`;
}

/** The ask for a math game: her chart, the stop, and how Sunny's contract works; each problem with its answer, as a spelling game knows her words. */
export function buildMathGameAsk(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; rootDir: string }): string {
  const { node } = input;
  const lines = gameItemLines(node);
  const companion = getChildChart(input.cycle.childId, { rootDir: input.rootDir }).companion.displayName || "her companion";
  return `Build one math game for a child. It runs inside Sunny, her study helper.

About her, from her chart:
${JSON.stringify(childFacts(input.cycle, input.rootDir), null, 2)}

Her ${lines.length} problems for this game (id: problem, how she answers, the answer):
${lines.join("\n")}
This stop on her map, as her tutor wrote it:
- Title: ${node.title}
- Story: ${node.theme}
- What it is for: ${node.openingScreen.purpose}${node.focus ? `\n- What this game is aimed at: ${node.focus}` : ""}${buildFromSection(input, "her problems for this game")}

${goalSection(input, "The goal: it helps her solve these problems on her own.")}

How Sunny's game contract works:
- The game is one HTML document with inline CSS and JavaScript. ${LIBRARY_RULE} ${WHOLE_WINDOW}
- Sunny's contract is already loaded. Her problems arrive at play time in window.GAME_PARAMS.itemBindings, each {itemId, display, answer}, with options [{id, label}] when she picks one. Read them from there, never write them into the game's code: the problems above are this time's, and Sunny can bring the game back later with new problems.
- window.openItem("<itemId>", "<progress, like Camp 2 of 6>") opens a problem. Sunny keeps what is on screen at that moment; an answer already showing counts as help.
- window.fireAttemptEvent({target: "<itemId>", attemptedValue: "<her answer: digits, or the option id shown in brackets above, like odd>"}) reports her answer. Report every answer she gives, retries too; Sunny scores each one.
- Sunny has a narrator voice, separate from ${companion}, that can read text on screen aloud. Whether the game uses it, and for what, is your choice. To have on-screen text read, show it, report it with window.reportStep, then call parent.postMessage({type: "narration_request", text: "<the same on-screen text>", reason: "<why>"}, "*"). The page's speechSynthesis is not Sunny's voice.
- ${companionDoor(companion)}
- window.reportStep("<short step name>", "<the instruction on screen>") each time she reaches a new step. Her companion and her session retro see the step.
- Nothing covers what she needs: put data-sunny-key on the pieces she must read to play (a rule sign, a target), and never let instruction text, banners or overlays sit on top of them or of any button or input. Sunny renders your game and sends it back if anything is covered.
- window.reportHint("<itemId>", "<what the hint showed her>") each time the game shows her a hint, a worked example or part of the answer, before she answers. Answers after a hint are saved as helped, so her own answers stay honest. A game that shows no hints at all puts data-sunny-no-help on its <body> instead.
- window.sendNodeComplete({completed: true}) ends the game. ${MECHANIC_LINE}

Reply with only the HTML document.`;
}

/** The HTML document in a model's reply, with or without a code fence. */
export function extractHtml(text: string): string {
  const fenced = text.match(/```(?:html)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  if (fenced && /<html[\s>]|<!doctype html/i.test(fenced)) return fenced;
  const start = text.search(/<!doctype html|<html[\s>]/i), end = text.toLowerCase().lastIndexOf("</html>");
  return start >= 0 && end > start ? text.slice(start, end + 7) : "";
}

/** Each math problem as the builder sees it: its id, its text, how she answers, and the answer (2026-11-23: so the game can tell her). */
export function gameItemLines(node: LearningCycleNodeContract): string[] {
  return Object.values(node.evidenceContract.itemContracts ?? {}).map(item => {
    const answers = item.response.mode === "selection"
      ? `she picks one: ${item.response.options.map(option => `${option.label} [${option.id}]`).join(", ")}`
      : item.response.mode === "numeric" ? `she gives a number${item.response.unit ? ` in ${item.response.unit}` : ""}` : `she ${item.response.mode === "construction" ? "builds it" : "explains it"}`;
    const answer = item.response.mode === "selection" ? item.response.options.filter(option => option.correct).map(option => `${option.label} [${option.id}]`).join(" or ")
      : item.response.mode === "numeric" ? `${item.response.expected}${item.response.unit ? ` ${item.response.unit}` : ""}`
      : item.response.mode === "construction" ? item.response.successDescription : "";
    return `- ${item.id}: ${item.prompt} (${answers}${answer ? `; answer: ${answer}` : ""})`;
  });
}

/** Problems code can see in a game before she plays it, for any subject. */
export function gameProblems(html: string, domain: string): string[] {
  if (domain === "spelling") return spellingGameProblems(html);
  const problems = spellingGameProblems(html).filter(row => !row.includes("openSpellingItem"));
  // Ila, 2026-11-25: a game with ids written in reports her answers under another board's problems, and they are lost.
  const written = [...new Set([...html.matchAll(/["']([\w-]+-r\d+-step-problem-\d+)["']/g)].map(match => match[1]!))];
  return [...(/openItem\s*\(/.test(html) ? [] : ["it never calls window.openItem before a problem, so no answer can count"]),
    ...(written.length ? [`it writes problem ids into its code (${written.slice(0, 3).join(", ")}); read each problem's itemId from window.GAME_PARAMS.itemBindings so her answers count`] : []),
    ...problems];
}

/** Contract 64, honest inputs (Reina 11/27): a game either reports each hint it shows, or declares it shows none,
 * so her answers are saved as on her own or helped, never as help unknown. */
export function reportsHelpHonestly(html: string): boolean {
  return /reportHint\s*\(/.test(html) || /<body[^>]*\bdata-sunny-no-help\b/i.test(html);
}

/** Problems code can see in a game before she plays it: each would break her measurement or her safety. */
export function spellingGameProblems(html: string): string[] {
  if (!html) return ["no HTML document in the reply"];
  const approved = (found: string) => LIBRARY_HOSTS.some(host => new RegExp(`^(?:src|href)\\s*=\\s*["']\\s*${host.replace(/[.]/g, "\\.")}/`, "i").test(found));
  const imports = [...html.matchAll(/\b(?:import\s*\(\s*|from\s+)["'](https?:)?\/\/[^"']+["']/gi)].map(match => match[0]).filter(found => !LIBRARY_HOSTS.some(host => found.includes(`"${host}/`) || found.includes(`'${host}/`)));
  const external = [...imports, ...(html.match(/(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\/[^"']+|\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|@import\s+url\(\s*["']?https?:/gi) ?? []).filter(found => !approved(found))];
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].flatMap((match, index) => {
    try { new vm.Script(match[1]!); return []; } catch (error) { return [`script ${index + 1} does not parse: ${(error as Error).message}`]; }
  });
  return [
    ...(external.length ? [`it reaches outside the page: ${[...new Set(external)].slice(0, 3).join(" ")}`] : []),
    ...(/openSpellingItem\s*\(/.test(html) ? [] : ["it never calls window.openSpellingItem before a word, so no answer can count"]),
    ...(/fireAttemptEvent\s*\(/.test(html) ? [] : ["it never reports an attempt with window.fireAttemptEvent"]),
    ...(/sendNodeComplete\s*\(/.test(html) ? [] : ["it never says it is done with window.sendNodeComplete"]),
    ...(/speechSynthesis|SpeechSynthesisUtterance/.test(html) ? ["it uses the browser voice (speechSynthesis), and no robot voice reaches her (owner, 2026-12-09): have on-screen text read with narration_request, and let her companion speak through fireCompanionEvent"] : []),
    ...(reportsHelpHonestly(html) ? [] : ["it never says how it helps: call window.reportHint before each hint it shows, or put data-sunny-no-help on <body> if it shows no hints, so her answers are not saved as help unknown"]),
    // Her companion and her retro see each step only when the game reports it (2026-11-10: 0 of 16 games did).
    ...(/reportStep\s*\(/.test(html) ? [] : ["it never reports her step with window.reportStep, so her companion cannot see where she is"]),
    ...scripts,
  ];
}

/** Less of her screen than this and the game goes back through its repair round (GAME-01: a 900×650 page used 43%). */
export const MIN_SCREEN_FILL = 0.75;
const GAME_ORIGIN = "http://sunny-game.local";
const CONTRACT_FILE = path.resolve(__dirname, "../../web/public/games/_contract.js");
/** Runs in the page: the box around what the game paints (text, pictures, controls, and any background unlike the
 * page's), as a share of the window. The page and plain containers do not count: a centred 900×650 stage in a
 * full-height body is 43%. A picture or gradient behind the whole page paints every pixel, so it counts as full. */
const FILL_PROBE = `(() => { const vw = innerWidth, vh = innerHeight, clear = c => !c || c === "transparent" || /rgba\\([^)]*,\\s*0\\)$/.test(c);
  const pageStyles = [document.documentElement, document.body].map(el => getComputedStyle(el));
  const full = pageStyles.some(s => s.backgroundImage && s.backgroundImage !== "none");
  const backdrop = clear(pageStyles[1].backgroundColor) ? pageStyles[0].backgroundColor : pageStyles[1].backgroundColor;
  let x0 = vw, y0 = vh, x1 = 0, y1 = 0, below = 0;
  // GAME-02: what is painted past the bottom counts too, when nothing she can scroll brings it into view.
  // The window scrolls by the page's overflow (the html's, or the body's when the html leaves it visible); the body is
  // its own scroller only when the html is not visible.
  const htmlVisible = pageStyles[0].overflowY === "visible", windowOverflow = htmlVisible ? pageStyles[1].overflowY : pageStyles[0].overflowY;
  const windowScrolls = !/hidden|clip/.test(windowOverflow) && document.documentElement.scrollHeight > vh + 1;
  const reachable = el => { if (windowScrolls) return true; for (let at = el.parentElement; at && at !== document.documentElement; at = at.parentElement) {
    if ((at !== document.body || !htmlVisible) && /auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight + 1) return true; } return false; };
  const add = (r, el) => { const a = Math.max(0, r.left), b = Math.max(0, r.top), c = Math.min(vw, r.right), d = Math.min(vh, r.bottom);
    if (r.right - r.left >= 2 && r.bottom - r.top >= 2 && r.right > 0 && r.bottom - vh > below && !reachable(el)) below = Math.round(r.bottom - vh);
    if (c - a >= 2 && d - b >= 2) { x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d); } };
  for (const el of [...document.body.querySelectorAll("*")].slice(0, 4000)) {
    const s = getComputedStyle(el); if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) continue;
    const painted = /^(canvas|svg|img|video|button|input|select|textarea|progress)$/i.test(el.tagName)
      || (s.backgroundImage && s.backgroundImage !== "none") || (!clear(s.backgroundColor) && s.backgroundColor !== backdrop);
    if (painted) add(el.getBoundingClientRect(), el);
    for (const node of el.childNodes) if (node.nodeType === 3 && node.textContent.trim()) { const range = document.createRange(); range.selectNodeContents(node); add(range.getBoundingClientRect(), el); } }
  return x1 > x0 && y1 > y0 ? { fill: full ? 1 : ((x1 - x0) * (y1 - y0)) / (vw * vh), width: full ? vw : Math.round(x1 - x0), height: full ? vh : Math.round(y1 - y0), below } : { fill: full ? 1 : 0, width: full ? vw : 0, height: full ? vh : 0, below }; })()`;
/** Runs before the game: counts each problem the game opens through Sunny's contract, so the check knows it reached one. */
const OPENED_PROBE = `for (const name of ["openItem", "openSpellingItem"]) { let fn;
  Object.defineProperty(window, name, { configurable: true, get() { return fn && function () { window.__sunnyOpened = (window.__sunnyOpened || 0) + 1; return fn.apply(this, arguments); }; }, set(value) { fn = value; } }); }`;
/** Taps the biggest visible button (a Start or Next), to reach her first problem. */
const TAP_PROBE = `(() => { const all = [...document.querySelectorAll("button, [role=button]")].filter(el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
  return !el.disabled && r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight && s.visibility !== "hidden" && Number(s.opacity) !== 0; });
  const best = all.sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)[0];
  if (best) best.click(); return Boolean(best); })()`;
const MAX_TAPS = 5;

export type GameScreenshot = { label: string; file: string };
export type GameLayoutCheck = { problems: string[]; screenshots: GameScreenshot[]; fill?: number };

/**
 * S40 + GAME-01: render the built game with Sunny's contract and this time's problems at her kiosk's real size
 * (1470×923), and list any text that hides a control or a `data-sunny-key` piece, and a game that uses too little of
 * the screen. With `shotDir`, it also keeps what she will see: the first screen, and her first problem when a few taps
 * reach it. A check that cannot run logs and returns no `fill`: it never holds back a board.
 */
export async function gameLayoutCheck(html: string, input: { params?: Record<string, string>; shotDir?: string } = {}): Promise<GameLayoutCheck> {
  if (process.env.SUNNY_GAME_LAYOUT_CHECK === "off" || !html) return { problems: [], screenshots: [] };
  const started = Date.now();
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const contract = fs.existsSync(CONTRACT_FILE) ? fs.readFileSync(CONTRACT_FILE, "utf8") : "";
    const page = await browser.newPage({ viewport: KIOSK_SCREEN });
    await page.route(`${GAME_ORIGIN}/**`, route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === "/games/_contract.js") return route.fulfill({ contentType: "application/javascript", body: contract });
      if (pathname === "/game.html") return route.fulfill({ contentType: "text/html", body: withSunnyContract(html) });
      return route.fulfill({ status: 404, body: "" });
    });
    await page.addInitScript(OPENED_PROBE);
    await page.goto(`${GAME_ORIGIN}/game.html?${new URLSearchParams({ ...input.params, preview: "true" })}`, { waitUntil: "load", timeout: 15_000 });
    await page.waitForTimeout(1_000);
    // Saori runs Sunny under tsx, which wraps named functions in __name(...); the page needs that helper (11/22).
    await page.evaluate("globalThis.__name = globalThis.__name || ((target) => target)");
    const screen = `${KIOSK_SCREEN.width}×${KIOSK_SCREEN.height}`;
    const measure = async (where: string) => {
      const layout = await page.evaluate(collectGameLayout);
      const fill = await page.evaluate(FILL_PROBE) as { fill: number; width: number; height: number; below: number };
      const problems = [...layoutCoverageProblems(layout.covered, layout.offscreen ?? [], { w: KIOSK_SCREEN.width, h: KIOSK_SCREEN.height }),
        ...(fill.fill < MIN_SCREEN_FILL ? [`it uses only ${Math.round(fill.fill * 100)}% of her ${screen} screen: everything it shows sits in ${fill.width}×${fill.height} pixels and the rest is empty. Make the page fill the whole window (100vw × 100vh) and grow with it`] : []),
        ...(fill.below > 1 ? [`part of what it shows is ${fill.below} px below the bottom of her ${screen} screen, and she cannot scroll to it`] : [])];
      console.log(` 🎮 [spelling-game] [layout] [checked] screen=${where} controls=${layout.controls.length} covered=${layout.covered.length} offscreen=${layout.offscreen?.length ?? 0} fill=${Math.round(fill.fill * 100)}% below=${fill.below}px`);
      return { problems: where === "first" ? problems : problems.map(row => `on her first problem, ${row}`), fill: fill.fill };
    };
    const first = await measure("first");
    // GAME-02: her first problem is checked too, not only a Start page (and its screenshot is kept with `shotDir`).
    const { screenshots, problem } = await shootScreens(page, input.shotDir, () => measure("problem"));
    const problems = [...first.problems, ...(problem?.problems ?? [])];
    console.log(` 🎮 [spelling-game] [layout] [done] problems=${problems.length} screenshots=${screenshots.length} ms=${Date.now() - started}`);
    return { problems, screenshots, fill: first.fill };
  } catch (error) {
    console.error(` 🎮 [spelling-game] [layout] [check-failed] ${error instanceof Error ? error.message : String(error)}`);
    return { problems: [], screenshots: [] };
  } finally {
    await browser?.close().catch(error => console.error(" 🎮 [spelling-game] [layout] [close-failed]", error));
  }
}

/** What she sees first, and her first problem when at most MAX_TAPS taps on a Start or Next reach it, measured there
 * by `atProblem`. With `dir`, the screens are saved once per game (the folder is named by the game). A restart whose
 * look request differs (a changed brief or fill) is refused by the receipt check and keeps the passing game; it is
 * never bought twice. */
async function shootScreens<T>(page: import("playwright").Page, dir: string | undefined, atProblem: () => Promise<T>): Promise<{ screenshots: GameScreenshot[]; problem?: T }> {
  const first = dir && path.join(dir, "first-screen.png"), problem = dir && path.join(dir, "problem-screen.png");
  const label = { first: "Screenshot 1: the first thing she sees.", problem: "Screenshot 2: her first problem, after Sunny tapped through the opening." };
  const saved = Boolean(first && fs.existsSync(first));
  const shoot = async (file: string | undefined) => { if (file && !saved) await page.screenshot({ path: file }); };
  if (dir) fs.mkdirSync(dir, { recursive: true });
  await shoot(first);
  const opened = async () => Number(await page.evaluate("window.__sunnyOpened || 0")) > 0;
  if (await opened()) return { screenshots: first ? [{ label: `${label.first} A problem is already open on it.`, file: first }] : [] };
  for (let tap = 1; tap <= MAX_TAPS; tap += 1) {
    if (!await page.evaluate(TAP_PROBE)) break;
    await page.waitForTimeout(700);
    if (await opened()) {
      await shoot(problem);
      console.log(` 🎮 [spelling-game] [layout] [problem-screen] taps=${tap}`);
      const measured = await atProblem();
      return { screenshots: first ? [{ label: label.first, file: first }, ...(fs.existsSync(problem!) ? [{ label: label.problem, file: problem! }] : [])] : [], problem: measured };
    }
  }
  console.log(` 🎮 [spelling-game] [layout] [problem-screen] [not-reached] taps<=${MAX_TAPS}`);
  return { screenshots: first ? [{ label: label.first, file: first }] : [] };
}

/** Code's part of every game: Sunny's contract, and nothing reachable outside the page. */
export function withSunnyContract(html: string): string {
  const head = `${GAME_CSP}${CONTRACT_TAG}`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, match => `${match}${head}`) : `${head}${html}`;
}

type StreamBounds = { timeoutMs: number; stallMs?: number };
/** A game's build and its repair: past the longest normal build (under 15 minutes), so only a hung call meets it. No
 * silence limit: a long think sends no stream event, so quiet does not mean hung (bonusTutor saw 265 s of it). */
const buildBounds = (): StreamBounds => ({ timeoutMs: Number(process.env.SUNNY_GAME_BUILD_TIMEOUT_MS) || 20 * 60_000 });
/** A bounded call: past `timeoutMs`, or with no stream event for `stallMs`, the stream is aborted (so it stops
 * generating and billing) and the call fails, so no step holds a board longer than its bound. */
function boundedMessage(stream: ReturnType<SpellingGameClient["messages"]["stream"]>, bounds?: StreamBounds): Promise<Anthropic.Messages.Message> {
  if (!bounds) return stream.finalMessage();
  return new Promise((resolve, reject) => {
    let done = false, quiet: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: Error, message?: Anthropic.Messages.Message) => {
      if (done) return;
      done = true; clearTimeout(deadline); clearTimeout(quiet);
      if (!error) return resolve(message!);
      try { stream.abort?.(); } catch (abortError) { console.error(" 🎮 [game-builder] [stream] [abort-failed]", abortError); }
      reject(error);
    };
    const deadline = setTimeout(() => finish(new Error(`timeout_after_${bounds.timeoutMs}ms`)), bounds.timeoutMs);
    const heard = () => { if (!bounds.stallMs) return; clearTimeout(quiet); quiet = setTimeout(() => finish(new Error(`stalled_no_stream_event_for_${bounds.stallMs}ms`)), bounds.stallMs); };
    heard(); stream.on?.("streamEvent", heard);
    stream.finalMessage().then(message => finish(undefined, message), error => finish(error instanceof Error ? error : new Error(String(error))));
  });
}

async function ask(client: SpellingGameClient, draftDir: string, stage: string, messages: Anthropic.Messages.MessageParam[], model: string, usage: UsageContext, bounds?: StreamBounds) {
  const request = requestForModel({ model, max_tokens: MAX_OUTPUT, output_config: { effort: "high" }, messages } as Anthropic.Messages.MessageStreamParams);
  // A receipt per call: a restart replays what was received and never buys the same game twice.
  const message = await runMathProviderStage({ draftDir, stage, model, request, execute: () => runWithUsageContext(usage, () => boundedMessage(client.messages.stream(request), bounds)) });
  const text = message.content.flatMap(block => block.type === "text" ? [block.text] : []).join("\n");
  return { text, html: extractHtml(text), inputTokens: message.usage?.input_tokens ?? 0, outputTokens: message.usage?.output_tokens ?? 0, stop: message.stop_reason };
}

/** A played game that reads its targets at play time (math problems or spelling words), with none of its old ones in its code.
 * COST-02: one rule for both subjects, so a game she loved comes back with new content instead of a new build. */
export function replayableGame(html: string, source: LearningCycleNodeContract): boolean {
  const spelling = Object.values(source.evidenceContract.spellingItems ?? {});
  if (spelling.length) {
    const written = (text: string) => new RegExp(`\\b${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(html);
    return /GAME_PARAMS\.words/.test(html) && !spelling.some(item => written(item.word) || html.includes(item.id));
  }
  const items = Object.values(source.evidenceContract.itemContracts ?? {});
  const prompts = items.map(item => item.prompt.trim()).filter(Boolean);
  // Ila, 2026-11-25: a game with its old ids written in reports her answers under the old board's problems, and they are lost.
  const oldIds = items.some(item => html.includes(`"${item.id}"`) || html.includes(`'${item.id}'`));
  return /GAME_PARAMS\.itemBindings/.test(html) && prompts.length > 0 && !prompts.some(prompt => html.includes(prompt)) && !oldIds;
}

/** The played game this step names, when it can come back as it is: its file, or nothing. */
export function replaySourceFor(cycle: LearningCycleRecordV2, node: LearningCycleNodeContract, rootDir: string): { from: string; html: string } | undefined {
  // A repair changes the game, so it is never served unchanged (contract 64).
  if (node.repairChange?.trim()) return undefined;
  const found = gameSource(cycle, node.buildFrom, rootDir);
  const html = found ? fs.readFileSync(found.file, "utf8") : "";
  return found && html && replayableGame(html, found.source) ? { from: found.source.nodeId, html } : undefined;
}

/** Builds, checks, repairs once, and binds her game to its node. Throws with the problems when it cannot. */
export async function prepareGeneratedSpellingGame(input: {
  cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; draftDir: string; client?: SpellingGameClient;
}, opts: LearningCycleRepositoryOptions = {}): Promise<LearningCycleRecordV2> {
  const rootDir = opts.rootDir ?? process.cwd();
  const { cycle, node } = input;
  // Owner 2026-11-24: a game she played comes back with this step's problems inside, bought once, not rebuilt.
  const replay = replaySourceFor(cycle, node, rootDir);
  if (replay) {
    console.log(` 🎮 [library] [replay] [bound] node=${node.nodeId} from=${replay.from} provider_calls=0`);
    return bindGameFile({ cycle, node, html: replay.html, creatorPromptHash: `replay:${replay.from}`, elapsedMs: 0, inputTokens: 0, outputTokens: 0, builtBy: "replay" }, opts);
  }
  const client = input.client ?? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
  const started = Date.now();
  const prompt = cycle.domain === "spelling" ? buildSpellingGameAsk({ cycle, node, rootDir }) : buildMathGameAsk({ cycle, node, rootDir });
  // FREE-01: the full ask is kept beside its provider receipt (kept like the receipts); each call's cost names its stop and board.
  fs.mkdirSync(path.join(input.draftDir, "provider-receipts"), { recursive: true }); fs.writeFileSync(askFileIn(input.draftDir), prompt, { mode: 0o600 });
  const usage: UsageContext = { ...currentUsageContext(), childId: cycle.childId, nodeId: node.nodeId, boardId: boardOwningNode(cycle, node.nodeId)?.boardId };
  const model = gameBuilderModel(node);
  // The game is rendered with this time's problems, as the kiosk launches it, so a game that reads them at play time shows them.
  const params: Record<string, string> = cycle.domain === "spelling" ? { words: node.academicTarget.targets.join(","), nodeId: node.nodeId }
    : { itemBindings: JSON.stringify(mathItemBindings(node)), nodeId: node.nodeId };
  const check = (html: string) => gameLayoutCheck(html, { params, shotDir: path.join(input.draftDir, "game-look", sha256(html).slice(0, 16)) });
  const write = (stage: string, messages: Anthropic.Messages.MessageParam[]) => ask(client, input.draftDir, stage, messages, model, usage, buildBounds()).catch((error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);
    if (/timeout_after_/.test(reason)) console.error(` 🎮 [game-builder] [build] [aborted] node=${node.nodeId} stage=${stage} reason=${reason}`);
    throw error;
  });
  const first = await write("generated-game-1", [{ role: "user", content: prompt }]);
  let game = first, problems = gameProblems(first.html, cycle.domain);
  let layout: GameLayoutCheck = problems.length ? { problems: [], screenshots: [] } : await check(first.html);
  console.log(` 🎮 [spelling-game] [build] [received] node=${node.nodeId} model=${model} chars=${first.html.length} problems=${problems.length} covered=${layout.problems.length} stop=${first.stop}`);
  if (problems.length || layout.problems.length) {
    const feedback = `Sunny checked your game. It has these problems:\n${[...problems, ...layout.problems].map(row => `- ${row}`).join("\n")}\n\nFix them and keep everything else. Reply with only the whole fixed HTML document.`;
    game = await write("generated-game-2", [{ role: "user", content: prompt }, { role: "assistant", content: first.html || first.text || "(no game)" }, { role: "user", content: feedback }]);
    problems = gameProblems(game.html, cycle.domain);
    layout = problems.length ? { problems: [], screenshots: [] } : await check(game.html);
    console.log(` 🎮 [spelling-game] [repair] [${problems.length ? "still-broken" : "fixed"}] node=${node.nodeId} problems=${problems.length} covered=${layout.problems.length}`);
  }
  if (problems.length) throw new Error(`generated_game_problems:${problems.join(" | ")}`);
  // A covered piece or a low fill is a layout flaw, not a broken measurement: her board still publishes (owner: nothing holds it back).
  if (layout.problems.length) console.warn(` 🎮 [spelling-game] [layout] [still-covered] node=${node.nodeId} ${layout.problems.join(" | ")}`);
  let inputTokens = first.inputTokens + (game === first ? 0 : game.inputTokens), outputTokens = first.outputTokens + (game === first ? 0 : game.outputTokens);
  // A reply that cost nothing came from a recorded game (the free demo, a prebuilt kit), not a model build.
  const builtBy = outputTokens > 0 ? "model" : "recorded";
  let html = game.html;
  // All the looks on her board share one time budget while she waits (PR #91 review).
  const boardKey = `${rootDir}|${cycle.childId}|${cycle.homeworkId}|${boardOwningNode(cycle, node.nodeId)?.boardId ?? "none"}`;
  const budgetLeft = (Number(process.env.SUNNY_GAME_LOOK_BOARD_BUDGET_MS) || 6 * 60_000) - (lookSpentMs.get(boardKey) ?? 0);
  const skip = process.env.SUNNY_GAME_SELF_LOOK === "off" ? "off" : builtBy !== "model" ? "recorded_game"
    : !layout.screenshots.length ? "no_screenshot" : budgetLeft <= 0 ? "board_budget" : "";
  if (skip) console.log(` 🎮 [game-builder] [self-look] [skipped] node=${node.nodeId} reason=${skip}`);
  else {
    // SPEED-01: her games build side by side, so looks can overlap: each reserves its time before it starts and gives
    // back what it did not use, so two looks never spend the same remaining budget.
    const reserved = Math.min(Number(process.env.SUNNY_GAME_LOOK_TIMEOUT_MS) || 3 * 60_000, budgetLeft);
    lookSpentMs.set(boardKey, (lookSpentMs.get(boardKey) ?? 0) + reserved);
    const lookStarted = Date.now();
    try {
      const look = await lookAtOwnGame({ client, draftDir: input.draftDir, model, prompt, html, layout, domain: cycle.domain, nodeId: node.nodeId, params, usage,
        brief: audienceBrief(getChildChart(cycle.childId, { rootDir })), timeoutMs: reserved });
      html = look.html; inputTokens += look.inputTokens; outputTokens += look.outputTokens;
    } finally {
      lookSpentMs.set(boardKey, (lookSpentMs.get(boardKey) ?? 0) - reserved + Math.min(reserved, Date.now() - lookStarted));
    }
  }
  captureGame(node.nodeId, html);
  return bindGameFile({ cycle, node, html: withSunnyContract(html), creatorPromptHash: sha256(prompt), elapsedMs: Date.now() - started, inputTokens, outputTokens, builtBy, draftDir: input.draftDir }, opts);
}

/** Time each board has spent on looks in this process (a restart starts its budget again). */
const lookSpentMs = new Map<string, number>();
const LEARNING_STYLE: Record<string, string> = { visual_kinesthetic: "with pictures and movement", auditory: "by listening", mixed: "with a mix of pictures, sound and movement" };

/**
 * GAME-01: who will play the game, in a few plain lines, read from her chart when the game is built: her age and
 * grade, what her chart says about attention and how she learns, her reading settings, and her newest dated notes from
 * a parent or tutor. Code carries her facts; nothing about any child is written here.
 */
export function audienceBrief(chart: ChildChart): string {
  const facts = chart.demographics ?? ({} as ChildChart["demographics"]);
  const reading = chart.learningProfile?.readingProfile;
  const settings = [reading?.fontSize ? `${reading.fontSize} px text` : "", reading?.fontFamily ? `in ${reading.fontFamily}` : "",
    reading?.wordsPerLine ? `about ${reading.wordsPerLine} words per line` : ""].filter(Boolean).join(", ");
  const notes = (chart.teachingNotes ?? []).slice(-3).map(note => `- ${note.date}, ${note.source}: ${note.text.replace(/\s+/g, " ").slice(0, 300)}`);
  return [
    `A child${facts.age ? `, age ${facts.age}` : ""}${facts.grade ? `, grade ${facts.grade}` : ""}.`,
    ...(facts.attentionSpan ? [`Her chart says her attention span is ${facts.attentionSpan}.`] : []),
    ...(facts.learningStyle && LEARNING_STYLE[facts.learningStyle] ? [`Her chart says she learns best ${LEARNING_STYLE[facts.learningStyle]}.`] : []),
    ...(facts.diagnoses?.length ? [`Her chart records: ${facts.diagnoses.join(", ")}.`] : []),
    ...(facts.iepActive ? ["She has a school support plan."] : []),
    ...(reading?.dyslexiaMode ? ["She reads with difficulty: Sunny shows her reading in its dyslexia mode."] : []),
    ...(settings ? [`Her reading settings: ${settings}.`] : []),
    ...(notes.length ? ["Her newest notes from a parent or tutor:", ...notes] : []),
  ].join("\n");
}

/** The self-look ask: what Sunny measured and who will play it, then the builder's own look (FREE-01: no house style). */
export const selfLookAsk = (input: { fill?: number; brief: string }) => `Sunny rendered your game in a browser at her kiosk's real screen size, ${KIOSK_SCREEN.width}×${KIOSK_SCREEN.height}, with this time's problems, exactly as she will see it.${input.fill === undefined ? "" : ` Measured: the game's content uses ${Math.round(input.fill * 100)}% of her screen.`}

Who will play it, from her records today:
${input.brief}

Look at your own work like an artist before she sees it. Write "What I see:" first and describe what the screenshots actually show, not what you meant to build: how much of the screen the game uses, how much there is to read, and whether it fits her. Then end your reply with one of:
- KEEP, on its own line, if it is ready for her as it is;
- or the whole revised HTML document, if you change it. Keep every call to Sunny's contract.
This is your only look.`;

/**
 * GAME-01 (owner approval 2026-12-12, "AI gets to see an image of its work, like an artist"): the builder gets one look
 * at its passing game as she will see it, with who will play it. It says what it sees first, then keeps the game or
 * returns one revised game. Bounded at one look and one revision (Law 2). A revision replaces the game only when it
 * passes the same code checks and its layout is no worse; any failure keeps the passing game.
 */
async function lookAtOwnGame(input: { client: SpellingGameClient; draftDir: string; model: string; prompt: string; html: string; layout: GameLayoutCheck;
  domain: string; nodeId: string; params: Record<string, string>; brief: string; timeoutMs: number; usage: UsageContext }): Promise<{ html: string; inputTokens: number; outputTokens: number }> {
  const log = (result: string, saw: string, reason = "") => console.log(` 🎮 [game-builder] [self-look] [${result}] node=${input.nodeId}${reason ? ` reason=${reason.replace(/\s+/g, " ").slice(0, 160)}` : ""} saw="${saw.replace(/\s+/g, " ").slice(0, 300)}"`);
  const lookAsk = selfLookAsk({ fill: input.layout.fill, brief: input.brief });
  let reply: Awaited<ReturnType<typeof ask>>;
  try {
    const content: Anthropic.Messages.ContentBlockParam[] = [{ type: "text", text: lookAsk }, ...input.layout.screenshots.flatMap(shot => [{ type: "text" as const, text: shot.label },
      { type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: fs.readFileSync(shot.file).toString("base64") } }])];
    reply = await ask(input.client, input.draftDir, "generated-game-look", [{ role: "user", content: input.prompt }, { role: "assistant", content: input.html }, { role: "user", content }],
      input.model, input.usage, { timeoutMs: input.timeoutMs, stallMs: Number(process.env.SUNNY_GAME_LOOK_STALL_MS) || 60_000 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const uncertain = /^provider_outcome_uncertain:(\S+?\.json):\s*(.*)$/s.exec(message);
    log("kept-original", "", uncertain ? `outcome_uncertain: ${uncertain[2]}` : message);
    // An aborted or cut-off stream may have been billed for what it generated before it stopped; its receipt says so.
    if (uncertain) console.log(` 🎮 [game-builder] [self-look] [cost-uncertain] node=${input.nodeId} recorded_tokens=0 receipt=${uncertain[1]}`);
    return { html: input.html, inputTokens: 0, outputTokens: 0 };
  }
  const cost = { inputTokens: reply.inputTokens, outputTokens: reply.outputTokens };
  const saw = (reply.html ? reply.text.slice(0, Math.max(0, reply.text.indexOf(reply.html))) : reply.text)
    .replace(/```(?:html)?/gi, "").replace(/^\s*What I see:\s*/i, "").replace(/\bKEEP\s*$/, "").trim();
  const stop: string | null = reply.stop;
  if (stop === "refusal") { log("kept-original", saw, "refused"); return { html: input.html, ...cost }; }
  if (reply.html) {
    const broken = gameProblems(reply.html, input.domain);
    if (broken.length) { log("kept-original", saw, `revision_broke_contract: ${broken[0]}`); return { html: input.html, ...cost }; }
    const after = await gameLayoutCheck(reply.html, { params: input.params });
    // A revision the check could not render is unknown, not better; "worse" counts problems and screen fill.
    const worse = after.fill === undefined ? "revision_not_checked"
      : after.problems.length > input.layout.problems.length || after.fill < (input.layout.fill ?? 0) - 0.02
        ? `revision_layout_worse: fill ${Math.round(after.fill * 100)}% vs ${Math.round((input.layout.fill ?? 0) * 100)}%, problems ${after.problems.length} vs ${input.layout.problems.length}` : "";
    if (worse) { log("kept-original", saw, worse); return { html: input.html, ...cost }; }
    log("revised", saw);
    return { html: reply.html, ...cost };
  }
  if (/^\s*KEEP\s*$/m.test(reply.text)) { log("accepted", saw); return { html: input.html, ...cost }; }
  log("kept-original", saw, "unreadable");
  return { html: input.html, ...cost };
}

const sha256 = (value: unknown) => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");

/** Writes her game where the kiosk serves it and binds it to its stop: a new build, a saved build, or a game coming back. */
/** Who made a bound game, as her chart records it: the model that built it, or "recorded"/"replay" when no model call
 * made it now. A build whose bind lost the race to her session is still the model's (2026-12-07 review). */
export const builderModelFor = (builtBy: "model" | "recorded" | "replay", node: { role: string }) => builtBy === "model" ? gameBuilderModel(node) : builtBy;

function bindGameFile(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; html: string; creatorPromptHash: string; elapsedMs: number; inputTokens: number; outputTokens: number; builtBy: "model" | "recorded" | "replay"; draftDir?: string }, opts: LearningCycleRepositoryOptions): LearningCycleRecordV2 {
  const { cycle, node, html } = input;
  const mechanic = html.match(/<body[^>]*\bdata-sunny-mechanic\s*=\s*"([^"]{1,300})"/i)?.[1]?.trim() || "unknown", ask = input.draftDir ? askFileIn(input.draftDir) : "";
  if (mechanic === "unknown") console.log(` 🎮 [game-builder] [mechanic] [unknown] node=${node.nodeId}`);
  const filename = `${node.nodeId.replace(/[^a-zA-Z0-9_-]/g, "_")}.html`;
  const file = path.join(resolveChildContextDir(cycle.childId, { rootDir: opts.rootDir ?? process.cwd() }), "homework/games", cycle.homeworkId, filename);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.${process.pid}.tmp`, html); fs.renameSync(`${file}.${process.pid}.tmp`, file);
  // A build takes minutes; her session keeps writing to the cycle meanwhile (Ila, 2026-11-11: a call moved it from
  // revision 588 to 589 and a finished game was thrown away). Bind against the latest cycle when this stop is unchanged.
  const latest = getLearningCycle(cycle.childId, cycle.homeworkId, opts);
  const now = latest?.nodes.find(candidate => candidate.nodeId === node.nodeId);
  if (!latest || !now || now.artifactBinding || JSON.stringify(now.evidenceContract) !== JSON.stringify(node.evidenceContract)) {
    throw new Error(`spelling_game_stop_changed:${node.nodeId}`);
  }
  if (latest.revision !== cycle.revision) console.log(` 🎮 [spelling-game] [build] [rebased] node=${node.nodeId} from=${cycle.revision} to=${latest.revision}`);
  console.log(` 🎮 [spelling-game] [build] [bound] node=${node.nodeId} file=${filename} seconds=${Math.round(input.elapsedMs / 1000)}`);
  return transitionLearningCycle(cycle.childId, cycle.homeworkId, latest.revision, { type: "artifact_bound", nodeId: node.nodeId, artifact: {
    contentId: `${cycle.homeworkId}:${node.nodeId}`, artifactId: `${cycle.homeworkId}:${node.nodeId}:generated`,
    localArtifactPath: `/homework/games/${cycle.homeworkId}/${filename}`,
    localArtworkPath: gameArtwork(node),
    contractFingerprint: sha256({ evidenceContract: node.evidenceContract, html }), validationStatus: "passed",
    creativeProvenance: { rationale: node.openingScreen.purpose, qualityPrediction: node.theme, creatorPromptHash: input.creatorPromptHash, artworkPromptHash: sha256(node.artwork.prompt ?? ""),
      builderProvider: "anthropic", builderModel: builderModelFor(input.builtBy, node), generatedHtmlHash: sha256(html), reportsHints: reportsHelpHonestly(html), generationElapsedMs: input.elapsedMs,
      inputTokens: input.inputTokens, outputTokens: input.outputTokens, mechanic, builtAt: new Date().toISOString(),
      ...(ask && fs.existsSync(ask) ? { builderAskPath: path.relative(resolveChildContextDir(cycle.childId, { rootDir: opts.rootDir ?? process.cwd() }), ask) } : {}) },
  } }, opts);
}

/** Her game's picture: its own painted look, never another game type's icon borrowed from an earlier stop (BUGS.md S5). */
function gameArtwork(node: LearningCycleNodeContract): string {
  const own = node.artwork.localPath, icon = thumbnailUrlForActivity("generated-game");
  if (own?.startsWith("/thumbnails/activities/") && own !== icon) {
    console.log(` 🎮 [spelling-game] [artwork] [type-icon-replaced] node=${node.nodeId} borrowed=${own} using=${icon}`);
    return icon;
  }
  return own ?? icon;
}

/**
 * Bind a game this builder already finished and wrote, whose bind lost the race to her own session (Ila, 2026-11-11:
 * board 13 stop 1). No provider call: the file is the builder's own checked output, and its saved request names it.
 */
export function bindSavedSpellingGame(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; draftDir: string }, opts: LearningCycleRepositoryOptions = {}): LearningCycleRecordV2 {
  const { cycle, node } = input;
  const rootDir = opts.rootDir ?? process.cwd();
  const filename = `${node.nodeId.replace(/[^a-zA-Z0-9_-]/g, "_")}.html`;
  const file = path.join(resolveChildContextDir(cycle.childId, { rootDir }), "homework/games", cycle.homeworkId, filename);
  if (!fs.existsSync(file)) throw new Error(`saved_game_missing:${file}`);
  const html = fs.readFileSync(file, "utf8");
  if (!html.includes("</html>")) throw new Error(`saved_game_incomplete:${file}`);
  const stageFile = path.join(input.draftDir, "provider-receipts", "generated-game-1.stage.json");
  const requestHash = fs.existsSync(stageFile) ? String((JSON.parse(fs.readFileSync(stageFile, "utf8")) as { requestHash?: string }).requestHash ?? "") : "";
  if (!/^[a-f0-9]{64}$/.test(requestHash)) throw new Error(`saved_game_request_unknown:${stageFile}`);
  console.log(` 🎮 [spelling-game] [saved-build] [bound] node=${node.nodeId} file=${filename} provider_calls=0`);
  // A game the model built whose bind lost the race to her session (2026-11-11): still the model's build.
  return bindGameFile({ cycle, node, html, creatorPromptHash: requestHash, elapsedMs: 0, inputTokens: 0, outputTokens: 0, builtBy: "model", draftDir: input.draftDir }, opts);
}
