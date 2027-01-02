/**
 * The 3D hallway of her subject doors, ported from the approved mock (2026-12-01): a warm hallway, one door per
 * subject she has (2 to 4), each its own colour, silhouette and props, swinging OUTWARD toward her so the doorway is
 * clear and she sees her board through it; her own companion (the VRM her chart names) stands in the hallway. The grand door has one gem per
 * section of her one bar to the tests (REPS-01: no star arches; the bar is the only progress display) and opens onto
 * the surprise room once a day when the bar is full (lock off, doors swing, confetti, present opens).
 * Not ported: the mock's map and practice items.
 * All motion is time-based (wall clock), so a slow frame never drags the swing or the trip (doorTrip.ts).
 */
import * as THREE from "three";
import { dressDoor, paintFace } from "./japaneseDoor";
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { doorState } from "../../../../src/shared/subjectDoor";
import { loadCompanionVrm } from "../../utils/loadCompanionVrm";
import { loadMixamoFbxRoot, retargetMixamoClipToVrm } from "../../utils/mixamoRetarget";
import { PRICE_LIST } from "../../../../src/shared/itemLedger";
import { DOOR_LOOK, doorArt, type DoorDomain, type DoorKind, type HallDoor, type DoorPlaces } from "./subjectDoorArt";
import type { BoardPortraitLook } from "../../lib/boardPortraitLook";
import { captureXwearAvatarBindPose, dressCompanionVrm, dressWithin } from "../../lib/dressCompanion";
import { HallwaySfx } from "./hallwaySfx";
import { FLY_S, GLIDE_START_S, TripClock, glide } from "./doorTrip";
import type { HallwayGrand } from "./SubjectHallway";
import { DoorChainLinks } from "./doorChainLinks";

export type HallwaySceneOptions = {
  doors: HallDoor[];
  companionUrl: string | null;
  reducedMotion: boolean;
  returningFrom: DoorDomain | null;
  onDoorTap: (domain: DoorDomain) => void;
  /** She has come through the door: the view in the doorway fills her screen. */
  onOpened: (domain: DoorDomain) => void;
  /** Her finger is on a door, or has left it. */
  onDoorPress: (domain: DoorDomain | null) => void;
  /** The camera sets off through the door. */
  onFly: () => void;
  /** The hallway is drawn: whatever stood in front of it can go. */
  onReady: () => void;
  /** The door she came back through has shut. */
  onShut: () => void;
  /** The view stands still in the hallway. */
  onSettled: () => void;
  /** Seconds into the trip at which she is handed over (doorTrip.ts). */
  arriveAt: () => number;
  /** Her board is known, so the trip may land. */
  tripReady: () => boolean;
  /** Where the doorway's view stands on her screen: pixels from the middle, and size (1 = it fills the screen). */
  placeView: (x: number, y: number, size: number) => void;
  /** 0..1 loudness of her companion's real voice, for the mouth. */
  mouthLevel: () => number;
  /** The look her board portrait draws (her closet's chart look), so the hallway companion wears the same clothes. */
  resolveLook?: () => Promise<BoardPortraitLook>;
  /** The grand door, when her one bar has a section (REPS-01). */
  grand?: HallwayGrand | null;
  /** The links she earned have fallen from the grand door (at once when none were owed). */
  onLinksDropped?: () => void;
  /** She tapped the locked grand door. */
  onGrandTap?: () => void;
  /** Where each door stands on her screen, told again when the screen changes size. */
  onDoorPlaces?: (places: DoorPlaces) => void;
};

const V3 = THREE.Vector3;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const JT = 0.13, ZB = -0.14, ND = 2.7, OPEN = 1.92, HZ = 0.1; // jamb, leaf back plane, niche depth, open angle (110°, outward), hinge plane
const WALL_W = 36, WALL_H = 5.6, SPACING = 3.6, FOV = 34;
const BACK_S = 1.2, FOV_IN = 22, VIEW_DEPTH = 4, JAMB_BACK = -0.36; // home again, wider view through the door, how far behind it her board stands
const GW = 2.3, GH = 3.2, GT = 0.22, ROOM_HW = 2.05, GRAND_INNER_X = 3.15, GRAND_STEP_X = 2.55; // grand door, surprise room, doors either side
const FINALE_CAM_Z = 0.62, RELEASE_AFTER_MS = 2500;
const ANIMS = ["idle_stand", "wave", "talking", "surprise_jump", "dance_victory", "salsa_dancing"] as const;
type AnimName = (typeof ANIMS)[number];

// ---------------------------------------------------------------- shapes
function profile(kind: DoorKind, w: number, h: number, n = 20): THREE.Vector2[] {
  const r = w / 2, P: THREE.Vector2[] = [], add = (x: number, y: number) => P.push(new THREE.Vector2(x, y));
  const arc = (cx: number, cy: number, rad: number, a0: number, a1: number, m = n) => { for (let i = 0; i <= m; i++) { const a = a0 + (a1 - a0) * i / m; add(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); } };
  add(-r, 0);
  if (kind === "rect") { const c = Math.min(0.2, r * 0.3); arc(-r + c, h - c, c, Math.PI, Math.PI / 2, 8); arc(r - c, h - c, c, Math.PI / 2, 0, 8); }
  else if (kind === "round") arc(0, h - r, r, Math.PI, 0, n * 2);
  else if (kind === "pointed") { const R = w * 0.85, aTop = Math.acos((r - R) / R), hs = h - R * Math.sin(aTop); arc(-r + R, hs, R, Math.PI, aTop); arc(r - R, hs, R, Math.PI - aTop, 0); }
  else { const c = w * 0.34; add(-r, h - c); add(-r + c, h); add(r - c, h); add(r, h - c); }
  add(r, 0);
  return P;
}
const frameShape = (kind: DoorKind, w: number, h: number, t: number) => new THREE.Shape(profile(kind, w + 2 * t, h + t).concat(profile(kind, w, h).reverse()));
const ext = (shape: THREE.Shape, depth: number, bevel = 0.02, seg = 3, curve = 40) =>
  new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: seg, curveSegments: curve });
