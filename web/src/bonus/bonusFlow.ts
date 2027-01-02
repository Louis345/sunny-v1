import { REWARD_CATALOG } from "../../../src/shared/itemLedger";
import type { RewardBreakGame } from "../../../src/shared/rewardBreakGames";
import type { DoorLightNow, DoorLook, RoadPlace, Spots } from "../utils/kioskScreenReport";

/** Pure rules for the bonus layer (bonus-node ticket), so the screen logic has tests. */
export type BonusView = {
  enabled: boolean;
  phase?: "check" | "building" | "ready" | "waiting" | "complete" | "not-ready";
  checkpoint?: string;
  skill?: string;
  items?: { id: string; prompt: string; transfer: "near" | "far" }[];
  /** Items of the due check she already answered (saved one by one); she resumes at the first one not here. */
  answered?: string[];
  /** TUTOR-05: her chart asks for read-aloud, so the narrator reads each question of this check to her. */
  readAloud?: boolean;
  /** BONUS-02: this check is the code-made transfer check after an urgent lesson. */
  transferCheck?: boolean;
  /** A prize granted late whose unlock ceremony has not played yet. */
  prizeCeremony?: boolean;
  prizeCeremonyId?: string;
  /** The prize that late unlock is for; view.prize is already the next one. */
  ceremonyPrize?: BonusView["prize"];
  /** The six questions right after a Classroom lesson: they judge the lesson, and come before any practice. */
  lessonCheck?: boolean;
  bonusId?: string;
  lessonUrl?: string;
  /** unlocked: she already owns this prize (it is won only by passing its test). wrapped (TUTOR-02): the meter is full and her test opens on a later day; the stage shows the prize wrapped. */
  meter?: { filled: number; total: number; unlocked: boolean; wrapped?: boolean; /** How full her next star is (0 to just under 1): right answers she already gave. */ part?: number; /** Contract 91: that star as spots, one a right answer; absent when no right answer can fill one now. */ spots?: Spots; /** Only a finished lesson lights her last star. */ needsLesson?: boolean };
  prize?: { id: string; name: string; previewVideo: string; poster: string; icon?: string };
  /** TUTOR-01: the tutor door's look, from the server: glowing (a visit is due), sleeping until nextAt, or closed while her next lesson is made. */
  door?: { state: DoorLook; nextAt?: string };
  /** What a tap opens (contract 85): a lesson, words that come back, or the challenge. */
  visit?: "lesson" | "words" | "challenge" | "check";
  /** The server's refusal: "door_off" = she has no such door. */
  error?: string;
  /** The light is off: nothing here earns a star now, and a tap plays her last lesson or words again. */
  again?: boolean;
  /** Today's star is lit, so the light is off until tomorrow. */
  earnedToday?: boolean;
  /** TUTOR-01: this check is the mastery test that ends a loop, or a retention check after a pass. */
  kind?: "mastery" | "retention";
  /** TUTOR-02: a practice set is open to her now. */
  practice?: boolean;
  /** TUTOR-02: a tutor lesson that is ready (or that she left), whatever else is due. */
  readyLesson?: ReadyLesson | null;
  /** An urgent homework focus is on: the door works as it did before TUTOR-02 (one visit per session). */
  urgent?: boolean;
  /** TUTOR-02: she has seen the big curtain show for this prize (remembered on the server). */
  showSeen?: boolean;
  /** Contract 85: a subject's own door gives a new visit each time, so one lesson a session does not close it. */
  everyVisit?: boolean;
  /** Contract 85: the visit that is ready is her challenge, which wins the prize. */
  challenge?: boolean;
  /** A track with its own prizes: she picks one of these two before her road begins. */
  choose?: NonNullable<BonusView["prize"]>[];
  /** Her Japanese door: open once her level check is done. */
  bigDoor?: { open: boolean };
};

/** What she has already had this session (TUTOR-02): at most one check or test and one tutor lesson; the rest is practice. */
export type SessionDone = { check: boolean; lesson: boolean };

