import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeActiveHomeworkLane } from "../engine/homeworkLanes";
import { createLearningCycle, getLearningCycle, lockDailyGoal, type LearningObservation } from "../engine/learningCycleRepository";
import { getChildChart } from "../profiles/childChart";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { resolveChildContextDir } from "../utils/contextRoot";
import { subjectDoorsFromChart } from "./subjectDoors";

// Subject doors, step 2 (owner, 2026-12-01). Each door's star arch shows today's reps against the goal the Planner set
// for that subject today; with no goal there is no arch (code never invents a number). When every subject with a goal
// today is full, the grand door opens once per family day and she gets a chest from the existing loot table, with its
// receipt; a second open the same day gives nothing more.
const roots: string[] = [];
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const CHILD = "lab-child";
const NOW = new Date("2026-12-01T18:00:00.000Z");
const right = (id: string, observedAt = NOW.toISOString()): LearningObservation => ({ observationId: id, sourceId: "activity:s1:n1", itemId: `item-${id}`, constructLinks: [],
  result: { correct: true, score: 1 }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt, confounds: [] });

function lab() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-door-goals-")); roots.push(rootDir);
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
  vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York");
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW);
  seedSpellingLab(rootDir, ["night", "light"], "", CHILD);
  const subject = (domain: "spelling" | "math", homeworkId: string, answers: LearningObservation[]) => {
    createLearningCycle({ childId: CHILD, homeworkId, domain, assignment: { title: domain, contentFingerprint: `fp-${domain}`, capturedEvidenceIds: [], targets: [] },
      academicTheory: { theoryId: "t", revision: 1, hypothesis: "h", supportCriteria: [], reviseCriteria: [], falsifyCriteria: [] }, engagementTheory: null, nodes: [] }, { rootDir });
    const file = path.join(resolveChildContextDir(CHILD, { rootDir }), "homework", "cycles", `${homeworkId}.json`);
    const saved = JSON.parse(fs.readFileSync(file, "utf8")); saved.observations = answers; fs.writeFileSync(file, JSON.stringify(saved));
    writeActiveHomeworkLane(CHILD, domain, { homeworkId, weekOf: "2026-11-30", testDate: null, wordList: [], nodes: [] } as never, { rootDir, select: domain === "spelling" });
  };
  const doors = () => subjectDoorsFromChart(getChildChart(CHILD, { rootDir }));
  return { rootDir, subject, doors };
}
afterEach(() => { vi.useRealTimers(); });

describe("her door's star arch", () => {
  it("shows today's reps against today's Planner goal, and no arch when no goal was set today", () => {
    const { rootDir, subject, doors } = lab();
    subject("spelling", "hw-spell", [right("s1"), right("s2"), right("s-old", "2026-11-29T18:00:00.000Z")]);
    subject("math", "hw-math", [right("m1")]);
    lockDailyGoal(CHILD, "hw-spell", { reps: 4, why: "Two alone yesterday; four is her stretch." }, "teaching", { rootDir });
    const byDomain = Object.fromEntries(doors().map(door => [door.domain, door]));
    expect(byDomain.spelling).toMatchObject({ goal: { reps: 4, why: "Two alone yesterday; four is her stretch." }, repsToday: 2 });
    expect(byDomain.math.goal).toBeNull();
    expect(byDomain.math.repsToday).toBe(1);
  });

  it("logs the goal it records once, with subject, reps and why", () => {
    const { rootDir, subject } = lab();
    subject("spelling", "hw-spell", []);
    const log = vi.spyOn(console, "log");
    lockDailyGoal(CHILD, "hw-spell", { reps: 3, why: "A short day." }, "teaching", { rootDir });
    lockDailyGoal(CHILD, "hw-spell", { reps: 3, why: "A short day." }, "teaching", { rootDir });
    expect(getLearningCycle(CHILD, "hw-spell", { rootDir })!.dailyGoals).toHaveLength(1);
    expect(log.mock.calls.flat().filter(line => String(line).includes("[subject-door] [goal] [set]"))).toEqual([
      expect.stringMatching(/subject=spelling reps=3 day=2026-12-01 stage=teaching why="A short day\."/)]);
  });
});

// The grand door now follows the one bar to the tests, not today's goals: see oneBarDoor.test.ts (REPS-01).
