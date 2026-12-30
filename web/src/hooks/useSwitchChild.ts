import { useCallback, useEffect, useState } from "react";

/**
 * Back to "who is playing?" (owner, 2026-12-27: to change child the companion had to be closed and restarted). Her
 * session ends first: her microphone and her companion's voice stop at the tap, and the server closes its speech lines
 * and records the session. Then the picker opens as a new page, so nothing of hers can still be in memory for the next child.
 */
/** Longest the tap waits for the server's goodbye. The page then goes anyway: its socket closes, which also ends the session. */
export const SESSION_GOODBYE_LIMIT_MS = 5000;

/** The picker's address: no child in it, and `picker=1` so a kiosk started for one child still asks. */
export function pickerUrl(search: string): string {
  const next = new URLSearchParams({ picker: "1" });
  const now = new URLSearchParams(search);
  for (const name of ["sunnyKioskToken", "dev"]) { const value = now.get(name)?.trim(); if (value) next.set(name, value); }
  return `/?${next.toString()}`;
}

export function useSwitchChild({ childId, phase, endSession, go = (url) => window.location.assign(url) }: {
  childId: string | null;
  phase: string;
  endSession: () => void;
  go?: (url: string) => void;
}): { switching: boolean; switchChild: () => void } {
  const [switching, setSwitching] = useState(false);
  const live = phase === "active" || phase === "connecting";
  const switchChild = useCallback(() => {
    if (switching) return;
    console.log(` 🎮 [switch-child] [asked] from=${childId ?? "none"} session=${phase}`);
    setSwitching(true);
    if (live) endSession();
  }, [childId, endSession, live, phase, switching]);
  useEffect(() => {
    if (!switching) return;
    const leave = (how: string) => { console.log(` 🎮 [switch-child] [picker] session=${how}`); go(pickerUrl(window.location.search)); };
    if (!live) { leave(phase === "ended" ? "ended" : "none"); return; }
    const timer = setTimeout(() => { console.warn(` 🎮 [switch-child] [goodbye-late] waited_ms=${SESSION_GOODBYE_LIMIT_MS}`); leave("closing"); }, SESSION_GOODBYE_LIMIT_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `go` is where the page goes, the same place every render
  }, [switching, live]);
  return { switching, switchChild };
}
