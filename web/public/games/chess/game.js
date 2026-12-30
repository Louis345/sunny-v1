// Chess Garden: a kid learns chess by playing her companion.
// The bonus-round prize (CHESS-01). three.js + @pixiv/three-vrm + chess.js from the CDN import map in chess.html,
// companion + Mixamo clips from web/public. Pictures, motion and voices; no reading needed.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { VRMLoaderPlugin } from "@pixiv/three-vrm";
import { Chess } from "chess.js";
import { chessFacts } from "./facts.js"; // what her companion is told about the board on a call
import { LINES, COACH, clipPath, COMPANION_SETS } from "./lines.js"; // every spoken line, each with a pre-recorded ElevenLabs clip

const params = new URLSearchParams(location.search);
const FAST = params.has("fast"); // test hook: 4x animations, no voices
const SPEED = FAST ? 4 : 1;
const log = (component, action, result = "") => console.log(` 🎮 [chess-${component}] [${action}] ${result}`);
const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

// =====================================================================
// Renderer, scene, camera
// =====================================================================
const canvas = $("c");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
let pixelRatio = Math.min(Number(params.get("pr")) || devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xffdcea, 9, 22);
const camera = new THREE.PerspectiveCamera(36, innerWidth / innerHeight, 0.05, 80);

// sky: soft vertical gradient dome
{
  const geo = new THREE.SphereGeometry(40, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0xb9c8ff) }, mid: { value: new THREE.Color(0xffd9ec) }, bot: { value: new THREE.Color(0xfff1d9) } },
    vertexShader: "varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying float h; void main(){ vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.6, h)) : mix(mid, bot, smoothstep(0.0, -0.3, h)); gl_FragColor = vec4(c, 1.0); }",
  });
  scene.add(new THREE.Mesh(geo, mat));
}

const hemi = new THREE.HemisphereLight(0xfff6fb, 0xffd2b0, 1.35);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0dc, 2.4);
sun.position.set(2.2, 5.5, 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 1, far: 14 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);
const rim = new THREE.DirectionalLight(0xc8d8ff, 1.1);
rim.position.set(-2, 3, -4);
scene.add(rim);

// ground, hills, clouds
const ground = new THREE.Mesh(new THREE.CircleGeometry(16, 64), new THREE.MeshStandardMaterial({ color: 0xbfe8c2, roughness: 1 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const rug = new THREE.Mesh(new THREE.CircleGeometry(2.6, 64), new THREE.MeshStandardMaterial({ color: 0xffc2d6, roughness: 0.95 }));
rug.rotation.x = -Math.PI / 2;
rug.position.y = 0.005;
rug.receiveShadow = true;
scene.add(rug);
const hillMat = [0x9fdcaa, 0xb6e6a8, 0x8fd1b4].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
for (let i = 0; i < 9; i++) {
  const a = -Math.PI / 2 + (i - 4) * 0.33;
  const r = rand(9, 13);
  const h = new THREE.Mesh(new THREE.SphereGeometry(rand(2.2, 3.6), 24, 12), hillMat[i % 3]);
  h.position.set(Math.cos(a) * r, -0.8, Math.sin(a) * r);
  h.scale.y = rand(0.55, 0.8);
  scene.add(h);
}
const clouds = [];
{
  const cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xffffff, emissiveIntensity: 0.25 });
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(rand(0.5, 0.8), 16, 10), cm);
      s.position.set(k * 0.65 - 1, rand(-0.1, 0.25), rand(-0.2, 0.2));
      g.add(s);
    }
    g.position.set(rand(-9, 9), rand(4, 6.5), rand(-14, -9));
    g.userData.speed = rand(0.08, 0.18);
    scene.add(g);
    clouds.push(g);
  }
}

// table
const TABLE_Y = 0.74;
{
  const wood = new THREE.MeshStandardMaterial({ color: 0xd99a64, roughness: 0.6 });
  const top = new THREE.Mesh(new RoundedBoxGeometry(3.7, 0.08, 2.7, 3, 0.03), wood);
  top.position.y = TABLE_Y - 0.04;
  top.receiveShadow = true;
  top.castShadow = true;
  scene.add(top);
  const legGeo = new THREE.CylinderGeometry(0.06, 0.05, TABLE_Y - 0.08, 16);
  for (const [x, z] of [[-1.7, -1.2], [1.7, -1.2], [-1.7, 1.2], [1.7, 1.2]]) {
    const leg = new THREE.Mesh(legGeo, wood);
    leg.position.set(x, (TABLE_Y - 0.08) / 2, z);
    leg.castShadow = true;
    scene.add(leg);
  }
}

// board: one board unit = one square; the group is scaled to a 2 m table board
const SQ = 0.25;
const board = new THREE.Group();
board.scale.setScalar(SQ);
board.position.y = TABLE_Y + 0.02;
scene.add(board);
{
  const frame = new THREE.Mesh(new RoundedBoxGeometry(8.9, 0.16, 8.9, 3, 0.07), new THREE.MeshStandardMaterial({ color: 0x9a5f3e, roughness: 0.5 }));
  frame.position.y = -0.06;
  frame.receiveShadow = true;
  board.add(frame);
  const sqGeo = new RoundedBoxGeometry(0.97, 0.1, 0.97, 2, 0.04);
  const tiles = new THREE.InstancedMesh(sqGeo, new THREE.MeshStandardMaterial({ roughness: 0.55 }), 64);
  const m = new THREE.Matrix4(), light = new THREE.Color(0xfbe9c6), dark = new THREE.Color(0x63b98a);
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
    const i = f * 8 + r;
    m.makeTranslation(f - 3.5, 0, 3.5 - r);
    tiles.setMatrixAt(i, m);
    tiles.setColorAt(i, (f + r) % 2 === 1 ? light : dark);
  }
  tiles.receiveShadow = true;
  board.add(tiles);
}
const TOP = 0.05; // board-local y of the tile tops
const pickPlane = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshBasicMaterial({ visible: false }));
pickPlane.rotation.x = -Math.PI / 2;
pickPlane.position.y = TOP;
board.add(pickPlane);

const FILES = "abcdefgh";
const sqFR = (sq) => [sq.charCodeAt(0) - 97, Number(sq[1]) - 1];
const sqName = (f, r) => FILES[f] + (r + 1);
const sqPos = (sq, y = TOP) => { const [f, r] = sqFR(sq); return new THREE.Vector3(f - 3.5, y, 3.5 - r); };
const worldOf = (v) => board.localToWorld(v.clone());

// =====================================================================
// Sound: all synthesized
// =====================================================================
const AC = new (window.AudioContext || window.webkitAudioContext)();
const master = AC.createGain();
master.gain.value = 0.7;
master.connect(AC.destination);
let muted = false;
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
function tone({ f, f2, type = "sine", t = 0, a = 0.005, d = 0.25, g = 0.25 }) {
  if (muted) return;
  const t0 = AC.currentTime + t;
  const o = AC.createOscillator(), e = AC.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d);
  e.gain.setValueAtTime(0.0001, t0);
  e.gain.exponentialRampToValueAtTime(g, t0 + a);
  e.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  o.connect(e); e.connect(master);
  o.start(t0); o.stop(t0 + d + 0.05);
}
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31];
const TYPE_NOTE = { p: 76, n: 72, b: 74, r: 64, q: 79, k: 67 };
const SFX = {
  select: (type) => { tone({ f: hz(TYPE_NOTE[type]), type: "triangle", d: 0.18, g: 0.22 }); tone({ f: hz(TYPE_NOTE[type] + 7), type: "sine", t: 0.06, d: 0.2, g: 0.12 }); },
  ripple: (i) => tone({ f: hz(72 + PENTA[i % PENTA.length]), type: "sine", d: 0.22, g: 0.07 }),
  hop: (big) => tone({ f: big ? 260 : 330, f2: big ? 820 : 620, type: "sine", d: big ? 0.32 : 0.2, g: 0.16 }),
  land: () => { tone({ f: 150, f2: 70, type: "sine", d: 0.16, g: 0.32 }); tone({ f: 1200, f2: 500, type: "triangle", d: 0.05, g: 0.05 }); },
  tag: () => [84, 88, 91, 96].forEach((n, i) => tone({ f: hz(n), type: "triangle", t: i * 0.06, d: 0.25, g: 0.12 })),
  pop: () => tone({ f: 500, f2: 1400, type: "sine", d: 0.12, g: 0.18 }),
  check: () => { tone({ f: hz(81), type: "square", d: 0.16, g: 0.06 }); tone({ f: hz(76), type: "square", t: 0.18, d: 0.25, g: 0.06 }); },
  nope: () => { tone({ f: 220, f2: 180, type: "sawtooth", d: 0.12, g: 0.05 }); tone({ f: 200, f2: 150, type: "sawtooth", t: 0.14, d: 0.16, g: 0.05 }); },
  magic: () => [0, 4, 7, 11, 14].forEach((n, i) => tone({ f: hz(84 + n), type: "sine", t: i * 0.045, d: 0.3, g: 0.06 })),
  win: () => [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => { tone({ f: hz(n), type: "triangle", t: i * 0.11, d: 0.4, g: 0.16 }); tone({ f: hz(n + 12), type: "sine", t: i * 0.11, d: 0.3, g: 0.05 }); }),
  soft: () => [72, 69, 67, 64].forEach((n, i) => tone({ f: hz(n), type: "triangle", t: i * 0.16, d: 0.4, g: 0.12 })),
  whoosh: () => tone({ f: 900, f2: 200, type: "sine", d: 0.35, g: 0.1 }),
};

