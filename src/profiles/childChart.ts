import { readTeachingNotes, type TeachingNote } from "../engine/teachingNotes";
import { projectCompanionMemory, readCompanionMemoryEvents, type CompanionMemoryView } from "../chart/companionMemory";
import { ensureCompanionMemoryImported } from "../server/companionMemoryImport";
import { currentDemographics } from "./currentDemographics";
import {createHash} from "node:crypto";
import type {WordRadarNodeConfig} from "../shared/adventureTypes";
import { readTypedChildChart } from '../chart/buildChart';
import type { ChartDatabase } from '../chart/db';
import fs from "fs";
import path from "path";
import type { AdventureMapProfile, LearningProfile } from "../context/schemas/learningProfile";
import { resolveAdventureMapProfile } from "../context/schemas/learningProfile";
import type { WordBankFile } from "../context/schemas/wordBank";
import { createEmptyWordBank } from "../context/schemas/wordBank";
import type { FactBankFile } from "../context/schemas/factBank";
import { createEmptyFactBank } from "../context/schemas/factBank";
import { sm2Facts } from "../algorithms/sm2Facts";
import type { ChildProfileEntry, ChildrenConfigFile } from "./childrenConfig";
import { companionConfigFromPreset } from "./childrenConfig";
import type { CompanionConfig } from "../shared/companionTypes";
import { resolveSensoryProfile, type SensoryProfile } from "../shared/sensoryProfile";
import { COMPANION_DEFAULTS, cloneCompanionDefaults, mergeCompanionPresetWithLearningProfile } from "../shared/companionTypes";
import { CompanionRegistry } from "../prompts/companions/registry";
import { assignedCompanionId } from "../chart/companionAssignment";
import { resolveAttentionModel, type ResolvedAttentionModel } from "../engine/attentionModel";
import { companionCareToView } from "../engine/companionCareEngine";
import {
  activeHomeworkByDomainView,
  activeSessionPlanByDomainView,
  selectedHomeworkDomain,
  inferHomeworkDomainFromPending,
} from "../engine/homeworkLanes";
import type {
  CompanionCarePlan,
  CompanionCareView,
} from "../shared/companionCareTypes";
import { loadCompanionCarePlanForChart } from "./companionCarePlan";
import { readEngagementTheory } from "../engine/engagementTheory";
import { assertChildPublicationCommitted, resolveChildContextDir } from "../utils/contextRoot";
import {
  defaultWaterfallLinks,
  hydrateLearningProfileFromWaterfall,
  readLatestDecisionTrace,
  readWaterfallCarePlan,
  readWaterfallContentCatalog,
  readWaterfallHomework,
  readWaterfallSessionPlan,
  resolveWaterfallLinks,
  type DecisionTraceEvent,
  type WaterfallCarePlanFile,
  type WaterfallContentCatalogFile,
  type WaterfallHomeworkFile,
  type WaterfallSessionPlanFile,
} from "./chartWaterfall";
import {
  getLearningCycle,
  projectLearningCycle,
  type LearningCycleRecordV2,
} from "../engine/learningCycleRepository";
import { buildLongitudinalLearningHistory, readBoardDesignHistory, type LongitudinalLearningHistory } from "../engine/longitudinalLearning";
import { readChildSignals } from "../engine/childSignals";
import { currentFactsBlock } from "./soulCurrentFacts";
import { livingProfileLines, readLivingProfile } from "../chart/livingProfile";
import { readSchoolNotes } from "../chart/schoolRecord";

export type ChildProfileManifest = {
  childId: string;
  identity?: {
    displayName?: string;
    ttsName?: string;
    avatarImagePath?: string | null;
  };
  demographics?: Partial<LearningProfile["demographics"]>;
  companion?: {
    companionId?: string;
  };
  economy?: {
    coinBalance?: number;
  };
  sensory?: Partial<SensoryProfile>;
  links?: Partial<ChildChartLinks>;
};

export type ChildChartLinks = {
  learningProfile: string;
  wordBank: string;
  factBank: string;
  todayPlan: string;
  currentCarePlan: string;
  currentHomework: string;
  homeworkLanes: string;
  currentSessionPlan: string;
  sessionPlanLanes: string;
  contentCatalog: string;
  decisionTraces: string;
  homework: string;
  attempts: string;
  ratings: string;
  vitals: string;
  sessionNotes: string;
  carePlans: string;
  companionCareDir: string;
};

