import type { DoorLook, Spots } from "../utils/kioskScreenReport";

/** The one waiting sign (contract 91): a turning hourglass, on her doors, the waiting screen and the stage. */
export const WAITING_SIGN = "/bonus/curtain/hourglass.svg";
const STAR = "50,14 57,32 76,32 61,44 66,62 50,51 34,62 39,44 24,32 43,32";

/** Her next star's spots, one a right answer, in two rows so she can count them from her chair. */
function DoorSpots({ spots }: { spots: Spots }) {
  const top = Math.ceil(spots.of / 2);
  return <>{Array.from({ length: spots.of }, (_, i) => {
    const row = i < top ? 0 : 1, inRow = row ? spots.of - top : top, full = Math.min(1, Math.max(0, spots.right - i));
    const x = 50 + ((row ? i - top : i) - (inRow - 1) / 2) * 15, y = 83 + row * 15;
    return <g key={i} data-pip={String(full)}><circle cx={x} cy={y} r="6.8" fill="#2a1546" stroke="#fff" strokeWidth="1.4" />{full ? <circle cx={x} cy={y} r={6 * Math.sqrt(full)} fill="#b6ff3b" /> : null}</g>;
  })}</>;
}

/**
 * A tutor door as a picture, no words: gold light with a star (practice), her words or her challenge when it is lit; dim
 * with a moon when it sleeps, beside a gold star if she won one today; grey with an hourglass while her next lesson is made.
 * Each subject has its own color and picture: letters on one, a sum on the other. Drawn in her hallway, and small on her
 * closed pet farm, so she sees the same door in both places. What the animation turns (.tutor-door-star) carries no place of its own.
 */
export function TutorDoorPicture({ subject, state, challenge = false, words = false, spots, won = false }: { subject?: string; state: DoorLook; challenge?: boolean; words?: boolean; spots?: Spots; won?: boolean }) {
  const glowing = state === "glowing", making = state === "making", counted = glowing && spots;
  const paint = subject ? { frame: "#b83f2a", door: "#ff7a59" } : { frame: "#5a3399", door: "#7b4fd6" };
  return (
    <svg viewBox="0 0 100 160" width="100%" height="100%" aria-hidden="true">
      <g style={{ filter: glowing ? "drop-shadow(0 0 2.4vmin rgba(255,214,90,.95))" : making ? undefined : "saturate(.35) brightness(.7)" }}>
        <path d="M6 158 V52 Q6 6 50 6 Q94 6 94 52 V158Z" fill={making ? "#6d7683" : paint.frame} />
        <path d="M14 158 V54 Q14 14 50 14 Q86 14 86 54 V158Z" fill={glowing ? "#ffd77a" : making ? "#8c95a1" : "#6b5a8a"} />
        <path d="M20 158 V56 Q20 20 50 20 Q80 20 80 56 V158Z" fill={making ? "#a9b1bb" : paint.door} />
        {counted ? null : <circle cx="71" cy="98" r="4.5" fill={making ? "#7b8490" : "#ffd34d"} />}
        <g data-emblem={subject ?? "math"} transform={counted ? "translate(50 132)" : "translate(50 126)"} fontFamily="system-ui" fontWeight="900" textAnchor="middle">
          <rect x="-24" y="-17" width="48" height="32" rx="6" fill={glowing ? "#fff" : making ? "#d5dae0" : "#c9c2d6"} stroke={making ? "#6d7683" : paint.frame} strokeWidth="3" />
          <text y="7" fontSize="22" fill={making ? "#6d7683" : paint.frame}>{subject ? "abc" : "1+2"}</text>
        </g>
        {counted ? <DoorSpots spots={spots} /> : null}
        {glowing && challenge ? (
          <g transform="translate(0 22)"><g className="tutor-door-star">
            <circle cx="50" cy="38" r="24" fill="#5b1f52" stroke="#ff5fb8" strokeWidth="4" />
            <rect x="38" y="24" width="24" height="29" rx="3" fill="#fff" />
            {[0, 1, 2].map((i) => <path key={i} d={`M42 ${31 + i * 8} l3 3 l6 -6`} stroke="#ff5fb8" strokeWidth="2.6" fill="none" />)}
          </g></g>
        ) : glowing && words ? (
          <g transform={`translate(50 ${counted ? 46 : 50}) rotate(40)`}><g data-testid="tutor-door-pencil" className="tutor-door-star" style={{ transformOrigin: "0 0" }} stroke="#fff" strokeWidth="2.5" strokeLinejoin="round">
            <rect x="-8" y="-20" width="16" height="32" fill="#ffd23f" /><path d="M-8 12 L0 28 L8 12Z" fill="#ffe9c7" /><rect x="-8" y="-30" width="16" height="10" rx="3" fill="#ff6f91" /><path d="M-3 22 L0 28 L3 22Z" fill="#241332" stroke="none" />
          </g></g>
        ) : making || won ? null : <g transform="translate(0 12)"><polygon className="tutor-door-star" points={STAR} fill={glowing ? "#b6ff3b" : "#9a93ad"} stroke="#ff4fd8" strokeWidth={glowing ? 3 : 0} strokeLinejoin="round" /></g>}
      </g>
      {making ? <image data-testid="tutor-door-making" href={WAITING_SIGN} x="22" y="34" width="56" height="56" /> : null}
      {state === "sleeping" && won ? <polygon data-won-star="" points={STAR} transform="translate(0 12)" fill="#ffd04a" stroke="#fff1c4" strokeWidth="2" strokeLinejoin="round" /> : null}
      {state === "sleeping" ? <path data-testid="tutor-door-moon" d="M50 72 A14 14 0 1 0 62 95 A15 15 0 0 1 50 72Z" fill="#f4e7a1" /> : null}
    </svg>
  );
}
