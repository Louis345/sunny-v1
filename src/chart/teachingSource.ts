import type { ChartEvent } from "./eventTypes";
import type { Payloads } from "./spelling/schemas";

/** Contract 71: who taught her a subject in an ISO week, as a parent recorded it. */
export type TeachingSource = Payloads["teaching.source"];
export const TEACHERS = ["sunny", "parent", "both", "school_only"] as const;

/** The ISO 8601 week ("2026-W49") of a calendar day (YYYY-MM-DD). Weeks start Monday; week 1 holds the year's first Thursday. */
export function isoWeek(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.getTime())) throw new Error(`iso_week_bad_day:${day}`);
  const weekday = (date.getUTCDay() + 6) % 7; // Monday 0
  date.setUTCDate(date.getUTCDate() - weekday + 3); // the Thursday of this week decides its year
  const year = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
  const week = 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** The latest row per subject and week ("spelling|2026-W49"); earlier rows stay in the record as history. */
export function teachingSources(events: ChartEvent[]): Map<string, TeachingSource> {
  const latest = new Map<string, TeachingSource>();
  for (const event of [...events].sort((a, b) => a.sequence - b.sequence)) {
    if (event.type !== "teaching.source") continue;
    const row = event.payload as TeachingSource;
    latest.set(`${row.subject}|${row.isoWeek}`, row);
  }
  return latest;
}
