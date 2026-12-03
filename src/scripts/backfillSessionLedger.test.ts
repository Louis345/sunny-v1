import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { backfillSessionLedger } from "./backfillSessionLedger";

// Contract 70: sessions and AI usage from before the ledger existed are backfilled from the saved folders and daily
// totals, idempotently; --dry-run only counts.
let root: string;
const CHILD = "lab-child";
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-backfill-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
  vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "UTC");
  openChart(CHILD).close();
  const session = (name: string, id: string, summary: boolean) => {
    const dir = path.join(root, "sessions", "2026", "11", name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "metadata.json"), JSON.stringify({ sessionId: id, child: "Lab", chartChildId: CHILD, subject: "homework", startedAt: "2026-11-20T15:00:00.000Z" }));
    fs.writeFileSync(path.join(dir, "events.ndjson"), JSON.stringify({ ts: "2026-11-20T15:10:00.000Z", component: "screen", action: "report", screen: "board" }) + "\n");
    if (summary) fs.writeFileSync(path.join(dir, "summary.md"), "endedAt: 2026-11-20T15:20:00.000Z\nresult: completed\n");
  };
  session("a", "s-old-1", true);
  session("b", "s-old-2", false);
  fs.mkdirSync(path.join(root, "usage"), { recursive: true });
  fs.writeFileSync(path.join(root, "usage", "2026-11-20.json"), JSON.stringify({ "system:you-are-elli claude-sonnet-4-5": { calls: 2, model: "claude-sonnet-4-5", input: 1000, cacheRead: 0, cacheWrite: 0, output: 100 } }));
  fs.writeFileSync(path.join(root, "usage", "2026-11-21.json"), JSON.stringify({ "tools:x claude-sonnet-4-5": { calls: 1, model: "claude-sonnet-4-5", input: 1, cacheRead: 0, cacheWrite: 0, output: 1 } }));
  const care = path.join(root, "context", CHILD, "companion_care");
  fs.mkdirSync(care, { recursive: true });
  fs.writeFileSync(path.join(care, "elli.json"), JSON.stringify({ companionId: "elli", economy: { coins: 0, storeUnlocks: [], purchaseReceipts: ["store-1"] } }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
const rows = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db); } finally { db.close(); } };
const run = (dryRun: boolean) => backfillSessionLedger({ sessionRoot: path.join(root, "sessions"), usageDir: path.join(root, "usage"),
  contextRoot: path.join(root, "context"), dryRun, log: () => {} });

it("--dry-run counts what it would write and writes nothing", () => {
  expect(run(true)).toEqual({ [CHILD]: { "session.started": 2, "session.ended": 2, "ai_usage.recorded": 1, "reward.recorded": 1 } });
  expect(rows()).toHaveLength(0);
});

it("writes sessions, daily usage and rewards once and is safe to run twice", () => {
  run(false);
  expect(run(false)).toEqual({ [CHILD]: { "session.started": 0, "session.ended": 0, "ai_usage.recorded": 0, "reward.recorded": 0 } });
  const ended = rows().filter(row => row.type === "session.ended").map(row => row.payload);
  expect(ended.find(row => row.sessionId === "s-old-1")).toMatchObject({ how: "ended_normally", endedAt: "2026-11-20T15:20:00.000Z" });
  expect(ended.find(row => row.sessionId === "s-old-2")).toMatchObject({ how: "backfilled", endedAt: "2026-11-20T15:10:00.000Z" });
  expect(rows().filter(row => row.type === "session.started").every(row => row.payload.source === "backfilled")).toBe(true);
  const usage = rows().filter(row => row.type === "ai_usage.recorded").map(row => row.payload);
  expect(usage.find(row => row.familyDay === "2026-11-20")).toMatchObject({ sessionId: null, source: "daily_totals", calls: 2, input: 1000, output: 100 });
});

it("a day's totals go to a child only when she alone used Sunny that day, or to the child named on the command line", () => {
  const plain = backfillSessionLedger({ sessionRoot: path.join(root, "sessions"), usageDir: path.join(root, "usage"), contextRoot: path.join(root, "context"), dryRun: true, log: () => {} });
  expect(plain[CHILD]["ai_usage.recorded"]).toBe(1); // 2026-11-20 only; 2026-11-21 had no session (unattributed)
  const named = backfillSessionLedger({ sessionRoot: path.join(root, "sessions"), usageDir: path.join(root, "usage"), contextRoot: path.join(root, "context"),
    dryRun: true, usageChild: CHILD, log: () => {} });
  expect(named[CHILD]["ai_usage.recorded"]).toBe(2);
});
