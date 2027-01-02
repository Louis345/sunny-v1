/**
 * The Neon FaceTime picker stage (owner, 2026-12-02): her companions on a turntable in a neon arcade, ported from the
 * standalone sandbox (web/experiments/neon-picker). Stage only: the call screen is the showroom's existing one, and the
 * showroom keeps its own music, so this plays synthesized SFX only.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { loadMixamoFbxRoot, retargetMixamoClipToVrm } from "../../utils/mixamoRetarget";
import { loadDressedCompanion } from "../../lib/dressCompanion";
import type { ChartWearing } from "../../lib/wardrobeWallet";
import { getGameSfxSensory, getSharedAudioContext, sfxOutput } from "../../utils/gameSfx";
import { POWER_UP_SECONDS, playPowerUpSound, PowerUpEffect } from "../../companion/powerUpEffect";
import { canPowerUp, powerUpMove } from "../../companion/companionVfxState";
import { arrivalPose } from "../../companion/arrivalPose";
import type { ArrivalPose } from "../../companion/arrivalMove";
import { PowerUpButton } from "../PowerUpButton";
import { createNeonQuality, createNeonTurns, neonTurntableLayout, stepNeonQuality } from "./neonPicker";

export type NeonPickerEntry = { id: string; name: string; vrmUrl: string; /** What she wears, from the chart; absent = her own clothes. */ wearing?: ChartWearing | null };
export type NeonPickerStageProps = {
  /** What the big button does, as its picture: call her (default), or take her into the face-off. */
  action?: "call" | "battle";
  entries: ReadonlyArray<NeonPickerEntry>;
  selectedIndex: number;
  /** Fires when a turn settles on a companion. */
  onSelect(index: number): void;
  /** Fires at the glow peak of the call moment (~2.9 s after the tap). */
  onCall(): void;
  /** True while the call screen (or the store) is open: the loop and audio stop. */
  paused: boolean;
};

const log = (action: string, result: string) => console.log(` 🎮 [neon-picker] [${action}] [${result}]`);

// Motion dial: one default for every child. idle = ambient motion, call = size of the call moment, shake = camera
// shake, glow = peak of the connect glow (never a hard white flash: photosensitivity-safe), fidget = idle seconds.
const MOTION_LEVELS = {
  calm: { idle: 0.25, call: 0.45, shake: 0, glow: 0.18, fidget: 12 },
  normal: { idle: 1.0, call: 1.0, shake: 1.0, glow: 0.3, fidget: 6.5 },
} as const;
type Motion = (typeof MOTION_LEVELS)[keyof typeof MOTION_LEVELS];

const ANIMS = ["idle_stand", "wave", "surprise_jump", "blow_a_kiss", "quick_formal_bow", "silly_laugh", "shrug", "dance_victory"] as const;
const FIDGETS = ["blow_a_kiss", "silly_laugh", "quick_formal_bow", "shrug", "dance_victory"] as const;
const CAM_HOME = { pos: new THREE.Vector3(0, 1.25, 5.6), look: new THREE.Vector3(0, 0.8, 0) };
/** If the showroom does not open the call screen after onCall, the stage goes back to browsing instead of sticking. */
const CALL_OPEN_WATCHDOG_MS = 1500;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const isV0 = (vrm: VRM) => String(vrm.meta?.metaVersion ?? "").startsWith("0");

// =====================================================================
// Audio: synthesized SFX only (no files, no music loop). They play on the one shared game-sound context through the
// chart's sensory sheet (gameSfx.ts owns game sound), so pausing mutes this stage's own bus instead of suspending a
// context the call screen's games also use, and unmount disconnects the bus instead of closing that shared context.
// =====================================================================
type Sfx = Record<"tap" | "land" | "chime" | "ring" | "riser" | "boom" | "sparkle" | "connect" | "pop", () => void> & { whoosh(dir?: number): void };

type StageAudio = { sfx: Sfx; startMusic(): void; setMuted(muted: boolean): void; disconnect(): void };
const SILENT_SFX: Sfx = { tap() {}, whoosh() {}, land() {}, chime() {}, ring() {}, riser() {}, boom() {}, sparkle() {}, connect() {}, pop() {} };

