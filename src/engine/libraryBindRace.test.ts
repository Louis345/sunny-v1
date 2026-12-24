import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { buildSpellingRecallItems } from "./learningCycleIngest";
import { createLearningCycle, getLearningCycle, type LearningCycleNodeContract } from "./learningCycleRepository";
import { publishBoardInstance } from "./learningBoardInstances";
import { recordCanonicalNodeCompletion } from "./learningCycleRuntime";
import { bindLibraryGame, launchBuiltInActivity } from "./canonicalProgressionGenerator";

// Reina 2026-11-28: the Planner put her Classroom lesson ("The Big Show") on board 8, but the stop was saved Not ready:
// learning_cycle_revision_conflict:expected=140:actual=141. Copying the lesson's 71 voice and clip files took long
// enough for another save to land first, and the library bind still used the board's old revision. Built games
// already rebase onto the latest record (2026-11-25); the library bind did not.
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

function lab() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "library-bind-race-")); roots.push(rootDir);
  for (const file of ["opus-ila/index.html", "_library.js"]) {
    const to = path.join(rootDir, "web/public/games/cookoff", file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(process.cwd(), "web/public/games/cookoff", file), to);
  }
  const childId = "race-child", homeworkId = "race-words";
  seedSpellingLab(rootDir, ["night", "light"], "", childId);
  const items = buildSpellingRecallItems({ homeworkId, words: ["night", "light"], evidenceIds: ["school:one"], measurementRole: "practice", exposure: "unseen" });
  const base = (nodeId: string, extra: Partial<LearningCycleNodeContract>): LearningCycleNodeContract => ({
    nodeId, role: "baseline", title: nodeId, state: "ready", academicTarget: { domain: "spelling", skill: "school words", targets: items.map(item => item.word) },
    algorithmOwner: "retrieval-practice", theoryId: "theory", experimentId: nodeId, mechanic: "guided spelling", theme: "harbor",
    openingScreen: { title: nodeId, purpose: "Practice school words" }, generationPrompt: { promptId: `${nodeId}-prompt` } as never,
    artwork: { status: "ready", localPath: "/generated/x.png", prompt: null }, sfxContract: [], companionContract: { events: ["completion"] },
    evidenceContract: { academic: true, engagement: true, companionObservations: true, spellingItems: Object.fromEntries(items.map(item => [item.id, item])) }, evidenceIds: [], artifactBinding: null, ...extra }) as LearningCycleNodeContract;
  const practice = base("practice", { implementationType: "word-radar",
    artifactBinding: { contentId: "practice", artifactId: "practice", localArtifactPath: "/games/practice.html", localArtworkPath: "/generated/x.png", contractFingerprint: "recorded", validationStatus: "passed" } });
  const library = base("lesson", { libraryGame: "opus-ila" });
  const explainer = base("explainer", { implementationType: "visual-explainer", state: "generating" });
  const cycle = { childId, homeworkId, domain: "spelling", assignment: { title: "School spelling", contentFingerprint: "recorded", capturedEvidenceIds: ["school:one"], targets: ["night", "light"] },
    academicTheory: { theoryId: "theory", revision: 1, hypothesis: "x", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, nodes: [practice, library, explainer], initialLifecycle: "board_ready" as const };
  const board = publishBoardInstance({ ...cycle, boards: [] } as never, { kind: "teaching", predecessorBoardId: null, plannerDecisionId: "plan", evidenceIds: ["school:one"], nodeIds: ["practice", "lesson", "explainer"], publishedAt: "2026-10-01T00:00:00Z" });
  createLearningCycle({ ...cycle, boards: [board] }, { rootDir });
  return { rootDir, childId, homeworkId, items };
}

it("binds a library game against the latest record when another save landed while it was being prepared", () => {
  const f = lab();
  const stale = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  // Another save lands meanwhile: a different stop finishes.
  recordCanonicalNodeCompletion({ childId: f.childId, homeworkId: f.homeworkId, sessionId: "s", nodeId: "practice", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
    targetResults: f.items.map(item => ({ target: item.id, correct: true, attemptedValue: item.word })) } }, { rootDir: f.rootDir });
  expect(getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!.revision).toBeGreaterThan(stale.revision);
  const bound = bindLibraryGame(stale, stale.nodes.find(node => node.nodeId === "lesson")!, { rootDir: f.rootDir });
  expect(bound.nodes.find(node => node.nodeId === "lesson")?.artifactBinding?.localArtifactPath).toBeTruthy();
  // The other stop's completion is kept, not overwritten.
  expect(bound.nodes.find(node => node.nodeId === "practice")?.state).toBe("completed");
});

it("retries a library game stop that lost its bind, with no build and no provider call", async () => {
  const { transitionLearningCycle } = await import("./learningCycleRepository");
  const { retryCutOffStop } = await import("./canonicalProgressionGenerator");
  const f = lab();
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  // What Reina's board 8 saved on 11/28.
  transitionLearningCycle(f.childId, f.homeworkId, cycle.revision, { type: "artifact_generation_attention_required", nodeId: "lesson",
    reason: "successor_node_failed:learning_cycle_revision_conflict:expected=140:actual=141", notReady: true }, { rootDir: f.rootDir });
  const out = await retryCutOffStop({ childId: f.childId, homeworkId: f.homeworkId, nodeId: "lesson", reason: "owner: Reina's Classroom stop lost its bind" }, { rootDir: f.rootDir });
  expect(out.rebuilt).toBe(true);
  expect(out.cycle.nodes.find(node => node.nodeId === "lesson")?.artifactBinding?.localArtifactPath).toBeTruthy();
});

