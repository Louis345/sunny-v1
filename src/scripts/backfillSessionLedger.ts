import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { openChart, type ChartDatabase } from "../chart/db";
import { chartPath } from "../chart/guard";
import { factId, type FactType, type Payloads } from "../chart/spelling/schemas";
import { recordFact } from "../chart/spelling/record";
import { AI_PRICE_TABLE_VERSION, claudeCostUsd } from "../shared/aiPriceTable";
import { rewardReceipts } from "../engine/rewardLedger";
import { listSessionFolders, sessionEndedPayload, sessionFolderFacts, sessionStartedPayload, type SessionFolderFacts } from "../server/sessionLedger";
import { defaultSessionLogRoot } from "../server/session-debug-recorder";
import { resolveContextRoot } from "../utils/contextRoot";
import { writeMathAnswers } from "../chart/mathAnswers";
import type { LearningCycleRecordV2 } from "../engine/learningCycleRepository";

/**
 * Contract 70 backfill: every saved session folder becomes session.started / session.ended rows (how=backfilled when
 * its end was never saved, ended at its last event), each logs/claude-usage/<day>.json becomes daily ai_usage rows
 * (sessionId null, source daily_totals), and companion care receipts become reward rows. Idempotent: a row already in
 * her chart is skipped, so it is safe to run twice. A day's usage totals name no child, so they go to the one child
 * who had sessions that day (or to --usage-child); other days are reported as unattributed and not written. Days that
 * already have live usage rows are skipped so nothing is counted twice.
 *
 *   npm run sunny:ledger:backfill -- --dry-run
 *   npm run sunny:ledger:backfill
 *
 * With --math-answers it also mirrors every saved math answer in her learning cycles as `math.answer_observed` rows
 * (contract 71), idempotently: an answer already in her chart as it stands is skipped.
 */
type Row = { type: FactType; payload: Record<string, unknown>; occurredAt: string };
type Counts = Record<string, Record<string, number>>;
const TYPES: FactType[] = ["session.started", "session.ended", "ai_usage.recorded", "reward.recorded"];
type UsageDay = Record<string, { calls?: number; model?: string; input?: number; cacheRead?: number; cacheWrite?: number; output?: number }>;
const count = (value: unknown) => Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0;

function sessionRows(dir: string, facts: SessionFolderFacts, startedIsLive: boolean): Row[] {
  const started = sessionStartedPayload({ childId: facts.childId!, sessionId: facts.sessionId, subject: facts.subject, homeworkId: facts.homeworkId,
    companion: null, startedAt: facts.startedAt, gitCommit: facts.gitCommit, userAgent: null }, { interface: null, vpnLikely: null }, "backfilled");
  const how: Payloads["session.ended"]["how"] = facts.endedAt ? (facts.result === "completed" ? "ended_normally" : "closed")
    : startedIsLive ? "recovered_after_crash" : "backfilled";
  const ended = sessionEndedPayload(dir, facts, how, facts.result);
  return [{ type: "session.started", payload: started, occurredAt: started.startedAt }, { type: "session.ended", payload: ended, occurredAt: ended.endedAt }];
}

function usageRows(file: string, day: string): Row[] {
  let totals: UsageDay;
  try { totals = JSON.parse(fs.readFileSync(file, "utf8")) as UsageDay; } catch { console.error(` 🎮 [ledger-backfill] [usage] [unreadable] file=${file}`); return []; }
  return Object.entries(totals).flatMap(([key, row]) => {
    const calls = count(row.calls);
    if (!calls) return [];
    const model = (row.model ?? key.split(" ").at(-1) ?? "unknown").trim() || "unknown";
    const part = (key.endsWith(` ${model}`) ? key.slice(0, -model.length - 1) : key).trim().slice(0, 200) || "unnamed";
    const usage = { input: count(row.input), output: count(row.output), cacheRead: count(row.cacheRead), cacheWrite: count(row.cacheWrite) };
    // Priced per average call, so a size-tiered price is not applied to a whole day's sum.
    const perCall = claudeCostUsd(model, { input: usage.input / calls, output: usage.output / calls, cacheRead: usage.cacheRead / calls, cacheWrite: usage.cacheWrite / calls });
    const payload: Payloads["ai_usage.recorded"] = { sessionId: null, familyDay: day, model: model.slice(0, 200), part, calls, ...usage,
      costUsd: perCall === null ? null : Math.round(perCall * calls * 1e8) / 1e8, priceTableVersion: AI_PRICE_TABLE_VERSION, source: "daily_totals", callId: null };
    return [{ type: "ai_usage.recorded" as const, payload, occurredAt: `${day}T12:00:00.000Z` }];
  });
}

const hasLiveUsage = (db: ChartDatabase, day: string) => Boolean(db.sql.prepare(
  "SELECT 1 FROM events WHERE type='ai_usage.recorded' AND json_extract(payload,'$.familyDay')=? AND json_extract(payload,'$.source')!='daily_totals' LIMIT 1").get(day));

/** Every saved math learning cycle of a child, read as saved (unreadable files are logged and skipped). */
function mathCycles(contextRoot: string, childId: string, log: (line: string) => void): LearningCycleRecordV2[] {
  const dir = path.join(contextRoot, childId, "homework", "cycles");
  const files = (() => { try { return fs.readdirSync(dir).filter(name => name.endsWith(".json")).sort(); } catch { return []; } })();
  return files.flatMap(name => {
    try {
      const cycle = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as LearningCycleRecordV2;
      return cycle?.domain === "math" && Array.isArray(cycle.observations) && Array.isArray(cycle.nodes) ? [cycle] : [];
    } catch (error) { log(` 🎮 [ledger-backfill] [math-answers] [unreadable] child=${childId} file=${name} reason=${error instanceof Error ? error.message : String(error)}`); return []; }
  });
}

