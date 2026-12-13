import { useEffect, useRef, useState } from "react";
import type { SubjectDoor } from "../../../../src/shared/subjectDoor";
import { DOOR_LOOK, doorArtUrl, prefersReducedMotion, type DoorDomain } from "./subjectDoorArt";
import type { SubjectHallwayScene } from "./subjectHallwayScene";
import { HallwaySfx } from "./hallwaySfx";
import { loadBoardPortraitLook } from "../../lib/boardPortraitLook";
import { postChartWearing } from "../../lib/wardrobeWallet";

/** Her companion as the chart names her; the hallway draws her in the look her board portrait draws. */
export type HallwayCompanion = { name: string; vrmUrl: string | null; companionId?: string; childId?: string };
type Nonced = { domain: DoorDomain; nonce: number };
/** A door's star arch: the Planner's goal today, her own right answers today, and the stars she has already seen light. */
export type HallwayArch = { domain: DoorDomain; goal: number; reps: number; seen: number };
/** The grand door: one gem per subject with a goal today; open once today's surprise room opened; finale while it opens. */
export type HallwayGrand = { gems: DoorDomain[]; open: boolean; finale: boolean };

/** Stars pop one at a time, a beat apart; a door that fills turns gold and holds a longer beat. */
export const STAR_POP_MS = 360;
export const GOLD_HOLD_MS = 900;

/**
 * The star pops she has not seen yet, in order: the subject she came back from first. Bounded: at most every star on
 * every arch (Law 2). Each pop calls lit(domain, count); then settled() once.
 */
export function playStarPops(arches: HallwayArch[], first: DoorDomain | null, reduced: boolean,
  lit: (domain: DoorDomain, count: number) => void, settled: () => void): () => void {
  const order = [...arches].sort((a, b) => Number(b.domain === first) - Number(a.domain === first));
  const pops = order.flatMap((arch) => Array.from({ length: Math.max(0, arch.reps - arch.seen) }, (_, k) => ({ domain: arch.domain, count: arch.seen + k + 1, full: arch.seen + k + 1 >= arch.goal })));
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  if (reduced) {
    pops.forEach((pop) => lit(pop.domain, pop.count));
    timers.push(setTimeout(settled, 0));
  } else {
    let at = 250;
    pops.forEach((pop) => { timers.push(setTimeout(() => lit(pop.domain, pop.count), at)); at += pop.full ? GOLD_HOLD_MS : STAR_POP_MS; });
    timers.push(setTimeout(settled, at));
  }
  return () => timers.forEach(clearTimeout);
}

export type SubjectHallwayProps = {
  doors: SubjectDoor[];
  /** Star arches for doors with a goal today; none means no arches. */
  arches?: HallwayArch[];
  /** The grand door, when any subject has a goal today. */
  grand?: HallwayGrand | null;
  /** A star lit on an arch (count of that arch's lit stars). */
  onStarLit?: (domain: DoorDomain, count: number) => void;
  /** Every star she had not seen has popped (or there were none). */
  onArchesSettled?: () => void;
  companion: HallwayCompanion | null;
  /** The door the server opened: play it open, fly through (DOOR_OPEN_S + DOOR_FLIGHT_S), then call onOpened. */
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
/** The trip through a door (SES-1209-01): it swings open, then she flies through, slow enough to feel she travelled. */
export const DOOR_OPEN_S = 1.0, DOOR_FLIGHT_S = 1.8;
const FLIGHT_MS = (DOOR_OPEN_S + DOOR_FLIGHT_S) * 1000;
/** The white-gold light at the end of the flight; her board is revealed from under the same light. */
export const DOOR_FLASH_BG = "radial-gradient(circle at 50% 45%,#fffdf4 0,#fff4cc 45%,#ffd77a 100%)";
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
  return (
    <>
      {renderer === "3d" ? <Hallway3D {...props} onSlow={fallBack} /> : <FlatHallway {...props} />}
      <TestPaths doors={props.doors} />
    </>
  );
}

/**
 * Her path to each school test (ticket docs/tickets/2026-12-11-plan-to-the-test.md): the subject's picture, a path that
 * fills with her own reps since the Planner's plan, and a flag at the reps it says she needs. A picture, not text; the
 * small count is for her parent. Drawn over both hallways; a subject with no plan has no path.
 */
