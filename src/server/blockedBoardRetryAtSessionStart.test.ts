import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The model boundary only: the Planner decision and the successor build are stubbed (no paid calls).
const advance = vi.hoisted(() => vi.fn());
const prepare = vi.hoisted(() => vi.fn());
vi.mock("../shared/childRegistry", async original => ({ ...await original<typeof import("../shared/childRegistry")>(), listChildProfileIds: () => ["retry-lab"] }));
vi.mock("../engine/learningCycleRuntime", async (importOriginal) => ({ ...(await importOriginal<object>()), advanceCanonicalCycleFromEvidence: advance }));
vi.mock("../engine/canonicalProgressionGenerator", async (importOriginal) => ({ ...(await importOriginal<object>()), prepareSuccessorBoard: prepare }));
import { createLearningCycle, getLearningCycle, transitionLearningCycle, type CreateLearningCycleInput, type LearningCycleRecordV2 } from "../engine/learningCycleRepository";
import { publishBoardInstance } from "../engine/learningBoardInstances";
import { retryCutOffDecisionAtStart } from "../engine/learningCycleRuntime";
import { acquireMathGenerationLease, resolveAdaptiveMathDraftDir } from "../engine/adaptiveMathDiscovery";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { linearJourneyFixture } from "../scripts/fixtures/authoredJourney";
import { resumeSuccessorAtSessionStart } from "./session-bootstrap";
import { recoverAfterSleep, resumeSuccessorBoards } from "./routes";

// RETRY-01, human-caught over four weeks of records: a kiosk restart (deploy) or a dropped connection cut off the
// Planner's next-board decision; the board was marked blocked and waited, often for hours, until the owner approved a
// retry by hand (he approved nearly every one, once across a test morning).
// Why the human caught it: she sat down to a board that never came, and he was the only way to unblock it.
// Why the logs did not: each block printed "[canonical-progression] [blocked]" once; later session starts and server
// starts skipped the blocked board silently, so nothing said it was still waiting or that a retry would fix it.
// Why the lab missed it: every retry test either approved the retry by hand or dropped the connection inside the same
// call; no test restarted Sunny mid-decision and then opened her next session on the blocked board.
const childId = "retry-lab", homeworkId = "hw-retry-lab";
const RESTART = "provider_outcome_uncertain:/lab/planner/provider-receipts/aaaa.json";
const DROPPED = "provider_outcome_uncertain:/lab/planner/provider-receipts/aaaa.json: Request was aborted.";
const AUTO = "Automatic: one retry at session start after a restart or dropped connection (owner, 2026-12-15)";
let root: string;
const opts = () => ({ rootDir: root });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-retry-lab-"));
  vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(root, "src/context"));
  vi.stubEnv("SUNNY_CHART_DIR", "");
  vi.stubEnv("SUNNY_CHILD", childId);
  for (const name of ["SUNNY_CERTIFICATION_RUN_ID", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) vi.stubEnv(name, "");
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("lab_external_network_forbidden"); }));
  seedSpellingLab(root, ["brim"], "", childId);
  advance.mockReset(); prepare.mockReset();
  advance.mockImplementation(async () => getLearningCycle(childId, homeworkId, opts()));
  prepare.mockImplementation(async () => getLearningCycle(childId, homeworkId, opts()));
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

