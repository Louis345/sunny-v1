import type { ChartEvent } from "../chart/eventTypes";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";

/**
 * SPEED-01 (owner, 2026-12-16): how long she waits between boards, split where the time goes. Read-only, from her
 * cycles and her chart's `board.seen` rows. Same definitions as the ticket's baseline: her last answer on the board
 * before, the Planner's decision for the next board, its publication, and her kiosk first reading it as ready.
 * A wait over 90 minutes means she left; it is counted apart, never in the medians.
 */
export type BoardWait = { homeworkId: string; boardId: string; subject: string; freshEncounter: boolean; lastAnswerAt: string; decidedAt: string | null;
  publishedAt: string; seenAt: string | null; toDecision: number | null; toPublished: number; building: number | null; toScreen: number | null };
export type BoardWaitsReport = { transitions: BoardWait[]; left: number };

const WAITING_MINUTES = 90;
/** An answer's source names its stop as a whole segment: `evaluation:<stop>`, `activity:<session>:<stop>:recall`. */
const answeredOn = (sourceId: string, nodeId: string) => sourceId === nodeId || sourceId.endsWith(`:${nodeId}`) || sourceId.includes(`:${nodeId}:`) || sourceId.startsWith(`${nodeId}:`);
const minutes = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 6_000) / 10;

export function boardWaits(cycles: LearningCycleRecordV2[], events: ChartEvent[], options: { since?: string }): BoardWaitsReport {
  const seen = new Map(events.filter(row => row.type === "board.seen").map(row => [String((row.payload as { boardId?: string }).boardId), row.occurred_at]));
  const transitions: BoardWait[] = [];
  let left = 0;
  for (const cycle of cycles) {
    const boards = cycle.boards ?? [];
    for (const board of boards) {
      const before = boards.find(candidate => candidate.boardId === board.predecessorBoardId);
      if (!before || !board.publishedAt || (options.since && board.publishedAt < options.since)) continue;
      // Her answers on the board before, up to the next board's publication (a later replay is not part of this wait).
      const published = board.publishedAt;
      const answers = cycle.observations.filter(row => row.observedAt && row.observedAt <= published
        && before.nodeIds.some(nodeId => answeredOn(String(row.sourceId ?? ""), nodeId))).map(row => row.observedAt).sort();
      const lastAnswerAt = answers.at(-1);
      if (!lastAnswerAt) continue;
      const toPublished = minutes(lastAnswerAt, board.publishedAt);
      if (toPublished > WAITING_MINUTES) { left += 1; continue; }
      const decidedAt = cycle.decisionHistory.find(row => row.decisionId === board.plannerDecisionId)?.createdAt ?? null;
      // A first read more than 90 minutes after publication means she left and came back: not a wait.
      const seenAt = seen.get(board.boardId) ?? null;
      const toScreen = seenAt && minutes(board.publishedAt, seenAt) <= WAITING_MINUTES ? minutes(board.publishedAt, seenAt) : null;
      // A Quest or Boss is always built new (its buildFrom is not served as a replay, spellingGameBuilder gameSource).
      const freshEncounter = cycle.nodes.some(node => board.nodeIds.includes(node.nodeId) && (node.role === "quest" || node.role === "boss")
        && node.implementationType === "generated-game" && !node.reusedFrom && !node.libraryGame);
      transitions.push({ homeworkId: cycle.homeworkId, boardId: board.boardId, subject: cycle.domain, freshEncounter, lastAnswerAt, decidedAt, publishedAt: board.publishedAt, seenAt,
        toDecision: decidedAt ? minutes(lastAnswerAt, decidedAt) : null, toPublished, building: decidedAt ? minutes(decidedAt, board.publishedAt) : null,
        toScreen });
    }
  }
  transitions.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  return { transitions, left };
}

function spread(values: Array<number | null>): string {
  const sorted = values.filter((value): value is number => value !== null).sort((a, b) => a - b);
  if (!sorted.length) return "unknown";
  const middle = sorted.length % 2 ? sorted[(sorted.length - 1) / 2]! : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2;
  // Nearest rank: the slowest 10% starts at the value 90% of boards are at or under (never below the median).
  return `${middle.toFixed(1)} / ${sorted[Math.ceil(0.9 * sorted.length) - 1]!.toFixed(1)} (n=${sorted.length})`;
}

/** Plain text: per group, median / slowest 10% in minutes, with how many boards each number stands on. */
export function renderBoardWaits(report: BoardWaitsReport): string {
  const groups: Array<[string, BoardWait[]]> = [["all", report.transitions],
    ...[...new Set(report.transitions.map(row => row.subject))].sort().map(subject => [subject, report.transitions.filter(row => row.subject === subject)] as [string, BoardWait[]]),
    ["with a fresh Quest or Boss", report.transitions.filter(row => row.freshEncounter)], ["without one", report.transitions.filter(row => !row.freshEncounter)]];
  return ["# Board waits (minutes: median / slowest 10%)", "",
    ...groups.map(([label, rows]) => `- ${label}: n=${rows.length} | last answer to next board ${spread(rows.map(row => row.toPublished))} | deciding ${spread(rows.map(row => row.toDecision))} | building ${spread(rows.map(row => row.building))} | to her screen ${spread(rows.map(row => row.toScreen))}`),
    "", `Not counted: ${report.left} waits over ${WAITING_MINUTES} minutes (she left).`].join("\n");
}
