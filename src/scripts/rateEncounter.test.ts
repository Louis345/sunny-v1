import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordEncounterRating } from "./rateEncounter";

// FREE-01 (owner 2026-12-15): he wants Quest and Boss to be big ordeals and leaves the rest to the AI. Whether one felt
// like a big deal is a dated yes / no / can't tell from the owner, and separately from the child when she is asked,
// saved in her private chart with its source and stop. Recorded only; nothing in Sunny acts on it.
const CHILD = "lab-child";
let root: string;
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  root = fs.mkdtempSync(path.join(os.tmpdir(), "rate-encounter-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  openChart(CHILD).close();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
const rows = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db).filter(row => row.type === "encounter.rated"); } finally { db.close(); } };

it("saves the owner's and the child's ratings separately, each with its source, stop and day", () => {
  recordEncounterRating({ childId: CHILD, homeworkId: "hw-1", nodeId: "q1", role: "quest", rating: "yes", ratedBy: "owner", ratedOn: "2026-12-16", note: null });
  recordEncounterRating({ childId: CHILD, homeworkId: "hw-1", nodeId: "q1", role: "quest", rating: "cant_tell", ratedBy: "child", ratedOn: "2026-12-16", note: null });
  const saved = rows();
  expect(saved.map(row => [row.actor, row.payload.ratedBy, row.payload.rating, row.payload.nodeId])).toEqual([["parent", "owner", "yes", "q1"], ["child", "child", "cant_tell", "q1"]]);
});

it("refuses a rating that is not yes, no or can't tell", () => {
  expect(() => recordEncounterRating({ childId: CHILD, homeworkId: "hw-1", nodeId: "q1", role: "quest", rating: "maybe" as never, ratedBy: "owner", ratedOn: "2026-12-16", note: null })).toThrow();
  expect(rows()).toHaveLength(0);
});
