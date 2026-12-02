/**
 * The 3D hallway of her subject doors, ported from the approved mock (2026-12-01): a warm hallway, one door per
 * subject she has (2 to 4), each its own colour, silhouette and props, swinging OUTWARD toward her so the doorway is
 * clear and glowing; her own companion (the VRM her chart names) stands in the hallway. Not ported, by the owner's
 * call: the star arches, gems, grand door finale and the mock map/practice items (they come after this PR).
 * All motion is time-based (wall clock), so a slow frame never drags the swing or the ~1.2 s flight.
 */
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { SubjectDoor } from "../../../../src/shared/subjectDoor";
import { loadCompanionVrm } from "../../utils/loadCompanionVrm";
import { loadMixamoFbxRoot, retargetMixamoClipToVrm } from "../../utils/mixamoRetarget";
import { DOOR_LOOK, doorArt, type DoorDomain, type DoorKind } from "./subjectDoorArt";
import type { BoardPortraitLook } from "../../lib/boardPortraitLook";
import { captureXwearAvatarBindPose, dressCompanionVrm } from "../../lib/dressCompanion";
import { playSynth } from "../../utils/gameSfx";

export type HallwaySceneOptions = {
  doors: SubjectDoor[];
  companionUrl: string | null;
  reducedMotion: boolean;
  returningFrom: DoorDomain | null;
  onDoorTap: (domain: DoorDomain) => void;
  onOpened: (domain: DoorDomain) => void;
  /** 0..1 loudness of her companion's real voice, for the mouth. */
  mouthLevel: () => number;
  /** The look her board portrait draws (her closet's chart look), so the hallway companion wears the same clothes. */
  resolveLook?: () => Promise<BoardPortraitLook>;
};

const V3 = THREE.Vector3;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const JT = 0.13, ZB = -0.14, ND = 2.7, OPEN = 1.92, HZ = 0.1; // jamb, leaf back plane, niche depth, open angle (110°, outward), hinge plane
const WALL_W = 36, WALL_H = 5.6, SPACING = 3.6, FOV = 34;
const OPEN_BEFORE_FLIGHT_S = 0.8, FLIGHT_S = 1.2, BACK_S = 1.2;
const ANIMS = ["idle_stand", "wave", "talking", "surprise_jump"] as const;
type AnimName = (typeof ANIMS)[number];

