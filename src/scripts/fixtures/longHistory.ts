import os from "node:os";
import path from "node:path";
import type { LearningCycleMathItem, LearningCycleRecordV2 } from "../../engine/learningCycleRepository";
import type { SuccessorFacts } from "../../engine/spellingSuccessorTools";

/** A made-up long history (REL-01): no real child file is read. `boards` boards of three stops on a `words`-word list,
 * each stop answered, each board built by a decision with an experiment and bets. Sizes grow with `boards` the way a
 * real record does, so tests can check what must not grow. */
export const labWordId = (i: number) => `hw-lab:word-${i}`;
const gameId = (i: number) => `hw-lab:b${i}:game-${i}`;
const problem = (id: string): LearningCycleMathItem => ({ id, prompt: `Problem ${id}`, lineage: { sourceEvidenceIds: ["school:lab"], exposure: "unseen", measurementRole: "practice" }, response: { mode: "numeric", expected: 4 } } as LearningCycleMathItem);

/** The next-board question's facts after `boards` boards, the way today's runtime asks it. */
export function longHistoryFacts(size: { boards: number; words: number; problems?: number }): SuccessorFacts {
  // A folder that holds no record: her files read as empty, and her board wording as not readable now.
  const root = path.join(os.tmpdir(), "sunny-lab-no-record");
  const words = Array.from({ length: size.words }, (_, i) => labWordId(i));
  const games = size.boards * 3;
  return {
    builtIns: Array.from({ length: games }, (_, i) => ({ nodeId: gameId(i), title: `Game ${i}`, implementationType: "word-radar", wordIds: words.slice(i % words.length, (i % words.length) + 3), responseMode: "spelling_letters", checkpoint: i % 2 === 0 })),
    activities: [
      { id: "word-radar:hidden_word_recall", checkpoint: true, setup: { type: "word-radar" } },
      { id: "word-radar:visible_read", checkpoint: false, setup: { type: "word-radar" } },
      { id: "generated-game", checkpoint: false, setup: { type: "generated-game" } },
    ],
    explainer: { grade: "3", words: words.map((id, i) => ({ wordId: id, word: `word${i}` })) },
    evaluationIds: Array.from({ length: size.boards * 12 }, (_, i) => `eval:hw-lab:r${i}:prediction-${i}`),
    allowedActions: ["generate_support", "generate_quest", "collect_more_evidence"], idPrefix: "hw-lab-r9-step",
    creatureEncounters: true, experiment: true, aimedGames: true, rewardBreak: true, gameVerdicts: true, dailyGoal: true, tutorOpening: true,
    playedGames: Array.from({ length: games }, (_, i) => ({ nodeId: `${gameId(i)}-built`, title: `Built ${i}`, answers: 4, right: 2 })),
    shelf: Array.from({ length: size.boards }, (_, i) => ({ ref: `hw-old-${i}/game`, title: `Old game ${i}`, homeworkId: `hw-old-${i}`, playedOn: "2026-12-01", answerForm: "letters", answers: 4, right: 3, firstTries: { alone: 2, aloneRight: 1, helped: 1, unknown: 1, items: 4 } as never })),
    record: { lifecycle: "board_ready", observations: Array.from({ length: size.boards * 20 }, (_, i) => ({ observationId: `obs-${i}` })) },
    childEvidence: { childId: "lab-child", homeworkId: "hw-lab", asOf: "2026-12-10T00:00:00.000Z", rootDir: root },
    libraryGames: { games: [{ id: "lab-quest", title: "Lab Quest", role: "quest" }, { id: "lab-teach", title: "Lab Classroom", role: "teach" }] },
    ...(size.problems ? { builtIns: [], problems: Array.from({ length: size.problems }, (_, i) => problem(`hw-math:item-${i}`)), answeredProblemIds: [], writeProblems: true, stepProblems: {} } : {}),
    rerunnable: () => true,
  } as SuccessorFacts;
}

