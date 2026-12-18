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

/** Sends her to the board. Returns false (and logs) when the browser refused, so the caller can let her tap again. */
export function returnToBoard(
  source: "button" | "hangup",
  url: string,
  assign: (url: string) => void = (next) => window.location.assign(next),
): boolean {
  try {
    assign(url);
    console.log(` 🎮 [call] [return-to-board] [done] source=${source}`);
    return true;
  } catch (err) {
    console.error(` 🎮 [call] [return-to-board] [failed] source=${source}`, err);
    return false;
  }
}

/** The question bar under the call is up to 860 px wide and centred; below this width it reaches the corner. */
const LIFT_ABOVE_CALL_BAR_CSS = "@media (max-width: 1060px) { .sunny-board-home { bottom: 104px !important; } }";

export function BoardHomeButton({ url, onBeforeLeave, onLeaveFailed }: {
  url: string;
  onBeforeLeave?: () => void;
  /** Leaving failed: reset any guard so a second tap (or hang-up) can try again. */
  onLeaveFailed?: () => void;
}) {
  const leftRef = useRef(false);
  return (
    <>
    <style>{LIFT_ABOVE_CALL_BAR_CSS}</style>
    <button
      type="button"
      aria-label="Back to my board"
      className="sunny-board-home"
      onClick={() => {
        if (leftRef.current) return;
        leftRef.current = true;
        try {
          onBeforeLeave?.();
        } catch (err) {
          console.error(" 🎮 [call] [return-to-board] [close-failed]", err);
        } finally {
          if (!returnToBoard("button", url)) {
            leftRef.current = false;
            onLeaveFailed?.();
          }
        }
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
    </>
  );
}