/** Her finished board's next decision, blocked with `reason`. */
function blocked(reason: string): LearningCycleRecordV2 {
  const context = path.join(root, "src/context", childId);
  const pending = { homeworkId, weekOf: "2026-12-14", testDate: null, wordList: ["brim"], contentProfile: { practiceDomain: "spelling" },
    nodes: [{ id: "current-activity", type: "word-radar", targets: ["brim"], difficulty: 1, source: "chart_planner" }] };
  const homework = path.join(context, "homework"); fs.mkdirSync(homework, { recursive: true });
  fs.writeFileSync(path.join(homework, "current.json"), JSON.stringify({ version: 1, childId, selectedDomain: "spelling", current: pending, activeByDomain: { spelling: pending } }));
  const input: CreateLearningCycleInput = {
    childId, homeworkId, domain: "spelling", initialLifecycle: "baseline_evaluating",
    assignment: { title: "Invented assignment", contentFingerprint: "invented", capturedEvidenceIds: ["assignment:invented"], targets: ["brim"] },
    academicTheory: { theoryId: "invented-theory", revision: 1, hypothesis: "An invented test hypothesis", supportCriteria: ["Captured response"], reviseCriteria: ["Missing response"], falsifyCriteria: ["No response"] }, engagementTheory: null,
    nodes: [{ nodeId: "current-activity", role: "baseline", title: "Current activity", state: "completed",
      academicTarget: { domain: "spelling", skill: "spelling", targets: ["brim"] }, algorithmOwner: "retrieval-practice", theoryId: "invented-theory", experimentId: "invented-experiment", mechanic: "word-radar", theme: "invented",
      openingScreen: { title: "Current activity", purpose: "Invented activity" }, generationPrompt: null, artifactBinding: null, artwork: { status: "pending", localPath: null, prompt: null }, sfxContract: ["tap", "complete"], companionContract: { events: ["session_complete"] }, evidenceContract: { academic: true, engagement: true, companionObservations: true }, evidenceIds: [] }],
  };
  const board = publishBoardInstance({ ...input, boards: [] } as never, { kind: "teaching", definition: linearJourneyFixture(["current-activity"]), predecessorBoardId: null, plannerDecisionId: "invented-decision", evidenceIds: ["assignment:invented"], nodeIds: ["current-activity"], publishedAt: "2026-12-14T00:00:00Z" });
  const cycle = createLearningCycle({ ...input, boards: [board] }, opts());
  return transitionLearningCycle(childId, homeworkId, cycle.revision, { type: "block", reason }, opts());
}
const latest = () => getLearningCycle(childId, homeworkId, opts())!;
const automaticRetries = () => latest().decisionHistory.filter(row => row.eventType === "planner_retry_authorized" && row.reason.includes(AUTO));
/** The retried decision is cut off again (another restart). */
const blockAgain = (reason = RESTART) => transitionLearningCycle(childId, homeworkId, latest().revision, { type: "block", reason }, opts());
const logged = (text: string) => (console.log as unknown as ReturnType<typeof vi.fn>).mock.calls.some(call => String(call[0]).includes(text));

