/**
 * A test date nobody gave is a guess. On the hallway of subject doors her companion is told which dates are guesses,
 * and when the child gives the real one the companion's note (kind test_date_she_gave) records it here as the child's
 * own correction, through the same path a parent's date takes. A parent's later change still wins. Facts and a tool
 * only: what the companion says about any of it is hers.
 */
import type { ChartDatabase } from "../chart/db";
import { HOMEWORK_DOMAINS } from "../engine/homeworkLanes";
import { getChildChart } from "../profiles/childChart";
import { isAssumedTestDate, setHomeworkTestDate, type TestDateRow } from "../profiles/homeworkTestDate";
import { familyDay } from "../utils/familyCalendar";

export const TEST_DATE_NOTE_KIND = "test_date_she_gave";
export const MAX_TEST_DATE_CALLS = 3;
const MAX_DAYS_AHEAD = 60;

/** One per session: every call counts, accepted or refused. */
export type TestDateCalls = { count: number };
export type TestDateCorrection = { saved: boolean; reason?: string; subject?: string; testDate?: string; previous?: string | null };
type Lanes = Partial<Record<string, TestDateRow>> | null | undefined;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const spokenDay = (day: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));

/** Her subjects whose test date is assumed and still ahead, as facts; "" when there are none. */
export function assumedTestDateFacts(lanes: Lanes, today: string): string {
  const rows = HOMEWORK_DOMAINS.flatMap(domain => {
    const lane = lanes?.[domain];
    return lane?.testDate && isAssumedTestDate(lane) && lane.testDate >= today ? [`- ${domain}: ${spokenDay(lane.testDate)} (${lane.testDate})`] : [];
  });
  if (!rows.length) return "";
  return ["[Test dates Sunny assumed]",
    "Nobody gave Sunny these test dates and they were not on her sheets: Sunny assumed them, so each is a guess. She may know the real date.",
    ...rows,
    `A different date from her is recorded with note, kind ${TEST_DATE_NOTE_KIND} (subject, date as YYYY-MM-DD), on this hallway only.`].join("\n");
}

/** Records the child's own date for one of her open subjects. Never throws; every call is logged. */
export function correctTestDateFromChild(input: { childId: string; subject: unknown; date: unknown; screen?: string; quiet?: string | null;
  calls?: TestDateCalls; persist: boolean; rootDir?: string; chart?: ChartDatabase; now?: Date }): TestDateCorrection {
  const calls = input.calls ?? { count: 0 };
  calls.count += 1;
  const subject = String(input.subject ?? "").trim().toLowerCase(), date = String(input.date ?? "").trim();
  const done = (result: TestDateCorrection): TestDateCorrection => {
    console.log(` 🎮 [companion] [test-date] [${result.saved ? "saved" : "refused"}] child=${input.childId} subject=${subject || "none"} date=${ISO_DAY.test(date) ? date : "invalid"} call=${calls.count}/${MAX_TEST_DATE_CALLS}${result.reason ? ` reason=${result.reason}` : ""}`);
    return result;
  };
  const refuse = (reason: string) => done({ saved: false, reason });
  // Law 2: the fourth call of a session changes nothing, whatever it asks.
  if (calls.count > MAX_TEST_DATE_CALLS) return refuse("session_limit_reached");
  if (input.quiet) return refuse(input.quiet);
  if (input.screen !== "hallway") return refuse("only_on_the_hallway");
  if (!input.persist) return refuse("preview_run");
  if (!ISO_DAY.test(date) || Number.isNaN(dayNumber(date))) return refuse("date_must_be_yyyy_mm_dd");
  const ahead = dayNumber(date) - dayNumber(familyDay(input.now ?? new Date()));
  if (ahead <= 0) return refuse("date_not_after_today");
  if (ahead > MAX_DAYS_AHEAD) return refuse(`date_more_than_${MAX_DAYS_AHEAD}_days_away`);
  if (!(HOMEWORK_DOMAINS as readonly string[]).includes(subject)) return refuse("unknown_subject");
  try {
    // Her own chart only (Law 12): the lane, and so the file written, is named by this child's id.
    const lane = (getChildChart(input.childId, { rootDir: input.rootDir }).homework?.activeByDomain as Lanes)?.[subject];
    if (!lane?.homeworkId) return refuse("no_open_homework_for_subject");
    const today = familyDay(input.now ?? new Date());
    if (lane.testDate && !isAssumedTestDate(lane) && lane.testDateSource !== "child_corrected") return refuse("date_was_given_not_assumed");
    if (lane.testDate && lane.testDateSource !== "child_corrected" && lane.testDate < today) return refuse("no_open_homework_for_subject");
    setHomeworkTestDate(input.childId, lane.homeworkId, date, "child_correction_via_companion", { rootDir: input.rootDir, chart: input.chart, by: "child" });
    return done({ saved: true, subject, testDate: date, previous: lane.testDate ?? null });
  } catch (error) {
    console.error(` 🎮 [companion] [test-date] [failed] child=${input.childId} subject=${subject} reason=${error instanceof Error ? error.message : String(error)}`);
    return refuse("save_failed");
  }
}
