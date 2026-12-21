import { z } from "zod";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runMathProviderStage } from "./adaptiveMathDiscovery";
import { afterEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import type { ChildChart } from "../profiles/childChart";
import { buildAssignmentPlanningPacket, prepareSpellingDiagnosticPacket, type AssignmentPlanningPacket, type AssignmentSourceExtraction } from "./assignmentPlanner";
import { itemIntakeToolkit } from "./itemIntakeTools";
import { pastWeeksTool } from "./pastWeeks";
import { runPlannerToolLoop, type PlannerTool } from "./plannerToolLoop";
import { plannerDoors, TOOL_ERRORS } from "./plannerDoors";
import { queryRecordTool } from "./recordQuery";
import { strictBudget } from "./plannerTransport";
import { spellingDiscoveryToolkit } from "./spellingDiscoveryTools";
import { recordDoorTools, spellingSuccessorToolkit, type SuccessorFacts } from "./spellingSuccessorTools";
import { spellingTeachingToolkit } from "./spellingTeachingTools";
import { labWordId, longHistoryFacts } from "../scripts/fixtures/longHistory";

// REL-01 (2026-12-10 logs): the next-board Planner had 16-17 tools, about 33k characters of tool definitions that
// grew with every board (every past game and word listed inside the schemas), the provider refused the strict grammar
// as too large on most decisions and the loop quietly retried unlocked, and 2 of 7 turns on board 15 went to fixing
// tool mistakes that came back as bare sentences. Why a human caught it: boards got slower and worse as her history
// grew. Why the logs did not: nothing logged the size of each turn or what the Planner read, and the unlock was a
// warning. Why the lab missed it: fixtures had 2 or 3 boards, and no test counted tools or measured a long history.
// Invariants: at most 5 tools at every stage; a 15-board, 60-word history sends the same small strict tools as a
// 3-board one; every tool says what it does, when, when not, what it returns and its errors; every mistake comes back
// as { code, message, fix, retryable }.

afterEach(() => { vi.restoreAllMocks(); });

const wordId = labWordId;
const successorFacts = (size: { boards: number; words: number; problems?: number }) => longHistoryFacts(size);

function teachingPacket(): AssignmentPlanningPacket {
  const text = "Spelling list\nsign\nknow\nwrite";
  const extraction: AssignmentSourceExtraction = { sourceKind: "scanned_assignment_image", sourcePath: "/tmp/lab.pdf", filename: "lab.pdf", mediaType: "application/pdf", fileHash: "c".repeat(64), extractionMethod: "tesseract", pages: [{ pageNumber: 1, text }], fullText: text, warnings: [] };
  const chart = { childId: "lab-child", rootDir: process.cwd(), identity: { childId: "lab-child", displayName: "Lab" }, learningProfile: { childId: "lab-child", name: "Lab", age: 9, grade: 3, diagnoses: [], learningGoals: [], preferences: {}, strengths: [], challenges: [], notes: [], sessionHistory: [], totalSessions: 0, lastUpdated: "2026-12-01T00:00:00.000Z" },
    homework: { pending: null, selectedDomain: "spelling", lanes: {}, recent: [] }, activeSessionPlan: null, carePlan: { current: null, source: "missing" }, companion: { presetId: "elli", config: {}, displayName: "Elli" }, companionCare: { plan: {}, view: {}, filePath: "", existed: true }, artifacts: { contentCatalog: [] }, activityResults: { latest: null, recent: [] }, decisionTrace: [] } as unknown as ChildChart;
  const built = buildAssignmentPlanningPacket({ childId: "lab-child", extraction, childChart: chart });
  built.capturedHomework = { ...built.capturedHomework, words: ["sign", "know", "write"] };
  (built as any).discoveryEvidence = { observations: [{ observationId: "obs-1" }], summary: { constructs: [] }, history: { constructs: {} } };
  return built;
}
const pastWeeks = { version: 1, childId: "lab-child", weeks: [] } as never;

/** Every Planner stage, with the instruments it has today. */
const stages = (): Array<[string, PlannerTool<any>[], boolean]> => [
  ["spelling next board (15 boards)", spellingSuccessorToolkit(successorFacts({ boards: 15, words: 60 })).tools, true],
  ["math next board (15 boards)", spellingSuccessorToolkit(successorFacts({ boards: 15, words: 0, problems: 40 })).tools, true],
  ["spelling teaching board", [...spellingTeachingToolkit(teachingPacket()).tools, pastWeeksTool(pastWeeks)], false],
  ["spelling intake", [...spellingDiscoveryToolkit(prepareSpellingDiagnosticPacket(teachingPacket(), { learningHistory: { constructs: {} } } as unknown as ChildChart)).tools, pastWeeksTool(pastWeeks)], false],
  ["math intake", [...itemIntakeToolkit(teachingPacket()).tools, ...recordDoorTools({ pastWeeks, record: { learning_history: {} }, childEvidence: { childId: "lab-child", homeworkId: "hw-lab", asOf: "2026-12-10T00:00:00.000Z" } })], false],
];

let messageId = 0;
const reply = (...calls: Array<{ name: string; input: unknown }>): Anthropic.Messages.Message => ({
  id: `msg_${++messageId}`, type: "message", role: "assistant", model: "claude-sonnet-5", stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } as Anthropic.Messages.Usage,
  content: calls.map((call, index) => ({ type: "tool_use", id: `tu_${messageId}_${index}`, name: call.name, input: call.input })) as Anthropic.Messages.ContentBlock[],
});
const STOP = "lab_stop";
/** What one stage sends on its first turn: the loop is stopped right after. */
async function firstRequest(tools: PlannerTool<any>[], prompt = "FACTS") {
  let sent: any;
  await runPlannerToolLoop({ label: "lab", prompt, model: "claude-sonnet-5", maxTokens: 1000, tools, state: { next: 0, steps: [], activities: [], requests: [] }, finished: () => false,
    send: async request => { sent = structuredClone(request); throw new Error(STOP); } }).catch(error => { if (!String(error).includes(STOP)) throw error; });
  return sent as { tools: Array<{ name: string; description: string; strict?: boolean; input_schema: unknown }>; messages: Array<{ content: Array<{ text?: string }> }> };
}
/** Sunny's answers to one turn of calls on the next-board toolkit. */
async function answers(facts: SuccessorFacts, ...turns: Array<Array<{ name: string; input: unknown }>>) {
  const kit = spellingSuccessorToolkit(facts), state = kit.initialState();
  const script = turns.map(calls => reply(...calls));
  let last: any;
  await runPlannerToolLoop({ label: "lab", prompt: "FACTS", model: "claude-sonnet-5", maxTokens: 1000, tools: kit.tools, state, finished: kit.finished,
    send: async request => { last = structuredClone(request); const next = script.shift(); if (!next) throw new Error(STOP); return next; } }).catch(error => { if (!String(error).includes(STOP)) throw error; });
  return (last.messages.at(-1).content as Array<{ content: string; is_error?: boolean }>).map(block => ({ error: Boolean(block.is_error), value: JSON.parse(block.content) }));
}
const decide = { status: "revised", reason: "From her answers.", progression_action: "generate_support", school_test_forecast: [{ word: wordId(1), chance: 0.6, why: "Missed once." }] };
const step = (overrides: Record<string, unknown> = {}) => ({ built_in: "generated-game", words: [wordId(1)], title: "Stop", purpose: "Practice.", story: "A story.", picture: "A picture.", encounter: "none", ...overrides });

