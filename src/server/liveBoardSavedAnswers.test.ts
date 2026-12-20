import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { buildSpellingRecallItems } from "../engine/learningCycleIngest";
import { createLearningCycle, getLearningCycle, type LearningCycleNodeContract } from "../engine/learningCycleRepository";
import { publishBoardInstance } from "../engine/learningBoardInstances";
import { recordCanonicalNodeCompletion } from "../engine/learningCycleRuntime";
import { describeLiveBoardForCompanion } from "./urgentLearningSupport";

// Human-caught 11/29 (owner listening): Elli said "the runway's totally done, all twelve words got their magic-trick
// reveal" when the record held 6 saved answers, 2 wrong. Why the human caught it: they knew the stop had half its words.
// Why the logs did not: her words are logged, but nothing compares them with the record. Why the lab missed it: her live
// board listed each stop as "(completed)" with no saved answers beside it, and no test read what that line tells her.
// The fix is a fact, not a rule: a finished stop shows what was saved, and she says what she likes from it.
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

it("a finished stop tells her companion how many answers were saved and how many were right", () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "live-board-")); roots.push(rootDir);
  const childId = "lb-child", homeworkId = "lb-words", words = ["night", "light", "might", "sight"];
  seedSpellingLab(rootDir, words, "", childId);
  const items = buildSpellingRecallItems({ homeworkId, words, evidenceIds: ["school:one"], measurementRole: "practice", exposure: "unseen" });
  const node = { nodeId: "runway", role: "baseline", title: "Runway", state: "ready", academicTarget: { domain: "spelling", skill: "school words", targets: words },
    algorithmOwner: "retrieval-practice", theoryId: "theory", experimentId: "runway", mechanic: "recall", theme: "runway", implementationType: "word-radar",
    openingScreen: { title: "Runway", purpose: "Spell school words" }, generationPrompt: null, artwork: { status: "ready", localPath: "/x.png", prompt: null }, sfxContract: [],
    companionContract: { events: ["completion"] }, evidenceIds: [],
    evidenceContract: { academic: true, engagement: true, companionObservations: true, spellingItems: Object.fromEntries(items.map(item => [item.id, item])) },
    artifactBinding: { contentId: "runway", artifactId: "runway", localArtifactPath: "/games/runway.html", localArtworkPath: "/x.png", contractFingerprint: "recorded", validationStatus: "passed" } } as unknown as LearningCycleNodeContract;
  const cycle = { childId, homeworkId, domain: "spelling", assignment: { title: "School spelling", contentFingerprint: "recorded", capturedEvidenceIds: ["school:one"], targets: words },
    academicTheory: { theoryId: "theory", revision: 1, hypothesis: "x", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, nodes: [node], initialLifecycle: "board_ready" as const };
  const board = publishBoardInstance({ ...cycle, boards: [] } as never, { kind: "teaching", predecessorBoardId: null, plannerDecisionId: "plan", evidenceIds: ["school:one"], nodeIds: ["runway"], publishedAt: "2026-10-01T00:00:00Z" });
  createLearningCycle({ ...cycle, boards: [board] }, { rootDir });
  // She finished the stop with two of its four words answered: one right, one wrong.
  recordCanonicalNodeCompletion({ childId, homeworkId, sessionId: "s", nodeId: "runway", result: { completed: true, accuracy: 0.5, timeSpent_ms: 1000,
    targetResults: [{ target: items[0].id, correct: true, attemptedValue: "night" }, { target: items[1].id, correct: false, attemptedValue: "lite" }] } }, { rootDir });
  const saved = getLearningCycle(childId, homeworkId, { rootDir })!;
  expect(saved.nodes[0].state).toBe("completed");
  const text = describeLiveBoardForCompanion(saved as never, { screen: "board", boardId: board.boardId });
  expect(text).toContain("Runway (completed: 2 of 4 words answered and saved, 1 right)");
});
