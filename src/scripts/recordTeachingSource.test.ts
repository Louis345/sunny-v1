import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { isoWeek, teachingSources } from "../chart/teachingSource";
import { recordTeachingSource } from "./recordTeachingSource";

// Contract 71: a value report must say who taught that week. If a parent drilled the words at the kitchen table, a rise in
// her scores is not Sunny's alone; the report can only say so if a parent recorded it.
const CHILD = "lab-child";
let root: string;
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  root = fs.mkdtempSync(path.join(os.tmpdir(), "teaching-who-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "UTC");
  openChart(CHILD).close();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
const events = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db); } finally { db.close(); } };

it("ISO weeks follow the calendar standard, including the year boundary", () => {
  expect(isoWeek("2026-12-03")).toBe("2026-W49");
  expect(isoWeek("2026-01-01")).toBe("2026-W01");
  expect(isoWeek("2027-01-01")).toBe("2026-W53");
  expect(isoWeek("2024-12-30")).toBe("2025-W01");
});

it("records a parent's row; a later row for the same week supersedes it and both stay in the record", () => {
  recordTeachingSource({ childId: CHILD, subject: "spelling", isoWeek: "2026-W49", who: "sunny", note: null, now: new Date("2026-12-03T20:00:00.000Z") });
  recordTeachingSource({ childId: CHILD, subject: "spelling", isoWeek: "2026-W49", who: "both", note: "practised at dinner too", now: new Date("2026-12-04T20:00:00.000Z") });
  recordTeachingSource({ childId: CHILD, subject: "math", isoWeek: "2026-W49", who: "school_only", note: null, now: new Date("2026-12-04T20:00:00.000Z") });
  const rows = events().filter(row => row.type === "teaching.source");
  expect(rows).toHaveLength(3);
  expect(rows.every(row => row.actor === "parent")).toBe(true);
  const latest = teachingSources(events());
  expect(latest.get("spelling|2026-W49")).toMatchObject({ who: "both", note: "practised at dinner too" });
  expect(latest.get("math|2026-W49")).toMatchObject({ who: "school_only" });
});

it("refuses a bad week or an unknown who", () => {
  expect(() => recordTeachingSource({ childId: CHILD, subject: "spelling", isoWeek: "2026-49", who: "sunny", note: null })).toThrow();
  expect(() => recordTeachingSource({ childId: CHILD, subject: "spelling", isoWeek: "2026-W49", who: "tutor" as never, note: null })).toThrow();
  expect(events().filter(row => row.type === "teaching.source")).toHaveLength(0);
});
