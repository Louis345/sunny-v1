import { useEffect, useRef, useState, type RefObject } from "react";
import { barFull, barLog, doorState, type BarSection } from "../../../../src/shared/subjectDoor";
import { DOOR_LOOK, doorArtUrl, prefersReducedMotion, type DoorDomain, type DoorPlaces, type HallDoor } from "./subjectDoorArt";
import type { SubjectHallwayScene } from "./subjectHallwayScene";
import type { DoorChain } from "./doorChains";
import { placePortal } from "./DoorPortal";
import { FLY_S, LAND_S, TripClock, glide } from "./doorTrip";
import { HallwaySfx } from "./hallwaySfx";
import { loadBoardPortraitLook } from "../../lib/boardPortraitLook";
import { postChartWearing } from "../../lib/wardrobeWallet";

/** Her companion as the chart names her; the hallway draws her in the look her board portrait draws. */
export type HallwayCompanion = { name: string; vrmUrl: string | null; companionId?: string; childId?: string };
type Nonced = { domain: DoorDomain; nonce: number };
/** The grand door: one gem per section of her one bar (REPS-01), lit when that section is full; open once today's surprise
 * room opened; finale while it opens; ready: a battle waits, so it wears no lock and stands ajar for her tap. chains: a link for each right answer still needed (the 3D hallway draws them). */
export type HallwayGrand = { gems: DoorDomain[]; full: DoorDomain[]; open: boolean; finale: boolean; ready?: boolean; chains?: DoorChain[] };

export type SubjectHallwayProps = {
  doors: HallDoor[];
  /** The grand door, when her one bar has a section. */
  grand?: HallwayGrand | null;
  companion: HallwayCompanion | null;
  /** The door the server opened: the trip through it (doorTrip.ts), then onOpened. Back to null mid-trip: turn back. */
  opening: Nonced | null;
  /** Her board is known, so the trip may land. */
  tripReady?: boolean;
  /** When the trip hands over (doorTrip.ts): a waiting screen comes sooner than a board. */
  arriveAt?: number;
  /** What shows through the open door; the hallway moves the view in it. */
  portal?: RefObject<HTMLDivElement | null>;
  /** The door under her finger, or waiting for the server's answer. */
  pressed?: DoorDomain | null;
  onDoorPress?: (domain: DoorDomain | null) => void;
  onFly?: () => void;
  /** The hallway is drawn. */
  onReady?: () => void;
  /** The door she came back through has shut. */
  onShut?: () => void;
  /** Her view of the hallway stands still again after coming back. */
  onSettled?: () => void;
  /** The links she earned have fallen from the grand door (at once when none were owed, or none are drawn). */
  onLinksDropped?: () => void;
  /** Where each door stands on her screen (the small tutor doors line up under them). */
  onDoorPlaces?: (places: DoorPlaces) => void;
  /** She tapped the grand door, locked or open. */
  onGrandTap?: () => void;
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
let measuredFlat: number | null = null;

function webglAvailable(): boolean {
  return typeof window !== "undefined" && typeof (window as { WebGLRenderingContext?: unknown }).WebGLRenderingContext !== "undefined";
}

/** This kiosk draws the 3D hallway (it has WebGL and has not measured too slow): her big door then carries its chains. */
export const hallwayDraws3D = (): boolean => webglAvailable() && measuredFlat === null;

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
    </>
  );
}

/** Sections that already sparkled on this kiosk (child, subject, need): a section celebrates once, when it first fills. */
const sparkled = new Set<string>();
const SPARKLE_MS = 1600;

/**
 * Her ONE bar to the tests (REPS-01, owner 2026-12-12): a coloured section per subject with a test plan, as wide as that
 * plan's reps to pass, filling with her own reps. Pictures and fill only, no numbers. A section that fills sparkles once
 * with the gold chord; the whole bar full is what opens the big door (the server decides). Drawn at the top of the wall,
 * clear of her companion and the doors; nothing to tap, so it never stands in her way.
 */
