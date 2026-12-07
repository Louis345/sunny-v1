import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import vm from "vm";
import { thumbnailUrlForActivity } from "../shared/activityPresentation";
import { getChildChart } from "../profiles/childChart";
import { resolveChildContextDir } from "../utils/contextRoot";
import { runMathProviderStage } from "./adaptiveMathDiscovery";
import { engagementTheoryEvidenceContext } from "./engagementTheory";
import { requestForModel } from "./plannerTransport";
import { childFeedbackLines } from "./plannerIntrospection";
import { chromium } from "playwright";
import { collectGameLayout, layoutCoverageProblems } from "../shared/layoutCoverage";
import { captureGame } from "./prebuiltBoard";
import { childCycles, encounterHistory, gameTrackRecord } from "./gameTrackRecord";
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
export type SpellingGameClient = { messages: { stream: (request: Anthropic.Messages.MessageStreamParams) => { finalMessage: () => Promise<Anthropic.Messages.Message> } } };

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
/** What a Quest or Boss is for, said to its builder (the 2026-12-06 Boss bench ask the children loved). */
export const ENCOUNTER_GOAL = {
  quest: `This is her Quest: a surprise she did not know was coming, and a check of what she can now do on her own with things she has not seen before. Make it an adventure she wants to finish: real stakes, a goal she can feel getting closer, and a reward when she gets there.
Impress her any way you can: graphics, 3D, motion, sound effects, story. Invent something new for her; she has never seen this game.`,
  boss: `This is her Boss: the finale, where everything she practiced comes together in one fight against a boss.
Make it intense and rewarding: real stakes, a boss she wants to beat, and a moment of triumph when she does. It should be the most exciting thing she plays all week, and she should want to play it again.
Impress her any way you can: graphics, 3D, motion, sound effects, story. Invent something new for her; she has never seen this game.`,
} as const;
const LIBRARY_RULE = `You may load any public code library (npm packages, for example three.js for 3D) from ${LIBRARY_HOSTS.join(", ")}. Nothing else from outside: no other sites, no fetch, no image URLs; draw or generate everything else (CSS, SVG, canvas, WebGL, emoji, Web Audio).`;

/** What her chart says about her, how she has played this homework's games so far, and what she said about Sunny's games. */
function childFacts(cycle: LearningCycleRecordV2, rootDir: string) {
  const chart = getChildChart(cycle.childId, { rootDir });
  // Each game she played with its track record and her tutor's keep / fix / retire note (2026-11-10).
  const played = gameTrackRecord(cycle, { rootDir }).map(row => ({ stop: row.title, game: row.game, answers: row.answers, correct: row.right,
    minutesToFirstAnswer: row.minutesToFirstAnswer, ...(row.tutorNote ? { tutorNote: row.tutorNote } : {}) }));
  // Her latest wrong answers on this homework, as she gave them: the bench games that worked aimed at exactly these (2026-12-07).
  const missesThisHomework = cycle.observations.filter(row => row.result?.correct === false && typeof row.childResponse === "string")
    .slice(-15).map(row => ({ item: row.prompt?.slice(0, 200) || row.itemId, sheGave: row.childResponse!.slice(0, 80) }));
  return { identity: chart.identity, demographics: chart.demographics, childVoice: chart.childVoice, engagementEvidence: engagementTheoryEvidenceContext(chart.engagementTheory), playedThisHomework: played, missesThisHomework, whatSheSaidAboutSunnysGames: childFeedbackLines(cycle, { rootDir }) };
}

/**
 * The game she played that this one starts from, when the Planner named one (owner, 2026-11-09: a game she loved
 * keeps its mechanic; only what is behind the door changes). Her old words were written into it, so the builder
 * rewrites its content, never the parts she already learned. Empty when none was named or its file is gone.
 */
