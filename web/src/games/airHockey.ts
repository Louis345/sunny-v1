/**
 * Air hockey at the night fair, the third prize behind the tutor door (owner's yes, 2026-12-27): she plays her own
 * companion, first to five. Pictures, motion and small made-up sounds; no words and no speech.
 * Rules: airHockeyRules.ts. Her companion: airHockeyRival.ts. The place: airHockeyFair.ts. Built to
 * /games/air-hockey/game.js (web/vite.air-hockey.config.ts) and opened by web/public/games/air-hockey.html. Who plays
 * her, and what she wears, comes from her chart and nowhere else.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { playSynth } from "../utils/gameSfx";
import { sharpBackdrop, buildFair, canvasTexture, softDot } from "./airHockeyFair";
import { seatRival } from "./airHockeyRival";
import { closeCall, CORNER, freshMind, G, herTarget, hockeyFacts, L, newTable, PADDLE, PUCK, STEP, step, W, WIN, type Happening, type Side } from "./airHockeyRules";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), rnd = (a = 0, b = 1) => a + Math.random() * (b - a), log = (what: string) => console.log(` 🎮 [air-hockey] ${what}`);
const HX = W / 2, HZ = L / 2, TOP = 0.84, RAIL = 0.09, PINK = 0xff4f9a, GOLD = 0xffc62e, SEA = 0x3fd0e0, LIME = 0xa6f542;
const q = new URLSearchParams(location.search), childId = (q.get("child") ?? q.get("childId") ?? "").trim().toLowerCase(), IN_FRAME = window.parent !== window;

// ---------- world ----------
const R = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }); R.autoClear = false; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 0.95; document.body.prepend(R.domElement);
const S = new THREE.Scene(), cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.05, 140), fair = buildFair(), backdrop = sharpBackdrop(R, fair.scene);
S.environment = new THREE.PMREMGenerator(R).fromScene(new RoomEnvironment(), 0.04).texture; S.environmentIntensity = 0.35;
S.add(new THREE.HemisphereLight(0xffe6d6, 0x8a5a9a, 0.75));
const key = new THREE.SpotLight(0xfff0dc, 26, 9, 0.62, 0.7, 1.6); key.position.set(0.7, 3.9, 1.7); key.target.position.set(0, 0.8, -0.35); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.015; key.shadow.camera.near = 1; S.add(key, key.target);
const rimA = new THREE.PointLight(0xff6fb5, 5, 5, 1.6); rimA.position.set(-1.7, 2.1, -2.5); const rimB = new THREE.PointLight(0xffb45a, 5, 5, 1.6); rimB.position.set(1.7, 2.1, -2.5); S.add(rimA, rimB);
const front = new THREE.SpotLight(0xfff4ea, 5, 6, 0.3, 0.8, 1.4); front.position.set(-0.8, 2.4, 1.6); front.target.position.set(0, 1.35, -1.25); S.add(front, front.target);
const flash = new THREE.PointLight(GOLD, 0, 4, 1.5); S.add(flash);
const mat = (color: number, o: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2, ...o }), glow = (color: number, k = 1) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: k, roughness: 0.4 });
const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, p: THREE.Object3D = S, cast = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; p.add(o); return o; };

// ---------- the wooden stand the table is on, melting into the fair behind it ----------
{ const planks = canvasTexture(1024, 1024, (x) => { for (let i = 0; i < 16; i++) { x.fillStyle = ["#b06f49", "#a8663f", "#ba7a52", "#9f5f3e"][(i * 7) % 4]; x.fillRect(i * 64, 0, 64, 1024); x.fillStyle = "#0000001c"; for (let k = 0; k < 9; k++) x.fillRect(i * 64 + rnd(4, 58), 0, rnd(1, 2.5), 1024); x.fillStyle = "#4a2538"; x.fillRect(i * 64, 0, 3, 1024); } });
  planks.wrapS = planks.wrapT = THREE.RepeatWrapping; planks.repeat.set(3, 3); const fadeOut = canvasTexture(256, 256, (x) => { const g = x.createRadialGradient(128, 128, 50, 128, 128, 126); g.addColorStop(0, "#fff"); g.addColorStop(1, "#000"); x.fillStyle = g; x.fillRect(0, 0, 256, 256); }); fadeOut.colorSpace = THREE.NoColorSpace;
  const floor = mesh(new THREE.CircleGeometry(3.6, 48), new THREE.MeshStandardMaterial({ map: planks, alphaMap: fadeOut, transparent: true, roughness: 0.75, envMapIntensity: 0.4 }), 0, 0, -0.3, S, false); floor.rotation.x = -Math.PI / 2; }

// ---------- the table ----------
type P2 = [number, number]; const cx = HX - CORNER, cz = HZ - CORNER;
const outline = (grow: number) => { const s = new THREE.Shape(), x = HX + grow, z = HZ + grow, r = CORNER + grow; s.moveTo(-x + r, -z); s.lineTo(x - r, -z); s.absarc(x - r, -z + r, r, -Math.PI / 2, 0, false); s.lineTo(x, z - r); s.absarc(x - r, z - r, r, 0, Math.PI / 2, false); s.lineTo(-x + r, z); s.absarc(-x + r, z - r, r, Math.PI / 2, Math.PI, false); s.lineTo(-x, -z + r); s.absarc(-x + r, -z + r, r, Math.PI, Math.PI * 1.5, false); return s; };
const slab = (shape: THREE.Shape, h: number, bevel: number) => { const g = new THREE.ExtrudeGeometry(shape, { depth: h - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 5, curveSegments: 20 }); g.rotateX(-Math.PI / 2); g.translate(0, bevel, 0); return g; }; // drawn seen from above: shape y becomes -z
{ mesh(slab(outline(RAIL + 0.015), 0.2, 0.03), mat(0x5b2fa3, { roughness: 0.25 }), 0, TOP - 0.215, 0); mesh(slab(outline(-0.06), 0.12, 0.03), mat(0x3a1c70), 0, TOP - 0.33, 0);
  const strip = mesh(slab(outline(RAIL + 0.022), 0.02, 0.006), glow(PINK, 1.2), 0, TOP - 0.12, 0, S, false); strip.receiveShadow = false;
  for (const x of [-1, 1]) for (const z of [-1, 1]) { mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.52, 24), mat(0xffffff), x * 0.46, 0.27, z * 0.8); mesh(new THREE.SphereGeometry(0.075, 20, 14), mat(GOLD), x * 0.46, 0.05, z * 0.8); }
  const K = 1024, face = canvasTexture(K * W / L * 2, K * 2, (x) => { const u = x.canvas.width / W, w = x.canvas.width, h = x.canvas.height, X = (m: number) => (m + HX) * u, Z = (m: number) => (m + HZ) * u; const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#ffe9b0"); g.addColorStop(0.45, "#f4efff"); g.addColorStop(0.55, "#f4efff"); g.addColorStop(1, "#ffcfe4"); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.fillStyle = "#8f86c9"; for (let a = -HX + 0.04; a < HX; a += 0.05) for (let b = -HZ + 0.025; b < HZ; b += 0.05) { x.beginPath(); x.arc(X(a), Z(b), 0.0034 * u, 0, 7); x.fill(); }
    const ring = (z: number, r: number, c: string, wide = 0.014) => { x.strokeStyle = c; x.lineWidth = wide * u; x.beginPath(); x.arc(X(0), Z(z), r * u, 0, 7); x.stroke(); }; x.fillStyle = "#ffc62e55"; x.beginPath(); x.arc(X(0), Z(-HZ), 0.36 * u, 0, 7); x.fill(); x.fillStyle = "#ff4f9a44"; x.beginPath(); x.arc(X(0), Z(HZ), 0.36 * u, 0, 7); x.fill(); ring(-HZ, 0.36, "#f5a800"); ring(HZ, 0.36, "#ff4f9a"); x.fillStyle = "#a57bff"; x.fillRect(0, Z(-0.008), w, 0.016 * u); x.fillStyle = "#f4efff"; x.beginPath(); x.arc(X(0), Z(0), 0.19 * u, 0, 7); x.fill(); ring(0, 0.19, "#a57bff");
    x.fillStyle = "#ffd65c"; x.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = (i % 2 ? 0.055 : 0.12) * u; x.lineTo(X(0) + Math.cos(a) * r, Z(0) + Math.sin(a) * r); } x.closePath(); x.lineJoin = "round"; x.lineWidth = 0.02 * u; x.strokeStyle = "#ffd65c"; x.stroke(); x.fill(); });
  const top = new THREE.ShapeGeometry(outline(0), 20), uv = top.attributes.uv, at = top.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (at.getX(i) + HX) / W, (at.getY(i) + HZ) / L); top.rotateX(-Math.PI / 2); mesh(top, new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 0.7 }), 0, TOP, 0, S, false); }
/** A piece of rail: the inside edge as points seen from above, and which way is out at each. */
function rail(points: P2[], out: P2[], color: number) { const s = new THREE.Shape(); points.forEach(([x, z], i) => s[i ? "lineTo" : "moveTo"](x, -z)); for (let i = points.length - 1; i >= 0; i--) s.lineTo(points[i][0] + out[i][0] * RAIL, -points[i][1] - out[i][1] * RAIL); s.closePath(); mesh(slab(s, 0.085, 0.014), mat(color, { roughness: 0.22, clearcoat: 1 }), 0, TOP - 0.02, 0);
  const line = new THREE.CatmullRomCurve3(points.map(([x, z], i) => V(x - out[i][0] * 0.003, TOP + 0.012, z - out[i][1] * 0.003)), false, "catmullrom", 0); const led = mesh(new THREE.TubeGeometry(line, points.length * 3, 0.006, 6), glow(color, 1.7), 0, 0, 0, S, false); led.receiveShadow = false; }
