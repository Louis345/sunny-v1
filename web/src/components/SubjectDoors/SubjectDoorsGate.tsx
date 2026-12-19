import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HallwaySfx } from "./hallwaySfx";
import { barLog, barSections, barFull, doorState, type SubjectDoor, type SurpriseRoom } from "../../../../src/shared/subjectDoor";
import { REWARD_CATALOG } from "../../../../src/shared/itemLedger";
import { NodeTreasureChest, chestFromServer, type ServerNodeChest } from "../NodeTreasureChest";
import { prefersReducedMotion, type DoorDomain } from "./subjectDoorArt";
import { DOOR_FLASH_BG, SubjectHallway, TestBar, type HallwayCompanion } from "./SubjectHallway";

import { SUBJECT_DOOR_OPENED_EVENT } from "../../utils/subjectDoorEvents";

export { SUBJECT_DOOR_OPENED_EVENT };

/** A door is shown for each subject whose board she can play or is being built, or that is locked because all of it is
 * played (DONE-01); a lane with no board is no door. */
export function hallwayDoors(subjects: SubjectDoor[]): SubjectDoor[] {
  return subjects.filter((door) => door.ready || door.building || Boolean(door.done));
}

/** She has a hallway: two or more doors, counting her tutor door (TUTOR-01) beside one subject. */
export function hasHallwayDoors(subjects: SubjectDoor[], tutorDoor = false): boolean {
  const doors = hallwayDoors(subjects).length;
  return doors >= 2 || (tutorDoor && doors >= 1);
}

/** Her board shows the home door when she has a hallway to go back to and no game is open over the board. */
export function homeDoorVisible(subjects: SubjectDoor[], inGame: boolean, tutorDoor = false): boolean {
  return hasHallwayDoors(subjects, tutorDoor) && !inGame;
}

/** The house button is drawn: on her map with a hallway, and on every waiting screen (REL-03). */
export function houseButtonDrawn(subjects: SubjectDoor[], inGame: boolean, waiting: boolean, tutorDoor = false): boolean {
  // A waiting screen's way out needs a door she can open, not only locked ones (DONE-01 review); her tutor door is one (TUTOR-01).
  return homeDoorVisible(subjects, inGame, tutorDoor) || (waiting && (tutorDoor || hallwayDoors(subjects).some((door) => !door.done)));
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
  directDiscovery: boolean; preparationScreen: boolean; boardHeld: boolean; tutorDoor?: boolean;
}): { inGame: boolean; waiting: boolean; houseButton: boolean } {
  const gameDrawn = facts.launch != null && !facts.finished;
  const inGame = facts.directDiscovery || gameDrawn;
  const waiting = !gameDrawn && (facts.preparationScreen || (!facts.directDiscovery && facts.boardHeld));
  return { inGame, waiting, houseButton: houseButtonDrawn(facts.subjects, inGame, waiting, facts.tutorDoor) };
}

export type SubjectDoorEvent = Record<string, unknown> & { action: "shown" | "chosen" | "home" | "refused" | "renderer" };

/** Surprise rooms already asked for this day on this kiosk: the server pays once a day; the kiosk asks once too. */
const surpriseAsked = new Set<string>();
/** The grand door's finale (lock off, doors swing, confetti, present opens) before her chest is shown. */
export const FINALE_MS = 3400;
/** A beat in the hallway before a full bar asks for its surprise, so she sees her bar first. */
const BAR_BEAT_MS = 900;
/** After a door, her board fades in from the flight's light over this long (reduced motion: a short crossfade). */
export const REVEAL_FADE_MS = 800;
const REVEAL_FADE_RM_MS = 300;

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
  refreshPacket: () => Promise<unknown>;
  sendEvent: (event: SubjectDoorEvent) => void;
  /** The hallway is on screen (App draws no companion portrait then, DOOR-01). */
  onHallwayChange?: (shown: boolean) => void;
  getMouthLevel?: () => number;
  /** A door is opening (the server said ok): the announcer's door line starts. */
  onDoorOpening?: (domain: DoorDomain) => void;
  /** Today's surprise room as the server reports it; absent before the server sends it. */
  surpriseRoom?: SurpriseRoom | null;
  /** Her surprise chest opened in front of her (her companion can react to what it held). */
  onSurpriseChestOpened?: (chest: ServerNodeChest) => void;
  /** She has a tutor door (TUTOR-01): the bonus layer draws it in the hallway beside the subject doors, so one subject
   * is a hallway too, and it counts as a door she can open. */
  tutorDoor?: boolean;
  children: ReactNode;
};

type Opening = { domain: DoorDomain; nonce: number };

/**
 * Her subject doors (owner, 2026-12-01). Two or more subjects with a board: the hallway first, then the board she
 * picks; one subject: straight to her map, as before. The server alone decides whether a door opens.
 */
