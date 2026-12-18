import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { plainDraw } from "../scripts/fixtures/successorToolConversation";
import { runItemsIntake } from "../scripts/itemsIntake";
import { resolveChildContextDir } from "../utils/contextRoot";
import { acquireMathGenerationLease, releaseMathGenerationLease } from "./adaptiveMathDiscovery";
import { getLearningCycle, transitionLearningCycle } from "./learningCycleRepository";
import type { ToolLoopRequest } from "./plannerToolLoop";
import type { SpellingGameClient } from "./spellingGameBuilder";

// GAME-02 follow-up, owner 2026-12-17: a game already bound to a stop on her current board (it ran off her screen)
// needs one owner-approved rebuild through the fixed builder, without losing what she already did on that stop. There
// was no path: the cut-off-stop rebuild refused any stop that already had a game (`already_bound`).
vi.setConfig({ testTimeout: 120_000 });
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const childId = "rebuild-child";
const prediction = { expected_correct_min: 0.4, expected_correct_max: 0.8, confidence: 0.5, why: "Invented fixture." };
const message = (turn: string, model: string, calls: Array<{ name: string; input: unknown }>) => ({ id: turn, type: "message", role: "assistant", model, stop_reason: "tool_use", stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 }, content: calls.map((call, index) => ({ type: "tool_use", id: `${turn}-${index}`, ...call })) }) as never;
const intakeSend = async (request: ToolLoopRequest, turn: number) => message(`intake-${turn}`, request.model, [
  { name: "record_items", input: { items: [{ id: "p1", problem: "6 ÷ 6 =", page_number: 1, answer: { kind: "number", value: 1 } }, { id: "p2", problem: "0 ÷ 4 =", page_number: 1, answer: { kind: "number", value: 0 } }], source_notes: [] } },
  { name: "add_stop", input: { title: "Cookie Plates", story: "Sharing cookies", picture: "Plates of cookies", purpose: "Practice dividing", item_ids: ["p1", "p2"], check_first: false, prediction } },
  { name: "finish_intake", input: { title: "Division rules", theory: "Invented fixture theory." } },
]);
const game = (marker: string) => `<!doctype html><html><head><style>html,body{margin:0}#app{width:100vw;height:100vh;background:linear-gradient(#2a6,#164)}</style></head><body><div id="app">${marker}<p id="q"></p><input id="box"></div><script>
const items = window.GAME_PARAMS.itemBindings; let i = 0;
const open = () => { document.getElementById("q").textContent = items[i].display; window.openItem(items[i].itemId, "Plate " + (i + 1)); window.reportStep("answer", items[i].display); };
open();
document.getElementById("box").onchange = event => { window.fireAttemptEvent({ target: items[i].itemId, attemptedValue: event.target.value });
  i += 1; if (i < items.length) open(); else window.sendNodeComplete({ completed: true }); };
function hint(id) { window.reportHint(id, "Share the cookies"); }
</script></body></html>`;

function recordedBuilder(html: string) {
  const calls: string[] = [];
  const client = { messages: { stream: () => { calls.push("build"); return { on: () => undefined, abort: () => undefined,
    finalMessage: async () => ({ content: [{ type: "text", text: html }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: "end_turn" }) }; } } } as unknown as SpellingGameClient;
  return { calls, client };
}

async function boardWithBoundGame() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-rebuild-bound-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("SUNNY_GAME_LAYOUT_CHECK", "off");
  vi.stubEnv("SUNNY_GAME_SELF_LOOK", "off");
  seedSpellingLab(rootDir, ["night"], "", childId);
  const sourceFile = path.join(rootDir, "division.txt");
  fs.writeFileSync(sourceFile, "Division rules\n1. 6 ÷ 6 = ___\n2. 0 ÷ 4 = ___\n");
  const logs: string[] = [];
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
  const first = recordedBuilder(game("<!-- first -->"));
  const { homeworkId } = await runItemsIntake({ childId, sourceFile, rootDir, testDate: "2026-12-14" }, { send: intakeSend, draw: plainDraw, gameClient: first.client });
  let cycle = getLearningCycle(childId, homeworkId, { rootDir })!;
  const node = cycle.nodes.find(row => row.implementationType === "generated-game" && row.artifactBinding)!;
  // She answered one problem on it before the owner saw the game was broken.
  cycle = transitionLearningCycle(childId, homeworkId, cycle.revision, { type: "instrument_observed", nodeId: node.nodeId, completed: false, observations: [],
    academicEvidence: [{ evidenceId: "invented-attempt-1", summary: "Invented attempt on the broken game" }], engagementEvidence: [], companionObservations: [] }, { rootDir });
  const draftDir = path.join(resolveChildContextDir(childId, { rootDir }), "homework", "games");
  const { rebuildBoundGameStop } = await import("./canonicalProgressionGenerator");
  const run = (extra: Partial<Parameters<typeof rebuildBoundGameStop>[0]> = {}, html = game("<!-- rebuilt -->")) => {
    const next = recordedBuilder(html);
    return { builder: next, result: rebuildBoundGameStop({ childId, homeworkId, nodeId: node.nodeId, reason: "Its Go button sat below her screen", client: next.client, ...extra }, { rootDir }) };
  };
  return { rootDir, homeworkId, node, cycle, logs, draftDir, run, read: () => getLearningCycle(childId, homeworkId, { rootDir })! };
}