for (const s of [-1, 1]) { rail([[s * HX, -cz], [s * HX, cz]], [[s, 0], [s, 0]], SEA); for (const e of [-1, 1]) { const pts: P2[] = [], out: P2[] = []; for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI / 2; out.push([s * Math.cos(a), e * Math.sin(a)]); pts.push([s * (cx + Math.cos(a) * CORNER), e * (cz + Math.sin(a) * CORNER)]); } pts.push([s * G, e * HZ]); out.push([0, e]); rail(pts, out, e < 0 ? GOLD : PINK); } }
const mouths = [-1, 1].map((e) => { const color = e < 0 ? GOLD : PINK; mesh(new THREE.BoxGeometry(G * 2, 0.012, RAIL), new THREE.MeshBasicMaterial({ color: 0x1c0b33 }), 0, TOP - 0.004, e * (HZ + RAIL / 2), S, false); mesh(new THREE.BoxGeometry(G * 2 + 0.02, 0.05, 0.02), mat(color), 0, TOP - 0.01, e * (HZ + RAIL - 0.006)); const line = mesh(new THREE.BoxGeometry(G * 2 - 0.02, 0.006, 0.012), glow(color, 1.6), 0, TOP + 0.003, e * (HZ + 0.004), S, false); return line.material as THREE.MeshStandardMaterial; });
// The score is five lamps on each player's half, on both side rails: her goals light her own half.
const lamps: Record<Side, THREE.Mesh[][]> = { child: [], hers: [] }; const lampGeo = new THREE.SphereGeometry(0.025, 20, 14); for (const side of ["child", "hers"] as Side[]) for (let i = 0; i < WIN; i++) lamps[side].push([-1, 1].map((s) => { mesh(new THREE.CylinderGeometry(0.031, 0.034, 0.012, 24), mat(0xffffff), s * (HX + RAIL / 2), TOP + 0.068, (side === "child" ? 1 : -1) * (0.13 + i * 0.14)); const o = mesh(lampGeo, new THREE.MeshStandardMaterial({ color: 0x6d5a86, roughness: 0.25 }), s * (HX + RAIL / 2), TOP + 0.074, (side === "child" ? 1 : -1) * (0.13 + i * 0.14)); o.scale.y = 0.75; return o; }));

