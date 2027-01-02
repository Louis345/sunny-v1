import { answersOutLoud } from "./utils/spokenActivities";
import { COMPANION_LOOK_SHOWN_EVENT } from "./lib/boardPortraitLook";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { useSession } from "./hooks/useSession";
import { useAdventureState } from "./hooks/useAdventureState";
import { ChildPicker, StartScreenFrame } from "./components/ChildPicker";
import { DiscoveryAcademicCompletionCoordinator, completionKeyAfterSave, discoveryCompletionRewards, hasCanonicalLearningCycle, postCanonicalLateTries, postCanonicalNodeCompletion, postDiscoveryAttempt, postDiscoveryComplete } from "./utils/canonicalNodeCompletion";
import { SessionScreen } from "./components/SessionScreen";
import { SessionEnd } from "./components/SessionEnd";
import { SessionLoadingOverlay, sessionVoiceReady } from "./components/SessionLoadingOverlay";
import { KioskRestingScreen, useKioskIdleRest } from "./components/KioskIdleRest";
import { HomeworkSessionRecovery } from "./components/HomeworkSessionRecovery";
import { CanvasTestOverlay } from "./components/CanvasTestPanel";
import { AdventureBoardExperience } from "./components/AdventureBoardExperience";
import { LevelPathExperience } from "./components/LevelPathExperience";
import type {
  AdventureBoardNode,
  AdventureChoiceOption,
  AdventureChoiceSet,
} from "../../src/shared/adventureBoardJson";
import type { NodeConfig } from "../../src/shared/adventureTypes";
import { buildNodeLaunchAction } from "../../src/shared/homeworkNodeRouting";
import { RewardBreakPicker } from "./components/RewardBreakPicker";
import { BonusLayer } from "./bonus/BonusLayer";
import type { DoorLightNow } from "./utils/kioskScreenReport";
import { JapaneseMystery } from "./components/JapaneseMystery";
import type { DoorDomain, DoorPlaces } from "./components/SubjectDoors/subjectDoorArt";
import { TutorDoorsDone } from "./components/TutorDoorPicture";
import { CompanionMutedButton } from "./components/CompanionMutedButton";
import { CompanionRestingButton } from "./components/CompanionRestingButton";
import type { DoorClaim } from "./components/SubjectDoors/doorTrip";
import { ArcadeClock, rewardBreakArcadeTerms } from "./components/CallClock";
import { CompanionLayer, type CompanionLayerProps } from "./components/CompanionLayer";
import { TamagotchiSheet } from "./components/TamagotchiSheet";
import { TamagotchiStrip } from "./components/TamagotchiStrip";
import { DiagPanel } from "./components/DiagPanel";
import { KaraokeReadingCanvas } from "./components/KaraokeReadingCanvas";
import { PronunciationGameCanvas } from "./components/PronunciationGameCanvas";
import {
  PostActivityEngagementOverlay,
  stopOpensRewardScreen,
  type PostActivityOutcome,
} from "./components/PostActivityEngagementOverlay";
import {
  COMPANION_API_VERSION,
  type CompanionCommand,
} from "../../src/shared/companions/companionContract";
import type {
  CompanionConfig,
  CompanionEventPayload,
} from "../../src/shared/companionTypes";
import type { CompanionCareView } from "../../src/shared/companionCareTypes";
import { mergeCompanionConfigWithDefaults } from "../../src/shared/companionTypes";
import {
  DEFAULT_TAMAGOTCHI,
  getTamagotchiPersonality,
  getTamagotchiSpeechBubble,
  type TamagotchiState,
} from "../../src/shared/vrrTypes";
import { RewardDiagOverlay } from "./components/RewardDiagOverlay";
import { RewardTriggerPanel } from "./components/RewardTriggerPanel";
import { isRewardDiagEnabled, type RewardDiagEvent } from "./types/rewardDiag";
import { WordRadar } from "./components/WordRadar";
import { WAY_BACK_CLEAR_PX, WayBack } from "./components/WayBack";
import { useSwitchChild } from "./hooks/useSwitchChild";
import { FlowGameOverlay } from "./components/FlowGameOverlay";
import { DIAG_WORD_RADAR_ITEMS } from "./fixtures/wordRadarDiagItems";
import { getCompanionCareFromProfile } from "./utils/companionCareProfile";
import {
  buildPlannerBoardIframeStartMessage,
  buildPlannerBoardCompanionContext,
  isDirectDiscoveryPacket,
  isProbeBoardPacket,
  hasPendingLearningGeneration,
  resolveDiscoveryCompletionHandoff,
  resolveDiscoveryEngagementDelivery,
  runDiscoveryExitSequence,
  resolveDirectDiscoverySurface,
  resolveDirectDiscoveryLaunchNode,
  resolvePlannerBoardSessionScope,
  resolveHomeworkVoiceAutostart,
  resolveHomeworkVoiceSessionStart,
  resolveProbeBoardCompletion,
  runProbeBoardCompletionHandoff,
  resolvePersistedDiscoveryHandoff,
  resolvePlannerBoardChoiceLaunchNode,
  resolvePlannerBoardLaunchNode,
  isBoardFinishedPacket,
  shouldHoldTargetedBoardForPreparation,
} from "./utils/adventureBoardLaunch";
import { createBrowserRequestId } from "./utils/browserRequestId";
import {
  buildAdventureBoardChoiceEventInput,
  buildAdventureBoardChoiceDisplayEventInput,
  buildAdventureBoardPostActivityChoiceEventInput,
  flushAdventureBoardChoiceEventOutbox,
  postAdventureBoardChoiceEvent,
  type PostActivityChoiceOutcome,
} from "./utils/adventureBoardChoiceEvents";
import {
  buildAdventureBoardGeneratedChoiceLaunchNode,
  buildAdventureBoardGeneratedChoiceRequest,
  type HomeworkRegenerateSuccess,
} from "./utils/adventureBoardGeneratedChoices";
import { useChildExperiencePacket } from "./hooks/useChildExperiencePacket";
import type { ChildExperiencePacket } from "../../src/profiles/childExperiencePacket";
import { hasHallwayDoors, homeworkAllLocked, SubjectDoorsGate, subjectDoorFlags, type ArrivalKind, type SubjectDoorEvent } from "./components/SubjectDoors/SubjectDoorsGate";
import { analyserLevel } from "./utils/subjectDoorEvents";
import { useAdaptiveMathGenerationRefresh } from "./hooks/useAdaptiveMathGenerationRefresh";
import { useFinishedBoard, watchForNextBoard } from "./hooks/useFinishedBoard";
import { DiscoveryCompletionChapter } from "./components/DiscoveryCompletionChapter";
import { LearningPreparationStatus } from "./components/LearningPreparationStatus";
import { BoardBuildingWait, waitingDoorFacts } from "./components/AdventurePreparation/BoardBuildingWait";
import { resolvePreparationSurface, useAppAdventurePreparation, boardReadyRaiseHand, hasUnbuiltActivity } from "./components/AdventurePreparation/useAppAdventurePreparation";
import { isPublishedStatus } from "./components/AdventurePreparation/preparationStatusAdapter";
import { bothTutorScreens, kioskScreenReport, type TutorScreen } from "./utils/kioskScreenReport";
import {
  CompanionCareProvider,
  useCompanionCare,
} from "./context/CompanionCareContext";
import { resolveSunnyRuntimeConfig } from "../../src/shared/runtimeConfig";
import { BossDropReveal } from "./components/BossDropReveal";
import { NodeTreasureChest, chestFromServer, type ServerNodeChest } from "./components/NodeTreasureChest";
import { ChestThenCreature } from "./components/LiveCreatureEncounter";
import { FarmButton, PetFarmOverlay } from "./components/PetFarmOverlay";
import { SidekickBuddy } from "./components/SidekickBuddy";
import { newestPetCommandAt } from "./lib/petCommand";
import { fetchCreatures, sendDenAction, startCreatureSession, type CreatureSnapshot } from "./utils/creatureApi";
import { CREATURE_CATALOG } from "../../src/shared/capturedMonsterCatalog";
import type { PendingCreatureEncounter } from "../../src/shared/companionCareTypes";
import { pronunciationBoardCompletion } from "./utils/pronunciationBoardCompletion";
import type { PostActivityAction } from "../../src/engine/choiceEvents";
import {
  playAdventureBoardSfx,
  playUnlockCeremonySfx,
  playGeneratedMathSfx,
  setGameSfxSensory,
  type GeneratedMathSfxCue,
} from "./utils/gameSfx";

const DIAG_READING_TEST_EXCERPT =
  "Chimpanzees are apes. They inhabit steamy rainforests and other parts of Africa. Chimps gather in bands that number from 15 to 150 chimps.";

const DIAG_READING_TEST_WORDS = DIAG_READING_TEST_EXCERPT.split(/\s+/).filter(Boolean);

/** Diag overlay games that suppress companion mic (STT loop risk or reading focus). */
const DIAG_GAMES_SUPPRESS_MIC = new Set<string>([
  "reading",
  "pronunciation",
]);

const DIAG_PRONUNCIATION_WORDS = [
  "blister",
  "carpet",
  "thirteen",
  "orbit",
  "harvest",
  "confirm",
  "interrupt",
  "perfume",
  "hamburger",
  "corner",
  "kindergarten",
  "chimp",
  "inhabit",
  "instruments",
  "band",
];

const isCanvasTestMode =
  import.meta.env.VITE_TEST_MODE === "true" ||
  (typeof window !== "undefined" &&
    window.location.search.includes("testmode"));

const adventureMapEnabled = true;
const KIOSK_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

function resolveMapPreviewMode(): false | "free" | "go-live" {
  if (typeof window !== "undefined") {
    const p = new URLSearchParams(window.location.search).get("preview");
    if (p === "free" || p === "go-live") return p;
  }
  const runtime = resolveSunnyRuntimeConfig(import.meta.env as Record<string, string>);
  const v =
    runtime.previewMode === "off"
      ? import.meta.env.VITE_PREVIEW_MODE
      : runtime.previewMode;
  if (v === "free" || v === "go-live") return v;
  if (import.meta.env.VITE_PREVIEW_MODE === "true") return "free";
  return false;
}

const mapPreviewMode = resolveMapPreviewMode();
const runtimeConfig = resolveSunnyRuntimeConfig(import.meta.env as Record<string, string>);
const parentPreviewActive =
  runtimeConfig.sessionMode === "as-child" &&
  runtimeConfig.persistenceMode === "blocked";

function childNameFromId(childId: string | null): string {
  if (!childId) return "Sunny";
  return childId.charAt(0).toUpperCase() + childId.slice(1);
}

function CompanionLayerWithCare(props: CompanionLayerProps) {
  const companionCare = useCompanionCare();
  return (
    <CompanionLayer
      {...props}
      companionCare={companionCare.care}
      companionBehavior={companionCare.behavior}
    />
  );
}

/** Owner 2026-11-09: the food/mood strip under the companion is hidden; companion care itself stays. */
const SHOW_CARE_STRIP = false;

function CompanionEconomyControls(props: {
  visible: boolean;
  companionName: string;
  tamagotchi: TamagotchiState;
  balance: number;
}) {
  const companionCare = useCompanionCare();
  const [shopOpen, setShopOpen] = useState(false);
  if (!props.visible) return null;
  return (
    <>
      {SHOW_CARE_STRIP ? (
      <TamagotchiStrip
        tamagotchi={props.tamagotchi}
        companionCare={companionCare.care}
        balance={props.balance}
        onOpenSheet={() => setShopOpen(true)}
      />) : null}
      <TamagotchiSheet
        open={shopOpen}
        tamagotchi={props.tamagotchi}
        companionCare={companionCare.care ?? undefined}
        companionName={props.companionName}
        companionCurrency={props.balance}
        onFeed={companionCare.feed}
        onPurchase={companionCare.purchase}
        isFeeding={companionCare.isFeeding}
        isPurchasing={companionCare.isPurchasing}
        onClose={() => setShopOpen(false)}
      />
    </>
  );
}

function shouldUseSessionLoadingOverlay(): boolean {
  if (import.meta.env.VITE_MODE === "intro") return false;
  if (import.meta.env.VITE_MODE === "diag") return false;
  if (diagMapPanelEnabled) return false;
  if (import.meta.env.VITE_REWARD_DIAG === "true") return false;
  if (import.meta.env.VITE_COMPANION_DIAG === "true") return false;
  if (import.meta.env.VITE_DIAG_READING === "true") return false;
  if (import.meta.env.VITE_DIAG_PRONUNCIATION === "true") return false;
  return true;
}

