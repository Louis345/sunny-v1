/** Everybody in the big Space Invaders: the block-built invaders, the boss, the two ships, her companion at the wheel, and the pet. */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { loadDressedBody, play } from "../components/arena/bodies";
import type { planCompanionLook } from "../lib/dressCompanion";
import { canvasTexture } from "./airHockeyFair";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), { sin, cos, abs, PI } = Math;

// ---------- many of the same thing, put down again every frame ----------
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), K = V(), C = new THREE.Color();
export type Stamp = ReturnType<typeof stamp>;
export function stamp(scene: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, max: number, order = 0) {
  const mesh = new THREE.InstancedMesh(geo, mat, max); mesh.setColorAt(0, C.set(0xffffff)); mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.renderOrder = order; mesh.count = 0; scene.add(mesh); let n = 0;
  return { mesh,
    put(p: THREE.Vector3, size: number | THREE.Vector3, color: THREE.ColorRepresentation = 0xffffff, turn: THREE.Quaternion | [number, number, number] = [0, 0, 0], bright = 1) { if (n >= max) return; mesh.setMatrixAt(n, M.compose(p, Array.isArray(turn) ? Q.setFromEuler(E.set(...turn)) : turn, typeof size === "number" ? K.setScalar(size) : size)); mesh.setColorAt(n++, C.set(color).multiplyScalar(bright)); },
    done() { mesh.count = n; mesh.visible = n > 0; if (n) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor!.needsUpdate = true; } n = 0; } };
}

