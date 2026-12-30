import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { withLedgerChart } from "../chart/ledgerWrite";
import type { Payloads } from "../chart/spelling/schemas";
import { familyDay } from "../utils/familyCalendar";
import type { GameVerdict } from "./gameTrackRecord";

/** Contract 89: the outside tutor's saved marks, for whoever reads them. Kept apart from the tutor's own tools (tutorAudit.ts), so reading a mark never pulls those in. */
export type CalendarRow = { id: string; what: string; dueOn: string };
export type AuditMark = { mark: GameVerdict; why: string; change: string; on: string; right: number; total: number };

export const audits = (events: readonly ChartEvent[]) => events.filter(event => event.type === "tutor.audited").flatMap(event => (event.payload as Payloads["tutor.audited"]).rows.map(row => ({ on: familyDay(event.occurred_at), row })));
/** Her newest mark on each thing taught. */
export function auditMarks(events: readonly ChartEvent[]): Map<string, AuditMark> {
  return new Map(audits(events).flatMap(({ on, row }) => row.mark ? [[row.id, { mark: row.mark, why: row.why, change: row.change, on, right: row.answers.filter(answer => answer.right).length, total: row.answers.length }] as const] : []));
}
export const markLine = (row: AuditMark) => `${row.mark}: ${row.why}${row.change ? ` Change: ${row.change}` : ""} (${row.total ? `later, alone: ${row.right} of ${row.total} right` : "no later answers yet"}; ${row.on})`;
/** The outside tutor's marks for whoever builds her next game. Empty when her chart cannot be read. */
export const auditMarksOf = (childId: string): Map<string, AuditMark> => auditMarks(withLedgerChart(childId, "tutor-audit-read", exportEvents) ?? []);
