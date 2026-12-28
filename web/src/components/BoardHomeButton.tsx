import { useRef } from "react";
import { WayBack } from "./WayBack";

/**
 * The way back to her board (SES-1209-09): when the board opened the call page, the shared way back stands on the picker
 * and the call screen, and an ended call goes back the same way. The kiosk window has no back button.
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

export function BoardHomeButton({ url, onBeforeLeave, onLeaveFailed }: {
  url: string;
  onBeforeLeave?: () => void;
  /** Leaving failed: reset any guard so a second tap (or hang-up) can try again. */
  onLeaveFailed?: () => void;
}) {
  const leftRef = useRef(false);
  return (
    <WayBack
      label="Back to my board"
      zIndex={120}
      onBack={() => {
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
    />
  );
}
