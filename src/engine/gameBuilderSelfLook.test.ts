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
import { buildMathGameAsk, buildSpellingGameAsk, gameLayoutCheck, type SpellingGameClient } from "./spellingGameBuilder";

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
/** The intake Planner, recorded: two problems and a first board of one built game (or two, one problem each). */
const intakeSend = (stops: 1 | 2) => async (request: ToolLoopRequest, turn: number) => message(`intake-${turn}`, request.model, [
  { name: "record_items", input: { items: [{ id: "p1", problem: "6 ÷ 6 =", page_number: 1, answer: { kind: "number", value: 1 } }, { id: "p2", problem: "0 ÷ 4 =", page_number: 1, answer: { kind: "number", value: 0 } }], source_notes: [] } },
  ...(stops === 1 ? [{ name: "add_stop", input: { title: "Cookie Plates", story: "Sharing cookies on plates", picture: "Plates of cookies", purpose: "Practice dividing by itself and zero", item_ids: ["p1", "p2"], check_first: false, prediction } }]
    : [{ name: "add_stop", input: { title: "Cookie Plates", story: "Sharing cookies on plates", picture: "Plates of cookies", purpose: "Practice dividing by itself", item_ids: ["p1"], check_first: false, prediction } },
      { name: "add_stop", input: { title: "Empty Plates", story: "No cookies to share", picture: "Empty plates", purpose: "Practice zero divided", item_ids: ["p2"], check_first: false, prediction } }]),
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
const page = (style: string, marker = "", script = SCRIPT) => `<!doctype html><html><head><title>Cookie Plates</title><style>${style}</style></head><body><div id="app">${marker}<p id="q" style="font-size:48px"></p><input id="box" style="font-size:48px"></div>${script}</body></html>`;
/** The game the owner saw: its own fixed 900×650 page, painted, inside her full-screen frame. */
const SMALL = page("html,body{margin:0;background:#111}body{width:900px;height:650px;overflow:hidden}#app{width:900px;height:650px;background:linear-gradient(#2a6,#164)}");
/** The same game painting the whole window. */
const FULL = page("html,body{margin:0;background:#111}#app{width:100vw;height:100vh;background:linear-gradient(#2a6,#164)}");
const REVISED = page("html,body{margin:0;background:#111}#app{width:100vw;height:100vh;background:linear-gradient(#2a6,#164)}", "<!-- revised-by-look -->");
const BROKEN_REVISION = REVISED.replace(/window\.openItem\(/g, "console.log(");
const WORSE_REVISION = SMALL.replace('<div id="app">', '<div id="app"><!-- revised-by-look -->');
/** A game that reports nothing, so code sends it back for its one repair. */
const SCRIPTLESS = page("", "", "");
/** A game that opens its first problem only after she taps Start. */
const WITH_START = page("html,body{margin:0;background:#111}#app{width:100vw;height:100vh;background:linear-gradient(#2a6,#164)}#start{position:fixed;inset:30% 30%;font-size:64px}",
  '<button id="start">Start</button>', SCRIPT.replace("\nopen();", '\ndocument.getElementById("start").onclick = event => { event.target.remove(); open(); };'));

type Reply = string | Error | { delayMs: number; text: string } | "never";
/** A recorded builder that answers a build, a repair and a look with its own reply, keeping every request.
 * "never" is a stream that never answers and never sends an event; `aborted` counts the streams Sunny aborted. */
function builder(replies: { build: Reply; repair?: Reply; look?: Reply }): { requests: any[]; kinds: string[]; aborted: string[]; client: SpellingGameClient } {
  const requests: any[] = [], kinds: string[] = [], aborted: string[] = [];
  const stream = (request: any) => {
    requests.push(request);
    const last = request.messages.at(-1).content;
    const kind = Array.isArray(last) && last.some((block: any) => block.type === "image") ? "look"
      : typeof last === "string" && last.startsWith("Sunny checked your game") ? "repair" : "build";
    kinds.push(kind);
    const reply = replies[kind as keyof typeof replies] ?? replies.build;
    const answer = (text: string) => ({ content: [{ type: "text", text }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: "end_turn" }) as never;
    return {
      abort: () => { aborted.push(kind); },
      on: () => undefined,
      finalMessage: async () => {
        if (reply === "never") return new Promise<never>(() => undefined);
        if (reply instanceof Error) throw reply;
        if (typeof reply === "object") return new Promise(resolve => setTimeout(() => resolve(answer(reply.text)), reply.delayMs));
        return answer(reply);
      },
    };
  };
  return { requests, kinds, aborted, client: { messages: { stream } } as SpellingGameClient };
}

/** An invented child with dated teaching notes and reading settings, and her intake built by the recorded builder. */
async function built(replies: Parameters<typeof builder>[0], env: { layout: "on" | "off"; look: "on" | "off"; stops?: 1 | 2; vars?: Record<string, string> }) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-self-look-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("SUNNY_GAME_LAYOUT_CHECK", env.layout);
  vi.stubEnv("SUNNY_GAME_SELF_LOOK", env.look);
  for (const [name, value] of Object.entries(env.vars ?? {})) vi.stubEnv(name, value);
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
  const { homeworkId } = await runItemsIntake({ childId, sourceFile, rootDir, testDate: "2026-12-14" }, { send: intakeSend(env.stops ?? 1), draw: plainDraw, gameClient: recorded.client });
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
    // FREE-01: the screen is a fact; how to size the page is the builder's (the fill check still measures it).
    expect(ask).toMatch(/It fills the whole window/);
    expect(ask).not.toMatch(/viewport units/);
    expect(ask).toMatch(/1470×923/);
    // The chart's empty defaults contradicted her records in the same prompt.
    expect(ask).not.toMatch(/"diagnoses": \[\]/);
    expect(ask).not.toMatch(/"iepActive": false/);
    const spelling = buildSpellingGameAsk({ cycle: f.cycle, node: { ...f.node, academicTarget: { ...f.node.academicTarget, targets: ["night"] } }, rootDir: f.rootDir });
    expect(spelling).not.toMatch(/900×650/);
    expect(spelling).toMatch(/It fills the whole window/);
    expect(buildMathGameAsk({ cycle: f.cycle, node: f.node, rootDir: f.rootDir })).toBe(ask);
  });

  it("sends a game that fills too little of her screen back through the repair round, measured at her kiosk size", async () => {
    const f = await built({ build: SMALL, repair: FULL }, { layout: "on", look: "off" });
    expect(f.kinds).toEqual(["build", "repair"]);
    expect(textOf(f.requests[1].messages.at(-1).content)).toMatch(/uses only \d+% of her 1470×923 screen/);
    expect(f.game).toContain("#app{width:100vw;height:100vh;background");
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
    expect(f.game).toContain("#app{width:100vw;height:100vh;background");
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
    expect(failed.game).toContain("#app{width:100vw;height:100vh;background");
    // A thrown request is recorded by the provider receipt as an uncertain outcome; the look gives up and keeps the game.
    expect(failed.logs.some(line => line.includes("[self-look] [kept-original]") && line.includes("reason=outcome_uncertain: overloaded"))).toBe(true);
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

// PR #91 review (2026-12-12): the fill probe counted <body> and plain containers, so a centred 900×650 stage inside a
// full-height body read as 100%; and a painted start screen must not read as empty.
describe("GAME-01: the screen-fill measure counts what is painted", () => {
  const shell = (style: string, body: string) => `<!doctype html><html><head><style>${style}</style></head><body>${body}</body></html>`;
  const fillOf = async (html: string) => {
    vi.stubEnv("SUNNY_GAME_LAYOUT_CHECK", "on");
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    return (await gameLayoutCheck(html)).fill!;
  };
  it("sees a centred 900×650 stage in a full-height body as about 43% of her screen", async () => {
    const fill = await fillOf(shell("body{margin:0;min-height:100vh;display:grid;place-items:center;background:#111}#stage{width:900px;height:650px;background:#246}",
      '<div id="wrap"><div id="stage"><p>6 ÷ 6 = ?</p></div></div>'));
    expect(fill).toBeGreaterThan(0.38); expect(fill).toBeLessThan(0.48);
  });
  it("sees a painted start screen (a gradient page, a title and Start) as the whole screen", async () => {
    expect(await fillOf(shell("body{margin:0;min-height:100vh;background:linear-gradient(#a3e,#36f)}h1{text-align:center}", "<h1>Cookie Plates</h1><button>Start</button>"))).toBeGreaterThan(0.95);
  });
  it("sees a full-screen canvas as the whole screen", async () => {
    expect(await fillOf(shell("body{margin:0;background:#000}canvas{display:block;width:100vw;height:100vh}", "<canvas></canvas>"))).toBeGreaterThan(0.95);
  });
});

describe("GAME-01 review guards: the look never makes her game worse or her wait longer than its bound", () => {
  it("keeps the passing game when the revision fills less of her screen", async () => {
    const f = await built({ build: FULL, look: `What I see: a smaller stage reads better.\n${WORSE_REVISION}` }, { layout: "on", look: "on" });
    expect(f.kinds).toEqual(["build", "look"]);
    expect(f.game).not.toContain("revised-by-look");
    expect(f.logs.some(line => line.includes("[self-look] [kept-original]") && line.includes("revision_layout_worse"))).toBe(true);
  });

  it("aborts a look that runs past its time, records its cost as uncertain, keeps the game and publishes the board", async () => {
    const f = await built({ build: FULL, look: "never" }, { layout: "on", look: "on", vars: { SUNNY_GAME_LOOK_TIMEOUT_MS: "50" } });
    expect(f.kinds).toEqual(["build", "look"]);
    expect(f.aborted).toEqual(["look"]);
    expect(f.node.notReadyReason).toBeUndefined();
    expect(f.game).toContain("#app{width:100vw;height:100vh;background");
    expect(f.logs.some(line => line.includes("[self-look] [kept-original]") && line.includes("timeout"))).toBe(true);
    expect(f.logs.some(line => line.includes("[self-look] [cost-uncertain]"))).toBe(true);
  });

  // Found 2026-12-15, fixed 2026-12-21: only the look had a limit. A build or repair whose stream hung held its stop in
  // "generating" for good, so the child's next board never arrived and nothing was logged or retried. No human or lab
  // caught it: recorded builders always answer, and a hang writes no line. A hung build is now a failed stop that
  // rebuilds itself once, and the board still publishes.
  it.each([["build", { build: "never" as const }], ["repair", { build: SCRIPTLESS, repair: "never" as const }]])("aborts a %s that never ends, so it cannot hold her board", async (kind, replies) => {
    const f = await built(replies, { layout: "off", look: "off", vars: { SUNNY_GAME_BUILD_TIMEOUT_MS: "50" } });
    expect(new Set(f.aborted)).toEqual(new Set([kind]));
    expect(f.aborted.length).toBeLessThanOrEqual(2); // the build and its one automatic rebuild
    expect(f.node.notReadyReason).toMatch(/provider_outcome_uncertain.*timeout_after_50ms/);
    expect(f.logs.some(line => line.includes("[game-builder] [build] [aborted]") && line.includes("timeout_after_50ms"))).toBe(true);
  }, 20_000);

  it("lets a build think in silence past the look's quiet limit", async () => {
    const f = await built({ build: { delayMs: 400, text: FULL } }, { layout: "off", look: "off", vars: { SUNNY_GAME_LOOK_STALL_MS: "50" } });
    expect([f.aborted, f.node.notReadyReason]).toEqual([[], undefined]);
  }, 20_000);

  it("aborts a look whose stream goes quiet", async () => {
    const f = await built({ build: FULL, look: "never" }, { layout: "on", look: "on", vars: { SUNNY_GAME_LOOK_STALL_MS: "50" } });
    expect(f.aborted).toEqual(["look"]);
    expect(f.logs.some(line => line.includes("[self-look] [kept-original]") && line.includes("stalled"))).toBe(true);
  });

  it("taps Start to reach her first problem and shows the builder both screens", async () => {
    const f = await built({ build: WITH_START, look: "What I see: a big Start, then the problem.\nKEEP" }, { layout: "on", look: "on" });
    const look = f.requests[1].messages.at(-1).content as any[];
    expect(look.filter(block => block.type === "image")).toHaveLength(2);
    expect(textOf(look)).toMatch(/her first problem/);
  });

  // SPEED-01: her games now build side by side, so their looks can overlap; each look reserves its time from the
  // board's budget before it starts, so two looks never both spend the same remaining time.
  it("spends at most the board's look budget, even when two looks would overlap; later stops keep their passing game unseen", async () => {
    const f = await built({ build: FULL, look: { delayMs: 3000, text: "What I see: fine.\nKEEP" } }, { layout: "on", look: "on", stops: 2, vars: { SUNNY_GAME_LOOK_BOARD_BUDGET_MS: "2000" } });
    expect(f.kinds).toEqual(["build", "build", "look"]);
    expect(f.logs.some(line => line.includes("[self-look] [skipped]") && line.includes("reason=board_budget"))).toBe(true);
    expect(f.cycle.nodes.filter(node => node.implementationType === "generated-game").every(node => !node.notReadyReason && node.artifactBinding)).toBe(true);
  });
});

// GAME-02, human-caught 2026-12-16 (the owner, looking at the kiosk while a child played): a spelling game's Go button
// and the row of letters she had typed sat below the bottom of her 923-pixel screen, and the page could not scroll. She
// could not see her own letters, retyped whole words onto the leftovers, and every try was scored wrong.
// Why the human caught it: he looked at her screen and she said it was hard to see. Why the logs did not: the layout
// check said covered=0 fill=100% and the builder's look said skipped reason=spelling. Why the lab missed it: the
// coverage probe dropped controls that were wholly off the screen, it ran only on the first screen (a Start page), not
// on her first problem, and spelling games never got the builder's look although their problem screenshot was saved.
describe("GAME-02: nothing she needs sits off her screen, and spelling games get the builder's look", () => {
  const shell = (style: string, body: string, script = "") => `<!doctype html><html><head><style>${style}</style></head><body data-sunny-no-help>${body}${script}</body></html>`;
  const layoutOf = async (html: string, params: Record<string, string> = {}) => {
    vi.stubEnv("SUNNY_GAME_LAYOUT_CHECK", "on");
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const shotDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-offscreen-")); roots.push(shotDir);
    return gameLayoutCheck(html, { params, shotDir });
  };
  const FULL_PAGE = "html,body{margin:0;height:100vh;overflow:hidden;background:linear-gradient(#a3e,#36f)}";

  it("flags a button below the bottom of her screen", async () => {
    const check = await layoutOf(shell(FULL_PAGE, '<p>Type the word</p><button style="position:absolute;top:1030px;left:600px;width:200px;height:60px">Go</button>'));
    expect(check.problems.some(row => row.includes('"Go"') && /off|below/.test(row))).toBe(true);
  }, 60_000);

  it("checks her first problem screen, not only the Start page", async () => {
    // Start fits; the problem it opens puts Go below the screen, as Little Word Keys did.
    const open = `<script>document.getElementById("start").onclick = () => { document.getElementById("intro").remove();
      document.getElementById("play").style.display = "block"; window.openSpellingItem("night", "Door 1"); };</script>`;
    const check = await layoutOf(shell(FULL_PAGE, '<div id="intro"><button id="start" style="width:50vw;height:40vh">Start</button></div>'
      + '<div id="play" style="display:none"><div style="height:1000px">key</div><button id="go" style="width:200px;height:60px">Go</button></div>', open), { words: "night" });
    expect(check.screenshots).toHaveLength(2);
    expect(check.problems.some(row => row.includes('"Go"'))).toBe(true);
  }, 60_000);

  it("sees her typed letters below the bottom of a page that cannot scroll, though they are not a control", async () => {
    const check = await layoutOf(shell(FULL_PAGE, '<div style="height:900px">key</div><div style="font-size:64px;color:#fff">n i g</div>'));
    expect(check.problems.some(row => /px below the bottom/.test(row) && /cannot scroll/.test(row))).toBe(true);
  }, 60_000);

  it("does not call content below the bottom unreachable when she can scroll to it", async () => {
    const check = await layoutOf(shell("html,body{margin:0;background:linear-gradient(#a3e,#36f)}", '<div style="height:900px">key</div><div style="font-size:64px;color:#fff">n i g</div>'));
    expect(check.problems.some(row => /cannot scroll/.test(row))).toBe(false);
  }, 60_000);

  it("does not flag a game that fits her screen", async () => {
    const check = await layoutOf(shell(FULL_PAGE, '<p>Type the word</p><button style="position:absolute;bottom:40px;left:600px;width:200px;height:60px">Go</button>'));
    expect(check.problems).toEqual([]);
  }, 60_000);

  it("gives a spelling game the builder's one look", async () => {
    const SPELLING = shell("html,body{margin:0;height:100vh;background:linear-gradient(#2a6,#164)}", '<input id="box" style="font-size:48px"><button id="go">Go</button>',
      `<script>window.openSpellingItem("night", "Door 1"); window.reportStep("type", "Type the word");
      document.getElementById("go").onclick = () => { window.fireAttemptEvent({ domain: "spelling", target: "night", attemptedValue: document.getElementById("box").value, correct: true }); window.sendNodeComplete({ completed: true }); };</script>`);
    const math = await built({ build: FULL }, { layout: "off", look: "off" });
    const recorded = builder({ build: SPELLING, look: "What I see: one word box and a big Go.\nKEEP" });
    vi.stubEnv("SUNNY_GAME_LAYOUT_CHECK", "on");
    vi.stubEnv("SUNNY_GAME_SELF_LOOK", "on");
    const { prepareGeneratedSpellingGame } = await import("./spellingGameBuilder");
    const cycle = { ...math.cycle, domain: "spelling" } as typeof math.cycle;
    const node = { ...math.node, artifactBinding: null, academicTarget: { ...math.node.academicTarget, targets: ["night"] } } as typeof math.node;
    await prepareGeneratedSpellingGame({ cycle: { ...cycle, nodes: cycle.nodes.map(row => row.nodeId === node.nodeId ? node : row) }, node, client: recorded.client,
      draftDir: fs.mkdtempSync(path.join(math.rootDir, "draft-")) }, { rootDir: math.rootDir })
      // The fixture's stop already holds the math game, so binding refuses; the look is decided before binding.
      .catch((error: Error) => expect(error.message).toContain("spelling_game_stop_changed"));
    expect(recorded.kinds).toEqual(["build", "look"]);
    expect(math.logs.some(line => line.includes("[self-look] [skipped]") && line.includes("reason=spelling"))).toBe(false);
  });
});