describe("REL-01 row 1: at most 5 tools at every Planner stage", () => {
  it.each(stages().map(([name, tools, nextBoard]) => [name, tools, nextBoard] as const))("%s sends at most 5 tools", async (_name, tools, nextBoard) => {
    const request = await firstRequest(tools);
    expect(request.tools.length).toBeLessThanOrEqual(5);
    // The lesson page stays unlocked (review 2026-12-10), so it is its own fifth tool and the four doors stay strict.
    if (nextBoard) expect(request.tools.map(tool => tool.name).filter(name => name !== "add_explainer")).toEqual(["look", "decide", "build", "finish"]);
  });
  it("keeps every instrument: each of today's next-board tools is still an action behind one of the tools", async () => {
    const instruments = spellingSuccessorToolkit(successorFacts({ boards: 3, words: 10 })).tools.map(tool => tool.name);
    const request = await firstRequest(spellingSuccessorToolkit(successorFacts({ boards: 3, words: 10 })).tools);
    const offered = JSON.stringify(request.tools);
    for (const name of instruments) expect(offered).toMatch(new RegExp(`\\b${name}\\b`));
  });
});

// Review 2026-12-10: what the provider compiles is structure (optional fields, either-or unions, enums), not
// descriptions, and the strict grammar on main was already about 6k characters and flat, so a size test alone does not
// prove the refusal stops. These tests guard growth and the documented limits; whether the provider accepts the four
// doors needs a live check. Live check 2026-12-10 (opus-5-5, this fixture at 15 boards plus past weeks and claims): the
// four doors were refused "compiled grammar is too large", and so were main's 16 strict tools; the refusal is not fixed.
describe("REL-01 row 2: a 15-board, 60-word history sends tools that do not grow", () => {
  for (const [subject, extra] of [["spelling", { words: 60 }], ["math", { words: 0, problems: 40 }]] as const) {
    it(`${subject}: the four doors strict and within the documented limits, the page tool unlocked as before, the same size as 3 boards, nothing from her history`, async () => {
      const short = await firstRequest(spellingSuccessorToolkit(successorFacts({ boards: 3, ...extra })).tools);
      const facts = successorFacts({ boards: 15, ...extra });
      const long = await firstRequest(spellingSuccessorToolkit(facts).tools);
      console.log(` 🎮 [rel-01] [tool-size] [${subject}] boards3=${JSON.stringify(short.tools).length} boards15=${JSON.stringify(long.tools).length} tools=${long.tools.length}`);
      const doors = long.tools.filter(tool => tool.name !== "add_explainer");
      expect(doors.every(tool => tool.strict === true)).toBe(true);
      expect(long.tools.filter(tool => tool.name === "add_explainer").every(tool => tool.strict === undefined)).toBe(true);
      const budget = strictBudget(long.tools.filter(tool => tool.strict));
      console.log(` 🎮 [rel-01] [strict-budget] [${subject}] optional=${budget.optional} unions=${budget.unions}`);
      expect(budget.unsupported).toEqual([]);
      expect(budget.optional).toBeLessThanOrEqual(24);
      expect(budget.unions).toBeLessThanOrEqual(16);
      expect(JSON.stringify(long.tools).length).toBe(JSON.stringify(short.tools).length);
      // Today on this fixture: 32,164 characters at 15 boards (22,609 at 3), growing every board; these stay flat.
      // 2026-12-21: set_test_plan now says what her count is and how to size it (about 200 characters more, flat).
      expect(JSON.stringify(long.tools).length).toBeLessThanOrEqual(27_200);
      const strip = (node: unknown): unknown => Array.isArray(node) ? node.map(strip) : node && typeof node === "object"
        ? Object.fromEntries(Object.entries(node).filter(([key, value]) => key !== "description" || typeof value !== "string").map(([key, value]) => [key, strip(value)])) : node;
      const grammar = JSON.stringify(doors.map(tool => strip(tool.input_schema))).length;
      console.log(` 🎮 [rel-01] [grammar-size] [${subject}] chars=${grammar}`);
      expect(grammar).toBeLessThanOrEqual(10_000);
      const hers = [...facts.builtIns.map(row => row.nodeId), ...(facts.playedGames ?? []).map(row => row.nodeId), ...facts.evaluationIds, ...(facts.explainer?.words ?? []).map(row => row.wordId), ...(facts.problems ?? []).map(row => row.id)];
      const sent = JSON.stringify(long.tools);
      expect(hers.filter(id => sent.includes(id))).toEqual([]);
    });
  }

  it("a grammar-too-large refusal is a logged alarm, and the stage starts unlocked for the next few boards", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const firstStrict: boolean[] = [];
    for (let run = 0; run < 2; run += 1) {
      let first = true;
      await runPlannerToolLoop({ label: "lab-alarm", prompt: "FACTS", model: "claude-sonnet-5", maxTokens: 1000, tools: spellingSuccessorToolkit(successorFacts({ boards: 3, words: 5 })).tools, state: { next: 0, steps: [] }, finished: () => false,
        send: async request => {
          if (first) { firstStrict.push(request.tools.some(tool => (tool as { strict?: boolean }).strict)); first = false; }
          if (request.tools.some(tool => (tool as { strict?: boolean }).strict)) throw Object.assign(new Error("400 The compiled grammar is too large"), { status: 400 });
          throw new Error(STOP);
        } }).catch(error => { if (!String(error).includes(STOP)) throw error; });
    }
    expect(errors.mock.calls.map(call => String(call[0])).filter(line => line.includes("[planner-tools] [grammar-too-large] [alarm]"))).toHaveLength(1);
    // The next board does not pay for one refused request first (the memory from 2026-11-11 stays).
    expect(firstStrict).toEqual([true, false]);
  });
});

