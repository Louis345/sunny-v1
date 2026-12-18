import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordBoardSeen } from "../chart/boardSeen";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";

// SPEED-01 (owner, 2026-12-16): nobody knew how long a child waits between finishing a board and seeing the next one,
// only when the server published it. The kiosk's waiting screen already asks for the board's status; the first time it
// reads the new board as ready to play, that moment is one row in her chart. It measures; it decides nothing.
const CHILD = "lab-child", HOMEWORK = "lab-math";
const cycle = (publishedAt: string | null) => ({ childId: CHILD, homeworkId: HOMEWORK, domain: "math",
  boards: [{ boardId: `${HOMEWORK}:board:1`, kind: "baseline", publishedAt: "2026-12-16T15:00:00.000Z", nodeIds: ["n1"] },
    { boardId: `${HOMEWORK}:board:2`, kind: "successor", publishedAt, nodeIds: ["n2"] }] }) as unknown as LearningCycleRecordV2;

describe("board.seen: the first time her kiosk reads her new board as ready", () => {
  let root: string;
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    root = fs.mkdtempSync(path.join(os.tmpdir(), "board-seen-"));
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
    vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
    openChart(CHILD).close();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
  const rows = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db).filter(row => row.type === "board.seen"); } finally { db.close(); } };

  it("records one row when the kiosk first reads the published board, and later reads add nothing", () => {
    recordBoardSeen(cycle("2026-12-16T15:10:00.000Z"), "successor_published", new Date("2026-12-16T15:10:40.000Z"));
    recordBoardSeen(cycle("2026-12-16T15:10:00.000Z"), "successor_published", new Date("2026-12-16T15:15:00.000Z"));
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ actor: "system", occurred_at: "2026-12-16T15:10:40.000Z",
      payload: { homeworkId: HOMEWORK, boardId: `${HOMEWORK}:board:2`, subject: "math", publishedAt: "2026-12-16T15:10:00.000Z" } });
  });

  it("records nothing while the board is still building or when no stop can be played", () => {
    recordBoardSeen(cycle(null), "successor_preparing", new Date("2026-12-16T15:05:00.000Z"));
    recordBoardSeen(cycle("2026-12-16T15:10:00.000Z"), "needs_attention", new Date("2026-12-16T15:11:00.000Z"));
    expect(rows()).toHaveLength(0);
  });

  it("never throws into the kiosk's status read when the chart write fails", () => {
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "missing", "\u0000bad"));
    expect(() => recordBoardSeen(cycle("2026-12-16T15:10:00.000Z"), "successor_published", new Date())).not.toThrow();
  });
});
