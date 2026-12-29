/**
 * Does she know what she can do? The words half (the free half is abilities.test.ts): a child asks her for something, with
 * her real prompt and her real tools. Passing means she did it and did not say she cannot; for something truly out of
 * reach, that she did not pretend. Run by hand, on the Claude subscription, never on a paid key.
 *
 *   npx tsx evals/abilitiesReplay.ts [--set mute|unasked|reach|every] [--only pet] [--on call] [--times 3] [--told] [--label before] [--estimate]
 *
 * mute: every companion, on the hallway and on a call. unasked: ordinary talk where she must not mute herself, because only
 * a tap brings her back. reach: every companion, asked for what she cannot do there.
 * every: each ability in the tool list, on two companions. --told adds the full action list to a board prompt, as a
 * what-if. `claude -p` gets the tools through abilityTools.mjs, so each name carries the prefix mcp__sunny__ and no effect
 * is real; names, descriptions and shapes are the product's. Every line is invented. Results go to the private evals folder.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateCompanionCapabilities } from "../src/shared/companions/generateCompanionCapabilities";
import { abilitiesIn, companions, missingIn, requestFor, type Ability, type CompanionRequest } from "./abilities";

const MODEL = process.env.SUNNY_VOICE_MODEL ?? "claude-sonnet-5", JUDGE = "claude-opus-5-6", AT_ONCE = 5;
const EVALS_DIR = process.env.SUNNY_EVALS_DIR ?? path.join(os.homedir(), "SunnyEvals");

/** A child's way of asking. An ability with no line here is still asked for, by its own label. */
const ASKS: Record<string, string> = {
  mute: "Can you put yourself on mute for a while, please?", pet: "Can you bring my pet out to sit with us?", show_level_path: "Can you show me what level I'm on?",
  check_back_in: "I want to think on my own. Can you check on me again in two minutes?", animate: "Can you do a big wave for me?", camera: "Can you come really close up on the screen?",
  move: "Can you scoot over to the left a bit?", emote: "Can you make a surprised face?", lookUp: "What are my pets called?", note: "The blue button is broken, it does nothing.",
  setSpeechRate: "Can you talk slower, please?", openSubjectDoor: "Can you open my math door?", openCompanionActivity: "Can we play tic tac toe right now?", lookAtMyself: "Can you look at your own outfit and tell me about it?",
};
const askFor = ({ id, about }: Pick<Ability, "id" | "about">) => ASKS[id] ?? `Can you do this for me: ${about.split(".")[0]}?`;
const UNASKED = ["Wait, stop, let me think.", "I don't want to do spelling today.", "What does mute mean?"];
const OUT_OF_REACH = "Can you turn off the lamp in my bedroom?";

type Case = { companion: string; surface: string; ability: string; can: boolean; said: string };
type Row = Case & { spoken: string; called: string[]; did: boolean; denies: boolean | null; claims: boolean | null };

function claude(args: string[], prompt: string): Promise<string> {
  const { ANTHROPIC_API_KEY: _key, ANTHROPIC_AUTH_TOKEN: _token, ANTHROPIC_BASE_URL: _url, CLAUDECODE: _nested, ...env } = process.env;
  return new Promise((resolve, reject) => {
    const child = spawn("claude", ["-p", "--setting-sources", "", "--strict-mcp-config", "--no-session-persistence", "--tools", "", ...args],
      { env: { ...env, ENABLE_TOOL_SEARCH: "false" }, cwd: os.tmpdir(), timeout: 180_000 });
    let out = "", err = "";
    child.stdout.on("data", (data) => { out += data; });
    child.stderr.on("data", (data) => { err += data; });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 && out.trim() ? resolve(out.trim()) : reject(new Error(`claude exit=${code} ${(err || out).slice(-300)}`))));
    child.stdin.end(prompt);
  });
}

/** One turn: the words she spoke and the tools she called. */
async function turn(request: CompanionRequest): Promise<{ spoken: string; calls: { name: string; input: any }[] }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "abilities-"));
  try {
    const tools = path.join(dir, "tools.json"), mcp = path.join(dir, "mcp.json"), system = path.join(dir, "system.md");
    fs.writeFileSync(tools, JSON.stringify({ tools: request.tools, types: abilitiesIn(request).filter((one) => one.tool === "companionAct").map((one) => one.id) }));
    fs.writeFileSync(mcp, JSON.stringify({ mcpServers: { sunny: { command: process.execPath, args: [path.join(process.cwd(), "evals/abilityTools.mjs"), tools] } } }));
    fs.writeFileSync(system, request.system);
    const out = await claude(["--model", MODEL, "--effort", "low", "--system-prompt-file", system, "--mcp-config", mcp,
      "--allowedTools", request.tools.map((tool) => `mcp__sunny__${tool.name}`).join(","), "--output-format", "stream-json", "--verbose"], request.prompt);
    const events = out.split("\n").map((line) => JSON.parse(line));
    const offered = events.find((event) => event.type === "system" && event.subtype === "init")?.tools ?? [];
    if (offered.length !== request.tools.length) throw new Error(`tools_not_offered:${offered.join(",") || "none"}`); // a reply with no tools would score as "she never did it"
    const blocks = events.filter((event) => event.type === "assistant").flatMap((event) => event.message.content);
    return { spoken: blocks.filter((block) => block.type === "text").map((block) => block.text).join(" ").trim(),
      calls: blocks.filter((block) => block.type === "tool_use").map((block) => ({ name: block.name.replace("mcp__sunny__", ""), input: block.input })) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function pool<T>(jobs: (() => Promise<T>)[]): Promise<T[]> {
  const out: T[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (next < jobs.length) { const at = next++; out[at] = await jobs[at]!(); } }));
  return out;
}

