import {verifyPreparingBoardCanvas} from "./adventureBoardCanvas";
import {linearJourneyFixture} from '../scripts/fixtures/authoredJourney';
import fs from "fs";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLEPT_FAILURE, createLearningCycle, getLearningCycle, transitionLearningCycle } from "./learningCycleRepository";
import { resolveChildContextDir } from "../utils/contextRoot";
import { buildSpellingRecallItems } from "./learningCycleIngest";
import { runDirectBrowserSmokeCheck, buildAdaptiveProgressionCreatorPrompt } from "./directMathExperience";
import { judgeChildFacingScreens } from "./childFacingVisualGate";
vi.mock("../scripts/validateGeneratedGame",()=>({validateGeneratedGame:()=>({passed:true,failures:[]})}));
vi.mock("./generatedArtifactRuntimeValidator",()=>({validateGeneratedArtifactRuntime:async()=>({passed:true,failures:[]})}));
vi.mock("./directMathExperience",async original=>({...await original<typeof import("./directMathExperience")>(),runDirectBrowserSmokeCheck:vi.fn(async()=>({passed:false,failures:["real_controls_broken"],screenshots:[]}))}));
vi.mock("./childFacingVisualGate",()=>({
  selectChildFacingJourneyScreens: (screenshots: string[]) => {
    const selected = screenshots.filter(file => file.includes("-sunny-item-") || file.includes("-sunny-completion"));
    return selected.length > 0 ? selected : screenshots;
  },
  judgeChildFacingScreens:vi.fn(async()=>({decision:"approve",observations:[]})),
}));
import { autoRepairNotReadyStops, generateCanonicalProgressionArtifact, repairNotReadyActivities, repairNotReadyActivity } from "./canonicalProgressionGenerator";
import { canonicalJourneyLaunchable } from "./learningCycleRepository";
import { currentBoardInstance } from "./learningBoardInstances";

