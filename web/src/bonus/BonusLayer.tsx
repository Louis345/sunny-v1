import type { DoorClaim } from "../components/SubjectDoors/doorTrip";
import { useCallback, useEffect, useRef, useState } from "react";
import { CallGamePlayer } from "../components/CallGamePlayer";
import type { RewardBreakGame } from "../../../src/shared/rewardBreakGames";
import type { DoorLightNow, DoorLook, Spots, TutorScreen } from "../utils/kioskScreenReport";
import { loadCurtain, playCurtain as playSharedCurtain } from "../utils/prizeCurtain";
import { WayBack } from "../components/WayBack";
import { PrizePick } from "./PrizePick";
import { afterLessonStage, canSubmitAnswer, cleanAnswer, curtainData, doneForToday, doorAction, doorLight, LESSON_WATCH, lessonBeat, lessonBroken, lessonOf, masteryCurtain, nextThing, practiceAnswer, prizeGame, roundOnStage, shouldPlayPrizeCeremony, tutorDoorLook, type BonusView, type LessonPulse, type NextThing, type RoundResult, type SessionDone } from "./bonusFlow";
import { TutorDoorPicture, WAITING_SIGN } from "../components/TutorDoorPicture";

/**
 * The tutor door (TUTOR-01, docs/tickets/session-2026-12-19/TUTOR-01-the-tutor-door.md): a third door in her hallway,
 * beside the subject doors. It glows while a tap would open something for her and sleeps (moon) otherwise. A tap shows
 * the stage (the prize and the bars she has lit; the big curtain show plays once per prize), then the work. TUTOR-02
 * (docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md): at most one check or test and one tutor
 * lesson per session; every other tap is a practice set, until her meter is full. TUTOR-04 (docs/tickets/session-2026-12-20/
 * TUTOR-04-the-road-to-the-prize.md): the stage shows the whole road to the prize; five stars and the door sleeps until her
 * challenge the next day; the win opens the prize at once. It never edits a board; it only talks to
 * /api/bonus. Off unless the server enables it.
 */
type Stage = "door" | "curtain" | "pick" | "check" | "waiting" | "lesson" | "practice";
export type CompanionMoment = { moment: "door" | "reveal" | "progress" | "bar" | "wrapped" | "unlock" | "passed" | "not-yet"; prize: string; /** She has seen this prize's curtain show; until then its name is a surprise. */ seen?: boolean; filled: number; total: number; /** She already owns the prize: nothing new is promised. */ owned?: boolean; /** How full her next star is. */ part?: number } | { moment: "check-open" | "check-closed" | "tutor-open" | "tutor-closed" } | { moment: "prize-play"; prize: string } | RoundOver;
/** Contract 91: a visit is over and she is back at her doors. Facts only; no count for a check or a challenge. */
type RoundOver = { moment: "round"; id: string; what: "practice" | "lesson" | "check" | "passed" | "not-yet"; right?: number; asked?: number; filled: number; total: number; spots?: Spots; lit?: boolean; needsLesson?: boolean; next: NextThing };
type DoorMoment = CompanionMoment & { door?: "spelling" | "japanese" };

const log = (action: string, result = "") => console.log(` 🎮 [bonus-layer] [${action}] ${result}`);
/** Told to her companion only when it is so: she already owns the prize, so nothing new is promised. */
const ownedFact = (data: { owned: boolean; part?: number }): { owned?: true; part?: number } => ({ ...(data.owned ? { owned: true as const } : {}), ...(data.part ? { part: data.part } : {}) });
const POLL_MS = 4000;
/** A sleeping door looks again by itself only when it wakes within this long; a later wake waits for her next visit. */
const WAKE_LOOK_MAX_MS = 6 * 60 * 60 * 1000;
/** How long her tap on the door may wait for an answer or the curtain (Law 2). */
const ANSWER_LIMIT_MS = 8000;
const MAX_POLLS = 400, SLOW_POLLS_FROM = 150, SLOW_POLL_MS = 20_000; // every 4 s for ten minutes, then every 20 s for as long as a lesson may take, then stop asking (Law 2)
/** Back at her doors a moment before her companion speaks, so the screen it is told about is the one she sees. */
const BACK_MS = 600;

/**
 * Once per session, outside the component (BONUS-01): drawing the hallway again must not announce the door a second
 * time, nor offer a second check or lesson. Keyed by child and her voice session id (the kiosk page is not reloaded
 * between sessions, and her next session starts fresh).
 */
type SessionMemory = SessionDone & { announced: boolean };
const bonusSessions = new Map<string, SessionMemory>();
const FRESH_SESSION: SessionMemory = { announced: false, check: false, lesson: false };
const sessionKey = (childId: string, sessionId: string | null) => `${childId}:${sessionId ?? "no-session"}`;
/** Tests start each case from a fresh session. */
export function forgetBonusSessions(): void { bonusSessions.clear(); }

const playCurtain = (data: unknown, left: AbortSignal) => playSharedCurtain(data, ANSWER_LIMIT_MS, left);

type Props = {
  childId: string;
  /** Contract 85: this subject's own tutor door, on the other side of her hallway, with its own prize and stars. Absent = her first one. */
  subject?: "spelling" | "japanese";
  childName?: string;
  companionName?: string;
  sessionId?: string | null;
  /** Her hallway of doors is on screen: the tutor door is drawn there and nowhere else. */
  inHallway: boolean;
  /** She is on her way through another door: the tutor door steps aside until she is back in the hallway. */
  doorAway?: boolean;
  doorClaim?: { current: DoorClaim };
  /** Every one of her homework doors is locked (recorded with each visit, for the 30-day check). */
  homeworkLocked?: boolean;
  onCompanion: (moment: DoorMoment) => void;
  /** Whether she has a tutor door at all (the bonus is on for her): the hallway shows even with one subject then. */
  onDoorChange?: (on: boolean) => void;
  /** What this layer shows right now, for the kiosk's one screen report (12/19); null when it shows nothing. */
  onScreen?: (screen: TutorScreen | null) => void;
  /** Contract 55: told each time this door's light changes, because her pet farm waits for it. */
  onLight?: (light: DoorLightNow) => void;
  /** Goes up each time she taps her closed pet farm: this door, when it is lit, wiggles to say "here first". */
  farmCalls?: number;
  /** The middle of its big door, in % from the left: it stands right under it. Absent = its old place. */
  centre?: number;
  /** Her Japanese door as the server has it; null when she does not learn Japanese. */
  onBigDoor?: (door: { open: boolean } | null) => void;
};

/** What the server says when a check ends; prize = the one a passed test won. */
type CheckResult = { outcome?: unknown; unlocked?: unknown; owned?: unknown; prize?: BonusView["prize"] };
type CheckProgress = { answered: number; total: number } | "sheet";

