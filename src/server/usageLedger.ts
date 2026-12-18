/**
 * What each session and each child cost (contract 70). Claude calls and voice use are added up in memory per open
 * session and written once at session end: one `ai_usage.recorded` row per (session, model, part) and one
 * `voice_usage.recorded` row per (session, provider, kind). A Claude call for a known child outside any session is
 * written on its own (sessionId null, its family day). Calls for no known child stay in logs/claude-usage only.
 * Usage facts, never learning evidence. Nothing here throws into a caller; chart failures are logged by the ledger.
 */
import { randomUUID } from "node:crypto";
import { AI_PRICE_TABLE_VERSION, claudeCostUsd, type TokenUsage } from "../shared/aiPriceTable";
import { recordFact } from "../chart/spelling/record";
import { familyDay } from "../utils/familyCalendar";
import { currentUsageContext, type UsageContext } from "./usageContext";
import { withLedgerChart } from "../chart/ledgerWrite";

type AiTotals = TokenUsage & { calls: number; costUsd: number | null; model: string; part: string; familyDay: string; nodeId?: string; boardId?: string };
type VoiceTotals = { provider: string; kind: "tts" | "stt"; requests: number; characters: number | null; seconds: number | null };
type Open = { childId: string; ai: Map<string, AiTotals>; voice: Map<string, VoiceTotals> };
const MAX_OPEN_SESSIONS = 50;
const open = new Map<string, Open>();
const reason = (error: unknown) => error instanceof Error ? error.message : String(error);

/** A session started: its usage is added up until flushSessionUsage, and the current connection's context names it. */
export function bindUsageSession(sessionId: string, childId: string): void {
  try {
    if (open.size >= MAX_OPEN_SESSIONS) {
      const oldest = open.keys().next().value as string;
      console.error(` 🎮 [usage-ledger] [open] [evicted] session=${oldest} reason=too_many_open_sessions`);
      open.delete(oldest);
    }
    open.set(sessionId, { childId, ai: new Map(), voice: new Map() });
    const context = currentUsageContext();
    if (context) { context.sessionId = sessionId; context.childId = childId; }
    console.log(` 🎮 [usage-ledger] [session] [opened] child=${childId} session=${sessionId}`);
  } catch (error) {
    console.error(` 🎮 [usage-ledger] [session] [open-failed] session=${sessionId} reason=${reason(error)}`);
  }
}

/** The open session this work belongs to: its own, or the child's one open session. */
function openSessionFor(context: UsageContext | undefined): [string, Open] | undefined {
  if (context?.sessionId && open.has(context.sessionId)) return [context.sessionId, open.get(context.sessionId)!];
  if (!context?.childId) return undefined;
  const mine = [...open.entries()].filter(([, session]) => session.childId === context.childId);
  return mine.length === 1 ? mine[0] : undefined;
}

const aiPayload = (sessionId: string | null, totals: AiTotals, source: "session" | "outside_session", callId: string | null) => ({
  sessionId, familyDay: totals.familyDay, model: totals.model.slice(0, 200), part: totals.part.slice(0, 200), calls: totals.calls,
  input: totals.input, output: totals.output, cacheRead: totals.cacheRead, cacheWrite: totals.cacheWrite,
  costUsd: totals.costUsd === null ? null : Math.round(totals.costUsd * 1e8) / 1e8, priceTableVersion: AI_PRICE_TABLE_VERSION, source, callId,
  ...(totals.nodeId ? { nodeId: totals.nodeId } : {}), ...(totals.boardId ? { boardId: totals.boardId } : {}),
});

export function noteClaudeUsage(input: { context: UsageContext | undefined; part: string; model: string; usage: TokenUsage; at?: Date }): void {
  try {
    const part = input.part.trim() || "unnamed", model = input.model.trim() || "unknown";
    const cost = claudeCostUsd(model, input.usage);
    const day = familyDay(input.at ?? new Date());
    const session = openSessionFor(input.context);
    // FREE-01: a game build's stop and board ride on its row, so cost per board reconciles to the ledger.
    const stop = { ...(input.context?.nodeId ? { nodeId: input.context.nodeId } : {}), ...(input.context?.boardId ? { boardId: input.context.boardId } : {}) };
    if (session) {
      const key = `${model}\u0000${part}\u0000${stop.nodeId ?? ""}\u0000${stop.boardId ?? ""}`;
      const row = session[1].ai.get(key) ?? { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0, model, part, familyDay: day, ...stop };
      session[1].ai.set(key, { ...row, calls: row.calls + 1, input: row.input + input.usage.input, output: row.output + input.usage.output,
        cacheRead: row.cacheRead + input.usage.cacheRead, cacheWrite: row.cacheWrite + input.usage.cacheWrite,
        costUsd: row.costUsd === null || cost === null ? null : row.costUsd + cost });
      return;
    }
    const childId = input.context?.childId;
    if (!childId) return;
    // Outside an open session (a board build, a late reply after the session ended): one row for this call.
    const sessionId = input.context?.sessionId ?? null;
    withLedgerChart(childId, "ai_usage.recorded", db => {
      recordFact(db, "ai_usage.recorded", aiPayload(sessionId, { ...input.usage, calls: 1, costUsd: cost, model, part, familyDay: day, ...stop },
        sessionId ? "session" : "outside_session", randomUUID()));
    });
  } catch (error) {
    console.error(` 🎮 [usage-ledger] [ai] [failed] reason=${reason(error)}`);
  }
}

export function noteVoiceUsage(input: { kind: "tts" | "stt"; provider: string; characters?: number; seconds?: number }, context = currentUsageContext()): void {
  try {
    const session = openSessionFor(context);
    if (!session) return;
    const key = `${input.provider}\u0000${input.kind}`;
    const row = session[1].voice.get(key) ?? { provider: input.provider, kind: input.kind, requests: 0, characters: null, seconds: null };
    session[1].voice.set(key, { ...row, requests: row.requests + 1,
      characters: input.characters === undefined ? row.characters : (row.characters ?? 0) + Math.max(0, Math.round(input.characters)),
      seconds: input.seconds === undefined ? row.seconds : (row.seconds ?? 0) + Math.max(0, input.seconds) });
  } catch (error) {
    console.error(` 🎮 [usage-ledger] [voice] [failed] reason=${reason(error)}`);
  }
}

/** Session end: its usage rows go to her chart once, and the session stops collecting. Never throws. */
export function flushSessionUsage(sessionId: string): void {
  const session = open.get(sessionId);
  if (!session) return;
  open.delete(sessionId);
  withLedgerChart(session.childId, "usage.flush", db => {
    db.sql.transaction(() => {
      for (const totals of session.ai.values()) recordFact(db, "ai_usage.recorded", aiPayload(sessionId, totals, "session", null));
      for (const voice of session.voice.values()) recordFact(db, "voice_usage.recorded", { sessionId, provider: voice.provider, kind: voice.kind,
        requests: voice.requests, characters: voice.characters, seconds: voice.seconds === null ? null : Math.round(voice.seconds * 10) / 10 });
    }).immediate();
    const cost = [...session.ai.values()].reduce<number | null>((sum, row) => sum === null || row.costUsd === null ? null : sum + row.costUsd, 0);
    console.log(` 🎮 [usage-ledger] [session] [recorded] child=${session.childId} session=${sessionId} ai_rows=${session.ai.size} voice_rows=${session.voice.size} cost_usd=${cost === null ? "unknown" : cost.toFixed(4)}`);
  });
}