// =====================================================================
// Voices: short spoken lines (young readers hear, not read). Bubble shows a picture.
// =====================================================================
// ADDITION: piece sounds made once with the ElevenLabs Sound Effects API, saved in ./sfx (never called at runtime).
// Each falls back to the synthesized sound above until it has loaded, or if it cannot load.
const SAMPLE_NAMES = ["move-pawn", "move-knight", "move-bishop", "move-rook", "move-queen", "move-king", "capture", "check", "checkmate", "promotion", "star", "lesson-done", "pick-up"];
const MOVE_SND = { p: "move-pawn", n: "move-knight", b: "move-bishop", r: "move-rook", q: "move-queen", k: "move-king" };
const samples = {};
Promise.allSettled(SAMPLE_NAMES.map((n) => fetch(new URL(`./sfx/${n}.mp3`, import.meta.url))
  .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${n} ${r.status}`))))
  .then((b) => AC.decodeAudioData(b)).then((buf) => { samples[n] = buf; })))
  .then((rows) => { const bad = rows.filter((r) => r.status === "rejected"); log("sound", "loaded", `${SAMPLE_NAMES.length - bad.length}/${SAMPLE_NAMES.length} piece sounds${bad.length ? `; missing: ${bad.map((r) => r.reason?.message).join(", ")}` : ""}`); });
function playSample(name, fallback, vol = 0.7) {
  if (muted) return;
  const buf = samples[name];
  if (!buf) { fallback?.(); return; }
  const src = AC.createBufferSource(), g = AC.createGain();
  g.gain.value = vol; src.buffer = buf; src.connect(g); g.connect(master); src.start();
}
// Voices: every line is a pre-recorded ElevenLabs clip (./voice, listed in ./voice/clips.json); nothing is spoken by the
// browser and nothing calls ElevenLabs while she plays. One voice at a time: a new line stops the one before.
const voiceBus = AC.createGain();
voiceBus.gain.value = 1.0;
voiceBus.connect(master);
const clipBuffers = new Map(); // file -> AudioBuffer
let companionSet = "elli";
const clipLoad = fetch(new URL("./voice/clips.json", import.meta.url)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`clips.json ${r.status}`))))
  .then(async (rows) => {
    const queue = [...rows];
    let missing = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const row = queue.shift();
        try { const r = await fetch(new URL(`./${row.file}`, import.meta.url)); if (!r.ok) throw new Error(String(r.status)); clipBuffers.set(row.file, await AC.decodeAudioData(await r.arrayBuffer())); }
        catch { missing++; }
      }
    }));
    log("voice", "loaded", `${clipBuffers.size}/${rows.length} recorded lines${missing ? `, ${missing} missing` : ""}`);
  }).catch((err) => log("voice", "unavailable", err.message));
let voiceSrc = null;
const voiceStats = { played: 0, missing: 0, lastFile: null };
function stopVoice() { try { voiceSrc?.stop(); } catch { /* already stopped */ } voiceSrc = null; }
let speaker = null; // { kind: "companion" } | { kind: "piece", piece }
let lastSpokeAt = 0;
function say(text, who, emoji = "") {
  showBubble(who, emoji);
  lastSpokeAt = performance.now();
  const file = clipPath(who.kind === "companion" ? companionSet : who.piece.type, text);
  const buf = clipBuffers.get(file);
  if (muted || FAST || !buf) {
    if (!buf) voiceStats.missing++;
    if (!buf && !FAST) log("voice", "no-clip", `${who.kind === "companion" ? companionSet : who.piece.type}: ${text}`);
    speaker = who; setTimeout(() => { if (speaker === who) speaker = null; }, 1200); return;
  }
  stopVoice();
  const src = AC.createBufferSource();
  src.buffer = buf;
  src.connect(voiceBus);
  src.onended = () => { if (voiceSrc === src) voiceSrc = null; if (speaker === who) speaker = null; };
  voiceSrc = src;
  speaker = who;
  voiceStats.played++; voiceStats.lastFile = file;
  src.start();
}
const bubbleEl = $("bubble");
let bubbleWho = null, bubbleUntil = 0, callPhase = "idle"; // callPhase: what the call companion is doing now
function showBubble(who, emoji) {
  if (!emoji || callPhase === "thinking") return;
  bubbleEl.textContent = emoji;
  bubbleWho = who;
  bubbleUntil = performance.now() + 2200;
  bubbleEl.classList.add("show");
}

// =====================================================================
// Tweens + particles
// =====================================================================
const tweens = new Set();
const ease = { io: (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2), out: (k) => 1 - Math.pow(1 - k, 3), back: (k) => 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2), lin: (k) => k };
function tween(dur, fn, e = ease.io) {
  return new Promise((resolve) => tweens.add({ t: 0, dur: Math.max(0.01, dur / SPEED), fn, e, resolve }));
}
const wait = (s) => new Promise((r) => setTimeout(r, (s * 1000) / SPEED));

const PMAX = 500;
const parts = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.035, 0.022), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), PMAX);
parts.frustumCulled = false;
parts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(parts);
const plist = [];
const CONFETTI = [0xff7fa8, 0xffcf4a, 0x6fd3ff, 0x8ce68c, 0xb59bff, 0xffffff];
function burst(pos, { n = 30, colors = CONFETTI, speed = 1.2, up = 1.4, life = 1.2, size = 1, gravity = 3 } = {}) {
  for (let i = 0; i < n && plist.length < PMAX; i++) {
    plist.push({
      p: pos.clone(), v: new THREE.Vector3(rand(-1, 1) * speed, rand(0.4, 1) * up * 1.6, rand(-1, 1) * speed),
      r: new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6)), w: new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)),
      c: new THREE.Color(pick(colors)), life, age: 0, s: size * rand(0.7, 1.3), g: gravity,
    });
  }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
function updateParticles(dt) {
  for (let i = plist.length - 1; i >= 0; i--) {
    const q = plist[i];
    q.age += dt;
    if (q.age > q.life) { plist.splice(i, 1); continue; }
    q.v.y -= q.g * dt; q.v.multiplyScalar(1 - 1.2 * dt);
    q.p.addScaledVector(q.v, dt);
    q.r.x += q.w.x * dt; q.r.y += q.w.y * dt; q.r.z += q.w.z * dt;
  }
  for (let i = 0; i < PMAX; i++) {
    const q = plist[i];
    if (!q) { _m.makeScale(0, 0, 0); parts.setMatrixAt(i, _m); continue; }
    const k = q.s * (1 - Math.pow(q.age / q.life, 3));
    _m.compose(q.p, _q.setFromEuler(q.r), _s.set(k, k, k));
    parts.setMatrixAt(i, _m);
    parts.setColorAt(i, q.c);
  }
  parts.instanceMatrix.needsUpdate = true;
  if (parts.instanceColor) parts.instanceColor.needsUpdate = true;
}

// =====================================================================
// Pieces: chunky toys with faces
// =====================================================================
const TEAM = {
  w: { body: new THREE.MeshStandardMaterial({ color: 0xfffaf2, roughness: 0.32 }),
       band: new THREE.MeshStandardMaterial({ color: 0xff8fae, roughness: 0.45 }) },
  b: { body: new THREE.MeshStandardMaterial({ color: 0x7c5ce0, roughness: 0.32 }),
       band: new THREE.MeshStandardMaterial({ color: 0xffd25a, roughness: 0.45 }) },
};
const GOLD = new THREE.MeshStandardMaterial({ color: 0xffc83d, roughness: 0.3, metalness: 0.45, emissive: 0x5a3a00, emissiveIntensity: 0.3 });
const EYE_W = new THREE.MeshBasicMaterial({ color: 0xffffff });
const EYE_B = new THREE.MeshBasicMaterial({ color: 0x24173d });
const BLUSH = new THREE.MeshBasicMaterial({ color: 0xff9db8, transparent: true, opacity: 0.7 });
const G = {
  eye: new THREE.SphereGeometry(0.07, 16, 12),
  pupil: new THREE.SphereGeometry(0.042, 12, 10),
  glint: new THREE.SphereGeometry(0.014, 8, 6),
  blush: new THREE.CircleGeometry(0.04, 16),
  smile: new THREE.TorusGeometry(0.045, 0.012, 6, 16, Math.PI),
  ball: new THREE.SphereGeometry(1, 28, 20),
};
const lathe = (pts) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 40);
const BASE_PTS = [[0, 0], [0.36, 0], [0.39, 0.03], [0.39, 0.08], [0.34, 0.13], [0.28, 0.16]];
const GEO = {
  p: lathe([...BASE_PTS, [0.22, 0.22], [0.17, 0.36], [0.15, 0.44], [0.22, 0.47], [0.2, 0.5], [0, 0.5]]),
  r: lathe([...BASE_PTS, [0.26, 0.22], [0.24, 0.58], [0.31, 0.64], [0.31, 0.78], [0, 0.78]]),
  n: lathe([...BASE_PTS, [0.24, 0.22], [0.18, 0.4], [0.17, 0.5], [0, 0.5]]),
  b: lathe([...BASE_PTS, [0.23, 0.22], [0.15, 0.42], [0.13, 0.52], [0.21, 0.55], [0.19, 0.58], [0, 0.58]]),
  q: lathe([...BASE_PTS, [0.25, 0.22], [0.16, 0.48], [0.14, 0.58], [0.24, 0.62], [0.22, 0.66], [0, 0.66]]),
  k: lathe([...BASE_PTS, [0.27, 0.22], [0.17, 0.52], [0.15, 0.62], [0.25, 0.66], [0.23, 0.7], [0, 0.7]]),
};
const BAND = new THREE.TorusGeometry(0.3, 0.035, 10, 40);
const CREN = new RoundedBoxGeometry(0.13, 0.14, 0.13, 2, 0.03);
const EAR = new THREE.ConeGeometry(0.06, 0.16, 12);
const CROSS_V = new RoundedBoxGeometry(0.07, 0.24, 0.07, 2, 0.02);
const CROSS_H = new RoundedBoxGeometry(0.18, 0.07, 0.07, 2, 0.02);
const CROWN = new THREE.CylinderGeometry(0.17, 0.15, 0.1, 24, 1, true);

function addMesh(parent, geo, mat, pos, scale, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(...pos);
  if (scale) typeof scale === "number" ? m.scale.setScalar(scale) : m.scale.set(...scale);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  parent.add(m);
  return m;
}

// face: eyes + pupils + glints + blush + smile, mounted on a "face" group at the head front
function addFace(parent, y, z, size = 1) {
  const face = new THREE.Group();
  face.position.set(0, y, z);
  face.scale.setScalar(size);
  parent.add(face);
  const eyes = [];
  for (const sx of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(sx * 0.085, 0.02, 0);
    face.add(eye);
    addMesh(eye, G.eye, EYE_W, [0, 0, 0], [1, 1.15, 0.6], false);
    const pupil = addMesh(eye, G.pupil, EYE_B, [0, -0.005, 0.03], [1, 1.15, 0.6], false);
    addMesh(pupil, G.glint, EYE_W, [0.014, 0.018, 0.03], null, false);
    addMesh(face, G.blush, BLUSH, [sx * 0.14, -0.055, -0.01], null, false).rotation.y = sx * 0.35;
    eyes.push({ eye, pupil });
  }
  const mouth = addMesh(face, G.smile, EYE_B, [0, -0.07, 0.01], null, false);
  mouth.rotation.z = Math.PI; // smile (arc opening up)
  return { face, eyes, mouth };
}

function buildPieceMesh(type, color) {
  const t = TEAM[color];
  const inner = new THREE.Group();
  addMesh(inner, GEO[type], t.body);
  addMesh(inner, BAND, t.band, [0, 0.17, 0], null).rotation.x = Math.PI / 2;
  let face;
  if (type === "p") {
    addMesh(inner, G.ball, t.body, [0, 0.66, 0], 0.2);
    face = addFace(inner, 0.66, 0.17, 0.85);
  } else if (type === "r") {
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; addMesh(inner, CREN, t.body, [Math.cos(a) * 0.22, 0.84, Math.sin(a) * 0.22]); }
    face = addFace(inner, 0.48, 0.25, 1.05);
  } else if (type === "n") {
    addMesh(inner, G.ball, t.body, [0, 0.7, 0], [0.21, 0.24, 0.24]);
    addMesh(inner, G.ball, t.body, [0, 0.62, 0.17], [0.15, 0.13, 0.17]); // snout
    addMesh(inner, G.ball, EYE_B, [0.05, 0.64, 0.32], 0.018, false);
    addMesh(inner, G.ball, EYE_B, [-0.05, 0.64, 0.32], 0.018, false);
    for (const sx of [-1, 1]) addMesh(inner, EAR, t.body, [sx * 0.1, 0.94, -0.03], null).rotation.z = -sx * 0.25;
    for (let i = 0; i < 5; i++) addMesh(inner, G.ball, t.band, [0, 0.92 - i * 0.09, -0.15 - Math.sin(i * 0.5) * 0.06], 0.06);
    face = addFace(inner, 0.78, 0.16, 0.9);
  } else if (type === "b") {
    addMesh(inner, G.ball, t.body, [0, 0.76, 0], [0.19, 0.26, 0.19]);
    addMesh(inner, G.ball, t.band, [0, 1.04, 0], 0.06);
    face = addFace(inner, 0.72, 0.16, 0.9);
  } else if (type === "q") {
    addMesh(inner, G.ball, t.body, [0, 0.84, 0], 0.21);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; addMesh(inner, G.ball, GOLD, [Math.cos(a) * 0.14, 1.04, Math.sin(a) * 0.14], 0.05); }
    addMesh(inner, G.ball, GOLD, [0, 1.1, 0], 0.06);
    face = addFace(inner, 0.83, 0.19, 0.95);
  } else {
    addMesh(inner, G.ball, t.body, [0, 0.88, 0], 0.22);
    addMesh(inner, CROWN, GOLD, [0, 1.07, 0]);
    addMesh(inner, CROSS_V, GOLD, [0, 1.26, 0]);
    addMesh(inner, CROSS_H, GOLD, [0, 1.28, 0]);
    face = addFace(inner, 0.87, 0.2, 1.0);
  }
  return { inner, face };
}

const pieces = new Set();
let nextId = 1;
function createPiece(type, color, square) {
  const group = new THREE.Group();
  const { inner, face } = buildPieceMesh(type, color);
  group.add(inner);
  group.position.copy(sqPos(square));
  board.add(group);
  const piece = { id: nextId++, type, color, square, group, inner, face, lift: 0, liftTarget: 0, shake: 0, squash: 0, worry: 0, happy: 0, blinkAt: rand(1, 5), spin: 0, benched: false, look: 0 };
  inner.traverse((o) => { if (o.isMesh) o.userData.piece = piece; });
  pieces.add(piece);
  return piece;
}
function removePiece(piece) {
  board.remove(piece.group);
  pieces.delete(piece);
}
function setType(piece, type) {
  piece.group.remove(piece.inner);
  const { inner, face } = buildPieceMesh(type, piece.color);
  piece.inner = inner; piece.face = face; piece.type = type;
  inner.traverse((o) => { if (o.isMesh) o.userData.piece = piece; });
  piece.group.add(inner);
}
const pieceAt = (sq) => [...pieces].find((p) => !p.benched && p.square === sq);

// Bench: tagged pieces sit beside the board and keep cheering (no violence, just "out of the game")
function benchSlot(color, index) {
  // purple pieces the kid tagged sit on her right; cream pieces the companion tagged sit on the far left
  const col = index % 2, row = Math.floor(index / 2);
  return color === "b" ? new THREE.Vector3(5.0 + col * 0.8, TOP - 0.12, 3.2 - row * 0.9) : new THREE.Vector3(-5.0 - col * 0.8, TOP - 0.12, -3.2 + row * 0.9);
}
const benchCount = { w: 0, b: 0 };

// =====================================================================
// Board markers
// =====================================================================
const markerGroup = new THREE.Group();
board.add(markerGroup);
const DOT_GEO = new THREE.CylinderGeometry(0.28, 0.28, 0.05, 32);
const RING_GEO = new THREE.TorusGeometry(0.4, 0.075, 10, 44);
const MAT = {
  move: new THREE.MeshBasicMaterial({ color: 0x3fc8ff, transparent: true, opacity: 0.92, toneMapped: false }),
  take: new THREE.MeshBasicMaterial({ color: 0xff6f9a, transparent: true, opacity: 0.95, toneMapped: false }),
  peek: new THREE.MeshBasicMaterial({ color: 0xffa640, transparent: true, opacity: 0.8, toneMapped: false }),
  last: new THREE.MeshBasicMaterial({ color: 0xfff27a, transparent: true, opacity: 0.38, depthWrite: false }),
  sel: new THREE.MeshBasicMaterial({ color: 0xffe35a, transparent: true, opacity: 0.95, toneMapped: false }),
  hint: new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.9, toneMapped: false }),
};
let markers = [];
function clearMarkers() { markers.forEach((m) => markerGroup.remove(m.mesh)); markers = []; }
function addMarker(sq, kind, delay) {
  const isRing = kind === "take" || (kind === "peek" && pieceAt(sq));
  const mesh = new THREE.Mesh(isRing ? RING_GEO : DOT_GEO, MAT[kind]);
  mesh.position.copy(sqPos(sq, TOP + 0.03));
  if (isRing) mesh.rotation.x = Math.PI / 2;
  mesh.scale.setScalar(0.001);
  markerGroup.add(mesh);
  markers.push({ mesh, sq, kind, born: performance.now() / 1000 + delay / SPEED, ring: isRing });
}

const lastMoveTiles = [new THREE.Mesh(new THREE.PlaneGeometry(0.97, 0.97), MAT.last), new THREE.Mesh(new THREE.PlaneGeometry(0.97, 0.97), MAT.last)];
lastMoveTiles.forEach((t) => { t.rotation.x = -Math.PI / 2; t.visible = false; board.add(t); });
function showLastMove(from, to) {
  [from, to].forEach((sq, i) => { lastMoveTiles[i].position.copy(sqPos(sq, TOP + 0.006)); lastMoveTiles[i].visible = true; });
}

const selRing = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.04, 8, 48), MAT.sel);
selRing.rotation.x = Math.PI / 2;
selRing.visible = false;
board.add(selRing);

function radialTexture(inner, outer) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const checkGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.MeshBasicMaterial({ map: radialTexture("rgba(255,60,80,0.95)", "rgba(255,60,80,0)"), transparent: true, depthWrite: false, toneMapped: false }));
checkGlow.rotation.x = -Math.PI / 2;
checkGlow.visible = false;
board.add(checkGlow);

// "watch out" badges above pieces that can be tagged right now
function badgeTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const x = c.getContext("2d");
  x.fillStyle = "#ff9a3c"; x.beginPath(); x.arc(64, 64, 56, 0, Math.PI * 2); x.fill();
  x.lineWidth = 8; x.strokeStyle = "#fff"; x.stroke();
  x.fillStyle = "#fff"; x.fillRect(56, 26, 16, 50); x.beginPath(); x.arc(64, 94, 9, 0, Math.PI * 2); x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const BADGE_MAT = new THREE.SpriteMaterial({ map: badgeTexture(), depthTest: false, toneMapped: false });
let badges = [];
function clearBadges() { badges.forEach((b) => b.piece.group.remove(b.sprite)); badges.forEach((b) => { b.piece.worry = 0; }); badges = []; }
function addBadge(piece) {
  const s = new THREE.Sprite(BADGE_MAT);
  s.scale.setScalar(0.42);
  s.position.y = 1.55;
  s.renderOrder = 10;
  piece.group.add(s);
  piece.worry = 1;
  badges.push({ piece, sprite: s });
}

// hint arrow: a glowing arc from piece to square
let hintArrow = null;
function clearHint() { if (hintArrow) { board.remove(hintArrow); hintArrow = null; } }
function showHint(from, to) {
  clearHint();
  const a = sqPos(from, TOP + 0.3), b = sqPos(to, TOP + 0.3);
  const mid = a.clone().lerp(b, 0.5); mid.y += 0.8 + a.distanceTo(b) * 0.15;
  const curve = new THREE.QuadraticBezierCurve3(a, mid, b.clone().setY(TOP + 0.45));
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.07, 10), MAT.hint));
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.4, 16), MAT.hint);
  head.position.copy(b).setY(TOP + 0.35);
  head.rotation.x = Math.PI;
  g.add(head);
  g.userData.head = head;
  board.add(g);
  hintArrow = g;
}

// =====================================================================
// Companion (opponent + coach)
// =====================================================================
const MIX = { Hips: "hips", Spine: "spine", Spine1: "chest", Spine2: "upperChest", Neck: "neck", Head: "head",
  LeftShoulder: "leftShoulder", LeftArm: "leftUpperArm", LeftForeArm: "leftLowerArm", LeftHand: "leftHand",
  RightShoulder: "rightShoulder", RightArm: "rightUpperArm", RightForeArm: "rightLowerArm", RightHand: "rightHand",
  LeftUpLeg: "leftUpperLeg", LeftLeg: "leftLowerLeg", LeftFoot: "leftFoot", LeftToeBase: "leftToes",
  RightUpLeg: "rightUpperLeg", RightLeg: "rightLowerLeg", RightFoot: "rightFoot", RightToeBase: "rightToes" };
for (const side of ["Left", "Right"]) {
  const s = side.toLowerCase();
  [["Thumb", "Thumb", ["Metacarpal", "Proximal", "Distal"]], ["Index", "Index", ["Proximal", "Intermediate", "Distal"]],
   ["Middle", "Middle", ["Proximal", "Intermediate", "Distal"]], ["Ring", "Ring", ["Proximal", "Intermediate", "Distal"]],
   ["Pinky", "Little", ["Proximal", "Intermediate", "Distal"]]].forEach(([m, v, segs]) =>
    segs.forEach((seg, i) => { MIX[`${side}Hand${m}${i + 1}`] = `${s}${v}${seg}`; }));
}
const canon = (n) => n.replace(/^mixamorig[:_]?/, "");
const isV0 = (vrm) => String(vrm.meta?.metaVersion ?? "").startsWith("0");
function armCorrection(vrm) {
  const l = vrm.humanoid.getNormalizedBoneNode("leftLowerArm")?.position.x, r = vrm.humanoid.getNormalizedBoneNode("rightLowerArm")?.position.x;
  if (l != null && r != null && l < 0 && r > 0) return "mirrored";
  return isV0(vrm) ? "legacy" : "standard";
}
// Mixamo -> VRM retarget (same approach as web/src/utils/mixamoRetarget.ts and the neon-picker sandbox)
function retarget(clip, root, vrm) {
  const restInv = new THREE.Quaternion(), parentRest = new THREE.Quaternion(), q = new THREE.Quaternion();
  const tracks = [], v0 = isV0(vrm), corr = armCorrection(vrm);
  const srcHips = root.getObjectByName("mixamorigHips") ?? root.getObjectByName("mixamorig:Hips");
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf(".");
    let bonePart = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);
    bonePart = bonePart.slice(bonePart.lastIndexOf("|") + 1);
    const vrmBone = MIX[canon(bonePart)];
    if (!vrmBone) continue;
    const node = vrm.humanoid.getNormalizedBoneNode(vrmBone);
    if (!node) continue;
    if (prop === "quaternion") {
      const src = root.getObjectByName(bonePart);
      if (src) { src.getWorldQuaternion(restInv).invert(); src.parent ? src.parent.getWorldQuaternion(parentRest) : parentRest.identity(); }
      else { restInv.identity(); parentRest.identity(); }
      const vals = new Float32Array(track.values);
      for (let i = 0; i < vals.length; i += 4) {
        q.fromArray(vals, i).premultiply(parentRest).multiply(restInv);
        if (v0 || (corr === "mirrored" && /Shoulder|Arm|Hand|Thumb|Index|Middle|Ring|Little/.test(vrmBone))) { q.x *= -1; q.z *= -1; q.normalize(); }
        q.toArray(vals, i);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${node.name}.quaternion`, track.times, vals));
    } else if (prop === "position" && vrmBone === "hips") {
      const vals = new Float32Array(track.values);
      const restY = vrm.humanoid.normalizedRestPose?.hips?.position?.[1] ?? node.position.y;
      const scale = srcHips && Math.abs(srcHips.position.y) > 1e-6 ? restY / srcHips.position.y : 0.01;
      const [bx, , bz] = [vals[0], vals[1], vals[2]];
      const standY = srcHips ? srcHips.position.y : vals[1];
      for (let i = 0; i < vals.length; i += 3) {
        const dx = (vals[i] - bx) * scale, dy = (vals[i + 1] - standY) * scale, dz = (vals[i + 2] - bz) * scale;
        vals[i] = node.position.x + (v0 ? -dx : dx); vals[i + 1] = node.position.y + dy; vals[i + 2] = node.position.z + (v0 ? -dz : dz);
      }
      tracks.push(new THREE.VectorKeyframeTrack(`${node.name}.position`, track.times, vals));
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

const ANIMS = ["idle_stand", "talking", "think", "ponder_moment", "surprise_jump", "silly_laugh", "quick_formal_bow", "wave", "dance_victory", "shrug", "blow_a_kiss"];
const LOOPS = new Set(["idle_stand", "talking", "think"]);
const gltfLoader = new GLTFLoader();
gltfLoader.register((p) => new VRMLoaderPlugin(p));
const fbxLoader = new FBXLoader();
let loaded = 0;
const total = ANIMS.length + 1;
const track = (pr) => pr.then((x) => { loaded++; $("loadbar").style.width = `${(100 * loaded) / total}%`; return x; });
const tLoad = performance.now();
// her companion's card says whose voice the coaching lines are in
window.SunnyLibrary.companion().then((c) => { const id = String(c?.companionId ?? "").toLowerCase(); companionSet = COMPANION_SETS.includes(id) ? id : "elli"; log("voice", "companion", `${id || "starter"} -> ${companionSet} voice`); })
  .catch((err) => log("voice", "companion-unknown", err?.message ?? String(err)));
const [vrmGltf, ...animRoots] = await Promise.all([
  // her companion, wearing what she put on her (shared bridge; opened without a child it is the white-shirt starter)
  track(window.SunnyLibrary.loadCompanion(gltfLoader)),
  ...ANIMS.map((a) => track(fbxLoader.loadAsync(`/animations/${a}.fbx`))),
]).catch((err) => { log("load", "failed", String(err)); $("loadbar").style.background = "#e0405a"; throw err; });
log("load", "assets", `${Math.round(performance.now() - tLoad)} ms`);

const vrm = vrmGltf.userData.vrm;
const V0 = isV0(vrm);
vrm.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
scene.add(vrm.scene);
const mixer = new THREE.AnimationMixer(vrm.scene);
const actions = {};
ANIMS.forEach((a, k) => {
  const src = animRoots[k].animations.reduce((m, x) => (x.tracks.length > m.tracks.length ? x : m));
  const clip = retarget(src, animRoots[k], vrm);
  clip.name = a;
  actions[a] = mixer.clipAction(clip);
});
const companion = { current: "idle_stand", base: new THREE.Vector3(0, 0, -1.45), yaw: 0, happy: 0, surprised: 0, blinkAt: 2, lookYaw: 0, lookPitch: 0, look: new THREE.Vector3() };
actions.idle_stand.play();
function play(name, fade = 0.3) {
  const next = actions[name], prev = actions[companion.current];
  if (!next) return;
  next.reset();
  next.setLoop(LOOPS.has(name) ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  next.clampWhenFinished = true;
  next.play();
  if (prev && prev !== next) prev.crossFadeTo(next, fade, false);
  companion.current = name;
}
mixer.addEventListener("finished", () => { play(speaker?.kind === "companion" || callPhase === "speaking" ? "talking" : "idle_stand", 0.4); });
function placeCompanion() {
  vrm.scene.position.copy(companion.base);
  vrm.scene.rotation.y = companion.yaw + (V0 ? Math.PI : 0);
}
placeCompanion();
vrm.springBoneManager?.reset?.();
const ME = { kind: "companion" };
/** She is on a call: the companion at the table thinks and talks when the call companion does (owner, 2026-12-23). */
function setCallPhase(phase) {
  if (phase === callPhase) return;
  const before = callPhase;
  callPhase = phase;
  log("call", "companion-phase", phase);
  if (phase === "thinking") { bubbleEl.innerHTML = "<i></i><i></i><i></i>"; bubbleEl.classList.add("think", "show"); bubbleWho = ME; return; }
  if (before === "thinking") { bubbleEl.classList.remove("think", "show"); bubbleWho = null; }
  if (phase === "speaking") play("talking", 0.3);
  else if (before === "speaking" && companion.current === "talking") play("idle_stand", 0.4);
}
function companionSay(text, emoji, anim) {
  say(text, ME, emoji);
  if (anim) play(anim);
  else if (companion.current === "idle_stand") play("talking", 0.4);
}

// =====================================================================
// Game state
// =====================================================================
const chess = new Chess();
const state = { mode: "ai", level: 1, human: "w", busy: true, selected: null, legal: [], introduced: new Set(), playing: false, pendingReply: null, gameId: 0, lastNag: 0 };
const worker = new Worker(new URL("./ai-worker.js", import.meta.url), { type: "module" });
let reqId = 0;
const pending = new Map();
worker.onmessage = ({ data }) => { const r = pending.get(data.id); if (r) { pending.delete(data.id); r(data); } };
worker.onerror = (e) => log("ai", "worker-error", e.message);
function askEngine(level) {
  const id = ++reqId;
  return new Promise((resolve) => { pending.set(id, resolve); worker.postMessage({ id, fen: chess.fen(), level }); });
}

// LINES and COACH: see ./lines.js

function updateTurnLight() {
  const t = chess.turn();
  document.querySelector("#turn .w").className = `dot w ${t === "w" ? "on" : "off"}`;
  document.querySelector("#turn .b").className = `dot b ${t === "b" ? "on" : "off"}`;
}
const humanTurn = () => state.mode === "two" || chess.turn() === state.human;

// =====================================================================
// ADDITIONS to Chess Garden (the look above is unchanged):
// 1. Call-game contract: waits for the call's {type:"start"}, reports state, companion events, one completion.
// 2. Piece lessons (teaching plan from the Fable 5.2 version): tap a cream piece on the start board, or the lesson button,
//    and Elli teaches that piece: collect stars, sleepy blockers, promotion, then check and checkmate puzzles, with a hint.
// =====================================================================
const IN_CALL = window.parent !== window;
const vitals = { startedAt: 0, lastActionAt: Date.now(), idleEvents: 0, reengagements: 0, wasIdle: false, frustrationSignals: [], flowSignals: [], wrongTaps: 0, undos: 0, hints: 0, kidCaptures: 0 };
let heartbeat = null;
const signal = (list, s) => { if (list[list.length - 1] !== s) list.push(s); };
function noteAction() { if (vitals.wasIdle) { vitals.reengagements++; vitals.wasIdle = false; } vitals.lastActionAt = Date.now(); }
function materialOf(color) { let s = 0; for (const row of chess.board()) for (const p of row) if (p && p.color === color && p.type !== "k") s += VAL[p.type]; return s; }
function stateExtras() {
  return {
    phase: !state.playing ? "idle" : humanTurn() && !state.busy ? "playing" : "feedback",
    mode: state.study ? "study" : state.mode, lesson: state.study ? STUDY[state.study.li].name : null, level: state.level,
    boardState: chess.fen(), turn: humanTurn() ? "child" : "companion", inCheck: chess.isCheck(), score: materialOf("w") - materialOf("b"),
    activeDuration_ms: vitals.startedAt ? Date.now() - vitals.startedAt : 0, idleEvents: vitals.idleEvents, reengagements: vitals.reengagements,
    frustrationSignals: vitals.frustrationSignals.slice(-6), flowSignals: vitals.flowSignals.slice(-6),
    players: !state.study && state.mode === "two" && $("start").classList.contains("hidden") ? 2 : 1, // two at one screen: her call companion rests
    companionFacts: chessFacts(chess, { mode: state.mode, human: state.human, playing: state.playing, level: state.level,
      ...(state.study ? { lesson: { name: STUDY[state.study.li].name, board: state.study.bi + 1, boards: STUDY[state.study.li].boards.length } } : {}) }),
  };
}
function progressText() {
  if (state.study) { const L = STUDY[state.study.li]; return `Chess lesson: ${L.name}, board ${state.study.bi + 1} of ${L.boards.length}`; }
  if (!state.playing) return "Chess: at the start screen";
  return `Chess move ${Math.ceil((chess.history().length + 1) / 2)}: ${humanTurn() ? "her turn" : "companion is thinking"}${chess.isCheck() ? " (check)" : ""}`;
}
function report(note) { try { window.GameBridge?.reportState?.(note ?? progressText(), stateExtras()); } catch (err) { log("contract", "report-failed", err.message); } }
function event(trigger, payload) { try { window.fireCompanionEvent?.(trigger, payload ?? {}); } catch (err) { log("contract", "event-failed", err.message); } }
function startHeartbeat() { clearInterval(heartbeat); heartbeat = window.GameBridge?.startHeartbeat?.(progressText, stateExtras) ?? null; }
addEventListener("pagehide", () => { if (state.playing) report("Left chess before finishing"); });
setInterval(() => { // idle on her turn for 20 s = one idle event; her next tap is a re-engagement
  if (state.playing && humanTurn() && !state.busy && !vitals.wasIdle && Date.now() - vitals.lastActionAt > 20000) { vitals.idleEvents++; vitals.wasIdle = true; report("Waiting on her move for a while"); }
}, 2000);

// ---------------- lessons ----------------
const STUDY = [
  { id: "r", name: "rook", icon: "♜", kind: "stars", boards: [
    { fen: "8/8/8/8/8/8/8/R7 w - - 0 1", stars: ["a5", "e5", "e2", "h2"] },
    { fen: "8/8/8/8/8/P7/8/R7 w - - 0 1", frozen: ["a3"], stars: ["h1", "h5", "a5"], say: "rook2" }] },
  { id: "b", name: "bishop", icon: "♝", kind: "stars", boards: [{ fen: "8/8/8/8/8/8/8/2B5 w - - 0 1", stars: ["f4", "d6", "b4", "e7"] }] },
  { id: "q", name: "queen", icon: "♛", kind: "stars", boards: [{ fen: "8/8/8/8/8/8/8/3Q4 w - - 0 1", stars: ["d5", "h5", "e2", "a6"] }] },
  { id: "k", name: "king", icon: "♚", kind: "stars", boards: [{ fen: "8/8/8/8/8/8/8/4K3 w - - 0 1", stars: ["e2", "f3", "f4", "e5"] }] },
  { id: "n", name: "knight", icon: "♞", kind: "stars", boards: [{ fen: "8/8/8/8/8/8/PPPP4/1N6 w - - 0 1", frozen: ["a2", "b2", "c2", "d2"], stars: ["c3", "e4", "f6", "d5"] }] },
  { id: "p", name: "pawn", icon: "♟", kind: "stars", boards: [{ fen: "8/8/8/3p4/8/8/4P3/8 w - - 0 1", stars: ["e4", "d5", "d8"] }] },
  { id: "check", name: "check", icon: "❗", kind: "check", boards: [
    { fen: "4k3/8/8/8/8/8/8/R5K1 w - - 0 1", goal: "give" },
    { fen: "4k3/8/8/8/4N3/8/8/3Q2K1 w - - 0 1", goal: "give" },
    { fen: "4r1k1/8/8/8/Q7/8/3P1P2/1N2KB2 w - - 0 1", goal: "escape", say: "escape" }] },
  { id: "mate", name: "checkmate", icon: "👑", kind: "mate", boards: [
    { fen: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1" },
    { fen: "7k/8/6K1/8/8/8/8/1Q6 w - - 0 1", say: "mateNext" },
    { fen: "6k1/R7/8/8/8/8/8/1R5K w - - 0 1", say: "mateNext" }] },
];
const STUDY_FOR_PIECE = { r: 0, b: 1, q: 2, k: 3, n: 4, p: 5 };
// Elli coaches every lesson (Fable's lines); the pieces react with their faces and bounces.
const STUDY_KEY = `sunny.chess.lessons.v1.${new URL(location.href).searchParams.get("child") || "guest"}`;
const studyDone = new Set();
try { JSON.parse(localStorage.getItem(STUDY_KEY) ?? "[]").forEach((id) => studyDone.add(id)); } catch (err) { log("lesson", "progress-read", `unavailable: ${err.message}`); }
function saveStudy() { try { localStorage.setItem(STUDY_KEY, JSON.stringify([...studyDone])); } catch (err) { log("lesson", "progress-write", `unavailable: ${err.message}`); } }
const STAR_GEO = (() => {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.14 : 0.32, a = (i / 10) * Math.PI * 2 + Math.PI / 2; i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
  g.center();
  return g;
})();
const STAR_MAT = new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffa800, emissiveIntensity: 0.55, metalness: 0.35, roughness: 0.3 });
const studyStars = new Map();
let studyFrozen = new Set();
const studyLesson = () => STUDY[state.study.li];
const studyBoard = () => studyLesson().boards[state.study.bi];
const kingOf = (color) => [...pieces].find((p) => !p.benched && p.type === "k" && p.color === color);

function clearStudy() {
  for (const m of studyStars.values()) board.remove(m);
  studyStars.clear();
  studyFrozen = new Set();
  pieces.forEach((p) => { p.asleep = false; });
  $("lessons").classList.add("hidden");
  $("goal").innerHTML = "";
  document.body.classList.remove("studying");
}
function buildLessonBar() {
  const bar = $("lessons");
  bar.innerHTML = "";
  STUDY.forEach((L, i) => {
    const b = document.createElement("button");
    b.className = `${i === state.study.li ? "cur" : ""} ${studyDone.has(L.id) ? "done" : ""}`;
    b.textContent = L.icon;
    b.setAttribute("aria-label", L.name);
    b.onclick = () => { if (!state.busy || i !== state.study.li) loadStudy(i, 0); };
    bar.append(b);
  });
  bar.classList.remove("hidden");
}
function updateGoal(boardsDone) {
  const L = studyLesson();
  if (L.kind === "stars") {
    const total = studyBoard().stars.length, got = total - studyStars.size;
    $("goal").innerHTML = Array.from({ length: total }, (_, i) => `<span class="${i < got ? "on" : ""}">⭐</span>`).join("");
  } else {
    const done = boardsDone ?? state.study.bi;
    $("goal").innerHTML = L.boards.map((_, i) => `<span class="${i < done ? "on" : ""}">${L.icon}</span>`).join("");
  }
}
function openStudy(li) {
  if (AC.state !== "running") AC.resume();
  const next = STUDY.findIndex((L) => !studyDone.has(L.id));
  $("start").classList.add("hidden"); $("end").classList.add("hidden"); $("hud").classList.remove("hidden");
  document.body.classList.add("studying");
  companion.base.set(0, 0, -1.45); companion.yaw = 0; placeCompanion();
  CAM.az = 0; CAM.azTarget = 0;
  if (!vitals.startedAt) vitals.startedAt = Date.now();
  startHeartbeat();
  event("game_started", { game: "chess", mode: "lessons" });
  loadStudy(li ?? (next < 0 ? 0 : next), 0);
}
async function loadStudy(li, bi) {
  state.gameId++;
  const gid = state.gameId;
  state.study = { li, bi, ghosted: false };
  state.playing = true; state.busy = true; state.pendingReply = null;
  clearMarkers(); clearBadges(); clearHint(); deselect();
  for (const m of studyStars.values()) board.remove(m);
  studyStars.clear();
  const L = STUDY[li], B = L.boards[bi];
  chess.load(B.fen, { skipValidation: true });
  rebuildFromPosition(true);
  studyFrozen = new Set(B.frozen ?? []);
  pieces.forEach((p) => { p.asleep = studyFrozen.has(p.square); });
  for (const sq of B.stars ?? []) {
    const star = new THREE.Mesh(STAR_GEO, STAR_MAT);
    star.castShadow = true;
    star.userData.baseY = TOP + (chess.get(sq) ? 1.45 : 0.6);
    star.position.copy(sqPos(sq, star.userData.baseY));
    star.scale.setScalar(0.001);
    board.add(star);
    studyStars.set(sq, star);
    tween(0.4, (k) => star.scale.setScalar(Math.max(0.001, k * 1.2)), ease.back);
  }
  buildLessonBar();
  updateGoal();
  updateTurnLight();
  log("lesson", "load", `${L.name} board ${bi + 1}/${L.boards.length}`);
  report();
  await wait(0.5);
  if (gid !== state.gameId) return;
  const key = B.say ?? (L.kind === "stars" ? L.id : L.kind === "mate" ? "mate" : "check");
  companionSay(COACH[key], L.kind === "stars" ? "⭐" : L.icon, bi === 0 && li === 0 ? "wave" : null);
  if (B.goal === "escape") { const k = updateCheck(); if (k) { k.worry = 1; k.shake = 1; playSample("check", SFX.check); } }
  state.busy = false;
  noteAction();
}
function studyTap(sq) {
  if (!state.playing || !sq || state.busy) return;
  if (AC.state !== "running") AC.resume();
  noteAction();
  const p = pieceAt(sq);
  if (state.selected && state.legal.some((m) => m.to === sq)) { studyMove(sq); return; }
  if (p?.asleep) { p.shake = 1; SFX.nope(); companionSay(COACH.sleepy, "💤"); return; }
  if (p && p.color === "w") { if (state.selected === p) deselect(); else select(p); return; }
  if (p && studyLesson().kind !== "stars") { peek(p); return; }
  if (state.selected) { state.selected.shake = 1; SFX.nope(); deselect(); }
}
function collectStar(sq) {
  const star = studyStars.get(sq);
  if (!star) return;
  studyStars.delete(sq);
  playSample("star", () => SFX.ripple(8));
  burst(worldOf(star.position), { n: 34, colors: [0xffd23f, 0xfff3b0, 0xffffff], speed: 0.7, up: 0.9, life: 1.0 });
  const from = star.position.clone();
  tween(0.45, (k) => { star.scale.setScalar(1.2 + k * 1.2); star.position.y = from.y + k * 0.8; }, ease.out).then(() => board.remove(star));
  updateGoal();
}
async function studyMove(to) {
  const options = state.legal.filter((m) => m.to === to);
  if (!options.length) return;
  const choice = options.find((m) => !m.promotion || m.promotion === "q");
  const gid = state.gameId, L = studyLesson(), B = studyBoard();
  state.busy = true;
  const before = chess.fen();
  const m = chess.move({ from: choice.from, to: choice.to, promotion: choice.promotion });
  state.selected = null; state.legal = [];
  await animateMove(m);
  if (gid !== state.gameId) return;
  if (m.promotion) companionSay(COACH.promoted, "👑", "surprise_jump");
  if (L.kind === "stars") {
    chess.setTurn("w"); // no opponent in a star lesson: it is always her move
    collectStar(m.to);
    report(`Lesson: her ${NAME[m.piece]} moved to ${m.to}; ${studyStars.size} stars left`);
    if (!studyStars.size) return studyBoardDone(gid);
    state.busy = false;
    return;
  }
  const goal = L.kind === "mate" ? "mate" : B.goal;
  const ok = goal === "escape" ? true : goal === "give" ? chess.isCheck() : chess.isCheckmate();
  if (ok) {
    if (goal === "escape") { checkGlow.visible = false; companionSay(COACH.safe, "😮‍💨"); }
    else {
      const k = updateCheck();
      if (k) { k.worry = 1; k.shake = 1.4; }
      companionSay(pick(goal === "mate" ? COACH.mateYes : COACH.checkYes), goal === "mate" ? "👑" : "❗", "surprise_jump");
      playSample(goal === "mate" ? "checkmate" : "check", goal === "mate" ? SFX.win : SFX.check);
    }
    signal(vitals.flowSignals, `lesson_${L.id}_solved`);
    await wait(1.6);
    if (gid !== state.gameId) return;
    return studyBoardDone(gid);
  }
  // not yet: show why, then put the board back
  const theirKing = kingOf("b");
  if (chess.isCheck() && theirKing) {
    updateCheck(); theirKing.worry = 1;
    companionSay(COACH.mateEscape, "😜");
    const run = chess.moves({ verbose: true }).find((x) => x.piece === "k");
    await wait(0.9);
    if (run && gid === state.gameId) { checkGlow.visible = false; await hop(theirKing, run.to); }
    await wait(1.2);
  } else {
    SFX.nope();
    companionSay(goal === "give" ? COACH.checkNo : COACH.mateNoCheck, "🤔", "shrug");
    await wait(2.0);
  }
  if (gid !== state.gameId) return;
  signal(vitals.frustrationSignals, `lesson_${L.id}_retry`);
  chess.load(before, { skipValidation: true });
  rebuildFromPosition(false);
  pieces.forEach((p) => { p.asleep = studyFrozen.has(p.square); });
  if (goal === "escape") updateCheck(); else checkGlow.visible = false;
  state.busy = false;
}
async function studyBoardDone(gid) {
  const L = studyLesson(), last = state.study.bi === L.boards.length - 1;
  playSample("lesson-done", SFX.win);
  for (let i = 0; i < (last ? 3 : 1); i++) setTimeout(() => burst(new THREE.Vector3(rand(-1, 1), 1.6, rand(-0.8, 0.6)), { n: 80, speed: 1.3, up: 1.2, life: 2.0, gravity: 1.6 }), i * 300);
  if (L.kind === "stars") companionSay(pick(COACH.levelDone), "🎉", last ? "dance_victory" : "silly_laugh");
  pieces.forEach((p) => { if (!p.benched && p.color === "w") { p.happy = 1; p.squash = 1; } });
  event("correct_answer", { what: "lesson_board_done", lesson: L.name, board: state.study.bi + 1 });
  if (L.kind !== "stars") updateGoal(state.study.bi + 1);
  if (last && !studyDone.has(L.id)) { studyDone.add(L.id); saveStudy(); }
  log("lesson", "board-done", `${L.name} ${state.study.bi + 1}/${L.boards.length}`);
  await wait(last ? 2.8 : 1.8);
  if (gid !== state.gameId) return;
  if (!last) return loadStudy(state.study.li, state.study.bi + 1);
  if (state.study.li + 1 < STUDY.length) return loadStudy(state.study.li + 1, 0);
  leaveStudy(); // every lesson done: back to the start screen, ready for a real game with Elli
}
function leaveStudy() {
  state.study = null;
  clearStudy();
  chess.reset();
  rebuildFromPosition(true);
}
function studyAnswer() {
  const L = studyLesson(), B = studyBoard();
  if (L.kind !== "stars") {
    const goal = L.kind === "mate" ? "mate" : B.goal;
    return chess.moves({ verbose: true }).find((m) => { const c = new Chess(chess.fen(), { skipValidation: true }); c.move(m); return goal === "mate" ? c.isCheckmate() : goal === "give" ? c.isCheck() : true; }) ?? null;
  }
  // the shortest way to the next star (breadth-first, at most 4 moves deep)
  const targets = new Set(studyStars.keys());
  let frontier = [{ fen: chess.fen(), first: null }];
  const seen = new Set([chess.fen().split(" ")[0]]);
  for (let depth = 0; depth < 4 && frontier.length; depth++) {
    const next = [];
    for (const node of frontier) {
      const c = new Chess(node.fen, { skipValidation: true });
      for (const m of c.moves({ verbose: true })) {
        if (studyFrozen.has(m.from)) continue;
        const first = node.first ?? m;
        if (targets.has(m.to)) return first;
        const c2 = new Chess(node.fen, { skipValidation: true });
        c2.move({ from: m.from, to: m.to, promotion: m.promotion ? "q" : undefined });
        const parts = c2.fen().split(" "); parts[1] = "w"; parts[3] = "-";
        if (seen.has(parts[0])) continue;
        seen.add(parts[0]);
        next.push({ fen: parts.join(" "), first });
      }
    }
    frontier = next;
  }
  return null;
}
function studyHint() {
  if (!state.playing || state.busy) return;
  const move = studyAnswer();
  if (!move) return;
  deselect();
  showHint(move.from, move.to);
  const p = pieceAt(move.from);
  if (p) { p.happy = 1; p.squash = 1; }
  companionSay(pick(LINES.hint), "💡");
  vitals.hints++;
  noteAction();
  report("Lesson: she asked for an idea; a glowing arrow shows one");
}

// -------------------- rebuild pieces from the chess position --------------------
function rebuildFromPosition(pop = true) {
  [...pieces].forEach(removePiece);
  benchCount.w = 0; benchCount.b = 0;
  const b = chess.board();
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    const p = b[i][j];
    if (!p) continue;
    const piece = createPiece(p.type, p.color, p.square);
    if (pop) { piece.group.scale.setScalar(0.001); const d = (i * 8 + j) * 0.012; wait(d).then(() => tween(0.35, (k) => piece.group.scale.setScalar(Math.max(0.001, k)), ease.back)); }
  }
  for (const m of chess.history({ verbose: true })) {
    if (!m.captured) continue;
    const color = m.color === "w" ? "b" : "w";
    const p = createPiece(m.captured, color, "a1");
    p.benched = true; p.square = null;
    p.group.position.copy(benchSlot(color, benchCount[color]++));
    p.group.scale.setScalar(0.62);
  }
  const last = chess.history({ verbose: true }).at(-1);
  if (last) showLastMove(last.from, last.to); else lastMoveTiles.forEach((t) => { t.visible = false; });
  updateCheck();
  updateTurnLight();
}