function TestPaths({ doors }: { doors: SubjectDoor[] }) {
  const planned = doors.filter((door) => door.testPlan && door.testPlan.repsToPass > 0);
  if (!planned.length) return null;
  return (
    <div className="sd-paths" aria-hidden="true">
      <style>{PATH_CSS}</style>
      {planned.map((door) => {
        const plan = door.testPlan!, share = Math.min(1, Math.max(0, plan.reps) / plan.repsToPass);
        return (
          <div key={door.domain} className="sd-path" data-testid={`test-path-${door.domain}`} data-reps={String(plan.reps)} data-need={String(plan.repsToPass)}
            data-reached={String(plan.reps >= plan.repsToPass)} style={{ ["--sd-c" as string]: DOOR_LOOK[door.domain].color }}>
            <img className="sd-path-icon" src={doorArtUrl(door.domain)} alt="" draggable={false} />
            <span className="sd-path-track"><span className="sd-path-fill" style={{ width: `${Math.round(share * 100)}%` }} /></span>
            <span className="sd-path-flag">🏁</span>
            <span className="sd-path-count">{Math.min(plan.reps, plan.repsToPass)}/{plan.repsToPass}</span>
          </div>
        );
      })}
    </div>
  );
}

const PATH_CSS = `
.sd-paths{position:fixed;left:50%;bottom:3vmin;transform:translateX(-50%);z-index:40;display:flex;flex-direction:column;gap:1.4vmin;pointer-events:none}
.sd-path{display:flex;align-items:center;gap:1.6vmin;background:rgba(255,250,240,.85);border-radius:4vmin;padding:1vmin 2vmin;box-shadow:0 .6vmin 1.6vmin rgba(90,50,20,.25)}
.sd-path-icon{width:6vmin;height:6vmin;border-radius:50%;background:#fffaf0}
.sd-path-track{position:relative;width:44vmin;height:2.6vmin;border-radius:2vmin;background:rgba(120,80,40,.18);overflow:hidden}
.sd-path-fill{position:absolute;left:0;top:0;bottom:0;border-radius:2vmin;background:var(--sd-c);transition:width 1.2s ease-out}
.sd-path[data-reached="true"] .sd-path-fill{background:linear-gradient(90deg,#ffd34d,#ffb347)}
.sd-path-flag{font-size:4.4vmin;line-height:1}
.sd-path-count{font:600 2vmin system-ui,sans-serif;color:rgba(90,50,20,.6)}
`;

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
        const { doors, companion, returningFrom, arches, grand } = latest.current;
        const scene = new SubjectHallwayScene(host, {
          doors, companionUrl: companion?.vrmUrl ?? null, reducedMotion: prefersReducedMotion(), returningFrom, arches, grand,
          onStarLit: (domain, count) => latest.current.onStarLit?.(domain, count),
          onArchesSettled: () => latest.current.onArchesSettled?.(),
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
        if (latest.current.grand?.finale) scene.startFinale();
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
  useEffect(() => { if (props.grand?.finale) sceneRef.current?.startFinale(); }, [props.grand?.finale]);

  return <div ref={mount} data-testid="subject-hallway-3d" className="fixed inset-0 z-30 overflow-hidden" style={{ background: "#3a2618", touchAction: "manipulation" }} />;
}

/** The same screen as flat picture doors: each door its colour, shape and picture; a building door shimmers. Arches,
 * gems and the grand door are drawn here too, so a slow kiosk sees the same stars, gold and surprise. */
function FlatHallway({ doors, arches = [], grand = null, opening, refused, returningFrom, onDoorTap, onOpened, onStarLit, onArchesSettled }: SubjectHallwayProps) {
  const reduced = prefersReducedMotion();
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;
  const sfx = useRef<HallwaySfx | null>(null);
  if (!sfx.current) sfx.current = new HallwaySfx();
  const [lit, setLit] = useState<Partial<Record<DoorDomain, number>>>(() => Object.fromEntries(arches.map((arch) => [arch.domain, arch.seen])));
  const [wiggle, setWiggle] = useState(0);
  const latest = useRef({ arches, onStarLit, onArchesSettled });
  latest.current = { arches, onStarLit, onArchesSettled };
  useEffect(() => {
    const { arches: start } = latest.current;
    return playStarPops(start, returningFrom, reduced, (domain, count) => {
      setLit((current) => ({ ...current, [domain]: count }));
      const arch = start.find((row) => row.domain === domain);
      if (!reduced) { sfx.current?.chime(count - 1); if (arch && count >= arch.goal) sfx.current?.goldChord(); }
      latest.current.onStarLit?.(domain, count);
    }, () => latest.current.onArchesSettled?.());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (grand?.finale && !reduced) { sfx.current?.rattle(); sfx.current?.fanfare(); } }, [grand?.finale]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!opening) return;
    const domain = opening.domain;
    const timer = setTimeout(() => onOpenedRef.current(domain), reduced ? 350 : FLIGHT_MS);
    return () => clearTimeout(timer);
  }, [opening?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const full = (domain: DoorDomain) => { const arch = arches.find((row) => row.domain === domain); return Boolean(arch && (lit[domain] ?? 0) >= arch.goal); };
  // With a grand door, the subject doors stand either side of it (approved mock).
  const left = grand ? doors.slice(0, Math.ceil(doors.length / 2)) : doors, right = grand ? doors.slice(Math.ceil(doors.length / 2)) : [];
  const renderDoor = (door: SubjectDoor) => {
    const look = DOOR_LOOK[door.domain];
    const state = door.ready ? "ready" : "building";
    const isOpening = opening?.domain === door.domain;
    const wobble = refused?.domain === door.domain;
    const arch = arches.find((row) => row.domain === door.domain);
    return (
      <button
        key={door.domain}
        type="button"
        aria-label={`${door.domain} door`}
        data-state={state}
        data-gold={String(full(door.domain))}
        className={`sd-door sd-${look.kind}${isOpening ? " sd-open" : ""}`}
        onClick={() => onDoorTap(door.domain)}
        style={{ ["--sd-c" as string]: look.color, ["--sd-side" as string]: look.side, width: `${look.w * 14}vmin`, height: `${look.h * 14}vmin` }}
      >
        {arch ? <StarArch arch={arch} lit={lit[door.domain] ?? 0} /> : null}
        <span className="sd-glow" />
        <span key={wobble ? refused?.nonce : "still"} className={`sd-leaf${wobble ? " sd-wobble" : ""}`}>
          <img src={doorArtUrl(door.domain)} alt="" draggable={false} />
          <span className="sd-knob" />
        </span>
        {state === "building" ? <span className="sd-shimmer" /> : null}
      </button>
    );
  };
  const order = [...left, ...right];
  return (
    <div data-testid="subject-hallway-flat" className={`sd-hall${reduced ? " sd-rm" : ""}${opening ? " sd-flying" : ""}`}>
      <style>{FLAT_CSS}</style>
      <div className="sd-row" style={opening ? { transformOrigin: `${50 + (order.findIndex((door) => door.domain === opening.domain) - (order.length - 1) / 2) * 24}% 60%` } : undefined}>
        {left.map(renderDoor)}
        {grand ? (
          <div data-testid="grand-door" data-open={String(grand.open)} className={`sd-grand${grand.open ? " sd-gopen" : ""}${grand.finale ? " sd-finale" : ""}`}
            onClick={() => { if (!grand.open) { setWiggle((n) => n + 1); if (!reduced) sfx.current?.rattle(); } }}>
            <span className="sd-room"><span className="sd-present"><span className="sd-lid" /><span className="sd-prize">★</span></span></span>
            <span className="sd-gleaf sd-gleft" /><span className="sd-gleaf sd-gright" />
            <span key={wiggle} className={`sd-lock${wiggle ? " sd-wobble" : ""}`} />
            <span className="sd-gems">
              {grand.gems.map((domain, k) => (
                <span key={domain} data-testid={`gem-${domain}`} data-lit={String(full(domain))} className="sd-gem" style={{ ["--k" as string]: k, ["--n" as string]: grand.gems.length }}>
                  <img src={doorArtUrl(domain)} alt="" draggable={false} />
                </span>
              ))}
            </span>
            {grand.finale && !reduced ? <span className="sd-confetti">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}</span> : null}
          </div>
        ) : null}
        {right.map(renderDoor)}
      </div>
      <div className="sd-flash" />
    </div>
  );
}

