import {journeyFromBoardDefinition} from '../shared/adventureBoardDefinition';
import {choiceJourneyFixture,linearJourneyFixture} from '../scripts/fixtures/authoredJourney';
import fs from "node:fs";
import {assignmentSourceFileHash} from "./assignmentSourceExtraction";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  MATH_LEARNING_PROGRAM_TOOL_SCHEMA,
  askMathExperienceDesigner,
  askDirectMathPlanner,
  buildDirectActiveSessionPlan,
  buildDirectActivityCreatorPrompt,
  buildDirectActivityRepairPrompt,
  createDirectBoardThumbnailFilename,
  createDirectBoardBackgroundPrompt,
  createDirectBoardThumbnailPrompt,
  buildAdaptiveProgressionCreatorPrompt,
  buildMathCreativeChildContext,
  buildDirectLearningCycleInput,
  creatorPromptHash,
  correctableMathPlannerTruthError,
  generateAdaptiveProgressionActivityHtml,
  hasReadyDirectMathExperience,
  isCompleteGeneratedHtml,
  parseDirectLearningExperiencePlan,
  parseMathLearningProgram,
  persistDirectExperience,
  shouldReuseDirectArtifact,
  normalizeGeneratedHtml,
  mathAcademicContractHash,
  mathPlannerChartContext,
  mapConcurrentSettled,
  mergeActiveDomainProjection,
  preserveDirectArtifactGenerationMetrics,
  selectDirectArtifactActivities,
} from "./directMathExperience";
import { readOpenAiResponseStream } from "./openAiResponses";

describe("math Planner evidence doorway", () => {
  it("routes malformed semantic math output through the existing bounded correction",()=>{
    const raw:any=learningProgram(2);delete raw.boardDefinition;raw.journey={version:2};
    let failure:unknown;try{parseMathLearningProgram(raw);}catch(error){failure=error;}
    expect(failure).toBeInstanceOf(Error);expect(correctableMathPlannerTruthError(failure)).toBe(true);
    expect((failure as Error).message).toContain('board_definition_invalid');
  });
  it("accepts a semantic math journey without requiring Planner artwork",()=>{
    const raw:any=learningProgram(2);const journey=journeyFromBoardDefinition(raw.boardDefinition);
    delete raw.boardDefinition;raw.journey=journey;
    const parsed=parseMathLearningProgram(raw);
    expect(parsed.journey).toEqual(journey);expect(parsed.boardDefinition).toBeUndefined();
    const schema:any=MATH_LEARNING_PROGRAM_TOOL_SCHEMA;
    expect(schema.properties.journey).toBeDefined();expect(schema.properties.boardDefinition).toBeUndefined();
  });
  it("projects factual engagement evidence into the exact Planner-facing chart context", () => {
    const context = mathPlannerChartContext({
      identity: { displayName: "Reina", ttsName: "Ray-na" },
      demographics: { age: 9, grade: 3 },
      learningProfile: { sessionStats: {} },
      engagementTheory: {
        evidence: [{
          id: "choice_event_modal_1",
          source: "choice_event",
          summary: "Rated the visual puzzle 5/5 after completion.",
          weight: 1,
          createdAt: "2026-08-05T14:00:00.000Z",
        }],
        dimensions: {},
      },
      factBankSummary: { totalFacts: 0, dueFacts: 0 },
      decisionTrace: { latest: null },
      learningHistory: {},
      companionCare: { plan: { economy: { coins: 0 } } },
      economy: { coinBalance: 0 },
    } as never) as { engagementEvidence?: { evidence?: Array<{ id?: string }> } };

    expect(context.engagementEvidence?.evidence).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "choice_event_modal_1" })]),
    );
  });

  it("routes factual reading access needs to Planner and Creator without a learning-style label", () => {
    const chart = {
      identity: { displayName: "Ila", ttsName: "Eye-la" },
      demographics: {
        age: 8,
        grade: 2,
        learningStyle: "visual_kinesthetic",
        attentionSpan: "short",
        diagnoses: [],
        iepActive: false,
      },
      learningProfile: {
        sessionStats: {},
        readingProfile: {
          currentReadingLevel: "CVC",
          averageReadingAccuracy: 0,
          comprehensionAccuracy: 0,
          flaggedPatterns: [],
          storiesCompleted: 0,
          fontSize: 42,
          lineHeight: 2.2,
          fontFamily: "Lexend",
          wordsPerLine: 7,
          dyslexiaMode: true,
        },
        rewardPreferences: { favoriteGames: [], celebrationStyle: "mixed" },
      },
      engagementTheory: { evidence: [], dimensions: {} },
      factBankSummary: { totalFacts: 0, dueFacts: 0 },
      decisionTrace: { latest: null },
      learningHistory: {},
      companionCare: { plan: { economy: { coins: 0 } } },
      economy: { coinBalance: 0 },
    } as never;

    const planner = JSON.stringify(mathPlannerChartContext(chart));
    const creator = JSON.stringify(buildMathCreativeChildContext(chart));

    for (const context of [planner, creator]) {
      expect(context).toContain('"currentReadingLevel":"CVC"');
      expect(context).toContain('"wordsPerLine":7');
      expect(context).toContain('"fontSize":42');
      expect(context).toContain('"dyslexiaMode":true');
      expect(context).not.toContain("learningStyle");
      expect(context).toContain("not a diagnosis");
    }
  });
});

describe("math publication domain preservation", () => {
  it("replaces only math while preserving spelling, reading, and science", () => {
    const existing = {
      spelling: { planId: "spelling-plan" },
      reading: { planId: "reading-plan" },
      science: { planId: "science-plan" },
      math: { planId: "old-math-plan" },
    };

    expect(mergeActiveDomainProjection(existing, "math", { planId: "new-math-plan" })).toEqual({
      spelling: { planId: "spelling-plan" },
      reading: { planId: "reading-plan" },
      science: { planId: "science-plan" },
      math: { planId: "new-math-plan" },
    });
  });
});

describe("math publication assumption ledger", () => {
  function publicationInput(rootDir: string) {
    const parsed = parseDirectLearningExperiencePlan(plan(2));
    const artifacts = parsed.activities.map((activity) => ({
      childId: "reina",
      homeworkId: "hw-math-ledger",
      nodeId: activity.id,
      title: activity.title,
      htmlPath: `/tmp/${activity.id}.html`,
      artworkUrl: "/generated/background.jpeg",
      creatorPrompt: activity.creatorPrompt,
      promptHash: `hash-${activity.id}`,
      plannerModel: "claude-opus-5",
      creatorModel: "claude-opus-5",
    }));
    const activeSessionPlan = buildDirectActiveSessionPlan({
      childId: "reina",
      homeworkId: "hw-math-ledger",
      plan: parsed,
      artifacts,
      backgroundUrl: "/generated/background.jpeg",
      report: { passed: true, failures: [], screenshots: [] },
    });
    return {
      rootDir,
      childId: "reina",
      homeworkId: "hw-math-ledger",
      extraction: {
        sourceKind: "embedded_text_pdf" as const,
        sourcePath: "/tmp/assignment.pdf",
        filename: "assignment.pdf",
        mediaType: "application/pdf",
        fileHash: "assignment-hash",
        extractionMethod: "unpdf" as const,
        pages: [{ pageNumber: 1, text: "fractions" }],
        fullText: "fractions",
        warnings: [],
      },
      plannerPlan: parsed,
      activeSessionPlan,
      artifacts,
      report: { passed: true, failures: [], screenshots: [] },
    };
  }


  it("keeps every publication write inside the selected context root", async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-context-boundary-"));
    const isolated = path.join(rootDir, "isolated-context");
    const sourceChild = path.join(rootDir, "src/context/reina");
    fs.mkdirSync(sourceChild, { recursive: true });
    fs.writeFileSync(path.join(sourceChild, "learning_profile.json"), '{"source":"unchanged"}');
    fs.mkdirSync(path.join(isolated, "reina"), { recursive: true });
    fs.writeFileSync(path.join(isolated, "reina/learning_profile.json"), '{"aiContentCatalog":[]}');
    vi.stubEnv("SUNNY_CONTEXT_ROOT", isolated);
    vi.stubEnv("SUNNY_ALLOW_REAL_CHILD_CONTEXT_ROOT", "true");
    try {
      const published = await persistDirectExperience(publicationInput(rootDir));
      expect(published).toBe(path.join(isolated, "reina/homework/direct_experience_plan.json"));
      expect(fs.readdirSync(sourceChild)).toEqual(["learning_profile.json"]);
      expect(fs.readFileSync(path.join(sourceChild, "learning_profile.json"), "utf8")).toBe('{"source":"unchanged"}');
      expect(hasReadyDirectMathExperience("reina", rootDir)).toBe(true);
    } finally { vi.unstubAllEnvs(); fs.rmSync(rootDir, { recursive: true, force: true }); }
  });

it("refuses publication when the actual browser report failed", async () => {
  const rootDir=fs.mkdtempSync(path.join(os.tmpdir(), "sunny-publication-report-"));
  const input={...publicationInput(rootDir),report:{passed:false,failures:["completion_missing"],screenshots:[]}};
  await expect(persistDirectExperience(input)).rejects.toThrow("direct_publication_browser_verification_required");
});

  it("creates the preregistered ledger only as part of successful publication", async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-publish-ledger-"));
    const contextDir = path.join(rootDir, "src/context/reina");
    fs.mkdirSync(contextDir, { recursive: true });
    fs.writeFileSync(path.join(contextDir, "learning_profile.json"), '{"aiContentCatalog":[]}\n');

    await persistDirectExperience(publicationInput(rootDir));

    const ledgers = fs.readdirSync(path.join(contextDir, "assumptions"));
    expect(ledgers).toHaveLength(1);
    expect(ledgers[0]).toMatch(/hw-math-ledger-pre\.md$/);
  });

  it("resumes canvas publication of the same saved initial board", async () => {
    const rootDir=fs.mkdtempSync(path.join(os.tmpdir(),"sunny-direct-resume-"));
    try {
      const input=publicationInput(rootDir);
      const contextDir=path.join(rootDir,"src/context/reina");
      fs.mkdirSync(contextDir,{recursive:true});
      fs.writeFileSync(path.join(contextDir,"learning_profile.json"),'{"aiContentCatalog":[]}');
      await persistDirectExperience(input);
      const file=path.join(contextDir,"homework/cycles/hw-math-ledger.json");
      const saved=JSON.parse(fs.readFileSync(file,"utf8"));
      saved.boards[0].publishedAt=null;
      delete saved.canvasVerifications;
      fs.writeFileSync(file,JSON.stringify(saved));
      await persistDirectExperience(input);
      const resumed=JSON.parse(fs.readFileSync(file,"utf8"));
      expect(resumed.boards[0].publishedAt).not.toBeNull();
      expect(resumed.boards[0].definition).toEqual(saved.boards[0].definition);
      expect(resumed.observations).toEqual(saved.observations);
      expect(resumed.canvasVerifications[resumed.boards[0].boardId]).toBeDefined();
    } finally { fs.rmSync(rootDir,{recursive:true,force:true}); }
  });

  it("publishes Math candidates into the shared catalog without removing Spelling", async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-publish-catalog-"));
    const contextDir = path.join(rootDir, "src/context/reina");
    fs.mkdirSync(contextDir, { recursive: true });
    const spelling = {
      contentId: "hw-spelling:spell-check",
      childId: "reina",
      type: "quiz",
      source: "baseline",
      title: "Spell Check",
      domain: "spelling",
      algorithmTargets: ["retrieval-practice"],
      targetSkills: ["spell_from_memory"],
      targetConcepts: [],
      targetWords: ["knock"],
      engagementHooks: [],
      inputEvidence: {},
      reuseStatus: "candidate",
      reuseReason: "Awaiting evidence.",
    };
    fs.writeFileSync(path.join(contextDir, "learning_profile.json"), `${JSON.stringify({ aiContentCatalog: [spelling] })}\n`);
    fs.writeFileSync(path.join(contextDir, "content_catalog.json"), `${JSON.stringify({ version: 1, childId: "reina", items: [spelling] })}\n`);

    await persistDirectExperience(publicationInput(rootDir));

    const shared = JSON.parse(fs.readFileSync(path.join(contextDir, "content_catalog.json"), "utf8")) as { items: Array<{ contentId: string; domain?: string }> };
    expect(shared.items.some((item) => item.contentId === spelling.contentId)).toBe(true);
    expect(shared.items.filter((item) => item.domain === "math")).toHaveLength(2);
  });

  it("rolls back the ledger when publication fails", async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-publish-rollback-"));
    const contextDir = path.join(rootDir, "src/context/reina");
    fs.mkdirSync(contextDir, { recursive: true });
    fs.writeFileSync(path.join(contextDir, "learning_profile.json"), "not json");

    await expect(persistDirectExperience(publicationInput(rootDir))).rejects.toThrow();
    const assumptionsDir = path.join(contextDir, "assumptions");
    expect(fs.existsSync(assumptionsDir) ? fs.readdirSync(assumptionsDir) : []).toEqual([]);
  });
});