// ---------- the invaders: drawn in squares like the first game, then built in rounded blocks ----------
/** Two drawings each, swapped on every step of the march. */
const DRAWN: ReadonlyArray<{ a: string[]; b: string[]; eyes: number; eyeY: number }> = [
  { eyes: 2, eyeY: 4, a: ["..X.....X..", "X..X...X..X", "X.XXXXXXX.X", "XXXXXXXXXXX", "XXXXXXXXXXX", ".XXXXXXXXX.", "..XX...XX..", ".XX.....XX."], b: ["..X.....X..", "...X...X...", "..XXXXXXX..", ".XXXXXXXXX.", "XXXXXXXXXXX", "XXXXXXXXXXX", "X.XX...XX.X", "...XX.XX..."] },
  { eyes: 2, eyeY: 4, a: ["....XXX....", "..XXXXXXX..", ".XXXXXXXXX.", "XXXXXXXXXXX", "XXXXXXXXXXX", ".XXXXXXXXX.", ".X.XX.XX.X.", "X...X.X...X"], b: ["....XXX....", "..XXXXXXX..", ".XXXXXXXXX.", "XXXXXXXXXXX", "XXXXXXXXXXX", ".XXXXXXXXX.", "..XX.X.XX..", "..X..X..X.."] },
  { eyes: 1, eyeY: 4, a: [".X.......X.", ".XX.....XX.", "..XXXXXXX..", ".XXXXXXXXX.", ".XXXXXXXXX.", ".XXXXXXXXX.", "..XXXXXXX..", ".XX.XXX.XX."], b: ["X.........X", ".XX.....XX.", "..XXXXXXX..", ".XXXXXXXXX.", ".XXXXXXXXX.", ".XXXXXXXXX.", "..XXXXXXX..", "..XX...XX.."] },
];
export const PAINT = [0xff4fa0, 0x35d8ff, 0xffc02e];
const PIX = 0.132;
/** The same drawings as small pictures, for the row of waves at the top. */
export const drawing = (kind: number) => (kind < 3 ? DRAWN[kind].a : HUGE);
/** Leaves out the faces nobody can see: everything here always looks at the camera. */
function frontOnly(g: THREE.BufferGeometry): THREE.BufferGeometry { const p = g.attributes.position, n = g.attributes.normal, keepP: number[] = [], keepN: number[] = []; for (let i = 0; i < p.count; i += 3) if (n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2) > -0.9) for (let k = i; k < i + 3; k++) { keepP.push(p.getX(k), p.getY(k), p.getZ(k)); keepN.push(n.getX(k), n.getY(k), n.getZ(k)); } const o = new THREE.BufferGeometry(); o.setAttribute("position", new THREE.Float32BufferAttribute(keepP, 3)); o.setAttribute("normal", new THREE.Float32BufferAttribute(keepN, 3)); return o; }
function build(rows: string[], plain = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], h = rows.length, w = rows[0].length; rows.forEach((row, j) => [...row].forEach((c, i) => {
    if (c !== "X") return; let near = 0; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (rows[j + y]?.[i + x] === "X") near++; const deep = PIX * (1.1 + near / 25 * 2.6), g = frontOnly(plain ? new THREE.BoxGeometry(PIX, PIX, deep).toNonIndexed() : new RoundedBoxGeometry(PIX * 0.96, PIX * 0.96, deep, 1, PIX * 0.17)); g.translate((i - (w - 1) / 2) * PIX, ((h - 1) / 2 - j) * PIX, 0); parts.push(g);
  })); return mergeGeometries(parts);
}
const paintAll = (g: THREE.BufferGeometry, color: number) => { const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute("color", new THREE.BufferAttribute(a, 3)); g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g; };
/** Big friendly eyes; gloomy ones have a heavy brow, happy ones are laughing arcs over pink cheeks. */
function face(eyes: number, happy: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], z = PIX * 1.72, at = eyes === 1 ? [0] : [-1, 1], r = eyes === 1 ? 0.215 : 0.15, put = (g: THREE.BufferGeometry, c: number, x: number, y: number, dz: number, tilt = 0) => { g.rotateZ(tilt); g.translate(x, y, z + dz); parts.push(paintAll(g, c)); };
  for (const s of at) { const x = s * 0.235, y = 0.06;
    put(new THREE.SphereGeometry(r, 20, 14).scale(1, 1.08, 0.5), 0xffffff, x, y, 0);
    if (happy) put(new THREE.TorusGeometry(r * 0.52, r * 0.16, 8, 16, PI), 0x2a1848, x, y - r * 0.12, r * 0.5); else { put(new THREE.SphereGeometry(r * 0.55, 16, 12).scale(1, 1.1, 0.5), 0x2a1848, x - s * 0.02, y - 0.035, r * 0.34); put(new THREE.SphereGeometry(r * 0.17, 10, 8), 0xffffff, x - s * 0.02 + 0.03, y + 0.02, r * 0.58); }
    if (!happy) for (const k of eyes === 1 ? [-1, 1] : [s]) put(new RoundedBoxGeometry(eyes === 1 ? r * 1.15 : r * 2.1, r * 0.42, 0.07, 2, 0.02), 0x2a1848, eyes === 1 ? k * r * 0.5 : x, y + r * 0.92, r * 0.42, k * 0.34);
    if (happy) for (const k of eyes === 1 ? [-1, 1] : [s]) put(new THREE.SphereGeometry(0.055, 12, 8).scale(1.3, 0.8, 0.4), 0xff7fa8, eyes === 1 ? k * 0.29 : x + s * 0.14, y - 0.17, 0); }
  put(happy ? new THREE.TorusGeometry(0.085, 0.024, 8, 16, PI).rotateZ(PI) : new THREE.TorusGeometry(0.075, 0.02, 8, 14, PI), 0x2a1848, 0, happy ? -0.13 : -0.235, 0.02); return mergeGeometries(parts);
}
/** All of them, drawn together: a gloomy one marches, a happy one dances. */
export function buildInvaders(scene: THREE.Scene, max = 150) {
  const skin = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.05, toneMapped: false }); /* tone mapping would wash the neon out */ skin.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "float lit=dot(outgoingLight,vec3(.34))/max(.04,dot(diffuseColor.rgb,vec3(.34)));outgoingLight=diffuseColor.rgb*(.34+min(lit*.42,1.05))+vec3(.9)*pow(saturate(lit-1.7),2.)*.2+diffuseColor.rgb*.8*pow(1.-saturate(dot(normalize(vViewPosition),normal)),2.2);\n#include <opaque_fragment>"); };
  const look = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, emissive: 0xffffff, emissiveIntensity: 0.05 });
  const body = DRAWN.map((d) => [d.a, d.b].map((rows) => stamp(scene, build(rows), skin, max))), far = DRAWN.map((d) => [d.a, d.b].map((rows) => stamp(scene, build(rows, true), skin, max))), gloomy = DRAWN.map((d) => stamp(scene, face(d.eyes, false), look, max)), happy = DRAWN.map((d) => stamp(scene, face(d.eyes, true), look, max));
  return { put(kind: number, frame: number, p: THREE.Vector3, size: number | THREE.Vector3, turn: [number, number, number], joy: boolean, color = PAINT[kind], bright = 1) { (joy ? far : body)[kind][frame & 1].put(p, size, color, turn, bright); (joy ? happy : gloomy)[kind].put(p, size, 0xffffff, turn, Math.min(1, bright)); },
    done() { for (const s of [...body.flat(), ...far.flat(), ...gloomy, ...happy]) s.done(); } };
}

