import { useEffect, useState } from "react";
import "./GrowthFlower.css";

/**
 * The report card's growth flower (owner 2026-12-08, docs/tickets/growth-flower-ticket.md). Pictures only, any subject:
 * her own right answers fall in as drops and the flower climbs from `before` to `progress` toward the dashed goal.
 * Thirst droops it and dries the soil; it never shortens it and nothing kills it. Bloom only when the record says so.
 */
export type GrowthFlowerProps = { progress: number; before: number; drops: number; thirst: 0 | 1 | 2; bloom: boolean };

const THIRST = ["healthy", "thirsty", "wilted"] as const;
const DROOP = [0, 18, 45];
const DROP_GAP_MS = 350;
/** Drops wait for her answer cards to land on the report card first. */
const FIRST_DROP_MS = 1200;
const GROW_MS = 900;
const clamp = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function GrowthFlower(props: GrowthFlowerProps) {
  const progress = clamp(props.progress);
  const before = Math.min(clamp(props.before), progress);
  const drops = Math.max(0, Math.min(12, Math.round(props.drops)));
  const [shown, setShown] = useState(() => (reducedMotion() ? progress : before));

  // Grow after the drops land. One bounded tween: it stops when k reaches 1.
  useEffect(() => {
    if (reducedMotion() || shown === progress) { setShown(progress); return; }
    let frame = 0;
    const start = setTimeout(() => {
      const t0 = performance.now();
      const step = (t: number) => {
        const k = Math.min((t - t0) / GROW_MS, 1);
        setShown(before + (progress - before) * k);
        if (k < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, FIRST_DROP_MS + drops * DROP_GAP_MS + 700);
    return () => { clearTimeout(start); cancelAnimationFrame(frame); };
  }, [progress, before, drops]); // eslint-disable-line react-hooks/exhaustive-deps

  const stage = progress === 0 ? "seed" : props.bloom ? "bloom" : progress >= 0.55 ? "bud" : "sprout";
  const droop = DROOP[props.thirst] ?? 0;
  const dry = props.thirst > 0;
  const top = 215 - 170 * Math.max(shown, 0.04);
  const hx = 100 + droop * 0.9, hy = top + droop * 0.6;
  const leaves = ([[190, 1], [160, -1], [130, 1], [100, -1]] as const).filter(([y]) => y >= top - 10);
  const petal = props.thirst === 2 ? "rgba(237,147,177,.55)" : props.thirst === 1 ? "rgba(237,147,177,.85)" : "#ED93B1";

  return (
    <svg className="gf-root" viewBox="0 0 200 270" role="img" aria-label="Growth flower"
      data-testid="growth-flower" data-stage={stage} data-thirst={THIRST[props.thirst]} data-height={String(progress)} data-before={String(before)}>
      <g data-testid="growth-goal" fill="none" stroke="#7f77dd" strokeWidth="1.5" strokeDasharray="4 5" opacity=".75">
        <line x1="100" y1="215" x2="100" y2="45" /><circle cx="100" cy="40" r="22" />
      </g>
      {Array.from({ length: drops }, (_, i) => (
        <path key={i} data-testid="growth-drop" className="gf-drop" style={{ animationDelay: `${FIRST_DROP_MS + i * DROP_GAP_MS}ms` }}
          d={`M${84 + (i % 3) * 16} 0 q-5 8 0 11 q5 -3 0 -11z`} fill="#378ADD" />
      ))}
      <g className={props.thirst === 0 && stage !== "seed" ? "gf-sway" : undefined}>
        {stage !== "seed" && <path d={`M100 215 Q${100 + droop * 0.2} ${(215 + top) / 2} ${hx} ${hy}`} stroke={dry ? "#854F0B" : "#3B6D11"} strokeWidth="5" fill="none" />}
        {stage !== "seed" && leaves.map(([y, side], i) => (
          <ellipse key={i} cx={100 + side * 20} cy={y + droop * 0.25} rx="20" ry="8" fill={dry ? "#BA7517" : "#639922"}
            transform={`rotate(${-side * 25 + side * droop * 0.8} ${100 + side * 20} ${y})`} />
        ))}
        {stage === "seed" && <ellipse cx="100" cy="212" rx="7" ry="5" fill="#C0DD97" />}
        {stage === "sprout" && <ellipse cx={hx} cy={hy} rx="6" ry="9" fill="#C0DD97" />}
        {stage === "bud" && <ellipse cx={hx} cy={hy} rx="9" ry="14" fill={petal} />}
        {stage === "bloom" && <>
          {Array.from({ length: 6 }, (_, a) => {
            if (props.thirst === 2 && a % 2) return null;
            const r = a * Math.PI / 3 + droop * Math.PI / 180, cx = hx + Math.cos(r) * 16, cy = hy + Math.sin(r) * 16;
            return <ellipse key={a} cx={cx} cy={cy} rx="13" ry="7" fill={petal} transform={`rotate(${a * 60 + droop} ${cx} ${cy})`} />;
          })}
          <circle cx={hx} cy={hy} r="9" fill="#EF9F27" />
          {props.thirst === 0 && <g className="gf-spark" fill="#FAC775"><circle cx={hx - 34} cy={hy - 18} r="3.5" /><circle cx={hx + 36} cy={hy - 8} r="4" /><circle cx={hx + 6} cy={hy - 38} r="3" /></g>}
        </>}
      </g>
      {props.thirst === 2 && stage === "bloom" && <g fill="rgba(237,147,177,.5)"><ellipse cx="150" cy="232" rx="11" ry="5" /><ellipse cx="44" cy="236" rx="10" ry="4" /></g>}
      <path d="M62 218 L138 218 L129 264 L71 264 Z" fill="#D85A30" />
      <rect x="55" y="210" width="90" height="12" rx="4" fill={dry ? "#BA7517" : "#5F3A1C"} />
      {dry && <path d="M70 216 l8 -4 l6 4 M110 214 l7 3 l6 -3" stroke="#633806" strokeWidth="1.5" fill="none" />}
      {dry && <g transform="translate(155 70)"><circle r="18" fill="#f3eefe" /><path d="M0 -9 q-7 11 0 15 q7 -4 0 -15z" fill="none" stroke="#378ADD" strokeWidth="2" /></g>}
    </svg>
  );
}
