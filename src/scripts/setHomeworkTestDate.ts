/**
 * A parent's school test date for an existing homework week (2026-11-12).
 *
 *   npm run sunny:homework:test-date -- --child reina --homework hw-math-3809226e --date 2026-11-16 --source "parent, 2026-11-12"
 *
 * Also writes the date to her chart as test_schedule.set (2026-12-02 chart clock) when SUNNY_CHART_DIR is set and the
 * week is in the chart (spelling). Re-running with a date already in homework/current.json is the backfill: the JSON is
 * unchanged and the chart gets the missing fact; a second run says "already". Exit code 1 if the chart refused.
 */
import "dotenv/config";
import { setHomeworkTestDate } from "../profiles/homeworkTestDate";

const value = (flag: string) => { const index = process.argv.indexOf(flag); return index >= 0 ? process.argv[index + 1]?.trim() : undefined; };
const childId = value("--child"), homeworkId = value("--homework"), date = value("--date"), source = value("--source");
if (!childId || !homeworkId || !date || !source) {
  console.error('Usage: npm run sunny:homework:test-date -- --child CHILD --homework HOMEWORK --date YYYY-MM-DD --source "who, when"');
  process.exitCode = 1;
} else {
  try {
    const { chart } = setHomeworkTestDate(childId, homeworkId, date, source);
    if (chart === "refused") process.exitCode = 1;
  } catch (error) {
    console.error(` 🎮 [homework-test-date] [refused] child=${childId} homework=${homeworkId} reason=${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