// ---------- the boss ----------
const HUGE = ["....X...........X....", ".....X.........X.....", "...XXXXXXXXXXXXXXX...", "..XXXXXXXXXXXXXXXXX..", ".XXXXXXXXXXXXXXXXXXX.", "XXXXXXXXXXXXXXXXXXXXX", "XXXXXXXXXXXXXXXXXXXXX", "XXXXXXXXXXXXXXXXXXXXX", "X.XXXXXXXXXXXXXXXXX.X", "X.XXXXXXXXXXXXXXXXX.X", "X..XXXXX.....XXXXX..X", "...XX...........XX...", "..XX.............XX.."];
const BIG = 0.39;
export type BossBody = ReturnType<typeof buildBoss>;
export function buildBoss(scene: THREE.Scene) {
  const g = new THREE.Group(); g.visible = false; scene.add(g); const shell: Array<{ p: THREE.Vector3; on: boolean; shake: number }> = [], core: THREE.Vector3[] = [], h = HUGE.length, w = HUGE[0].length;
  HUGE.forEach((row, j) => [...row].forEach((c, i) => { if (c !== "X") return; const x = (i - (w - 1) / 2) * BIG, y = ((h - 1) / 2 - j) * BIG, swell = 1.1 * Math.sqrt(Math.max(0, 1 - (x / 4.6) ** 2 - (y / 3.1) ** 2)); shell.push({ p: V(x, y, 0.35 + swell), on: true, shake: 0 }); core.push(V(x, y, -0.25 + swell * 0.6)); }));
  const cube = frontOnly(new RoundedBoxGeometry(BIG * 0.97, BIG * 0.97, BIG * 2, 1, BIG * 0.13)), outer = stamp(g, cube, new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.1 }), 260), inner = stamp(g, cube, new THREE.MeshStandardMaterial({ roughness: 0.5, emissive: 0xff2f7d, emissiveIntensity: 0.75 }), 260);
  const dark = new THREE.Color(0x4a2f9c), light = new THREE.Color(0x9a5cf0), hot = new THREE.Color(0xff6fc0), col = new THREE.Color();
  // the eye: where it can be hurt the most, and what holds her companion
  const eye = new THREE.Group(); eye.position.set(0, 0.25, 1.75); g.add(eye); const add = (geo: THREE.BufferGeometry, m: THREE.Material, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.z = z; eye.add(o); return o; };
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xffc83a, emissive: 0xffa21a, emissiveIntensity: 0.55, roughness: 0.25, metalness: 0.4 }); add(new THREE.TorusGeometry(1.12, 0.17, 16, 48), ringMat); add(new THREE.SphereGeometry(1.08, 36, 24).scale(1, 1, 0.45), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.12, clearcoat: 1, emissive: 0xffffff, emissiveIntensity: 0.12 }));
  const pupil = new THREE.Group(); eye.add(pupil); const irisMat = new THREE.MeshStandardMaterial({ color: 0xff3f8f, emissive: 0xff2f7d, emissiveIntensity: 0.6, roughness: 0.2 }), disc = (r: number, m: THREE.Material, z: number, x = 0, y = 0) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 18).scale(1, 1, 0.35), m); o.position.set(x, y, z); pupil.add(o); }; disc(0.58, irisMat, 0.36); disc(0.34, new THREE.MeshStandardMaterial({ color: 0x1a0b30, roughness: 0.1 }), 0.5); disc(0.13, new THREE.MeshBasicMaterial({ color: 0xffffff }), 0.6, 0.18, 0.2);
  const lidMat = new THREE.MeshStandardMaterial({ color: 0x6a3fd0, roughness: 0.35 }), lid = add(new RoundedBoxGeometry(2.9, 0.62, 0.7, 3, 0.18), lidMat, 0.35), brow = [-1, 1].map((s) => { const o = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.42, 0.6, 3, 0.15), lidMat); o.position.set(s * 0.72, 1.12, 0.5); o.rotation.z = s * 0.32; eye.add(o); return o; }); lid.visible = false;
  // its crown: the same one the little one inside wears
  const crown = buildCrown(); crown.scale.setScalar(2.1); crown.position.set(0, 2.95, 0.9); g.add(crown);
  return { group: g, eye, crown, shell, height: 1,
    /** Knocks loose the blocks nearest to a hit; says where they were. */
    chip(at: THREE.Vector3, n: number): THREE.Vector3[] { const p = g.worldToLocal(at.clone()); return shell.filter((b) => b.on && Math.hypot(b.p.x, b.p.y - 0.25) > 1.35).sort((a, b) => Math.hypot(a.p.x - p.x, a.p.y - p.y) - Math.hypot(b.p.x - p.x, b.p.y - p.y)).slice(0, n).map((b) => { b.on = false; return g.localToWorld(b.p.clone()); }); },
    knock(at: THREE.Vector3) { const p = g.worldToLocal(at.clone()); for (const b of shell) b.shake = Math.max(b.shake, 1 - Math.hypot(b.p.x - p.x, b.p.y - p.y) / 2.2); },
    /** Puts its shell back, all of it or the share that is left. */
    mend(share: number) { shell.forEach((b) => { b.on = true; }); const loose = shell.filter((b) => Math.hypot(b.p.x, b.p.y - 0.25) > 1.35); for (let i = 0; i < loose.length * (1 - share); i++) loose[(i * 61) % loose.length].on = false; },
    left: () => shell.filter((b) => b.on).length / shell.length,
    update(dt: number, t: number, look: THREE.Vector3, anger: number, dazed: boolean) {
      const beat = Math.floor(t * 2.2) & 1; for (const b of shell) { b.shake = Math.max(0, b.shake - dt * 4); if (!b.on) continue; const leg = b.p.y < -1.5 ? (beat ? 0.12 : -0.12) * Math.sign(b.p.x) : 0; outer.put(K2.set(b.p.x + leg, b.p.y, b.p.z + b.shake * 0.28), 1, col.copy(dark).lerp(light, THREE.MathUtils.clamp((b.p.y + 2.4) / 4.8, 0, 1)).lerp(hot, Math.max(b.shake * 0.9, anger * 0.22)), [0, 0, 0]); } core.forEach((p, i) => { if (!shell[i].on) inner.put(p, 0.94, 0x7a1f6a, [0, 0, 0], 0.75 + 0.25 * sin(t * 5 + p.x)); }); outer.done(); inner.done();
      const d = g.worldToLocal(look.clone()); pupil.position.lerp(K2.set(THREE.MathUtils.clamp(d.x * 0.09, -0.36, 0.36), THREE.MathUtils.clamp(d.y * 0.06, -0.34, 0.3), 0), 0.12); if (dazed) pupil.position.set(cos(t * 5) * 0.32, sin(t * 5) * 0.32, 0); brow.forEach((o, i) => { o.visible = !dazed; o.position.y = 1.12 - anger * 0.22; o.rotation.z = (i ? 1 : -1) * (0.26 + 0.22 * anger); }); ringMat.emissiveIntensity = 0.5 + 0.35 * sin(t * 6) + anger * 0.3; irisMat.emissiveIntensity = 0.5 + anger * 0.5; crown.rotation.z = sin(t * 1.4) * 0.06; crown.position.y = 2.95 + abs(sin(t * 2.2)) * 0.06;
    } };
}
const K2 = V();
export function buildCrown(): THREE.Group { const g = new THREE.Group(), gold = new THREE.MeshStandardMaterial({ color: 0xffcc3f, metalness: 0.65, roughness: 0.22, emissive: 0xff9d1a, emissiveIntensity: 0.25, side: THREE.DoubleSide }), band = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 0.2, 32, 1, true), gold); g.add(band); for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2, s = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 4), gold), b = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 10), new THREE.MeshStandardMaterial({ color: [0xff4f9a, 0x35d8ff, 0x7dff8a][i % 3], roughness: 0.15, emissive: [0xff4f9a, 0x35d8ff, 0x7dff8a][i % 3], emissiveIntensity: 0.35 })); s.position.set(cos(a) * 0.4, 0.24, sin(a) * 0.4); b.position.set(cos(a) * 0.4, 0.44, sin(a) * 0.4); g.add(s, b); } return g; }