export function BonusLayer({ childId, subject, childName = "friend", companionName = "Sunny", sessionId = null, inHallway, doorAway = false, doorClaim, homeworkLocked = false, onCompanion: onCompanionEvent, onDoorChange, onScreen, onLight, farmCalls = 0, centre, onBigDoor }: Props) {
  const [view, setView] = useState<BonusView | null>(null);
  const [stage, setStage] = useState<Stage>("door");
  const base = `/api/bonus/${encodeURIComponent(childId)}${subject ? `/door/${subject}` : ""}`;
  const key = `${sessionKey(childId, sessionId)}${subject ? `:${subject}` : ""}`;
  const [done, setDone] = useState<SessionMemory>(() => bonusSessions.get(key) ?? FRESH_SESSION);
  useEffect(() => { setDone(bonusSessions.get(key) ?? FRESH_SESSION); }, [key]); // her next session starts fresh
  const remember = useCallback((what: Partial<SessionMemory>) => {
    const next = { ...(bonusSessions.get(key) ?? FRESH_SESSION), ...what };
    bonusSessions.set(key, next);
    setDone(next);
    return next;
  }, [key]);
  const polls = useRef(0);
  const inHallwayNow = useRef(inHallway);
  inHallwayNow.current = inHallway;
  const ceremonyPlaying = useRef(false);
  const tell = useRef(onCompanionEvent);
  tell.current = onCompanionEvent;
  /** Every moment says which door it is, when it is not her first one. */
  const onCompanion = useCallback((moment: CompanionMoment) => tell.current(subject ? { ...moment, door: subject } : moment), [subject]);
  const companionNow = useRef(onCompanion);
  companionNow.current = onCompanion;
  const ownClaim = useRef<DoorClaim>(null);
  const claim = doorClaim ?? ownClaim;
  const release = useCallback(() => { if (claim.current === "tutor") claim.current = null; }, [claim]);
  useEffect(() => () => { inHallwayNow.current = false; release(); }, [release]);
  /** Every way back to her doors. */
  const toDoor = useCallback(() => { setStage("door"); release(); }, [release]);
  /** Before a stage that comes after an answer from the server: false when she left meanwhile and is at another door. */
  const hold = useCallback(() => {
    if (claim.current === "subject" || ceremonyPlaying.current) { log("door", "[stage-skipped] she left for another door"); return false; }
    claim.current = "tutor";
    return true;
  }, [claim]);
  const [tapped, setTapped] = useState<"opening" | "shake" | null>(null);
  const doorChange = useRef(onDoorChange);
  doorChange.current = onDoorChange;
  // Every curtain, the late prize's too (it plays without a stage), is on screen while it plays.
  const [curtainOn, setCurtainOn] = useState(false);
  const [road, setRoad] = useState<TutorScreen["road"]>(undefined); // the road on the stage, for the screen report
  /** Resolves false when she took the way back from the curtain: she is at her doors, and nothing after it opens. */
  const curtainLeft = useRef<AbortController | null>(null);
  const showCurtain = useCallback(async (data: ReturnType<typeof curtainData>): Promise<boolean> => {
    const left = curtainLeft.current = new AbortController();
    setCurtainOn(true);
    setRoad(data.road ? { stars: data.road.at === "prize" ? data.total : data.filled, total: data.total, at: data.road.at, prize: data.prizeName } : undefined);
    try { await playCurtain(data, left.signal); } finally { setCurtainOn(false); }
    return !left.signal.aborted;
  }, []);
  /** Her prize, played at once (TUTOR-04): tutor mode is over, and her doors stay claimed until she comes back from it. */
  const [prizeOn, setPrizeOn] = useState<RewardBreakGame | null>(null);
  const playPrize = useCallback((prizeId: string | undefined): boolean => {
    const game = prizeGame(prizeId);
    if (!game) return false;
    log("prize", `[play] game=${game.gameId}`);
    setPrizeOn(game);
    setStage("door");
    companionNow.current({ moment: "prize-play", prize: game.name });
    return true;
  }, []);
  const closePrize = useCallback(() => { log("prize", "[closed]"); setPrizeOn(null); toDoor(); }, [toDoor]);
  const [checkProgress, setCheckProgress] = useState<CheckProgress | null>(null);
  useEffect(() => { if (stage !== "check") setCheckProgress(null); }, [stage]);
  const [question, setQuestion] = useState<PracticeQuestion | null>(null);
  useEffect(() => { if (stage !== "practice") setQuestion(null); }, [stage]);
  // The line or question a Classroom lesson shows right now (never an answer), for her companion's screen record.
  const [lessonLine, setLessonLine] = useState("");
  useEffect(() => { if (stage !== "lesson") setLessonLine(""); }, [stage]);

  // Her score sheet after a test behind this door; she taps on to her star. Leaving puts it away.
  const [testSheet, setTestSheet] = useState<{ rows: SheetRow[]; next: () => void } | null>(null);
  useEffect(() => { if (stage !== "lesson") setTestSheet(null); }, [stage]);

  const refresh = useCallback(async (): Promise<BonusView | null> => {
    try {
      const res = await fetch(base, { signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });
      const next = (await res.json()) as BonusView;
      setView(next);
      return next;
    } catch (error) {
      console.error(" 🎮 [bonus-layer] [refresh] [failed]", error);
      return null;
    }
  }, [base]);

  // Whether she has a door at all, before she reaches her hallway (the hallway needs it to draw itself with one subject).
  useEffect(() => { void refresh(); }, [refresh]);
  const enabled = view ? Boolean(view.enabled) : null;
  useEffect(() => {
    if (enabled === null) return;
    log("door", enabled ? "[on]" : "[off]");
    doorChange.current?.(enabled);
  }, [enabled]);

  // In her hallway: the door's look is fresh, and a glowing door is announced to her companion once per session.
  useEffect(() => {
    if (!inHallway) return;
    let cancelled = false;
    void refresh().then((next) => {
      if (cancelled || !next?.enabled) return;
      const memory = bonusSessions.get(key) ?? FRESH_SESSION;
      const look = tutorDoorLook(next, memory);
      log("door", `[shown] state=${look ?? "off"} phase=${next.phase ?? "none"}${next.door?.nextAt ? ` next=${next.door.nextAt}` : ""}`);
      if (look === "glowing") loadCurtain().catch((error: unknown) => console.warn(" 🎮 [bonus-layer] [curtain] [preload-failed]", error)); // ready before her tap
      if (look !== "glowing" || memory.announced) return;
      remember({ announced: true });
      const data = curtainData(next, "reveal");
      companionNow.current({ moment: "door", prize: data.prizeName, seen: next.showSeen === true, filled: data.filled, total: data.total, ...ownedFact(data) });
    }).catch((error: unknown) => console.error(" 🎮 [bonus-layer] [door] [refresh-failed]", error));
    return () => { cancelled = true; };
  }, [inHallway, key, refresh, remember]);

  // A prize granted late (its game arrived after she earned it) plays its unlock once, in her hallway (BONUS-02 review).
  useEffect(() => {
    if (!shouldPlayPrizeCeremony(view, { onBoard: inHallway, playing: ceremonyPlaying.current }) || !view) return;
    if (claim.current) { log("prize", `[held] ${claim.current} door first`); return; } // it plays when she is next in her hallway
    claim.current = "tutor";
    ceremonyPlaying.current = true;
    const data = curtainData({ ...view, prize: view.ceremonyPrize ?? view.prize, meter: view.meter ? { ...view.meter, unlocked: true } : view.meter }, "unlock");
    log("prize", `late-unlock ${view.prizeCeremonyId ?? ""}`);
    onCompanion({ moment: "unlock", prize: data.prizeName, filled: data.filled, total: data.total });
    let stayed = true;
    void showCurtain(data)
      .then((stays) => { stayed = stays; })
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [prize] [curtain-failed]", error))
      .then(() => fetch(`${base}/ceremony-shown`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prizeId: view.prizeCeremonyId }), signal: AbortSignal.timeout(ANSWER_LIMIT_MS) }))
      .then(() => refresh())
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [prize] [ack-failed]", error))
      .finally(() => { ceremonyPlaying.current = false; if (!stayed || !inHallwayNow.current || !playPrize(view.prizeCeremonyId)) release(); });
  }, [view, inHallway, base, claim, onCompanion, playPrize, refresh, release, showCurtain]);

  // While the tutor builds her visit, check every few seconds (bounded): on the waiting screen, or with the door in view.
  useEffect(() => {
    if (view && view.phase !== "building") polls.current = 0; // the next lesson gets its own wait
    if (view?.phase !== "building" || !(stage === "waiting" || (stage === "door" && inHallway))) return;
    if (polls.current >= MAX_POLLS) { log("poll", "stopped after limit"); return; }
    const timer = setTimeout(() => { polls.current += 1; void refresh(); }, polls.current < SLOW_POLLS_FROM ? POLL_MS : SLOW_POLL_MS);
    return () => clearTimeout(timer);
  }, [view, stage, inHallway, refresh]);

  // While she studies behind the tutor door (a check, a lesson, a practice set) her companion is mute (owner, 12/19).
  // The moments keep their first names, check-open and check-closed: the server's quiet is the same for all three.
  const studying = stage === "check" || stage === "lesson" || stage === "practice";
  useEffect(() => {
    if (!studying) return;
    companionNow.current({ moment: "check-open" });
    return () => companionNow.current({ moment: "check-closed" });
  }, [studying]);
  // Tutor mode is quiet mode (owner, 12/20): from the stage to her way out her companion is a proctor who never speaks first.
  const visiting = stage !== "door" || curtainOn;
  useEffect(() => {
    if (!visiting) return;
    companionNow.current({ moment: "tutor-open" });
    return () => companionNow.current({ moment: "tutor-closed" });
  }, [visiting]);
  // Contract 91: how it went and what comes next, told once she is out. A new tap on the door drops what was not told yet.
  const over = useRef<RoundOver | null>(null);
  useEffect(() => {
    if (visiting || !over.current) return;
    const timer = setTimeout(() => { const told = over.current; over.current = null; if (told) { log("round", `[over] what=${told.what} next=${told.next} lit=${told.lit === true}`); companionNow.current(told); } }, BACK_MS);
    return () => clearTimeout(timer);
  }, [visiting]);
  const roundOver = useCallback((what: RoundOver["what"], next: NextThing, meter: BonusView["meter"], result?: RoundResult, lit?: boolean) => {
    const spots = result && meter?.spots;
    over.current = { moment: "round", id: `${Date.now()}`, what, ...(result?.round ?? {}), filled: meter?.filled ?? 0, total: meter?.total ?? 0, ...(spots ? { spots } : {}), ...(result ? { lit: lit === true } : {}), ...(result && meter?.needsLesson ? { needsLesson: true } : {}), next };
  }, []);

  const go = useCallback((next: BonusView | null, memory: SessionDone) => {
    const action = doorAction(next, memory);
    log("door", `[next] action=${action} check_done=${memory.check} lesson_done=${memory.lesson}`);
    if (action === "none") toDoor(); else setStage(action === "wait" ? "waiting" : action);
  }, [toDoor]);

  // A sleeping door says when it wakes (a review, a check, tomorrow): look again then, if she is still in her hallway.
  // Only a time still ahead sets the timer, so a door still asleep after its time never polls (Law 2).
  useEffect(() => {
    const at = view?.door?.state === "sleeping" && view.door.nextAt ? Date.parse(view.door.nextAt) : NaN;
    const wait = at - Date.now();
    if (!inHallway || !Number.isFinite(wait) || wait <= 0 || wait > WAKE_LOOK_MAX_MS) return;
    const timer = setTimeout(() => { log("door", "[wake-look]"); void refresh(); }, wait + 250);
    return () => clearTimeout(timer);
  }, [view, inHallway, refresh]);

  // When she is waiting and the tutor has finished building, go on to what is ready.
  useEffect(() => {
    if (stage === "waiting" && view && view.phase !== "building") go(view, done);
  }, [stage, view, done, go]);

  // Tap the door: the stage shows what she's practising for, then the work. A sleeping door stays shut; with
  // five stars a tap on it shows her the road (her marker on the moon), so she sees why, and nothing else opens.
  const tapDoor = useCallback(async () => {
    over.current = null;
    const was = tutorDoorLook(view, done), asleep = was === "sleeping";
    const again = Boolean(view?.again && (lessonOf(view) || view.practice));
    if (asleep && !again && !doneForToday(view)) { log("door", "[sleeping-tap]"); return; }
    if (claim.current) {
      log("door", `[tap-refused] ${claim.current} door first`);
      if (claim.current === "subject") setTapped("shake");
      return;
    }
    claim.current = "tutor";
    setTapped("opening");
    if (asleep) log("door", again ? "[again] no star now" : "[road-shown] done for today");
    else if (was === "making") log("door", "[making-tap] her lesson is being made");
    else void fetch(`${base}/door-opened`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ homeworkLocked }) })
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [door] [record-failed]", error));
    const next = (await refresh()) ?? view;
    setTapped(null);
    if (!next) { release(); return; }
    if (!inHallwayNow.current) { log("door", "[tap-ignored-off-hallway]"); release(); return; } // a subject door opened while the tap loaded
    if (tutorDoorLook(next, done) === "making") { setStage("waiting"); return; } // her lesson comes first; the picture says so
    // The light is off and she wants to play it again: straight in, no stage, so no prize is dangled in front of her.
    if (next.again && (lessonOf(next) || next.practice)) { setStage(lessonOf(next) ? "lesson" : "practice"); return; }
    if (next.choose?.length) { log("pick", `[shown] ${next.choose.map((row) => row.id).join(",")}`); setStage("pick"); return; }
    // The big curtain show plays once per prize (the server remembers); after that the stage appears at once with her bars.
    const bigShow = !next.showSeen;
    const data = curtainData(next, "reveal", !bigShow);
    log("door", `[opened] phase=${next.phase ?? "none"} meter=${data.filled}/${data.total} show=${bigShow ? "big" : "stage"} wrapped=${data.wrapped} homeworkLocked=${homeworkLocked}`);
    setStage("curtain");
    onCompanion({ moment: data.wrapped ? "wrapped" : bigShow ? "reveal" : "progress", prize: data.prizeName, filled: data.filled, total: data.total, ...ownedFact(data) });
    const stayed = await showCurtain(data).catch((error: unknown) => { console.error(" 🎮 [bonus-layer] [curtain] [failed]", error); return true; });
    if (bigShow && next.prize) {
      void fetch(`${base}/show-seen`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prizeId: next.prize.id }) })
        .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [show] [record-failed]", error));
    }
    if (stayed) go(next, done);
  }, [base, claim, done, go, homeworkLocked, onCompanion, refresh, release, showCurtain, view]);

  /** She picked her prize: it is saved, then the door goes on as if she had just tapped it. */
  const pickPrize = useCallback(async (prizeId: string) => {
    try {
      const res = await fetch(`${base}/prize`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prizeId }), signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });
      if (!res.ok && res.status !== 409) throw new Error(`prize ${res.status}`);
      log("pick", `[saved] prize=${prizeId}`);
    } catch (error) { console.error(" 🎮 [bonus-layer] [pick] [failed]", error); toDoor(); return; }
    release();
    tapAgain.current = true;
    setStage("door");
  }, [base, release, toDoor]);
  const tapAgain = useRef(false), tapNow = useRef(tapDoor);
  tapNow.current = tapDoor;
  useEffect(() => { if (stage !== "door" || !tapAgain.current) return; tapAgain.current = false; void tapNow.current(); }, [stage]);

  // Her way out of any bonus screen: back to her hallway, the door still there to come back to.
  const leave = useCallback(() => {
    log("leave", `from=${stage}`);
    curtainLeft.current?.abort();
    toDoor();
  }, [stage, toDoor]);

  // One check or test per session (owner, 2026-12-09: twenty questions in a row exhausted her). After her mastery test
  // the stage shows: the win only when the server says the prize was granted (TUTOR-02); the cheer (every bar lit, no
  // lock opening) for a pass that wins no new prize; the prize with empty bars on not yet. Never a score. A pass does not
  // use up her one check: the door goes straight on to her next skill, whose first check opens its practice.
  const afterCheck = useCallback(async (result: CheckResult | null) => {
    const outcome = masteryCurtain(result?.outcome, result?.unlocked);
    const passed = outcome === "unlock" || outcome === "cheer";
    remember({ check: !passed });
    const next = (await refresh()) ?? view;
    if (!hold()) return;
    if (outcome && next) {
      const total = next.meter?.total || 3;
      const meter = passed ? { filled: total, total, unlocked: outcome === "cheer" && result?.owned === true } : next.meter;
      // The prize she just won: by now the server's view is already on to the next one.
      const prize = (passed && result?.prize) || next.prize;
      const data = { ...curtainData({ ...next, prize, meter }, outcome, true, "challenge"), home: true }; // what follows is her doors (or, on the win, Play)
      log("mastery", `[${String(result?.outcome)}] granted=${result?.unlocked === true} owned=${data.owned} stage=${data.mode}`);
      setStage("curtain");
      onCompanion({ moment: outcome === "unlock" ? "unlock" : outcome === "cheer" ? "passed" : "not-yet", prize: data.prizeName, filled: data.filled, total: data.total, ...ownedFact(data) });
      if (!await showCurtain(data).catch((error: unknown) => { console.error(" 🎮 [bonus-layer] [mastery] [curtain-failed]", error); return true; })) return;
      if (outcome === "unlock" && playPrize(prize?.id)) return; // she plays it at once
    }
    if (next) roundOver(outcome ? (passed ? "passed" : "not-yet") : "check", nextThing(next, bonusSessions.get(key) ?? FRESH_SESSION), next.meter);
    log("door", `[check-done] ${passed ? "mastery test passed" : outcome ? "mastery test finished; one check per session" : "check finished; one check per session"}`);
    toDoor();
  }, [hold, key, onCompanion, playPrize, refresh, remember, roundOver, showCurtain, toDoor, view]);

  // A finished practice set: the stage at once, its new bar lighting; a full meter shows the wrapped prize, never the win.
  const finishSet = useCallback(async (result: SetResult) => {
    const next = (await refresh()) ?? view;
    if (!hold()) return;
    if (view?.again) { log("practice", "extra set finished; no star"); toDoor(); return; }
    if (next) {
      const after = nextThing(next, done);
      const data = { ...curtainData({ ...next, meter: result.meter }, result.lit ? "progress" : "reveal", true), ...roundOnStage(result, result.lit, after), home: true };
      roundOver("practice", after, result.meter, result, result.lit);
      log("practice", `[set-finished] bar=${result.lit ? "lit" : "none"} meter=${data.filled}/${data.total} wrapped=${data.wrapped}`);
      setStage("curtain");
      onCompanion({ moment: data.wrapped ? "wrapped" : result.lit ? "bar" : "progress", prize: data.prizeName, filled: data.filled, total: data.total, ...ownedFact(data) });
      if (!await showCurtain(data).catch((error: unknown) => { console.error(" 🎮 [bonus-layer] [practice] [curtain-failed]", error); return true; })) return;
    }
    toDoor();
  }, [done, hold, onCompanion, refresh, roundOver, showCurtain, toDoor, view]);

  // After the lesson: the stage again, one more bar lit. One tutor lesson per session.
  const lesson = lessonOf(view);
  const finishLesson = useCallback(async (right: number, total: number) => {
    if (!view || !lesson) return;
    if (view.again) { log("lesson", "again finished; no star"); if (hold()) toDoor(); return; }
    const memory = remember({ lesson: true });
    try {
      const res = await fetch(`${base}/finish`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bonusId: lesson.bonusId, right, total }), signal: AbortSignal.timeout(ANSWER_LIMIT_MS),
      });
      const finished = (await res.json()) as RoundResult & { what?: "practice" | "lesson" | "check"; sheet?: SheetRow[] } & CheckResult;
      if (finished.sheet?.length) { const rows = finished.sheet; await new Promise<void>((next) => setTestSheet({ rows, next })); }
      // Contract 85: the visit was her challenge, so what follows is the win, or her stars starting again.
      if (finished.outcome) { await afterCheck(finished); return; }
      if (!hold()) return;
      // A lesson never wins the prize (TUTOR-02: only a passed test does), so this is never the win.
      const mode = finished.before && (finished.before.filled ?? 0) >= finished.meter.filled ? "reveal" : "progress";
      setStage("curtain"); // before the next look, so a new lesson behind the door never opens under this one
      const next = await refresh(), after = next && nextThing(next, memory), what = finished.what ?? "lesson";
      const data = { ...curtainData({ ...view, meter: finished.meter }, mode, true), ...(after && !view.urgent ? { ...roundOnStage(finished, mode === "progress", after), subject } : {}), home: !view.urgent };
      // The questions that judge this lesson come right after it: she is not out yet.
      if (after && afterLessonStage(next) !== "check") roundOver(what, after, finished.meter, what === "check" ? undefined : finished, mode === "progress");
      onCompanion({ moment: data.wrapped ? "wrapped" : mode === "progress" ? "bar" : "progress", prize: data.prizeName, filled: finished.meter.filled, total: finished.meter.total, ...ownedFact(data) });
      if (!await showCurtain(data)) return;
    } catch (error) {
      console.error(" 🎮 [bonus-layer] [finish] [failed]", error);
    }
    // An urgent lesson is followed by its code-made transfer check (BONUS-02), shown like any blind check.
    const after = afterLessonStage(await refresh());
    log("lesson", `finished; next=${after}`);
    if (!hold()) return;
    if (after === "check") setStage("check"); else toDoor();
  }, [afterCheck, base, hold, view, lesson, refresh, onCompanion, remember, roundOver, showCurtain, subject, toDoor]);

  // Her Classroom lesson's page broke while she played it (TUTOR-02 part 3): logged, recorded, and she is back in her
  // hallway with her door, never left on a dead screen. The tutor's usual lesson is built in its place.
  const brokenLesson = useCallback(async (reason: string) => {
    if (!lesson) return;
    console.error(` 🎮 [bonus-layer] [lesson] [broken] bonus=${lesson.bonusId} reason=${reason}`);
    try {
      const res = await fetch(`${base}/lesson-broken`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bonusId: lesson.bonusId, reason }) });
      if (!res.ok) throw new Error(`lesson-broken ${res.status}`);
    } catch (error) {
      console.error(" 🎮 [bonus-layer] [lesson] [broken-record-failed]", error);
    }
    await refresh();
    log("lesson", "broken; back to her door");
    if (hold()) toDoor();
  }, [base, hold, lesson, refresh, toDoor]);

  // Renders => reports (12/19 lab invariant): the stage on screen goes up to the kiosk's one screen report, from the same
  // conditions that draw it below. A check sends only its progress, never its questions, her answers or the sheet.
  // A practice set is not a check: it sends the question on her screen (never its answer), so her companion can help.
  const look = tutorDoorLook(view, done);
  const checkOpen = stage === "check" && view?.phase === "check" && Boolean(view.items);
  const shown: TutorScreen | null = !view?.enabled ? null
    : curtainOn || stage === "curtain" ? { stage: "curtain", ...(road ? { road } : {}) }
    : stage === "pick" ? { stage: "pick" }
    : prizeOn ? { stage: "prize" }
    : checkOpen ? (checkProgress === "sheet" ? { stage: "score_sheet" } : { stage: "check", ...(checkProgress ?? { answered: view.answered?.length ?? 0, total: view.items?.length ?? 0 }) })
    : stage === "waiting" ? { stage: "waiting" }
    : stage === "lesson" && testSheet ? { stage: "score_sheet" }
    : stage === "lesson" && lesson ? { stage: "lesson", ...(view.again ? { again: true as const } : {}), ...(lessonLine ? { question: lessonLine } : {}) }
    : stage === "practice" ? { stage: "practice", ...(view.again ? { again: true as const } : {}), ...(question ?? {}) }
    : inHallway && stage === "door" && look ? { stage: "door", door: look, ...(look === "glowing" && view.meter?.spots ? { spots: view.meter.spots } : {}), ...(look === "sleeping" && view.again ? { light: view.earnedToday ? "earned" as const : "nothing-new" as const } : {}) } : null;
  const shownKey = JSON.stringify(shown && subject ? { ...shown, subject } : shown);
  // Nothing of her visit is drawn (the bonus turned off, or its check or lesson is gone): the visit is over. A moment's
  // grace, because a stage may be on its way; a curtain ends by itself.
  const lost = shown === null && stage !== "door" && stage !== "curtain";
  useEffect(() => {
    if (!lost) return;
    const timer = setTimeout(() => { log("door", `[closed] nothing to show for ${stage}`); toDoor(); }, 1000);
    return () => clearTimeout(timer);
  }, [lost, stage, toDoor]);
  const screenNow = useRef(onScreen);
  screenNow.current = onScreen;
  useEffect(() => {
    log("screen", `[reported] ${shownKey}`);
    screenNow.current?.(JSON.parse(shownKey) as TutorScreen | null);
  }, [shownKey]);
  useEffect(() => () => screenNow.current?.(null), []);
  const lightOf = (row: BonusView | null) => doorLight(row, done);
  const light = lightOf(view), lightNow = useRef(onLight), lightIs = useRef(lightOf);
  lightNow.current = onLight;
  lightIs.current = lightOf;
  useEffect(() => { lightNow.current?.(light); }, [light]);
  // Read first, so a door that lit or slept meanwhile is drawn as it is before it is pointed at.
  const farmCallsSeen = useRef(farmCalls);
  useEffect(() => {
    if (farmCalls === farmCallsSeen.current) return;
    farmCallsSeen.current = farmCalls;
    void refresh().then((next) => { if (lightIs.current(next) === "work") { log("door", "[wiggle] her farm waits for this door"); setTapped((now) => now ?? "shake"); } });
  }, [farmCalls, refresh]);

  const bigDoor = !view ? undefined : view.enabled && view.bigDoor ? view.bigDoor.open : null, tellBigDoor = useRef(onBigDoor);
  tellBigDoor.current = onBigDoor;
  useEffect(() => { if (bigDoor !== undefined) tellBigDoor.current?.(bigDoor === null ? null : { open: bigDoor }); }, [bigDoor]);

  if (!view?.enabled) return null;
  return (
    <>
      {prizeOn ? <CallGamePlayer game={prizeOn} from="prize" childId={childId} childName={childName} companionName={companionName} backLabel="Back to my doors" onBack={closePrize} onFinished={closePrize} /> : null}
      {inHallway && stage === "door" && look ? <TutorDoorButton subject={subject} centre={centre} state={look} challenge={view.challenge === true || (view.phase === "check" && (view.kind === "mastery" || view.kind === "retention"))} spots={view.meter?.spots} won={Boolean(view.earnedToday || view.meter?.wrapped)} opens={doneForToday(view) || Boolean(view.again)} away={doorAway} tapped={tapped} onStill={() => setTapped((now) => (now === "shake" ? null : now))} onTap={() => void tapDoor()} /> : null}
      {stage === "check" && view.phase === "check" && view.items ? (
        <><BlindCheck key={`${view.checkpoint}:${view.skill}`} childId={childId} view={view} onProgress={setCheckProgress} onDone={(result) => void afterCheck(result)} /><WayBack label="Leave" onBack={leave} /></>
      ) : null}
      {stage === "pick" && view.choose?.length ? <><PrizePick prizes={view.choose} onPick={(id) => void pickPrize(id)} /><WayBack label="Leave" onBack={leave} /></> : null}
      {curtainOn ? <WayBack label="Leave" onBack={leave} zIndex={410} /> : null}
      {stage === "waiting" ? <><MakingBonus lesson /><WayBack label="Leave" onBack={leave} /></> : null}
      {stage === "lesson" && lesson ? (
        <><BonusLesson childId={childId} base={base} bonusId={lesson.bonusId} url={lesson.lessonUrl} classroom={lesson.kind === "classroom"} onComplete={(r, t) => void finishLesson(r, t)} onLine={setLessonLine} onBroken={(reason) => void brokenLesson(reason)} />{testSheet ? <ScoreSheet rows={testSheet.rows} onNext={testSheet.next} /> : null}<WayBack label="Leave" onBack={leave} /></>
      ) : null}
      {stage === "practice" ? (
        <><PracticeSet childId={childId} onQuestion={setQuestion} onDone={(result) => void finishSet(result)} onClosed={() => { void refresh(); leave(); }} /><WayBack label="Leave" onBack={leave} /></>
      ) : null}
    </>
  );
}

