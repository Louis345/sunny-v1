import { useEffect, useRef, useState } from "react";
import type { GenerationStatus } from "../../hooks/useAdaptiveMathGenerationRefresh";
import type { ChildExperiencePacket } from "../../../../src/profiles/childExperiencePacket";
import { GrowthFlower, type GrowthFlowerProps } from "./GrowthFlower";
import { buildPictureLevel, isPublishedStatus } from "./preparationStatusAdapter";
import "./AdventurePreparationScreen.css";

/**
 * Her subject's door while its next board is being built (REL-03, owner 2026-12-10). Pictures only: her growth flower,
 * the words she got right, and a build picture that fills only when the server reports a real step. Her way out to the
 * hallway is the house button the subject doors draw over every waiting screen; the moon rests for now. The build goes on
 * wherever she is, and the moment the server publishes the board, the kiosk reads it again and her board opens.
 */
export type BoardBuildingWaitProps = {
  childId: string;
  status: GenerationStatus | null;
  flower: GrowthFlowerProps | null;
  /** Her own right answers on the board she finished (words or math faces). */
  rightWords: string[];
  /** The build has failed for good (the cycle is blocked). No backup board exists yet; she keeps her progress and the way out. */
  blocked: boolean;
  /** The server published the board: read it again so her door opens onto it. Resolves null when the read failed; then
   * it is tried once more after a short wait (Law 2: at most REFRESH_ATTEMPTS reads per publication). */
  onReady: () => Promise<unknown>;
  onRest: () => void;
};

const FAILED_NODE = new Set(["needs_attention", "failed_resumable"]);
const REFRESH_ATTEMPTS = 2;
const REFRESH_RETRY_MS = 5_000;

/** Her progress from the packet the kiosk already has: the flower where it stands, and her right answers on her last board. */
export function waitingDoorFacts(packet: ChildExperiencePacket | null): Pick<BoardBuildingWaitProps, "flower" | "rightWords" | "blocked"> {
  const facts = packet?.growthFlower;
  const boardId = packet?.activeSessionPlan?.adventureBoard?.boardId ?? "";
  const results = packet?.activeSessionPlan?.domain === "math" ? packet?.mathBoardResults?.[boardId] ?? [] : packet?.spellingBoardResults ?? [];
  return {
    flower: facts ? { progress: facts.progress, before: facts.progress, drops: 0, thirst: facts.thirst, bloom: facts.bloom } : null,
    rightWords: [...new Set(results.filter(result => result.correct === true).map(result => result.display))].slice(0, 12),
    blocked: packet?.childChart?.learningCycle?.lifecycle === "blocked",
  };
}