const receiptFiles = (dir: string): string[] => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.parentPath.includes("provider-receipts")).map(entry => path.join(entry.parentPath, entry.name));

describe("GAME-02: an owner can rebuild one stop whose game is already bound", () => {
  it("rebuilds the stop once: records the owner's request and approval, calls the builder once, and keeps her attempts", async () => {
    const f = await boardWithBoundGame();
    const before = f.read();
    const { builder, result } = f.run();
    const out = await result;
    expect(out.rebuilt).toBe(true);
    expect(builder.calls).toEqual(["build"]);
    const after = f.read();
    const rows = after.decisionHistory.slice(before.decisionHistory.length);
    expect(rows.map(row => row.eventType)).toEqual(["artifact_generation_attention_required", "not_ready_paid_retry_authorized", "artifact_bound"]);
    expect(rows[0].reason).toBe("owner_rebuild_requested: Its Go button sat below her screen");
    const stop = after.nodes.find(row => row.nodeId === f.node.nodeId)!;
    expect(stop.notReadyReason).toBeUndefined();
    expect(fs.readFileSync(path.join(resolveChildContextDir(childId, { rootDir: f.rootDir }), stop.artifactBinding!.localArtifactPath), "utf8")).toContain("<!-- rebuilt -->");
    // Her attempts on the old game stay in her record.
    expect(after.nodes.find(row => row.nodeId === f.node.nodeId)!.evidenceIds).toEqual(before.nodes.find(row => row.nodeId === f.node.nodeId)!.evidenceIds);
    expect(after.observations).toEqual(before.observations);
    expect(after.evidence ?? []).toEqual(before.evidence ?? []);
    expect(f.logs.some(line => line.includes("🎮 [board] [rebuild-bound-game] [rebuilt]"))).toBe(true);
  });

  it("sets the old build's receipts aside, never deleting them, so the builder cannot replay the broken game", async () => {
    const f = await boardWithBoundGame();
    const old = receiptFiles(f.draftDir).filter(file => !file.includes(`${path.sep}superseded${path.sep}`));
    expect(old.length).toBeGreaterThan(0);
    const out = await f.run().result;
    expect(out.setAside.length).toBeGreaterThan(0);
    for (const file of out.setAside) expect(fs.existsSync(file)).toBe(true);
    expect(out.setAside.every(file => file.includes(`${path.sep}superseded${path.sep}`))).toBe(true);
  });

  it("refuses a second rebuild of the same stop while it has its rebuilt game", async () => {
    const f = await boardWithBoundGame();
    await f.run().result;
    const again = f.run();
    await expect(again.result).rejects.toThrow(/already_rebuilt_once/);
    expect(again.builder.calls).toEqual([]);
  });

  it("leaves a stop whose rebuild failed Not ready, so her board passes it, and lets the owner run it once more", async () => {
    const f = await boardWithBoundGame();
    const failed = await f.run({}, "<!doctype html><html><body>no contract calls</body></html>").result;
    expect(failed.rebuilt).toBe(false);
    const stop = f.read().nodes.find(row => row.nodeId === f.node.nodeId)!;
    expect(stop.artifactBinding).toBeNull();
    expect(stop.notReadyReason).toMatch(/^successor_node_failed:/);
    expect((await f.run().result).rebuilt).toBe(true);
  });

  it("dry run says what it would do and touches nothing", async () => {
    const f = await boardWithBoundGame();
    const before = f.read();
    const receiptsBefore = receiptFiles(f.draftDir);
    const { builder, result } = f.run({ dryRun: true });
    const out = await result;
    expect(out.rebuilt).toBe(false);
    expect(builder.calls).toEqual([]);
    expect(f.read().revision).toBe(before.revision);
    expect(receiptFiles(f.draftDir)).toEqual(receiptsBefore);
    expect(f.logs.some(line => line.includes("🎮 [board] [rebuild-bound-game] [dry-run]"))).toBe(true);
  });

  it("refuses a stop that is not a built game, or not on her current board", async () => {
    const f = await boardWithBoundGame();
    const file = path.join(resolveChildContextDir(childId, { rootDir: f.rootDir }), "homework", "cycles", `${f.homeworkId}.json`);
    const original = fs.readFileSync(file, "utf8");
    const rewrite = (change: (cycle: any) => void) => { const cycle = JSON.parse(original); change(cycle); fs.writeFileSync(file, JSON.stringify(cycle)); };
    const { rebuildBoundGameStop } = await import("./canonicalProgressionGenerator");
    const ask = (nodeId = f.node.nodeId) => rebuildBoundGameStop({ childId, homeworkId: f.homeworkId, nodeId, reason: "test" }, { rootDir: f.rootDir });
    rewrite(cycle => { cycle.nodes.find((row: any) => row.nodeId === f.node.nodeId).implementationType = "word-builder"; });
    await expect(ask()).rejects.toThrow(/not_a_built_game/);
    rewrite(cycle => { const board = cycle.boards.at(-1); board.nodeIds = board.nodeIds.filter((id: string) => id !== f.node.nodeId); });
    await expect(ask()).rejects.toThrow(/not_on_current_board/);
    fs.writeFileSync(file, original);
    await expect(ask("no-such-stop")).rejects.toThrow(/no_such_node/);
    expect(f.read().revision).toBe(f.cycle.revision);
  });

  it("refuses while a build holds the lease, or while her session is running, and changes nothing", async () => {
    const f = await boardWithBoundGame();
    const lease = acquireMathGenerationLease({ rootDir: f.rootDir, childId, homeworkId: f.homeworkId });
    try {
      const busy = f.run();
      await expect(busy.result).rejects.toThrow(/another_build_is_running/);
      expect(busy.builder.calls).toEqual([]);
    } finally {
      releaseMathGenerationLease({ rootDir: f.rootDir, childId, homeworkId: f.homeworkId, token: lease.token! });
    }
    const live = f.run({ sessionRunning: () => "invented-session-1" });
    await expect(live.result).rejects.toThrow(/session_running/);
    expect(live.builder.calls).toEqual([]);
    expect(f.read().revision).toBe(f.cycle.revision);
  });

  it("the operator command sees her session as running when it has not ended and recorded something in the last hour", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-rebuild-sessions-")); roots.push(root);
    const folder = (name: string, startedAt: string, ended: boolean) => {
      const dir = path.join(root, "2026", "12", name); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "metadata.json"), JSON.stringify({ sessionId: name, startedAt, chartChildId: childId }));
      if (ended) fs.writeFileSync(path.join(dir, "summary.md"), `endedAt: ${startedAt}\n`);
    };
    const now = Date.parse("2026-12-17T18:00:00Z");
    folder("a-ended", "2026-12-17T17:50:00Z", true);
    folder("b-old", "2026-12-17T10:00:00Z", false);
    const { runningSession } = await import("../scripts/retryCutOffStop");
    expect(runningSession(childId, root, now)).toBeUndefined();
    folder("c-live", "2026-12-17T17:40:00Z", false);
    expect(runningSession(childId, root, now)).toBe("c-live");
    expect(runningSession("another-child", root, now)).toBeUndefined();
  });
});
