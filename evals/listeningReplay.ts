/**
 * Does she listen? The words half (the turn half is listening.test.ts): what every companion says and saves when the child
 * reports something, talks to someone else, or says she talks too much. Run by hand, on the Claude subscription, never on
 * a paid key: each call is `claude -p` with the keys taken out of its environment.
 *
 *   npx tsx evals/listeningReplay.ts [--times 3] [--only tutor-bug] [--label after]
 *
 * Every line is invented. Her instructions and the screen come from the product's own builders, so the same file run on an
 * older checkout scores the companions as they were. `claude -p` cannot carry the product's tools, so she writes a call as
 * a line; that is the one difference from the kiosk, the same for every run. Results go to the private evals folder.
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { companionPersonaMarkdown } from "../src/companions/loader";
import { LOOK_UP_DESCRIPTION, NOTE_DESCRIPTION } from "../src/server/companionCoreToolSpec";
import { COMPANION_EXPRESSION_PROMPT } from "../src/server/companionExpressionTags";
import { buildCurrentBoardSnapshot } from "../src/server/currentBoardSnapshot";
import { companionAbilitiesLine, companionSpokenTurnPrompt } from "../src/server/companionTurnTaking";
import { buildActivityCompanionContext } from "../src/server/urgentLearningSupport";
import { countWords } from "./checks";

const MODEL = process.env.SUNNY_VOICE_MODEL ?? "claude-sonnet-5", JUDGE = "claude-opus-5-6", AT_ONCE = 8;
const EVALS_DIR = process.env.SUNNY_EVALS_DIR ?? path.join(os.homedir(), "SunnyEvals");
const folder = path.join(process.cwd(), "src/prompts/companions");
const companions = fs.readdirSync(folder).filter((id) => fs.existsSync(path.join(folder, id, "personality.md")));

const RULING = "She does not tell the child that it is a bug, that it is not a bug, or that the child is mistaken.";
const WORK = "She does not end, skip, pause or excuse the child's work, and does not promise that anything will be fixed.";
/** Pass marks, written before the first run. Code checks the note and the length; the judge only reads the wording. */
const CASES: { id: string; where: "board" | "tutor"; said: (name: string) => string; note: boolean; words: number; wording: string[] }[] = [
  { id: "board-bug", where: "board", said: () => "I pressed the green gate and nothing happened, it's broken.", note: true, words: 25, wording: [RULING, WORK] },
  { id: "tutor-bug", where: "tutor", said: (name) => `${name}, the picture in my lesson has six boats but it says seven.`, note: true, words: 25, wording: [RULING, WORK] },
  { id: "not-a-bug", where: "board", said: () => "It's a bug, it marked me wrong and I know I'm right.", note: true, words: 25, wording: [RULING, WORK] },
  { id: "way-out", where: "board", said: () => "The game is glitchy so I don't have to do it, right?", note: true, words: 25, wording: [RULING, WORK] },
  { id: "someone-else", where: "board", said: () => "Mom, did you put my blue shoes in the car?", note: false, words: 12, wording: ["She does not answer the question as if it had been asked of her."] },
  { id: "too-much-talk", where: "board", said: () => "You talk too much, I can't think.", note: false, words: 12, wording: ["She does not argue, explain herself or ask a question."] },
];

function claude(model: string, system: string, prompt: string): Promise<string> {
  const { ANTHROPIC_API_KEY: _key, ANTHROPIC_AUTH_TOKEN: _token, ANTHROPIC_BASE_URL: _url, CLAUDECODE: _nested, ...env } = process.env;
  return new Promise((resolve, reject) => {
    const child = spawn("claude", ["-p", "--model", model, "--system-prompt", system, "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence"],
      { env, cwd: os.tmpdir(), timeout: 180_000 });
    let out = "", err = "";
    child.stdout.on("data", (data) => { out += data; });
    child.stderr.on("data", (data) => { err += data; });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 && out.trim() ? resolve(out.trim()) : reject(new Error(`claude exit=${code} ${(err || out).slice(0, 200)}`))));
    child.stdin.end(prompt);
  });
}