/** kind "classroom" (TUTOR-02 part 3): the Classroom engine page plays it and reports its progress to the door. */
export type ReadyLesson = { bonusId: string; lessonUrl: string; kind?: "classroom" };

/** Her ready lesson, from the server's readyLesson or (the ready phase) its own fields. */
export function lessonOf(view: BonusView | null): ReadyLesson | null {
  if (view?.readyLesson) return view.readyLesson;
  return view?.phase === "ready" && view.bonusId && view.lessonUrl ? { bonusId: view.bonusId, lessonUrl: view.lessonUrl } : null;
}

/**
 * What a tap on the tutor door does (TUTOR-02): a due check or test, then a ready lesson, then practice. A check or test
 * she left partway is finished first. A lesson that failed or one she already had never blocks practice; one that
 * rounds wait for (contract 91: practice is closed) opens even when she had one today.
 */
export function doorAction(view: BonusView | null, done: SessionDone): "check" | "lesson" | "practice" | "wait" | "none" {
  if (!view?.enabled) return "none";
  if (view.urgent) return done.check || done.lesson ? "none" : starAction(view);
  const leftPartway = view.phase === "check" && (view.answered?.length ?? 0) > 0;
  // Her challenge is the one thing left on a full road, so it never waits for another session (TUTOR-04).
  if (view.phase === "check" && (leftPartway || !done.check || view.kind === "mastery" || view.lessonCheck)) return "check";
  if (lessonOf(view) && (view.everyVisit || !done.lesson || view.practice === false)) return "lesson";
  if (view.practice) return "practice";
  return view.phase === "building" ? "wait" : "none";
}

/**
 * The tutor door's look: absent when the bonus is off; glowing while a tap would open something for her this session
 * (TUTOR-02: practice counts); making while her next lesson is made (contract 91); sleeping otherwise.
 */
export function tutorDoorLook(view: BonusView | null, done: SessionDone): DoorLook | null {
  if (!view?.enabled) return null;
  const action = doorAction(view, done);
  // Today's star is lit: the moon, also while tomorrow's lesson is made.
  return view.again || action === "none" || (action === "wait" && view.door?.state === "sleeping") ? "sleeping" : action === "wait" ? "making" : "glowing";
}

/** Her door's light for the rest of her hallway; what each word means is with DoorLightNow. */
export function doorLight(view: BonusView | null, done: SessionDone): DoorLightNow {
  if (!view?.enabled) return view?.enabled === false || view?.error === "door_off" ? "none" : "off";
  if (tutorDoorLook(view, done) === "glowing") return "work";
  if (view.door?.state !== "sleeping") return view.door?.state === "glowing" ? "dark" : "off";
  if (view.earnedToday || view.meter?.wrapped) return "won";
  const wakes = view.door.nextAt ? new Date(view.door.nextAt) : null, today = new Date();
  return view.phase === "building" || view.phase === "not-ready" || (wakes && (wakes < today || wakes.toDateString() === today.toDateString())) ? "off" : "rest";
}

/** The one thing that comes next, for the end of a round (contract 91): the same answer her door's look gives. */
export type NextThing = "tomorrow" | "rest" | "making" | "lesson" | "check" | "more";
export function nextThing(view: BonusView, done: SessionDone): NextThing {
  const look = tutorDoorLook(view, done), action = doorAction(view, done);
  if (look === "making") return "making";
  if (look !== "glowing") return view.earnedToday || view.meter?.wrapped || view.door?.nextAt ? "tomorrow" : "rest";
  if (action === "lesson" && view.visit) return view.visit === "lesson" ? "lesson" : view.visit === "words" ? "more" : "check";
  return action === "lesson" || action === "check" ? action : "more";
}
/** What the server says a round came to: a set, a words round or a lesson. */
export type RoundResult = { round?: { right: number; asked: number }; before?: { filled?: number; spots?: Spots }; meter: NonNullable<BonusView["meter"]> };
/** Her result on the stage: right of asked, her spots before and after (all of them when the star is won), and what comes next. */
export function roundOnStage(result: RoundResult, lit: boolean, next: NextThing) {
  const before = result.before?.spots ?? null;
  return { won: lit, round: result.round ?? null, before, spots: lit && before ? { right: before.of, of: before.of } : result.meter.spots ?? null, next };
}

