import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { longHistoryCycle, longHistoryFacts } from "../scripts/fixtures/longHistory";
import { spellingSuccessorToolkit } from "./spellingSuccessorTools";
import { dailyGoalTool, testPlanTool, type DailyGoalOrder } from "./dailyGoals";
import { runPlannerToolLoop, type PlannerTool } from "./plannerToolLoop";
import type { TestPlan } from "./testPlan";
import { tutorOpening } from "./tutorOpening";

// The count on her door (owner, 2030-04-05): every homework with open work is expected to have one before she sees the
// board, sized from her own history, and it never grows. A board that would go out with no count asks the Planner once
// more for it, and goes out anyway when none comes. Why a human caught it: a subject door with no chains can never
// open. Why logs missed it: a plan that was never made logs nothing. Why the lab missed it: no test finished a board
// without a plan and looked at the door.
type State = { finished: boolean; finishes?: number; dailyGoal?: DailyGoalOrder };
const finish: PlannerTool<State> = { name: "finish", description: "Finish.", schema: z.object({}).strict(), run: state => (state.finished = true, state.finishes = (state.finishes ?? 0) + 1, { ok: true, result: "accepted" }) };
const withPlan = [finish, dailyGoalTool<State>(), testPlanTool<State>()];
let id = 0;
const reply = (...blocks: Array<{ name: string; input: unknown } | string>): Anthropic.Messages.Message => ({
  id: `msg_${++id}`, type: "message", role: "assistant", model: "lab-model", stop_reason: blocks.some(block => typeof block !== "string") ? "tool_use" : "end_turn", stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 } as Anthropic.Messages.Usage,
  content: blocks.map((block, index) => typeof block === "string" ? { type: "text", text: block, citations: null } : { type: "tool_use", id: `tu_${id}_${index}`, name: block.name, input: block.input }) as Anthropic.Messages.ContentBlock[],
});
/** Answers from the script; once it runs out every further ask is "none", so a loop that kept asking would be counted. */
function scripted(...turns: Anthropic.Messages.Message[]) {
  const requests: any[] = [];
  return { requests, send: async (request: any) => { requests.push(structuredClone(request)); return turns.shift() ?? reply("none"); } };
}
const run = (send: (request: any) => Promise<Anthropic.Messages.Message>, tools: PlannerTool<State>[] = withPlan, expected = true) =>
  runPlannerToolLoop<State>({ label: "lab", prompt: "FACTS", model: "lab-model", maxTokens: 1000, tools, state: { finished: false }, finished: state => state.finished, send, countExpected: expected });
const goal = { name: "set_daily_goal", input: { reps: 5, why: "five held last time" } };
const plan = { name: "set_test_plan", input: { test_date: "2999-01-09", reps_to_pass: 24, test_score: { min: 0.6, max: 0.8 }, days: [] } };
const lastText = (request: any) => request.messages.at(-1).content.filter((block: any) => block.type === "text").map((block: any) => block.text).join("\n");
const logged = (spy: ReturnType<typeof vi.spyOn>, text: string) => spy.mock.calls.some(call => String(call[0]).includes(text));

describe("set_test_plan tells the Planner what the count is", () => {
  it("promises: expected before she sees the board, sized from her history on similar work, shown as links, never grows", () => {
    const text = testPlanTool<State>().description;
    expect(text).toMatch(/before she sees the board/);
    expect(text).toMatch(/similar/);
    expect(text).toMatch(/query_record/);
    expect(text).toMatch(/one link per right answer/);
    expect(text).toMatch(/never grow/);
    expect(text.length).toBeLessThan(1_100);
  });
});