function createStageAudio(ac: AudioContext | null): StageAudio {
  if (!ac) return { sfx: SILENT_SFX, startMusic() {}, setMuted() {}, disconnect() {} };
  const sheet = getGameSfxSensory();
  const out = sfxOutput(ac, sheet);
  const master = ac.createGain(); master.gain.value = sheet.soundEnabled ? 0.8 : 0;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
  master.connect(comp); comp.connect(out);
  let muted = false;
  const sfxBus = ac.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
  const musicBus = ac.createGain(); musicBus.gain.value = 0.32; musicBus.connect(master);
  const delay = ac.createDelay(); delay.delayTime.value = 0.3; const fb = ac.createGain(); fb.gain.value = 0.28;
  delay.connect(fb); fb.connect(delay); const wet = ac.createGain(); wet.gain.value = 0.35; delay.connect(wet); wet.connect(master);
  const noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  { const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
  const live = () => !muted && ac.state === "running"; // a locked context would queue sounds and blurt them later
  type ToneOpts = { f: number; f2?: number; type?: OscillatorType; t?: number; a?: number; d?: number; g?: number; send?: number; bus?: GainNode };
  const tone = ({ f, f2, type = "sine", t = ac.currentTime, a = 0.005, d = 0.3, g = 0.3, send = 0, bus = sfxBus }: ToneOpts) => {
    const o = ac.createOscillator(), e = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    o.connect(e); e.connect(bus); if (send) { const s = ac.createGain(); s.gain.value = send; e.connect(s); s.connect(delay); }
    o.start(t); o.stop(t + a + d + 0.05);
  };
  type NoiseOpts = { t?: number; d?: number; g?: number; type?: BiquadFilterType; f1?: number; f2?: number; q?: number; a?: number; bus?: GainNode };
  const noise = ({ t = ac.currentTime, d = 0.3, g = 0.3, type = "bandpass", f1 = 400, f2 = 3000, q = 1.2, a = 0.02, bus = sfxBus }: NoiseOpts) => {
    const s = ac.createBufferSource(); s.buffer = noiseBuf; const fl = ac.createBiquadFilter(); fl.type = type; fl.Q.value = q;
    fl.frequency.setValueAtTime(f1, t); fl.frequency.exponentialRampToValueAtTime(f2, t + d);
    const e = ac.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(fl); fl.connect(e); e.connect(bus); s.start(t); s.stop(t + d + 0.05);
  };
  const raw: Sfx = {
    tap() { tone({ f: 1400, f2: 900, type: "triangle", d: 0.06, g: 0.12 }); },
    whoosh(dir = 1) { noise({ d: 0.38, g: 0.35, f1: dir > 0 ? 500 : 2600, f2: dir > 0 ? 2600 : 500 }); },
    land() { tone({ f: 140, f2: 55, d: 0.18, g: 0.5 }); noise({ d: 0.08, g: 0.12, type: "lowpass", f1: 800, f2: 200 }); },
    chime() { [76, 79, 83, 88].forEach((m, i) => tone({ f: hz(m), type: "triangle", t: ac.currentTime + i * 0.055, d: 0.5, g: 0.13, send: 0.6 })); },
    ring() { [0, 0.42].forEach((o) => { const t = ac.currentTime + o; [84, 88].forEach((m, i) => tone({ f: hz(m), type: "sine", t: t + i * 0.12, d: 0.28, g: 0.2, send: 0.4 })); }); },
    riser() { const t = ac.currentTime; noise({ t, d: 1.2, g: 0.22, type: "highpass", f1: 300, f2: 7000, a: 1.0 }); tone({ f: 110, f2: 880, type: "sawtooth", t, a: 0.9, d: 0.35, g: 0.05 }); },
    boom() { tone({ f: 90, f2: 35, d: 0.6, g: 0.6 }); noise({ d: 0.5, g: 0.2, type: "lowpass", f1: 3000, f2: 200 }); },
    sparkle() { for (let i = 0; i < 10; i++) tone({ f: hz(84 + Math.floor(Math.random() * 14)), type: "sine", t: ac.currentTime + i * 0.035, d: 0.22, g: 0.06, send: 0.8 }); },
    connect() { const t = ac.currentTime; [60, 64, 67, 72, 76].forEach((m, i) => tone({ f: hz(m), type: "triangle", t: t + i * 0.03, a: 0.01, d: 1.4, g: 0.12, send: 0.5 })); },
    pop() { tone({ f: 600, f2: 1200, type: "sine", d: 0.08, g: 0.15 }); },
  };
  const guarded = {} as Sfx;
  (Object.keys(raw) as Array<keyof Sfx>).forEach((k) => {
    (guarded as unknown as Record<string, (...args: number[]) => void>)[k] = (...args: number[]) => {
      if (live()) (raw[k] as (...a: number[]) => void)(...args);
    };
  });
  // Synthwave loop (owner heard it in the sandbox and missed it, 12/2): a lookahead scheduler on the same stage bus, so it
  // follows her sound settings, goes quiet with the stage when the call opens, and comes back after.
  const BPM = 104, STEP = 60 / BPM / 4, PROG = [[45, 57, 60, 64], [41, 53, 57, 60], [43, 55, 59, 62], [40, 52, 55, 59]]; // Am F G Em
  let musicTimer = 0, nextStep = 0, step = 0;
  const scheduleMusic = () => {
    if (!live()) { nextStep = ac.currentTime + 0.05; return; } // silent while muted or locked; never queue a backlog
    if (nextStep < ac.currentTime - 0.2) nextStep = ac.currentTime + 0.05; // a sleeping tab skips ahead instead of catching up
    for (let guard = 0; nextStep < ac.currentTime + 0.12 && guard < 16; guard++) {
      const chord = PROG[Math.floor(step / 16) % 4], s16 = step % 16, t = nextStep;
      if (s16 % 2 === 0) tone({ f: hz(chord[0] - 12 + (s16 % 4 === 2 ? 12 : 0)), type: "sawtooth", t, a: 0.005, d: 0.16, g: 0.16, bus: musicBus });
      if (s16 % 4 === 0) tone({ f: 120, f2: 45, t, d: 0.16, g: 0.5, bus: musicBus });
      if (s16 % 4 === 2) noise({ t, d: 0.05, g: 0.06, type: "highpass", f1: 7000, f2: 9000, a: 0.002, bus: musicBus });
      if (s16 % 8 === 4) noise({ t, d: 0.18, g: 0.12, type: "bandpass", f1: 1800, f2: 1200, a: 0.002, bus: musicBus });
      tone({ f: hz([chord[1], chord[2], chord[3], chord[2] + 12][s16 % 4] + 12), type: "square", t, a: 0.003, d: 0.12, g: 0.025, send: 0.5, bus: musicBus });
      if (s16 === 0) chord.slice(1).forEach((m) => tone({ f: hz(m), type: "sawtooth", t, a: 0.4, d: STEP * 15, g: 0.02, bus: musicBus }));
      nextStep += STEP; step++;
    }
  };
  return {
    sfx: guarded,
    startMusic() {
      if (musicTimer || !sheet.soundEnabled) return;
      nextStep = ac.currentTime + 0.05; musicTimer = window.setInterval(scheduleMusic, 25);
      console.log(" 🎮 [neon-picker] [music] [started]");
    },
    setMuted(next) { muted = next; master.gain.setValueAtTime(next || !sheet.soundEnabled ? 0 : 0.8, ac.currentTime); },
    disconnect() { muted = true; if (musicTimer) { window.clearInterval(musicTimer); musicTimer = 0; } master.disconnect(); comp.disconnect(); out.disconnect(); delay.disconnect(); },
  };
}

// =====================================================================
// The stage engine (imperative three.js; React owns only the HUD)
// =====================================================================
type Comp = {
  i: number; entry: NeonPickerEntry; vrm: VRM | null; v0: boolean; mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<string, THREE.AnimationAction>>; ped: THREE.Group; ringM: THREE.MeshStandardMaterial; beamM: THREE.MeshBasicMaterial;
  current: string; sel: number; blinkAt: number; happy: number; lookYaw: number; lookPitch: number; acc: number; shadowOn: boolean | null; back: boolean;
};
type EngineEvents = {
  onProgress(fraction: number): void;
  onReady(): void;
  /** She pressed on: who is in front now, and whether she is still racing past them. */
  onSelecting(index: number, racing: boolean): void;
  onSettle(index: number): void;
  onMode(mode: "browse" | "call"): void;
  onCallPeak(): void;
  onPower(on: boolean): void;
};
type Engine = { goTo(index: number): void; swipe(dir: 1 | -1): void; startCall(): void; togglePower(): void; setPaused(paused: boolean): void; unlockAudio(): void; dispose(): void };

function createNeonEngine(host: HTMLDivElement, glowEl: HTMLDivElement, entries: ReadonlyArray<NeonPickerEntry>, initialIndex: number, events: EngineEvents): Engine {
  const reduceMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const motionName = reduceMotion ? "calm" : "normal";
  const M: Motion = MOTION_LEVELS[motionName];
  log("motion", motionName + (reduceMotion ? " (prefers-reduced-motion)" : ""));

  let disposed = false, ready = false, paused = false, raf = 0;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => { timers.delete(id); if (!disposed) fn(); }, ms);
    timers.add(id);
  };

  // ---- audio ----
  const AC = getSharedAudioContext();
  const audio = createStageAudio(AC);
  const SFX = audio.sfx;
  let audioUnlocked = false;
  const unlockAudio = () => {
    if (audioUnlocked || disposed || paused || !AC) return;
    audioUnlocked = true;
    AC.resume().then(() => { log("audio", "unlocked"); audio.startMusic(); }).catch((err: unknown) => { audioUnlocked = false; console.warn(" 🎮 [neon-picker] [audio] [unlock-failed]", err); });
  };

  // ---- renderer / scene ----
  const size = () => ({ w: Math.max(1, host.clientWidth || window.innerWidth), h: Math.max(1, host.clientHeight || window.innerHeight) });
  let view = size();
  const quality = createNeonQuality(window.devicePixelRatio || 1);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(quality.pr); renderer.setSize(view.w, view.h, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft is deprecated in r183 and falls back to this anyway
  Object.assign(renderer.domElement.style, { position: "absolute", inset: "0", width: "100%", height: "100%", display: "block" });
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, view.w / view.h, 0.05, 200);
  camera.position.copy(CAM_HOME.pos);
  const animators: Array<(t: number, dt: number) => void> = [];

  const GLOW = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d");
    if (x) { const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, "#fff"); g.addColorStop(0.25, "rgba(255,255,255,.6)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
    return new THREE.CanvasTexture(c);
  })();

  // sky + stars
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 vP; void main(){ float h=vP.y; vec3 c=h>.02?mix(vec3(.10,.03,.20),vec3(.02,.004,.06),smoothstep(.02,.6,h)):mix(vec3(.23,.05,.27),vec3(.10,.03,.20),smoothstep(-.2,.02,h)); gl_FragColor=vec4(c,1.); }` })));
  { const p: number[] = []; for (let i = 0; i < 500; i++) { const v = new THREE.Vector3(rand(-1, 1), rand(0.15, 1), rand(-1, -0.1)).normalize().multiplyScalar(80); p.push(v.x, v.y, v.z); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xc8b8ff, size: 0.3, transparent: true, opacity: 0.85 }))); }
  // sun
  const sunM = new THREE.ShaderMaterial({ transparent: true, toneMapped: false, uniforms: { t: { value: 0 }, boost: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float t, boost; varying vec2 vUv; void main(){ vec2 p=vUv-.5; if(length(p)>.5) discard;
      vec3 c=mix(vec3(1.,.16,.55),vec3(1.,.82,.25),smoothstep(.1,.9,vUv.y)); float y=vUv.y;
      if(y<.5 && step(.5, fract((y+t*.04)*14.))<.5) discard; gl_FragColor=vec4(c*(.95+boost),1.); }` });
  const sun = new THREE.Mesh(new THREE.CircleGeometry(9, 96), sunM); sun.position.set(0, 5.5, -50); scene.add(sun);
  // anti-aliased grid floor (speed-controllable for the warp)
  const grid = { offset: 0, speed: 1.2 };
  const gridM = new THREE.ShaderMaterial({ uniforms: { off: { value: 0 }, flash: { value: 0 } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float off, flash; varying vec3 vW; void main(){ vec2 g=vec2(vW.x, vW.z+off); vec2 w=fwidth(g)*1.4+.015;
      vec2 f=abs(fract(g-.5)-.5)/w; float line=1.-min(min(f.x,f.y),1.); float fade=smoothstep(-45.,-2.,vW.z)*.9+.1;
      vec3 base=vec3(.06,.01,.12); vec3 c=mix(base, vec3(1.,.25,.9)*(1.1+flash*2.), line*fade*.8);
      c=mix(c, vec3(.3,.9,1.)*(1.1+flash*2.), line*fade*smoothstep(0.,-30.,vW.z)); gl_FragColor=vec4(c,1.); }` });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 80), gridM); floor.rotation.x = -Math.PI / 2; floor.position.z = -30; scene.add(floor);
  // arches
  const arches: Array<{ m: THREE.MeshStandardMaterial; i: number }> = [];
  for (let i = 0; i < 6; i++) {
    const col = i % 2 ? 0x34e7ff : 0xff3fd2;
    const m = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.5 });
    const a = new THREE.Mesh(new THREE.TorusGeometry(4.6 + i * 0.2, 0.05, 12, 120, Math.PI), m); a.position.set(0, 0, -6.5 - i * 4); scene.add(a);
    arches.push({ m, i });
  }
  // floating cubes
  for (let i = 0; i < 14; i++) {
    const col = [0x34e7ff, 0xff3fd2, 0xffe14d][i % 3];
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: col, emissiveIntensity: 1.4, wireframe: i % 2 === 0 }));
    const side = i % 2 ? 1 : -1; c.position.set(side * rand(4, 9), rand(1, 5), rand(-16, -7)); scene.add(c);
    const sp = rand(0.3, 0.9), by = c.position.y;
    animators.push((t) => { c.rotation.x = t * sp * M.idle; c.rotation.y = t * sp * 1.3 * M.idle; c.position.y = by + Math.sin(t * sp * M.idle + i) * 0.2; });
  }
  // lights (shadow map 1024; only the selected companion casts)
  scene.add(new THREE.HemisphereLight(0xb48cff, 0x222233, 0.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(2, 4, 4); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 }); scene.add(key);
  const rim = new THREE.DirectionalLight(0xff3fd2, 2.0); rim.position.set(-2, 3, -4); scene.add(rim);
  const fill = new THREE.DirectionalLight(0x34e7ff, 1.2); fill.position.set(3, 2, -2); scene.add(fill);
  const faceLight = new THREE.SpotLight(0xffe7c4, 0, 8, 0.35, 0.6); faceLight.position.set(0, 2.4, 3); scene.add(faceLight); scene.add(faceLight.target);
  // ambient sparkle dust
  {
    const n = 120, pos = new Float32Array(n * 3), ph = new Float32Array(n);
    for (let i = 0; i < n; i++) { pos[i * 3] = rand(-7, 7); pos[i * 3 + 1] = rand(0.1, 4); pos[i * 3 + 2] = rand(-10, 2); ph[i] = rand(0, 6.28); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffb8f0, size: 0.06, map: GLOW, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    animators.push((t, dt) => { for (let i = 0; i < n; i++) { pos[i * 3 + 1] += dt * 0.12 * M.idle; pos[i * 3] += Math.sin(t + ph[i]) * dt * 0.1 * M.idle; if (pos[i * 3 + 1] > 4.5) pos[i * 3 + 1] = 0.1; } g.attributes.position.needsUpdate = true; });
  }
  // burst particles + shockwave rings
  type Burst = { p: THREE.Points; g: THREE.BufferGeometry; m: THREE.PointsMaterial; pos: Float32Array; vel: THREE.Vector3[]; age: number; life: number };
  const bursts: Burst[] = [];
  const burst = (origin: THREE.Vector3, color: number, count = 90, speed = 2.6, life = 1.4) => {
    count = Math.round(count * M.call); speed *= Math.min(1, 0.6 + 0.4 * M.call);
    const pos = new Float32Array(count * 3), vel: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) {
      pos.set([origin.x, origin.y, origin.z], i * 3);
      const a = rand(0, Math.PI * 2), up = rand(0.6, 1.6);
      vel.push(new THREE.Vector3(Math.cos(a) * rand(0.4, 1), up, Math.sin(a) * rand(0.4, 1)).multiplyScalar(speed * rand(0.4, 1)));
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color, size: 0.09, map: GLOW, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const p = new THREE.Points(g, m); scene.add(p); bursts.push({ p, g, m, pos, vel, age: 0, life });
  };
  const updateBursts = (dt: number) => {
    for (let k = bursts.length - 1; k >= 0; k--) {
      const b = bursts[k]; b.age += dt;
      for (let i = 0; i < b.vel.length; i++) { b.vel[i].y -= 2.2 * dt; b.vel[i].multiplyScalar(1 - dt * 0.8);
        b.pos[i * 3] += b.vel[i].x * dt; b.pos[i * 3 + 1] += b.vel[i].y * dt; b.pos[i * 3 + 2] += b.vel[i].z * dt; }
      b.g.attributes.position.needsUpdate = true; b.m.opacity = 1 - b.age / b.life;
      if (b.age > b.life) { scene.remove(b.p); b.g.dispose(); b.m.dispose(); bursts.splice(k, 1); }
    }
  };
  type Wave = { r: THREE.Mesh; m: THREE.MeshBasicMaterial; age: number; grow: number };
  const waves: Wave[] = [];
  const shockwave = (origin: THREE.Vector3, color: number, grow = 3.2) => {
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.03, 8, 96), m); r.rotation.x = Math.PI / 2; r.position.copy(origin); r.position.y = 0.13; scene.add(r);
    waves.push({ r, m, age: 0, grow });
  };
  const updateWaves = (dt: number) => {
    for (let k = waves.length - 1; k >= 0; k--) { const w = waves[k]; w.age += dt; const s = 1 + w.age * w.grow; w.r.scale.set(s, s, s); w.m.opacity = 0.8 * Math.min(1, M.call) * Math.max(0, 1 - w.age / 0.9);
      if (w.age > 0.9) { scene.remove(w.r); w.r.geometry.dispose(); w.m.dispose(); waves.splice(k, 1); } }
  };

  // ---- composer: bloom + output + FXAA, no MSAA on the half-float target ----
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(view.w * quality.pr, view.h * quality.pr, { type: THREE.HalfFloatType }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(view.w, view.h), 0.6, 0.45, 0.92); composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const fxaa = new ShaderPass(FXAAShader); composer.addPass(fxaa);
  const applyRenderPR = (next: number) => {
    renderer.setPixelRatio(next); renderer.setSize(view.w, view.h, false);
    composer.setPixelRatio(next); composer.setSize(view.w, view.h);
    fxaa.material.uniforms.resolution.value.set(1 / (view.w * next), 1 / (view.h * next));
  };
  applyRenderPR(quality.pr);
  const onResize = () => {
    const next = size(); if (next.w === view.w && next.h === view.h) return;
    view = next; camera.aspect = view.w / view.h; camera.updateProjectionMatrix(); applyRenderPR(quality.pr);
  };
  const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(onResize) : null;
  if (resizeObserver) resizeObserver.observe(host); else window.addEventListener("resize", onResize);

  // ---- companions on the turntable ----
  const N = entries.length;
  const turns = createNeonTurns(N, Math.max(0, Math.min(N - 1, initialIndex)));
  const state = { mode: "browse" as "browse" | "call" | "hangup", lastInput: 0, callT: 0, flash: 0, glowT: -1, callId: 0, hangT: 0, hangFrom: 0, dolly: 0 };
  const comps: Comp[] = entries.map((entry, i) => {
    const ped = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.56, 0.12, 64), new THREE.MeshStandardMaterial({ color: 0x1a0b2e, roughness: 0.5, metalness: 0.2 }));
    base.position.y = 0.06; base.receiveShadow = true; ped.add(base);
    const ringM = new THREE.MeshStandardMaterial({ color: 0x34e7ff, emissive: 0x34e7ff, emissiveIntensity: 3 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.013, 12, 128), ringM); ring.rotation.x = Math.PI / 2; ring.position.y = 0.125; ped.add(ring);
    const beamM = new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.52, 3.2, 48, 1, true), beamM); beam.position.y = 1.7; ped.add(beam);
    scene.add(ped);
    return { i, entry, vrm: null, v0: false, mixer: null, actions: {}, ped, ringM, beamM, current: "idle_stand", sel: i === turns.sel ? 1 : 0,
      blinkAt: rand(1, 4), happy: 0, lookYaw: 0, lookPitch: 0, acc: 0, shadowOn: null, back: false };
  });
  const play = (c: Comp, name: string, fade = 0.25) => {
    const next = c.actions[name], prev = c.actions[c.current]; if (!next) return;
    next.reset(); next.setLoop(name === "idle_stand" ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); next.clampWhenFinished = true;
    next.play(); if (prev && prev !== next) prev.crossFadeTo(next, fade, false); c.current = name;
  };
  const placeComps = (now: number) => {
    const spots = neonTurntableLayout(N, turns.sel, turns.angle(now));
    comps.forEach((c) => {
      const { x, z, a } = spots[c.i];
      c.ped.position.set(x, 0, z);
      c.back = Math.cos(a) < -0.25; // the back of the turntable: barely visible, so not drawn (keeps the picture sharp)
      if (c.vrm) {
        c.vrm.scene.position.set(x, 0.12, z);
        c.vrm.scene.rotation.y = Math.atan2(camera.position.x - x, camera.position.z - z) * 0.6 + (c.v0 ? Math.PI : 0);
      }
    });
  };

  // ---- loading: VRMs + Mixamo clips; a failed VRM is an empty pedestal, never a blank stage ----
  /** The move that is hers alone when the table stops on her; the others wave. */
  const arrivals = new Map<Comp, ArrivalPose>();
  comps.forEach((c) => { const move = arrivalPose(c.entry.id); if (move) { arrivals.set(c, move); scene.add(move.group); } });
  const clips = [...new Set([...ANIMS, ...[...arrivals.values()].flatMap((move) => move.clips)])], total = clips.length + N;
  let loaded = 0;
  const tick = () => { loaded++; events.onProgress((loaded / total) * 0.6); }; // the rest of the bar is the first drawing
  const vrmLoader = new GLTFLoader(); vrmLoader.register((parser) => new VRMLoaderPlugin(parser));
  const animPromise = Promise.all(clips.map((name) => loadMixamoFbxRoot(`/animations/${name}.fbx`)
    .then((root) => { tick(); return { name, root } as const; })
    .catch((err: unknown) => { tick(); console.warn(` 🎮 [neon-picker] [animation] [failed] name=${name}`, err); return null; })));
  const vrmPromise = Promise.all(entries.map((entry) => loadDressedCompanion({ companionId: entry.id, vrmUrl: entry.vrmUrl, wearing: entry.wearing },
    async (url) => ((await vrmLoader.loadAsync(url)).userData.vrm as VRM | undefined) ?? null, (vrm) => vrm, "neon-picker", () => disposed)
    .then((vrm) => { tick(); return vrm; })
    .catch((err: unknown) => { tick(); console.warn(` 🎮 [neon-picker] [vrm] [failed] id=${entry.id} → empty pedestal`, err); return null; })));
  const powerUp = entries.some((entry) => canPowerUp(entry.id)) ? new PowerUpEffect() : null;
  if (powerUp) scene.add(powerUp.group);
  /** The screen between two steps, so the bar moves; a hidden tab gets no frames, so it never waits for one alone. */
  const nextFrame = () => new Promise<void>((resolve) => { const id = window.setTimeout(resolve, 120); window.requestAnimationFrame(() => { window.clearTimeout(id); resolve(); }); });
  /**
   * Draws every companion once behind the loading screen (owner, 2026-12-28). Her pictures and shaders reach the graphics
   * card the first time she is drawn; that used to happen in the middle of a turn and froze it for up to a second.
   */
  const warm = async () => {
    const began = performance.now(), steps: Array<() => void> = [];
    for (const c of comps) {
      const vrm = c.vrm; if (!vrm) continue;
      const textures = new Set<THREE.Texture>();
      vrm.scene.traverse((o) => {
        const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const held = [...Object.values(m), ...Object.values((m as THREE.ShaderMaterial).uniforms ?? {}).map((u) => u?.value as unknown)];
          for (const value of held) if (value instanceof THREE.Texture && value.image) textures.add(value);
        }
      });
      textures.forEach((texture) => steps.push(() => renderer.initTexture(texture)));
      steps.push(() => {
        comps.forEach((other) => { if (other.vrm) { other.vrm.scene.visible = other === c; castShadow(other, other === c); } });
        if (powerUp && canPowerUp(c.entry.id)) { powerUp.setBody(vrm); powerUp.setPower(1); powerUp.tick(0.05, camera); }
        const arrival = arrivals.get(c); arrival?.preview(vrm);
        composer.render(); powerUp?.clear(); arrival?.stop();
      });
    }
    let shown = performance.now();
    for (const [i, step] of steps.entries()) {
      step(); renderer.getContext().finish(); // really done now, not in the first frame she sees
      if (performance.now() - shown < 30 && i < steps.length - 1) continue; // small ones share a frame
      events.onProgress(0.6 + (0.4 * (i + 1)) / steps.length);
      await nextFrame(); if (disposed) return;
      shown = performance.now();
    }
    log("warm-up", `done steps=${steps.length} ms=${Math.round(performance.now() - began)}`);
  };
  const castShadow = (c: Comp, on: boolean) => { c.vrm?.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) mesh.castShadow = on; }); c.shadowOn = on; };
  Promise.all([animPromise, vrmPromise]).then(async ([animRoots, vrms]) => {
    if (disposed) { vrms.forEach((vrm) => { if (vrm) VRMUtils.deepDispose(vrm.scene); }); return; }
    let vrmCount = 0;
    comps.forEach((c, i) => {
      const vrm = vrms[i]; if (!vrm) return;
      vrmCount++;
      c.vrm = vrm; c.v0 = isV0(vrm);
      vrm.scene.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.castShadow = false; mesh.frustumCulled = false; } });
      scene.add(vrm.scene);
      const mixer = new THREE.AnimationMixer(vrm.scene); c.mixer = mixer;
      animRoots.forEach((entry) => {
        if (!entry || entry.root.animations.length === 0) return;
        if (!(ANIMS as readonly string[]).includes(entry.name) && !arrivals.get(c)?.clips.includes(entry.name)) return;
        // animations[0] can be an empty placeholder: take the clip with the most tracks (sandbox finding).
        const src = entry.root.animations.reduce((m, x) => (x.tracks.length > m.tracks.length ? x : m));
        const clip = src.tracks.length ? retargetMixamoClipToVrm(src, entry.root, vrm) : null;
        if (!clip) return;
        clip.name = entry.name; c.actions[entry.name] = mixer.clipAction(clip);
      });
      mixer.addEventListener("finished", (e) => { if (e.action !== c.actions.idle_stand) play(c, "idle_stand", 0.4); });
      const idle = c.actions.idle_stand;
      if (idle) { idle.play(); idle.time = rand(0, idle.getClip().duration); }
      vrm.springBoneManager?.joints.forEach((j) => { j.center = vrm.scene; });
    });
    placeComps(clock.elapsedTime);
    comps.forEach((c) => c.vrm?.springBoneManager?.reset());
    // Pre-build the call effects off-camera so their shaders compile at load, not mid-call.
    burst(new THREE.Vector3(500, 0, 0), 0xffffff, 2, 0.1, 0.05); shockwave(new THREE.Vector3(500, 0, 0), 0xffffff);
    await warm(); if (disposed) return;
    ready = true;
    log("load", `done vrms=${vrmCount}/${N} anims=${animRoots.filter(Boolean).length}/${clips.length}`);
    events.onReady();
    state.lastInput = clock.elapsedTime;
    startLoop();
  }).catch((err: unknown) => {
    console.error(" 🎮 [neon-picker] [load] [failed]", err);
    if (disposed) return;
    ready = true; events.onReady(); startLoop(); // the stage itself still shows: pedestals, grid, sun
  });

  // ---- interactions ----
  let arriving: ArrivalPose | null = null, arrivalRun = 0;
  /** `quiet`: her power-up brings its own recorded sound and its own fire. */
  const startArrival = (c: Comp, quiet = false) => {
    const move = arrivals.get(c); if (!move || !c.vrm) return false;
    const run = ++arrivalRun;
    arriving = move; move.start(c.vrm, M.call); log("arrival", `start companion=${c.entry.id}`);
    if (!quiet && canPowerUp(c.entry.id)) powerUp?.setBody(c.vrm);
    move.cues.forEach((cue) => later(() => {
      if (!arriving || run !== arrivalRun) return;
      if (cue.sound && !quiet) SFX[cue.sound](); if (cue.clip) play(c, cue.clip, 0.3); if (cue.sparks !== undefined) burst(move.focus, cue.sparks, 36, 1.3, 0.9);
    }, cue.at * 1000));
    return true;
  };
  const endArrival = (why: string) => { if (!arriving) return; arriving.stop(); arriving = null; if (!power) powerUp?.setPower(0); log("arrival", `stopped (${why})`); };
  const settle = () => {
    const c = comps[turns.sel]; c.happy = 1; SFX.chime();
    if (!startArrival(c)) play(c, "wave", 0.3);
    burst(c.ped.position.clone().setY(0.2), 0xffe14d, 40, 1.6, 1.0);
    log("select", `settled index=${turns.sel} companion=${c.entry.id}`);
    events.onSettle(turns.sel);
  };
  /** Leaves whoever was in front: her fire goes out and she goes back to standing. */
  const leave = (index: number) => {
    endPower("switched away"); endArrival("switched away"); state.lastInput = clock.elapsedTime;
    if (comps[index].current !== "idle_stand") play(comps[index], "idle_stand", 0.4);
    events.onSelecting(turns.sel, turns.quick);
  };
  const swipe = (dir: 1 | -1) => {
    if (!ready || paused || state.mode !== "browse" || N < 2) return;
    const before = turns.sel; turns.press(dir, clock.elapsedTime); leave(before);
    SFX.whoosh(dir);
    const press = turns.count; // only the turn she stops on lands
    later(() => { if (press === turns.count && state.mode === "browse") SFX.land(); }, turns.quick ? 300 : 560);
  };
  const goTo = (index: number) => {
    if (!ready || N < 2 || state.mode !== "browse") return;
    const before = turns.sel; if (!turns.goTo(index, clock.elapsedTime)) return;
    leave(before); log("select", `external index=${index}`);
  };
  /** Her power-up: fire, sound and move start on the tap; the next tap, a turn, the call or its own end puts it out. */
  let power: { by: Comp; stopSound(): void; until: number } | null = null;
  const endPower = (why: string) => {
    if (!power) return;
    const { by, stopSound } = power; power = null; stopSound(); powerUp?.setPower(0);
    events.onPower(false); log("power-up", `off companion=${by.entry.id} (${why})`);
  };
  const togglePower = () => {
    if (!ready || paused || state.mode !== "browse") return;
    if (power) { endPower("tapped again"); endArrival("tapped again"); return; }
    const c = comps[turns.sel], move = powerUpMove(c.entry.id); if (!move || !powerUp || !c.vrm) return;
    endArrival("power-up"); unlockAudio(); powerUp.setBody(c.vrm); powerUp.setPower(1); if (c.current !== "idle_stand") play(c, "idle_stand", 0.3); startArrival(c, true);
    const mine = { by: c, stopSound: playPowerUpSound(c.entry.id), until: clock.elapsedTime + POWER_UP_SECONDS }; power = mine;
    const foot = () => c.ped.position.clone().setY(0.25);
    ([[0.5, () => shockwave(c.ped.position, 0xff9a1c, 1.3)], [0.75, () => burst(foot(), 0xffb02e, 90, 2.4, 1.6)], [2.4, () => burst(foot(), 0xffe14d, 60, 2, 1.6)]] as Array<[number, () => void]>)
      .forEach(([s, fn]) => later(() => { if (power === mine) fn(); }, s * 1000));
    events.onPower(true); log("power-up", `on companion=${c.entry.id}`);
  };
  const timeline = (steps: Array<[number, () => void]>) => {
    const id = state.callId;
    steps.forEach(([s, fn]) => later(() => { if (state.callId === id && state.mode === "call") fn(); }, s * 1000));
  };
  const hangUp = (why: string) => {
    if (state.mode !== "call") return;
    const c = comps[turns.sel]; state.callId++;
    state.mode = "hangup"; state.hangT = clock.elapsedTime; state.hangFrom = state.dolly; state.glowT = -1; state.flash = 0;
    play(c, "idle_stand", 0.4); SFX.whoosh(-1);
    events.onMode("browse");
    log("call", `back to browse (${why})`);
  };
  const startCall = () => {
    if (!ready || paused || state.mode !== "browse") return;
    unlockAudio(); endPower("call"); endArrival("call");
    if (!turns.settled) { turns.stop(); events.onSettle(turns.sel); } // she called the one in front before the turn settled
    state.mode = "call"; state.callT = clock.elapsedTime; const c = comps[turns.sel]; state.callId++;
    events.onMode("call");
    log("call", `ring companion=${c.entry.id}`);
    SFX.ring(); c.happy = 1;
    play(c, "surprise_jump", 0.2);
    timeline([
      [0.35, () => SFX.riser()],
      [0.55, () => { shockwave(c.ped.position, 0xffe14d); burst(c.ped.position.clone().setY(0.25), 0xffe14d, 140, 3.2, 1.6); burst(c.ped.position.clone().setY(0.25), 0xff3fd2, 80, 2.4, 1.4); SFX.sparkle(); }],
      [1.25, () => { SFX.boom(); shockwave(c.ped.position, 0xff3fd2); }],
      [1.35, () => play(c, "wave", 0.3)],
      [2.55, () => { SFX.connect(); state.glowT = clock.elapsedTime; }],
      [2.9, () => {
        log("call", `glow peak → onCall companion=${c.entry.id}`);
        events.onCallPeak();
        const id = state.callId;
        later(() => { if (!paused && state.callId === id && state.mode === "call") hangUp("call screen did not open"); }, CALL_OPEN_WATCHDOG_MS);
      }],
    ]);
  };

  // ---- frame loop ----
  const clock = new THREE.Clock();
  const pointer = new THREE.Vector2(0, 0);
  const lookTarget = new THREE.Vector3(0, 1.3, 5);
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3();
  const headQ = new THREE.Quaternion(), eul = new THREE.Euler();
  const RING_BLUE = new THREE.Color(0x34e7ff), RING_GOLD = new THREE.Color(0xffe14d);
  let fidgetIdx = 0, frameNo = 0, nextPr: number | null = null;
  const frame = () => {
    raf = 0;
    if (disposed || paused) return;
    const rawDt = clock.getDelta(), dt = Math.min(rawDt, 0.05), t = clock.elapsedTime;
    animators.forEach((a) => a(t, dt));
    if (turns.settle(t) && state.mode === "browse") settle();
    if (power && t >= power.until) endPower("burned out");
    if (arriving) { arriving.tick(dt); if (!power) powerUp?.setPower(arriving.aura); if (!arriving.active) { arriving = null; log("arrival", "done"); } }
    if (power || arriving) state.lastInput = t;
    placeComps(t);

    // call choreography: camera push-in, warp, arches, ring beam
    const ct = state.mode === "call" ? t - state.callT : -1;
    const hangK = state.mode === "hangup" ? clamp01((t - state.hangT) / 1.1) : 0;
    const dolly = state.mode === "hangup" ? state.hangFrom * (1 - ease(hangK)) : ct < 0 ? 0 : ease(clamp01((ct - 0.7) / 1.9));
    state.dolly = dolly; if (state.mode === "hangup" && hangK >= 1) { state.mode = "browse"; state.lastInput = t; }
    const sc = comps[turns.sel], racing = turns.quick && !turns.settled;
    const target = sc.vrm ? sc.vrm.scene.position : sc.ped.position;
    camPos.copy(CAM_HOME.pos).lerp(tmp.set(target.x, 1.4, target.z + 2.3), dolly);
    camLook.copy(CAM_HOME.look).lerp(tmp.set(target.x, 1.3, target.z), dolly);
    camPos.x += Math.sin(t * 0.15) * 0.12 * M.idle * (1 - dolly);
    camPos.y += ct > 0 && ct < 1.4 ? Math.sin(ct * 50) * 0.006 * M.shake * clamp01((1.4 - ct) * 2) * clamp01((ct - 1.2) * 10) : 0; // tiny boom shake
    camera.position.copy(camPos); camera.fov = 30 - 4 * dolly; camera.updateProjectionMatrix(); camera.lookAt(camLook);
    grid.speed = 1.2 * M.idle + (ct < 0 ? 0 : 14 * M.call * Math.sin(Math.PI * clamp01((ct - 0.3) / 2.2)));
    grid.offset += grid.speed * dt; gridM.uniforms.off.value = grid.offset;
    gridM.uniforms.flash.value = ct < 0 ? 0 : 0.6 * Math.min(1, M.call) * Math.max(0, 1 - Math.abs(ct - 1.3) * 1.6);
    sunM.uniforms.t.value = t; sunM.uniforms.boost.value = ct < 0 ? 0 : 0.5 * Math.min(1, M.call) * Math.max(0, 1 - Math.abs(ct - 1.3) * 1.5);
    arches.forEach((a) => {
      const cascade = ct < 0 ? 0 : Math.max(0, 1 - Math.abs(ct - (0.4 + (5 - a.i) * 0.13)) * 3);
      a.m.emissiveIntensity = 1.0 + 0.8 * M.idle * Math.max(0, Math.sin(t * 1.6 - a.i * 0.8)) + cascade * 2.5 * M.call;
    });
    faceLight.intensity = 1.1 * dolly; faceLight.target.position.set(target.x, 1.35, target.z); faceLight.position.set(target.x, 2.4, target.z + 3);
    bloom.strength = 0.6 * (1 - 0.45 * dolly) * (1 - 0.4 * (powerUp?.power ?? 0)) /* her face stays readable in the fire */ + (ct < 0 ? 0 : 0.25 * Math.min(1, M.call) * Math.max(0, 1 - Math.abs(ct - 1.3)));
    // connect glow: warm, low-contrast, 0.35 s rise / 0.9 s fall = one slow swell, never a strobe
    { const gt = state.glowT < 0 ? -1 : t - state.glowT; state.flash = gt < 0 ? 0 : M.glow * (gt < 0.35 ? ease(gt / 0.35) : Math.max(0, 1 - (gt - 0.35) / 0.9)); }
    glowEl.style.opacity = state.flash > 0.002 ? state.flash.toFixed(3) : "0";

    // per companion: selection glow, blink, expressions, look-at
    lookTarget.set(pointer.x * 3, 1.3 + pointer.y * 1.2, camera.position.z);
    if (dolly > 0.5) lookTarget.copy(camera.position);
    frameNo++;
    comps.forEach((c) => {
      const isSel = c.i === turns.sel, lit = isSel && !racing;
      c.sel += ((lit ? 1 : 0) - c.sel) * Math.min(1, dt * 6);
      const callDim = state.mode === "call" && !isSel ? clamp01(ct * 2) : 0;
      const shown = isSel || (dolly < 0.8 && !c.back); c.ped.visible = shown;
      c.ringM.color.copy(RING_BLUE).lerp(RING_GOLD, c.sel); c.ringM.emissive.copy(c.ringM.color);
      c.ringM.emissiveIntensity = (2.2 + 1.2 * c.sel + 0.6 * M.idle * Math.sin(t * 2 + c.i) * c.sel) * (1 - callDim * 0.85) + (isSel && ct > 0 ? 3 * M.call * Math.max(0, 1 - Math.abs(ct - 0.6) * 1.5) : 0);
      c.beamM.opacity = isSel ? ((0.05 + 0.03 * Math.sin(t * 2)) * c.sel + (ct > 0 ? 0.12 * Math.max(0, 1 - Math.abs(ct - 0.8) * 1.2) : 0)) * (1 - dolly) * (1 - (powerUp?.power ?? 0)) : 0; // the fire takes the beam's place
      const vrm = c.vrm; if (!vrm || !c.mixer) return;
      if (c.shadowOn !== lit) castShadow(c, lit); // only the selected one casts
      vrm.scene.visible = shown; // one-on-one at the push-in (and less GPU work)
      // Back-row companions animate every other frame (elapsed time carried over); the selected one always runs. The
      // whole block is skipped together because the look-at below multiplies onto the mixer's pose.
      c.acc = Math.min(0.5, c.acc + dt);
      if (!shown) return; // hidden companions don't animate at all
      if (!isSel && c.sel < 0.05 && (frameNo + c.i) % 2) return;
      const cdt = c.acc; c.acc = 0;
      c.mixer.update(cdt); if (isSel) arriving?.pose();
      const em = vrm.expressionManager;
      if (em) {
        c.blinkAt -= cdt; let blink = 0; if (c.blinkAt < 0.12 && c.blinkAt > 0) blink = Math.sin(((0.12 - c.blinkAt) / 0.12) * Math.PI); if (c.blinkAt <= 0) c.blinkAt = rand(2, 5);
        c.happy = Math.max(0, c.happy - cdt * 0.25);
        em.setValue("blink", c.happy > 0.4 ? 0 : blink); em.setValue("happy", Math.min(0.85, c.happy)); em.setValue("aa", isSel && arriving ? arriving.mouth : 0);
      }
      // head look toward pointer/camera (additive on top of the animation)
      const head = vrm.humanoid?.getNormalizedBoneNode("head");
      if (head) {
        const look = (isSel && arriving?.lookAt) || lookTarget;
        const hp = head.getWorldPosition(tmp); const dx = look.x - hp.x, dz = look.z - hp.z, dy = look.y - hp.y;
        const yawW = Math.atan2(dx, dz) - (vrm.scene.rotation.y - (c.v0 ? Math.PI : 0)); const pitch = Math.atan2(dy, Math.hypot(dx, dz));
        const wgt = 0.35 + 0.65 * c.sel;
        c.lookYaw += (THREE.MathUtils.clamp(yawW, -0.6, 0.6) * wgt - c.lookYaw) * Math.min(1, cdt * 5);
        c.lookPitch += (THREE.MathUtils.clamp(pitch, -0.3, 0.3) * wgt - c.lookPitch) * Math.min(1, cdt * 5);
        const sgn = c.v0 ? -1 : 1;
        head.quaternion.multiply(headQ.setFromEuler(eul.set(-c.lookPitch * sgn * 0.7, c.lookYaw * 0.7, 0)));
      }
      vrm.update(cdt);
    });

    // idle fidget on the selected companion
    if (state.mode === "browse" && t - state.lastInput > M.fidget && sc.current === "idle_stand" && sc.actions.idle_stand) {
      play(sc, FIDGETS[fidgetIdx++ % FIDGETS.length], 0.35); sc.happy = 0.8; SFX.pop(); state.lastInput = t;
    }
    updateBursts(dt); updateWaves(dt); powerUp?.tick(dt, camera);
    composer.render();
    // Changing the resolution costs one long frame, so it waits until she has stopped choosing and nothing is burning or growing.
    if (nextPr === null) { nextPr = stepNeonQuality(quality, rawDt, t, state.mode === "call" && t - state.callT < 4); }
    if (nextPr !== null && turns.settled && !power && !arriving && state.mode === "browse" && t - state.lastInput > 3) {
      log("quality", `${renderer.getPixelRatio().toFixed(2)} -> ${nextPr.toFixed(2)} (${(1 / Math.max(quality.lastAvg, 1e-3)).toFixed(0)} fps)`); applyRenderPR(nextPr); nextPr = null;
    }
    raf = window.requestAnimationFrame(frame);
  };
  const startLoop = () => {
    if (disposed || paused || !ready || raf) return;
    clock.getDelta(); // drop the paused gap so it neither jumps the animation nor reads as a slow frame
    raf = window.requestAnimationFrame(frame);
  };

  const setPaused = (next: boolean) => {
    if (next === paused || disposed) return;
    paused = next;
    if (paused) {
      if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
      endPower("paused"); endArrival("paused"); powerUp?.clear(); audio.setMuted(true);
      log("paused", "loop stopped, stage sound muted");
      return;
    }
    audio.setMuted(false);
    if (audioUnlocked && AC) AC.resume().catch((err: unknown) => console.warn(" 🎮 [neon-picker] [audio] [resume-failed]", err));
    if (state.mode === "call") hangUp("call screen closed"); // camera glides home
    log("resumed", `mode=${state.mode}`);
    startLoop();
  };

  // ---- input (stage surface + keys); HUD buttons call the engine directly ----
  let dragX: number | null = null;
  const toNdc = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -((e.clientY - r.top) / Math.max(1, r.height)) * 2 + 1);
  };
  const onPointerMove = (e: PointerEvent) => { toNdc(e); state.lastInput = clock.elapsedTime; };
  const onPointerDown = (e: PointerEvent) => { unlockAudio(); dragX = e.clientX; };
  const onPointerUp = (e: PointerEvent) => {
    const dx = e.clientX - (dragX ?? e.clientX); dragX = null;
    if (Math.abs(dx) > 60) { swipe(dx < 0 ? 1 : -1); return; }
    if (state.mode !== "browse") return;
    SFX.tap();
    const r = host.getBoundingClientRect(), x = e.clientX - r.left; // tapping a side companion turns toward it
    if (x < r.width * 0.33) swipe(-1); else if (x > r.width * 0.67) swipe(1);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    unlockAudio();
    if (paused) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.("button, input, textarea, select, [contenteditable='true']")) return; // a focused control owns its keys
    if (e.key === "ArrowRight") { e.preventDefault(); swipe(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); swipe(-1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); startCall(); }
  };
  const onFirstGesture = () => unlockAudio();
  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("pointerup", onPointerUp);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("pointerdown", onFirstGesture, { capture: true });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    endPower("closed"); endArrival("closed"); powerUp?.dispose(); arrivals.forEach((move) => move.dispose());
    if (raf) window.cancelAnimationFrame(raf); raf = 0;
    timers.forEach((id) => window.clearTimeout(id)); timers.clear();
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerdown", onPointerDown);
    host.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("pointerdown", onFirstGesture, { capture: true });
    resizeObserver?.disconnect(); window.removeEventListener("resize", onResize);
    comps.forEach((c) => { c.mixer?.stopAllAction(); if (c.vrm) VRMUtils.deepDispose(c.vrm.scene); });
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material; if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
    });
    GLOW.dispose();
    bloom.dispose(); fxaa.dispose(); composer.dispose();
    renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    audio.disconnect(); // the shared game-sound context stays open for everything else
    log("dispose", "done");
  };

  return { goTo, swipe, startCall, togglePower, setPaused, unlockAudio, dispose };
}

// =====================================================================
// React component: canvas host + DOM HUD (arrows, gold call button, roster dots) + loading sun
// =====================================================================
const HUD_CSS = `
@keyframes neon-picker-breathe { 0%,100% { transform: translateX(-50%) scale(1); box-shadow: 0 0 18px rgba(255,225,77,.55); } 50% { transform: translateX(-50%) scale(1.025); box-shadow: 0 0 30px rgba(255,225,77,.75); } }
@keyframes neon-picker-pulse { 0%,100% { transform: translateY(-50%) scale(1); } 50% { transform: translateY(-50%) scale(1.04); } }
@keyframes neon-picker-sun { 50% { transform: scale(1.07); box-shadow: 0 0 80px 26px rgba(255,210,63,.7), 0 0 170px 60px rgba(255,63,210,.32); } }
@media (prefers-reduced-motion: reduce) { .neon-picker-anim { animation: none !important; } }
`;

const arrowStyle = (side: "left" | "right"): CSSProperties => ({
  position: "absolute", top: "48%", [side]: 40, width: 60, height: 60, borderRadius: "50%",
  border: "2px solid rgba(255,255,255,0.5)", background: "rgba(255,255,255,0.14)", color: "#fff",
  display: "grid", placeItems: "center", cursor: "pointer", padding: 0, transform: "translateY(-50%)",
  animation: `neon-picker-pulse 2.4s ease-in-out ${side === "left" ? "0s" : "0.6s"} infinite`,
});

export function NeonPickerStage({ entries, selectedIndex, onSelect, onCall, paused, action = "call" }: NeonPickerStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const callbacksRef = useRef({ onSelect, onCall });
  callbacksRef.current = { onSelect, onCall };
  const selectedRef = useRef(selectedIndex);
  selectedRef.current = selectedIndex;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const [hudIndex, setHudIndex] = useState(selectedIndex);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<"browse" | "call">("browse");
  const [racing, setRacing] = useState(false), [powered, setPowered] = useState(false);
  // The engine is rebuilt only when the roster itself changes, not on every parent render.
  const rosterKey = useMemo(() => entries.map((e) => `${e.id}|${e.vrmUrl}|${e.wearing?.outfitItemId ?? ""}|${e.wearing?.accessoryItemId ?? ""}`).join(","), [entries]);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  useEffect(() => {
    const host = hostRef.current, glow = glowRef.current;
    if (!host || !glow) return;
    const roster = entriesRef.current;
    log("mount", `companions=${roster.length}`);
    setReady(false); setProgress(0); setMode("browse"); setHudIndex(selectedRef.current); setRacing(false); setPowered(false);
    let engine: Engine;
    try {
      engine = createNeonEngine(host, glow, roster, selectedRef.current, {
        onProgress: (f) => setProgress(f),
        onReady: () => setReady(true),
        onSelecting: (i, past) => { setHudIndex(i); setRacing(past); },
        onSettle: (i) => { setRacing(false); callbacksRef.current.onSelect(i); },
        onPower: setPowered,
        onMode: (m) => setMode(m),
        onCallPeak: () => callbacksRef.current.onCall(),
      });
    } catch (err) {
      console.error(" 🎮 [neon-picker] [mount] [failed]", err);
      return;
    }
    engineRef.current = engine;
    engine.setPaused(pausedRef.current);
    return () => { engine.dispose(); engineRef.current = null; };
  }, [rosterKey]);

  useEffect(() => { engineRef.current?.goTo(selectedIndex); }, [selectedIndex, ready]);
  useEffect(() => { engineRef.current?.setPaused(paused); }, [paused]);

  const current = entries[hudIndex] ?? entries[0];
  const browsing = mode === "browse" && ready;
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

  return (
    <div
      ref={hostRef}
      data-testid="neon-picker-stage"
      style={{ position: "absolute", inset: 0, zIndex: 1, overflow: "hidden", background: "#05010f", touchAction: "none", userSelect: "none" }}
    >
      <style>{HUD_CSS}</style>
      <div
        ref={glowRef}
        aria-hidden
        style={{ position: "absolute", inset: 0, pointerEvents: "none", opacity: 0, zIndex: 2,
          background: "radial-gradient(circle at 50% 45%, rgba(255,214,170,1) 0%, rgba(255,120,200,0.4) 70%)" }}
      />
      <div style={{ position: "absolute", inset: 0, zIndex: 3, pointerEvents: "none", opacity: browsing ? 1 : 0, transition: "opacity .5s" }}>
        {entries.length > 1 && (
          <>
            <button type="button" aria-label="Previous companion" className="neon-picker-anim" style={{ ...arrowStyle("left"), pointerEvents: browsing ? "auto" : "none" }}
              onPointerDown={stop} onPointerUp={stop} onClick={() => engineRef.current?.swipe(-1)}>
              <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden><path d="M6 11 L15 2 L15 20 Z" fill="#fff" /></svg>
            </button>
            <button type="button" aria-label="Next companion" className="neon-picker-anim" style={{ ...arrowStyle("right"), pointerEvents: browsing ? "auto" : "none" }}
              onPointerDown={stop} onPointerUp={stop} onClick={() => engineRef.current?.swipe(1)}>
              <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden><path d="M16 11 L7 2 L7 20 Z" fill="#fff" /></svg>
            </button>
          </>
        )}
        {current && (
          <button
            type="button"
            aria-label={`${action === "battle" ? "Battle with" : "Call"} ${current.name}`}
            className="neon-picker-anim"
            onPointerDown={stop}
            onPointerUp={stop}
            onClick={() => engineRef.current?.startCall()}
            style={{
              position: "absolute", left: "50%", bottom: 190, width: 230, height: 70, borderRadius: 24, padding: 0,
              border: "2.5px solid rgba(255,225,77,0.85)", background: "linear-gradient(180deg, rgba(60,20,90,0.85), rgba(25,8,45,0.85))",
              color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", gap: 12, cursor: "pointer",
              font: '800 26px "Nunito", system-ui, sans-serif', pointerEvents: browsing ? "auto" : "none",
              transform: "translateX(-50%)", animation: "neon-picker-breathe 2.4s ease-in-out infinite",
            }}
          >
            {action === "battle" ? <span aria-hidden style={{ fontSize: 32, lineHeight: 1 }}>⚔️</span> : (
              <svg width="38" height="22" viewBox="0 0 38 22" aria-hidden>
                <rect x="0" y="1" width="26" height="20" rx="5" fill="#ffe14d" />
                <path d="M28 11 L38 4 L38 18 Z" fill="#ffe14d" />
              </svg>
            )}
            <span style={{ opacity: racing ? 0 : 1, transition: "opacity .15s" }}>{current.name}</span>
          </button>
        )}
        {current && action === "call" && canPowerUp(current.id) && !racing && (
          <PowerUpButton name={current.name} on={powered} onClick={() => engineRef.current?.togglePower()}
            style={{ position: "absolute", left: "calc(50% + 133px)", bottom: 190, pointerEvents: browsing ? "auto" : "none" }} />
        )}
        {entries.length > 1 && (
          <div aria-hidden style={{ position: "absolute", left: "50%", bottom: 280, transform: "translateX(-50%)", display: "flex", gap: 10, alignItems: "center" }}>
            {entries.map((e, i) => (
              <span key={e.id + i} style={{ width: i === hudIndex ? 12 : 8, height: i === hudIndex ? 12 : 8, borderRadius: "50%",
                background: i === hudIndex ? "#ffe14d" : "rgba(255,255,255,0.4)", transition: "all .25s" }} />
            ))}
          </div>
        )}
      </div>
      <div
        role="status"
        aria-live="polite"
        aria-label={ready ? "Companions ready" : "Loading companions"}
        style={{ position: "absolute", inset: 0, zIndex: 4, display: "grid", placeItems: "center", alignContent: "center", gap: 34,
          background: "radial-gradient(circle at 50% 42%, #3a1a5e, #0b0418 70%)", opacity: ready ? 0 : 1, pointerEvents: ready ? "none" : "auto",
          transition: "opacity .6s" }}
      >
        <div className="neon-picker-anim" style={{ width: 150, height: 150, borderRadius: "50%", background: "radial-gradient(circle, #fff7c2, #ffd23f 55%, #ff9f1c)",
          boxShadow: "0 0 60px 18px rgba(255,210,63,.55), 0 0 140px 50px rgba(255,63,210,.25)", animation: "neon-picker-sun 2.4s ease-in-out infinite" }} />
        <div style={{ width: 260, height: 10, borderRadius: 5, background: "rgba(255,255,255,.12)", overflow: "hidden" }}>
          <i style={{ display: "block", height: "100%", width: `${Math.round(progress * 100)}%`, background: "linear-gradient(90deg, #34e7ff, #ff3fd2)", transition: "width .3s" }} />
        </div>
      </div>
    </div>
  );
}

export default NeonPickerStage;
