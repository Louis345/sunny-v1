import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { retireGame, retiredGames } from "../chart/gameLibrary";
import { shelfFrom } from "./gameTrackRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";

// INSPECT-01 step 4 (owner 2026-12-21): "throwing away, discarding based off of data". A retire verdict was written down
// and the game stayed on her shelf, where it could be offered and built from again. Why a human caught it: he asked
// whether anything is ever discarded. Why logs did not: `game.retired` is written and looks final. Why the lab missed
// it: tests checked that the row was written, never that the shelf changed. Contract 64: retirement is the Planner's or
// a parent's; code never retires a game, it only stops listing one they retired.
const CHILD = "lab-child";
const played = (nodeId: string) => ({ nodeId, role: "baseline", title: `Game ${nodeId}`, state: "completed", implementationType: "generated-game", evidenceContract: {},
  artifactBinding: { artifactId: `${nodeId}-v1`, localArtifactPath: `/homework/games/${nodeId}.html` } });
const cycle = (homeworkId: string, nodes: unknown[], decisionHistory: unknown[] = []) =>
  ({ childId: CHILD, homeworkId, domain: "math", nodes, decisionHistory, observations: [] }) as unknown as LearningCycleRecordV2;
const now = { childId: CHILD, homeworkId: "hw-now", domain: "math" };

describe("a retired game leaves her shelf", () => {
  it("leaves out a game whose latest Planner verdict is retire, and keeps the rest", () => {
    const old = cycle("hw-old", [played("p1"), played("p2")], [{ createdAt: "2026-11-02T15:00:00.000Z", gameNotes: [{ nodeId: "p1", verdict: "retire", why: "no gain in two plays" }] }]);
    expect(shelfFrom([old], now).map(row => row.ref)).toEqual(["hw-old/p2"]);
  });

  it("goes by the latest verdict: a game judged retire and later reuse is back on her shelf", () => {
    const old = cycle("hw-old", [played("p1")], [
      { createdAt: "2026-11-02T15:00:00.000Z", gameNotes: [{ nodeId: "p1", verdict: "demote", why: "she quit early" }] },
      { createdAt: "2026-11-09T15:00:00.000Z", gameNotes: [{ nodeId: "p1", verdict: "keep", why: "the words came back right" }] },
    ]);
    expect(shelfFrom([old], now).map(row => row.ref)).toEqual(["hw-old/p1"]);
  });

  it("leaves out a game a parent retired", () => {
    const old = cycle("hw-old", [played("p1"), played("p2")]);
    expect(shelfFrom([old], now, new Set(["hw-old/p2"])).map(row => row.ref)).toEqual(["hw-old/p1"]);
  });
});

describe("a parent's retirement is a row in her chart", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "shelf-retire-"));
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
    vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    openChart(CHILD).close();
  });
  afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

  it("records it once as the parent's, and the shelf reads it back", () => {
    expect(retireGame(CHILD, "hw-old/p2", "approved after the monthly inspection")).toBe(true);
    expect(retireGame(CHILD, "hw-old/p2", "approved after the monthly inspection")).toBe(false);
    const db = openChart(CHILD, { readonly: true });
    const rows = (() => { try { return exportEvents(db).filter(row => row.type === "game.retired"); } finally { db.close(); } })();
    expect(rows.map(row => [row.actor, row.payload.homeworkId, row.payload.nodeId])).toEqual([["parent", "hw-old", "p2"]]);
    expect([...retiredGames(CHILD)]).toEqual(["hw-old/p2"]);
  });

  it("refuses a game name it cannot read, and reads an empty set when she has no chart", () => {
    expect(() => retireGame(CHILD, "not-a-game", "why")).toThrow("retire_game_ref");
    expect([...retiredGames("lab-no-chart")]).toEqual([]);
  });
});