function updateCheck() {
  pieces.forEach((p) => { if (p.type === "k") p.inCheck = false; });
  if (chess.isCheck()) {
    const king = [...pieces].find((p) => !p.benched && p.type === "k" && p.color === chess.turn());
    if (king) { king.inCheck = true; checkGlow.position.copy(sqPos(king.square, TOP + 0.01)); checkGlow.visible = true; return king; }
  }
  checkGlow.visible = false;
  return null;
}

// -------------------- selection & teaching --------------------
function deselect() {
  if (state.selected) state.selected.liftTarget = 0;
  state.selected = null; state.legal = [];
  selRing.visible = false;
  clearMarkers();
}
function select(piece) {
  deselect();
  clearHint();
  state.selected = piece;
  piece.liftTarget = 0.35;
  piece.happy = 1;
  selRing.position.copy(sqPos(piece.square, TOP + 0.03));
  selRing.visible = true;
  playSample("pick-up", () => SFX.select(piece.type), 0.7);
  state.legal = chess.moves({ square: piece.square, verbose: true });
  const targets = [...new Map(state.legal.map((m) => [m.to, m])).values()];
  const [pf, pr] = sqFR(piece.square);
  targets.sort((a, b) => { const [af, ar] = sqFR(a.to), [bf, br] = sqFR(b.to); return Math.hypot(af - pf, ar - pr) - Math.hypot(bf - pf, br - pr); });
  targets.forEach((m, i) => { addMarker(m.to, m.captured ? "take" : "move", i * 0.05); setTimeout(() => SFX.ripple(i), (i * 50) / SPEED); });
  // Teaching: the first two times a kind of piece is picked, it introduces itself and a ghost hops through its moves
  const n = state.introduced.has(piece.type + "2") ? 2 : state.introduced.has(piece.type) ? 1 : 0;
  if (state.study) { // ADDITION: in a lesson Elli already explained the piece; the ghost shows its moves once per board
    if (!state.study.ghosted && targets.length) { state.study.ghosted = true; ghostTour(piece, targets.slice(0, 3).map((m) => m.to)); }
  } else if (n < 2) {
    state.introduced.add(n === 0 ? piece.type : piece.type + "2");
    say(LINES.intro[piece.type][n], { kind: "piece", piece }, "💬");
    if (targets.length) ghostTour(piece, targets.slice(0, 3).map((m) => m.to));
  }
  if (!targets.length) {
    piece.shake = 1; SFX.nope();
    if (chess.isCheck()) mustSaveKing(); else if (performance.now() - state.lastNag > 6000) { state.lastNag = performance.now(); companionSay(pick(LINES.cantMove), "🤔"); }
  }
}
function mustSaveKing() {
  const king = updateCheck();
  if (king) { king.shake = 1; king.worry = 1; }
  playSample("check", SFX.check);
  if (performance.now() - state.lastNag > 4000) { state.lastNag = performance.now(); companionSay(pick(LINES.mustSave), "👑"); }
}
// peek: tapping an opponent piece shows (orange) where it could go next. Spotting threats is the strategy habit.
function peek(piece) {
  deselect();
  clearHint();
  piece.shake = 0.6;
  SFX.select(piece.type);
  let moves = [];
  try { const c = new Chess(chess.fen()); c.setTurn(piece.color); moves = c.moves({ square: piece.square, verbose: true }); } catch { moves = []; }
  [...new Set(moves.map((m) => m.to))].forEach((sq, i) => addMarker(sq, "peek", i * 0.04));
  if (!state.introduced.has("peek" + piece.type)) { state.introduced.add("peek" + piece.type); say(pick(LINES.intro[piece.type]), { kind: "piece", piece }, "👀"); }
}