// ---------- the ships ----------
export type ShipBody = ReturnType<typeof buildShip>;
/** A round open ship. Its rim is `RIM` above its middle; whoever flies it is seen from the waist up. */
export const RIM = 0.34;
export function buildShip(scene: THREE.Scene, color: number, trim: number) {
  const g = new THREE.Group(), tilt = new THREE.Group(); g.add(tilt); scene.add(g); const gloss = (c: number, o: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide, ...o });
  const lit = (c: number, k: number) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k, roughness: 0.4 }), put = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); tilt.add(o); return o; };
  put(new THREE.LatheGeometry([[0, -0.42], [0.34, -0.4], [0.72, -0.27], [1.02, -0.04], [1.06, 0.06], [0.98, 0.16], [0.8, 0.27], [0.68, RIM], [0.62, RIM], [0.6, 0.2], [0, 0.16]].map(([a, b]) => new THREE.Vector2(a, b)), 56), gloss(color)); const band = put(new THREE.TorusGeometry(1.045, 0.05, 12, 64), lit(trim, 0.9), 0, 0.05); band.rotation.x = PI / 2; const lip = put(new THREE.TorusGeometry(0.65, 0.045, 12, 48), gloss(0xffffff), 0, RIM); lip.rotation.x = PI / 2;
  for (let i = 0; i < 10; i++) { const a = i / 10 * PI * 2; put(new THREE.SphereGeometry(0.062, 14, 10), lit(i % 2 ? 0xffffff : trim, 0.8), cos(a) * 0.88, 0.235, sin(a) * 0.88); }
  // a star launcher: a round white bell with a glowing star, more toy than weapon
  const bell = put(new THREE.CylinderGeometry(0.2, 0.13, 0.5, 28), gloss(0xffffff), 0, 0.12, -1.12); bell.rotation.x = -PI / 2.4; const mouth = put(new THREE.TorusGeometry(0.2, 0.045, 10, 28), lit(trim, 1), 0, 0.2, -1.36); mouth.rotation.x = PI / 2 - PI / 2.4 + PI / 2;
  for (const s of [-1, 1]) { const f = new THREE.Shape(); f.moveTo(0, 0); f.quadraticCurveTo(0.55, 0.05, 0.75, 0.5); f.quadraticCurveTo(0.3, 0.42, 0, 0.34); const fin = put(new THREE.ExtrudeGeometry(f, { depth: 0.07, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 }), gloss(trim), s * 0.86, 0, 0.42); fin.rotation.y = s < 0 ? PI : 0; put(new THREE.CylinderGeometry(0.17, 0.13, 0.3, 24), gloss(0xffffff), s * 0.42, -0.28, 0.72).rotation.x = 1.15; }
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(1.75, 40, 28), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, k: { value: 0 } }, vertexShader: "varying vec3 n,v,p;void main(){p=position;n=normalize(normalMatrix*normal);vec4 q=modelViewMatrix*vec4(position,1.);v=normalize(-q.xyz);gl_Position=projectionMatrix*q;}", fragmentShader: "varying vec3 n,v,p;uniform float t,k;void main(){float f=pow(1.-abs(dot(n,v)),2.);vec3 c=.55+.45*cos(vec3(0.,2.1,4.2)+f*5.+p.y*1.6+t*1.5);float s=smoothstep(.93,.97,dot(n,normalize(vec3(-.45,.65,.6))));gl_FragColor=vec4(mix(c,vec3(.72,.6,1.),.45)+s,(.16+f*.85+s)*k);\n#include <colorspace_fragment>\n}" })); bubble.position.y = 0.5; bubble.visible = false; g.add(bubble);
  return { group: g, tilt, bubble, flames: [V(-0.42, -0.36, 0.92), V(0.42, -0.36, 0.92)], muzzle: () => tilt.localToWorld(V(0, 0.3, -1.4)) };
}

