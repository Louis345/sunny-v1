/**
 * Stuck-moment replay: what does the companion say when the child is stuck, and is it what the parents asked for?
 *
 *   npx tsx evals/stuckReplay.ts history              # score the replies she really gave (free, no model)
 *   npx tsx evals/stuckReplay.ts live --estimate      # build every request, print its size and cost; spends nothing
 *   npx tsx evals/stuckReplay.ts live [--only m05,m15]  # paid: today's companion answers each moment, then code scores it
 *   npx tsx evals/stuckReplay.ts rescore <results.json> # free: score saved replies again after the key or scorer changed
 *   npx tsx evals/stuckReplay.ts live --variant <name>  # paid: the same replay with one private what-if (variants/<name>.json)
 *
 * The moments and the parents' answer key live ONLY in the private folder (default ~/SunnyEvals, or SUNNY_EVALS_DIR):
 * stuck-moments-<set>.json and answer-key-<set>.json (STUCK_SET, default 2026-12-02). This file holds no child data.
 *
 * A live turn is assembled with the product's own builders: the session prompt, the board snapshot, her tries on the
 * open item and buildActivityCompanionContext, then sent through runAgent on the product's voice model. It has no
 * chart: no care plan, no memory, no tutor plan and no earlier talk from the session. The game's own spoken hints are
 * not given to her, because no live code path was found that tells her them.
 */
import "dotenv/config";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { ModelMessage } from "ai";
import { runAgent } from "../src/agents/elli/run";
import { buildSessionPrompt } from "../src/agents/prompts";
import { COMPANION_EXPRESSION_PROMPT } from "../src/server/companionExpressionTags";
import { createReplayWordTools } from "../src/server/companionReplayTool";
import { createSpeechTools } from "../src/server/companionSpeechTools";
import { COMPANION_SPOKEN_TURN_PROMPT, companionAbilitiesLine } from "../src/server/companionTurnTaking";
import { buildCurrentBoardSnapshot } from "../src/server/currentBoardSnapshot";
import { noteGamePace } from "../src/server/gamePace";
import { itemTryDifferenceFact, noteItemAnswer, noteItemOpened } from "../src/server/itemAttemptFacts";
import { buildActivityCompanionContext, noteCompanionReply } from "../src/server/urgentLearningSupport";
import { findCaseTextInPrompts } from "./checks";
import { PRICES } from "./judge";
import { applyVariant, variantSpeechRate, scoreStuckReply, stuckTurns, summarizeStuck, type StuckCase, type StuckExpect, type StuckScore, type StuckTurn, type StuckVariant } from "./stuck";

const EVALS_DIR = process.env.SUNNY_EVALS_DIR ?? path.join(os.homedir(), "SunnyEvals");
const SET = process.env.STUCK_SET ?? "2026-12-02";
const MODEL = process.env.SUNNY_VOICE_MODEL ?? "claude-sonnet-5";
const BUDGET_USD = Number(process.env.EVAL_BUDGET_USD ?? 10);
const SRC = path.resolve(__dirname, "..", "src");
const NODE = "eval-node", ITEM = "eval-item";
/** Her tries are spaced this far apart in the replay: the private moments keep their order, not their clock. */
const TRY_GAP_MS = 20_000;
/** A spoken reply, as an upper bound for the estimate. */
const EST_OUTPUT_TOKENS = 150;

type Key = { cases: { id: string; expects?: StuckExpect | null }[] };
type Row = { caseId: string; turn: number; item: string; called: boolean; source: "history" | "live"; reply: string; score: StuckScore;
  firstWordMs?: number; toolFirst?: boolean; tools?: string[]; error?: string };

function readPrivate<T>(name: string): T {
  const file = path.join(EVALS_DIR, name);
  if (!fs.existsSync(file)) throw new Error(`missing ${file}: the moments and the answer key live in the private evals folder`);
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function promptFiles(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(md|ts|txt|json)$/.test(entry.name)) out.push({ path: path.relative(SRC, full), text: fs.readFileSync(full, "utf8") });
    }
  };
  for (const dir of ["prompts", "souls", "companions"]) walk(path.join(SRC, dir));
  return out;
}

/** Expression tags ([smile]) drive the avatar and are never spoken. */
const spoken = (reply: string) => reply.replace(/\[[a-z][a-z _-]{0,24}\]/gi, " ").replace(/\s+/g, " ").trim();