/** The game a step builds from: a node on this homework, or `<homeworkId>/<nodeId>` from her shelf (contract 64). */
function gameSource(cycle: LearningCycleRecordV2, ref: string | undefined, rootDir: string, target?: LearningCycleNodeContract): { source: LearningCycleNodeContract; file: string } | undefined {
  if (!ref) return undefined;
  // Owner 2026-11-28: a Quest or Boss is always a new game, even when an older saved order named a game to start from.
  if (target && (target.role === "quest" || target.role === "boss" || (target as { encounter?: string }).encounter)) {
    console.log(` 🎮 [spelling-game] [build-from] [ignored] node=${target.nodeId} from=${ref} reason=quest_or_boss_is_always_new`);
    return undefined;
  }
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
  const found = gameSource(input.cycle, input.node.buildFrom, input.rootDir, input.node);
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

export function buildSpellingGameAsk(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; rootDir: string }): string {
  const { node } = input;
  const words = node.academicTarget.targets;
  return `Build one spelling game for a child. It runs inside Sunny, her study helper.

About her, from her chart (what she does counts more than what she says, and what she says clearly more than what she is unsure about):
${JSON.stringify(childFacts(input.cycle, input.rootDir), null, 2)}
Seen at this family's table (2026-11-09, with Ila): the children and their parent count each dash or box on screen as one letter. After Ila typed "dormant" correctly, the game still showed one more empty box, and they read it as a missing letter.

Her ${words.length} words for this game: ${words.join(", ")}
This stop on her map, as her tutor wrote it:
- Title: ${node.title}
- Story: ${node.theme}
- What it is for: ${node.openingScreen.purpose}${node.focus ? `\n- What this game is aimed at: ${node.focus}` : ""}${buildFromSection(input, "her words for this game")}

${goalSection(input, `Make it something she will gasp at and want to play again, and that helps her spell these words without help.${node.buildFrom ? "" : " Invent a world made for her; avoid the first idea anyone would have."}`)}

How the game must work:
- One complete HTML document with inline CSS and JavaScript. ${LIBRARY_RULE} It fills a frame about 900×650 pixels, with mouse or touch.
- Sunny's game contract is already loaded in the page. window.GAME_PARAMS.words holds her words.
- Before she spells each word, call window.openSpellingItem("<the word>", "<progress, like Lantern 2 of 8>"). The narrator then says the word for her.
- While she spells a word, do not show that word on screen; give a clue instead: a picture or emoji, or a sentence with a blank.
- After every spelling attempt, call window.fireAttemptEvent({domain: "spelling", target: "<the word>", attemptedValue: "<what she typed>", correct: true or false}).
- Sunny has a narrator voice, separate from Elli, that can read text on screen aloud. Whether the game uses it, and for what, is your choice. To have on-screen text read, show it, report it with window.reportStep, then call parent.postMessage({type: "narration_request", text: "<the same on-screen text>", reason: "<why>"}, "*"). Elli is her companion; she sees each step and moment. The page's speechSynthesis is not Sunny's voice.
- At big moments (a streak, a miss, a win), call window.fireCompanionEvent("<moment>", {word: "<word>"}) so Elli can react.
- She spells each word at least once, by typing or tapping letters. A wrong answer never ends the game.
- Each time she reaches a new step (for example listen, tap, type, check), call window.reportStep("<short step name>", "<the instruction on screen>"). Her companion and her session retro see the step.
- Nothing covers what she needs: put data-sunny-key on the pieces she must read to play (a rule sign, a target), and never let instruction text, banners or overlays sit on top of them or of any button or input. She is dyslexic. Sunny renders your game and sends it back if anything is covered.
- Each time the game shows her a hint, a worked example or part of the word, call window.reportHint("<the word>", "<what the hint showed her>") first. Answers after a hint are saved as helped, so her own answers stay honest. A game that shows no hints at all puts data-sunny-no-help on its <body> instead.
- When she finishes, call window.sendNodeComplete({completed: true}).

Reply with only the HTML document.`;
}

/** A Quest or Boss is told what it is for and which Quest and Boss games she already has (owner, 2026-12-07). */
function goalSection(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; rootDir: string }, practiceGoal: string): string {
  const role = input.node.role;
  if (role !== "quest" && role !== "boss") return practiceGoal;
  const had = encounterHistory(childCycles(input.cycle.childId, { rootDir: input.rootDir }), { childId: input.cycle.childId, domain: input.cycle.domain });
  return `${ENCOUNTER_GOAL[role]}${had.length ? `\n\nQuest and Boss games she already has. Do not repeat or copy them; invent something new for her:\n${had.map(title => `- ${title}`).join("\n")}` : ""}`;
}

