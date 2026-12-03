import "dotenv/config";
import { openChart } from "../chart/db";
import { recordFact } from "../chart/spelling/record";
import { isoWeek, TEACHERS, type TeachingSource } from "../chart/teachingSource";
import { familyDay } from "../utils/familyCalendar";

/**
 * Who taught her this subject this week (contract 71), written by a parent to her chart. A later row for the same week
 * supersedes an earlier one; both stay in the record.
 *
 *   npm run sunny:teaching:who -- --child ila --subject spelling --week 2026-W49 --who sunny [--note "..."]
 *
 * --week defaults to the current family week. --who is sunny, parent, both or school_only.
 */
export function recordTeachingSource(input: { childId: string; subject: string; isoWeek: string; who: TeachingSource["who"]; note: string | null; now?: Date }): TeachingSource {
  const payload: TeachingSource = { childId: input.childId.trim().toLowerCase(), subject: input.subject.trim().toLowerCase(), isoWeek: input.isoWeek.trim(),
    who: input.who, note: input.note?.trim() || null, recordedAt: (input.now ?? new Date()).toISOString() };
  const db = openChart(payload.childId);
  try {
    recordFact(db, "teaching.source", payload, { occurred_at: payload.recordedAt });
    console.log(` 🎮 [teaching-source] [recorded] [ok] child=${payload.childId} subject=${payload.subject} week=${payload.isoWeek} who=${payload.who}`);
    return payload;
  } finally {
    db.close();
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const arg = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1]?.trim() : undefined; };
  try {
    const childId = arg("child"), subject = arg("subject"), who = arg("who");
    if (!childId || !subject || !who || !(TEACHERS as readonly string[]).includes(who)) {
      throw new Error(`usage: --child <id> --subject <spelling|math|...> --who <${TEACHERS.join("|")}> [--week YYYY-Www] [--note "..."]`);
    }
    recordTeachingSource({ childId, subject, isoWeek: arg("week") ?? isoWeek(familyDay(new Date())), who: who as TeachingSource["who"], note: arg("note") ?? null });
  } catch (error) {
    console.error(` 🎮 [teaching-source] [recorded] [failed] reason=${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
