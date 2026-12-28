import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { MessageCircle, Mic, MicOff } from "lucide-react";
import { WayBack } from "./WayBack";
import type { CallHearingState } from "../utils/callHearing";
import type { RewardBreakGame } from "../../../src/shared/rewardBreakGames";

/** The game open on the call and what it says about itself, for her companion. */
export type CallGameFacts = { name: string; fullScreen: boolean; facts: string[]; /** Two people playing each other on this screen. */ players?: 2 };

/** A finished full-screen game shows its own end screen for this long, then the call comes back. */
const FINISHED_RETURN_MS = 7000;

/**
 * PLAY-01 (owner 2026-12-21: "everything should be recorded"): each game she plays here goes to her chart once, as the
 * game measured it. A finished game sends the game's own result; a game she leaves before it ends is sent as left.
 */
export function sendGamePlay(childId: string, body: Record<string, unknown>): void {
  fetch(`/api/game-play/${encodeURIComponent(childId)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true })
    .then((res) => console.log(` 🎮 [call-game] [recorded] game=${String(body.gameId)} ended=${String(body.endedBy)} ok=${res.ok}`))
    .catch((error: unknown) => console.error(` 🎮 [call-game] [record] [failed] game=${String(body.gameId)}`, error));
}

/**
 * A reward game inside the call. Every arcade game waits for {type:"start"}; the call sends it once the frame loads.
 * A full-screen game (owner, 2026-12-09: chess, with the companion in 3D at the table) covers the whole call, and when
 * it reports its game finished, the call comes back by itself after her end screen.
 */
export function CallGamePlayer({ game, childId, childName, companionName, talkPhase, onBack, onFinished, onFacts, backLabel = "Back to games", from = "call", hearing, onToggleMute, onTalk }: {
  game: RewardBreakGame; childId: string; childName: string; companionName: string; onBack: () => void; onFinished?: () => void;
  /** The game's own facts each time it reports, so her companion sees the game; null once it closes. */
  onFacts?: (game: CallGameFacts | null) => void;
  /** Whether her companion is thinking or talking now. Who that is comes from her chart, never from here. */
  talkPhase?: "idle" | "listening" | "thinking" | "speaking";
  /** What her companion hears now; a full-screen game covers the call's own buttons, so mute and talk are here too. */
  hearing?: CallHearingState;
  onToggleMute?: () => void;
  onTalk?: () => void;
  /** Where she is playing it, for her record: a game in a call, or the prize she won (TUTOR-04). */
  from?: "call" | "prize";
  /** Where its way out goes: her games in a call, her doors when she plays a prize she just won (TUTOR-04). */
  backLabel?: string;
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  /** The game in progress: when it started, and whether its record is already sent. */
  const play = useRef<{ startedAt: string; sent: boolean } | null>(null);
  // Rewritten each render so it always sends this game's current props; the listener below calls it.
  const record = useRef<(endedBy: "finished" | "left", result?: unknown) => void>(() => {});
  record.current = (endedBy, result) => {
    const now = play.current;
    if (!now || now.sent) return;
    now.sent = true;
    sendGamePlay(childId, { gameId: game.gameId, from, endedBy, startedAt: now.startedAt, endedAt: new Date().toISOString(), ...(result === undefined ? {} : { result }) });
  };
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const data = event.data as { type?: string; payload?: unknown } | null;
      if (data?.type === "game_complete" || data?.type === "node_complete") record.current("finished", data.payload ?? {});
    };
    window.addEventListener("message", onMessage);
    return () => { window.removeEventListener("message", onMessage); record.current("left"); };
  }, []);
  useEffect(() => {
    if (!onFacts) return;
    const tell = (facts: string[], players?: unknown) => onFacts({ name: game.name, fullScreen: Boolean(game.fullScreen), facts, ...(players === 2 ? { players: 2 as const } : {}) });
    tell([]);
    const onMessage = (event: MessageEvent) => {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const data = event.data as { type?: string; payload?: { companionFacts?: unknown; players?: unknown } } | null;
      const facts = data?.type === "game_state_update" ? data.payload?.companionFacts : null;
      if (Array.isArray(facts)) tell(facts.filter((fact): fact is string => typeof fact === "string"), data?.payload?.players);
    };
    window.addEventListener("message", onMessage);
    return () => { window.removeEventListener("message", onMessage); onFacts(null); };
  }, [game.name, game.fullScreen, onFacts]);
  const start = (frame: HTMLIFrameElement) => {
    play.current = { startedAt: new Date().toISOString(), sent: false };
    frame.contentWindow?.postMessage({ type: "start", childName, companionName, config: {} }, "*");
    console.log(` 🎮 [call-game] [start] [sent] game=${game.gameId} child=${childId}`);
  };
  useEffect(() => {
    if (!game.fullScreen || !onFinished) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onMessage = (event: MessageEvent) => {
      if (timer || !frameRef.current || event.source !== frameRef.current.contentWindow) return;
      const type = (event.data as { type?: string } | null)?.type;
      if (type !== "game_complete" && type !== "node_complete") return;
      console.log(` 🎮 [call-game] [finished] game=${game.gameId} child=${childId} return_in_ms=${FINISHED_RETURN_MS}`);
      timer = setTimeout(() => { console.log(` 🎮 [call-game] [closed] game=${game.gameId} reason=finished`); onFinished(); }, FINISHED_RETURN_MS);
    };
    window.addEventListener("message", onMessage);
    return () => { window.removeEventListener("message", onMessage); if (timer) clearTimeout(timer); };
  }, [game.fullScreen, game.gameId, childId, onFinished]);
  // A full-screen game hides the call, so the companion at the table shows the thinking and the talking.
  useEffect(() => {
    if (game.fullScreen && talkPhase) frameRef.current?.contentWindow?.postMessage({ type: "companion_phase", phase: talkPhase }, "*");
  }, [game.fullScreen, talkPhase]);
  const mayTalk = onTalk && (hearing === "quiet" || hearing === "asking" || hearing === "answering");
  const talk = useRef<() => void>(() => {});
  talk.current = () => { if (mayTalk) onTalk(); };
  useEffect(() => { // she can also tap the companion sitting at the table
    const onMessage = (event: MessageEvent) => {
      if (frameRef.current && event.source === frameRef.current.contentWindow && (event.data as { type?: string } | null)?.type === "companion_tapped") talk.current();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const round = (on: boolean, colour: string) => ({ width: 48, height: 48, borderRadius: 24, border: 0, display: "grid", placeItems: "center", cursor: "pointer",
    background: on ? colour : "rgba(255,255,255,0.92)", color: on ? "#fff" : "#27214a" } as const);
  // A game that covers the screen holds it in its own bar, so no board is covered; beside the call it stands in the same corner as on every screen.
  const wayBack = <WayBack docked={game.fullScreen === true} zIndex={120} label={backLabel} onBack={() => { record.current("left"); onBack(); }} />;
  const player = (
    <div style={game.fullScreen
      ? { position: "fixed", inset: 0, zIndex: 1000, display: "flex", flexDirection: "column", background: "#ffe3ef" }
      : { display: "flex", flexDirection: "column", gap: 6, width: "100%", height: "100%", alignSelf: "stretch", justifySelf: "stretch" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, ...(game.fullScreen ? { padding: "6px 10px", background: "rgba(5,5,10,0.55)" } : {}) }}>
        {game.fullScreen ? wayBack : createPortal(wayBack, document.body)}
        <span style={{ flex: 1 }} />
        {mayTalk ? (
          <button type="button" aria-label={`Talk to ${companionName}`} aria-pressed={hearing === "asking"} onClick={() => talk.current()}
            style={{ ...round(hearing === "asking", "#16a34a"), ...(hearing === "asking" ? { animation: "callAskPulse 1s ease-in-out infinite" } : {}) }}>
            {hearing === "asking" ? <Mic size={26} aria-hidden /> : <MessageCircle size={26} aria-hidden />}
            <style>{"@keyframes callAskPulse{0%,100%{box-shadow:0 0 0 0 rgba(22,163,74,.7)}50%{box-shadow:0 0 0 12px rgba(22,163,74,0)}}"}</style>
          </button>
        ) : null}
        {onToggleMute ? (
          <button type="button" aria-label={hearing === "muted" ? "Unmute" : "Mute"} aria-pressed={hearing === "muted"} onClick={onToggleMute} style={round(hearing === "muted", "#dc2626")}>
            {hearing === "muted" ? <MicOff size={24} aria-hidden /> : <Mic size={24} aria-hidden />}
          </button>
        ) : null}
      </div>
      <iframe ref={frameRef} title={game.name} src={`/games/${game.file}?child=${encodeURIComponent(childId)}`}
        onLoad={(event) => start(event.currentTarget)}
        style={{ flex: 1, minHeight: 0, width: "100%", border: 0, borderRadius: game.fullScreen ? 0 : 12 }} />
    </div>
  );
  return game.fullScreen && typeof document !== "undefined" ? createPortal(player, document.body) : player;
}
