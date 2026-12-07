/** SANDBOX ONLY. Picture icons for the closet demo (kid screens are pictures, not words). */
import type { ReactNode } from "react";

const Svg = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 100 100" aria-hidden="true">{children}</svg>
);

export const ShapeIcon = ({ shape, colour }: { shape: string; colour: string }) => {
  switch (shape) {
    case "dress":
      return <Svg><path d="M39 12h22l-3 18 24 58H18l24-58z" fill={colour} stroke="rgba(0,0,0,.18)" strokeWidth="2" /><path d="M42 30h16" stroke="rgba(0,0,0,.25)" strokeWidth="5" /><path d="M24 76h52" stroke="rgba(255,255,255,.45)" strokeWidth="4" /></Svg>;
    case "hoodie":
      return <Svg><path d="M32 18l-20 14 9 16 9-6v46h40V42l9 6 9-16-20-14c-2 10-9 14-18 14s-16-4-18-14z" fill={colour} /><path d="M40 20q10 14 20 0" fill="none" stroke="rgba(0,0,0,.25)" strokeWidth="4" /><circle cx="50" cy="56" r="7" fill="#ffd34d" /></Svg>;
    case "blazer":
      return <Svg><path d="M30 16l-18 14 8 58h60l8-58-18-14-20 22z" fill={colour} /><path d="M30 16l20 40 20-40" fill="none" stroke="#fff" strokeWidth="5" /><circle cx="50" cy="66" r="4" fill="#ffd34d" /><circle cx="50" cy="78" r="4" fill="#ffd34d" /></Svg>;
    case "crown":
      return <Svg><path d="M14 72V30l20 20 16-30 16 30 20-20v42z" fill={colour} stroke="#d39a10" strokeWidth="3" /><circle cx="50" cy="56" r="7" fill="#e6477e" /></Svg>;
    case "cat":
      return <Svg><path d="M14 76l10-56 26 32z" fill={colour} /><path d="M86 76L76 20 50 52z" fill={colour} /><path d="M22 62l5-28 13 16z M78 62l-5-28-13 16z" fill="#ffb6d5" /></Svg>;
    case "halo":
      return <Svg><ellipse cx="50" cy="56" rx="36" ry="16" fill="none" stroke={colour} strokeWidth="10" /><path d="M50 10l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="#ffc93c" /></Svg>;
    case "chess":
      return <Svg><rect x="18" y="18" width="64" height="64" rx="6" fill="#fff" stroke={colour} strokeWidth="4" />{[0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => ((r + c) % 2 ? <rect key={`${r}${c}`} x={18 + c * 16} y={18 + r * 16} width="16" height="16" fill={colour} /> : null)))}<path d="M50 30a7 7 0 1 1 0 .1M43 70h14l-3-24h-8z" fill="#ffc93c" stroke="#fff" strokeWidth="2" /></Svg>;
    default:
      return <Svg><circle cx="50" cy="50" r="30" fill={colour} /></Svg>;
  }
};

