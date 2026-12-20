import type { DoorClaim } from "../components/SubjectDoors/doorTrip";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TutorScreen } from "../utils/kioskScreenReport";
import { afterLessonStage, canSubmitAnswer, cleanAnswer, curtainData, masteryCurtain, practiceAnswer, shouldPlayPrizeCeremony, starAction, tutorDoorLook, type BonusView } from "./bonusFlow";

/**
 * The tutor door (TUTOR-01, docs/tickets/session-2026-12-19/TUTOR-01-the-tutor-door.md): a third door in her hallway,
 * beside the subject doors. It glows when a tutor visit is due and sleeps (moon) when the next visit is days away. A tap
 * opens the curtains on the prize and the bars she has lit, then the work (a blind check, the tutor's lesson, or the
 * mastery test); then the curtains again. One visit per session. It never edits a board; it only talks to /api/bonus.
 * Off unless the server enables it. (Before TUTOR-01 this was a star that dropped onto her board after a finished stop.)
 */
type Stage = "door" | "curtain" | "check" | "waiting" | "lesson";
export type CompanionMoment = { moment: "door" | "reveal" | "bar" | "unlock" | "not-yet"; prize: string; filled: number; total: number } | { moment: "check-open" | "check-closed" };

const log = (action: string, result = "") => console.log(` 🎮 [bonus-layer] [${action}] ${result}`);
const POLL_MS = 4000;
/** How long her tap on the door may wait for an answer or the curtain (Law 2). */
const ANSWER_LIMIT_MS = 8000;
const MAX_POLLS = 150; // ten minutes of waiting for the tutor, then stop asking (Law 2)

/**
 * Once per session, outside the component (BONUS-01): drawing the hallway again must not announce the door a second
 * time, nor wake it after her one visit. Keyed by child and her voice session id (the kiosk page is not reloaded between
 * sessions, and her next session wakes the door again).
 */
const bonusSessions = new Map<string, "announced" | "resting">();
const sessionKey = (childId: string, sessionId: string | null) => `${childId}:${sessionId ?? "no-session"}`;
/** Tests start each case from a fresh session. */
export function forgetBonusSessions(): void { bonusSessions.clear(); }

type RevealApi = { play: (data: unknown) => Promise<void>; destroy: () => void };
const CURTAIN_URL: string = "/bonus/curtain/prize-reveal.js"; // a static file in web/public, loaded at runtime
const loadCurtain = () => import(/* @vite-ignore */ CURTAIN_URL) as Promise<{ createPrizeReveal: (h: HTMLElement) => RevealApi }>;
async function playCurtain(data: unknown): Promise<void> {
  const mod = await Promise.race([loadCurtain(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("curtain_timed_out")), ANSWER_LIMIT_MS))]);
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;z-index:400;";
  document.body.appendChild(host);
  try {
    const reveal = mod.createPrizeReveal(host);
    await reveal.play(data);
    reveal.destroy();
  } finally {
    host.remove();
  }
}

type Props = {
  childId: string;
  sessionId?: string | null;
  /** Her hallway of doors is on screen: the tutor door is drawn there and nowhere else. */
  inHallway: boolean;
  /** She is on her way through another door: the tutor door steps aside until she is back in the hallway. */
  doorAway?: boolean;
  doorClaim?: { current: DoorClaim };
  /** Every one of her homework doors is locked (recorded with each visit, for the 30-day check). */
  homeworkLocked?: boolean;
  onCompanion: (moment: CompanionMoment) => void;
  /** Whether she has a tutor door at all (the bonus is on for her): the hallway shows even with one subject then. */
  onDoorChange?: (on: boolean) => void;
  /** What this layer shows right now, for the kiosk's one screen report (12/19); null when it shows nothing. */
  onScreen?: (screen: TutorScreen | null) => void;
};

type CheckProgress = { answered: number; total: number } | "sheet";

