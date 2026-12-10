import { useRef } from "react";

/**
 * The way back to her board (SES-1209-09): when the board opened the call page, a big house picture sits bottom-right (the call clock owns bottom-left) on
 * the picker and the call screen, and an ended call goes back the same way. The kiosk window has no back button.
 */
const BOARD_CALL_SOURCES = new Set(["game_reward", "mystery_box"]);

/** The board's address for this child, keeping the kiosk token; null when the page was not opened from the board. */
export function boardReturnUrl(search: string, callSource: string): string | null {
  if (!BOARD_CALL_SOURCES.has(callSource)) return null;
  const params = new URLSearchParams(search);
  const child = params.get("child")?.trim().toLowerCase();
  if (!child) return null;
  const back = new URLSearchParams({ child });
  const token = params.get("sunnyKioskToken")?.trim();
  if (token) back.set("sunnyKioskToken", token);
  return `/?${back.toString()}`;
}

export function returnToBoard(
  source: "button" | "hangup",
  url: string,
  assign: (url: string) => void = (next) => window.location.assign(next),
): void {
  console.log(` 🎮 [call] [return-to-board] [done] source=${source}`);
  assign(url);
}

export function BoardHomeButton({ url, onBeforeLeave }: { url: string; onBeforeLeave?: () => void }) {
  const leftRef = useRef(false);
  return (
    <button
      type="button"
      aria-label="Back to my board"
      onClick={() => {
        if (leftRef.current) return;
        leftRef.current = true;
        onBeforeLeave?.();
        returnToBoard("button", url);
      }}
      style={{
        position: "fixed", right: 16, bottom: 16, zIndex: 120, width: 76, height: 76, borderRadius: 22, padding: 0,
        border: "2.5px solid rgba(255,225,77,0.85)", background: "linear-gradient(180deg, rgba(60,20,90,0.9), rgba(25,8,45,0.9))",
        display: "grid", placeItems: "center", cursor: "pointer", boxShadow: "0 10px 30px rgba(0,0,0,0.35)",
      }}
    >
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden>
        <path d="M22 5 L40 21 L35 21 L35 39 L9 39 L9 21 L4 21 Z" fill="#ffe14d" />
        <rect x="18" y="26" width="8" height="13" rx="1.5" fill="#3c145a" />
      </svg>
    </button>
  );
}