// ---------- paddles, puck, trail ----------
const BALL_Y = 0.128, BALL_R = 0.031;
function paddleBody(color: number) { const g = new THREE.Group(), r = PADDLE, prof = [[0, 0.004], [r - 0.012, 0.004], [r, 0.016], [r, 0.038], [r - 0.01, 0.05], [r - 0.034, 0.056], [0.036, 0.062], [0.026, 0.078], [0.022, 0.1], [0.022, 0.12], [0, 0.12]].map(([a, b]) => new THREE.Vector2(a, b)); mesh(new THREE.LatheGeometry(prof, 48), mat(color, { roughness: 0.2, clearcoat: 1 }), 0, 0, 0, g); mesh(new THREE.SphereGeometry(BALL_R, 28, 20), mat(color, { roughness: 0.2, clearcoat: 1 }), 0, BALL_Y, 0, g); const band = mesh(new THREE.TorusGeometry(r - 0.004, 0.005, 10, 56), glow(0xffffff, 0.7), 0, 0.028, 0, g, false); band.rotation.x = Math.PI / 2; S.add(g); return g; }
const mine = paddleBody(PINK), hers = paddleBody(GOLD), puck = new THREE.Group(); S.add(puck);
mesh(new THREE.LatheGeometry([[0, 0.003], [PUCK - 0.006, 0.003], [PUCK, 0.009], [PUCK, 0.02], [PUCK - 0.006, 0.026], [0, 0.026]].map(([a, b]) => new THREE.Vector2(a, b)), 44), mat(0x7fd62a, { emissive: 0x5fc010, emissiveIntensity: 0.55 }), 0, 0, 0, puck); { const r = mesh(new THREE.TorusGeometry(PUCK * 0.62, 0.0045, 8, 40), glow(0xf2ffd0, 1), 0, 0.026, 0, puck, false); r.rotation.x = Math.PI / 2; }
const puckHalo = mesh(new THREE.PlaneGeometry(0.27, 0.27).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softDot, color: 0x8fe02a, transparent: true, opacity: 0.55, depthWrite: false }), 0, 0, 0, S, false), TRAIL = 26, trailAt: THREE.Vector3[] = [], trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3)); trailGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(TRAIL * 8), 4)); { const idx: number[] = []; for (let i = 0; i < TRAIL - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); trailGeo.setIndex(idx); }
const trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); trail.frustumCulled = false; S.add(trail); const lime = new THREE.Color(LIME);
function drawTrail(speed: number) { const pos = trailGeo.attributes.position, col = trailGeo.attributes.color; for (let i = 0; i < TRAIL; i++) { const a = trailAt[Math.min(i, trailAt.length - 1)] ?? puck.position, b = trailAt[Math.min(i + 1, trailAt.length - 1)] ?? a, dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz) || 1, w = PUCK * 0.86 * (1 - i / TRAIL), y = TOP + 0.004; pos.setXYZ(i * 2, a.x - dz / d * w, y, a.z + dx / d * w); pos.setXYZ(i * 2 + 1, a.x + dz / d * w, y, a.z - dx / d * w); const k = 0.62 * (1 - i / (TRAIL - 1)) ** 1.6 * Math.min(1, speed / 1.2); for (const n of [0, 1]) col.setXYZW(i * 2 + n, lime.r, lime.g, lime.b, k); } pos.needsUpdate = col.needsUpdate = true; }