/** The Planner streams because a complete academic program can be large. */
function streamOf(create: (...args: never[]) => unknown) {
  return (...args: never[]) => ({ finalMessage: async () => create(...args) });
}

function plan(activityCount = 3): any {
  const activities = Array.from({ length: activityCount }, (_, index) => ({
    id: `activity-${index + 1}`,
    title: `Adventure ${index + 1}`,
    routeId: index % 2 === 0 ? "route-a" : "route-b",
    academicTarget: "multiplication",
    mechanic: `mechanic-${index + 1}`,
    engagementVariable: index % 2 === 0 ? "strategy" : "visual",
    responsibilityId: "equal-groups",
    visualMock: { scene: "A vivid interactive world", layout: "Clear play area", artworkPrompt: "Vibrant child-safe game icon" },
    experience: {
      objective: "Practice multiplication",
      childAction: "Manipulate the world",
      worldReaction: "The world visibly transforms",
      anticipation: "A mystery is gradually revealed",
      progress: "The scene grows",
      recovery: "A clue appears without revealing the answer",
      reward: "A finale animation appears",
    },
    items: [{
      id: "q1",
      prompt: "5 x 2 = ?",
      lineage: { sourceEvidenceIds: ["assignment:q1"], exposure: "unseen", measurementRole: "fresh_checkpoint" },
      response: { mode: "selection", options: [{ id: "ten", label: "10", correct: true }, { id: "fifteen", label: "15", correct: false }] },
    }],
    acceptanceSteps: ["launch", "answer incorrectly", "recover", "answer correctly", "complete"],
    creatorPrompt: `Create a distinct ${index % 2 === 0 ? "strategy" : "visual"} multiplication experience.`,
    designPrediction: "The child will understand the first action without adult help.",
    academicPrediction: {
      constructId: "math.multiplication.equal_groups",
      context: "unassisted returned schoolwork",
      horizon: "within_7_days",
      expectedMetric: { key: "academic.accuracy", min: 0.7, max: 0.9 },
      predictedErrorPatterns: ["operation_selection"],
      confidence: 0.65,
      evidenceIds: ["chart:reina"],
      intervention: "equal-groups practice",
      evidenceLimit: "practice_only",
    },
    preserve: ["clear progress"],
    change: ["make the learning target larger"],
    explore: ["short optional demonstration"],
    avoid: ["hidden drag mechanics"],
    measurementKeys: ["interaction.timeToFirstValidActionMs", "interaction.demoRequested"],
  }));
  return {
    planId: "direct-plan-1",
    title: "Multiplication Adventure",
    boardDefinition:activityCount>1?choiceJourneyFixture(["route-a","route-b"].map(id=>({id,label:id,nodeIds:activities.filter(a=>a.routeId===id).map(a=>a.id)}))):linearJourneyFixture(activities.map(a=>a.id)),
    contentScopeRationale: "Three focused instruments are sufficient to teach and observe this assignment without duplicating work.",
    concept: {
      conceptId: "multiplication_as_equal_groups",
      name: "Multiplication as equal groups",
      statement: "A multiplication tells you how many you get when the same amount is repeated a set number of times.",
      instanceScope: "factors of two, five and ten within fifty",
      prerequisites: ["skip counting", "repeated addition"],
      assumptions: ["The child can skip-count aloud but may not connect it to notation."],
    },
    academicTheory: "Measure multiplication understanding through meaningful play.",
    profileEvidence: ["chart:reina"],
    learningResponsibilities: [{
      id: "equal-groups",
      title: "Equal Groups",
      purpose: "Connect equal groups to multiplication and solve the resulting quantity.",
      academicTarget: "multiplication",
    }],
    boardWorld: { title: "The Hidden Signal", narrative: "Choose a route to restore the signal.", backgroundPrompt: "Magical strategy landscape" },
    fork: {
      question: "Which route should we explore?",
      hypothesis: "Compare strategy with visual construction.",
      heldConstant: ["multiplication targets"],
      routes: [
        { id: "route-a", label: "Strategy Trail", promise: "Outthink the challenge", childFacingActionCue: "Choose moves that restore the signal.", previewNodeId: activities.find((a) => a.routeId === "route-a")?.id, engagementVariable: "strategy", nodeIds: activities.filter((a) => a.routeId === "route-a").map((a) => a.id) },
        { id: "route-b", label: "Builder Trail", promise: "Build the solution", childFacingActionCue: "Arrange pieces to power the trail.", previewNodeId: activities.find((a) => a.routeId === "route-b")?.id, engagementVariable: "visual", nodeIds: activities.filter((a) => a.routeId === "route-b").map((a) => a.id) },
      ],
    },
    activities,
    quest: { title: "Quest", locked: true, teaser: "A hidden expedition awaits.", artworkPrompt: "Mysterious portal adventure icon" },
    boss: { title: "Boss", locked: true, teaser: "A legendary finale waits beyond the Quest.", artworkPrompt: "Epic child-safe fantasy guardian icon" },
  };
}

function learningProgram(activityCount = 3): any {
  const legacy = plan(activityCount);
  return {
    planId: legacy.planId,
    boardDefinition:legacy.boardDefinition,
    contentScopeRationale: legacy.contentScopeRationale,
    concept: {
      conceptId: legacy.concept.conceptId,
      name: legacy.concept.name,
      statement: legacy.concept.statement,
      instanceScope: legacy.concept.instanceScope,
      prerequisites: legacy.concept.prerequisites,
    },
    assumptions: [{
      assumptionId: "assumption-equal-groups",
      claim: legacy.concept.assumptions[0],
      evidenceIds: ["chart:reina"],
      confidence: 0.6,
      uncertainty: "No returned graded work yet.",
    }],
    academicTheory: legacy.academicTheory,
    profileEvidence: legacy.profileEvidence,
    learningResponsibilities: legacy.learningResponsibilities,
    fork: {
      hypothesis: legacy.fork.hypothesis,
      heldConstant: legacy.fork.heldConstant,
      routes: legacy.fork.routes.map((route: any) => ({
        id: route.id,
        academicRationale: `A valid route for ${route.label}.`,
        nodeIds: route.nodeIds,
      })),
    },
    activities: legacy.activities.map((activity: any) => ({
      purpose: "baseline",
      id: activity.id,
      routeId: activity.routeId,
      responsibilityId: activity.responsibilityId,
      academicTarget: activity.academicTarget,
      difficultyBoundary: {
        allowedConcepts: ["equal groups", "arrays"],
        allowedRepresentations: ["objects", "rows and columns", "equations"],
        excludedExtensions: ["division", "fractions"],
        startingSupport: "visual grouping",
        expectedIndependence: "independent equivalent practice",
      },
      items: activity.items,
      academicPrediction: activity.academicPrediction,
      measurementKeys: activity.measurementKeys,
      catalogDecision: { action: "generate_new", reason: "Fresh assignment requires a grounded instrument." },
    })),
  };
}

describe("assignment concept", () => {
  it("keeps legacy saved learning programs readable by treating missing item roles as practice", () => {
    const legacy = learningProgram();
    for (const activity of legacy.activities) {
      for (const item of activity.items) delete item.lineage.measurementRole;
    }

    const parsed = parseMathLearningProgram(legacy);

    expect(parsed.activities.flatMap((activity) => activity.items)
      .every((item) => item.lineage.measurementRole === "practice")).toBe(true);
  });

  it("keeps a Planner-authored clock identity when its number is intrinsic to the concept", () => {
    const clockProgram = learningProgram();
    clockProgram.concept.conceptId = "clock.minute_tick_count_from_12_by_fives";
    clockProgram.concept.instanceScope = "Read the clocks shown on this assignment.";

    expect(parseMathLearningProgram(clockProgram).concept).toMatchObject({
      conceptId: "clock.minute_tick_count_from_12_by_fives",
      instanceScope: "Read the clocks shown on this assignment.",
    });
  });

  it("keeps the worksheet's numbers in instanceScope, not the identity", () => {
    const parsed = parseMathLearningProgram(learningProgram());
    expect(parsed.concept.conceptId).toBe("multiplication_as_equal_groups");
    expect(parsed.concept.conceptId).not.toMatch(/\d/);
    expect(parsed.concept.instanceScope).toContain("two, five and ten");
  });

  it("requires a concept before a board can be planned", () => {
    const withoutConcept = learningProgram();
    delete withoutConcept.concept;
    expect(() => parseMathLearningProgram(withoutConcept))
      .toThrow("math_learning_program_missing_concept");
  });

  it("rejects an impossible on-the-hour clock contract before design or building", () => {
    const raw = learningProgram();
    raw.activities[0].items[0] = {
      id: "clock-checkpoint",
      prompt: "Short hand just past 3, long hand on 12. Build the written time.",
      lineage: {
        sourceEvidenceIds: ["attempt-clock"],
        exposure: "unseen",
        measurementRole: "fresh_checkpoint",
      },
      response: {
        mode: "construction",
        expectedState: { hour: 3, minutes: "00", minuteDigitCount: 2 },
        successDescription: "Written time reads 3:00.",
      },
    };

    expect(() => parseMathLearningProgram(raw))
      .toThrow("math_item_clock_state_inconsistent:clock-checkpoint:minute_hand_12_requires_hour_hand_on_hour");
  });
});

describe("optional reward contract", () => {
  it("keeps one practice-only bonus outside the baseline route frontier", () => {
    const raw = learningProgram(2);
    raw.activities.push({
      ...raw.activities[0],
      id: "bonus-fractions-play",
      purpose: "bonus",
      routeId: "bonus",
      items: raw.activities[0].items.map((item: any, index: number) => ({
        ...item,
        id: `bonus-item-${index + 1}`,
        lineage: { ...item.lineage, exposure: "unseen" },
      })),
      academicPrediction: {
        ...raw.activities[0].academicPrediction,
        evidenceLimit: "practice_only",
      },
    });

    const parsed = parseMathLearningProgram(raw);

    expect(parsed.activities.map((activity) => activity.id)).not.toContain("bonus-fractions-play");
    expect(parsed.fork.routes.flatMap((route) => route.nodeIds)).not.toContain("bonus-fractions-play");
    expect(parsed.bonusActivity).toMatchObject({
      id: "bonus-fractions-play",
      purpose: "bonus",
      routeId: "bonus",
      academicPrediction: { evidenceLimit: "practice_only" },
    });
  });
});

