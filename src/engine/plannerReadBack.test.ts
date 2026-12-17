import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { plainDraw } from "../scripts/fixtures/successorToolConversation";
import { runItemsIntake } from "../scripts/itemsIntake";
import { resolveChildContextDir } from "../utils/contextRoot";
import { getLearningCycle } from "./learningCycleRepository";
import { boardWording } from "./boardWording";
import * as canvas from "./adventureBoardCanvas";
import { prepareSuccessorBoard } from "./canonicalProgressionGenerator";
import { FROZEN_RECORD_SECTIONS, LIVE_RECORD_SECTIONS } from "../profiles/childEvidence";
import * as runtime from "./learningCycleRuntime";
import type { ToolLoopRequest } from "./plannerToolLoop";
import { plannerCanSee, readDoorRequest } from "../scripts/fixtures/plannerDoorRequest";
import type { SpellingGameClient } from "./spellingGameBuilder";

// The Planner's thinking loop (docs/specs/child-knowledge-store.md stages 1-2; owner + Saori 2026-11-22). Human-caught:
// both parents saw in five minutes that Ila does not have the rounding concept ("I don't understand the concept",
// 23:23 UTC); the Planner drilled the rule. Why the logs did not show it: every decision logged a status and a reason,
// never a belief about her thinking graded against what happened. Why the lab missed it: no lab question checked that
// her words reach the Planner or that a decision reads its last theory back.
vi.setConfig({ testTimeout: 60_000 });
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const childId = "lab-child";
const message = (turn: string, model: string, calls: Array<{ name: string; input: unknown }>) => ({ id: turn, type: "message", role: "assistant", model, stop_reason: "tool_use", stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 }, content: calls.map((call, index) => ({ type: "tool_use", id: `${turn}-${index}`, ...call })) }) as never;
const round = (id: string, problem: string, value: number) => ({ id, problem, page_number: 1, answer: { kind: "number", value } });
const prediction = { expected_correct_min: 0.4, expected_correct_max: 0.8, confidence: 0.5, why: "Rounding is new." };
const intakeSend = async (request: ToolLoopRequest, turn: number) => message(`intake-${turn}`, request.model, [
  { name: "record_items", input: { items: [round("r1", "Round 652 to the nearest hundred.", 700), round("r2", "Round 247 to the nearest hundred.", 200), round("r3", "Round 143 to the nearest hundred.", 100)], source_notes: [] } },
  { name: "add_stop", input: { title: "Fuji Check", story: "Snow on Fuji", picture: "A mountain", purpose: "See what she knows first", item_ids: ["r1", "r2"], check_first: true, prediction } },
  { name: "add_stop", input: { title: "Stay or Roll", story: "Snowballs roll", picture: "A snowball", purpose: "Practice rounding", item_ids: ["r3"], check_first: false, prediction } },
  { name: "finish_intake", input: { title: "Rounding to hundreds", theory: "She rounds by the peek digit when reminded." } },
]);
const GOOD = `<!doctype html><html><head><title>Game</title></head><body><p id="q"></p><input id="box"><script>
const items = window.GAME_PARAMS.itemBindings; let i = 0;
const open = () => { document.getElementById("q").textContent = items[i].display; window.openItem(items[i].itemId, "Camp " + (i + 1)); };
open();
document.getElementById("box").onchange = event => { window.fireAttemptEvent({ target: items[i].itemId, attemptedValue: event.target.value });
  i += 1; if (i < items.length) open(); else { window.reportStep("done", "All answered."); window.sendNodeComplete({ completed: true }); } };
function hint(id) { window.reportHint(id, "Peek"); }
</script></body></html>`;
const builder: SpellingGameClient = { messages: { stream: () => ({ finalMessage: async () => ({ content: [{ type: "text", text: GOOD }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: "end_turn" }) as never }) } } as never;

/** Ila's shape: 652 → "60", 247 → "300" on her own, 143 → "200", and "I don't understand the concept" to Elli. */
async function ilaShapedRounding() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-readback-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "charts")); // Part 5b: companion talk is read from her chart
  vi.stubGlobal("fetch", () => { throw Error("lab_forbids_network"); });
  seedSpellingLab(rootDir, ["night"], "", childId);
  const sourceFile = path.join(rootDir, "rounding.txt");
  fs.writeFileSync(sourceFile, "Rounding\n1. Round 652\n2. Round 247\n3. Round 143\n");
  const opts = { rootDir };
  const { homeworkId } = await runItemsIntake({ childId, sourceFile, rootDir, testDate: "2026-11-30" }, { send: intakeSend, draw: plainDraw, gameClient: builder });
  const [check, practice] = getLearningCycle(childId, homeworkId, opts)!.nodes;
  runtime.recordCanonicalNodeCompletion({ childId, homeworkId, sessionId: "kiosk-1", nodeId: check!.nodeId, result: { completed: true, accuracy: 0, timeSpent_ms: 1000,
    targetResults: [{ target: "r1", correct: false, attemptedValue: "60" }, { target: "r2", correct: false, attemptedValue: "300" }] as never } }, opts);
  runtime.recordCanonicalNodeCompletion({ childId, homeworkId, sessionId: "kiosk-1", nodeId: practice!.nodeId, result: { completed: true, accuracy: 0, timeSpent_ms: 1000,
    targetResults: [{ target: "r3", correct: false, attemptedValue: "200" }] as never } }, opts);
  const now = new Date().toISOString();
  const words = path.join(resolveChildContextDir(childId, opts), "companion_interactions");
  fs.mkdirSync(words, { recursive: true });
  fs.writeFileSync(path.join(words, `${now.slice(0, 10)}.ndjson`), JSON.stringify({ id: "ci-concept", childId, callSource: "activity_help", questionText: "I don't understand the concept.", createdAt: now }) + "\n");
  return { opts, homeworkId };
}