// ---------- sparks and confetti ----------
const BITS = 260, bits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.35, 1), new THREE.MeshStandardMaterial({ roughness: 0.5, }), BITS), bit = Array.from({ length: BITS }, () => ({ p: V(), v: V(), life: 0, full: 1, size: 0, g: 0, spin: 0 })), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), tint = new THREE.Color(); bits.frustumCulled = false; S.add(bits); let nextBit = 0;
bits.setColorAt(0, tint); const party = [PINK, GOLD, SEA, 0xa57bff, LIME, 0xffffff];
function burst(p: THREE.Vector3, n: number, colors: number[], out: number, up: number, size: number, life: number, g: number) { for (let i = 0; i < n; i++) { const k = nextBit++ % BITS, b = bit[k], a = rnd(0, 6.283), s = rnd(0.3, 1) * out; b.p.copy(p); b.v.set(Math.cos(a) * s, rnd(0.4, 1) * up, Math.sin(a) * s); b.life = b.full = life * rnd(0.6, 1.1); b.size = size * rnd(0.6, 1.2); b.g = g; b.spin = rnd(-9, 9); bits.setColorAt(k, tint.set(colors[i % colors.length])); } bits.instanceColor!.needsUpdate = true; }
function moveBits(dt: number) { bit.forEach((b, i) => { if (b.life > 0) { b.life -= dt; b.v.y -= b.g * dt; b.v.multiplyScalar(1 - dt * 0.9); b.p.addScaledVector(b.v, dt); if (b.p.y < TOP + 0.01 && Math.abs(b.p.x) < HX && Math.abs(b.p.z) < HZ) { b.p.y = TOP + 0.01; b.v.y *= -0.35; } } const s = b.life > 0 ? b.size * Math.min(1, b.life / b.full * 2.5) : 0; bits.setMatrixAt(i, M.compose(b.p, Q.setFromEuler(E.set(b.life * b.spin, b.life * b.spin * 0.7, 0)), V(s, s, s))); }); bits.instanceMatrix.needsUpdate = true; }

