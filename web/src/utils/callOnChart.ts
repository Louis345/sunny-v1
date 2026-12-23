import { useEffect } from "react";

/** Writes who she is calling on her chart while the call is open. Games ask the chart, never the call (owner, 2026-12-23). */
export function useCallOnChart(open: boolean, childId: string, companionId: string | undefined): void {
  useEffect(() => {
    if (!open || !childId || !companionId) return;
    const write = (isOpen: boolean) => void fetch(`/api/companion/call/${encodeURIComponent(childId)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true, body: JSON.stringify({ companionId, open: isOpen }),
    }).then((response) => { if (!response.ok) console.warn(` 🎮 [call-on-chart] [refused] open=${isOpen} status=${response.status}`); })
      .catch((error: unknown) => console.warn(` 🎮 [call-on-chart] [failed] open=${isOpen}`, error));
    const leave = () => write(false);
    write(true);
    window.addEventListener("pagehide", leave);
    return () => { window.removeEventListener("pagehide", leave); leave(); };
  }, [open, childId, companionId]);
}
