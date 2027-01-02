import { useEffect, useRef } from "react";
import { WAY_BACK_CLEAR_PX, WayBack } from "./WayBack";

const GAME = "dango-mystery";
/** Where she is in an unsolved game, kept on this kiosk only: it is her place, not evidence. */
const placeKey = (childId: string) => `sunny:${GAME}:${childId}`;
const readPlace = (childId: string): unknown => { try { return JSON.parse(localStorage.getItem(placeKey(childId)) ?? "null"); } catch (error) { console.error(" 🎮 [japanese-door] [mystery] [place-unreadable]", error); return null; } };
const keepPlace = (childId: string, state: unknown): void => {
  try { if (state) localStorage.setItem(placeKey(childId), JSON.stringify(state)); else localStorage.removeItem(placeKey(childId)); }
  catch (error) { console.error(" 🎮 [japanese-door] [mystery] [place-not-kept]", error); }
};

/**
 * The dango mystery behind her Japanese door, full screen (2027-01-01). Its page tells us when she has solved it,
 * and the server asks about its words a few days later: that, not the finish, says whether it taught her anything.
 * Leaving keeps her place.
 */
export function JapaneseMystery({ childId, onClose }: { childId: string; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  useEffect(() => {
    const save = (route: string, body: unknown, left = 3): void => {
      fetch(`/api/bonus/${encodeURIComponent(childId)}/door/japanese/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
        .then((res) => { if (!res.ok) throw new Error(`${route} ${res.status}`); })
        .catch((error: unknown) => { console.error(` 🎮 [japanese-door] [mystery] [save-failed] route=${route} tries_left=${left}`, error); if (left > 0) setTimeout(() => save(route, body, left - 1), 1500); });
    };
    save("game-opened", { game: GAME });
    const heard = (event: MessageEvent) => {
      const said = event.data as { type?: string; game?: string; clues?: unknown; state?: unknown } | null;
      if (event.source !== frame.current?.contentWindow) return;
      if (said?.type === "track_game_ready") frame.current?.contentWindow?.postMessage({ type: "track_game_place", state: readPlace(childId) }, "*");
      if (said?.type === "track_game_place") keepPlace(childId, said.state);
      if (said?.type !== "track_game_done") return;
      console.log(` 🎮 [japanese-door] [mystery] [solved] child=${childId}`);
      keepPlace(childId, null);
      save("game-done", { game: said.game, playId: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`, clues: said.clues });
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [childId]);
  return (
    <div data-testid="japanese-mystery" style={{ position: "fixed", inset: 0, zIndex: 300, background: "#27305e" }}>
      <iframe ref={frame} title="Japanese mystery" src={`/japanese/${GAME}/index.html?clear=${WAY_BACK_CLEAR_PX}`} sandbox="allow-scripts" allow="autoplay" style={{ width: "100%", height: "100%", border: 0 }} />
      <WayBack label="Back to my doors" onBack={onClose} zIndex={310} />
    </div>
  );
}
