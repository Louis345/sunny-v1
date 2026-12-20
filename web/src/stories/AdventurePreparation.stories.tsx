import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState, type ReactNode } from "react";
import { AdventurePreparationScreen, type AdventurePreparationScreenProps, type PreparationItem } from "../components/AdventurePreparation/AdventurePreparationScreen";
import { type PreparationEvent, type PreparationState } from "../components/AdventurePreparation/adventurePreparationMachine";
import { useAdventurePreparation } from "../components/AdventurePreparation/useAdventurePreparation";
import { BoardBuildingWait } from "../components/AdventurePreparation/BoardBuildingWait";
import { SubjectDoorsGate } from "../components/SubjectDoors/SubjectDoorsGate";
import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import type { SubjectDoor } from "../../../src/shared/subjectDoor";
import type { GenerationStatus } from "../hooks/useAdaptiveMathGenerationRefresh";

/**
 * "Getting your next adventure ready": the wait between Discovery and the new map.
 * Storybook states for the app's visual-only wait. The real 3D Elli remains global;
 * these stories may inject a labelled stand-in without adding a speech bubble.
 */
const meta = { title: "Learning Journey/Adventure Preparation", parameters: { layout: "centered" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const WORDS = ["because", "friend", "said", "again", "could", "light", "night", "house", "school", "there", "where"];
const items: PreparationItem[] = WORDS.map(face => ({ face, spoken: face }));
const stops = [{ activityType: "spell-check" }, { activityType: "word-radar" }, { activityType: "letter-rush" }, { activityType: "visual-explainer" }];
const SIZES = { kiosk: [1200, 780], tablet: [768, 1024], phone: [390, 844] } as const;
const noop = () => undefined;
const ElliPlaceholder = () => <div className="ap-elli-placeholder" style={{ width: "100%", height: "100%" }}>Elli stands here<br />(real 3D companion)</div>;

function Frame({ size, children }: { size: keyof typeof SIZES; children: ReactNode }) {
  const [width, height] = SIZES[size];
  return <div style={{ width, height, borderRadius: 28, overflow: "hidden", boxShadow: "0 30px 80px -30px rgba(13,10,30,.6)" }}>{children}</div>;
}

function screenFor(state: PreparationState, extra: Partial<AdventurePreparationScreenProps> = {}): AdventurePreparationScreenProps {
  const ready = extra.ready ?? (state === "ready" ? 4 : state === "long" ? 3 : state === "build" || state === "help" || state === "stop" ? 2 : 0);
  return {
    state, items, reviewed: state === "look" ? [0, 1, 2, 3, 4, 5, 6] : [], stops: state === "look" || state === "plan" ? [] : stops, ready,
    elapsedLabel: state === "ready" ? "3 min 12 s" : state === "long" ? "6 min" : "1 min so far",
    elliSlot: <ElliPlaceholder />,
    onHearItem: item => console.info("[story] hear", item.spoken), onStop: noop, onTryAgain: noop, onBye: noop, onLetsGo: noop,
    ...extra,
  };
}

const kiosk = (state: PreparationState, extra?: Partial<AdventurePreparationScreenProps>): Story => ({
  render: () => <Frame size="kiosk"><AdventurePreparationScreen {...screenFor(state, extra)} /></Frame>,
});

export const S01LookingAtWhatYouDid = kiosk("look");
export const S02PlanningYourMap = kiosk("plan");
export const S03BuildingYourActivities = kiosk("build");
export const S04YourMapIsReady = kiosk("ready");
export const S05TakingLonger = kiosk("long");
export const S06BuildingPaused = kiosk("help");
export const S07StopForNow = kiosk("stop");
export const S08TabletBuilding: Story = { render: () => <Frame size="tablet"><AdventurePreparationScreen {...screenFor("build")} /></Frame> };
export const S09PhoneBuilding: Story = { render: () => <Frame size="phone"><AdventurePreparationScreen {...screenFor("build")} /></Frame> };
export const S10PhoneBuildingPaused: Story = { render: () => <Frame size="phone"><AdventurePreparationScreen {...screenFor("help")} /></Frame> };
export const S11TabletReady: Story = { render: () => <Frame size="tablet"><AdventurePreparationScreen {...screenFor("ready")} /></Frame> };

/** As in the app: no slot content; Sunny's real portrait Elli is a 120×120 circle fixed 16px from the bottom-right. */
const PortraitStandIn = () => <div aria-hidden="true" style={{ position: "absolute", right: 16, bottom: 16, width: 120, height: 120, borderRadius: "50%", background: "radial-gradient(circle at 35% 30%, #ffe9d9, #f9b6a3 60%, #e07a5f)", boxShadow: "0 0 0 3px rgba(255,255,255,.25)", display: "grid", placeItems: "center", font: "600 13px Lexend, sans-serif", color: "#7a2f1f" }}>Elli portrait</div>;
const inApp = (size: keyof typeof SIZES, state: PreparationState): Story => ({
  render: () => <Frame size={size}><div style={{ position: "relative", width: "100%", height: "100%" }}><AdventurePreparationScreen {...screenFor(state, { elliSlot: undefined })} /><PortraitStandIn /></div></Frame>,
});
export const S12InAppKioskWithPortrait = inApp("kiosk", "build");
export const S13InAppTabletWithPortrait = inApp("tablet", "build");
export const S14InAppPhoneWithPortrait = inApp("phone", "look");

/** Mock event driver: plays a whole wait through the real state machine. */
type Path = "happy" | "slow" | "failed" | "stop";
function replayScript(path: Path): Array<[number, PreparationEvent]> {
  const script: Array<[number, PreparationEvent]> = [[200, { type: "REVIEW_STARTED", total: WORDS.length }]];
  WORDS.forEach((_, index) => script.push([400, { type: "REVIEW_ITEM", index }]));
  script.push([800, { type: "REVIEW_DONE" }], [3000, { type: "PLAN_DONE", stops }]);
  const readyStep = (n: number): [number, PreparationEvent] => [3000, { type: "ACTIVITY_READY", n, total: stops.length }];
  if (path === "happy") script.push(readyStep(1), readyStep(2), readyStep(3), readyStep(4));
  if (path === "slow") script.push(readyStep(1), readyStep(2), [2500, { type: "SLOW" }], readyStep(3), [6000, { type: "ACTIVITY_READY", n: 4, total: 4 }]);
  if (path === "failed") script.push(readyStep(1), readyStep(2), [2500, { type: "FAILED", reason: "creator_timeout", retryable: true }]);
  if (path === "stop") script.push(readyStep(1), [1500, { type: "STOP" }], readyStep(2), readyStep(3), readyStep(4));
  return script;
}

function Replay({ path, speed, size }: { path: Path; speed: number; size: keyof typeof SIZES }) {
  const [spoken, setSpoken] = useState<string[]>([]);
  const { snapshot, send } = useAdventurePreparation({ subject: "spelling", say: line => setSpoken(lines => [...lines, line]) });
  useEffect(() => {
    let cancelled = false;
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    let at = 0;
    for (const [delay, event] of replayScript(path)) {
      at += delay / speed;
      timers.push(setTimeout(() => { if (!cancelled) send(event); }, at));
    }
    return () => { cancelled = true; timers.forEach(clearTimeout); };
  }, [path, speed, send]);
  if (!snapshot) return null;
  const ctx = snapshot.context;
  return (
    <div style={{ display: "flex", gap: 24, alignItems: "flex-start" }}>
      <Frame size={size}>
        <AdventurePreparationScreen
          {...screenFor(snapshot.value as PreparationState, { reviewed: ctx.reviewed, stops: ctx.stops, ready: ctx.ready })}
          onStop={() => send({ type: "STOP" })} onTryAgain={() => send({ type: "RETRY" })}
        />
      </Frame>
      <ol aria-label="Elli said" style={{ width: 260, font: "13px/1.5 Lexend, sans-serif", color: "#2a2440" }}>
        {spoken.map((line, i) => <li key={i}>{line}</li>)}
      </ol>
    </div>
  );
}

export const ReplayWholeWait: StoryObj<{ path: Path; speed: number; size: keyof typeof SIZES }> = {
  args: { path: "happy", speed: 1, size: "kiosk" },
  argTypes: { path: { control: "radio", options: ["happy", "slow", "failed", "stop"] }, speed: { control: "radio", options: [1, 10] }, size: { control: "radio", options: ["kiosk", "tablet", "phone"] } },
  render: args => <Replay key={`${args.path}:${args.speed}:${args.size}`} {...args} />,
};

/** Owner 2026-11-12: the same screen after a finished math board; each tile is her answer, read aloud as the problem. */
const mathItems: PreparationItem[] = [
  { face: "7", spoken: "Kit has 42 stickers. Each sheet holds 6. How many sheets?", correct: true, improved: true },
  { face: "8", spoken: "56 apples go into 7 bags equally. How many in each bag?", correct: true },
  { face: "6", spoken: "A coach splits 54 wrestlers into 9 equal teams. How many on each team?", correct: true },
  { face: "8", spoken: "63 cards are shared by 9 friends. How many does each friend get?", correct: false },
  { face: "9", spoken: "72 laps in 8 days, the same each day. How many laps a day?", correct: true },
  { face: "8", spoken: "48 medals in 6 rows. How many in each row?", correct: true },
];
const mathStops = [{ activityType: "generated-game" }, { activityType: "generated-game" }];
export const S13MathLookingAtWhatYouDid: Story = { render: () => <Frame size="kiosk"><AdventurePreparationScreen {...screenFor("look", { items: mathItems, reviewed: [0, 1, 2, 3, 4, 5] })} /></Frame> };
export const S14MathBuildingNextBoard: Story = { render: () => <Frame size="kiosk"><AdventurePreparationScreen {...screenFor("build", { items: mathItems, stops: mathStops, ready: 1 })} /></Frame> };
export const S15MathPhoneLooking: Story = { render: () => <Frame size="phone"><AdventurePreparationScreen {...screenFor("look", { items: mathItems, reviewed: [0, 1, 2, 3, 4, 5] })} /></Frame> };

// A real board (2026-11-15) as a report card: on her own, fixed it, with help, still growing; growth flower beside it.
const kidABoard5: PreparationItem[] = [
  { face: "60", spoken: "Round 64 to the nearest ten.", correct: true, own: true },
  { face: "70", spoken: "Round 67 to the nearest ten.", correct: true, own: true },
  { face: "60", spoken: "Round 58 to the nearest ten.", correct: true, own: true },
  { face: "500", spoken: "Round 462 to the nearest hundred.", correct: true, own: true },
  { face: "36", spoken: "A number problem.", correct: true, improved: true },
  { face: "70", spoken: "A number problem.", correct: true, improved: true },
  { face: "31", spoken: "A pattern problem.", correct: true, helped: true },
  { face: "50", spoken: "A number problem.", correct: true, helped: true },
  { face: "45", spoken: "A pattern problem.", correct: false },
];
export const S11ReportCardKidABoard5 = kiosk("look", { items: kidABoard5, reviewed: [], flower: { progress: 0.62, before: 0.45, drops: 6, thirst: 0, bloom: false } });
// The growth flower's states (2026-12-08 growth-flower ticket): seed, growing, thirsty, wilted, full bloom.
const flowerCard = (flower: NonNullable<AdventurePreparationScreenProps["flower"]>) => kiosk("look", { items: kidABoard5, reviewed: [], flower });
export const S16FlowerFirstBoard = flowerCard({ progress: 0.3, before: 0, drops: 6, thirst: 0, bloom: false });
export const S17FlowerThirsty = flowerCard({ progress: 0.7, before: 0.7, drops: 0, thirst: 1, bloom: false });
export const S18FlowerWilted = flowerCard({ progress: 1, before: 1, drops: 0, thirst: 2, bloom: true });
export const S19FlowerFullBloom = flowerCard({ progress: 1, before: 0.9, drops: 6, thirst: 0, bloom: true });
export const S12ReportCardTray = kiosk("build", { items: kidABoard5 });

// REL-03 (2026-12-10): her subject's door while its next board builds. Pictures only: flower, right words, a castle that
// fills on real server steps, the moon to rest, and the house button her doors draw over every waiting screen. Invented data.
const waitStatus = (phase: string, ready: number, total: number): GenerationStatus => ({
  phase, updatedAt: "story", nodes: Array.from({ length: total }, (_, index) => ({ nodeId: `n${index}`, status: index < ready ? "ready" : "preparing" })),
});
const waitDoors: SubjectDoor[] = [{ domain: "spelling", ready: true, building: false, testDate: null, current: true }];
const waitingDoor = (status: GenerationStatus, blocked = false): Story => ({
  render: () => (
    <Frame size="kiosk">
      <div style={{ position: "relative", width: "100%", height: "100%", transform: "translateZ(0)" }}>
        <SubjectDoorsGate childId="story-kid" subjects={waitDoors} inGame={false} waiting completedStops={4} companion={null}
          loadPacket={async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} })} sendEvent={noop}>
          <BoardBuildingWait childId="story-kid" status={status} blocked={blocked} onReady={async () => ({})} onRest={noop}
            flower={{ progress: 0.55, before: 0.55, drops: 0, thirst: 0, bloom: false }} rightWords={["lantern", "harbor", "pebble", "meadow", "candle"]} />
        </SubjectDoorsGate>
      </div>
    </Frame>
  ),
});
export const S20WaitingDoorPlanning = waitingDoor(waitStatus("targeted_planning", 0, 0));
export const S21WaitingDoorBuildingHalf = waitingDoor(waitStatus("board_generating", 2, 4));
export const S22WaitingDoorAlmostReady = waitingDoor(waitStatus("board_generating", 4, 4));
export const S23WaitingDoorBlocked = waitingDoor(waitStatus("needs_attention", 1, 4), true);
// REL-03 review: the preparation screen under her doors' house button, to check it never covers her leftmost word card.
export const S24PreparationWithHouseButton: Story = {
  render: () => (
    <Frame size="kiosk">
      <div style={{ position: "relative", width: "100%", height: "100%", transform: "translateZ(0)" }}>
        <SubjectDoorsGate childId="story-kid" subjects={waitDoors} inGame={false} waiting completedStops={4} companion={null}
          loadPacket={async () => ({ packet: {} as ChildExperiencePacket, apply: () => {} })} sendEvent={noop}>
          <AdventurePreparationScreen {...screenFor("build", { elliSlot: undefined })} />
        </SubjectDoorsGate>
      </div>
    </Frame>
  ),
};