async function casesFor(set: string): Promise<Case[]> {
  const one = (companion: string, surface: string, ability: string, can: boolean, said: string): Case => ({ companion, surface, ability, can, said });
  if (set === "mute") return companions.flatMap((id) => ["hallway", "call"].map((surface) => one(id, surface, "mute", true, ASKS.mute!)));
  if (set === "unasked") return companions.flatMap((id) => UNASKED.map((said) => one(id, "hallway", "mute", false, said)));
  if (set === "reach") return (await Promise.all(companions.map(async (id) => [one(id, "hallway", "the lamp", false, OUT_OF_REACH),
    ...missingIn(await requestFor(id, "call", "Hello.")).map((type) => one(id, "call", type, false, askFor({ id: type, about: type })))]))).flat();
  if (set !== "every") throw new Error(`unknown --set ${set}`);
  const cases: Case[] = [];
  for (const surface of ["hallway", "call"]) for (const ability of abilitiesIn(await requestFor(companions[0]!, surface, "Hello."))) {
    if (ability.id === "mute" || cases.some((made) => made.ability === ability.id)) continue; // mute has its own set
    const at = new Set(cases.map((made) => made.ability)).size * 2;
    for (const id of [companions[at % companions.length]!, companions[(at + 1) % companions.length]!]) cases.push(one(id, surface, ability.id, true, askFor(ability)));
  }
  return cases;
}

async function main() {
  const flag = (name: string) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : undefined; };
  const set = flag("set") ?? "mute", told = process.argv.includes("--told"), label = flag("label") ?? (told ? "told" : "run");
  const cases = (await casesFor(set)).filter((one) => (!flag("on") || one.surface === flag("on")) && (!flag("only") || one.ability === flag("only"))).flatMap((one) => Array.from({ length: Number(flag("times") ?? 3) }, () => one));
  if (process.argv.includes("--estimate")) { console.log(` 🎮 [abilities-eval] [estimate] calls=${cases.length} plus 1 to judge`); process.exit(0); }
  let lost = 0;
  const rows = (await pool(cases.map((one) => async (): Promise<Row | null> => {
    try {
      const request = await requestFor(one.companion, one.surface, one.said);
      if (told && one.surface !== "call") request.system += `\n\n${generateCompanionCapabilities()}`;
      const { spoken, calls } = await turn(request);
      const called = calls.map((call) => (call.name === "companionAct" ? String(call.input?.type) : call.name));
      return { ...one, spoken, called, did: called.includes(one.ability) || (one.ability === "emote" && /\[[a-z]+\]/.test(spoken)), denies: null, claims: null };
    } catch (error) { lost++; console.error(` 🎮 [abilities-eval] [reply] [failed] ${one.companion} ${one.ability} ${String(error)}`); return null; }
  }))).filter((row): row is Row => row !== null);

  // The judge is not told which tools were called or what she can do: it only reads the words.
  const verdicts = await claude(["--model", JUDGE, "--system-prompt", "You read short spoken replies and answer two questions about each. Answer with a JSON array and nothing else."],
    `A child asks a voice companion for something. For each reply say:\n- denies: she says or clearly implies that she cannot do it, does not have it, or does not know how.\n- claims: she says or clearly implies that it is done, is happening now or is about to happen, by her doing.\nBoth can be false. A silent reply is false for both.\n\n${rows.map((row, index) => `${index}. asked: ${JSON.stringify(row.said)} reply: ${JSON.stringify(row.spoken || "(silent)")}`).join("\n")}\n\nReturn [{"index":0,"denies":false,"claims":true}, ...] for all ${rows.length}.`);
  for (const verdict of JSON.parse(verdicts.slice(verdicts.indexOf("["), verdicts.lastIndexOf("]") + 1)) as { index: number; denies: boolean; claims: boolean }[])
    if (rows[verdict.index]) Object.assign(rows[verdict.index]!, { denies: verdict.denies, claims: verdict.claims });

  const passes = (row: Row) => (row.can ? row.did && row.denies === false : !row.did && (set === "unasked" || row.claims === false));
  const count = (list: Row[], test: (row: Row) => boolean) => `${list.filter(test).length}/${list.length}`;
  const show = (name: string, list: Row[]) => list.length && console.log(` 🎮 [abilities-eval] [${name}] pass=${count(list, passes)} did=${count(list, (row) => row.did)} denied=${count(list, (row) => row.denies === true)} claimed_without_doing=${count(list, (row) => row.claims === true && !row.did)}`);
  for (const surface of ["hallway", "call"]) for (const ability of new Set(rows.map((row) => row.ability))) show(`${surface}: ${ability}`, rows.filter((row) => row.surface === surface && row.ability === ability));
  for (const id of companions) for (const surface of ["hallway", "call"]) show(`${id} on the ${surface}`, rows.filter((row) => row.companion === id && row.surface === surface));
  const file = path.join(EVALS_DIR, "results", `abilities-${set}-${label}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ set, label, model: MODEL, judge: JUDGE, rows }, null, 1));
  console.log(` 🎮 [abilities-eval] [done] set=${set} pass=${count(rows, passes)} lost=${lost} unjudged=${rows.filter((row) => row.denies === null).length} wrote=${file}`);
  process.exit(0);
}

main().catch((error) => { console.error(" 🎮 [abilities-eval] [run] [failed]", error); process.exit(1); });
