import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import * as canvas from "./adventureBoardCanvas";
import { currentBoardInstance } from "./learningBoardInstances";
import { recordSpellingDiscoveryAttempt } from "./learningCycleRuntime";
import { DEMO_CHILD_ID, DEMO_HOMEWORK_ID, seedQuestBossDemo } from "../scripts/questBossDemo";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";

// Issue #61 (Ila, 12/1): "Which one is sudden + ly?" spelled its own answer, and her taps were saved as her own.
// The label is deterministic and label-only: the answer is saved (never refused, the board never changes), as
// answer-shown help, so it can never count as her own work or light a star on her subject door.
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

async function demo() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-answer-shown-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  vi.stubGlobal("fetch", () => { throw Error("lab_forbids_network"); });
  vi.spyOn(canvas, "verifyPreparingBoardCanvas").mockResolvedValue(undefined);
  seedSpellingLab(rootDir, ["rocket"], "", DEMO_CHILD_ID);
  const cycle = await seedQuestBossDemo({ rootDir });
  const warmUp = cycle.nodes.find(node => currentBoardInstance(cycle).nodeIds.includes(node.nodeId) && node.role === "baseline")!;
  const item = Object.values(warmUp.evidenceContract.spellingItems!)[0]!;
  return { rootDir, item };
}

it("saves an answer whose question spelled the word as answer-shown help, and still saves it", async () => {
  const { rootDir, item } = await demo();
  const log = vi.spyOn(console, "log");
  const saved = recordSpellingDiscoveryAttempt({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID,
    attempt: { attemptId: "shown-1", itemId: item.id, attemptedValue: item.word, observedAt: new Date().toISOString() },
    support: { status: "unassisted", scaffolds: [] }, screenText: `Which one is ${item.word.slice(0, 3)} + ${item.word.slice(3)}?\n${item.word}\n${item.word}t\n${item.word.slice(1)}` }, { rootDir });
  const row = saved.observations.find(observation => observation.observationId === "shown-1")!;
  expect(row.result.correct).toBe(true);
  expect(row.assistance).toEqual({ status: "assisted", scaffolds: ["answer_shown"] });
  expect(row.confounds).toEqual(expect.arrayContaining(["answer_shown", "answer_shown_where:question"]));
  expect(log.mock.calls.flat().join("\n")).toMatch(/ 🎮 \[answer-shown\] \[flagged\] item=\S+ where=question/);
});

it("keeps a clean answer her own", async () => {
  const { rootDir, item } = await demo();
  const saved = recordSpellingDiscoveryAttempt({ childId: DEMO_CHILD_ID, homeworkId: DEMO_HOMEWORK_ID,
    attempt: { attemptId: "clean-1", itemId: item.id, attemptedValue: item.word, observedAt: new Date().toISOString() },
    support: { status: "unassisted", scaffolds: [] }, screenText: `Listen, then pick the right spelling.\n${item.word}\n${item.word}t` }, { rootDir });
  expect(saved.observations.find(observation => observation.observationId === "clean-1")!.assistance).toEqual({ status: "unassisted", scaffolds: [] });
});