// ---------- sounds, all made here ----------
type Cue = "hit" | "wall" | "mine" | "hers" | "serve" | "win" | "lose" | "tap"; const lastSound: Partial<Record<Cue, number>> = {};
function sound(cue: Cue, force = 1) {
  const now = performance.now(); if (now - (lastSound[cue] ?? 0) < 45) return; lastSound[cue] = now;
  playSynth(`air-hockey-${cue}`, (a, out) => { const t = a.currentTime + 0.005, loud = Math.min(1, 0.25 + force * 0.28);
    const tone = (f0: number, f1: number, d: number, v: number, dt = 0, type: OscillatorType = "sine") => { const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + dt); o.frequency.exponentialRampToValueAtTime(f1, t + dt + d); g.gain.setValueAtTime(0.0001, t + dt); g.gain.linearRampToValueAtTime(v, t + dt + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + dt + d); o.connect(g).connect(out); o.start(t + dt); o.stop(t + dt + d + 0.02); };
    const tune = (notes: number[], gap: number, v: number, last = 0.5) => notes.forEach((f, i) => { tone(f, f, i === notes.length - 1 ? last : gap * 1.6, v, i * gap, "triangle"); tone(f * 2, f * 2, gap, v * 0.25, i * gap); });
    if (cue === "hit") { tone(1150, 520, 0.07, 0.34 * loud, 0, "triangle"); tone(210, 90, 0.09, 0.4 * loud); } if (cue === "wall") { tone(620, 330, 0.06, 0.2 * loud, 0, "triangle"); tone(150, 80, 0.06, 0.2 * loud); }
    if (cue === "mine") tune([523, 659, 784, 1047], 0.09, 0.2); if (cue === "hers") tune([392, 349, 294], 0.13, 0.14, 0.35); if (cue === "serve") tone(440, 880, 0.12, 0.1); if (cue === "tap") tone(660, 990, 0.09, 0.14);
    if (cue === "win") tune([523, 659, 784, 1047, 784, 1047, 1319], 0.13, 0.2, 1); if (cue === "lose") tune([523, 494, 440, 523], 0.18, 0.14, 0.7); });
}