export function BonusLayer({ childId, sessionId = null, inHallway, doorAway = false, doorClaim, homeworkLocked = false, onCompanion, onDoorChange, onScreen }: Props) {
  const [view, setView] = useState<BonusView | null>(null);
  const [stage, setStage] = useState<Stage>("door");
  const key = sessionKey(childId, sessionId);
  const [resting, setResting] = useState(() => bonusSessions.get(key) === "resting");
  useEffect(() => { setResting(bonusSessions.get(key) === "resting"); }, [key]); // her next session wakes the door
  const polls = useRef(0);
  const ownClaim = useRef<DoorClaim>(null);
  const claim = doorClaim ?? ownClaim;
  const release = useCallback(() => { if (claim.current === "tutor") claim.current = null; }, [claim]);
  useEffect(() => release, [release]);
  const [tapped, setTapped] = useState<"opening" | "shake" | null>(null);
  const inHallwayNow = useRef(inHallway);
  inHallwayNow.current = inHallway;
  const doorChange = useRef(onDoorChange);
  doorChange.current = onDoorChange;
  // Every curtain, the late prize's too (it plays without a stage), is on screen while it plays.
  const [curtainOn, setCurtainOn] = useState(false);
  const showCurtain = useCallback(async (data: unknown) => {
    setCurtainOn(true);
    try { await playCurtain(data); } finally { setCurtainOn(false); }
  }, []);
  const [checkProgress, setCheckProgress] = useState<CheckProgress | null>(null);
  useEffect(() => { if (stage !== "check") setCheckProgress(null); }, [stage]);

  const refresh = useCallback(async (): Promise<BonusView | null> => {
    try {
      const res = await fetch(`/api/bonus/${encodeURIComponent(childId)}`, { signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });
      const next = (await res.json()) as BonusView;
      setView(next);
      return next;
    } catch (error) {
      console.error(" 🎮 [bonus-layer] [refresh] [failed]", error);
      return null;
    }
  }, [childId]);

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
      const look = tutorDoorLook(next, bonusSessions.get(key) === "resting");
      log("door", `[shown] state=${look ?? "off"} phase=${next.phase ?? "none"}${next.door?.nextAt ? ` next=${next.door.nextAt}` : ""}`);
      if (look === "glowing") loadCurtain().catch((error: unknown) => console.warn(" 🎮 [bonus-layer] [curtain] [preload-failed]", error)); // ready before her tap
      if (look !== "glowing" || bonusSessions.has(key)) return;
      bonusSessions.set(key, "announced");
      const data = curtainData(next, "reveal");
      onCompanion({ moment: "door", prize: data.prizeName, filled: data.filled, total: data.total });
    }).catch((error: unknown) => console.error(" 🎮 [bonus-layer] [door] [refresh-failed]", error));
    return () => { cancelled = true; };
  }, [inHallway, key, refresh, onCompanion]);

  // A prize granted late (its game arrived after she earned it) plays its unlock once, in her hallway (BONUS-02 review).
  const ceremonyPlaying = useRef(false);
  useEffect(() => {
    if (!shouldPlayPrizeCeremony(view, { onBoard: inHallway, playing: ceremonyPlaying.current }) || !view) return;
    if (claim.current) { log("prize", `[held] ${claim.current} door first`); return; } // it plays when she is next in her hallway
    claim.current = "tutor";
    ceremonyPlaying.current = true;
    const data = curtainData({ ...view, meter: view.meter ? { ...view.meter, unlocked: true } : view.meter }, "unlock");
    log("prize", `late-unlock ${view.prizeCeremonyId ?? ""}`);
    onCompanion({ moment: "unlock", prize: data.prizeName, filled: data.filled, total: data.total });
    void showCurtain(data)
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [prize] [curtain-failed]", error))
      .then(() => fetch(`/api/bonus/${encodeURIComponent(childId)}/ceremony-shown`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prizeId: view.prizeCeremonyId }), signal: AbortSignal.timeout(ANSWER_LIMIT_MS) }))
      .then(() => refresh())
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [prize] [ack-failed]", error))
      .finally(() => { ceremonyPlaying.current = false; release(); });
  }, [view, inHallway, childId, claim, onCompanion, refresh, release, showCurtain]);

  // While the tutor builds her visit, check every few seconds (bounded): on the waiting screen, or with the door in view.
  useEffect(() => {
    if (view?.phase !== "building" || !(stage === "waiting" || (stage === "door" && inHallway))) return;
    if (polls.current >= MAX_POLLS) { log("poll", "stopped after limit"); return; }
    const timer = setTimeout(() => { polls.current += 1; void refresh(); }, POLL_MS);
    return () => clearTimeout(timer);
  }, [view, stage, inHallway, refresh]);

  // A check measures what she does on her own: her companion sleeps and hears no room talk while it is open (human catch 12/19).
  const checkShown = stage === "check";
  const companionNow = useRef(onCompanion);
  companionNow.current = onCompanion;
  useEffect(() => {
    if (!checkShown) return;
    companionNow.current({ moment: "check-open" });
    return () => companionNow.current({ moment: "check-closed" });
  }, [checkShown]);

  // When she is waiting and the lesson becomes ready, open it.
  useEffect(() => {
    if (stage === "waiting" && view?.phase === "ready") setStage("lesson");
  }, [stage, view]);

  const go = useCallback((next: BonusView | null) => {
    const action = starAction(next);
    setStage(action === "check" ? "check" : action === "lesson" ? "lesson" : action === "wait" ? "waiting" : "door");
  }, []);

  // Her one visit this session is done: the door sleeps until her next session.
  const rest = useCallback((why: string) => {
    bonusSessions.set(key, "resting");
    setResting(true);
    log("door", `[sleeping] ${why}; until next session`);
    setStage("door");
  }, [key]);

  // Tap the door: the curtains show what she's practising for, then the work. A sleeping door stays shut.
  const tapDoor = useCallback(async () => {
    if (tutorDoorLook(view, resting) !== "glowing") { log("door", "[sleeping-tap]"); return; }
    if (claim.current) {
      log("door", `[tap-refused] ${claim.current} door first`);
      if (claim.current === "subject") setTapped("shake");
      return;
    }
    claim.current = "tutor";
    setTapped("opening");
    void fetch(`/api/bonus/${encodeURIComponent(childId)}/door-opened`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ homeworkLocked }) })
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [door] [record-failed]", error));
    const next = (await refresh()) ?? view;
    setTapped(null);
    if (!next) { release(); return; }
    if (!inHallwayNow.current) { log("door", "[tap-ignored-off-hallway]"); release(); return; }
    const data = curtainData(next, "reveal");
    log("door", `[opened] phase=${next.phase ?? "none"} meter=${data.filled}/${data.total} homeworkLocked=${homeworkLocked}`);
    setStage("curtain");
    onCompanion({ moment: "reveal", prize: data.prizeName, filled: data.filled, total: data.total });
    await showCurtain(data).catch((error: unknown) => console.error(" 🎮 [bonus-layer] [curtain] [failed]", error));
    go(next);
  }, [childId, go, homeworkLocked, onCompanion, refresh, release, resting, claim, showCurtain, view]);

  // The bonus turned off during a visit: nothing of it is drawn any more, so the visit is over (a curtain ends by itself).
  useEffect(() => {
    if (enabled !== false || stage === "door" || stage === "curtain") return;
    log("door", `[closed] bonus off during ${stage}`);
    setStage("door");
  }, [enabled, stage]);

  // Back at the door after a visit: her other doors may open again.
  const wasAway = useRef(false);
  useEffect(() => {
    if (stage === "door" && wasAway.current) release();
    wasAway.current = stage !== "door";
  }, [stage, release]);

  // Her way out of any bonus screen: back to her hallway, the door still there to come back to.
  const leave = useCallback(() => {
    log("leave", `from=${stage}`);
    setStage("door");
  }, [stage]);

  // One check per session (owner, 2026-12-09: twenty questions in a row exhausted her). After her mastery test
  // (TUTOR-01) the curtains play: the unlock on a pass, the prize with empty bars on not yet. Never a score.
  const afterCheck = useCallback(async (result: { outcome?: unknown } | null) => {
    const curtain = masteryCurtain(result?.outcome);
    const next = (await refresh()) ?? view;
    if (curtain && next) {
      const meter = curtain === "unlock" ? { filled: next.meter?.total || 3, total: next.meter?.total || 3, unlocked: true } : next.meter;
      const data = curtainData({ ...next, meter }, curtain);
      log("mastery", `[${String(result?.outcome)}] curtain=${curtain}`);
      setStage("curtain");
      onCompanion({ moment: curtain === "unlock" ? "unlock" : "not-yet", prize: data.prizeName, filled: data.filled, total: data.total });
      await showCurtain(data).catch((error: unknown) => console.error(" 🎮 [bonus-layer] [mastery] [curtain-failed]", error));
    }
    rest(curtain ? "mastery test finished" : "check finished");
  }, [onCompanion, refresh, rest, showCurtain, view]);

  // After the lesson: the curtains again, one more bar lit.
  const finishLesson = useCallback(async (right: number, total: number) => {
    if (!view?.bonusId) return;
    try {
      const res = await fetch(`/api/bonus/${encodeURIComponent(childId)}/finish`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bonusId: view.bonusId, right, total }),
      });
      const done = (await res.json()) as { meter: { filled: number; total: number; unlocked: boolean } };
      const mode = done.meter.unlocked ? "unlock" : "progress";
      const data = curtainData({ ...view, meter: done.meter }, mode);
      setStage("curtain");
      onCompanion({ moment: mode === "unlock" ? "unlock" : "bar", prize: data.prizeName, filled: done.meter.filled, total: done.meter.total });
      await showCurtain(data);
    } catch (error) {
      console.error(" 🎮 [bonus-layer] [finish] [failed]", error);
    }
    // An urgent lesson is followed by its code-made transfer check (BONUS-02), shown like any blind check.
    const after = afterLessonStage(await refresh());
    log("lesson", `finished; next=${after}`);
    if (after === "check") setStage("check");
    else rest("lesson finished");
  }, [childId, view, refresh, onCompanion, rest, showCurtain]);

  // Renders => reports (12/19 lab invariant): the stage on screen goes up to the kiosk's one screen report, from the same
  // conditions that draw it below. A check sends only its progress, never its questions, her answers or the sheet.
  const look = tutorDoorLook(view, resting);
  const checkOpen = stage === "check" && view?.phase === "check" && Boolean(view.items);
  const shown: TutorScreen | null = !view?.enabled ? null
    : curtainOn || stage === "curtain" ? { stage: "curtain" }
    : checkOpen ? (checkProgress === "sheet" ? { stage: "score_sheet" } : { stage: "check", ...(checkProgress ?? { answered: view.answered?.length ?? 0, total: view.items?.length ?? 0 }) })
    : stage === "waiting" ? { stage: "waiting" }
    : stage === "lesson" && view.lessonUrl && view.bonusId ? { stage: "lesson" }
    : inHallway && stage === "door" && look ? { stage: "door", door: look } : null;
  const shownKey = JSON.stringify(shown);
  const screenNow = useRef(onScreen);
  screenNow.current = onScreen;
  useEffect(() => {
    log("screen", `[reported] ${shownKey}`);
    screenNow.current?.(JSON.parse(shownKey) as TutorScreen | null);
  }, [shownKey]);
  useEffect(() => () => screenNow.current?.(null), []);

  if (!view?.enabled) return null;
  return (
    <>
      {inHallway && stage === "door" && look ? <TutorDoorButton state={look} away={doorAway} tapped={tapped} onStill={() => setTapped((now) => (now === "shake" ? null : now))} onTap={() => void tapDoor()} /> : null}
      {stage === "check" && view.phase === "check" && view.items ? (
        <><BlindCheck key={`${view.checkpoint}:${view.skill}`} childId={childId} view={view} onProgress={setCheckProgress} onDone={(result) => void afterCheck(result)} /><WayOut onLeave={leave} /></>
      ) : null}
      {stage === "waiting" ? <><MakingBonus /><WayOut onLeave={leave} /></> : null}
      {stage === "lesson" && view.lessonUrl && view.bonusId ? (
        <><BonusLesson childId={childId} bonusId={view.bonusId} url={view.lessonUrl} onComplete={(r, t) => void finishLesson(r, t)} /><WayOut onLeave={leave} /></>
      ) : null}
    </>
  );
}