export function backfillSessionLedger(options: { sessionRoot: string; usageDir: string; contextRoot: string; dryRun: boolean; usageChild?: string;
  mathAnswers?: boolean; log?: (line: string) => void }): Counts {
  const log = options.log ?? console.log;
  const folders = listSessionFolders(options.sessionRoot).flatMap(dir => { const facts = sessionFolderFacts(dir); return facts?.childId ? [{ dir, facts }] : []; });
  const childrenByDay = new Map<string, Set<string>>();
  for (const { facts } of folders) childrenByDay.set(facts.startedAt.slice(0, 10), (childrenByDay.get(facts.startedAt.slice(0, 10)) ?? new Set()).add(facts.childId!));
  const usageDays = (() => { try { return fs.readdirSync(options.usageDir).filter(name => /^\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort(); } catch { return []; } })();
  const chartDir = process.env.SUNNY_CHART_DIR?.trim();
  const children = new Set([...folders.map(row => row.facts.childId!), ...(options.usageChild ? [options.usageChild] : []),
    ...(chartDir && fs.existsSync(chartDir) ? fs.readdirSync(chartDir).filter(name => name.endsWith(".db")).map(name => name.slice(0, -3)) : [])]);
  const counts: Counts = {};
  let unattributed = 0;
  for (const name of usageDays) {
    const owners = childrenByDay.get(name.slice(0, 10));
    if (!options.usageChild && owners?.size !== 1) unattributed += 1;
  }
  for (const childId of [...children].sort()) {
    let db: ChartDatabase | undefined;
    try {
      if (!fs.existsSync(chartPath(childId, {}))) { log(` 🎮 [ledger-backfill] [child] [skipped] child=${childId} reason=no_chart`); continue; }
      db = openChart(childId, options.dryRun ? { readonly: true } : {});
      const chart = db;
      const exists = (row: Row) => Boolean(chart.sql.prepare("SELECT 1 FROM events WHERE event_id=?").get(factId(row.type, row.payload)));
      const rows: Row[] = [];
      for (const { dir, facts } of folders.filter(row => row.facts.childId === childId)) {
        const started = chart.sql.prepare("SELECT payload FROM events WHERE event_id=?").get(factId("session.started", { sessionId: facts.sessionId })) as { payload: string } | undefined;
        rows.push(...sessionRows(dir, facts, started ? JSON.parse(started.payload).source === "live" : false).filter(row => row.type !== "session.started" || !started));
      }
      for (const name of usageDays) {
        const day = name.slice(0, 10);
        const owner = options.usageChild ?? (childrenByDay.get(day)?.size === 1 ? [...childrenByDay.get(day)!][0] : undefined);
        if (owner !== childId || hasLiveUsage(chart, day)) continue;
        rows.push(...usageRows(path.join(options.usageDir, name), day));
      }
      const careDir = path.join(options.contextRoot, childId, "companion_care");
      for (const file of (() => { try { return fs.readdirSync(careDir).filter(name => name.endsWith(".json")); } catch { return []; } })()) {
        try {
          const plan = JSON.parse(fs.readFileSync(path.join(careDir, file), "utf8"));
          const companionId = typeof plan.companionId === "string" && plan.companionId.trim() ? plan.companionId.trim() : file.slice(0, -5);
          for (const receipt of rewardReceipts(plan)) rows.push({ type: "reward.recorded", payload: { companionId, ...receipt }, occurredAt: receipt.at ?? new Date().toISOString() });
        } catch (error) { log(` 🎮 [ledger-backfill] [rewards] [unreadable] child=${childId} file=${file} reason=${error instanceof Error ? error.message : String(error)}`); }
      }
      const missing = rows.filter(row => !exists(row));
      counts[childId] = Object.fromEntries(TYPES.map(type => [type, missing.filter(row => row.type === type).length]));
      if (!options.dryRun && missing.length) {
        chart.sql.transaction(() => { for (const row of missing) recordFact(chart, row.type, row.payload as never, { occurred_at: row.occurredAt }); }).immediate();
      }
      if (options.mathAnswers) {
        counts[childId]["math.answer_observed"] = mathCycles(options.contextRoot, childId, log)
          .reduce((sum, cycle) => sum + writeMathAnswers(chart, cycle, cycle.observations, options.dryRun), 0);
      }
      log(` 🎮 [ledger-backfill] [child] [${options.dryRun ? "would-write" : "written"}] child=${childId} ${Object.entries(counts[childId]).map(([type, n]) => `${type}=${n}`).join(" ")}`);
    } catch (error) {
      log(` 🎮 [ledger-backfill] [child] [failed] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    } finally {
      db?.close();
    }
  }
  log(` 🎮 [ledger-backfill] [done] dry_run=${options.dryRun} session_folders=${folders.length} usage_days=${usageDays.length} usage_days_unattributed=${unattributed}`);
  return counts;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const arg = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1]?.trim() : undefined; };
  try {
    backfillSessionLedger({ sessionRoot: arg("sessions") ?? defaultSessionLogRoot(), usageDir: arg("usage") ?? path.join(process.cwd(), "logs", "claude-usage"),
      contextRoot: arg("context") ?? resolveContextRoot(), dryRun: argv.includes("--dry-run"), usageChild: arg("usage-child")?.toLowerCase(), mathAnswers: argv.includes("--math-answers") });
  } catch (error) {
    console.error(` 🎮 [ledger-backfill] [failed] reason=${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