/** The next-board Planner as a robot: its decide input is given per test; it always builds a one-step board. It calls
 * through the four tools and looks up her history ids first, as the model does (REL-01). */
function robot(decideInput: (request: any) => Record<string, unknown>) {
  const requests: any[] = [];
  const stream = vi.fn((request: any) => {
    requests.push(structuredClone(request));
    const conv = readDoorRequest(request);
    const none = conv.properties("add_step")?.encounter ? { encounter: "none" } : {};
    const send = (calls: Array<{ name: string; input: unknown }>) => message(`next-${requests.length}`, request.model, calls.map(call => conv.call(call.name, call.input)));
    const reply = () => {
      const looks = conv.lookFirst();
      if (looks.length) return message(`next-${requests.length}`, request.model, looks);
      if (conv.turn === 0) return send([
        { name: "decide", input: decideInput(request) },
        { name: "add_step", input: { built_in: "generated-game", problems: ["r1", "r3"], title: "Two Houses", purpose: "Tell her two explanations apart.", story: "Snowballs choose a house.", picture: "Two houses", check_first: false, focus: "which whole hundred is nearer", ...none } },
      ]);
      const answers = conv.results;
      if (answers.some(row => row?.board_as_served)) return send([{ name: "finish_board", input: { title: "Two Houses", endpoint_label: "Finish", single_path_reason: "One path." } }]);
      const ids = answers.filter(row => row?.step_id).map(row => row.step_id as string);
      return send([
        { name: "set_order", input: { opening: ids, closing: [] } },
        { name: "finish_board", input: { title: "Two Houses", endpoint_label: "Finish", single_path_reason: "One path." } },
      ]);
    };
    return { finalMessage: async () => reply() };
  });
  return { requests, client: { messages: { stream } } as never };
}

const baseDecision = (request: any) => ({ status: "revised", reason: "Every rounding answer missed.", progression_action: "generate_support", preserve: [], change: ["Meaning first."], test_next: ["r2 on her own"], next_evidence_required: ["r2 on her own"],
  prediction_evaluation_ids: readDoorRequest(request).offered("decide", "prediction_evaluation_ids").slice(0, 1), revised_hypothesis: "",
  experiment: { trying: "Two houses: is 247 nearer 200 or 300, before any digits.", why: "60, 300, 200 on her own.", conclusion_on_last: "First experiment.", experience_bet: { plays_every_stop: 0.7, comes_back: 0.6, why: "She finished her last boards." } },
  school_test_forecast: { min: 0.3, max: 0.6, why: "Every rounding answer missed." } });

