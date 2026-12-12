import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { plainDraw } from "../scripts/fixtures/successorToolConversation";
import { runItemsIntake } from "../scripts/itemsIntake";
import { resolveChildContextDir } from "../utils/contextRoot";
import { getLearningCycle } from "./learningCycleRepository";
import type { ToolLoopRequest } from "./plannerToolLoop";
import { buildMathGameAsk, buildSpellingGameAsk, type SpellingGameClient } from "./spellingGameBuilder";

// GAME-01, human-caught 2026-12-12 (the owner, looking at the kiosk): a math game the builder made filled the top-left
// ~60% of her screen; the rest was black. Why the human caught it: he looked at her screen. Why the logs did not: they
// said "built" and "bound"; nothing measured how much of the screen the game used. Why the lab missed it: the builder
// was told "a frame about 900×650 pixels", the only render asked whether a control was covered, and no model or test
// ever saw a passing game. Owner approval (2026-12-12): the builder gets one look at its own game, like an artist.
vi.setConfig({ testTimeout: 120_000 });
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const childId = "look-child";
const prediction = { expected_correct_min: 0.4, expected_correct_max: 0.8, confidence: 0.5, why: "Invented fixture." };
const message = (turn: string, model: string, calls: Array<{ name: string; input: unknown }>) => ({ id: turn, type: "message", role: "assistant", model, stop_reason: "tool_use", stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 }, content: calls.map((call, index) => ({ type: "tool_use", id: `${turn}-${index}`, ...call })) }) as never;
/** The intake Planner, recorded: two problems and a first board of one built game. */
const intakeSend = async (request: ToolLoopRequest, turn: number) => message(`intake-${turn}`, request.model, [
  { name: "record_items", input: { items: [{ id: "p1", problem: "6 ÷ 6 =", page_number: 1, answer: { kind: "number", value: 1 } }, { id: "p2", problem: "0 ÷ 4 =", page_number: 1, answer: { kind: "number", value: 0 } }], source_notes: [] } },
  { name: "add_stop", input: { title: "Cookie Plates", story: "Sharing cookies on plates", picture: "Plates of cookies", purpose: "Practice dividing by itself and zero", item_ids: ["p1", "p2"], check_first: false, prediction } },
  { name: "finish_intake", input: { title: "Division rules", theory: "Invented fixture theory." } },
]);