/** Where her marker stands on the road to the prize (TUTOR-04): her next star, the moon (done for today), the challenge, the prize. */
export function roadAt(view: Pick<BonusView, "meter">): RoadPlace {
  const meter = view.meter;
  if (meter?.unlocked) return "prize";
  if (meter?.wrapped) return "moon";
  return meter && meter.total > 0 && meter.filled >= meter.total ? "challenge" : "stars";
}

/** Five stars and the challenge is tomorrow: her door sleeps, and a tap on it only shows her the road. */
export const doneForToday = (view: BonusView | null): boolean => Boolean(view?.enabled && !view.urgent && view.meter?.wrapped && !view.meter.unlocked);

/** The prize as a game she can play right after she wins it; null when the prize is not a game. */
export function prizeGame(prizeId: string | undefined): RewardBreakGame | null {
  const item = REWARD_CATALOG.find((row) => row.id === prizeId && row.kind === "game" && row.gameId);
  return item ? { gameId: item.gameId!, name: item.name, icon: item.icon, file: `${item.gameId}.html`, fullScreen: true } : null;
}

/**
 * After a mastery test: a pass plays the unlock only when the server says the prize was granted (TUTOR-02); a pass that
 * wins no new prize (she already owns it) plays the cheer; not yet shows the prize again with its empty bars. Never a score.
 */
export function masteryCurtain(outcome: unknown, granted: unknown): "unlock" | "cheer" | "reveal" | null {
  return outcome === "passed" ? (granted === true ? "unlock" : "cheer") : outcome === "not-yet" ? "reveal" : null;
}

/**
 * "reveal" plays before she enters a bonus: the prize with the bars she has already lit. "progress" lights a new bar;
 * "unlock" is the win; "cheer" is a pass that wins no new prize. quick (TUTOR-02): the stage appears at once, with no big
 * show. wrapped: the prize is wrapped with a sleeping moon (full meter, test on a later day); the win is never quick or
 * wrapped. owned: she already has this prize, so it is drawn as hers (never wrapped) and nothing new is promised.
 * road (TUTOR-04): her stars, the moon, the challenge and the prize, with her marker; from = where it glides from. None for
 * an urgent focus, whose bars win no prize.
 */
export function curtainData(view: BonusView, mode: "reveal" | "progress" | "unlock" | "cheer", quick = false, from?: RoadPlace) {
  const owned = Boolean(view.meter?.unlocked) && mode !== "unlock";
  const total = view.meter?.total || 3;
  const filled = Math.min(view.meter?.filled ?? 0, total);
  return {
    prizeName: view.prize?.name ?? "prize",
    prizeIcon: view.prize?.icon ?? "",
    road: view.urgent ? null : { at: mode === "unlock" ? "prize" as const : roadAt(view), ...(from ? { from } : {}) },
    previewVideo: [
      { src: view.prize?.previewVideo ?? "", type: "video/webm" },
      { src: (view.prize?.previewVideo ?? "").replace(/\.webm$/, ".mp4"), type: "video/mp4" },
    ],
    poster: view.prize?.poster ?? "",
    filled,
    total,
    part: filled < total ? view.meter?.part ?? 0 : 0,
    spots: view.urgent ? null : view.meter?.spots ?? null,
    needsLesson: !view.urgent && view.meter?.needsLesson === true,
    mode,
    quick: quick && mode !== "unlock",
    wrapped: Boolean(view.meter?.wrapped) && mode !== "unlock" && mode !== "cheer" && !owned,
    owned,
  };
}