describe("a board with no count asks once more, then goes out", () => {
  it("asks exactly once and publishes without a count when none comes", async () => {
    const log = vi.spyOn(console, "log");
    const script = scripted(reply({ name: "finish", input: {} }));
    const result = await run(script.send);
    expect(script.requests).toHaveLength(2);
    expect(lastText(script.requests[1])).toMatch(/set_test_plan/);
    expect(result.stats.stop).toBe("finished");
    expect(result.state.dailyGoal).toBeUndefined();
    expect(logged(log, " 🎮 [test-plan] [missing] label=lab")).toBe(true);
    log.mockRestore();
  });

  it("keeps the count given on the extra ask and asks no more", async () => {
    const log = vi.spyOn(console, "log");
    const script = scripted(reply({ name: "finish", input: {} }), reply(goal, plan));
    const result = await run(script.send);
    expect(script.requests).toHaveLength(2);
    expect(result.state.dailyGoal?.plan?.repsToPass).toBe(24);
    expect(logged(log, "[test-plan] [missing]")).toBe(false);
    log.mockRestore();
  });

  it("does not ask when the count came with the board, when the stage offers no plan tool, or when her door already has a count", async () => {
    const hasCount = scripted(reply({ name: "finish", input: {} }));
    await run(hasCount.send, withPlan, false);
    expect(hasCount.requests).toHaveLength(1);
    const given = scripted(reply(goal, plan, { name: "finish", input: {} }));
    await run(given.send);
    expect(given.requests).toHaveLength(1);
    const notOffered = scripted(reply({ name: "finish", input: {} }));
    await run(notOffered.send, [finish]);
    expect(notOffered.requests).toHaveLength(1);
  });

  it("the extra ask is for the count alone: the accepted board is not rebuilt in it", async () => {
    const script = scripted(reply({ name: "finish", input: {} }), reply({ name: "finish", input: {} }, goal, plan));
    const result = await run(script.send);
    expect(script.requests).toHaveLength(2);
    expect(result.state.finishes).toBe(1);
    expect(result.state.dailyGoal?.plan?.repsToPass).toBe(24);
    expect(result.stats).toMatchObject({ turns: 2, errors: 1, stop: "finished" });
  });

  it("a count given after a next board was accepted still rides with its decision", () => {
    const kit = spellingSuccessorToolkit(longHistoryFacts({ boards: 3, words: 4 }));
    const state = kit.initialState();
    state.result = { decision: { reason: "lab" } } as never;
    state.dailyGoal = { reps: 5, why: "lab", plan: { testDate: "2999-01-09", repsToPass: 24, testScore: { min: 0.6, max: 0.8 }, days: [] } };
    expect((kit.result(state).decision as { dailyGoal?: DailyGoalOrder }).dailyGoal?.plan?.repsToPass).toBe(24);
  });

  it("a failed extra ask never holds back the board, and says so", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let asks = 0;
    const result = await run(async () => { asks += 1; if (asks > 1) throw new Error("provider_down"); return reply({ name: "finish", input: {} }); });
    expect(asks).toBe(2);
    expect(result.stats.stop).toBe("finished");
    expect(logged(error, " 🎮 [test-plan] [ask-failed] label=lab")).toBe(true);
    error.mockRestore();
  });
});

describe("an extra ask that is cut off", () => {
  it("never holds back the board: an answer that ran out of room is logged and the board goes out", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let asks = 0;
    const result = await run(async () => { asks += 1; return asks > 1 ? { ...reply(goal), stop_reason: "max_tokens" as const } : reply({ name: "finish", input: {} }); });
    expect(asks).toBe(2);
    expect(result.stats.stop).toBe("finished");
    expect(result.state.dailyGoal).toBeUndefined();
    expect(logged(error, " 🎮 [test-plan] [ask-failed] label=lab")).toBe(true);
    error.mockRestore();
  });
});

describe("the Planner reads its own miss", () => {
  const now = new Date("2026-12-10T18:00:00Z");
  const locked = (repsToPass: number, lockedAt: string): TestPlan => ({ planId: `p-${lockedAt}`, stage: "next-board", lockedAt, why: "w", testDate: "2026-12-14", repsToPass, testScore: { min: 0.5, max: 0.8 }, days: [] });
  const opening = (testPlans: TestPlan[]) => tutorOpening({ cycle: { ...longHistoryCycle({ boards: 3, words: 4 }), testPlans }, now, childName: "Lab", subject: "spelling", goal: "The goal.",
    schoolTest: { line: "Her school test is in 4 days.", daysLeft: 4 }, menu: [], allowedActions: [], child: {}, notes: [], lookSections: [] });

  it("says once what her door shows and what the latest plan asked, when the plan asked for more", () => {
    const text = opening([locked(30, "2026-12-07T20:00:00.000Z"), locked(45, "2026-12-09T20:00:00.000Z")]);
    expect(text.match(/Her door shows 30 for this homework \(it never grows\); your latest plan asked for 45\./g)).toHaveLength(1);
  });

  it("says nothing when the door shows what the latest plan asked", () => {
    expect(opening([locked(30, "2026-12-07T20:00:00.000Z"), locked(20, "2026-12-09T20:00:00.000Z")])).not.toContain("Her door shows");
    expect(opening([])).not.toContain("Her door shows");
  });
});