// ghost: a see-through copy hops to a few of the legal squares, showing the move shape in motion
const GHOST_MAT = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false });
async function ghostTour(piece, squares) {
  const gid = state.gameId;
  const ghost = buildPieceMesh(piece.type, piece.color).inner;
  ghost.traverse((o) => { if (o.isMesh) { o.material = GHOST_MAT; o.castShadow = false; } });
  ghost.position.copy(sqPos(piece.square));
  board.add(ghost);
  for (const sq of squares) {
    if (state.selected !== piece || gid !== state.gameId) break;
    const from = sqPos(piece.square), to = sqPos(sq), h = piece.type === "n" ? 1.3 : 0.5;
    await tween(0.45, (k) => { ghost.position.lerpVectors(from, to, k); ghost.position.y = TOP + Math.sin(Math.PI * k) * h; });
    await wait(0.15);
  }
  board.remove(ghost);
}

// -------------------- moving --------------------
async function hop(piece, toSq, { big = piece.type === "n", dur } = {}) {
  const from = piece.group.position.clone(), to = sqPos(toSq);
  const dist = from.distanceTo(to);
  const height = big ? 1.4 : 0.35 + dist * 0.12;
  playSample(MOVE_SND[piece.type], () => SFX.hop(big));
  await tween(dur ?? 0.32 + dist * 0.045, (k) => {
    piece.group.position.lerpVectors(from, to, k);
    piece.group.position.y = from.y + Math.sin(Math.PI * k) * height;
    piece.inner.rotation.x = Math.sin(Math.PI * k) * (to.z > from.z ? 0.25 : -0.25);
    if (big) piece.spin = k * Math.PI * 2;
  });
  piece.inner.rotation.x = 0; piece.spin = 0;
  piece.squash = 1;
  if (!samples[MOVE_SND[piece.type]]) SFX.land();
  burst(worldOf(to), { n: 8, colors: [0xffffff, 0xffe9b0], speed: 0.4, up: 0.25, life: 0.5, size: 0.6, gravity: 1 });
}
async function sendToBench(victim) {
  victim.benched = true;
  victim.worry = 1;
  const color = victim.color;
  const slot = benchSlot(color, benchCount[color]++);
  say(pick(LINES.tagged), { kind: "piece", piece: victim }, "😮");
  playSample("capture", SFX.tag, 0.95);
  burst(worldOf(victim.group.position).add(new THREE.Vector3(0, 0.15, 0)), { n: 40, speed: 0.8, up: 1.0, life: 1.1 });
  const from = victim.group.position.clone();
  const up = from.clone(); up.y += 2.2;
  await tween(0.45, (k) => { victim.group.position.lerpVectors(from, up, k); victim.spin = k * Math.PI * 4; }, ease.out);
  SFX.pop();
  await tween(0.6, (k) => {
    victim.group.position.lerpVectors(up, slot, k);
    victim.group.position.y = up.y + (slot.y - up.y) * k + Math.sin(Math.PI * k) * 0.8;
    victim.group.scale.setScalar(1 - 0.38 * k);
    victim.spin = Math.PI * 4 + k * Math.PI * 2;
  });
  victim.spin = 0; victim.square = null; victim.squash = 1; victim.worry = 0; victim.happy = 1;
  SFX.land();
}

