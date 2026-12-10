import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { HallwaySfx } from "./hallwaySfx";
import type { SubjectDoor, SurpriseRoom } from "../../../../src/shared/subjectDoor";
import { REWARD_CATALOG } from "../../../../src/shared/itemLedger";
import { NodeTreasureChest, chestFromServer, type ServerNodeChest } from "../NodeTreasureChest";
import { prefersReducedMotion, type DoorDomain } from "./subjectDoorArt";
import { DOOR_FLASH_BG, SubjectHallway, type HallwayArch, type HallwayCompanion } from "./SubjectHallway";

import { SUBJECT_DOOR_OPENED_EVENT } from "../../utils/subjectDoorEvents";

export { SUBJECT_DOOR_OPENED_EVENT };

/** A door is shown for each subject whose board she can play or is being built; a lane with no board is no door. */
export function hallwayDoors(subjects: SubjectDoor[]): SubjectDoor[] {
  return subjects.filter((door) => door.ready || door.building);
}

/** Her board shows the home door when she has a hallway to go back to and no game is open over the board. */
export function homeDoorVisible(subjects: SubjectDoor[], inGame: boolean): boolean {
  return hallwayDoors(subjects).length >= 2 && !inGame;
}

/** The house button is drawn: on her map with two or more subjects, and on every waiting screen (REL-03). */
export function houseButtonDrawn(subjects: SubjectDoor[], inGame: boolean, waiting: boolean): boolean {
  return homeDoorVisible(subjects, inGame) || (waiting && hallwayDoors(subjects).length >= 1);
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

export type SubjectDoorEvent = Record<string, unknown> & { action: "shown" | "chosen" | "home" | "refused" | "renderer" };

/** Stars she has already seen light, per child, day and subject: a lit star pops in once, when she first comes back. */
const seenStars = new Map<string, number>();
/** Surprise rooms already asked for this day on this kiosk: the server pays once a day; the kiosk asks once too. */
const surpriseAsked = new Set<string>();
/** The grand door's finale (lock off, doors swing, confetti, present opens) before her chest is shown. */
export const FINALE_MS = 3400;
/** After a door, her board fades in from the flight's light over this long (reduced motion: a short crossfade). */
export const REVEAL_FADE_MS = 800;
const REVEAL_FADE_RM_MS = 300;

/** Her arches: a door has one only when the Planner set a goal for that subject today. Display only; the server counts. */
export function hallwayArches(doors: SubjectDoor[], childId: string, day: string): HallwayArch[] {
  return doors.flatMap((door) => door.goal ? [{ domain: door.domain, goal: door.goal.reps, reps: Math.min(door.goal.reps, Math.max(0, door.repsToday ?? 0)),
    seen: Math.min(door.goal.reps, seenStars.get(`${childId}:${day}:${door.domain}`) ?? 0) }] : []);
}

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
  /** The hallway is on screen, and whether her companion stands in it (3D) or not (flat picture doors). */
  onHallwayChange?: (shown: boolean, companionInScene: boolean) => void;
  getMouthLevel?: () => number;
  /** A door is opening (the server said ok): the announcer's door line starts. */
  onDoorOpening?: (domain: DoorDomain) => void;
  /** Today's surprise room as the server reports it; absent before the server sends it. */
  surpriseRoom?: SurpriseRoom | null;
  /** Her surprise chest opened in front of her (her companion can react to what it held). */
  onSurpriseChestOpened?: (chest: ServerNodeChest) => void;
  children: ReactNode;
};

type Opening = { domain: DoorDomain; nonce: number };

/**
 * Her subject doors (owner, 2026-12-01). Two or more subjects with a board: the hallway first, then the board she
 * picks; one subject: straight to her map, as before. The server alone decides whether a door opens.
 */
