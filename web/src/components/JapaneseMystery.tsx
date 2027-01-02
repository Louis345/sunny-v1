import { useEffect, useRef } from "react";
import { WAY_BACK_CLEAR_PX, WayBack } from "./WayBack";

/**
 * The dango mystery behind her Japanese door, full screen (2027-01-01). Its page tells us when she has solved it,
 * and the server asks about its words a few days later: that, not the finish, says whether it taught her anything.
 */
export function JapaneseMystery({ childId, onClose }: { childId: string; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  useEffect(() => {
    const heard = (event: MessageEvent) => {
      const said = event.data as { type?: string; game?: string; clues?: unknown } | null;
      if (event.source !== frame.current?.contentWindow || said?.type !== "track_game_done") return;
      console.log(` 🎮 [japanese-door] [mystery] [solved] child=${childId}`);
      const save = (left: number): void => {
        fetch(`/api/bonus/${encodeURIComponent(childId)}/door/japanese/game-done`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ game: said.game, clues: said.clues }), signal: AbortSignal.timeout(10_000) })
          .then((res) => { if (!res.ok) throw new Error(`game-done ${res.status}`); })
          .catch((error: unknown) => { console.error(` 🎮 [japanese-door] [mystery] [save-failed] tries_left=${left}`, error); if (left > 0) setTimeout(() => save(left - 1), 1500); });
      };
      save(3);
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [childId]);
  return (
    <div data-testid="japanese-mystery" style={{ position: "fixed", inset: 0, zIndex: 300, background: "#27305e" }}>
      <iframe ref={frame} title="Japanese mystery" src={`/japanese/dango-mystery/index.html?clear=${WAY_BACK_CLEAR_PX}`} sandbox="allow-scripts" allow="autoplay" style={{ width: "100%", height: "100%", border: 0 }} />
      <WayBack label="Back to my doors" onBack={onClose} zIndex={310} />
    </div>
  );
}