// ---------- her companion ----------
export type Card = Parameters<typeof planCompanionLook>[0];
export type Pilot = Awaited<ReturnType<typeof seatPilot>>;
const MOVES = ["idle_stand", "wave", "dance_victory", "surprise_jump", "silly_laugh"];
/** Loads her in the clothes from her chart and stands her in her ship. Everything under the ship's rim is hidden by a cut that moves with the ship. */
export async function seatPilot(who: Card, ship: ShipBody, scene: THREE.Scene) {
  const body = await loadDressedBody({ id: who.companionId, body: who.vrmUrl, wearing: who.wearing }, MOVES, "space-invaders-3d"), vrm = body.vrm, root = vrm.scene, seat = new THREE.Group(); seat.add(root); ship.tilt.add(seat);
  const mixer = new THREE.AnimationMixer(root), her = { actions: Object.fromEntries(Object.entries(body.clips).map(([n, c]) => [n, mixer.clipAction(c)])), current: "idle_stand" }; her.actions.idle_stand?.play(); mixer.update(0.4); vrm.update(0); mixer.addEventListener("finished", () => play(her, "idle_stand", 0.3));
  root.updateMatrixWorld(true); const bone = (n: "head" | "hips") => vrm.humanoid.getRawBoneNode(n)!, base = root.getWorldPosition(V()).y, head = bone("head").getWorldPosition(V()).y - base, hips = bone("hips").getWorldPosition(V()).y - base, size = 1.5 / (head - hips) * 0.78; root.scale.setScalar(size); const sit = RIM - hips * size - 0.02;
  const cut = new THREE.Plane(V(0, 1, 0), 0), cuts = [cut]; let cutting = true; const mats: THREE.Material[] = []; root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.layers.enable(1); m.castShadow = m.receiveShadow = false; for (const k of [m.material].flat()) mats.push(k); }); for (const m of new Set(mats)) { m.clippingPlanes = cuts; const paint = m as THREE.MeshStandardMaterial & { shadeColorFactor?: THREE.Color }; paint.color?.multiplyScalar(0.84); paint.shadeColorFactor?.multiplyScalar(0.84); } // this sky is much brighter than the rooms she was painted for
  const eye = new THREE.Object3D(); scene.add(eye); if (vrm.lookAt) vrm.lookAt.target = eye; const forward = body.v0 ? PI : 0; // 0 looks at the camera
  let mood = "relaxed", moodK = 0.4, moodTill = 0, turnTill = 0, clock = 0, blink = 2, talking = false, yaw = 2.2, floor = false; const up = V(), at = V();
  return {
    vrm, body, head: () => bone("head").getWorldPosition(V()), facing: () => { bone("head").getWorldQuaternion(Q); return V(0, 0, body.v0 ? -1 : 1).applyQuaternion(Q); }, get mood() { return mood; }, get talking() { return talking; },
    /** A move of her own body and a face, turned to the child. */
    react(move: string, face: string, seconds: number, k = 0.9) { if (her.actions[move]) play(her, move, 0.2, seconds > 20); mood = face; moodK = k; moodTill = clock + seconds; turnTill = clock + Math.min(seconds, 3.2); }, feel(face: string, seconds: number, k = 0.8) { mood = face; moodK = k; moodTill = clock + seconds; }, talk(on: boolean) { talking = on; },
    /** Out of the ship: she stands on the ground, whole. */
    stand(p: THREE.Vector3, tall: number) { floor = true; cutting = false; for (const m of mats) m.clippingPlanes = null; scene.add(seat); seat.position.copy(p); seat.rotation.set(0, 0, 0); root.scale.setScalar(tall / (head / 0.93)); play(her, "dance_victory", 0.2, true); mood = "happy"; moodK = 0.9; moodTill = 1e9; },
    sit() { floor = false; cutting = true; for (const m of mats) m.clippingPlanes = cuts; ship.tilt.add(seat); root.scale.setScalar(size); play(her, "idle_stand", 0.2); moodTill = 0; },
    update(dt: number, lean: number, look: THREE.Vector3, toward: number) {
      clock += dt; mixer.update(dt); const facingHer = floor || clock < turnTill, want = facingHer ? 0 : toward; yaw += (want - yaw) * (1 - Math.exp(-dt * 7)); root.rotation.y = forward + yaw; if (!floor) { seat.position.set(0, sit, 0); seat.rotation.z = -lean * 0.35; }
      if (cutting) { ship.tilt.updateWorldMatrix(true, false); up.set(0, 1, 0).transformDirection(ship.tilt.matrixWorld); cut.setFromNormalAndCoplanarPoint(up, at.set(0, RIM - 0.06, 0).applyMatrix4(ship.tilt.matrixWorld)); }
      if (clock > moodTill) { mood = "relaxed"; moodK = 0.45; } blink -= dt; if (blink < -0.14) blink = 1.6 + Math.random() * 3; const f = vrm.expressionManager, ease = 1 - Math.exp(-dt * 11);
      if (f) { for (const e of ["happy", "sad", "surprised", "relaxed"]) { const now = f.getValue(e); if (now !== null) f.setValue(e, now + ((e === mood ? moodK : 0) - now) * ease); } const to = (n: string, v: number) => { const now = f.getValue(n); if (now !== null) f.setValue(n, now + (v - now) * ease); }; to("ou", mood === "surprised" ? 0.6 : 0); to("aa", talking ? 0.1 + 0.45 * abs(sin(clock * 9) * sin(clock * 5.3)) : 0); f.setValue("blink", blink < 0 && mood !== "happy" ? sin(-blink / 0.14 * PI) : 0); }
      eye.position.copy(look); vrm.update(dt);
    },
  };
}