/** A spelling cycle after `boards` boards: each board's three stops practice eight words, every answer recorded,
 * alternately on her own and with help, one day apart; each board was built by a decision with an experiment. */
export function longHistoryCycle(size: { boards: number; words: number }): LearningCycleRecordV2 {
  const words = Array.from({ length: size.words }, (_, i) => `word${i}`);
  const day = (board: number) => new Date(Date.UTC(2026, 10, 1 + board)).toISOString();
  const nodes: any[] = [], observations: any[] = [], decisionHistory: any[] = [], boards: any[] = [];
  let n = 0;
  // Her whole list, as intake saved it: a word she has not answered yet is still on it.
  const item = (nodeId: string, word: string) => ({ id: `${nodeId}:${word}`, wordId: `hw-lab:${word}`, word, constructId: `spelling:${word}`, response: { mode: "spelling_letters" } });
  nodes.push({ nodeId: "hw-lab:list", role: "evaluation", title: "Her list", state: "ready", implementationType: "word-radar", mechanic: "word-radar", evidenceIds: [],
    evidenceContract: { spellingItems: Object.fromEntries(words.map(word => [`hw-lab:list:${word}`, item("hw-lab:list", word)])) } });
  for (let board = 1; board <= size.boards; board += 1) {
    const ids: string[] = [];
    for (let stop = 0; stop < 3; stop += 1) {
      const nodeId = `hw-lab:b${board}:s${stop}`;
      const list = Array.from({ length: 8 }, (_, k) => words[(board * 11 + stop * 8 + k) % words.length]);
      ids.push(nodeId);
      nodes.push({ nodeId, role: "baseline", title: `Board ${board} stop ${stop}`, state: "completed", implementationType: "word-radar", mechanic: "word-radar", evidenceIds: [],
        evidenceContract: { spellingItems: Object.fromEntries(list.map(word => [`${nodeId}:${word}`, item(nodeId, word)])) } });
      for (const [k, word] of list.entries()) observations.push({ observationId: `obs-${++n}`, sourceId: `activity:${nodeId}:recall`, itemId: `${nodeId}:${word}`, childResponse: (board + k) % 3 ? word : `${word}x`,
        constructLinks: [], result: { correct: Boolean((board + k) % 3) }, assistance: { status: k % 2 ? "assisted" : "unassisted", scaffolds: [] }, exposure: "previously_practiced",
        provenance: k % 2 ? "practice" : "independent_probe", observedAt: day(board), confounds: [] });
    }
    const decisionId = `hw-lab:decision-${board}`;
    decisionHistory.push({ decisionId, eventType: "theory_decided", status: "revised", reason: `Board ${board} reason.`, evidenceIds: [], fromLifecycle: "baseline_evaluating", toLifecycle: "board_ready", createdAt: day(board),
      experiment: { trying: `Experiment ${board}: shorter rounds.`, why: "She finished short rounds.", conclusionOnLast: "Mixed." },
      expectations: Array.from({ length: 5 }, (_, k) => ({ itemId: `hw-lab:${words[(board * 11 + k) % words.length]}`, onHerOwn: k % 2 === 0 })) });
    boards.push({ boardId: `hw-lab:board:${board}`, kind: board === 1 ? "initial" : "successor", predecessorBoardId: board === 1 ? null : `hw-lab:board:${board - 1}`, plannerDecisionId: decisionId, evidenceIds: [], nodeIds: ids, topologyHash: "", publishedAt: day(board) });
  }
  return { childId: "lab-child", homeworkId: "hw-lab", domain: "spelling", lifecycle: "board_ready", revision: size.boards, createdAt: day(0), nodes, observations, decisionHistory, boards,
    academicPredictions: [], predictionEvaluations: [], evidence: { academic: [], engagement: [], companionObservations: [] }, assignment: { title: "Lab list", targets: words } } as unknown as LearningCycleRecordV2;
}