export const Coin = () => <Svg><circle cx="50" cy="50" r="42" fill="#ffc93c" stroke="#d39a10" strokeWidth="6" /><circle cx="50" cy="50" r="26" fill="none" stroke="#fff3c4" strokeWidth="6" /></Svg>;
export const Heart = ({ colour = "#ff5c93" }: { colour?: string }) => <Svg><path d="M50 84L16 50a20 20 0 0 1 34-26 20 20 0 0 1 34 26z" fill={colour} /></Svg>;
export const Plus = () => <Svg><path d="M50 18v64M18 50h64" stroke="#b469e6" strokeWidth="14" strokeLinecap="round" /></Svg>;
export const Check = () => <Svg><path d="M20 52l20 20 40-44" fill="none" stroke="#fff" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" /></Svg>;
export const Snow = () => <Svg><g stroke="#5bb8f5" strokeWidth="8" strokeLinecap="round"><path d="M50 10v80M15 30l70 40M85 30L15 70" /></g></Svg>;
export const Sparkle = ({ colour = "#ffc93c" }: { colour?: string }) => <Svg><path d="M50 6l9 30 31 14-31 14-9 30-9-30-31-14 31-14z" fill={colour} /></Svg>;
export const Speaker = ({ off }: { off: boolean }) => (
  <Svg>
    <path d="M14 38h16l22-18v60L30 62H14z" fill="#2b2340" />
    {off
      ? <path d="M64 36l24 28M88 36L64 64" stroke="#e6477e" strokeWidth="9" strokeLinecap="round" />
      : <><path d="M64 36a20 20 0 0 1 0 28" fill="none" stroke="#2b2340" strokeWidth="7" strokeLinecap="round" /><path d="M74 26a34 34 0 0 1 0 48" fill="none" stroke="#2b2340" strokeWidth="7" strokeLinecap="round" /></>}
  </Svg>
);
export const Mic = ({ off = false }: { off?: boolean }) => (
  <Svg>
    <rect x="36" y="10" width="28" height="48" rx="14" fill={off ? "#8a8399" : "#fff"} />
    <path d="M24 46a26 26 0 0 0 52 0" fill="none" stroke={off ? "#8a8399" : "#fff"} strokeWidth="8" strokeLinecap="round" />
    <path d="M50 72v16M36 90h28" stroke={off ? "#8a8399" : "#fff"} strokeWidth="8" strokeLinecap="round" />
    {off && <path d="M18 18L82 82" stroke="#e5484d" strokeWidth="9" strokeLinecap="round" />}
  </Svg>
);
export const Chest = ({ boss }: { boss?: boolean }) => (
  <Svg>
    <path d="M12 46h76v38a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6z" fill={boss ? "#c2410c" : "#9a5b2e"} />
    <path d="M12 46V36a24 22 0 0 1 24-20h28a24 22 0 0 1 24 20v10z" fill={boss ? "#f97316" : "#c27a42"} />
    <path d="M12 46h76" stroke={boss ? "#ffd166" : "#ffc93c"} strokeWidth="6" />
    <path d="M30 18v72M70 18v72" stroke={boss ? "#ffd166" : "#ffc93c"} strokeWidth="6" />
    <rect x="42" y="40" width="16" height="18" rx="3" fill="#ffe27a" stroke="#8a5a00" strokeWidth="3" />
    {boss && <path d="M36 8l6 8 8-10 8 10 6-8v10H36z" fill="#ffd166" />}
  </Svg>
);
export const ChildEmoteIcon = ({ kind }: { kind: string }) => {
  if (kind === "heart") return <Heart />;
  const face = (mouth: ReactNode, eyes: ReactNode, extra?: ReactNode) => (
    <Svg><circle cx="50" cy="50" r="40" fill="#ffd94a" stroke="#e8a900" strokeWidth="4" />{eyes}{mouth}{extra}</Svg>
  );
  if (kind === "laugh") return face(<path d="M28 56q22 30 44 0z" fill="#7a2e1a" />, <><path d="M30 40q6-8 12 0M58 40q6-8 12 0" stroke="#5a3a2a" strokeWidth="5" fill="none" strokeLinecap="round" /></>);
  if (kind === "wow") return face(<ellipse cx="50" cy="66" rx="9" ry="12" fill="#7a2e1a" />, <><circle cx="36" cy="42" r="7" fill="#5a3a2a" /><circle cx="64" cy="42" r="7" fill="#5a3a2a" /></>);
  return face(<path d="M34 70q16-14 32 0" stroke="#7a2e1a" strokeWidth="5" fill="none" strokeLinecap="round" />, <><circle cx="36" cy="44" r="5" fill="#5a3a2a" /><circle cx="64" cy="44" r="5" fill="#5a3a2a" /></>, <path d="M66 52q-5 10 0 14q5-4 0-14z" fill="#5bb8f5" />);
};