export function TestBar({ childId, sections, away = false }: { childId: string; sections: BarSection[]; /** She is on her way through a door. */ away?: boolean }) {
  const [sparkling, setSparkling] = useState<DoorDomain[]>([]);
  useEffect(() => {
    if (!sections.length) { console.log(` 🎮 [subject-door] [bar] [hidden] child=${childId} reason=no_test_plans`); return; }
    console.log(` 🎮 [subject-door] [bar] [shown] child=${childId} sections=${barLog(sections)} full=${barFull(sections)}`);
    const fresh = sections.filter((section) => section.full && !sparkled.has(`${childId}:${section.domain}:${section.need}`));
    if (!fresh.length) return;
    const reduced = prefersReducedMotion();
    for (const section of fresh) {
      sparkled.add(`${childId}:${section.domain}:${section.need}`);
      console.log(` 🎮 [subject-door] [bar] [section-full] child=${childId} domain=${section.domain} reps=${section.reps}/${section.need}`);
    }
    if (!reduced) new HallwaySfx().goldChord();
    setSparkling(fresh.map((section) => section.domain));
    const timer = setTimeout(() => setSparkling([]), reduced ? 0 : SPARKLE_MS);
    return () => clearTimeout(timer);
  }, [childId, barLog(sections)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!sections.length) return null;
  return (
    <>
    <style>{BAR_CSS}</style>
    <div className="sd-bar" data-testid="test-bar" data-full={String(barFull(sections))} data-away={String(away)} aria-hidden="true">
      {sections.map((section) => (
        <span key={section.domain} className="sd-bar-sec" data-testid={`bar-section-${section.domain}`} data-full={String(section.full)}
          style={{ flexGrow: section.need, ["--sd-c" as string]: DOOR_LOOK[section.domain].color }}>
          <img className="sd-bar-icon" src={doorArtUrl(section.domain)} alt="" draggable={false} />
          <span className="sd-bar-well"><span className="sd-bar-fill" style={{ width: `${Math.round(Math.min(1, section.reps / section.need) * 100)}%` }} /></span>
          {sparkling.includes(section.domain) ? <span className="sd-bar-sparkle">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}</span> : null}
        </span>
      ))}
      <span className="sd-bar-prize">🎁</span>
    </div>
    </>
  );
}

