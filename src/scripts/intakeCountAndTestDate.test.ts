import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { linearJourneyFixture } from "./fixtures/authoredJourney";
import { recordedIntake } from "./fixtures/recordedIntake";
import { recordedSpellingDiagnostic, seedSpellingLab } from "./fixtures/spellingEvidenceFirst";
import { plainDraw } from "./fixtures/successorToolConversation";
import { runSpellingDiscoveryIntake } from "./ingestHomework";
import { runItemsIntake, type ItemsIntakeOptions } from "./itemsIntake";
import { resolveAdaptiveMathDraftDir } from "../engine/adaptiveMathDiscovery";
import { getLearningCycle } from "../engine/learningCycleRepository";
import type { ToolLoopRequest } from "../engine/plannerToolLoop";
import { setHomeworkTestDate } from "../profiles/homeworkTestDate";
import { nextFriday } from "../engine/schoolTestObjective";
import type { SpellingGameClient } from "../engine/spellingGameBuilder";
vi.mock("../utils/generateStoryImage", () => ({ generateStoryImage: vi.fn() }));

// The count before she sees her first board (owner, 2030-04-05). A first board could not carry a count: the spelling
// intake offered no goal or plan tool, and a math homework ingested without a test date had none to plan to, so its
// door had no chains and could never open. Why a human caught it: a child with homework and an empty door. Why logs
// missed it: no plan logs nothing. Why the lab missed it: every intake test either gave a date or never looked for a plan.
vi.setConfig({ testTimeout: 60_000 });
const roots: string[] = [];
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); roots.splice(0).forEach(root => fs.rmSync(root, { recursive: true, force: true })); });
function lab(prefix: string) {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2030-04-06T15:00:00Z"));
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  seedSpellingLab(rootDir);
  return rootDir;
}
const laneOf = (rootDir: string, subject: string) => JSON.parse(fs.readFileSync(path.join(rootDir, "src/context/lab-child/homework/current.json"), "utf8")).activeByDomain[subject];
const openingOf = (request: ToolLoopRequest) => (request.messages[0].content as Array<{ text?: string }>).map(block => block.text ?? "").join("");
const use = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });
const countCalls = (testDate: string) => [use("goal", "set_daily_goal", { reps: 4, why: "four held on a list like this" }),
  use("plan", "set_test_plan", { test_date: testDate, reps_to_pass: 18, test_score: { min: 0.6, max: 0.9 }, days: [] })];

it("spelling intake offers the goal and plan tools, tells the Planner the assumed test date, and locks the count on her first board", async () => {
  const rootDir = lab("sunny-intake-count-spelling-");
  const assumed = nextFriday();
  expect(assumed > "2030-04-06").toBe(true);
  const requests: ToolLoopRequest[] = [];
  const log = vi.spyOn(console, "log");
  const { homeworkId } = await runSpellingDiscoveryIntake({ rootDir, childId: "lab-child", sourceFile: path.join(rootDir, "school-words.txt") }, {
    plannerTools: packet => {
      const recorded = recordedIntake(async given => ({ draft: { boardDefinition: linearJourneyFixture(["diagnostic"]), diagnostic: recordedSpellingDiagnostic(given), title: "School words", words: ["night", "light"].map(word => ({ word, pageNumber: 1 })), uncertainty: [] } }))(packet);
      return { draw: recorded.draw, send: async (request: ToolLoopRequest, turn: number) => {
        requests.push(request);
        const message = await recorded.send(request, turn) as unknown as { content: unknown[] };
        return { ...message, content: [...message.content, ...countCalls(assumed)] } as never;
      } };
    },
  });
  expect(requests).toHaveLength(1);
  expect(JSON.stringify(requests[0].tools)).toContain("set_test_plan");
  expect(openingOf(requests[0])).toContain(`School test: ${assumed} (assumed`);
  const cycle = getLearningCycle("lab-child", homeworkId, { rootDir })!;
  expect(cycle.testPlans).toHaveLength(1);
  expect(cycle.testPlans![0]).toMatchObject({ stage: "spelling-intake", testDate: assumed, repsToPass: 18 });
  expect(cycle.dailyGoals?.[0]).toMatchObject({ stage: "spelling-intake", reps: 4 });
  expect(laneOf(rootDir, "spelling")).toMatchObject({ homeworkId, testDate: assumed, testDateSource: "inferred_next_friday", testDateConfirmed: false });
  expect(log.mock.calls.some(call => String(call[0]).includes(` 🎮 [spelling-discovery] [test-date] [assumed] homework=${homeworkId} testDate=${assumed}`))).toBe(true);
  log.mockRestore();
});