// I2: every temp root this file makes is removed after the file runs.
const tempRoots: string[] = [];
afterAll(() => { for (const dir of tempRoots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function root(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-progression-"));
  tempRoots.push(dir);
  return dir;
}

beforeEach(() => {
  vi.mocked(judgeChildFacingScreens).mockResolvedValue({ decision: "approve", observations: [] });
  vi.mocked(runDirectBrowserSmokeCheck).mockResolvedValue({
    passed: false,
    failures: ["real_controls_broken"],
    screenshots: [],
  });
});

function baseInput() {
  const contract = (id: string, role: "baseline" | "quest" | "boss", state: "ready" | "locked") => ({
    nodeId: id, role, title: role === "quest" ? "Quest" : role === "boss" ? "Boss" : "Fact Blaster", state,
    academicTarget: { domain: "math", skill: "multiplication", targets: ["2x5"] }, algorithmOwner: "retrieval-practice",
    theoryId: "theory", experimentId: `experiment-${id}`, mechanic: role === "baseline" ? "fact-retrieval" : "adaptive-challenge", theme: "space",
    openingScreen: { title: role === "quest" ? "Quest" : role === "boss" ? "Boss" : "Fact Blaster", purpose: "Practice multiplication" },
    generationPrompt: null, artifactBinding: role === "baseline" ? { contentId: "facts", artifactId: "facts", localArtifactPath: "/games/facts.html", localArtworkPath: "/generated/facts.png", contractFingerprint: "facts", validationStatus: "passed" as const } : null,
    artwork: { status: "ready" as const, localPath: role === "quest" ? "/generated/adventure-board-demo/quest.jpeg" : role === "boss" ? "/generated/adventure-board-demo/boss.jpeg" : "/generated/facts.png", prompt: null },
    sfxContract: ["tap", "correct", "incorrect", "progress", "complete"], companionContract: { events: ["session_complete"] },
    evidenceContract: { academic: true, engagement: true, companionObservations: true }, evidenceIds: [],
  });
  return { childId: "reina", homeworkId: "hw-progression", domain: "math", assignment: { title: "Multiplication", contentFingerprint: "fp", capturedEvidenceIds: ["pdf"], targets: ["2x5"] }, academicTheory: { theoryId: "theory", revision: 1, hypothesis: "Test transfer", supportCriteria: [".8"], reviseCriteria: ["below .8"], falsifyCriteria: ["below .5"] }, engagementTheory: null, nodes: [contract("facts", "baseline", "ready")] };
}

/** Contract 21: a Quest exists only as a node of a successor board authorized by one Planner decision. */
function decideQuest(rootDir: string, revision: number, reason = "Ready for transfer") {
  const observed = transitionLearningCycle("reina", "hw-progression", revision, {
    type: "instrument_observed", nodeId: "facts", observations: [],
    academicEvidence: [{ evidenceId: "attempt:1", summary: "correct", accuracy: 1 }], engagementEvidence: [], companionObservations: [],
  }, { rootDir });
  return transitionLearningCycle("reina", "hw-progression", observed.revision, {
    type: "theory_decided",
    decision: {
      status: "supported", reason, nextAction: "generate_quest", progressionAction: "generate_quest",
      evidenceIds: ["attempt:1"], predictionEvaluationIds: [], preserve: [], change: [], testNext: [], nextEvidenceRequired: [],
      successor: {boardDefinition:linearJourneyFixture(["quest"]),  instruments: [{ nodeId: "quest", title: "Quest", academicTarget: "multiplication transfer", mechanic: "adaptive-challenge", theme: "space", openingPurpose: "Practice multiplication", creatorPrompt: "Build the transfer Quest.", encounter: "quest" }] },
    },
  }, { rootDir });
}

/** Human review noticed that Planner node IDs repeat across assignments. Logs
 * surfaced a request mismatch but not the missing assignment namespace. The lab
 * used a fresh root per assignment, so its resume tests never exercised this.
 */
describe("spelling Creator assignment-scoped checkpoints", () => {
  let rootDir: string;
  beforeEach(() => {
    rootDir = root();
    vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
    vi.stubEnv("SUNNY_GENERATION_MODEL", "recorded-creator-model");
    vi.stubGlobal("fetch", () => { throw new Error("test_forbids_provider_calls"); });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    fs.rmSync(rootDir, { recursive: true, force: true });
  });
  const quality = (homeworkId?: string) => path.join(rootDir, "src/context/lab-child/homework/games/.validation", ...(homeworkId ? ["assignments", homeworkId] : []), "facts/quality");
  const bytes = (dir: string) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).map(String).sort()
    .filter(file => fs.statSync(path.join(dir, file)).isFile()).map(file => [file, fs.readFileSync(path.join(dir, file), "utf8")]));
  function fixture(homeworkId: string, word: string, role: "baseline" | "quest" = "baseline") {
    const initial = baseInput();
    initial.childId = "lab-child"; initial.homeworkId = homeworkId; initial.domain = "spelling";
    initial.assignment = { title: "Recorded spelling", contentFingerprint: homeworkId, capturedEvidenceIds: ["source:lab"], targets: [word] };
    const item = buildSpellingRecallItems({ homeworkId, words: [word], evidenceIds: ["source:lab"], measurementRole: "practice", exposure: "practiced", occasionId: "facts" })[0];
    initial.nodes = [{ ...initial.nodes[0], role, state: "generating", artifactBinding: null,
      academicTarget: { domain: "spelling", skill: "word-recall", targets: [word] },
      generationPrompt: { promptId: `${homeworkId}:prompt`, text: `Practice ${word}`, createdFromEvidenceIds: ["source:lab"] },
      artwork: { status: "pending", localPath: null, prompt: "An abstract backdrop" },
      evidenceContract: { academic: true, engagement: true, companionObservations: true, spellingItems: { [item.id]: item }, itemRoles: { [item.id]: "practice" } },
    }] as never;
    const cycle = createLearningCycle(initial, { rootDir });
    const generateArtwork = vi.fn(async () => `/recorded/${homeworkId}.png`);
    const generateHtml = vi.fn(async () => `<html><h1>Fact Blaster</h1><p>${item.id}: ${word}</p></html>`);
    const input = { childId: initial.childId, homeworkId, nodeId: "facts", generateArtwork, generateHtml };
    const interrupt = () => generateCanonicalProgressionArtifact({ ...input, validate: async () => {
      throw new Error("recorded_interruption");
    } }, { rootDir });
    const resume = () => generateCanonicalProgressionArtifact({ ...input, validate: async () => ({ passed: true, failures: [] }) }, { rootDir });
    const validateDefault = () => generateCanonicalProgressionArtifact(input, { rootDir });
    return { cycle, item, generateArtwork, generateHtml, interrupt, resume, validateDefault };
  }
  async function legacyFixture(role: "baseline" | "quest" = "baseline") {
    const value = fixture("hw-first", "night", role);
    await expect(value.interrupt()).rejects.toThrow("recorded_interruption");
    // Recreate the pre-fix layout from real recorded provider-stage files.
    if (fs.existsSync(quality("hw-first"))) {
      fs.mkdirSync(path.dirname(quality()), { recursive: true });
      fs.renameSync(quality("hw-first"), quality());
    }
    return value;
  }

  it("generates different frozen words for the same child/node in two assignments, then resumes with zero additional calls", async () => {
    const first = fixture("hw-first", "night"), second = fixture("hw-second", "light");
    await expect(first.interrupt()).rejects.toThrow("recorded_interruption");
    await expect(second.interrupt()).rejects.toThrow("recorded_interruption");
    const firstBytes = bytes(quality("hw-first")), secondBytes = bytes(quality("hw-second"));
    expect(firstBytes["creator-1.input.json"]).toContain(first.item.id);
    expect(secondBytes["creator-1.input.json"]).toContain(second.item.id);
    for (const value of [first, second]) {
      const ready = await value.resume();
      expect(ready.nodes[0].artifactBinding?.validationStatus).toBe("passed");
      expect(ready.nodes[0].evidenceContract).toEqual(value.cycle.nodes[0].evidenceContract);
      await value.resume();
      expect(value.generateHtml).toHaveBeenCalledOnce();
      expect(value.generateArtwork).toHaveBeenCalledOnce();
    }
    expect(bytes(quality("hw-first"))).toEqual(firstBytes);
    expect(bytes(quality("hw-second"))).toEqual(secondBytes);
    expect(fs.existsSync(quality())).toBe(false);
  });

  it("reuses matching legacy completed artwork/Creator receipts byte-for-byte with their original model and frozen evidence", async () => {
    const value = await legacyFixture(), legacy = bytes(quality());
    const requestFiles = Object.keys(legacy).filter(file => file.startsWith("provider-diagnostics/") && file.endsWith(".request.json"));
    expect(requestFiles).toHaveLength(2);
    transitionLearningCycle("lab-child", "hw-first", value.cycle.revision, { type: "prediction_evaluations_recorded", evaluations: [] }, { rootDir });
    vi.stubEnv("SUNNY_GENERATION_MODEL", "different-current-model");
    const ready = await value.resume();
    expect(ready.nodes[0].artifactBinding?.validationStatus).toBe("passed");
    expect(value.generateHtml).toHaveBeenCalledOnce();
    expect(value.generateArtwork).toHaveBeenCalledOnce();
    expect(bytes(quality())).toEqual(legacy);
    expect(bytes(quality("hw-first"))).toEqual(legacy);
    for (const file of requestFiles) {
      expect(fs.statSync(path.join(quality("hw-first"), file)).mode & 0o777).toBe(0o600);
    }
    expect(JSON.stringify(legacy)).toContain("recorded-creator-model");
    expect(JSON.stringify(bytes(quality("hw-first")))).not.toContain("different-current-model");
  });

  it("does not adopt or overwrite another assignment's legacy snapshot or completed receipts", async () => {
    const first = await legacyFixture(), legacy = bytes(quality());
    const second = fixture("hw-second", "light");
    await second.resume();
    expect(second.generateHtml).toHaveBeenCalledOnce();
    expect(second.generateArtwork).toHaveBeenCalledOnce();
    expect(bytes(quality())).toEqual(legacy);
    const saved = JSON.parse(bytes(quality("hw-second"))["creator-1.input.json"]);
    expect(saved.input.cycle.homeworkId).toBe("hw-second");
    expect(saved.input.node.evidenceContract.spellingItems).toHaveProperty(second.item.id);
    await first.resume();
    expect(first.generateHtml).toHaveBeenCalledOnce();
    expect(first.generateArtwork).toHaveBeenCalledOnce();
  });

  it("reuses a matching completed legacy receipt even when its stage pointer is missing", async () => {
    const value = await legacyFixture();
    fs.unlinkSync(path.join(quality(), "provider-receipts/creator-1.stage.json"));
    const legacy = bytes(quality());
    await value.resume();
    expect(value.generateHtml).toHaveBeenCalledOnce();
    expect(value.generateArtwork).toHaveBeenCalledOnce();
    expect(bytes(quality())).toEqual(legacy);
  });

  it.each(["baseline", "quest"] as const)("does not regenerate or relabel a completed legacy %s request after the configured provider changes", async role => {
    const value = await legacyFixture(role), legacy = bytes(quality());
    // A Quest or Boss reads SUNNY_QUEST_BOSS_MODEL (Opus 5.5 by default, owner 2026-12-07); other stops SUNNY_GENERATION_MODEL.
    vi.stubEnv(role === "quest" ? "SUNNY_QUEST_BOSS_MODEL" : "SUNNY_GENERATION_MODEL", "gpt-recorded-other-provider");
    await expect(value.resume()).rejects.toThrow("provider_stage_request_changed:creator-1");
    expect(value.generateHtml).toHaveBeenCalledOnce();
    expect(value.generateArtwork).toHaveBeenCalledOnce();
    expect(bytes(quality())).toEqual(legacy);
  });

  it("preserves an uncertain legacy request and refuses another provider call", async () => {
    const value = await legacyFixture();
    const stage = JSON.parse(fs.readFileSync(path.join(quality(), "provider-receipts/creator-1.stage.json"), "utf8"));
    fs.writeFileSync(path.join(quality(), `provider-receipts/${stage.requestHash}.json`), JSON.stringify({ status: "in_flight", model: "recorded-creator-model" }));
    const legacy = bytes(quality());
    await expect(value.resume()).rejects.toThrow("provider_outcome_uncertain");
    expect(value.generateHtml).toHaveBeenCalledOnce();
    expect(value.generateArtwork).toHaveBeenCalledOnce();
    expect(bytes(quality())).toEqual(legacy);
    expect(bytes(quality("hw-first"))).toEqual(legacy);
  });

  it("refuses a conflicting scoped snapshot without overwriting either copy", async () => {
    const value = await legacyFixture(), legacy = bytes(quality());
    fs.mkdirSync(quality("hw-first"), { recursive: true });
    const destination = path.join(quality("hw-first"), "creator-1.input.json");
    const conflictingBytes = legacy["creator-1.input.json"] + "\n";
    fs.writeFileSync(destination, conflictingBytes);
    await expect(value.resume()).rejects.toThrow("spelling_legacy_checkpoint_conflict");
    expect(fs.readFileSync(destination, "utf8")).toBe(conflictingBytes);
    expect(bytes(quality())).toEqual(legacy);
    expect(value.generateHtml).toHaveBeenCalledOnce();
    expect(value.generateArtwork).toHaveBeenCalledOnce();
  });

  it("fails closed on a changed matching legacy frozen snapshot without new calls or overwrites", async () => {
    const value = await legacyFixture();
    const file = path.join(quality(), "creator-1.input.json");
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    saved.input.node.academicTarget.targets = ["invented"];
    fs.writeFileSync(file, JSON.stringify(saved));
    const legacy = bytes(quality());
    await expect(value.resume()).rejects.toThrow("spelling_creator_snapshot_changed");
    expect(bytes(quality())).toEqual(legacy);
    expect(value.generateHtml).toHaveBeenCalledOnce();
    expect(value.generateArtwork).toHaveBeenCalledOnce();
  });
});

describe("canonical progression generation", () => {
  it("checkpoints an uncertain math Creator outcome and never buys it again implicitly", async () => {
    const rootDir = root();
    const initial = baseInput();
    initial.nodes = [{
      ...initial.nodes[0],
      state: "generating",
      artifactBinding: null,
      generationPrompt: { promptId: "math-receipt", text: "Build the math activity.", createdFromEvidenceIds: ["pdf"] },
    }] as never;
    createLearningCycle(initial, { rootDir });
    const generateHtml = vi.fn(async () => { throw new Error("socket hang up"); });
    const run = () => generateCanonicalProgressionArtifact({
      childId: "reina",
      homeworkId: "hw-progression",
      generateHtml,
      validate: async () => ({ passed: true, failures: [] }),
    }, { rootDir });

    await expect(run()).rejects.toThrow("provider_outcome_uncertain");
    await expect(run()).rejects.toThrow("provider_outcome_uncertain");
    expect(generateHtml).toHaveBeenCalledOnce();
  });

  it("does not spend a second Quest attempt after an uncertain provider outcome", async () => {
    const rootDir = root();
    const created = createLearningCycle(baseInput(), { rootDir });
    decideQuest(rootDir, created.revision);
    const generateHtml = vi.fn(async () => { throw new Error("connection closed before response"); });
    await expect(generateCanonicalProgressionArtifact({
      childId: "reina",
      homeworkId: "hw-progression",
      generateHtml,
      validate: async () => ({ passed: true, failures: [] }),
    }, { rootDir })).rejects.toThrow("provider_outcome_uncertain");
    expect(generateHtml).toHaveBeenCalledOnce();
  });

  it("keeps generated spelling in the same Creator with the assigned word identities", () => {
    const cycle = { ...baseInput(), domain: "spelling", observations: [] };
    const node = { ...cycle.nodes[0], generationPrompt: { promptId: "p", text: "Practice night", createdFromEvidenceIds: ["pdf"] }, evidenceContract: { spellingItems: { frozen: { id: "frozen", word: "night" } } } };
    const prompt = buildAdaptiveProgressionCreatorPrompt({ cycle, node, childContext: {} } as never);
    expect(prompt).toContain('domain:"spelling"');
    expect(prompt).not.toContain('domain:"math"');
    expect(prompt).toContain("Preserve the assigned spelling words and frozen item IDs");
    expect(prompt).toContain('"frozen"');
  });
  it("gives the spelling Creator one canonical identity map for state, submission and its browser journey", () => {
    // Saved capsule shortened state IDs while journey expected full occasion IDs.
    // The old prompt said preserve IDs without naming each protocol field.
    const item = { id: "hw:b3:capsule:spelling.word.night", wordId: "spelling.word.night", word: "night", lineage: { measurementRole: "fresh_checkpoint" } };
    const cycle = { ...baseInput(), domain: "spelling", observations: [] };
    const node = { ...cycle.nodes[0], evidenceContract: { spellingItems: { [item.id]: item } } };
    const prompt = buildAdaptiveProgressionCreatorPrompt({ cycle, node, childContext: {} } as never);
    const identities = prompt.match(/Spelling runtime identities:\n([^\n]+)/)?.[1];
    expect(identities).toBeDefined();
    expect(JSON.parse(identities!)).toEqual([{ itemId: item.id, word: item.word, measurementRole: "fresh_checkpoint" }]);
    expect(prompt).toContain("currentChallenge.id, journey.itemId, and target all use the full itemId");
    expect(prompt).toContain("Never use wordId or a shortened suffix as a runtime item ID");
  });
  /** A parent found that the generated support activity never became playable.
   * The runtime log named every broken shell requirement, but baseline creation
   * stopped before passing that evidence back to the Experience Creator. The
   * earlier lab covered the repair turn only for Quest, so it missed the same
   * contract failure on a baseline successor. */
  it("repairs a baseline once from the exact shell validation failures and binds the corrected activity", async () => {
    const rootDir = root();
    try {
      const initial = baseInput(); initial.domain = "spelling";
      initial.nodes = [{
        ...initial.nodes[0], state: "generating", artifactBinding: null,
        academicTarget: { domain: "spelling", skill: "word-recall", targets: ["continue", "contribute"] },
        generationPrompt: { promptId: "support-shell", text: "Build focused spelling support.", createdFromEvidenceIds: ["attempt:continue", "attempt:contribute"] },
      }] as never;
      createLearningCycle(initial, { rootDir });
      const failures = [
        "Baseline shell must load refillable config JSON via config URL param",
        "Baseline shell must call GameBridge.reportState for companion context",
        'Hardcoded childId "reina" found',
      ];
      const prompts: string[] = [];
      const result = await generateCanonicalProgressionArtifact({
        childId: "reina",
        homeworkId: "hw-progression",
        generateHtml: async ({ prompt }) => {
          prompts.push(prompt);
          return prompts.length === 1
            ? '<html><body><h1>Fact Blaster</h1><p data-child="reina">Broken shell</p></body></html>'
            : '<html><body><h1>Fact Blaster</h1><p>Corrected refillable shell</p></body></html>';
        },
        validate: async () => prompts.length === 1
          ? { passed: false, failures }
          : { passed: true, failures: [] },
      }, { rootDir });

      expect(prompts).toHaveLength(2);
      expect(prompts[1]).toContain(failures[0]);
      expect(prompts[1]).toContain(failures[1]);
      expect(prompts[1]).toContain(failures[2]);
      expect(prompts[1]).toContain("Existing implementation to correct:");
      expect(result.nodes[0].artifactBinding?.validationStatus).toBe("passed");
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });
  it("builds the requested spelling node and reuses its finished Creator call after failed verification", async () => {
    const rootDir = root();
    try {
      const initial = baseInput(); initial.domain = "spelling";
      initial.nodes = ["one", "two"].map(id => ({ ...initial.nodes[0], nodeId: id, title: id, state: "generating", artifactBinding: null, openingScreen: { title: id, purpose: "Practice spelling" }, academicTarget: { domain: "spelling", skill: "word-recall", targets: ["night"] }, generationPrompt: { promptId: `prompt-${id}`, createdFromEvidenceIds: ["pdf"], text: `Build ${id}` } })) as never;
      createLearningCycle(initial, { rootDir });
      const generateHtml = vi.fn(async () => "<html><body><h1>two</h1></body></html>");
      let validationCalls = 0;
      const input = { childId: "reina", homeworkId: "hw-progression", nodeId: "two", generateHtml, validate: async () => {
        validationCalls += 1;
        return validationCalls === 1 ? { passed: false, failures: ["recorded_failure"] } : { passed: true, failures: [] };
      } };
      const result = await generateCanonicalProgressionArtifact(input, { rootDir });
      expect(result.nodes.find(node => node.nodeId === "one")?.artifactBinding).toBeNull();
      expect(result.nodes.find(node => node.nodeId === "two")?.artifactBinding).not.toBeNull();
      expect(generateHtml).toHaveBeenCalledTimes(2);
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });
  it("reuses spelling artwork after validation failure instead of paying again", async () => {
    const rootDir = root();
    const initial = baseInput(); initial.domain = "spelling";
    initial.nodes = [{ ...initial.nodes[0], state: "generating", artifactBinding: null, artwork: { status: "pending", localPath: null, prompt: "An abstract backdrop" }, generationPrompt: { promptId: "p-art", text: "Practice", createdFromEvidenceIds: ["pdf"] } }] as never;
    createLearningCycle(initial, { rootDir });
    const generateArtwork = vi.fn(async () => "/recorded-art.png");
    const input = { childId: "reina", homeworkId: "hw-progression", generateArtwork, generateHtml: async () => "<html><h1>Fact Blaster</h1></html>", validate: async () => ({ passed: false, failures: ["recorded_failure"] }) };
    await generateCanonicalProgressionArtifact(input, { rootDir });
    await generateCanonicalProgressionArtifact(input, { rootDir });
    expect(generateArtwork).toHaveBeenCalledOnce();
  });
  it("freezes the Creator evidence snapshot across a spelling verification interruption", async () => {
    const rootDir = root(), initial = baseInput(); initial.domain = "spelling";
    initial.nodes = [{ ...initial.nodes[0], state: "generating", artifactBinding: null, generationPrompt: { promptId: "p-snapshot", text: "Practice", createdFromEvidenceIds: ["pdf"] } }] as never;
    createLearningCycle(initial, { rootDir });
    const snapshots: string[] = [];
    const generateHtml = vi.fn(async (input: any) => { snapshots.push(JSON.stringify(input)); return "<html><h1>Fact Blaster</h1></html>"; });
    const input = { childId: "reina", homeworkId: "hw-progression", generateHtml, validate: async () => { throw new Error("recorded_interruption"); } };
    await expect(generateCanonicalProgressionArtifact(input, { rootDir })).rejects.toThrow("recorded_interruption");
    const file = path.join(rootDir, "src/context/reina/homework/games/.validation/assignments/hw-progression/facts/quality/creator-1.input.json");
    const frozen = fs.readFileSync(file, "utf8");
    const current = getLearningCycle("reina", "hw-progression", { rootDir })!;
    transitionLearningCycle("reina", "hw-progression", current.revision, { type: "prediction_evaluations_recorded", evaluations: [] }, { rootDir });
    await generateCanonicalProgressionArtifact({ ...input, validate: async () => ({ passed: true, failures: [] }) }, { rootDir });
    expect(fs.readFileSync(file, "utf8")).toBe(frozen);
    expect(snapshots).toHaveLength(1);
    expect(JSON.stringify(JSON.parse(frozen).input)).toBe(snapshots[0]);
  });
  it("revalidates saved spelling correction after validator diagnostics change without buying content again", async () => {
    const rootDir = root(), initial = baseInput(); initial.domain = "spelling";
    initial.nodes = [{ ...initial.nodes[0], state: "generating", artifactBinding: null, generationPrompt: { promptId: "p-revalidate", text: "Practice", createdFromEvidenceIds: ["pdf"] } }] as never;
    createLearningCycle(initial, { rootDir });
    const generateHtml = vi.fn(async () => "<html><h1>Fact Blaster</h1></html>");
    let checks = 0;
    const original = { childId:"reina", homeworkId:"hw-progression", generateHtml, validate:async()=>({passed:false,failures:[++checks===1?"missing config|false identity substring":"false identity substring"]}) };
    await generateCanonicalProgressionArtifact(original,{rootDir});
    expect(generateHtml).toHaveBeenCalledTimes(2);
    let rechecks = 0;
    const recovered = await generateCanonicalProgressionArtifact({...original,validate:async()=>({passed:++rechecks===2,failures:rechecks===1?["missing config"]:[]})},{rootDir});
    expect(recovered.nodes[0].state).toBe("ready");
    expect(generateHtml).toHaveBeenCalledTimes(2);
  });
  it("uses the existing Experience Creator with a two-attempt guard and no legacy generator", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/canonicalProgressionGenerator.ts"), "utf8");
    expect(source).toContain("generateAdaptiveProgressionActivityHtml");
    expect(source).not.toContain("generateQuestGameHtml");
    expect(source).toContain("const maxAttempts = 2");
    expect(source).toContain("attempt <= maxAttempts");
    expect(source).not.toContain("while (");
    expect(source).not.toContain("Repair these rejected artifact failures");
  });
  it("generates and binds Quest only from the canonical Quest prompt", async () => {
    const rootDir = root();
    const created = createLearningCycle(baseInput(), { rootDir });
    const generating = decideQuest(rootDir, created.revision);
    const questBefore = generating.nodes.find((node) => node.role === "quest")!;
    let creatorPrompt = "";
    let creatorArtwork = "";
    let artworkCalls = 0;

    const result = await generateCanonicalProgressionArtifact({
      childId: "reina",
      homeworkId: "hw-progression",
      generateArtwork: async ({ prompt }) => {
        artworkCalls += 1;
        expect(prompt).toContain("without words");
        return "/generated/direct-math/hw-progression-quest-fresh.jpeg";
      },
      generateHtml: async ({ prompt, node }) => {
        creatorPrompt = prompt;
        creatorArtwork = node.artwork.localPath ?? "";
        return "<html><body><h1>Quest</h1></body></html>";
      },
      validate: async () => ({
        passed: true,
        failures: [],
        screenshotPaths: ["/tmp/open.png", "/tmp/recovery.png", "/tmp/mid.png", "/tmp/complete.png"],
      }),
    }, { rootDir });

    expect(artworkCalls).toBe(0);
    expect(creatorPrompt).toBe(questBefore.generationPrompt?.text);
    expect(creatorArtwork).toBe("/generated/adventure-board-demo/quest.jpeg");
    const questAfter = result.nodes.find((node) => node.role === "quest")!;
    expect(questAfter.generationPrompt).toEqual(questBefore.generationPrompt);
    expect(questAfter.academicTarget).toEqual(questBefore.academicTarget);
    expect(questAfter.evidenceContract).toEqual(questBefore.evidenceContract);
    expect(questAfter.artifactBinding?.localArtworkPath)
      .toBe("/generated/adventure-board-demo/quest.jpeg");
  });

  it("retries a Quest once when runtime validation fails and binds the corrected implementation", async () => {
    const rootDir = root();
    const created = createLearningCycle(baseInput(), { rootDir });
    decideQuest(rootDir, created.revision);
    const generatedPrompts: string[] = [];

    const result = await generateCanonicalProgressionArtifact({
      childId: "reina",
      homeworkId: "hw-progression",
      generateHtml: async ({ prompt }) => {
        generatedPrompts.push(prompt);
        return generatedPrompts.length === 1
          ? "<html><body><h1>Quest</h1><button>Answer</button></body></html>"
          : "<html><body><h1>Quest</h1><main>Reactive world and visible journey</main></body></html>";
      },
      validate: async ({ html }) => html.includes("Reactive")
        ? {
            passed: true,
            failures: [],
            screenshotPaths: ["/tmp/revised-opening.png", "/tmp/revised-recovery.png", "/tmp/revised-midplay.png", "/tmp/revised-completion.png"],
          }
        : {
            passed: false,
            failures: ["Runtime attempt event count 0/5 is too low."],
            screenshotPaths: ["/tmp/initial-opening.png"],
          },
    }, { rootDir });

    expect(generatedPrompts).toHaveLength(2);
    expect(generatedPrompts[1]).toContain("Runtime attempt event count 0/5 is too low.");
    expect(generatedPrompts[1]).toContain("<button>Answer</button>");
    const quest = result.nodes.find((node) => node.role === "quest")!;
    const artifactFile = path.join(
      rootDir,
      "src/context/reina/homework/games",
      path.basename(quest.artifactBinding?.localArtifactPath ?? ""),
    );
    expect(fs.readFileSync(artifactFile, "utf8")).toContain("Reactive world");
  });

  it("stops after two Creator attempts and leaves a rejected Quest unbound for human review", async () => {
    const rootDir = root();
    const created = createLearningCycle(baseInput(), { rootDir });
    decideQuest(rootDir, created.revision);
    let generateCalls = 0;
    const result = await generateCanonicalProgressionArtifact({
      childId: "reina",
      homeworkId: "hw-progression",
      generateHtml: async () => {
        generateCalls += 1;
        return `<html><body><h1>Quest</h1><button>Attempt ${generateCalls}</button></body></html>`;
      },
      validate: async () => ({
        passed: false,
        failures: ["Runtime attempt event count 0/5 is too low."],
        screenshotPaths: ["/tmp/open.png"],
      }),
    }, { rootDir });
    expect(generateCalls).toBe(2);
    expect(result.lifecycle).toBe("quest_generating");
    expect(result.nodes.find((candidate) => candidate.role === "quest")?.artifactBinding).toBeNull();
  });

  it("does nothing unless the canonical lifecycle is generating", async () => {
    const rootDir = root();
    const created = createLearningCycle(baseInput(), { rootDir });
    let calls = 0;
    const result = await generateCanonicalProgressionArtifact({ childId: "reina", homeworkId: "hw-progression", generateHtml: async () => { calls += 1; return ""; }, validate: async () => ({ passed: true, failures: [] }) }, { rootDir });
    expect(result.revision).toBe(created.revision);
    expect(calls).toBe(0);
  });

  it("builds a Planner-prescribed support instrument through the same Creator", async () => {
    const rootDir = root();
    const created = createLearningCycle(baseInput(), { rootDir });
    const observed = transitionLearningCycle("reina", "hw-progression", created.revision, {
      type: "instrument_observed",
      nodeId: "facts",
      academicEvidence: [{ evidenceId: "attempt:1", summary: "fragile", accuracy: 0.4 }],
      engagementEvidence: [],
      companionObservations: [],
      observations: [],
    }, { rootDir });
    transitionLearningCycle("reina", "hw-progression", observed.revision, {
      type: "theory_decided",
      decision: {
        status: "revised",
        reason: "Need another representation.",
        nextAction: "Generate support.",
        progressionAction: "generate_support",
        evidenceIds: ["attempt:1"],
        predictionEvaluationIds: [],
        preserve: [],
        change: ["representation"],
        testNext: ["array link"],
        nextEvidenceRequired: ["support result"],
        successor: {boardDefinition:linearJourneyFixture(["array-support"]),  instruments: [{
          nodeId: "array-support",
          title: "Array Bridge",
          academicTarget: "array notation",
          mechanic: "construction",
          theme: "bridge",
          openingPurpose: "Connect an array to notation.",
          creatorPrompt: "Build the support activity.",
        }] },
      },
    }, { rootDir });

    const generated = await generateCanonicalProgressionArtifact({
      childId: "reina",
      homeworkId: "hw-progression",
      generateHtml: async () => "<html><body><h1>Array Bridge</h1></body></html>",
      validate: async () => ({ passed: true, failures: [] }),
    }, { rootDir });

    expect(generated.lifecycle).toBe("baseline_ready");
    await verifyPreparingBoardCanvas({rootDir,childId:"reina",homeworkId:"hw-progression",directory:path.join(rootDir,"canvas")});
    expect(getLearningCycle("reina","hw-progression",{rootDir})!.lifecycle).toBe("baseline_ready");
    const binding = generated.nodes.find((node) => node.title === "Array Bridge")?.artifactBinding;
    expect(binding).not.toBeNull();
    expect(binding?.localArtifactPath).toContain("/api/homework/game/reina/hw-progression/");
    expect(fs.existsSync(path.join(
      rootDir,
      "src/context/reina/homework/games/hw-progression",
      path.basename(binding?.localArtifactPath ?? ""),
    ))).toBe(true);
  });

  it("keeps the published cycle unchanged when both Quest candidates conflict with the canonical role", async () => {
    const rootDir = root();
    const created = createLearningCycle(baseInput(), { rootDir });
    decideQuest(rootDir, created.revision);

    let generateCalls = 0;
    const result = await generateCanonicalProgressionArtifact({
      childId: "reina",
      homeworkId: "hw-progression",
      generateHtml: async () => {
        generateCalls += 1;
        return "<html><body><h1>Vault Cracker</h1><p>Multiplication Quest</p></body></html>";
      },
      validate: async () => ({ passed: true, failures: [] }),
    }, { rootDir });
    expect(generateCalls).toBe(2);
    expect(result.lifecycle).toBe("quest_generating");
    expect(result.nodes.find((node) => node.role === "quest")?.artifactBinding).toBeNull();
  });
});


/** The human removed the browser check and the AI screenshot judge (2026-10-23):
 * they kept rejecting activities Ila could play, and a rejected activity stayed
 * Not ready on her board for good. Logs named each rejection but never asked
 * whether she could have played it; the lab mocked these gates as the standard.
 * The cheap text check stays; Ila and her scored answers are the check now. */
describe("a built activity opens without a browser check or AI judge", () => {
  beforeEach(() => {
    vi.mocked(runDirectBrowserSmokeCheck).mockClear();
    vi.mocked(judgeChildFacingScreens).mockClear().mockResolvedValue({ decision: "reject", observations: ["A button is clipped."] });
  });
  it("binds a generated spelling activity with one Creator call", async () => {
    const rootDir = root();
    try {
      const initial = baseInput(); initial.domain = "spelling";
      initial.nodes = [{ ...initial.nodes[0], state: "generating", artifactBinding: null,
        academicTarget: { domain: "spelling", skill: "word-recall", targets: ["night"] },
        generationPrompt: { promptId: "no-checker-spelling", text: "Practice night", createdFromEvidenceIds: ["pdf"] } }] as never;
      createLearningCycle(initial, { rootDir });
      const generateHtml = vi.fn(async () => "<html><body><h1>Fact Blaster</h1></body></html>");
      const result = await generateCanonicalProgressionArtifact({ childId: "reina", homeworkId: "hw-progression", generateHtml }, { rootDir });
      expect(result.nodes[0].artifactBinding?.validationStatus).toBe("passed");
      expect(generateHtml).toHaveBeenCalledOnce();
      expect(runDirectBrowserSmokeCheck).not.toHaveBeenCalled();
      expect(judgeChildFacingScreens).not.toHaveBeenCalled();
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });
  it("binds a next-board math Quest with one Creator call", async () => {
    const rootDir = root();
    try {
      const created = createLearningCycle(baseInput(), { rootDir });
      decideQuest(rootDir, created.revision);
      const generateHtml = vi.fn(async () => "<html><body><h1>Quest</h1><button>Answer</button></body></html>");
      const result = await generateCanonicalProgressionArtifact({ childId: "reina", homeworkId: "hw-progression", generateHtml }, { rootDir });
      expect(result.nodes.find(node => node.role === "quest")?.artifactBinding?.validationStatus).toBe("passed");
      expect(generateHtml).toHaveBeenCalledOnce();
      expect(runDirectBrowserSmokeCheck).not.toHaveBeenCalled();
      expect(judgeChildFacingScreens).not.toHaveBeenCalled();
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });
});

/** Oct 22: Ila's published next board kept five Not ready activities for good.
 * Each had a saved, paid Creator attempt that the since-removed checkers had
 * rejected, and the rules allowed no repair except a whole new board. Logs named
 * every rejection; no lab ever tried to play a saved attempt on the live board. */
describe("repairing a Not ready activity in place", () => {
  async function notReadyQuest(rootDir: string, attempts: string[]) {
    const created = createLearningCycle(baseInput(), { rootDir });
    const questId = decideQuest(rootDir, created.revision).nodes.find(node => node.role === "quest")!.nodeId;
    const generateHtml = vi.fn(async () => attempts[generateHtml.mock.calls.length - 1]);
    await generateCanonicalProgressionArtifact({ childId: "reina", homeworkId: "hw-progression", generateHtml,
      validate: async () => ({ passed: false, failures: ["recorded_checker_rejection"] }) }, { rootDir });
    const failed = getLearningCycle("reina", "hw-progression", { rootDir })!;
    const blocked = transitionLearningCycle("reina", "hw-progression", failed.revision, {
      type: "artifact_generation_attention_required", nodeId: questId, reason: "successor_node_failed:recorded_checker_rejection", notReady: true,
    }, { rootDir });
    return { blocked, generateHtml, questId };
  }

  // BUGS.md S29 (Ila, 2026-11-18): two practice games on her test-eve board were refused while the Anthropic credit
  // was empty (provider_request_rejected), and no command could rebuild them, so her board stayed half-built. A refused
  // request was never billed, so one owner-approved rebuild is allowed, the same as a cut-off build.
  it("lets the owner approve one rebuild of a stop the provider refused", async () => {
    const rootDir = root();
    try {
      const created = createLearningCycle(baseInput(), { rootDir });
      const questId = decideQuest(rootDir, created.revision).nodes.find(node => node.role === "quest")!.nodeId;
      const generateHtml = vi.fn(async () => { throw Object.assign(new Error("Your credit balance is too low"), { status: 400 }); });
      await generateCanonicalProgressionArtifact({ childId: "reina", homeworkId: "hw-progression", generateHtml }, { rootDir }).catch(() => undefined);
      const failed = getLearningCycle("reina", "hw-progression", { rootDir })!;
      const refused = transitionLearningCycle("reina", "hw-progression", failed.revision, { type: "artifact_generation_attention_required", nodeId: questId,
        reason: "successor_node_failed:provider_request_rejected:/lab/provider-receipts/" + "a".repeat(64) + ".json: 400 credit", notReady: true }, { rootDir });
      const approved = transitionLearningCycle("reina", "hw-progression", refused.revision, { type: "not_ready_paid_retry_authorized", nodeId: questId, reason: "Owner: rebuild after credit was added" }, { rootDir });
      expect(approved.nodes.find(node => node.nodeId === questId)?.notReadyReason).toMatch(/^paid_retry_in_progress/);
      expect(() => transitionLearningCycle("reina", "hw-progression", approved.revision, { type: "not_ready_paid_retry_authorized", nodeId: questId, reason: "again" }, { rootDir })).toThrow(/not_eligible/);
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

  // Ila, 2026-11-24 (board 16): the owner approved rebuilds after adding credit, and every rebuild was cut off because
  // the kiosk's connection kept dropping (VPN). The one-approval rule then refused all three stops forever, though the
  // network was fixed. Why logs did not help: they said not_eligible without the reason. Why the lab missed it: the
  // test above approved once and stopped. A rebuild cut off by the connection may be approved once more; never a third.
  it("lets the owner approve one more rebuild when the approved one was cut off by the connection, and never a third", async () => {
    const rootDir = root();
    try {
      const created = createLearningCycle(baseInput(), { rootDir });
      const questId = decideQuest(rootDir, created.revision).nodes.find(node => node.role === "quest")!.nodeId;
      const failed = getLearningCycle("reina", "hw-progression", { rootDir })!;
      const cutOff = (revision: number) => transitionLearningCycle("reina", "hw-progression", revision, { type: "not_ready_paid_retry_failed", nodeId: questId,
        reason: "provider_outcome_uncertain:/lab/provider-receipts/" + "b".repeat(64) + ".json" }, { rootDir });
      const refused = transitionLearningCycle("reina", "hw-progression", failed.revision, { type: "artifact_generation_attention_required", nodeId: questId,
        reason: "successor_node_failed:provider_request_rejected:/lab/provider-receipts/" + "a".repeat(64) + ".json: 400 credit", notReady: true }, { rootDir });
      const first = transitionLearningCycle("reina", "hw-progression", refused.revision, { type: "not_ready_paid_retry_authorized", nodeId: questId, reason: "Owner: credit added" }, { rootDir });
      const second = transitionLearningCycle("reina", "hw-progression", cutOff(first.revision).revision, { type: "not_ready_paid_retry_authorized", nodeId: questId, reason: "Owner: VPN off" }, { rootDir });
      expect(second.nodes.find(node => node.nodeId === questId)?.notReadyReason).toMatch(/^paid_retry_in_progress/);
      expect(() => transitionLearningCycle("reina", "hw-progression", cutOff(second.revision).revision, { type: "not_ready_paid_retry_authorized", nodeId: questId, reason: "third" }, { rootDir }))
        .toThrow(/not_eligible:.*already_approved_twice/);
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

  // Owner, 2026-11-25 ("it's just a game that fails and it needs to be repaired"; "we need less interventions"): on
  // 11/24 the owner approved rebuilds by hand twice, and Ila waited on a half-built board. A failed game now repairs
  // itself once, by the same routine the owner ran; a stop that was already rebuilt once still waits for a person.
  it("repairs a refused or cut-off stop once by itself, and never a stop already rebuilt", async () => {
    const rootDir = root();
    try {
      const created = createLearningCycle(baseInput(), { rootDir });
      const questId = decideQuest(rootDir, created.revision).nodes.find(node => node.role === "quest")!.nodeId;
      const failed = getLearningCycle("reina", "hw-progression", { rootDir })!;
      transitionLearningCycle("reina", "hw-progression", failed.revision, { type: "artifact_generation_attention_required", nodeId: questId,
        reason: "successor_node_failed:provider_request_rejected:/lab/provider-receipts/" + "a".repeat(64) + ".json: 400 credit", notReady: true }, { rootDir });
      const retry = vi.fn(async (input: { nodeId: string; reason: string }) => {
        const now = getLearningCycle("reina", "hw-progression", { rootDir })!;
        return { cycle: transitionLearningCycle("reina", "hw-progression", now.revision, { type: "not_ready_paid_retry_authorized", nodeId: input.nodeId, reason: input.reason }, { rootDir }), rebuilt: false, setAside: [] };
      });
      const log = vi.spyOn(console, "log");
      await autoRepairNotReadyStops({ childId: "reina", homeworkId: "hw-progression" }, { rootDir }, retry as never);
      expect(retry).toHaveBeenCalledTimes(1);
      expect(retry.mock.calls[0]![0]).toMatchObject({ nodeId: questId, reason: expect.stringMatching(/automatic/i) });
      expect(log.mock.calls.flat().join("\n")).toContain(`[board] [auto-repair] [started] child=reina homework=hw-progression node=${questId}`);
      // Rebuilt once already (approved above, now cut off again): no second automatic rebuild.
      const after = getLearningCycle("reina", "hw-progression", { rootDir })!;
      transitionLearningCycle("reina", "hw-progression", after.revision, { type: "not_ready_paid_retry_failed", nodeId: questId, reason: "provider_outcome_uncertain:/lab/provider-receipts/" + "b".repeat(64) + ".json" }, { rootDir });
      await autoRepairNotReadyStops({ childId: "reina", homeworkId: "hw-progression" }, { rootDir }, retry as never);
      expect(retry).toHaveBeenCalledTimes(1);
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

  // 2026-12-02 (human-caught: "the kids' sessions felt short"). On 12/1 the auto-repair fired in the same second the
  // network dropped; its one rebuild never left Saori either, and every stop was given up for good. Logs held both
  // failures; nothing knew the second was free, and the lab never repaired during an outage. Now the repair waits for
  // the network, and a rebuild that was never sent does not use up the stop's one paid repair.
  it("waits for the network before repairing, and a rebuild that was never sent does not use up the one repair", async () => {
    const rootDir = root();
    try {
      const created = createLearningCycle(baseInput(), { rootDir });
      const questId = decideQuest(rootDir, created.revision).nodes.find(node => node.role === "quest")!.nodeId;
      const failed = getLearningCycle("reina", "hw-progression", { rootDir })!;
      const notSent = "provider_outcome_uncertain:/lab/provider-receipts/" + "c".repeat(64) + ".json: not_sent: Connection error.";
      transitionLearningCycle("reina", "hw-progression", failed.revision, { type: "artifact_generation_attention_required", nodeId: questId,
        reason: `successor_node_failed:${notSent}`, notReady: true }, { rootDir });
      const order: string[] = [];
      const network = vi.fn(async () => { order.push("network"); return true; });
      let calls = 0;
      const retry = vi.fn(async (input: { nodeId: string; reason: string }) => {
        order.push("retry"); calls += 1;
        const now = getLearningCycle("reina", "hw-progression", { rootDir })!;
        const authorized = transitionLearningCycle("reina", "hw-progression", now.revision, { type: "not_ready_paid_retry_authorized", nodeId: input.nodeId, reason: input.reason }, { rootDir });
        const failure = calls === 1 ? notSent : "provider_outcome_uncertain:/lab/provider-receipts/" + "d".repeat(64) + ".json: Socket timeout";
        return { cycle: transitionLearningCycle("reina", "hw-progression", authorized.revision, { type: "not_ready_paid_retry_failed", nodeId: input.nodeId, reason: failure }, { rootDir }), rebuilt: false, failure, setAside: [] };
      });
      await autoRepairNotReadyStops({ childId: "reina", homeworkId: "hw-progression" }, { rootDir }, retry as never, network);
      // The never-sent rebuild was free, so it went again once the network was back; the second was sent and cut off.
      expect(order).toEqual(["network", "retry", "network", "retry"]);
      // Owner 2026-12-02: a stop still lost after its repair is brought to his attention, not left as a log line.
      const alerts = path.join(rootDir, "src/context/reina/sunny_health/parent-alerts.ndjson");
      const raised = fs.readFileSync(alerts, "utf8").trim().split("\n").map(line => JSON.parse(line));
      expect(raised).toEqual([expect.objectContaining({ childId: "reina", kind: "stop_lost", text: expect.stringContaining("Quest") })]);
      // That one was paid: no third automatic rebuild.
      await autoRepairNotReadyStops({ childId: "reina", homeworkId: "hw-progression" }, { rootDir }, retry as never, network);
      expect(retry).toHaveBeenCalledTimes(2);
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

  it("never approves a stop's rebuild more than twelve times, even when none was sent (Law 2)", () => {
    const rootDir = root();
    try {
      const created = createLearningCycle(baseInput(), { rootDir });
      const questId = decideQuest(rootDir, created.revision).nodes.find(node => node.role === "quest")!.nodeId;
      const notSent = "provider_outcome_uncertain:/lab/provider-receipts/" + "c".repeat(64) + ".json: not_sent: Connection error.";
      let cycle = getLearningCycle("reina", "hw-progression", { rootDir })!;
      cycle = transitionLearningCycle("reina", "hw-progression", cycle.revision, { type: "artifact_generation_attention_required", nodeId: questId, reason: `successor_node_failed:${notSent}`, notReady: true }, { rootDir });
      for (let attempt = 0; attempt < 12; attempt += 1) {
        cycle = transitionLearningCycle("reina", "hw-progression", cycle.revision, { type: "not_ready_paid_retry_authorized", nodeId: questId, reason: "Automatic" }, { rootDir });
        cycle = transitionLearningCycle("reina", "hw-progression", cycle.revision, { type: "not_ready_paid_retry_failed", nodeId: questId, reason: notSent }, { rootDir });
      }
      expect(() => transitionLearningCycle("reina", "hw-progression", cycle.revision, { type: "not_ready_paid_retry_authorized", nodeId: questId, reason: "Automatic" }, { rootDir }))
        .toThrow(/too_many_tries/);
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

  // 2026-12-21 (human-caught: two games on a board stayed dead for days): the lid closed during a build, and the one
  // automatic rebuild was cut off by the same sleep. The logs said "timeout", never "asleep"; no lab slept the machine.
  it("tries once more when the machine slept through the one rebuild, and never a third time", async () => {
    const rootDir = root();
    try {
      const created = createLearningCycle(baseInput(), { rootDir });
      const questId = decideQuest(rootDir, created.revision).nodes.find(node => node.role === "quest")!.nodeId;
      const failed = getLearningCycle("reina", "hw-progression", { rootDir })!;
      const cutOff = "provider_outcome_uncertain:/lab/provider-receipts/" + "e".repeat(64) + ".json: Socket timeout";
      transitionLearningCycle("reina", "hw-progression", failed.revision, { type: "artifact_generation_attention_required", nodeId: questId, reason: `successor_node_failed:${cutOff}`, notReady: true }, { rootDir });
      const retry = vi.fn(async (input: { nodeId: string; reason: string }) => {
        const now = getLearningCycle("reina", "hw-progression", { rootDir })!, failure = `${cutOff}${SLEPT_FAILURE}`;
        const authorized = transitionLearningCycle("reina", "hw-progression", now.revision, { type: "not_ready_paid_retry_authorized", nodeId: input.nodeId, reason: input.reason }, { rootDir });
        return { cycle: transitionLearningCycle("reina", "hw-progression", authorized.revision, { type: "not_ready_paid_retry_failed", nodeId: input.nodeId, reason: failure }, { rootDir }), rebuilt: false, failure, setAside: [] };
      });
      const alerts = path.join(resolveChildContextDir("reina", { rootDir }), "sunny_health", "parent-alerts.ndjson");
      const network = vi.fn(async () => { if (retry.mock.calls.length === 1) expect(fs.existsSync(alerts)).toBe(false); return true; });
      await Promise.all([1, 2].map(() => autoRepairNotReadyStops({ childId: "reina", homeworkId: "hw-progression" }, { rootDir }, retry as never, network)));
      expect(retry).toHaveBeenCalledTimes(2);
      expect(fs.readFileSync(alerts, "utf8").trim().split("\n")).toHaveLength(1);
      expect(fs.readFileSync(alerts, "utf8")).toMatch(/computer was asleep/);
      await autoRepairNotReadyStops({ childId: "reina", homeworkId: "hw-progression" }, { rootDir }, retry as never, network);
      expect(retry).toHaveBeenCalledTimes(2);
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

  it("does not repair while the network stays down; the stop waits for the next start", async () => {
    const rootDir = root();
    try {
      const created = createLearningCycle(baseInput(), { rootDir });
      const questId = decideQuest(rootDir, created.revision).nodes.find(node => node.role === "quest")!.nodeId;
      const failed = getLearningCycle("reina", "hw-progression", { rootDir })!;
      transitionLearningCycle("reina", "hw-progression", failed.revision, { type: "artifact_generation_attention_required", nodeId: questId,
        reason: "successor_node_failed:provider_outcome_uncertain:/lab/provider-receipts/" + "c".repeat(64) + ".json: not_sent: Connection error.", notReady: true }, { rootDir });
      const retry = vi.fn();
      await autoRepairNotReadyStops({ childId: "reina", homeworkId: "hw-progression" }, { rootDir }, retry as never, async () => false);
      expect(retry).not.toHaveBeenCalled();
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

  it("binds the first saved attempt that passes the text check, with no provider call and nothing else changed", async () => {
    const rootDir = root();
    try {
      const { blocked, generateHtml, questId } = await notReadyQuest(rootDir, [
        "<html><body><h1>Wrong title</h1></body></html>",
        "<html><body><h1>Quest</h1><button>Answer</button></body></html>",
      ]);
      expect(currentBoardInstance(blocked).publishedAt).not.toBeNull();
      expect(canonicalJourneyLaunchable(blocked, questId)).toBe(false);
      const repaired = repairNotReadyActivity({ childId: "reina", homeworkId: "hw-progression", nodeId: questId }, { rootDir });
      const quest = repaired.nodes.find(node => node.nodeId === questId)!;
      expect(quest.state).toBe("ready");
      expect(quest.notReadyReason).toBeUndefined();
      expect(quest.artifactBinding?.validationStatus).toBe("passed");
      const served = path.join(rootDir, "src/context/reina/homework/games", path.basename(quest.artifactBinding!.localArtifactPath));
      expect(fs.readFileSync(served, "utf8")).toContain("<button>Answer</button>");
      expect(canonicalJourneyLaunchable(repaired, questId)).toBe(true);
      expect(generateHtml).toHaveBeenCalledTimes(2);
      expect(repaired.observations).toEqual(blocked.observations);
      expect(repaired.boards).toEqual(blocked.boards);
      expect(repaired.nodes.find(node => node.nodeId === "facts")).toEqual(blocked.nodes.find(node => node.nodeId === "facts"));
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

  it("repairs only once and only a Not ready activity", async () => {
    const rootDir = root();
    try {
      const { questId } = await notReadyQuest(rootDir, ["<html><body><h1>Quest</h1></body></html>", "<html><body><h1>Quest</h1></body></html>"]);
      expect(() => repairNotReadyActivity({ childId: "reina", homeworkId: "hw-progression", nodeId: "facts" }, { rootDir })).toThrow("not_ready_repair_not_eligible");
      const repaired = repairNotReadyActivity({ childId: "reina", homeworkId: "hw-progression", nodeId: questId }, { rootDir });
      expect(() => repairNotReadyActivity({ childId: "reina", homeworkId: "hw-progression", nodeId: questId }, { rootDir })).toThrow("not_ready_repair_not_eligible");
      expect(getLearningCycle("reina", "hw-progression", { rootDir })!.revision).toBe(repaired.revision);
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

  it("leaves the activity Not ready when no saved attempt passes the text check", async () => {
    const rootDir = root();
    try {
      const { blocked, questId } = await notReadyQuest(rootDir, ["<html><body><h1>Wrong</h1></body></html>", "<html><body><h1>Also wrong</h1></body></html>"]);
      expect(() => repairNotReadyActivity({ childId: "reina", homeworkId: "hw-progression", nodeId: questId }, { rootDir })).toThrow("not_ready_repair_no_passing_attempt");
      expect(getLearningCycle("reina", "hw-progression", { rootDir })!.revision).toBe(blocked.revision);
    } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
  });
  it("repairs every Not ready activity on the current board and reports the ones it could not", async () => {
    const passing = root(), failing = root();
    try {
      const { questId } = await notReadyQuest(passing, ["<html><body><h1>Quest</h1></body></html>", "<html><body><h1>Quest</h1></body></html>"]);
      expect(repairNotReadyActivities({ childId: "reina", homeworkId: "hw-progression" }, { rootDir: passing })).toEqual([{ nodeId: questId, repaired: true }]);
      expect(repairNotReadyActivities({ childId: "reina", homeworkId: "hw-progression" }, { rootDir: passing })).toEqual([]);
      await notReadyQuest(failing, ["<html><body><h1>Wrong</h1></body></html>", "<html><body><h1>Wrong</h1></body></html>"]);
      expect(repairNotReadyActivities({ childId: "reina", homeworkId: "hw-progression" }, { rootDir: failing })).toEqual([
        { nodeId: questId, repaired: false, reason: `not_ready_repair_no_passing_attempt:${questId}` },
      ]);
    } finally { for (const dir of [passing, failing]) fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

it("binds verified content after an unrelated canonical revision changes during generation", async () => {
  const rootDir=root();const created=createLearningCycle(baseInput(),{rootDir});
  decideQuest(rootDir, created.revision);
  let calls=0;
  const result=await generateCanonicalProgressionArtifact({childId:"reina",homeworkId:"hw-progression",generateHtml:async()=>{calls++;const current=getLearningCycle("reina","hw-progression",{rootDir})!;transitionLearningCycle("reina","hw-progression",current.revision,{type:"prediction_evaluations_recorded",evaluations:[]},{rootDir});return "<html><h1>Quest</h1></html>";},validate:async()=>({passed:true,failures:[]})},{rootDir});
  expect(result.lifecycle).toBe("quest_ready");expect(calls).toBe(1);
  await verifyPreparingBoardCanvas({rootDir,childId:"reina",homeworkId:"hw-progression",directory:path.join(rootDir,"canvas")});
  expect(getLearningCycle("reina","hw-progression",{rootDir})!.lifecycle).toBe("quest_ready");
});
