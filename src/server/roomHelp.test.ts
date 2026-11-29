import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { buildSpellingRecallItems } from "../engine/learningCycleIngest";
import { createLearningCycle, getLearningCycle, transitionLearningCycle, type LearningCycleNodeContract } from "../engine/learningCycleRepository";
import { publishBoardInstance } from "../engine/learningBoardInstances";
import { recordCanonicalNodeCompletion } from "../engine/learningCycleRuntime";
import { summarizeAndSaveRoomTalk } from "./roomTalk";

// E1, human-caught (Ila 11/28, board 19 check): Mom explained ("It's six hundred… why did you put five hundred?",
// "What's the answer? Fifty. It's ninety.") while Elli was minimized, and the next answer (71 → 70) was saved as on her
// own. Why the human caught it: they were in the room. Why logs did not: room talk reached only a digest at session end,
// which never touched the record. Why the lab missed it: no test put an adult's explanation beside a saved answer.
// Contract 65: code times the adult's quote from the heard lines and raises only support, never the answer or score.
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

function lab() {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "room-help-")); roots.push(rootDir);
  const childId = "room-child", homeworkId = "room-words";
  seedSpellingLab(rootDir, ["night", "light", "might"], "", childId);
  const items = buildSpellingRecallItems({ homeworkId, words: ["night", "light", "might"], evidenceIds: ["school:one"], measurementRole: "practice", exposure: "unseen" });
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
  recordCanonicalNodeCompletion({ childId, homeworkId, sessionId: "s", nodeId: "check", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
    targetResults: items.map(item => ({ target: item.id, correct: true, attemptedValue: item.word })) } }, { rootDir });
  const saved = getLearningCycle(childId, homeworkId, { rootDir })!;
  // Space the three answers a minute apart in the record, as they would be in a real check.
  const t0 = Date.parse("2026-11-28T21:00:00Z");
  saved.observations.forEach((row, i) => { row.observedAt = new Date(t0 + i * 180_000).toISOString(); row.assistance = { status: "unassisted", scaffolds: [] }; });
  fs.writeFileSync(cycleFile(rootDir, childId, homeworkId), JSON.stringify(saved, null, 2));
  return { rootDir, childId, homeworkId, t0, observations: saved.observations };
}
function cycleFile(rootDir: string, childId: string, homeworkId: string) {
  const dir = path.join(rootDir, "src/context", childId, "homework/cycles");
  return path.join(dir, `${homeworkId}.json`);
}
const at = (t0: number, ms: number) => new Date(t0 + ms).toISOString();

it("marks an answer given right after an adult explains it as helped, and nothing else", async () => {
  const f = lab();
  expect(fs.existsSync(cycleFile(f.rootDir, f.childId, f.homeworkId))).toBe(true);
  const lines = [
    { at: at(f.t0, -30_000), text: "Good job, keep going." },                         // praise before answer 1
    { at: at(f.t0, 150_000), text: "What's the answer? Fifty. It's ninety." },        // 30 s before answer 2 (at +180 s)
    { at: at(f.t0, 340_000), text: "So is it ninety?" },                              // her own reasoning before answer 3
  ];
  await summarizeAndSaveRoomTalk({ childId: f.childId, sessionId: "s", lines, homeworkId: f.homeworkId, summarize: async () => ({
    summary: "Mom explained one problem.",
    her_words: [{ quote: "So is it ninety?", shows: "She checked her rounding aloud." }],
    adults_teaching: [{ quote: "Good job", shows: "praise", helps_answer: false }, { quote: "It's ninety", shows: "Mom gave the answer.", helps_answer: true }],
    feelings: [],
  }) }, { rootDir: f.rootDir });
  const after = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  const [first, second, third] = after.observations;
  expect(first.assistance.status).toBe("unassisted");
  expect(second.assistance.status).toBe("assisted");
  expect(second.assistance.scaffolds).toContain("adult_in_room");
  expect(second.confounds.some(value => value.startsWith("adult_help_heard:room:"))).toBe(true);
  expect(second.result).toEqual(f.observations[1].result);
  expect(second.childResponse).toBe(f.observations[1].childResponse);
  expect(third.assistance.status).toBe("unassisted");
});

it("never lowers help and changes nothing when no adult line helps", async () => {
  const f = lab();
  const before = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  await summarizeAndSaveRoomTalk({ childId: f.childId, sessionId: "s", homeworkId: f.homeworkId, lines: [{ at: at(f.t0, 150_000), text: "You wanna take a break?" }], summarize: async () => ({
    summary: "A break was offered.", her_words: [], adults_teaching: [{ quote: "You wanna take a break?", shows: "offer", helps_answer: false }], feelings: [] }) }, { rootDir: f.rootDir });
  expect(getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!.revision).toBe(before.revision);
  // A transition that tries to lower help is refused.
  const helped = transitionLearningCycle(f.childId, f.homeworkId, before.revision, { type: "observation_help_added", reason: "test", source: "test",
    rows: [{ observationId: before.observations[0].observationId, scaffold: "adult_in_room", addConfounds: ["adult_help_heard:test"] }] }, { rootDir: f.rootDir });
  expect(helped.observations[0].assistance.status).toBe("assisted");
  expect(helped.observations[0].result).toEqual(before.observations[0].result);
});