// Ila 2026-11-29: board 4's first stop ("Two Doors, Two Letters", a visual explainer) was saved Not ready:
// learning_cycle_revision_conflict:expected=201:actual=202. The stop pictures are painted while the stops are set up,
// and each picture saves to the record; the built-in setup still used the record it started with. Yesterday's fix
// covered library games only. Why the lab missed it: no test set up a built-in stop while another save landed.
it("sets up a built-in stop against the latest record when a picture or another save landed meanwhile", () => {
  const f = lab();
  const stale = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  recordCanonicalNodeCompletion({ childId: f.childId, homeworkId: f.homeworkId, sessionId: "s", nodeId: "practice", result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
    targetResults: f.items.map(item => ({ target: item.id, correct: true, attemptedValue: item.word })) } }, { rootDir: f.rootDir });
  const bound = launchBuiltInActivity(f.childId, f.homeworkId, stale, stale.nodes.find(node => node.nodeId === "explainer")!, { rootDir: f.rootDir });
  expect(bound.nodes.find(node => node.nodeId === "explainer")?.artifactBinding?.localArtifactPath).toBe("/games/spelling-visual-explainer.html");
  expect(bound.nodes.find(node => node.nodeId === "practice")?.state).toBe("completed");
});

// Ila 2026-11-29: the board 4 explainer stayed Not ready because auto-repair refused it ("not_a_built_game:visual-explainer").
// A built-in stop has no build and no provider, so one that lost its save is set up again at $0, like a library game.
it("retries a built-in stop that lost its save, with no build and no provider call", async () => {
  const { transitionLearningCycle } = await import("./learningCycleRepository");
  const { retryCutOffStop } = await import("./canonicalProgressionGenerator");
  const f = lab();
  const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!;
  transitionLearningCycle(f.childId, f.homeworkId, cycle.revision, { type: "artifact_generation_attention_required", nodeId: "explainer",
    reason: "successor_node_failed:learning_cycle_revision_conflict:expected=201:actual=202", notReady: true }, { rootDir: f.rootDir });
  const out = await retryCutOffStop({ childId: f.childId, homeworkId: f.homeworkId, nodeId: "explainer", reason: "auto-repair" }, { rootDir: f.rootDir });
  expect(out.rebuilt).toBe(true);
  expect(out.cycle.nodes.find(node => node.nodeId === "explainer")?.artifactBinding?.localArtifactPath).toBe("/games/spelling-visual-explainer.html");
});

// Contract 82: a fix-it stop's page is made from the lesson in her chart, with its recorded lines beside it. It has no
// homework items, and a stop with none was refused ("no items matched") for every other library game.
it("builds a fix-it stop's page from the saved lesson, with its voice files, and no homework item", async () => {
  const { openChart } = await import("../chart/db");
  const { saveFixIt } = await import("./fixIt");
  const f = lab();
  vi.stubEnv("SUNNY_CHART_DIR", path.join(f.rootDir, "charts"));
  try {
    openChart(f.childId).close();
    const engine = "web/public/games/cookoff/elli-classroom/index.html";
    fs.mkdirSync(path.dirname(path.join(f.rootDir, engine)), { recursive: true }); fs.copyFileSync(engine, path.join(f.rootDir, engine));
    const questions = (["right_after", "next_day", "week_later"] as const).map(set => ({ id: `${set}-1`, set, kind: "number" as const, ask: `Share 12 for ${set}`, answer: "3417" }));
    await saveFixIt({ childId: f.childId, rootDir: f.rootDir, speak: async () => Buffer.from("mp3"), made: { lessonId: "L1", subject: "any", problemId: "p1", attempt: 1, title: "Fair", story: "s", picture: "p", cause: "c", approach: "a", why: "w", sources: [], model: "lab", costUsd: 0, steps: [["say", "Hello."], ["askNumber", "How many?", 4]], questions } });
    const cycle = getLearningCycle(f.childId, f.homeworkId, { rootDir: f.rootDir })!, lesson = cycle.nodes.find(node => node.nodeId === "lesson")!;
    const bound = bindLibraryGame(cycle, { ...lesson, libraryGame: "elli-classroom", fixIt: { lessonId: "L1", set: "right_after" }, evidenceContract: { ...lesson.evidenceContract, academic: false, spellingItems: {} } }, { rootDir: f.rootDir });
    const files = fs.readdirSync(f.rootDir, { recursive: true }).map(String), page = path.basename(bound.nodes.find(node => node.nodeId === "lesson")!.artifactBinding!.localArtifactPath);
    const html = fs.readFileSync(path.join(f.rootDir, files.find(name => path.basename(name) === page)!), "utf8");
    expect(html).toContain("Share 12 for right_after"); expect(html).not.toContain("Share 12 for next_day"); expect(html).not.toContain("3417");
    for (const voice of new Set(html.match(/fix-it-[0-9a-f]{40}\.mp3/g))) expect(files.filter(name => name.endsWith(voice)).length, voice).toBe(2);
  } finally { vi.unstubAllEnvs(); }
});
