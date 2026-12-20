import { useEffect, useState, type Ref } from "react";
import type { AdventureBoardJson } from "../../../../src/shared/adventureBoardJson";
import { boardBackground } from "../AdventureBoard";
import { DOOR_LOOK, type DoorDomain } from "./subjectDoorArt";

/**
 * What she sees through an open door: her real board's background, drawn by the same CSS as the board itself, so at the
 * end of the trip the two are the same picture and nothing swaps. Until it has loaded (or when it cannot), a sky in the
 * subject's colour. The hallway moves the view inside it; the gate decides whether it sits behind the hallway or over it.
 */
export type PortalMode = "behind" | "cover" | "leave";
export type PortalView = { domain: DoorDomain; board: AdventureBoardJson | null; mode: PortalMode; ms: number };

/** Puts the view where the doorway's camera sees it: pixels from the middle of the screen, and its size (1 = full). */
export function placePortal(portal: HTMLElement | null, x: number, y: number, size: number): void {
  const view = portal?.firstElementChild as HTMLElement | null | undefined;
  if (view) view.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${size.toFixed(4)})`;
}

const sky = (domain: DoorDomain) => {
  const { color, side } = DOOR_LOOK[domain];
  return `radial-gradient(ellipse at 50% 62%,#fff6dc 0,rgba(255,240,200,.75) 22%,transparent 58%),linear-gradient(${side} 0%,${color} 45%,#ffe9bd 100%)`;
};

/** The landing hit: a ring of sparkles, moved by the compositor alone. */
const SPARKS = 14;

const CSS = `
.sd-portal{z-index:29;position:fixed;inset:0;overflow:hidden;pointer-events:none}
.sd-portal-view{position:absolute;inset:0;transform-origin:50% 50%;will-change:transform}
.sd-portal-sky{position:absolute;inset:-30%}
.sd-portal-board{position:absolute;inset:0;transition:opacity .35s ease-out}
.sd-portal[data-mode=cover]{z-index:80;animation:sd-portal-in var(--sd-ms) ease-out both}
.sd-portal[data-mode=leave]{z-index:79}
.sd-portal[data-mode=leave] .sd-portal-view{animation:sd-portal-out var(--sd-ms) ease-in-out both,boardSettle 620ms ease-in-out}
.sd-portal-spark{position:absolute;left:50%;top:50%;width:3vmin;height:3vmin;margin:-1.5vmin;background:#fff3b0;clip-path:polygon(50% 0,58% 42%,100% 50%,58% 58%,50% 100%,42% 58%,0 50%,42% 42%);animation:sd-portal-spark 680ms cubic-bezier(.1,.7,.4,1) both}
@media (prefers-reduced-motion:reduce){.sd-portal-spark{display:none}.sd-portal[data-mode=leave] .sd-portal-view{animation:sd-portal-out var(--sd-ms) ease-in-out both}}
@keyframes sd-portal-spark{from{transform:rotate(var(--a)) translateY(-8vmin) scale(.3);opacity:1}60%{opacity:.9}to{transform:rotate(var(--a)) translateY(calc(var(--far) * -1vmin)) scale(1.3);opacity:0}}
@keyframes sd-portal-out{from{opacity:1}to{opacity:0}}
@keyframes sd-portal-in{from{opacity:0}to{opacity:1}}
`;

export function DoorPortal({ view, ref }: { view: PortalView; ref: Ref<HTMLDivElement> }) {
  const { board, mode } = view;
  // A picture that comes during the trip fades in over the sky; one already on her screen (leaving a board) is just there.
  const [shown, setShown] = useState(board !== null);
  useEffect(() => {
    if (!board) { setShown(false); return; }
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, [board]);
  return (
    <div ref={ref} data-testid="door-portal" data-mode={mode} aria-hidden="true" className="sd-portal"
      style={{ ["--sd-ms" as string]: `${view.ms}ms` }}>
      <div className="sd-portal-view">
        <div className="sd-portal-sky" style={{ background: sky(view.domain) }} />
        {board ? <div className="sd-portal-board" style={{ opacity: shown ? 1 : 0 }}><div className="adventure-board" style={boardBackground(board)} /></div> : null}
      </div>
      {mode === "leave" && board ? Array.from({ length: SPARKS }, (_, k) => (
        <i key={k} className="sd-portal-spark" style={{ ["--a" as string]: `${(k * 360) / SPARKS + (k % 3) * 7}deg`, ["--far" as string]: 34 + (k % 4) * 11 }} />
      )) : null}
      <style>{CSS}</style>
    </div>
  );
}