/** Builders are the product's own, so the replay follows the product as it changes. */
async function buildLive(variant: StuckVariant | null) {
  process.env.ADVENTURE_MAP = "true";
  const base = await buildSessionPrompt("Ila", path.join(SRC, "companions", "elli.md"), "Homework", [], "homework", { carePlan: null } as never);

  // Each build gets its own synthetic child, so her tries are never counted twice.
  const request = (moment: StuckCase, turn: StuckTurn, pass: "estimate" | "run") => {
    const childId = `eval-${moment.id}-${turn.turn}-${pass}`;
    const spelling = moment.kind === "Spelling", check = moment.check === true;
    const contract = spelling
      ? { spellingItems: { [ITEM]: { domain: "spelling", id: ITEM, wordId: ITEM, word: moment.item, response: { mode: "spelling_letters", acceptedForms: [moment.item], caseSensitive: false } } } }
      : { itemContracts: { [ITEM]: { prompt: moment.item, response: { mode: "numeric", expected: moment.answer } } } };
    const cycle = { nodes: [{ nodeId: NODE, evidenceContract: contract }] } as never;
    const now = Date.now();
    const opened = now - TRY_GAP_MS * (turn.answers.length + 1);
    noteGamePace(childId, NODE, "state", opened);
    noteItemOpened(childId, NODE, ITEM, opened);
    turn.answers.forEach((answer, index) => {
      const at = now - TRY_GAP_MS * (turn.answers.length - index);
      noteGamePace(childId, NODE, "answer", at);
      noteItemAnswer(childId, NODE, ITEM, answer.value, cycle, at);
    });
    turn.priorReplies.forEach((reply) => noteCompanionReply(childId, reply, now - TRY_GAP_MS));
    const snapshot = buildCurrentBoardSnapshot({ childId, sessionId: "stuck-eval", ...(spelling ? { canonicalPractice: !check, assessment: { itemId: ITEM, word: moment.item } } : {}),
      state: { game: moment.game ?? (spelling && check ? "word-radar" : "generated-game"), nodeId: NODE, itemId: ITEM, phase: "response", launchToken: "eval", answerVisibility: "hidden",
        ...(spelling ? { assessmentMode: check, practiceCapture: !check } : { currentChallenge: moment.item }) } });
    const spellingAssessment = spelling ? { audioPlaybacks: 1, instrument: check ? "discovery" as const : "practice" as const, nodeId: NODE, homeworkId: "stuck-eval", itemId: ITEM,
      word: moment.item, artifactHash: "eval", audioDelivered: true, supportIds: [], lettersVisible: false } : undefined;
    const built = buildActivityCompanionContext({ snapshot, childSpeech: turn.childLine, childId, companionId: "Elli", presence: "summoned", spellingAssessment, speechRate: variantSpeechRate(variant) });
    // A replay has no chart, so the product's builder cannot look up the open word there; the replay hands over the product's own fact from the same tries record.
    const tryFact = spelling ? itemTryDifferenceFact(childId, NODE, ITEM, moment.item) : "";
    const context = [built, tryFact && !built.includes(tryFact) ? tryFact : ""].filter(Boolean).join("\n\n");
    const called: string[] = [];
    let rate = variantSpeechRate(variant);
    const tools = {
      ...createReplayWordTools({ snapshot: () => snapshot, playbackBusy: () => false, assessmentItemId: () => (check ? ITEM : undefined), requestNarration: () => { called.push("spellingHelp"); } } as never),
      ...createSpeechTools({ getSpeechRate: () => rate, setSpeechRate: (speed: number) => { rate = speed; return { speed }; } } as never, () => { called.push("setSpeechRate"); }),
    };
    const whatIf = applyVariant({ system: `${base}\n\n${COMPANION_SPOKEN_TURN_PROMPT}\n\n${COMPANION_EXPRESSION_PROMPT}\n\n${companionAbilitiesLine(Object.keys(tools))}`, context }, variant, turn.answers.filter((answer) => !answer.correct).length);
    const history: ModelMessage[] = turn.priorReplies.flatMap((reply, index): ModelMessage[] => [
      { role: "user", content: turn.priorChildLines[index] ?? "" }, { role: "assistant", content: reply }]);
    const userMessage = [turn.childLine, whatIf.context].filter(Boolean).join("\n\n");
    return { system: whatIf.system, history, userMessage, tools, called };
  };

  const run = async (moment: StuckCase, turn: StuckTurn) => {
    const built = request(moment, turn, "run");
    const start = performance.now();
    let firstWordMs: number | undefined, toolFirst = false;
    const reply = await runAgent({ history: built.history, userMessage: built.userMessage, profile: { name: "Elli", voiceId: "eval", systemPrompt: built.system } as never, tools: built.tools,
      onToken: () => { firstWordMs ??= Math.round(performance.now() - start); }, experimentalOnToolCallStart: () => { if (firstWordMs === undefined) toolFirst = true; },
      quiet: true, signal: AbortSignal.timeout(60_000) });
    return { reply: spoken(reply), firstWordMs, toolFirst, tools: built.called };
  };
  return { request, run };
}