// ---------- the pet ----------
export type PetBody = ReturnType<typeof livePet>;
export function livePet(root: THREE.Object3D, name: string) {
  const part: Record<string, THREE.Object3D> = {}, rest: Record<string, THREE.Euler> = {}; root.traverse((o) => { if (o.name.startsWith(name + "_")) { const k = o.name.slice(name.length + 1); part[k] = o; rest[k] = o.rotation.clone(); } }); let blink = 2, phase = Math.random() * 9;
  const turn = (k: string, x = 0, y = 0, z = 0) => { if (part[k]) part[k].rotation.set(rest[k].x + x, rest[k].y + y, rest[k].z + z); };
  return { root, name, update(dt: number, t: number, mode: "wait" | "ride" | "run") {
    phase += dt; const quick = mode === "run" ? 14 : mode === "ride" ? 5 : 3, f = phase * quick, k = mode === "run" ? 1 : 0.35; turn("legFL", sin(f) * 0.8 * k); turn("legBR", sin(f) * 0.8 * k); turn("legFR", -sin(f) * 0.8 * k); turn("legBL", -sin(f) * 0.8 * k); turn("tail", 0.12 * sin(t * 2), 0.45 * sin(t * (mode === "wait" ? 5 : 9))); const flap = mode === "ride" ? 0.25 + 0.14 * sin(t * 17) : mode === "run" ? 0.5 + 0.2 * sin(t * 22) : 0.08 * sin(t * 2.3); turn("earL", -flap, 0, -flap * 0.4); turn("earR", -flap, 0, flap * 0.4); turn("sprout", 0.2 * sin(t * 4), 0, 0.16 * sin(t * 3)); turn("flame", 0.15 * sin(t * 5), 0, 0.2 * sin(t * 7)); turn("head", 0.05 * sin(t * 1.9), 0.18 * sin(t * 0.9), 0.07 * sin(t * 1.3));
    blink -= dt; if (blink < -0.13) blink = 1.5 + Math.random() * 3.5; for (const e of ["eyeL", "eyeR"]) if (part[e]) part[e].scale.y = blink < 0 ? 0.08 : 1; } };
}
export const paw = canvasTexture(256, 256, (x) => { const g = x.createRadialGradient(128, 128, 20, 128, 128, 126); g.addColorStop(0, "#fff7c9"); g.addColorStop(0.72, "#ffd23d"); g.addColorStop(0.86, "#fff"); g.addColorStop(0.95, "#fff"); g.addColorStop(1, "#fff0"); x.fillStyle = g; x.fillRect(0, 0, 256, 256); x.fillStyle = "#7a3fc8"; const dot = (a: number, b: number, r: number, s: number, k = 0) => { x.save(); x.translate(a, b); x.rotate(k); x.scale(1, s); x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); x.restore(); }; dot(128, 156, 40, 0.82); dot(72, 118, 19, 1.25, -0.4); dot(107, 84, 20, 1.3, -0.12); dot(149, 84, 20, 1.3, 0.12); dot(184, 118, 19, 1.25, 0.4); });
export const starShape = (r: number, k = 0.5, points = 5) => { const s = new THREE.Shape(); for (let i = 0; i < points * 2; i++) { const a = i * PI / points + PI / 2, q = i % 2 ? r * k : r; s[i ? "lineTo" : "moveTo"](cos(a) * q, sin(a) * q); } s.closePath(); return s; };