describe("direct math experience", () => {
  it("selects only requested node implementations while preserving Planner order", () => {
    const activities = [{ id: "N1" }, { id: "N2" }, { id: "N3" }];
    expect(selectDirectArtifactActivities(activities, ["N3", "N1"]).map((activity) => activity.id)).toEqual(["N1", "N3"]);
    expect(() => selectDirectArtifactActivities(activities, ["missing"])).toThrow("direct_artifact_requested_node_missing:missing");
  });
  it("lets every concurrent node finish and reports failures without discarding siblings", async () => {
    const attempted: string[] = [];
    const settled = await mapConcurrentSettled(["N1", "N2", "N3"], 2, async (nodeId) => {
      attempted.push(nodeId);
      if (nodeId === "N2") throw new Error("provider timeout");
      return `${nodeId}:complete`;
    });

    expect(attempted).toEqual(expect.arrayContaining(["N1", "N2", "N3"]));
    expect(settled.results).toEqual(["N1:complete", undefined, "N3:complete"]);
    expect(settled.failures).toEqual([
      expect.objectContaining({ index: 1, error: expect.objectContaining({ message: "provider timeout" }) }),
    ]);
  });

  it("gives Fable a compact factual child packet without inherited creative policy", async () => {
    const program = parseMathLearningProgram(learningProgram(2));
    const artifacts = program.activities.map((activity) => ({
      artifactId: `artifact-${activity.id}`,
      nodeId: activity.id,
      academicContractHash: mathAcademicContractHash(activity),
      title: `Experience ${activity.id}`,
      audienceRationale: "Uses the resolved age and grade without assuming a preference.",
      openingPromise: "Make the signal move with mathematics.",
      firstThreeSeconds: "One goal and one obvious control are visible.",
      firstAction: "Tap the glowing object.",
      interactionDemonstration: "The object previews one movement.",
      coreInteraction: "Use equal groups to move the world.",
      mathAsPower: "Correct groups power visible movement.",
      stakes: "The rival advances when the child makes an incorrect claim.",
      consequences: "The world changes and the same mathematics remains available for recovery.",
      recovery: "The groups remain visible for recounting.",
      progression: ["guided", "independent"],
      interactionContinuity: "The same action deepens across the experience.",
      worldReaction: "The signal visibly advances.",
      payoff: "The restored world celebrates.",
      replayVariation: "Fresh equivalent groups appear.",
      visualDirection: "Readable, energetic child-facing world.",
      motionDirection: "Movement communicates progress.",
      soundDirection: "Actions and completion have distinct sounds.",
      usefulLibraries: [],
      engagementPrediction: "The child will continue after the first action.",
      falsifyingEvidence: "The child abandons before the second item.",
    }));
    const successfulResponse = {
      stop_reason: "tool_use",
      usage: { input_tokens: 100, output_tokens: 200 },
      content: [{
        type: "tool_use",
        name: "create_math_design_packet",
        input: {
          boardCreativeSpine: {
            title: "Signal World",
            narrative: "Restore the world.",
            openingChoice: "Which route?",
            backgroundDirection: "Readable adventure map.",
            routeDirections: program.fork.routes.map((route) => ({
              routeId: route.id,
              label: route.id,
              promise: "A distinct experience.",
              childFacingActionCue: `Try ${route.id} with one clear action.`,
              previewNodeId: route.nodeIds[0],
              engagementVariable: "AI selected",
            })),
          },
          artifacts,
          rationale: "The chapter is coherent and audience-aware.",
        },
      }],
    };
    const finalMessage = vi.fn().mockResolvedValueOnce(successfulResponse);
    const stream = vi.fn((..._args: any[]) => ({ finalMessage }));
    const childContext = buildMathCreativeChildContext({
      identity: { displayName: "Reina", ttsName: "Ray-nah" },
      demographics: { age: 8, grade: 2, learningStyle: "mixed", attentionSpan: "moderate" },
      engagementTheory: {
        theoryId: "engagement-1",
        domain: "math",
        dimensions: {
          puzzle: {
            dimension: "puzzle",
            positiveWeight: 5,
            negativeWeight: 0,
            mixedWeight: 0.5,
            evidenceCount: 6,
            confidence: 0.91,
            lastUpdated: "2026-07-12T18:48:55.239Z",
          },
        },
        preferredDimensions: ["puzzle"],
        avoidedDimensions: ["competition"],
        promptDirectives: { prefer: ["Use puzzles"], avoid: ["Avoid pressure"] },
        evidence: [{
          id: "choice-real",
          kind: "choice",
          summary: "The child selected a puzzle route; completion unknown.",
          sourcePath: "choice_events/2026-07-12.ndjson",
          createdAt: "2026-07-12T18:48:55.239Z",
        }, {
          id: "activity:generated-baseline:synthetic",
          kind: "activity",
          summary: "generated-baseline completed=true",
          sourcePath: "activity-evidence.ndjson",
          createdAt: "2026-07-12T18:49:55.239Z",
        }],
      },
      learningProfile: {
        rewardPreferences: { favoriteGames: [], celebrationStyle: "mixed" },
        activityTraitModel: {
          "puzzle — deliberate untimed construction generated prose": {
            positiveWeight: 0,
            negativeWeight: 20.3,
          },
        },
      },
    } as never);
    expect(JSON.stringify(childContext)).not.toContain("learningStyle");

    const checkpointFile=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"design-resume-")),"design.json");
    const designed = await askMathExperienceDesigner({
      checkpointFile,
      childId: "reina",
      program,
      childContext,
      priorOutcomes: {
        observations: [{ id: "real-rating", funRating: 4 }],
        promptDirectives: ["Keep it low-pressure"],
        avoid: ["no penalty"],
      },
      client: { messages: { stream } } as never,
    });

    expect(stream).toHaveBeenCalledTimes(1);
    expect(finalMessage).toHaveBeenCalledTimes(1);
    const prompt = String(stream.mock.calls[0]?.[0]?.messages?.[0]?.content);
    expect(prompt).not.toContain("\n\n\n\nImmutable MathLearningProgram:");
    expect(prompt).toContain('"age": 8');
    expect(prompt).toContain('"grade": 2');
    expect(prompt).toContain('"dimension": "puzzle"');
    expect(prompt).toContain('"evidenceCount": 6');
    expect(prompt).toContain('"confidence": 0.91');
    expect(prompt).toContain('"id": "choice-real"');
    expect(prompt).toContain('"funRating": 4');
    expect(prompt).toContain("specific child can understand immediately");
    expect(prompt).toContain("Mathematics must visibly change");
    expect(prompt).toContain("Do not default to consequence-free play");
    expect(prompt).toContain("You independently choose mechanics, stakes, consequences, recovery, pacing, and payoff");
    expect(prompt).not.toContain("activityTraitModel");
    expect(prompt).not.toContain("generated-baseline completed");
    expect(prompt).not.toContain("preferredDimensions");
    expect(prompt).not.toContain("avoidedDimensions");
    expect(prompt).not.toContain("promptDirectives");
    expect(prompt).not.toContain("Avoid pressure");
    expect(prompt).not.toContain("Keep it low-pressure");
    expect(prompt).not.toContain("no penalty");
    expect(prompt).not.toContain("wrestling");
    expect(prompt).not.toContain("Caravan Rush");
    expect(designed.packet.boardCreativeSpine.routeDirections).toEqual(
      program.fork.routes.map((route) => expect.objectContaining({
        routeId: route.id,
        childFacingActionCue: `Try ${route.id} with one clear action.`,
        previewNodeId: route.nodeIds[0],
      })),
    );
    const resumed=await askMathExperienceDesigner({childId:"reina",program,childContext,priorOutcomes:{},checkpointFile,client:{messages:{stream}} as never});
    expect(resumed.packet.artifacts).toEqual(designed.packet.artifacts);
    expect(stream).toHaveBeenCalledTimes(1);
    fs.rmSync(path.dirname(checkpointFile),{recursive:true,force:true});
  });

  it("persists a design response before parsing so invalid output is not bought twice", async () => {
    const root=fs.mkdtempSync(path.join(os.tmpdir(),"design-receipt-"));
    const stream=vi.fn(()=>({finalMessage:async()=>({content:[],usage:{input_tokens:10,output_tokens:5},stop_reason:"end_turn"})}));
    const run=()=>askMathExperienceDesigner({childId:"lab",program:parseMathLearningProgram(learningProgram(2)),childContext:{},priorOutcomes:{},checkpointFile:path.join(root,"design.json"),client:{messages:{stream}} as never});
    try {
      await expect(run()).rejects.toThrow("missing_tool_output");
      await expect(run()).rejects.toThrow("missing_tool_output");
      expect(stream).toHaveBeenCalledTimes(1);
    } finally {fs.rmSync(root,{recursive:true,force:true});}
  });

  it("does not let SDK retries resubmit an uncertain targeted design request",async()=>{
    const {default:Anthropic}=await import('@anthropic-ai/sdk');
    const root=fs.mkdtempSync(path.join(os.tmpdir(),"design-transport-"));
    const transport=vi.fn(async()=>{throw new Error('network interrupted');});
    const client=new Anthropic({apiKey:'fixture',fetch:transport});
    const run=()=>askMathExperienceDesigner({childId:'lab',program:parseMathLearningProgram(learningProgram(2)),childContext:{},priorOutcomes:{},checkpointFile:path.join(root,'design.json'),client});
    try {await expect(run()).rejects.toThrow();await expect(run()).rejects.toThrow('outcome_uncertain');expect(transport).toHaveBeenCalledTimes(1);}
    finally {fs.rmSync(root,{recursive:true,force:true});}
  });

  it("forwards explicit uncertainty authorization only to the frozen targeted design receipt", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "design-authorized-retry-"));
    const checkpointFile = path.join(root, "design.json");
    const program = parseMathLearningProgram(learningProgram(2));
    const recoveredResponse = {
        stop_reason: "tool_use",
        usage: { input_tokens: 1, output_tokens: 1 },
        content: [{
          type: "tool_use",
          name: "create_math_design_packet",
          input: {
            boardCreativeSpine: {
              title: "Recovered world",
              narrative: "Continue the same chapter.",
              openingChoice: "Choose a route.",
              backgroundDirection: "Readable map.",
              routeDirections: program.fork.routes.map((route) => ({
                routeId: route.id,
                label: route.id,
                promise: "Continue.",
                childFacingActionCue: "Try one clear action.",
                previewNodeId: route.nodeIds[0],
                engagementVariable: "recorded",
              })),
            },
            artifacts: program.activities.map((activity) => ({
              artifactId: `artifact-${activity.id}`,
              nodeId: activity.id,
              academicContractHash: mathAcademicContractHash(activity),
              title: `Recovered ${activity.id}`,
              openingPromise: "Continue.",
              firstThreeSeconds: "One action is visible.",
              firstAction: "Tap the control.",
              coreInteraction: "Use mathematics to move the world.",
              mathAsPower: "Mathematics changes the world.",
              visualDirection: "Readable world.",
            })),
            rationale: "Recovered the frozen request.",
          },
        }],
      };
    const transport = vi.fn()
      .mockImplementationOnce(() => ({ finalMessage: async () => { throw new Error("read ETIMEDOUT"); } }))
      .mockImplementationOnce(() => ({ finalMessage: async () => recoveredResponse }));
    const client = { messages: { stream: transport } } as never;
    const run = (retryUncertain = false) => askMathExperienceDesigner({
      childId: "lab",
      program,
      childContext: {},
      priorOutcomes: {},
      checkpointFile,
      client,
      retryUncertain,
    });
    try {
      await expect(run()).rejects.toThrow("provider_outcome_uncertain");
      await expect(run()).rejects.toThrow("provider_outcome_uncertain");
      expect(transport).toHaveBeenCalledTimes(1);
      await expect(run(true)).resolves.toMatchObject({ packet: { boardCreativeSpine: { title: "Recovered world" } } });
      expect(transport).toHaveBeenCalledTimes(2);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("places artifact design before generation without a review pause or quality harness", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/runAdaptiveMathGeneration.ts"), "utf8");
    const designer = source.indexOf("askMathExperienceDesigner({");
    const generation = source.indexOf("generateDirectArtifacts({");
    expect(designer).toBeGreaterThan(-1);
    expect(designer).toBeLessThan(generation);
    expect(source).not.toContain("askDirectCreativeDirector");
    expect(source).not.toContain("safeRunDirectTasteReview");
    expect(source).not.toContain("DESIGN_REVIEW_REQUIRED");
  });

  it("does not expose legacy board-rejection outcomes in math ingestion", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/ingestMathDirect.ts"), "utf8");
    expect(source).not.toContain("Done — BLOCKED");
    expect(source).not.toContain("Done — GENERATION_INCOMPLETE");
    expect(source).not.toContain("Done — NEEDS_REVIEW");
    expect(source).toContain("PROVIDER_PAUSED");
    expect(source).toContain("Run ingestion again; saved work will resume automatically.");
  });

  it("keeps adaptive Creator calls subordinate to the Planner without leaking source questions", () => {
    const prompt = buildAdaptiveProgressionCreatorPrompt({
      cycle: {
        childId: "reina",
        homeworkId: "hw-math",
        assignment: { title: "Multiplication", rawText: "Solve equal-groups stories." },
        academicTheory: { hypothesis: "Connect equal groups to notation." },
        engagementTheory: { hypothesis: "Reina may prefer visible strategy choices." },
        observations: [{ itemId: "practice-3x4" }],
      } as never,
      node: {
        nodeId: "quest",
        title: "Quest",
        role: "quest",
        academicTarget: { skill: "novel transfer" },
        openingScreen: { title: "Quest", purpose: "Test transfer in a new context." },
        mechanic: "AI selected",
        theme: "AI selected",
        generationPrompt: { text: "Create unseen transfer and do not reuse practice-3x4." },
        artwork: { localPath: "/generated/quest.jpeg" },
      } as never,
      childContext: { identity: { displayName: "Reina" }, motivators: ["strategy"] },
    });

    expect(prompt).toContain("Create unseen transfer and do not reuse practice-3x4");
    expect(prompt).toContain("practice-3x4");
    expect(prompt).not.toContain("Solve equal-groups stories.");
    expect(prompt).not.toContain("Experience Design Constitution");
    expect(prompt).toContain('<script src="/games/_contract.js"></script>');
    expect(prompt).toContain("window.GAME_PARAMS");
    expect(prompt).toContain("window.fireAttemptEvent");
    expect(prompt).toContain("window.sendNodeComplete");
    expect(prompt).toContain("window.fireCompanionEvent");
    expect(prompt).toContain("window.SUNNY_VALIDATION_HOOKS");
    expect(prompt).toContain("Never hardcode the child identity");
    expect(prompt).toContain("Every DOM element queried by JavaScript must exist");
    expect(prompt).not.toContain("Reina");
    expect(prompt).toContain("voluntarily replay");
    expect(prompt).toContain("mathematics must be the power");
    expect(prompt.indexOf("voluntarily replay")).toBeLessThan(prompt.indexOf("Runtime contract appendix"));
    // Owner 2026-12-07: no size cap; the games the children loved were 50,000 to 95,000 characters.
    expect(prompt).not.toContain("under 24,000 characters");
    for (const reference of ["Skyglider", "Crane", "Vault", "Moonlit Cargo", "Tidepool", "Rope-and-Peg"]) {
      expect(prompt).not.toContain(reference);
    }
  });

  it("requires later generated activities to use the same AI-led guided-support contract", () => {
    const prompt = buildAdaptiveProgressionCreatorPrompt({
      cycle: { childId: "ila", homeworkId: "hw", domain: "math", assignment: { title: "Clocks", targets: ["clock reading"] }, observations: [] } as never,
      node: {
        nodeId: "support",
        title: "Clock Room",
        role: "baseline",
        academicTarget: { domain: "math", skill: "clock reading", targets: ["clock reading"] },
        openingScreen: { title: "Clock Room", purpose: "Learn clocks" },
        mechanic: "clock",
        theme: "room",
        generationPrompt: { text: "Teach clocks" },
        artwork: { localPath: "/clock.png" },
        evidenceContract: { itemContracts: { q1: { id: "q1", lineage: { measurementRole: "instruction" } } } },
      } as never,
      childContext: { demographics: { age: 8 }, readingAccess: { currentReadingLevel: "early-third", presentationSettings: { wordsPerLine: 7 } } },
    });

    expect(prompt).toContain('companionSupportTrigger:"guided_prompt"');
    expect(prompt).toContain("fresh_checkpoint must not summon Elli automatically");
    expect(prompt).toContain('"age": 8');
    expect(prompt).toContain('"wordsPerLine": 7');
    expect(prompt).toContain("availableActions");
    expect(prompt).not.toContain("avathe current childbleActions");
  });

  it("never rewrites Ila substrings inside frozen item and evidence identities", () => {
    const prompt = buildAdaptiveProgressionCreatorPrompt({
      cycle: { childId: "ila", homeworkId: "hw", domain: "math", assignment: { title: "Clocks", targets: ["clock reading"] }, observations: [{ observationId: "child:ila:observation-1", itemId: "it-ila-clock-01" }] } as never,
      node: {
        nodeId: "support",
        title: "Clock Room",
        role: "baseline",
        academicTarget: { domain: "math", skill: "clock reading", targets: ["clock reading"] },
        openingScreen: { title: "Clock Room", purpose: "Learn clocks" },
        mechanic: "clock",
        theme: "room",
        generationPrompt: { text: "Teach clocks" },
        artwork: { localPath: "/clock.png" },
        evidenceContract: { itemContracts: { "it-ila-clock-01": { id: "it-ila-clock-01", lineage: { measurementRole: "instruction", sourceEvidenceIds: ["child:ila:observation-1"] } } } },
      } as never,
      childContext: { identity: { displayName: "Ila" }, demographics: { age: 8 } },
    });

    expect(prompt).toContain("it-ila-clock-01");
    expect(prompt).toContain("child:ila:observation-1");
  });

  it("uses adaptive thinking supported by the configured frontier Creator model", async () => {
    const finalMessage = vi.fn().mockResolvedValue({
      content: [{ type: "text", text: "<!doctype html><html><body>Quest</body></html>" }],
      stop_reason: "end_turn",
    });
    const stream = vi.fn().mockReturnValue({ finalMessage });
    const create = vi.fn();

    await generateAdaptiveProgressionActivityHtml({
      cycle: {
        childId: "reina",
        homeworkId: "hw-math",
        assignment: { title: "Multiplication", contentFingerprint: "fp", targets: ["equal groups"] },
        academicTheory: { hypothesis: "Connect equal groups to notation." },
        observations: [],
      } as never,
      node: {
        nodeId: "quest",
        title: "Quest",
        role: "quest",
        academicTarget: { skill: "novel transfer", targets: ["equal groups"] },
        openingScreen: { title: "Quest", purpose: "Test unseen transfer." },
        mechanic: "AI selected",
        generationPrompt: { text: "Create unseen transfer." },
        artwork: { localPath: "/generated/quest.jpeg" },
      } as never,
      childContext: {},
      client: { messages: { create, stream } } as never,
    });

    expect(create).not.toHaveBeenCalled();
    expect(stream.mock.calls[0]?.[0]).toMatchObject({
      max_tokens: 48000,
      thinking: { type: "adaptive" },
      output_config: { effort: "high" },
    });
    expect(finalMessage).toHaveBeenCalledOnce();
  });

  it("requires generated activities to return a complete factual scorecard", () => {
    const prompt = buildDirectActivityCreatorPrompt({
      activity: plan(2).activities[0],
      artworkUrl: "/generated/math.png",
      childId: "reina",
    });

    expect(prompt).toContain("target,correct,attemptedValue,responseTimeMs,scaffoldLevel");
    expect(prompt).toContain("accuracy,targetResults,timeSpent_ms");
    expect(prompt).not.toContain("targetId,correct,responseTimeMs");
  });

  it("requires the opening to be fully rendered and legible before activity_ready", () => {
    const prompt = buildDirectActivityCreatorPrompt({
      activity: plan(2).activities[0],
      artworkUrl: "/generated/math.png",
      childId: "reina",
    });

    expect(prompt).toContain("Do not emit activity_ready while the opening is empty");
    expect(prompt).toContain("first meaningful action must already be rendered, enabled, and visually obvious");
    expect(prompt).toContain("high-contrast text and controls");
  });

  it("requires a child-visible playthrough of every response mode through the final item", () => {
    const prompt = buildDirectActivityCreatorPrompt({
      activity: plan(2).activities[0],
      artworkUrl: "/generated/math.png",
      childId: "reina",
    });

    expect(prompt).toContain("replace the previous item's controls");
    expect(prompt).toContain("including the final item");
    expect(prompt).toContain('id="sunny-playwright-test"');
    expect(prompt).toContain("The manifest is data only");
    expect(prompt).toContain("same handlers as the visible child controls");
    expect(prompt).toContain("measure the bounding rectangle of every enabled child control");
    expect(prompt).toContain("1280×720 embedded frame");
  });

  it("gives targeted repair the exact failed controls without reopening design authority", () => {
    const activity = plan(2).activities[0];
    const prompt = buildDirectActivityRepairPrompt({
      activity,
      html: "<!doctype html><button id='answer'>Go</button></html>",
      failures: ["math_journey_item_commit_missing;item=q1;selector=#answer"],
    });
    expect(prompt).toContain("item=q1;selector=#answer");
    expect(prompt).toContain("exact oldText");
    const frozen = JSON.parse(prompt.split("IMMUTABLE ACADEMIC CONTRACT:\n")[1].split("\n\nIMMUTABLE DESIGN ARTIFACT:")[0]);
    expect(frozen.items).toEqual(activity.items);
    expect(prompt).toContain("Do not redesign");
  });

  it("bounds correction of a journey referencing an empty activity inventory", async () => {
    const validPlan = learningProgram(4);
    const create = vi.fn().mockResolvedValue({
      content: [{ type: "tool_use", name: "create_math_learning_program", input: { ...validPlan, activities: [] } }],
    });
    await expect(askDirectMathPlanner({
      childId: "reina",
      chart: {
        identity: {}, demographics: {}, engagementTheory: null, factBankSummary: {},
        learningProfile: { rewardPreferences: [], sessionStats: {}, activityModel: {}, activityTraitModel: {} },
        decisionTrace: { latest: null },
      } as never,
      extraction: { fullText: "Multiplication assignment" } as never,
      client: { messages: { create, stream: streamOf(create) } } as never,
    })).rejects.toThrow("board_definition_invalid");
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("corrects an invalid authored reference once and preserves provider identities on both receipts", async () => {
    const invalid = learningProgram(2);
    invalid.boardDefinition.portals.find((portal: {activityNodeId?:string}) => portal.activityNodeId)!.activityNodeId = "unknown-activity";
    const corrected = learningProgram(2);
    const create = vi.fn()
      .mockResolvedValueOnce({ id:"msg-original", _request_id:"request-original", stop_reason:"tool_use", content:[{type:"tool_use",name:"create_math_learning_program",input:invalid}] })
      .mockResolvedValueOnce({ id:"msg-corrected", _request_id:"request-corrected", stop_reason:"tool_use", content:[{type:"tool_use",name:"create_math_learning_program",input:corrected}] });
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sunny-journey-correction-"));
    const rawResponseFile=path.join(dir,"response.json");
    try {
      const result=await askDirectMathPlanner({childId:"reina",chart:{identity:{},demographics:{},engagementTheory:null,factBankSummary:{},learningProfile:{rewardPreferences:[],sessionStats:{},activityModel:{},activityTraitModel:{}},decisionTrace:{latest:null}} as never,extraction:{fullText:"Multiplication"} as never,client:{messages:{create,stream:streamOf(create)}} as never,rawResponseFile});
      expect(result.boardDefinition).toEqual(corrected.boardDefinition);
      const resumed=await askDirectMathPlanner({childId:"reina",chart:{identity:{},demographics:{},engagementTheory:null,factBankSummary:{},learningProfile:{rewardPreferences:[],sessionStats:{},activityModel:{},activityTraitModel:{}},decisionTrace:{latest:null}} as never,extraction:{fullText:"Multiplication"} as never,client:{messages:{create,stream:streamOf(create)}} as never,rawResponseFile});
      expect(resumed).toEqual(result);
      expect(create).toHaveBeenCalledTimes(2);
      expect(JSON.parse(fs.readFileSync(rawResponseFile,"utf8"))).toMatchObject({id:"msg-original",_request_id:"request-original"});
      expect(JSON.parse(fs.readFileSync(rawResponseFile.replace(/\.json$/,"-correction.json"),"utf8"))).toMatchObject({id:"msg-corrected",_request_id:"request-corrected"});
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  });

  it("accepts overlapping authored portals without buying a correction", async () => {
    const invalid = learningProgram(2);
    invalid.boardDefinition.portals[1].position=structuredClone(invalid.boardDefinition.portals[0].position);
    invalid.boardDefinition.portals[1].position.landscape.x=1.2;
    invalid.boardDefinition.theme.background={type:"image",value:"/generated/missing-lab.png"} as any;
    const corrected = learningProgram(2);
    const create = vi.fn()
      .mockResolvedValueOnce({ id:"msg-original", _request_id:"request-original", stop_reason:"tool_use", content:[{type:"tool_use",name:"create_math_learning_program",input:invalid}] })
      .mockResolvedValueOnce({ id:"msg-corrected", _request_id:"request-corrected", stop_reason:"tool_use", content:[{type:"tool_use",name:"create_math_learning_program",input:corrected}] });
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sunny-journey-correction-"));
    const rawResponseFile=path.join(dir,"response.json");
    try {
      const result=await askDirectMathPlanner({childId:"reina",chart:{identity:{},demographics:{},engagementTheory:null,factBankSummary:{},learningProfile:{rewardPreferences:[],sessionStats:{},activityModel:{},activityTraitModel:{}},decisionTrace:{latest:null}} as never,extraction:{fullText:"Multiplication"} as never,client:{messages:{create,stream:streamOf(create)}} as never,rawResponseFile});
      expect(result.boardDefinition).toEqual(invalid.boardDefinition);
      expect(create).toHaveBeenCalledTimes(1);
      expect(JSON.parse(fs.readFileSync(rawResponseFile,"utf8"))).toMatchObject({id:"msg-original",_request_id:"request-original"});
      expect(fs.existsSync(rawResponseFile.replace(/\.json$/,"-correction.json"))).toBe(false);
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  });

  it("gives the same Planner one bounded correction for a factual clock contradiction", async () => {
    const invalid = learningProgram(2);
    invalid.activities[0].items[0] = {
      id: "clock-checkpoint",
      prompt: "Short hand just past 3, long hand on 12. Build the written time.",
      lineage: { sourceEvidenceIds: ["attempt-clock"], exposure: "unseen", measurementRole: "fresh_checkpoint" },
      response: {
        mode: "construction",
        expectedState: { hour: 3, minutes: "00", minuteDigitCount: 2 },
        successDescription: "Written time reads 3:00.",
      },
    };
    const corrected = structuredClone(invalid);
    corrected.activities[0].items[0].prompt = "Short hand on 3, long hand on 12. Build the written time.";
    const create = vi.fn()
      .mockResolvedValueOnce({ stop_reason: "tool_use", usage: {}, content: [{ type: "tool_use", name: "create_math_learning_program", input: invalid }] })
      .mockResolvedValueOnce({ stop_reason: "tool_use", usage: {}, content: [{ type: "tool_use", name: "create_math_learning_program", input: corrected }] });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-planner-truth-"));
    const rawResponseFile = path.join(dir, "targeted-planner-response.json");

    const result = await askDirectMathPlanner({
      childId: "reina",
      chart: {
        identity: {}, demographics: {}, engagementTheory: null, factBankSummary: {},
        learningProfile: { rewardPreferences: [], sessionStats: {}, activityModel: {}, activityTraitModel: {} },
        decisionTrace: { latest: null },
      } as never,
      extraction: { fullText: "Clock assignment" } as never,
      client: { messages: { create, stream: streamOf(create) } } as never,
      rawResponseFile,
    });

    expect(create).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(create.mock.calls[1]?.[0])).toContain("math_item_clock_state_inconsistent:clock-checkpoint");
    expect(result.activities[0].items[0].prompt).toContain("Short hand on 3");
    expect(fs.existsSync(rawResponseFile.replace(/\.json$/, "-correction.json"))).toBe(true);
  });

  it("requires route-bearing baseline activities instead of accepting a bonus-only program", () => {
    const bonusOnly = learningProgram(3);
    bonusOnly.activities = bonusOnly.activities.map((activity: Record<string, unknown>) => ({
      ...activity,
      purpose: "bonus",
    }));
    expect(() => parseMathLearningProgram(bonusOnly)).toThrow(
      "board_definition_invalid",
    );
  });

  it("includes prior prediction errors and theory decisions in the next Planner prompt", async () => {
    const create = vi.fn().mockResolvedValue({ content: [{ type: "tool_use", name: "create_math_learning_program", input: learningProgram(3) }] });
    await askDirectMathPlanner({
      childId: "reina",
      chart: {
        identity: {}, demographics: {}, engagementTheory: null, factBankSummary: {},
        learningProfile: { rewardPreferences: [], sessionStats: {}, activityModel: {}, activityTraitModel: {} },
        decisionTrace: { latest: null },
        learningHistory: {
          childId: "reina",
          constructs: {
            "math.multiplication.equal_groups": {
              constructId: "math.multiplication.equal_groups",
              predictions: [{ predictionId: "prediction:prior" }],
              observations: [{ observationId: "observation:returned" }],
              evaluations: [{ evaluationId: "evaluation:prior", predictionError: 0.2 }],
              decisions: [{ decisionId: "decision:prior", change: ["operation selection"] }],
            },
          },
          recentDecisions: [{ decisionId: "decision:prior" }],
          pendingInterpretation: [],
        },
      } as never,
      extraction: { fullText: "New multiplication assignment" } as never,
      client: { messages: { create, stream: streamOf(create) } } as never,
    });
    const prompt = String(create.mock.calls[0]?.[0]?.messages?.[0]?.content);
    expect(prompt).toContain("prediction:prior");
    expect(prompt).toContain("evaluation:prior");
    expect(prompt).toContain("decision:prior");
  });

  it("sends the original PDF to the Planner so scanned worksheet meaning does not depend on OCR", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-planner-pdf-"));
    const sourcePath = path.join(dir, "coins.pdf");
    fs.writeFileSync(sourcePath, Buffer.from("original scanned assignment"));
    const create = vi.fn().mockResolvedValue({
      content: [{ type: "tool_use", name: "create_math_learning_program", input: learningProgram(3) }],
    });
    try {
      await askDirectMathPlanner({
        childId: "reina",
        chart: {
          identity: {}, demographics: {}, engagementTheory: null, factBankSummary: {},
          learningProfile: { rewardPreferences: [], sessionStats: {}, activityModel: {}, activityTraitModel: {} },
          decisionTrace: { latest: null },
        } as never,
        extraction: {
          sourcePath, fileHash:assignmentSourceFileHash(sourcePath),
          mediaType: "application/pdf",
          filename: "coins.pdf",
          fullText: "Imperfect OCR fallback",
        } as never,
        client: { messages: { create, stream: streamOf(create) } } as never,
      });

      expect(create.mock.calls[0]?.[0]?.messages?.[0]?.content).toEqual(expect.arrayContaining([
        expect.objectContaining({
          type: "document",
          source: expect.objectContaining({ type: "base64", media_type: "application/pdf" }),
        }),
        expect.objectContaining({ type: "text", text: expect.stringContaining("Imperfect OCR fallback") }),
      ]));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps AI-selected activity and item counts", () => {
    expect(parseDirectLearningExperiencePlan(plan(2)).activities).toHaveLength(2);
    expect(parseDirectLearningExperiencePlan(plan(4)).activities).toHaveLength(4);
    expect(parseDirectLearningExperiencePlan(plan(7)).activities).toHaveLength(7);
    for (const itemCount of [1, 3, 8]) {
      const variable = plan(2);
      variable.activities[0]!.items = Array.from({ length: itemCount }, (_, index) => ({
        id: `item-${index + 1}`,
        prompt: `Solve item ${index + 1}`,
        lineage: { sourceEvidenceIds: [`assignment:item-${index + 1}`], exposure: "unseen", measurementRole: "fresh_checkpoint" },
        response: { mode: "numeric", expected: index + 1 },
      }));
      expect(parseDirectLearningExperiencePlan(variable).activities[0]?.items).toHaveLength(itemCount);
    }
  });

  it("constrains only Planner structure, never activity count, item count, or mechanics", () => {
    const schema = MATH_LEARNING_PROGRAM_TOOL_SCHEMA as any;
    expect(schema.required).toContain("activities");
    expect(schema.properties.activities.minItems).toBe(1);
    expect(schema.properties.activities.maxItems).toBeUndefined();
    expect(schema.properties.activities.items.properties.items.maxItems).toBeUndefined();
    expect(schema.properties.activities.items.properties.items.items.properties.response.oneOf).toHaveLength(4);
    expect(schema.properties.activities.items.properties).not.toHaveProperty("mechanic");
    expect(schema.properties.activities.items.properties).not.toHaveProperty("visualMock");
    expect(schema.properties.activities.items.properties).not.toHaveProperty("creatorPrompt");
  });

  it("preregisters academic predictions separately from UX design predictions", () => {
    const parsed = parseDirectLearningExperiencePlan(plan(3));
    const artifacts = parsed.activities.map((activity) => ({
      childId: "reina", homeworkId: "hw-math-test", nodeId: activity.id, title: activity.title,
      htmlPath: `/games/${activity.id}.html`, artworkUrl: `/art/${activity.id}.png`,
      creatorPrompt: activity.creatorPrompt, promptHash: activity.id,
      plannerModel: "planner", creatorModel: "creator",
    }));
    const cycle = buildDirectLearningCycleInput({
      childId: "reina",
      homeworkId: "hw-math-test",
      extraction: { fileHash: "hash", fullText: "equal groups", filename: "math.pdf" } as never,
      plannerPlan: parsed,
      activeSessionPlan: buildDirectActiveSessionPlan({
        childId: "reina", homeworkId: "hw-math-test", plan: parsed, artifacts,
        backgroundUrl: "/background.png",
        report: { passed: true, failures: [], screenshots: [] },
      }),
      artifacts,
    });
    expect(cycle.academicPredictions).toHaveLength(3);
    expect(cycle.academicPredictions?.[0]).toMatchObject({
      constructId: "math.multiplication.equal_groups",
      expectedMetric: { min: 0.7, max: 0.9 },
    });
    expect(cycle.nodes[0]?.prediction?.claim).toBe("The child will understand the first action without adult help.");
  });

  it("requires coherent learning responsibilities without fixing the activity count", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    expect(source).toContain("Prescribe the smallest coherent learning program");
    expect(source).toContain("Choose educationally sufficient activity and item counts");
    expect(source).toContain("Distribute responsibilities across the journey");
    expect(source).not.toContain("Generate exactly four activities");
    expect(source).not.toContain("Both routes must cover every declared responsibility");
    expect(source).not.toContain("for every responsibility on each route");
    expect(source).not.toContain("bespoke vibrant game world");
    expect(source).not.toContain("Every math question must have exactly one correct answer");
    expect(source).toContain("Every responsibility, route, activity, item, assumption, and selection option has a non-empty stable ID");
    expect(source).not.toContain("math.multiplication.equal_groups");
    expect(source).not.toContain("calibrated_mastery\"}");
    expect(source).toContain("SUNNY_PLANNER_MAX_TOKENS ?? 32000");
    expect(source).toContain("SUNNY_GENERATION_MAX_TOKENS ?? 48000");
  });

  it("covers each responsibility across the board without duplicating it on every route", () => {
    const complete = plan(4);
    complete.learningResponsibilities = [
      { id: "facts", title: "Fact Relationships", purpose: "Reason through x2, x5, and x10 facts.", academicTarget: "multiplication facts" },
      { id: "stories", title: "Equal-Group Stories", purpose: "Translate equal-group stories into multiplication.", academicTarget: "word problems" },
    ];
    complete.activities.forEach((activity: any, index: number) => {
      const responsibility = index % 2 === 0 ? complete.learningResponsibilities[0]! : complete.learningResponsibilities[1]!;
      activity.responsibilityId = responsibility.id;
      activity.academicTarget = responsibility.academicTarget;
    });
    const parsed = parseDirectLearningExperiencePlan(complete);
    expect(parsed.activities).toHaveLength(4);
    expect(parsed.activities.map((activity) => activity.learningPurpose)).toEqual([
      complete.learningResponsibilities[0]!.purpose,
      complete.learningResponsibilities[1]!.purpose,
      complete.learningResponsibilities[0]!.purpose,
      complete.learningResponsibilities[1]!.purpose,
    ]);

    const missingAcrossBoard = structuredClone(complete);
    missingAcrossBoard.activities.forEach((activity: any) => {
      activity.responsibilityId = "facts";
      activity.academicTarget = "multiplication facts";
    });
    expect(() => parseDirectLearningExperiencePlan(missingAcrossBoard))
      .toThrow("direct_plan_missing_responsibility:stories");
  });

  it("accepts an AI-selected curriculum with three responsibilities and six activities", () => {
    const variable = plan(6);
    variable.learningResponsibilities = [
      { id: "facts", title: "Fact Relationships", purpose: "Reason through multiplication facts.", academicTarget: "facts" },
      { id: "groups", title: "Equal Groups", purpose: "Build equal groups.", academicTarget: "groups" },
      { id: "stories", title: "Story Translation", purpose: "Translate stories into multiplication.", academicTarget: "stories" },
    ];
    variable.activities.forEach((activity: any, index: number) => {
      const responsibility = variable.learningResponsibilities[index % variable.learningResponsibilities.length]!;
      activity.responsibilityId = responsibility.id;
      activity.academicTarget = responsibility.academicTarget;
    });
    expect(parseDirectLearningExperiencePlan(variable).activities).toHaveLength(6);
  });

  it("supports selection, numeric, construction, and explanation response contracts", () => {
    const variable = plan(2);
    variable.activities[0]!.items = [
      { id: "selection", prompt: "Which picture shows three equal groups?", lineage: { sourceEvidenceIds: ["assignment:selection"], exposure: "unseen", measurementRole: "fresh_checkpoint" }, response: { mode: "selection", options: [{ id: "a", label: "A", correct: true }, { id: "b", label: "B", correct: false }] } },
      { id: "numeric", prompt: "How many objects altogether?", lineage: { sourceEvidenceIds: ["assignment:numeric"], exposure: "unseen", measurementRole: "practice" }, response: { mode: "numeric", expected: 20 } },
      { id: "construction", prompt: "Build four equal groups of five.", lineage: { sourceEvidenceIds: ["assignment:construction"], exposure: "unseen", measurementRole: "practice" }, response: { mode: "construction", expectedState: { groups: 4, perGroup: 5 }, successDescription: "Four groups each contain five objects." } },
      { id: "explanation", prompt: "Explain how the groups show multiplication.", lineage: { sourceEvidenceIds: ["assignment:explanation"], exposure: "unseen", measurementRole: "practice" }, response: { mode: "explanation", rubric: ["names equal groups", "connects groups to total"] } },
    ];
    expect(parseDirectLearningExperiencePlan(variable).activities[0]?.items.map((item) => item.response.mode))
      .toEqual(["selection", "numeric", "construction", "explanation"]);
  });

  it("keeps legacy saved direct plans readable but rejects partially migrated checkpoint roles", () => {
    const legacy = plan(2);
    for (const activity of legacy.activities) {
      for (const item of activity.items) delete item.lineage.measurementRole;
    }
    expect(parseDirectLearningExperiencePlan(legacy).activities
      .flatMap((activity) => activity.items)
      .every((item) => item.lineage.measurementRole === "practice")).toBe(true);

    const mixed = plan(2);
    mixed.activities[0]!.items.push({
      ...structuredClone(mixed.activities[0]!.items[0]!),
      id: "mixed-explicit-checkpoint",
    });
    delete mixed.activities[0]!.items[0]!.lineage.measurementRole;
    expect(() => parseDirectLearningExperiencePlan(mixed))
      .toThrow("direct_plan_activity_mixed_measurement_roles");
  });

  it("rejects initial activities that claim more than practice evidence", () => {
    const invalid = plan(2);
    invalid.activities[0]!.academicPrediction.evidenceLimit = "calibrated_mastery";
    expect(() => parseDirectLearningExperiencePlan(invalid))
      .toThrow("direct_plan_initial_activity_must_be_practice_only");
  });

  it("rejects item contracts without source lineage", () => {
    const invalid = plan(2);
    delete (invalid.activities[0]!.items[0] as { lineage?: unknown }).lineage;
    expect(() => parseDirectLearningExperiencePlan(invalid)).toThrow("direct_plan_invalid_item_lineage");
  });

  it("identifies the exact authored identity missing from an invalid plan", () => {
    const invalid = plan(2);
    delete invalid.activities[0]!.items[0]!.id;
    expect(() => parseDirectLearningExperiencePlan(invalid))
      .toThrow("direct_plan_missing_item_id");
  });

  it("never renders Quest or Boss placeholders on the opening math board, even when legacy teasers are supplied", () => {
    const plannerOutput = plan(2);

    const parsed = parseDirectLearningExperiencePlan(plannerOutput);
    const artifacts = parsed.activities.map((activity) => ({
      childId: "reina",
      homeworkId: "hw-math-assignment",
      nodeId: activity.id,
      title: activity.title,
      htmlPath: `/tmp/${activity.id}.html`,
      artworkUrl: `/generated/${activity.id}.jpeg`,
      creatorPrompt: activity.creatorPrompt,
      promptHash: `hash-${activity.id}`,
      plannerModel: "claude-sonnet-5",
      creatorModel: "claude-sonnet-5",
    }));
    const session = buildDirectActiveSessionPlan({
      childId: "reina",
      homeworkId: "hw-math-assignment",
      plan: parsed,
      artifacts,
      backgroundUrl: "/generated/background.jpeg",
      report: { passed: true, failures: [], screenshots: [] },
    });

    expect("quest" in parsed).toBe(false);
    expect(session.nodePlan.some((node) => node.type === "quest" || node.type === "boss")).toBe(false);
    expect(session.adventureBoard?.nodes.some((node) => node.kind === "quest" || node.kind === "boss")).toBe(false);
    expect(session.adventureBoard?.edges.some((edge) => edge.to === "quest" || edge.to === "boss")).toBe(false);
  });

  it("projects every AI-selected node and prediction into one canonical assignment cycle", () => {
    const plannerPlan = parseDirectLearningExperiencePlan(plan(3));
    const artifacts = plannerPlan.activities.map((activity) => ({
      childId: "reina",
      homeworkId: "hw-math-assignment",
      nodeId: activity.id,
      title: activity.title,
      htmlPath: `/tmp/${activity.id}.html`,
      artworkUrl: `/generated/${activity.id}.jpeg`,
      creatorPrompt: activity.creatorPrompt,
      promptHash: `hash-${activity.id}`,
      plannerModel: "claude-sonnet-5",
      creatorModel: "claude-sonnet-5",
    }));
    const activeSessionPlan = buildDirectActiveSessionPlan({
      childId: "reina",
      homeworkId: "hw-math-assignment",
      plan: plannerPlan,
      artifacts,
      backgroundUrl: "/generated/background.jpeg",
      report: { passed: true, failures: [], screenshots: [] },
      createdAt: "2026-07-17T12:00:00.000Z",
    });
    const cycle = buildDirectLearningCycleInput({
      childId: "reina",
      homeworkId: "hw-math-assignment",
      extraction: {
        sourceKind: "embedded_text_pdf",
        sourcePath: "/tmp/assignment.pdf",
        filename: "assignment.pdf",
        mediaType: "application/pdf",
        fileHash: "assignment-file-hash",
        extractionMethod: "unpdf",
        pages: [{ pageNumber: 1, text: "Multiplication facts and equal groups" }],
        fullText: "Multiplication facts and equal groups",
        warnings: [],
      },
      plannerPlan,
      activeSessionPlan,
      artifacts,
      createdAt: "2026-07-17T12:00:00.000Z",
    });
    expect(cycle.homeworkId).toBe("hw-math-assignment");
    expect(cycle.assignment.contentFingerprint).toBe("assignment-file-hash");
    expect(cycle.assignment.returnTag).toBe("#sunny_reina_hw_math_assignment");
    expect(cycle.nodes.filter((node) => node.role === "baseline")).toHaveLength(3);
    expect(cycle.nodes.find((node) => node.nodeId === "activity-1")?.prediction?.claim)
      .toBe(plannerPlan.activities[0]?.designPrediction);
    expect(cycle.nodes.some((node) => node.role === "quest" || node.role === "boss")).toBe(false);
  });

  it("does not impose a hidden game-design constitution on the Planner or Creator", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    for (const forbidden of [
      "EXPERIENCE_DESIGN_CONSTITUTION",
      "Make the first required action understandable within ten seconds",
      "Show one active problem",
      "Use drag only when",
      "Keep required input targets stationary",
      "provide visible toggleable “Show me”",
      "Premium vibrant child-centered educational artwork",
      "cinematic lighting",
    ]) expect(source).not.toContain(forbidden);
  });

  it("preserves different Planner-authored Creator prompts and adaptive directives", () => {
    const parsed = parseDirectLearningExperiencePlan(plan(3));
    expect(parsed.activities[0]?.creatorPrompt).not.toBe(parsed.activities[1]?.creatorPrompt);
    expect(parsed.activities[0]).toMatchObject({
      designPrediction: "The child will understand the first action without adult help.",
      preserve: ["clear progress"],
      change: ["make the learning target larger"],
      explore: ["short optional demonstration"],
      avoid: ["hidden drag mechanics"],
    });
  });

  it("hands the immutable academic contract and approved artifact to the builder", () => {
    const activity = parseDirectLearningExperiencePlan(plan(3)).activities[0]!;
    const prompt = buildDirectActivityCreatorPrompt({
      activity,
      artworkUrl: "/generated/activity.jpeg",
      childId: "reina",
    });
    expect(prompt).toContain("Immutable academic contract:");
    expect(prompt).toContain("Approved design artifact:");
    expect(prompt).not.toContain("Experience Design Constitution");
    expect(prompt).not.toContain("Use drag only when");
    expect(prompt).not.toContain("Show one active problem");
    expect(prompt).toContain("Keep the complete HTML under 45,000 characters");
    expect(prompt).toContain("This optional board-world asset is available");
    expect(prompt).not.toContain("Saved items/content:");
    expect(prompt).not.toContain("demoReplayCount");
    expect(prompt).not.toContain("sunny-qa-actions");
    expect(prompt).not.toContain("sunny-qa-journey");
    expect(prompt).not.toContain("data-testid");
    expect(prompt).not.toContain("acceptance journey");
    expect(prompt).toContain('type:"activity_ready"');
    expect(prompt).toContain('type:"game_state_update"');
    expect(prompt).toContain("currentChallenge");
    expect(prompt).toContain("Never expose answers");
    expect(prompt).toContain('type:"progress_event"');
    expect(prompt).toContain("After the final submission, completion state must not read the next item");
  });

  it("gives the math Planner factual engagement evidence without inherited creative directives", async () => {
    const create = vi.fn().mockResolvedValue({
      content: [{ type: "tool_use", name: "create_math_learning_program", input: learningProgram(3) }],
    });
    await askDirectMathPlanner({
      childId: "reina",
      chart: {
        identity: {}, demographics: {}, factBankSummary: {},
        engagementTheory: {
          theoryId: "engagement-1",
          hypothesis: "Generated interpretation that must not become policy.",
          preferredDimensions: ["story"],
          avoidedDimensions: ["competition"],
          promptDirectives: {
            prefer: ["Prefer story mechanics or presentation."],
            avoid: ["Avoid high-pressure competition presentation unless explicitly tested."],
            vary: ["mechanic"],
            holdConstant: ["academic target"],
          },
          dimensions: {
            competition: {
              dimension: "competition",
              positiveWeight: 0,
              negativeWeight: 0.25,
              mixedWeight: 0,
              evidenceCount: 1,
              confidence: 0.25,
              lastUpdated: "2026-07-12T18:48:55.239Z",
            },
          },
          evidence: [{
            id: "choice-one",
            kind: "choice",
            summary: "One competitive route was skipped.",
            createdAt: "2026-07-12T18:48:55.239Z",
          }],
        },
        learningProfile: {
          rewardPreferences: [],
          sessionStats: {},
          activityModel: {},
          activityTraitModel: {},
        },
        decisionTrace: { latest: null },
      } as never,
      extraction: { fullText: "Multiplication assignment" } as never,
      priorOutcomes: {
        directExperience: {
          observations: [{ choiceEventId: "event-one", engagement: { funRating: 2 } }],
          decisions: [{
            creatorPrompt: "Keep it low-pressure and use no score comparison.",
            nextPromptDirectives: ["no penalty"],
          }],
        },
      },
      client: { messages: { create, stream: streamOf(create) } } as never,
    });

    const prompt = String(create.mock.calls[0]?.[0]?.messages?.[0]?.content);
    // competition here is one observation at confidence 0.25 — below the bar to
    // reach a prompt at all, because a model reads a weak negative as a ban.
    // FREE-01: shown as a fact with its count and confidence, labelled weak; never withheld, never an instruction.
    expect(prompt).toMatch(/\\?"dimension\\?": ?\\?"competition\\?"/);
    expect(prompt).toMatch(/\\?"weak\\?": ?true/);
    expect(prompt).toContain("facts, not instructions");
    expect(prompt).not.toMatch(/too weak(ly evidenced)? to act on/);
    expect(prompt).toContain("not a prohibition");
    expect(prompt).toContain('"id": "choice-one"');
    expect(prompt).toContain('"funRating": 2');
    expect(prompt).not.toContain("promptDirectives");
    expect(prompt).not.toContain("preferredDimensions");
    expect(prompt).not.toContain("avoidedDimensions");
    expect(prompt).not.toContain("Avoid high-pressure");
    expect(prompt).not.toContain("Keep it low-pressure");
    expect(prompt).not.toContain("no score comparison");
    expect(prompt).not.toContain("no penalty");
    expect(prompt).not.toContain("nextPromptDirectives");
    expect(prompt).not.toContain("activityTraitModel");
    expect(prompt).not.toContain("activityModel");
  });

  it("gives the Planner concept-not-content authority and optional existing instruments", async () => {
    const create = vi.fn().mockResolvedValue({
      content: [{ type: "tool_use", name: "create_math_learning_program", input: learningProgram(3) }],
    });
    await askDirectMathPlanner({
      childId: "reina",
      chart: {
        identity: {}, demographics: {}, engagementTheory: null, factBankSummary: {},
        learningProfile: { rewardPreferences: [], sessionStats: {}, activityModel: {}, activityTraitModel: {} },
        decisionTrace: { latest: null },
      } as never,
      extraction: { fullText: "Mrs. K puts 5 pencils in each of 4 boxes." } as never,
      client: { messages: { create, stream: streamOf(create) } } as never,
    });

    const prompt = String(create.mock.calls[0]?.[0]?.messages?.[0]?.content);
    expect(prompt).toContain("Teach the concept the teacher is targeting rather than copying");
    expect(prompt).toContain("Available reusable instruments");
    expect(prompt).toContain("spark-orb-charge");
    expect(prompt).toContain("vault-cracker");
    expect(prompt).toContain("reuse, revise, generate_new, or retire");
    expect(prompt).toContain("You own only the educational prescription");
    expect(prompt).not.toContain("You own the complete creative design");
    expect(prompt).not.toContain("Show one active problem");
    expect(prompt).not.toContain("Wrong tap");
    expect(prompt).not.toContain("no penalty");
  });

  it("uses one bounded Creator attempt without an identical retry", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    const creator = source.slice(source.indexOf("async function generateActivityHtml"), source.indexOf("async function mapConcurrent"));
    expect(creator).toContain("https://api.openai.com/v1/responses");
    expect(creator).toContain("input.client.messages.stream");
    expect(creator).not.toContain("for (let attempt");
    expect(creator).not.toContain("generation-retry");
  });

  it("hashes the exact catalog HTML that was copied into the target node", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    const generation = source.slice(
      source.indexOf("export async function generateDirectArtifacts"),
      source.indexOf("export function persistDirectExperience"),
    );
    expect(generation).toContain("existingHtml = sourceHtml");
    expect(generation).toContain("const html = generated?.html ?? existingHtml");
    expect(generation).toContain('update(html).digest("hex")');
  });

  it("gives full activity builders the same ten-minute provider window as planning and design", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    const builder = source.slice(source.indexOf("async function generateActivityHtml"), source.indexOf("async function mapConcurrent"));
    expect(builder).not.toContain("SUNNY_AI_TIMEOUT_MS ?? 240000");
    expect(builder.match(/SUNNY_AI_TIMEOUT_MS \?\? 600000/g)).toHaveLength(2);
  });

  it("streams long OpenAI builder output and preserves final usage", async () => {
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"type":"response.output_text.delta","delta":"<!doctype html><html>"}\n\n',
      'data: {"type":"response.output_text.delta","delta":"<body>ready</body></html>"}\n\n',
      'data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":321,"output_tokens":654}}}\n\n',
      "data: [DONE]\n\n",
    ];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    });

    await expect(readOpenAiResponseStream(new Response(body))).resolves.toEqual({
      raw: "<!doctype html><html><body>ready</body></html>",
      inputTokens: 321,
      outputTokens: 654,
      reasoningTokens: 0,
      visibleTextCharacters: 46,
      stopReason: "completed",
    });
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    const creator = source.slice(source.indexOf("async function generateActivityHtml"), source.indexOf("async function mapConcurrent"));
    expect(creator).toContain("stream: true");
  });

  it("reports an incomplete OpenAI stream with its provider stop reason", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(
          'data: {"type":"response.output_text.delta","delta":"<!doctype html><html>"}\n\n',
        ));
        controller.enqueue(encoder.encode(
          'data: {"type":"response.incomplete","response":{"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"},"usage":{"input_tokens":100,"output_tokens":32000,"output_tokens_details":{"reasoning_tokens":31000}}}}\n\n',
        ));
        controller.close();
      },
    });

    await expect(readOpenAiResponseStream(new Response(body))).resolves.toMatchObject({
      stopReason: "max_output_tokens",
      inputTokens: 100,
      outputTokens: 32000,
      reasoningTokens: 31000,
      visibleTextCharacters: 21,
    });
  });

  it("requires bounded real controls through completion at both release sizes", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    expect(source).toContain("NODE_REGISTRY");
    expect(source).toContain("verifyMathControlJourney");
    expect(source).toContain("DISCOVERY_RELEASE_VIEWPORTS");
  });

  it("regenerates HTML when adaptive Planner directives change", () => {
    const activity = parseDirectLearningExperiencePlan(plan(3)).activities[0]!;
    const originalHash = creatorPromptHash(activity, "claude-sonnet-5", "claude-sonnet-5");
    expect(shouldReuseDirectArtifact({ htmlComplete: true, savedPromptHash: originalHash, expectedPromptHash: originalHash })).toBe(true);
    const changed = { ...activity, change: [...activity.change, "replace drag with tapping"] };
    const changedHash = creatorPromptHash(changed, "claude-sonnet-5", "claude-sonnet-5");
    expect(changedHash).not.toBe(originalHash);
    expect(shouldReuseDirectArtifact({ htmlComplete: true, savedPromptHash: originalHash, expectedPromptHash: changedHash })).toBe(false);
  });

  it("does not rebuild complete prior-contract HTML merely because the opening contract improved", () => {
    expect(shouldReuseDirectArtifact({
      htmlComplete: true,
      savedPromptHash: "contract-13",
      expectedPromptHash: "contract-14",
      compatiblePromptHashes: ["contract-13"],
    })).toBe(true);
  });

  it("checkpoints each complete artifact immediately so resume does not regenerate it", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    const generation = source.slice(source.indexOf("export async function generateDirectArtifacts"), source.indexOf("export function persistDirectExperience"));
    expect(generation).toContain("fs.writeFileSync(metadataPath");
    expect(generation.indexOf("fs.writeFileSync(htmlPath")).toBeLessThan(generation.indexOf("fs.writeFileSync(metadataPath"));
    expect(source).toContain("const isContinuation = Boolean(checkpoint.boardCreativeSpine)");
  });

  it("preserves original paid generation metrics when an artifact is reused", () => {
    expect(preserveDirectArtifactGenerationMetrics(undefined, {
      generationElapsedMs: 321_000,
      inputTokens: 6_000,
      outputTokens: 18_000,
    })).toEqual({
      generationElapsedMs: 321_000,
      inputTokens: 6_000,
      outputTokens: 18_000,
    });

    expect(preserveDirectArtifactGenerationMetrics({
      html: "<!doctype html><html></html>",
      elapsedMs: 10_000,
      inputTokens: 100,
      outputTokens: 200,
    }, {
      generationElapsedMs: 321_000,
      inputTokens: 6_000,
      outputTokens: 18_000,
    })).toEqual({
      generationElapsedMs: 10_000,
      inputTokens: 100,
      outputTokens: 200,
    });
  });

  it("defers the optional bonus instead of building it during baseline ingestion", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    const generation = source.slice(
      source.indexOf("export async function generateDirectArtifacts"),
      source.indexOf("export function persistDirectExperience"),
    );
    expect(generation).not.toContain("[bonus-built]");
    expect(generation).not.toContain('purpose: "practice_only_bonus"');
  });

  it("rechecks implementation prompt hashes while optional board artwork is reused or deferred", () => {
    const ingestion = fs.readFileSync(path.join(process.cwd(), "src/scripts/runAdaptiveMathGeneration.ts"), "utf8");
    expect(ingestion).toContain("buildFile");
    expect(ingestion).toContain("existingArtworkUrls");
    expect(ingestion).toContain("generateDirectArtifacts({");
    expect(ingestion).not.toContain("let generated = fs.existsSync(buildFile)");

    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    expect(source).toContain("existingArtworkUrls?:");
    expect(source).toContain("export async function generateDirectArtworkBundle");
    expect(source).toContain("input.deferOptionalArtwork");
    expect(source).toContain("await generateDirectArtworkBundle({");
  });

  it("requires a genuine mandatory fork and ignores any Planner-supplied Quest/Boss on the opening board", () => {
    const invalid = plan();
    invalid.fork.routes = [invalid.fork.routes[0]!];
    expect(() => parseDirectLearningExperiencePlan(invalid)).toThrow("direct_plan_requires_two_routes");
    const unlocked = plan();
    unlocked.quest.locked = false;
    unlocked.quest.title = "Multiplication Expedition";
    expect("quest" in parseDirectLearningExperiencePlan(unlocked)).toBe(false);
  });

  it("keeps executable browser code out of the Planner contract", async () => {
    const create = vi.fn().mockResolvedValue({
      content: [{ type: "tool_use", name: "create_math_learning_program", input: learningProgram(3) }],
    });
    await askDirectMathPlanner({
      childId: "reina",
      chart: {
        identity: {}, demographics: {}, engagementTheory: null, factBankSummary: {},
        learningProfile: { rewardPreferences: [], sessionStats: {}, activityModel: {}, activityTraitModel: {} },
        decisionTrace: { latest: null },
      } as never,
      extraction: { fullText: "Multiplication assignment" } as never,
      client: { messages: { create, stream: streamOf(create) } } as never,
    });
    const prompt = String(create.mock.calls[0]?.[0]?.messages?.[0]?.content);
    expect(prompt).not.toContain("acceptanceScript");
    expect(prompt).not.toContain("Playwright JavaScript");
    expect(parseDirectLearningExperiencePlan(plan(3)).activities[0]).not.toHaveProperty("acceptanceScript");
  });

  it("derives route membership from each planner-authored activity instead of a duplicate node list", () => {
    const withStaleRouteList = plan(4);
    withStaleRouteList.fork.routes[0]!.nodeIds = ["stale-node"];
    const parsed = parseDirectLearningExperiencePlan(withStaleRouteList);
    expect(parsed.fork.routes[0]!.nodeIds).toEqual(["activity-1", "activity-3"]);
  });

  it("keeps authored paths authoritative when the inventory has a contradictory route alias", () => {
    const program = learningProgram(5);
    program.activities[0].routeId = "shared";
    // Simulate the exact provider inconsistency caught by the coin ingestion:
    // a stale duplicated node list must not override the activity's authority.
    program.fork.routes[0].nodeIds = [program.activities[0].id, program.activities[2].id];

    const parsed = parseMathLearningProgram(program);

    expect(parsed.activities[0]).toMatchObject({ id: program.activities[0].id, routeId: "shared" });
    expect(parsed.boardDefinition).toEqual(program.boardDefinition);
    expect(parsed.fork.routes[0].nodeIds).toContain(program.activities[0].id);
  });

  it("keeps legacy middlemen out of the direct ingestion entry point", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/ingestMathDirect.ts"), "utf8");
    for (const forbidden of [
      "assignmentPlanner",
      "baselineShellIngestPipeline",
      "baselineGameFactory",
      "fullExperienceReadiness",
      "learningCycleRepository",
      "generatedArtifactRuntimeValidator",
      "judgeBaselineShellDesign",
    ]) expect(source).not.toContain(forbidden);
  });

  it("does not expose BLOCKED as a math-ingestion outcome", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/ingestMathDirect.ts"), "utf8");
    expect(source).not.toContain("Done — BLOCKED");
    expect(source).toContain("Only browser-accepted Discovery is eligible for publication");
  });

  it("keeps Elli child-neutral while runtime supplies the active child and activity context", () => {
    const elli = fs.readFileSync(path.join(process.cwd(), "src/companions/elli.md"), "utf8");
    const personality = fs.readFileSync(path.join(process.cwd(), "src/prompts/companions/elli/personality.md"), "utf8");
    expect(elli).not.toMatch(/Ila(?:'s)?/);
    expect(personality).not.toMatch(/Ila(?:'s)?/);
    const sessionManager = fs.readFileSync(path.join(process.cwd(), "src/server/session-manager.ts"), "utf8");
    const responseRunner = fs.readFileSync(path.join(process.cwd(), "src/server/companion-response-runner.ts"), "utf8");
    expect(sessionManager).toContain("childName");
    expect(responseRunner).toContain("takePendingGameContextMessages");
    expect(responseRunner).toContain("injecting game context into Claude call");
  });

  it("keeps generated math audio semantic and gives Elli guided teaching authority without contaminating checkpoints", async () => {
    const prompt = buildDirectActivityCreatorPrompt({
      activity: parseDirectLearningExperiencePlan(plan(2)).activities[0]!,
      artworkUrl: "/generated/math-world.jpeg",
      childId: "reina",
    });
    expect(prompt).toContain('type:"sunny_sfx"');
    for (const cue of ["interaction", "recovery", "progress", "completion"]) {
      expect(prompt).toContain(`"${cue}"`);
    }
    expect(prompt).toContain('type:"sunny_sound_toggle"');
    expect(prompt).toContain("Do not use speechSynthesis");
    expect(prompt).toContain("Do not create AudioContext oscillators");
    expect(prompt).toContain("1365×768");
    expect(prompt).toContain("title and first required action");
    expect(prompt).toContain("primary controls");
    expect(prompt).toContain("readAloudRequested");
    expect(prompt).toContain("measurementRole");
    expect(prompt).toContain("guided_prompt");
    expect(prompt).toContain("fresh_checkpoint");
    expect(prompt).toContain("must not summon Elli automatically");
    expect(prompt).toContain('type:"sunny_companion_presence"');
    expect(prompt).toContain("Pause activity timers and input while summoned");
    expect(prompt).toContain("right-side companion safe area");
    expect(prompt).toContain("essential instructions, mathematical representations, and primary controls outside it");

    // Teaching and evidence duties live in the board facts every board companion gets (12/16: calls no longer get them).
    const { buildSessionPrompt } = await import("../agents/prompts");
    const base = await buildSessionPrompt("synthetic-prompt-probe" as never, path.join(process.cwd(), "src/companions/matilda.md"),
      "Assigned spelling words", [], "homework", {});
    expect(base).toContain("stimulus_only");
    expect(base).toContain("pronunciation_model");
    expect(base).toContain("Anything you tell her about that problem is recorded as help");
    expect(base).toContain("recordChildSignal");
  });

  it("projects the active child's companion instead of stamping Elli into every math board", () => {
    const parsed = parseDirectLearningExperiencePlan(plan(2));
    const artifacts = parsed.activities.map((activity) => ({
      childId: "reina", homeworkId: "hw-math-companion", nodeId: activity.id, title: activity.title,
      htmlPath: `/games/${activity.id}.html`, artworkUrl: `/art/${activity.id}.png`,
      creatorPrompt: activity.creatorPrompt, promptHash: activity.id,
      plannerModel: "planner", creatorModel: "creator",
    }));
    const session = buildDirectActiveSessionPlan({
      childId: "reina",
      homeworkId: "hw-math-companion",
      plan: parsed,
      artifacts,
      backgroundUrl: "/background.png",
      report: { passed: true, failures: [], screenshots: [] },
      companion: { id: "matilda", name: "Matilda" },
    });
    expect(session.companionPolicy).toMatchObject({ companionId: "matilda", displayName: "Matilda" });
    expect(session.adventureBoard?.companion).toEqual({ id: "matilda", name: "Matilda" });
  });

  it("documents the single math prompt chain without authorizing another system", () => {
    const agents = fs.readFileSync(path.join(process.cwd(), "AGENTS.md"), "utf8");
    expect(agents).toContain("Math Prompt Chain Boundary");
    expect(agents).toContain("Planner and Experience Creator");
    expect(agents).toContain("No new math production module, model call, fallback, renderer, or pipeline");
  });

  it("loads prior outcomes without replaying deferred AI feedback before planning", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/runAdaptiveMathGeneration.ts"), "utf8");
    expect(source).not.toContain("interpretPendingDirectExperienceOutcomes");
    expect(source).toContain("discoveryCycle");
    expect(source).toContain("priorOutcomes");
  });

  it("blocks worker publication on failed browser verification", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/runAdaptiveMathGeneration.ts"), "utf8");
    expect(source).toContain("targeted_generated_content_defect");
    expect(source).toContain("targeted_visual_review_needs_attention");
    expect(source).toContain("MATH_BROWSER_VERIFIER_VERSION");
  });

  it("validates the registered homework launch URL instead of a private artifact shortcut", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    expect(source).not.toContain('url.pathname.startsWith("/artifact/")');
    expect(source).toContain("NODE_REGISTRY");
  });

  it("does not reuse a model response truncated before the activity document finishes", () => {
    expect(isCompleteGeneratedHtml("<!doctype html><html><body>ready</body></html>")).toBe(true);
    expect(isCompleteGeneratedHtml("<!doctype html><html><style>.game{")).toBe(false);
    expect(isCompleteGeneratedHtml("Here is the fix:\n<!doctype html><html><body>ready</body></html>")).toBe(false);
  });

  it("normalizes only a missing closing document wrapper", () => {
    expect(normalizeGeneratedHtml("<!doctype html><html><body><script>window.ready=true;</script>"))
      .toBe("<!doctype html><html><body><script>window.ready=true;</script></body></html>");
    expect(normalizeGeneratedHtml("<!doctype html><html><body><script>window.ready="))
      .toBe("<!doctype html><html><body><script>window.ready=");
  });

  it("separates academic Planner authority from creative design authority", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/engine/directMathExperience.ts"), "utf8");
    for (const required of [
      "You own only the educational prescription",
      "Teach the concept the teacher is targeting rather than copying",
      "reuse, revise, generate_new, or retire",
      "The existing Experience Creator owns artwork, palette and composition",
      "You own the complete creative design",
    ]) expect(source).toContain(required);
    expect(source).toContain("Keep initial nodes practice_only");
    expect(source).not.toContain("Generate exactly four activities");
  });

  it("lets a FULL direct math plan bypass the stale legacy homework-cycle selector", () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-direct-math-"));
    const directDir = path.join(rootDir, "src", "context", "reina", "homework");
    fs.mkdirSync(directDir, { recursive: true });
    fs.writeFileSync(path.join(directDir, "direct_experience_plan.json"), JSON.stringify({
      childId: "reina",
      activeSessionPlan: { domain: "math" },
      playwrightReport: { passed: true },
    }));
    expect(hasReadyDirectMathExperience("reina", rootDir)).toBe(true);
    expect(hasReadyDirectMathExperience("ila", rootDir)).toBe(false);
    fs.writeFileSync(path.join(directDir, "direct_experience_plan.json"), JSON.stringify({
      childId: "reina",
      activeSessionPlan: { domain: "math" },
      playwrightReport: { passed: false, failures: ["diagnostic timing mismatch"] },
    }));
    expect(hasReadyDirectMathExperience("reina", rootDir)).toBe(true);
  });

  it("launches a ready direct math board without requiring an explicit domain flag", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/sunnyRun.ts"), "utf8");
    expect(source).toContain("const directMathReady = Boolean(args.childId)");
    expect(source).not.toContain('args.homeworkDomain === "math"');
  });

  it("preserves authored labels and positions without inferring slots from inventory aliases", () => {
    const rawPlan = plan(4);
    rawPlan.activities[0].title = "The Tide Pool Test";
    rawPlan.activities[1].title = "The Lighthouse Lens: Secret of the Shifting Slice";
    const parsed = parseDirectLearningExperiencePlan(rawPlan);
    parsed.activities[0]!.routeId = "route-shared-entry";
    parsed.activities[1]!.routeId = "route-shared-entry";
    parsed.fork.routes[0]!.nodeIds = [parsed.activities[2]!.id];
    parsed.fork.routes[1]!.nodeIds = [parsed.activities[3]!.id];
    parsed.fork.routes[0]!.previewNodeId = parsed.activities[2]!.id;
    parsed.fork.routes[1]!.previewNodeId = parsed.activities[3]!.id;
    const artifacts = parsed.activities.map((activity) => ({
      childId: "reina",
      homeworkId: "hw-math-layout",
      nodeId: activity.id,
      title: activity.title,
      htmlPath: `/tmp/${activity.id}.html`,
      artworkUrl: `/generated/${activity.id}.jpeg`,
      creatorPrompt: activity.creatorPrompt,
      promptHash: `hash-${activity.id}`,
      plannerModel: "claude-opus-5",
      creatorModel: "claude-fable-5",
    }));
    const board = buildDirectActiveSessionPlan({
      childId: "reina",
      homeworkId: "hw-math-layout",
      plan: parsed,
      artifacts,
      backgroundUrl: "/generated/background.jpeg",
      report: { passed: true, failures: [], screenshots: [] },
    }).adventureBoard!;
    expect(board.nodes.map(node=>({id:node.id,label:node.label,position:node.position}))).toEqual(parsed.boardDefinition!.portals.map(portal=>({id:portal.id,label:portal.label,position:portal.position.landscape})));
    expect(board.edges.map(edge=>[edge.from,edge.to])).toEqual(parsed.boardDefinition!.edges.map(edge=>[edge.from,edge.to]));
  });

  it("publishes the authored choice rather than inferring another fork from legacy route fields", () => {
    const rawPlan = plan(4);
    rawPlan.fork.question = "A long AI-authored explanation that should not become the child-facing heading";
    rawPlan.fork.routes[0]!.promise = "Build fair shares with your own hands — no clock, only sharp eyes, and a wax seal when the cut is true.";
    rawPlan.fork.routes[1]!.promise = "Spot the bigger fair slice before the gull swoops — fast eyes win the crowd, but the bird never steals your turn.";
    rawPlan.fork.routes[0]!.childFacingActionCue = "Cut the chart into fair shares.";
    rawPlan.fork.routes[0]!.previewNodeId = "activity-3";
    rawPlan.fork.routes[1]!.childFacingActionCue = "Spot the bigger fair slice.";
    rawPlan.fork.routes[1]!.previewNodeId = "activity-4";
    const parsed = parseDirectLearningExperiencePlan(rawPlan);
    parsed.activities[0]!.routeId = "route-shared-entry";
    parsed.activities[1]!.routeId = "route-shared-entry";
    parsed.fork.routes[0]!.nodeIds = [parsed.activities[2]!.id];
    parsed.fork.routes[1]!.nodeIds = [parsed.activities[3]!.id];
    const artifacts = parsed.activities.map((activity) => ({
      childId: "reina",
      homeworkId: "hw-math-choice",
      nodeId: activity.id,
      title: activity.title,
      htmlPath: `/tmp/${activity.id}.html`,
      artworkUrl: `/generated/${activity.id}.jpeg`,
      creatorPrompt: activity.creatorPrompt,
      promptHash: `hash-${activity.id}`,
      plannerModel: "claude-opus-5",
      creatorModel: "claude-fable-5",
    }));
    const report = {
      passed: true,
      failures: [],
      screenshots: parsed.activities.slice(2).map((activity) =>
        `/app/web/public/generated/direct-math/hw-math-choice-previews/${activity.id}-opening.png`),
    };

    const session = buildDirectActiveSessionPlan({
      childId: "reina",
      homeworkId: "hw-math-choice",
      plan: parsed,
      artifacts,
      backgroundUrl: "/generated/background.jpeg",
      report,
    });
    const board = session.adventureBoard!;

    expect(board.definition).toEqual(parsed.boardDefinition);
    expect(board.choiceSets?.[0]?.options.map(option=>option.label)).toEqual(parsed.boardDefinition!.choices[0].options.map(option=>option.label));
    expect(board.nodes.filter(node=>node.activityNodeId).map(node=>node.activityNodeId).sort()).toEqual(parsed.activities.map(activity=>activity.id).sort());
  });

  it("uses dedicated board thumbnails instead of shrinking opening screenshots", () => {
    const parsed = parseDirectLearningExperiencePlan(plan(2));
    const artifacts = parsed.activities.map((activity) => ({
      childId: "reina",
      homeworkId: "hw-math-thumbnails",
      nodeId: activity.id,
      title: activity.title,
      htmlPath: `/tmp/${activity.id}.html`,
      artworkUrl: "/generated/background.jpeg",
      thumbnailUrl: `/generated/${activity.id}-thumbnail.jpeg`,
      creatorPrompt: activity.creatorPrompt,
      promptHash: `hash-${activity.id}`,
      plannerModel: "claude-opus-5",
      creatorModel: "claude-opus-5",
    }));
    const session = buildDirectActiveSessionPlan({
      childId: "reina",
      homeworkId: "hw-math-thumbnails",
      plan: parsed,
      artifacts,
      backgroundUrl: "/generated/background.jpeg",
      report: {
        passed: true,
        failures: [],
        screenshots: parsed.activities.map((activity) => `/tmp/${activity.id}-opening.png`),
      },
    });

    expect(session.nodePlan[0]?.thumbnailUrl).toBe("/generated/activity-1-thumbnail.jpeg");
    expect(session.adventureBoard?.nodes.find((node) => node.activityNodeId === "activity-1")?.thumbnailUrl)
      .toBe("/generated/activity-1-thumbnail.jpeg");
  });

  it("requests circular-safe destination art rather than UI screenshots", () => {
    const prompt = createDirectBoardThumbnailPrompt(plan(2).activities[0]);

    expect(prompt).toContain("strong foreground/background contrast");
    expect(prompt).toContain("cropped into a small circle");
    expect(prompt).toContain("Do not include words, letters, numbers, equations");
    expect(prompt).toContain("not an activity screenshot");
  });

  it("turns creative board direction into scenery-only artwork", () => {
    const prompt = createDirectBoardBackgroundPrompt(
      "A warm clocktower map. All text uses a rounded face and every prompt has a speaker icon that reads it aloud.",
    );

    expect(prompt).toContain("A warm clocktower map");
    expect(prompt).toContain("scenery only");
    expect(prompt).toContain("Do not include words, letters, numbers");
  });

  it("content-versions thumbnail filenames so replacement art cannot stay browser-cached", () => {
    const activity = plan(2).activities[0];
    const first = createDirectBoardThumbnailFilename("hw-math-cache", activity);
    const repeated = createDirectBoardThumbnailFilename("hw-math-cache", activity);
    const revised = createDirectBoardThumbnailFilename("hw-math-cache", {
      ...activity,
      title: `${activity.title} revised`,
    });

    expect(first).toBe(repeated);
    expect(first).toMatch(/^hw-math-cache-activity-1-thumbnail-[a-f0-9]{12}\.jpeg$/);
    expect(revised).not.toBe(first);
  });
});


