import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { buildSpellingRecallItems } from "./learningCycleIngest";
import { createLearningCycle, getLearningCycle, transitionLearningCycle, type LearningCycleNodeContract } from "./learningCycleRepository";
import { publishBoardInstance } from "./learningBoardInstances";

// AI-caught 2026-11-29 while writing contract 65's test: a transition type the repository does not know fell through
// to `lifecycle = "blocked"` with no log, so a typo or an old caller would silently stop her board (Law 4).
// Why logs did not catch it: the fall-through saved a normal decision row and logged nothing unusual.
// Why the lab missed it: every test sent a known type; none sent an unknown one.
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

function lab() {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "unknown-transition-")); roots.push(rootDir);
  const childId = "t-child", homeworkId = "t-words";
  seedSpellingLab(rootDir, ["night", "light"], "", childId);
  const items = buildSpellingRecallItems({ homeworkId, words: ["night", "light"], evidenceIds: ["school:one"], measurementRole: "practice", exposure: "unseen" });
  const node = { nodeId: "check", role: "baseline", title: "check", state: "ready", academicTarget: { domain: "spelling", skill: "school words", targets: items.map(item => item.word) },
    algorithmOwner: "retrieval-practice", theoryId: "theory", experimentId: "check", mechanic: "recall", theme: "harbor", implementationType: "word-radar",
    openingScreen: { title: "check", purpose: "Spell school words" }, generationPrompt: null, artwork: { status: "ready", localPath: "/x.png", prompt: null }, sfxContract: [],
    companionContract: { events: ["completion"] }, evidenceIds: [],
    evidenceContract: { academic: true, engagement: true, companionObservations: true, spellingItems: Object.fromEntries(items.map(item => [item.id, item])) },
    artifactBinding: { contentId: "check", artifactId: "check", localArtifactPath: "/games/check.html", localArtworkPath: "/x.png", contractFingerprint: "recorded", validationStatus: "passed" } } as unknown as LearningCycleNodeContract;
  const cycle = { childId, homeworkId, domain: "spelling", assignment: { title: "School spelling", contentFingerprint: "recorded", capturedEvidenceIds: ["school:one"], targets: items.map(item => item.word) },
    academicTheory: { theoryId: "theory", revision: 1, hypothesis: "x", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, nodes: [node], initialLifecycle: "board_ready" as const };
  const board = publishBoardInstance({ ...cycle, boards: [] } as never, { kind: "teaching", predecessorBoardId: null, plannerDecisionId: "plan", evidenceIds: ["school:one"], nodeIds: ["check"], publishedAt: "2026-10-01T00:00:00Z" });
  createLearningCycle({ ...cycle, boards: [board] }, { rootDir });
  return { rootDir, childId, homeworkId };
}

it("an unknown transition is refused and logged, and her record is unchanged", () => {
  const f = lab();
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const before = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  expect(() => transitionLearningCycle(f.childId, f.homeworkId, before.revision, { type: "made_up_step", reason: "typo" } as never, { rootDir: f.rootDir }))
    .toThrow(/learning_cycle_transition_unknown:made_up_step/);
  expect(errors).toHaveBeenCalledWith(expect.stringContaining("[learning-cycle] [transition] [unknown] type=made_up_step"));
  const after = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  expect(after.lifecycle).toBe(before.lifecycle);
  expect(after.revision).toBe(before.revision);
});

it("a block transition still blocks", () => {
  const f = lab();
  const before = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  const after = transitionLearningCycle(f.childId, f.homeworkId, before.revision, { type: "block", reason: "owner stop" }, { rootDir: f.rootDir });
  expect(after.lifecycle).toBe("blocked");
});
