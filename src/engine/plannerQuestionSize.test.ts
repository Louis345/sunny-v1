import { describe, expect, it } from "vitest";
import { mathAnswerRows, mathAnswersSection, recentPlayedGames } from "./plannerIntrospection";

// Owner 2026-11-28 (context engineering): Ila's next-board question had grown to ~100k tokens before the Planner looked
// anything up, and ~154k by its last turn. The largest part was every answer on the assignment, all 18 boards
// (42k characters), then all 46 games she played (23k). Progressive disclosure: the newest boards in full, older ones
// as one line each, and everything still one read_record away.

const node = (board: number, step: number) => ({ nodeId: `hw:b${board}:s${step}`, state: "completed", evidenceContract: { itemContracts: { [`p${board}-${step}`]: { id: `p${board}-${step}`, prompt: `Round ${board}${step} to the nearest ten.` } } } });
function cycle(boards: number) {
  const nodes = Array.from({ length: boards }, (_, i) => node(i + 1, 1));
  const observations = nodes.map((n, i) => ({ observationId: `o${i}`, sourceId: `activity:s:${n.nodeId}`, itemId: Object.keys(n.evidenceContract.itemContracts)[0], childResponse: "40",
    result: { correct: i % 2 === 0 }, assistance: { status: i % 3 === 0 ? "assisted" : "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "practice",
    observedAt: `2026-11-${String(10 + i).padStart(2, "0")}T20:00:00Z`, confounds: [], constructLinks: [] }));
  return { childId: "lab", homeworkId: "hw", domain: "math", nodes, observations, decisionHistory: [],
    boards: nodes.map((n, i) => ({ boardId: `hw:board:${i + 1}`, nodeIds: [n.nodeId] })) } as never;
}

describe("her answers in the question: the newest boards in full, older boards as one line each", () => {
  it("shows the last two boards answer by answer and every older board as one tally line", () => {
    const text = mathAnswersSection(cycle(5));
    const answerLines = text.split("\n").filter(line => line.startsWith("- 2026"));
    expect(answerLines).toHaveLength(2);
    expect(text).toMatch(/board 1: 1 answer/);
    expect(text).toMatch(/board 3: 1 answer/);
    expect(text).toContain("read_record every_answer");
    expect(text.length).toBeLessThan(mathAnswersSection(cycle(5), { recentBoards: 99 }).length + 200);
  });
  it("keeps every answer one lookup away", () => {
    expect(mathAnswerRows(cycle(5))).toHaveLength(5);
  });
  it("shows them all when there are only one or two boards", () => {
    expect(mathAnswersSection(cycle(2)).split("\n").filter(line => line.startsWith("- 2026"))).toHaveLength(2);
    expect(mathAnswersSection(cycle(2))).not.toContain("read_record every_answer");
  });
});

describe("games she played in the question: the newest boards' games, the rest by lookup", () => {
  it("keeps only games from the last two boards inline", () => {
    const games = [1, 2, 3, 4, 5].map(board => ({ nodeId: `hw:b${board}:s1`, title: `Game ${board}`, answers: 1, right: 1 }));
    expect(recentPlayedGames(cycle(5), games).map(game => game.title)).toEqual(["Game 4", "Game 5"]);
  });
});