// ---------------------------------------------------------------- sound: synthesized through the one game-sound owner
/** Door sounds on the shared game-sound context, at her chart's sensory volume (gameSfx is the one owner). */
class HallwaySfx {
  private noiseBuf: AudioBuffer | null = null;
  init(): void { playSynth("subject-door-wake", () => undefined); }
  close(): void { this.noiseBuf = null; }
  private run(label: string, play: (tone: (f: number, f2: number | null, type: OscillatorType, t: number, d: number, g: number) => void,
    noise: (t: number, d: number, g: number, f1: number, f2: number, type?: BiquadFilterType) => void) => void): void {
    playSynth(`subject-door-${label}`, (ac, out) => {
      if (!this.noiseBuf || this.noiseBuf.sampleRate !== ac.sampleRate) {
        this.noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const nd = this.noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      }
      const buffer = this.noiseBuf;
      play((f, f2, type, t, d, g) => {
        const t0 = ac.currentTime + t, o = ac.createOscillator(), e = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0);
        if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d);
        e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(g, t0 + 0.005); e.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
        o.connect(e); e.connect(out); o.start(t0); o.stop(t0 + d + 0.05);
      }, (t, d, g, f1, f2, type = "bandpass") => {
        const t0 = ac.currentTime + t, src = ac.createBufferSource(); src.buffer = buffer; const fl = ac.createBiquadFilter(); fl.type = type;
        fl.frequency.setValueAtTime(f1, t0); fl.frequency.exponentialRampToValueAtTime(f2, t0 + d);
        const e = ac.createGain(); e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(g, t0 + 0.02); e.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
        src.connect(fl); fl.connect(e); e.connect(out); src.start(t0); src.stop(t0 + d + 0.05);
      });
    });
  }
  click(): void { this.run("click", (tone, noise) => { tone(2200, 1300, "square", 0, 0.025, 0.035); noise(0, 0.04, 0.06, 3000, 5000, "highpass"); }); }
  rattle(): void { this.run("rattle", (tone, noise) => [0, 0.07, 0.14].forEach((t) => { tone(260, 200, "triangle", t, 0.04, 0.08); noise(t, 0.04, 0.05, 1800, 1400); })); }
  creak(): void { this.run("creak", (tone, noise) => { tone(75, 118, "sawtooth", 0, 0.9, 0.05); noise(0, 0.85, 0.08, 300, 1200); }); }
  thud(): void { this.run("thud", (tone) => tone(130, 60, "sine", 0, 0.22, 0.2)); }
  whoosh(up: boolean): void { this.run("whoosh", (_tone, noise) => noise(0, 1.1, 0.16, up ? 300 : 3000, up ? 4000 : 300)); }
}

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
function shadowy<T extends THREE.Mesh>(m: T, cast = true, recv = true): T { m.castShadow = cast; m.receiveShadow = recv; return m; }
function cnv(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")!]; }

type DoorRig = {
  domain: DoorDomain; x: number; w: number; h: number; ready: boolean;
  g: THREE.Group; hinge: THREE.Group; lever: THREE.Group; faceMat: THREE.MeshStandardMaterial; backMat: THREE.MeshStandardMaterial;
  pic: THREE.Mesh; motes: Array<{ sp: THREE.Sprite; ph: number; y: number }>; spill: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  sparkles: Array<{ sp: THREE.Sprite; ph: number }>; ringMat: THREE.MeshBasicMaterial; ring: THREE.Mesh;
  ang: { x: number; v: number }; isOpen: boolean; openT: number; refuseT: number; dim: number;
};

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
  private readonly flash: HTMLDivElement;
  private readonly resizeObserver: ResizeObserver;
  private readonly camHome = { pos: new V3(0, 2, 12), look: new V3(0, 2.05, 0) };
  private readonly camLook = new V3();
  private readonly P0 = new V3(); private readonly L0 = new V3(); private readonly P1 = new V3(); private readonly L1 = new V3(); private readonly P2 = new V3(); private readonly L2 = new V3();
  private readonly companionPos = new V3();
  private companion: Companion | null = null;
  private qualityLevel = 0;
  private phase: "hall" | "opening" | "flight" | "back" | "done" = "hall";
  private chosen: DoorDomain | null = null;
  private hover: DoorDomain | null = null;
  private phaseT = 0;
  private flashK = 0;
  private last = performance.now() / 1000;
  private viewW = 1; private viewH = 1;
  private disposed = false;
  private frames = 0;
  private downAt: [number, number] | null = null;
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tmp = new V3();

  constructor(host: HTMLElement, opts: HallwaySceneOptions) {
    this.host = host;
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    const pr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(pr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    Object.assign(this.renderer.domElement.style, { display: "block", width: "100%", height: "100%" });
    host.appendChild(this.renderer.domElement);
    this.flash = document.createElement("div");
    Object.assign(this.flash.style, { position: "absolute", inset: "0", pointerEvents: "none", opacity: "0", background: "radial-gradient(circle at 50% 45%,#fffdf4 0,#fff4cc 45%,#ffd77a 100%)" });
    host.appendChild(this.flash);
    this.scene.background = new THREE.Color(0x3a2618);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.3;
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { samples: 2, type: THREE.HalfFloatType }));
    this.composer.setPixelRatio(pr);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.38, 0.5, 1.15); this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    const domains = opts.doors.map((door) => door.domain);
    opts.doors.forEach((door, index) => this.buildDoor(door, (index - (domains.length - 1) / 2) * SPACING));
    this.buildShell();
    this.buildLights();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.placeCompanionSpot();
    this.camLook.copy(this.camHome.look);
    this.camera.position.copy(this.camHome.pos);
    if (opts.returningFrom && this.doors.some((door) => door.domain === opts.returningFrom)) this.startBack(opts.returningFrom);
    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.addEventListener("pointermove", this.onPointerMove);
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

  open(domain: DoorDomain): void {
    const door = this.doors.find((candidate) => candidate.domain === domain);
    if (!door || this.phase === "flight" || this.phase === "done") return;
    if (this.phase === "back") { this.phase = "hall"; this.camera.position.copy(this.camHome.pos); this.camLook.copy(this.camHome.look); this.setFov(FOV); }
    this.chosen = domain; this.phase = "opening"; this.phaseT = 0;
    door.isOpen = true; door.openT = 0;
    this.play("surprise_jump", 0.2); if (this.companion) this.companion.happy = 1;
    this.sfx.click();
    console.log(` 🎮 [subject-door] [hallway-3d] [opening] domain=${domain}`);
  }

  refuse(domain: DoorDomain): void {
    const door = this.doors.find((candidate) => candidate.domain === domain);
    if (!door) return;
    door.refuseT = 0; this.sfx.rattle();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.removeEventListener("pointermove", this.onPointerMove);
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
    this.sfx.close();
    this.renderer.domElement.remove();
    this.flash.remove();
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

  private spillTex(): THREE.Texture {
    const [c, x] = cnv(256); const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, "rgba(255,233,140,1)"); g.addColorStop(1, "rgba(255,233,140,0)"); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const s = x.createLinearGradient(0, 0, 256, 0); s.addColorStop(0, "rgba(0,0,0,1)"); s.addColorStop(0.25, "rgba(0,0,0,0)"); s.addColorStop(0.75, "rgba(0,0,0,0)"); s.addColorStop(1, "rgba(0,0,0,1)");
    x.globalCompositeOperation = "destination-out"; x.fillStyle = s; x.fillRect(0, 0, 256, 256); return this.tex(c);
  }

  /** The door face: the subject's big picture on its own plate shape; with no picture, the plain back panels. */
  private doorFaceTex(domain: DoorDomain, img: HTMLImageElement | null, lw: number, lh: number): THREE.Texture {
    const d = DOOR_LOOK[domain], W = 512, H = Math.round(512 * lh / lw), [c, x] = cnv(W, H), col = new THREE.Color(d.color);
    x.fillStyle = d.color; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 6; i++) { x.fillStyle = i % 2 ? "rgba(255,255,255,.05)" : "rgba(0,0,0,.035)"; x.fillRect(i * W / 6, 0, W / 6, H); }
    const light = `#${col.clone().lerp(new THREE.Color(0xffffff), 0.3).getHexString()}`;
    const yTop = (yw: number) => H * (1 - yw / lh), px = W / lw;
    x.fillStyle = light; x.beginPath(); x.roundRect(W * 0.2, yTop(0.62), W * 0.6, 0.36 * px, 26); x.fill();
    x.strokeStyle = "rgba(255,255,255,.45)"; x.lineWidth = 8; x.stroke();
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

  private buildDoor(door: SubjectDoor, x: number): void {
    const look = DOOR_LOOK[door.domain], w = look.w, h = look.h;
    const g = new THREE.Group(); g.position.set(x, 0, 0); this.scene.add(g);
    const twinkle = this.twinkleTex();
    // each doorway opens into its own deep, warm, glowing space
    const nicheMat = new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { tint: { value: new THREE.Color(look.color) }, D: { value: ND }, H: { value: h + 0.36 } },
      vertexShader: "varying vec3 vL; void main(){ vL=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform vec3 tint; uniform float D,H; varying vec3 vL; void main(){ float dep=clamp(.5-vL.z/D,0.,1.), up=clamp(vL.y/H+.5,0.,1.);
        vec3 c=mix(vec3(1.,.64,.3),vec3(1.,.96,.82),smoothstep(.1,.95,dep)); c=mix(c,c*mix(vec3(1.),tint*1.6,.6),.3*(1.-dep)); c*=.8+.2*up;
        gl_FragColor=vec4(pow(c,vec3(2.2))*(.8+.85*smoothstep(.45,1.,dep)),1.); }` });
    const niche = new THREE.Mesh(new THREE.BoxGeometry(w + 0.36, h + 0.36, ND), nicheMat);
    niche.position.set(0, (h + 0.36) / 2 - 0.02, ZB + 0.02 - ND / 2); g.add(niche);
    const picMat = new THREE.MeshBasicMaterial({ transparent: true, color: new THREE.Color(1.15, 1.15, 1.15) });
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), picMat); pic.position.set(0.12, 1.25, ZB - 1.7); g.add(pic);
    const motes = [0, 1, 2, 3, 4].map((i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: twinkle, color: 0xfff0b0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
      sp.position.set(rand(-0.45, 0.45), rand(0.5, 2), ZB - rand(0.8, 2.2)); sp.scale.setScalar(0.12); g.add(sp); return { sp, ph: i * 1.3, y: sp.position.y };
    });
    const jamb = shadowy(new THREE.Mesh(ext(frameShape(look.kind, w, h, JT), 0.24, 0.03, 3, 40), std(0x9b6440, { roughness: 0.6 }))); jamb.position.z = ZB - 0.03; g.add(jamb);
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
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7ee8fa).multiplyScalar(1.6), transparent: true, opacity: 0, depthWrite: false });
    const ring = new THREE.Mesh(ext(frameShape(look.kind, w + 0.5, h + 0.3, 0.07), 0.01, 0, 1, 40), ringMat); ring.position.set(0, 0, 0.2); g.add(ring);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, h + 0.9, 0.5), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    hit.position.set(0, (h + 0.9) / 2, 0.2); hit.userData.domain = door.domain; g.add(hit); this.hits.push(hit);
    const rig: DoorRig = { domain: door.domain, x, w, h, ready: door.ready, g, hinge, lever, faceMat, backMat, pic, motes, spill, sparkles, ringMat, ring,
      ang: { x: 0, v: 0 }, isOpen: false, openT: -1, refuseT: -1, dim: 0 };
    this.doors.push(rig);
    this.buildProps(rig, this.doors.length - 1, this.opts.doors.length);
    // The picture is an SVG drawn into the door face once it decodes.
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(doorArt(door.domain).replace("<svg ", '<svg width="512" height="512" '))}`;
    img.decode()
      .then(() => {
        if (this.disposed) return;
        faceMat.map = this.doorFaceTex(door.domain, img, lw, lh); faceMat.needsUpdate = true;
        const [c, x2] = cnv(512); x2.drawImage(img, 0, 0, 512, 512); picMat.map = this.tex(c); picMat.needsUpdate = true;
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
  private buildProps(door: DoorRig, index: number, count: number): void {
    const outward = index < count / 2 ? -1 : 1, edge = door.x + outward * (door.w / 2 + JT + 0.45);
    const left = edge, right = edge;
    const tile = (ch: string, color: number, size = 0.32) => {
      const grp = new THREE.Group(); grp.add(shadowy(new THREE.Mesh(new RoundedBoxGeometry(size, size, size * 0.3, 3, 0.04), std(color))));
      const f = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.92, size * 0.92), new THREE.MeshStandardMaterial({ map: this.glyphTex(ch, `#${new THREE.Color(color).getHexString()}`), transparent: true, roughness: 0.5 }));
      f.position.z = size * 0.15 + 0.012; grp.add(f); this.scene.add(grp); return grp;
    };
    if (door.domain === "math") {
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
    } else {
      const stool = new THREE.Group(); stool.position.set(right, 0, 0.45); this.scene.add(stool);
      const seat = shadowy(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 32), std(0xb97c52))); seat.position.y = 0.52; stool.add(seat);
      const flask = shadowy(new THREE.Mesh(new THREE.SphereGeometry(0.17, 32, 20), std(0x5fe08a, { emissive: 0x3fd070, emissiveIntensity: 0.7, roughness: 0.3 }))); flask.position.y = 0.72; stool.add(flask);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.22, 20), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, roughness: 0.05 })); neck.position.y = 0.95; stool.add(neck);
      const bubbles = [0, 1, 2, 3, 4].map((i) => { const b = new THREE.Mesh(new THREE.SphereGeometry(rand(0.014, 0.028), 12, 8), std(0xd9ffe6, { emissive: 0x9fffbf, emissiveIntensity: 0.9 })); stool.add(b); return { b, ph: i / 5, sp: rand(0.25, 0.4) }; });
      this.animators.push((t) => { for (const u of bubbles) { const k = this.opts.reducedMotion ? u.ph : (t * u.sp + u.ph) % 1; u.b.position.set(Math.sin(k * 12 + u.ph * 9) * 0.012, 0.8 + k * 0.5, 0); } });
    }
  }

  private buildShell(): void {
    const pts = [new THREE.Vector2(-WALL_W / 2, 0)];
    for (const door of [...this.doors].sort((a, b) => a.x - b.x)) for (const p of profile(DOOR_LOOK[door.domain].kind, door.w, door.h, 24)) pts.push(new THREE.Vector2(p.x + door.x, p.y));
    pts.push(new THREE.Vector2(WALL_W / 2, 0), new THREE.Vector2(WALL_W / 2, WALL_H), new THREE.Vector2(-WALL_W / 2, WALL_H));
    const [wc, wx] = cnv(512);
    for (let i = 0; i < 8; i++) { wx.fillStyle = "#fff3dc"; wx.fillRect(i * 64, 0, 64, 512); wx.fillStyle = "#ffe7bd"; wx.fillRect(i * 64, 0, 28, 512); }
    const wallTex = this.tex(wc); wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(1 / 2.56, 1 / 2.56);
    const wall = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.92 }));
    wall.receiveShadow = true; this.scene.add(wall);
    const wainM = std(0xf3cfa0, { roughness: 0.75 }), trimM = std(0xc98352);
    const segs: Array<[number, number]> = []; let x0 = -WALL_W / 2;
    for (const door of [...this.doors].sort((a, b) => a.x - b.x)) { segs.push([x0, door.x - door.w / 2 - JT]); x0 = door.x + door.w / 2 + JT; }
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
    this.scene.add(new THREE.HemisphereLight(0xfff2e0, 0x8a5a3a, 0.75));
    const key = new THREE.DirectionalLight(0xfff0dc, 1.7);
    key.position.set(4.5, 8, 10); key.target.position.set(0, 1, 0); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 5; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, { left: -9, right: 9, top: 7, bottom: -4, near: 2, far: 30 });
    this.scene.add(key, key.target);
    const fill = new THREE.DirectionalLight(0xffd9f0, 0.55); fill.position.set(-6, 4, 6); this.scene.add(fill);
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
    this.placeCompanionSpot();
  }

  /** She stands in the middle gap of the hallway (no props there), a few steps in front of the wall. */
  private placeCompanionSpot(): void {
    const sorted = [...this.doors].sort((a, b) => a.x - b.x), mid = Math.floor(sorted.length / 2);
    const x = sorted.length % 2 === 0 ? 0 : (sorted[mid].x + (sorted[mid + 1]?.x ?? sorted[mid].x + SPACING)) / 2;
    this.companionPos.set(x, 0, Math.max(1.6, this.camHome.pos.z - 7.7));
    this.companion?.vrm.scene.position.copy(this.companionPos);
  }

  private async loadCompanion(url: string): Promise<void> {
    const chosen = await (this.opts.resolveLook?.() ?? Promise.resolve(null))
      .catch((error: unknown) => { console.warn(" 🎮 [subject-door] [companion] [look-unavailable] drawing=own-model", error); return null; });
    const modelUrl = chosen?.modelUrl || url, look = chosen?.look;
    const vrm = await loadCompanionVrm(modelUrl.startsWith("http") || modelUrl.startsWith("/") ? modelUrl : `/${modelUrl}`, { webgpu: false });
    if (this.disposed) return;
    if (look && look.outfitId !== "none") captureXwearAvatarBindPose(vrm.scene);
    if (look) void dressCompanionVrm(vrm, look, modelUrl, () => this.disposed, "subject-hallway")
      .catch((error: unknown) => console.warn(" 🎮 [subject-door] [companion] [dress-failed]", error));
    vrm.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = true; mesh.frustumCulled = false; } });
    vrm.scene.position.copy(this.companionPos); this.scene.add(vrm.scene);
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
    console.log(" 🎮 [subject-door] [companion] [loaded]");
  }

  private play(name: AnimName, fade = 0.3): void {
    const c = this.companion; if (!c) return;
    const next = c.actions[name], prev = c.actions[c.current]; if (!next) return;
    next.reset(); next.setLoop(name === "idle_stand" || name === "talking" ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); next.clampWhenFinished = true;
    next.play(); if (prev && prev !== next) prev.crossFadeTo(next, fade, false); c.current = name;
  }

  // ---------------------------------------------------------------- pointer
  private pick(e: PointerEvent): DoorDomain | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.intersectObjects(this.hits, false)[0];
    return hit ? (hit.object.userData.domain as DoorDomain) : null;
  }
  private readonly onPointerDown = (e: PointerEvent) => { this.sfx.init(); this.downAt = [e.clientX, e.clientY]; };
  private readonly onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || this.phase !== "hall") return;
    this.hover = this.pick(e); this.renderer.domElement.style.cursor = this.hover ? "pointer" : "default";
  };
  private readonly onPointerUp = (e: PointerEvent) => {
    const down = this.downAt; this.downAt = null;
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 12 || this.phase !== "hall") return;
    const domain = this.pick(e);
    if (domain) this.opts.onDoorTap(domain);
  };

  // ---------------------------------------------------------------- motion
  private setFov(fov: number): void { if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); } }

  private flightPoints(domain: DoorDomain): void {
    const door = this.doors.find((candidate) => candidate.domain === domain)!;
    this.P1.set(door.x, 1.3, 2.6); this.L1.set(door.x, 1.25, -2); this.P2.set(door.x, 1.25, ZB - 1.1); this.L2.set(door.x, 1.2, -3);
  }

  private startFlight(): void {
    const domain = this.chosen!;
    this.flightPoints(domain);
    this.P0.copy(this.camera.position); this.L0.copy(this.camLook);
    this.phase = "flight"; this.phaseT = 0; this.sfx.whoosh(true);
    console.log(` 🎮 [subject-door] [hallway-3d] [flight] domain=${domain}${this.opts.reducedMotion ? " (crossfade)" : ""}`);
  }

  private finishFlight(): void {
    const domain = this.chosen!;
    this.phase = "done"; this.flashK = 1;
    this.opts.onOpened(domain);
  }

  /** Home from a board: start inside that doorway and glide back to the hallway; the door swings shut. */
  private startBack(domain: DoorDomain): void {
    const door = this.doors.find((candidate) => candidate.domain === domain)!;
    this.flightPoints(domain); this.chosen = domain;
    door.isOpen = true; door.openT = 9; door.ang.x = OPEN;
    this.phase = "back"; this.phaseT = 0; this.flashK = 1;
    this.camera.position.copy(this.P2); this.camLook.copy(this.L2); this.setFov(FOV + 22);
    this.sfx.whoosh(false);
  }

  private spring(o: { x: number; v: number }, target: number, dt: number, k: number, c: number): void {
    if (this.opts.reducedMotion) { o.x = target; o.v = 0; return; }
    o.v += (k * (target - o.x) - c * o.v) * dt; o.x += o.v * dt;
  }

  private readonly frame = () => {
    if (this.disposed) return;
    const now = performance.now() / 1000, raw = now - this.last, dt = Math.min(raw, 0.05), rdt = Math.min(raw, 0.25); this.last = now;
    this.frames += 1;
    const RM = this.opts.reducedMotion, inHall = this.phase === "hall" || this.phase === "opening";
    this.animators.forEach((animate) => animate(now));
    for (const d of this.doors) {
      let jig = 0, k = 120, c = 15, target = this.hover === d.domain && this.phase === "hall" && d.ready ? 0.3 : 0;
      if (d.isOpen && d.openT >= 0) {
        const t = (d.openT += rdt);
        if (t - rdt < 0.15 && t >= 0.15) this.sfx.rattle();
        if (t - rdt < 0.4 && t >= 0.4) this.sfx.creak();
        d.lever.rotation.z = RM ? 0 : 0.65 * (t < 0.15 ? t / 0.15 : t < 0.5 ? 1 : Math.max(0, 1 - (t - 0.5) / 0.25)); // knob turns first
        if (!RM && t >= 0.15 && t < 0.4) jig = Math.sin((t - 0.15) * 58) * 0.03 * (1 - (t - 0.15) / 0.25);         // anticipation rattle
        target = t >= 0.4 || RM ? OPEN : 0; k = 38; c = 8.6;                                                        // swing + soft settle
      } else d.lever.rotation.z = 0;
      if (d.refuseT >= 0) { d.refuseT += rdt; if (!RM) jig = Math.sin(d.refuseT * 50) * 0.04 * (1 - d.refuseT / 0.5); if (d.refuseT > 0.5) d.refuseT = -1; }
      for (let r = rdt, n = 0; r > 1e-6 && n < 16; r -= 1 / 60, n++) this.spring(d.ang, target, Math.min(r, 1 / 60), k, c); // bounded substeps (Law 2)
      d.hinge.rotation.y = -(Math.max(0, d.ang.x) + jig); // negative = outward, toward her
      d.spill.material.opacity = 0.85 * clamp01(d.ang.x / OPEN);
      d.pic.position.y = 1.25 + (RM ? 0 : Math.sin(now * 2.4 + d.x) * 0.05);
      d.motes.forEach((m) => { m.sp.position.y = m.y + (RM ? 0 : Math.sin(now * 1.2 + m.ph) * 0.1); m.sp.material.opacity = RM ? 0.6 : 0.4 + 0.4 * Math.sin(now * 2 + m.ph); });
      // a building door: dimmer face, cyan shimmer and sparkles
      const building = !d.ready;
      d.dim += (((this.chosen && this.chosen !== d.domain && inHall) || building ? 1 : 0) - d.dim) * Math.min(1, dt * 6);
      d.faceMat.color.setRGB(1, 1, 1).lerp(this.tmpColor.setRGB(0.72, 0.7, 0.68), d.dim * (building ? 0.6 : 0.45)); d.backMat.color.copy(d.faceMat.color);
      d.sparkles.forEach(({ sp, ph }) => { const tw = RM ? 0.8 : 0.5 + 0.5 * Math.sin(now * 3.2 + ph); sp.material.opacity = building ? 0.8 * tw : 0; sp.scale.setScalar(building ? 0.18 + 0.22 * tw : 0.001); sp.material.rotation = RM ? 0 : now * 0.8 + ph; });
      if (building) { const q = RM ? 0.5 : (now * 0.6 + d.x) % 1; d.ring.scale.set(0.95 + 0.17 * q, 0.95 + 0.12 * q, 1); d.ringMat.opacity = RM ? 0.5 : 0.7 * (1 - q); }
      else d.ringMat.opacity = 0;
    }
    this.updateCamera(now, dt, rdt, inHall);
    this.updateCompanion(now, dt);
    this.flash.style.opacity = this.flashK.toFixed(3);
    this.composer.render();
  };
  private readonly tmpColor = new THREE.Color();

  private updateCamera(now: number, dt: number, rdt: number, inHall: boolean): void {
    const RM = this.opts.reducedMotion;
    if (this.phase === "opening") {
      this.phaseT += rdt;
      if (this.phaseT >= (RM ? 0.6 : OPEN_BEFORE_FLIGHT_S)) this.startFlight();
    }
    if (this.phase === "flight") {
      const t = (this.phaseT += rdt); // ~1.2 s, wall clock: glide to the door, push through, white-gold flash
      if (RM) { this.flashK = clamp01(t / 0.4); if (t >= 0.45) this.finishFlight(); }
      else {
        if (t < 0.6) { const q = ease(t / 0.6); this.camera.position.lerpVectors(this.P0, this.P1, q); this.camLook.lerpVectors(this.L0, this.L1, q); }
        else { const q = clamp01((t - 0.6) / 0.6), qq = q * q; this.camera.position.lerpVectors(this.P1, this.P2, qq); this.camLook.lerpVectors(this.L1, this.L2, qq); this.setFov(FOV + 22 * qq); }
        this.flashK = clamp01((t - 0.8) / 0.35);
        if (t >= FLIGHT_S) this.finishFlight();
      }
    } else if (this.phase === "back") {
      const t = (this.phaseT += rdt); this.flashK = 1 - clamp01(t / 0.4);
      if (RM) { this.camera.position.copy(this.camHome.pos); this.camLook.copy(this.camHome.look); this.setFov(FOV); }
      else if (t < 0.45) { const q = ease(t / 0.45); this.camera.position.lerpVectors(this.P2, this.P1, q); this.camLook.lerpVectors(this.L2, this.L1, q); this.setFov(FOV + 22 * (1 - q)); }
      else { const q = ease(clamp01((t - 0.45) / 0.75)); this.camera.position.lerpVectors(this.P1, this.camHome.pos, q); this.camLook.lerpVectors(this.L1, this.camHome.look, q); this.setFov(FOV); }
      const door = this.doors.find((candidate) => candidate.domain === this.chosen);
      if (t > 0.55 && door?.isOpen) { door.isOpen = false; door.openT = -1; this.sfx.thud(); }
      if (t >= (RM ? 0.4 : BACK_S)) { this.phase = "hall"; this.chosen = null; this.flashK = 0; this.play("wave", 0.3); }
    } else if (inHall) {
      const goalPos = this.tmp.copy(this.camHome.pos);
      const goalLook = this.goalLook.copy(this.camHome.look);
      if (!RM) {
        if (this.chosen) { const x = this.doors.find((door) => door.domain === this.chosen)!.x; goalPos.add(this.tmp2.set(x * 0.1, -0.08, -this.camHome.pos.z * 0.07)); goalLook.lerp(this.tmp2.set(x, 1.5, 0), 0.14); }
        goalPos.x += Math.sin(now * 0.17) * 0.06;
      }
      const kc = RM ? 1 : 1 - Math.exp(-dt * 2.4);
      this.camera.position.lerp(goalPos, kc); this.camLook.lerp(goalLook, kc);
    }
    this.camera.lookAt(this.camLook);
  }
  private readonly goalLook = new V3();
  private readonly tmp2 = new V3();
  private readonly headQ = new THREE.Quaternion();
  private readonly eul = new THREE.Euler();

  private updateCompanion(now: number, dt: number): void {
    const c = this.companion; if (!c) return;
    const v = c.vrm, focus = this.hover ?? this.chosen;
    const focusX = focus ? this.doors.find((door) => door.domain === focus)?.x ?? null : null;
    const camYaw = Math.atan2(this.camHome.pos.x - this.companionPos.x, this.camHome.pos.z - this.companionPos.z) * 0.6;
    const bodyGoal = focusX !== null ? camYaw + THREE.MathUtils.clamp((focusX - this.companionPos.x) * 0.09, -0.45, 0.45) : camYaw;
    c.bodyYaw += (bodyGoal - c.bodyYaw) * Math.min(1, dt * 3);
    const v0 = String((v as unknown as { meta?: { metaVersion?: string } }).meta?.metaVersion ?? "").startsWith("0");
    v.scene.rotation.y = c.bodyYaw + (v0 ? Math.PI : 0);
    c.mixer.update(dt);
    const em = v.expressionManager;
    if (em) {
      c.blinkAt -= dt; let blink = 0; if (c.blinkAt < 0.12 && c.blinkAt > 0) blink = Math.sin((0.12 - c.blinkAt) / 0.12 * Math.PI); if (c.blinkAt <= 0) c.blinkAt = rand(2, 5);
      c.happy = Math.max(0, c.happy - dt * 0.3);
      em.setValue("blink", c.happy > 0.4 ? 0 : blink); em.setValue("happy", Math.min(0.85, c.happy));
      em.setValue("aa", clamp01(this.opts.mouthLevel() * 3) * 0.8); // her real voice moves her mouth
    }
    const head = v.humanoid?.getNormalizedBoneNode("head");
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