// Review 2026-12-10: saved turns are keyed by a hash of the whole request, tools included. A next-board decision in
// flight when this ships was saved under the old tools, so its next turn no longer matches. Invariant shown here: it
// stops with provider_stage_request_changed (no paid call, nothing published); deploy only when no next-board
// decision is in flight.
describe("REL-01 deploy: a turn saved under the old tools", () => {
  it("does not replay under the four tools: it stops with provider_stage_request_changed and buys nothing", async () => {
    const draftDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-rel01-replay-"));
    try {
      const stage = "progression-decision-r3-tools-turn-1";
      const old = { model: "claude-sonnet-5", tools: [{ name: "decide" }, { name: "add_step" }, { name: "finish_board" }], messages: [{ role: "user", content: "FACTS" }] };
      await runMathProviderStage({ draftDir, stage, model: "claude-sonnet-5", request: old, execute: async () => ({ id: "saved", content: [] }) });
      const execute = vi.fn(async () => ({ id: "bought", content: [] }));
      const now = { ...old, tools: [{ name: "look" }, { name: "decide" }, { name: "build" }, { name: "finish" }] };
      await expect(runMathProviderStage({ draftDir, stage, model: "claude-sonnet-5", request: now, execute })).rejects.toThrow("provider_stage_request_changed");
      expect(execute).not.toHaveBeenCalled();
    } finally { fs.rmSync(draftDir, { recursive: true, force: true }); }
  });
});