/** The tutor door: a picture door, no words. Glowing: gold light and a bob, with a pencil or a ruler, or her challenge. Sleeping: dim, with a moon, and a star only if she won it today. Making (contract 91): closed and grey, with the turning hourglass. */
function TutorDoorButton({ subject, centre, state, challenge, spots, won, opens, away, tapped, onStill, onTap }: { centre?: number; subject?: "spelling" | "japanese"; state: DoorLook; challenge: boolean; spots?: Spots; won: boolean; opens: boolean; away: boolean; tapped: "opening" | "shake" | null; onStill: () => void; onTap: () => void }) {
  const glowing = state === "glowing";
  const at = centre !== undefined ? { left: `${centre}%`, bottom: "2vh", translate: "-50% 0" } : subject ? { left: "1.5vw", bottom: "5vh" } : { right: "5vw", bottom: "12vh" };
  return (
    <button type="button" aria-label={subject ? `${subject} tutor door` : "tutor door"} data-state={state} data-challenge={String(glowing && challenge)} data-opening={String(tapped === "opening")} data-shake={String(tapped === "shake")} onClick={onTap} onAnimationEnd={onStill} className="tutor-door"
      style={{ position: "fixed", ...at, zIndex: 35, width: "17vmin", height: "27vmin", border: 0, padding: 0, background: "transparent", cursor: state !== "sleeping" || opens ? "pointer" : "default", opacity: away ? 0 : 1, pointerEvents: away ? "none" : "auto", transition: "opacity .25s ease-out" }}>
      <style>{"@media (prefers-reduced-motion:no-preference){.tutor-door[data-state=glowing]{animation:tutorDoorBob 2.4s ease-in-out infinite}.tutor-door[data-state=glowing] .tutor-door-star{animation:tutorDoorStar 1.4s ease-in-out infinite;transform-origin:50px 36px}}.tutor-door[data-opening=true]{scale:.93;filter:brightness(1.2)}.tutor-door[data-shake=true][data-state]{animation:tutorDoorShake .45s ease-in-out}@keyframes tutorDoorShake{20%,60%{transform:rotate(-4deg)}40%,80%{transform:rotate(4deg)}}@keyframes tutorDoorBob{50%{transform:translateY(-.8vmin)}}@keyframes tutorDoorStar{50%{transform:scale(1.12) rotate(8deg)}}"}</style>
      <TutorDoorPicture subject={subject} state={state} challenge={challenge} spots={spots} won={won} />
    </button>
  );
}

