import type { CSSProperties } from "react";

/** The power-up as a picture: a flame she taps to light, and taps again to put out. */
export function PowerUpButton({ name, on, size = 70, disabled = false, style, onClick }: { name: string; on: boolean; size?: number; disabled?: boolean; style?: CSSProperties; onClick(): void }) {
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
  return (
    <button type="button" aria-label={`Power up ${name}`} aria-pressed={on} disabled={disabled} onPointerDown={stop} onPointerUp={stop} onClick={onClick}
      style={{ width: size, height: size, padding: 0, borderRadius: "50%", display: "grid", placeItems: "center", cursor: disabled ? "wait" : "pointer", opacity: disabled ? 0.5 : 1,
        border: "2.5px solid rgba(255,225,77,0.85)", background: on ? "radial-gradient(circle, #ff9f1c, #7a2a00)" : "linear-gradient(180deg, rgba(60,20,90,0.85), rgba(25,8,45,0.85))",
        boxShadow: on ? "0 0 34px rgba(255,190,60,0.8)" : "0 0 18px rgba(255,225,77,0.45)", transition: "background .4s, box-shadow .4s", ...style }}>
      <svg width={size * 0.56} height={size * 0.56} viewBox="0 0 24 24" aria-hidden>
        <path d="M12.6 1.2c.7 3.6-1 5.3-2.9 7.3C7.6 10.7 5.2 13 5.2 16.3 5.2 20 8.2 22.8 12 22.8s6.8-2.8 6.8-6.5c0-2.7-1.3-4.7-2.5-6.2-.2 1.5-.8 2.5-1.8 3.2.3-4.6-.4-9.3-1.9-12.1Z" fill="#ff9f1c" />
        <path d="M12.2 11.5c.2 2-2.9 3.3-2.9 6.2 0 1.9 1.2 3.2 2.8 3.2s2.9-1.2 2.9-3c0-2.5-2-3.8-2.8-6.4Z" fill="#fff3a6" />
      </svg>
    </button>
  );
}