describe("REL-01 row 9: every tool says Does, Use when, Do not use, Returns, Errors", () => {
  it.each(stages().map(([name, tools]) => [name, tools] as const))("%s", async (_name, tools) => {
    const request = await firstRequest(tools);
    for (const tool of request.tools) for (const part of ["Does:", "Use when:", "Do not use:", "Returns:", "Errors:"]) expect(`${tool.name}: ${tool.description}`).toContain(part);
  });
});

describe("REL-01 row 10: every tool error is is_error with one JSON object { category, code, message, fix, retryable }", () => {
  const facts = () => successorFacts({ boards: 3, words: 10 });
  // The ticket's table: each code's category and whether the same call can be fixed and sent again.
  const TABLE: Record<string, [string, boolean]> = {
    record_unavailable: ["transient", true],
    unknown_section: ["validation", true], out_of_range: ["validation", true], invalid_field: ["validation", true], invalid_input: ["validation", true],
    forecast_missing: ["validation", true], decide_first: ["validation", true], unknown_item: ["validation", true], unknown_game: ["validation", true], incomplete: ["validation", true],
    not_allowed: ["business", false], not_permitted: ["permission", false],
  };
  // A real next step names one of the four tools or a field of the call.
  const REAL_STEP = /\b(look|decide|build|finish|school_test_forecast|offset|section|field)\b/;
  const expectError = (row: { error: boolean; value: any }, code: string) => {
    expect(row.error).toBe(true);
    expect(Object.keys(row.value).sort()).toEqual(expect.arrayContaining(["category", "code", "fix", "message", "retryable"]));
    expect(row.value).toMatchObject({ code, category: TABLE[code][0], retryable: TABLE[code][1] });
    expect(typeof row.value.message).toBe("string");
    expect(row.value.fix).toMatch(REAL_STEP);
  };
  it("look: unknown_section, out_of_range, record_unavailable", async () => {
    const rows = await answers(facts(), [
      { name: "look", input: { action: "read_record", input: { section: "not_a_section" } } },
      { name: "look", input: { action: "read_record", input: { section: "observations", offset: 999 } } },
      { name: "look", input: { action: "read_board_wording", input: { board: 1 } } },
    ]);
    expectError(rows[0], "unknown_section");
    expectError(rows[1], "out_of_range");
    expect(rows[1].value.message).toContain("60");
    expectError(rows[2], "record_unavailable");
  });
  it("decide: invalid_field and forecast_missing; a saved decision says what is still missing and carries no category", async () => {
    const rows = await answers(facts(), [
      { name: "decide", input: { action: "decide", input: { ...decide, status: "maybe" } } },
      { name: "decide", input: { action: "decide", input: { status: "revised", reason: "r", progression_action: "generate_support" } } },
      { name: "decide", input: { action: "decide", input: decide } },
    ]);
    expectError(rows[0], "invalid_field");
    expectError(rows[1], "forecast_missing");
    expect(rows[2]).toMatchObject({ error: false, value: { saved: true, missing: expect.arrayContaining(["build"]) } });
    expect(rows[2].value.category).toBeUndefined();
  });
  it("build: decide_first, unknown_item, unknown_game, not_allowed, invalid_input", async () => {
    const first = await answers(facts(), [{ name: "build", input: { action: "add_step", input: step() } }]);
    expectError(first[0], "decide_first");
    const rows = await answers(facts(), [
      { name: "decide", input: { action: "decide", input: decide } },
      { name: "build", input: { action: "add_step", input: step({ words: ["hw-lab:word-1x"] }) } },
      { name: "build", input: { action: "add_step", input: step({ built_in: "radar-made-up" }) } },
      { name: "build", input: { action: "add_step", input: step({ encounter: "quest" }) } },
      { name: "build", input: { action: "add_step", input: { built_in: "generated-game", words: [wordId(1)] } } },
    ]);
    expectError(rows[1], "unknown_item");
    expect(rows[1].value.matches).toContain(wordId(1));
    expectError(rows[2], "unknown_game");
    expectError(rows[3], "not_allowed");
    expectError(rows[4], "invalid_input");
  });
  // Review 2026-12-10: a plain mistake in build is validation (fix and resend); only a learning or safety rule is
  // business. Unknown step ids are unknown_item; a note that cannot be saved, or a read that throws, is transient.
  it("build: a plain mistake is invalid_input; rules are not_allowed; an unknown step id is unknown_item", async () => {
    const rows = await answers(facts(), [
      { name: "decide", input: { action: "decide", input: decide } },
      { name: "build", input: { action: "add_step", input: step({ words: [wordId(1), wordId(1)] }) } },
      { name: "build", input: { action: "add_step", input: step({ built_in: "word-radar:visible_read", focus: "the m before p" }) } },
      { name: "build", input: { action: "add_step", input: step({ library_game: "lab-quest", encounter: "quest" }) } },
      { name: "build", input: { action: "remove_step", input: { step_id: "no-such-step" } } },
      { name: "build", input: { action: "set_order", input: { opening: ["no-such-step"], closing: [] } } },
    ]);
    expectError(rows[1], "invalid_input");
    expectError(rows[2], "not_allowed");
    expectError(rows[3], "not_allowed");
    expectError(rows[4], "unknown_item");
    expectError(rows[5], "unknown_item");
  });
  it("decide: a parent note that cannot be saved is record_unavailable", async () => {
    const blocked = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-rel01-note-"));
    try {
      // Her folder path runs through a file, so the journal folder cannot be made.
      fs.writeFileSync(path.join(blocked, "src"), "not a folder");
      const rows = await answers({ ...facts(), childEvidence: { childId: "lab-child", homeworkId: "hw-lab", asOf: "2026-12-10T00:00:00.000Z", rootDir: blocked } },
        [{ name: "decide", input: { action: "ask_parents", input: { note: "A lab note." } } }]);
      expectError(rows[0], "record_unavailable");
    } finally { fs.rmSync(blocked, { recursive: true, force: true }); }
  });
  it("look: a read that throws is record_unavailable, never a failed decision", () => {
    const doors = plannerDoors<unknown>([{ name: "read_record", description: "Reads.", schema: z.object({ section: z.string() }).strict(), run: () => { throw new Error("disk gone"); } }]);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const outcome = doors.run({}, "read_record", { section: "observations" });
    expect(outcome.ok).toBe(false);
    expectError({ error: true, value: (outcome as { error: unknown }).error }, "record_unavailable");
    expect(error.mock.calls.flat().join(" ")).toContain("[planner-tools] [look] [read-failed]");
  });
  it("finish: incomplete", async () => {
    const rows = await answers(facts(), [{ name: "decide", input: { action: "decide", input: decide } }, { name: "finish", input: { title: "Board", endpoint_label: "Finish", single_path_reason: "One path." } }]);
    expectError(rows[1], "incomplete");
  });
  it("look: a query that would change her record is not_permitted", () => {
    const doors = plannerDoors([queryRecordTool<unknown>("lab-child", 0)]);
    const outcome = doors.run({}, "query_record", { sql: "DELETE FROM events" });
    expect(outcome.ok).toBe(false);
    expectError({ error: true, value: (outcome as { error: unknown }).error }, "not_permitted");
  });
  it("every code in the table has its category, and every tool lists its codes by category", async () => {
    expect(Object.fromEntries(Object.entries(TOOL_ERRORS).map(([code, row]) => [code, [row.category, row.retryable]]))).toEqual(TABLE);
    const request = await firstRequest(spellingSuccessorToolkit(facts()).tools);
    for (const tool of request.tools) expect(tool.description).toMatch(/Errors: (transient|validation|business|permission): /);
  });
  it("a non-retryable error repeated as-is is counted and logged as a repeat", async () => {
    const logs = vi.spyOn(console, "log");
    const kit = spellingSuccessorToolkit(facts()), state = kit.initialState();
    const bad = { name: "build", input: { action: "add_step", input: step({ encounter: "quest" }) } };
    const script = [reply({ name: "decide", input: { action: "decide", input: decide } }, bad), reply(bad)];
    const result = await runPlannerToolLoop({ label: "lab-repeat", prompt: "FACTS", model: "claude-sonnet-5", maxTokens: 1000, tools: kit.tools, state, finished: kit.finished,
      send: async () => { const next = script.shift(); if (!next) throw new Error(STOP); return next; } }).catch(error => { if (!String(error).includes(STOP)) throw error; return undefined; });
    expect(result).toBeUndefined();
    expect(logs.mock.calls.map(call => String(call[0])).filter(line => line.includes("[planner-tools] [repeat-error]"))).toHaveLength(1);
  });
});

