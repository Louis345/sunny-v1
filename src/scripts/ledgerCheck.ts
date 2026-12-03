import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import type { ChartEvent } from "../chart/eventTypes";
import type { Payloads } from "../chart/spelling/schemas";
import { latestMathAnswers } from "../chart/mathAnswers";
import { familyDay } from "../utils/familyCalendar";

/**
 * Nightly recording check (contract 71): for one family day, per child, what her chart recorded (sessions started and
 * ended and how, minutes, AI cost, answers, rewards, failed ledger writes in a log) and the gaps. A report, never a gate:
 * it always exits 0. Read-only, so it can run from the nightly backup job.
 *
 *   npm run sunny:ledger:check -- [--day YYYY-MM-DD] [--log <server log path>]
 */
const FAILED = "[session-ledger] [write] [failed]";
export type ChildDay = { childId: string; started: number; ended: number; how: Record<string, number>; minutes: number; learningMinutes: number;
  aiUsageRows: number; costUsd: number | null; answers: { spelling: number; math: number }; rewards: number; failedWrites: number | null; gaps: string[] };

export function checkChildDay(childId: string, events: ChartEvent[], day: string, failedWrites: number | null): ChildDay {
  const onDay = (value: unknown) => typeof value === "string" && familyDay(value) === day;
  const starts = events.filter(event => event.type === "session.started" && onDay(event.payload.startedAt)).map(event => event.payload as Payloads["session.started"]);
  const ids = new Set(starts.map(row => row.sessionId));
  const ends = events.filter(event => event.type === "session.ended" && ids.has(String(event.payload.sessionId))).map(event => event.payload as Payloads["session.ended"]);
  const usage = events.filter(event => event.type === "ai_usage.recorded" && event.payload.familyDay === day).map(event => event.payload as Payloads["ai_usage.recorded"]);
  const priced = usage.filter(row => typeof row.costUsd === "number");
  const spelling = events.filter(event => event.type === "response.observed" && onDay(event.occurred_at));
  const math = latestMathAnswers(events).filter(row => onDay(row.observedAt));
  const rewards = events.filter(event => event.type === "reward.recorded" && onDay(event.payload.at ?? event.occurred_at));
  const how: Record<string, number> = {};
  for (const row of ends) how[row.how] = (how[row.how] ?? 0) + 1;
  const minutesOf = (row: Payloads["session.ended"]) => row.minutes?.total ?? row.durationMs / 60_000;
  const round = (value: number) => Math.round(value * 10) / 10;
  const answersIn = (sessionId: string) => spelling.filter(event => event.payload.sessionId === sessionId).length
    + math.filter(row => row.sourceId.includes(`:${sessionId}:`) || row.sourceId.endsWith(`:${sessionId}`)).length;
  const gaps: string[] = [];
  for (const row of starts) if (!ends.some(end => end.sessionId === row.sessionId)) gaps.push(`session ${row.sessionId} has no end row`);
  for (const row of ends) if ((row.minutes?.learning ?? 0) > 0 && answersIn(row.sessionId) === 0) gaps.push(`session ${row.sessionId} had ${round(row.minutes!.learning)} learning minutes and no answers recorded`);
  if (starts.length && !usage.length) gaps.push("sessions that day but no ai_usage rows");
  if (failedWrites) gaps.push(`${failedWrites} failed ledger writes in the log`);
  return { childId, started: starts.length, ended: ends.length, how, minutes: round(ends.reduce((sum, row) => sum + minutesOf(row), 0)),
    learningMinutes: round(ends.reduce((sum, row) => sum + (row.minutes?.learning ?? 0), 0)), aiUsageRows: usage.length,
    costUsd: priced.length ? Math.round(priced.reduce((sum, row) => sum + row.costUsd!, 0) * 100) / 100 : null,
    answers: { spelling: spelling.length, math: math.length }, rewards: rewards.length, failedWrites, gaps };
}

export function renderLedgerCheck(day: string, children: ChildDay[], logPath: string | null): string {
  const out = [`# Recording check ${day}`, ""];
  if (!children.length) out.push("- no charts found (SUNNY_CHART_DIR unset or empty)");
  for (const row of children) {
    const how = Object.entries(row.how).map(([name, n]) => `${n} ${name}`).join(", ") || "none";
    out.push(`## ${row.childId}`, "",
      `- Sessions: ${row.started} started, ${row.ended} ended (${how}); ${row.minutes} min (${row.learningMinutes} learning)`,
      `- AI cost: ${row.costUsd === null ? "not recorded" : `$${row.costUsd.toFixed(2)}`} (${row.aiUsageRows} usage rows)`,
      `- Answers recorded: ${row.answers.spelling} spelling, ${row.answers.math} math; reward rows: ${row.rewards}`,
      `- Failed ledger writes: ${row.failedWrites === null ? "no log given" : `${row.failedWrites} in ${logPath}`}`,
      `- Gaps: ${row.gaps.length ? row.gaps.join("; ") : "none"}`, "");
  }
  return out.join("\n");
}

/** Every child chart in SUNNY_CHART_DIR, read-only. Never throws: a child that cannot be read is listed with the reason. */
export function runLedgerCheck(options: { day: string; logPath?: string }): string {
  const dir = process.env.SUNNY_CHART_DIR?.trim();
  const ids = dir && fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => /^[a-z][a-z0-9_-]{0,63}\.db$/.test(name)).map(name => name.slice(0, -3)).sort() : [];
  const log = (() => { try { return options.logPath ? fs.readFileSync(options.logPath, "utf8").split("\n").filter(line => line.includes(FAILED)) : null; } catch { return null; } })();
  if (options.logPath && !log) console.error(` 🎮 [ledger-check] [log] [unreadable] path=${options.logPath}`);
  const children = ids.flatMap(childId => {
    try {
      const db = openChart(childId, { readonly: true });
      try {
        return [checkChildDay(childId, exportEvents(db), options.day, log ? log.filter(line => line.includes(`child=${childId} `)).length : null)];
      } finally { db.close(); }
    } catch (error) {
      console.error(` 🎮 [ledger-check] [child] [unreadable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
      return [{ childId, started: 0, ended: 0, how: {}, minutes: 0, learningMinutes: 0, aiUsageRows: 0, costUsd: null, answers: { spelling: 0, math: 0 }, rewards: 0,
        failedWrites: null, gaps: [`chart unreadable: ${error instanceof Error ? error.message : String(error)}`] }];
    }
  });
  console.error(` 🎮 [ledger-check] [done] [ok] day=${options.day} children=${children.length} gaps=${children.reduce((sum, row) => sum + row.gaps.length, 0)}`);
  return renderLedgerCheck(options.day, children, options.logPath ? path.resolve(options.logPath) : null);
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const arg = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1]?.trim() : undefined; };
  try {
    const day = arg("day") ?? familyDay(new Date(Date.now() - 86_400_000));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("--day must be YYYY-MM-DD");
    process.stdout.write(`${runLedgerCheck({ day, logPath: arg("log") })}\n`);
  } catch (error) {
    console.error(` 🎮 [ledger-check] [done] [failed] reason=${error instanceof Error ? error.message : String(error)}`);
  }
  process.exitCode = 0; // a report, never a gate
}