const GAME = `<!doctype html><html><head><title>Lab</title></head><body><p id="q"></p><input id="box"><script>
const items = window.GAME_PARAMS.itemBindings; let i = 0;
const open = () => { document.getElementById("q").textContent = items[i].display; window.openItem(items[i].itemId, "Stop " + (i + 1)); };
open();
document.getElementById("box").onchange = event => { window.fireAttemptEvent({ target: items[i].itemId, attemptedValue: event.target.value });
  i += 1; if (i < items.length) open(); else { window.reportStep("done", "All answered."); window.sendNodeComplete({ completed: true }); } };
function hint(id) { window.reportHint(id, "Count on"); }
</script></body></html>`;
const gameClient = { messages: { stream: () => ({ finalMessage: async () => ({ content: [{ type: "text", text: GAME }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: "end_turn" }) as never }) } } as unknown as SpellingGameClient;

async function mathIntake(rootDir: string, requests: ToolLoopRequest[], testDate?: string, testDateBy?: "paper", lookBack?: ItemsIntakeOptions["lookBack"]) {
  const sourceFile = path.join(rootDir, "sums.txt");
  fs.writeFileSync(sourceFile, "Sums\n1. 15 - 8 = ___\n");
  const planned = testDate ?? nextFriday();
  return runItemsIntake({ childId: "lab-child", sourceFile, rootDir, ...(testDate ? { testDate } : {}), ...(testDateBy ? { testDateBy } : {}) }, { draw: plainDraw, gameClient, ...(lookBack ? { lookBack } : {}), send: async (request, turn) => {
    requests.push(request);
    return { id: `intake-${turn}`, type: "message", role: "assistant", model: request.model, stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [
      use("a", "record_items", { items: [{ id: "p1", problem: "15 - 8 =", page_number: 1, answer: { kind: "number", value: 7 } }], source_notes: [] }),
      use("b", "add_stop", { title: "Scout Camp", story: "A race up a mountain", picture: "Lanterns on a trail", purpose: "See what she knows", item_ids: ["p1"], check_first: true,
        prediction: { expected_correct_min: 0.4, expected_correct_max: 0.8, confidence: 0.5, why: "Familiar sums." } }),
      ...countCalls(planned), use("c", "finish_intake", { title: "Sums", theory: "Secure on sums." })] } as never;
  } });
}

it("a math homework with no test date gets the same assumed date, says so, and so her first board carries a plan", async () => {
  const rootDir = lab("sunny-intake-count-math-");
  const assumed = nextFriday(), requests: ToolLoopRequest[] = [];
  const log = vi.spyOn(console, "log");
  const { homeworkId } = await mathIntake(rootDir, requests);
  expect(requests).toHaveLength(1);
  expect(openingOf(requests[0])).toContain(`School test: ${assumed} (assumed`);
  expect(laneOf(rootDir, "math")).toMatchObject({ homeworkId, testDate: assumed, testDateSource: "inferred_next_friday", testDateConfirmed: false });
  expect(log.mock.calls.some(call => String(call[0]).includes(` 🎮 [math-intake] [test-date] [assumed] homework=${homeworkId} testDate=${assumed}`))).toBe(true);
  expect(getLearningCycle("lab-child", homeworkId, { rootDir })!.testPlans?.[0]).toMatchObject({ stage: "math-intake", testDate: assumed, repsToPass: 18 });
  log.mockRestore();
});

it("a date a parent gave is used as given and never called assumed", async () => {
  const rootDir = lab("sunny-intake-count-math-given-");
  const requests: ToolLoopRequest[] = [];
  const { homeworkId } = await mathIntake(rootDir, requests, "2030-04-10");
  expect(openingOf(requests[0])).toContain("School test: 2030-04-10.");
  expect(openingOf(requests[0])).not.toContain("assumed");
  const lane = laneOf(rootDir, "math");
  expect(lane).toMatchObject({ homeworkId, testDate: "2030-04-10" });
  expect(lane.testDateSource).not.toBe("inferred_next_friday");
});

it("a date read from her school paper is used, and is never called a parent's", async () => {
  const rootDir = lab("sunny-intake-count-math-paper-");
  const requests: ToolLoopRequest[] = [];
  const { homeworkId } = await mathIntake(rootDir, requests, "2030-04-10", "paper");
  expect(openingOf(requests[0])).toContain("2030-04-10");
  expect(openingOf(requests[0])).not.toContain("assumed");
  expect(laneOf(rootDir, "math")).toMatchObject({ homeworkId, testDate: "2030-04-10", testDateSource: "extracted", testDateConfirmed: false });
  setHomeworkTestDate("lab-child", homeworkId, "2030-04-11", "her school paper", { rootDir, by: "paper" });
  expect(laneOf(rootDir, "math")).toMatchObject({ testDate: "2030-04-11", testDateSource: "extracted", testDateConfirmed: false });
});

it("an assumed date read back on a later intake of the same homework is still called assumed", async () => {
  const rootDir = lab("sunny-intake-count-math-again-");
  const assumed = nextFriday(), requests: ToolLoopRequest[] = [];
  const { homeworkId } = await mathIntake(rootDir, requests);
  // The same paper comes in again with its saved draft gone: the date on the homework is Sunny's own guess, not a parent's.
  fs.rmSync(resolveAdaptiveMathDraftDir("lab-child", homeworkId, { rootDir }), { recursive: true, force: true });
  await mathIntake(rootDir, requests);
  expect(openingOf(requests.at(-1)!)).toContain(`School test: ${assumed} (assumed`);
  expect(laneOf(rootDir, "math")).toMatchObject({ homeworkId, testDate: assumed, testDateSource: "inferred_next_friday", testDateConfirmed: false });
});

it("looks back over her answers once, before the Planner's first question (contract 81)", async () => {
  const rootDir = lab("sunny-intake-look-back-");
  const requests: ToolLoopRequest[] = [], looks: Array<{ subject: string; homeworkId: string; plannerTurnsSoFar: number }> = [];
  const { homeworkId } = await mathIntake(rootDir, requests, undefined, undefined, async ({ subject, homeworkId }) => { looks.push({ subject, homeworkId, plannerTurnsSoFar: requests.length }); });
  expect(looks).toEqual([{ subject: "math", homeworkId, plannerTurnsSoFar: 0 }]);
});
