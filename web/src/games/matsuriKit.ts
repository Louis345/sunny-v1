/**
 * What the two festival prize games share: paper lanterns, petals, the soft-light picture and the small plucked notes.
 * The round itself (start, end, the one report) is matsuriRound.ts.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { playSynth } from "../utils/gameSfx";
import { openRound, type Round, type Show } from "./matsuriRound";

export const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
export const mat = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
export function put(to: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, cast = true) { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; to.add(o); return o; }
export const rbox = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 3, r);
export function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
export function sky(stops: [number, string][]) { return canvasTex(8, 512, (x) => { const g = x.createLinearGradient(0, 0, 0, 512); stops.forEach(([a, c]) => g.addColorStop(a, c)); x.fillStyle = g; x.fillRect(0, 0, 8, 512); }); }
const lanternTex = new Map<string, THREE.Texture>();
/** A paper lantern: ribbed, lit from inside, one letter on the front. */
export function lantern(ch: string, color = "#ff5a3c", glow = 1.1) {
  const key = ch + color; let t = lanternTex.get(key);
  if (!t) { t = canvasTex(512, 256, (x) => { x.fillStyle = color; x.fillRect(0, 0, 512, 256); for (let i = 0; i < 12; i++) { x.fillStyle = "rgba(70,0,0,.28)"; x.fillRect(0, i * 22, 512, 4); } x.fillStyle = "#fff6dc"; x.font = "900 104px 'Hiragino Maru Gothic ProN',sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(ch, 384, 132); x.fillText(ch, 128, 132); }); lanternTex.set(key, t); }
  const g = new THREE.Group(), b = put(g, new THREE.SphereGeometry(0.24, 32, 24), mat("#fff", { map: t, emissiveMap: t, emissive: "#fff", emissiveIntensity: glow }), 0, 0, 0, false); b.scale.y = 1.25; b.rotation.y = Math.PI;
  const dark = mat("#22160f"); for (const y of [0.29, -0.29]) put(g, new THREE.CylinderGeometry(0.1, 0.1, 0.05, 24), dark, 0, y, 0, false); return g;
}
/** Petals drifting through the picture. */
export function petals(scene: THREE.Scene, n: number, box: [number, number, number], color = "#ffb7d0") {
  const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(0.07, 0.04, 0.07, 0.13, 0, 0.17); s.bezierCurveTo(-0.07, 0.13, -0.07, 0.04, 0, 0);
  const mesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(s, 6), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }), n); mesh.frustumCulled = false; scene.add(mesh);
  const p = Array.from({ length: n }, () => ({ x: rnd(-box[0], box[0]), y: rnd(0, box[1]), z: rnd(-box[2], box[2]), s: rnd(0.3, 0.8), a: rnd(0, 6) })), o = new THREE.Object3D();
  return (t: number, dt: number, wind = 0) => { p.forEach((q, i) => { q.y -= q.s * dt; q.x += Math.sin(t + q.a) * 0.4 * dt; q.z += wind * dt; if (q.y < -1) q.y = box[1]; if (q.z > box[2]) q.z = -box[2]; o.position.set(q.x, q.y, q.z); o.rotation.set(t * q.s * 2 + q.a, t + q.a, q.a); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }); mesh.instanceMatrix.needsUpdate = true; };
}
const hz = (step: number) => 392 * 2 ** (([0, 2, 5, 7, 9][step % 5] + 12 * Math.floor((step % 10) / 5)) / 12);
/** Small plucked notes of a five-note scale, one after another, only once she has touched the screen. */
export function pluck(steps: number | number[], loud = 0.16) {
  if (!navigator.userActivation?.hasBeenActive) return;
  playSynth("matsuri-pluck", (a, out) => [steps].flat().forEach((step, i) => { const t = a.currentTime + 0.005 + i * 0.11; for (const [m, g] of [[1, loud], [2.01, loud * 0.35], [3.02, loud * 0.15]]) { const o = a.createOscillator(), v = a.createGain(); o.type = "triangle"; o.frequency.value = hz(step) * m; v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(0.0001, t + 0.9 / m); o.connect(v).connect(out); o.start(t); o.stop(t + 1); } }));
}
/** A soft low sound: a slip, or an empty net. */
export function thud(loud = 0.14) { if (navigator.userActivation?.hasBeenActive) playSynth("matsuri-thud", (a, out) => { const t = a.currentTime + 0.005, o = a.createOscillator(), v = a.createGain(); o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.2); v.gain.setValueAtTime(loud, t); v.gain.exponentialRampToValueAtTime(0.0001, t + 0.25); o.connect(v).connect(out); o.start(t); o.stop(t + 0.27); }); }
/** Little lights that fly out and fall. */
export function sparks(scene: THREE.Scene) {
  const geo = new THREE.OctahedronGeometry(0.07), mats = ["#ffe9a0", "#ff8ab0", "#8fe3ff", "#ffb13c"].map((color) => new THREE.MeshBasicMaterial({ color })), live: { m: THREE.Mesh; v: THREE.Vector3; life: number; full: number; size: number }[] = [];
  return { burst(x: number, y: number, z: number, n: number, out = 2, life = 0.5, size = 1, color = 0) { for (let i = 0; i < n && live.length < 260; i++) { const m = new THREE.Mesh(geo, mats[color % 4]); m.position.set(x, y, z); scene.add(m); live.push({ m, v: new THREE.Vector3(rnd(-out, out), rnd(0, out * 1.5), rnd(-out, out)), life, full: life, size }); } },
    move(dt: number) { for (let i = live.length - 1; i >= 0; i--) { const s = live[i]; s.life -= dt; s.v.y -= 6 * dt; s.m.position.addScaledVector(s.v, dt); s.m.scale.setScalar(Math.max(0.01, s.life / s.full) * s.size); if (s.life <= 0) { scene.remove(s.m); live.splice(i, 1); } } } };
}
export type Stage = { camera: THREE.PerspectiveCamera; scene: THREE.Scene; update: (t: number, dt: number) => void; tap: (x: number, y: number) => void; move?: (x: number, y: number) => void; frame: (aspect: number) => void; /** Where the little teaching hand points, or null once she knows. */ hint: () => [number, number] | null; /** What the rules say now, for the browser checks. */ state: () => unknown } & Omit<Show, "stop">;
/** One picture on the whole page: lights bloom softly, edges are smooth, and everything is given back when the page closes. */
export function launch(id: string, st: Stage, exposure: number, bloom: number): Round {
  const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = exposure; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; const view = r.domElement; document.body.prepend(view);
  const pm = new THREE.PMREMGenerator(r), light = pm.fromScene(new RoomEnvironment(), 0.04); st.scene.environment = light.texture; st.scene.environmentIntensity = 0.25; pm.dispose();
  const glow = new UnrealBloomPass(new THREE.Vector2(4, 4), bloom, 0.5, 1), last = new OutputPass(), comp = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { samples: 2, type: THREE.HalfFloatType })); comp.addPass(new RenderPass(st.scene, st.camera)); comp.addPass(glow); comp.addPass(last);
  let sharp = 1.5; const size = () => { const w = Math.max(2, innerWidth), h = Math.max(2, innerHeight); r.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5, sharp, Math.max(1, Math.sqrt(2.2e6 / (w * h))))); r.setSize(w, h); comp.setPixelRatio(r.getPixelRatio()); comp.setSize(w, h); glow.setSize(w * r.getPixelRatio() / 2, h * r.getPixelRatio() / 2); st.camera.aspect = w / h; st.frame(w / h); st.camera.updateProjectionMatrix(); };
  const stop = () => { r.setAnimationLoop(null); removeEventListener("resize", size); st.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); for (const q of [m.material].flat()) if (q) { for (const v of Object.values(q)) if (v instanceof THREE.Texture) v.dispose(); q.dispose(); } }); if (st.scene.background instanceof THREE.Texture) st.scene.background.dispose(); light.dispose(); glow.dispose(); last.dispose(); comp.dispose(); r.dispose(); r.forceContextLoss(); };
  const round = openRound(id, { begin: st.begin, facts: st.facts, stop }), hand = document.getElementById("hand")!, at = (e: PointerEvent) => [e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2] as const;
  view.addEventListener("pointerdown", (e) => { round.touched(); if (round.scene === "play") st.tap(...at(e)); }); view.addEventListener("pointermove", (e) => { round.touched(); if (round.scene === "play") st.move?.(...at(e)); });
  view.addEventListener("webglcontextlost", () => console.warn(` 🎮 [${id}] [picture] [lost]`));
  addEventListener("resize", size); size(); let then = performance.now(), t = 0; const seen = { frames: 0 };
  const frame = (dt: number) => { t += dt; st.update(t, dt); const h = round.scene === "play" ? st.hint() : null; hand.classList.toggle("on", Boolean(h)); if (h) hand.style.transform = `translate(${(h[0] + 1) / 2 * innerWidth}px, ${(1 - h[1]) / 2 * innerHeight}px)`; comp.render(); seen.frames++; };
  // A slow screen gets fewer pixels, a step at a time and never below one per point, so the play stays smooth.
  let slow = 0, counted = 0; const pace = (ms: number) => { if (ms > 250) return; slow += ms; if (++counted < 90) return; if (slow / counted > 19 && r.getPixelRatio() > 1) { sharp = Math.max(1, r.getPixelRatio() - 0.2); size(); console.log(` 🎮 [${id}] [picture] [lighter] ratio=${sharp.toFixed(2)} frame_ms=${(slow / counted).toFixed(1)}`); } slow = counted = 0; };
  r.setAnimationLoop((now) => { const dt = Math.min(0.05, Math.max(0, (now - then) / 1000)); pace(now - then); then = now; frame(dt); });
  // For the tests in a real browser, and for filming the short clip at her door.
  (window as never as Record<string, unknown>).__matsuri = { frame, state: st.state, camera: st.camera, composer: comp, renderer: r, round, seen, pause: () => r.setAnimationLoop(null) };
  document.getElementById("loading")?.remove(); console.log(` 🎮 [${id}] [boot] [ready]`); return round;
}