/** The server's one phase as an action: the urgent focus's door, and the door before TUTOR-02. */
export function starAction(view: BonusView | null): "check" | "wait" | "lesson" | "none" {
  if (!view?.enabled) return "none";
  if (view.phase === "check") return "check";
  if (view.phase === "building") return "wait";
  if (view.phase === "ready") return "lesson";
  return "none";
}

/** After a lesson's curtains (BONUS-02): straight into the transfer check when one is due, else the bonus rests. */
export function afterLessonStage(view: BonusView | null): "check" | "hidden" {
  // Only the checks that judge the lesson (urgent transfer, or the six questions): any other check waits for her next session.
  return view?.enabled && view.phase === "check" && (view.transferCheck || view.lessonCheck) && view.items ? "check" : "hidden";
}

/** A prize granted late (its game was installed after her meter filled) plays its unlock once, on her board. */
export function shouldPlayPrizeCeremony(view: BonusView | null, at: { onBoard: boolean; playing: boolean }): boolean {
  return Boolean(view?.enabled && view.prizeCeremony && at.onBoard && !at.playing);
}

/** On the transfer check an empty ✓ is ignored (her first real try is the one that counts); the blind check is unchanged. */
export function canSubmitAnswer(view: BonusView | null, answer: string): boolean {
  return !((view?.transferCheck || view?.lessonCheck) && !answer.trim());
}

/** A lesson's bonus_answer message, as the practice record the server saves (BONUS-02); anything else is null. */
export function practiceAnswer(data: unknown, bonusId: string): { bonusId: string; correct: boolean; prompt?: string; response?: string; itemId?: string } | null {
  const msg = data as { type?: unknown; correct?: unknown; prompt?: unknown; response?: unknown; itemId?: unknown } | null;
  if (!msg || msg.type !== "bonus_answer" || typeof msg.correct !== "boolean") return null;
  const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined);
  const out: { bonusId: string; correct: boolean; prompt?: string; response?: string; itemId?: string } = { bonusId, correct: msg.correct };
  for (const key of ["prompt", "response", "itemId"] as const) {
    const value = text(msg[key]);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Only digits count as an answer; spaces, commas and a dollar sign are allowed while she types. */
export function cleanAnswer(raw: string): string {
  return raw.replace(/[^\d]/g, "").slice(0, 6);
}

/**
 * The watch on a Classroom lesson's page (TUTOR-02 part 3). The page tells the door what step it is on every few seconds
 * (bonus_progress). The door calls the lesson broken when the page never starts talking, goes quiet, or stays on one step
 * too long while it is not waiting for her. Her thinking time on a question is never counted. Bounded waits, in ms.
 */
export const LESSON_WATCH = { startMs: 45000, silenceMs: 20000, stuckMs: 90000, everyMs: 2000 } as const;
export type LessonPulse = { openedAt: number; lastBeatAt: number | null; calls: number; /** When the step last changed, or she was last being waited for. */ movedAt: number; waiting: boolean };

export function lessonBeat(pulse: LessonPulse, beat: { calls: number; waiting: boolean }, now: number): LessonPulse {
  const moved = beat.calls !== pulse.calls || beat.waiting || pulse.lastBeatAt === null;
  return { ...pulse, lastBeatAt: now, calls: beat.calls, waiting: beat.waiting, movedAt: moved ? now : pulse.movedAt };
}

export function lessonBroken(pulse: LessonPulse, now: number): "no_start_signal" | "no_progress_signal" | "stuck_step" | null {
  if (pulse.lastBeatAt === null) return now - pulse.openedAt > LESSON_WATCH.startMs ? "no_start_signal" : null;
  if (now - pulse.lastBeatAt > LESSON_WATCH.silenceMs) return "no_progress_signal";
  return !pulse.waiting && now - pulse.movedAt > LESSON_WATCH.stuckMs ? "stuck_step" : null;
}