const std = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...o });
function starShape(R: number, r: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r : R; if (i) shape.lineTo(Math.cos(a) * k, Math.sin(a) * k); else shape.moveTo(Math.cos(a) * k, Math.sin(a) * k); }
  shape.closePath(); return shape;
}
const easeOutBack = (x: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const WOOD = new THREE.Color(0x9b6440);
function shadowy<T extends THREE.Mesh>(m: T, cast = true, recv = true): T { m.castShadow = cast; m.receiveShadow = recv; return m; }
function cnv(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")!]; }

type DoorRig = {
  domain: DoorDomain; x: number; w: number; h: number; state: "ready" | "building" | "locked";
  g: THREE.Group; hinge: THREE.Group; lever: THREE.Group; faceMat: THREE.MeshStandardMaterial; backMat: THREE.MeshStandardMaterial;
  nicheMat: THREE.ShaderMaterial; swing: THREE.Group; press: number; motes: Array<{ sp: THREE.Sprite; ph: number; y: number; z: number; out: number; speed: number }>; spill: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  sparkles: Array<{ sp: THREE.Sprite; ph: number }>; ringMat: THREE.MeshBasicMaterial; ring: THREE.Mesh;
  ang: { x: number; v: number }; isOpen: boolean; openT: number; refuseT: number; dim: number;
};
type Gem = { gg: THREE.Group; ringMat: THREE.MeshStandardMaterial; discMat: THREE.MeshStandardMaterial; halo: THREE.Sprite; on: number; onT: number; pop: number };
type Grand = {
  g: THREE.Group; leaves: Array<{ hinge: THREE.Group; side: number; ang: { x: number; v: number } }>; lock: THREE.Group; shackle: THREE.Group;
  gems: Partial<Record<DoorDomain, Gem>>; leak: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; raysMat: THREE.ShaderMaterial;
  gift: THREE.Group; lidPivot: THREE.Group; prize: THREE.Group; lockT: number; lockGone: boolean; open: boolean; ajar: number; wiggleT: number; giftT: number;
};
type Burst = { p: THREE.Points; g: THREE.BufferGeometry; m: THREE.PointsMaterial; pos: Float32Array; vel: THREE.Vector3[]; age: number; life: number };

type Companion = { vrm: VRM; mixer: THREE.AnimationMixer; actions: Partial<Record<AnimName, THREE.AnimationAction>>; current: AnimName; happy: number; blinkAt: number; lookYaw: number; bodyYaw: number };

export class SubjectHallwayScene {
  private readonly host: HTMLElement;
  private readonly opts: HallwaySceneOptions;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.05, 120);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly sfx = new HallwaySfx();
  private readonly doors: DoorRig[] = [];
  private readonly hits: THREE.Mesh[] = [];
  private readonly animators: Array<(t: number) => void> = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly resizeObserver: ResizeObserver;
  private readonly camHome = { pos: new V3(0, 2, 12), look: new V3(0, 2.05, 0) };
  private readonly camLook = new V3();
  private readonly P0 = new V3(); private readonly L0 = new V3(); private readonly P1 = new V3(); private readonly P2 = new V3(); private readonly L2 = new V3(); private readonly view = new V3();
  private readonly companionPos = new V3();
  private companion: Companion | null = null;
  private qualityLevel = 0;
  private phase: "hall" | "trip" | "back" | "done" = "hall";
  private chosen: DoorDomain | null = null;
  private hover: DoorDomain | null = null;
  private phaseT = 0;
  private clock = new TripClock();
  /** Her place on the way through the door (0 hallway, 1 board), and where the way home begins. */
  private along = 0; private backFrom = 1;
  private pressed: DoorDomain | null = null;
  private light!: THREE.PointLight;
  private lights: Array<{ light: THREE.Light; full: number }> = [];
  /** 0 = the hallway lit as always, 1 = its lights down. */
  private dim = 0;
  private shutting: DoorDomain | null = null;
  private last = performance.now() / 1000;
  private viewW = 1; private viewH = 1;
  private disposed = false;
  private frames = 0;
  private downAt: [number, number] | null = null;
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tmp = new V3();
  private grand: Grand | null = null;
  private chains: DoorChainLinks | null = null;
  private readonly bursts: Burst[] = [];
  private confetti: { mesh: THREE.InstancedMesh; parts: Array<{ p: THREE.Vector3; vy: number; sw: number; ph: number; r: THREE.Vector3; rv: THREE.Vector3 }>; age: number } | null = null;
  private glow: THREE.Texture | null = null;
  private finale = false;
  private readonly timers: Array<ReturnType<typeof setTimeout>> = [];

  constructor(host: HTMLElement, opts: HallwaySceneOptions) {
    this.host = host;
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    const pr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(pr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    Object.assign(this.renderer.domElement.style, { display: "block", width: "100%", height: "100%" });
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x3a2618);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.3;
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { samples: 2, type: THREE.HalfFloatType }));
    this.composer.setPixelRatio(pr);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.38, 0.5, 1.15); this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    const domains = opts.doors.map((door) => door.domain);
    this.glow = this.glowTex();
    if (opts.grand) {
      // With a grand door, the subject doors stand either side of it (approved mock).
      const leftCount = Math.ceil(opts.doors.length / 2);
      opts.doors.forEach((door, index) => this.buildDoor(door, index < leftCount
        ? -(GRAND_INNER_X + (leftCount - 1 - index) * GRAND_STEP_X) : GRAND_INNER_X + (index - leftCount) * GRAND_STEP_X));
      this.buildGrand(opts.grand);
    } else opts.doors.forEach((door, index) => this.buildDoor(door, (index - (domains.length - 1) / 2) * SPACING));

    this.buildShell();
    this.buildLights();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.placeCompanionSpot();
    this.camLook.copy(this.camHome.look);
    this.camera.position.copy(this.camHome.pos);
    if (opts.returningFrom && this.doors.some((door) => door.domain === opts.returningFrom)) this.startBack(opts.returningFrom);
    else this.dropLinks(); // not on her way back: the door is already standing in front of her
    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.addEventListener("pointermove", this.onPointerMove);
    this.renderer.domElement.addEventListener("pointercancel", this.onPointerCancel);
    this.renderer.setAnimationLoop(this.frame);
    console.log(` 🎮 [subject-door] [hallway-3d] [ready] doors=${domains.join(",")} pixelRatio=${pr}`);
    if (opts.companionUrl) this.loadCompanion(opts.companionUrl).catch((error: unknown) => console.error(" 🎮 [subject-door] [companion] [load-failed]", error));
  }

  /**
   * Frames per second over `ms` of real, visible rendering, counted from the first frame drawn. A hidden page draws no
   * frames; after `maxWaitMs` without any it resolves null (unknown), so a hidden tab never forces the flat doors.
   */
  measureFps(ms: number, maxWaitMs = 8000): Promise<number | null> {
    return new Promise((resolve) => {
      const called = performance.now(), startFrames = this.frames;
      let firstAt: number | null = null, firstFrames = 0, checks = 0;
      const check = () => {
        checks += 1;
        if (this.disposed) { resolve(null); return; }
        const now = performance.now();
        if (firstAt === null && this.frames > startFrames && document.visibilityState === "visible") { firstAt = now; firstFrames = this.frames; }
        if (firstAt !== null && now - firstAt >= ms) { resolve(Math.round(((this.frames - firstFrames) * 1000) / (now - firstAt))); return; }
        if ((firstAt === null && now - called >= maxWaitMs) || checks > 400) { resolve(null); return; } // Law 2 guard: bounded checks
        setTimeout(check, 50);
      };
      check();
    });
  }

  /** Quality steps, only ever down: 1 pixel ratio 1, 2 no bloom, 3 no shadows (smaller map first, then off). */
  setQualityLevel(level: number): void {
    if (this.disposed || level <= this.qualityLevel) return;
    this.qualityLevel = Math.min(3, level);
    if (this.qualityLevel >= 1) { this.renderer.setPixelRatio(1); this.composer.setPixelRatio(1); this.resize(); }
    if (this.qualityLevel >= 2) this.bloom.enabled = false;
    if (this.qualityLevel >= 3) {
      this.renderer.shadowMap.enabled = false;
      this.scene.traverse((object) => {
        const light = object as THREE.DirectionalLight;
        if (light.isDirectionalLight && light.shadow) { light.castShadow = false; light.shadow.map?.dispose(); light.shadow.map = null; }
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh) { const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]; mats.forEach((m) => { m.needsUpdate = true; }); }
      });
    }
    console.log(` 🎮 [subject-door] [hallway-3d] [quality] level=${this.qualityLevel}`);
  }

  /** Her finger is on this door: it gives a little, its handle turns and it glows, until it opens or stays shut. */
  press(domain: DoorDomain | null): void { this.pressed = domain; }

  open(domain: DoorDomain): void {
    const door = this.doors.find((candidate) => candidate.domain === domain);
    if (!door || this.phase === "trip" || this.phase === "done") return;
    this.chosen = domain; this.phase = "trip"; this.phaseT = 0; this.clock = new TripClock(); this.pressed = null;
    door.isOpen = true; door.openT = 0;
    this.setWay(domain);
    this.P0.copy(this.camera.position); this.L0.copy(this.camLook);
    this.light.position.set(door.x, 0.9, 1.7);
    this.play("salsa_dancing", 0.25); // an arm out to her door, then a happy step
    if (this.companion) this.companion.happy = 1;
    console.log(` 🎮 [subject-door] [hallway-3d] [opening] domain=${domain}`);
  }

  /** Her board could not be read: back out of the doorway to her hallway, and the door swings shut. */
  retreat(): void {
    if (this.phase !== "trip") { this.opts.onSettled(); return; }
    this.phase = "back"; this.phaseT = 0; this.backFrom = this.along;
    this.P0.copy(this.camHome.pos); this.L0.copy(this.camHome.look);
    console.log(` 🎮 [subject-door] [hallway-3d] [retreat] domain=${this.chosen}`);
  }

  /** Her view stands still in the hallway: the links she earned since she last saw the big door fall now. */
  private dropLinks(): void {
    const done = () => {
      console.log(" 🎮 [subject-door] [hallway-3d] [links] [dropped]");
      this.opts.onLinksDropped?.();
    };
    if (this.chains) this.chains.drop(done, this.opts.reducedMotion); else done();
  }

  /** Today's surprise room opened (the server said so): lock off, doors swing, confetti, the present opens. */
  startFinale(): void {
    const grand = this.grand;
    if (!grand || this.disposed || grand.open) return;
    this.finale = true;
    console.log(" 🎮 [subject-door] [hallway-3d] [finale] [start]");
    if (this.opts.reducedMotion) { grand.lockGone = true; grand.lock.visible = false; grand.open = true; grand.giftT = 3; this.sfx.fanfare(); return; }
    grand.lockT = 0; this.cheer(); if (!grand.lockGone) this.sfx.rattle();
    this.later(0.6, () => this.sfx.whoosh());
    this.later(1.3, () => { grand.open = true; this.sfx.creak(); this.sfx.fanfare(); });
    this.later(1.6, () => { this.startConfetti(); this.burst(new V3(0, 2.6, 0.6), 0xffd23f, 120, 3.2, 1.6); this.burst(new V3(0, 2.6, 0.6), 0xff8fb8, 70, 2.6, 1.4); });
    this.later(2.4, () => { grand.giftT = 0; });
    this.later(2.6, () => { this.play("dance_victory", 0.35); if (this.companion) this.companion.happy = 1; });
  }

  private later(seconds: number, run: () => void): void {
    this.timers.push(setTimeout(() => { if (!this.disposed) run(); }, seconds * 1000));
  }

  private cheer(): void {
    if (!this.companion) return;
    if (this.companion.current !== "dance_victory") this.play("surprise_jump", 0.2);
    this.companion.happy = 1;
  }

  refuse(domain: DoorDomain): void {
    const door = this.doors.find((candidate) => candidate.domain === domain);
    if (!door) return;
    door.refuseT = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.chains?.dispose();
    // Freeing the GPU memory takes long enough to drop frames, so it waits until her board has arrived.
    setTimeout(() => this.release(), RELEASE_AFTER_MS);
    this.timers.forEach(clearTimeout);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.removeEventListener("pointermove", this.onPointerMove);
    this.renderer.domElement.removeEventListener("pointercancel", this.onPointerCancel);
    this.sfx.close();
    this.renderer.domElement.remove();
  }

  private release(): void {
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      materials.forEach((material) => material.dispose());
    });
    this.textures.forEach((texture) => texture.dispose());
    this.scene.environment?.dispose();
    this.pmrem.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    console.log(" 🎮 [subject-door] [hallway-3d] [disposed]");
  }

  // ---------------------------------------------------------------- build
  private tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.textures.push(t); return t;
  }

  private twinkleTex(): THREE.Texture {
    const [c, x] = cnv(128); x.translate(64, 64); x.fillStyle = "#fff";
    x.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, k = i % 2 ? 9 : 62; x.lineTo(Math.cos(a) * k, Math.sin(a) * k); } x.fill();
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 34); g.addColorStop(0, "rgba(255,255,255,.9)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(-64, -64, 128, 128);
    return this.tex(c, false);
  }

  private glowTex(): THREE.Texture {
    const [c, x] = cnv(128); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#fff"); g.addColorStop(0.25, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    return this.tex(c, false);
  }

  private discTex(img: HTMLImageElement): THREE.Texture {
    const size = 512, [c, x] = cnv(size); x.fillStyle = "#fffaf0"; x.beginPath(); x.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); x.fill();
    x.drawImage(img, size * 0.13, size * 0.13, size * 0.74, size * 0.74); return this.tex(c);
  }

  private questionTex(): THREE.Texture {
    const [c, x] = cnv(256); x.fillStyle = "#fff"; x.beginPath(); x.arc(128, 128, 120, 0, 7); x.fill();
    x.fillStyle = "#7b4fd6"; x.font = "800 190px 'Arial Rounded MT Bold',system-ui,sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("?", 128, 140);
    return this.tex(c);
  }

  private spillTex(): THREE.Texture {
    const [c, x] = cnv(256); const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, "rgba(255,233,140,1)"); g.addColorStop(1, "rgba(255,233,140,0)"); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const s = x.createLinearGradient(0, 0, 256, 0); s.addColorStop(0, "rgba(0,0,0,1)"); s.addColorStop(0.25, "rgba(0,0,0,0)"); s.addColorStop(0.75, "rgba(0,0,0,0)"); s.addColorStop(1, "rgba(0,0,0,1)");
    x.globalCompositeOperation = "destination-out"; x.fillStyle = s; x.fillRect(0, 0, 256, 256); return this.tex(c);
  }

  /** The door face: the subject's big picture on its own plate shape; with no picture, the plain back panels. */
  private doorFaceTex(domain: DoorDomain, img: HTMLImageElement | null, lw: number, lh: number): THREE.Texture {
    const d = DOOR_LOOK[domain], W = 512, H = Math.round(512 * lh / lw), [c, x] = cnv(W, H), col = new THREE.Color(d.color);
    x.fillStyle = d.color; x.fillRect(0, 0, W, H);
    if (domain === "japanese") { paintFace(x, W, H); const t = this.tex(c); t.repeat.set(1 / lw, 1 / lh); t.offset.set(0.5, 0); return t; }
    for (let i = 0; i < 6; i++) { x.fillStyle = i % 2 ? "rgba(255,255,255,.05)" : "rgba(0,0,0,.035)"; x.fillRect(i * W / 6, 0, W / 6, H); }
    const light = `#${col.clone().lerp(new THREE.Color(0xffffff), 0.3).getHexString()}`;
    const yTop = (yw: number) => H * (1 - yw / lh), px = W / lw;
    x.fillStyle = light; x.beginPath(); x.roundRect(W * 0.2, yTop(0.62), W * 0.6, 0.36 * px, 26); x.fill();
    x.strokeStyle = "rgba(255,255,255,.45)"; x.lineWidth = 8; x.stroke();
    if (domain === "facetime" && img) {
      // What it takes, on its plate: a coin and the price (the server charges from the same list).
      const py = yTop(0.62) + 0.18 * px, r = 0.12 * px;
      x.fillStyle = "#f2b51d"; x.beginPath(); x.arc(W * 0.37, py, r, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#ffd95a"; x.beginPath(); x.arc(W * 0.37, py, r * 0.72, 0, Math.PI * 2); x.fill();
      x.fillStyle = "#fff"; x.font = `800 ${0.26 * px}px 'Arial Rounded MT Bold',system-ui,sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(String(PRICE_LIST.callMinutes5), W * 0.62, py + 0.01 * px);
    }
    const cy = yTop(lh * 0.6), R = W * 0.42;
    if (!img) {
      x.fillStyle = light; x.beginPath(); x.roundRect(W * 0.2, cy - R * 0.8, W * 0.6, R * 1.6, 26); x.fill(); x.stroke();
    } else {
      x.save(); x.shadowColor = "rgba(0,0,0,.22)"; x.shadowBlur = 18; x.shadowOffsetY = 8; x.fillStyle = "#fffaf0"; x.beginPath();
      if (d.kind === "rect") x.roundRect(W / 2 - R, cy - R, 2 * R, 2 * R, 46);
      else if (d.kind === "round") x.arc(W / 2, cy, R, 0, Math.PI * 2);
      else if (d.kind === "pointed") x.roundRect(W / 2 - R * 0.86, cy - R * 1.04, R * 1.72, R * 2.08, 40);
      else for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; x.lineTo(W / 2 + Math.cos(a) * R * 1.08, cy + Math.sin(a) * R * 1.08); }
      x.closePath(); x.fill(); x.restore(); x.strokeStyle = "#ffffff"; x.lineWidth = 14; x.stroke();
      x.drawImage(img, W / 2 - R * 0.82, cy - R * 0.82, R * 1.64, R * 1.64);
    }
    const t = this.tex(c); t.repeat.set(1 / lw, 1 / lh); t.offset.set(0.5, 0); return t;
  }

  private buildDoor(door: HallDoor, x: number): void {
    const look = DOOR_LOOK[door.domain], w = look.w, h = look.h;
    const g = new THREE.Group(); g.position.set(x, 0, 0); this.scene.add(g);
    const twinkle = this.twinkleTex();
    // Each doorway is a window onto her board: the canvas is left clear there and the page's own picture shows through
    // (no texture to upload, no colour shift). Warm light stays on the sides of the way in, and goes as she passes.
    const nicheMat = new THREE.ShaderMaterial({ side: THREE.BackSide, blending: THREE.NoBlending, uniforms: { open: { value: 0 }, D: { value: ND } },
      vertexShader: "varying vec3 vL; varying vec3 vN; void main(){ vL=position; vN=normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform float open,D; varying vec3 vL; varying vec3 vN; void main(){ float dep=clamp(.5-vL.z/D,0.,1.); float side=1.-step(.5,abs(vN.z));
        float a=mix(1.,side*pow(1.-dep,1.6)*.85,open>0.?1.:0.)*(open>0.?open:1.);
        gl_FragColor=vec4(mix(vec3(1.,.42,.1),vec3(1.,.86,.5),dep)*a,a); }` });
    const niche = new THREE.Mesh(new THREE.BoxGeometry(w + 0.36, h + 0.36, ND), nicheMat);
    niche.position.set(0, (h + 0.36) / 2 - 0.02, ZB + 0.02 - ND / 2); g.add(niche);
    const motes = Array.from({ length: 9 }, (_, i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: twinkle, color: 0xfff0b0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      sp.position.set(rand(-0.5, 0.5), rand(0.4, 2), ZB - rand(0.3, 1.6)); sp.scale.setScalar(rand(0.07, 0.15)); g.add(sp);
      return { sp, ph: i * 1.3, y: sp.position.y, z: sp.position.z, out: 0, speed: rand(0.5, 1.3) };
    });
    const jambMat = std(door.domain === "japanese" ? 0x5b3a26 : WOOD.clone(), { roughness: 0.6 });
    const jamb = shadowy(new THREE.Mesh(ext(frameShape(look.kind, w, h, JT), 0.24, 0.03, 3, 40), jambMat)); jamb.position.z = ZB - 0.03; g.add(jamb);
    g.add(shadowy(new THREE.Mesh(ext(frameShape(look.kind, w + 2 * JT, h + JT, 0.05), 0.05, 0.015, 2, 40), std(0xb97c52))));
    // leaf hinged on the FRONT face: it swings OUT toward her (110°) and folds back over the jamb, leaving the doorway clear
    const hinge = new THREE.Group(); hinge.position.set(-w / 2 + 0.025, 0, HZ); g.add(hinge);
    const swing = new THREE.Group(); swing.position.z = -0.11; hinge.add(swing);
    const lw = w - 0.05, lh = h - 0.03;
    const faceMat = new THREE.MeshStandardMaterial({ roughness: 0.5 });
    const backMat = new THREE.MeshStandardMaterial({ map: this.doorFaceTex(door.domain, null, lw, lh), roughness: 0.5 });
    const leaf = shadowy(new THREE.Mesh(ext(new THREE.Shape(profile(look.kind, lw, lh)), 0.07, 0.02, 3, 40), [backMat, std(look.side, { roughness: 0.5 })]));
    leaf.position.set(lw / 2, 0, 0.02); swing.add(leaf);
    // the picture face is a separate plate on the front only, so the swung-out leaf never shows a mirrored picture
    const facePlate = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(profile(look.kind, lw, lh)), 40), faceMat);
    facePlate.position.set(lw / 2, 0, 0.111); facePlate.receiveShadow = true; swing.add(facePlate);
    const brass = std(0xffd34d, { metalness: 0.9, roughness: 0.25 });
    const rose = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.025, 32), brass)); rose.rotation.x = Math.PI / 2; rose.position.set(lw * 0.87, 0.98, 0.12); swing.add(rose);
    const lever = new THREE.Group(); lever.position.set(lw * 0.87, 0.98, 0.16); swing.add(lever);
    const bar = shadowy(new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.045, 0.045, 2, 0.02), brass)); bar.position.x = -0.08; lever.add(bar);
    // a building door shimmers: sparkles round the frame and a soft cyan ring ("almost ready")
    const sparkles = [[-w / 2 - 0.25, h * 0.55], [w / 2 + 0.28, h * 0.85], [w / 2 + 0.22, h * 0.3], [-w / 2 - 0.2, h]].map(([sx, sy], i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: twinkle, color: 0xcff6ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.position.set(sx, sy, 0.3); sp.scale.setScalar(0.3); g.add(sp); return { sp, ph: i * 1.7 };
    });
    const sg = new THREE.PlaneGeometry(2.6, 2.4); sg.translate(0, -1.2, 0);
    const spill = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: this.spillTex(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(1.6, 1.3, 0.6) }));
    spill.rotation.x = -Math.PI / 2; spill.position.set(0, 0.008, 0.02); g.add(spill);
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(doorState(door) === "building" ? 0x7ee8fa : 0xffcf6a).multiplyScalar(1.6), transparent: true, opacity: 0, depthWrite: false });
    const ring = new THREE.Mesh(ext(frameShape(look.kind, w + 0.5, h + 0.3, 0.07), 0.01, 0, 1, 40), ringMat); ring.position.set(0, 0, 0.2); g.add(ring);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, h + 0.9, 0.5), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    hit.position.set(0, (h + 0.9) / 2, 0.2); hit.userData.domain = door.domain; g.add(hit); this.hits.push(hit);
    const rig: DoorRig = { domain: door.domain, x, w, h, state: doorState(door), g, hinge, lever, faceMat, backMat, nicheMat, swing, press: 0, motes, spill, sparkles, ringMat, ring,
      ang: { x: 0, v: 0 }, isOpen: false, openT: -1, refuseT: -1, dim: 0 };
    // A locked door (all played, no new homework; DONE-01): a brass padlock on the leaf, never the "almost ready" shimmer.
    if (rig.state === "locked") this.addDoorLock(swing, lw);
    this.doors.push(rig);
    this.buildProps(rig, this.doors.length - 1, this.opts.doors.length);
    // The picture is an SVG drawn into the door face once it decodes.
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(doorArt(door.domain).replace("<svg ", '<svg width="512" height="512" '))}`;
    img.decode()
      .then(() => {
        if (this.disposed) return;
        faceMat.map = this.doorFaceTex(door.domain, img, lw, lh); faceMat.needsUpdate = true;
        if (door.domain === "japanese") { faceMat.emissiveMap = faceMat.map; faceMat.emissive.set(0xffffff); faceMat.emissiveIntensity = 0.04; lever.visible = rose.visible = false; }
      })
      .catch((error: unknown) => console.warn(` 🎮 [subject-door] [art] [decode-failed] domain=${door.domain}`, error));
  }

  private glyphTex(ch: string, bg: string): THREE.Texture {
    const size = 256, [c, x] = cnv(size); x.fillStyle = bg; x.beginPath(); x.roundRect(8, 8, size - 16, size - 16, 44); x.fill();
    x.fillStyle = "rgba(255,255,255,.28)"; x.beginPath(); x.roundRect(30, 22, size - 60, 30, 15); x.fill();
    x.fillStyle = "#fff"; x.font = `800 ${size * 0.66}px 'Arial Rounded MT Bold',system-ui,sans-serif`; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(ch, size / 2, size * 0.56); return this.tex(c);
  }

  private bob(obj: THREE.Object3D, amp: number, sp: number, ph: number, spin = 0): void {
    const y = obj.position.y;
    this.animators.push((t) => { if (this.opts.reducedMotion) return; obj.position.y = y + Math.sin(t * sp + ph) * amp; if (spin) obj.rotation.y = Math.sin(t * spin + ph) * 0.4; });
  }

  /** Themed props beside each frame, on the side away from the middle, so the middle stays clear for her companion. */
  private addDoorLock(swing: THREE.Group, lw: number): void {
    const brass = std(0xffd23f, { metalness: 0.85, roughness: 0.3 });
    const lock = new THREE.Group(); lock.position.set(lw / 2, 0.42, 0.2); swing.add(lock);
    lock.add(shadowy(new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.28, 0.1, 3, 0.04), brass)));
    const shackle = shadowy(new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.028, 12, 24, Math.PI), std(0xd8dbe4, { metalness: 0.9, roughness: 0.25 })));
    shackle.position.y = 0.14; lock.add(shackle);
  }

  private buildProps(door: DoorRig, index: number, count: number): void {
    const outward = index < count / 2 ? -1 : 1, edge = door.x + outward * (door.w / 2 + JT + 0.45);
    const left = edge, right = edge;
    const tile = (ch: string, color: number, size = 0.32) => {
      const grp = new THREE.Group(); grp.add(shadowy(new THREE.Mesh(new RoundedBoxGeometry(size, size, size * 0.3, 3, 0.04), std(color))));
      const f = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.92, size * 0.92), new THREE.MeshStandardMaterial({ map: this.glyphTex(ch, `#${new THREE.Color(color).getHexString()}`), transparent: true, roughness: 0.5 }));
      f.position.z = size * 0.15 + 0.012; grp.add(f); this.scene.add(grp); return grp;
    };
    if (door.domain === "japanese") {
      dressDoor({ scene: this.scene, g: door.g, tex: (c) => this.tex(c), bob: (o, a, s, p) => this.bob(o, a, s, p), x: door.x, w: door.w, h: door.h, out: outward });
    } else if (door.domain === "math") {
      ([["1", 0x4d9de0, 1.65], ["2", 0xff6b6b, 1.15], ["3", 0xffb020, 0.65]] as const).forEach(([c, col, y], i) => { const t = tile(c, col); t.position.set(left + (i % 2 ? 0.12 : -0.08), y, 0.35); t.rotation.z = (i - 1) * 0.12; this.bob(t, 0.05, 1.6, i, 1.1); });
      const sph = shadowy(new THREE.Mesh(new THREE.SphereGeometry(0.13, 32, 20), std(0x4d9de0, { roughness: 0.35 }))); sph.position.set(left - 0.05, 0.2, 0.85); this.scene.add(sph); this.bob(sph, 0.06, 1.3, 2);
      const pyr = shadowy(new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.26, 4), std(0xffc83d, { roughness: 0.4 }))); pyr.position.set(left + 0.05, 2.1, 0.5); this.scene.add(pyr); this.bob(pyr, 0.05, 1.5, 3, 0.8);
    } else if (door.domain === "spelling") {
      ([["C", 0xff6b6b, 0.17, 0.1], ["A", 0x4d9de0, 0.51, -0.12], ["T", 0x3cc47c, 0.85, 0.2]] as const).forEach(([c, col, y, r]) => {
        const b = tile(c, col, 0.34); b.position.set(left, y, 0.45); b.rotation.y = r;
      });
    } else if (door.domain === "reading") {
      const wood = std(0xb97c52);
      const shelf = shadowy(new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.045, 0.24, 2, 0.015), wood)); shelf.position.set(edge + outward * 0.1, 1.42, 0.12); this.scene.add(shelf);
      let bx = edge + outward * 0.1 - 0.28;
      ([[0xff6b6b, 0.3, 0.07], [0x4d9de0, 0.26, 0.06], [0xffc83d, 0.33, 0.08], [0x3cc47c, 0.24, 0.06]] as const).forEach(([col, hh, ww]) => {
        const bk = shadowy(new THREE.Mesh(new RoundedBoxGeometry(ww, hh, 0.19, 2, 0.012), std(col, { roughness: 0.6 }))); bk.position.set(bx + ww / 2, 1.445 + hh / 2, 0.13); this.scene.add(bk); bx += ww + 0.012;
      });
    } else if (door.domain === "facetime") {
      // Coins in the air beside it: what this door takes.
      const gold = std(0xffcf3a, { metalness: 0.7, roughness: 0.3, emissive: 0x8a5a00, emissiveIntensity: 0.25 });
      ([[0, 0.55, 0.16], [0.16, 1.05, 0.13], [-0.1, 1.5, 0.15]] as const).forEach(([dx, y, r], i) => {
        const coin = new THREE.Group(); coin.position.set(edge + dx, y, 0.45); this.scene.add(coin);
        const disc = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.04, 36), gold)); disc.rotation.x = Math.PI / 2; coin.add(disc);
        this.bob(coin, 0.06, 1.4, i * 2, 0.9);
      });
    } else {
      const stool = new THREE.Group(); stool.position.set(right, 0, 0.45); this.scene.add(stool);
      const seat = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 32), std(0xb97c52))); seat.position.y = 0.52; stool.add(seat);
      const flask = shadowy(new THREE.Mesh(new THREE.SphereGeometry(0.17, 32, 20), std(0x5fe08a, { emissive: 0x3fd070, emissiveIntensity: 0.7, roughness: 0.3 }))); flask.position.y = 0.72; stool.add(flask);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.22, 20), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, roughness: 0.05 })); neck.position.y = 0.95; stool.add(neck);
      const bubbles = [0, 1, 2, 3, 4].map((i) => { const b = new THREE.Mesh(new THREE.SphereGeometry(rand(0.014, 0.028), 12, 8), std(0xd9ffe6, { emissive: 0x9fffbf, emissiveIntensity: 0.9 })); stool.add(b); return { b, ph: i / 5, sp: rand(0.25, 0.4) }; });
      this.animators.push((t) => { for (const u of bubbles) { const k = this.opts.reducedMotion ? u.ph : (t * u.sp + u.ph) % 1; u.b.position.set(Math.sin(k * 12 + u.ph * 9) * 0.012, 0.8 + k * 0.5, 0); } });
    }
  }

  /** The grand door with its lock and one gem per section of her one bar, and the surprise room behind it (approved mock). */
  private buildGrand(grand: HallwayGrand): void {
    const g = new THREE.Group(); this.scene.add(g);
    const goldMat = std(0xe0ad2a, { metalness: 1, roughness: 0.28, emissive: 0x7a4f00, emissiveIntensity: 0.15 });
    const jamb = shadowy(new THREE.Mesh(ext(frameShape("round", GW, GH, GT), 0.2, 0.04, 4, 64), goldMat)); jamb.position.z = -0.06; g.add(jamb);
    g.add(shadowy(new THREE.Mesh(ext(frameShape("round", GW + 2 * GT, GH + GT, 0.08), 0.06, 0.02, 2, 64), std(0x5a3399, { roughness: 0.5 }))));
    const cy = GH - GW / 2;
    const leafShape = (inset: number) => {
      const r = GW / 2 - inset, in2 = 0.008 + inset * 0.45, shape = new THREE.Shape();
      const yTop = cy + Math.sqrt(r * r - in2 * in2), a0 = Math.atan2(yTop - cy, -in2);
      shape.moveTo(-GW / 2 + inset, inset); shape.lineTo(-in2, inset); shape.lineTo(-in2, yTop); shape.absarc(0, cy, r, a0, Math.PI, false); shape.lineTo(-GW / 2 + inset, inset); return shape;
    };
    const purple = std(0x6b3fc9, { roughness: 0.42 }), border = std(0xf2c440, { metalness: 0.9, roughness: 0.3 });
    const borderGeo = ext(leafShape(0), 0.06, 0.02, 3, 64), innerGeo = ext(leafShape(0.09), 0.03, 0.02, 3, 64), decoStar = ext(starShape(0.075, 0.034), 0.015, 0.008, 2, 4);
    const leaves = [1, -1].map((side) => {
      const hinge = new THREE.Group(); hinge.position.set(-side * GW / 2, 0, -0.04); g.add(hinge);
      const inner = new THREE.Group(); inner.position.x = side * GW / 2; inner.scale.x = side; hinge.add(inner);
      inner.add(shadowy(new THREE.Mesh(borderGeo, border)));
      const panel = shadowy(new THREE.Mesh(innerGeo, purple)); panel.position.z = 0.04; inner.add(panel);
      [[-0.62, 2.4], [-0.35, 1.5], [-0.75, 0.75], [-0.4, 2.85]].forEach(([x, y]) => { const st = new THREE.Mesh(decoStar, border); st.position.set(x, y, 0.095); inner.add(st); });
      const handle = shadowy(new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.018, 12, 32), border)); handle.position.set(-0.14, 1.05, 0.12); inner.add(handle);
      return { hinge, side, ang: { x: 0, v: 0 } };
    });
    const leak = new THREE.Mesh(new THREE.PlaneGeometry(GW * 0.9, 0.5), new THREE.MeshBasicMaterial({ map: this.glow, color: 0xfff3a0, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    leak.rotation.x = -Math.PI / 2; leak.position.set(0, 0.01, 0.15); g.add(leak);
    const lock = new THREE.Group(); lock.position.set(0, 1.42, 0.16); g.add(lock);
    lock.add(shadowy(new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.38, 0.14, 4, 0.07), std(0xffd23f, { metalness: 0.85, roughness: 0.25 }))));
    const keyhole = std(0x5a3a00);
    const kh = new THREE.Mesh(new THREE.CircleGeometry(0.045, 32), keyhole); kh.position.set(0, 0.02, 0.071); lock.add(kh);
    const kh2 = new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.1, 0.01, 2, 0.015), keyhole); kh2.position.set(0, -0.04, 0.07); lock.add(kh2);
    const shackle = new THREE.Group(); lock.add(shackle);
    const silver = std(0xd8dbe4, { metalness: 1, roughness: 0.2 });
    const arc = shadowy(new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 16, 48, Math.PI), silver)); arc.position.y = 0.28; shackle.add(arc);
    [-0.14, 0.14].forEach((x) => { const leg = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 16), silver)); leg.position.set(x, 0.22, 0); shackle.add(leg); });
    // One gem per section of her one bar, round the arch.
    const gems: Grand["gems"] = {};
    grand.gems.forEach((domain, k) => {
      const n = grand.gems.length, a = THREE.MathUtils.degToRad(n > 1 ? 152 - (k * 124) / (n - 1) : 90), R = 1.66;
      const gg = new THREE.Group(); gg.position.set(Math.cos(a) * R, cy + Math.sin(a) * R, 0.1); g.add(gg);
      const ringMat = std(0x8a6a3a, { metalness: 0.6, roughness: 0.4, emissive: 0xffb000, emissiveIntensity: 0 });
      gg.add(shadowy(new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.045, 20, 64), ringMat), true, false));
      const back = new THREE.Mesh(new THREE.CircleGeometry(0.24, 64), std(0x3a2370)); back.position.z = -0.02; gg.add(back);
      const discMat = new THREE.MeshStandardMaterial({ color: 0x4a3d66, roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0 });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.205, 64), discMat); disc.position.z = 0.01; gg.add(disc);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffa020, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.setScalar(1.15); halo.position.z = -0.05; gg.add(halo);
      const on = grand.full.includes(domain) ? 1 : 0; // a gem is its bar section (REPS-01), not today's arch
      gems[domain] = { gg, ringMat, discMat, halo, on, onT: on, pop: -1 };
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(doorArt(domain).replace("<svg ", '<svg width="512" height="512" '))}`;
      img.decode().then(() => { if (this.disposed) return; const t = this.discTex(img); discMat.map = t; discMat.emissiveMap = t; discMat.needsUpdate = true; })
        .catch((error: unknown) => console.warn(` 🎮 [subject-door] [gem] [decode-failed] domain=${domain}`, error));
    });
    // The surprise room: narrower than the gap to the side doorways.
    const room = new THREE.Group(); this.scene.add(room);
    const roomMat = new THREE.ShaderMaterial({ side: THREE.BackSide,
      vertexShader: "varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }",
      fragmentShader: `varying vec3 vW; void main(){ float d=length((vW-vec3(0.,.9,-7.6))*vec3(1.4,1.1,.55))/5.;
        vec3 c=mix(vec3(1.,.96,.78),vec3(1.,.70,.85),smoothstep(0.,.3,d)); c=mix(c,vec3(.60,.42,.88),smoothstep(.3,.65,d)); c=mix(c,vec3(.29,.18,.56),smoothstep(.65,1.,d));
        gl_FragColor=vec4(pow(c,vec3(2.2)),1.); }` });
    const box = new THREE.Mesh(new THREE.BoxGeometry(ROOM_HW * 2, 4.8, 7.8), roomMat); box.position.set(0, 2.4, -3.92); room.add(box);
    const raysMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, k: { value: 0.4 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform float t,k; varying vec2 vUv; void main(){ vec2 p=vUv-vec2(.5,.22); float a=atan(p.y,p.x)+t*.12; float r=length(p);
        float s=smoothstep(.0,.08,abs(fract(a*18./6.2832)-.5)-.18); float f=(1.-s)*smoothstep(1.1,.05,r)*k; gl_FragColor=vec4(vec3(1.,.97,.85)*f,f); }` });
    const rays = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_HW * 2 - 0.05, 4.7), raysMat); rays.position.set(0, 2.35, -7.75); room.add(rays);
    ["#7ee8fa", "#8fe388", "#ffe066", "#ffab5e", "#ff6f91"].forEach((c, i) => {
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.3 + i * 0.11, 0.055, 12, 96, Math.PI), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85 }));
      band.position.set(0, 0.9, -7.7); room.add(band);
    });
    const rfloor = new THREE.Mesh(new THREE.CircleGeometry(1.8, 64), std(0xffb3d9, { roughness: 0.9 })); rfloor.rotation.x = -Math.PI / 2; rfloor.position.set(0, 0.01, -3.9); rfloor.receiveShadow = true; room.add(rfloor);
    const gift = new THREE.Group(); gift.position.set(0, 0, -3.7); gift.scale.setScalar(1.05); room.add(gift);
    const giftPurple = std(0x7b4fd6, { roughness: 0.45 }), ribbon = std(0xffd23f, { roughness: 0.35, metalness: 0.3 });
    const body = shadowy(new THREE.Mesh(new RoundedBoxGeometry(1.2, 0.95, 1.2, 4, 0.06), giftPurple)); body.position.y = 0.475; gift.add(body);
    const rb1 = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.96, 1.22, 2, 0.02), ribbon); rb1.position.y = 0.475; gift.add(rb1);
    const rb2 = new THREE.Mesh(new RoundedBoxGeometry(1.22, 0.96, 0.2, 2, 0.02), ribbon); rb2.position.y = 0.475; gift.add(rb2);
    const q = new THREE.Mesh(new THREE.CircleGeometry(0.2, 48), new THREE.MeshStandardMaterial({ map: this.questionTex(), roughness: 0.5 })); q.position.set(0, 0.5, 0.615); gift.add(q);
    const lidPivot = new THREE.Group(); lidPivot.position.set(0, 0.95, -0.66); gift.add(lidPivot);
    const lid = shadowy(new THREE.Mesh(new RoundedBoxGeometry(1.34, 0.26, 1.34, 4, 0.06), std(0x9466ea, { roughness: 0.45 }))); lid.position.set(0, 0.12, 0.66); lidPivot.add(lid);
    const lb1 = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.27, 1.36, 2, 0.02), ribbon); lb1.position.copy(lid.position); lidPivot.add(lb1);
    const lb2 = new THREE.Mesh(new RoundedBoxGeometry(1.36, 0.27, 0.22, 2, 0.02), ribbon); lb2.position.copy(lid.position); lidPivot.add(lb2);
    [-1, 1].forEach((sd) => { const loop = shadowy(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 12, 32), ribbon)); loop.position.set(sd * 0.17, 0.4, 0.66); loop.rotation.set(0, 0, sd * 0.5); loop.scale.set(1, 0.75, 1); lidPivot.add(loop); });
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 14), ribbon); knot.position.set(0, 0.33, 0.66); lidPivot.add(knot);
    const prize = new THREE.Group(); prize.visible = false; prize.position.set(0, 0.35, 0); prize.scale.setScalar(0.3); gift.add(prize);
    const prizeGeo = ext(starShape(0.55, 0.27), 0.16, 0.05, 4, 4); prizeGeo.center();
    prize.add(shadowy(new THREE.Mesh(prizeGeo, std(0xffd23f, { emissive: 0xffa800, emissiveIntensity: 0.35, metalness: 0.2, roughness: 0.35 }))));
    const dark = std(0x3a2b55, { roughness: 0.3 });
    [-0.11, 0.11].forEach((x) => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), dark); eye.scale.set(1, 1.45, 0.5); eye.position.set(x, 0.02, 0.135); prize.add(eye);
      const cheek = new THREE.Mesh(new THREE.CircleGeometry(0.045, 24), new THREE.MeshBasicMaterial({ color: 0xff9fb0, transparent: true, opacity: 0.8 })); cheek.position.set(x * 1.75, -0.07, 0.132); prize.add(cheek);
    });
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.016, 8, 24, Math.PI), std(0xa2475a)); smile.rotation.z = Math.PI; smile.position.set(0, -0.06, 0.135); prize.add(smile);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(GW + 0.6, GH + 0.6, 0.5), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    hit.position.set(0, (GH + 0.6) / 2, 0.2); hit.userData.grand = true; g.add(hit); this.hits.push(hit);
    this.grand = { g, leaves, lock, shackle, gems, leak, raysMat, gift, lidPivot, prize, lockT: -1, lockGone: false, open: false, ajar: 0, wiggleT: -1, giftT: -1 };
    // Her chains (doorChains.ts): a link for each right answer still needed. An open door has none.
    if (!grand.open && grand.chains?.length) {
      this.chains = new DoorChainLinks(g, grand.chains, { burst: (at, color, count, speed, life) => this.burst(at, color, count, speed, life), clink: (step) => this.sfx.clink(step), chainFall: () => { this.sfx.chainFall(); this.cheer(); } });
    }
    // A battle waits: no lock, the doors stand ajar with the light coming through, and her tap opens them.
    if (grand.ready && !grand.open) { this.grand.lockGone = true; lock.visible = false; this.grand.ajar = 0.32; }
    // Already opened today: the room stands open, the present open, no ceremony.
    if (grand.open) { this.grand.lockGone = true; lock.visible = false; this.grand.open = true; this.grand.giftT = 3; leaves.forEach((leaf) => { leaf.ang.x = 1.5; }); this.finale = true; }
  }

  private buildShell(): void {
    const pts = [new THREE.Vector2(-WALL_W / 2, 0)];
    const openings = [...this.doors.map((door) => ({ kind: DOOR_LOOK[door.domain].kind, x: door.x, w: door.w, h: door.h, t: JT })), ...(this.grand ? [{ kind: "round" as DoorKind, x: 0, w: GW, h: GH, t: GT }] : [])].sort((a, b) => a.x - b.x);
    for (const opening of openings) for (const p of profile(opening.kind, opening.w, opening.h, 24)) pts.push(new THREE.Vector2(p.x + opening.x, p.y));
    pts.push(new THREE.Vector2(WALL_W / 2, 0), new THREE.Vector2(WALL_W / 2, WALL_H), new THREE.Vector2(-WALL_W / 2, WALL_H));
    const [wc, wx] = cnv(512);
    for (let i = 0; i < 8; i++) { wx.fillStyle = "#fff3dc"; wx.fillRect(i * 64, 0, 64, 512); wx.fillStyle = "#ffe7bd"; wx.fillRect(i * 64, 0, 28, 512); }
    const wallTex = this.tex(wc); wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(1 / 2.56, 1 / 2.56);
    const wall = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92 }));
    wall.receiveShadow = true; this.scene.add(wall);
    const wainM = std(0xf3cfa0, { roughness: 0.75 }), trimM = std(0xc98352);
    const segs: Array<[number, number]> = []; let x0 = -WALL_W / 2;
    for (const opening of openings) { segs.push([x0, opening.x - opening.w / 2 - opening.t]); x0 = opening.x + opening.w / 2 + opening.t; }
    segs.push([x0, WALL_W / 2]);
    for (const [a, b] of segs) {
      const w = b - a, cx = (a + b) / 2; if (w < 0.05) continue;
      const wain = new THREE.Mesh(new THREE.BoxGeometry(w, 0.95, 0.03), wainM); wain.position.set(cx, 0.475, 0.015); this.scene.add(wain);
      const rail = shadowy(new THREE.Mesh(new RoundedBoxGeometry(w, 0.07, 0.07, 2, 0.025), trimM)); rail.position.set(cx, 0.97, 0.04); this.scene.add(rail);
      const base = shadowy(new THREE.Mesh(new RoundedBoxGeometry(w, 0.2, 0.06, 2, 0.02), trimM)); base.position.set(cx, 0.1, 0.045); this.scene.add(base);
    }
    const crown = new THREE.Mesh(new RoundedBoxGeometry(WALL_W, 0.18, 0.14, 2, 0.04), trimM); crown.position.set(0, WALL_H - 0.09, 0.07); this.scene.add(crown);
    const [fc, fx] = cnv(512); const tones = ["#e2a96d", "#d99d61", "#e6b077", "#dba366", "#d4975a"];
    fx.fillStyle = tones[0]; fx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { fx.fillStyle = tones[(i * 3 + j) % tones.length]; fx.fillRect(i * 64, j * 128 + (i % 2) * 40, 64, 128); fx.fillStyle = "rgba(120,62,24,.5)"; fx.fillRect(i * 64, j * 128 + (i % 2) * 40, 64, 2); fx.fillRect(i * 64, 0, 2, 512); }
    const floorTex = this.tex(fc); floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(60 / 3.2, 70 / 3.2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 70), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.5 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 35); floor.receiveShadow = true; this.scene.add(floor);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(60, 70), std(0xf6e2c4, { roughness: 1 })); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, WALL_H, 35); this.scene.add(ceil);
    // fairy lights along the top of the wall
    const span = Math.max(...this.doors.map((door) => Math.abs(door.x))) + 4, n = 48, Y = 5.15;
    const curvePts: THREE.Vector3[] = [];
    for (let k = 0; k <= 120; k++) { const u = k / 120, xx = -span + 2 * span * u, seg = (u * 6) % 1; curvePts.push(new V3(xx, Y - 0.35 * 4 * seg * (1 - seg), 0.22)); }
    const curve = new THREE.CatmullRomCurve3(curvePts);
    this.scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 400, 0.008, 6), std(0x3a2a40)));
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    const cols = [0xffe066, 0x7ee8fa, 0xff8fb8, 0x8fe388].map((c) => new THREE.Color(c)), m = new THREE.Matrix4(), ph: number[] = [];
    for (let i = 0; i < n; i++) { const p = curve.getPointAt((i + 0.5) / n); m.makeTranslation(p.x, p.y - 0.06, p.z); bulbs.setMatrixAt(i, m); bulbs.setColorAt(i, cols[i % 4]); ph.push(rand(0, 6.28)); }
    this.scene.add(bulbs); const c = new THREE.Color();
    this.animators.push((t) => { for (let i = 0; i < n; i++) { const k = this.opts.reducedMotion ? 2.2 : 1.7 + 0.8 * Math.sin(t * 2.2 + ph[i]); bulbs.setColorAt(i, c.copy(cols[i % 4]).multiplyScalar(k)); } if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true; });
  }

  private buildLights(): void {
    const sky = new THREE.HemisphereLight(0xfff2e0, 0x8a5a3a, 0.75); this.scene.add(sky);
    const key = new THREE.DirectionalLight(0xfff0dc, 1.7);
    key.position.set(4.5, 8, 10); key.target.position.set(0, 1, 0); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 5; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, { left: -9, right: 9, top: 7, bottom: -4, near: 2, far: 30 });
    this.scene.add(key, key.target);
    const fill = new THREE.DirectionalLight(0xffd9f0, 0.55); fill.position.set(-6, 4, 6); this.scene.add(fill);
    this.lights = [sky, key, fill].map((light) => ({ light, full: light.intensity }));
    // The light that falls out of an opening door onto the floor and her companion; always in the scene, so opening a
    // door never rebuilds a shader.
    this.light = new THREE.PointLight(0xffd08a, 0, 7, 1.4); this.scene.add(this.light);
  }

  private resize(): void {
    this.viewW = Math.max(1, this.host.clientWidth); this.viewH = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(this.viewW, this.viewH, false); this.composer.setSize(this.viewW, this.viewH);
    const pr = this.renderer.getPixelRatio(); this.bloom.setSize(this.viewW * pr, this.viewH * pr);
    this.camera.aspect = this.viewW / this.viewH;
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const halfWidth = Math.max(4.6, Math.max(...this.doors.map((door) => Math.abs(door.x) + door.w / 2)) + 1.3); // doors and their props in view
    const d = Math.max(halfWidth / (t * this.camera.aspect), 2.7 / t);
    this.camHome.pos.set(0, 1.95, d); this.camHome.look.set(0, 2.05, 0);
    this.camera.updateProjectionMatrix();
    this.opts.onDoorPlaces?.(Object.fromEntries(this.doors.map((door) => [door.domain, Math.round(500 + 500 * door.x / (d * t * this.camera.aspect)) / 10])));
    this.placeCompanionSpot();
  }

  /** She stands in the middle gap of the hallway (no props there), a few steps in front of the wall. */
  private placeCompanionSpot(): void {
    const sorted = [...this.doors].sort((a, b) => a.x - b.x), mid = Math.floor(sorted.length / 2);
    // With a grand door she stands just in front of it, a little to one side (approved mock), so the door stays in view.
    const x = this.grand ? -0.85 : sorted.length % 2 === 0 ? 0 : (sorted[mid].x + (sorted[mid + 1]?.x ?? sorted[mid].x + SPACING)) / 2;
    this.companionPos.set(x, 0, Math.max(1.6, this.camHome.pos.z - 7.7));
    this.companion?.vrm.scene.position.copy(this.companionPos);
  }

  private async loadCompanion(url: string): Promise<void> {
    const chosen = await (this.opts.resolveLook?.() ?? Promise.resolve(null))
      .catch((error: unknown) => { console.warn(" 🎮 [subject-door] [companion] [look-unavailable] drawing=own-model", error); return null; });
    const modelUrl = chosen?.modelUrl || url, look = chosen?.look;
    const vrm = await loadCompanionVrm(modelUrl.startsWith("http") || modelUrl.startsWith("/") ? modelUrl : `/${modelUrl}`, { webgpu: false });
    if (this.disposed) { VRMUtils.deepDispose(vrm.scene); return; }
    if (look && look.outfitId !== "none") captureXwearAvatarBindPose(vrm.scene);
    // Dressed before she enters the hallway, so the outfit never lands on her in view (SES-1209-02); a hung outfit
    // download shows her in her own clothes after a few seconds.
    if (look) await dressWithin((isCancelled) => dressCompanionVrm(vrm, look, modelUrl, isCancelled, "subject-hallway"), () => this.disposed, "subject-hallway");
    if (this.disposed) { VRMUtils.deepDispose(vrm.scene); return; }
    vrm.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = true; mesh.frustumCulled = false; } });
    vrm.scene.position.copy(this.companionPos);
    const mixer = new THREE.AnimationMixer(vrm.scene);
    const companion: Companion = { vrm, mixer, actions: {}, current: "idle_stand", happy: 1, blinkAt: 2, lookYaw: 0, bodyYaw: 0 };
    this.companion = companion;
    mixer.addEventListener("finished", (ev) => { if (ev.action !== companion.actions.idle_stand) this.play("idle_stand", 0.45); });
    await Promise.all(ANIMS.map(async (name) => {
      try {
        const root = await loadMixamoFbxRoot(`/animations/${name}.fbx`);
        const raw = root.animations.find((clip) => clip.tracks.length > 0);
        const clip = raw ? retargetMixamoClipToVrm(raw, root, vrm) : null;
        if (clip && !this.disposed) { clip.name = name; companion.actions[name] = mixer.clipAction(clip); }
      } catch (error) { console.warn(` 🎮 [subject-door] [companion] [animation-failed] name=${name}`, error); }
    }));
    if (this.disposed) return;
    companion.actions.idle_stand?.play();
    this.play(this.phase === "hall" ? "wave" : "idle_stand", 0.3);
    this.scene.add(vrm.scene); // shown only once her clips are posing her, never in the raw bind pose
    console.log(` 🎮 [subject-door] [companion] [visible] clips=${Object.keys(companion.actions).length}`);
    console.log(" 🎮 [subject-door] [companion] [loaded]");
  }

  private play(name: AnimName, fade = 0.3): void {
    const c = this.companion; if (!c) return;
    const next = c.actions[name], prev = c.actions[c.current]; if (!next) return;
    next.reset(); next.setLoop(name === "idle_stand" || name === "talking" ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); next.clampWhenFinished = true;
    next.play(); if (prev && prev !== next) prev.crossFadeTo(next, fade, false); c.current = name;
  }

  // ---------------------------------------------------------------- pointer
  private pick(e: PointerEvent): DoorDomain | "grand" | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.intersectObjects(this.hits, false)[0];
    return hit ? (hit.object.userData.grand ? "grand" : hit.object.userData.domain as DoorDomain) : null;
  }
  private readonly onPointerDown = (e: PointerEvent) => {
    this.sfx.init(); this.downAt = [e.clientX, e.clientY];
    const picked = this.phase === "hall" ? this.pick(e) : null;
    if (picked && picked !== "grand") this.opts.onDoorPress(picked);
  };
  private readonly onPointerCancel = () => { this.downAt = null; this.opts.onDoorPress(null); };
  private readonly onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || this.phase !== "hall") return;
    const picked = this.pick(e);
    this.hover = picked === "grand" ? null : picked; this.renderer.domElement.style.cursor = picked ? "pointer" : "default";
  };
  private readonly onPointerUp = (e: PointerEvent) => {
    const down = this.downAt; this.downAt = null;
    const domain = down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) <= 12 && this.phase === "hall" ? this.pick(e) : null;
    if (!domain) { this.opts.onDoorPress(null); return; }
    // The grand door is locked until today's surprise: a tap rattles the lock.
    if (domain === "grand") {
      if (this.grand && !this.grand.open && !this.grand.lockGone) { if (!this.opts.reducedMotion) { this.grand.wiggleT = 0; this.sfx.rattle(); if (this.companion) this.companion.happy = 0.6; } }
      this.opts.onGrandTap?.();
      return;
    }
    this.opts.onDoorTap(domain);
  };

  // ---------------------------------------------------------------- motion
  private setFov(fov: number): void { if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); } }

  /** The way through this door: the doorway's edges have just left the screen where it ends. */
  private setWay(domain: DoorDomain): void {
    const door = this.doors.find((candidate) => candidate.domain === domain)!;
    const tan = Math.tan(THREE.MathUtils.degToRad((FOV + FOV_IN) / 2)), y = 1.25;
    const z = JAMB_BACK + 0.97 * Math.min((door.w / 2 - 0.03) / (tan * this.camera.aspect), Math.min(y, door.h - y - 0.3) / tan);
    this.P1.set(door.x, 1.35, 3.4); this.P2.set(door.x, y, z); this.L2.set(door.x, y, z - 5); this.view.set(door.x, y, z - VIEW_DEPTH);
  }

  /** One curve from her place in the hallway, in front of the door, to the board. */
  private placeCamera(q: number): void {
    this.along = q; const r = 1 - q;
    this.camera.position.copy(this.P0).multiplyScalar(r * r).addScaledVector(this.P1, 2 * r * q).addScaledVector(this.P2, q * q);
    this.camLook.lerpVectors(this.L0, this.L2, 1 - r * r * r); // she looks at the door before she gets there
    this.setFov(FOV + FOV_IN * q * q);
  }

  /** Her board stands a little behind the doorway, so it slides and grows as she comes closer, and fills the screen at the end. */
  private placeDoorView(): void {
    if (this.opts.reducedMotion) return; // nothing moves: the gate crossfades
    this.camera.updateMatrixWorld();
    const at = this.tmp.copy(this.view).applyMatrix4(this.camera.matrixWorldInverse), far = -at.z;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), half = this.viewH / 2;
    const x = at.x / (far * tan), y = at.y / (far * tan), aspect = this.camera.aspect; // in half-screens
    let size = (VIEW_DEPTH * Math.tan(THREE.MathUtils.degToRad((FOV + FOV_IN) / 2))) / (far * tan);
    // The doorway is taller than her screen is wide: the picture always reaches every edge of it she can see.
    const door = this.doors.find((candidate) => candidate.domain === this.chosen);
    for (const corner of door ? [[-1, 0], [1, 0], [-1, 1], [1, 1]] : []) {
      const p = this.tmp.set(door!.x + corner[0] * door!.w / 2, corner[1] * door!.h, JAMB_BACK).applyMatrix4(this.camera.matrixWorldInverse), d = Math.max(0.05, -p.z) * tan;
      size = Math.max(size, Math.abs(THREE.MathUtils.clamp(p.y / d, -1, 1) - y), Math.abs(THREE.MathUtils.clamp(p.x / d, -aspect, aspect) - x) / aspect);
    }
    this.opts.placeView(x * half, -y * half, size);
  }

  private finishTrip(): void {
    this.phase = "done"; this.opts.placeView(0, 0, 1);
  }

  /** Home from a board: start inside that doorway and glide back to the hallway; the door swings shut. */
  private startBack(domain: DoorDomain): void {
    const door = this.doors.find((candidate) => candidate.domain === domain)!;
    this.setWay(domain); this.chosen = domain; this.P0.copy(this.camHome.pos); this.L0.copy(this.camHome.look);
    door.isOpen = true; door.openT = 9; door.ang.x = OPEN; this.dim = 1;
    this.phase = "back"; this.phaseT = 0; this.backFrom = 1; this.placeCamera(1);
  }

  private spring(o: { x: number; v: number }, target: number, dt: number, k: number, c: number): void {
    if (this.opts.reducedMotion) { o.x = target; o.v = 0; return; }
    o.v += (k * (target - o.x) - c * o.v) * dt; o.x += o.v * dt;
  }

  private readonly frame = () => {
    if (this.disposed) return;
    const now = performance.now() / 1000, raw = now - this.last, dt = Math.min(raw, 0.05), rdt = Math.min(raw, 0.25); this.last = now;
    this.frames += 1;
    if (this.frames === 3) { this.opts.onReady(); if (this.phase === "hall") this.opts.onSettled(); } // shaders are built and the picture is up
    const RM = this.opts.reducedMotion;
    this.animators.forEach((animate) => animate(now));
    // The hallway's lights go down as the door opens, so the way in is the brightest thing she sees.
    this.dim += ((this.phase === "trip" || this.phase === "done" ? 1 : 0) - this.dim) * (RM ? 1 : Math.min(1, rdt * 4));
    this.lights.forEach(({ light, full }) => { light.intensity = full * (1 - 0.8 * this.dim); });
    this.scene.environmentIntensity = 0.3 * (1 - 0.85 * this.dim);
    for (const d of this.doors) {
      let jig = 0, k = 120, c = 15, target = this.hover === d.domain && this.phase === "hall" && d.state === "ready" ? 0.3 : 0;
      if (d.isOpen && d.openT >= 0) {
        const t = (d.openT += rdt);
        target = t >= 0.1 || RM ? OPEN : -0.06; k = 30; c = 7.4; // it gives inward a touch, then swings with weight and settles
      }
      d.press += ((this.pressed === d.domain ? 1 : 0) - d.press) * (RM ? 1 : Math.min(1, rdt * 20));
      d.swing.position.z = -0.11 - 0.05 * d.press;
      d.lever.rotation.z = RM ? 0 : 0.65 * Math.max(d.press, d.isOpen ? 1 - clamp01((d.openT - 0.25) / 0.25) : 0);
      if (d.refuseT >= 0) { d.refuseT += rdt; if (!RM) jig = Math.sin(d.refuseT * 50) * 0.04 * (1 - d.refuseT / 0.5); if (d.refuseT > 0.5) d.refuseT = -1; }
      for (let r = rdt, n = 0; r > 1e-6 && n < 16; r -= 1 / 60, n++) this.spring(d.ang, target, Math.min(r, 1 / 60), k, c); // bounded substeps (Law 2)
      d.hinge.rotation.y = -(Math.max(-0.06, d.ang.x) + jig); // negative = outward, toward her
      const wide = clamp01(d.ang.x / OPEN);
      if (this.shutting === d.domain && wide < 0.04) { this.shutting = null; this.opts.onShut(); }
      d.spill.material.opacity = Math.max(0.85 * wide, 0.4 * d.press);
      d.nicheMat.uniforms.open.value = d.isOpen || wide > 0.02 ? Math.max(0.001, 1 - clamp01((this.along - 0.5) / 0.4)) : 0;
      d.motes.forEach((m) => {
        m.out = wide > 0.15 ? (m.out + rdt * m.speed) % 3 : 0; // they keep drifting out for as long as she waits
        m.sp.position.set(m.sp.position.x, m.y + (RM ? 0 : Math.sin(now * 1.2 + m.ph) * 0.1) + m.out * 0.12, m.z + m.out);
        m.sp.material.opacity = wide * (0.55 + 0.35 * Math.sin(now * 2 + m.ph)) * clamp01(3 - m.out) * clamp01(m.out * 3)
          * clamp01((m.sp.getWorldPosition(this.tmp2).distanceTo(this.camera.position) - 0.6) / 0.8); // never a big star against her eye
      });
      if (d.domain === this.chosen) this.light.intensity = (2.4 + 2.1 * this.dim) * wide * (1 - clamp01((this.along - 0.4) / 0.4));
      // a building door: dimmer face, cyan shimmer and sparkles; a locked door: greyer face, no shimmer
      const building = d.state === "building", locked = d.state === "locked";
      d.dim += (((this.chosen && this.chosen !== d.domain && this.phase === "trip") || building || locked ? 1 : 0) - d.dim) * Math.min(1, dt * 6);
      d.faceMat.color.setRGB(1, 1, 1).lerp(this.tmpColor.setRGB(0.55, 0.55, 0.56), d.dim * (locked ? 0.8 : building ? 0.6 : 0.45)); d.backMat.color.copy(d.faceMat.color);
      d.sparkles.forEach(({ sp, ph }) => { const tw = RM ? 0.8 : 0.5 + 0.5 * Math.sin(now * 3.2 + ph); sp.material.opacity = building ? 0.8 * tw : 0; sp.scale.setScalar(building ? 0.18 + 0.22 * tw : 0.001); sp.material.rotation = RM ? 0 : now * 0.8 + ph; });
      if (building) { const q = RM ? 0.5 : (now * 0.6 + d.x) % 1; d.ring.scale.set(0.95 + 0.17 * q, 0.95 + 0.12 * q, 1); d.ringMat.opacity = RM ? 0.5 : 0.7 * (1 - q); }
      else { d.ring.scale.set((d.w + 2 * JT + 0.1) / (d.w + 0.5), (d.h + JT + 0.05) / (d.h + 0.3), 1); d.ringMat.opacity = d.press * (RM ? 0.8 : 0.65 + 0.2 * Math.sin(now * 7)); }
    }
    this.updateGrand(now, dt);
    this.updateEffects(now, dt);
    this.updateCamera(now, dt, rdt);
    this.updateCompanion(now, dt);
    this.composer.render();
  };
  private readonly tmpColor = new THREE.Color();

  private updateGrand(now: number, dt: number): void {
    const grand = this.grand; if (!grand) return;
    this.chains?.update(dt);
    const RM = this.opts.reducedMotion;
    for (const gem of Object.values(grand.gems)) {
      if (!gem) continue;
      gem.on += (gem.onT - gem.on) * (RM ? 1 : Math.min(1, dt * 4));
      gem.discMat.color.setHex(0x4a3d66).lerp(this.tmpColor.setHex(0xffffff), gem.on); gem.discMat.emissiveIntensity = 0.12 * gem.on;
      gem.ringMat.color.setHex(0x8a6a3a).lerp(this.tmpColor.setHex(0xffd23f), gem.on); gem.ringMat.emissiveIntensity = 0.5 * gem.on;
      gem.halo.material.opacity = gem.on * (RM ? 0.3 : 0.25 + 0.08 * Math.sin(now * 2.4));
      if (gem.pop >= 0) { gem.pop += dt / 0.8; const p = clamp01(gem.pop); gem.gg.scale.setScalar(RM ? 1 : 1 + Math.sin(Math.PI * p) * 0.45); if (gem.pop >= 1) { gem.pop = -1; gem.gg.scale.setScalar(1); } }
    }
    grand.leak.material.opacity = this.finale ? 0 : (0.45 + (RM ? 0 : 0.2 * Math.sin(now * 2.6))) * (1 - 0.8 * this.dim);
    if (grand.wiggleT >= 0) { grand.wiggleT += dt; grand.lock.rotation.z = Math.sin(grand.wiggleT * 30) * 0.12 * (1 - grand.wiggleT / 0.5); if (grand.wiggleT > 0.5) { grand.wiggleT = -1; grand.lock.rotation.z = 0; } }
    if (grand.lockT >= 0 && !grand.lockGone) {
      grand.lockT += dt; const t = grand.lockT;
      if (t < 0.6) { grand.lock.rotation.z = Math.sin(t * 38) * 0.16; grand.lock.position.x = Math.sin(t * 45) * 0.02; }
      else {
        const q = clamp01((t - 0.6) / 0.8); grand.shackle.position.y = Math.min(1, q * 4) * 0.08;
        grand.lock.position.set(q * 0.5, 1.42 + q * q * 3.4, 0.16 + q * 1.2); grand.lock.rotation.set(q * 2, q * 3, 0.5 * q); grand.lock.scale.setScalar(1 - q * 0.5);
        if (q >= 1) { grand.lockGone = true; grand.lock.visible = false; }
      }
    }
    for (const leaf of grand.leaves) { for (let r = dt, n = 0; r > 1e-6 && n < 16; r -= 1 / 60, n++) this.spring(leaf.ang, grand.open ? 1.5 : grand.ajar, Math.min(r, 1 / 60), 26, 9); leaf.hinge.rotation.y = leaf.side * leaf.ang.x; }
    grand.raysMat.uniforms.t.value = RM ? 0 : now; grand.raysMat.uniforms.k.value = 0.35 + (grand.open || grand.ajar ? 0.25 : 0);
    if (grand.giftT >= 0) {
      grand.giftT += dt; const t = grand.giftT;
      grand.gift.rotation.z = t < 1.0 && !RM ? Math.sin(t * 24) * 0.06 * (1 - t) : 0;
      const lk = RM ? 1 : clamp01((t - 1.0) / 0.5); grand.lidPivot.rotation.x = -1.9 * easeOutBack(lk);
      const pk = RM ? 1 : clamp01((t - 1.15) / 0.9); grand.prize.visible = pk > 0;
      grand.prize.position.y = 0.35 + 1.75 * easeOutBack(pk) + (RM || pk < 1 ? 0 : Math.sin(now * 2) * 0.08); grand.prize.scale.setScalar(0.3 + 0.7 * easeOutBack(pk));
      grand.prize.rotation.y = RM ? 0 : (pk < 1 ? (1 - pk) * 6.28 : Math.sin(now * 1.3) * 0.3);
      if (t > 1.0 && t - dt <= 1.0) { this.burst(new V3(0, 1.3, -3.7), 0xffd23f, 90, 2.6, 1.4); this.sfx.goldChord(); }
    }
  }

  private burst(origin: THREE.Vector3, color: number, count = 50, speed = 2.2, life = 1.2): void {
    if (this.opts.reducedMotion) return;
    const pos = new Float32Array(count * 3), vel: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      pos.set([origin.x, origin.y, origin.z], i * 3); const a = rand(0, Math.PI * 2);
      vel.push(new V3(Math.cos(a) * rand(0.3, 1), rand(0.4, 1.4), Math.abs(Math.sin(a)) * rand(0.2, 0.8)).multiplyScalar(speed * rand(0.5, 1)));
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color, size: 0.12, map: this.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const p = new THREE.Points(g, m); this.scene.add(p); this.bursts.push({ p, g, m, pos, vel, age: 0, life });
  }

  private startConfetti(): void {
    if (this.opts.reducedMotion) return;
    if (!this.confetti) {
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.075, 0.12), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 260);
      mesh.frustumCulled = false; this.scene.add(mesh);
      this.confetti = { mesh, parts: [], age: -1 };
    }
    const colors = [0xff6f91, 0xffd23f, 0x7ee8fa, 0x8fe388, 0x8b6fe0, 0xff9a5e].map((c) => new THREE.Color(c));
    this.confetti.parts = Array.from({ length: 260 }, (_, i) => {
      this.confetti!.mesh.setColorAt(i, colors[i % colors.length]);
      return { p: new V3(rand(-7, 7), rand(5.4, 9.5), rand(0.4, 6.5)), vy: rand(-1.4, -0.7), sw: rand(0.5, 1.6), ph: rand(0, 6.28), r: new V3(rand(0, 6), rand(0, 6), rand(0, 6)), rv: new V3(rand(-6, 6), rand(-6, 6), rand(-6, 6)) };
    });
    if (this.confetti.mesh.instanceColor) this.confetti.mesh.instanceColor.needsUpdate = true;
    this.confetti.mesh.visible = true; this.confetti.age = 0;
  }

  private readonly cm = new THREE.Matrix4();
  private readonly cq = new THREE.Quaternion();
  private readonly ce = new THREE.Euler();
  private readonly one = new V3(1, 1, 1);
  private updateEffects(now: number, dt: number): void {
    for (let k = this.bursts.length - 1; k >= 0; k--) {
      const b = this.bursts[k]; b.age += dt;
      for (let i = 0; i < b.vel.length; i++) { b.vel[i].y -= 2.4 * dt; b.vel[i].multiplyScalar(1 - dt * 0.9); b.pos[i * 3] += b.vel[i].x * dt; b.pos[i * 3 + 1] += b.vel[i].y * dt; b.pos[i * 3 + 2] += b.vel[i].z * dt; }
      b.g.attributes.position.needsUpdate = true; b.m.opacity = 1 - b.age / b.life;
      if (b.age > b.life) { this.scene.remove(b.p); b.g.dispose(); b.m.dispose(); this.bursts.splice(k, 1); }
    }
    const c = this.confetti;
    if (!c || c.age < 0) return;
    c.age += dt;
    if (c.age > 6) { c.age = -1; c.mesh.visible = false; return; }
    c.parts.forEach((part, i) => {
      part.p.y = Math.max(0.03, part.p.y + part.vy * dt); part.p.x += Math.sin(now * part.sw + part.ph) * dt * 0.5; if (part.p.y > 0.04) part.r.addScaledVector(part.rv, dt);
      c.mesh.setMatrixAt(i, this.cm.compose(this.tmp.copy(part.p), this.cq.setFromEuler(this.ce.set(part.r.x, part.r.y, part.r.z)), this.one));
    });
    c.mesh.instanceMatrix.needsUpdate = true;
  }

  private updateCamera(now: number, dt: number, rdt: number): void {
    const RM = this.opts.reducedMotion;
    // Reduced motion: the door simply stands open; the gate crossfades to her board.
    if (this.phase === "trip" && !RM) {
      const before = this.clock.t, t = this.clock.advance(rdt, this.opts.tripReady());
      if (before < FLY_S && t >= FLY_S) this.opts.onFly();
      if (t >= GLIDE_START_S) this.placeCamera(glide(t));
      // Waiting in the doorway for a late board: she sways a little, so it never looks stuck.
      const wait = (this.phaseT += ((1 - this.clock.rate) - this.phaseT) * Math.min(1, rdt * 2));
      this.camera.position.x += Math.sin(now * 0.9) * 0.07 * wait; this.camera.position.y += Math.sin(now * 1.3) * 0.035 * wait;
    } else if (this.phase === "back") {
      if (this.frames > 3) this.phaseT += rdt; // not before she can see it
      const q = RM ? 1 : ease(clamp01(this.phaseT / BACK_S));
      this.placeCamera(this.backFrom * (1 - q));
      const door = this.doors.find((candidate) => candidate.domain === this.chosen);
      if (this.phaseT > 0.7 && door?.isOpen) { door.isOpen = false; door.openT = -1; this.shutting = door.domain; }
      if (this.phaseT >= (RM ? 0.4 : BACK_S)) { this.phase = "hall"; this.chosen = null; this.along = 0; this.play("wave", 0.3); this.opts.onSettled(); this.dropLinks(); }
    } else if (this.phase === "hall") {
      const goalPos = this.tmp.copy(this.camHome.pos);
      const goalLook = this.goalLook.copy(this.camHome.look);
      if (!RM) {
        // While the grand door opens the camera leans in toward the surprise room (approved mock).
        if (this.finale && this.grand?.lockT !== undefined && this.grand.lockT >= 0) { goalPos.lerp(this.tmp2.set(0, 2.1, this.camHome.pos.z * FINALE_CAM_Z), 0.6); goalLook.set(0, 1.75, -2.5); }
        goalPos.x += Math.sin(now * 0.17) * 0.06;
      }
      const kc = RM ? 1 : 1 - Math.exp(-dt * (this.finale ? 1.4 : 2.4));
      this.camera.position.lerp(goalPos, kc); this.camLook.lerp(goalLook, kc);
    }
    this.camera.lookAt(this.camLook);
    if (this.phase === "trip" || this.phase === "back") this.placeDoorView();
    if (this.phase === "trip" && this.clock.reaches(this.opts.arriveAt())) this.opts.onOpened(this.chosen!);
    if (this.phase === "trip" && this.clock.done) this.finishTrip();
  }
  private readonly goalLook = new V3();
  private readonly tmp2 = new V3();
  private readonly headQ = new THREE.Quaternion();
  private readonly eul = new THREE.Euler();

  private updateCompanion(now: number, dt: number): void {
    const c = this.companion; if (!c) return;
    const v = c.vrm, focus = this.pressed ?? this.hover ?? this.chosen; // her door, from the first touch
    const focusX = focus ? this.doors.find((door) => door.domain === focus)?.x ?? null : null;
    const camYaw = Math.atan2(this.camHome.pos.x - this.companionPos.x, this.camHome.pos.z - this.companionPos.z) * 0.6;
    const turn = this.chosen ? 0.75 : 0.45; // a door that opens turns all of her
    const bodyGoal = focusX !== null ? camYaw + THREE.MathUtils.clamp((focusX - this.companionPos.x) * 0.2 * turn, -turn, turn) : camYaw;
    c.bodyYaw += (bodyGoal - c.bodyYaw) * Math.min(1, dt * 3);
    const v0 = String((v as unknown as { meta?: { metaVersion?: string } }).meta?.metaVersion ?? "").startsWith("0");
    v.scene.rotation.y = c.bodyYaw + (v0 ? Math.PI : 0);
    // The head look is one bounded offset on top of the rest/animated pose, never compounded (SES-1209-06): undo last
    // frame's offset first, because the mixer leaves the head alone when no clip has loaded or its value is unchanged.
    const head = v.humanoid?.getNormalizedBoneNode("head");
    head?.quaternion.multiply(this.headQ.invert());
    c.mixer.update(dt);
    const em = v.expressionManager;
    if (em) {
      c.blinkAt -= dt; let blink = 0; if (c.blinkAt < 0.12 && c.blinkAt > 0) blink = Math.sin((0.12 - c.blinkAt) / 0.12 * Math.PI); if (c.blinkAt <= 0) c.blinkAt = rand(2, 5);
      c.happy = Math.max(0, c.happy - dt * 0.3);
      em.setValue("blink", c.happy > 0.4 ? 0 : blink); em.setValue("happy", Math.min(0.85, c.happy));
      em.setValue("aa", clamp01(this.opts.mouthLevel() * 3) * 0.8); // her real voice moves her mouth
    }
    if (head) {
      const hp = head.getWorldPosition(this.tmp2);
      const lx = focusX ?? this.camera.position.x, lz = focusX !== null ? 0 : this.camera.position.z;
      let yaw = Math.atan2(lx - hp.x, lz - hp.z) - c.bodyYaw; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      c.lookYaw += (THREE.MathUtils.clamp(yaw, -0.7, 0.7) - c.lookYaw) * Math.min(1, dt * 5);
      head.quaternion.multiply(this.headQ.setFromEuler(this.eul.set(0, c.lookYaw * 0.75, 0)));
    }
    v.update(dt);
    void now;
  }
}