const SCRIPT = `<script>
const items = window.GAME_PARAMS.itemBindings; let i = 0;
const open = () => { document.getElementById("q").textContent = items[i].display; window.openItem(items[i].itemId, "Plate " + (i + 1)); window.reportStep("answer", items[i].display); };
open();
document.getElementById("box").onchange = event => { window.fireAttemptEvent({ target: items[i].itemId, attemptedValue: event.target.value });
  i += 1; if (i < items.length) open(); else window.sendNodeComplete({ completed: true }); };
function hint(id) { window.reportHint(id, "Share the cookies"); }
</script>`;
const page = (style: string, marker = "") => `<!doctype html><html><head><title>Cookie Plates</title><style>${style}</style></head><body><div id="app">${marker}<p id="q" style="font-size:48px"></p><input id="box" style="font-size:48px"></div>${SCRIPT}</body></html>`;
/** The game the owner saw: its own fixed 900×650 page inside her full-screen frame. */
const SMALL = page("html,body{margin:0;background:#123}body{width:900px;height:650px;overflow:hidden}#app{width:900px;height:650px}");
/** The same game filling the whole window. */
const FULL = page("html,body{margin:0;background:#123}#app{width:100vw;height:100vh}");
const REVISED = page("html,body{margin:0;background:#123}#app{width:100vw;height:100vh}", "<!-- revised-by-look -->");
const BROKEN_REVISION = REVISED.replace(/window\.openItem\(/g, "console.log(");

type Reply = string | Error;
/** A recorded builder that answers a build, a repair and a look with its own reply, keeping every request. */
function builder(replies: { build: Reply; repair?: Reply; look?: Reply }): { requests: any[]; kinds: string[]; client: SpellingGameClient } {
  const requests: any[] = [], kinds: string[] = [];
  const stream = (request: any) => {
    requests.push(request);
    const last = request.messages.at(-1).content;
    const kind = Array.isArray(last) && last.some((block: any) => block.type === "image") ? "look"
      : typeof last === "string" && last.startsWith("Sunny checked your game") ? "repair" : "build";
    kinds.push(kind);
    const reply = replies[kind as keyof typeof replies] ?? replies.build;
    return { finalMessage: async () => {
      if (reply instanceof Error) throw reply;
      return { content: [{ type: "text", text: reply }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: "end_turn" } as never;
    } };
  };
  return { requests, kinds, client: { messages: { stream } } };
}

/** An invented child with dated teaching notes and reading settings, and her intake built by the recorded builder. */
async function built(replies: Parameters<typeof builder>[0], env: { layout: "on" | "off"; look: "on" | "off" }) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-self-look-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("SUNNY_GAME_LAYOUT_CHECK", env.layout);
  vi.stubEnv("SUNNY_GAME_SELF_LOOK", env.look);
  seedSpellingLab(rootDir, ["night"], "", childId);
  const dir = resolveChildContextDir(childId, { rootDir });
  const profileFile = path.join(dir, "learning_profile.json");
  const profile = JSON.parse(fs.readFileSync(profileFile, "utf8"));
  profile.readingProfile = { ...profile.readingProfile, dyslexiaMode: true, fontSize: 40, wordsPerLine: 6, fontFamily: "Invented Sans" };
  profile.demographics = { ...profile.demographics, attentionSpan: "short" };
  fs.writeFileSync(profileFile, JSON.stringify(profile));
  fs.writeFileSync(path.join(dir, "teaching_notes.md"), "## 2026-12-01 Parent\nInvented note: she lights up when the answer flashes green right away.\n");
  const sourceFile = path.join(rootDir, "division.txt");
  fs.writeFileSync(sourceFile, "Division rules\n1. 6 ÷ 6 = ___\n2. 0 ÷ 4 = ___\n");
  const recorded = builder(replies);
  const logs: string[] = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
  vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
  const { homeworkId } = await runItemsIntake({ childId, sourceFile, rootDir, testDate: "2026-12-14" }, { send: intakeSend, draw: plainDraw, gameClient: recorded.client });
  const cycle = getLearningCycle(childId, homeworkId, { rootDir })!;
  const node = cycle.nodes.find(row => row.implementationType === "generated-game")!;
  const game = node.artifactBinding ? fs.readFileSync(path.join(dir, node.artifactBinding.localArtifactPath), "utf8") : "";
  return { ...recorded, rootDir, cycle, node, game, logs };
}

const textOf = (content: any): string => typeof content === "string" ? content : content.filter((block: any) => block.type === "text").map((block: any) => block.text).join("\n");

describe("GAME-01: the game builder sees its own game at her screen size", () => {
  it("asks for the whole window, not a fixed frame, and states no empty or false facts about her", async () => {
    const f = await built({ build: FULL }, { layout: "off", look: "off" });
    const ask = textOf(f.requests[0].messages[0].content);
    expect(ask).not.toMatch(/900×650/);
    expect(ask).toMatch(/100vw/);
    expect(ask).toMatch(/1470×923/);
    // The chart's empty defaults contradicted her records in the same prompt.
    expect(ask).not.toMatch(/"diagnoses": \[\]/);
    expect(ask).not.toMatch(/"iepActive": false/);
    const spelling = buildSpellingGameAsk({ cycle: f.cycle, node: { ...f.node, academicTarget: { ...f.node.academicTarget, targets: ["night"] } }, rootDir: f.rootDir });
    expect(spelling).not.toMatch(/900×650/);
    expect(spelling).toMatch(/100vw/);
    expect(buildMathGameAsk({ cycle: f.cycle, node: f.node, rootDir: f.rootDir })).toBe(ask);
  });

  it("sends a game that fills too little of her screen back through the repair round, measured at her kiosk size", async () => {
    const f = await built({ build: SMALL, repair: FULL }, { layout: "on", look: "off" });
    expect(f.kinds).toEqual(["build", "repair"]);
    expect(textOf(f.requests[1].messages.at(-1).content)).toMatch(/uses only \d+% of her 1470×923 screen/);
    expect(f.game).toContain("#app{width:100vw;height:100vh}");
    expect(f.node.notReadyReason).toBeUndefined();
  });

  it("publishes the game when a low fill survives the repair, and logs it", async () => {
    const f = await built({ build: SMALL, repair: SMALL }, { layout: "on", look: "off" });
    expect(f.kinds).toEqual(["build", "repair"]);
    expect(f.node.notReadyReason).toBeUndefined();
    expect(f.logs.some(line => line.includes("[layout] [still-covered]") && line.includes("uses only"))).toBe(true);
  });

  it("shows the builder its own game and who will play it, and keeps the game when it says it is ready", async () => {
    const f = await built({ build: FULL, look: "What I see: the plates fill the screen and the problem is big.\nKEEP" }, { layout: "on", look: "on" });
    expect(f.kinds).toEqual(["build", "look"]);
    const look = f.requests[1].messages.at(-1).content as any[];
    const image = look.find(block => block.type === "image");
    expect(image.source).toMatchObject({ type: "base64", media_type: "image/png" });
    expect(Buffer.from(image.source.data, "base64").subarray(1, 4).toString()).toBe("PNG");
    const brief = textOf(look);
    expect(brief).toMatch(/1470×923/);
    expect(brief).toMatch(/age 8/); expect(brief).toMatch(/grade 3/);
    expect(brief).toMatch(/attention span is short/i);
    expect(brief).toMatch(/40/); expect(brief).toMatch(/6 words per line/);
    expect(brief).toContain("Invented note: she lights up when the answer flashes green right away.");
    expect(brief).toMatch(/What I see/);
    // The look continues the builder's own conversation: its ask and its game come first.
    expect(f.requests[1].messages[0].content).toBe(f.requests[0].messages[0].content);
    expect(f.requests[1].messages[1]).toMatchObject({ role: "assistant" });
    expect(f.game).toContain("#app{width:100vw;height:100vh}");
    expect(f.game).not.toContain("revised-by-look");
    expect(f.logs.some(line => line.includes("🎮 [game-builder] [self-look] [accepted]") && line.includes("the plates fill the screen"))).toBe(true);
  });

  it("keeps the builder's revision when it passes the code checks", async () => {
    const f = await built({ build: FULL, look: `What I see: too many words above the plates.\n${REVISED}` }, { layout: "on", look: "on" });
    expect(f.kinds).toEqual(["build", "look"]);
    expect(f.game).toContain("revised-by-look");
    expect(f.game).toContain('<script src="/games/_contract.js"></script>');
    expect(f.logs.some(line => line.includes("[self-look] [revised]") && line.includes("too many words"))).toBe(true);
    // The look's tokens are part of what the game cost.
    expect(f.node.artifactBinding!.creativeProvenance).toMatchObject({ inputTokens: 20, outputTokens: 20 });
  });

  it("keeps the passing game when the look fails or its reply cannot be read", async () => {
    const failed = await built({ build: FULL, look: new Error("overloaded") }, { layout: "on", look: "on" });
    expect(failed.kinds).toEqual(["build", "look"]);
    expect(failed.node.notReadyReason).toBeUndefined();
    expect(failed.game).toContain("#app{width:100vw;height:100vh}");
    // A thrown request is recorded by the provider receipt as an uncertain outcome; the look gives up and keeps the game.
    expect(failed.logs.some(line => line.includes("[self-look] [kept-original]") && line.includes("reason=provider_outcome_uncertain"))).toBe(true);
    expect(failed.node.artifactBinding!.creativeProvenance).toMatchObject({ inputTokens: 10, outputTokens: 10 });
    const unreadable = await built({ build: FULL, look: "Looks lovely." }, { layout: "on", look: "on" });
    expect(unreadable.node.notReadyReason).toBeUndefined();
    expect(unreadable.logs.some(line => line.includes("[self-look] [kept-original]") && line.includes("unreadable"))).toBe(true);
  });

  it("looks once and revises at most once; a revision that breaks the contract is dropped", async () => {
    const f = await built({ build: FULL, look: `What I see: bigger plates.\n${BROKEN_REVISION}` }, { layout: "on", look: "on" });
    expect(f.kinds).toEqual(["build", "look"]);
    expect(f.game).not.toContain("revised-by-look");
    expect(f.node.notReadyReason).toBeUndefined();
    expect(f.logs.some(line => line.includes("[self-look] [kept-original]") && line.includes("openItem"))).toBe(true);
  });

  it("skips the look when it is switched off", async () => {
    const f = await built({ build: FULL }, { layout: "on", look: "off" });
    expect(f.kinds).toEqual(["build"]);
  });
});
