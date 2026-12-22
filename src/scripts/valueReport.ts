import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { openChart } from "../chart/db";
import { chartPath } from "../chart/guard";
import { exportEvents } from "../chart/exportEvents";
import type { ChartEvent } from "../chart/eventTypes";
import type { LearningCycleRecordV2 } from "../engine/learningCycleRepository";
import { boardWaits, renderBoardWaits } from "../engine/boardWaits";
import { buildFreeBuilderReport, buildValueReport, renderFreeBuilderReport, renderValueReport } from "../engine/valueReport";
import { buildContentInspection, renderContentInspection } from "../engine/contentInspection";
import { resolveChildContextDir } from "../utils/contextRoot";
import { readBonusEvents, readBonusState } from "../bonus/bonusStore";
import { renderTutorDoorReport, tutorDoorReport } from "../bonus/tutorDoor";
import { gameAudit } from "../bonus/gameAudit";
import type { BonusState } from "../bonus/bonusPhase";
import { latestMathAnswers } from "../chart/mathAnswers";

/**
 * Does Sunny work? (contract 71). Read-only: her learning cycles and her chart in, a markdown (or --json) report out.
 *
 *   npm run sunny:report:value -- --child ila [--subject spelling|math] [--since 2026-11-01] [--json]
 *   npm run sunny:report:value -- --child <id> --free-builder --from 2026-12-16 --through 2027-01-14 [--json]   (FREE-01 trial rows)
 *   npm run sunny:report:value -- --child <id> --board-waits [--since 2026-12-01]   (SPEED-01: the wait between boards)
 *   npm run sunny:report:value -- --child <id> --tutor-door [--json]   (TUTOR-01: loops, mastery tests, retention gain)
 *   npm run sunny:report:value -- --child <id> --content [--json]   (INSPECT-01: each format and game, her missed items followed up, the tutor's checks)
 *   Add --from-backup <dir> to any of these to read a private backup folder instead of this machine's records (not --tutor-door).
 */
/** TUTOR-05: the tutor-door report with its games column (her math games beside a later plain check of the same skill). */
export function tutorDoorFor(state: BonusState, bonusEvents: Array<Record<string, unknown>>, cycles: LearningCycleRecordV2[], chartEvents: ChartEvent[]) {
  return tutorDoorReport(state, bonusEvents, gameAudit({ cycles, answers: latestMathAnswers(chartEvents), checks: state.checks }));
}