async function animateMove(m) {
  const mover = pieceAt(m.from);
  if (!mover) { rebuildFromPosition(false); return; }
  clearMarkers(); clearHint(); selRing.visible = false;
  mover.liftTarget = 0;
  let victim = null;
  if (m.flags.includes("e")) victim = pieceAt(m.to[0] + m.from[1]);
  else if (m.captured) victim = pieceAt(m.to);
  if (victim) victim.worry = 1;
  const jobs = [];
  if (m.flags.includes("k") || m.flags.includes("q")) {
    const r = m.to[1];
    const rook = pieceAt((m.flags.includes("k") ? "h" : "a") + r);
    if (rook) { rook.square = (m.flags.includes("k") ? "f" : "d") + r; jobs.push(wait(0.15).then(() => hop(rook, rook.square, { big: true }))); }
  }
  mover.square = m.to;
  const moving = hop(mover, m.to);
  if (victim) jobs.push(wait(0.2).then(() => sendToBench(victim)));
  await Promise.all([moving, ...jobs]);
  if (m.promotion) {
    playSample("promotion", SFX.magic);
    burst(worldOf(mover.group.position).add(new THREE.Vector3(0, 0.2, 0)), { n: 60, colors: [0xffcf4a, 0xffffff, 0xff9fbf], speed: 0.6, up: 1.2 });
    await tween(0.25, (k) => mover.group.scale.setScalar(1 - 0.7 * k));
    setType(mover, m.promotion);
    await tween(0.35, (k) => mover.group.scale.setScalar(0.3 + 0.7 * k), ease.back);
    say(LINES.promoted, { kind: "piece", piece: mover }, "👑");
  } else if (!victim && Math.random() < 0.3) {
    say(pick(LINES.hop[mover.type]), { kind: "piece", piece: mover });
  }
  showLastMove(m.from, m.to);
}

