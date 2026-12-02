import { useEffect, useRef, useState } from "react";
import type { SubjectDoor } from "../../../../src/shared/subjectDoor";
import { DOOR_LOOK, doorArtUrl, prefersReducedMotion, type DoorDomain } from "./subjectDoorArt";
import type { SubjectHallwayScene } from "./subjectHallwayScene";
import { loadBoardPortraitLook } from "../../lib/boardPortraitLook";
import { postChartWearing } from "../../lib/wardrobeWallet";

/** Her companion as the chart names her; the hallway draws her in the look her board portrait draws. */
export type HallwayCompanion = { name: string; vrmUrl: string | null; companionId?: string; childId?: string };
type Nonced = { domain: DoorDomain; nonce: number };

export type SubjectHallwayProps = {
  doors: SubjectDoor[];
  companion: HallwayCompanion | null;
  /** The door the server opened: play it open, fly through (~1.2 s), then call onOpened. */
  opening: Nonced | null;
  /** A door that stayed shut (its board is still being built). */
  refused: Nonced | null;
  /** She came home from this subject's board: the hallway starts inside that doorway. */
  returningFrom: DoorDomain | null;
  onDoorTap: (domain: DoorDomain) => void;
  onOpened: (domain: DoorDomain) => void;
  /** The renderer she got, its last measured fps, and the 3D quality level (0 = full .. 3 = lowest). */
  onRenderer: (renderer: "3d" | "flat", fps: number, level: number) => void;
  getMouthLevel?: () => number;
  /** The smoothness floor for 3D (default MIN_HALLWAY_FPS); Storybook passes 0 to inspect the 3D hallway anywhere. */
  minFps?: number;
};

/** Below this the 3D hallway is not smooth enough for her; the flat picture doors are the same screen. */
export const MIN_HALLWAY_FPS = 40;
/** The lowest 3D quality step stays 3D down to this; below it, flat picture doors. */
export const MIN_LOWEST_STEP_FPS = 30;
/** Quality steps before flat: 1 pixel ratio 1, 2 no bloom, 3 no shadows. Bounded, never back up. */
export const MAX_QUALITY_LEVEL = 3;
const FPS_SAMPLE_MS = 1500;
const STEP_SAMPLE_MS = 800;
export const FLIGHT_MS = 1200;
let measuredFlat: number | null = null;

function webglAvailable(): boolean {
  return typeof window !== "undefined" && typeof (window as { WebGLRenderingContext?: unknown }).WebGLRenderingContext !== "undefined";
}

