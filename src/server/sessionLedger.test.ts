import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordSessionEnded, recordSessionStarted, recoverUnendedSessions, sessionFolderFacts } from "./sessionLedger";

// Owner 2026-12-03 (contract 70): every session is recorded in her chart — when, how long, how it ended — and recording
// never blocks or breaks a session.
let root: string;
const CHILD = "lab-child";
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "session-ledger-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
  openChart(CHILD).close();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

const rows = (type?: string) => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db).filter(e => !type || e.type === type); } finally { db.close(); } };

function folder(name: string, sessionId: string, opts: { summary?: boolean; lastTs?: string } = {}) {
  const dir = path.join(root, "logs", "sessions", "2026", "12", name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "metadata.json"), JSON.stringify({ sessionId, child: "Lab", chartChildId: CHILD, subject: "homework", startedAt: "2026-12-03T15:00:00.000Z", gitCommit: "abc1234" }));
  const last = opts.lastTs ?? "2026-12-03T15:20:00.000Z";
  fs.writeFileSync(path.join(dir, "events.ndjson"), [
    { ts: "2026-12-03T15:00:05.000Z", component: "companion_timing", action: "response_started", requestId: "r1" },
    { ts: "2026-12-03T15:00:06.500Z", component: "client_audio", event: "playback_started", requestId: "r1" },
    { ts: last, component: "screen", action: "report", screen: "board" },
  ].map(row => JSON.stringify(row)).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "game-traces.ndjson"), [
    { ts: "2026-12-03T15:05:00.000Z", nodeId: "n1", type: "game_started" },
    { ts: "2026-12-03T15:08:00.000Z", nodeId: "n1", type: "game_complete" },
    { ts: "2026-12-03T15:09:00.000Z", nodeId: "n2", type: "game_started" },
  ].map(row => JSON.stringify(row)).join("\n") + "\n");
  if (opts.summary) fs.writeFileSync(path.join(dir, "summary.md"), "# s\n\nendedAt: 2026-12-03T15:30:00.000Z\nresult: completed\n");
  return dir;
}

it("writes session.started with who, what, where and the network it ran on", async () => {
  await recordSessionStarted({ childId: CHILD, sessionId: "s-1", subject: "homework", homeworkId: "hw-1", companion: "Elli",
    startedAt: "2026-12-03T15:00:00.000Z", gitCommit: "abc1234", userAgent: "TestBrowser/1", network: async () => ({ interface: "utun4", vpnLikely: true }) });
  const [row] = rows("session.started");
  expect(row.actor).toBe("system");
  expect(row.payload).toMatchObject({ sessionId: "s-1", childId: CHILD, subject: "homework", homeworkId: "hw-1", companion: "Elli",
    startedAt: "2026-12-03T15:00:00.000Z", gitCommit: "abc1234", userAgent: "TestBrowser/1", network: { interface: "utun4", vpnLikely: true }, source: "live" });
  expect(typeof row.payload.host).toBe("string");
});

it("a network probe that fails or hangs still records the start, with unknown network", async () => {
  await recordSessionStarted({ childId: CHILD, sessionId: "s-2", subject: null, homeworkId: null, companion: null, startedAt: "2026-12-03T15:00:00.000Z",
    gitCommit: null, userAgent: null, network: async () => { throw new Error("no route"); } });
  expect(rows("session.started")[0].payload.network).toEqual({ interface: null, vpnLikely: null });
});

it("writes session.ended from the saved folder: duration, how, minutes, stops and companion latency", () => {
  const dir = folder("a", "s-3", { summary: true });
  recordSessionEnded({ childId: CHILD, sessionDir: dir, how: "ended_normally", result: "completed" });
  const [row] = rows("session.ended");
  expect(row.payload).toMatchObject({ sessionId: "s-3", startedAt: "2026-12-03T15:00:00.000Z", endedAt: "2026-12-03T15:30:00.000Z",
    durationMs: 30 * 60_000, how: "ended_normally", result: "completed", stops: { played: 2, completed: 1 },
    companionLatency: { count: 1, p50Ms: 1500, p90Ms: 1500 } });
  expect((row.payload.minutes as { total: number }).total).toBe(30);
});

