/**
 * Every session is recorded (contract 70, owner 2026-12-03): one `session.started` and one `session.ended` row per
 * session in the child's chart, so a year from now we can ask when, how often and how long she used Sunny.
 * These are interaction facts, never learning evidence. Recording never blocks or breaks a session: every write is
 * caught and logged as ` 🎮 [session-ledger] [write] [failed]`, and the ledger never creates a chart that is not there.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { openChart, type ChartDatabase } from "../chart/db";
import { chartPath } from "../chart/guard";
import { factId, type Payloads } from "../chart/spelling/schemas";
import { recordFact } from "../chart/spelling/record";
import { sessionMinutes } from "../engine/sessionTime";
import type { LearningCycleRecordV2 } from "../engine/learningCycleRepository";
import { childIdFromSessionName } from "../shared/childRegistry";
import { companionPlaybackLatencies, latencyPercentile } from "./companionSessionBaseline";

export type NetworkFacts = { interface: string | null; vpnLikely: boolean | null };
type Row = Record<string, unknown>;
const UNKNOWN_NETWORK: NetworkFacts = { interface: null, vpnLikely: null };
const reason = (error: unknown) => error instanceof Error ? error.message : String(error);
/** Chart text fields are trimmed, non-empty and at most 4096 characters; anything else is unknown. */
const clean = (value: unknown): string | null => typeof value === "string" && value.trim() ? value.trim().slice(0, 4096) : null;
const instant = (value: unknown): string | null => {
  const at = typeof value === "string" || typeof value === "number" ? Date.parse(String(value)) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};

/** Default-route interface and whether it looks like a VPN tunnel (Saori's VPN doubled latency). Best effort, bounded. */
export function probeDefaultRoute(timeoutMs = 1500): Promise<NetworkFacts> {
  const [command, args, pattern] = process.platform === "darwin"
    ? ["route", ["-n", "get", "default"], /interface:\s*(\S+)/]
    : ["ip", ["route", "show", "default"], /\bdev\s+(\S+)/];
  return new Promise(resolve => {
    try {
      execFile(command as string, args as string[], { timeout: timeoutMs }, (error, stdout) => {
        const name = error ? null : String(stdout).match(pattern as RegExp)?.[1] ?? null;
        if (error) console.log(` 🎮 [session-ledger] [network] [unknown] reason=${reason(error)}`);
        resolve(name ? { interface: name, vpnLikely: /^(utun|ipsec|ppp|tun|tap|wg)/i.test(name) } : UNKNOWN_NETWORK);
      });
    } catch (error) {
      console.log(` 🎮 [session-ledger] [network] [unknown] reason=${reason(error)}`);
      resolve(UNKNOWN_NETWORK);
    }
  });
}

/** Opens this child's existing chart, runs one write, closes it. Any failure is logged and swallowed by design. */
export function withLedgerChart<T>(childId: string, what: string, write: (db: ChartDatabase) => T): T | undefined {
  try {
    if (!process.env.SUNNY_CHART_DIR?.trim() || process.env.SUNNY_CERTIFICATION_RUN_ID?.trim()) return undefined;
    if (!fs.existsSync(chartPath(childId, {}))) {
      console.log(` 🎮 [session-ledger] [write] [skipped] child=${childId} what=${what} reason=no_chart`);
      return undefined;
    }
    const db = openChart(childId);
    try { return write(db); } finally { db.close(); }
  } catch (error) {
    console.error(` 🎮 [session-ledger] [write] [failed] child=${childId} what=${what} reason=${reason(error)}`);
    return undefined;
  }
}

export const hasFact = (db: ChartDatabase, id: string) => Boolean(db.sql.prepare("SELECT 1 FROM events WHERE event_id=?").get(id));

export type SessionStartInput = {
  childId: string; sessionId: string; subject: string | null; homeworkId: string | null; companion: string | null;
  startedAt: string; gitCommit: string | null; userAgent: string | null; network?: () => Promise<NetworkFacts>;
};

