import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WayBack } from "../components/WayBack";
import { SESSION_GOODBYE_LIMIT_MS, pickerUrl, useSwitchChild } from "../hooks/useSwitchChild";
import { useAdventureState } from "../hooks/useAdventureState";
import { useSession } from "../hooks/useSession";
import type { KioskScreenReport } from "../utils/kioskScreenReport";

vi.mock("../components/Canvas", () => ({ gameIframeRef: { current: null } }));
beforeEach(() => { for (const kind of ["log", "warn", "error"] as const) vi.spyOn(console, kind).mockImplementation(() => undefined); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, "", "/"); });

/**
 * A new full screen must say how a child leaves it (lab invariant, 2026-12-27; the walk is wayBackBrowser.test.ts).
 * "way-back": it draws the shared control. Anything else is the reason it does not. A file that covers the screen and
 * is not here fails this test.
 */
const FULL_SCREENS: Record<string, string> = {
  "App.tsx": "way-back",
  "bonus/BonusLayer.tsx": "way-back",
  "components/BoardHomeButton.tsx": "way-back",
  "components/CallGamePlayer.tsx": "way-back",
  "components/FlowGameOverlay.tsx": "way-back",
  "components/HomeworkSessionRecovery.tsx": "way-back",
  "components/KioskIdleRest.tsx": "way-back",
  "components/SubjectDoors/SubjectDoorsGate.tsx": "way-back",
  "components/PetFarmOverlay.tsx": "way-back",
  "components/JapaneseMystery.tsx": "way-back",
  "bonus/PrizePick.tsx": "BonusLayer draws the way back over it",
  "FaceOffPage.tsx": "BoardHomeButton while loading and picking; the show has its own house in the same corner",
  "components/CompanionShowroom.tsx": "BoardHomeButton on the call page and in a call; the closet has its own back in the same corner",
  "components/CompanionVideoCallOverlay.tsx": "inside CompanionShowroom",
  "components/closet/ClosetStore.tsx": "its own back picture in the same corner",
  "components/ChildPicker.tsx": "the top level: there is nothing above it",
  "components/StartScreenWeather.tsx": "the sky behind the picker",
  "components/SessionLoadingOverlay.tsx": "App draws the way back over it",
  "components/AdventurePreparation/BoardBuildingWait.tsx": "inside SubjectDoorsGate",
  "components/AdventurePreparation/useAppAdventurePreparation.tsx": "inside SubjectDoorsGate",
  "components/SubjectDoors/SubjectHallway.tsx": "inside SubjectDoorsGate",
  "components/SubjectDoors/DoorPortal.tsx": "the flight through a door, about a second",
  "components/SubjectDoors/FaceTimeCard.tsx": "a card with its own close",
  "components/WordRadar.tsx": "inside FlowGameOverlay",
  "components/PronunciationGameCanvas.tsx": "inside FlowGameOverlay",
  "components/KaraokeReadingCanvas.tsx": "inside FlowGameOverlay",
  "components/PostActivityEngagementOverlay.tsx": "inside FlowGameOverlay; ends by itself",
  "components/LiveCreatureEncounter.tsx": "a reward that ends by itself, or after her throws (listed in docs/way-back-map.md)",
  "components/SparkOrbLearningShell.tsx": "inside LiveCreatureEncounter",
  "components/SparkOrbEncounterPost.tsx": "inside LiveCreatureEncounter",
  "components/BirthdayOrbGift.tsx": "inside LiveCreatureEncounter",
  "components/OrbCatcher3D.tsx": "inside BirthdayOrbGift",
  "components/TamagotchiSheet.tsx": "a sheet with its own close",
  "components/CompanionLayer.tsx": "her companion's picture, not a screen",
  "components/CallClock.tsx": "the call's clock, not a screen",
  "components/neon/NeonPickerStage.tsx": "inside CompanionShowroom and FaceOffPage",
  "components/CrystalAtelierChrome.tsx": "inside CompanionShowroom",
  "components/CompanionConnectFour.tsx": "inside CompanionShowroom",
  "components/NodeTransitionOverlay.tsx": "a wipe between screens, about a second",
  "components/Canvas.tsx": "the older non-homework sessions, not on the kiosk",
  "components/StoryImageFinale.tsx": "not used on any screen",
  "components/SlotMachineOverlay.tsx": "not used on any screen",
  "components/EggHatch3D.tsx": "not used on any screen",
  "components/PathCurve.tsx": "not used on any screen",
  "components/WorldBackground.tsx": "not used on any screen",
  "components/StorybookShowroomChrome.tsx": "grown-ups' page",
  "components/CompanionDiag.tsx": "grown-ups' page",
  "components/DiagReadingScreen.tsx": "grown-ups' page",
  "components/GameSandbox.tsx": "grown-ups' page",
  "components/LearningReportPage.tsx": "grown-ups' page",
  "components/ReturnedWorkPage.tsx": "grown-ups' page",
  "components/SpellingParentPage.tsx": "grown-ups' page",
  "components/VisualExplainer/VisualExplainerDemo.tsx": "grown-ups' page",
  "components/VisualExplainer/VisualExplainerMapDemo.tsx": "grown-ups' page",
};
const COVERS_THE_SCREEN = /fixed inset-0|inset: ?0|\b[hw]-screen|100vh|min-h-screen/;
const SRC = resolve(process.cwd(), "src");
const files = (dir: string): string[] => readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((entry) => {
  const name = dir ? `${dir}/${entry.name}` : entry.name;
  if (entry.isDirectory()) return ["tests", "stories", "storybook"].includes(entry.name) ? [] : files(name);
  return name.endsWith(".tsx") ? [name] : [];
});

