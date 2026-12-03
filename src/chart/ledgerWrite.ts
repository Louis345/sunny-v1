import fs from "node:fs";
import { openChart, type ChartDatabase } from "./db";
import { chartPath } from "./guard";

/**
 * Contract 70: one guarded write of an interaction or usage fact to a child's existing chart. Never creates a chart,
 * never writes during a certification run, and never throws: a failure logs ` 🎮 [session-ledger] [write] [failed]`.
 */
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
    console.error(` 🎮 [session-ledger] [write] [failed] child=${childId} what=${what} reason=${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}