export function BoardBuildingWait({ childId, status, flower, rightWords, blocked, onReady, onRest }: BoardBuildingWaitProps) {
  const level = buildPictureLevel(status);
  const published = isPublishedStatus(status);
  const paused = blocked || status?.phase === "needs_attention" || (status?.nodes ?? []).some(node => FAILED_NODE.has(node.status));

  useEffect(() => { console.log(` 🎮 [board-build] [waiting-door] [shown] child=${childId}`); }, [childId]);

  const asked = useRef(false);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  useEffect(() => {
    if (!published) { asked.current = false; return; }
    if (asked.current) return;
    asked.current = true;
    console.log(` 🎮 [board-build] [waiting-door] [published] child=${childId} phase=${status?.phase ?? "none"}`);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = (attempt: number) => {
      let reading: Promise<unknown>;
      try { reading = Promise.resolve(onReadyRef.current()); } catch (error) { reading = Promise.reject(error); }
      reading
        .catch((error: unknown) => { console.error(` 🎮 [board-build] [waiting-door] [refresh-failed] child=${childId}`, error); return null; })
        .then((packet) => {
          if (cancelled || packet != null) return;
          if (attempt >= REFRESH_ATTEMPTS) {
            console.log(` 🎮 [board-build] [waiting-door] [refresh-gave-up] child=${childId} attempts=${attempt}`);
            return;
          }
          console.log(` 🎮 [board-build] [waiting-door] [refresh-retry] child=${childId} attempt=${attempt + 1}`);
          timer = setTimeout(() => read(attempt + 1), REFRESH_RETRY_MS);
        })
        .catch((error: unknown) => console.error(` 🎮 [board-build] [waiting-door] [refresh-failed] child=${childId}`, error));
    };
    read(1);
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [published, childId, status?.phase]);

  // Row 5 (backup board) needs a reopen-a-played-game path that does not exist yet: say so once, plainly, in the log.
  const backupLogged = useRef(false);
  useEffect(() => {
    if (!blocked || backupLogged.current) return;
    backupLogged.current = true;
    console.log(` 🎮 [board-build] [backup-board] [not-available] child=${childId} reason=no_backup_board_path`);
  }, [blocked, childId]);

  const [rested, setRested] = useState(false);
  const rest = () => { if (rested) return; setRested(true); onRest(); };

  return (
    <div className="ap-root" data-testid="board-building-wait" aria-label="her next board is being built">
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: "4cqmin", padding: "6cqmin 8cqmin 14cqmin", flexWrap: "wrap" }}>
        {flower ? <div style={{ width: "26cqmin", height: "36cqmin" }}><GrowthFlower {...flower} /></div> : null}
        <BuildPicture level={level} paused={paused} />
        {rightWords.length ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "1.6cqmin", maxWidth: "40cqmin", justifyContent: "center" }}>
            {rightWords.map((word, index) => (
              <span key={`${word}:${index}`} className="ap-card" data-result="correct" style={{ animationDelay: `${index * 120}ms` }}>
                <CheckMark />{word}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <button type="button" aria-label="rest for now" disabled={rested} onClick={rest}
        style={{ position: "absolute", top: "3cqmin", right: "3cqmin", width: 72, height: 72, borderRadius: 36, border: 0, background: "rgba(201,184,240,.22)", color: "#e6defb", display: "grid", placeItems: "center" }}>
        <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" fill="currentColor" /></svg>
      </button>
    </div>
  );
}

/** A little castle whose body fills with gold from the ground up as the server's build moves (the towers light only when
 * the board is published); a grey cloud drifts over it when paused, so it never looks like the moon rest button. */
function BuildPicture({ level, paused }: { level: number; paused: boolean }) {
  const fill = Math.max(0, Math.min(1, level));
  const top = fill >= 1 ? 0 : 100 - 60 * fill;
  return (
    <svg data-testid="build-picture" data-level={fill.toFixed(3)} data-paused={paused ? "true" : "false"} viewBox="0 0 100 110"
      aria-hidden="true" style={{ width: "40cqmin", height: "44cqmin", opacity: paused ? 0.55 : 1, transition: "opacity .4s" }}>
      <defs>
        <clipPath id="bbw-castle">
          <path d="M14 100 V40 H24 V30 H32 V40 H42 V24 L50 12 L58 24 V40 H68 V30 H76 V40 H86 V100 Z" />
        </clipPath>
      </defs>
      <path d="M14 100 V40 H24 V30 H32 V40 H42 V24 L50 12 L58 24 V40 H68 V30 H76 V40 H86 V100 Z" fill="#2e2058" stroke="#c9b8f0" strokeWidth="1.6" />
      <g clipPath="url(#bbw-castle)">
        <rect data-testid="build-fill" x="0" y={top} width="100" height={110 - top} fill="#f4c56b" style={{ transition: "y 1.2s ease-out, height 1.2s ease-out" }} />
        {fill > 0 && fill < 1 && !paused ? <rect className="motion-safe:animate-pulse" x="0" y={top - 1.5} width="100" height="3" fill="#fff7e1" /> : null}
      </g>
      <path d="M44 100 V78 Q50 70 56 78 V100 Z" fill="#14102b" />
      {fill >= 1 ? <path d="M50 2 l2.4 4.9 5.4.8-3.9 3.8.9 5.4L50 14.4l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z" fill="#fff7e1" /> : null}
      {paused ? <path data-testid="build-paused-cloud" d="M30 34a8 8 0 0 1 9-9 11 11 0 0 1 21-1 8 8 0 0 1 10 10z" fill="#8e88a6" opacity=".9" /> : null}
    </svg>
  );
}

function CheckMark() {
  return <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style={{ opacity: 1 }}><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="#1f8a4c" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
