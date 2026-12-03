import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { buildSpellingRecallItems } from "./learningCycleIngest";
import { createLearningCycle, getLearningCycle, transitionLearningCycle, type LearningCycleNodeContract } from "./learningCycleRepository";
import { publishBoardInstance } from "./learningBoardInstances";
import { latestMathAnswers } from "../chart/mathAnswers";
import { backfillSessionLedger } from "../scripts/backfillSessionLedger";

// Contract 71 (owner 2026-12-03): "constantly prove that Sunny works or does not work". Spelling answers were already in
// her append-only chart; math answers lived only in an editable cycle JSON file, so a value report could not stand on the
// record. Every saved math answer is now mirrored as a `math.answer_observed` row, and a later change to it (help heard
// in the room, a re-score) is a new row, never an edit.
const CHILD = "lab-child", HOMEWORK = "lab-math";
let root: string;
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  root = fs.mkdtempSync(path.join(os.tmpdir(), "math-answers-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
  openChart(CHILD).close();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

const rows = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db).filter(row => row.type === "math.answer_observed"); } finally { db.close(); } };
const cycleFile = () => path.join(root, "src/context", CHILD, "homework/cycles", `${HOMEWORK}.json`);

/** A saved math cycle with three answers on a "b1-check" stop (written as the runtime saves them). */
function mathLab() {
  seedSpellingLab(root, ["night", "light", "might"], "", CHILD);
  const items = buildSpellingRecallItems({ homeworkId: HOMEWORK, words: ["night", "light", "might"], evidenceIds: ["school:one"], measurementRole: "practice", exposure: "unseen" });
  const node = { nodeId: "b1-check", role: "baseline", title: "check", state: "ready", academicTarget: { domain: "spelling", skill: "x", targets: items.map(item => item.word) },
    algorithmOwner: "retrieval-practice", theoryId: "theory", experimentId: "check", mechanic: "recall", theme: "harbor", implementationType: "word-radar",
    openingScreen: { title: "check", purpose: "check" }, generationPrompt: null, artwork: { status: "ready", localPath: "/x.png", prompt: null }, sfxContract: [],
    companionContract: { events: ["completion"] }, evidenceIds: [],
    evidenceContract: { academic: true, engagement: true, companionObservations: true, spellingItems: Object.fromEntries(items.map(item => [item.id, item])) },
    artifactBinding: { contentId: "check", artifactId: "check", localArtifactPath: "/games/check.html", localArtworkPath: "/x.png", contractFingerprint: "recorded", validationStatus: "passed" } } as unknown as LearningCycleNodeContract;
  const cycle = { childId: CHILD, homeworkId: HOMEWORK, domain: "spelling", assignment: { title: "Lab math", contentFingerprint: "recorded", capturedEvidenceIds: ["school:one"], targets: ["a"] },
    academicTheory: { theoryId: "theory", revision: 1, hypothesis: "x", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, nodes: [node], initialLifecycle: "board_ready" as const };
  const board = publishBoardInstance({ ...cycle, boards: [] } as never, { kind: "teaching", predecessorBoardId: null, plannerDecisionId: "plan", evidenceIds: ["school:one"], nodeIds: ["b1-check"], publishedAt: "2026-10-01T00:00:00Z" });
  createLearningCycle({ ...cycle, boards: [board] }, { rootDir: root });
  const saved = JSON.parse(fs.readFileSync(cycleFile(), "utf8"));
  saved.domain = "math";
  saved.observations = [1, 2, 3].map(n => ({ observationId: `obs-${n}`, sourceId: "activity:lab-session:b1-check", itemId: `p${n}`, prompt: `${n} + ${n} = ?`,
    childResponse: String(n * 2 + (n === 3 ? 1 : 0)), constructLinks: [], result: { correct: n !== 3, score: n !== 3 ? 1 : 0 },
    assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "independent_probe", observedAt: `2026-11-20T15:0${n}:00.000Z`,
    confounds: ["measurement_role:fresh_checkpoint", "first_response"] }));
  fs.writeFileSync(cycleFile(), JSON.stringify(saved, null, 2));
  return getLearningCycle(CHILD, HOMEWORK, { rootDir: root })!;
}

it("a math answer whose record changes is mirrored to her chart as a new row, with its stop, help and role", () => {
  const cycle = mathLab();
  transitionLearningCycle(CHILD, HOMEWORK, cycle.revision, { type: "observation_help_added", reason: "adult explained", source: "test",
    rows: [{ observationId: "obs-2", scaffold: "adult_in_room", addConfounds: [] }] }, { rootDir: root });
  const mirrored = rows();
  expect(mirrored).toHaveLength(1);
  expect(mirrored[0].actor).toBe("system");
  expect(mirrored[0].occurred_at).toBe("2026-11-20T15:02:00.000Z");
  expect(mirrored[0].payload).toMatchObject({ homeworkId: HOMEWORK, observationId: "obs-2", itemId: "p2", nodeId: "b1-check", prompt: "2 + 2 = ?",
    childResponse: "4", correct: true, assistance: { status: "assisted", scaffolds: ["adult_in_room"] }, exposure: "unseen",
    provenance: "independent_probe", measurementRole: "fresh_checkpoint", observedAt: "2026-11-20T15:02:00.000Z" });
});

it("spelling cycles are not mirrored (their answers are already chart rows)", () => {
  const cycle = mathLab();
  const saved = JSON.parse(fs.readFileSync(cycleFile(), "utf8")); saved.domain = "spelling"; fs.writeFileSync(cycleFile(), JSON.stringify(saved));
  transitionLearningCycle(CHILD, HOMEWORK, cycle.revision, { type: "observation_help_added", reason: "x", source: "test",
    rows: [{ observationId: "obs-1", scaffold: "adult_in_room", addConfounds: [] }] }, { rootDir: root });
  expect(rows()).toHaveLength(0);
});

it("a failed chart write never stops the cycle from saving", () => {
  const cycle = mathLab();
  fs.rmSync(path.join(root, "charts"), { recursive: true, force: true });
  fs.writeFileSync(path.join(root, "charts"), "not a directory");
  const next = transitionLearningCycle(CHILD, HOMEWORK, cycle.revision, { type: "observation_help_added", reason: "x", source: "test",
    rows: [{ observationId: "obs-1", scaffold: "adult_in_room", addConfounds: [] }] }, { rootDir: root });
  expect(next.observations[0].assistance.status).toBe("assisted");
});

it("the backfill mirrors every saved math answer once, is safe to run twice, and the latest row per answer wins", () => {
  const cycle = mathLab();
  const run = (dryRun: boolean) => backfillSessionLedger({ sessionRoot: path.join(root, "none"), usageDir: path.join(root, "none"),
    contextRoot: path.join(root, "src/context"), dryRun, mathAnswers: true, log: () => {} });
  expect(run(true)[CHILD]["math.answer_observed"]).toBe(3);
  expect(rows()).toHaveLength(0);
  expect(run(false)[CHILD]["math.answer_observed"]).toBe(3);
  expect(run(false)[CHILD]["math.answer_observed"]).toBe(0);
  transitionLearningCycle(CHILD, HOMEWORK, cycle.revision, { type: "observation_help_added", reason: "x", source: "test",
    rows: [{ observationId: "obs-1", scaffold: "adult_in_room", addConfounds: [] }] }, { rootDir: root });
  expect(rows()).toHaveLength(4);
  const db = openChart(CHILD, { readonly: true });
  try {
    const latest = latestMathAnswers(exportEvents(db));
    expect(latest).toHaveLength(3);
    expect(latest.find(row => row.observationId === "obs-1")?.assistance.status).toBe("assisted");
  } finally { db.close(); }
});