// ---------- the game ----------
/** Her companion as her chart has it now. Opened without a child, or if the kiosk cannot say, the plain white-shirt model plays. */
async function herCompanion(): Promise<Parameters<typeof seatRival>[0]> {
  try {
    const answer = childId ? await fetch(`/api/companion/current/${encodeURIComponent(childId)}`, { cache: "no-store" }) : null;
    if (!answer?.ok) throw new Error(answer ? `status ${answer.status}` : "no child");
    return await answer.json() as Parameters<typeof seatRival>[0];
  } catch (error) { console.warn(` 🎮 [air-hockey] [companion] [fallback] child=${childId}`, error); return { companionId: "sample", vrmUrl: "/companions/sample.vrm", wearing: null }; }
}
const card = await herCompanion(), rival = await seatRival(card, S, -HZ - RAIL, TOP);
let table = newTable(), mind = freshMind(), scene: "door" | "play" | "end" = "door", T = 0, joy = 0, spare = 0, shake = 0, moved = false, pops: Array<{ o: THREE.Mesh; t: number }> = [];
const leave = document.getElementById("leave") as HTMLButtonElement, play = document.getElementById("play") as HTMLButtonElement, hand = document.getElementById("hand")!, playShape = document.getElementById("playShape")!;
const AGAIN = "M19 12a7 7 0 1 1-2.2-5.100M19 3.500v4h-4", GO = "M8 5l11 7-11 7z";
/** One game as her chart records it: play, never learning evidence. */
const played = { at: Date.now(), lastMove: Date.now(), idle: false, hits: 0, idleEvents: 0 };
function report(won: boolean) {
  const spent = Date.now() - played.at, { child, hers } = table.score, send = (window as never as { airHockeyComplete?: (r: unknown) => void }).airHockeyComplete;
  if (!send) { console.warn(" 🎮 [air-hockey] [round] [not-reported] reason=no_contract"); return; }
  send({ accuracy: child / (child + hers), xpEarned: won ? 20 : 10, timeSpent_ms: spent, result: won ? "win" : "lose", moves: played.hits,
    vitalSigns: { activeDuration_ms: spent, idleEvents: played.idleEvents, abandonments: 0, reengagements: played.idleEvents, frustrationSignals: [], flowSignals: won ? ["won_the_round"] : [] } });
}
/** On a call her companion is told what both players can see: the score, each goal, a puck on the post, and the end. */
let last: Parameters<typeof hockeyFacts>[0]["last"];
function tell() {
  const send = (window as never as { GameBridge?: { reportState?: (progress: string, extras: object) => void } }).GameBridge?.reportState;
  if (!send) { console.warn(" 🎮 [air-hockey] [facts] [not-told] reason=no_contract"); return; }
  send("Air hockey: " + scene, { companionFacts: hockeyFacts({ scene, score: table.score, last }) });
}
/** On a call the call page says whether her companion is thinking or talking; the one at the table shows it. */
const thought = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(256, 256, (x) => { x.font = "190px system-ui"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("💭", 128, 140); }), transparent: true, depthTest: false, toneMapped: false })); thought.scale.setScalar(0); S.add(thought); let thinking = false;
addEventListener("message", (e: MessageEvent) => { if (e.source !== window.parent || e.data?.type !== "companion_phase") return; thinking = e.data.phase === "thinking"; rival.talk(e.data.phase === "speaking"); });
function drawScore() { for (const side of ["child", "hers"] as Side[]) lamps[side].forEach((pair, i) => pair.forEach((o) => { const on = i < table.score[side], m = o.material as THREE.MeshStandardMaterial; m.color.set(on ? (side === "child" ? PINK : GOLD) : 0x6d5a86); m.emissive.set(on ? (side === "child" ? PINK : GOLD) : 0); m.emissiveIntensity = on ? 0.75 : 0; })); }
function door() { scene = "door"; last = undefined; table = newTable(); mind = freshMind(); drawScore(); document.body.classList.remove("playing"); playShape.setAttribute("d", GO); playShape.setAttribute("fill", "currentColor"); play.hidden = false; leave.hidden = true; rival.react("wave", "happy", 0.7, 3); trailAt.length = 0; log("[door] [open]"); tell(); }
function begin() { sound("tap"); table = newTable(); table.wait = 1; mind = freshMind(); drawScore(); scene = "play"; moved = false; trailAt.length = 0; play.hidden = true; leave.hidden = IN_FRAME; document.body.classList.add("playing"); last = undefined; Object.assign(played, { at: Date.now(), lastMove: Date.now(), idle: false, hits: 0, idleEvents: 0 }); rival.hold(); rival.feel("happy", 0.6, 2); log("[round] [start]"); tell(); }
function happened(e: Happening) {
  if (e.kind === "hit") { if (e.by === "child") played.hits++; sound("hit", e.force); if (e.force > 0.8) burst(V(e.x, TOP + 0.03, e.z), Math.min(14, 3 + e.force * 3 | 0), [0xffffff, LIME, e.by === "child" ? PINK : GOLD], 0.7, 0.7, 0.013, 0.42, 2.6); }
  if (e.kind === "wall") sound("wall", e.force); if (e.kind === "serve") sound("serve");
  const post = closeCall(e); if (post && !(last?.what === "post" && last.by === post)) { last = { what: "post", by: post }; tell(); }
  if (e.kind !== "goal" || !e.by) return;
  const mineGoal = e.by === "child", over = table.mode === "over"; drawScore(); lamps[e.by][table.score[e.by] - 1]?.forEach((o) => pops.push({ o, t: 0 })); joy = mineGoal ? 1 : 0.55; shake = mineGoal ? 0.6 : 0.3; flash.color.set(mineGoal ? PINK : GOLD); flash.position.set(0, TOP + 0.6, e.z * 0.6); flash.intensity = 1.6;
  burst(V(e.x, TOP + 0.05, e.z), mineGoal ? 80 : 36, mineGoal ? party : [GOLD, 0xffffff], 1.1, 2.1, 0.022, 1.4, 2.4); log(`[goal] [${e.by}] score=${table.score.child}-${table.score.hers}`);
  last = { what: "goal", by: e.by }; if (over) scene = "end"; tell();
  if (over) { sound(mineGoal ? "win" : "lose"); rival.react(mineGoal ? "droop" : "cheer", mineGoal ? "sad" : "happy", 0.9, mineGoal ? 1.8 : 60); document.body.classList.remove("playing"); const round = table; setTimeout(() => { if (IN_FRAME || table !== round || scene !== "end") return; playShape.setAttribute("d", AGAIN); playShape.setAttribute("fill", "none"); play.hidden = false; }, 1900); if (mineGoal) setTimeout(() => { if (table === round && scene === "end") rival.react("clap", "happy", 0.9, 60); }, 1800); log(`[round] [over] winner=${mineGoal ? "child" : "companion"}`); report(mineGoal); return; }
  sound(mineGoal ? "mine" : "hers"); if (mineGoal) if (Math.random() < 0.6) rival.react("oops", "surprised", 0.9, 1.3); else rival.react("droop", "sad", 0.9, 1.3); else rival.react("cheer", "happy", 1, 2);
}
play.onclick = begin; leave.onclick = () => { sound("tap"); log("[child] [left]"); door(); }; // in the game player the way out is the player's own, and it records that she left