export function SubjectDoorsGate({ childId, subjects, inGame, waiting = false, completedStops, companion, refreshPacket, sendEvent, onHallwayChange, getMouthLevel, onDoorOpening, surpriseRoom, onSurpriseChestOpened, children }: Props) {
  const doors = useMemo(() => hallwayDoors(subjects), [subjects]);
  // One subject has no hallway, except once she walked out of a waiting screen: then her one door waits there (REL-03).
  const [waitedOut, setWaitedOut] = useState(false);
  const hasHallway = doors.length >= 2 || (waitedOut && doors.length >= 1);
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
  const doorKey = doors.map((door) => `${door.domain}:${door.ready ? "ready" : "building"}`).join(",");

  const [renderer, setRenderer] = useState<"3d" | "flat" | null>(null);
  useEffect(() => { onHallwayChange?.(showHallway, showHallway && renderer !== "flat"); }, [onHallwayChange, showHallway, renderer]);
  const onHallwayChangeRef = useRef(onHallwayChange);
  onHallwayChangeRef.current = onHallwayChange;
  useEffect(() => () => onHallwayChangeRef.current?.(false, false), []);
  useEffect(() => {
    if (!showHallway) return;
    shownAt.current = Date.now();
    console.log(` 🎮 [subject-door] [hallway] [shown] child=${childId} doors=${doorKey}`);
    sendRef.current({ action: "shown", subjects: doors.map(({ domain, ready, building }) => ({ domain, ready, building })) });
    // Shown once per visit to the hallway; a packet refresh with the same doors is the same visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHallway, childId]);
  useEffect(() => { if (view === "board") entryStops.current = completedStops; }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // Her arches, her gems and the grand door: the server counts and decides; the hallway shows and celebrates.
  const day = surpriseRoom?.day ?? new Date().toLocaleDateString("en-CA");
  const roomKey = `${childId}:${day}`;
  const arches = useMemo(() => hallwayArches(doors, childId, day), [doors, childId, day, showHallway]); // eslint-disable-line react-hooks/exhaustive-deps
  const [room, setRoom] = useState<{ open: boolean; finale: boolean; chest: ServerNodeChest | null }>(() => ({ open: Boolean(surpriseRoom?.opened) || surpriseAsked.has(roomKey), finale: false, chest: null }));
  /** A goal item the surprise room unlocked (reward goals, 2026-12-02): shown after her chest, until she taps it. */
  const [unlocked, setUnlocked] = useState<{ itemId: string; name: string; shown: boolean } | null>(null);
  useEffect(() => { if (surpriseRoom?.opened) setRoom((current) => (current.open ? current : { ...current, open: true })); }, [surpriseRoom?.opened]);
  const onStarLit = useCallback((domain: DoorDomain, count: number) => {
    const arch = arches.find((row) => row.domain === domain);
    seenStars.set(`${childId}:${day}:${domain}`, count);
    console.log(` 🎮 [subject-door] [star] [lit] child=${childId} domain=${domain} count=${count}/${arch?.goal ?? "?"}`);
    if (arch && count >= arch.goal) console.log(` 🎮 [subject-door] [arch] [gold] child=${childId} domain=${domain} goal=${arch.goal}`);
  }, [arches, childId, day]);
  const roomRef = useRef(room);
  roomRef.current = room;
  const finaleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (finaleTimer.current) clearTimeout(finaleTimer.current); }, []);
  const onArchesSettled = useCallback(() => {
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

  if (showHallway) {
    return (
      <>
      <SubjectHallway
        doors={doors}
        arches={arches}
        grand={arches.length ? { gems: arches.map((arch) => arch.domain), open: room.open, finale: room.finale } : null}
        onStarLit={onStarLit}
        onArchesSettled={onArchesSettled}
        companion={companion}
        opening={opening}
        refused={refused}
        returningFrom={returningFrom}
        onDoorTap={tapDoor}
        onOpened={flightDone}
        onRenderer={(drawn, fps, level) => { setRenderer(drawn); sendRef.current({ action: "renderer", renderer: drawn, fps, level }); }}
        getMouthLevel={getMouthLevel}
      />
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
      {houseButtonDrawn(subjects, inGame, waiting) ? <HomeDoorButton onClick={goHome} /> : null}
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