export function SubjectDoorsGate({ childId, subjects, inGame, waiting = false, completedStops, companion, refreshPacket, sendEvent, onHallwayChange, getMouthLevel, onDoorOpening, surpriseRoom, onSurpriseChestOpened, tutorDoor = false, children }: Props) {
  const doors = useMemo(() => hallwayDoors(subjects), [subjects]);
  // Her one bar to the tests (REPS-01): the big door and its gems follow it, never today's goals.
  const sections = useMemo(() => barSections(doors), [doors]);
  // One subject has no hallway, except once she walked out of a waiting screen: then her one door waits there (REL-03).
  const [waitedOut, setWaitedOut] = useState(false);
  const hasTutorDoor = tutorDoor;
  const hasHallway = hasHallwayDoors(subjects, hasTutorDoor) || (waitedOut && doors.length >= 1);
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
  const doorOpeningRef = useRef(onDoorOpening);
  doorOpeningRef.current = onDoorOpening;
  const current = subjects.find((door) => door.current)?.domain ?? null;
  const showHallway = hasHallway && view === "hallway";
  const doorKey = doors.map((door) => `${door.domain}:${doorState(door)}`).join(",");

  useEffect(() => { onHallwayChange?.(showHallway); }, [onHallwayChange, showHallway]);
  const onHallwayChangeRef = useRef(onHallwayChange);
  onHallwayChangeRef.current = onHallwayChange;
  useEffect(() => () => onHallwayChangeRef.current?.(false), []);
  useEffect(() => {
    if (!showHallway) return;
    shownAt.current = Date.now();
    console.log(` 🎮 [subject-door] [hallway] [shown] child=${childId} doors=${doorKey}${hasTutorDoor ? ",tutor" : ""}`);
    sendRef.current({ action: "shown", subjects: doors.map(({ domain, ready, building, done }) => ({ domain, ready, building, ...(done ? { locked: true } : {}) })), bar: `${barLog(sections)} full=${barFull(sections)}` });
    // Shown once per visit to the hallway; a packet refresh with the same doors is the same visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHallway, childId]);
  useEffect(() => { if (view === "board") entryStops.current = completedStops; }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  // TUTOR-01: her tutor door is known only after the bonus answers; if it arrives before she chose any door (one subject
  // went straight to her board), her hallway opens, as it would have with the door known from the start.
  useEffect(() => {
    if (!hasTutorDoor || !hasHallway || chosenCount.current > 0 || inGame) return;
    setView((current) => {
      if (current === "hallway") return current;
      console.log(` 🎮 [subject-door] [hallway] [opened-for-tutor-door] child=${childId}`);
      return "hallway";
    });
  }, [hasTutorDoor]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasHallwayRef = useRef(hasHallway);
  hasHallwayRef.current = hasHallway;
  const flightDoneRef = useRef<(domain: DoorDomain) => void>(() => undefined);
  const choose = useCallback((domain: DoorDomain, via: "tap" | "voice", words?: string) => {
    chosenCount.current += 1;
    console.log(` 🎮 [subject-door] [chosen] child=${childId} domain=${domain} via=${via} order=${chosenCount.current}`);
    sendRef.current({ action: "chosen", domain, via, order: chosenCount.current, msToChoose: Date.now() - shownAt.current, ...(words ? { words } : {}) });
    setReturningFrom(null);
    doorOpeningRef.current?.(domain);
    // No hallway to fly through (one subject): straight to the board.
    if (!hasHallwayRef.current) { flightDoneRef.current(domain); return; }
    setView("hallway");
    setOpening({ domain, nonce: Date.now() });
  }, [childId]);

  const refuse = useCallback((domain: DoorDomain, reason: string) => {
    console.log(` 🎮 [subject-door] [refused] child=${childId} domain=${domain} via=tap reason=${reason}`);
    sendRef.current({ action: "refused", domain, via: "tap", reason });
    setRefused({ domain, nonce: Date.now() });
  }, [childId]);

  const tapDoor = useCallback((domain: DoorDomain) => {
    if (busy.current || opening) return;
    busy.current = true;
    fetch(`/api/child-experience/${encodeURIComponent(childId)}/subject`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ domain, via: "tap" }),
    })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { ok?: boolean; reason?: string } | null;
        if (body?.ok) choose(domain, "tap");
        else refuse(domain, body?.reason ?? `status_${response.status}`);
      })
      .catch((error: unknown) => {
        console.error(` 🎮 [subject-door] [open] [failed] child=${childId} domain=${domain}`, error);
        refuse(domain, "unreachable");
      })
      .finally(() => { busy.current = false; });
  }, [childId, choose, opening, refuse]);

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

  // The board's arrival has its own sound, a new place appearing (owner 2026-12-02).
  const revealSfx = useRef(new HallwaySfx());
  // SES-1209-01: the flight ends on full white-gold light; her board mounts under that same light, which fades away.
  const [revealMs, setRevealMs] = useState<number | null>(null);
  useEffect(() => {
    if (revealMs === null) return;
    const timer = setTimeout(() => setRevealMs(null), revealMs);
    return () => clearTimeout(timer);
  }, [revealMs]);
  const flightDone = useCallback((domain: DoorDomain) => {
    refreshPacket()
      .catch((error: unknown) => console.error(` 🎮 [subject-door] [board] [refresh-failed] child=${childId} domain=${domain}`, error))
      .finally(() => {
        const fadeMs = hasHallwayRef.current ? (prefersReducedMotion() ? REVEAL_FADE_RM_MS : REVEAL_FADE_MS) : null;
        console.log(` 🎮 [subject-door] [board] [shown] child=${childId} domain=${domain} reveal=${fadeMs ?? 0}ms`);
        revealSfx.current.reveal();
        setRevealMs(fadeMs);
        setOpening(null);
        setView("board");
      });
  }, [childId, refreshPacket]);
  flightDoneRef.current = flightDone;

  const goHome = useCallback(() => {
    const stopsDone = Math.max(0, completedStops - entryStops.current);
    console.log(` 🎮 [subject-door] [home] child=${childId} from=${current ?? "none"} stopsDone=${stopsDone}`);
    sendRef.current({ action: "home", ...(current ? { from: current } : {}), stopsDone });
    if (waiting) { setWaitedOut(true); console.log(` 🎮 [subject-door] [home] [from-waiting] child=${childId} doors=${doors.length}`); }
    setReturningFrom(current);
    setView("hallway");
  }, [childId, completedStops, current, waiting, doors.length]);

  // Her one bar, its gems and the grand door: the server counts and decides; the hallway shows and celebrates.
  const day = surpriseRoom?.day ?? new Date().toLocaleDateString("en-CA");
  const roomKey = `${childId}:${day}`;
  const [room, setRoom] = useState<{ open: boolean; finale: boolean; chest: ServerNodeChest | null }>(() => ({ open: Boolean(surpriseRoom?.opened) || surpriseAsked.has(roomKey), finale: false, chest: null }));
  /** A goal item the surprise room unlocked (reward goals, 2026-12-02): shown after her chest, until she taps it. */
  const [unlocked, setUnlocked] = useState<{ itemId: string; name: string; shown: boolean } | null>(null);
  useEffect(() => { if (surpriseRoom?.opened) setRoom((current) => (current.open ? current : { ...current, open: true })); }, [surpriseRoom?.opened]);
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
  // The bar is full (the server says ready): after a beat for her bar to sparkle, ask once for the surprise room.
  useEffect(() => {
    if (!showHallway || !surpriseRoom?.ready) return;
    const timer = setTimeout(askSurprise, prefersReducedMotion() ? 0 : BAR_BEAT_MS);
    return () => clearTimeout(timer);
  }, [showHallway, surpriseRoom?.ready, askSurprise]);

  if (showHallway) {
    return (
      <>
      <SubjectHallway
        doors={doors}
        grand={sections.length ? { gems: sections.map((section) => section.domain), full: sections.filter((section) => section.full).map((section) => section.domain), open: room.open, finale: room.finale } : null}
        companion={companion}
        opening={opening}
        refused={refused}
        returningFrom={returningFrom}
        onDoorTap={tapDoor}
        onOpened={flightDone}
        onRenderer={(drawn, fps, level) => { sendRef.current({ action: "renderer", renderer: drawn, fps, level }); }}
        getMouthLevel={getMouthLevel}
      />
      <TestBar childId={childId} sections={sections} />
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
    );
  }
  return (
    <>
      {children}
      {houseButtonDrawn(subjects, inGame, waiting, hasTutorDoor) ? <HomeDoorButton onClick={goHome} /> : null}
      {revealMs !== null ? (
        <>
          <style>{"@keyframes sd-board-reveal{from{opacity:1}to{opacity:0}}"}</style>
          <div data-testid="board-reveal" aria-hidden="true" className="fixed inset-0"
            style={{ zIndex: 80, pointerEvents: "none", background: DOOR_FLASH_BG, animationName: "sd-board-reveal",
              animationDuration: `${revealMs}ms`, animationTimingFunction: "ease-out", animationFillMode: "forwards" }} />
        </>
      ) : null}
    </>
  );
}

function HomeDoorButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="back to my doors"
      onClick={onClick}
      className="subject-home-door fixed bottom-4 left-4 z-40 h-24 w-20 border-0 bg-transparent p-0"
      style={{ filter: "drop-shadow(0 6px 10px rgba(30,10,50,.3))" }}
    >
      <svg viewBox="0 0 80 96" width="100%" height="100%" aria-hidden="true">
        <path d="M8 92 V34 Q8 6 40 6 Q72 6 72 34 V92Z" fill="#c98352" />
        <path d="M16 92 V36 Q16 14 40 14 Q64 14 64 36 V92Z" fill="#ffd77a" />
        <path d="M20 92 V38 Q20 20 40 20 Q60 20 60 38 V92Z" fill="#ff7a59" />
        <circle cx="52" cy="60" r="4" fill="#ffd34d" />
        <path d="M30 44 L40 34 L50 44 V56 H30Z" fill="#fff" opacity=".9" />
      </svg>
    </button>
  );
}