// ---------- mouse and finger: the paddle goes to the point of the table under it ----------
const ray = new THREE.Raycaster(), level = new THREE.Plane(V(0, 1, 0), -TOP - 0.03); let finger: number | null = null;
function follow(e: PointerEvent) { played.lastMove = Date.now(); played.idle = false; if (e.pointerType !== "mouse" && finger !== e.pointerId) return; ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2), cam); const p = ray.ray.intersectPlane(level, V()); if (!p) return; table.child.tx = p.x; table.child.tz = p.z - (e.pointerType === "mouse" ? 0 : 0.05); if (scene === "play" && (e.pointerType !== "mouse" || e.buttons || Math.hypot(e.movementX, e.movementY) > 1)) moved = true; }
R.domElement.addEventListener("pointerdown", (e) => { if (finger === null || e.pointerType === "mouse") finger = e.pointerId; follow(e); }); addEventListener("pointermove", follow); for (const n of ["pointerup", "pointercancel"] as const) addEventListener(n, (e) => { if (finger === e.pointerId) finger = null; });

// ---------- every frame ----------
const eyeAt = V(), eyeTo = V(), spots = { door: [V(0, 1.72, 2.5), V(0, 1.02, -0.6)], play: [V(0, 1.96, 2.5), V(0, 1, -0.36)], end: [V(0, 1.68, 1.9), V(0, 1.12, -1)] }, was = { p: V(), c: V(), h: V() }, knob = V(), watch = V(); eyeAt.copy(spots.door[0]); eyeTo.copy(spots.door[1]);
const note = (o: { x: number; z: number }, v: THREE.Vector3) => v.set(o.x, TOP, o.z);
function frame(real: number) {
  if (scene === "play" && !played.idle && Date.now() - played.lastMove > 20_000) { played.idle = true; played.idleEvents++; log("[child] [idle] seconds=20"); }
  const dt = Math.min(real, 0.05); T += dt; spare += dt;
  while (spare >= STEP) { spare -= STEP; note(table.puck, was.p); note(table.child, was.c); note(table.hers, was.h); if (scene !== "door") { herTarget(table, mind, STEP, Math.random); for (const e of step(table)) { if (e.kind === "serve") { trailAt.length = 0; note(table.puck, was.p); } happened(e); } } }
  const k = spare / STEP; note(table.puck, puck.position).lerp(was.p, 1 - k); note(table.child, mine.position).lerp(was.c, 1 - k); note(table.hers, hers.position).lerp(was.h, 1 - k);
  if (table.mode === "goal" && table.wait < 0.95 && scene === "play") rival.hold();
  const inPlay = table.mode === "play" || table.mode === "serve"; puck.visible = inPlay; puckHalo.visible = inPlay; puck.rotation.y += dt * 3; puckHalo.position.copy(puck.position).setY(TOP + 0.003); const speed = Math.hypot(table.puck.vx, table.puck.vz); trail.visible = inPlay; trailAt.unshift(puck.position.clone()); trailAt.length = Math.min(trailAt.length, TRAIL); drawTrail(speed);
  joy = Math.max(0, joy - dt * (scene === "end" ? 0.12 : 0.55)); flash.intensity = Math.max(0, flash.intensity - dt * 2); mouths.forEach((m, i) => { m.emissiveIntensity = 1.4 + 0.4 * Math.sin(T * 2.4 + i * 3) + joy * 2; });
  pops = pops.filter((p) => { p.t += dt; const s = p.t < 0.9 ? 1 + 1.3 * Math.sin(Math.min(1, p.t / 0.9) * Math.PI) : 1; p.o.scale.set(s, s * 0.75, s); return p.t < 0.9; });
  if (scene === "end" && table.score.child === WIN && joy > 0.35 && Math.random() < dt * 9) burst(V(rnd(-0.8, 0.8), 2, rnd(-1.3, 0)), 16, party, 0.7, 0.8, 0.024, 2.4, 1); moveBits(dt); fair.move(T, joy);
  knob.copy(hers.position); knob.y = TOP + BALL_Y; watch.copy(scene === "play" && inPlay ? puck.position : cam.position); rival.update(dt, knob, watch);
  rival.vrm.humanoid.getRawBoneNode("head")!.getWorldPosition(thought.position).add(V(0.24, 0.2, 0.05)); thought.scale.setScalar(THREE.MathUtils.lerp(thought.scale.x, thinking ? 0.2 : 0, 0.2));
  // a small picture of a hand shows how to play, until she has moved
  const teach = scene === "play" && !moved && table.mode !== "goal"; hand.classList.toggle("on", teach); if (teach) { const p = mine.position.clone().setY(TOP + 0.1).project(cam); table.child.tx = Math.sin(T * 2.6) * 0.2; hand.style.transform = `translate(${(p.x + 1) / 2 * innerWidth - 34}px, ${(1 - p.y) / 2 * innerHeight - 12}px)`; }
  const ease = 1 - Math.exp(-dt * 2.6), wide = Math.max(1, 1.62 / cam.aspect), [from, to] = spots[scene]; eyeAt.lerp(from.clone().sub(to).multiplyScalar(wide).add(to), ease); eyeTo.lerp(to, ease); shake = Math.max(0, shake - dt * 2); cam.position.copy(eyeAt).add(V(Math.sin(T * 61) * 0.012 * shake, Math.sin(T * 47) * 0.012 * shake, 0)); cam.lookAt(eyeTo); cam.updateMatrixWorld(); backdrop(cam); R.render(S, cam);
}
const size = () => { R.setPixelRatio(Math.min(devicePixelRatio, 2, Math.max(1, Math.sqrt(3.2e6 / (innerWidth * innerHeight))))); R.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; addEventListener("resize", size); size(); door();
{ let last = performance.now(); R.setAnimationLoop((now) => { frame((now - last) / 1000); last = now; }); }
// For the tests in a real browser, and for filming the short clip at her door.
(window as never as Record<string, unknown>).__airHockey = { frame, renderer: R, pause: () => R.setAnimationLoop(null), rival, get table() { return table; }, get scene() { return scene; }, seen: (x: number, z: number) => { const p = V(x, TOP + 0.03, z).project(cam); return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight]; } };
document.getElementById("loading")?.remove(); if (IN_FRAME) window.parent.postMessage({ type: "ready" }, "*"); log("[boot] [ready]");