/** The first question at or after `from` she hasn't answered, or -1. */
function nextOpen(items: { id: string }[], done: Set<string>, from: number): number {
  return items.findIndex((row, i) => i >= from && !done.has(row.id));
}

type PracticeQuestion = { question: string; answered: number; total: number };
type SetView = { setId: string; index: number; total: number; marks: boolean[]; item: { id: string; prompt: string; transfer: "near" | "far" } };
type SetResult = RoundResult & { lit: boolean };
const MARK_MS = 900; // how long her right or wrong mark stays before the next question

/**
 * A practice set (TUTOR-02): 10 questions written and graded by the server. Her mark (right or wrong) shows after each
 * answer; the next question comes with the server's reply, so it shows only after her answer is saved. A blank answer
 * is not sent. If the save fails she stays on the question with what she typed and can send it again.
 */
function PracticeSet({ childId, onQuestion, onDone, onClosed }: { childId: string; onQuestion: (question: PracticeQuestion | null) => void; onDone: (result: SetResult) => void; onClosed: () => void }) {
  const [set, setSet] = useState<SetView | null>(null);
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const [mark, setMark] = useState<{ correct: boolean; marks: boolean[] } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closed = useRef(onClosed);
  closed.current = onClosed;
  const base = `/api/bonus/${encodeURIComponent(childId)}/set`;

  useEffect(() => {
    let left = false;
    void fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(ANSWER_LIMIT_MS) })
      .then(async (res) => {
        if (!res.ok) throw new Error(`set ${res.status}`);
        const opened = (await res.json()) as { set: SetView };
        if (left) return;
        log("practice", `[opened] set=${opened.set.setId} question=${opened.set.index + 1}/${opened.set.total}`);
        setSet(opened.set);
      })
      .catch((error: unknown) => { console.error(" 🎮 [bonus-layer] [practice] [open-failed]", error); if (!left) closed.current(); });
    return () => { left = true; if (timer.current) clearTimeout(timer.current); };
  }, [base]);

  useEffect(() => { onQuestion(set ? { question: set.item.prompt, answered: set.index, total: set.total } : null); }, [set, onQuestion]);

  const submit = useCallback(async () => {
    if (!set || sending || mark || !answer.trim()) return;
    setSending(true);
    setSaveFailed(false);
    try {
      const res = await fetch(`${base}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ setId: set.setId, itemId: set.item.id, response: answer }) });
      if (!res.ok) throw new Error(`answer ${res.status}`);
      const saved = (await res.json()) as { correct: boolean; finished: boolean; set?: SetView } & Partial<SetResult>;
      log("practice", `[answer-saved] set=${set.setId} question=${set.index + 1}/${set.total} correct=${saved.correct}`);
      setMark({ correct: saved.correct, marks: [...set.marks, saved.correct] });
      timer.current = setTimeout(() => {
        if (saved.finished && saved.meter) { onDone({ lit: saved.lit === true, meter: saved.meter, ...(saved.round ? { round: saved.round } : {}), ...(saved.before ? { before: saved.before } : {}) }); return; }
        if (saved.set) setSet(saved.set);
        setAnswer("");
        setMark(null);
      }, MARK_MS);
    } catch (error) {
      // Not saved: she stays on this question with her answer still typed, and ✓ sends it again.
      console.error(" 🎮 [bonus-layer] [practice] [save-failed]", error);
      setSaveFailed(true);
    } finally {
      setSending(false);
    }
  }, [answer, base, mark, onDone, sending, set]);

  if (!set) return <MakingBonus />;
  const key = (k: string) => { if (!mark) setAnswer((a) => (k === "⌫" ? a.slice(0, -1) : cleanAnswer(a + k))); };
  const marks = mark?.marks ?? set.marks;
  const edge = mark ? (mark.correct ? "#b6ff3b" : "#ff6b6b") : saveFailed ? "#ffb347" : "transparent";
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "radial-gradient(circle at 50% 30%, #3b1d5e, #12061f)", color: "#fff", display: "grid", placeItems: "center", fontFamily: "system-ui" }}>
      <div style={{ width: "min(760px, 92vw)", textAlign: "center" }}>
        <div aria-label="practice progress" style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 18 }}>
          {Array.from({ length: set.total }, (_, i) => (
            <span key={i} data-mark={i < marks.length ? (marks[i] ? "right" : "wrong") : i === set.index ? "now" : "todo"}
              style={{ width: 18, height: 18, borderRadius: 9, background: i < marks.length ? (marks[i] ? "#b6ff3b" : "#ff6b6b") : i === set.index ? "#ffd23f" : "rgba(255,255,255,.2)" }} />
          ))}
        </div>
        <div style={{ fontSize: set.item.transfer === "far" ? 30 : 44, fontWeight: 800, lineHeight: 1.3, minHeight: 130 }}>{set.item.prompt}</div>
        <div style={{ margin: "18px auto", display: "flex", alignItems: "center", justifyContent: "center", gap: 16 }}>
          <span style={{ width: 64 }} />
          <div aria-label="answer" data-save={saveFailed ? "failed" : undefined}
            style={{ width: 260, height: 76, borderRadius: 18, background: "#fff", color: "#241332", fontSize: 48, fontWeight: 900, display: "grid", placeItems: "center", boxSizing: "border-box", border: `6px ${saveFailed && !mark ? "dashed" : "solid"} ${edge}` }}>{answer || " "}</div>
          <span style={{ width: 64, fontSize: 60, fontWeight: 900, lineHeight: 1, color: mark?.correct ? "#b6ff3b" : "#ff6b6b" }}>
            {mark ? <span role="img" aria-label={mark.correct ? "right" : "wrong"}>{mark.correct ? "✓" : "✗"}</span> : null}
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 90px)", gap: 10, justifyContent: "center" }}>
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "✓"].map((k) => (
            <button key={k} type="button" aria-label={k === "✓" ? "Done" : k === "⌫" ? "Erase" : k}
              onClick={() => (k === "✓" ? void submit() : key(k))}
              style={{ height: 76, borderRadius: 18, border: 0, fontSize: 34, fontWeight: 900, cursor: "pointer", background: k === "✓" ? "#b6ff3b" : "rgba(255,255,255,.14)", color: k === "✓" ? "#1b0b33" : "#fff" }}>{k}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

function BlindCheck({ childId, view, onProgress, onDone }: { childId: string; view: BonusView; onProgress: (progress: CheckProgress) => void; onDone: (result: CheckResult | null) => void }) {
  const items = view.items ?? [];
  const done = useRef(new Set(view.answered ?? []));
  const [index, setIndex] = useState(() => Math.max(0, nextOpen(items, done.current, 0)));
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const [sheet, setSheet] = useState<{ rows: SheetRow[]; result: CheckResult | null } | null>(null);
  const item = items[index];
  // TUTOR-05: when her chart asks for it, the narrator (ElevenLabs, never a browser voice) reads each question to her.
  const heard = useRef(new Set<string>());
  const player = useRef<HTMLAudioElement | null>(null);
  const readAloud = view.readAloud === true;
  // Only the newest request may play (a late voice never reads an old question), nothing plays after she leaves, and a
  // question counts as read to her only once the narrator finished it (TUTOR-05 review).
  const latest = useRef(0);
  const gone = useRef(false);
  const hear = useCallback(async (id: string, text: string) => {
    const ticket = ++latest.current;
    player.current?.pause();
    try {
      const res = await fetch(`/api/bonus/${encodeURIComponent(childId)}/say`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
      if (!res.ok) throw new Error(`say ${res.status}`);
      const blob = await res.blob();
      if (gone.current || ticket !== latest.current) return; // she left, or a newer question took the voice
      const src = URL.createObjectURL(blob);
      const audio = new Audio(src);
      player.current = audio;
      audio.addEventListener("ended", () => { URL.revokeObjectURL(src); if (ticket === latest.current && !gone.current) heard.current.add(id); });
      await audio.play();
    } catch (error) {
      console.error(" 🎮 [bonus-layer] [read-aloud] [failed]", error);
    }
  }, [childId]);
  useEffect(() => {
    if (readAloud && item && !sheet) void hear(item.id, item.prompt);
  }, [readAloud, item, sheet, hear]);
  useEffect(() => { gone.current = false; return () => { gone.current = true; latest.current += 1; player.current?.pause(); }; }, []);
  // How far along she is (a count only) and whether her sheet is up, for the screen report.
  useEffect(() => { onProgress(sheet ? "sheet" : { answered: done.current.size, total: items.length }); }, [index, sheet, items.length, onProgress]);

  // Each answer is saved the moment she taps done, so leaving halfway loses nothing.
  const submit = useCallback(async () => {
    if (!item || sending || !canSubmitAnswer(view, answer)) return;
    setSending(true);
    let finished = false;
    let result: CheckResult | null = null;
    try {
      const res = await fetch(`/api/bonus/${encodeURIComponent(childId)}/answer`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ checkpoint: view.checkpoint, skill: view.skill, itemId: item.id, response: answer, ...(readAloud ? { readAloud: heard.current.has(item.id) } : {}) }),
      });
      if (!res.ok) throw new Error(`answer ${res.status}`);
      const saved = (await res.json()) as { finished?: boolean; outcome?: unknown; unlocked?: unknown; sheet?: SheetRow[] };
      finished = Boolean(saved.finished);
      result = saved;
      if (finished && Array.isArray(saved.sheet) && saved.sheet.length) { setSending(false); setSheet({ rows: saved.sheet, result }); return; }
      log("answer", `saved ${view.checkpoint} ${view.skill} ${index + 1}/${items.length}`);
    } catch (error) {
      console.error(" 🎮 [bonus-layer] [answer] [send-failed]", error);
    }
    setSending(false);
    setAnswer("");
    done.current.add(item.id);
    // Next question she hasn't answered; one she skipped earlier in the list comes after the end.
    const later = nextOpen(items, done.current, index + 1);
    const next = later >= 0 ? later : nextOpen(items, done.current, 0);
    if (finished || next < 0) { onDone(result); return; }
    setIndex(next);
  }, [answer, childId, index, item, items, onDone, readAloud, sending, view]);

  if (sheet) return <ScoreSheet rows={sheet.rows} onNext={() => onDone(sheet.result)} />;
  if (!item) return null;
  const key = (k: string) => setAnswer((a) => (k === "⌫" ? a.slice(0, -1) : cleanAnswer(a + k)));
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "radial-gradient(circle at 50% 30%, #3b1d5e, #12061f)", color: "#fff", display: "grid", placeItems: "center", fontFamily: "system-ui" }}>
      <div style={{ width: "min(760px, 92vw)", textAlign: "center" }}>
        <div style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 18 }}>
          {items.map((row, i) => <span key={row.id} style={{ width: 18, height: 18, borderRadius: 9, background: i < index ? "#b6ff3b" : i === index ? "#ffd23f" : "rgba(255,255,255,.2)" }} />)}
        </div>
        <div style={{ fontSize: item.transfer === "far" ? 30 : 44, fontWeight: 800, lineHeight: 1.3, minHeight: 130 }}>{item.prompt}</div>
        {readAloud && (
          <button type="button" aria-label="Hear it" onClick={() => void hear(item.id, item.prompt)}
            style={{ width: 76, height: 76, borderRadius: 38, border: "3px solid rgba(255,255,255,.7)", background: "rgba(255,255,255,.14)", cursor: "pointer", display: "inline-grid", placeItems: "center" }}>
            <svg viewBox="0 0 48 48" width="42" height="42" aria-hidden="true">
              <path d="M8 18 H16 L28 8 V40 L16 30 H8 Z" fill="#ffd23f" />
              <path d="M34 16 Q40 24 34 32 M38 11 Q47 24 38 37" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
            </svg>
          </button>
        )}
        <div style={{ margin: "18px auto", width: 260, height: 76, borderRadius: 18, background: "#fff", color: "#241332", fontSize: 48, fontWeight: 900, display: "grid", placeItems: "center" }}>{answer || " "}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 90px)", gap: 10, justifyContent: "center" }}>
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "✓"].map((k) => (
            <button key={k} type="button" aria-label={k === "✓" ? "Done" : k === "⌫" ? "Erase" : k}
              onClick={() => (k === "✓" ? void submit() : key(k))}
              style={{ height: 76, borderRadius: 18, border: 0, fontSize: 34, fontWeight: 900, cursor: "pointer", background: k === "✓" ? "#b6ff3b" : "rgba(255,255,255,.14)", color: k === "✓" ? "#1b0b33" : "#fff" }}>{k}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

type SheetRow = { prompt: string; response: string; correct: boolean };

/** Her score sheet when a check ends (human catch 12/19): each question, her answer, a big tick or cross. */
function ScoreSheet({ rows, onNext }: { rows: SheetRow[]; onNext: () => void }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "radial-gradient(circle at 50% 30%, #3b1d5e, #12061f)", color: "#fff", display: "grid", placeItems: "center", fontFamily: "system-ui", overflowY: "auto" }}>
      <div style={{ width: "min(820px, 94vw)", padding: "24px 0" }}>
        <ol aria-label="score sheet" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
          {rows.map((row, i) => (
            <li key={i} style={{ display: "grid", gridTemplateColumns: "60px 1fr auto", alignItems: "center", gap: 14, padding: "10px 16px", borderRadius: 16, background: row.correct ? "rgba(182,255,59,.16)" : "rgba(255,90,90,.16)" }}>
              <span aria-label={row.correct ? "right" : "wrong"} style={{ fontSize: 40, fontWeight: 900, color: row.correct ? "#b6ff3b" : "#ff6b6b" }}>{row.correct ? "✓" : "✗"}</span>
              <span style={{ fontSize: row.prompt.length < 16 ? 30 : 20, fontWeight: row.prompt.length < 16 ? 800 : 400, lineHeight: 1.3 }}>{row.prompt}</span>
              <span style={{ fontSize: 30, fontWeight: 900, minWidth: 70, textAlign: "center", background: "#fff", color: "#241332", borderRadius: 12, padding: "4px 10px" }}>{row.response || "–"}</span>
            </li>
          ))}
        </ol>
        <div style={{ textAlign: "center", marginTop: 18 }}>
          <button type="button" aria-label="Next" onClick={onNext}
            style={{ width: 120, height: 84, borderRadius: 22, border: 0, fontSize: 44, fontWeight: 900, cursor: "pointer", background: "#b6ff3b", color: "#1b0b33" }}>➜</button>
        </div>
      </div>
    </div>
  );
}

/** A screen that is loading spins a star; with `lesson`, her lesson is being made: the hourglass, and the lesson small behind it. */
function MakingBonus({ lesson = false }: { lesson?: boolean }) {
  if (lesson) return (
    <div role="img" aria-label="your lesson is being made" style={{ position: "fixed", inset: 0, zIndex: 300, background: "radial-gradient(circle at 50% 40%, #56657c, #1d2430)", display: "grid", placeItems: "center" }}>
      <div style={{ position: "relative", width: "64vmin", height: "64vmin" }}>
        <svg viewBox="0 0 24 24" aria-hidden="true" style={{ position: "absolute", right: "2%", top: "6%", width: "38%", opacity: 0.55, transform: "rotate(10deg)" }}>
          <rect x="4" y="1.5" width="16" height="21" rx="2" fill="#fffdf4" /><path d="M7.500 7h9" stroke="#5ec8f2" strokeWidth="3" strokeLinecap="round" /><path d="M7.500 14h9M7.500 17h9M7.500 20h5" stroke="#9fb0c8" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <img alt="" src={WAITING_SIGN} style={{ position: "relative", width: "100%", height: "100%" }} />
      </div>
    </div>
  );
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(18,6,31,.92)", display: "grid", placeItems: "center" }}>
      <svg role="img" aria-label="getting ready" viewBox="0 0 100 100" width="180" height="180" style={{ animation: "bonusMake 1.6s linear infinite", filter: "drop-shadow(0 0 22px rgba(182,255,59,.8))" }}>
        <polygon points="50,4 61,37 96,37 68,58 78,92 50,71 22,92 32,58 4,37 39,37" fill="#b6ff3b" />
      </svg>
      <style>{"@keyframes bonusMake{to{transform:rotate(360deg)}}"}</style>
    </div>
  );
}

/**
 * A tutor lesson in its sandboxed frame. A Classroom lesson (TUTOR-02 part 3) also tells the door what step it is on:
 * the line on her screen goes to her companion's screen record, and a page that says it broke, never starts, goes quiet
 * or sticks on one step is reported broken once (lessonBroken), so she is never left on a dead screen.
 */
function BonusLesson({ childId, base, bonusId, url, classroom, onComplete, onLine, onBroken }: { childId: string; base: string; bonusId: string; url: string; classroom: boolean; onComplete: (right: number, total: number) => void; onLine: (line: string) => void; onBroken: (reason: string) => void }) {
  const done = useRef(false);
  const [loaded, setLoaded] = useState(false); // until then the frame is empty: she sees the spinning star, never a blank screen
  // The latest callbacks, so a new line on her screen never restarts the lesson's listeners or cuts off its voice.
  const on = useRef({ onComplete, onLine, onBroken });
  on.current = { onComplete, onLine, onBroken };
  const frame = useRef<HTMLIFrameElement>(null);
  const speech = useRef<Promise<void>>(Promise.resolve());
  const audio = useRef<HTMLAudioElement | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    void fetch(`${base}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bonusId }) })
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [start] [failed]", error));
    const reply = (id: unknown, failed: boolean) => frame.current?.contentWindow?.postMessage({ type: "bonus_said", id, ...(failed ? { failed: true } : {}) }, "*");
    // Every line the lesson says plays in the narrator's ElevenLabs voice, one at a time (no robotic voices, ever).
    let left = false; // she left the lesson: queued lines stay silent
    const openedAt = Date.now(); let answers = 0;
    const say = (id: unknown, text: string) => {
      speech.current = speech.current.then(async () => {
        if (left) return;
        try {
          const res = await fetch(`/api/bonus/${encodeURIComponent(childId)}/say`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
          if (!res.ok) throw new Error(`say ${res.status}`);
          const blob = await res.blob();
          if (left) return; // she left while this line was loading
          const src = URL.createObjectURL(blob);
          // A line that did not play is said to have failed: an answer about a word she never heard must not count (2027-01-02).
          await new Promise<void>((resolve, reject) => {
            const player = new Audio(src);
            audio.current = player;
            player.onended = () => resolve();
            player.onerror = () => reject(new Error("sound_broken"));
            player.play().catch(reject);
          }).finally(() => URL.revokeObjectURL(src));
          reply(id, false);
        } catch (error) {
          console.error(" 🎮 [bonus-layer] [say] [failed]", error);
          reply(id, true);
        }
      });
    };
    let pulse: LessonPulse = { openedAt: Date.now(), lastBeatAt: null, calls: -1, movedAt: Date.now(), waiting: false };
    const broke = (reason: string) => {
      if (done.current) return;
      done.current = true;
      audio.current?.pause();
      on.current.onBroken(reason);
    };
    const watch = classroom ? setInterval(() => { const reason = lessonBroken(pulse, Date.now()); if (reason) broke(reason); }, LESSON_WATCH.everyMs) : null;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { type?: string; id?: unknown; text?: unknown; right?: unknown; total?: unknown; calls?: unknown; waiting?: unknown; line?: unknown; reason?: unknown } | null;
      if (data?.type === "bonus_say" && typeof data.text === "string") { say(data.id, data.text); return; }
      if (classroom && data?.type === "bonus_progress") {
        if (data.waiting === true) frame.current?.focus(); // her keyboard types into the question; the locked frame cannot take it itself
        pulse = lessonBeat(pulse, { calls: Number(data.calls) || 0, waiting: data.waiting === true }, Date.now());
        on.current.onLine(typeof data.line === "string" ? data.line.replace(/\s+/g, " ").trim().slice(0, 300) : "");
        return;
      }
      if (classroom && data?.type === "bonus_broken") { broke(String(data.reason ?? "page_reported").slice(0, 200)); return; }
      if (data?.type === "bonus_save") {
        // Where she is, one save at a time, so an older one never lands last.
        const body = JSON.stringify({ bonusId, state: (data as { state?: unknown }).state ?? null });
        saving.current = saving.current.then(async () => {
          const res = await fetch(`${base}/place`, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });
          if (!res.ok) throw new Error(`place ${res.status}`);
        }).catch((error: unknown) => console.error(" 🎮 [bonus-layer] [place] [failed]", error));
        return;
      }
      if (data?.type === "bonus_check" || data?.type === "bonus_answer") answers++;
      if (data?.type === "bonus_check") {
        // Her first try at a question Sunny marks (contract 85): saved in order, tried three times, and in before the finish.
        const body = JSON.stringify({ visitId: bonusId, id: String(data.id ?? ""), wrote: String((data as { wrote?: unknown }).wrote ?? "") });
        saving.current = saving.current.then(async () => {
          for (let tries = 1; ; tries++) {
            const { status, skip } = await fetch(`${base}/check`, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(ANSWER_LIMIT_MS) })
              .then(async (res) => ({ status: res.ok ? 0 : res.status, skip: res.ok ? ((await res.json()) as { skip?: string[] }).skip ?? [] : [] })).catch(() => ({ status: 503, skip: [] as string[] }));
            // Saved. An opening check hears which questions not to ask any more (contract 90), never how she did.
            if (!status) { frame.current?.contentWindow?.postMessage({ type: "bonus_checked", id: data.id, skip }, "*"); return; }
            if (status < 500 || tries >= 3) { console.error(` 🎮 [bonus-layer] [check] [not-saved] visit=${bonusId} status=${status} tries=${tries}`); frame.current?.contentWindow?.postMessage({ type: "bonus_checked", id: data.id, skip: [] }, "*"); return; }
            await new Promise((resolve) => setTimeout(resolve, tries * 700));
          }
        });
        return;
      }
      const practice = practiceAnswer(data, bonusId);
      if (practice) {
        // Saved as practice from the bonus tutor (BONUS-02), never as a check.
        void fetch(`${base}/practice`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(practice) })
          .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [practice] [failed]", error));
        return;
      }
      if (!data || data.type !== "bonus_complete" || done.current) return;
      done.current = true;
      log("lesson", `complete ${String(data.right)}/${String(data.total)}`);
      audio.current?.pause();
      const right = Number(data.right) || 0, total = Number(data.total) || 0;
      void saving.current.then(() => { if (!left) on.current.onComplete(right, total); });
    };
    window.addEventListener("message", onMessage);
    return () => {
      if (!done.current) void fetch(`${base}/left`, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ bonusId, seconds: Math.round((Date.now() - openedAt) / 1000), answers }) })
        .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [left] [record-failed]", error));
      left = true; if (watch) clearInterval(watch); window.removeEventListener("message", onMessage); audio.current?.pause();
    };
  }, [base, bonusId, childId, classroom]);
  return (
    <><iframe ref={frame} title="Bonus" src={url} sandbox="allow-scripts" onLoad={() => { setLoaded(true); frame.current?.focus(); }}
      style={{ position: "fixed", inset: 0, width: "100vw", height: "100vh", border: 0, zIndex: 300, background: "#12061f" }} />{loaded ? null : <MakingBonus />}</>
  );
}