it("a chart write that fails logs and never throws into the session", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  fs.mkdirSync(path.join(root, "charts", "lab-broken.db")); // a chart that cannot be opened
  const dir = folder("b", "s-4", { summary: true });
  expect(() => recordSessionEnded({ childId: "lab-broken", sessionDir: dir, how: "closed", result: "stopped" })).not.toThrow();
  await expect(recordSessionStarted({ childId: "lab-broken", sessionId: "s-4", subject: null, homeworkId: null, companion: null,
    startedAt: "2026-12-03T15:00:00.000Z", gitCommit: null, userAgent: null, network: async () => ({ interface: null, vpnLikely: null }) })).resolves.toBeUndefined();
  const failed = error.mock.calls.filter(call => String(call[0]).includes("🎮 [session-ledger] [write] [failed] child=lab-broken"));
  expect(failed).toHaveLength(2);
});

it("never creates a chart for a child who has none", async () => {
  await recordSessionStarted({ childId: "lab-nobody", sessionId: "s-5", subject: null, homeworkId: null, companion: null,
    startedAt: "2026-12-03T15:00:00.000Z", gitCommit: null, userAgent: null, network: async () => ({ interface: null, vpnLikely: null }) });
  expect(fs.existsSync(path.join(root, "charts", "lab-nobody.db"))).toBe(false);
});

it("at startup, a session that started but never ended is closed as recovered_after_crash at its last event", async () => {
  const crashed = folder("c", "s-6", { lastTs: "2026-12-03T15:12:00.000Z" });
  folder("d", "s-7"); // never started under the ledger (older session): left for the backfill, not called a crash
  await recordSessionStarted({ childId: CHILD, sessionId: "s-6", subject: null, homeworkId: null, companion: null,
    startedAt: "2026-12-03T15:00:00.000Z", gitCommit: null, userAgent: null, network: async () => ({ interface: null, vpnLikely: null }) });
  expect(sessionFolderFacts(crashed)?.lastEventAt).toBe("2026-12-03T15:12:00.000Z");
  expect(recoverUnendedSessions(path.join(root, "logs", "sessions"))).toBe(1);
  expect(recoverUnendedSessions(path.join(root, "logs", "sessions"))).toBe(0);
  const ended = rows("session.ended");
  expect(ended).toHaveLength(1);
  expect(ended[0].payload).toMatchObject({ sessionId: "s-6", how: "recovered_after_crash", endedAt: "2026-12-03T15:12:00.000Z", durationMs: 12 * 60_000 });
});

it("the recorder's finalize writes the end row, and its metadata names the chart child", async () => {
  const { SessionDebugRecorder, finalizeSessionDebugPacket } = await import("./session-debug-recorder");
  const recorder = new SessionDebugRecorder({ rootDir: path.join(root, "logs", "sessions"), sessionId: "s-8", childName: "Lab", chartChildId: CHILD,
    homeworkId: "hw-8", subject: "homework", mode: "test", enabled: true });
  expect(JSON.parse(fs.readFileSync(path.join(recorder.sessionDir, "metadata.json"), "utf8"))).toMatchObject({ chartChildId: CHILD, homeworkId: "hw-8" });
  const session = { debugPacketFinalized: false, debugRecorder: recorder, chartChildId: CHILD, turnSM: { getState: () => "IDLE" }, roundNumber: 0, isEnding: false,
    childName: "Lab", sessionId: "s-8", currentCanvasState: null, pendingGameStart: null, wbActive: false, wbRound: 0, spellCheckSessionActive: false,
    activeSpellCheckWord: "", conversationHistory: [], rewardEngine: { getRewardLog: () => [] } };
  finalizeSessionDebugPacket(session, "disconnected", {});
  const [row] = rows("session.ended");
  expect(row.payload).toMatchObject({ sessionId: "s-8", how: "closed", result: "disconnected" });
});
