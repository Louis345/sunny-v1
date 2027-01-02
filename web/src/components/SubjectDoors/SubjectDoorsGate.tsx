import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AdventureBoardJson } from "../../../../src/shared/adventureBoardJson";
import type { ChildExperiencePacket } from "../../../../src/profiles/childExperiencePacket";
import type { LoadedPacket } from "../../hooks/useChildExperiencePacket";
import { createDoorJourneySound, preloadDoorJourneySounds } from "../../utils/doorJourneySound";
import { BoardArrivalContext, ENTRANCE_MS, type BoardArrival } from "../boardArrival";
import { barLog, barSections, barFull, doorState, type SubjectDoor, type SurpriseRoom } from "../../../../src/shared/subjectDoor";
import { REWARD_CATALOG } from "../../../../src/shared/itemLedger";
import { NodeTreasureChest, chestFromServer, type ServerNodeChest } from "../NodeTreasureChest";
import { hallOrder, prefersReducedMotion, type DoorDomain, type DoorPlaces } from "./subjectDoorArt";
import { FaceTimeCard } from "./FaceTimeCard";
import { facetimeDoorUrl } from "../../utils/callCompanion";
import { faceOffUrl, hallwayMayAskForFaceOff, type FaceOffOffer } from "../arena/faceOffEntry";
import { DoorPortal, placePortal, type PortalView } from "./DoorPortal";
import { CALM_LAND_S, CROSSFADE_MS, LAND_S, TRIP_LIMIT_MS, type DoorClaim } from "./doorTrip";
import { SubjectHallway, TestBar, hallwayDraws3D, type HallwayCompanion } from "./SubjectHallway";
import { BigDoorCard } from "./BigDoorCard";
import { WayBack } from "../WayBack";
import { doorChains, rememberDoorChains } from "./doorChains";

import { SUBJECT_DOOR_OPENED_EVENT } from "../../utils/subjectDoorEvents";

export { SUBJECT_DOOR_OPENED_EVENT };

/** A door is shown for each subject whose board she can play or is being built, or that is locked because all of it is
 * played (DONE-01); a lane with no board is no door. */
export function hallwayDoors(subjects: SubjectDoor[]): SubjectDoor[] {
  return subjects.filter((door) => door.ready || door.building || Boolean(door.done));
}

/** She has a hallway: one subject is enough, because the FaceTime door always stands beside it (owner, 2026-12-22). */
export function hasHallwayDoors(subjects: SubjectDoor[]): boolean {
  return hallwayDoors(subjects).length >= 1;
}

/** Her board shows the home door when she has a hallway to go back to and no game is open over the board. */
export function homeDoorVisible(subjects: SubjectDoor[], inGame: boolean): boolean {
  return hasHallwayDoors(subjects) && !inGame;
}

/** The house button is drawn: on her map with a hallway, and on every waiting screen (REL-03). */
export function houseButtonDrawn(subjects: SubjectDoor[], inGame: boolean, waiting: boolean): boolean {
  // Even with every homework door locked there is a door she can open: FaceTime.
  return homeDoorVisible(subjects, inGame) || (waiting && hasHallwayDoors(subjects));
}

/** Every door she has for her homework is locked (DONE-01): the case the tutor door was made for (TUTOR-01). */
export function homeworkAllLocked(subjects: SubjectDoor[]): boolean {
  const doors = hallwayDoors(subjects);
  return doors.length > 0 && doors.every((door) => Boolean(door.done));
}

/**
 * Her doors' flags from what the kiosk really draws (REL-03 review). A game counts only while its launch is open and the
 * session is not finished; a leftover result card (`postActivity`) with no open launch draws nothing, so it is ignored.
 */
export function subjectDoorFlags(facts: {
  subjects: SubjectDoor[]; launch: unknown | null; postActivity: unknown | null; finished: boolean;
  directDiscovery: boolean; preparationScreen: boolean; boardHeld: boolean;
}): { inGame: boolean; waiting: boolean; houseButton: boolean } {
  const gameDrawn = facts.launch != null && !facts.finished;
  const inGame = facts.directDiscovery || gameDrawn;
  const waiting = !gameDrawn && (facts.preparationScreen || (!facts.directDiscovery && facts.boardHeld));
  return { inGame, waiting, houseButton: houseButtonDrawn(facts.subjects, inGame, waiting) };
}

export type SubjectDoorEvent = Record<string, unknown> & { action: "shown" | "chosen" | "home" | "refused" | "renderer" | "turned_back" | "links" | "prize_look" | "battle_ready" | "facetime_look" | "facetime_short" | "facetime_paid" | "switch_child" };

/** Surprise rooms already asked for this day on this kiosk: the server pays once a day; the kiosk asks once too. */
const surpriseAsked = new Set<string>();
/** The grand door's finale (lock off, doors swing, confetti, present opens) before her chest is shown. */
export const FINALE_MS = 3400;
/** A beat in the hallway before a full bar asks for its surprise, so she sees her bar first. */
const BAR_BEAT_MS = 900;
/** Longest a link fall may hold the door's opening: each link's beat, and a margin. Then the door goes on regardless. */
const LINK_BEAT_MS = 300, LINKS_MARGIN_MS = 4000;
/** The doorway's view goes from over the board (the same picture, so only the buttons fade in) ; the landing's sparkles need a
 * little longer. A waiting screen comes as the doorway, its light and the hallway fade off it together. */