export type ChildChart = {
  childId: string;
  rootDir: string;
  manifestSource: "manifest" | "fallback";
  manifest: ChildProfileManifest;
  identity: {
    displayName: string;
    ttsName: string;
    avatarImagePath?: string | null;
  };
  demographics: LearningProfile["demographics"];
  adventureMapProfile: AdventureMapProfile;
  links: ChildChartLinks;
  learningProfile: LearningProfile;
  wordBank: WordBankFile;
  wordBankSummary: {
    totalWords: number;
    dueWords: number;
  };
  factBank: FactBankFile;
  factBankSummary: {
    totalFacts: number;
    dueFacts: number;
  };
  homework: {
    pending: LearningProfile["pendingHomework"] | null;
    activeByDomain: NonNullable<LearningProfile["activeHomeworkByDomain"]>;
    selectedDomain: LearningProfile["selectedHomeworkDomain"] | null;
    cyclesDir: string;
    currentFile: string;
    waterfall: WaterfallHomeworkFile;
  };
  /** Canonical decision record for the selected homework cycle, when migrated to V2. */
  learningCycle: LearningCycleRecordV2 | null;
  /** Read-only cross-cycle projection; canonical cycles remain authoritative. */
  learningHistory: LongitudinalLearningHistory;
  /** Presentation only: named designs of her published boards, newest first, so each map can be new. */
  boardDesignHistory: ReturnType<typeof readBoardDesignHistory>;
  /** Who she is and what she has said, for the Planner and the map artist to plan around. */
  childVoice: ChildVoice;
  /** Dated teaching notes from a parent or tutor (outside knowledge), oldest first; none when no file. */
  teachingNotes: TeachingNote[];
  plannerTrust: LearningProfile["plannerTrust"] | null;
  activeSessionPlan: LearningProfile["activeSessionPlan"] | null;
  sessionPlan: {
    filePath: string;
    existed: boolean;
    waterfall: WaterfallSessionPlanFile;
  };
  todayPlan: {
    filePath: string;
    existed: boolean;
    data: unknown | null;
  };
  carePlan: {
    filePath: string;
    existed: boolean;
    current: WaterfallCarePlanFile | null;
  };
  learningExperiments: LearningProfile["learningExperiments"];
  engagementTheory: LearningProfile["engagementTheory"] | null;
  contentCatalog: {
    filePath: string;
    items: WaterfallContentCatalogFile["items"];
    summary: {
      total: number;
      reusable: number;
      needsRevision: number;
      retired: number;
      candidates: number;
    };
  };
  evidence: {
    links: {
      attempts: string;
      ratings: string;
      vitals: string;
      sessionNotes: string;
    };
    latestAttentionVitals: unknown | null;
  };
  decisionTrace: {
    dir: string;
    latest: DecisionTraceEvent | null;
  };
  attention: ResolvedAttentionModel;
  latestAttentionVitals: unknown | null;
  economy: {
    coinBalance: number;
  };
  /** How loud, bright and lively games should be for this child (neutral defaults when unset). */
  sensory: SensoryProfile;
  childContext: string;
  childMeta?: ChildProfileEntry;
  companion: {
    presetId: string;
    /** Present after a swap: the file her wallet has always been in (the companion her files name). */
    walletId?: string;
    config: CompanionConfig;
    displayName: string;
  };
  companionCare: {
    plan: CompanionCarePlan;
    view: CompanionCareView;
    filePath: string;
    existed: boolean;
  };
  /**
   * One memory for every companion (Part 5b): her turns with any companion on any surface, and one companion's own
   * view of her (summary, names she gave, game record). Read from her chart when called; null = every companion's turns.
   */
  companionMemory: (companionId: string | null) => CompanionMemoryView;
};

export type ChildChartOptions = {
  rootDir?: string;
};