/** The hallway of her subject doors: 3D when this kiosk renders it smoothly, flat picture doors otherwise. */
export function SubjectHallway(props: SubjectHallwayProps) {
  const [renderer, setRenderer] = useState<"3d" | "flat">(() => (webglAvailable() && measuredFlat === null ? "3d" : "flat"));
  const onRendererRef = useRef(props.onRenderer);
  onRendererRef.current = props.onRenderer;
  const fallBack = (fps: number, level: number) => {
    measuredFlat = fps;
    console.log(` 🎮 [subject-door] [renderer] [flat-fallback] fps=${fps}`);
    onRendererRef.current("flat", fps, level);
    setRenderer("flat");
  };
  useEffect(() => {
    // Drawn flat from the start (no WebGL here, or this kiosk already measured too slow): say so once per visit.
    if (renderer === "flat") onRendererRef.current("flat", measuredFlat ?? 0, MAX_QUALITY_LEVEL);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (renderer === "3d") return <Hallway3D {...props} onSlow={fallBack} />;
  return <FlatHallway {...props} />;
}

function Hallway3D(props: SubjectHallwayProps & { onSlow: (fps: number, level: number) => void }) {
  const mount = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SubjectHallwayScene | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const host = mount.current;
    if (!host) return;
    let disposed = false;
    import("./subjectHallwayScene")
      .then(({ SubjectHallwayScene }) => {
        if (disposed) return;
        const { doors, companion, returningFrom } = latest.current;
        const scene = new SubjectHallwayScene(host, {
          doors, companionUrl: companion?.vrmUrl ?? null, reducedMotion: prefersReducedMotion(), returningFrom,
          onDoorTap: (domain) => latest.current.onDoorTap(domain),
          onOpened: (domain) => latest.current.onOpened(domain),
          mouthLevel: () => latest.current.getMouthLevel?.() ?? 0,
          resolveLook: companion?.vrmUrl && companion.childId && companion.companionId
            ? () => loadBoardPortraitLook({
              childId: companion.childId!, companionId: companion.companionId!, defaultModelUrl: companion.vrmUrl!,
              storage: window.localStorage, postWearing: postChartWearing,
              fetchWallet: (id) => fetch(`/api/rewards/wallet/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(5000) })
                .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`status ${response.status}`)))),
            })
            : undefined,
        });
        sceneRef.current = scene;
        const { opening } = latest.current;
        if (opening) scene.open(opening.domain);
        // Measure; below the floor step quality down and measure again (at most MAX_QUALITY_LEVEL steps, never back up);
        // flat only when the lowest step is still below MIN_LOWEST_STEP_FPS.
        const settle = (level: number): Promise<void> => scene.measureFps(level === 0 ? FPS_SAMPLE_MS : STEP_SAMPLE_MS).then((fps) => {
          if (disposed) return;
          if (fps === null) { console.warn(` 🎮 [subject-door] [renderer] [fps-unknown] page-hidden keeping=3d level=${level}`); return; }
          const floor = latest.current.minFps ?? MIN_HALLWAY_FPS;
          if (fps >= floor || (level === MAX_QUALITY_LEVEL && fps >= Math.min(floor, MIN_LOWEST_STEP_FPS))) {
            console.log(` 🎮 [subject-door] [renderer] [3d] fps=${fps} level=${level}`);
            latest.current.onRenderer("3d", fps, level);
            return;
          }
          if (level >= MAX_QUALITY_LEVEL) { latest.current.onSlow(fps, level); return; }
          const next = level + 1;
          console.log(` 🎮 [subject-door] [renderer] [step-down] level=${next} fps=${fps}`);
          scene.setQualityLevel(next);
          return settle(next);
        });
        return settle(0);
      })
      .catch((error: unknown) => {
        console.error(" 🎮 [subject-door] [renderer] [3d-failed]", error);
        if (!disposed) latest.current.onSlow(0, 0);
      });
    return () => {
      disposed = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => { if (props.opening) sceneRef.current?.open(props.opening.domain); }, [props.opening?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (props.refused) sceneRef.current?.refuse(props.refused.domain); }, [props.refused?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={mount} data-testid="subject-hallway-3d" className="fixed inset-0 z-30 overflow-hidden" style={{ background: "#3a2618", touchAction: "manipulation" }} />;
}

/** The same screen as flat picture doors: each door its colour, shape and picture; a building door shimmers. */
function FlatHallway({ doors, opening, refused, onDoorTap, onOpened }: SubjectHallwayProps) {
  const reduced = prefersReducedMotion();
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;
  useEffect(() => {
    if (!opening) return;
    const domain = opening.domain;
    const timer = setTimeout(() => onOpenedRef.current(domain), reduced ? 350 : FLIGHT_MS);
    return () => clearTimeout(timer);
  }, [opening?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div data-testid="subject-hallway-flat" className={`sd-hall${reduced ? " sd-rm" : ""}${opening ? " sd-flying" : ""}`}>
      <style>{FLAT_CSS}</style>
      <div className="sd-row" style={opening ? { transformOrigin: `${50 + (doors.findIndex((door) => door.domain === opening.domain) - (doors.length - 1) / 2) * 24}% 60%` } : undefined}>
        {doors.map((door) => {
          const look = DOOR_LOOK[door.domain];
          const state = door.ready ? "ready" : "building";
          const isOpening = opening?.domain === door.domain;
          const wobble = refused?.domain === door.domain;
          return (
            <button
              key={door.domain}
              type="button"
              aria-label={`${door.domain} door`}
              data-state={state}
              className={`sd-door sd-${look.kind}${isOpening ? " sd-open" : ""}`}
              onClick={() => onDoorTap(door.domain)}
              style={{ ["--sd-c" as string]: look.color, ["--sd-side" as string]: look.side, width: `${look.w * 14}vmin`, height: `${look.h * 14}vmin` }}
            >
              <span className="sd-glow" />
              <span key={wobble ? refused?.nonce : "still"} className={`sd-leaf${wobble ? " sd-wobble" : ""}`}>
                <img src={doorArtUrl(door.domain)} alt="" draggable={false} />
                <span className="sd-knob" />
              </span>
              {state === "building" ? <span className="sd-shimmer" /> : null}
            </button>
          );
        })}
      </div>
      <div className="sd-flash" />
    </div>
  );
}

const FLAT_CSS = `
.sd-hall{position:fixed;inset:0;z-index:30;overflow:hidden;background:radial-gradient(ellipse at 50% 30%,#fff3dc 0,#ffe7bd 55%,#e2a96d 100%);display:grid;place-items:center;touch-action:manipulation;user-select:none;-webkit-user-select:none}
.sd-row{display:flex;gap:6vmin;align-items:flex-end;justify-content:center;transition:transform 1.2s cubic-bezier(.6,0,.9,.6)}
.sd-flying .sd-row{transform:scale(5)}
.sd-rm .sd-row{transition:none}.sd-rm.sd-flying .sd-row{transform:none}
.sd-door{position:relative;border:0;padding:0;background:#9b6440;cursor:pointer;perspective:900px;box-shadow:0 1.2vmin 0 rgba(90,50,20,.35)}
.sd-round{border-radius:50% 50% 1vmin 1vmin/30% 30% 1vmin 1vmin}.sd-pointed{border-radius:60% 60% 1vmin 1vmin/45% 45% 1vmin 1vmin}
.sd-rect{border-radius:2vmin 2vmin 1vmin 1vmin}.sd-hatch{border-radius:1vmin;clip-path:polygon(0 18%,22% 0,78% 0,100% 18%,100% 100%,0 100%)}
.sd-glow{position:absolute;inset:6%;border-radius:inherit;background:radial-gradient(circle at 50% 55%,#fffdf4,#ffd77a 60%,#ffa64d)}
.sd-leaf{position:absolute;inset:6%;border-radius:inherit;background:var(--sd-c);display:grid;place-items:center;transform-origin:left center;transition:transform .9s cubic-bezier(.3,1.3,.5,1) .3s;box-shadow:inset 0 0 0 .8vmin rgba(255,255,255,.25)}
.sd-leaf img{width:70%;height:auto;background:#fffaf0;border-radius:50%;padding:6%;box-shadow:0 .6vmin 1.4vmin rgba(0,0,0,.2)}
.sd-knob{position:absolute;right:10%;top:55%;width:1.8vmin;height:1.8vmin;border-radius:50%;background:#ffd34d}
.sd-open .sd-leaf{transform:rotateY(-110deg)}
.sd-rm .sd-leaf{transition:none}
.sd-door[data-state="building"] .sd-leaf{filter:saturate(.55) brightness(.92)}
.sd-shimmer{position:absolute;inset:6%;border-radius:inherit;pointer-events:none;background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.55) 50%,transparent 70%);background-size:250% 100%;opacity:.8}
.sd-flash{position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 50% 45%,#fffdf4 0,#fff4cc 45%,#ffd77a 100%);opacity:0;transition:opacity .4s ease-in .8s}
.sd-flying .sd-flash{opacity:1}.sd-rm .sd-flash{transition:opacity .3s}
@media (prefers-reduced-motion:no-preference){
  .sd-hall:not(.sd-rm) .sd-shimmer{animation:sd-shine 1.8s linear infinite}
  .sd-hall:not(.sd-rm) .sd-wobble{animation:sd-wob .5s ease-in-out}
  .sd-hall:not(.sd-rm) .sd-door[data-state="ready"]{animation:sd-bob 2.4s ease-in-out infinite}
  @keyframes sd-shine{from{background-position:150% 0}to{background-position:-100% 0}}
  @keyframes sd-wob{20%{transform:rotate(-4deg)}40%{transform:rotate(3deg)}60%{transform:rotate(-2deg)}80%{transform:rotate(1deg)}}
  @keyframes sd-bob{50%{transform:translateY(-.6vmin)}}
}
`;
