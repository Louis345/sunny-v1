import { useCallback, useEffect, useRef, useState } from "react";
import { afterLessonStage, canSubmitAnswer, cleanAnswer, curtainData, practiceAnswer, shouldOpenCurtains, shouldPlayPrizeCeremony, starAction, type BonusView } from "./bonusFlow";

/**
 * The bonus experiment on top of her board (docs/tickets/bonus-node-ticket.md), in the owner's order (2026-12-09):
 * after her first stop, a beam drops a bonus star onto the board; tapping it opens the curtains on the prize
 * and the bars she has lit; then the work (blind check or the tutor's lesson); then the curtains again with one
 * more bar lit. It never edits the board; it only talks to /api/bonus. Off unless the server enables it.
 */
type Stage = "hidden" | "star" | "curtain" | "check" | "waiting" | "lesson";
export type CompanionMoment = { moment: "star" | "reveal" | "bar" | "unlock"; prize: string; filled: number; total: number };

const log = (action: string, result = "") => console.log(` 🎮 [bonus-layer] [${action}] ${result}`);
const POLL_MS = 4000;
const MAX_POLLS = 150; // ten minutes of waiting for the tutor, then stop asking (Law 2)

/**
 * Once per session, outside the component (BONUS-01): going to her doors and back draws the layer again, and that must
 * not beam or announce the star a second time, nor bring it back after her one check. Keyed by child and her voice
 * session id (the kiosk page is not reloaded between sessions, and her next session brings the star back).
 */
const bonusSessions = new Map<string, "beamed" | "resting">();
const sessionKey = (childId: string, sessionId: string | null) => `${childId}:${sessionId ?? "no-session"}`;
/** Tests start each case from a fresh session. */
export function forgetBonusSessions(): void { bonusSessions.clear(); }

type RevealApi = { play: (data: unknown) => Promise<void>; destroy: () => void };
async function playCurtain(data: unknown): Promise<void> {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;z-index:400;";
  document.body.appendChild(host);
  try {
    const moduleUrl: string = "/bonus/curtain/prize-reveal.js"; // a static file in web/public, loaded at runtime
    const mod = await import(/* @vite-ignore */ moduleUrl) as { createPrizeReveal: (h: HTMLElement) => RevealApi };
    const reveal = mod.createPrizeReveal(host);
    await reveal.play(data);
    reveal.destroy();
  } finally {
    host.remove();
  }
}