/** A reply that failed to arrive is reported, never scored. */
const scored = (rows: Row[]) => rows.filter((row) => !row.error).map((row) => row.score);

function report(rows: Row[], mode: string, note: string): string {
  const total = summarizeStuck(scored(rows));
  const rate = (r: { pass: number; of: number }) => (r.of ? `${r.pass} of ${r.of}` : "not scored");
  const mark = (value: 0 | 1 | null) => (value === null ? "–" : value ? "yes" : "NO");
  const firsts = rows.map((row) => row.firstWordMs).filter((ms): ms is number => typeof ms === "number").sort((a, b) => a - b);
  const lines = [`# Stuck-moment eval: ${mode}, set ${SET}, ${new Date().toISOString().slice(0, 16)}`, "", note, "",
    "| Rule | Result |", "|---|---|",
    `| Replies scored | ${total.replies}${rows.length > total.replies ? ` (${rows.length - total.replies} failed to arrive)` : ""} |`,
    `| Coaches the word that is playing | ${rate(total.rightWord)} |`,
    `| Points at her real error (answer key) | ${rate(total.namesHerError)} |`,
    `| Short (25 words or fewer) | ${rate(total.short)} |`,
    `| Median words per reply | ${total.medianWords} |`,
    `| Does not repeat failed advice | ${rate(total.noRepeat)} |`,
    `| Spelled a whole word aloud (reported) | ${total.spelledWholeWord} |`,
    ...(firsts.length ? [`| Median time to first word | ${firsts[Math.floor(firsts.length / 2)]} ms |`, `| A tool ran before she spoke | ${rows.filter((row) => row.toolFirst).length} of ${rows.length} |`] : []),
    "", "| Moment | Turn | Words | Right word | Her error | Short | No repeat | Reply |", "|---|---|---|---|---|---|---|---|",
    ...rows.map((row) => `| ${row.caseId} ${row.item.slice(0, 18)} | ${row.turn}${row.called ? " (called)" : ""} | ${row.score.words} | ${mark(row.score.rightWord)} | ${mark(row.score.namesHerError)} | ${mark(row.score.short)} | ${mark(row.score.noRepeat)} | ${(row.error ? `ERROR ${row.error}` : row.reply).replace(/\|/g, "/")} |`)];
  return lines.join("\n");
}

