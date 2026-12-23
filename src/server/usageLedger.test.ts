import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { AI_PRICE_TABLE_VERSION, claudeCostUsd } from "../shared/aiPriceTable";
import { recordClaudeUsage } from "./claudeUsageLog";
import { runWithUsageContext } from "./usageContext";
import { bindUsageSession, flushSessionUsage, noteClaudeUsage, noteVoiceUsage } from "./usageLedger";

// Contract 70: what each session and each child cost, by model and part, priced from a dated table; voice beside it.
let root: string;
const CHILD = "lab-child";
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "usage-ledger-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
  openChart(CHILD).close();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
const rows = (type: string) => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db).filter(e => e.type === type); } finally { db.close(); } };
const usage = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({ input, output, cacheRead, cacheWrite });

it("prices a call from the dated table and never guesses an unknown model", () => {
  // Sonnet 4.5: $3 in, $15 out, cache read 0.1x, cache write 1.25x (per million tokens)
  expect(claudeCostUsd("claude-sonnet-4-5", usage(1_000_000, 100_000, 1_000_000, 1_000_000))).toBeCloseTo(3 + 1.5 + 0.3 + 3.75, 6);
  expect(claudeCostUsd("claude-sonnet-4-5-20250929", usage(1_000_000, 0))).toBeCloseTo(3, 6);
  expect(claudeCostUsd("claude-opus-5-5", usage(0, 0, 1_000_000))).toBeCloseTo(0.2, 6);
  expect(claudeCostUsd("claude-opus-5-6", usage(1_000_000, 100_000, 1_000_000, 1_000_000))).toBeCloseTo(4 + 2 + 0.2 + 5, 6);
  expect(claudeCostUsd("claude-imaginary-9", usage(10, 10))).toBeNull();
  expect(AI_PRICE_TABLE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

it("accumulates a session's calls by model and part and writes one row each at session end, with voice beside them", () => {
  bindUsageSession("s-1", CHILD);
  const ctx = { sessionId: "s-1", childId: CHILD };
  noteClaudeUsage({ context: ctx, part: "system:you-are-elli", model: "claude-sonnet-4-5", usage: usage(1000, 100) });
  noteClaudeUsage({ context: ctx, part: "system:you-are-elli", model: "claude-sonnet-4-5", usage: usage(2000, 200, 500, 0) });
  noteClaudeUsage({ context: ctx, part: "tools:plan", model: "claude-imaginary-9", usage: usage(10, 10) });
  noteVoiceUsage({ kind: "tts", provider: "elevenlabs", characters: 120 }, ctx);
  noteVoiceUsage({ kind: "tts", provider: "elevenlabs", characters: 30 }, ctx);
  noteVoiceUsage({ kind: "stt", provider: "deepgram", seconds: 2.5 }, ctx);
  expect(rows("ai_usage.recorded")).toHaveLength(0);
  flushSessionUsage("s-1");
  flushSessionUsage("s-1");
  const ai = rows("ai_usage.recorded").map(row => row.payload);
  expect(ai).toHaveLength(2);
  expect(ai.find(row => row.part === "system:you-are-elli")).toMatchObject({ sessionId: "s-1", model: "claude-sonnet-4-5", calls: 2, input: 3000, output: 300,
    cacheRead: 500, cacheWrite: 0, source: "session", priceTableVersion: AI_PRICE_TABLE_VERSION });
  expect(ai.find(row => row.part === "system:you-are-elli")?.costUsd).toBeCloseTo((3000 * 3 + 300 * 15 + 500 * 0.3) / 1e6, 8);
  expect(ai.find(row => row.part === "tools:plan")?.costUsd).toBeNull();
  const voice = rows("voice_usage.recorded").map(row => row.payload);
  expect(voice).toEqual(expect.arrayContaining([
    expect.objectContaining({ sessionId: "s-1", kind: "tts", provider: "elevenlabs", requests: 2, characters: 150, seconds: null }),
    expect.objectContaining({ sessionId: "s-1", kind: "stt", provider: "deepgram", requests: 1, characters: null, seconds: 2.5 }),
  ]));
});

it("a call for a known child outside any session is recorded on its own with sessionId null and its family day", () => {
  noteClaudeUsage({ context: { childId: CHILD }, part: "tools:board", model: "claude-opus-5-5", usage: usage(100, 10), at: new Date("2026-12-03T15:00:00.000Z") });
  const [row] = rows("ai_usage.recorded");
  expect(row.payload).toMatchObject({ sessionId: null, source: "outside_session", calls: 1, familyDay: expect.stringMatching(/^2026-12-0[23]$/) });
});

it("a call that only knows the child joins that child's open session", () => {
  bindUsageSession("s-2", CHILD);
  noteClaudeUsage({ context: { childId: CHILD }, part: "tools:board", model: "claude-opus-5-5", usage: usage(100, 10) });
  expect(rows("ai_usage.recorded")).toHaveLength(0);
  flushSessionUsage("s-2");
  expect(rows("ai_usage.recorded")[0].payload).toMatchObject({ sessionId: "s-2", source: "session" });
});

it("every claude-usage call line names its session and child when known", () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  runWithUsageContext({ sessionId: "s-3", childId: CHILD }, () =>
    recordClaudeUsage({ part: "p", model: "claude-sonnet-4-5", usage: usage(1, 1), logDir: path.join(root, "usage") }));
  expect(log.mock.calls.some(call => /\[claude-usage\] \[call\] .*session=s-3 child=lab-child/.test(String(call[0])))).toBe(true);
});

it("a failed usage write logs and never throws", () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  fs.mkdirSync(path.join(root, "charts", "lab-broken.db"));
  bindUsageSession("s-4", "lab-broken");
  noteClaudeUsage({ context: { sessionId: "s-4", childId: "lab-broken" }, part: "p", model: "claude-sonnet-4-5", usage: usage(1, 1) });
  expect(() => flushSessionUsage("s-4")).not.toThrow();
  expect(() => noteClaudeUsage({ context: { childId: "lab-broken" }, part: "p", model: "m", usage: usage(1, 1) })).not.toThrow();
  expect(error.mock.calls.some(call => String(call[0]).includes("[session-ledger] [write] [failed] child=lab-broken"))).toBe(true);
});

it("a live session collects from its start and writes its usage when the recorder finalizes", async () => {
  const { SessionDebugRecorder, finalizeSessionDebugPacket, startSessionLedger } = await import("./session-debug-recorder");
  const recorder = new SessionDebugRecorder({ rootDir: path.join(root, "logs"), sessionId: "s-9", childName: "Lab", chartChildId: CHILD, subject: "homework", mode: "test", enabled: true });
  const context: { sessionId?: string; childId?: string } = {};
  runWithUsageContext(context, () => startSessionLedger(recorder, { childId: CHILD, sessionId: "s-9", homeworkId: null, companion: null, subject: null }));
  expect(context).toEqual({ sessionId: "s-9", childId: CHILD });
  runWithUsageContext(context, () => noteVoiceUsage({ kind: "tts", provider: "elevenlabs", characters: 5 }));
  noteClaudeUsage({ context, part: "p", model: "claude-sonnet-4-5", usage: usage(5, 5) });
  finalizeSessionDebugPacket({ debugPacketFinalized: false, debugRecorder: recorder, chartChildId: CHILD, turnSM: { getState: () => "IDLE" }, roundNumber: 0,
    isEnding: false, childName: "Lab", sessionId: "s-9", currentCanvasState: null, pendingGameStart: null, wbActive: false, wbRound: 0,
    spellCheckSessionActive: false, activeSpellCheckWord: "", conversationHistory: [], rewardEngine: { getRewardLog: () => [] } }, "completed", {});
  expect(rows("ai_usage.recorded").map(row => row.payload.sessionId)).toEqual(["s-9"]);
  expect(rows("voice_usage.recorded").map(row => row.payload.characters)).toEqual([5]);
});

it("an HTTP request that names a child carries that child to the work it starts", async () => {
  const { childIdOfRequest, usageContextMiddleware, currentUsageContext } = await import("./usageContext");
  expect(childIdOfRequest({ body: { childId: "Lab-Child" } })).toBe(CHILD);
  expect(childIdOfRequest({ query: { childId: "lab-child" } })).toBe(CHILD);
  expect(childIdOfRequest({ path: "/api/learning/lab-child/assignments" })).toBe(CHILD);
  expect(childIdOfRequest({ body: { childId: "../etc" } })).toBeUndefined();
  let seen: unknown;
  usageContextMiddleware({ body: { childId: CHILD } }, {}, () => { seen = currentUsageContext(); });
  expect(seen).toEqual({ childId: CHILD });
});

// FREE-01 AC8: a game build's cost names its stop and board, so cost per board reconciles to the ledger.
it("a builder call carries its stop and board into its ledger row, in a session and outside one", () => {
  noteClaudeUsage({ context: { childId: CHILD, nodeId: "n-1", boardId: "b-1" }, part: "unnamed", model: "claude-opus-5-5", usage: usage(100, 10) });
  expect(rows("ai_usage.recorded")[0].payload).toMatchObject({ source: "outside_session", nodeId: "n-1", boardId: "b-1" });
  bindUsageSession("s-9", CHILD);
  noteClaudeUsage({ context: { sessionId: "s-9", childId: CHILD, nodeId: "n-2", boardId: "b-2" }, part: "unnamed", model: "claude-opus-5-5", usage: usage(100, 10) });
  noteClaudeUsage({ context: { sessionId: "s-9", childId: CHILD, nodeId: "n-3", boardId: "b-2" }, part: "unnamed", model: "claude-opus-5-5", usage: usage(100, 10) });
  noteClaudeUsage({ context: { sessionId: "s-9", childId: CHILD }, part: "unnamed", model: "claude-opus-5-5", usage: usage(100, 10) });
  flushSessionUsage("s-9");
  const session = rows("ai_usage.recorded").filter(row => row.payload.sessionId === "s-9").map(row => [row.payload.nodeId ?? null, row.payload.boardId ?? null]);
  expect(session.sort()).toEqual([[null, null], ["n-2", "b-2"], ["n-3", "b-2"]].sort());
});
