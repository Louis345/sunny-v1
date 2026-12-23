/**
 * Sea battle, the second prize behind the tutor door (owner's yes, 2026-12-23): she plays against her own companion.
 * Pictures and motion, no words. Built to /games/sea-battle/game.js (web/vite.sea-battle.config.ts) and opened by
 * web/public/games/sea-battle.html. Who sits at the table, and what she wears, comes from her chart and nowhere else.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { loadBody, play as playMove } from "../components/arena/bodies";
import { captureXwearAvatarBindPose, dressCompanionVrm, dressWithin, planCompanionLook } from "../lib/dressCompanion";
import { playSynth } from "../utils/gameSfx";
import { cells, fits, H, herPick, layFleet, seaFacts, SHIPS, W, type Shot, type Spot } from "./seaBattleRules";

const q = new URLSearchParams(location.search), childId = (q.get("child") ?? q.get("childId") ?? "").trim().toLowerCase(), IN_FRAME = window.parent !== window;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a), pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const log = (what: string) => console.log(` 🎮 [sea-battle] ${what}`);

// ---------- world ----------
const R = new THREE.WebGLRenderer({ antialias: true }); R.setPixelRatio(Math.min(devicePixelRatio, 2)); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 0.85; document.body.append(R.domElement);
const S = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, 1.6, 0.05, 80); S.add(cam);
S.environment = new THREE.PMREMGenerator(R).fromScene(new RoomEnvironment(), 0.04).texture; S.environmentIntensity = 0.32;
{ const c = document.createElement("canvas"); c.width = 4; c.height = 512; const x = c.getContext("2d")!, g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, "#4fb0ee"); g.addColorStop(0.5, "#bfe8ff"); g.addColorStop(1, "#ffe6c4"); x.fillStyle = g; x.fillRect(0, 0, 4, 512); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; S.background = t; }
S.add(new THREE.HemisphereLight(0xffffff, 0xb8d8e8, 0.85));
const sun = new THREE.DirectionalLight(0xfff2dc, 2); sun.position.set(2.5, 6, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3.4, bottom: -3.4 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; S.add(sun);
const blast = new THREE.PointLight(0xff8a3a, 0, 5); S.add(blast);
const mat = (color: number, o: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, ...o });
const glow = (color: number, k = 0.8) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: k, roughness: 0.5 });
const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, p: THREE.Object3D = S, shadow = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = shadow; p.add(o); return o; };
const group = (x = 0, y = 0, z = 0, p: THREE.Object3D = S) => { const o = new THREE.Group(); o.position.set(x, y, z); p.add(o); return o; };
const box = (w: number, h: number, d: number, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const BALL = new THREE.SphereGeometry(1, 20, 14);

// ---------- the two seas ----------
type Side = "mine" | "hers"; type Ship = Spot & { hits: number; body: THREE.Group; look: number };
const C = 0.36, Y = 0.86, PAINT = [0x9b6bff, 0xff7fb0, 0xffc53d, 0x36c9a5];
const at = (side: Side, c: number, r: number, y = Y) => V((c - 3) * C, y, side === "mine" ? 0.32 + r * C : -0.32 - (H - 1 - r) * C);
mesh(box(3.05, 0.2, 4.3, 0.1), mat(0x9a6238), 0, 0.695, 0);
const waterGeo = new THREE.PlaneGeometry(2.8, 4.04, 70, 100); waterGeo.rotateX(-Math.PI / 2); const rest = Float32Array.from(waterGeo.attributes.position.array as Float32Array);
mesh(waterGeo, mat(0x1a8bd2, { roughness: 0.14, clearcoat: 1 }), 0, Y - 0.02, 0);
for (const side of ["mine", "hers"] as Side[]) { const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42 }), mid = at(side, 3, 2);
  for (let c = 0; c <= W; c++) mesh(new THREE.BoxGeometry(0.008, 0.003, H * C), m, (c - 3.5) * C, Y + 0.012, mid.z, S, false); for (let r = 0; r <= H; r++) mesh(new THREE.BoxGeometry(W * C, 0.003, 0.008), m, 0, Y + 0.012, mid.z + (r - 2.5) * C, S, false); }
for (let i = 0; i < 17; i++) mesh(BALL, mat(0x8d93a2, { roughness: 0.9 }), -1.36 + i * 0.17, Y, rnd(-0.03, 0.03)).scale.set(rnd(0.05, 0.08), rnd(0.04, 0.07), rnd(0.05, 0.07));
const edge: Record<Side, THREE.MeshBasicMaterial> = {} as never; // the sea being fired at glows
for (const side of ["mine", "hers"] as Side[]) { edge[side] = new THREE.MeshBasicMaterial({ color: side === "hers" ? 0xff4f9a : 0xffd23d, transparent: true, opacity: 0 }); const z = at(side, 3, 2).z; for (const s of [-1, 1]) { mesh(box(0.035, 0.03, H * C + 0.07, 0.014), edge[side], s * (W * C / 2 + 0.02), Y + 0.02, z, S, false); mesh(box(W * C + 0.07, 0.03, 0.035, 0.014), edge[side], 0, Y + 0.02, z + s * (H * C / 2 + 0.02), S, false); } }

function buildShip(n: number, color: number): THREE.Group {
  const g = new THREE.Group(), hull = new THREE.Group(); hull.name = "hull"; g.add(hull); const L = n * C * 0.88, w = 0.1, f = new THREE.Shape(); f.moveTo(-L / 2 + 0.03, -w); f.lineTo(L / 2 - 0.14, -w); f.quadraticCurveTo(L / 2 - 0.03, -w * 0.8, L / 2, 0); f.quadraticCurveTo(L / 2 - 0.03, w * 0.8, L / 2 - 0.14, w); f.lineTo(-L / 2 + 0.03, w); f.quadraticCurveTo(-L / 2, 0, -L / 2 + 0.03, -w);
  const geo = new THREE.ExtrudeGeometry(f, { depth: 0.09, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.018, bevelSegments: 4, curveSegments: 16 }); geo.rotateX(-Math.PI / 2); mesh(geo, mat(color, { clearcoat: 0.7 }), 0, -0.02, 0, hull); mesh(box(L * 0.82, 0.02, 0.15, 0.01), mat(0xf6e2bd), -0.02, 0.1, 0, hull);
  if (n > 2) for (let i = 0; i < n - 2; i++) { const t = group(L * 0.24 + i * 0.16 - (n - 3) * 0.04, 0.12, 0, hull); mesh(BALL, mat(color, { clearcoat: 0.7 }), 0, 0, 0, t).scale.set(0.05, 0.045, 0.05); const b = mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.13, 12), mat(0x39425a), 0.06, 0.03, 0, t); b.rotation.z = -1.15; }
  const cab = group(-L * 0.1, 0.12, 0, g); cab.name = "cab"; mesh(box(0.2, 0.15, 0.15, 0.04), mat(0xffffff), 0, 0.06, 0, cab); mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.12, 20), mat(0xff5a5f), -0.04, 0.19, -0.02, cab); mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.03, 20), mat(0xffffff), -0.04, 0.215, -0.02, cab);
  for (const s of [-1, 1]) { mesh(BALL, mat(0x111a44, { roughness: 0.05, clearcoat: 1 }), s * 0.045, 0.075, 0.075, cab, false).scale.set(0.024, 0.032, 0.014); mesh(BALL, glow(0xffffff), s * 0.045 - 0.007, 0.087, 0.088, cab, false).scale.setScalar(0.009); mesh(BALL, mat(0xff9ab0), s * 0.075, 0.04, 0.072, cab, false).scale.set(0.014, 0.009, 0.006); }
  const m = mesh(new THREE.TorusGeometry(0.013, 0.004, 8, 16, Math.PI), mat(0x5a1f3a), 0, 0.05, 0.077, cab, false); m.rotation.z = Math.PI; m.name = "smile"; return g;
}
function settle(s: Ship, side: Side) { const a = at(side, s.c, s.r), z = at(side, s.c + (s.v ? 0 : s.n - 1), s.r + (s.v ? s.n - 1 : 0)); s.body.position.set((a.x + z.x) / 2, Y, (a.z + z.z) / 2); const hull = s.body.getObjectByName("hull")!, cab = s.body.getObjectByName("cab")!; hull.rotation.y = s.v ? -Math.PI / 2 : 0; const L = s.n * C * 0.88; cab.position.set(s.v ? 0 : -L * 0.1, 0.12, s.v ? -L * 0.1 : 0); }
const fleet = (side: Side): Ship[] => layFleet().map((spot, i) => { const s: Ship = { ...spot, hits: 0, look: i, body: buildShip(spot.n, side === "mine" ? PAINT[i] : [0x4b5170, 0x5d4b78, 0x42627a, 0x6b4a5e][i]) }; S.add(s.body); s.body.visible = side === "mine"; settle(s, side); return s; });

// ---------- clouds, shots, bits ----------
type Bit = { o: THREE.Mesh; v: THREE.Vector3; life: number; full: number; g: number; size: number }; let bits: Bit[] = []; const cloudMat = mat(0xffffff, { roughness: 1, emissive: 0xc4dcff, emissiveIntensity: 0.2 });
const bitMats = { fire: [0xff4a1c, 0xff8a1c, 0xffd23d].map((c) => glow(c, 0.9)), water: [mat(0xe8f8ff, { roughness: 0.1 }), mat(0x9fdcff, { roughness: 0.1 })], smoke: [mat(0x6a6f80, { roughness: 1 })], cloud: [cloudMat], party: [0xff4f9a, 0xffd23d, 0x5ac8ff, 0x7dff8a, 0x9b6bff].map((c) => glow(c, 0.5)) };
const burst = (kind: keyof typeof bitMats, p: THREE.Vector3, n: number, spread: number, up: number, size: number, life: number, g = 2.6) => { for (let i = 0; i < n && bits.length < 420; i++) { const o = mesh(BALL, pick(bitMats[kind]), p.x + rnd(-0.05, 0.05), p.y, p.z + rnd(-0.05, 0.05), S, false), a = rnd(0, 6.283), k = rnd(0.2, 1) * spread, l = life * rnd(0.6, 1.1); bits.push({ o, v: V(Math.cos(a) * k, up * rnd(0.4, 1), Math.sin(a) * k), life: l, full: l, g, size: size * rnd(0.5, 1.1) }); } };
const clouds = new Map<string, THREE.Group>(); const fires: Array<{ g: THREE.Group; ship: Ship }> = []; let marks: THREE.Object3D[] = [];
function cover() { clouds.forEach((g) => S.remove(g)); clouds.clear(); for (let c = 0; c < W; c++) for (let r = 0; r < H; r++) { const g = group(at("hers", c, r).x, Y + 0.06, at("hers", c, r).z); for (let k = 0; k < 5; k++) mesh(BALL, cloudMat, (k % 2 ? 1 : -1) * rnd(0.03, 0.1), rnd(-0.01, 0.05), rnd(-0.1, 0.1), g).scale.setScalar(rnd(0.062, 0.088)); g.userData.t = rnd(0, 6); clouds.set(`${c},${r}`, g); } }
function flame(p: THREE.Vector3, ship: Ship) { const g = group(p.x, Y + 0.08, p.z); for (let i = 0; i < 7; i++) { const o = mesh(BALL, bitMats.fire[i % 3], rnd(-0.05, 0.05), i * 0.03, rnd(-0.04, 0.04), g, false); o.userData = { t: rnd(0, 6), y: i * 0.035, s: 0.062 * (1 - i / 9) }; } fires.push({ g, ship }); }
function missMark(p: THREE.Vector3) { const g = group(p.x, Y + 0.02, p.z); mesh(BALL, mat(0xffffff, { roughness: 0.3 }), 0, 0.05, 0, g).scale.setScalar(0.05); mesh(BALL, mat(0xff5a5f), 0, 0.085, 0, g, false).scale.set(0.03, 0.024, 0.03); for (const r of [0.09, 0.14]) { const t = mesh(new THREE.TorusGeometry(r, 0.009, 8, 32), mat(0xffffff), 0, 0, 0, g, false); t.rotation.x = Math.PI / 2; } marks.push(g); }

// ---------- time ----------
type Tween = { t: number; d: number; f: (k: number) => void; ok: () => void }; let tweens: Tween[] = [], T = 0, speed = 1;
const tween = (d: number, f: (k: number) => void) => new Promise<void>((ok) => tweens.push({ t: 0, d, f, ok })), wait = (d: number) => tween(d, () => {});
const shake = { k: 0 }; const VIEW = { set: [V(0, 3.0, 4.9), V(0, 1.0, 0.05)], aim: [V(0, 2.75, 2.75), V(0, 1.14, -1.15)], mine: [V(0, 3.0, 4.9), V(0, 1.0, 0.05)], end: [V(0, 2.3, 1.7), V(0, 1.12, -1.8)] }; let view: keyof typeof VIEW = "set"; const cp = VIEW.set[0].clone(), cl = VIEW.set[1].clone();

// ---------- sound, all made here, played by the one owner of game sound ----------
function voice(a: BaseAudioContext, out: AudioNode, cue: string, t: number) {
  const noise = (type: BiquadFilterType, f0: number, f1: number, d: number, v: number, dt = 0) => { const b = a.createBuffer(1, Math.ceil(a.sampleRate * d), a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; f.type = type; f.frequency.setValueAtTime(f0, t + dt); f.frequency.exponentialRampToValueAtTime(f1, t + dt + d); g.gain.setValueAtTime(v, t + dt); g.gain.exponentialRampToValueAtTime(0.001, t + dt + d); s.connect(f).connect(g).connect(out); s.start(t + dt); };
  const tone = (f0: number, f1: number, d: number, v: number, dt = 0, type: OscillatorType = "sine") => { const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + dt); o.frequency.exponentialRampToValueAtTime(f1, t + dt + d); g.gain.setValueAtTime(0.0001, t + dt); g.gain.linearRampToValueAtTime(v, t + dt + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + dt + d); o.connect(g).connect(out); o.start(t + dt); o.stop(t + dt + d + 0.02); };
  if (cue === "fire") { noise("lowpass", 900, 90, 0.35, 0.5); tone(150, 45, 0.3, 0.5); tone(1500, 480, 0.95, 0.05, 0.12); }
  if (cue === "hit") { noise("lowpass", 1800, 60, 0.9, 0.9); tone(110, 32, 0.7, 0.8); } if (cue === "miss") { noise("bandpass", 700, 2600, 0.55, 0.5); noise("highpass", 2500, 5200, 0.7, 0.16, 0.1); tone(420, 150, 0.2, 0.14); }
  if (cue === "sunk") { [392, 330, 262].forEach((f, i) => tone(f, f * 0.97, 0.26, 0.2, i * 0.17, "triangle")); noise("lowpass", 500, 90, 1.4, 0.35, 0.3); } if (cue === "tap") tone(660, 990, 0.09, 0.14); if (cue === "go") [523, 659, 784].forEach((f, i) => tone(f, f, 0.2, 0.18, i * 0.09, "triangle"));
  if (cue === "win") [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, f, i === 5 ? 0.9 : 0.24, 0.22, i * 0.15, "triangle")); if (cue === "lose") [523, 494, 440, 392].forEach((f, i) => tone(f, f, i === 3 ? 0.8 : 0.26, 0.18, i * 0.2, "triangle"));
}
const sound = (cue: string) => playSynth(`sea-battle-${cue}`, (context, out) => voice(context, out, cue, context.currentTime + 0.01));

// ---------- her companion ----------
const MOVES = ["idle_stand", "think", "surprise_jump", "silly_laugh", "wave", "shrug", "dance_victory", "defeated", "talking"];
type Card = Parameters<typeof planCompanionLook>[0];
/** Her companion as her chart has it now. Opened without a child, or if the kiosk cannot say, the plain white-shirt model sits there. */
async function herCompanion(): Promise<Card> {
  try {
    const answer = childId ? await fetch(`/api/companion/current/${encodeURIComponent(childId)}`, { cache: "no-store" }) : null;
    if (!answer?.ok) throw new Error(answer ? `status ${answer.status}` : "no child");
    return await answer.json() as Card;
  } catch (error) { console.warn(` 🎮 [sea-battle] [companion] [fallback] child=${childId}`, error); return { companionId: "sample", vrmUrl: "/companions/sample.vrm", wearing: null }; }
}
const card = await herCompanion();
let planned = planCompanionLook(card);
/** A dressable body that will not load leaves her in her own clothes; the game always opens. */
async function seat(): Promise<Awaited<ReturnType<typeof loadBody>>> {
  try { return await loadBody({ id: card.companionId, body: planned.modelUrl }, MOVES); }
  catch (error) {
    console.error(` 🎮 [sea-battle] [body] [failed] model=${planned.modelUrl} drawing=own-clothes`, error);
    planned = { modelUrl: card.vrmUrl, look: { accessoryId: "none", outfitId: "none" } };
    return loadBody({ id: card.companionId, body: card.vrmUrl }, MOVES);
  }
}
const body = await seat(), vrm = body.vrm;
if (planned.look.outfitId !== "none") captureXwearAvatarBindPose(vrm.scene);
await dressWithin((cancelled) => dressCompanionVrm(vrm, planned.look, planned.modelUrl, cancelled, "sea-battle"), () => false, "sea-battle");
log(`[companion] [seated] child=${childId || "none"} companion=${card.companionId}`); S.add(vrm.scene); vrm.scene.position.set(0, 0.08, -2.5); vrm.scene.rotation.y = body.v0 ? Math.PI : 0;
const mixer = new THREE.AnimationMixer(vrm.scene), her = { actions: Object.fromEntries(Object.entries(body.clips).map(([n, c]) => [n, mixer.clipAction(c)])), current: "idle_stand" }; her.actions.idle_stand?.play(); mixer.addEventListener("finished", () => playMove(her, "idle_stand", 0.35));
const act = (move: string, loop = false) => playMove(her, move, 0.25, loop || move === "idle_stand"); let mood = "happy", moodK = 0.3;
const eye = new THREE.Object3D(); S.add(eye); if (vrm.lookAt) vrm.lookAt.target = eye;
const bubbleTex = new Map<string, THREE.Texture>(); const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, toneMapped: false })); bubble.scale.setScalar(0); S.add(bubble); let bubbleTill = 0;
const say = (e: string, d = 1.7) => { if (!bubbleTex.has(e)) { const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d")!; x.shadowColor = "#0003"; x.shadowBlur = 12; x.fillStyle = "#fff"; x.beginPath(); x.roundRect(40, 24, 196, 180, 70); x.fill(); x.beginPath(); x.moveTo(52, 130); x.lineTo(14, 160); x.lineTo(74, 170); x.fill(); x.shadowBlur = 0; x.font = "118px system-ui"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(e, 138, 120); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; bubbleTex.set(e, t); } bubble.material.map = bubbleTex.get(e)!; bubble.material.needsUpdate = true; bubbleTill = T + d; };

// ---------- what is left of each fleet, and the two round buttons ----------
const hud = group(0, 0, -1, cam); let icons: Record<Side, THREE.Group[]> = { mine: [], hers: [] };
function drawHud(hidden = false) { hud.clear(); icons = { mine: [], hers: [] }; hud.visible = !hidden; const hw = Math.tan(THREE.MathUtils.degToRad(19)) * cam.aspect; for (const side of ["mine", "hers"] as Side[]) SHIPS.forEach((n, i) => { const g = buildShip(n, side === "mine" ? PAINT[i] : [0x7b83ad, 0x9a78c4, 0x6b9fc4, 0xb47a9a][i]); g.scale.setScalar(0.088); g.position.set(side === "mine" ? -hw + 0.085 : hw - 0.085, side === "mine" ? -0.29 + i * 0.043 : 0.285 - i * 0.043, 0); g.rotation.x = 0.35; g.traverse((o) => { o.castShadow = o.receiveShadow = false; }); hud.add(g); icons[side].push(g); const f = (side === "mine" ? mine : hers)[i]; if (f && f.hits === f.n) { g.rotation.z = -0.9; g.scale.setScalar(0.057); fade(g); } }); }
const fade = (g: THREE.Object3D) => g.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = mat(0x6d7488); });
const button = (paint: string, draw: (x: CanvasRenderingContext2D) => void) => { const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d")!; x.shadowColor = "#0005"; x.shadowBlur = 14; x.fillStyle = paint; x.beginPath(); x.arc(128, 128, 108, 0, 7); x.fill(); x.shadowBlur = 0; x.lineWidth = 12; x.strokeStyle = "#fff"; x.stroke(); x.lineWidth = 26; x.lineCap = x.lineJoin = "round"; draw(x); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, toneMapped: false })); s.visible = false; s.position.z = -1; s.renderOrder = 9; cam.add(s); return s; };
const go = button("#2fc46b", (x) => { x.beginPath(); x.moveTo(78, 132); x.lineTo(114, 168); x.lineTo(182, 92); x.stroke(); }), mix = button("#ff8a3a", (x) => { x.font = "120px system-ui"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("🎲", 128, 136); }), again = button("#2fc46b", (x) => { x.beginPath(); x.arc(128, 128, 52, -0.9, 4.1); x.stroke(); x.fillStyle = "#fff"; x.beginPath(); x.moveTo(140, 50); x.lineTo(196, 78); x.lineTo(146, 112); x.fill(); });
const aim = mesh(new THREE.TorusGeometry(0.13, 0.018, 10, 40), glow(0xff3f6a, 1), 0, Y + 0.24, 0, S, false); aim.rotation.x = Math.PI / 2; aim.visible = false;

// ---------- the game ----------
let mine: Ship[] = [], hers: Ship[] = [], phase: "place" | "mine" | "hers" | "busy" | "over" = "busy"; const shot: Record<Side, Map<string, Shot>> = { mine: new Map(), hers: new Map() };
const afloat = (f: Ship[]) => f.some((s) => s.hits < s.n);
/** One round as her chart records it: play, never learning evidence. */
const played = { at: Date.now(), lastTap: Date.now(), idle: false, shots: 0, hits: 0, idleEvents: 0 };
function report(won: boolean) {
  const spent = Date.now() - played.at, send = (window as never as { seaBattleComplete?: (r: unknown) => void }).seaBattleComplete;
  if (!send) { console.warn(" 🎮 [sea-battle] [round] [not-reported] reason=no_contract"); return; }
  send({ accuracy: played.shots ? played.hits / played.shots : 0, xpEarned: won ? 20 : 10, timeSpent_ms: spent, result: won ? "win" : "lose", moves: played.shots,
    vitalSigns: { activeDuration_ms: spent, idleEvents: played.idleEvents, abandonments: 0, reengagements: played.idleEvents, frustrationSignals: [], flowSignals: won ? ["won_the_round"] : [] } });
}
/** On a call the call page says whether her companion is thinking or talking; the one at the table shows it. */
addEventListener("message", (e: MessageEvent) => { if (e.source !== window.parent || e.data?.type !== "companion_phase") return; const now = String(e.data.phase); if (now === "thinking") say("💭", 6); if (now === "speaking") { bubbleTill = 0; if (her.current === "idle_stand") act("talking", true); } else if (her.current === "talking") act("idle_stand"); });
/** On a call her companion is told what both players can see, each time it changes: counts and the last shot, never a square. */
let last: Parameters<typeof seaFacts>[0]["last"], won: boolean | undefined;
function tell() {
  const send = (window as never as { GameBridge?: { reportState?: (progress: string, extras: object) => void } }).GameBridge?.reportState;
  if (!send) { console.warn(" 🎮 [sea-battle] [facts] [not-told] reason=no_contract"); return; }
  const count = (side: Side, ships: Ship[]) => ({ shots: shot[side].size, hits: [...shot[side].values()].filter((s) => s === "hit").length, sunk: ships.filter((s) => s.hits === s.n).length });
  const atHers = count("hers", hers), atMine = count("mine", mine);
  send("Sea battle: " + phase, { companionFacts: seaFacts({ phase, won, atHers, atMine, last }) });
}
function start() { last = won = undefined; [...mine, ...hers].forEach((s) => S.remove(s.body)); fires.splice(0).forEach((f) => S.remove(f.g)); marks.forEach((m) => S.remove(m)); marks = []; shot.mine.clear(); shot.hers.clear(); mine = fleet("mine"); hers = fleet("hers"); cover(); drawHud(true); phase = "place"; view = "set"; Object.assign(played, { at: Date.now(), lastTap: Date.now(), idle: false, shots: 0, hits: 0, idleEvents: 0 }); go.visible = mix.visible = true; again.visible = false; mood = "happy"; moodK = 0.3; act("wave"); say("👋", 2.2); log("[round] [ready] ships=4 sea=7x5"); tell(); }
function begin() { sound("go"); go.visible = mix.visible = false; drawHud(); myTurn(); }
function myTurn() { phase = "mine"; view = "aim"; act("idle_stand"); tell(); }
async function fire(side: Side, c: number, r: number): Promise<"hit" | "miss" | "sunk"> {
  const from = (side === "hers" ? mine : hers).filter((s) => s.hits < s.n)[0], a = side === "hers" ? from.body.position.clone().setY(Y + 0.22) : V(rnd(-0.5, 0.5), Y + 0.3, -1.95), b = at(side, c, r, Y + 0.05), ballM = mesh(BALL, mat(0x22242e, { metalness: 0.6, roughness: 0.25 }), a.x, a.y, a.z); ballM.scale.setScalar(0.055); sound("fire"); burst("smoke", a, 8, 0.5, 0.5, 0.05, 0.5, 0.2);
  await tween(0.95, (k) => { ballM.position.lerpVectors(a, b, k); ballM.position.y += Math.sin(Math.PI * k) * 0.95; if (Math.random() < 0.5) burst("cloud", ballM.position, 1, 0.03, 0.03, 0.022, 0.4, 0); }); S.remove(ballM);
  const f = side === "hers" ? hers : mine, ship = f.find((s) => cells(s).some(([x, y]) => x === c && y === r)); shot[side].set(`${c},${r}`, ship ? "hit" : "miss"); const cl2 = side === "hers" ? clouds.get(`${c},${r}`) : undefined; if (cl2) { burst("cloud", cl2.position, 9, 0.9, 0.7, 0.08, 0.6, 0.4); S.remove(cl2); clouds.delete(`${c},${r}`); }
  if (!ship) { sound("miss"); burst("water", b, 34, 0.55, 2.3, 0.032, 0.95, 5); missMark(b); log(`[shot] [miss] at=${side}`); return "miss"; }
  ship.hits++; sound("hit"); shake.k = 1; blast.position.copy(b).setY(Y + 0.5); void tween(0.5, (k) => { blast.intensity = 9 * (1 - k); }); burst("fire", b, 34, 1.2, 1.9, 0.07, 0.75, 2.2); burst("smoke", b, 12, 0.5, 1.1, 0.09, 1.2, -0.3); flame(b, ship); if (side === "mine") void tween(0.5, (k) => { ship.body.position.y = Y + Math.sin(k * Math.PI * 3) * 0.05 * (1 - k); });
  if (ship.hits < ship.n) { log(`[shot] [hit] at=${side}`); return "hit"; }
  await wait(0.55); sound("sunk"); ship.body.visible = true; const smile = ship.body.getObjectByName("smile")!; smile.rotation.z = 0; smile.position.y = 0.04; const n = f.indexOf(ship);
  await tween(1.3, (k) => { const e = k * k * (3 - 2 * k); ship.body.rotation.set(ship.v ? e * 0.35 : 0, 0, ship.v ? 0 : e * 0.35); ship.body.position.y = Y - e * 0.09; const ic = icons[side][n]; ic.rotation.z = -e * 0.9; ic.scale.setScalar(0.088 * (1 - e * 0.35)); if (Math.random() < 0.4) burst("water", ship.body.position, 2, 0.4, 0.8, 0.025, 0.6); });
  fade(icons[side][n]); for (let i = fires.length - 1; i >= 0; i--) if (fires[i].ship === ship) { S.remove(fires[i].g); fires.splice(i, 1); } log(`[shot] [sunk] at=${side} size=${ship.n}`); return "sunk";
}
const sizeAt = (f: Ship[], c: number, r: number) => f.find((s) => cells(s).some(([x, y]) => x === c && y === r))?.n;
async function shoot(c: number, r: number) {
  if (phase !== "mine" || shot.hers.has(`${c},${r}`)) return; phase = "busy"; aim.visible = false; const res = await fire("hers", c, r); played.shots++; if (res !== "miss") played.hits++; last = { by: "child", result: res, size: sizeAt(hers, c, r) }; tell();
  if (res === "miss") { act("silly_laugh"); say("😜"); mood = "happy"; moodK = 0.8; } else { act("surprise_jump"); say(res === "sunk" ? "😭" : "😱"); mood = "surprised"; moodK = 0.8; }
  await wait(res === "miss" ? 1.35 : 1.2); if (!afloat(hers)) return over(true); if (res !== "miss") return myTurn(); return herTurn();
}
async function herTurn() {
  phase = "hers"; view = "mine"; tell();
  for (let guard = 0; guard < 40; guard++) { act("think", true); say("🤔", 1.5); mood = "relaxed"; moodK = 0.5; await wait(1.5); const done = new Set(mine.filter((s) => s.hits === s.n).flatMap((s) => cells(s).map(([c, r]) => `${c},${r}`))); const [c, r] = herPick(shot.mine, done), res = await fire("mine", c, r); last = { by: "you", result: res, size: sizeAt(mine, c, r) }; tell();
    if (res === "miss") { act("shrug"); say("😅"); await wait(1.35); return myTurn(); } act(res === "sunk" ? "dance_victory" : "silly_laugh"); say(res === "sunk" ? "🎉" : "😎"); mood = "happy"; moodK = 0.9; await wait(res === "sunk" ? 1.9 : 1.3); if (!afloat(mine)) return over(false); }
  throw new Error("her turn never ended");
}
async function over(childWon: boolean) { won = childWon; phase = "over"; tell(); view = "end"; hud.visible = false; sound(won ? "win" : "lose"); act(won ? "defeated" : "dance_victory", !won); say(won ? "🏆" : "🥳", 4); mood = "happy"; moodK = 0.8; log(`[round] [over] winner=${won ? "child" : "companion"}`); report(won); for (let i = 0; i < 7; i++) { burst("party", V(rnd(-1, 1), 2.4, -1.8 + rnd(-0.3, 0.6)), 24, 1.1, 1.2, 0.035, 2.2, 1.4); await wait(0.35); } if (!IN_FRAME) again.visible = true; }

// ---------- touch ----------
const ray = new THREE.Raycaster(), plane = new THREE.Plane(V(0, 1, 0), -Y - 0.08); let drag: { s: Ship; from: { c: number; r: number; v: boolean }; moved: boolean; off: THREE.Vector3 } | null = null;
const spot = (e: PointerEvent) => { ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), cam); return ray.ray.intersectPlane(plane, V(0, 0, 0)); };
const cellAt = (side: Side, p: THREE.Vector3 | null) => { if (!p) return null; const c = Math.round(p.x / C + 3), r = side === "mine" ? Math.round((p.z - 0.32) / C) : Math.round((p.z + 0.32) / C) + H - 1; return c >= 0 && c < W && r >= 0 && r < H ? ([c, r] as const) : null; };
addEventListener("pointerdown", (e) => { played.lastTap = Date.now(); played.idle = false; const p = spot(e), on = (b: THREE.Sprite) => b.visible && ray.intersectObject(b).length > 0;
  if (on(again)) { sound("tap"); return start(); } if (on(go)) return begin(); if (on(mix)) { sound("tap"); mine.forEach((s) => S.remove(s.body)); mine = fleet("mine"); return; }
  if (phase === "place") { const k = cellAt("mine", p), s = k && mine.find((x) => cells(x).some(([c, r]) => c === k[0] && r === k[1])); if (s && p) { drag = { s, from: { c: s.c, r: s.r, v: s.v }, moved: false, off: s.body.position.clone().sub(p) }; sound("tap"); } return; }
  const k = cellAt("hers", p); if (k) void shoot(...k); });