export function sessionStartedPayload(input: Omit<SessionStartInput, "network">, network: NetworkFacts, source: Payloads["session.started"]["source"]): Payloads["session.started"] {
  return { sessionId: input.sessionId, childId: input.childId, subject: clean(input.subject), homeworkId: clean(input.homeworkId), companion: clean(input.companion),
    startedAt: instant(input.startedAt) ?? new Date().toISOString(), gitCommit: clean(input.gitCommit === "unknown" ? null : input.gitCommit),
    host: source === "live" ? clean(os.hostname()) : null, userAgent: clean(input.userAgent),
    network: { interface: clean(network.interface), vpnLikely: network.vpnLikely ?? null }, source };
}

/** Never rejects. */
export async function recordSessionStarted(input: SessionStartInput): Promise<void> {
  let network = UNKNOWN_NETWORK;
  try { network = await (input.network ?? probeDefaultRoute)(); }
  catch (error) { console.log(` 🎮 [session-ledger] [network] [unknown] reason=${reason(error)}`); }
  withLedgerChart(input.childId, "session.started", db => {
    const payload = sessionStartedPayload(input, network, "live");
    recordFact(db, "session.started", payload, { occurred_at: payload.startedAt });
    console.log(` 🎮 [session-ledger] [started] [recorded] child=${input.childId} session=${input.sessionId} network=${network.interface ?? "unknown"} vpn=${network.vpnLikely ?? "unknown"}`);
  });
}

function readRows(file: string): Row[] {
  try {
    return fs.readFileSync(file, "utf8").split("\n").flatMap(line => { try { return line.trim() ? [JSON.parse(line) as Row] : []; } catch { return []; } });
  } catch { return []; }
}

export type SessionFolderFacts = {
  sessionId: string; childId: string | null; subject: string | null; homeworkId: string | null; startedAt: string; gitCommit: string | null;
  endedAt: string | null; result: string | null; lastEventAt: string | null;
  stops: { played: number; completed: number }; companionLatency: { count: number; p50Ms: number | null; p90Ms: number | null };
};

/** What a saved session folder says about itself, or undefined when it has no readable metadata. */
export function sessionFolderFacts(sessionDir: string): SessionFolderFacts | undefined {
  let metadata: Row;
  try { metadata = JSON.parse(fs.readFileSync(path.join(sessionDir, "metadata.json"), "utf8")) as Row; }
  catch { return undefined; }
  const sessionId = clean(metadata.sessionId), startedAt = instant(metadata.startedAt);
  if (!sessionId || !startedAt) return undefined;
  let summary = "";
  try { summary = fs.readFileSync(path.join(sessionDir, "summary.md"), "utf8"); } catch { /* no summary: the session never finalized */ }
  const events = readRows(path.join(sessionDir, "events.ndjson"));
  const traces = readRows(path.join(sessionDir, "game-traces.ndjson"));
  const times = [...events, ...traces].map(row => Date.parse(String(row.ts ?? ""))).filter(Number.isFinite);
  const played = new Set<string>(), completed = new Set<string>();
  for (const row of traces) {
    if (typeof row.nodeId !== "string" || !row.nodeId) continue;
    played.add(row.nodeId);
    if (row.phase === "closed" || row.type === "game_complete" || row.type === "node_complete") completed.add(row.nodeId);
  }
  const latencies = companionPlaybackLatencies(events);
  const childName = clean(metadata.child);
  return {
    sessionId, startedAt, subject: clean(metadata.subject), homeworkId: clean(metadata.homeworkId), gitCommit: clean(metadata.gitCommit === "unknown" ? null : metadata.gitCommit),
    childId: clean(metadata.chartChildId) ?? (childName ? childIdFromSessionName(childName) : null),
    endedAt: instant(summary.match(/^endedAt: (\S+)/m)?.[1]), result: clean(summary.match(/^result: (\S+)/m)?.[1]),
    lastEventAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
    stops: { played: played.size, completed: completed.size },
    companionLatency: { count: latencies.length, p50Ms: latencyPercentile(latencies, 0.5) ?? null, p90Ms: latencyPercentile(latencies, 0.9) ?? null },
  };
}

