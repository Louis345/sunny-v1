import type { Express, Request, Response } from "express";
import { withLedgerChart } from "../chart/ledgerWrite";
import type { Payloads } from "../chart/spelling/schemas";
import { recordFact } from "../chart/spelling/record";
import { leaveFarm } from "./farmGate";

/**
 * PLAY-01 (owner 2026-12-21: "everything should be recorded"). Each game she plays in the game player (a prize she won,
 * a game in a call, or a visit to her pet farm) becomes one `game.played` row in her chart, as the game itself measured it: how it ended, how
 * long she stayed, and, when the game counts them, moves, level, captures, undos, hints and idle moments. Play, not
 * learning evidence: nothing here decides anything.
 */
type GamePlay = Payloads["game.played"];
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const OUTCOMES = new Set(["win", "lose", "draw"]);
const count = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** The chart row for one played game, or null when the body is not a played game. */
export function gamePlayFact(body: unknown): GamePlay | null {
  const b = object(body);
  const gameId = typeof b.gameId === "string" ? b.gameId.trim().slice(0, 60) : "";
  const from = b.from === "prize" || b.from === "call" || b.from === "farm" ? b.from : null;
  const endedBy = b.endedBy === "finished" || b.endedBy === "left" ? b.endedBy : null;
  const startedAt = typeof b.startedAt === "string" && INSTANT.test(b.startedAt) ? b.startedAt : null;
  const endedAt = typeof b.endedAt === "string" && INSTANT.test(b.endedAt) ? b.endedAt : null;
  if (!gameId || !from || !endedBy || !startedAt || !endedAt) return null;
  const ms = Date.parse(endedAt) - Date.parse(startedAt);
  if (!(ms >= 0)) return null;
  const result = endedBy === "finished" ? object(b.result) : {};
  const outcome = endedBy === "left" ? "left" : typeof result.result === "string" && OUTCOMES.has(result.result) ? result.result as GamePlay["outcome"] : "finished";
  return {
    gameId, from, outcome, startedAt, endedAt, ms,
    moves: count(result.moves), level: count(result.level), captures: count(result.kidCaptures), undos: count(result.undos), hints: count(result.hints),
    idleEvents: count(object(result.vitalSigns).idleEvents),
  };
}

/** Writes the row; the same game sent twice is one row. Never throws: a chart failure logs and is skipped. */
export function recordGamePlay(childId: string, body: unknown): "recorded" | "rejected" {
  const fact = gamePlayFact(body);
  if (!fact) {
    console.warn(` 🎮 [game-play] [record] [rejected] child=${childId}`);
    return "rejected";
  }
  withLedgerChart(childId, "game-play", db => recordFact(db, "game.played", fact, { occurred_at: fact.endedAt }));
  console.log(` 🎮 [game-play] [record] [ok] child=${childId} game=${fact.gameId} from=${fact.from} outcome=${fact.outcome} ms=${fact.ms}${fact.moves !== null ? ` moves=${fact.moves}` : ""}${fact.level !== null ? ` level=${fact.level}` : ""}`);
  return "recorded";
}

export function setupGamePlayRoutes(app: Express): void {
  app.post("/api/game-play/:childId", (req: Request, res: Response) => {
    const childId = String(req.params.childId ?? "").trim().toLowerCase();
    if (!/^[a-z0-9-]{1,40}$/.test(childId)) return res.status(400).json({ ok: false, error: "bad_child" });
    if (object(req.body).from === "farm") leaveFarm(childId);
    const outcome = recordGamePlay(childId, req.body);
    return res.status(outcome === "recorded" ? 200 : 400).json({ ok: outcome === "recorded" });
  });
}