const ARRIVE_BOARD_MS = 200, SPARKLES_MS = 700, ARRIVE_WAITING_MS = 500;
/** Leaving a board: its buttons fade under the same picture; then the hallway comes up. */
const LEAVE_BOARD_MS = 200, HALLWAY_IN_MS = 300;
/** How long the board's picture may take after the board itself is known; then the sky stays in the doorway. */
const PICTURE_WAIT_MS = 1200;
/** Longest the FaceTime door's flight may take before the call page opens anyway. */
const FACETIME_FLIGHT_LIMIT_MS = 4000;
export type ArrivalKind = "board" | "waiting";

type Props = {
  childId: string;
  subjects: SubjectDoor[];
  /** A game is open on her board: the home door hides (she leaves a game through the game). */
  inGame: boolean;
  /** A waiting screen (her next board is being built) is what she sees: the house button is always on it, even with one
   * subject and whatever the game flags say (REL-03). */
  waiting?: boolean;
  /** Stops completed on the board on screen, for "stops done this visit" when she goes home. */
  completedStops: number;
  companion: HallwayCompanion | null;
  /** Reads her packet after a door opened; it goes on screen only at the end of the trip. */
  loadPacket: () => Promise<LoadedPacket | null>;
  /** Whether that packet opens onto a board or a waiting screen. */
  arrivalKind?: (packet: ChildExperiencePacket) => ArrivalKind;
  /** The board on her screen now, seen again through the door on her way home. */
  board?: AdventureBoardJson | null;
  /** She is on her way through a door, or back to her hallway: anything standing over the hallway steps aside. */
  onTrip?: (on: boolean) => void;
  /** She is behind a tutor door, which stands over the hallway: what waits behind the big door is asked again when she is back. */
  atTutor?: boolean;
  /** Which kind of door she is at, shared with the tutor door: the first one accepted has it until she is done. */
  doorClaim?: { current: DoorClaim };
  sendEvent: (event: SubjectDoorEvent) => void;
  /** The hallway is on screen (App draws no companion portrait then, DOOR-01). */
  onHallwayChange?: (shown: boolean) => void;
  getMouthLevel?: () => number;
  /** Today's surprise room as the server reports it; absent before the server sends it. */
  surpriseRoom?: SurpriseRoom | null;
  /** Her surprise chest opened in front of her (her companion can react to what it held). */
  onSurpriseChestOpened?: (chest: ServerNodeChest) => void;
  /** One level up from her doors: "who is playing?". The kiosk always gives it (wayBackBrowser.test.ts). */
  onSwitchChild?: () => void;
  /** Her Japanese door, when she learns it: open once her level check is done. A tap on it while shut goes to its tutor door. */
  japanese?: { open: boolean; onTap: () => void } | null;
  onDoorPlaces?: (places: DoorPlaces) => void;
  /** Counts up when a first check, which covers her doors, is left: she goes home the usual way. */
  homeAsked?: number;
  children: ReactNode;
};

/** `crossfade`: no flight, because motion is reduced, the hallway has no such door, or she is already on a board. */
type Opening = { domain: DoorDomain; nonce: number; crossfade?: boolean };
type Trip = { domain: DoorDomain; via: "tap" | "voice"; loaded: LoadedPacket | null; kind: ArrivalKind; board: AdventureBoardJson | null };

/** Resolves true once the board's picture can be drawn at once, false when it cannot be. */
async function pictureDrawable(board: AdventureBoardJson | null): Promise<boolean> {
  // The stops' pictures too, so none of them is decoded while it pops in; nothing waits for these.
  for (const { thumbnailUrl } of board?.nodes ?? []) if (thumbnailUrl) { const stop = new Image(); stop.src = thumbnailUrl; }
  const background = board?.theme.background;
  if (background?.type !== "image") return Boolean(background);
  try {
    const image = new Image();
    image.src = background.value;
    await image.decode();
    return true;
  } catch (error) {
    console.warn(" 🎮 [subject-door] [picture] [missing] showing=sky", error);
    return false;
  }
}

/**
 * Her subject doors (owner, 2026-12-01): the hallway first, then the board she picks, with the FaceTime door beside them. The server alone decides whether a door opens.
 */