const BAR_CSS = `
.sd-bar{position:fixed;left:50%;top:9.5vh;transform:translateX(-50%);z-index:40;width:min(72vmin,86vw);display:flex;align-items:center;gap:1vmin;padding:.9vmin 1.4vmin;background:rgba(255,250,240,.88);border-radius:4vmin;box-shadow:0 .6vmin 1.6vmin rgba(90,50,20,.22);pointer-events:none;transition:opacity .25s ease-out}
.sd-bar[data-away="true"]{opacity:0}
.sd-bar-sec{position:relative;flex-basis:0;min-width:9vmin;display:flex;align-items:center;gap:.6vmin}
.sd-bar-icon{flex:none;width:4.6vmin;height:4.6vmin;border-radius:50%;background:#fffaf0;box-shadow:0 0 0 .35vmin var(--sd-c)}
.sd-bar-well{position:relative;flex:1;height:2.8vmin;border-radius:2vmin;background:rgba(120,80,40,.16);overflow:hidden}
.sd-bar-fill{position:absolute;left:0;top:0;bottom:0;border-radius:2vmin;background:var(--sd-c);transition:width 1.2s ease-out}
.sd-bar-sec[data-full="true"] .sd-bar-fill{background:linear-gradient(90deg,var(--sd-c),#ffd34d)}
.sd-bar-sec[data-full="true"] .sd-bar-icon{box-shadow:0 0 0 .45vmin #ffd23f,0 0 1.6vmin #ffb020}
.sd-bar-prize{flex:none;font-size:4vmin;line-height:1;filter:grayscale(.6) opacity(.7)}
.sd-bar[data-full="true"] .sd-bar-prize{filter:none}
.sd-bar-sparkle{position:absolute;left:50%;top:50%;width:0;height:0}
.sd-bar-sparkle i{position:absolute;width:1.4vmin;height:1.4vmin;margin:-.7vmin;clip-path:polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);background:#ffd23f}
@media (prefers-reduced-motion:no-preference){
  .sd-bar-sparkle i{animation:sd-bar-burst 1.4s ease-out forwards;animation-delay:calc(var(--i) * 30ms)}
  @keyframes sd-bar-burst{from{transform:rotate(calc(var(--i) * 36deg)) translateY(0) scale(.3);opacity:1}to{transform:rotate(calc(var(--i) * 36deg)) translateY(-7vmin) scale(1.1);opacity:0}}
}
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
        const { doors, companion, returningFrom, grand } = latest.current;
        const scene = new SubjectHallwayScene(host, {
          doors, companionUrl: companion?.vrmUrl ?? null, reducedMotion: prefersReducedMotion(), returningFrom, grand,
          onDoorTap: (domain) => latest.current.onDoorTap(domain),
          onOpened: (domain) => latest.current.onOpened(domain),
          onDoorPress: (domain) => latest.current.onDoorPress?.(domain),
          onFly: () => latest.current.onFly?.(),
          onReady: () => latest.current.onReady?.(),
          onShut: () => latest.current.onShut?.(),
          onSettled: () => latest.current.onSettled?.(),
          onLinksDropped: () => latest.current.onLinksDropped?.(),
          onGrandTap: () => latest.current.onGrandTap?.(),
          onDoorPlaces: (places) => latest.current.onDoorPlaces?.(places),
          arriveAt: () => latest.current.arriveAt ?? LAND_S,
          tripReady: () => latest.current.tripReady ?? true,
          placeView: (x, y, size) => placePortal(latest.current.portal?.current ?? null, x, y, size),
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
          // Nothing changes under her while she is on her way through a door; the next visit measures again.
          if (disposed || latest.current.opening) return;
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

  const wasOpening = useRef(false);
  useEffect(() => {
    if (props.opening) sceneRef.current?.open(props.opening.domain);
    else if (wasOpening.current) sceneRef.current?.retreat();
    wasOpening.current = props.opening !== null;
  }, [props.opening?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { sceneRef.current?.press(props.pressed ?? null); }, [props.pressed]);
  useEffect(() => { if (props.refused) sceneRef.current?.refuse(props.refused.domain); }, [props.refused?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (props.grand?.finale) sceneRef.current?.startFinale(); }, [props.grand?.finale]);

  return <div ref={mount} data-testid="subject-hallway-3d" className="fixed inset-0 z-30 overflow-hidden" style={{ touchAction: "manipulation" }} />;
}

/** The same screen as flat picture doors: each door its colour, shape and picture; a building door shimmers. The gems
 * and the grand door are drawn here too, so a slow kiosk sees the same surprise. */
function FlatHallway(props: SubjectHallwayProps) {
  const { doors, grand = null, opening, returningFrom, refused, pressed = null, onDoorTap, onDoorPress } = props;
  const reduced = prefersReducedMotion();
  const latest = useRef(props);
  latest.current = props;
  // The flat door draws no chains: nothing falls, so whatever waits on the fall may go on at once.
  useEffect(() => { latest.current.onLinksDropped?.(); }, []);
  const hall = useRef<HTMLDivElement | null>(null);
  const wentTo = useRef<DoorDomain | null>(null);
  useEffect(() => { latest.current.onReady?.(); }, []);
  useEffect(() => {
    const tell = () => latest.current.onDoorPlaces?.(Object.fromEntries([...(hall.current?.querySelectorAll<HTMLElement>("[data-door]") ?? [])].map((door) => { const box = door.getBoundingClientRect(); return [door.dataset.door, Math.round(1000 * (box.left + box.width / 2) / (window.innerWidth || 1)) / 10]; })));
    tell();
    window.addEventListener("resize", tell);
    return () => window.removeEventListener("resize", tell);
  }, []);
  // Back at her doors, from a board or from a trip that failed: the wall eases back, the door shuts, and all is still.
  const back = opening ? null : returningFrom ?? wentTo.current;
  useEffect(() => {
    if (opening) { wentTo.current = opening.domain; return; }
    const shut = back ? setTimeout(() => latest.current.onShut?.(), FLAT_BACK_MS / 2) : undefined;
    const still = setTimeout(() => latest.current.onSettled?.(), back ? FLAT_BACK_MS : 0);
    return () => { clearTimeout(shut); clearTimeout(still); };
  }, [opening]); // eslint-disable-line react-hooks/exhaustive-deps
  const sfx = useRef<HallwaySfx | null>(null);
  if (!sfx.current) sfx.current = new HallwaySfx();
  const [wiggle, setWiggle] = useState(0);
  useEffect(() => { if (grand?.finale && !reduced) { sfx.current?.rattle(); sfx.current?.fanfare(); } }, [grand?.finale]); // eslint-disable-line react-hooks/exhaustive-deps
  // The same trip drawn flat: the door turns, her board shows in the doorway, and doorway and wall grow together until
  // the board fills the screen. (Reduced motion: the door stands open and the gate crossfades.)
  useEffect(() => {
    const row = hall.current?.querySelector<HTMLElement>(".sd-row"), door = hall.current?.querySelector<HTMLElement>(".sd-open");
    if (!opening || reduced || !row || !door) return;
    const { domain } = opening, box = door.getBoundingClientRect(), area = row.getBoundingClientRect(), clock = new TripClock();
    const W = window.innerWidth, H = window.innerHeight, cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    row.style.transformOrigin = `${cx - area.left}px ${cy - area.top}px`;
    row.style.transition = "";
    let last = performance.now(), frame = 0, wait = 0;
    const step = () => {
      const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000), before = clock.t, t = clock.advance(dt, latest.current.tripReady ?? true);
      last = now;
      if (before < FLY_S && t >= FLY_S) latest.current.onFly?.();
      wait += ((1 - clock.rate) - wait) * Math.min(1, dt * 2);
      const q = glide(t), grow = Math.max(W / (box.width || W), H / (box.height || H)) * 1.15, k = Math.pow(grow, q) * (1 + 0.02 * wait * Math.sin(now / 900));
      const round = (box.width * (door.classList.contains("sd-rect") ? 0.06 : 0.42) * k * (1 - q)).toFixed(0);
      const w = box.width * 0.88 * k / 2, h = box.height * 0.88 * k / 2, x = cx + (W / 2 - cx) * q, y = cy + (H / 2 - cy) * q;
      row.style.transform = `translate(${x - cx}px,${y - cy}px) scale(${k})`;
      const portal = latest.current.portal?.current;
      if (portal) {
        portal.style.zIndex = "81"; portal.style.opacity = String(Math.max(0, Math.min(1, (t - 0.35) / 0.3)));
        portal.style.clipPath = `inset(${Math.max(0, y - h)}px ${Math.max(0, W - x - w)}px ${Math.max(0, H - y - h)}px ${Math.max(0, x - w)}px round ${round}px ${round}px 0 0)`;
        // It slides a little behind the wall, and always reaches every edge of the doorway she can see.
        const px = (x - W / 2) * (1 - q), py = (y - H / 2) * (1 - q), reach = (middle: number, half: number, view: number, at: number) =>
          Math.max(Math.abs(Math.max(0, middle - half) - view / 2 - at), Math.abs(Math.min(view, middle + half) - view / 2 - at)) / (view / 2);
        placePortal(portal, px, py, Math.max(0.5 + 0.5 * q, reach(x, w, W, px), reach(y, h, H, py)));
      }
      if (clock.reaches(latest.current.arriveAt ?? LAND_S)) latest.current.onOpened(domain);
      if (clock.done) return;
      frame = requestAnimationFrame(step); // ends with the trip, or with the cleanup below
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      row.style.transition = `transform ${FLAT_BACK_MS}ms cubic-bezier(.4,0,.3,1)`;
      row.style.transform = "";
      const portal = latest.current.portal?.current;
      if (portal) { portal.style.zIndex = ""; portal.style.clipPath = ""; portal.style.opacity = ""; placePortal(portal, 0, 0, 1); }
    };
  }, [opening?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  // With a grand door, the subject doors stand either side of it (approved mock).
  const left = grand ? doors.slice(0, Math.ceil(doors.length / 2)) : doors, right = grand ? doors.slice(Math.ceil(doors.length / 2)) : [];
  const renderDoor = (door: HallDoor) => {
    const look = DOOR_LOOK[door.domain];
    const state = doorState(door);
    const isOpening = opening?.domain === door.domain;
    const wobble = refused?.domain === door.domain;
    return (
      <button
        key={door.domain}
        type="button"
        aria-label={`${door.domain} door`}
        data-door={door.domain}
        data-state={state}
        className={`sd-door sd-${look.kind}${isOpening ? " sd-open" : ""}${pressed === door.domain ? " sd-press" : ""}`}
        onPointerDown={() => onDoorPress?.(door.domain)}
        onPointerLeave={() => onDoorPress?.(null)}
        onClick={() => onDoorTap(door.domain)}
        style={{ ["--sd-c" as string]: look.color, ["--sd-side" as string]: look.side, width: `${look.w * 14}vmin`, height: `${look.h * 14}vmin` }}
      >
        <span className="sd-glow" />
        <span key={wobble ? refused?.nonce : "still"} className={`sd-leaf${wobble ? " sd-wobble" : ""}`}>
          <img src={doorArtUrl(door.domain)} alt="" draggable={false} />
          <span className="sd-knob" />
        </span>
        {state === "building" ? <span className="sd-shimmer" /> : null}
        {state === "locked" ? <span className="sd-door-lock" aria-hidden="true" /> : null}
      </button>
    );
  };
  return (
    <div ref={hall} data-testid="subject-hallway-flat" className={`sd-hall${reduced ? " sd-rm" : ""}${opening && !reduced ? " sd-trip" : ""}`}>
      <style>{FLAT_CSS}</style>
      <div className="sd-row">
        {left.map(renderDoor)}
        {grand ? (
          <div data-testid="grand-door" data-open={String(grand.open)} data-ready={String(Boolean(grand.ready))} className={`sd-grand${grand.open ? " sd-gopen" : grand.ready ? " sd-gajar" : ""}${grand.finale ? " sd-finale" : ""}`}
            onClick={() => { if (!grand.open && !grand.ready) { setWiggle((n) => n + 1); if (!reduced) sfx.current?.rattle(); } props.onGrandTap?.(); }}>
            <span className="sd-room"><span className="sd-present"><span className="sd-lid" /><span className="sd-prize">★</span></span></span>
            <span className="sd-gleaf sd-gleft" /><span className="sd-gleaf sd-gright" />
            {grand.ready ? null : <span key={wiggle} data-testid="grand-lock" className={`sd-lock${wiggle ? " sd-wobble" : ""}`} />}
            <span className="sd-gems">
              {grand.gems.map((domain, k) => (
                <span key={domain} data-testid={`gem-${domain}`} data-lit={String(grand.full.includes(domain))} className="sd-gem" style={{ ["--k" as string]: k, ["--n" as string]: grand.gems.length }}>
                  <img src={doorArtUrl(domain)} alt="" draggable={false} />
                </span>
              ))}
            </span>
            {grand.finale && !reduced ? <span className="sd-confetti">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}</span> : null}
          </div>
        ) : null}
        {right.map(renderDoor)}
      </div>
    </div>
  );
}

const FLAT_BACK_MS = 600;

const FLAT_CSS = `
.sd-hall{position:fixed;inset:0;z-index:30;overflow:hidden;background:radial-gradient(ellipse at 50% 30%,#fff3dc 0,#ffe7bd 55%,#e2a96d 100%);display:grid;place-items:center;touch-action:manipulation;user-select:none;-webkit-user-select:none}
.sd-row{display:flex;gap:6vmin;align-items:flex-end;justify-content:center}
.sd-door{position:relative;border:0;padding:0;background:#9b6440;cursor:pointer;perspective:900px;box-shadow:0 1.2vmin 0 rgba(90,50,20,.35)}
.sd-round{border-radius:50% 50% 1vmin 1vmin/30% 30% 1vmin 1vmin}.sd-pointed{border-radius:60% 60% 1vmin 1vmin/45% 45% 1vmin 1vmin}
.sd-rect{border-radius:2vmin 2vmin 1vmin 1vmin}.sd-hatch{border-radius:1vmin;clip-path:polygon(0 18%,22% 0,78% 0,100% 18%,100% 100%,0 100%)}
.sd-glow{position:absolute;inset:6%;border-radius:inherit;background:radial-gradient(circle at 50% 55%,#fffdf4,#ffd77a 60%,#ffa64d)}
.sd-leaf{position:absolute;inset:6%;border-radius:inherit;background:var(--sd-c);display:grid;place-items:center;transform-origin:left center;transform-style:preserve-3d;transition:transform .45s ease-in-out;box-shadow:inset 0 0 0 .8vmin rgba(255,255,255,.25)}
.sd-leaf img,.sd-knob{backface-visibility:hidden}
.sd-leaf img{width:70%;height:auto;background:#fffaf0;border-radius:50%;padding:6%;box-shadow:0 .6vmin 1.4vmin rgba(0,0,0,.2)}
.sd-knob{position:absolute;right:10%;top:55%;width:1.8vmin;height:1.8vmin;border-radius:50%;background:#ffd34d}
.sd-trip .sd-door:not(.sd-open),.sd-trip .sd-grand{opacity:.35}.sd-door,.sd-grand{transition:opacity .5s ease-out}
.sd-press .sd-leaf{transform:scale(.955) translateY(.4vmin);transition-duration:.1s}.sd-press .sd-knob{transform:rotate(40deg) scale(1.15)}.sd-press{box-shadow:0 1.2vmin 0 rgba(90,50,20,.35),0 0 4vmin 1vmin rgba(255,214,110,.9)}
.sd-open .sd-leaf{transform:rotateY(-110deg);transition:transform .8s cubic-bezier(.35,-.25,.4,1.25)}
.sd-rm .sd-leaf{transition:none}
.sd-door[data-state="building"] .sd-leaf{filter:saturate(.55) brightness(.92)}
.sd-door[data-state="locked"] .sd-leaf{filter:grayscale(.75) brightness(.8)}
.sd-door-lock{position:absolute;left:50%;top:46%;width:7vmin;height:6vmin;margin-left:-3.5vmin;border-radius:1.2vmin;background:#ffd23f;box-shadow:0 -2.6vmin 0 -1.1vmin #d8dbe4,0 .6vmin 1.4vmin rgba(0,0,0,.35);pointer-events:none}
.sd-shimmer{position:absolute;inset:6%;border-radius:inherit;pointer-events:none;background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.55) 50%,transparent 70%);background-size:250% 100%;opacity:.8}
.sd-grand{position:relative;width:30vmin;height:42vmin;border-radius:15vmin 15vmin 1vmin 1vmin;background:#e0ad2a;cursor:pointer;flex:none;box-shadow:0 0 0 1.4vmin #5a3399,0 1.2vmin 0 rgba(90,50,20,.35)}
.sd-room{position:absolute;inset:5%;border-radius:inherit;overflow:hidden;background:radial-gradient(circle at 50% 75%,#fff6c8,#ffb3d9 45%,#9a6ae0 80%,#4a2e8f);display:grid;place-items:end center}
.sd-present{position:relative;width:40%;height:28%;margin-bottom:8%;background:#7b4fd6;border-radius:1vmin;box-shadow:inset 0 0 0 .8vmin #ffd23f}
.sd-lid{position:absolute;left:-6%;right:-6%;top:-22%;height:30%;background:#9466ea;border-radius:1vmin;transform-origin:10% 100%;transition:transform .5s cubic-bezier(.3,1.6,.5,1) 2.4s}
.sd-prize{position:absolute;left:50%;top:0;transform:translate(-50%,0) scale(.2);font-size:12vmin;line-height:1;color:#ffd23f;opacity:0;transition:transform .9s cubic-bezier(.3,1.6,.5,1) 2.6s,opacity .3s 2.6s;text-shadow:0 0 2vmin #ffa800}
.sd-gopen .sd-lid{transform:rotate(-70deg)}.sd-gopen .sd-prize{transform:translate(-50%,-120%) scale(1);opacity:1}
.sd-gleaf{position:absolute;top:5%;bottom:0;width:45%;background:#6b3fc9;box-shadow:inset 0 0 0 .8vmin #f2c440;transition:transform 1s cubic-bezier(.3,1.2,.5,1) 1.2s}
.sd-gleft{left:5%;border-radius:13vmin 0 0 0;transform-origin:left center}.sd-gright{right:5%;border-radius:0 13vmin 0 0;transform-origin:right center}
.sd-grand{perspective:900px}.sd-gopen .sd-gleft{transform:rotateY(-105deg)}.sd-gopen .sd-gright{transform:rotateY(105deg)}.sd-gajar .sd-gleft{transform:rotateY(-24deg)}.sd-gajar .sd-gright{transform:rotateY(24deg)}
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
