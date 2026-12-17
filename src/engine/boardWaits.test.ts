import { describe, expect, it } from "vitest";
import type { ChartEvent } from "../chart/eventTypes";
import { boardWaits, renderBoardWaits } from "./boardWaits";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";

// SPEED-01 (owner, 2026-12-16): one report of the wait between boards, from her cycles and her chart, with the same
// definitions as the baseline in the ticket: her last answer on a board, the Planner's decision, the next board
// published, and (from now on) the kiosk first reading it as ready. Waits over 90 minutes mean she left; not counted.
const at = (minute: number) => new Date(Date.parse("2026-12-16T15:00:00.000Z") + minute * 60_000).toISOString();
function cycle(domain: string, homeworkId: string, nextPublished: number, encounter = false) {
  return { childId: "lab-child", homeworkId, domain,
    nodes: [{ nodeId: "n1", role: "baseline" }, { nodeId: "n2", role: encounter ? "quest" : "baseline", implementationType: "generated-game" }],
    observations: [{ sourceId: `${homeworkId}:n1`, observedAt: at(0) }, { sourceId: `${homeworkId}:n1`, observedAt: at(-2) }],
    decisionHistory: [{ decisionId: "d1", createdAt: at(3) }],
    boards: [{ boardId: `${homeworkId}:board:1`, predecessorBoardId: null, plannerDecisionId: null, nodeIds: ["n1"], publishedAt: at(-30) },
      { boardId: `${homeworkId}:board:2`, predecessorBoardId: `${homeworkId}:board:1`, plannerDecisionId: "d1", nodeIds: ["n2"], publishedAt: at(nextPublished) }],
  } as unknown as LearningCycleRecordV2;
}
const seen = (homeworkId: string, minute: number) => ({ type: "board.seen", occurred_at: at(minute), payload: { homeworkId, boardId: `${homeworkId}:board:2` } }) as unknown as ChartEvent;

describe("board waits report", () => {
  it("splits each wait into deciding, building and reaching her screen, by subject and by a fresh Quest or Boss", () => {
    const report = boardWaits([cycle("math", "hw-a", 10), cycle("math", "hw-b", 20, true), cycle("spelling", "hw-c", 200)], [seen("hw-a", 11)], {});
    expect(report.transitions).toEqual([
      { homeworkId: "hw-a", boardId: "hw-a:board:2", subject: "math", freshEncounter: false, lastAnswerAt: at(0), decidedAt: at(3), publishedAt: at(10), seenAt: at(11),
        toDecision: 3, toPublished: 10, building: 7, toScreen: 1 },
      { homeworkId: "hw-b", boardId: "hw-b:board:2", subject: "math", freshEncounter: true, lastAnswerAt: at(0), decidedAt: at(3), publishedAt: at(20), seenAt: null,
        toDecision: 3, toPublished: 20, building: 17, toScreen: null },
    ]);
    expect(report.left).toBe(1);
    const text = renderBoardWaits(report);
    expect(text).toMatch(/math.*n=2/);
    expect(text).toMatch(/fresh Quest or Boss.*n=1/);
  });

  // PR review (2026-12-16): an answer replayed after the next board published must not drop the wait; a first read
  // hours later (she left and came back) is not a wait to her screen; answers match their own stop, not a longer id.
  it("ignores answers after publication, a read after she left, and stop ids that only share a prefix", () => {
    const late = cycle("math", "hw-a", 10);
    late.observations.push({ sourceId: "hw-a:n1", observedAt: at(40) } as never, { sourceId: "hw-a:n10", observedAt: at(5) } as never);
    const [row] = boardWaits([late], [seen("hw-a", 200)], {}).transitions;
    expect(row).toMatchObject({ lastAnswerAt: at(0), toPublished: 10, seenAt: at(200), toScreen: null });
  });

  it("keeps only boards published on or after --since", () => {
    expect(boardWaits([cycle("math", "hw-a", 10)], [], { since: "2026-12-17" }).transitions).toEqual([]);
  });
});