// pieces of `color` that the other side could win right now (attacked and either unprotected or attacked by a cheaper piece)
function piecesInDanger(color) {
  const opp = color === "w" ? "b" : "w";
  const out = [];
  for (const row of chess.board()) for (const p of row) {
    if (!p || p.color !== color || p.type === "k" || p.type === "p") continue;
    const attackers = chess.attackers(p.square, opp);
    if (!attackers.length) continue;
    const cheapest = Math.min(...attackers.map((s) => VAL[chess.get(s).type]));
    if (!chess.isAttacked(p.square, color) || cheapest < VAL[p.type]) out.push({ square: p.square, type: p.type, attackers });
  }
  return out.sort((a, b) => VAL[b.type] - VAL[a.type]);
}

async function playerMove(to) {
  const options = state.legal.filter((m) => m.to === to);
  if (!options.length) return;
  const choice = options.find((m) => !m.promotion || m.promotion === "q");
  state.busy = true;
  const gid = state.gameId;
  const m = chess.move({ from: choice.from, to: choice.to, promotion: choice.promotion });
  log("move", "kid", m.san);
  noteAction(); // ADDITION: contract
  if (m.captured) { vitals.kidCaptures++; signal(vitals.flowSignals, "tagged_a_piece"); event("correct_answer", { what: "tagged_piece", piece: NAME[m.captured] }); }
  state.selected = null; state.legal = [];
  clearBadges();
  await animateMove(m);
  if (gid !== state.gameId) return;
  if (m.captured && state.mode === "ai") companionSay(pick(LINES.kidTakes), "😲", "surprise_jump");
  await afterMove(m);
}

async function afterMove(m) {
  const gid = state.gameId;
  report(); // ADDITION: contract
  updateTurnLight();
  const king = updateCheck();
  if (chess.isGameOver()) return endGame();
  if (king) {
    playSample("check", SFX.check); king.worry = 1; king.shake = 1;
    if (state.mode === "ai") companionSay(pick(king.color === "b" ? LINES.kidCheck : LINES.compCheck), "⚠️", king.color === "b" ? "surprise_jump" : null);
    else say(LINES.kingCheck, { kind: "piece", piece: king }, "⚠️");
  }
  if (state.mode === "two") {
    await swingCamera();
    if (gid !== state.gameId) return;
    state.busy = false;
    return;
  }
  if (chess.turn() !== state.human) {
    // Coach: if the kid just left a strong piece where it can be tagged, pause and offer a take-back
    const danger = piecesInDanger(state.human).filter((d) => d.type !== "p" && (d.square === m.to || VAL[d.type] >= 5));
    if (danger.length && !king) {
      const d = danger[0];
      const target = pieceAt(d.square);
      if (target) addBadge(target);
      d.attackers.forEach((sq) => { const a = pieceAt(sq); if (a) a.shake = 1; });
      companionSay(pick(LINES.sureWarn), "🤔", "ponder_moment");
      event("wrong_answer", { what: "piece_left_in_danger", piece: NAME[d.type] }); // ADDITION: contract
      $("bUndo").classList.add("pulse");
      state.busy = false; // she may tap undo while I wait
      state.pendingReply = gid;
      await wait(4.2);
      $("bUndo").classList.remove("pulse");
      if (state.pendingReply !== gid || gid !== state.gameId || chess.turn() === state.human) return;
      state.pendingReply = null;
      state.busy = true;
      clearBadges();
    }
    await companionTurn();
  } else {
    state.busy = false;
  }
}

const _hand = new THREE.Vector3();
async function companionTurn() {
  const gid = state.gameId;
  state.busy = true;
  deselect();
  play(Math.random() < 0.5 ? "think" : "ponder_moment");
  const t0 = performance.now();
  const res = await askEngine(state.level);
  const minThink = (FAST ? 0.1 : rand(1.2, 2.0)) * 1000;
  await new Promise((r) => setTimeout(r, Math.max(0, minThink - (performance.now() - t0))));
  if (gid !== state.gameId || chess.turn() === state.human) return;
  if (!res.move) { log("ai", "no-move", res.error ?? ""); state.busy = false; return; }
  log("ai", "move", `${res.move.from}-${res.move.to} level ${state.level} ${res.ms} ms ${res.nodes} nodes`);
  if (companion.current === "think") play("idle_stand", 0.5);
  // a little magic spark flies from her hand to the piece she picks
  const piece = pieceAt(res.move.from);
  if (piece) {
    const handBone = vrm.humanoid.getRawBoneNode("rightHand") ?? vrm.scene;
    handBone.getWorldPosition(_hand);
    const target = worldOf(sqPos(res.move.from, TOP + 0.9));
    SFX.magic();
    const spark = { p: _hand.clone() };
    await tween(0.5, (k) => { spark.p.lerpVectors(_hand, target, k); spark.p.y += Math.sin(Math.PI * k) * 0.25; burst(spark.p, { n: 2, colors: [0xffe680, 0xffffff, 0xd2b8ff], speed: 0.05, up: 0.05, life: 0.45, size: 0.7, gravity: 0 }); });
    piece.liftTarget = 0.3;
    await wait(0.25);
  }
  if (gid !== state.gameId) return;
  const m = chess.move(res.move);
  await animateMove(m);
  if (gid !== state.gameId) return;
  if (m.captured) companionSay(pick(LINES.compTakes), "😄", "silly_laugh");
  // after her move: mark the kid's pieces she could tag next, and say it out loud once in a while
  const king = chess.isCheck();
  if (!chess.isGameOver() && !king) {
    const danger = piecesInDanger(state.human);
    danger.slice(0, 2).forEach((d) => { const p = pieceAt(d.square); if (p) addBadge(p); });
    if (danger.length && !m.captured && (VAL[danger[0].type] >= 5 || Math.random() < 0.5)) companionSay(pick(LINES.danger(danger[0].type)), "👀");
  }
  await afterMove(m);
}