addEventListener("pointermove", (e) => { const p = spot(e); if (drag && p) { const w = p.clone().add(drag.off); if (w.distanceTo(drag.s.body.position.clone().setY(w.y)) > 0.07) drag.moved = true; if (drag.moved) drag.s.body.position.set(w.x, Y + 0.12, w.z); return; } const k = phase === "mine" ? cellAt("hers", p) : null; aim.visible = Boolean(k && !shot.hers.has(`${k[0]},${k[1]}`)); if (k) aim.position.set(at("hers", ...k).x, Y + 0.24, at("hers", ...k).z); });
addEventListener("pointerup", () => { if (!drag) return; const { s, from, moved } = drag, others = mine.filter((x) => x !== s); drag = null; if (moved) { const p = s.body.position; s.c = Math.round(p.x / C + 3 - (s.v ? 0 : (s.n - 1) / 2)); s.r = Math.round((p.z - 0.32) / C - (s.v ? (s.n - 1) / 2 : 0)); } else { s.v = !s.v; s.c = Math.min(s.c, W - (s.v ? 1 : s.n)); s.r = Math.min(s.r, H - (s.v ? s.n : 1)); } if (!fits(s, others)) Object.assign(s, from); settle(s, "mine"); });

// ---------- every frame ----------
function frame(real: number) {
  if (phase === "mine" && !played.idle && Date.now() - played.lastTap > 20_000) { played.idle = true; played.idleEvents++; log("[child] [idle] seconds=20"); }
  const dt = Math.min(real, 0.05) * speed; T += dt; for (const t of [...tweens]) { t.t += dt; t.f(Math.min(1, t.t / t.d)); if (t.t >= t.d) { tweens.splice(tweens.indexOf(t), 1); t.ok(); } }
  const P = waterGeo.attributes.position; for (let i = 0; i < P.count; i++) { const x = rest[i * 3], z = rest[i * 3 + 2]; P.setY(i, 0.012 * Math.sin(x * 8 + z * 5 + T * 1.6) + 0.009 * Math.sin(z * 12 - T * 2.1)); } P.needsUpdate = true; waterGeo.computeVertexNormals();
  for (const b of [...bits]) { b.life -= dt; b.v.y -= b.g * dt; b.o.position.addScaledVector(b.v, dt); b.o.scale.setScalar(Math.max(0.001, b.size * Math.min(1, (b.life / b.full) * 1.6))); if (b.life <= 0 || b.o.position.y < Y - 0.08) { S.remove(b.o); b.life = -1; } } bits = bits.filter((b) => b.life > 0);
  clouds.forEach((g) => { g.position.y = Y + 0.06 + Math.sin(T * 1.3 + g.userData.t) * 0.012; }); fires.forEach(({ g }) => g.children.forEach((o) => { const u = o.userData; o.position.y = u.y + Math.sin(T * 9 + u.t) * 0.02; o.scale.setScalar(u.s * (1 + 0.3 * Math.sin(T * 13 + u.t))); }));
  mine.forEach((s, i) => { if (s.hits < s.n && drag?.s !== s && !tweens.length) s.body.position.y = Y + Math.sin(T * 1.7 + i * 2) * 0.008; if (s.hits < s.n) s.body.rotation.x = Math.sin(T * 1.3 + i) * 0.02; });
  edge.hers.opacity = phase === "mine" ? 0.65 + 0.35 * Math.sin(T * 5) : 0; edge.mine.opacity = phase === "hers" ? 0.65 + 0.35 * Math.sin(T * 5) : 0; aim.scale.setScalar(1 + 0.1 * Math.sin(T * 8));
  const k = 1 - Math.exp(-dt * 3.2), wide = Math.max(1, 1.6 / cam.aspect); cp.lerp(VIEW[view][0].clone().sub(VIEW[view][1]).multiplyScalar(wide).add(VIEW[view][1]), k); cl.lerp(VIEW[view][1], k); shake.k = Math.max(0, shake.k - dt * 2.6); cam.position.copy(cp).add(V(rnd(-1, 1), rnd(-1, 1), 0).multiplyScalar(0.035 * shake.k * shake.k)); cam.lookAt(cl);
  mixer.update(dt); for (const m of ["happy", "surprised", "relaxed"]) { const e = vrm.expressionManager; if (e) e.setValue(m, THREE.MathUtils.lerp(e.getValue(m) ?? 0, m === mood ? moodK : 0, 0.12)); } eye.position.copy(cam.position); vrm.update(dt);
  const head = vrm.humanoid.getRawBoneNode("head")!.getWorldPosition(V(0, 0, 0)); bubble.position.set(head.x + 0.3, head.y + 0.14, head.z + 0.1); bubble.scale.setScalar(THREE.MathUtils.lerp(bubble.scale.x, T < bubbleTill ? 0.36 : 0, 0.22)); const hw = Math.tan(THREE.MathUtils.degToRad(19)) * cam.aspect, b = 1 + 0.05 * Math.sin(T * 5); go.position.set(hw - 0.09, -0.25, -1); go.scale.setScalar(0.13 * b); mix.position.set(hw - 0.09, -0.1, -1); mix.scale.setScalar(0.095); again.position.set(0, -0.23, -1); again.scale.setScalar(0.15 * b); R.render(S, cam);
}
const size = () => { R.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); if (icons.mine.length) { const show = hud.visible; drawHud(!show); } }; addEventListener("resize", size); size(); start();
{ let last = performance.now(); R.setAnimationLoop((now) => { frame((now - last) / 1000); last = now; }); }
// For the tests in a real browser, and for filming the short clip at her door.
(window as never as Record<string, unknown>).__seaBattle = { shoot, begin, frame, start, pause: () => R.setAnimationLoop(null), canvas: R.domElement, emptyChair: () => { vrm.scene.visible = false; S.remove(bubble); }, get state() { return { phase, view, T, companionId: card.companionId, mine: mine.map((s) => s.hits), hers: hers.map((s) => ({ at: cells(s), hits: s.hits })), bits: bits.length }; }, set speed(x: number) { speed = x; } };
document.getElementById("loading")?.remove();
if (IN_FRAME) window.parent.postMessage({ type: "ready" }, "*");
log("[boot] [ready]");