/** The tutor door: a picture door with a star, no words. Glowing: gold light and a bob. Sleeping: dim, with a moon. */
function TutorDoorButton({ state, away, tapped, onStill, onTap }: { state: "glowing" | "sleeping"; away: boolean; tapped: "opening" | "shake" | null; onStill: () => void; onTap: () => void }) {
  const glowing = state === "glowing";
  return (
    <button type="button" aria-label="tutor door" data-state={state} data-opening={String(tapped === "opening")} data-shake={String(tapped === "shake")} onClick={onTap} onAnimationEnd={onStill} className="tutor-door"
      style={{ position: "fixed", right: "5vw", bottom: "12vh", zIndex: 35, width: "17vmin", height: "27vmin", border: 0, padding: 0, background: "transparent", cursor: glowing ? "pointer" : "default", opacity: away ? 0 : 1, pointerEvents: away ? "none" : "auto", transition: "opacity .25s ease-out" }}>
      <style>{"@media (prefers-reduced-motion:no-preference){.tutor-door[data-state=glowing]{animation:tutorDoorBob 2.4s ease-in-out infinite}.tutor-door[data-state=glowing] .tutor-door-star{animation:tutorDoorStar 1.4s ease-in-out infinite;transform-origin:50px 36px}}.tutor-door[data-opening=true]{scale:.93;filter:brightness(1.2)}.tutor-door[data-shake=true][data-state]{animation:tutorDoorShake .45s ease-in-out}@keyframes tutorDoorShake{20%,60%{transform:rotate(-4deg)}40%,80%{transform:rotate(4deg)}}@keyframes tutorDoorBob{50%{transform:translateY(-.8vmin)}}@keyframes tutorDoorStar{50%{transform:scale(1.12) rotate(8deg)}}"}</style>
      <svg viewBox="0 0 100 160" width="100%" height="100%" aria-hidden="true"
        style={{ filter: glowing ? "drop-shadow(0 0 2.4vmin rgba(255,214,90,.95))" : "saturate(.35) brightness(.7)" }}>
        <path d="M6 158 V52 Q6 6 50 6 Q94 6 94 52 V158Z" fill="#5a3399" />
        <path d="M14 158 V54 Q14 14 50 14 Q86 14 86 54 V158Z" fill={glowing ? "#ffd77a" : "#6b5a8a"} />
        <path d="M20 158 V56 Q20 20 50 20 Q80 20 80 56 V158Z" fill="#7b4fd6" />
        <circle cx="68" cy="104" r="4.5" fill="#ffd34d" />
        <polygon className="tutor-door-star" points="50,14 57,32 76,32 61,44 66,62 50,51 34,62 39,44 24,32 43,32" fill={glowing ? "#b6ff3b" : "#9a93ad"} stroke="#ff4fd8" strokeWidth={glowing ? 3 : 0} strokeLinejoin="round" transform="translate(0 12)" />
        {glowing ? null : <path data-testid="tutor-door-moon" d="M62 92 A20 20 0 1 1 62 132 A15 15 0 1 0 62 92Z" fill="#f4e7a1" />}
      </svg>
    </button>
  );
}

