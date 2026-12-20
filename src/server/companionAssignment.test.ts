import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as assignment from "../chart/companionAssignment";
import { NOT_LEARNING_EVIDENCE } from "../chart/spelling/projections";
import { getChildChart } from "../profiles/childChart";

/**
 * Companion swap plan, step 5: who her companion is, is one dated row in her own chart. The newest row is the one
 * reference a swap changes; the older rows are the history her companions are told as facts. It is never learning
 * evidence.
 */
const roots: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); roots.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })); });

function tempRoot(withChartDir: boolean): string {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-assignment-"));
  roots.push(rootDir);
  if (withChartDir) vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "charts"));
  else vi.stubEnv("SUNNY_CHART_DIR", "");
  const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), "children.config.json"), "utf8")) as { childCompanionIds: Record<string, string> };
  config.childCompanionIds = { tester: "elli" };
  fs.writeFileSync(path.join(rootDir, "children.config.json"), JSON.stringify(config));
  fs.mkdirSync(path.join(rootDir, "src", "context", "tester"), { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), "src/context/qa_map/learning_profile.json"), path.join(rootDir, "src", "context", "tester", "learning_profile.json"));
  return rootDir;
}

describe("her companion is a dated row in her chart", () => {
  it("has nothing assigned until a row is written", () => {
    tempRoot(true);
    expect(assignment.assignedCompanionId("tester")).toBeNull();
    expect(assignment.readCompanionAssignments("tester")).toEqual([]);
  });

  it("keeps every assignment with its date, and the newest one is current", () => {
    tempRoot(true);
    expect(assignment.assignCompanion("tester", { companionId: "hikari", fromCompanionId: "elli", via: "operator", at: "2026-01-05T10:00:00.000Z" })).toBe("written");
    expect(assignment.assignCompanion("tester", { companionId: "matilda", fromCompanionId: "hikari", via: "door_swap", at: "2026-01-19T10:00:00.000Z" })).toBe("written");
    expect(assignment.assignedCompanionId("tester")).toBe("matilda");
    expect(assignment.readCompanionAssignments("tester")).toEqual([
      { companionId: "hikari", fromCompanionId: "elli", via: "operator", at: "2026-01-05T10:00:00.000Z" },
      { companionId: "matilda", fromCompanionId: "hikari", via: "door_swap", at: "2026-01-19T10:00:00.000Z" },
    ]);
  });

  it("writes the same assignment only once", () => {
    tempRoot(true);
    const row = { companionId: "hikari", fromCompanionId: "elli", via: "door_swap" as const, at: "2026-01-05T10:00:00.000Z" };
    expect(assignment.assignCompanion("tester", row)).toBe("written");
    expect(assignment.assignCompanion("tester", row)).toBe("duplicate");
    expect(assignment.readCompanionAssignments("tester")).toHaveLength(1);
  });

  it("her chart resolves the assigned companion ahead of the config", () => {
    const rootDir = tempRoot(true);
    expect(getChildChart("tester", { rootDir }).companion.presetId).toBe("elli");
    assignment.assignCompanion("tester", { companionId: "hikari", fromCompanionId: "elli", via: "door_swap", at: "2026-01-05T10:00:00.000Z" });
    const chart = getChildChart("tester", { rootDir });
    expect(chart.companion.presetId).toBe("hikari");
    expect(chart.companion.displayName).toBe("Hikari");
  });

  it("refuses to assign when there is no chart folder, and nothing changes", () => {
    const rootDir = tempRoot(false);
    expect(assignment.assignCompanion("tester", { companionId: "hikari", via: "operator", at: "2026-01-05T10:00:00.000Z" })).toBe("blocked");
    expect(getChildChart("tester", { rootDir }).companion.presetId).toBe("elli");
  });

  it("is never learning evidence", () => {
    expect(NOT_LEARNING_EVIDENCE.has("companion.assigned")).toBe(true);
  });
});
