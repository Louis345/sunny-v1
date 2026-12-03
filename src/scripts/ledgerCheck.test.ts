import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChartEvent } from "../chart/eventTypes";
import { checkChildDay, renderLedgerCheck, runLedgerCheck } from "./ledgerCheck";

// Contract 71: the proof is only as good as the recording. A nightly check reads each child's chart for one family day
// and flags gaps (a session with no end row, learning minutes with no answers, sessions with no AI usage). It is a
// report, never a gate: it always exits 0.
beforeEach(() => { vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "UTC"); vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

let seq = 0;
const ev = (type: string, payload: Record<string, unknown>, occurred_at = "2026-11-20T15:00:00.000Z"): ChartEvent =>
  ({ event_id: `e${++seq}`, child_id: "lab-child", type, occurred_at, recorded_at: occurred_at, actor: "system", cites: [], payload, sequence: seq } as never);
const started = (sessionId: string, startedAt: string) => ev("session.started", { sessionId, childId: "lab-child", homeworkId: "hw", startedAt }, startedAt);
const ended = (sessionId: string, how: string, learning: number, total: number) => ev("session.ended", { sessionId, startedAt: "2026-11-20T15:00:00.000Z",
  endedAt: "2026-11-20T15:30:00.000Z", durationMs: total * 60_000, how, minutes: { learning, total } });

const events = [
  started("s1", "2026-11-20T15:00:00.000Z"), ended("s1", "ended_normally", 10, 20),
  started("s2", "2026-11-20T18:00:00.000Z"), ended("s2", "recovered_after_crash", 5, 8),
  started("s3", "2026-11-20T20:00:00.000Z"),
  started("s-other-day", "2026-11-19T20:00:00.000Z"),
  ev("response.observed", { sessionId: "s1", itemId: "i1", attempt: 1 }),
  ev("math.answer_observed", { homeworkId: "hw", observationId: "m1", sourceId: "activity:s1:b1", observedAt: "2026-11-20T15:10:00.000Z" }),
  ev("math.answer_observed", { homeworkId: "hw", observationId: "m1", sourceId: "activity:s1:b1", observedAt: "2026-11-20T15:10:00.000Z", assistance: { status: "assisted" } }),
  ev("reward.recorded", { companionId: "elli", receiptId: "r1", kind: "chest_opened", at: "2026-11-20T15:20:00.000Z", receipt: {} }),
];

it("counts one family day: sessions, how they ended, minutes, answers, rewards, and flags every gap", () => {
  const day = checkChildDay("lab-child", events, "2026-11-20", 2);
  expect(day).toMatchObject({ started: 3, ended: 2, how: { ended_normally: 1, recovered_after_crash: 1 }, minutes: 28, learningMinutes: 15,
    aiUsageRows: 0, costUsd: null, answers: { spelling: 1, math: 1 }, rewards: 1, failedWrites: 2 });
  expect(day.gaps).toEqual(expect.arrayContaining([
    expect.stringContaining("s3"), // no end row
    expect.stringContaining("s2"), // learning minutes, zero answers
    expect.stringContaining("no ai_usage rows"),
  ]));
  expect(day.gaps.some(gap => gap.includes("s1"))).toBe(false);
});

it("prints a short markdown summary and never fails, even with no charts at all", () => {
  const text = renderLedgerCheck("2026-11-20", [checkChildDay("lab-child", events, "2026-11-20", null)], null);
  expect(text).toContain("# Recording check 2026-11-20");
  expect(text).toContain("lab-child");
  expect(text).toMatch(/Gaps/);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-check-"));
  try {
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "missing"));
    const out = runLedgerCheck({ day: "2026-11-20" });
    expect(out).toContain("no charts found");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