/** The first question at or after `from` she hasn't answered, or -1. */
function nextOpen(items: { id: string }[], done: Set<string>, from: number): number {
  return items.findIndex((row, i) => i >= from && !done.has(row.id));
}

function BlindCheck({ childId, view, onProgress, onDone }: { childId: string; view: BonusView; onProgress: (progress: CheckProgress) => void; onDone: (result: { outcome?: unknown } | null) => void }) {
  const items = view.items ?? [];
  const done = useRef(new Set(view.answered ?? []));
  const [index, setIndex] = useState(() => Math.max(0, nextOpen(items, done.current, 0)));
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const [sheet, setSheet] = useState<{ rows: SheetRow[]; result: { outcome?: unknown } | null } | null>(null);
  const item = items[index];
  // How far along she is (a count only) and whether her sheet is up, for the screen report.
  useEffect(() => { onProgress(sheet ? "sheet" : { answered: done.current.size, total: items.length }); }, [index, sheet, items.length, onProgress]);

  // Each answer is saved the moment she taps done, so leaving halfway loses nothing.
  const submit = useCallback(async () => {
    if (!item || sending || !canSubmitAnswer(view, answer)) return;
    setSending(true);
    let finished = false;
    let result: { outcome?: unknown } | null = null;
    try {
      const res = await fetch(`/api/bonus/${encodeURIComponent(childId)}/answer`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ checkpoint: view.checkpoint, skill: view.skill, itemId: item.id, response: answer }),
      });
      if (!res.ok) throw new Error(`answer ${res.status}`);
      const saved = (await res.json()) as { finished?: boolean; outcome?: unknown; sheet?: SheetRow[] };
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
  }, [answer, childId, index, item, items, onDone, sending, view]);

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
              <span style={{ fontSize: 20, lineHeight: 1.3 }}>{row.prompt}</span>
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