/** Stars over a door, along an arch (approved mock: up to 140 degrees wide). */
function StarArch({ arch, lit }: { arch: HallwayArch; lit: number }) {
  const span = Math.min(140, 35 * (arch.goal - 1));
  return (
    <span data-testid={`arch-${arch.domain}`} data-goal={String(arch.goal)} data-lit={String(lit)} className="sd-arch" aria-hidden="true">
      {Array.from({ length: arch.goal }, (_, k) => {
        const a = ((90 + span / 2 - (arch.goal > 1 ? (k * span) / (arch.goal - 1) : 0)) * Math.PI) / 180;
        return <span key={k} className="sd-star" data-lit={String(k < lit)} style={{ left: `${50 + Math.cos(a) * 62}%`, top: `${-4 - Math.sin(a) * 26}%` }} />;
      })}
    </span>
  );
}

const FLAT_CSS = `
.sd-hall{position:fixed;inset:0;z-index:30;overflow:hidden;background:radial-gradient(ellipse at 50% 30%,#fff3dc 0,#ffe7bd 55%,#e2a96d 100%);display:grid;place-items:center;touch-action:manipulation;user-select:none;-webkit-user-select:none}
.sd-row{display:flex;gap:6vmin;align-items:flex-end;justify-content:center;transition:transform ${DOOR_FLIGHT_S}s cubic-bezier(.45,0,.75,.6) ${DOOR_OPEN_S}s}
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
.sd-flash{position:absolute;inset:0;pointer-events:none;background:${DOOR_FLASH_BG};opacity:0;transition:opacity .5s ease-in ${(DOOR_OPEN_S + DOOR_FLIGHT_S - 0.55).toFixed(2)}s}
.sd-flying .sd-flash{opacity:1}.sd-rm .sd-flash{transition:opacity .3s}
.sd-arch{position:absolute;inset:0;pointer-events:none;z-index:2}
.sd-star{position:absolute;width:4.2vmin;height:4.2vmin;margin:-2.1vmin 0 0 -2.1vmin;clip-path:polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);background:#a8774c;opacity:.85}
.sd-star[data-lit="true"]{background:#ffd23f;opacity:1;filter:drop-shadow(0 0 1vmin #ff9a10)}
.sd-door[data-gold="true"]{background:linear-gradient(135deg,#ffe58a,#ffc93c 45%,#e0a52a);box-shadow:0 0 3vmin #ffd23f,0 1.2vmin 0 rgba(90,50,20,.35)}
.sd-grand{position:relative;width:30vmin;height:42vmin;border-radius:15vmin 15vmin 1vmin 1vmin;background:#e0ad2a;cursor:pointer;flex:none;box-shadow:0 0 0 1.4vmin #5a3399,0 1.2vmin 0 rgba(90,50,20,.35)}
.sd-room{position:absolute;inset:5%;border-radius:inherit;overflow:hidden;background:radial-gradient(circle at 50% 75%,#fff6c8,#ffb3d9 45%,#9a6ae0 80%,#4a2e8f);display:grid;place-items:end center}
.sd-present{position:relative;width:40%;height:28%;margin-bottom:8%;background:#7b4fd6;border-radius:1vmin;box-shadow:inset 0 0 0 .8vmin #ffd23f}
.sd-lid{position:absolute;left:-6%;right:-6%;top:-22%;height:30%;background:#9466ea;border-radius:1vmin;transform-origin:10% 100%;transition:transform .5s cubic-bezier(.3,1.6,.5,1) 2.4s}
.sd-prize{position:absolute;left:50%;top:0;transform:translate(-50%,0) scale(.2);font-size:12vmin;line-height:1;color:#ffd23f;opacity:0;transition:transform .9s cubic-bezier(.3,1.6,.5,1) 2.6s,opacity .3s 2.6s;text-shadow:0 0 2vmin #ffa800}
.sd-gopen .sd-lid{transform:rotate(-70deg)}.sd-gopen .sd-prize{transform:translate(-50%,-120%) scale(1);opacity:1}
.sd-gleaf{position:absolute;top:5%;bottom:0;width:45%;background:#6b3fc9;box-shadow:inset 0 0 0 .8vmin #f2c440;transition:transform 1s cubic-bezier(.3,1.2,.5,1) 1.2s}
.sd-gleft{left:5%;border-radius:13vmin 0 0 0;transform-origin:left center}.sd-gright{right:5%;border-radius:0 13vmin 0 0;transform-origin:right center}
.sd-grand{perspective:900px}.sd-gopen .sd-gleft{transform:rotateY(-105deg)}.sd-gopen .sd-gright{transform:rotateY(105deg)}
.sd-lock{position:absolute;left:50%;top:48%;width:6vmin;height:5vmin;margin-left:-3vmin;border-radius:1vmin;background:#ffd23f;box-shadow:0 -2.2vmin 0 -1vmin #d8dbe4;transition:transform 1s ease-in .3s,opacity .4s 1.1s}
.sd-gopen .sd-lock{transform:translate(5vmin,-40vmin) rotate(140deg) scale(.5);opacity:0}
.sd-gems{position:absolute;inset:0;pointer-events:none}
.sd-gem{position:absolute;width:6vmin;height:6vmin;margin:-3vmin 0 0 -3vmin;border-radius:50%;background:#3a2370;box-shadow:0 0 0 .7vmin #8a6a3a;filter:saturate(.2) brightness(.55);
  left:calc(50% + 21vmin * cos(calc((152deg - (var(--k) * 124deg / max(1, var(--n) - 1))))));top:calc(36% - 21vmin * sin(calc((152deg - (var(--k) * 124deg / max(1, var(--n) - 1))))))}
.sd-gem img{width:100%;height:100%;border-radius:50%;background:#fffaf0}
.sd-gem[data-lit="true"]{filter:none;box-shadow:0 0 0 .7vmin #ffd23f,0 0 2.4vmin #ffa020}
.sd-rm .sd-gleaf,.sd-rm .sd-lock,.sd-rm .sd-lid,.sd-rm .sd-prize{transition:none}
.sd-confetti{position:absolute;left:50%;top:-30vmin;width:0;height:0;pointer-events:none}
.sd-confetti i{position:absolute;width:1.2vmin;height:2vmin;background:hsl(calc(var(--i) * 47deg),90%,65%)}
@media (prefers-reduced-motion:no-preference){
  .sd-hall:not(.sd-rm) .sd-star[data-lit="true"]{animation:sd-pop .6s cubic-bezier(.3,1.8,.5,1)}
  .sd-hall:not(.sd-rm) .sd-gem[data-lit="true"]{animation:sd-pop .8s ease-out}
  .sd-hall:not(.sd-rm) .sd-confetti i{animation:sd-fall 3s ease-in forwards;animation-delay:calc(1.4s + var(--i) * 40ms)}
  @keyframes sd-pop{from{transform:scale(.1) rotate(-120deg)}to{transform:none}}
  @keyframes sd-fall{from{transform:translate(calc((var(--i) - 12) * 3vmin),0) rotate(0)}to{transform:translate(calc((var(--i) - 12) * 5vmin),95vmin) rotate(720deg)}}

  .sd-hall:not(.sd-rm) .sd-shimmer{animation:sd-shine 1.8s linear infinite}
  .sd-hall:not(.sd-rm) .sd-wobble{animation:sd-wob .5s ease-in-out}
  .sd-hall:not(.sd-rm) .sd-door[data-state="ready"]{animation:sd-bob 2.4s ease-in-out infinite}
  @keyframes sd-shine{from{background-position:150% 0}to{background-position:-100% 0}}
  @keyframes sd-wob{20%{transform:rotate(-4deg)}40%{transform:rotate(3deg)}60%{transform:rotate(-2deg)}80%{transform:rotate(1deg)}}
  @keyframes sd-bob{50%{transform:translateY(-.6vmin)}}
}
`;