function normalizeChildId(raw: string): string {
  return raw.trim().toLowerCase();
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function contextDir(rootDir: string, childId: string): string {
  return resolveChildContextDir(childId, { rootDir });
}

function resolveLinkedPath(baseDir: string, link: string): string {
  return path.isAbsolute(link) ? link : path.join(baseDir, link);
}

export type ChildVoice = {
  /** The child-facing sections of her soul file (who she is, what works, her life, favorite things, her goals). */
  aboutHer: string | null;
  /** The favorites her profile lists (rewardPreferences.favoriteGames), even when she has no soul file. */
  favorites: string[];
  /** Her most recent recorded preferences and reactions, in her words or as observed. */
  recentSignals: Array<{ at: string; kind: string; about: string; feeling: string; text: string }>;
};

// Clinical scores and therapy history stay with Elli and the family; a board needs who she is, not her test results.
const ABOUT_HER_SECTIONS = /^(who she is|what works|what doesn'?t work|her life|favorite things|her goals.*|what we'?re discovering)$/i;
// What she likes, never a mood verdict on her words: a label on one tired sentence cut a test-eve board (owner, 2026-12-03).
const VOICE_SIGNALS = new Set(["stated_preference", "theme_affinity"]);

/** Low-level reader for the chart: her soul file's child-facing sections and her recent signals. */
function readChildVoice(childId: string, rootDir: string, profile: LearningProfile): ChildVoice {
  let aboutHer: string | null = null;
  try {
    const soul = fs.readFileSync(path.join(contextDir(rootDir, childId), "soul.md"), "utf8");
    const kept = soul.split(/^(?=## )/m).filter(section => ABOUT_HER_SECTIONS.test(section.match(/^## (.+)$/m)?.[1]?.trim() ?? ""));
    const about = kept.join("\n").trim().slice(0, 6000);
    // What she told her companions, in her own words, newer than the soul file (2026-11-23: the Planner and builder read this).
    const living = livingProfileLines(readLivingProfile(childId));
    aboutHer = about || living ? [currentFactsBlock(childId, { rootDir, lasting: true }), living && `## What she has told her companions lately\n${living}`, about].filter(Boolean).join("\n\n") : null;
  } catch {
    // A child without a soul file is planned from her chart alone.
  }
  const recentSignals = readChildSignals(childId, { rootDir }).filter(row => VOICE_SIGNALS.has(row.signalType)).slice(-20)
    .map(row => ({ at: row.createdAt, kind: row.signalType, about: row.dimension, feeling: row.valence, text: String(row.evidenceText ?? "").slice(0, 240) }));
  const favorites = (profile.rewardPreferences?.favoriteGames ?? []).filter((row): row is string => typeof row === "string" && Boolean(row.trim())).map(row => row.trim()).slice(0, 12);
  return { aboutHer, favorites, recentSignals };
}

function readJson<T>(file: string): T | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}

function readChildrenConfigFromRoot(rootDir: string): ChildrenConfigFile | null {
  return readJson<ChildrenConfigFile>(path.join(rootDir, "children.config.json"));
}

function defaultLinks(): ChildChartLinks {
  return {
    ...defaultWaterfallLinks(),
    factBank: "fact_bank.json",
    carePlans: "care_plans/",
  };
}

function readLearningProfileFromLink(childId: string, links: ChildChartLinks): LearningProfile {
  const profile = readJson<LearningProfile>(links.learningProfile);
  if (!profile) {
    throw new Error(`Learning profile not found for child: ${childId}`);
  }
  return profile;
}

function readWordBankFromLink(childId: string, links: ChildChartLinks): WordBankFile {
  return readJson<WordBankFile>(links.wordBank) ?? createEmptyWordBank(childId);
}

function readFactBankFromLink(childId: string, links: ChildChartLinks): FactBankFile {
  return readJson<FactBankFile>(links.factBank) ?? createEmptyFactBank(childId);
}

function countDueWords(wordBank: WordBankFile, today: string): number {
  return wordBank.words.filter((entry) =>
    Object.values(entry.tracks ?? {}).some((track) => track && track.nextReviewDate <= today),
  ).length;
}

function readChildContext(rootDir: string, childId: string): string {
  const file = path.join(contextDir(rootDir, childId), `${childId}_context.md`);
  if (!fs.existsSync(file)) return "";
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function latestJsonLikeFile(dir: string): string | null {
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir)
    .filter((file) => file.endsWith(".json") || file.endsWith(".ndjson"))
    .map((file) => path.join(dir, file))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return files[0] ?? null;
}

function readLatestVitals(vitalsDir: string): unknown | null {
  const file = latestJsonLikeFile(vitalsDir);
  if (!file) return null;
  if (file.endsWith(".json")) return readJson<unknown>(file);
  try {
    const lines = fs.readFileSync(file, "utf8").trim().split(/\n+/).filter(Boolean);
    return lines.length ? JSON.parse(lines[lines.length - 1]!) : null;
  } catch {
    return null;
  }
}

function fallbackCompanionConfig(presetId: string): CompanionConfig {
  return {
    companionId: presetId,
    vrmUrl: "",
    expressions: {},
    faceCamera: { position: [0, 1.4, 2.2], target: [0, 1.2, 0] },
    dopamineGames: [],
    sensitivity: { ...COMPANION_DEFAULTS.sensitivity },
    idleFrequency_ms: 45_000,
    randomMomentProbability: 0,
    toggledOff: false,
  };
}

type SpellingChartOptions = { department: 'spelling'; database: ChartDatabase };
export function readVerifiedSpellingResponseMode(
  chart: Pick<ChildChart,"childId"|"rootDir"|"learningCycle">,
  plan: ChildChart["activeSessionPlan"],
): ChildChart["activeSessionPlan"] {
  const cycle = chart.learningCycle;
  if (cycle?.domain !== "spelling" || !plan?.nodePlan) return plan;
  const cycleNodes = new Map(cycle.nodes.map((node) => [node.nodeId, node]));
  return {
    ...plan,
    nodePlan: plan.nodePlan.map((planNode) => {
      const node = cycleNodes.get(planNode.id);
      if (planNode.wordRadarConfig || node?.implementationType !== "word-radar"
        || node.evidenceContract.nativeConfig || node.artifactBinding?.validationStatus !== "passed") return planNode;
      const binding = node.artifactBinding;
      // An activity whose saved mode cannot be verified never launches in a guessed mode, and it
      // never closes the chart: it is locked on its own, with the reason in the log.
      const lock = (reason: string) => {
        console.warn(` 🎮 [child-chart] [verified-spelling-mode] [locked] node=${node.nodeId} reason=${reason}`);
        return { ...planNode, locked: true };
      };
      const expectedDir = path.resolve(resolveChildContextDir(chart.childId, { rootDir: chart.rootDir }),
        "homework", "direct-drafts", cycle.homeworkId, "native-instruments");
      const artifactPath = path.resolve(resolveChildContextDir(chart.childId, { rootDir: chart.rootDir }),
        binding.localArtifactPath.replace(/^\/+/, ""));
      if (!fs.existsSync(artifactPath) || !fs.existsSync(expectedDir)) return lock("verified_spelling_artifact_missing");
      if (path.dirname(artifactPath) !== expectedDir || path.dirname(fs.realpathSync(artifactPath)) !== fs.realpathSync(expectedDir)) {
        return lock("verified_spelling_artifact_path_mismatch");
      }
      let artifact: { node?: { id?: string; type?: string; wordRadarConfig?: WordRadarNodeConfig } };
      try { artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8")); } catch { return lock("verified_spelling_artifact_unreadable"); }
      const fingerprint = createHash("sha256").update(JSON.stringify(artifact)).digest("hex");
      if (fingerprint !== binding.contractFingerprint || artifact.node?.id !== node.nodeId
        || artifact.node.type !== "word-radar" || !artifact.node.wordRadarConfig) {
        return lock("verified_spelling_artifact_mismatch");
      }
      console.log(` 🎮 [child-experience] [verified-spelling-mode] [restored] node=${node.nodeId} mode=${artifact.node.wordRadarConfig.recallMode}`);
      return { ...planNode, wordRadarConfig: artifact.node.wordRadarConfig };
    }),
  };
}


export function getChildChart(childId: string, opts: SpellingChartOptions): ReturnType<typeof readTypedChildChart>;
export function getChildChart(childId: string, opts?: ChildChartOptions): ChildChart;
export function getChildChart(childIdRaw: string, opts: ChildChartOptions | SpellingChartOptions = {}): ChildChart | ReturnType<typeof readTypedChildChart> {
  if ('department' in opts) return readTypedChildChart(childIdRaw, opts);
  const rootDir = opts.rootDir ?? process.cwd();
  const childId = normalizeChildId(childIdRaw);
  const baseDir = contextDir(rootDir, childId);
  const manifestFile = path.join(baseDir, "child_profile.json");
  const manifestFromFile = readJson<ChildProfileManifest>(manifestFile);
  const manifestSource: ChildChart["manifestSource"] = manifestFromFile
    ? "manifest"
    : "fallback";
  const cfg = readChildrenConfigFromRoot(rootDir);
  const childMeta = cfg?.childProfiles?.[childId];
  const manifest: ChildProfileManifest = manifestFromFile ?? {
    childId,
    identity: {
      displayName: capitalize(childId),
      ttsName: childMeta?.ttsName ?? capitalize(childId),
      avatarImagePath: childMeta?.avatarImagePath,
    },
    companion: {
      companionId: cfg?.childCompanionIds?.[childId] ?? cfg?.defaultCompanionId,
    },
    links: defaultLinks(),
  };

  const relativeLinks = { ...defaultLinks(), ...(manifest.links ?? {}) };
  let links = Object.fromEntries(
    Object.entries(relativeLinks).map(([key, value]) => [
      key,
      resolveLinkedPath(baseDir, value),
    ]),
  ) as ChildChartLinks;
  const rawLearningProfile = readLearningProfileFromLink(childId, links);
  links = {
    ...links,
    ...resolveWaterfallLinks(childId, {
      ...relativeLinks,
      ...(rawLearningProfile.chartLinks ?? {}),
    }, { rootDir }),
  } as ChildChartLinks;
  const learningProfile = hydrateLearningProfileFromWaterfall(childId, rawLearningProfile, { rootDir });
  const wordBank = readWordBankFromLink(childId, links);
  const factBank = readFactBankFromLink(childId, links);
  const dueFactSummary = sm2Facts(factBank);
  // Her facts as of today: age from her birthday, grade from the school year it was confirmed for (2026-11-10).
  const demographics: LearningProfile["demographics"] = currentDemographics({
    ...learningProfile.demographics,
    ...(manifest.demographics ?? {}),
  });
  const adventureMapProfile = resolveAdventureMapProfile(learningProfile.adventureMapProfile);
  const displayName = manifest.identity?.displayName ?? capitalize(childId);
  const ttsName = manifest.identity?.ttsName ?? childMeta?.ttsName ?? displayName;
  const coinBalance = Math.max(
    0,
    Math.floor(Number(manifest.economy?.coinBalance ?? learningProfile.companionCurrency ?? 0)),
  );
  const requestedCompanion = process.env.SUNNY_COMPANION_ID?.trim().toLowerCase();
  // The companion her files name: who she had before any swap, and the name of the file her wallet lives in.
  const configuredCompanion =
    manifest.companion?.companionId ??
    learningProfile.companion?.companionId ??
    cfg?.childCompanionIds?.[childId] ??
    cfg?.defaultCompanionId ??
    "elli";
  const assigned = requestedCompanion === "elli" ? null : assignedCompanionId(childId); // the newest dated row in her own chart: the one reference a swap changes
  const namedCompanion = (requestedCompanion === "elli" ? "elli" : undefined) ?? assigned ?? configuredCompanion;
  // Any companion in the registry can be hers. An id nobody knows degrades to the default, so her chart still opens.
  const registered = CompanionRegistry.getAll().find((definition) => definition.id === namedCompanion);
  const known = !cfg || Boolean(cfg.companions?.[namedCompanion]) || Boolean(registered);
  if (!known) console.warn(` 🎮 [companion] [chart] [unknown-id] child=${childId} companion=${namedCompanion} using=${cfg?.defaultCompanionId ?? "elli"}`);
  const presetId = known ? namedCompanion : cfg?.defaultCompanionId ?? "elli";
  const presetBlock = cfg?.companions?.[presetId];
  const presetConfig = presetBlock
    ? companionConfigFromPreset(presetId, presetBlock)
    : registered && known
      ? { ...cloneCompanionDefaults(), companionId: presetId, vrmUrl: registered.vrmPath }
      : fallbackCompanionConfig(presetId);
  const companionConfig = mergeCompanionPresetWithLearningProfile(
    presetConfig,
    learningProfile.companion,
  );
  const companion = {
    presetId,
    ...(assigned && { walletId: configuredCompanion }),
    config: companionConfig,
    displayName: (known ? registered?.name : undefined) ?? capitalize(presetId),
  };
  const today = new Date().toISOString().slice(0, 10);
  const homeworkWaterfall = readWaterfallHomework(childId, learningProfile, { rootDir });
  const sessionPlanWaterfall = readWaterfallSessionPlan(childId, learningProfile, { rootDir });
  const carePlanWaterfall = readWaterfallCarePlan(childId, learningProfile, { rootDir });
  const contentCatalogWaterfall = readWaterfallContentCatalog(childId, { rootDir });
  const engagementTheory = readEngagementTheory(childId, { rootDir });
  const todayPlan = readJson<unknown>(links.todayPlan);
  const latestDecisionTrace = readLatestDecisionTrace(childId, learningProfile, { rootDir });
  const homeworkSelectedDomain = homeworkWaterfall.selectedDomain ?? selectedHomeworkDomain(learningProfile);
  const homeworkActiveByDomain =
    Object.keys(homeworkWaterfall.activeByDomain).length > 0
      ? homeworkWaterfall.activeByDomain
      : activeHomeworkByDomainView(learningProfile);
  const selectedPendingHomework =
    homeworkWaterfall.current ??
    (homeworkSelectedDomain ? homeworkActiveByDomain[homeworkSelectedDomain] : undefined) ??
    learningProfile.pendingHomework ??
    null;
  const activeSessionPlanByDomain =
    Object.keys(sessionPlanWaterfall.activeByDomain).length > 0
      ? sessionPlanWaterfall.activeByDomain
      : activeSessionPlanByDomainView(learningProfile);
  const legacySelectedActiveSessionPlan =
    sessionPlanWaterfall.current ??
    (homeworkSelectedDomain ? activeSessionPlanByDomain[homeworkSelectedDomain] : undefined) ??
    learningProfile.activeSessionPlan ??
    null;
  const selectedHomeworkId = selectedPendingHomework?.homeworkId ?? selectedPendingHomework?.weekOf;
  const directExperience = readJson<{
    homeworkId?: string;
    activeSessionPlan?: LearningProfile["activeSessionPlan"];
  }>(path.join(links.homework, "direct_experience_plan.json"));
  const directActiveSessionPlan = directExperience?.homeworkId === selectedHomeworkId
    ? directExperience?.activeSessionPlan ?? null
    : null;
  const learningCycle = selectedHomeworkId
    ? getLearningCycle(childId, selectedHomeworkId, { rootDir })
    : null;
  const learningHistory = buildLongitudinalLearningHistory(childId, { rootDir });
  const boardDesignHistory = readBoardDesignHistory(childId, { rootDir });
  let cycleProjection: ReturnType<typeof projectLearningCycle> | null = null;
  if (learningCycle) {
    try { cycleProjection = projectLearningCycle(learningCycle,{presentationPlan:directActiveSessionPlan ?? legacySelectedActiveSessionPlan,companion:{id:companion.presetId,name:companion.displayName}}); }
    catch(error) {
      if (!(error instanceof Error) || !error.message.startsWith('board_definition_missing:')) throw error;
      console.warn(` 🎮 [child-chart] [historical-board] [definition-missing] homework=${learningCycle.homeworkId}`);
    }
  }
  const selectedActiveSessionPlan = readVerifiedSpellingResponseMode({childId,rootDir,learningCycle}, cycleProjection?.activeSessionPlan ?? (learningCycle ? null : directActiveSessionPlan ?? legacySelectedActiveSessionPlan));
  // A healthy committed lane can survive another domain's interrupted publish.
  // But the label alone is insufficient: every selected projection must agree.
  const mixedPlan = [legacySelectedActiveSessionPlan, selectedActiveSessionPlan, learningProfile.activeSessionPlan].some(plan =>
    plan && (plan.domain !== homeworkSelectedDomain || plan.activeHomeworkId !== selectedHomeworkId));
  // The profile file's own copy is never read as her homework (homework/current.json owns it), but it still counts as a disagreement here.
  const mixedHomework = [selectedPendingHomework, learningProfile.pendingHomework, rawLearningProfile.pendingHomework].some(homework =>
    homework && (inferHomeworkDomainFromPending(homework) !== homeworkSelectedDomain || (homework.homeworkId ?? homework.weekOf) !== selectedHomeworkId));
  if (!homeworkSelectedDomain || homeworkSelectedDomain === "math" || mixedPlan || mixedHomework) {
    assertChildPublicationCommitted(childId, { rootDir });
  }
  const catalogItems = contentCatalogWaterfall.items;
  const chartBase = {
    childId,
    rootDir,
    manifestSource,
    manifest,
    identity: {
      displayName,
      ttsName,
      avatarImagePath: manifest.identity?.avatarImagePath ?? childMeta?.avatarImagePath,
    },
    demographics,
    adventureMapProfile,
    links,
    learningProfile,
    wordBank,
    wordBankSummary: {
      totalWords: wordBank.words.length,
      dueWords: countDueWords(wordBank, today),
    },
    factBank,
    factBankSummary: {
      totalFacts: factBank.facts.length,
      dueFacts: dueFactSummary.dueFacts.length,
    },
    homework: {
      pending: selectedPendingHomework,
      activeByDomain: homeworkActiveByDomain,
      selectedDomain: homeworkSelectedDomain ?? null,
      cyclesDir: path.join(links.homework, "cycles"),
      currentFile: links.currentHomework,
      waterfall: homeworkWaterfall,
    },
    learningCycle,
    learningHistory,
    boardDesignHistory,
    childVoice: readChildVoice(childId, rootDir, learningProfile),
    // A parent's or tutor's notes, and what school recorded (graded tests, teacher notes; owner 2026-12-02), oldest first.
    teachingNotes: [...readTeachingNotes(childId, { rootDir }), ...readSchoolNotes(childId)].sort((a, b) => a.date.localeCompare(b.date)),
    plannerTrust: learningProfile.plannerTrust ?? null,
    activeSessionPlan: selectedActiveSessionPlan,
    sessionPlan: {
      filePath: links.currentSessionPlan,
      existed: fs.existsSync(links.currentSessionPlan),
      waterfall: sessionPlanWaterfall,
    },
    todayPlan: {
      filePath: links.todayPlan,
      existed: todayPlan != null,
      data: todayPlan,
    },
    carePlan: {
      filePath: links.currentCarePlan,
      existed: fs.existsSync(links.currentCarePlan),
      current: carePlanWaterfall,
    },
    learningExperiments: carePlanWaterfall.learningExperiments.length
      ? carePlanWaterfall.learningExperiments
      : learningProfile.learningExperiments ?? selectedActiveSessionPlan?.learningExperiments ?? [],
    engagementTheory: learningProfile.engagementTheory ?? engagementTheory,
    contentCatalog: {
      filePath: links.contentCatalog,
      items: catalogItems,
      summary: {
        total: catalogItems.length,
        reusable: catalogItems.filter((item) => item.reuseStatus === "reuse").length,
        needsRevision: catalogItems.filter((item) => item.reuseStatus === "revise").length,
        retired: catalogItems.filter((item) => item.reuseStatus === "retire").length,
        candidates: catalogItems.filter((item) => item.reuseStatus === "candidate").length,
      },
    },
    evidence: {
      links: {
        attempts: links.attempts,
        ratings: links.ratings,
        vitals: links.vitals,
        sessionNotes: links.sessionNotes,
      },
      latestAttentionVitals: readLatestVitals(links.vitals),
    },
    decisionTrace: {
      dir: links.decisionTraces,
      latest: latestDecisionTrace,
    },
    attention: resolveAttentionModel({ ...learningProfile, demographics }),
    latestAttentionVitals: readLatestVitals(links.vitals),
    economy: {
      coinBalance,
    },
    sensory: resolveSensoryProfile(manifest.sensory),
    childContext: readChildContext(rootDir, childId),
    childMeta,
    companion,
  };
  const companionCareLoaded = loadCompanionCarePlanForChart(chartBase, {
    persistOnCreate: false,
  });

  return {
    ...chartBase,
    // One coin balance (PR #59, 3.2): the companion plan's coins are the truth every reader sees.
    economy: { coinBalance: Math.max(0, Math.floor(companionCareLoaded.plan.economy.coins)) },
    companionCare: {
      plan: companionCareLoaded.plan,
      view: companionCareToView(companionCareLoaded.plan, companion.displayName),
      filePath: companionCareLoaded.filePath,
      existed: !companionCareLoaded.created,
    },
    companionMemory: (companionId) => {
      ensureCompanionMemoryImported(childId, { rootDir });
      return projectCompanionMemory(readCompanionMemoryEvents(childId), companionId);
    },
  };
}