/** The same picture button (a house, no words) on every full-screen bonus screen, above whatever the screen shows. */
function WayOut({ onLeave }: { onLeave: () => void }) {
  return (
    <button type="button" aria-label="Leave" onClick={onLeave}
      style={{ position: "fixed", left: 24, top: 24, zIndex: 310, width: 84, height: 84, borderRadius: 42, border: "3px solid rgba(255,255,255,.7)", background: "rgba(36,19,50,.78)", cursor: "pointer", display: "grid", placeItems: "center", boxShadow: "0 6px 20px rgba(0,0,0,.35)" }}>
      <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
        <path d="M6 24 L24 8 L42 24" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 22 V40 H36 V22" fill="#ffd23f" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
        <rect x="20" y="28" width="8" height="12" rx="2" fill="#241332" />
      </svg>
    </button>
  );
}

function MakingBonus() {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(18,6,31,.92)", display: "grid", placeItems: "center" }}>
      <svg viewBox="0 0 100 100" width="180" height="180" style={{ animation: "bonusMake 1.6s linear infinite", filter: "drop-shadow(0 0 22px rgba(182,255,59,.8))" }}>
        <polygon points="50,4 61,37 96,37 68,58 78,92 50,71 22,92 32,58 4,37 39,37" fill="#b6ff3b" />
      </svg>
      <style>{"@keyframes bonusMake{to{transform:rotate(360deg)}}"}</style>
    </div>
  );
}

