import { motion } from "framer-motion";
import { WAY_BACK_CLEAR_PX } from "./WayBack";

/** Where the level card and the way back beside it end, so badges below never cover them. */
export const LEVEL_CARD_BOTTOM_PX = 100;

export function XPBar({
  level,
  xp,
  xpToNext,
  side = "left",
  onOpen,
}: {
  level: number;
  xp: number;
  xpToNext: number;
  side?: "left" | "right";
  onOpen: () => void;
}) {
  const safeTarget = Math.max(1, xp + xpToNext);
  const pct = Math.min(100, Math.round((xp / safeTarget) * 100));

  return (
    <button
      type="button"
      className="level-path-trigger"
      aria-label={`Level ${level}. ${xp} of ${safeTarget} XP. Open level path`}
      onClick={onOpen}
      style={{
        position: "fixed",
        top: 16,
        left: side === "left" ? WAY_BACK_CLEAR_PX : undefined,
        right: side === "right" ? 16 : undefined,
        zIndex: 10,
        background: "rgba(255,255,255,0.95)",
        borderRadius: 12,
        padding: "10px 16px",
        boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
        fontFamily: "system-ui, sans-serif",
        minWidth: 160,
        border: "1px solid rgba(124,58,237,0.18)",
        cursor: "pointer",
        textAlign: "left",
      }}
    >
      <div style={{ fontSize: 13, color: "#7C3AED", fontWeight: 600 }}>
        ⭐ Level {level}
      </div>
      <div
        style={{
          marginTop: 6,
          height: 8,
          background: "#E9D5FF",
          borderRadius: 4,
          overflow: "hidden",
        }}
      >
        <motion.div
          style={{ height: "100%", background: "#7C3AED", borderRadius: 4 }}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.8, ease: "easeOut" }}
        />
      </div>
      <div style={{ fontSize: 10, color: "#9CA3AF", marginTop: 3 }}>
        {xp} / {safeTarget} XP
      </div>
    </button>
  );
}
