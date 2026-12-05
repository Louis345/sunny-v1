import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import * as canvas from "./adventureBoardCanvas";
import { currentBoardInstance } from "./learningBoardInstances";
import { getLearningCycle, type LearningCycleRecordV2 } from "./learningCycleRepository";
import * as runtime from "./learningCycleRuntime";
import { DEMO_CHILD_ID, DEMO_HOMEWORK_ID, seedQuestBossDemo } from "../scripts/questBossDemo";
import { plainDraw, successorToolReply } from "../scripts/fixtures/successorToolConversation";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { subjectDoorsFromChart } from "../server/subjectDoors";

// Subject doors, step 2 (owner, 2026-12-01): who sets the reps is the Planner, from her data, at a board decision.
// Its goal is locked on her record like its other bets and reaches her doors list; code adds no number of its own.
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const opts = (rootDir: string) => ({ rootDir });
function play(rootDir: string, cycle: LearningCycleRecordV2, role: string, session: string) {
  const node = cycle.nodes.find(row => currentBoardInstance(cycle).nodeIds.includes(row.nodeId) && row.role === role)!;
  const own = Object.values(node.evidenceContract.spellingItems!);
  own.forEach((item, index) => runtime.recordSpellingDiscoveryAttempt({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID,
    attempt: { attemptId: `${session}-${index}`, itemId: item.id, attemptedValue: item.word, observedAt: new Date().toISOString() }, support: { status: "unassisted", scaffolds: [] } }, opts(rootDir)));
  return runtime.recordCanonicalNodeCompletion({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID, nodeId: node.nodeId, sessionId: session,
    result: { completed: true, accuracy: 1, timeSpent_ms: 100, targetResults: own.map(item => ({ target: item.id, correct: true, attemptedValue: item.word })) } }, opts(rootDir))!;
}

it("a next-board decision sets today's goal, locked on her record and shown on her door", async () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-goal-decision-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubGlobal("fetch", () => { throw Error("lab_forbids_network"); });
  vi.spyOn(canvas, "verifyPreparingBoardCanvas").mockResolvedValue(undefined);
  seedSpellingLab(rootDir, ["rocket"], "", DEMO_CHILD_ID);
  const seeded = await seedQuestBossDemo(opts(rootDir));
  play(rootDir, seeded, "baseline", "warm-up");
  expect(play(rootDir, seeded, "quest", "quest").lifecycle).toBe("quest_evaluating");
  const goal = { reps: 6, why: "She spelled every Quest word alone; six tomorrow-length words is her next stretch." };
  const decision = { status: "awaiting_calibration", progressionAction: "await_calibration", reason: "Waiting for her test.", dailyGoal: goal };
  const client = { messages: { stream: (payload: unknown) => ({ finalMessage: async () => successorToolReply(decision, payload) }) } } as never;
  const log = vi.spyOn(console, "log");
  await runtime.advanceCanonicalCycleFromEvidence({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID, client, draw: plainDraw }, opts(rootDir));
  const cycle = getLearningCycle(DEMO_CHILD_ID, DEMO_HOMEWORK_ID, opts(rootDir))!;
  expect(cycle.dailyGoals).toEqual([expect.objectContaining({ domain: "spelling", reps: 6, why: goal.why, stage: "next-board",
    expectedMetric: { key: "own_correct_answers_today", min: 6, max: 6 } })]);
  expect(log.mock.calls.flat().join("\n")).toMatch(/ 🎮 \[subject-door\] \[goal\] \[set\] child=demo-pashley subject=spelling reps=6/);
  const [door] = subjectDoorsFromChart({ childId: DEMO_CHILD_ID, rootDir, homework: { activeByDomain: { spelling: { homeworkId: DEMO_HOMEWORK_ID } }, selectedDomain: "spelling" },
    sessionPlan: { waterfall: { activeByDomain: {} } } } as never);
  expect(door).toMatchObject({ domain: "spelling", goal: { reps: 6, why: goal.why } });
  // 2026-12-02: a goal is a bet on what comes next; the answers she gave before it was set do not count toward it.
  expect(door.repsToday).toBe(0);
});
