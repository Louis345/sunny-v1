import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { RewardBreakGame } from "../../../src/shared/rewardBreakGames";

/** A finished full-screen game shows its own end screen for this long, then the call comes back. */
const FINISHED_RETURN_MS = 7000;

/**
 * A reward game inside the call. Every arcade game waits for {type:"start"}; the call sends it once the frame loads.
 * A full-screen game (owner, 2026-12-09: chess, with the companion in 3D at the table) covers the whole call, and when
 * it reports its game finished, the call comes back by itself after her end screen.
 */
export function CallGamePlayer({ game, childId, childName, companionName, onBack, onFinished, backLabel = "Back to games" }: {
  game: RewardBreakGame; childId: string; childName: string; companionName: string; onBack: () => void; onFinished?: () => void;
  /** Where its way out goes: her games in a call, her doors when she plays a prize she just won (TUTOR-04). */
  backLabel?: string;
}) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const start = (frame: HTMLIFrameElement) => {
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
  const player = (
    <div style={game.fullScreen
      ? { position: "fixed", inset: 0, zIndex: 1000, display: "flex", flexDirection: "column", background: "#ffe3ef" }
      : { display: "flex", flexDirection: "column", gap: 6, width: "100%", height: "100%", alignSelf: "stretch", justifySelf: "stretch" }}>
      <div style={{ display: "flex", justifyContent: "flex-end", ...(game.fullScreen ? { padding: "6px 10px", background: "rgba(5,5,10,0.55)" } : {}) }}>
        <button type="button" aria-label={backLabel} onClick={onBack}
          style={{ borderRadius: 8, padding: "6px 12px", fontWeight: 900, background: "rgba(255,255,255,0.92)", color: "#27214a" }}>
          {backLabel}
        </button>
      </div>
      <iframe ref={frameRef} title={game.name} src={`/games/${game.file}?child=${encodeURIComponent(childId)}`}
        onLoad={(event) => start(event.currentTarget)}
        style={{ flex: 1, minHeight: 0, width: "100%", border: 0, borderRadius: game.fullScreen ? 0 : 12 }} />
    </div>
  );
  return game.fullScreen && typeof document !== "undefined" ? createPortal(player, document.body) : player;
}