function BonusLesson({ childId, bonusId, url, onComplete }: { childId: string; bonusId: string; url: string; onComplete: (right: number, total: number) => void }) {
  const done = useRef(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const speech = useRef<Promise<void>>(Promise.resolve());
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    void fetch(`/api/bonus/${encodeURIComponent(childId)}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bonusId }) })
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [start] [failed]", error));
    const reply = (id: unknown, failed: boolean) => frame.current?.contentWindow?.postMessage({ type: "bonus_said", id, ...(failed ? { failed: true } : {}) }, "*");
    // Every line the lesson says plays in her companion's ElevenLabs voice, one at a time (no robotic voices, ever).
    let left = false; // she left the lesson: queued lines stay silent
    const say = (id: unknown, text: string) => {
      speech.current = speech.current.then(async () => {
        if (left) return;
        try {
          const res = await fetch(`/api/bonus/${encodeURIComponent(childId)}/say`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
          if (!res.ok) throw new Error(`say ${res.status}`);
          const blob = await res.blob();
          if (left) return; // she left while this line was loading
          const src = URL.createObjectURL(blob);
          await new Promise<void>((resolve) => {
            const player = new Audio(src);
            audio.current = player;
            player.onended = () => resolve();
            player.onerror = () => resolve();
            player.play().catch(() => resolve());
          });
          URL.revokeObjectURL(src);
          reply(id, false);
        } catch (error) {
          console.error(" 🎮 [bonus-layer] [say] [failed]", error);
          reply(id, true);
        }
      });
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { type?: string; id?: unknown; text?: unknown; right?: unknown; total?: unknown } | null;
      if (data?.type === "bonus_say" && typeof data.text === "string") { say(data.id, data.text); return; }
      const practice = practiceAnswer(data, bonusId);
      if (practice) {
        // Saved as practice from the bonus tutor (BONUS-02), never as a check.
        void fetch(`/api/bonus/${encodeURIComponent(childId)}/practice`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(practice) })
          .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [practice] [failed]", error));
        return;
      }
      if (!data || data.type !== "bonus_complete" || done.current) return;
      done.current = true;
      log("lesson", `complete ${String(data.right)}/${String(data.total)}`);
      audio.current?.pause();
      onComplete(Number(data.right) || 0, Number(data.total) || 0);
    };
    window.addEventListener("message", onMessage);
    return () => { left = true; window.removeEventListener("message", onMessage); audio.current?.pause(); };
  }, [bonusId, childId, onComplete]);
  return (
    <iframe ref={frame} title="Bonus" src={url} sandbox="allow-scripts"
      style={{ position: "fixed", inset: 0, width: "100vw", height: "100vh", border: 0, zIndex: 300, background: "#fff" }} />
  );
}
