/**
 * Her companion is muted, and this is the way back (2026-12-27). Mute can be asked for by voice on any screen, and a
 * muted microphone hears nothing, so only a tap undoes it. One picture, no words: a crossed-out speaker that breathes.
 */
export function MutedPicture({ size }: { size: number }) {
  return (
    <span aria-hidden="true" data-testid="muted-picture" style={{ width: size, height: size, borderRadius: "50%", background: "#dc2626", border: "4px solid #fff", boxSizing: "border-box", display: "grid", placeItems: "center", boxShadow: "0 6px 20px rgba(0,0,0,.4)", animation: "companionMutedBreathe 1.8s ease-in-out infinite" }}>
      <svg viewBox="0 0 48 48" width="62%" height="62%">
        <path d="M8 19 H15 L25 10 V38 L15 29 H8 Z" fill="#fff" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M31 18 L42 30 M42 18 L31 30" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
      </svg>
      <style>{"@keyframes companionMutedBreathe{50%{transform:scale(1.08)}}@media(prefers-reduced-motion:reduce){[data-testid=muted-picture]{animation:none!important}}"}</style>
    </span>
  );
}

/** For a screen where her companion's own picture, with its tap, is not shown. */
export function CompanionMutedButton({ onUnmute, bottom = 20, side = "right" }: { onUnmute: () => void; bottom?: number; /** Beside her, off the clothes, in the closet. */ side?: "left" | "right" }) {
  return (
    <button type="button" aria-label="Unmute companion" data-testid="companion-muted-button"
      onClick={() => { console.log(" 🎮 [companion-mute] [tap] [unmute]"); onUnmute(); }}
      style={{ position: "fixed", [side]: 20, bottom, zIndex: 9999, width: 96, height: 96, padding: 0, border: 0, background: "none", cursor: "pointer", touchAction: "manipulation" }}>
      <MutedPicture size={96} />
    </button>
  );
}
