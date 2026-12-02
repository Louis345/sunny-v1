import type { SubjectDoor } from "../../../../src/shared/subjectDoor";

export type DoorDomain = SubjectDoor["domain"];
export type DoorKind = "rect" | "round" | "pointed" | "hatch";

/** Each door: its own colour, silhouette and size (approved 3D hallway mock, 2026-12-01). */
export const DOOR_LOOK: Record<DoorDomain, { color: string; side: string; kind: DoorKind; w: number; h: number }> = {
  math: { color: "#18a497", side: "#0f7a70", kind: "rect", w: 1.42, h: 2.25 },
  spelling: { color: "#ff7a59", side: "#d4553a", kind: "round", w: 1.3, h: 2.42 },
  reading: { color: "#8a63e6", side: "#6342c0", kind: "pointed", w: 1.3, h: 2.55 },
  science: { color: "#3fb24f", side: "#2a8538", kind: "hatch", w: 1.4, h: 2.3 },
};

const F = `font-family="'Arial Rounded MT Bold','Baloo 2',Nunito,system-ui,sans-serif" font-weight="800" text-anchor="middle"`;
function starPts(cx: number, cy: number, R: number, r: number): string {
  const p: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r : R;
    p.push(`${(cx + k * Math.cos(a)).toFixed(1)},${(cy + k * Math.sin(a)).toFixed(1)}`);
  }
  return p.join(" ");
}
const star = (cx: number, cy: number, R: number, fill: string) => `<polygon points="${starPts(cx, cy, R, R * 0.45)}" fill="${fill}" stroke-linejoin="round"/>`;
const blk = (x: number, y: number, l: string, c: string, r = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${r})"><rect x="-30" y="-30" width="60" height="60" rx="12" fill="${c}"/><rect x="-23" y="-25" width="46" height="9" rx="4.5" fill="#fff" opacity=".35"/><text y="19" font-size="50" fill="#fff" ${F}>${l}</text></g>`;

/** The subject's big picture: what she recognises the door by (pictures, not words). */
export function doorArt(domain: DoorDomain): string {
  const o = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" aria-hidden="true">';
  if (domain === "math") return o +
    '<circle cx="58" cy="58" r="34" fill="#4d9de0"/><circle cx="47" cy="46" r="9" fill="#fff" opacity=".35"/>' +
    '<path d="M146 26 L180 90 L112 90Z" fill="#ffc83d" stroke="#ffc83d" stroke-width="12" stroke-linejoin="round"/>' +
    '<rect x="20" y="108" width="74" height="74" rx="14" fill="#ff6b6b"/>' +
    '<g fill="#fff"><circle cx="39" cy="127" r="9"/><circle cx="57" cy="145" r="9"/><circle cx="75" cy="163" r="9"/></g>' +
    `<text x="150" y="186" font-size="110" fill="#2f2a5a" ${F}>3</text></svg>`;
  if (domain === "spelling") return o +
    '<rect x="134" y="120" width="60" height="60" rx="12" fill="rgba(154,163,199,.12)" stroke="#9aa3c7" stroke-width="4" stroke-dasharray="8 7"/>' +
    '<path d="M176 92 Q190 104 176 114" fill="none" stroke="#9aa3c7" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 9"/>' +
    blk(38, 150, "C", "#ff6b6b") + blk(101, 150, "A", "#4d9de0") + blk(150, 56, "T", "#3cc47c", 14) +
    star(102, 40, 12, "#ffc83d") + star(26, 92, 8, "#ffc83d") + "</svg>";
  if (domain === "reading") return o +
    '<path d="M100 62 Q60 42 16 54 V166 Q60 154 100 174Z" fill="#fff" stroke="#8b6fe0" stroke-width="7" stroke-linejoin="round"/>' +
    '<path d="M100 62 Q140 42 184 54 V166 Q140 154 100 174Z" fill="#fff" stroke="#8b6fe0" stroke-width="7" stroke-linejoin="round"/>' +
    '<g stroke="#cfc4f5" stroke-width="7" stroke-linecap="round" fill="none"><path d="M34 86 Q58 78 84 86"/><path d="M34 110 Q58 102 84 110"/><path d="M34 134 Q58 126 84 134"/><path d="M116 86 Q140 78 166 86"/><path d="M116 110 Q140 102 166 110"/></g>' +
    '<circle cx="142" cy="138" r="12" fill="#ffb3c7"/>' + star(100, 26, 18, "#ffc83d") + "</svg>";
  return o +
    '<path d="M86 22 V82 L40 164 Q34 180 52 180 H148 Q166 180 160 164 L114 82 V22Z" fill="#fff"/>' +
    '<path d="M64 124 H136 L158 166 Q162 176 150 176 H50 Q38 176 42 166Z" fill="#5fe08a"/>' +
    '<g fill="#fff"><circle cx="80" cy="152" r="8"/><circle cx="112" cy="140" r="6"/><circle cx="124" cy="160" r="5"/></g>' +
    '<path d="M78 22 H122 M86 22 V82 L40 164 Q34 180 52 180 H148 Q166 180 160 164 L114 82 V22" fill="none" stroke="#3a8f5c" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>' +
    '<g fill="#bff5d0" stroke="#3a8f5c" stroke-width="3"><circle cx="100" cy="58" r="7"/><circle cx="116" cy="40" r="5"/></g>' +
    '<path d="M150 70 Q186 54 186 22 Q150 24 146 60Z" fill="#4cbf5c"/><path d="M148 64 Q166 44 180 30" stroke="#2e8a45" stroke-width="3" fill="none"/></svg>';
}

export const doorArtUrl = (domain: DoorDomain) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(doorArt(domain))}`;

/** Reduced motion is honoured everywhere on the hallway (no flight, no bobbing, no swing). */
export function prefersReducedMotion(): boolean {
  try { return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  catch { return false; }
}