/** A little shop front: striped awning over a window and a door. */
export function Store() {
  const stripes = [0, 1, 2, 3, 4];
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <rect x="16" y="40" width="68" height="46" rx="4" fill="#fff4e0" stroke="#c2410c" strokeWidth="3" />
      <rect x="24" y="50" width="26" height="20" rx="3" fill="#bfe3ff" stroke="#c2410c" strokeWidth="2.5" />
      <path d="M31 66 l5 -10 l5 6 l4 -4 l5 8z" fill="#ff8fb7" />
      <rect x="57" y="52" width="19" height="34" rx="3" fill="#ffc93c" stroke="#c2410c" strokeWidth="2.5" />
      <circle cx="72" cy="70" r="2" fill="#c2410c" />
      {stripes.map((i) => (
        <path key={i} d={`M${10 + i * 16} 24 h16 v14 a8 8 0 0 1 -16 0z`} fill={i % 2 ? "#fff" : "#ff6f91"} stroke="#c2410c" strokeWidth="2.5" />
      ))}
      <rect x="10" y="16" width="80" height="9" rx="3" fill="#c2410c" />
    </svg>
  );
}

/** Back arrow. */
export function Back() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M60 22 L32 50 L60 78" fill="none" stroke="#6b4fa3" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A small X for removing a saved look. */
export function Cross() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M30 30 L70 70 M70 30 L30 70" stroke="#fff" strokeWidth="14" strokeLinecap="round" />
    </svg>
  );
}

/** A sword: "earned from a Boss or Quest", never bought. */
export function Sword() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M70 12 L88 12 L88 30 L46 72 L28 54 Z" fill="#e8eefc" stroke="#5b6b8c" strokeWidth="4" strokeLinejoin="round" />
      <path d="M24 50 L50 76" stroke="#ff8a1f" strokeWidth="10" strokeLinecap="round" />
      <path d="M36 66 L18 84" stroke="#7a4a1f" strokeWidth="10" strokeLinecap="round" />
      <circle cx="15" cy="87" r="6" fill="#ffc93c" />
    </svg>
  );
}

/** The season book: a picture book with a star on the cover. */
export function Book() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M50 26 C40 18 24 16 12 20 V82 C24 78 40 80 50 88 Z" fill="#7a5cff" stroke="#3b2a7a" strokeWidth="3" strokeLinejoin="round" />
      <path d="M50 26 C60 18 76 16 88 20 V82 C76 78 60 80 50 88 Z" fill="#9b82ff" stroke="#3b2a7a" strokeWidth="3" strokeLinejoin="round" />
      <path d="M50 26 V88" stroke="#3b2a7a" strokeWidth="3" />
      <path d="M69 36 l4 9 10 1 -8 6 3 10 -9-5 -9 5 3-10 -8-6 10-1z" fill="#ffc93c" />
      <path d="M20 40 h20 M20 52 h20 M20 64 h16" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".7" />
    </svg>
  );
}

/** A Christmas tree (the Christmas page). */
export function Tree() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path d="M50 10 L78 46 H64 L84 74 H16 L36 46 H22 Z" fill="#2fa35f" stroke="#1d6b3d" strokeWidth="3" strokeLinejoin="round" />
      <rect x="43" y="74" width="14" height="14" rx="2" fill="#8a5a34" />
      <circle cx="42" cy="40" r="4" fill="#ff5c5c" /><circle cx="58" cy="56" r="4" fill="#ffc93c" /><circle cx="38" cy="64" r="4" fill="#5bb8f5" />
      <path d="M50 2 l3 6 7 1 -5 5 1 7 -6-3 -6 3 1-7 -5-5 7-1z" fill="#ffc93c" />
    </svg>
  );
}

/** A cherry blossom (the kimono page). */
export function Blossom() {
  const petals = [0, 1, 2, 3, 4];
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      {petals.map((i) => (
        <ellipse key={i} cx="50" cy="28" rx="15" ry="22" fill="#ffb7d0" stroke="#e0598b" strokeWidth="2.5" transform={`rotate(${i * 72} 50 50)`} />
      ))}
      <circle cx="50" cy="50" r="10" fill="#ffe08a" />
    </svg>
  );
}