it("preserves explicit prediction eligibility through the Planner parser", () => {
  const input = learningProgram(2);
  input.activities[0].academicPrediction.eligibility = { sources: ["independent_probe", "graded_work"], maxDelayDays: 7 };
  expect(parseMathLearningProgram(input).activities[0].academicPrediction.eligibility).toEqual(input.activities[0].academicPrediction.eligibility);
});

it('preserves the authored journey when reading a saved direct experience',()=>{
 const authored=plan(2);
 expect(parseDirectLearningExperiencePlan(authored).boardDefinition).toEqual(authored.boardDefinition);
});

// Steering audit 2026-12-13 (owner: "feel free to use the companion in any type of game if it's warranted"). Both math
// Creator prompts shut the door ("do not create companion chrome", "so the parent app owns Elli") and fixed when she may
// speak ("only to Elli after the child asks"). Code keeps the truth rule (her lines are hers, through fireCompanionEvent)
// and opens the door; when and how she takes part is the Creator's and hers.
describe("steering audit: the companion door in the math Creator prompts", () => {
  const direct = () => buildDirectActivityCreatorPrompt({
    activity: parseDirectLearningExperiencePlan(plan(2)).activities[0]!,
    artworkUrl: "/generated/math-world.jpeg",
    childId: "reina",
  });
  const adaptive = () => buildAdaptiveProgressionCreatorPrompt({
    cycle: { childId: "reina", homeworkId: "hw", domain: "math", assignment: { title: "Clocks", targets: ["clock reading"] }, observations: [] } as never,
    node: {
      nodeId: "support", title: "Clock Room", role: "baseline",
      academicTarget: { domain: "math", skill: "clock reading", targets: ["clock reading"] },
      openingScreen: { title: "Clock Room", purpose: "Learn clocks" }, mechanic: "clock", theme: "room",
      generationPrompt: { text: "Teach clocks" }, artwork: { localPath: "/clock.png" },
      evidenceContract: { itemContracts: { q1: { id: "q1", lineage: { measurementRole: "instruction" } } } },
    } as never,
    childContext: { demographics: { age: 8 } },
  });
  it("opens the companion door in both prompts instead of forbidding companion chrome", () => {
    for (const prompt of [direct(), adaptive()]) {
      expect(prompt).toMatch(/Feel free to involve her companion in the activity if it is warranted/);
      expect(prompt).toMatch(/never write her lines on screen/);
      expect(prompt).not.toContain("do not create companion chrome");
      expect(prompt).not.toContain("owns Elli");
      expect(prompt).not.toContain("after the child asks");
    }
  });
});