export function sessionEndedPayload(sessionDir: string, facts: SessionFolderFacts, how: Payloads["session.ended"]["how"], result: string | null,
  cycle?: Pick<LearningCycleRecordV2, "nodes"> | null): Payloads["session.ended"] {
  const start = Date.parse(facts.startedAt);
  const end = Math.max(start, Date.parse(facts.endedAt ?? facts.lastEventAt ?? facts.startedAt));
  let minutes: Payloads["session.ended"]["minutes"] = null;
  try { minutes = sessionMinutes(sessionDir, cycle) ?? null; }
  catch (error) { console.log(` 🎮 [session-ledger] [minutes] [unknown] session=${facts.sessionId} reason=${reason(error)}`); }
  return { sessionId: facts.sessionId, startedAt: facts.startedAt, endedAt: new Date(end).toISOString(), durationMs: end - start, how, result: clean(result),
    minutes, stops: facts.stops, companionLatency: facts.companionLatency };
}

/** Writes this session's end row unless one exists. Returns true when a row was written. */
export function writeSessionEnded(db: ChartDatabase, sessionDir: string, facts: SessionFolderFacts, how: Payloads["session.ended"]["how"],
  result: string | null, cycle?: Pick<LearningCycleRecordV2, "nodes"> | null): boolean {
  if (hasFact(db, factId("session.ended", { sessionId: facts.sessionId }))) return false;
  const payload = sessionEndedPayload(sessionDir, facts, how, result, cycle);
  recordFact(db, "session.ended", payload, { occurred_at: payload.endedAt });
  console.log(` 🎮 [session-ledger] [ended] [recorded] child=${db.childId} session=${facts.sessionId} how=${how} duration_ms=${payload.durationMs}`);
  return true;
}

/** Called from the recorder's finalize. Never throws. */
export function recordSessionEnded(input: { childId: string; sessionDir: string; how: "closed" | "ended_normally"; result: string | null;
  cycle?: Pick<LearningCycleRecordV2, "nodes"> | null }): void {
  const facts = sessionFolderFacts(input.sessionDir);
  if (!facts) { console.error(` 🎮 [session-ledger] [write] [failed] child=${input.childId} what=session.ended reason=folder_unreadable`); return; }
  withLedgerChart(input.childId, "session.ended", db => writeSessionEnded(db, input.sessionDir, facts, input.how, input.result, input.cycle));
}

/** Every session folder under a session log root (YYYY/MM/<folder>), oldest first. */
export function listSessionFolders(root: string): string[] {
  const dirs = (dir: string) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(dir, e.name)).sort(); } catch { return []; } };
  return dirs(root).flatMap(dirs).flatMap(dirs).filter(dir => fs.existsSync(path.join(dir, "metadata.json")));
}

/**
 * Startup: a session that has a started row but no ended row ended without finalizing (crash, kill, power).
 * It is closed as recovered_after_crash at its last recorded event. Older folders without a started row are left for
 * the backfill script, never called crashes. Returns how many were recovered.
 */
export function recoverUnendedSessions(root: string): number {
  const byChild = new Map<string, Array<{ dir: string; facts: SessionFolderFacts }>>();
  for (const dir of listSessionFolders(root)) {
    const facts = sessionFolderFacts(dir);
    if (!facts?.childId) continue;
    byChild.set(facts.childId, [...(byChild.get(facts.childId) ?? []), { dir, facts }]);
  }
  let recovered = 0;
  for (const [childId, folders] of byChild) {
    withLedgerChart(childId, "session.ended:recovery", db => {
      for (const { dir, facts } of folders) {
        try {
          if (!hasFact(db, factId("session.started", { sessionId: facts.sessionId }))) continue;
          if (writeSessionEnded(db, dir, { ...facts, endedAt: null }, "recovered_after_crash", facts.result)) recovered += 1;
        } catch (error) {
          console.error(` 🎮 [session-ledger] [write] [failed] child=${childId} what=session.ended:recovery session=${facts.sessionId} reason=${reason(error)}`);
        }
      }
    });
  }
  console.log(` 🎮 [session-ledger] [recovery] [done] recovered=${recovered}`);
  return recovered;
}