export function SubjectDoorsGate({ childId, subjects, inGame, waiting = false, completedStops, companion, loadPacket, arrivalKind, board = null, onTrip, atTutor = false, doorClaim, sendEvent, onHallwayChange, getMouthLevel, surpriseRoom, onSurpriseChestOpened, onSwitchChild, japanese = null, onDoorPlaces, homeAsked = 0, children }: Props) {
  const doors = useMemo(() => hallwayDoors(subjects), [subjects]);
  // Her one bar to the tests (REPS-01): the big door and its gems follow it, never today's goals.
  const sections = useMemo(() => barSections(doors), [doors]);
  const japaneseOpen = japanese ? japanese.open : null;
  const hallDoors = useMemo(() => hallOrder(doors, japaneseOpen), [doors, japaneseOpen]);
  const hasHallway = hasHallwayDoors(subjects);
  const [view, setView] = useState<"hallway" | "board">(hasHallway ? "hallway" : "board");
  const [opening, setOpening] = useState<Opening | null>(null);
  const [refused, setRefused] = useState<Opening | null>(null);
  const [returningFrom, setReturningFrom] = useState<DoorDomain | null>(null);
  const shownAt = useRef(Date.now());
  const chosenCount = useRef(0);
  const busy = useRef(false);
  const entryStops = useRef(completedStops);
  const sendRef = useRef(sendEvent);
  sendRef.current = sendEvent;
  const current = subjects.find((door) => door.current)?.domain ?? null;
  const companionId = companion?.companionId ?? null;
  const ownClaim = useRef<DoorClaim>(null);
  const claim = doorClaim ?? ownClaim;
  // On her way home, the board stays until the hallway is drawn behind it: never an empty screen in between.
  const [boardStays, setBoardStays] = useState(false);
  const showHallway = hasHallway && view === "hallway" && !boardStays;
  const [pressed, setPressed] = useState<DoorDomain | null>(null);
  const [tripReady, setTripReady] = useState<ArrivalKind | null>(null);
  /** The hallway fading off a waiting screen. */
  const [leaving, setLeaving] = useState<Opening | null>(null);
  /** One per landing, so the board she lands on is a new one and plays its entrance. */
  const [landings, setLandings] = useState(0);
  /** One per way home: a new hallway, even while the last one is still fading. */
  const [visit, setVisit] = useState(0);
  // Her big door's chains (doorChains.ts), read once for each time she stands in her hallway: what is on the door and
  // what falls now. The flat picture doors draw no chains; there her bar at the top of the wall shows the same reps.
  const [flat, setFlat] = useState(() => !hallwayDraws3D());
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const chains = useMemo(() => doorChains(childId, sectionsRef.current), [childId, visit, sections.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const [linksDone, setLinksDone] = useState(-1);
  const linksOwed = !flat && linksDone !== visit && chains.some((chain) => chain.drop > 0);
  const linksDoneRef = useRef(linksDone);
  linksDoneRef.current = linksDone;
  const [portal, setPortal] = useState<PortalView | null>(null);
  const [arrival, setArrival] = useState<BoardArrival | null>(null);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const trip = useRef<Trip | null>(null);
  const tripLimit = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const gone = useRef(false);
  const latched = useRef<DoorDomain | null>(null);
  const [onWay, setOnWay] = useState(false);
  const [sound] = useState(createDoorJourneySound);
  useEffect(() => {
    preloadDoorJourneySounds().catch((error: unknown) => console.warn(" 🎮 [subject-door] [sound] [preload-failed]", error));
    gone.current = false;
    return () => { gone.current = true; trip.current = null; sound.cancel(); clearTimeout(tripLimit.current); if (claim.current === "subject") claim.current = null; };
  }, [sound, claim]);
  const onTripRef = useRef(onTrip);
  onTripRef.current = onTrip;
  useEffect(() => { onTripRef.current?.(onWay); }, [onWay]);
  const doorKey = doors.map((door) => `${door.domain}:${doorState(door)}`).join(",");

  useEffect(() => { onHallwayChange?.(showHallway); }, [onHallwayChange, showHallway]);
  const onHallwayChangeRef = useRef(onHallwayChange);
  onHallwayChangeRef.current = onHallwayChange;
  useEffect(() => () => onHallwayChangeRef.current?.(false), []);
  useEffect(() => {
    if (!showHallway) return;
    shownAt.current = Date.now();
    console.log(` 🎮 [subject-door] [hallway] [shown] child=${childId} doors=${doorKey},facetime`);
    sendRef.current({ action: "shown", subjects: doors.map(({ domain, ready, building, done }) => ({ domain, ready, building, ...(done ? { locked: true } : {}) })), bar: `${barLog(sections)} full=${barFull(sections)}` });
    // Shown once per visit to the hallway; a packet refresh with the same doors is the same visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHallway, childId]);
  useEffect(() => { if (view === "board") entryStops.current = completedStops; }, [view, landings]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasHallwayRef = useRef(hasHallway);
  hasHallwayRef.current = hasHallway;
  /** The board picture on her screen right now, if a board is what she sees. */
  const onScreen = waiting || inGame ? null : board;
  const now = { loadPacket, arrivalKind, doors, current, onScreen };
  const propsRef = useRef(now);
  propsRef.current = now;

  /** Off her board to the hallway: its picture stays in front until the hallway is drawn, then stands in its doorway. */
  const leaveBoard = useCallback(() => {
    const { current: from, onScreen: picture } = propsRef.current;
    setReturningFrom(from);
    setOnWay(true); setOpening(null); setLeaving(null);
    setVisit((count) => count + 1);
    setArrival(null);
    if (from) setPortal({ domain: from, board: picture, mode: "cover", ms: LEAVE_BOARD_MS });
    setBoardStays(true);
    setView("hallway");
  }, []);
  /** Her hallway stands still again: what stepped aside may come back. */
  const settled = useCallback(() => { if (!trip.current) setOnWay(false); }, []);

  const endTrip = useCallback(() => {
    trip.current = null;
    clearTimeout(tripLimit.current);
    if (claim.current === "subject") claim.current = null;
  }, [claim]);

  /** Her board could not be read, or it is still the other subject's: never show that one; back to her doors. */
  const turnBack = useCallback((reason: string) => {
    if (!trip.current) return;
    const { domain, via } = trip.current;
    console.warn(` 🎮 [subject-door] [trip] [turned-back] child=${childId} domain=${domain} reason=${reason}`);
    sendRef.current({ action: "turned_back", domain, via, reason });
    sound.cancel();
    endTrip();
    setOpening(null); setPressed(null);
    if (!hasHallwayRef.current) return;
    if (viewRef.current === "board") leaveBoard();
  }, [childId, endTrip, leaveBoard, sound]);

  const refuse = useCallback((domain: DoorDomain, reason: string, via: "tap" | "voice" = "tap") => {
    console.log(` 🎮 [subject-door] [refused] child=${childId} domain=${domain} via=${via} reason=${reason}`);
    sendRef.current({ action: "refused", domain, via, reason });
    setRefused({ domain, nonce: Date.now() });
    if (trip.current) return; // a door her companion opened meanwhile goes on, with its sound
    if (claim.current === "subject") claim.current = null;
    sound.cancel();
    setPressed(null);
  }, [childId, claim, sound]);

  const choose = useCallback((domain: DoorDomain, via: "tap" | "voice", words?: string) => {
    if (claim.current === "tutor") {
      // She is at her tutor door: the server has switched, so her board waits behind this door for her next tap.
      refuse(domain, "tutor_door_open", via);
      propsRef.current.loadPacket().then((loaded) => loaded?.apply()).catch((error: unknown) => console.error(" 🎮 [subject-door] [refresh] [failed]", error));
      return;
    }
    if (calling.current) return; // she has paid and is on her way into her call
    setPricing(false);
    claim.current = "subject";
    chosenCount.current += 1;
    console.log(` 🎮 [subject-door] [chosen] child=${childId} domain=${domain} via=${via} order=${chosenCount.current}`);
    sendRef.current({ action: "chosen", domain, via, order: chosenCount.current, msToChoose: Date.now() - shownAt.current, ...(words ? { words } : {}) });
    const underWay = trip.current !== null, flies = hasHallwayRef.current;
    const mine: Trip = { domain, via, loaded: null, kind: "waiting", board: null };
    trip.current = mine;
    clearTimeout(tripLimit.current);
    tripLimit.current = setTimeout(() => { if (mine.loaded) landRef.current(); else turnBack("timed_out"); }, TRIP_LIMIT_MS);
    setTripReady(null);
    // The board and its picture load while the door swings, never after the trip.
    propsRef.current.loadPacket()
      .then(async (loaded) => {
        if (trip.current !== mine) return;
        const opened = loaded?.packet.subjects?.find((door) => door.current)?.domain;
        if (!loaded || (opened && opened !== domain)) { turnBack(loaded ? `packet_is_${opened}` : "packet_unavailable"); return; }
        mine.loaded = loaded;
        const next = loaded.packet.activeSessionPlan?.adventureBoard ?? null;
        mine.kind = propsRef.current.arrivalKind?.(loaded.packet) ?? (next ? "board" : "waiting");
        if (flies && mine.kind === "board") {
          // A slow picture holds her only so long, and still fades into the doorway if it comes before she lands.
          const drawn = pictureDrawable(next).then((drawable) => {
            if (!drawable || trip.current !== mine) return;
            mine.board = next;
            setPortal((shown) => (shown?.mode === "behind" ? { ...shown, domain, board: next } : shown));
          });
          await Promise.race([drawn, new Promise((resolve) => setTimeout(resolve, PICTURE_WAIT_MS))]);
        }
        if (trip.current !== mine) return;
        console.log(` 🎮 [subject-door] [trip] [ready] child=${childId} domain=${domain} arrival=${mine.kind} picture=${mine.board ? "board" : "sky"}`);
        if (flies && hasHallwayRef.current) setTripReady(mine.kind); else landRef.current();
      })
      .catch((error: unknown) => { console.error(` 🎮 [subject-door] [trip] [failed] child=${childId} domain=${domain}`, error); if (trip.current === mine) turnBack("error"); });
    // No hallway to fly through (one subject): straight to the board. Already flying: the view changes, not the flight.
    if (!flies || underWay) return;
    const crossfade = prefersReducedMotion() || viewRef.current === "board" || !propsRef.current.doors.some((door) => door.domain === domain);
    setOnWay(true); setPressed(null); setReturningFrom(null);
    sound.open();
    placePortal(portalRef.current, 0, 0, 1);
    setPortal(crossfade ? null : { domain, board: null, mode: "behind", ms: 0 });
    setOpening({ domain, nonce: Date.now(), crossfade });
  }, [childId, claim, refuse, sound, turnBack]);
  const viewRef = useRef(view);
  viewRef.current = view;
  /** The hallway is drawn: the board in front of it goes. */
  const hallwayReady = useCallback(() => {
    setBoardStays(false);
    setPortal((shown) => (shown ? { ...shown, mode: "behind" } : shown));
  }, []);

  /** The door answers her finger at once; it stays pressed while the server decides. */
  const pressDoor = useCallback((domain: DoorDomain | null) => {
    if (busy.current || trip.current || claim.current === "tutor") return;
    // One latch for one touch: a finger leaves the door before its click comes.
    if (domain) { sound.tap(); latched.current = domain; }
    setPressed(domain);
  }, [claim, sound]);

  const tapDoor = useCallback((domain: DoorDomain) => {
    if (busy.current || trip.current) return;
    if (claim.current === "tutor") { refuse(domain, "tutor_door_open"); return; }
    if (latched.current === domain) setPressed(domain); else pressDoor(domain);
    latched.current = null;
    claim.current = "subject";
    busy.current = true;
    fetch(`/api/child-experience/${encodeURIComponent(childId)}/subject`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ domain, via: "tap" }), signal: AbortSignal.timeout(15_000),
    })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { ok?: boolean; reason?: string } | null;
        if (gone.current) { console.log(` 🎮 [subject-door] [open] [ignored-doors-gone] child=${childId} domain=${domain}`); return; }
        if (body?.ok) choose(domain, "tap");
        else refuse(domain, body?.reason ?? `status_${response.status}`);
      })
      .catch((error: unknown) => {
        console.error(` 🎮 [subject-door] [open] [failed] child=${childId} domain=${domain}`, error);
        if (!gone.current) refuse(domain, "unreachable");
      })
      .finally(() => { busy.current = false; });
  }, [childId, choose, claim, pressDoor, refuse]);

  // Her companion opened a door by voice: the server already switched; the kiosk plays the opening.
  useEffect(() => {
    const onOpened = (event: Event) => {
      const detail = (event as CustomEvent<{ domain?: DoorDomain; words?: string }>).detail;
      if (!detail?.domain) return;
      choose(detail.domain, "voice", detail.words);
    };
    window.addEventListener(SUBJECT_DOOR_OPENED_EVENT, onOpened);
    return () => window.removeEventListener(SUBJECT_DOOR_OPENED_EVENT, onOpened);
  }, [choose]);

  /** The end of the trip: her packet goes on screen under the picture she already sees, and the board arrives. */
  const land = useCallback(() => {
    const landed = trip.current;
    if (!landed?.loaded) return;
    endTrip();
    landed.loaded.apply();
    const flew = hasHallwayRef.current, onBoard = landed.kind === "board", shown = openingRef.current;
    console.log(` 🎮 [subject-door] [board] [shown] child=${childId} domain=${landed.domain} arrival=${landed.kind}`);
    // No picture of the new board to stand in for it: the hallway itself fades off what comes.
    const fades = flew && viewRef.current === "hallway" && (!onBoard || Boolean(shown?.crossfade && !landed.board));
    if (fades) setLeaving(shown); else setOpening(null);
    setOnWay(false); setView("board");
    if (!flew) return;
    setLandings((count) => count + 1);
    sound.land(landed.kind);
    if (!fades) placePortal(portalRef.current, 0, 0, 1);
    setPortal((view) => (view ? { ...view, mode: "leave", ms: onBoard ? ARRIVE_BOARD_MS : ARRIVE_WAITING_MS } : view));
    setArrival(onBoard && !prefersReducedMotion() ? { onStop: (index) => sound.stopPop(index), onDone: () => setArrival(null) } : null);
  }, [childId, endTrip, sound]);
  const openingRef = useRef(opening);
  openingRef.current = opening;
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => { setLeaving(null); setOpening((open) => (open === leaving ? null : open)); }, ARRIVE_WAITING_MS);
    return () => clearTimeout(timer);
  }, [leaving]);
  const landRef = useRef(land);
  landRef.current = land;
  // Her hallway is gone (her tutor door turned off): nothing is left to fly through or settle, so her board is hers again.
  useEffect(() => {
    if (hasHallway) return;
    setOnWay(false); setBoardStays(false); setOpening(null); setLeaving(null); setPortal(null); setView("board");
    landRef.current();
  }, [hasHallway]);
  useEffect(() => {
    if (portal?.mode !== "leave") return;
    const timer = setTimeout(() => setPortal(null), portal.board ? SPARKLES_MS : portal.ms);
    return () => clearTimeout(timer);
  }, [portal]);
  // A board that never mounted (a game opened straight away) cannot end its arrival: it ends here, so it plays only now.
  useEffect(() => {
    if (!arrival) return;
    const timer = setTimeout(() => setArrival(null), ENTRANCE_MS + 1000);
    return () => clearTimeout(timer);
  }, [arrival]);
  // No flight: what she sees stays until the new board's picture can fade in over it, and the board comes up under that.
  useEffect(() => {
    if (!opening?.crossfade || !trip.current) return;
    if (!tripReady) { const timer = setTimeout(() => sound.fly(), CROSSFADE_MS * 2); return () => clearTimeout(timer); }
    const picture = trip.current.board ?? (viewRef.current === "board" ? propsRef.current.onScreen : null);
    if (picture) setPortal({ domain: opening.domain, board: picture, mode: "cover", ms: CROSSFADE_MS });
    const timer = setTimeout(() => landRef.current(), picture ? CROSSFADE_MS : 0);
    return () => clearTimeout(timer);
  }, [opening, tripReady, sound]);

  const goHome = useCallback(() => {
    const stopsDone = Math.max(0, completedStops - entryStops.current);
    console.log(` 🎮 [subject-door] [home] child=${childId} from=${current ?? "none"} stopsDone=${stopsDone}`);
    sendRef.current({ action: "home", ...(current ? { from: current } : {}), stopsDone });
    if (waiting) console.log(` 🎮 [subject-door] [home] [from-waiting] child=${childId} doors=${doors.length}`);
    sound.cancel();
    if (!hasHallway) return; // no doors to go home to
    leaveBoard();
  }, [childId, completedStops, current, hasHallway, leaveBoard, sound, waiting, doors.length]);

  const goHomeRef = useRef(goHome);
  goHomeRef.current = goHome;
  useEffect(() => { if (homeAsked) goHomeRef.current(); }, [homeAsked]);
  /** One level up from her doors. Never while she is on her way through one, or while a door is answering her tap. */
  const switchChild = useCallback(() => {
    if (busy.current || trip.current || calling.current) return;
    sendRef.current({ action: "switch_child" });
    onSwitchChild?.();
  }, [onSwitchChild]);

  // The FaceTime door (owner, 2026-12-22): its price first, then the door opens onto the call page. It is no homework
  // subject: nothing about her subjects moves, and the coins she pays are saved as call time before the door opens.
  const [pricing, setPricing] = useState(false);
  const calling = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callStarted = useRef(false);
  const tapFaceTime = useCallback(() => {
    if (busy.current || trip.current || calling.current || claim.current === "tutor") { setPressed(null); return; }
    latched.current = null;
    console.log(` 🎮 [facetime-door] [tap] [price-asked] child=${childId}`);
    setPricing(true);
  }, [childId, claim]);
  /** Her Japanese door is no homework subject either: the server already said whether it is open, and its game opens over the hallway. */
  const tapJapanese = useCallback(() => {
    if (busy.current || trip.current || calling.current || claim.current === "tutor") { setPressed(null); return; }
    latched.current = null;
    console.log(` 🎮 [japanese-door] [tap] [${japanese?.open ? "opens" : "check-first"}] child=${childId}`);
    setPressed(null);
    if (japanese?.open) sound.open(); else setRefused({ domain: "japanese", nonce: Date.now() });
    japanese?.onTap();
  }, [childId, claim, japanese, sound]);
  const leavePrice = useCallback(() => { setPricing(false); setPressed(null); }, []);
  const startCall = useCallback(() => {
    if (callStarted.current) return;
    callStarted.current = true;
    if (calling.current) clearTimeout(calling.current);
    console.log(` 🎮 [facetime-door] [call] [opening] child=${childId} companion=${companionId ?? "default"}`);
    window.location.assign(facetimeDoorUrl(childId, companionId, window.location.search));
  }, [childId, companionId]);
  const openFaceTime = useCallback((clock: { coins: number; price: number }) => {
    sendRef.current({ action: "facetime_paid", coins: clock.coins, price: clock.price });
    leavePrice();
    if (prefersReducedMotion()) { startCall(); return; }
    // The way in never waits on the drawing: paid is paid, so the call opens even if the flight does not report back.
    calling.current = setTimeout(startCall, FACETIME_FLIGHT_LIMIT_MS);
    setOnWay(true); setReturningFrom(null);
    sound.open();
    placePortal(portalRef.current, 0, 0, 1);
    setPortal({ domain: "facetime", board: null, mode: "behind", ms: 0 });
    setTripReady("board");
    setOpening({ domain: "facetime", nonce: Date.now() });
  }, [leavePrice, sound, startCall]);
  useEffect(() => () => { if (calling.current) clearTimeout(calling.current); }, []);

  // Her one bar, its gems and the grand door: the server counts and decides; the hallway shows and celebrates.
  const day = surpriseRoom?.day ?? new Date().toLocaleDateString("en-CA");
  const roomKey = `${childId}:${day}`;
  const [room, setRoom] = useState<{ open: boolean; finale: boolean; chest: ServerNodeChest | null }>(() => ({ open: Boolean(surpriseRoom?.opened) || surpriseAsked.has(roomKey), finale: false, chest: null }));
  /** A goal item the surprise room unlocked (reward goals, 2026-12-02): shown after her chest, until she taps it. */
  const [unlocked, setUnlocked] = useState<{ itemId: string; name: string; shown: boolean } | null>(null);
  useEffect(() => { if (surpriseRoom?.opened) setRoom((current) => (current.open ? current : { ...current, open: true })); }, [surpriseRoom?.opened]);
  /** The face-off waiting behind her big door, and whether the door is swinging open for it. */
  const [battle, setBattle] = useState<"waiting" | "opening" | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const finaleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (finaleTimer.current) clearTimeout(finaleTimer.current); }, []);
  const askSurprise = useCallback(() => {
    if (!surpriseRoom?.ready || roomRef.current.open || surpriseAsked.has(roomKey)) return;
    surpriseAsked.add(roomKey);
    console.log(` 🎮 [subject-door] [surprise] [asked] child=${childId} day=${day}`);
    fetch(`/api/child-experience/${encodeURIComponent(childId)}/surprise-room`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { ok?: boolean; granted?: boolean; chest?: ServerNodeChest; reason?: string; unlocked?: { itemId: string; name: string } } | null;
        if (!body?.ok || !body.chest) {
          surpriseAsked.delete(roomKey);
          console.log(` 🎮 [subject-door] [surprise] [shut] child=${childId} reason=${body?.reason ?? `status_${response.status}`}`);
          return;
        }
        if (!body.granted) { setRoom({ open: true, finale: false, chest: null }); return; }
        const chest = body.chest;
        if (body.unlocked?.itemId) setUnlocked({ itemId: body.unlocked.itemId, name: body.unlocked.name, shown: false });
        console.log(` 🎮 [subject-door] [surprise] [opened] child=${childId} day=${day} rarity=${chest.rarity} coins=${chest.coins}`);
        setRoom({ open: true, finale: true, chest: null });
        finaleTimer.current = setTimeout(() => setRoom({ open: true, finale: false, chest }), prefersReducedMotion() ? 0 : FINALE_MS);
      })
      .catch((error: unknown) => {
        surpriseAsked.delete(roomKey);
        console.error(` 🎮 [subject-door] [surprise] [failed] child=${childId}`, error);
      });
  }, [childId, day, roomKey, surpriseRoom?.ready]);
  // Her links have fallen (or none were owed, or none are drawn): the door has shown these reps, so nothing in them is
  // owed a fall again, and her companion is handed what fell and what is left.
  const chainsRef = useRef(chains);
  chainsRef.current = chains;
  const visitRef = useRef(visit);
  visitRef.current = visit;
  const linksFell = useCallback((drawn: boolean) => {
    const shown = chainsRef.current;
    rememberDoorChains(childId, sectionsRef.current.map((section) => {
      const chain = shown.find((row) => row.domain === section.domain);
      return chain ? { ...section, need: chain.need, reps: chain.need - chain.left + chain.drop } : section;
    }));
    const fell = shown.filter((chain) => chain.drop > 0);
    if (drawn && fell.length) {
      sendRef.current({ action: "links", fell: fell.map((chain) => `${chain.domain}:${chain.drop}`).join(","), left: shown.map((chain) => `${chain.domain}:${chain.left - chain.drop}`).join(",") });
    }
    setLinksDone(visitRef.current);
  }, [childId]);
  // A fall that never reports back must not hold the door shut: after its longest fair time, go on.
  useEffect(() => {
    if (!linksOwed || !showHallway || onWay) return;
    const links = chains.reduce((sum, chain) => sum + chain.drop, 0);
    const timer = setTimeout(() => { console.warn(` 🎮 [subject-door] [links] [not-reported] child=${childId} links=${links}`); linksFell(false); }, links * LINK_BEAT_MS + LINKS_MARGIN_MS);
    return () => clearTimeout(timer);
  }, [linksOwed, showHallway, onWay, chains, childId, linksFell]);
  // A tap on her chained big door: it stays shut, and a card says what is behind it and what is left on each chain.
  const [locked, setLocked] = useState<typeof chains | null>(null);
  const lookAtLocked = useCallback(() => {
    if (roomRef.current.open) return;
    const now = chainsRef.current.map((chain) => (linksDoneRef.current === visitRef.current ? { ...chain, left: chain.left - chain.drop, drop: 0 } : chain));
    const left = now.filter((chain) => chain.left > 0);
    if (!left.length) return; // every link earned: the door is about to open by itself
    const what = now.map((chain) => `${chain.domain}:${chain.left}`).join(",");
    console.log(` 🎮 [subject-door] [big-door] [locked] child=${childId} left=${what}`);
    sendRef.current({ action: "prize_look", left: what });
    setLocked(left);
  }, [childId]);

  // The bar is full (the server says ready): after a beat for her bar to sparkle, ask once for the surprise room.
  useEffect(() => {
    if (!showHallway || onWay || linksOwed || !surpriseRoom?.ready) return;
    const timer = setTimeout(askSurprise, prefersReducedMotion() ? 0 : BAR_BEAT_MS);
    return () => clearTimeout(timer);
  }, [showHallway, onWay, linksOwed, surpriseRoom?.ready, askSurprise]);

  // The face-off behind the big door (companion swap): when the door's own ceremony is not on screen, the hallway asks
  // whether one is waiting (her full bar, or the owner opened one: the server alone decides). While one waits the big
  // door stands there, homework or not, and she opens it with a tap.
  const mayAsk = hallwayMayAskForFaceOff({ inHallway: showHallway && !atTutor, onWay: onWay || linksOwed, finale: room.finale, chestShown: Boolean(room.chest), goalCardShown: Boolean(unlocked) })
    && (room.open || !surpriseRoom?.ready);
  useEffect(() => {
    if (!mayAsk || battle) return;
    let left = false;
    Promise.resolve().then(() => fetch(`/api/child-experience/${encodeURIComponent(childId)}/face-off`))
      .then((response) => response.json() as Promise<FaceOffOffer>)
      .then((offer) => {
        const waits = Boolean(offer?.available && offer.offerId);
        console.log(` 🎮 [subject-door] [face-off] [${waits ? "waiting" : "none"}] child=${childId} reason=${offer?.reason ?? "none"}`);
        if (!waits || left) return;
        setBattle("waiting"); sendRef.current({ action: "battle_ready" });
      })
      .catch((error: unknown) => console.warn(` 🎮 [subject-door] [face-off] [check-failed] child=${childId}`, error));
    return () => { left = true; };
  }, [mayAsk, battle, childId]);
  const battleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (battleTimer.current) clearTimeout(battleTimer.current); }, []);
  const tapGrand = useCallback(() => {
    if (!battle) { lookAtLocked(); return; }
    if (!mayAsk || battleTimer.current) return;
    console.log(` 🎮 [subject-door] [face-off] [entering] child=${childId}`);
    setBattle("opening");
    battleTimer.current = setTimeout(() => window.location.assign(faceOffUrl(childId, window.location.search)), roomRef.current.open || prefersReducedMotion() ? 0 : FINALE_MS);
  }, [battle, mayAsk, childId, lookAtLocked]);
  // The 3D hallway is drawn once per visit, so a door it was drawn without (or with chains on) needs a fresh drawing.
  const redrawn = battle !== null;

  // One tree for hallway, trip and board, so the doorway's view is the same element from the open door to her board.
  return (
    <BoardArrivalContext.Provider value={arrival}>
      {portal ? <DoorPortal ref={portalRef} view={portal} /> : null}
      {hasHallway && (view === "hallway" || leaving) ? (
        <div className="sd-hallway" data-waiting={String(boardStays)} data-leaving={String(leaving !== null)}>
          <style>{HALLWAY_CSS}</style>
          <SubjectHallway
            key={`${visit}${redrawn ? ":battle" : ""}${japaneseOpen === null ? "" : `:ja-${japaneseOpen}`}`}
            doors={hallDoors}
            grand={sections.length || battle ? { gems: sections.map((section) => section.domain), full: sections.filter((section) => section.full).map((section) => section.domain), open: room.open || (flat && battle === "opening"), finale: room.finale || (battle === "opening" && !room.open), ready: battle !== null && !room.open, chains: battle ? [] : chains } : null}
            companion={companion}
            opening={opening}
            tripReady={tripReady !== null}
            arriveAt={tripReady === "waiting" ? CALM_LAND_S : LAND_S}
            portal={portalRef}
            pressed={pressed}
            refused={refused}
            returningFrom={redrawn ? null : returningFrom}
            onDoorPress={pressDoor}
            onDoorTap={(domain) => { if (domain === "facetime") tapFaceTime(); else if (domain === "japanese") tapJapanese(); else tapDoor(domain); }}
            onFly={() => sound.fly()}
            onOpened={(domain) => { if (domain === "facetime") startCall(); else land(); }}
            onReady={hallwayReady}
            onShut={() => sound.close()}
            onSettled={settled}
            onLinksDropped={() => linksFell(!flat)}
            onGrandTap={tapGrand}
            onDoorPlaces={onDoorPlaces}
            onRenderer={(drawn, fps, level) => { if (drawn === "flat") setFlat(true); sendRef.current({ action: "renderer", renderer: drawn, fps, level }); }}
            getMouthLevel={getMouthLevel}
          />
        </div>
      ) : null}
      {showHallway ? (
      <>
      {!onWay && !atTutor && !room.finale && !room.chest && !unlocked?.shown && battle !== "opening" && onSwitchChild ? <WayBack label="who is playing" picture="faces" onBack={switchChild} zIndex={36} /> : null}
      {pricing && !onWay ? <FaceTimeCard childId={childId} onPaid={openFaceTime} onClose={leavePrice}
        onLook={(clock) => sendRef.current({ action: "facetime_look", coins: clock.coins, price: clock.price })}
        onShort={(clock) => sendRef.current({ action: "facetime_short", coins: clock.coins, price: clock.price })} /> : null}
      {locked && !battle && !onWay ? <BigDoorCard chains={locked} onClose={() => setLocked(null)} onPick={(domain) => { setLocked(null); tapDoor(domain); }} /> : null}
      {flat ? <TestBar childId={childId} sections={sections} away={onWay} /> : null}
      {room.chest ? (
        <div data-testid="surprise-chest" className="fixed inset-0 z-40 grid place-items-center" style={{ background: "rgba(40,20,70,.45)" }}>
          <NodeTreasureChest {...chestFromServer(room.chest)} companionName={companion?.name}
            onOpened={() => onSurpriseChestOpened?.(room.chest!)}
            onCollect={() => {
              setRoom((current) => ({ ...current, chest: null }));
              setUnlocked((current) => {
                if (!current || current.shown) return current;
                console.log(` 🎮 [subject-door] [surprise] [unlocked-shown] child=${childId} item=${current.itemId}`);
                return { ...current, shown: true };
              });
            }} />
        </div>
      ) : unlocked?.shown ? (
        // The goal item lights up: a big picture and its name (she sees it in colour in her closet now).
        <button type="button" data-testid="goal-unlocked" aria-label={`${unlocked.name} unlocked`} onClick={() => setUnlocked(null)}
          className="fixed inset-0 z-40 grid place-items-center" style={{ background: "rgba(40,20,70,.55)", border: 0 }}>
          <span className="grid place-items-center gap-3 rounded-3xl px-10 py-8" style={{ background: "linear-gradient(160deg,#fff6d8,#ffd6e4)", boxShadow: "0 0 60px 12px rgba(255,211,77,.8)" }}>
            <span aria-hidden="true" style={{ fontSize: 120, lineHeight: 1 }} className="motion-safe:animate-bounce">{REWARD_CATALOG.find((row) => row.id === unlocked.itemId)?.icon ?? "🎁"}</span>
            <strong style={{ fontSize: 34, color: "#5a0f1c" }}>{unlocked.name}</strong>
            <span aria-hidden="true" style={{ fontSize: 40 }}>🔓✨</span>
          </span>
        </button>
      ) : null}
      </>
      ) : (
        // Out of reach while she leaves it, so a touch on the fading board never opens anything.
        <div key={landings} inert={onWay} style={{ display: "contents" }}>
          {children}
          {houseButtonDrawn(subjects, inGame, waiting) ? <WayBack label="back to my doors" onBack={goHome} zIndex={40} />
            : !hasHallway && onSwitchChild && (!inGame || waiting) ? <WayBack label="who is playing" picture="faces" onBack={switchChild} zIndex={40} /> : null}
        </div>
      )}
    </BoardArrivalContext.Provider>
  );
}

const HALLWAY_CSS = `
.sd-hallway{position:fixed;inset:0;z-index:30;animation:sd-hallway-in ${HALLWAY_IN_MS}ms ease-out}
.sd-hallway[data-waiting=true]{visibility:hidden;animation:none}
.sd-hallway[data-leaving=true]{z-index:80;pointer-events:none;animation:sd-hallway-out ${ARRIVE_WAITING_MS}ms ease-in-out both}
@keyframes sd-hallway-out{to{opacity:0}}
@keyframes sd-hallway-in{from{opacity:0}to{opacity:1}}
`;
