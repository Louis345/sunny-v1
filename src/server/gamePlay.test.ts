import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { validatePayload } from "../chart/eventTypes";
import { gamePlayFact, recordGamePlay } from "./gamePlay";

// PLAY-01 (owner 2026-12-21: "everything should be recorded"). A child won chess as her tutor prize and played it for
// about an hour, but the only trace was one ` 🎮 [bonus] [prize] [playing]` line: chess already measures each game
// (result, moves, level, captures, undos, hints, time) and posts it to its parent, and the player that hosts it only
// used that message to close itself. Why a human caught it: he asked what she liked about chess and nobody could say.
// Why logs did not: the game logs to the browser console, which the kiosk never sees. Why the lab missed it: no
// invariant said a played game must reach her chart.
const CHILD = "lab-child";
const startedAt = "2026-12-21T13:00:00.000Z";
const endedAt = "2026-12-21T13:09:30.000Z";
const chessFinish = { completed: true, accuracy: 1, flaggedWords: [], xpEarned: 30, timeSpent_ms: 570000, result: "win", moves: 31, level: 2, kidCaptures: 9, undos: 3, hints: 1,
  vitalSigns: { activeDuration_ms: 570000, idleEvents: 2, abandonments: 0, reengagements: 1, frustrationSignals: ["undo_streak"], flowSignals: ["checkmate_win"] } };

describe("which chart row a played game becomes", () => {
  it("a finished chess game keeps its result, length, level and how she played it", () => {
    expect(gamePlayFact({ gameId: "chess", from: "prize", endedBy: "finished", startedAt, endedAt, result: chessFinish })).toEqual({
      gameId: "chess", from: "prize", outcome: "win", startedAt, endedAt, ms: 570000,
      moves: 31, level: 2, captures: 9, undos: 3, hints: 1, idleEvents: 2,
    });
  });

  it("leaving before the game ends is recorded as left, with how long she stayed", () => {
    expect(gamePlayFact({ gameId: "chess", from: "call", endedBy: "left", startedAt, endedAt })).toEqual({
      gameId: "chess", from: "call", outcome: "left", startedAt, endedAt, ms: 570000,
      moves: null, level: null, captures: null, undos: null, hints: null, idleEvents: null,
    });
  });

  it("a game without its own numbers (an arcade round) still records that it was played", () => {
    expect(gamePlayFact({ gameId: "space-invaders", from: "call", endedBy: "finished", startedAt, endedAt, result: { completed: true } }))
      .toMatchObject({ gameId: "space-invaders", outcome: "finished", ms: 570000, moves: null });
  });

  it("rejects what is not a played game: no game, unknown source, or times out of order", () => {
    expect(gamePlayFact({ gameId: "", from: "prize", endedBy: "finished", startedAt, endedAt })).toBeNull();
    expect(gamePlayFact({ gameId: "chess", from: "somewhere", endedBy: "finished", startedAt, endedAt })).toBeNull();
    expect(gamePlayFact({ gameId: "chess", from: "prize", endedBy: "finished", startedAt: endedAt, endedAt: startedAt })).toBeNull();
    expect(gamePlayFact({ gameId: "chess", from: "prize", endedBy: "finished", startedAt: "yesterday", endedAt })).toBeNull();
  });

  it("every row passes the chart's own schema", () => {
    const fact = gamePlayFact({ gameId: "chess", from: "prize", endedBy: "finished", startedAt, endedAt, result: chessFinish })!;
    expect(() => validatePayload("game.played", fact)).not.toThrow();
  });
});

describe("a played game reaches her chart", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "game-play-"));
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
    vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    openChart(CHILD).close();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
  const rows = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db).filter(row => row.type === "game.played"); } finally { db.close(); } };

  it("writes one row, dated when the game ended, and a repeat of the same game adds nothing", () => {
    const body = { gameId: "chess", from: "prize", endedBy: "finished", startedAt, endedAt, result: chessFinish };
    expect(recordGamePlay(CHILD, body)).toBe("recorded");
    expect(recordGamePlay(CHILD, body)).toBe("recorded");
    const written = rows();
    expect(written).toHaveLength(1);
    expect(written[0].occurred_at).toBe(endedAt);
    expect(written[0].payload).toMatchObject({ gameId: "chess", outcome: "win", moves: 31 });
  });

  it("a bad body writes nothing and says why, and a child with no chart never throws", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(recordGamePlay(CHILD, { gameId: "chess" })).toBe("rejected");
    expect(rows()).toHaveLength(0);
    expect(() => recordGamePlay("lab-no-chart", { gameId: "chess", from: "prize", endedBy: "left", startedAt, endedAt })).not.toThrow();
  });
});