describe("the Planner sees her evidence and writes its experiment before each board", () => {
  it("B1: her words, help-dependence and her actual wrong answers reach the next-board question, with ids to cite", async () => {
    const f = await ilaShapedRounding();
    const planner = robot(baseDecision);
    await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId: f.homeworkId, client: planner.client, draw: plainDraw }, f.opts);
    const prompt = plannerCanSee(planner.requests[0], f.opts.rootDir);
    expect(prompt).toContain(`[said:ci-concept]`);
    expect(prompt).toContain(`"I don't understand the concept."`);
    expect(prompt).toMatch(/"Round 652 to the nearest hundred\." → "60" \(on her own\) \[ans-[0-9a-f]{8}\]/);
    expect(prompt).toContain(`"Round 247 to the nearest hundred." → "300" (on her own)`);
  });

  it("B2: the question asks for the experiment, never a self-graded read-back, and saves it with the decision (owner 2026-11-24)", async () => {
    const f = await ilaShapedRounding();
    const planner = robot(baseDecision);
    await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId: f.homeworkId, client: planner.client, draw: plainDraw }, f.opts);
    const prompt = plannerCanSee(planner.requests[0], f.opts.rootDir);
    expect(prompt).toContain("Your experiments, and what reality said");
    expect(prompt).not.toContain("Your theory going into this board");
    const decide = readDoorRequest(planner.requests[0]).properties("decide")!;
    expect(decide.read_back).toBeUndefined();
    expect(decide.self_review).toBeUndefined();
    expect(Object.keys(decide.experiment.properties)).toEqual(["trying", "why", "conclusion_on_last", "experience_bet"]);
    const decision = getLearningCycle(childId, f.homeworkId, f.opts)!.decisionHistory.at(-1)!;
    expect(decision.experiment).toEqual({ trying: "Two houses: is 247 nearer 200 or 300, before any digits.", why: "60, 300, 200 on her own.", conclusionOnLast: "First experiment." , experienceBet: { playsEveryStop: 0.7, comesBack: 0.6, why: "She finished her last boards." } });
    expect(decision.readBack).toBeUndefined();
    const journal = fs.readFileSync(path.join(resolveChildContextDir(childId, f.opts), "homework", "planner-journal", `${f.homeworkId}.md`), "utf8");
    expect(journal).toContain("- Trying: Two houses: is 247 nearer 200 or 300, before any digits.");
  });

  it("B3: a parent's teaching note is shown ahead of her answers", async () => {
    const f = await ilaShapedRounding();
    fs.writeFileSync(path.join(resolveChildContextDir(childId, f.opts), "teaching_notes.md"), "## 2026-11-22 Parent\nMeaning first worked: about 10 or about 20?\n");
    const planner = robot(baseDecision);
    await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId: f.homeworkId, client: planner.client, draw: plainDraw }, f.opts);
    const prompt = plannerCanSee(planner.requests[0], f.opts.rootDir);
    expect(prompt).toContain("[note:2026-11-22:1] 2026-11-22, Parent:");
    expect(prompt.indexOf("Every answer she gave on this assignment")).toBeGreaterThan(-1);
    // REL-01: her parents' notes are in the one-page opening; her answers are one look away, after it.
    expect(prompt.indexOf("Notes from her parents and tutors")).toBeLessThan(prompt.indexOf("Every answer she gave on this assignment"));
  });

  it("the whole record is reachable on demand, and the Planner can reread the exact words its board showed her", async () => {
    const f = await ilaShapedRounding();
    const planner = robot(baseDecision);
    await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId: f.homeworkId, client: planner.client, draw: plainDraw }, f.opts);
    const conv = readDoorRequest(planner.requests[0]);
    const sections: string[] = conv.offered("read_record", "section");
    expect([...sections].sort()).toEqual([...FROZEN_RECORD_SECTIONS, ...LIVE_RECORD_SECTIONS].sort());
    expect(conv.names).toContain("read_board_wording");
    const prompt = plannerCanSee(planner.requests[0], f.opts.rootDir);
    expect(prompt).toContain("read_board_wording");
    expect(prompt).toContain("read_board_wording shows the exact words your last board said to her.");
    // Board 1 as she met it: the Planner's own story and aim, and the words inside the built game.
    const wording = boardWording(getLearningCycle(childId, f.homeworkId, f.opts)!, 1, f.opts) as any;
    expect(wording.stops.map((stop: any) => stop.title)).toEqual(["Fuji Check", "Stay or Roll"]);
    expect(wording.stops[0].game_text).toContain("All answered.");
    expect(boardWording(getLearningCycle(childId, f.homeworkId, f.opts)!, 9, f.opts)).toMatchObject({ error: expect.stringContaining("boards 1 to") });
  });

  it("C2: a math answer is filed under the skill the Planner named for its problem, not under the board's goal sentence", async () => {
    // Seen 11/22 in Ila's math cycle: 26 construct ids for one assignment, each a board goal ("math.check.on.her.own.with.new
    // .problems…"), so no skill accumulated across boards. The Planner already names each problem's concept in ready_on_paper.
    const f = await ilaShapedRounding();
    const before = getLearningCycle(childId, f.homeworkId, f.opts)!;
    expect(before.observations.find(row => row.itemId === "r1")!.constructLinks[0]!.constructId).not.toBe("math.rounding.to.hundreds");
    const planner = robot(request => ({ ...baseDecision(request), ready_on_paper: [{ concept: "Rounding to hundreds", chance: 0.2, why: "all missed", proof: "the worksheet", items: ["r1", "r2", "r3"] }] }));
    await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId: f.homeworkId, client: planner.client, draw: plainDraw }, f.opts);
    vi.spyOn(canvas, "verifyPreparingBoardCanvas").mockResolvedValue(undefined);
    const built = await prepareSuccessorBoard({ childId, homeworkId: f.homeworkId, spellingGameClient: builder }, f.opts);
    const twoHouses = built.nodes.find(node => node.title === "Two Houses")!;
    expect(twoHouses.academicTarget.skill).toBe("Tell her two explanations apart.");
    runtime.recordCanonicalNodeCompletion({ childId, homeworkId: f.homeworkId, sessionId: "kiosk-2", nodeId: twoHouses.nodeId, result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
      targetResults: [{ target: "r3", correct: true, attemptedValue: "100" }] as never } }, f.opts);
    const after = getLearningCycle(childId, f.homeworkId, f.opts)!;
    expect(after.observations.filter(row => row.sourceId.includes("kiosk-2")).map(row => row.constructLinks[0]!.constructId)).toEqual(["math.rounding.to.hundreds"]);
    // Older answers keep the id they were saved with.
    expect(after.observations.find(row => row.itemId === "r1")!.constructLinks[0]!.constructId).toBe(before.observations.find(row => row.itemId === "r1")!.constructLinks[0]!.constructId);
  });

  it("degrades, never blocks: a decision with no experiment still builds the board, and nothing is invented for it", async () => {
    const log = vi.spyOn(console, "log");
    const f = await ilaShapedRounding();
    const { experiment: _none, ...bare } = baseDecision({ tools: [{ name: "decide", input_schema: { properties: { prediction_evaluation_ids: { items: {} } } } }] });
    const planner = robot(request => ({ ...bare, prediction_evaluation_ids: baseDecision(request).prediction_evaluation_ids }));
    await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId: f.homeworkId, client: planner.client, draw: plainDraw }, f.opts);
    const cycle = getLearningCycle(childId, f.homeworkId, f.opts)!;
    expect(cycle.lifecycle).toBe("baseline_generating");
    expect(cycle.decisionHistory.at(-1)!.experiment).toBeUndefined();
    expect(cycle.decisionHistory.at(-1)!.readBack).toBeUndefined();
    expect(log.mock.calls.flat().join("\n")).toMatch(/🎮 \[planner-experiment\] \[none-written\] \[saved-without\] homework=/);
  });
});
