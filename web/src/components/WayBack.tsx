/**
 * The one way back (owner, 2026-12-27): on every full screen a child can reach, the same round picture in the same
 * place, top left, and it goes one level up to where she came from. No words, because one child reads with difficulty.
 * `house` goes up a level (a game to her map, her map to her doors); `faces` goes to "who is playing?".
 * What a screen puts in that corner moves over by WAY_BACK_CLEAR_PX.
 */
const EDGE_PX = 16, SIZE_PX = 84;
export const WAY_BACK_CLEAR_PX = EDGE_PX + SIZE_PX + 8;

export function WayBack({ label, onBack, picture = "house", zIndex = 310, docked = false, testId }: {
  /** Read by a screen reader, never drawn. */
  label: string;
  onBack: () => void;
  picture?: "house" | "faces";
  zIndex?: number;
  /** In a game's own top bar, at its left end, so it never covers the game. */
  docked?: boolean;
  testId?: string;
}) {
  const size = docked ? 64 : SIZE_PX;
  return (
    <button type="button" aria-label={label} data-way-back={picture} data-testid={testId}
      onClick={() => { console.log(` 🎮 [way-back] [tap] [${label}]`); onBack(); }}
      style={{ ...(docked ? { flex: "none" } : { position: "fixed", left: EDGE_PX, top: EDGE_PX, zIndex }), width: size, height: size, padding: 0, borderRadius: size / 2, border: "3px solid rgba(255,255,255,.7)", background: "rgba(36,19,50,.78)", cursor: "pointer", display: "grid", placeItems: "center", boxShadow: "0 6px 20px rgba(0,0,0,.35)", pointerEvents: "auto" }}>
      <svg viewBox="0 0 48 48" width="56%" height="56%" aria-hidden="true">
        {picture === "house" ? (
          <>
            <path d="M6 24 L24 8 L42 24" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M12 22 V40 H36 V22" fill="#ffd23f" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
            <rect x="20" y="28" width="8" height="12" rx="2" fill="#241332" />
          </>
        ) : (
          <>
            {[{ x: 14, fill: "#ffd23f" }, { x: 34, fill: "#ff9ec4" }].map(({ x, fill }) => (
              <g key={x}>
                <path d={`M${x - 11} 44 Q${x - 11} 31 ${x} 31 Q${x + 11} 31 ${x + 11} 44Z`} fill={fill} stroke="#fff" strokeWidth="2" />
                <circle cx={x} cy="18" r="9.5" fill={fill} stroke="#fff" strokeWidth="2.5" />
                <circle cx={x - 3.4} cy="17" r="1.5" fill="#241332" /><circle cx={x + 3.4} cy="17" r="1.5" fill="#241332" />
                <path d={`M${x - 3.5} 21 Q${x} 24.5 ${x + 3.5} 21`} fill="none" stroke="#241332" strokeWidth="1.6" strokeLinecap="round" />
              </g>
            ))}
          </>
        )}
      </svg>
    </button>
  );
}