// -------------------- camera --------------------
const CAM = { dist: 2.75, height: 2.75, lookY: 0.86, lookZ: -0.3, az: 0, azTarget: 0 };
function fitCamera() {
  // tuned at 16:9; narrower screens back the camera off so the whole board and her face stay in view
  const aspect = innerWidth / innerHeight;
  const k = Math.max(1, 1.7 / aspect);
  camera.aspect = aspect;
  camera.fov = 44;
  CAM.dist = 2.75 * k;
  CAM.height = 2.75 * Math.pow(k, 0.8);
  camera.updateProjectionMatrix();
}
fitCamera();
async function swingCamera() {
  const target = chess.turn() === "w" ? 0 : Math.PI;
  if (Math.abs(target - CAM.azTarget) < 0.01) return;
  SFX.whoosh();
  showBubble(ME, chess.turn() === "w" ? "⚪" : "🟣"); // shown, not said: two children playing each other already talk plenty (owner, 12/24)
  const from = CAM.az;
  CAM.azTarget = target;
  await tween(1.1, (k) => { CAM.az = from + (target - from) * k; });
}

// -------------------- game lifecycle --------------------
function newGame(mode, level) {
  state.gameId++;
  state.mode = mode; state.level = level; state.human = "w";
  state.pendingReply = null; state.selected = null; state.legal = [];
  clearMarkers(); clearBadges(); clearHint();
  if (state.study) { state.study = null; clearStudy(); } // ADDITION
  chess.reset();
  CAM.az = 0; CAM.azTarget = 0;
  // two players: she steps to the side as cheerleader; vs. companion she stands across the board
  if (mode === "two") { companion.base.set(-2.05, 0, -0.55); companion.yaw = 1.0; }
  else { companion.base.set(0, 0, -1.45); companion.yaw = 0; }
  placeCompanion();
  vrm.springBoneManager?.reset?.();
  rebuildFromPosition(true);
  adaptAfter = performance.now() + 6000;
  $("start").classList.add("hidden"); $("end").classList.add("hidden"); $("hud").classList.remove("hidden");
  $("bHint").classList.toggle("dim", false);
  state.playing = true;
  state.busy = false;
  companionSay(pick(mode === "two" ? LINES.startTwo : LINES.start), "👋", "wave");
  log("game", "start", `mode=${mode} level=${level}`);
  if (!vitals.startedAt) vitals.startedAt = Date.now(); // ADDITION: contract
  startHeartbeat(); event("game_started", { game: "chess", mode, level }); report();
}

const MEDALS = {
  win: `<svg viewBox="0 0 160 160"><path d="M50 18h60v40a30 30 0 0 1-60 0Z" fill="#ffcf4a" stroke="#c98a10" stroke-width="5"/><path d="M50 30H28q0 30 26 32M110 30h22q0 30-26 32" fill="none" stroke="#c98a10" stroke-width="6"/><path d="M70 88h20l4 26H66Z" fill="#ffcf4a" stroke="#c98a10" stroke-width="5"/><rect x="48" y="114" width="64" height="20" rx="6" fill="#ff8fae" stroke="#c94f74" stroke-width="5"/><path d="M80 30l5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2Z" fill="#fff"/></svg>`,
  lose: `<svg viewBox="0 0 160 160"><path d="M80 138S22 100 22 62a28 28 0 0 1 58-12 28 28 0 0 1 58 12c0 38-58 76-58 76Z" fill="#ff8fae" stroke="#c94f74" stroke-width="5"/><circle cx="62" cy="68" r="6" fill="#3b2a5c"/><circle cx="98" cy="68" r="6" fill="#3b2a5c"/><path d="M64 88q16 14 32 0" fill="none" stroke="#3b2a5c" stroke-width="5" stroke-linecap="round"/></svg>`,
  draw: `<svg viewBox="0 0 160 160"><circle cx="56" cy="80" r="34" fill="#fff6ea" stroke="#3b2a5c" stroke-width="5"/><circle cx="104" cy="80" r="34" fill="#a68bff" stroke="#3b2a5c" stroke-width="5"/><path d="M44 84q12 10 24 0M92 84q12 10 24 0" fill="none" stroke="#3b2a5c" stroke-width="5" stroke-linecap="round"/><circle cx="46" cy="72" r="4" fill="#3b2a5c"/><circle cx="66" cy="72" r="4" fill="#3b2a5c"/><circle cx="94" cy="72" r="4" fill="#3b2a5c"/><circle cx="114" cy="72" r="4" fill="#3b2a5c"/></svg>`,
};
async function endGame() {
  const gid = state.gameId;
  state.busy = true; state.playing = false;
  deselect(); clearBadges();
  let result = "draw";
  if (chess.isCheckmate()) {
    const loser = chess.turn();
    result = state.mode === "two" ? "win" : loser === state.human ? "lose" : "win";
    const king = [...pieces].find((p) => !p.benched && p.type === "k" && p.color === loser);
    if (king) { king.worry = 1; king.shake = 1.5; }
  }
  log("game", "end", `${result} after ${chess.history().length} plies (${chess.isCheckmate() ? "checkmate" : "draw"})`);
  { // ADDITION: contract, one completion per game
    clearInterval(heartbeat); heartbeat = null;
    if (result === "win") signal(vitals.flowSignals, "checkmate_win");
    const spent = Date.now() - (vitals.startedAt || Date.now());
    event("session_complete", { game: "chess", result });
    window.chessComplete?.({ accuracy: result === "win" ? 1 : result === "draw" ? 0.5 : 0, xpEarned: result === "win" ? 30 : 15, timeSpent_ms: spent,
      result, moves: Math.ceil(chess.history().length / 2), level: state.level, kidCaptures: vitals.kidCaptures, undos: vitals.undos, hints: vitals.hints,
      vitalSigns: { activeDuration_ms: spent, idleEvents: vitals.idleEvents, abandonments: 0, reengagements: vitals.reengagements, frustrationSignals: vitals.frustrationSignals, flowSignals: vitals.flowSignals } });
  }
  if (result === "win") {
    playSample("checkmate", SFX.win);
    for (let i = 0; i < 4; i++) setTimeout(() => burst(new THREE.Vector3(rand(-1, 1), 1.6, rand(-0.8, 0.6)), { n: 90, speed: 1.4, up: 1.3, life: 2.4, gravity: 1.6 }), i * 350);
    if (state.mode === "ai") { companionSay(pick(LINES.win), "🏆", "surprise_jump"); setTimeout(() => { if (gid === state.gameId) play("dance_victory"); }, 2200); }
    else { companionSay(LINES.twoWin[chess.turn() === "w" ? "b" : "w"], "🏆", "dance_victory"); }
  } else if (result === "lose") {
    SFX.soft();
    companionSay(pick(LINES.lose), "💖", "quick_formal_bow");
  } else {
    SFX.soft();
    companionSay(pick(LINES.draw), "🤝", "shrug");
  }
  await wait(2.4);
  if (gid !== state.gameId) return;
  $("medal").innerHTML = MEDALS[result];
  $("end").classList.remove("hidden");
}

function goHome() {
  if (state.study) leaveStudy(); // ADDITION
  state.gameId++;
  state.playing = false; state.busy = true;
  deselect(); clearBadges(); clearHint();
  $("hud").classList.add("hidden"); $("end").classList.add("hidden"); $("start").classList.remove("hidden");
  companion.base.set(0, 0, -1.45); companion.yaw = 0; placeCompanion();
  CAM.az = 0; CAM.azTarget = 0;
  play("wave");
  report();
}

function undo() {
  if (!state.playing || chess.history().length === 0) return;
  if (!humanTurn() && state.pendingReply == null && state.mode === "ai") return; // she is mid-move
  state.gameId++; // cancels her pending reply and any running sequences
  state.pendingReply = null;
  $("bUndo").classList.remove("pulse");
  chess.undo();
  if (state.mode === "ai" && chess.turn() !== state.human && chess.history().length) chess.undo();
  deselect(); clearBadges(); clearHint();
  SFX.whoosh();
  rebuildFromPosition(true);
  if (state.mode === "two") { CAM.azTarget = chess.turn() === "w" ? 0 : Math.PI; CAM.az = CAM.azTarget; }
  state.busy = false;
  if (companion.current !== "idle_stand") play("idle_stand", 0.4);
  log("game", "undo", `${chess.history().length} plies`);
  vitals.undos++; signal(vitals.flowSignals, "took_a_move_back"); noteAction(); report(); // ADDITION: contract
}

async function hint() {
  if (state.study) return studyHint(); // ADDITION
  if (!state.playing || state.busy || !humanTurn()) return;
  const gid = state.gameId;
  $("bHint").classList.add("dim");
  const res = await askEngine("hint");
  $("bHint").classList.remove("dim");
  if (gid !== state.gameId || !res.move || !humanTurn()) return;
  deselect();
  showHint(res.move.from, res.move.to);
  const p = pieceAt(res.move.from);
  if (p) { p.happy = 1; p.squash = 1; }
  companionSay(pick(LINES.hint), "💡");
  log("hint", "shown", `${res.move.from}-${res.move.to}`);
}

// -------------------- input --------------------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function squareFromEvent(e) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const pieceMeshes = [];
  pieces.forEach((p) => { if (!p.benched) p.inner.traverse((o) => { if (o.isMesh) pieceMeshes.push(o); }); });
  const hit = ray.intersectObjects(pieceMeshes, false)[0];
  if (hit) return hit.object.userData.piece.square;
  const h = ray.intersectObject(pickPlane, false)[0];
  if (!h) return null;
  const local = board.worldToLocal(h.point.clone());
  const f = Math.floor(local.x + 4), r = Math.floor(4 - local.z);
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? sqName(f, r) : null;
}
function tapSquare(sq) {
  if (state.study) return studyTap(sq); // ADDITION: lessons
  // ADDITION: on the start screen, tapping one of her cream pieces opens that piece's lesson
  if (!state.playing && sq && !$("start").classList.contains("hidden")) { const p = pieceAt(sq); if (p && p.color === "w" && STUDY_FOR_PIECE[p.type] != null) { openStudy(STUDY_FOR_PIECE[p.type]); return; } }
  if (!state.playing || !sq) return;
  if (AC.state !== "running") AC.resume();
  if (state.busy) return;
  if (!humanTurn()) return;
  const p = pieceAt(sq);
  const mover = chess.turn();
  if (state.selected && state.legal.some((m) => m.to === sq)) { playerMove(sq); return; }
  if (p && p.color === mover) {
    if (state.selected === p) { deselect(); return; }
    if (state.pendingReply != null) return; // waiting on take-back decision: only undo or wait
    select(p);
    return;
  }
  if (p && p.color !== mover) { peek(p); return; }
  if (state.selected) { state.selected.shake = 1; SFX.nope(); deselect(); }
}
const companionBox = new THREE.Box3();
canvas.addEventListener("pointerdown", (e) => {
  const sq = squareFromEvent(e); // also aims the ray
  if (!sq && window.parent !== window && ray.ray.intersectsBox(companionBox.setFromObject(vrm.scene))) { log("call", "companion", "tapped"); window.parent.postMessage({ type: "companion_tapped" }, "*"); return; }
  tapSquare(sq);
});