describe("a board blocked by a restart or dropped connection retries once at the next session start (RETRY-01)", () => {
  it.each([["a restart", RESTART], ["a dropped connection", DROPPED]])("retries a decision blocked by %s once, through the existing authorization", async (_, reason) => {
    const before = blocked(reason);
    await resumeSuccessorAtSessionStart(before);
    expect(advance).toHaveBeenCalledTimes(1);
    expect(advance).toHaveBeenCalledWith({ childId, homeworkId });
    const retries = automaticRetries();
    expect(retries).toHaveLength(1);
    expect(retries[0]!.reason).toBe(`Replacement authorized for ${before.decisionHistory.at(-1)!.decisionId}: ${AUTO}`);
    expect(latest().lifecycle).toBe("baseline_evaluating");
    expect(logged("[canonical-progression] [retry] [session-start] at=session")).toBe(true);
  });

  it("does not retry again at a second session start after the retry was cut off too", async () => {
    blocked(RESTART);
    await resumeSuccessorAtSessionStart(latest());
    blockAgain();
    expect(resumeSuccessorAtSessionStart(latest())).toBeNull();
    expect(advance).toHaveBeenCalledTimes(1);
    expect(automaticRetries()).toHaveLength(1);
    expect(latest().lifecycle).toBe("blocked");
    expect(logged("[canonical-progression] [retry] [skipped] at=session")).toBe(true);
  });

  it.each([
    "planner_decision_invalid:planner_response_max_tokens",
    "provider_outcome_uncertain:/lab/planner/provider-receipts/aaaa.json: 500 Internal server error",
    "planner_decision_invalid:canonical_progression_tools_unfinished:lab",
    "planner_decision_invalid:board_definition_missing",
  ])("leaves a board blocked for %s waiting for the owner", (reason) => {
    const before = blocked(reason);
    expect(resumeSuccessorAtSessionStart(before)).toBeNull();
    expect(advance).not.toHaveBeenCalled();
    expect(latest().decisionHistory).toHaveLength(before.decisionHistory.length);
    expect(latest().lifecycle).toBe("blocked");
  });

  it("does nothing while a stop of that board is generating", () => {
    const before = blocked(RESTART);
    const building = { ...before, nodes: before.nodes.map(node => ({ ...node, state: "generating" as const })) };
    expect(retryCutOffDecisionAtStart(building, "session", opts())).toBe(building);
    expect(automaticRetries()).toHaveLength(0);
    expect(latest().lifecycle).toBe("blocked");
    expect(logged("why=build_running")).toBe(true);
  });

  // Owner, 2026-12-15: the separate math worker builds under its own per-homework lease, not a node in "generating".
  it("waits while the math worker holds a live lease for the same homework", () => {
    blocked(RESTART);
    expect(acquireMathGenerationLease({ rootDir: root, childId, homeworkId, ownerPid: process.pid }).acquired).toBe(true);
    expect(resumeSuccessorAtSessionStart(latest())).toBeNull();
    expect(advance).not.toHaveBeenCalled();
    expect(automaticRetries()).toHaveLength(0);
    expect(logged("[canonical-progression] [retry] [skipped] at=session homework=hw-retry-lab why=worker_running")).toBe(true);
  });

  it("retries when the math worker's lease is stale, by the lease's own staleness rule", async () => {
    blocked(RESTART);
    const lease = path.join(resolveAdaptiveMathDraftDir(childId, homeworkId, opts()), "adaptive-generation-job.json.worker-lock");
    fs.mkdirSync(path.dirname(lease), { recursive: true });
    fs.writeFileSync(lease, JSON.stringify({ token: "old", acquiredAt: new Date(Date.now() - 2 * 3_600_000).toISOString() }));
    await resumeSuccessorAtSessionStart(latest());
    expect(advance).toHaveBeenCalledTimes(1);
    expect(automaticRetries()).toHaveLength(1);
  });

  it("retries when the math worker is building another homework", async () => {
    blocked(RESTART);
    expect(acquireMathGenerationLease({ rootDir: root, childId, homeworkId: "hw-other-lab", ownerPid: process.pid }).acquired).toBe(true);
    await resumeSuccessorAtSessionStart(latest());
    expect(advance).toHaveBeenCalledTimes(1);
    expect(automaticRetries()).toHaveLength(1);
  });

  it("retries a current homework's cut-off decision once at server start, and not on the next server start", async () => {
    blocked(DROPPED);
    resumeSuccessorBoards({ force: true });
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledWith({ childId, homeworkId }));
    expect(advance).toHaveBeenCalledTimes(1);
    expect(automaticRetries()).toHaveLength(1);
    expect(logged("[canonical-progression] [retry] [session-start] at=startup")).toBe(true);
    blockAgain(DROPPED);
    resumeSuccessorBoards({ force: true });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(advance).toHaveBeenCalledTimes(1);
    expect(automaticRetries()).toHaveLength(1);
  });

  // 2026-12-21: the lid was closed. The parent hears about it only when the sleep really cut her work off.
  describe("after the computer slept", () => {
    const alertsFile = () => path.join(root, "src/context", childId, "sunny_health", "parent-alerts.ndjson");
    const alerts = () => fs.existsSync(alertsFile()) ? fs.readFileSync(alertsFile(), "utf8").trim().split("\n").map(line => JSON.parse(line) as { kind: string; text: string }) : [];
    const slept = (endedMsAgo: number) => ({ from: new Date(Date.now() - endedMsAgo - 40 * 60_000), to: new Date(Date.now() - endedMsAgo), minutes: 40 });

    it("tells the parent once in plain words, however many times the lid closes, then resumes her work", async () => {
      blocked(DROPPED);
      const resume = vi.fn();
      await recoverAfterSleep(slept(0), resume); await recoverAfterSleep(slept(0), resume);
      expect(alerts()).toHaveLength(1);
      expect(alerts()[0]).toMatchObject({ kind: "kiosk_slept", text: expect.stringMatching(/asleep for about 40 minutes.*Keep the lid open/) });
      expect(resume).toHaveBeenCalledTimes(2);
    });

    it("says nothing about a board that was already blocked before the lid closed", async () => {
      blocked(DROPPED);
      const later = { from: new Date(Date.now() + 60_000), to: new Date(Date.now() + 120_000), minutes: 1 }, resume = vi.fn();
      await recoverAfterSleep(later, resume);
      expect(alerts()).toEqual([]);
      expect(resume).toHaveBeenCalledTimes(1);
    });

    it("still resumes everything when one homework cannot be read", async () => {
      blocked(DROPPED);
      const cycles = path.join(root, "src/context", childId, "homework/cycles");
      for (const file of fs.readdirSync(cycles)) fs.writeFileSync(path.join(cycles, file), "{broken");
      const resume = vi.fn();
      await recoverAfterSleep(slept(0), resume);
      expect(resume).toHaveBeenCalledTimes(1);
      expect((console.error as unknown as ReturnType<typeof vi.fn>).mock.calls.some(call => String(call[0]).includes("[wake-recovery] [skipped]"))).toBe(true);
    });
  });

  it("refuses (Law 2 counter guard) a history that already holds two automatic retries since the last decision", () => {
    const before = blocked(RESTART);
    const row = { ...before.decisionHistory.at(-1)!, eventType: "planner_retry_authorized" as const, reason: `Replacement authorized for x: ${AUTO}` };
    const looped = { ...before, decisionHistory: [...before.decisionHistory.slice(0, -1), row, row, before.decisionHistory.at(-1)!] };
    expect(retryCutOffDecisionAtStart(looped, "session", opts())).toBe(looped);
    expect(automaticRetries()).toHaveLength(0);
    expect((console.error as unknown as ReturnType<typeof vi.fn>).mock.calls.some(call => String(call[0]).includes("planner_session_start_retry_limit"))).toBe(true);
  });
});
