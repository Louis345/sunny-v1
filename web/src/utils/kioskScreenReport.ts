import type { ChildExperiencePacket } from "../../../src/profiles/childExperiencePacket";
import type { PreparationWaitingReport } from "../components/AdventurePreparation/useAppAdventurePreparation";

/**
 * The tutor door's visible stage (12/19): a check sends only its progress, never its questions, answers or score sheet.
 * A practice set (TUTOR-02) is not a check: it sends the question on her screen, never its answer.
 */
export type TutorScreen = { stage: "door" | "curtain" | "pick" | "check" | "score_sheet" | "waiting" | "lesson" | "practice" | "prize"; door?: DoorLook; answered?: number; total?: number; question?: string;
  /** The road to her prize on the stage (TUTOR-04): her stars, and where her marker stands. */
  road?: { stars: number; total: number; at: RoadPlace; prize: string };
  /** Contract 85: which subject's own tutor door this is (absent = her first one), and that door's look beside the first one. */
  subject?: "spelling" | "japanese"; spellingDoor?: DoorLook;
  /** The same for her Japanese tutor door, when she has one. */
  japaneseDoor?: DoorLook; japaneseSpots?: Spots; japaneseLight?: DoorLight;
  /** Contract 91: the right answers her next star holds, of how many it takes. */
  spots?: Spots; spellingSpots?: Spots;
  /** Why a door that still opens has its light off, and that what is open is her last lesson again: no star either way. */
  light?: DoorLight; spellingLight?: DoorLight; again?: true };
/** making: closed while her next lesson is made; it lights by itself. */
export type DoorLook = "glowing" | "sleeping" | "making";
/**
 * Her door's light, for the rest of her hallway. work: a tap opens something for her. dark: asleep for this session though
 * the server has work. won / rest: nothing is left behind it until another day, with or without today's star. none: she
 * has no such door. off: anything else (her lesson is being made or may still come today, or it is not read yet).
 */
export type DoorLightNow = "work" | "dark" | "won" | "rest" | "none" | "off";
export type Spots = { right: number; of: number };
export type DoorLight = "earned" | "nothing-new";
/** Two tutor doors, one screen: a visit covers everything; in her hallway both doors are named. */
export function bothTutorScreens(first: TutorScreen | null, spelling: TutorScreen | null, japanese: TutorScreen | null = null): TutorScreen | null {
  const visit = [first, spelling, japanese].find((row) => row && row.stage !== "door");
  if (visit || !(spelling?.door || japanese?.door)) return visit ?? first;
  const named = (name: "spelling" | "japanese", row: TutorScreen | null) => row?.door ? { [`${name}Door`]: row.door, ...(row.light ? { [`${name}Light`]: row.light } : {}), ...(row.spots ? { [`${name}Spots`]: row.spots } : {}) } : {};
  return { ...(first ?? { stage: "door" as const }), ...named("spelling", spelling), ...named("japanese", japanese) };
}
export type RoadPlace = "stars" | "moon" | "challenge" | "prize";

/** What the kiosk is showing, as reported to Sunny. The only description of the screen Elli receives. */
export type KioskScreenReport = {
  screen: "loading" | "unavailable" | "evaluation" | "waiting" | "board" | "activity" | "resting" | "hallway" | "tutor" | "farm" | "session" | "japanese_mystery";
  boardId?: string;
  boardTitle?: string;
  nodeId?: string;
  activityTitle?: string;
  waiting?: PreparationWaitingReport;
  /** What the board portrait draws her wearing, by store name ("" = her own clothes / none); 2026-11-15, W8. */
  companionLook?: { outfit: string; accessory: string };
  /** Her board shows the home door back to her subject doors (2026-12-01). */
  homeDoor?: true;
  tutor?: TutorScreen;
};

/** Mirrors the App's own render decisions, so the report names the screen the child actually sees. */
export function kioskScreenReport(input: {
  packet: ChildExperiencePacket | null;
  packetLoading: boolean;
  sessionReady: boolean;
  directDiscovery: boolean;
  waiting: PreparationWaitingReport | null;
  heldStatusShown: boolean;
  launch: { nodeId: string; title?: string } | null;
  /** The session is over: the App renders its resting screen ahead of everything else. */
  finished?: boolean;
  companionLook?: { outfit: string; accessory: string } | null;
  /** Her subject doors are on screen (2026-12-01). */
  hallway?: boolean;
  /** Her board shows the home door to her subject doors. */
  homeDoor?: boolean;
  /** Her pet farm covers everything (2026-12-27). */
  farm?: boolean;
  /** The mystery behind her Japanese door covers everything. */
  mystery?: boolean;
  /** What the tutor door layer shows: its door on the hallway, or a stage covering everything under it. */
  tutor?: TutorScreen | null;
  /** False outside the homework board (the talk session screen); the kiosk reports its screen in every mode. */
  homeworkBoard?: boolean;
}): KioskScreenReport {
  const report = screenReportOf(input);
  return input.companionLook ? { ...report, companionLook: input.companionLook } : report;
}

function screenReportOf(input: Parameters<typeof kioskScreenReport>[0]): KioskScreenReport {
  if (input.finished) return { screen: "resting" };
  if (input.farm) return { screen: "farm" };
  if (input.mystery) return { screen: "japanese_mystery" };
  if (input.homeworkBoard === false) return { screen: "session" };
  if (input.tutor && input.tutor.stage !== "door") return { screen: "tutor", tutor: input.tutor };
  if (input.hallway && input.packet) return input.tutor ? { screen: "hallway", tutor: input.tutor } : { screen: "hallway" };
  if (!input.packet) return { screen: input.packetLoading ? "loading" : "unavailable" };
  const board = input.packet.activeSessionPlan?.adventureBoard;
  const boardId = board?.boardId ? { boardId: board.boardId } : {};
  const activity = (screen: "evaluation" | "activity", launch: { nodeId: string; title?: string }): KioskScreenReport =>
    ({ screen, ...boardId, nodeId: launch.nodeId, ...(launch.title ? { activityTitle: launch.title } : {}) });
  if (input.waiting) return { screen: "waiting", ...boardId, waiting: input.waiting };
  if (input.directDiscovery) return input.sessionReady && input.launch ? activity("evaluation", input.launch) : { screen: "loading" };
  if (input.heldStatusShown) return { screen: "waiting", ...boardId };
  if (input.launch) return activity("activity", input.launch);
  return { screen: "board", ...boardId, ...(board?.title ? { boardTitle: board.title } : {}), ...(input.homeDoor ? { homeDoor: true as const } : {}) };
}