export function BonusLayer({ childId, sessionId = null, ready, onCompanion }: { childId: string; sessionId?: string | null; ready: boolean; onCompanion: (moment: CompanionMoment) => void }) {
  const [view, setView] = useState<BonusView | null>(null);
  const [stage, setStage] = useState<Stage>(() => (bonusSessions.get(sessionKey(childId, sessionId)) === "beamed" ? "star" : "hidden"));
  const polls = useRef(0);
  const readyNow = useRef(ready);
  readyNow.current = ready;

  const refresh = useCallback(async (): Promise<BonusView | null> => {
    try {
      const res = await fetch(`/api/bonus/${encodeURIComponent(childId)}`);
      const next = (await res.json()) as BonusView;
      setView(next);
      return next;
    } catch (error) {
      console.error(" 🎮 [bonus-layer] [refresh] [failed]", error);
      return null;
    }
  }, [childId]);

  // After her first finished stop, with the board showing: the beam drops the star (once per session).
  useEffect(() => {
    if (!ready) return;
    const session = bonusSessions.get(sessionKey(childId, sessionId));
    if (session === "resting") return;
    if (session === "beamed") { void refresh(); return; } // already landed this session: just show it, no beam
    let cancelled = false;
    void refresh().then((next) => {
      const key = sessionKey(childId, sessionId);
      if (cancelled || !next || !shouldOpenCurtains(next, bonusSessions.has(key))) return;
      bonusSessions.set(key, "beamed");
      const data = curtainData(next, "reveal");
      log("star", `beamed phase=${next.phase} meter=${data.filled}/${data.total}`);
      onCompanion({ moment: "star", prize: data.prizeName, filled: data.filled, total: data.total });
      setStage("star");
    }).catch((error: unknown) => console.error(" 🎮 [bonus-layer] [beam] [failed]", error));
    return () => { cancelled = true; };
  }, [childId, sessionId, ready, refresh, onCompanion]);

  // A prize granted late (its game arrived after her meter filled) plays its unlock once, on her board (BONUS-02 review).
  const ceremonyPlaying = useRef(false);
  useEffect(() => {
    if (!shouldPlayPrizeCeremony(view, { onBoard: ready, playing: ceremonyPlaying.current }) || !view) return;
    ceremonyPlaying.current = true;
    const data = curtainData({ ...view, meter: view.meter ? { ...view.meter, unlocked: true } : view.meter }, "unlock");
    log("prize", `late-unlock ${view.prizeCeremonyId ?? ""}`);
    onCompanion({ moment: "unlock", prize: data.prizeName, filled: data.filled, total: data.total });
    void playCurtain(data)
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [prize] [curtain-failed]", error))
      .then(() => fetch(`/api/bonus/${encodeURIComponent(childId)}/ceremony-shown`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prizeId: view.prizeCeremonyId }) }))
      .then(() => refresh())
      .catch((error: unknown) => console.error(" 🎮 [bonus-layer] [prize] [ack-failed]", error))
      .finally(() => { ceremonyPlaying.current = false; });
  }, [view, ready, childId, onCompanion, refresh]);

  // The star lives on the map only (BONUS-01): off the map it waits, unbeamed, for her to come back.
  const onMap = stage === "star" && ready;
  useEffect(() => {
    if (stage === "star" && !ready) log("star", "[hidden-off-map]");
  }, [stage, ready]);

  // While the tutor builds her bonus, check every few seconds (bounded).
  useEffect(() => {
    if (view?.phase !== "building" || stage === "hidden") return;
    if (polls.current >= MAX_POLLS) { log("poll", "stopped after limit"); return; }
    const timer = setTimeout(() => { polls.current += 1; void refresh(); }, POLL_MS);
    return () => clearTimeout(timer);
  }, [view, stage, refresh]);

  // When she is waiting and the lesson becomes ready, open it.
  useEffect(() => {
    if (stage === "waiting" && view?.phase === "ready") setStage("lesson");
  }, [stage, view]);

  const go = useCallback((next: BonusView | null) => {
    const action = starAction(next);
    setStage(action === "check" ? "check" : action === "lesson" ? "lesson" : action === "wait" ? "waiting" : "star");
  }, []);

  // Tap the star: the curtains show what she's playing for, then the work.
  const tapStar = useCallback(async () => {
    const next = (await refresh()) ?? view;
    if (!next) return;
    if (!readyNow.current) { log("star", "[tap-ignored-off-map]"); return; } // a stop opened while the tap loaded
    const data = curtainData(next, "reveal");
    log("curtain", `before-work ${data.filled}/${data.total}`);
    setStage("curtain");
    onCompanion({ moment: "reveal", prize: data.prizeName, filled: data.filled, total: data.total });
    await playCurtain(data).catch((error: unknown) => console.error(" 🎮 [bonus-layer] [curtain] [failed]", error));
    go(next);
  }, [go, onCompanion, refresh, view]);

  // Her way out of any bonus screen: back to the board, star still there to come back to.
  const leave = useCallback(() => {
    log("leave", `from=${stage}`);
    setStage("star");
  }, [stage]);

  // One check per session (owner, 2026-12-09: twenty questions in a row exhausted her). The next check or the
  // tutor's lesson waits for her next session; the star comes back then.
  const afterCheck = useCallback(async () => {
    await refresh();
    bonusSessions.set(sessionKey(childId, sessionId), "resting");
    log("check", "finished; bonus rests until next session");
    setStage("hidden");
  }, [childId, sessionId, refresh]);

  // After the lesson: the curtains again, one more bar lit (or the finale on the last bar).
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
      await playCurtain(data);
    } catch (error) {
      console.error(" 🎮 [bonus-layer] [finish] [failed]", error);
    }
    // An urgent lesson is followed by its code-made transfer check (BONUS-02), shown like any blind check.
    const after = afterLessonStage(await refresh());
    log("lesson", `finished; next=${after}`);
    setStage(after);
  }, [childId, view, refresh, onCompanion]);

  if (!view?.enabled) return null;
  return (
    <>
      {onMap ? <BonusStar onTap={() => void tapStar()} dim={view.phase === "building"} /> : null}
      {stage === "check" && view.phase === "check" && view.items ? (
        <><BlindCheck key={`${view.checkpoint}:${view.skill}`} childId={childId} view={view} onDone={() => void afterCheck()} /><WayOut onLeave={leave} /></>
      ) : null}
      {stage === "waiting" ? <><MakingBonus /><WayOut onLeave={leave} /></> : null}
      {stage === "lesson" && view.lessonUrl && view.bonusId ? (
        <><BonusLesson childId={childId} bonusId={view.bonusId} url={view.lessonUrl} onComplete={(r, t) => void finishLesson(r, t)} /><WayOut onLeave={leave} /></>
      ) : null}
    </>
  );
}