export function readCycles(childId: string, rootDir?: string): LearningCycleRecordV2[] {
  const dir = path.join(resolveChildContextDir(childId, { rootDir }), "homework", "cycles");
  const files = (() => { try { return fs.readdirSync(dir).filter(name => name.endsWith(".json")).sort(); } catch { return []; } })();
  return files.flatMap(name => {
    try {
      const cycle = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as LearningCycleRecordV2;
      return cycle?.schemaVersion === 2 && Array.isArray(cycle.observations) ? [cycle] : [];
    } catch (error) {
      console.error(` 🎮 [value-report] [cycle] [unreadable] child=${childId} file=${name} reason=${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  });
}

/** Her chart rows, read-only; an empty list (logged) when her chart is not on this machine. */
export function readChartEvents(childId: string): { events: ChartEvent[]; available: boolean } {
  try {
    if (!process.env.SUNNY_CHART_DIR?.trim() || !fs.existsSync(chartPath(childId, {}))) {
      console.error(` 🎮 [value-report] [chart] [unavailable] child=${childId} reason=no_chart`);
      return { events: [], available: false };
    }
    const db = openChart(childId, { readonly: true });
    try { return { events: exportEvents(db), available: true }; } finally { db.close(); }
  } catch (error) {
    console.error(` 🎮 [value-report] [chart] [unavailable] child=${childId} reason=${error instanceof Error ? error.message : String(error)}`);
    return { events: [], available: false };
  }
}

/** Her cycles and chart rows from a private backup folder (`<dir>/<child>/homework-cycles/*.json`, `<dir>/<child>/chart-events.ndjson`),
 * read-only, for the monthly inspection away from the kiosk (INSPECT-01). What cannot be read is skipped and logged. */
export function readBackup(dir: string, childId: string): { cycles: LearningCycleRecordV2[]; events: ChartEvent[] } {
  const root = path.join(dir, childId), cyclesDir = path.join(root, "homework-cycles");
  const names = (() => { try { return fs.readdirSync(cyclesDir).filter(name => name.endsWith(".json")).sort(); } catch { return []; } })();
  const cycles = names.flatMap(name => {
    try {
      const cycle = JSON.parse(fs.readFileSync(path.join(cyclesDir, name), "utf8")) as LearningCycleRecordV2;
      return cycle?.schemaVersion === 2 && Array.isArray(cycle.observations) ? [cycle] : [];
    } catch (error) {
      console.error(` 🎮 [value-report] [backup-cycle] [unreadable] child=${childId} file=${name} reason=${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  });
  const lines = (() => { try { return fs.readFileSync(path.join(root, "chart-events.ndjson"), "utf8").split("\n"); } catch { return []; } })();
  let skipped = 0;
  const events = lines.flatMap(line => { if (!line.trim()) return []; try { return [JSON.parse(line) as ChartEvent]; } catch { skipped += 1; return []; } });
  if (skipped) console.error(` 🎮 [value-report] [backup-chart] [lines-skipped] child=${childId} count=${skipped}`);
  return { cycles, events };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const arg = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1]?.trim() : undefined; };
  try {
    const childId = arg("child")?.toLowerCase();
    const since = arg("since");
    if (!childId) throw new Error("usage: --child <id> [--subject spelling|math] [--since YYYY-MM-DD] [--json] [--board-waits]");
    if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error("--since must be YYYY-MM-DD");
    const backupDir = arg("from-backup");
    const backup = backupDir ? readBackup(backupDir, childId) : null;
    const cycles = backup ? backup.cycles : readCycles(childId);
    const chart = backup ? { events: backup.events, available: backup.events.length > 0 } : readChartEvents(childId);
    if (argv.includes("--tutor-door")) {
      const report = tutorDoorFor(readBonusState(childId), readBonusEvents(childId), cycles, chart.events);
      console.error(` 🎮 [value-report] [tutor-door] [ok] child=${childId} loops=${report.loops.length} passed=${report.retention.length} games=${report.games.length} chart=${chart.available}`);
      process.stdout.write(`${argv.includes("--json") ? JSON.stringify(report, null, 2) : renderTutorDoorReport(report)}\n`);
    } else if (argv.includes("--free-builder")) {
      const from = arg("from"), through = arg("through");
      if (!from || !through || ![from, through].every(value => /^\d{4}-\d{2}-\d{2}$/.test(value))) throw new Error("--free-builder needs --from YYYY-MM-DD --through YYYY-MM-DD");
      const trial = buildFreeBuilderReport({ childId, cycles, events: chart.events, from, through });
      console.error(` 🎮 [value-report] [free-builder] [ok] child=${childId} games=${trial.mechanics.games} chart=${chart.available}`);
      process.stdout.write(`${argv.includes("--json") ? JSON.stringify(trial, null, 2) : renderFreeBuilderReport(trial)}\n`);
    } else if (argv.includes("--content")) {
      const inspection = buildContentInspection({ childId, cycles, events: chart.events });
      console.error(` 🎮 [value-report] [content] [ok] child=${childId} pieces=${inspection.pieces.length} storyLines=${inspection.storyLines.length}`);
      process.stdout.write(`${argv.includes("--json") ? JSON.stringify(inspection, null, 2) : renderContentInspection(inspection)}\n`);
    } else if (argv.includes("--board-waits")) {
      const waits = boardWaits(cycles, chart.events, { since });
      console.error(` 🎮 [value-report] [board-waits] [ok] child=${childId} boards=${waits.transitions.length} chart=${chart.available}`);
      process.stdout.write(`${argv.includes("--json") ? JSON.stringify(waits, null, 2) : renderBoardWaits(waits)}\n`);
    } else {
      const report = buildValueReport({ childId, cycles, events: chart.events, chartAvailable: chart.available, subject: arg("subject")?.toLowerCase(), since });
      console.error(` 🎮 [value-report] [built] [ok] child=${childId} assignments=${report.assignments.length} chart=${chart.available}`);
      process.stdout.write(`${argv.includes("--json") ? JSON.stringify(report, null, 2) : renderValueReport(report)}\n`);
    }
  } catch (error) {
    console.error(` 🎮 [value-report] [built] [failed] reason=${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
