import type { DoorLightNow, DoorLook, Spots } from "../utils/kioskScreenReport";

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
 * A tutor door as a picture, no words: gold light with an invitation (a pencil, a ruler) or her challenge when it is lit; dim
 * with a moon when it sleeps. A star is only ever one she won today, gold beside the moon; grey with an hourglass while her next lesson is made.
 * Each subject has its own color and picture: letters and a pencil on one, a sum and a ruler on the other. Drawn in her hallway, and small on her
 * closed pet farm, so she sees the same door in both places. What the animation turns (.tutor-door-star) carries no place of its own.
 */
export function TutorDoorPicture({ subject, state, challenge = false, spots, won = false }: { subject?: string; state: DoorLook; challenge?: boolean; spots?: Spots; won?: boolean }) {
  const glowing = state === "glowing", making = state === "making", counted = glowing && spots;
  if (subject === "japanese") return <JapaneseTutorDoor state={state} challenge={challenge} spots={spots} won={won} />;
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
        ) : glowing ? <image data-invite={subject ?? "math"} className="tutor-door-star" href={`/bonus/curtain/door-${subject ?? "math"}.svg`} x="22" y={counted ? 18 : 28} width="56" height="56" /> : null}
      </g>
      {making ? <image data-testid="tutor-door-making" href={WAITING_SIGN} x="22" y="34" width="56" height="56" /> : null}
      {state === "sleeping" && won ? <polygon data-won-star="" points={STAR} transform="translate(0 12)" fill="#ffd04a" stroke="#fff1c4" strokeWidth="2" strokeLinejoin="round" /> : null}
      {state === "sleeping" ? <path data-testid="tutor-door-moon" transform={won ? undefined : "translate(-22 -54) scale(1.35)"} d="M50 72 A14 14 0 1 0 62 95 A15 15 0 0 1 50 72Z" fill="#f4e7a1" /> : null}
    </svg>
  );
}

/** Her Japanese tutor door (approved mock, 2027-01-01): a paper-screen door with \u3042 on it, lit, asleep and counted like the others. */
function JapaneseTutorDoor({ state, challenge, spots, won }: { state: DoorLook; challenge: boolean; spots?: Spots; won: boolean }) {
  const glowing = state === "glowing", making = state === "making", font = "'Hiragino Maru Gothic ProN','Zen Maru Gothic',sans-serif";
  return (
    <svg viewBox="0 0 100 160" width="100%" height="100%" aria-hidden="true">
      <g style={{ filter: glowing ? "drop-shadow(0 0 2.4vmin rgba(255,214,90,.95))" : making ? "grayscale(1)" : "saturate(.35) brightness(.7)" }}>
        <path d="M6 158 V14 H94 V158Z" fill="#3f2617" /><path d="M14 158 V22 H86 V158Z" fill={glowing ? "#ffd77a" : "#6b5a8a"} /><path d="M20 158 V28 H80 V158Z" fill="#f6dca6" />
        <path d="M0 16 L8 4 H92 L100 16Z" fill="#3b4a63" /><path d="M35 28V158M50 28V158M65 28V158M20 52H80M20 76H80" stroke="#5b3a26" strokeWidth="1.6" /><path d="M20 76H80V158H20Z" fill="#8a5a38" />
        {glowing && spots ? <DoorSpots spots={spots} /> : null}
        <g data-emblem="japanese" transform="translate(50 132)"><rect x="-24" y="-17" width="48" height="32" rx="6" fill={glowing ? "#fff" : "#c9c2d6"} stroke="#3f2617" strokeWidth="3" /><text y="6" textAnchor="middle" fontSize="13.5" fontWeight="900" fontFamily={font} fill="#3f2617">{"\u3042\u3044\u3046"}</text></g>
        {glowing ? <g className="tutor-door-star" data-invite={challenge ? "challenge" : "japanese"}><circle cx="50" cy="48" r="21" fill={challenge ? "#5b1f52" : "#fffaf0"} stroke={challenge ? "#ff5fb8" : "#d9432f"} strokeWidth="4" />
          {challenge ? <><rect x="38" y="34" width="24" height="29" rx="3" fill="#fff" />{[0, 1, 2].map((i) => <path key={i} d={`M42 ${41 + i * 8} l3 3 l6 -6`} stroke="#ff5fb8" strokeWidth="2.6" fill="none" />)}</>
            : <text x="50" y="58" textAnchor="middle" fontSize="27" fontWeight="900" fontFamily={font} fill="#26418f">{"\u3042"}</text>}</g> : null}
      </g>
      {making ? <image data-testid="tutor-door-making" href={WAITING_SIGN} x="22" y="34" width="56" height="56" /> : null}
      {state === "sleeping" && won ? <polygon data-won-star="" points={STAR} transform="translate(0 12)" fill="#ffd04a" stroke="#fff1c4" strokeWidth="2" strokeLinejoin="round" /> : null}
      {state === "sleeping" ? <path data-testid="tutor-door-moon" transform={won ? undefined : "translate(-22 -54) scale(1.35)"} d="M50 72 A14 14 0 1 0 62 95 A15 15 0 0 1 50 72Z" fill="#f4e7a1" /> : null}
    </svg>
  );
}

/**
 * All done for today (contract 91): her tutor doors, asleep and ticked, hung on the hallway wall. Only when every door she
 * has is done until another day, and never while homework waits: then her homework doors are what is next. Not a button.
 */
export function TutorDoorsDone({ math, spelling, japanese = "none", homeworkDone }: { math: DoorLightNow; spelling: DoorLightNow; japanese?: DoorLightNow; homeworkDone: boolean }) {
  const doors = [{ subject: "spelling", light: spelling }, { subject: undefined, light: math }, { subject: "japanese", light: japanese }].filter((door) => door.light !== "none");
  if (!homeworkDone || !doors.length || doors.some((door) => door.light !== "won" && door.light !== "rest")) return null;
  return (
    <div role="img" aria-label="all done for today" style={{ position: "fixed", left: "50%", top: "13vh", translate: "-50% 0", zIndex: 34, display: "flex", gap: "3vmin", padding: "2vmin 3vmin", borderRadius: "2vmin", background: "#fffdf4", border: ".8vmin solid #b98552", boxShadow: "0 .8vmin 2vmin rgba(60,40,20,.3)", pointerEvents: "none" }}>
      {doors.map((door) => (
        <div key={door.subject ?? "math"} style={{ position: "relative", width: "9vmin", height: "14.4vmin" }}>
          <TutorDoorPicture subject={door.subject} state="sleeping" won={door.light === "won"} />
          <svg data-done-tick="" viewBox="0 0 24 24" aria-hidden="true" style={{ position: "absolute", right: "-1.8vmin", bottom: "-1vmin", width: "6vmin" }}><circle cx="12" cy="12" r="11" fill="#2f9e44" stroke="#fff" strokeWidth="2" /><path d="M6.500 12.500l4 4 7.500-8" fill="none" stroke="#fff" strokeWidth="3.200" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </div>
      ))}
    </div>
  );
}