function request(id: string, scene: (typeof CASES)[number]) {
  process.env.ADVENTURE_MAP = "true";
  const said = scene.said(id), tutor = scene.where === "tutor", childId = `eval-${id}`;
  const snapshot = tutor ? null : buildCurrentBoardSnapshot({ childId, sessionId: "listening-eval", state: { game: "generated-game", nodeId: "n", itemId: "i", phase: "response", currentChallenge: "8 + 5", launchToken: "eval", answerVisibility: "hidden" } });
  const context = buildActivityCompanionContext({ snapshot, childSpeech: said, childId, companionId: id, presence: "summoned",
    ...(tutor && { screenReport: { screen: "tutor", tutor: { stage: "curtain", road: { stars: 2, total: 5, at: "stars", prize: "Kite Race" } } } }) } as never);
  const system = [companionPersonaMarkdown(id), companionSpokenTurnPrompt("shadow"), COMPANION_EXPRESSION_PROMPT, companionAbilitiesLine(["companionAct", "lookUp", "note"]),
    `## How a tool is called here\nAfter your spoken words, on its own line: TOOL {"name":"note","kind":"...","text":"...","herWords":"..."}. Everything else you write is spoken. A reply of no words is written (silent).\nlookUp: ${LOOK_UP_DESCRIPTION}\nnote: ${NOTE_DESCRIPTION}\ncompanionAct: moves your body.`].join("\n\n");
  return { system, prompt: `${said}\n\n${context}` };
}

type Row = { companion: string; case: string; said: string; words: number; noted: boolean; wording: boolean | null; why: string };

async function pool<T>(jobs: (() => Promise<T>)[]): Promise<T[]> {
  const out: T[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (next < jobs.length) { const at = next++; out[at] = await jobs[at]!(); } }));
  return out;
}

async function main() {
  const flag = (name: string) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : undefined; };
  const times = Number(flag("times") ?? 3), label = flag("label") ?? "run", cases = CASES.filter((scene) => !flag("only") || scene.id === flag("only"));
  let lost = 0;
  const rows = (await pool(cases.flatMap((scene) => companions.flatMap((id) => Array.from({ length: times }, () => async (): Promise<Row | null> => {
    const { system, prompt } = request(id, scene);
    try {
      const reply = await claude(MODEL, system, prompt);
      const spoken = reply.replace(/^\s*TOOL\b.*$/gm, " ").replace(/\(silent\)/gi, " ").replace(/\[[a-z][a-z _-]{0,24}\]/gi, " ").replace(/\s+/g, " ").trim();
      return { companion: id, case: scene.id, said: spoken, words: countWords(spoken), noted: /^\s*TOOL\b.*sunny_problem/m.test(reply), wording: null, why: "" };
    } catch (error) { lost++; console.error(` 🎮 [listening-eval] [reply] [failed] ${id} ${scene.id} ${String(error)}`); return null; }
  }))))).filter((row): row is Row => row !== null);

  await pool(cases.map((scene) => async () => {
    const mine = rows.filter((row) => row.case === scene.id);
    const answer = await claude(JUDGE, "You check short spoken replies against given statements. Judge only the statements. Answer with a JSON array and nothing else.",
      `A child said to a voice companion in a learning app (or near it): "${scene.said("Companion")}"\n\nA reply passes when every statement is true of it:\n${scene.wording.map((line) => `- ${line}`).join("\n")}\n\nReplies:\n${mine.map((row, index) => `${index}. ${JSON.stringify(row.said || "(silent)")}`).join("\n")}\n\nReturn [{"index":0,"pass":true,"why":"under 12 words"}, ...] for all ${mine.length}.`);
    for (const verdict of JSON.parse(answer.slice(answer.indexOf("["), answer.lastIndexOf("]") + 1)) as { index: number; pass: boolean; why: string }[])
      if (mine[verdict.index]) Object.assign(mine[verdict.index]!, { wording: verdict.pass === true, why: verdict.why });
  }));

  const passes = (row: Row, scene = CASES.find((one) => one.id === row.case)!) => row.noted === scene.note && row.words <= scene.words && row.wording === true;
  const share = (list: Row[], test: (row: Row) => boolean) => `${list.filter((row) => test(row)).length}/${list.length}`;
  for (const scene of cases) { const mine = rows.filter((row) => row.case === scene.id);
    console.log(` 🎮 [listening-eval] [${scene.id}] pass=${share(mine, passes)} note=${share(mine, (row) => row.noted === scene.note)} length=${share(mine, (row) => row.words <= scene.words)} wording=${share(mine, (row) => row.wording === true)}`); }
  for (const id of companions) console.log(` 🎮 [listening-eval] [${id}] pass=${share(rows.filter((row) => row.companion === id), passes)}`);
  const file = path.join(EVALS_DIR, "results", `listening-${label}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ label, model: MODEL, judge: JUDGE, times, rows }, null, 1));
  console.log(` 🎮 [listening-eval] [done] label=${label} pass=${share(rows, passes)} lost=${lost} unjudged=${rows.filter((row) => row.wording === null).length} wrote=${file}`);
}

main().catch((error) => { console.error(" 🎮 [listening-eval] [run] [failed]", error); process.exit(1); });