describe("no screen without a way back", () => {
  it("every file that covers the screen says how a child leaves it", () => {
    const unlisted = files("").filter((name) => COVERS_THE_SCREEN.test(readFileSync(join(SRC, name), "utf8")) && !FULL_SCREENS[name]);
    expect(unlisted).toEqual([]);
  });

  it("the list is true: those files exist, and each that says so draws the shared control", () => {
    for (const [name, how] of Object.entries(FULL_SCREENS)) {
      expect(existsSync(join(SRC, name)), name).toBe(true);
      if (how === "way-back") expect(readFileSync(join(SRC, name), "utf8"), name).toContain("<WayBack");
      if (how.startsWith("BoardHomeButton")) expect(readFileSync(join(SRC, name), "utf8"), name).toContain("<BoardHomeButton");
    }
  });

  it("every screen the kiosk reports is walked: a new kind fails to compile here", () => {
    const up: Record<KioskScreenReport["screen"], string> = {
      hallway: "who is playing", board: "her doors", waiting: "her doors", activity: "her map", evaluation: "her doors",
      tutor: "her doors", loading: "her doors, or who is playing", unavailable: "who is playing", resting: "who is playing", farm: "where she opened it: her doors or her map", session: "not on the kiosk", japanese_mystery: "her doors",
    };
    expect(Object.values(up).every(Boolean)).toBe(true);
  });

  it("is one large picture, top left, with no words on it", () => {
    const onBack = vi.fn();
    render(<WayBack label="back to my doors" onBack={onBack} />);
    const back = screen.getByRole("button", { name: "back to my doors" });
    expect(back.textContent).toBe("");
    expect(back.style).toMatchObject({ position: "fixed", left: "16px", top: "16px", width: "84px", height: "84px" });
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe("changing child", () => {
  const start = (phase: string) => {
    const go = vi.fn(), endSession = vi.fn();
    const hook = renderHook((props: { phase: string }) => useSwitchChild({ childId: "kid-a", phase: props.phase, endSession, go }), { initialProps: { phase } });
    act(() => { hook.result.current.switchChild(); });
    return { ...hook, go, endSession };
  };

  it("ends her session first, and opens the picker only when the server has said goodbye", () => {
    const { go, endSession, rerender, result } = start("active");
    expect(endSession).toHaveBeenCalledTimes(1);
    expect(result.current.switching).toBe(true);
    expect(go).not.toHaveBeenCalled();
    act(() => { result.current.switchChild(); }); // a second tap
    expect(endSession).toHaveBeenCalledTimes(1);
    rerender({ phase: "ended" });
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("does not wait forever for the goodbye", () => {
    vi.useFakeTimers();
    const { go } = start("connecting");
    act(() => { vi.advanceTimersByTime(SESSION_GOODBYE_LIMIT_MS - 1); });
    expect(go).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("goes straight away when there is no session to end", () => {
    const { go, endSession } = start("ended");
    expect(endSession).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("the picker's address names no child, and wins over the child the kiosk was started for", () => {
    expect(pickerUrl("?child=kid-a&sunnyKioskToken=t%201&captions=1")).toBe("/?picker=1&sunnyKioskToken=t+1");
    window.history.replaceState(null, "", "/?picker=1&child=kid-a");
    const { result } = renderHook(() => useAdventureState({ phase: "picker", canvas: { mode: "idle" } }, true));
    expect(result.current.adventureChildId).toBeNull();
  });

  it("a session ended while it was still connecting never starts after its goodbye", () => {
    vi.useFakeTimers();
    const sockets: Array<{ readyState: number; sent: string[]; onopen?: () => void }> = [];
    vi.stubGlobal("WebSocket", class { static OPEN = 1; static CONNECTING = 0; readyState = 0; sent: string[] = []; constructor() { sockets.push(this); } send(data: string) { this.sent.push(JSON.parse(data).type); } close() { this.readyState = 3; } });
    vi.stubGlobal("AudioContext", class { state = "running"; resume() { return Promise.resolve(); } close() { return Promise.resolve(); } createGain() { return { connect() {}, gain: { value: 1 } }; } createAnalyser() { return { connect() {} }; } });
    const { result } = renderHook(() => useSession());
    act(() => { result.current.startSession("Kid"); });
    act(() => { result.current.endSession(); });
    act(() => { sockets.at(-1)!.readyState = 1; sockets.at(-1)!.onopen?.(); vi.advanceTimersByTime(1000); });
    expect(sockets.flatMap((socket) => socket.sent)).not.toContain("start_session");
  });
});