/** The ask for a math game: her chart, the stop, and how Sunny's contract works; each problem with its answer, as a spelling game knows her words. */
export function buildMathGameAsk(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; rootDir: string }): string {
  const { node } = input;
  const lines = gameItemLines(node);
  const companion = getChildChart(input.cycle.childId, { rootDir: input.rootDir }).companion.displayName || "her companion";
  return `Build one math game for a child. It runs inside Sunny, her study helper.

About her, from her chart (what she does counts more than what she says, and what she says clearly more than what she is unsure about):
${JSON.stringify(childFacts(input.cycle, input.rootDir), null, 2)}

Her ${lines.length} problems for this game (id: problem, how she answers, the answer):
${lines.join("\n")}
This stop on her map, as her tutor wrote it:
- Title: ${node.title}
- Story: ${node.theme}
- What it is for: ${node.openingScreen.purpose}${node.focus ? `\n- What this game is aimed at: ${node.focus}` : ""}${buildFromSection(input, "her problems for this game")}

${goalSection(input, "Make it something she will gasp at and want to play again, and that helps her solve these problems on her own.")}

How Sunny's game contract works:
- The game is one HTML document with inline CSS and JavaScript. ${LIBRARY_RULE} It fills a frame about 900×650 pixels, with mouse or touch.
- Sunny's contract is already loaded. Her problems arrive at play time in window.GAME_PARAMS.itemBindings, each {itemId, display, answer}, with options [{id, label}] when she picks one. Read them from there, never write them into the game's code: the problems above are this time's, and Sunny can bring the game back later with new problems.
- window.openItem("<itemId>", "<progress, like Camp 2 of 6>") opens a problem. Sunny keeps what is on screen at that moment; an answer already showing counts as help.
- window.fireAttemptEvent({target: "<itemId>", attemptedValue: "<her answer: digits, or the option id shown in brackets above, like odd>"}) reports her answer. Report every answer she gives, retries too; Sunny scores each one.
- Sunny has a narrator voice, separate from ${companion}, that can read text on screen aloud. Whether the game uses it, and for what, is your choice. To have on-screen text read, show it, report it with window.reportStep, then call parent.postMessage({type: "narration_request", text: "<the same on-screen text>", reason: "<why>"}, "*"). ${companion} is her companion; she sees each step and moment.
- window.fireCompanionEvent("<moment>", {itemId: "<itemId>"}) lets ${companion} react at big moments.
- window.reportStep("<short step name>", "<the instruction on screen>") each time she reaches a new step. Her companion and her session retro see the step.
- Nothing covers what she needs: put data-sunny-key on the pieces she must read to play (a rule sign, a target), and never let instruction text, banners or overlays sit on top of them or of any button or input. She is dyslexic. Sunny renders your game and sends it back if anything is covered.
- window.reportHint("<itemId>", "<what the hint showed her>") each time the game shows her a hint, a worked example or part of the answer, before she answers. Answers after a hint are saved as helped, so her own answers stay honest. A game that shows no hints at all puts data-sunny-no-help on its <body> instead.
- window.sendNodeComplete({completed: true}) ends the game.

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
    ...(reportsHelpHonestly(html) ? [] : ["it never says how it helps: call window.reportHint before each hint it shows, or put data-sunny-no-help on <body> if it shows no hints, so her answers are not saved as help unknown"]),
    // Her companion and her retro see each step only when the game reports it (2026-11-10: 0 of 16 games did).
    ...(/reportStep\s*\(/.test(html) ? [] : ["it never reports her step with window.reportStep, so her companion cannot see where she is"]),
    ...scripts,
  ];
}

/**
 * S40: render the built game once at the kiosk's size (Saori, 1470×956) and list any text that hides a control or a
 * piece the game marks `data-sunny-key`. A check that cannot run logs and returns nothing: it never holds back a board.
 */
export async function gameLayoutProblems(html: string): Promise<string[]> {
  if (process.env.SUNNY_GAME_LAYOUT_CHECK === "off" || !html) return [];
  const started = Date.now();
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1470, height: 956 } });
    await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
    await page.waitForTimeout(1_000);
    // Saori runs Sunny under tsx, which wraps named functions in __name(...); the page needs that helper (11/22).
    await page.evaluate("globalThis.__name = globalThis.__name || ((target) => target)");
    const layout = await page.evaluate(collectGameLayout);
    const problems = layoutCoverageProblems(layout.covered);
    console.log(` 🎮 [spelling-game] [layout] [checked] controls=${layout.controls.length} covered=${layout.covered.length} ms=${Date.now() - started}`);
    return problems;
  } catch (error) {
    console.error(` 🎮 [spelling-game] [layout] [check-failed] ${error instanceof Error ? error.message : String(error)}`);
    return [];
  } finally {
    await browser?.close().catch(error => console.error(" 🎮 [spelling-game] [layout] [close-failed]", error));
  }
}

/** Code's part of every game: Sunny's contract, and nothing reachable outside the page. */
export function withSunnyContract(html: string): string {
  const head = `${GAME_CSP}${CONTRACT_TAG}`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, match => `${match}${head}`) : `${head}${html}`;
}

async function ask(client: SpellingGameClient, draftDir: string, stage: string, messages: Anthropic.Messages.MessageParam[], model: string) {
  const request = requestForModel({ model, max_tokens: MAX_OUTPUT, output_config: { effort: "high" }, messages } as Anthropic.Messages.MessageStreamParams);
  // A receipt per call: a restart replays what was received and never buys the same game twice.
  const message = await runMathProviderStage({ draftDir, stage, model, request, execute: () => client.messages.stream(request).finalMessage() });
  const text = message.content.flatMap(block => block.type === "text" ? [block.text] : []).join("\n");
  return { text, html: extractHtml(text), inputTokens: message.usage?.input_tokens ?? 0, outputTokens: message.usage?.output_tokens ?? 0, stop: message.stop_reason };
}

/** A played math game that reads its problems at play time, with none of its old problems (text or ids) in its code. */
export function replayableGame(html: string, source: LearningCycleNodeContract): boolean {
  const items = Object.values(source.evidenceContract.itemContracts ?? {});
  const prompts = items.map(item => item.prompt.trim()).filter(Boolean);
  // Ila, 2026-11-25: a game with its old ids written in reports her answers under the old board's problems, and they are lost.
  const oldIds = items.some(item => html.includes(`"${item.id}"`) || html.includes(`'${item.id}'`));
  return /GAME_PARAMS\.itemBindings/.test(html) && prompts.length > 0 && !prompts.some(prompt => html.includes(prompt)) && !oldIds;
}

/** The played game this step names, when it can come back as it is: its file, or nothing. */
export function replaySourceFor(cycle: LearningCycleRecordV2, node: LearningCycleNodeContract, rootDir: string): { from: string; html: string } | undefined {
  // A repair changes the game, so it is never served unchanged (contract 64).
  if (cycle.domain === "spelling" || node.repairChange?.trim()) return undefined;
  const found = gameSource(cycle, node.buildFrom, rootDir, node);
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
  const model = gameBuilderModel(node);
  const first = await ask(client, input.draftDir, "generated-game-1", [{ role: "user", content: prompt }], model);
  let game = first, problems = gameProblems(first.html, cycle.domain);
  let covered = problems.length ? [] : await gameLayoutProblems(first.html);
  console.log(` 🎮 [spelling-game] [build] [received] node=${node.nodeId} model=${model} chars=${first.html.length} problems=${problems.length} covered=${covered.length} stop=${first.stop}`);
  if (problems.length || covered.length) {
    const feedback = `Sunny checked your game. It has these problems:\n${[...problems, ...covered].map(row => `- ${row}`).join("\n")}\n\nFix them and keep everything else. Reply with only the whole fixed HTML document.`;
    game = await ask(client, input.draftDir, "generated-game-2", [{ role: "user", content: prompt }, { role: "assistant", content: first.html || first.text || "(no game)" }, { role: "user", content: feedback }], model);
    problems = gameProblems(game.html, cycle.domain);
    covered = problems.length ? [] : await gameLayoutProblems(game.html);
    console.log(` 🎮 [spelling-game] [repair] [${problems.length ? "still-broken" : "fixed"}] node=${node.nodeId} problems=${problems.length} covered=${covered.length}`);
  }
  if (problems.length) throw new Error(`generated_game_problems:${problems.join(" | ")}`);
  // A covered piece is a layout flaw, not a broken measurement: her board still publishes (owner: nothing holds it back).
  if (covered.length) console.warn(` 🎮 [spelling-game] [layout] [still-covered] node=${node.nodeId} ${covered.join(" | ")}`);
  captureGame(node.nodeId, game.html);
  return bindGameFile({ cycle, node, html: withSunnyContract(game.html), creatorPromptHash: sha256(prompt), elapsedMs: Date.now() - started,
    inputTokens: first.inputTokens + (game === first ? 0 : game.inputTokens), outputTokens: first.outputTokens + (game === first ? 0 : game.outputTokens),
    // A reply that cost nothing came from a recorded game (the free demo, a prebuilt kit), not a model build.
    builtBy: first.outputTokens + (game === first ? 0 : game.outputTokens) > 0 ? "model" : "recorded" }, opts);
}

const sha256 = (value: unknown) => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");

/** Writes her game where the kiosk serves it and binds it to its stop: a new build, a saved build, or a game coming back. */
/** Who made a bound game, as her chart records it: the model that built it, or "recorded"/"replay" when no model call
 * made it now. A build whose bind lost the race to her session is still the model's (2026-12-07 review). */
export const builderModelFor = (builtBy: "model" | "recorded" | "replay", node: { role: string }) => builtBy === "model" ? gameBuilderModel(node) : builtBy;

function bindGameFile(input: { cycle: LearningCycleRecordV2; node: LearningCycleNodeContract; html: string; creatorPromptHash: string; elapsedMs: number; inputTokens: number; outputTokens: number; builtBy: "model" | "recorded" | "replay" }, opts: LearningCycleRepositoryOptions): LearningCycleRecordV2 {
  const { cycle, node, html } = input;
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
      inputTokens: input.inputTokens, outputTokens: input.outputTokens },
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
  return bindGameFile({ cycle, node, html, creatorPromptHash: requestHash, elapsedMs: 0, inputTokens: 0, outputTokens: 0, builtBy: "model" }, opts);
}