$("bHome").onclick = $("bHome2").onclick = () => goHome();
$("bAgain").onclick = () => newGame(state.mode, state.level);
$("bUndo").onclick = () => undo();
$("bHint").onclick = () => hint();
$("bSound").onclick = () => {
  muted = !muted;
  if (muted) stopVoice();
  $("waves").classList.toggle("hidden", muted);
  $("mute").classList.toggle("hidden", !muted);
};
document.querySelectorAll("#start [data-level]").forEach((b) => { b.onclick = () => { AC.resume(); newGame("ai", Number(b.dataset.level)); }; });
document.querySelector("#start [data-mode=two]").onclick = () => { AC.resume(); newGame("two", 1); };
document.querySelector("#start [data-mode=study]").onclick = () => openStudy(); // ADDITION: lessons
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight, false); fitCamera(); });
renderer.setSize(innerWidth, innerHeight, false);

// =====================================================================
// Frame loop
// =====================================================================
const clock = new THREE.Clock();
const perf = { frames: [], fps: 0, p95: 0, drops: 0, pr: pixelRatio };
const fpsEl = $("fps");
if (params.has("fps")) fpsEl.classList.remove("hidden");
let lowSince = 0;
let adaptAfter = performance.now() + 8000;
const ADAPT = params.get("adapt") !== "0";
const _v = new THREE.Vector3(), _e = new THREE.Euler(), _hq = new THREE.Quaternion();
function measure(now, dt) {
  perf.frames.push(dt * 1000);
  if (perf.frames.length > 120) perf.frames.shift();
  const sorted = [...perf.frames].sort((a, b) => a - b);
  perf.fps = Math.round(1000 / (perf.frames.reduce((a, b) => a + b, 0) / perf.frames.length));
  perf.p95 = Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10;
  // never adapt during loading / new-game pop-in hitches: only a sustained slow GPU should cost sharpness
  if (ADAPT && now > adaptAfter && !document.hidden && perf.frames.length >= 120 && perf.fps < 45) {
    lowSince ||= now;
    if (now - lowSince > 5000 && pixelRatio > 1) { // keep it smooth on a weaker GPU: trade a little sharpness
      pixelRatio = Math.max(1, pixelRatio - 0.25);
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(innerWidth, innerHeight, false);
      perf.pr = pixelRatio; perf.drops++; lowSince = 0;
      log("perf", "pixel-ratio-down", `${pixelRatio} (fps ${perf.fps})`);
    }
  } else lowSince = 0;
  if (params.has("fps")) fpsEl.textContent = `${perf.fps} fps · p95 ${perf.p95} ms · pr ${pixelRatio} · ${renderer.info.render.calls} calls`;
}

function updatePiece(p, t, dt) {
  // facing: every piece turns its face toward whoever is looking (the camera side)
  const camYaw = CAM.az;
  const faceYaw = camYaw + (p.type === "n" ? (p.color === "w" ? -0.55 : 0.55) : 0);
  p.group.rotation.y += (faceYaw - p.group.rotation.y) * Math.min(1, dt * 6);
  p.lift += (p.liftTarget - p.lift) * Math.min(1, dt * 10);
  const bob = p.liftTarget > 0 ? Math.sin(t * 6) * 0.05 : 0;
  p.inner.position.y = p.lift + bob;
  p.squash = Math.max(0, p.squash - dt * 3.2);
  const sq = Math.sin(p.squash * Math.PI * 2.5) * p.squash * 0.22;
  const breathe = Math.sin(t * 2 + p.id) * 0.012;
  p.inner.scale.set(1 + sq * 0.6, 1 - sq + breathe, 1 + sq * 0.6);
  p.shake = Math.max(0, p.shake - dt * 1.8);
  p.inner.rotation.z = Math.sin(t * 28) * p.shake * 0.18;
  p.inner.rotation.y = p.spin;
  p.happy = Math.max(0, p.happy - dt * 0.8);
  // eyes: blink, go wide when worried or in check, squint-happy when picked
  const f = p.face;
  if (t > p.blinkAt) p.blinkAt = t + rand(2, 6);
  const blink = p.asleep ? 0.12 : t > p.blinkAt - 0.12 ? 0.1 : 1; // ADDITION: sleepy lesson blockers keep their eyes shut
  if (p.asleep) p.inner.rotation.z += Math.sin(t * 1.3 + p.id) * 0.06;
  const scared = Math.max(p.worry, p.inCheck ? 1 : 0);
  const eyeY = blink * (1 + scared * 0.3) * (1 - p.happy * 0.35);
  for (const e of f.eyes) {
    e.eye.scale.set(1 + scared * 0.2, eyeY, 1);
    e.pupil.scale.setScalar(1 - scared * 0.35);
    e.pupil.position.x = Math.sin(t * 0.7 + p.id) * 0.012;
  }
  f.mouth.rotation.z = scared > 0.5 ? 0 : Math.PI; // frown when scared
  f.mouth.scale.setScalar(1 + p.happy * 0.5);
}

function updateCompanion(t, dt) {
  mixer.update(dt);
  // look: at the selected / moving thing, otherwise at the player
  const target = state.selected ? worldOf(state.selected.group.position) : camera.position;
  companion.look.lerp(target, Math.min(1, dt * 4));
  const head = vrm.humanoid.getNormalizedBoneNode("head");
  if (head) {
    vrm.scene.getWorldPosition(_v);
    const dx = companion.look.x - _v.x, dy = companion.look.y - (_v.y + 1.45), dz = companion.look.z - _v.z;
    const yaw = Math.atan2(dx, dz) - companion.yaw, pitch = Math.atan2(dy, Math.hypot(dx, dz));
    companion.lookYaw += (THREE.MathUtils.clamp(yaw, -0.7, 0.7) - companion.lookYaw) * Math.min(1, dt * 5);
    companion.lookPitch += (THREE.MathUtils.clamp(pitch, -0.5, 0.3) - companion.lookPitch) * Math.min(1, dt * 5);
    const sgn = V0 ? -1 : 1;
    head.quaternion.multiply(_hq.setFromEuler(_e.set(-companion.lookPitch * sgn * 0.6, companion.lookYaw * 0.6, 0)));
  }
  const em = vrm.expressionManager;
  if (em) {
    if (t > companion.blinkAt) companion.blinkAt = t + rand(2.5, 5.5);
    em.setValue("blink", t > companion.blinkAt - 0.13 ? 1 : 0);
    const talking = speaker?.kind === "companion";
    em.setValue("aa", talking ? 0.12 + 0.5 * Math.abs(Math.sin(t * 13)) * Math.abs(Math.sin(t * 7.3 + 1)) : 0);
    em.setValue("happy", ["silly_laugh", "dance_victory", "wave", "blow_a_kiss"].includes(companion.current) ? 0.7 : 0.25);
    if (!talking && companion.current === "talking") play("idle_stand", 0.5);
  }
  vrm.update(dt);
}

const _bp = new THREE.Vector3(), _side = new THREE.Vector3();
function updateBubble() {
  if (!bubbleWho) return;
  if (performance.now() > bubbleUntil && !(callPhase === "thinking" && bubbleWho === ME) && speaker !== bubbleWho) { bubbleEl.classList.remove("show"); bubbleWho = null; return; }
  const hers = bubbleWho.kind === "companion"; // hers floats beside her face, a piece's sits on top of it
  if (hers) { vrm.humanoid.getRawBoneNode("head")?.getWorldPosition(_bp); _bp.y += 0.08; _bp.add(_side.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(0.17)); }
  else { _bp.copy(worldOf(bubbleWho.piece.group.position)); _bp.y += 0.42; }
  bubbleEl.classList.toggle("beside", hers);
  _bp.project(camera);
  bubbleEl.style.left = `${((_bp.x + 1) / 2) * innerWidth}px`;
  bubbleEl.style.top = `${Math.max(hers ? 60 : 0, ((1 - _bp.y) / 2) * innerHeight)}px`;
}

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  const now = performance.now();
  measure(now, dt);
  for (const tw of tweens) {
    tw.t += dt;
    const k = clamp01(tw.t / tw.dur);
    tw.fn(tw.e(k));
    if (k >= 1) { tweens.delete(tw); tw.resolve(); }
  }
  // camera: gentle drift so the world feels alive; orbit for two-player turns
  const sway = Math.sin(t * 0.25) * 0.05;
  camera.position.set(Math.sin(CAM.az + sway) * CAM.dist, CAM.height + Math.sin(t * 0.3) * 0.02, Math.cos(CAM.az + sway) * CAM.dist + CAM.lookZ * Math.cos(CAM.az));
  camera.lookAt(0, CAM.lookY, CAM.lookZ * Math.cos(CAM.az));
  pieces.forEach((p) => updatePiece(p, t, dt));
  for (const mk of markers) {
    const k = clamp01((now / 1000 - mk.born) / 0.3);
    const s = k <= 0 ? 0.001 : ease.back(k) * (1 + Math.sin(t * 5 + mk.mesh.position.x) * 0.08);
    mk.mesh.scale.setScalar(Math.max(0.001, s));
  }
  selRing.rotation.z = t * 1.5;
  selRing.scale.setScalar(1 + Math.sin(t * 6) * 0.05);
  if (checkGlow.visible) checkGlow.material.opacity = 0.55 + Math.sin(t * 7) * 0.35;
  if (hintArrow) { hintArrow.userData.head.position.y = TOP + 0.35 + Math.abs(Math.sin(t * 5)) * 0.25; MAT.hint.opacity = 0.65 + Math.sin(t * 6) * 0.25; }
  studyStars.forEach((m) => { m.rotation.x = -0.45; m.rotation.y += dt * 1.6; m.position.y = m.userData.baseY + Math.sin(t * 2.2 + m.position.x) * 0.06; }); // ADDITION
  badges.forEach((b) => { b.sprite.position.y = 1.55 + Math.abs(Math.sin(t * 5)) * 0.12; });
  clouds.forEach((c) => { c.position.x += c.userData.speed * dt; if (c.position.x > 12) c.position.x = -12; });
  updateCompanion(t, dt);
  updateParticles(dt);
  updateBubble();
  renderer.render(scene, camera);
  nextFrame(frame);
}
// test hook: ?timer=1 drives frames from a timer so automated runs work while the browser pane is hidden
const nextFrame = params.has("timer") ? (f) => setTimeout(f, 16) : requestAnimationFrame.bind(window);

// =====================================================================
// Boot
// =====================================================================
rebuildFromPosition(false);
state.busy = true;
// warm up every material once so the first tap, capture or hint doesn't hitch on shader compiles
{
  const warm = [MAT.move, MAT.take, MAT.peek, MAT.hint, GHOST_MAT, BADGE_MAT].map((m) => (m.isSpriteMaterial ? new THREE.Sprite(m) : new THREE.Mesh(DOT_GEO, m)));
  warm.forEach((o) => board.add(o));
  lastMoveTiles.forEach((t) => { t.visible = true; }); checkGlow.visible = true;
  renderer.compile(scene, camera);
  renderer.render(scene, camera);
  warm.forEach((o) => board.remove(o));
  lastMoveTiles.forEach((t) => { t.visible = false; }); checkGlow.visible = false;
}
$("loading").style.opacity = "0";
setTimeout(() => $("loading").classList.add("hidden"), 500);
// ADDITION: inside a call, wait for the call's start message before showing the start screen (contract)
function showStart(msg) {
  if (showStart.done) return;
  showStart.done = true;
  log("contract", "start", IN_CALL ? `companion=${msg?.companionName ?? "?"}` : "standalone");
  $("start").classList.remove("hidden");
  report("Chess is open at the start screen");
}
if (IN_CALL) {
  if (window.__chessStart) showStart(window.__chessStart); // it arrived while the scene was loading
  addEventListener("message", (e) => { if (e.data?.type === "start") showStart(e.data); if (e.data?.type === "companion_phase") setCallPhase(String(e.data.phase)); });
  window.parent.postMessage({ type: "ready" }, "*");
}
else showStart();
play("wave");
nextFrame(frame);
log("boot", "ready", `pixelRatio ${pixelRatio}`);

// test + tuning hooks (sandbox only)
window.__chess = {
  chess, state, perf, tapSquare, newGame, undo, hint, voiceStats, clipLoad, openStudy, loadStudy, studyAnswer, studyStars, samples, pieceAt, goHome, STUDY, vitals,
  async playRandomKidMove() {
    if (!humanTurn() || state.busy) return false;
    const moves = chess.moves({ verbose: true });
    const m = pick(moves);
    select(pieceAt(m.from));
    await playerMove(m.to);
    return true;
  },
  camera: CAM, threeCamera: camera, renderer,
};