function BonusStar({ onTap, dim }: { onTap: () => void; dim: boolean }) {
  return (
    <button type="button" aria-label="Bonus" onClick={onTap}
      style={{ position: "fixed", right: "18%", bottom: "16%", zIndex: 120, width: 120, height: 120, border: 0, background: "transparent", cursor: "pointer", animation: "bonusDrop 1.1s cubic-bezier(.2,1.4,.4,1) both" }}>
      <span style={{ position: "absolute", left: "50%", bottom: 40, width: 90, height: "100vh", transform: "translateX(-50%)", pointerEvents: "none",
        background: "linear-gradient(to top, rgba(255,230,140,0.5), rgba(255,230,140,0))", animation: "bonusBeam 2.4s ease-in-out infinite" }} />
      <svg viewBox="0 0 100 100" width="120" height="120" style={{ position: "relative", filter: "drop-shadow(0 0 18px rgba(182,255,59,0.9))", opacity: dim ? 0.7 : 1, animation: "bonusStarPulse 1.4s ease-in-out infinite" }}>
        <polygon points="50,4 61,37 96,37 68,58 78,92 50,71 22,92 32,58 4,37 39,37" fill="#b6ff3b" stroke="#ff4fd8" strokeWidth="4" strokeLinejoin="round" />
      </svg>
      <style>{"@keyframes bonusStarPulse{50%{transform:scale(1.1) rotate(8deg)}}@keyframes bonusBeam{50%{opacity:.6}}@keyframes bonusDrop{from{transform:translateY(-70vh) scale(.4);opacity:0}to{transform:none;opacity:1}}"}</style>
    </button>
  );
}

/** The first question at or after `from` she hasn't answered, or -1. */
function nextOpen(items: { id: string }[], done: Set<string>, from: number): number {
  return items.findIndex((row, i) => i >= from && !done.has(row.id));
}

function BlindCheck({ childId, view, onDone }: { childId: string; view: BonusView; onDone: () => void }) {
  const items = view.items ?? [];
  const done = useRef(new Set(view.answered ?? []));
  const [index, setIndex] = useState(() => Math.max(0, nextOpen(items, done.current, 0)));
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const item = items[index];

  // Each answer is saved the moment she taps done, so leaving halfway loses nothing.
  const submit = useCallback(async () => {
    if (!item || sending || !canSubmitAnswer(view, answer)) return;
    setSending(true);
    let finished = false;
    try {
      const res = await fetch(`/api/bonus/${encodeURIComponent(childId)}/answer`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ checkpoint: view.checkpoint, skill: view.skill, itemId: item.id, response: answer }),
      });
      if (!res.ok) throw new Error(`answer ${res.status}`);
      const saved = (await res.json()) as { finished?: boolean };
      finished = Boolean(saved.finished);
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
    if (finished || next < 0) { onDone(); return; }
    setIndex(next);
  }, [answer, childId, index, item, items, onDone, sending, view]);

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