function HomeworkBoardUnavailable(props: {
  childName: string;
  error: string | null;
  wayBack: ReactNode;
}): ReactNode {
  return (
    <div className="w-screen h-screen overflow-hidden relative bg-zinc-950 text-white">
      {props.wayBack}
      <div className="absolute inset-0 flex items-center justify-center p-6">
        <div className="max-w-md rounded-lg border border-white/15 bg-white/10 p-6 text-center shadow-2xl">
          <p className="text-sm font-semibold uppercase tracking-wide text-amber-200">
            Adventure board unavailable
          </p>
          <h1 className="mt-2 text-2xl font-black">
            {props.childName}'s new board is not ready yet.
          </h1>
          <p className="mt-3 text-sm leading-6 text-white/75">
            Run homework ingestion again so Sunny can load a validated JSON
            adventure board instead of falling back to the legacy map.
          </p>
          {props.error ? (
            <p className="mt-4 rounded-md bg-black/30 px-3 py-2 text-xs text-white/65">
              {props.error}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Between two children: her session is saying goodbye (at most a few seconds), then the picker opens as a new page. */
function SwitchingChildScreen(): ReactNode {
  return <div data-testid="switching-child" className="h-screen w-screen" style={{ background: "linear-gradient(180deg,#7fb6e3,#d6e8f2 75%,#f4e6cc)" }} />;
}

/** What a subject door opens onto: her board, or a screen she waits on (or a first check, which is its own game). */
function doorArrivalKind(packet: ChildExperiencePacket): ArrivalKind {
  return isDirectDiscoveryPacket(packet) || shouldHoldTargetedBoardForPreparation(packet) || isBoardFinishedPacket(packet) || hasUnbuiltActivity(packet)
    ? "waiting" : "board";
}

function usePreloadedImages(urls: Array<string | null | undefined>, enabled: boolean): boolean {
  const key = [
    ...new Set(
      urls.filter((url): url is string => typeof url === "string" && url.trim().length > 0),
    ),
  ]
    .sort()
    .join("|");
  const stableUrls = useMemo(() => (key ? key.split("|") : []), [key]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setLoadedKey(null);
      return;
    }
    if (stableUrls.length === 0) {
      setLoadedKey(key);
      return;
    }
    let cancelled = false;
    let remaining = stableUrls.length;
    setLoadedKey(null);
    const finishOne = () => {
      remaining -= 1;
      if (!cancelled && remaining <= 0) {
        setLoadedKey(key);
        console.log(" 🎮 [loading-screen] assets ready", { count: stableUrls.length });
      }
    };
    const imgs = stableUrls.map((url) => {
      const img = new Image();
      img.onload = finishOne;
      img.onerror = finishOne;
      img.src = url;
      return img;
    });
    return () => {
      cancelled = true;
      for (const img of imgs) {
        img.onload = null;
        img.onerror = null;
      }
    };
  }, [enabled, key, stableUrls]);

  return enabled && loadedKey === key;
}

type RewardDiagQueued = RewardDiagEvent & { diagId: string };

function createRewardDiagWebSocketConstructor(
  Original: typeof WebSocket,
  forwardMessageRef: MutableRefObject<(ev: MessageEvent) => void>,
): typeof WebSocket {
  class PatchedWebSocket extends Original {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      this.addEventListener("message", (ev: MessageEvent) => {
        forwardMessageRef.current(ev);
      });
    }
  }
  return PatchedWebSocket as unknown as typeof WebSocket;
}

function RewardDiagBridge() {
  const [events, setEvents] = useState<RewardDiagQueued[]>([]);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const forwardMessageRef = useRef<(ev: MessageEvent) => void>(() => {});

  useLayoutEffect(() => {
    forwardMessageRef.current = (ev: MessageEvent) => {
      try {
        const raw = JSON.parse(String(ev.data)) as Record<string, unknown>;
        const t = raw.type;
        if (t !== "reward" && t !== "progression" && t !== "progression_end") {
          return;
        }
        const rest = { ...raw };
        delete rest.type;
        const diagId = createBrowserRequestId();
        const entry: RewardDiagQueued = {
          diagId,
          timestamp: Date.now(),
          type: t as RewardDiagQueued["type"],
          payload: rest,
        };
        setEvents((prev) => [entry, ...prev].slice(0, 20));
        const tid = setTimeout(() => {
          timersRef.current.delete(tid);
          setEvents((prev) => prev.filter((e) => e.diagId !== diagId));
        }, 8000);
        timersRef.current.add(tid);
      } catch {
        /* ignore invalid JSON */
      }
    };
  });

  useEffect(() => {
    const Original = window.WebSocket;
    const W = createRewardDiagWebSocketConstructor(Original, forwardMessageRef);
    window.WebSocket = W;
    const timerSet = timersRef.current;

    return () => {
      window.WebSocket = Original;
      for (const t of [...timerSet]) {
        clearTimeout(t);
      }
      timerSet.clear();
    };
  }, []);

  useEffect(() => {
    const onPush = (e: Event) => {
      const ce = e as CustomEvent<RewardDiagEvent>;
      const d = ce.detail;
      if (
        !d ||
        (d.type !== "reward" &&
          d.type !== "progression" &&
          d.type !== "progression_end")
      ) {
        return;
      }
      const diagId = createBrowserRequestId();
      const entry: RewardDiagQueued = {
        diagId,
        timestamp: typeof d.timestamp === "number" ? d.timestamp : Date.now(),
        type: d.type,
        payload:
          d.payload && typeof d.payload === "object"
            ? (d.payload as Record<string, unknown>)
            : {},
      };
      setEvents((prev) => [entry, ...prev].slice(0, 20));
      const tid = setTimeout(() => {
        timersRef.current.delete(tid);
        setEvents((prev) => prev.filter((x) => x.diagId !== diagId));
      }, 8000);
      timersRef.current.add(tid);
    };
    window.addEventListener("sunny-reward-diag-push", onPush);
    return () => window.removeEventListener("sunny-reward-diag-push", onPush);
  }, []);

  return <RewardDiagOverlay events={events} />;
}

const diagMapPanelEnabled =
  import.meta.env.VITE_ADVENTURE_MAP === "true" &&
  import.meta.env.VITE_DIAG_CHILD_ID?.trim().toLowerCase() === "creator";

function companionCommandDedupeKey(c: CompanionCommand): string {
  return `${c.timestamp}|${c.childId.trim().toLowerCase()}|${c.type}|${JSON.stringify(c.payload)}`;
}

function mergeCompanionCommands(
  voice: CompanionCommand[],
  map: CompanionCommand[],
): CompanionCommand[] {
  const seen = new Set<string>();
  const out: CompanionCommand[] = [];
  for (const p of [...voice, ...map]) {
    const k = companionCommandDedupeKey(p);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  out.sort((a, b) => a.timestamp - b.timestamp);
  return out;
}

function plannerActivityTitle(node: NodeConfig): string {
  return node.title?.trim() || node.type
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function normalizeAccuracy(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return value > 1 ? value / 100 : value;
}

function plannerOutcomeFromResult(result: Record<string, unknown>): PostActivityOutcome {
  return {
    completed: result.completed !== false,
    accuracy: normalizeAccuracy(result.accuracy),
    activePlayTimeMs:
      typeof result.timeSpent_ms === "number"
        ? result.timeSpent_ms
        : typeof result.timeSurvivedMs === "number"
          ? result.timeSurvivedMs
          : undefined,
    frustrationScore:
      typeof result.frustrationScore === "number"
        ? result.frustrationScore
        : result.completed === false
          ? 0.7
          : 0.1,
    demoRequested: typeof result.demoRequested === "boolean" ? result.demoRequested : undefined,
    demoReplayCount: typeof result.demoReplayCount === "number" ? result.demoReplayCount : undefined,
    timeToFirstValidActionMs: typeof result.timeToFirstValidActionMs === "number" ? result.timeToFirstValidActionMs : undefined,
    invalidActionCount: typeof result.invalidActionCount === "number" ? result.invalidActionCount : undefined,
    soundMuted: typeof result.soundMuted === "boolean" ? result.soundMuted : undefined,
  };
}

function plannerStatsFromResult(result: Record<string, unknown>): Array<{ label: string; value: string | number }> {
  const stats: Array<{ label: string; value: string | number }> = [];
  const accuracy = normalizeAccuracy(result.accuracy);
  if (accuracy != null) stats.push({ label: "accuracy", value: `${Math.round(accuracy * 100)}%` });
  const attempted =
    typeof result.wordsAttempted === "number"
      ? result.wordsAttempted
      : Array.isArray(result.targetResults)
        ? result.targetResults.length
        : undefined;
  if (attempted != null) stats.push({ label: "attempts", value: attempted });
  const time =
    typeof result.timeSpent_ms === "number"
      ? result.timeSpent_ms
      : typeof result.timeSurvivedMs === "number"
        ? result.timeSurvivedMs
        : undefined;
  if (time != null) stats.push({ label: "time", value: `${Math.round(time / 1000)}s` });
  return stats;
}

function choiceOutcomeFromOverlay(outcome: PostActivityOutcome): PostActivityChoiceOutcome {
  return {
    completed: outcome.completed,
    ...(typeof outcome.decisionStartedAtMs === "number"
      ? { timeToChoose_ms: Math.max(0, Date.now() - outcome.decisionStartedAtMs) }
      : {}),
    ...(typeof outcome.accuracy === "number" ? { accuracy: outcome.accuracy } : {}),
    ...(typeof outcome.activePlayTimeMs === "number"
      ? { activePlayTime_ms: outcome.activePlayTimeMs }
      : {}),
    ...(typeof outcome.frustrationScore === "number"
      ? { frustrationScore: outcome.frustrationScore }
      : {}),
    ...(typeof outcome.demoRequested === "boolean" ? { demoRequested: outcome.demoRequested } : {}),
    ...(typeof outcome.demoReplayCount === "number" ? { demoReplayCount: outcome.demoReplayCount } : {}),
    ...(typeof outcome.timeToFirstValidActionMs === "number" ? { timeToFirstValidActionMs: outcome.timeToFirstValidActionMs } : {}),
    ...(typeof outcome.invalidActionCount === "number" ? { invalidActionCount: outcome.invalidActionCount } : {}),
    ...(typeof outcome.soundMuted === "boolean" ? { soundMuted: outcome.soundMuted } : {}),
  };
}

function App() {
  const adventureGameIframeRef = useRef<HTMLIFrameElement | null>(null);
  const discoveryCompletionCoordinatorRef = useRef(new DiscoveryAcademicCompletionCoordinator());
  const theaterLoadingEnabled = shouldUseSessionLoadingOverlay();
  const gateCompanionAudioUntilCurtainRef = useRef(false);
  const {
    state,
    startSession,
    followSessionHomework,
    bargeIn,
    endSession,
    resetToPicker,
    sendCanvasDone,
    submitWorksheetAnswer,
    handleOverlayFieldChange,
    sendMessage,
    micMuted,
    toggleMicMute,
    holdMic,
    companionSpeechMuted,
    toggleCompanionSpeechMute,
    registerMapNodeType,
    companionEvents: voiceCompanionEvents,
    companionCommands: voiceCompanionCommands,
    analyserNodeRef,
    releaseCompanionAudioPlayback,
    setCompanionPresence,
    reportScreen,
  } = useSession({
    adventureGameIframeRef,
    gateCompanionAudioUntilCurtainRef,
  });

  const [profileCompanion, setProfileCompanion] = useState<CompanionConfig | null>(
    null,
  );
  const [profileAvatarImagePath, setProfileAvatarImagePath] = useState<string | null>(
    null,
  );
  const [profileTamagotchi, setProfileTamagotchi] = useState<TamagotchiState | null>(
    null,
  );
  const [profileCompanionCare, setProfileCompanionCare] =
    useState<CompanionCareView | null>(null);
  /** False until `/api/profile` completes for `activeProfileChildId` — avoids flashing DEFAULT care meters. */
  const [tamagotchProfileReady, setTamagotchProfileReady] = useState(false);
  const [profileCompanionCurrency, setProfileCompanionCurrency] = useState(0);
  const [profileReloadNonce, setProfileReloadNonce] = useState(0);
  const [profileWordRadar, setProfileWordRadar] = useState<{
    showTimer: boolean;
    timerSeconds?: number;
    showKeyboard: boolean;
    personalBests: Record<string, number>;
    inputMode: "whole-word" | "letter-by-letter" | "keyboard";
  } | null>(null);
  const [profileDyslexiaMode, setProfileDyslexiaMode] = useState(false);
  const [wordRadarDiagOpen, setWordRadarDiagOpen] = useState(false);
  const [diagWordleUrl, setDiagWordleUrl] = useState<string | null>(null);
  const [diagWheelUrl, setDiagWheelUrl] = useState<string | null>(null);
  const [diagFlowGameOpen, setDiagFlowGameOpen] = useState<
    "reading" | "pronunciation" | "word-radar" | "wordle" | "wheel-of-fortune" | null
  >(null);
  const [pendingDiagFlowGame, setPendingDiagFlowGame] = useState<
    "reading" | "pronunciation" | "word-radar" | "wordle" | "wheel-of-fortune" | null
  >(null);
  const [diagGameRestartRequested, setDiagGameRestartRequested] = useState(false);
  const lastDiagLaunchEventRef = useRef<string | null>(null);
  const [diagCompanionCommands, setDiagCompanionCommands] = useState<
    CompanionCommand[]
  >([]);
  const [plannerBoardLaunch, setPlannerBoardLaunch] = useState<{
    node: NodeConfig;
    iframeUrl: string | null;
    replayNonce: number;
    completionId: string;
    launchedAt: number;
  } | null>(null);
  // Beating the Boss drops loot: the saved server roll, shown once per completion reply.
  const [bossDrop, setBossDrop] = useState<{ tier: "common" | "rare" | "epic" | "legendary"; coins: number } | null>(null);
  const [nodeChest, setNodeChest] = useState<ServerNodeChest | null>(null);
  // Her creatures (owner, 2026-11-08): an encounter the Planner placed, her den, and the sidekick by Elli.
  const [creatureEncounter, setCreatureEncounter] = useState<PendingCreatureEncounter | null>(null);
  const [creatureSnapshot, setCreatureSnapshot] = useState<CreatureSnapshot | null>(null);
  const [petFarmOpen, setPetFarmOpen] = useState(false);
  const [sidekickCheer, setSidekickCheer] = useState(0);
  const [postActivityEngagement, setPostActivityEngagement] = useState<{
    node: NodeConfig;
    outcome: PostActivityOutcome;
    title: string;
    stats: Array<{ label: string; value: string | number }>;
    canTryHarder: boolean;
    coinAward?: { amount: number; balance: number };
  } | null>(null);
  // The chest belongs to one finished stop's panel and leaves with it.
  useEffect(() => { if (!postActivityEngagement) setNodeChest(null); }, [postActivityEngagement]);
  const [locallyCompletedPlannerNodeIds, setLocallyCompletedPlannerNodeIds] = useState<string[]>([]);
  const [generatedMathSoundMuted, setGeneratedMathSoundMuted] = useState(false);
  const plannerBoardIframeCompletionKeyRef = useRef<string | null>(null);
  // The saved completion per launch; her later tries are saved only after it (BUGS.md 2026-11-10 evening).
  const plannerBoardCompletionWriteRef = useRef<{ key: string; written: Promise<unknown> } | null>(null);
  const pendingPlannerBoardLaunchRef = useRef<{node:NodeConfig;replayNonce:number}|null>(null);
  // A reward break (2026-11-10): a round ending restarts the game; the arcade clock owns the end of the break.
  const [rewardBreakRound, setRewardBreakRound] = useState(0);
  const rewardBreakLastRoundRef = useRef<Record<string, unknown> | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [homeworkFinishedForNow, setHomeworkFinishedForNow] = useState(false);
  const homeworkSessionFinished = homeworkFinishedForNow || state.phase === "ended";
  const homeworkSessionFinishedRef = useRef(homeworkSessionFinished);
  homeworkSessionFinishedRef.current = homeworkSessionFinished;
  useEffect(() => {
    if (!homeworkSessionFinished) return;
    console.log(" 🎮 [homework-session] [activity-overlay] [retired] session_finished");
    setPlannerBoardLaunch(null);
    pendingPlannerBoardLaunchRef.current = null;
    plannerBoardIframeCompletionKeyRef.current = null;
    setPostActivityEngagement(null);
  }, [homeworkSessionFinished]);
  const [discoveryCompletionHandoff, setDiscoveryCompletionHandoff] = useState<
    "preview-complete" | "targeted-planning" | null
  >(null);
  const [selectedChildName, setSelectedChildName] = useState<string | null>(null);
  // Her subject doors (2026-12-01): the hallway is on screen, and whether her companion stands in it (3D).
  const [orbCompanionInScene, setOrbCompanionInScene] = useState(false);
  const [subjectHallway, setSubjectHallway] = useState<{ shown: boolean }>({ shown: false });
  const handleSubjectHallwayChange = useCallback((shown: boolean) => {
    setSubjectHallway((prev) => (prev.shown === shown ? prev : { shown }));
  }, []);
  const [loadingSafetyReleased, setLoadingSafetyReleased] = useState(false);
  const autoStartedAdventureVoiceRef = useRef<string | null>(null);

  useEffect(() => {
    if (mapPreviewMode || parentPreviewActive) return;
    const flushSavedChoiceEvents = () => {
      void flushAdventureBoardChoiceEventOutbox().then((result) => {
        if (result.delivered > 0 || result.remaining > 0) {
          console.log(
            ` 🎮 [choice-event] [outbox-flush] delivered=${result.delivered} remaining=${result.remaining}`,
          );
        }
      }).catch((error: unknown) => {
        console.warn(" 🎮 [choice-event] [outbox-flush-failed]", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    };
    flushSavedChoiceEvents();
    window.addEventListener("online", flushSavedChoiceEvents);
    return () => window.removeEventListener("online", flushSavedChoiceEvents);
  }, []);

  const {
    adventureChildId,
    setAdventureChildId,
    activeNodeScreen,
    karaokeReadingActive,
    companionMuted,
    activeProfileChildId,
  } = useAdventureState(state, adventureMapEnabled);

  gateCompanionAudioUntilCurtainRef.current =
    theaterLoadingEnabled && Boolean(adventureChildId);

  const effectiveCompanion = activeProfileChildId ? profileCompanion : null;

  const activeProfileIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeProfileIdRef.current = activeProfileChildId ?? null;
  }, [activeProfileChildId]);

  const plannerBoardRuntimeRequested =
    adventureMapEnabled &&
    runtimeConfig.subject === "homework" &&
    Boolean(adventureChildId);
  // Homework is a board product surface. Keep the legacy voice canvas for
  // other subjects, but never let homework silently fall through to it.
  const homeworkBoardMode = runtimeConfig.subject === "homework";

  const handleKioskIdle = useCallback(() => {
    console.log(" 🎮 [kiosk-idle] [session-ended] inactivity=30m");
    if (state.phase === "active" || state.phase === "connecting") {
      endSession();
    }
  }, [endSession, state.phase]);

  const { resting: kioskResting } = useKioskIdleRest({
    enabled:
      homeworkBoardMode &&
      Boolean(adventureChildId) &&
      runtimeConfig.previewMode === "off" &&
      (runtimeConfig.sessionMode === "real" ||
        runtimeConfig.sessionMode === "as-child"),
    timeoutMs: KIOSK_IDLE_TIMEOUT_MS,
    activitySignal: state.interimTranscript,
    onIdle: handleKioskIdle,
  });

  /** Tamagotchi quips are suppressed on the adventure map — companion speaks via voice only. */
  const companionBubbleText = useMemo(() => {
    if (!adventureChildId) return null;
    if (adventureMapEnabled) return null;
    if (!tamagotchProfileReady) return null;
    const t = profileTamagotchi ?? DEFAULT_TAMAGOTCHI;
    return getTamagotchiSpeechBubble(getTamagotchiPersonality(t, false));
  }, [
    adventureChildId,
    adventureMapEnabled,
    profileTamagotchi,
    tamagotchProfileReady,
  ]);

  const plannerBoardPacketState = useChildExperiencePacket(
    adventureChildId,
    plannerBoardRuntimeRequested,
  );
  const { refreshPacket: refreshPlannerBoardPacket, loadPacket: loadPlannerBoardPacket } = plannerBoardPacketState;
  // Every game sound follows her chart's sensory sheet (BUGS.md 2026-11-08, I4).
  const plannerBoardSensory = plannerBoardPacketState.packet?.childChart.sensory;
  useEffect(() => setGameSfxSensory(plannerBoardSensory), [plannerBoardSensory]);
  const plannerBoardPacket =
    plannerBoardPacketState.packet?.activeSessionPlan?.adventureBoard
      ? plannerBoardPacketState.packet
      : null;

  // Her creatures: read from the server; the bond fade runs once when her session starts (never mid-homework).
  // Reading needs only her board; the bond check (a write) waits until her session is really running:
  // choosing a child whose session then fails must write nothing (homeworkEntryBrowser, 2026-11-08).
  const creatureBoardReady = Boolean(adventureChildId && plannerBoardPacket);
  const creatureSessionLive = creatureBoardReady && state.phase === "active";
  const creatureSessionStartedRef = useRef<string | null>(null);
  // Contract 55: read again whenever a door's light changes. Her farm waits for her lit tutor doors, never for one she cannot open: dark for this session, or no hallway to reach it from.
  const [mathLight, setMathLight] = useState<DoorLightNow>("off"), [spellingLight, setSpellingLight] = useState<DoorLightNow>("off"), [japaneseLight, setJapaneseLight] = useState<DoorLightNow>("none"), [farmCalls, setFarmCalls] = useState(0);
  const noDoors = !hasHallwayDoors(plannerBoardPacket?.subjects ?? []);
  const refreshCreatures = useCallback(() => {
    if (!adventureChildId) return;
    fetchCreatures(adventureChildId, [...(noDoors || mathLight === "dark" ? ["math"] : []), ...(noDoors || spellingLight === "dark" ? ["spelling"] : []), ...(noDoors || japaneseLight === "dark" ? ["japanese"] : [])])
      .then((snapshot) => { if (snapshot) setCreatureSnapshot(snapshot); })
      .catch((error: unknown) => console.error(" 🎮 [creatures] [snapshot] [failed]", error));
  }, [adventureChildId, noDoors, mathLight, spellingLight, japaneseLight]);
  const farmClosedTap = useCallback(() => { setFarmCalls((calls) => calls + 1); refreshCreatures(); }, [refreshCreatures]);
  useEffect(() => {
    if (!adventureChildId || !creatureBoardReady) return;
    if (!creatureSessionLive || creatureSessionStartedRef.current === adventureChildId) {
      refreshCreatures();
      return;
    }
    creatureSessionStartedRef.current = adventureChildId;
    startCreatureSession(adventureChildId)
      .then((result) => console.log(` 🎮 [creatures] [session-start] [done] ranAway=${result.ranAwayId ?? "none"}`))
      .catch((error: unknown) => console.error(" 🎮 [creatures] [session-start] [failed]", error))
      .finally(refreshCreatures);
  }, [adventureChildId, creatureBoardReady, creatureSessionLive, refreshCreatures]);
  // The sidekick cheers each time her correct streak grows.
  const lastCorrectStreakRef = useRef(0);
  useEffect(() => {
    if (state.correctStreak > lastCorrectStreakRef.current) setSidekickCheer((count) => count + 1);
    lastCorrectStreakRef.current = state.correctStreak;
  }, [state.correctStreak]);
  const homeworkVoiceStart = useMemo(
    () => resolveHomeworkVoiceSessionStart(
      plannerBoardPacket,
      plannerBoardPacketState.loading,
    ),
    [plannerBoardPacket, plannerBoardPacketState.loading],
  );

  useEffect(() => {
    if (!adventureMapEnabled || !adventureChildId) {
      autoStartedAdventureVoiceRef.current = null;
      return;
    }
    if (!homeworkVoiceStart) return;
    if (homeworkVoiceStart.childId !== adventureChildId.trim().toLowerCase()) return;
    const autostart = resolveHomeworkVoiceAutostart({
      previousScope: autoStartedAdventureVoiceRef.current,
      childId: homeworkVoiceStart.childId,
      homeworkId: homeworkVoiceStart.homeworkId,
      phase: state.phase,
    });
    if (!autostart.shouldStart) return;
    autoStartedAdventureVoiceRef.current = autostart.scope;
    const childName = childNameFromId(homeworkVoiceStart.childId);
    setSelectedChildName(childName);
    startSession(childName, { homeworkId: homeworkVoiceStart.homeworkId });
  }, [
    adventureChildId,
    adventureMapEnabled,
    homeworkVoiceStart,
    startSession,
    state.phase,
  ]);
  // Her door choice moved the plan to another homework: a voice reconnect must ask for that one (2026-12-07).
  useEffect(() => {
    if (!homeworkVoiceStart || homeworkVoiceStart.childId !== adventureChildId?.trim().toLowerCase()) return;
    followSessionHomework(homeworkVoiceStart.homeworkId);
  }, [adventureChildId, followSessionHomework, homeworkVoiceStart]);
  const plannerBoardSessionScope = resolvePlannerBoardSessionScope(
    adventureChildId,
    plannerBoardPacket?.activeSessionPlan?.activeHomeworkId,
  );
  const directDiscoveryMode = isDirectDiscoveryPacket(plannerBoardPacket);
  const probeBoardMode = isProbeBoardPacket(plannerBoardPacket);
  const effectiveDiscoveryCompletionHandoff = resolvePersistedDiscoveryHandoff(
    discoveryCompletionHandoff,
    plannerBoardPacket?.childChart.learningCycle?.lifecycle,
  );
  const directDiscoveryLaunchNode = useMemo(
    () => resolveDirectDiscoveryLaunchNode(plannerBoardPacket),
    [plannerBoardPacket],
  );
  const homeworkBoardUnavailable =
    plannerBoardRuntimeRequested &&
    !plannerBoardPacketState.loading &&
    !plannerBoardPacket;
  const plannerBoardRuntimeActive =
    plannerBoardRuntimeRequested &&
    (plannerBoardPacketState.loading || Boolean(plannerBoardPacket));
  const targetedBoardHeldForPreparation = shouldHoldTargetedBoardForPreparation(plannerBoardPacket);
  const { finishedBoardId, clearFinishedBoard } = useFinishedBoard(plannerBoardPacket);
  const targetedMathGenerationPending = hasPendingLearningGeneration(plannerBoardPacket, effectiveDiscoveryCompletionHandoff === "targeted-planning")
    || targetedBoardHeldForPreparation;
  const preparationSurfaceInput = { packet: plannerBoardPacket, directDiscoveryMode, handoff: effectiveDiscoveryCompletionHandoff, held: targetedBoardHeldForPreparation, preview: parentPreviewActive };
  const generationProgress = useAdaptiveMathGenerationRefresh({
    childId: adventureChildId,
    homeworkId: plannerBoardPacket?.activeSessionPlan?.activeHomeworkId,
    enabled: watchForNextBoard(targetedMathGenerationPending, finishedBoardId) && !parentPreviewActive && !homeworkSessionFinished,
    intervalMs: resolvePreparationSurface(preparationSurfaceInput) ? 10_000 : undefined,
    onStatusChanged: refreshPlannerBoardPacket,
    keepPollingWhilePublished: hasUnbuiltActivity(plannerBoardPacket),
    holdUntilPublished: !parentPreviewActive && !homeworkSessionFinished,
  });
  // Whether the board is ready is the server's publication fact, not a guess from portal locks.
  const preparationSurface = resolvePreparationSurface({ ...preparationSurfaceInput, published: isPublishedStatus(generationProgress.status) });
  const finishHomeworkSession = useCallback(() => {
    setHomeworkFinishedForNow(true);
    setPlannerBoardLaunch(null);
    endSession();
    console.log(" 🎮 [homework-session] [finish-for-now] [resting]");
  }, [endSession]);
  // One level up (WayBack.tsx). A first check is her whole subject, so up from it is her doors, or the picker with none.
  const { switching: switchingChild, switchChild } = useSwitchChild({ childId: adventureChildId, phase: state.phase, endSession });
  const [homeAsked, setHomeAsked] = useState(0);
  const behindDoors = hasHallwayDoors(plannerBoardPacket?.subjects ?? []);
  const leaveFirstCheck = useCallback(() => { if (behindDoors) setHomeAsked((count) => count + 1); else switchChild(); }, [behindDoors, switchChild]);
  const wayUp = behindDoors
    ? <WayBack label="back to my doors" onBack={leaveFirstCheck} zIndex={9100} />
    : <WayBack label="who is playing" picture="faces" onBack={switchChild} zIndex={9100} />;
  const preparation = useAppAdventurePreparation({
    surface: preparationSurface, packet: plannerBoardPacket, childId: adventureChildId,
    homeworkId: plannerBoardPacket?.activeSessionPlan?.activeHomeworkId, finishedBoardId: plannerBoardLaunch ? null : finishedBoardId, status: generationProgress.status,
    finished: homeworkSessionFinished, checkNow: generationProgress.checkNow, onFinish: finishHomeworkSession, sendMessage,
    onReveal: () => { if (finishedBoardId) { clearFinishedBoard(); void refreshPlannerBoardPacket(); } },
    onRefresh: () => { void refreshPlannerBoardPacket(); },
  });
  // While it is up, only the preparation UI and Elli's portrait show.
  const preparationScreenActive = preparation.screen != null;
  // One report of what the child sees, from the same decisions that render it: Elli's only screen source.
  const discoveryChapterEnd = directDiscoveryMode && Boolean(effectiveDiscoveryCompletionHandoff);
  const companionLook = useCompanionLookShown();
  // Her subject doors (2026-12-01): stops done on this board, the home door on her board, her door moments, her mouth.
  const plannerBoardCompletedStops = (plannerBoardPacket?.activeSessionPlan?.adventureBoard?.nodes ?? [])
    .filter((node) => node.state === "completed" || locallyCompletedPlannerNodeIds.includes(node.id)).length;
  // REL-03: her doors read what is drawn (an open game, a waiting screen), never leftover game state; the house button is
  // on every waiting screen, and the companion's screen report says so.
  const [onDoorTrip, setOnDoorTrip] = useState(false);
  const doorClaim = useRef<DoorClaim>(null);
  const [firstTutorScreen, setTutorScreen] = useState<TutorScreen | null>(null), [spellingTutorScreen, setSpellingTutorScreen] = useState<TutorScreen | null>(null);
  // Her Japanese door (docs/tickets/japanese-track/PLAN.md): null for a child who does not learn it, and then nothing here changes.
  const [japaneseTutorScreen, setJapaneseTutorScreen] = useState<TutorScreen | null>(null), [japaneseDoor, setJapaneseDoor] = useState<{ open: boolean } | null>(null);
  const [mysteryOpen, setMysteryOpen] = useState(false), [japaneseCalls, setJapaneseCalls] = useState(0);
  const japaneseGate = useMemo(() => japaneseDoor && { open: japaneseDoor.open, onTap: () => japaneseDoor.open ? setMysteryOpen(true) : setJapaneseCalls((calls) => calls + 1) }, [japaneseDoor]);
  const [doorPlaces, setDoorPlaces] = useState<DoorPlaces>({}), tutorPlace = (domain: DoorDomain) => japaneseDoor ? doorPlaces[domain] : undefined;
  const tutorScreen = bothTutorScreens(firstTutorScreen, spellingTutorScreen, japaneseTutorScreen);
  const subjectDoorState = subjectDoorFlags({
    subjects: plannerBoardPacket?.subjects ?? [], launch: plannerBoardLaunch, postActivity: postActivityEngagement, finished: homeworkSessionFinished,
    directDiscovery: directDiscoveryMode, preparationScreen: preparation.screen != null, boardHeld: targetedBoardHeldForPreparation,
  });
  const subjectHomeDoorShown = Boolean(plannerBoardPacket) && !subjectHallway.shown && subjectDoorState.houseButton;
  const sendSubjectDoorEvent = useCallback((payload: SubjectDoorEvent) => {
    sendMessage("game_event", { event: { type: "subject_door", payload } });
  }, [sendMessage]);
  const mouthBufferRef = useRef<Uint8Array<ArrayBuffer> | undefined>(undefined);
  const subjectHallwayMouthLevel = useCallback(() => {
    const node = analyserNodeRef.current;
    if (node && mouthBufferRef.current?.length !== node.fftSize) mouthBufferRef.current = new Uint8Array(node.fftSize);
    return analyserLevel(node, mouthBufferRef.current);
  }, [analyserNodeRef]);
  // At her doors her companion stands with her and hears her without being called; back on the board she rests as before.
  const hallwayPresenceRef = useRef(false);
  const voiceSessionActive = state.phase === "active";
  useEffect(() => {
    if (subjectHallway.shown && voiceSessionActive) { hallwayPresenceRef.current = true; setCompanionPresence("summoned"); }
    else if (!subjectHallway.shown && hallwayPresenceRef.current) { hallwayPresenceRef.current = false; setCompanionPresence("collapsed"); }
  }, [subjectHallway.shown, voiceSessionActive, setCompanionPresence]);
  // DOOR-01: the portrait is not rendered while her doors are shown; say so each time the doors take it or give it back.
  const portraitAtDoorsRef = useRef(false);
  useEffect(() => {
    if (subjectHallway.shown === portraitAtDoorsRef.current) return;
    portraitAtDoorsRef.current = subjectHallway.shown;
    if (subjectHallway.shown) console.log(` 🎮 [companion-portrait] [hidden] [subject-doors] child=${activeProfileChildId ?? "none"}`);
    else console.log(` 🎮 [companion-portrait] [mounted] [doors-gone] child=${activeProfileChildId ?? "none"}`);
  }, [subjectHallway.shown, activeProfileChildId]);
  // TUTOR-04: on the road to her prize her companion sits in the corner as a quiet proctor; at her doors, and while she works, there is no portrait.
  const tutorRoad = tutorScreen?.stage === "curtain";
  // Work she just finished may have earned a book, or put out the last light her farm waits for: read it again whenever her doors come, go or change.
  useEffect(() => { if (creatureBoardReady && tutorScreen?.stage !== "check") refreshCreatures(); }, [subjectHallway.shown, tutorScreen?.stage, creatureBoardReady, refreshCreatures]);
  const screenReportKey = JSON.stringify(kioskScreenReport({
    packet: plannerBoardPacket,
    packetLoading: plannerBoardPacketState.loading,
    sessionReady,
    directDiscovery: directDiscoveryMode && !discoveryChapterEnd,
    waiting: preparation.waiting,
    heldStatusShown: !preparation.screen && (discoveryChapterEnd || (!directDiscoveryMode && targetedBoardHeldForPreparation)),
    launch: plannerBoardLaunch ? { nodeId: plannerBoardLaunch.node.id, title: plannerBoardLaunch.node.title } : null,
    finished: homeworkSessionFinished,
    companionLook,
    hallway: subjectHallway.shown,
    farm: petFarmOpen && !homeworkSessionFinished,
    mystery: mysteryOpen && !homeworkSessionFinished,
    homeDoor: subjectHomeDoorShown,
    tutor: tutorScreen,
    homeworkBoard: homeworkBoardMode,
  }));
  // One screen record in every mode (12/19 lab invariant): the tutor door's stages included.
  useEffect(() => { reportScreen(JSON.parse(screenReportKey)); }, [screenReportKey, reportScreen]);

  const [vrrCelebrateEvent, setVrrCelebrateEvent] =
    useState<CompanionEventPayload | null>(null);

  useEffect(() => {
    if (!vrrCelebrateEvent) return;
    const id = window.setTimeout(() => setVrrCelebrateEvent(null), 8000);
    return () => window.clearTimeout(id);
  }, [vrrCelebrateEvent]);

  const lastSessionCompleteTsRef = useRef<number | null>(null);

  const mapReady = homeworkBoardMode
    ? Boolean(plannerBoardPacket) && (directDiscoveryMode || probeBoardMode || !targetedBoardHeldForPreparation)
    : !adventureChildId || !plannerBoardRuntimeRequested || plannerBoardRuntimeActive;
  const voiceReady =
    !adventureChildId ||
    !theaterLoadingEnabled ||
    sessionVoiceReady({bootReady:state.sessionBootReady,firstAudio:state.firstAudioChunkReceived,wakeOnly:homeworkBoardMode && (directDiscoveryMode || runtimeConfig.homeworkDomain === "math" || plannerBoardPacket?.activeSessionPlan?.domain === "math")});
  const profileReady = !activeProfileChildId || profileCompanion !== null;
  const themeImageUrls = [profileAvatarImagePath];
  const imagesReady = usePreloadedImages(
    themeImageUrls,
    theaterLoadingEnabled && !!adventureChildId && mapReady && profileReady,
  );
  const loadingAssetsReady =
    !adventureChildId || !theaterLoadingEnabled || (profileReady && imagesReady);

  useEffect(() => {
    setSessionReady(false);
    setLoadingSafetyReleased(false);
  }, [adventureChildId]);

  const handleMapLoadingCurtainOpen = useCallback(() => {
    setSessionReady(true);
    releaseCompanionAudioPlayback();
  }, [releaseCompanionAudioPlayback]);

  useEffect(() => {
    if (sessionReady) return;
    if (adventureMapEnabled && adventureChildId && theaterLoadingEnabled) {
      return;
    }
    if (mapReady && ((voiceReady && loadingAssetsReady) || loadingSafetyReleased)) {
      setSessionReady(true);
      releaseCompanionAudioPlayback();
      console.log(" 🎮 [loading-screen] curtain lift ready", {
        safetyReleased: loadingSafetyReleased,
      });
    }
  }, [
    adventureChildId,
    adventureMapEnabled,
    loadingAssetsReady,
    loadingSafetyReleased,
    mapReady,
    releaseCompanionAudioPlayback,
    sessionReady,
    theaterLoadingEnabled,
    voiceReady,
  ]);

  const activeVoiceGameNodeType =
    diagFlowGameOpen === "reading"
      ? "karaoke"
      : diagFlowGameOpen === "wordle"
        ? null
        : diagFlowGameOpen ?? plannerBoardLaunch?.node.type ?? null;

  useEffect(() => {
    registerMapNodeType(activeVoiceGameNodeType);
  }, [
    activeVoiceGameNodeType,
    plannerBoardLaunch?.node.id,
    registerMapNodeType,
  ]);

  useEffect(() => {
    if (
      state.phase !== "active" ||
      (diagFlowGameOpen !== "wordle" && diagFlowGameOpen !== "wheel-of-fortune")
    ) {
      lastDiagLaunchEventRef.current = null;
      return;
    }
    const game =
      diagFlowGameOpen === "wheel-of-fortune" ? "Wheel of Fortune" : "Wordle";
    const currentWord =
      diagFlowGameOpen === "wheel-of-fortune" ? "inventor" : "farmer";
    const key = `${diagFlowGameOpen}:${currentWord}:${state.phase}`;
    if (lastDiagLaunchEventRef.current === key) return;
    lastDiagLaunchEventRef.current = key;
    sendMessage("game_event", {
      event: {
        type: "game_state_update",
        version: "1.0",
        payload: {
          game,
          phase: "launched",
          currentWord,
          progress: `${game} diagnostic launched.`,
          childId: "creator",
        },
      },
    });
  }, [diagFlowGameOpen, sendMessage, state.phase]);

  const startDiagGameMicSession = useCallback(() => {
    startSession("creator", {
      diagKiosk: true,
      silentTts: true,
      sttOnly: true,
    });
  }, [startSession]);

  const openDiagFlowGame = useCallback(
    (mode: "reading" | "pronunciation" | "word-radar" | "wordle" | "wheel-of-fortune") => {
      setDiagFlowGameOpen(mode);
      setWordRadarDiagOpen(mode === "word-radar");
      setPendingDiagFlowGame(mode);
      if (mode === "wordle") {
        const cid = (
          activeProfileChildId ??
          adventureChildId ??
          "creator"
        ).toLowerCase();
        const comp = effectiveCompanion?.companionId ?? "elli";
        const action = buildNodeLaunchAction(
          {
            id: "diag-wordle-app",
            type: "wordle",
            words: ["farmer"],
            difficulty: 2,
          },
          {
            childId: cid,
            companion: comp,
            isDiagMode: true,
            /** Live _contract.js bridge so game_state_update reaches the voice session (not preview=free). */
            iframePreviewParam: "go-live",
          },
        );
        if (action.kind === "iframe") {
          setDiagWordleUrl(action.url);
        } else {
          setDiagWordleUrl(null);
        }
      } else if (mode === "wheel-of-fortune") {
        const cid = (
          activeProfileChildId ??
          adventureChildId ??
          "creator"
        ).toLowerCase();
        const comp = effectiveCompanion?.companionId ?? "elli";
        const action = buildNodeLaunchAction(
          {
            id: "diag-wof-app",
            type: "wheel-of-fortune",
            words: ["inventor"],
            difficulty: 2,
          },
          {
            childId: cid,
            companion: comp,
            isDiagMode: true,
            /** Live _contract.js bridge so game_state_update reaches the voice session (not preview=free). */
            iframePreviewParam: "go-live",
            companionCurrency: profileCompanionCurrency,
          },
        );
        if (action.kind === "iframe") {
          setDiagWheelUrl(action.url);
        } else {
          setDiagWheelUrl(null);
        }
      } else {
        setDiagWordleUrl(null);
        setDiagWheelUrl(null);
      }
      if (state.phase === "active" && state.diagGameSessionReady) {
        setPendingDiagFlowGame(null);
        return;
      }
      if (state.phase === "active") {
        setDiagGameRestartRequested(true);
        endSession();
        return;
      }
      if (state.phase !== "connecting") {
        if (mode === "wheel-of-fortune") {
          startSession("creator", {
            diagKiosk: true,
            silentTts: false,
            sttOnly: false,
          });
        } else {
          startDiagGameMicSession();
        }
      }
    },
    [
      activeProfileChildId,
      adventureChildId,
      effectiveCompanion?.companionId,
      profileCompanionCurrency,
      endSession,
      startDiagGameMicSession,
      startSession,
      state.diagGameSessionReady,
      state.phase,
    ],
  );

  useEffect(() => {
    if (!pendingDiagFlowGame || !diagGameRestartRequested) return;
    if (state.phase === "active" || state.phase === "connecting") return;
    setDiagGameRestartRequested(false);
    startDiagGameMicSession();
  }, [
    diagGameRestartRequested,
    pendingDiagFlowGame,
    startDiagGameMicSession,
    state.phase,
  ]);

  useEffect(() => {
    if (!pendingDiagFlowGame) return;
    if (state.phase !== "active" || !state.diagGameSessionReady) return;
    setPendingDiagFlowGame(null);
  }, [pendingDiagFlowGame, state.diagGameSessionReady, state.phase]);

  const closeDiagFlowGame = useCallback(() => {
    setDiagFlowGameOpen(null);
    setWordRadarDiagOpen(false);
    setDiagWordleUrl(null);
    setDiagWheelUrl(null);
    setPendingDiagFlowGame(null);
    setDiagGameRestartRequested(false);
  }, []);

  const closePlannerBoardLaunch = useCallback(() => {
    if (plannerBoardLaunch) sendMessage("game_event", {event:{type:"game_state_update",version:"1.0",payload:{
      phase: "closed", boardState: "map", nodeId: plannerBoardLaunch.node.id, launchToken: plannerBoardLaunch.completionId,
    }}});
    pendingPlannerBoardLaunchRef.current = null;
    setPlannerBoardLaunch(null);
    setPostActivityEngagement(null);
    plannerBoardIframeCompletionKeyRef.current = null;
    setCompanionPresence("collapsed");
  }, [plannerBoardLaunch, sendMessage, setCompanionPresence]);

  // Her companion hears each bonus moment as facts and reacts in her own words (docs/tickets/bonus-node-ticket.md).
  const onBonusCompanion = useCallback((payload: Record<string, unknown>) => {
    sendMessage("game_event", { event: { type: "bonus_event", payload } });
  }, [sendMessage]);

  useEffect(() => {
    setPlannerBoardLaunch(null);
    plannerBoardIframeCompletionKeyRef.current = null;
    setLocallyCompletedPlannerNodeIds([]);
    setDiscoveryCompletionHandoff(null);
    discoveryCompletionCoordinatorRef.current = new DiscoveryAcademicCompletionCoordinator();
    pendingPlannerBoardLaunchRef.current = null;
  }, [plannerBoardSessionScope]);

  const [rewardBreakPick, setRewardBreakPick] = useState<{ node: NodeConfig; replayNonce: number } | null>(null);
  const launchPlannerBoardNode = useCallback(
    (node: NodeConfig, replayNonce = 0) => {
      if (homeworkSessionFinishedRef.current) return false;
      // Her reward break: she picks one of the games she owns before it opens (owner, 2026-11-09).
      if (node.type === "mystery" && !node.gameFile) {
        console.log(" 🎮 [reward-break] [picker] [shown]", { nodeId: node.id });
        setRewardBreakPick({ node, replayNonce });
        return true;
      }
      if (!mapPreviewMode && !parentPreviewActive && !state.voiceSessionId) {
        pendingPlannerBoardLaunchRef.current = {node,replayNonce};
        console.log(" 🎮 [AdventureBoard] [launch] [waiting-for-session]", {nodeId:node.id});
        return true;
      }
      const companionConfig =
        plannerBoardPacket?.childChart.companion.config ?? effectiveCompanion;
      const companionId =
        companionMuted ? "off" : companionConfig?.companionId ?? "elli";
      const companionName =
        plannerBoardPacket?.childChart.companion.displayName ??
        (companionId === "off"
          ? "Companion"
          : companionId.charAt(0).toUpperCase() + companionId.slice(1));
      const action = buildNodeLaunchAction(node, {
        childId: adventureChildId ?? node.id,
        childName:
          plannerBoardPacket?.childChart.identity.displayName ??
          (adventureChildId ? childNameFromId(adventureChildId) : undefined),
        companion: companionId,
        companionName,
        isDiagMode:
          mapPreviewMode === "free" ||
          mapPreviewMode === "go-live" ||
          adventureChildId === "creator",
        iframePreviewParam:
          mapPreviewMode === "free"
            ? "free"
            : mapPreviewMode === "go-live"
              ? "go-live"
              : "false",
        vrmUrl: companionConfig?.vrmUrl,
        companionMuted,
        companionCurrency: profileCompanionCurrency,
        dyslexiaMode: profileDyslexiaMode,
      });

      console.log(" 🎮 [AdventureBoard] node_launch_action", {
        childId: adventureChildId,
        nodeId: node.id,
        nodeType: node.type,
        kind: action.kind,
      });
      if (action.kind === "skip") {
        console.warn(" 🎮 [AdventureBoard] node_launch_skip", {
          nodeId: node.id,
          nodeType: node.type,
          reason: action.reason,
        });
        return false;
      }
      const completionId = createBrowserRequestId();
      const companionContext = {...buildPlannerBoardCompanionContext(node),launchToken:completionId};
      sendMessage("game_event", {
        event: {
          type: "game_state_update",
          version: "1.0",
          payload: companionContext,
        },
      });
      setPostActivityEngagement(null);
      plannerBoardIframeCompletionKeyRef.current = null;
      discoveryCompletionCoordinatorRef.current = new DiscoveryAcademicCompletionCoordinator();
      setCompanionPresence("collapsed");
      rewardBreakLastRoundRef.current = null;
      setPlannerBoardLaunch({
        node,
        iframeUrl: action.kind === "iframe" ? `${action.url}${action.url.includes("?") ? "&" : "?"}launchToken=${encodeURIComponent(completionId)}` : null,
        replayNonce,
        completionId,
        launchedAt: Date.now(),
      });
      return true;
    },
    [
      adventureChildId,
      companionMuted,
      effectiveCompanion,
      plannerBoardPacket,
      profileCompanionCurrency,
      profileDyslexiaMode,
      sendMessage,
      state.voiceSessionId,
      mapPreviewMode,
      parentPreviewActive,
      setCompanionPresence,
    ],
  );

  useEffect(() => {
    if (!state.voiceSessionId || !pendingPlannerBoardLaunchRef.current) return;
    const pending = pendingPlannerBoardLaunchRef.current;
    // One queued launch; consume before dispatch so rerenders cannot launch twice.
    pendingPlannerBoardLaunchRef.current = null;
    launchPlannerBoardNode(pending.node,pending.replayNonce);
  }, [state.voiceSessionId,launchPlannerBoardNode]);

  const directDiscoveryAutoLaunchRef = useRef<string | null>(null);
  useEffect(() => {
    // At her doors nothing opens by itself; the next time she opens this door, the check opens where she left it.
    if (subjectHallway.shown) { directDiscoveryAutoLaunchRef.current = null; return; }
    if (
      !directDiscoveryMode ||
      effectiveDiscoveryCompletionHandoff ||
      !sessionReady ||
      !directDiscoveryLaunchNode
    ) {
      if (!directDiscoveryMode) directDiscoveryAutoLaunchRef.current = null;
      return;
    }
    const key = `${plannerBoardPacket?.activeSessionPlan?.planId}:${directDiscoveryLaunchNode.id}`;
    if (directDiscoveryAutoLaunchRef.current === key || plannerBoardLaunch) return;
    console.log(" 🎮 [adaptive-math] [discovery-entry] [direct-launch]", {
      childId: adventureChildId,
      nodeId: directDiscoveryLaunchNode.id,
    });
    if (launchPlannerBoardNode(directDiscoveryLaunchNode)) {
      directDiscoveryAutoLaunchRef.current = key;
    }
  }, [
    adventureChildId,
    directDiscoveryLaunchNode,
    directDiscoveryMode,
    effectiveDiscoveryCompletionHandoff,
    launchPlannerBoardNode,
    plannerBoardLaunch,
    plannerBoardPacket?.activeSessionPlan?.planId,
    sessionReady,
    subjectHallway.shown,
  ]);

  useEffect(() => {
    if (!plannerBoardLaunch?.iframeUrl) return;
    adventureGameIframeRef.current?.contentWindow?.postMessage(
      {
        type: "sunny_companion_presence",
        payload: { state: state.companionPresence },
      },
      "*",
    );
  }, [plannerBoardLaunch?.iframeUrl, state.companionPresence]);

  const handlePlannerBoardNodeClick = useCallback(
    (boardNode: AdventureBoardNode) => {
      if (!plannerBoardPacket) return;
      if (boardNode.kind === 'choice-gate' && boardNode.state !== 'locked') {
        const choice = plannerBoardPacket.activeSessionPlan?.adventureBoard?.choiceSets?.find(set=>set.id===boardNode.choiceSetId);
        if (!choice) return;
        sendMessage('game_event',{event:{type:'game_state_update',version:'1.0',payload:{
          phase:'choice_open',boardState:'choosing_path',choiceSetId:choice.id,purpose:choice.title,requestId:crypto.randomUUID(),
          options:choice.options.map(option=>({id:option.id,label:option.label,description:option.description,state:option.state})),
          addressedCompanion:true,
        }}});
        return;
      }
      const inspectableBaselineNode =
        parentPreviewActive &&
        boardNode.kind !== "quest" &&
        boardNode.kind !== "boss" &&
        boardNode.kind !== "mystery" &&
        boardNode.kind !== "reward";
      const launchNode = resolvePlannerBoardLaunchNode(plannerBoardPacket, boardNode, {
        allowLocked: inspectableBaselineNode,
      });
      if (!launchNode) {
        if (!generatedMathSoundMuted) playAdventureBoardSfx("locked");
        console.log(" 🎮 [AdventureBoard] node_not_launchable", {
          childId: adventureChildId,
          nodeId: boardNode.id,
          kind: boardNode.kind,
          action: boardNode.action?.type,
        });
        return;
      }
      if (!generatedMathSoundMuted) {
        playAdventureBoardSfx(boardNode.state === "completed" ? "replay" : "launch");
      }
      launchPlannerBoardNode(launchNode);
    },
    [
      adventureChildId,
      generatedMathSoundMuted,
      launchPlannerBoardNode,
      plannerBoardPacket, sendMessage, setCompanionPresence,
    ],
  );

  const handlePlannerBoardChoiceVisibilityChange = useCallback((choice:AdventureChoiceSet,opened:boolean)=>{
    if(!plannerBoardPacket) return;
    const event=buildAdventureBoardChoiceDisplayEventInput(plannerBoardPacket,choice,opened);
    void postAdventureBoardChoiceEvent(event,{preview:mapPreviewMode}).then(result=>{
      console.log(` 🎮 [choice-event] [${opened?'shown':'dismissed'}] [${result.ok?'recorded':'pending'}] choice=${choice.id}`);
    }).catch(error=>console.warn(' 🎮 [choice-event] [display-record] [failed]',error));
  },[plannerBoardPacket,mapPreviewMode]);

  const handlePlannerBoardChoiceClick = useCallback(
    (option: AdventureChoiceOption, choiceSet: AdventureChoiceSet) => {
      if (!plannerBoardPacket) return;
      const choiceEvent = buildAdventureBoardChoiceEventInput(
        plannerBoardPacket,
        choiceSet,
        option,
      );
      const choiceRecorded = postAdventureBoardChoiceEvent(choiceEvent, { preview: mapPreviewMode })
        .then((out) => {
          console.log(" 🎮 [AdventureBoard] choice_event", {
            childId: adventureChildId,
            choiceSetId: choiceEvent.choiceSetId,
            selectedOptionId: choiceEvent.selectedOptionId,
            skippedOptionIds: choiceEvent.skippedOptionIds,
            applied: out.applied,
            skippedPersistence: out.skippedPersistence,
          });
          if (out.ok && !out.skippedPersistence) void refreshPlannerBoardPacket();
          return out;
        })
        .catch((err: unknown) => {
          console.warn(" 🎮 [AdventureBoard] choice_event_failed", {
            childId: adventureChildId,
            choiceSetId: choiceEvent.choiceSetId,
            error: err instanceof Error ? err.message : String(err),
          });
          return null;
        });
      const generatedChoiceRequest = buildAdventureBoardGeneratedChoiceRequest(
        plannerBoardPacket,
        choiceSet,
        option,
      );
      if (generatedChoiceRequest) {
        void fetch("/api/homework/regenerate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(generatedChoiceRequest),
        })
          .then(async (response) => {
            const body = await response.json().catch(() => ({}));
            if (!response.ok || body?.ok !== true) {
              throw new Error(body?.error ?? `regenerate_http_${response.status}`);
            }
            const launchNode = buildAdventureBoardGeneratedChoiceLaunchNode(
              plannerBoardPacket,
              generatedChoiceRequest,
              body as HomeworkRegenerateSuccess,
            );
            console.log(" 🎮 [AdventureBoard] generated_choice_validated", {
              childId: adventureChildId,
              choiceSetId: choiceSet.id,
              selectedOptionId: option.id,
              nodeId: generatedChoiceRequest.nodeId,
              newFile: body.newFile,
              validationPassed: body.validationReport?.passed,
              runtimeEngine: body.validationReport?.runtimeValidation?.engine,
              runtimeScreenshots: body.validationReport?.runtimeValidation?.screenshotPaths,
            });
            if (!launchNode) return;
            launchPlannerBoardNode(launchNode);
          })
          .catch((err: unknown) => {
            console.warn(" 🎮 [AdventureBoard] generated_choice_failed", {
              childId: adventureChildId,
              choiceSetId: choiceSet.id,
              selectedOptionId: option.id,
              error: err instanceof Error ? err.message : String(err),
            });
          });
        return;
      }
      const launchNode = resolvePlannerBoardChoiceLaunchNode(plannerBoardPacket, option);
      if (!launchNode && !option.journeyChoiceId) {
        console.log(" 🎮 [AdventureBoard] choice_not_launchable", {
          childId: adventureChildId,
          optionId: option.id,
          nodeId: option.nodeId,
        });
        return;
      }
      if (choiceEvent.context === "baseline_route") {
        // Route selection makes its node launchable; commit it before sending the launch.
        void choiceRecorded.then(out => {
          const selected = choiceEvent.shownOptions.find(candidate => candidate.optionId === choiceEvent.selectedOptionId);
          const expectedRoute = option.journeyChoiceId ? `${option.journeyChoiceId}=${option.journeyOptionId}` : selected?.experimentId ?? choiceEvent.selectedOptionId;
          if (out?.ok && (out.skippedPersistence || out.selectedRouteId === expectedRoute)) {
            if (launchNode) launchPlannerBoardNode(launchNode);
            else void refreshPlannerBoardPacket();
          } else {
            console.warn(" 🎮 [AdventureBoard] [route-launch] [not-confirmed]", { error: out?.error, expectedRoute });
          }
        }).catch(error => console.error(" 🎮 [AdventureBoard] [route-launch] [failed]", error));
      } else if (launchNode) launchPlannerBoardNode(launchNode);
    },
    [adventureChildId, launchPlannerBoardNode, mapPreviewMode, plannerBoardPacket, refreshPlannerBoardPacket],
  );

  const recordPlannerBoardPostActivityAction = useCallback(
    (
      action: PostActivityAction,
      node: NodeConfig,
      outcome: PostActivityOutcome,
      funRating?: 1 | 2 | 3 | 4 | 5,
    ) => {
      if (!plannerBoardPacket) return;
      const event = buildAdventureBoardPostActivityChoiceEventInput(
        plannerBoardPacket,
        node,
        action,
        {
          ...choiceOutcomeFromOverlay(outcome),
          ...(funRating != null ? { funRating } : {}),
        },
      );
      void postAdventureBoardChoiceEvent(event, { preview: mapPreviewMode })
        .then((out) => {
          console.log(" 🎮 [AdventureBoard] post_activity_choice_event", {
            childId: adventureChildId,
            nodeId: node.id,
            nodeType: node.type,
            action,
            funRating: funRating ?? null,
            applied: out.applied,
            skippedPersistence: out.skippedPersistence,
          });
        })
        .catch((err: unknown) => {
          console.warn(" 🎮 [AdventureBoard] post_activity_choice_failed", {
            childId: adventureChildId,
            nodeId: node.id,
            nodeType: node.type,
            action,
            error: err instanceof Error ? err.message : String(err),
          });
        });
    },
    [adventureChildId, mapPreviewMode, plannerBoardPacket],
  );

  // A Discovery / probe chest comes back with the academic commit; the stop's screen waits for it (2026-11-10).
  const [discoveryRewardsPending, setDiscoveryRewardsPending] = useState(false);
  const startDiscoveryAcademicCompletion = useCallback((nodeId?: string): Promise<Record<string, unknown>> => {
    const homeworkId = plannerBoardPacket?.childChart.learningCycle?.homeworkId;
    if (!adventureChildId || !homeworkId) {
      console.error(" 🎮 [adaptive-math] [discovery-complete] [failed] missing provenance");
      return Promise.reject(new Error("discovery_completion_missing_provenance"));
    }
    const completionPromise = discoveryCompletionCoordinatorRef.current.complete(
      () => postDiscoveryComplete({
        childId: adventureChildId,
        homeworkId,
        ...(nodeId ? { nodeId } : {}),
      }),
    );
    setDiscoveryRewardsPending(true);
    void completionPromise.then((result) => {
      // A finished Discovery stop opens a chest too (owner, 2026-11-07); it shows in the post-activity panel.
      const rewards = discoveryCompletionRewards(result);
      if (rewards.nodeChest) setNodeChest(rewards.nodeChest);
      if (rewards.balance != null) setProfileCompanionCurrency(rewards.balance);
      // Released with the chest in the same update, so the stop never finishes between the two.
      setDiscoveryRewardsPending(false);
    }, (error: unknown) => {
      setDiscoveryRewardsPending(false);
      console.error(" 🎮 [adaptive-math] [discovery-complete] [failed]", error);
    });
    return completionPromise;
  }, [adventureChildId, plannerBoardPacket?.childChart.learningCycle?.homeworkId]);

  const handleSpellingDiscoveryAttempt = useCallback((response: { itemIndex: number; attemptedValue: string; skipped: boolean; observedAt: string }) => {
    const itemId = plannerBoardLaunch?.node.wordRadarItems?.[response.itemIndex]?.itemId;
    const homeworkId = plannerBoardPacket?.childChart.learningCycle?.homeworkId;
    if (!(directDiscoveryMode || plannerBoardLaunch?.node.spellingAssessment || plannerBoardPacket?.activeSessionPlan?.domain === "spelling") || !itemId || !homeworkId || !adventureChildId) {
      console.error(" 🎮 [spelling-discovery] [attempt] [missing-provenance]");
      return;
    }
    const attempt = discoveryCompletionCoordinatorRef.current.prepareAttempt({ ...response, itemId, launchToken:plannerBoardLaunch?.completionId, attemptId: createBrowserRequestId() });
    void discoveryCompletionCoordinatorRef.current.recordAttempt(() => postDiscoveryAttempt({ childId: adventureChildId, homeworkId, sessionId: state.voiceSessionId, attempt })).catch(error => {
      console.error(" 🎮 [spelling-discovery] [attempt] [retry-needed]", error);
    });
  }, [adventureChildId, directDiscoveryMode, plannerBoardLaunch, plannerBoardPacket?.childChart.learningCycle?.homeworkId, state.voiceSessionId]);


  /** A finished stop returns her to the map by itself (owner, 2026-11-10: no stars popup); the back-to-map choice
   * event still records the outcome, and Discovery / probe boards still run their exit sequence. */
  const handlePlannerBoardFinished = useCallback(
    () => {
      const current = postActivityEngagement;
      if (!current) return;
      if (directDiscoveryMode || probeBoardMode) {
        const homeworkId = plannerBoardPacket?.childChart.learningCycle?.homeworkId;
        if (!adventureChildId || !homeworkId) {
          console.error(" 🎮 [adaptive-math] [discovery-exit] [failed] missing provenance");
          return;
        }
        const event = buildAdventureBoardPostActivityChoiceEventInput(
          plannerBoardPacket,
          current.node,
          "back_to_map",
          choiceOutcomeFromOverlay(current.outcome),
        );
        void runDiscoveryExitSequence({
          commitEngagement: () => postAdventureBoardChoiceEvent(event, { preview: mapPreviewMode })
            .then((engagement) => {
            const delivery = resolveDiscoveryEngagementDelivery(engagement);
            console.log(` 🎮 [adaptive-math] [discovery-engagement] [${delivery}]`, {
              childId: adventureChildId,
              homeworkId,
            });
            return engagement;
          }),
          completeAcademic: () => startDiscoveryAcademicCompletion(current.node.id),
        })
          .then(async (completion) => {
            if (probeBoardMode) {
              const action = resolveProbeBoardCompletion(completion);
              console.log(` 🎮 [adaptive-math] [probe-node-complete] [${action}]`, {
                childId: adventureChildId,
                homeworkId,
                nodeId: current.node.id,
              });
              setLocallyCompletedPlannerNodeIds((completed) =>
                completed.includes(current.node.id) ? completed : [...completed, current.node.id],
              );
              await runProbeBoardCompletionHandoff({
                completion,
                refresh: refreshPlannerBoardPacket,
                continueProbe: closePlannerBoardLaunch,
                finishSession: finishHomeworkSession,
              });
              return;
            }
            const handoff = resolveDiscoveryCompletionHandoff(completion);
            setDiscoveryCompletionHandoff(handoff);
            console.log(` 🎮 [adaptive-math] [discovery-complete] [${handoff}]`, {
              childId: adventureChildId,
              homeworkId,
            });
            await refreshPlannerBoardPacket();
            closePlannerBoardLaunch();
          })
          .catch((error: unknown) => {
            console.error(" 🎮 [adaptive-math] [discovery-exit] [failed]", error);
          });
        return;
      }
      recordPlannerBoardPostActivityAction("back_to_map", current.node, current.outcome);
      closePlannerBoardLaunch();
    },
    [
      adventureChildId,
      closePlannerBoardLaunch,
      directDiscoveryMode,
      finishHomeworkSession,
      plannerBoardPacket,
      postActivityEngagement,
      probeBoardMode,
      recordPlannerBoardPostActivityAction,
      refreshPlannerBoardPacket,
      startDiscoveryAcademicCompletion,
    ],
  );

  const showPlannerBoardEngagementOverlay = useCallback(
    (
      node: NodeConfig,
      result: Record<string, unknown>,
      coinAward?: { amount: number; balance: number },
    ) => {
      const outcome = plannerOutcomeFromResult(result);
      setPostActivityEngagement({
        node,
        outcome: { ...outcome, decisionStartedAtMs: Date.now() },
        title: plannerActivityTitle(node),
        stats: plannerStatsFromResult(result),
        canTryHarder: false,
        ...(coinAward ? { coinAward } : {}),
      });
    },
    [],
  );

  const replayPlannerBoardLaunch = useCallback(async () => {
    const current = plannerBoardLaunch;
    if (!current) return;
    if (!hasCanonicalLearningCycle(plannerBoardPacket)) {
      launchPlannerBoardNode(current.node, current.replayNonce + 1);
      return;
    }
    const completionKey = plannerBoardIframeCompletionKeyRef.current;
    const packet = await refreshPlannerBoardPacket();
    if (plannerBoardIframeCompletionKeyRef.current !== completionKey) return;
    if (!packet || packet.childChart.learningCycle?.homeworkId !== plannerBoardPacket?.childChart.learningCycle?.homeworkId) throw new Error("replay_assignment_not_available");
    const node = packet.activeSessionPlan?.adventureBoard?.nodes
      .map(boardNode => resolvePlannerBoardLaunchNode(packet, boardNode))
      .find(candidate => candidate?.id === current.node.id);
    if (!node) throw new Error("replay_node_not_available");
    launchPlannerBoardNode(node, current.replayNonce + 1);
  }, [launchPlannerBoardNode, plannerBoardLaunch, plannerBoardPacket, refreshPlannerBoardPacket]);

  const completePlannerBoardActivity = useCallback((payload: Record<string, unknown>) => {
    const launch = plannerBoardLaunch;
    if (!launch) return;
    const key = `${launch.node.id}:${launch.replayNonce}`;
    if (plannerBoardIframeCompletionKeyRef.current === key) return;
    plannerBoardIframeCompletionKeyRef.current = key;
    const homeworkId = plannerBoardPacket?.childChart.learningCycle?.homeworkId;
    const written = (async () => {
      if (!adventureChildId) throw new Error("canonical_completion_missing_child");
      await discoveryCompletionCoordinatorRef.current.flushForExit();
      return hasCanonicalLearningCycle(plannerBoardPacket) && homeworkId
        ? postCanonicalNodeCompletion({ childId: adventureChildId, homeworkId, nodeId: launch.node.id, completionId: launch.completionId, launchedAt: launch.launchedAt, result: {...payload,launchToken:launch.completionId,voiceSessionId:state.voiceSessionId} })
        : null;
    })();
    const write = () => written;
    plannerBoardCompletionWriteRef.current = { key, written };
    void write().then(async completion => {
      try {
        await refreshPlannerBoardPacket();
      } catch (error) {
        console.warn(" 🎮 [AdventureBoard] [refresh-after-save] [deferred]", error);
      }
      if (homeworkSessionFinishedRef.current) return; // Saved evidence survives; ended UI stays retired.
      const completed = completion ? completion.nodeState === "completed"
        : !hasCanonicalLearningCycle(plannerBoardPacket) && payload.completed === true && payload.earlyExit !== true;
      if (completed) setLocallyCompletedPlannerNodeIds(current => current.includes(launch.node.id) ? current : [...current, launch.node.id]);
      plannerBoardIframeCompletionKeyRef.current = completionKeyAfterSave(plannerBoardIframeCompletionKeyRef.current, key, completed);
      if (completion?.coinAward) setProfileCompanionCurrency(completion.coinAward.balance);
      if (completion?.bossDrop) setBossDrop(completion.bossDrop);
      if (completion?.nodeChest) setNodeChest(completion.nodeChest);
      if (completion?.creatureEncounter) setCreatureEncounter(completion.creatureEncounter);
      refreshCreatures(); // a finished board is a book on her farm
      if (!stopOpensRewardScreen(payload)) {
        // The map's Call button still needs the ticket the reward screen used to carry (Reina, 2026-12-01).
        console.log(" 🎮 [reward-break] [finish] [no-reward-screen]", { nodeId: launch.node.id });
        closePlannerBoardLaunch();
      } else showPlannerBoardEngagementOverlay(launch.node, completion ? completion.outcome : payload, completion?.coinAward);
      console.log(" 🎮 [AdventureBoard] [canonical-completion] [saved]", { nodeId: launch.node.id, nodeState: completion?.nodeState, completed });
    }).catch((error: unknown) => {
      plannerBoardIframeCompletionKeyRef.current = null;
      console.error(" 🎮 [AdventureBoard] canonical_completion_failed", error);
      if (homeworkSessionFinishedRef.current) return;
      const held = error instanceof Error && error.message === "canonical_node_completion_held";
      setPostActivityEngagement({ node: launch.node, outcome: { completed: false }, title: held ? "Your work is kept safe. A grown-up will finish saving it." : "Progress could not be saved", stats: [], canTryHarder: false });
    });
  }, [adventureChildId, closePlannerBoardLaunch, plannerBoardLaunch, plannerBoardPacket, refreshPlannerBoardPacket, showPlannerBoardEngagementOverlay, state.voiceSessionId]);

  /** Her reward break ends when she leaves (time up or the back button): the stop is finished, once. */
  const finishRewardBreak = useCallback(() => {
    const last = rewardBreakLastRoundRef.current;
    rewardBreakLastRoundRef.current = null;
    console.log(" 🎮 [reward-break] [finish] [back-to-map]", { nodeId: plannerBoardLaunch?.node.id, rounds: rewardBreakRound });
    completePlannerBoardActivity({
      completed: true,
      rewardBreak: "finished",
      ...(typeof last?.score === "number" ? { score: last.score, xpEarned: last.score } : {}),
    });
  }, [completePlannerBoardActivity, plannerBoardLaunch?.node.id, rewardBreakRound]);

  const handlePlannerBoardPostActivityAction = useCallback(
    (action: PostActivityAction) => {
      const current = postActivityEngagement;
      if (!current) return;
      recordPlannerBoardPostActivityAction(action, current.node, current.outcome);
      if (action === "replay_same" || action === "replay_harder") {
        void replayPlannerBoardLaunch().catch(error => {
          console.error(" 🎮 [AdventureBoard] [replay] [unavailable]", error);
          setPostActivityEngagement(previous => previous ? { ...previous, title: "Could not reload this activity. Try again or return to the map." } : previous);
        });
        return;
      }
      closePlannerBoardLaunch();
    },
    [
      closePlannerBoardLaunch,
      postActivityEngagement,
      recordPlannerBoardPostActivityAction,
      replayPlannerBoardLaunch,
    ],
  );

  const handlePlannerBoardOverlayBack = useCallback(() => {
    if (directDiscoveryMode || probeBoardMode || plannerBoardLaunch?.node.spellingAssessment) {
      void discoveryCompletionCoordinatorRef.current.flushForExit().then(() => {
        console.log(" 🎮 [discovery] [exit] [attempts-saved]");
        closePlannerBoardLaunch();
        if (directDiscoveryMode) leaveFirstCheck();
      }).catch(error => {
        console.error(" 🎮 [discovery] [exit] [save-failed]", error);
        if (plannerBoardLaunch) setPostActivityEngagement({ node: plannerBoardLaunch.node, outcome: { completed: false }, title: "Progress could not be saved. Try leaving again.", stats: [], canTryHarder: false });
      });
      return;
    }
    const current = postActivityEngagement;
    if (!current && plannerBoardLaunch && rewardBreakArcadeTerms(plannerBoardLaunch.node)) {
      finishRewardBreak();
      return;
    }
    if (current) {
      recordPlannerBoardPostActivityAction("back_to_map", current.node, current.outcome);
    } else if (plannerBoardLaunch) {
      recordPlannerBoardPostActivityAction("abandon", plannerBoardLaunch.node, {
        completed: false,
      });
    }
    closePlannerBoardLaunch();
  }, [
    closePlannerBoardLaunch,
    directDiscoveryMode,
    leaveFirstCheck,
    finishRewardBreak,
    plannerBoardLaunch,
    postActivityEngagement,
    probeBoardMode,
    recordPlannerBoardPostActivityAction,
  ]);

  const handlePlannerBoardIframeLoad = useCallback(() => {
    const launch = plannerBoardLaunch;
    if (!launch?.iframeUrl) return;
    const message = buildPlannerBoardIframeStartMessage({
      nodeType: launch.node.type,
      childName:
        plannerBoardPacket?.childChart.identity.displayName ??
        childNameFromId(adventureChildId),
      companionName:
        plannerBoardPacket?.childChart.companion.displayName ?? "Sunny",
    });
    if (!message) return;
    const iframeWindow = adventureGameIframeRef.current?.contentWindow;
    if (!iframeWindow) {
      console.error(" 🎮 [AdventureBoard] [iframe-start] [missing-window]", {
        nodeId: launch.node.id,
      });
      return;
    }
    iframeWindow.postMessage(message, "*");
    sendMessage("game_event", {event:{type:"game_state_update",version:"1.0",payload:{
      phase:"document_loaded",boardState:"waiting_for_activity",nodeId:launch.node.id,
      launchToken:launch.completionId,activityTitle:launch.node.title,
      progress:`${launch.node.title ?? "Activity"} document loaded; waiting for activity state.`,
    }}});
    console.log(" 🎮 [AdventureBoard] [iframe-start] [sent]", {
      nodeId: launch.node.id,
      nodeType: launch.node.type,
    });
  }, [adventureChildId, plannerBoardLaunch, plannerBoardPacket, sendMessage]);

  useEffect(() => {
    if (!plannerBoardLaunch?.iframeUrl) return;
    const launch = plannerBoardLaunch;
    function handleMessage(event: MessageEvent) {
      const iframeWindow = adventureGameIframeRef.current?.contentWindow;
      if (iframeWindow && event.source !== iframeWindow) return;
      const data = event.data as { type?: string; payload?: unknown } | undefined;
      if (!data || typeof data !== "object") return;
      if (data.type === "sunny_sound_toggle") {
        const payload =
          data.payload && typeof data.payload === "object" && !Array.isArray(data.payload)
            ? data.payload as Record<string, unknown>
            : {};
        setGeneratedMathSoundMuted(payload.muted === true);
        return;
      }
      if (data.type === "sunny_sfx") {
        const payload =
          data.payload && typeof data.payload === "object" && !Array.isArray(data.payload)
            ? data.payload as Record<string, unknown>
            : {};
        const cue = payload.cue;
        if (
          !generatedMathSoundMuted &&
          (cue === "interaction" || cue === "recovery" || cue === "progress" || cue === "completion")
        ) {
          playGeneratedMathSfx(cue as GeneratedMathSfxCue);
        }
        return;
      }
      const homeworkId = plannerBoardPacket?.childChart.learningCycle?.homeworkId;
      if (data.type === "evaluation_friction") {
        const payload = data.payload as Record<string, unknown> | undefined;
        if (payload && typeof payload.itemId === "string" && Array.isArray(payload.instrumentSignals)) {
          discoveryCompletionCoordinatorRef.current.recordInstrumentSignals(payload.itemId, payload.instrumentSignals);
          console.log(" 🎮 [discovery] [instrument-friction] [captured]", payload.itemId);
        }
        return;
      }
      if (data.type === "evaluation_attempt") {
        const attempt = data.payload && typeof data.payload === "object" && !Array.isArray(data.payload)
          ? data.payload as Record<string, unknown>
          : data as Record<string, unknown>;
        if (!adventureChildId || !homeworkId) {
          console.error(
            " 🎮 [adaptive-math] [discovery-attempt] [failed] discovery_attempt_missing_provenance",
          );
          return;
        }
        const preparedAttempt = discoveryCompletionCoordinatorRef.current.prepareAttempt(attempt);
        const attemptWrite = discoveryCompletionCoordinatorRef.current.recordAttempt(
          () => postDiscoveryAttempt({ childId: adventureChildId, homeworkId, sessionId: state.voiceSessionId, attempt: preparedAttempt }),
        );
        void attemptWrite.catch((error: unknown) => {
          console.error(" 🎮 [AdventureBoard] discovery_attempt_failed", error);
        });
        return;
      }
      if (data.type === "evaluation_complete") {
        if (!adventureChildId || !homeworkId) {
          console.error(
            " 🎮 [adaptive-math] [discovery-complete] [failed] discovery_completion_missing_provenance",
          );
          return;
        }
        const key = `discovery:${launch.node.id}:${launch.replayNonce}`;
        if (plannerBoardIframeCompletionKeyRef.current === key) return;
        plannerBoardIframeCompletionKeyRef.current = key;
        console.log(" 🎮 [adaptive-math] [discovery-complete] [academic-commit-started]", {
          childId: adventureChildId,
          homeworkId,
        });
        void startDiscoveryAcademicCompletion(launch.node.id).catch(error => {
          console.error(" 🎮 [discovery] [academic-completion] [retry-needed]", error);
        });
        showPlannerBoardEngagementOverlay(launch.node, { completed: true });
        return;
      }
      if (data.type === "late_tries") {
        const tries = data.payload as { targetResults?: unknown } | undefined;
        const homeworkId = plannerBoardPacket?.childChart.learningCycle?.homeworkId;
        const saved = plannerBoardCompletionWriteRef.current;
        if (!saved || saved.key !== `${launch.node.id}:${launch.replayNonce}` || !adventureChildId || !homeworkId || !Array.isArray(tries?.targetResults)) {
          console.warn(" 🎮 [AdventureBoard] [late-tries] [no-saved-completion]", { nodeId: launch.node.id });
          return;
        }
        const targetResults = tries.targetResults;
        saved.written = saved.written.catch(() => undefined)
          .then(() => postCanonicalLateTries({ childId: adventureChildId, homeworkId, nodeId: launch.node.id, completionId: launch.completionId, targetResults }))
          .catch(error => console.error(" 🎮 [AdventureBoard] [late-tries] [failed]", error));
        return;
      }
      if (data.type !== "node_complete" && data.type !== "game_complete") return;
      const payload =
        data.payload && typeof data.payload === "object" && !Array.isArray(data.payload)
          ? data.payload as Record<string, unknown>
          : data as Record<string, unknown>;
      if (rewardBreakArcadeTerms(launch.node)) {
        // A round ending (game over, a win) never ends her break: the next round starts and the clock owns the end.
        rewardBreakLastRoundRef.current = payload;
        console.log(" 🎮 [reward-break] [round] [restarted]", { nodeId: launch.node.id, eventType: data.type });
        window.setTimeout(() => setRewardBreakRound((round) => round + 1), 2500);
        return;
      }
      console.log(" 🎮 [AdventureBoard] iframe_activity_complete", {
        childId: adventureChildId,
        nodeId: launch.node.id,
        nodeType: launch.node.type,
        eventType: data.type,
      });
      completePlannerBoardActivity(payload);
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [
    adventureChildId,
    completePlannerBoardActivity,
    generatedMathSoundMuted,
    plannerBoardLaunch,
    plannerBoardPacket,
    refreshPlannerBoardPacket,
    showPlannerBoardEngagementOverlay,
    state.voiceSessionId,
  ]);

  const mergedCompanionEvents = useMemo(() => {
    const base = voiceCompanionEvents;
    return vrrCelebrateEvent ? [...base, vrrCelebrateEvent] : base;
  }, [voiceCompanionEvents, vrrCelebrateEvent]);

  // Her next map is ready on the waiting screen: Elli raises her hand (BUGS.md 2026-11-12).
  const boardReadyHand = useMemo(
    () => boardReadyRaiseHand(adventureChildId ?? "", adventureChildId ? preparation.readyAt : null),
    [adventureChildId, preparation.readyAt],
  );
  const mergedCompanionCommands = useMemo(
    () =>
      mergeCompanionCommands(voiceCompanionCommands, boardReadyHand ? [...diagCompanionCommands, boardReadyHand] : diagCompanionCommands),
    [voiceCompanionCommands, diagCompanionCommands, boardReadyHand],
  );

  // Her pet by voice (2026-11-22): the server already saved the den change; re-read her creatures so it shows or leaves.
  const handledPetCommandRef = useRef(0);
  useEffect(() => {
    const newest = newestPetCommandAt(mergedCompanionCommands, handledPetCommandRef.current);
    if (newest === null) return;
    handledPetCommandRef.current = newest;
    refreshCreatures();
    console.log(` 🎮 [pet] [kiosk] [refreshed] at=${newest}`);
  }, [mergedCompanionCommands, refreshCreatures]);

  useEffect(() => {
    if (!adventureMapEnabled) return;
    const ev = mergedCompanionEvents[mergedCompanionEvents.length - 1];
    if (!ev || ev.trigger !== "session_complete") return;
    if (lastSessionCompleteTsRef.current === ev.timestamp) return;
    lastSessionCompleteTsRef.current = ev.timestamp;
    setProfileReloadNonce((n) => n + 1);
  }, [adventureMapEnabled, mergedCompanionEvents]);

  const handleDiagCamera = useCallback(
    (angle: "close-up" | "mid-shot" | "full-body" | "wide") => {
      setDiagCompanionCommands((prev) => [
        ...prev,
        {
          apiVersion: COMPANION_API_VERSION,
          type: "camera",
          payload: { angle },
          childId: "creator",
          timestamp: Date.now(),
          source: "diag",
        },
      ]);
    },
    [],
  );

  /** Profile + tamagotchi meters: GET /api/profile/:childId → buildProfile (learning_profile tamagotchi + passive depletion). */
  const profileApiChildId =
    adventureMapEnabled && adventureChildId
      ? adventureChildId
      : activeProfileChildId;
  const liveFlowStt = state.interimTranscript || state.gameTranscript;

  useEffect(() => {
    if (!profileApiChildId) {
      setTamagotchProfileReady(false);
      setProfileCompanionCurrency(0);
      setProfileCompanion(null);
      setProfileAvatarImagePath(null);
      setProfileTamagotchi(null);
      setProfileCompanionCare(null);
      setProfileWordRadar(null);
      setProfileDyslexiaMode(false);
      return;
    }
    const cid = profileApiChildId.trim().toLowerCase();
    let cancelled = false;
    fetch(`/api/profile/${encodeURIComponent(profileApiChildId)}`)
      .then(async (r) => {
        if (!r.ok) {
          throw new Error(`profile ${r.status}`);
        }
        return r.json() as Promise<{
          companion?: CompanionConfig;
          avatarImagePath?: string | null;
          tamagotchi?: TamagotchiState;
          companionCare?: CompanionCareView;
          care_plan?: {
            companion_care?: CompanionCareView | null;
          } | null;
          companionCurrency?: number;
          dyslexiaMode?: boolean;
          wordRadar?: {
            showTimer?: boolean;
            timerSeconds?: number;
            showKeyboard?: boolean;
            personalBests?: Record<string, number>;
            inputMode?: string;
          };
        }>;
      })
      .then((data) => {
        if (cancelled) return;
        if (activeProfileIdRef.current?.trim().toLowerCase() !== cid) return;
        setProfileCompanion(mergeCompanionConfigWithDefaults(data.companion));
        setProfileAvatarImagePath(
          typeof data.avatarImagePath === "string" &&
            data.avatarImagePath.trim().length > 0
            ? data.avatarImagePath.trim()
            : null,
        );
        setProfileTamagotchi(data.tamagotchi ?? null);
        setProfileCompanionCare(getCompanionCareFromProfile(data));
        setTamagotchProfileReady(true);
        const cur =
          typeof data.companionCurrency === "number" && Number.isFinite(data.companionCurrency)
            ? data.companionCurrency
            : Number(data.companionCurrency ?? 0);
        setProfileCompanionCurrency(Math.max(0, Math.floor(cur)));
        setProfileDyslexiaMode(data.dyslexiaMode === true);
        const wr = data.wordRadar;
        if (wr && typeof wr === "object") {
          const pb = wr.personalBests;
          const im = wr.inputMode;
          const inputMode: "whole-word" | "letter-by-letter" | "keyboard" =
            im === "letter-by-letter" || im === "keyboard" || im === "whole-word"
              ? im
              : "letter-by-letter";
          setProfileWordRadar({
            showTimer: wr.showTimer === true,
            timerSeconds:
              typeof wr.timerSeconds === "number" && wr.timerSeconds > 0
                ? wr.timerSeconds
                : undefined,
            showKeyboard: wr.showKeyboard === true,
            personalBests:
              pb && typeof pb === "object" && !Array.isArray(pb)
                ? (pb as Record<string, number>)
                : {},
            inputMode,
          });
        } else {
          setProfileWordRadar(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProfileCompanion(null);
          setTamagotchProfileReady(false);
          setProfileAvatarImagePath(null);
          setProfileTamagotchi(null);
          setProfileCompanionCare(null);
          setProfileWordRadar(null);
          setProfileDyslexiaMode(false);
          setProfileCompanionCurrency(0);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [profileApiChildId, profileReloadNonce]);

  // Muted, her microphone rests too, so a muted companion costs nothing (owner, 12/24); an activity she answers out loud keeps it.
  const voiceGameCompanionSpeechMuted =
    karaokeReadingActive ||
    (diagFlowGameOpen != null &&
      DIAG_GAMES_SUPPRESS_MIC.has(diagFlowGameOpen)) ||
    (plannerBoardLaunch != null &&
      DIAG_GAMES_SUPPRESS_MIC.has(
        plannerBoardLaunch.node.type === "karaoke"
          ? "reading"
          : plannerBoardLaunch.node.type,
      )) ||
    wordRadarDiagOpen ||
    (state.phase === "active" && state.canvas.mode === "pronunciation");
  const spokenActivityOpen = voiceGameCompanionSpeechMuted || answersOutLoud(plannerBoardLaunch?.node.type) || (state.phase === "active" && answersOutLoud(state.canvas.mode));
  useEffect(() => { holdMic(companionSpeechMuted && !spokenActivityOpen); }, [companionSpeechMuted, holdMic, spokenActivityOpen]);

  if (switchingChild) return <SwitchingChildScreen />;

  if (kioskResting) {
    return (
      <KioskRestingScreen
        onSwitchChild={switchChild}
        onStart={() => {
          console.log(" 🎮 [kiosk-idle] [restart] result=requested");
          window.location.reload();
        }}
      />
    );
  }

  const adventureLoadingMain = (
    <div className="w-screen h-screen overflow-hidden relative bg-zinc-950">
      {wayUp}
      {theaterLoadingEnabled ? (
        <SessionLoadingOverlay
          childName={
            state.childName ??
            selectedChildName ??
            childNameFromId(adventureChildId)
          }
          avatarImagePath={profileAvatarImagePath}
          accentColor={state.companion?.accentColor}
          accentBg={state.companion?.accentBg}
          voiceReady={voiceReady}
          mapReady={mapReady}
          assetsReady={loadingAssetsReady}
          paletteSeed={`${adventureChildId}:sunny`}
          onSafetyRelease={() => {
            if (!mapReady) {
              console.warn(
                ` 🎮 [loading-screen] safety release waiting for ${
                  plannerBoardRuntimeRequested ? "board" : "session"
                }`,
              );
              return;
            }
            setLoadingSafetyReleased(true);
          }}
          onHardRelease={() => {
            setSessionReady(true);
            releaseCompanionAudioPlayback();
          }}
          onCurtainOpen={handleMapLoadingCurtainOpen}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          <p
            className="animate-pulse text-3xl font-black tracking-wide"
            style={{ color: "#FFD93D" }}
          >
            Getting ready...
          </p>
        </div>
      )}
    </div>
  );

  let main: ReactNode = null;

  if (homeworkSessionFinished) {
    main = homeworkBoardMode ? <KioskRestingScreen onSwitchChild={switchChild} onStart={() => {
      console.log(" 🎮 [homework-session] [restart] [requested]");
      window.location.reload();
    }}/> : <div className="w-screen h-screen overflow-hidden"><SessionEnd
      autoReturnMs={5000}
      onReturn={() => { setSelectedChildName(null); resetToPicker(); }}
      childName={state.childName}
      companionName={state.companion?.companionName}
    /></div>;
  } else if (homeworkBoardMode && state.errorFatal) {
    main = (
      <HomeworkSessionRecovery
        error={state.error}
        needsGrownUp={state.errorNeedsGrownUp}
        onRetry={() => window.location.reload()}
        onSwitchChild={switchChild}
      />
    );
  } else if (state.phase === "picker" && (!homeworkBoardMode || !adventureChildId)) {
    main = (
      <StartScreenFrame>
        {state.error && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-red-100 text-red-800 rounded-lg text-sm z-10">
            {state.error}
          </div>
        )}
        <ChildPicker
          onSelect={(name, opts) => {
            setSelectedChildName(name);
            if (opts?.diagKiosk) {
              startSession("creator", { diagKiosk: true });
              return;
            }
            if (runtimeConfig.subject === "homework") {
              setAdventureChildId(name.trim().toLowerCase());
              return;
            }
            startSession(name);
          }}
        />
      </StartScreenFrame>
    );
  } else if (homeworkBoardMode) {
    if (!adventureChildId) {
      main = (
        <HomeworkBoardUnavailable
          wayBack={wayUp}
          childName={state.childName ?? selectedChildName ?? "Sunny"}
          error="homework_child_identity_required"
        />
      );
    } else if (plannerBoardPacket) {
      // Her doors come first for every surface: a new list's first check too, never a subject that takes the whole session (2026-12-03).
      const subjectDoors = (surface: ReactNode) => (
        <>
        <SubjectDoorsGate
          childId={adventureChildId}
          subjects={plannerBoardPacket.subjects ?? []}
          inGame={subjectDoorState.inGame}
          waiting={subjectDoorState.waiting}
          completedStops={plannerBoardCompletedStops}
          companion={plannerBoardPacket.childChart.companion.config?.vrmUrl
            ? { name: plannerBoardPacket.childChart.companion.displayName, vrmUrl: plannerBoardPacket.childChart.companion.config.vrmUrl,
              companionId: plannerBoardPacket.childChart.companion.config.companionId, childId: adventureChildId }
            : null}
          loadPacket={loadPlannerBoardPacket}
          arrivalKind={doorArrivalKind}
          board={plannerBoardPacket.activeSessionPlan?.adventureBoard ?? null}
          onTrip={setOnDoorTrip}
          atTutor={Boolean(tutorScreen && tutorScreen.stage !== "door")}
          doorClaim={doorClaim}
          sendEvent={sendSubjectDoorEvent}
          onSwitchChild={switchChild}
          homeAsked={homeAsked}
          japanese={japaneseGate}
          onDoorPlaces={setDoorPlaces}
          onHallwayChange={handleSubjectHallwayChange}
          getMouthLevel={subjectHallwayMouthLevel}
          surpriseRoom={plannerBoardPacket.surpriseRoom ?? null}
          onSurpriseChestOpened={(chest) => { if (chest.bonus && chest.homeworkId && chest.nodeId) sendMessage("reward_drop", { homeworkId: chest.homeworkId, nodeId: chest.nodeId }); }}
        >
          {surface}
        </SubjectDoorsGate>
        {/* The bonus's one web hook (TUTOR-01): her tutor door, drawn in her hallway only; off unless the server enables it. */}
        <BonusLayer childId={adventureChildId} childName={childNameFromId(adventureChildId)} companionName={plannerBoardPacket.childChart.companion.displayName} sessionId={state.voiceSessionId} inHallway={subjectHallway.shown} doorAway={onDoorTrip} doorClaim={doorClaim} homeworkLocked={homeworkAllLocked(plannerBoardPacket.subjects ?? [])} onCompanion={onBonusCompanion} onScreen={setTutorScreen} onLight={setMathLight} farmCalls={farmCalls} centre={tutorPlace("math")} />
        {/* Contract 85: spelling's own tutor door, on the other side. */}
        <BonusLayer subject="spelling" childId={adventureChildId} childName={childNameFromId(adventureChildId)} companionName={plannerBoardPacket.childChart.companion.displayName} sessionId={state.voiceSessionId} inHallway={subjectHallway.shown} doorAway={onDoorTrip} doorClaim={doorClaim} homeworkLocked={homeworkAllLocked(plannerBoardPacket.subjects ?? [])} onCompanion={onBonusCompanion} onScreen={setSpellingTutorScreen} onLight={setSpellingLight} farmCalls={farmCalls} centre={tutorPlace("spelling")} />
        <BonusLayer subject="japanese" childId={adventureChildId} childName={childNameFromId(adventureChildId)} companionName={plannerBoardPacket.childChart.companion.displayName} sessionId={state.voiceSessionId} inHallway={subjectHallway.shown} doorAway={onDoorTrip} doorClaim={doorClaim} homeworkLocked={homeworkAllLocked(plannerBoardPacket.subjects ?? [])} onCompanion={onBonusCompanion} onScreen={setJapaneseTutorScreen} onLight={setJapaneseLight} farmCalls={farmCalls + japaneseCalls} centre={tutorPlace("japanese")} onBigDoor={setJapaneseDoor} />
        {mysteryOpen ? <JapaneseMystery childId={adventureChildId} onClose={() => setMysteryOpen(false)} /> : null}
        </>
      );
      main = subjectDoors(directDiscoveryMode ? (
        effectiveDiscoveryCompletionHandoff ? preparation.screen ?? (
          <div className="flex h-screen w-screen items-center justify-center bg-zinc-950 p-6">
            <DiscoveryCompletionChapter
              preview={effectiveDiscoveryCompletionHandoff === "preview-complete"}
              onFinish={finishHomeworkSession}
            />
          </div>
        ) : resolveDirectDiscoverySurface(
            sessionReady,
            directDiscoveryLaunchNode != null,
          ) === "loading-curtain" ? (
          adventureLoadingMain
        ) : resolveDirectDiscoverySurface(
            sessionReady,
            directDiscoveryLaunchNode != null,
          ) === "unavailable" ? (
          <HomeworkBoardUnavailable
            wayBack={wayUp}
            childName={
              state.childName ??
              selectedChildName ??
              childNameFromId(adventureChildId)
            }
            error="discovery_launch_artifact_unavailable"
          />
        ) : (
          <div className="w-screen h-screen overflow-hidden relative bg-zinc-950" />
        )
      ) : preparation.screen ? preparation.screen : targetedBoardHeldForPreparation ? (
        <div className="h-screen w-screen">
          <BoardBuildingWait childId={adventureChildId} status={generationProgress.status} {...waitingDoorFacts(plannerBoardPacket)}
            onReady={refreshPlannerBoardPacket} onRest={finishHomeworkSession}/>
        </div>
      ) : (
        <div className="w-screen h-screen overflow-hidden relative bg-zinc-950">
          {!plannerBoardLaunch && !postActivityEngagement ? (
            <FarmButton place="map" farm={creatureSnapshot?.farm} closedBy={creatureSnapshot?.farmClosedBy} onClosedTap={farmClosedTap} onOpen={() => setPetFarmOpen(true)} />
          ) : null}
          <AdventureBoardExperience
            packet={plannerBoardPacket}
            completedNodeIds={locallyCompletedPlannerNodeIds}
            parentPreview={parentPreviewActive}
            showParentPreviewBanner={plannerBoardLaunch == null}
            showCompanion={false}
            idlePose="center"
            onNodeClick={handlePlannerBoardNodeClick}
            onChoiceClick={handlePlannerBoardChoiceClick}
            onChoiceVisibilityChange={handlePlannerBoardChoiceVisibilityChange}
            holdCeremony={plannerBoardLaunch != null || preparation.screen != null}
            onUnlockCeremony={(event) => {
              console.log(" 🎮 [AdventureBoard] unlock_ceremony", event);
              // The server log is the only proof a ceremony played on the kiosk (BUGS.md S21).
              sendMessage("game_event", { event: { type: "unlock_ceremony", payload: { kind: event.kind, nodeId: event.nodeId, label: event.label } } });
              if (!generatedMathSoundMuted) {
                playUnlockCeremonySfx(event.kind);
              }
            }}
          />
          {rewardBreakPick && adventureChildId ? (
            <RewardBreakPicker
              childId={adventureChildId}
              onClose={() => setRewardBreakPick(null)}
              onPick={(game) => {
                const pick = rewardBreakPick;
                setRewardBreakPick(null);
                launchPlannerBoardNode({ ...pick.node, gameFile: game.file }, pick.replayNonce);
              }}
            />
          ) : null}
          {targetedMathGenerationPending && !plannerBoardLaunch && !postActivityEngagement && <div className="absolute top-4 z-20 max-w-sm" style={{ left: WAY_BACK_CLEAR_PX }}><LearningPreparationStatus {...generationProgress} onCheck={generationProgress.checkNow} onFinish={finishHomeworkSession}/></div>}
        </div>
      ));
    } else if (plannerBoardPacketState.loading) {
      main = adventureLoadingMain;
    } else {
      // Human-caught invariant: Storybook proves the JSON board can render, but only the live App branch can prove old-board fallback is gone.
      main = (
        <HomeworkBoardUnavailable
          wayBack={wayUp}
          childName={
            state.childName ??
            selectedChildName ??
            childNameFromId(adventureChildId)
          }
          error={
            plannerBoardPacketState.error ??
            (homeworkBoardUnavailable ? "active_adventure_board_required" : null)
          }
        />
      );
    }
  } else if (state.phase === "connecting") {
    main = (
      <div className="w-screen h-screen overflow-hidden relative bg-zinc-950">
        {theaterLoadingEnabled ? (
          <SessionLoadingOverlay
            childName={state.childName ?? selectedChildName ?? "Sunny"}
            avatarImagePath={profileAvatarImagePath}
            accentColor={state.companion?.accentColor}
            accentBg={state.companion?.accentBg}
            voiceReady={false}
            mapReady={mapReady}
            assetsReady={loadingAssetsReady}
            paletteSeed={selectedChildName ?? state.childName ?? "sunny"}
            onSafetyRelease={() => {
              if (mapReady) setLoadingSafetyReleased(true);
            }}
            onHardRelease={() => {
              setSessionReady(true);
              releaseCompanionAudioPlayback();
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center bg-gray-50">
            <div className="text-center">
              <div className="animate-pulse text-2xl mb-2">🌟</div>
              <p className="text-gray-600">
                {state.loadingMessage ?? "Connecting..."}
              </p>
            </div>
          </div>
        )}
      </div>
    );
  } else if (state.phase === "active") {
    main = (
      <div className="w-screen h-screen overflow-hidden relative">
        {(isCanvasTestMode || state.debugMode) && (
          <CanvasTestOverlay
            sendMessage={sendMessage}
            forceVisible={state.debugMode}
          />
        )}
        <SessionScreen
          childName={state.childName ?? ""}
          companion={state.companion}
          companionText={state.companionText}
          interimTranscript={state.interimTranscript}
          correctStreak={state.correctStreak}
          canvas={state.canvas}
          blackboard={state.blackboard}
          reward={state.reward}
          sessionPhase={state.sessionPhase}
          sessionState={state.sessionState}
          micMuted={micMuted}
          onToggleMicMute={toggleMicMute}
          onBargeIn={bargeIn}
          onEndSession={endSession}
          onCanvasDone={sendCanvasDone}
          onWorksheetAnswer={submitWorksheetAnswer}
          onOverlayFieldChange={handleOverlayFieldChange}
          sendMessage={sendMessage}
          readingCanvas={state.readingCanvas}
          storyImageLoading={state.storyImageLoading}
          storyImageUrl={state.storyImageUrl}
          storyImageFailed={state.storyImageFailed}
          accentColor={state.companion?.accentColor ?? "#7C3AED"}
          accentBg={state.companion?.accentBg ?? "#F3E8FF"}
          sessionTheme={null}
        />
      </div>
    );
  }

  const boardMapCompanionCompact =
    homeworkBoardMode &&
    plannerBoardPacket != null &&
    plannerBoardLaunch == null &&
    !homeworkSessionFinished;
  const companionSummonedNow = boardMapCompanionCompact
    ? state.companionPresence === "summoned"
    : plannerBoardLaunch == null || state.companionPresence === "summoned";
  const sidekickEntry = creatureSnapshot?.den.sidekickId
    ? creatureSnapshot.den.creatures.find((creature) => creature.creatureId === creatureSnapshot.den.sidekickId)
    : undefined;
  const sidekickSpecies = sidekickEntry ? CREATURE_CATALOG.find((species) => species.id === sidekickEntry.creatureId) : undefined;
  const companionPortraitMode =
    preparationScreenActive ||
    boardMapCompanionCompact ||
    karaokeReadingActive ||
    diagFlowGameOpen != null ||
    plannerBoardLaunch != null ||
    (state.phase === "active" && state.canvas.mode === "pronunciation");

  // Muted by voice she can be on a screen without the portrait and its tap (her doors, her farm, a free board): one picture is the way back.
  const mutedPortraitShown = companionPortraitMode && effectiveCompanion != null && !(subjectHallway.shown && !tutorRoad) && !orbCompanionInScene && !petFarmOpen;
  const studyingAlone = ["check", "score_sheet", "lesson", "practice"].includes(tutorScreen?.stage ?? ""); // her companion is silent there by rule, and nothing covers her work

  return (
    <>
      {state.warning ? (
        <div
          style={{
            position: "fixed",
            top: 12,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 10000,
            padding: "10px 16px",
            borderRadius: 12,
            background: "rgba(120, 53, 15, 0.94)",
            color: "#fff7ed",
            fontSize: 14,
            fontWeight: 600,
            boxShadow: "0 8px 24px rgba(0,0,0,0.24)",
          }}
        >
          {state.warning}
        </div>
      ) : null}
      <CompanionCareProvider
        childId={activeProfileChildId}
        profile={{
          companionCare: profileCompanionCare,
          care_plan: { companion_care: profileCompanionCare },
        }}
        onCareChange={setProfileCompanionCare}
        onTamagotchiChange={setProfileTamagotchi}
        onCurrencyChange={setProfileCompanionCurrency}
        onFeedEvent={(event) => {
          console.log(
            "  🎮 [companion-care] feed event",
            event.itemId,
            event.animation?.reference ?? "none",
          );
          sendMessage("companion_care_event", {
            itemId: event.itemId,
            animation: event.animation,
            animationEventId: event.animationEventId,
            companionCare: event.companionCare,
            preview: event.preview,
          });
        }}
      >
      {main}
      <LevelPathExperience
        childId={activeProfileChildId ?? adventureChildId}
        progression={state.progression}
        companionCommands={mergedCompanionCommands}
        showTrigger={
          homeworkBoardMode &&
          !directDiscoveryMode &&
          !targetedMathGenerationPending &&
          plannerBoardLaunch == null &&
          !homeworkSessionFinished &&
          !preparationScreenActive &&
          !subjectHallway.shown
        }
      />
      <CompanionEconomyControls
        visible={homeworkBoardMode && !homeworkSessionFinished && plannerBoardLaunch == null && !subjectHallway.shown && !preparationScreenActive}
        companionName={
          plannerBoardPacket?.childChart.companion.displayName ??
          (effectiveCompanion?.companionId
            ? effectiveCompanion.companionId.charAt(0).toUpperCase() +
              effectiveCompanion.companionId.slice(1)
            : undefined) ??
          "Elli"
        }
        tamagotchi={profileTamagotchi ?? DEFAULT_TAMAGOTCHI}
        balance={profileCompanionCurrency}
      />
      {adventureMapEnabled &&
      diagMapPanelEnabled &&
      (adventureChildId !== null ||
        import.meta.env.VITE_DIAG_READING === "true") ? (
        <div
          style={{
            display:
              import.meta.env.VITE_DIAG_READING === "true" ? "none" : "contents",
          }}
        >
          <DiagPanel
            startSession={startSession}
            endSession={endSession}
            voiceActive={state.phase === "active"}
            onCameraAct={handleDiagCamera}
            onTestReading={() => openDiagFlowGame("reading")}
            onTestPronunciation={() => openDiagFlowGame("pronunciation")}
            onTestWordRadar={() => openDiagFlowGame("word-radar")}
            onTestWordle={() => openDiagFlowGame("wordle")}
            onTestWheelOfFortune={() => openDiagFlowGame("wheel-of-fortune")}
          />
        </div>
      ) : null}
      {/* DOOR-01: at her doors there is no portrait at all; she talks to her companion directly there. */}
      {subjectHallway.shown && !tutorRoad ? null : (
      <CompanionLayerWithCare
        childId={activeProfileChildId}
        companion={effectiveCompanion}
        toggledOff={homeworkSessionFinished || orbCompanionInScene || petFarmOpen}
        mode={companionPortraitMode ? "portrait" : "full"}
        idlePose={homeworkBoardMode ? "flank" : "center"}
        karaokeActive={
          state.phase === "active" &&
          state.canvas.mode === "karaoke" &&
          !state.karaokeStoryComplete
        }
        companionEvents={mergedCompanionEvents}
        correctStreak={state.correctStreak}
        companionCommands={mergedCompanionCommands}
        activeNodeScreen={activeNodeScreen}
        analyserNodeRef={analyserNodeRef}
        speechBubbleText={preparationScreenActive ? null : companionBubbleText}
        micMuted={companionSpeechMuted || voiceGameCompanionSpeechMuted}
        companionMuted={companionSpeechMuted}
        muteControlKind="companion"
        onToggleMute={toggleCompanionSpeechMute}
        summoned={
          boardMapCompanionCompact
            ? state.companionPresence === "summoned"
            : plannerBoardLaunch == null || state.companionPresence === "summoned"
        }
        onSummon={
          plannerBoardLaunch || boardMapCompanionCompact
            ? () => setCompanionPresence("summoned", "tap")
            : undefined
        }
        onDismiss={
          plannerBoardLaunch || boardMapCompanionCompact
            ? () => setCompanionPresence("collapsed")
            : undefined
        }
      />
      )}
      </CompanionCareProvider>
      {companionSpeechMuted && !mutedPortraitShown && !homeworkSessionFinished && !studyingAlone ? (
        <CompanionMutedButton onUnmute={toggleCompanionSpeechMute} />
      ) : state.companionResting && !(mutedPortraitShown && !companionSummonedNow) && !homeworkSessionFinished && !studyingAlone ? (
        <CompanionRestingButton onWake={() => setCompanionPresence("summoned", "tap")} />
      ) : null}
      {/* Her pet farm (2026-12-27): its round button at her doors and on her map; the farm covers everything until she leaves it. */}
      {subjectHallway.shown && !onDoorTrip && !homeworkSessionFinished && !petFarmOpen && (!tutorScreen || tutorScreen.stage === "door") ? (
        <>
        <FarmButton place="doors" farm={creatureSnapshot?.farm} closedBy={creatureSnapshot?.farmClosedBy} onClosedTap={farmClosedTap} onOpen={() => setPetFarmOpen(true)} />
        <TutorDoorsDone math={mathLight} spelling={spellingLight} japanese={japaneseLight} homeworkDone={homeworkAllLocked(plannerBoardPacket?.subjects ?? [])} />
        </>
      ) : null}
      {petFarmOpen && adventureChildId && !homeworkSessionFinished ? (
        <PetFarmOverlay childId={adventureChildId} onClose={() => { setPetFarmOpen(false); refreshCreatures(); }} />
      ) : null}
      {sidekickEntry && sidekickSpecies && !homeworkSessionFinished && !petFarmOpen && !subjectHallway.shown ? (
        <SidekickBuddy
          creature={sidekickSpecies}
          nickname={sidekickEntry.nickname}
          cheerKey={sidekickCheer}
          companionSize={companionPortraitMode && effectiveCompanion ? (companionSummonedNow ? 188 : 68) : 0}
          onDismiss={() => {
            if (!adventureChildId) return;
            void sendDenAction(adventureChildId, { action: "dismiss" })
              .then(refreshCreatures)
              .catch((error: unknown) => console.error(" 🎮 [creatures] [sidekick] [dismiss-failed]", error));
          }}
        />
      ) : null}
      {isRewardDiagEnabled() ? (
        <>
          <RewardDiagBridge />
          <RewardTriggerPanel childId={activeProfileChildId ?? ""} />
        </>
      ) : null}
      {diagFlowGameOpen === "reading" ? (
        <FlowGameOverlay onBack={closeDiagFlowGame}>
          <KaraokeReadingCanvas
            words={DIAG_READING_TEST_WORDS}
            interimTranscript={liveFlowStt}
            sendMessage={sendMessage}
            backgroundImageUrl="https://images.unsplash.com/photo-1448375240586-882707db888b?w=1600"
            accentColor={state.companion?.accentColor}
            fontSize={state.readingCanvas.fontSize}
            lineHeight={state.readingCanvas.lineHeight}
            wordsPerLine={state.readingCanvas.wordsPerLine}
            storyTitle="Chimpanzees"
            onComplete={closeDiagFlowGame}
          />
        </FlowGameOverlay>
      ) : null}
      {diagFlowGameOpen === "pronunciation" ? (
        <FlowGameOverlay onBack={closeDiagFlowGame}>
          <PronunciationGameCanvas
            words={DIAG_PRONUNCIATION_WORDS}
            interimTranscript={liveFlowStt}
            sendMessage={sendMessage}
            backgroundImageUrl={state.canvas.backgroundImageUrl}
            accentColor={state.companion?.accentColor}
            onComplete={(result) => {
              sendMessage("pronunciation_complete", result);
              closeDiagFlowGame();
            }}
            onExit={closeDiagFlowGame}
          />
        </FlowGameOverlay>
      ) : null}
      {wordRadarDiagOpen ? (
        <FlowGameOverlay onBack={closeDiagFlowGame}>
          <WordRadar
            items={DIAG_WORD_RADAR_ITEMS}
            interimTranscript={liveFlowStt}
            sendMessage={sendMessage}
            autoStart={state.diagGameSessionReady}
            timerSeconds={
              profileWordRadar?.showTimer === true
                ? profileWordRadar.timerSeconds
                : undefined
            }
            showKeyboard={profileWordRadar?.showKeyboard ?? false}
            inputMode={profileWordRadar?.inputMode}
            voiceCaptureAvailable={state.microphoneAvailable === true}
            personalBests={profileWordRadar?.personalBests ?? {}}
            childId={activeProfileChildId ?? ""}
            onComplete={(result) => {
              console.log("  🎮 [DiagPanel] WordRadar result", result);
              setWordRadarDiagOpen(false);
            }}
          />
        </FlowGameOverlay>
      ) : null}
      {bossDrop ? <BossDropReveal drop={bossDrop} onDone={() => setBossDrop(null)} /> : null}
      {!homeworkSessionFinished && plannerBoardLaunch?.node.type === "word-radar" ? (
        <FlowGameOverlay onBack={handlePlannerBoardOverlayBack} backLabel={directDiscoveryMode ? "Leave Discovery" : "Back to map"} completionNavigation={postActivityEngagement ? {completed:postActivityEngagement.outcome.completed,ownsBack:!directDiscoveryMode} : undefined}>
          <WordRadar
            key={`${plannerBoardLaunch.node.id}:${plannerBoardLaunch.replayNonce}`}
            assessmentMode={directDiscoveryMode || plannerBoardLaunch.node.spellingAssessment === true}
            practiceCapture={plannerBoardPacket?.activeSessionPlan?.domain === "spelling" && !directDiscoveryMode && plannerBoardLaunch.node.spellingAssessment !== true}
            onAssessmentAttempt={handleSpellingDiscoveryAttempt}
            autoStart={directDiscoveryMode || plannerBoardLaunch.node.spellingAssessment ? sessionReady : undefined}
            items={
              plannerBoardLaunch.node.wordRadarItems ??
              (plannerBoardLaunch.node.words ?? []).map((word) => ({
                display: word,
                acceptedResponses: [word.toLowerCase()],
                label: "Spelling",
              }))
            }
            interimTranscript={liveFlowStt}
            sendMessage={sendMessage}
            timerSeconds={
              plannerBoardLaunch.node.wordRadarConfig?.showTimer
                ? plannerBoardLaunch.node.wordRadarConfig.timerSeconds
                : undefined
            }
            showKeyboard={
              plannerBoardLaunch.node.wordRadarConfig?.inputMode === "keyboard"
            }
            inputMode={plannerBoardLaunch.node.wordRadarConfig?.inputMode}
            voiceCaptureAvailable={state.microphoneAvailable === true}
            speakStyle={plannerBoardLaunch.node.wordRadarConfig?.speakStyle}
            recallMode={plannerBoardLaunch.node.wordRadarConfig?.recallMode}
            hideWordDuringResponse={
              plannerBoardLaunch.node.wordRadarConfig?.hideWordDuringResponse
            }
            requiresCapturedResponse={
              plannerBoardLaunch.node.wordRadarConfig?.requiresCapturedResponse
            }
            launchToken={plannerBoardLaunch.completionId}
            nodeId={plannerBoardLaunch.node.id}
            planId={plannerBoardLaunch.node.planId}
            targetLane={plannerBoardLaunch.node.targetLane}
            wordRadarConfig={plannerBoardLaunch.node.wordRadarConfig}
            personalBests={profileWordRadar?.personalBests ?? {}}
            childId={activeProfileChildId ?? adventureChildId ?? ""}
            onComplete={(result) => {
              if (directDiscoveryMode) {
                void startDiscoveryAcademicCompletion().catch(error => console.error(" 🎮 [spelling-discovery] [completion] [retry-needed]", error));
                showPlannerBoardEngagementOverlay(plannerBoardLaunch.node, { completed: true });
                return;
              }
              console.log(" 🎮 [AdventureBoard] word_radar_complete", {
                nodeId: plannerBoardLaunch.node.id,
                accuracy: result.accuracy,
                wordsAttempted: result.rawResults.length,
              });
              completePlannerBoardActivity({
                completed: true,
                accuracy: result.accuracy,
                wordsAttempted: result.rawResults.length,
                targetResults: result.targetResults,
              });
            }}
          />
          {postActivityEngagement ? (
            <PostActivityEngagementOverlay
              title={postActivityEngagement.title}
              outcome={postActivityEngagement.outcome}
              stats={postActivityEngagement.stats}
              canReplay={!directDiscoveryMode}
              showBackAction={!directDiscoveryMode}
              canTryHarder={postActivityEngagement.canTryHarder}
              onAction={handlePlannerBoardPostActivityAction}
              onFinished={handlePlannerBoardFinished}
              holdFinish={discoveryRewardsPending}
              coinAward={nodeChest ? null : postActivityEngagement.coinAward}
              treasure={nodeChest || creatureEncounter ? (finish) => (
                <ChestThenCreature
                  renderChest={nodeChest ? (collect) => (
                    <NodeTreasureChest
                      {...chestFromServer(nodeChest)}
                      onOpened={() => { if (nodeChest.bonus && nodeChest.homeworkId && nodeChest.nodeId) sendMessage("reward_drop", { homeworkId: nodeChest.homeworkId, nodeId: nodeChest.nodeId }); }}
                      onCollect={collect}
                    />
                  ) : null}
                  encounter={creatureEncounter}
                  childId={adventureChildId ?? ""}
                  companion={effectiveCompanion}
                  onFinish={() => { setCreatureEncounter(null); refreshCreatures(); finish(); }}
                  onCompanionInScene={setOrbCompanionInScene}
                />
              ) : null}
            />
          ) : null}
        </FlowGameOverlay>
      ) : null}
      {!homeworkSessionFinished && plannerBoardLaunch?.node.type === "pronunciation" ? (
        <FlowGameOverlay onBack={handlePlannerBoardOverlayBack} backLabel="Back to map">
          <PronunciationGameCanvas
            key={`${plannerBoardLaunch.node.id}:${plannerBoardLaunch.replayNonce}`}
            words={(plannerBoardLaunch.node.words ?? []).slice(
              0,
              plannerBoardLaunch.node.pronunciationConfig?.baseWordCount ??
                Math.max(3, plannerBoardLaunch.node.words?.length ?? 0),
            )}
            replayWords={plannerBoardLaunch.node.words ?? []}
            pronunciationConfig={plannerBoardLaunch.node.pronunciationConfig}
            interimTranscript={liveFlowStt}
            settleTailMs={600}
            sendMessage={sendMessage}
            backgroundImageUrl={state.canvas.backgroundImageUrl}
            accentColor={state.companion?.accentColor}
            onComplete={(result) => {
              sendMessage(
                "pronunciation_complete",
                result as unknown as Record<string, unknown>,
              );
              console.log(" 🎮 [AdventureBoard] pronunciation_complete", {
                nodeId: plannerBoardLaunch.node.id,
                accuracy: result.accuracy,
                wordsAttempted: result.wordsAttempted,
              });
              // The stop counts as done, like every other game (BUGS.md 2026-11-08).
              completePlannerBoardActivity(pronunciationBoardCompletion(result, plannerBoardLaunch.node.spellingItemBindings ?? []));
            }}
            onPostActivityAction={(action, result) => {
              recordPlannerBoardPostActivityAction(action, plannerBoardLaunch.node, {
                completed: result.runEndedReason !== "timer",
                accuracy: result.accuracy > 1 ? result.accuracy / 100 : result.accuracy,
                activePlayTimeMs: result.timeSurvivedMs,
                frustrationScore: result.runEndedReason === "timer" ? 0.7 : 0.1,
              });
            }}
            onExit={closePlannerBoardLaunch}
          />
        </FlowGameOverlay>
      ) : null}
      {!homeworkSessionFinished && plannerBoardLaunch?.iframeUrl ? (
        <FlowGameOverlay
          onBack={handlePlannerBoardOverlayBack}
          completionNavigation={postActivityEngagement ? {completed:postActivityEngagement.outcome.completed,ownsBack:!directDiscoveryMode && !probeBoardMode} : undefined}
          backLabel={directDiscoveryMode ? "Leave Discovery" : "Back to map"}
        >
          <div
            data-testid="generated-activity-safe-area"
            style={{
              position: "absolute",
              inset: 0,
              background: "#020617",
            }}
          >
            <div
              data-testid="generated-activity-frame"
              style={{
                position: "absolute",
                inset: 0,
                left: WAY_BACK_CLEAR_PX, // a made game may put its question in any corner, so the way back stands beside it
                right: state.companionPresence === "summoned" ? 220 : 0,
                transition: "right 180ms ease",
              }}
            >
              <iframe
                key={`${plannerBoardLaunch.node.id}:${plannerBoardLaunch.replayNonce}:${rewardBreakRound}`}
                ref={adventureGameIframeRef}
                title={plannerBoardLaunch.node.type}
                src={plannerBoardLaunch.iframeUrl}
                onLoad={handlePlannerBoardIframeLoad}
                style={{ width: "100%", height: "100%", border: "none", background: "transparent" }}
              />
            </div>
          </div>
          {!postActivityEngagement && adventureChildId && rewardBreakArcadeTerms(plannerBoardLaunch.node) ? (
            <ArcadeClock
              key={plannerBoardLaunch.completionId}
              childId={adventureChildId}
              playId={plannerBoardLaunch.completionId}
              gameMode={(plannerBoardLaunch.node.gameFile ?? "space-invaders.html").replace(/\.html$/, "")}
              active
              freeSeconds={rewardBreakArcadeTerms(plannerBoardLaunch.node)!.freeSeconds}
              onLeave={finishRewardBreak}
            />
          ) : null}
          {postActivityEngagement ? (
            <PostActivityEngagementOverlay
              title={postActivityEngagement.title}
              outcome={postActivityEngagement.outcome}
              stats={postActivityEngagement.stats}
              canReplay={!directDiscoveryMode && !probeBoardMode}
              showBackAction={!directDiscoveryMode && !probeBoardMode}
              canTryHarder={postActivityEngagement.canTryHarder}
              onAction={handlePlannerBoardPostActivityAction}
              onFinished={handlePlannerBoardFinished}
              holdFinish={discoveryRewardsPending}
              coinAward={nodeChest ? null : postActivityEngagement.coinAward}
              treasure={nodeChest || creatureEncounter ? (finish) => (
                <ChestThenCreature
                  renderChest={nodeChest ? (collect) => (
                    <NodeTreasureChest
                      {...chestFromServer(nodeChest)}
                      onOpened={() => { if (nodeChest.bonus && nodeChest.homeworkId && nodeChest.nodeId) sendMessage("reward_drop", { homeworkId: nodeChest.homeworkId, nodeId: nodeChest.nodeId }); }}
                      onCollect={collect}
                    />
                  ) : null}
                  encounter={creatureEncounter}
                  childId={adventureChildId ?? ""}
                  companion={effectiveCompanion}
                  onFinish={() => { setCreatureEncounter(null); refreshCreatures(); finish(); }}
                  onCompanionInScene={setOrbCompanionInScene}
                />
              ) : null}
            />
          ) : null}
        </FlowGameOverlay>
      ) : null}
      {diagFlowGameOpen === "wordle" && diagWordleUrl ? (
        <FlowGameOverlay onBack={closeDiagFlowGame}>
          <iframe
            ref={adventureGameIframeRef}
            title="Wordle"
            src={diagWordleUrl}
            style={{ width: "100%", height: "100%", border: "none", background: "transparent" }}
          />
        </FlowGameOverlay>
      ) : null}
      {diagFlowGameOpen === "wheel-of-fortune" && diagWheelUrl ? (
        <FlowGameOverlay onBack={closeDiagFlowGame}>
          <iframe
            ref={adventureGameIframeRef}
            title="Wheel of Fortune"
            src={diagWheelUrl}
            style={{ width: "100%", height: "100%", border: "none", background: "transparent" }}
          />
        </FlowGameOverlay>
      ) : null}
    </>
  );
}

export default App;

/** The look the board portrait last said it draws (2026-11-15, W8); null until it says. */
function useCompanionLookShown(): { outfit: string; accessory: string } | null {
  const [look, setLook] = useState<{ outfit: string; accessory: string } | null>(null);
  useEffect(() => {
    const onShown = (event: Event) => {
      const detail = (event as CustomEvent<{ outfit?: unknown; accessory?: unknown }>).detail;
      if (detail && typeof detail.outfit === "string" && typeof detail.accessory === "string") setLook({ outfit: detail.outfit, accessory: detail.accessory });
    };
    window.addEventListener(COMPANION_LOOK_SHOWN_EVENT, onShown);
    return () => window.removeEventListener(COMPANION_LOOK_SHOWN_EVENT, onShown);
  }, []);
  return look;
}