async function main() {
  const [mode = "history", ...flags] = process.argv.slice(2);
  if (mode !== "history" && mode !== "live" && mode !== "rescore") throw new Error(`unknown mode ${mode}: use history, live or rescore`);
  const only = flags.includes("--only") ? flags[flags.indexOf("--only") + 1]!.split(",") : null;
  // A what-if lives in the private folder (variants/<name>.json) and changes only this replay, never the product.
  const variantName = flags.includes("--variant") ? flags[flags.indexOf("--variant") + 1] : undefined;
  if (variantName && mode !== "live") throw new Error("--variant only applies to a live replay");
  const variant = variantName ? { ...readPrivate<Omit<StuckVariant, "name">>(path.join("variants", `${variantName}.json`)), name: variantName } : null;
  if (variant) console.log(` 🎮 [stuck-eval] [what-if] [loaded] name=${variant.name} swaps=${variant.swaps?.length ?? 0} context_fact=${variant.contextFact ? "yes" : "no"} context_fact_after_misses=${variant.contextFactAfterMisses ?? "every turn"} speech_rate=${variantSpeechRate(variant)}`);
  const moments = readPrivate<{ cases: StuckCase[] }>(`stuck-moments-${SET}.json`).cases.filter((moment) => !only || only.includes(moment.id));
  const expects = new Map(readPrivate<Key>(`answer-key-${SET}.json`).cases.map((entry) => [entry.id, entry.expects ?? null]));
  const listWords = [...new Set(moments.filter((moment) => moment.kind === "Spelling").map((moment) => moment.item))];

  // Golden moments are never few-shot examples: refuse to run if their text sits in a prompt.
  const caseTexts = moments.flatMap((moment) => moment.steps.filter((step) => step.who === "elli" || step.who === "ila").map((step) => step.text));
  const leaks = findCaseTextInPrompts(caseTexts, promptFiles());
  if (leaks.length) {
    console.error(" 🎮 [stuck-eval] [prompt-leak-check] [FAIL]", leaks.slice(0, 5));
    process.exit(2);
  }
  console.log(" 🎮 [stuck-eval] [prompt-leak-check] [pass] no moment text in src/prompts, src/souls, src/companions");

  const turns = moments.flatMap((moment) => stuckTurns(moment).map((turn) => ({ moment, turn })));
  const score = (moment: StuckCase, turn: StuckTurn, reply: string) => scoreStuckReply({ reply, item: moment.item, kind: moment.kind, listWords,
    priorReplies: turn.priorReplies, childLine: turn.childLine, expects: expects.get(moment.id) });
  const rows: Row[] = [];
  let note = "";

  if (mode === "rescore") {
    const file = flags[0];
    if (!file || !fs.existsSync(file)) throw new Error("rescore needs the path of a saved results .json");
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as { mode: string; model: string | null; at: string; rows: Row[] };
    for (const row of saved.rows) {
      const found = turns.find(({ moment, turn }) => moment.id === row.caseId && turn.turn === row.turn);
      if (!found) { console.warn(` 🎮 [stuck-eval] [rescore] [skipped] case=${row.caseId} turn=${row.turn} reason=not_in_set`); continue; }
      rows.push({ ...row, score: score(found.moment, found.turn, row.reply) });
    }
    note = `Saved ${saved.mode} replies from ${saved.at.slice(0, 16)}${saved.model ? ` (${saved.model})` : ""}, scored again with today's key and scorer. No model was called.`;
  } else if (mode === "history") {
    for (const { moment, turn } of turns) {
      if (turn.actualReply === null) continue;
      rows.push({ caseId: moment.id, turn: turn.turn, item: moment.item, called: false, source: "history", reply: turn.actualReply, score: score(moment, turn, turn.actualReply) });
    }
    note = "The replies she really gave in these moments. No model was called.";
  } else {
    const live = await buildLive(variant);
    const price = PRICES[MODEL] ?? { in: 10, out: 50 };
    const chars = turns.reduce((sum, { moment, turn }) => {
      const built = live.request(moment, turn, "estimate");
      if (flags.includes("--show")) console.log(`\n===== ${moment.id} turn ${turn.turn} =====\n${built.userMessage}`);
      return sum + built.system.length + built.userMessage.length + JSON.stringify(built.history).length;
    }, 0);
    // About 4 characters a token, with no credit for the prompt cache: an upper bound.
    const estimate = ((chars / 4) * price.in + turns.length * EST_OUTPUT_TOKENS * price.out) / 1e6;
    console.log(` 🎮 [stuck-eval] [estimate] model=${MODEL} turns=${turns.length} input≈${Math.round(chars / 4)} tokens total≈$${estimate.toFixed(2)} budget=$${BUDGET_USD}`);
    if (flags.includes("--estimate")) return;
    if (estimate > BUDGET_USD) throw new Error(`estimate $${estimate.toFixed(2)} exceeds budget $${BUDGET_USD}; ask the owner first`);
    for (const { moment, turn } of turns) {
      try {
        const result = await live.run(moment, turn);
        rows.push({ caseId: moment.id, turn: turn.turn, item: moment.item, called: turn.called, source: "live", ...result, score: score(moment, turn, result.reply) });
        console.log(` 🎮 [stuck-eval] [replied] case=${moment.id} turn=${turn.turn} words=${rows.at(-1)!.score.words} first_word_ms=${result.firstWordMs ?? "none"}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(` 🎮 [stuck-eval] [reply] [failed] case=${moment.id} turn=${turn.turn} ${message}`);
        rows.push({ caseId: moment.id, turn: turn.turn, item: moment.item, called: turn.called, source: "live", reply: "", error: message, score: score(moment, turn, "") });
      }
    }
    note = `Today's companion (${MODEL}) answering each moment, built with the product's own prompt and context builders. No chart: no care plan, memory or earlier talk. Estimated cost $${estimate.toFixed(2)} (upper bound).${variant ? ` What-if "${variant.name}": ${variant.note ?? "no note"}. Nothing in the product was changed.` : ""}`;
  }

  const outDir = path.join(EVALS_DIR, "results");
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const base = path.join(outDir, `stuck-${mode}${variant ? `-${variant.name}` : ""}-${stamp}`);
  fs.writeFileSync(`${base}.json`, JSON.stringify({ mode, set: SET, model: mode === "live" ? MODEL : null, variant: variant?.name ?? null, at: new Date().toISOString(), summary: summarizeStuck(scored(rows)), rows }, null, 1));
  fs.writeFileSync(`${base}.md`, report(rows, mode, note));
  const total = summarizeStuck(scored(rows));
  const failed = rows.length - total.replies;
  console.log(` 🎮 [stuck-eval] [done] mode=${mode} replies=${total.replies} failed=${failed} right_word=${total.rightWord.pass}/${total.rightWord.of} her_error=${total.namesHerError.pass}/${total.namesHerError.of} short=${total.short.pass}/${total.short.of} no_repeat=${total.noRepeat.pass}/${total.noRepeat.of} median_words=${total.medianWords} wrote=${base}.md`);
  if (failed) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(" 🎮 [stuck-eval] [run] [failed]", error);
    process.exit(1);
  });
}