describe("REL-01 row 1: the size of every board's conversation is logged", () => {
  it("logs the opening size, each turn's added size, and which record sections were read", async () => {
    const logs = vi.spyOn(console, "log");
    const kit = spellingSuccessorToolkit(successorFacts({ boards: 3, words: 10 })), state = kit.initialState();
    const script = [reply({ name: "look", input: { action: "read_record", input: { section: "observations", limit: 5 } } }), reply({ name: "look", input: { action: "read_record", input: { section: "lifecycle" } } })];
    await runPlannerToolLoop({ label: "lab-size", prompt: "FACTS", model: "claude-sonnet-5", maxTokens: 1000, tools: kit.tools, state, finished: kit.finished,
      send: async () => { const next = script.shift(); if (!next) throw new Error(STOP); return next; } }).catch(error => { if (!String(error).includes(STOP)) throw error; });
    const lines = logs.mock.calls.map(call => String(call[0]));
    expect(lines.find(line => line.includes("[planner-question] [size]") && line.includes("label=lab-size"))).toMatch(/opening_chars=\d+ tool_chars=\d+ tools=[45]/);
    expect(lines.filter(line => line.includes("[planner-tools] [lab-size] [turn-size]"))).toHaveLength(2);
    expect(lines.find(line => line.includes("[planner-tools] [lab-size] [sections-read]"))).toContain("read_record:observations");
  });
});
