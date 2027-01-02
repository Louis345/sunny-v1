/**
 * The fashion show, as a demo for the owner (2027-01-01). Not part of the battle yet and not seen by a child.
 * fashion-lab.html: pick a companion, or let them all walk. `?c=towa&at=6` stops at a moment, for a picture.
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { loadBody, type Body } from "./bodies";
import { bakeDance, playDanceBeat, type Dance, type DanceMove } from "./dances";
import { wearLook, type Look } from "./looks";

const LOOKS: Look[] = [
  { id: "ice-queen", for: "princess", name: "Snow Queen", why: "the royal party theme she keeps changing, as one grand entrance", cloth: [0x4a5fd0, 0xe8f4ff], fabric: "stars", pieces: [{ kind: "cape", color: 0x9fd4ff, second: 0xffffff }, { kind: "crown", color: 0xffe08a, second: 0x8fe3ff }] },
  { id: "midnight-bat", for: "towa", name: "Midnight Purple", why: "Kage the bat, and the room she is redoing", cloth: [0x3a1466, 0xff4fa8], fabric: "stripes", pieces: [{ kind: "bat-wings", color: 0x54209a, second: 0xff4fa8, size: 1.1 }, { kind: "orbs", color: 0xffa640, second: 0xff4fa8 }] },
  { id: "cloud-wishes", for: "hikari", name: "Wish Cloud", why: "the wishes she has not granted yet, circling her", cloth: [0xfff1c4, 0xffb52e], fabric: "stars", pieces: [{ kind: "angel-wings", color: 0xffffff, second: 0xffe7a8, size: 1.15 }, { kind: "orbs", color: 0xffd23f, second: 0xfff3c4 }] },
  { id: "strawberry-tower", for: "melty", name: "Strawberry Cake", why: "the strawberry tower that fell down, worn proudly", cloth: [0xff8fb8, 0xffffff], fabric: "dots", pieces: [{ kind: "ruffle", color: 0xd9c4cf, second: 0xff5f8f }, { kind: "bow", color: 0xff3b6b, second: 0xffffff }] },
  { id: "city-lights", for: "tene", name: "City Lights", why: "the walks under city lights that she writes songs about", cloth: [0x10254d, 0x6ff3ff], fabric: "galaxy", pieces: [{ kind: "cape", color: 0x143a7a, second: 0x6ff3ff }, { kind: "orbs", color: 0x6ff3ff, second: 0xffe08a }] },
  { id: "endless-scarf", for: "yukari", name: "The Endless Scarf", why: "the scarf that is longer than she is", cloth: [0x7c5cc4, 0xf3dcff], fabric: "checks", pieces: [{ kind: "scarf", color: 0xffa9c6, second: 0xff7fa8, size: 1.05 }, { kind: "petals", color: 0xffc0d9, second: 0xd9b8ff }] },
  { id: "animal-island", for: "elli", name: "Animal Island", why: "the island she is designing, where butterflies carry the post", cloth: [0x2fb673, 0xfff07a], fabric: "hearts", pieces: [{ kind: "butterfly-wings", color: 0xff9f2e, second: 0x36d6ff, size: 1.05 }, { kind: "bow", color: 0xffd23f, second: 0xff7a59 }] },
  { id: "chess-rival", for: "matilda", name: "Checkmate", why: "the chess openings she is teaching herself", cloth: [0x23232b, 0xf4f1e6], fabric: "checks", pieces: [{ kind: "cape", color: 0xb3122f, second: 0xf4f1e6 }, { kind: "crown", color: 0xf4f1e6, second: 0xb3122f }] },
  { id: "museum-of-treasure", for: "doozy", name: "Everything Is Treasure", why: "every find from her belt pouch, all at once", cloth: [0x2244aa, 0xffd23f], fabric: "plain", pieces: [{ kind: "cape", color: 0xe0a21a, second: 0xff5a36 }, { kind: "orbs", color: 0xffd23f, second: 0xff5ac8 }] },
];
const STEP = 0.3, WALK_BEATS = 8, SHOW_BEATS = 24, BPM = 112;
/** The walk, then a twirl and three poses, as one movement: the floor moves her while she walks. */
const walk: DanceMove[] = [];
for (let beat = 0; beat < WALK_BEATS; beat++) {
  const left = beat % 2 === 0, s = left ? 1 : -1, front = [-s * 0.07, 0, STEP] as const, back = [s * 0.07, 0, -STEP] as const, planted = left ? "leftFoot" : "rightFoot", swinging = left ? "rightFoot" : "leftFoot";
  const middle = { chest: [0, 0, -s * 3], head: [0, 0, 0], fists: 0.15, leftHand: [0.3, -0.9, left ? -0.16 : 0.24], rightHand: [-0.3, -0.9, left ? 0.24 : -0.16] } satisfies Partial<DanceMove>;
  walk.push({ at: beat, how: "even", hips: [0, -0.045, 0], pelvis: [0, s * 7, 0], [planted]: front, [swinging]: back, ...middle }, { at: beat + 0.5, how: "even", hips: [s * 0.035, 0, 0], pelvis: [0, 0, s * 7], [planted]: [0, 0, 0], [swinging]: [0, 0.1, 0.02] });
}
const catwalk: Dance = { id: "catwalk", for: "", style: "the catwalk", why: "walk, twirl and pose", bpm: BPM, beat: { kick: "x-x-", clap: "--x-", hat: "-x-x", notes: ["A3", "-", "A3", "C4", "-", "E4", "-", "D4", "F3", "-", "F3", "A3", "-", "C4", "-", "G3"], voice: "triangle" }, moves: [...walk,
  { at: 8, leftFoot: [0.06, 0, 0.1], rightFoot: [-0.08, 0, -0.05], hips: [-0.08, -0.03, 0], pelvis: [0, 0, -8], chest: [-3, 0, 6], head: [0, 15, 8], leftHand: [0.3, -0.25, 0.25], rightHand: [-0.45, -0.85, 0.1] },
  { at: 11, head: [-4, -10, -6], chest: [-5, 0, 6] },
  { at: 12, leftHand: [0.8, -0.1, 0.25], rightHand: [-0.8, -0.1, 0.25], hips: [0, 0, 0], pelvis: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0], leftFoot: [0, 0, 0], rightFoot: [0, 0, 0] },
  { at: 13.5, turn: 180, head: [0, 35, 5] }, { at: 15, turn: 180 }, { at: 16.5, turn: 360, head: [0, 0, 0] },
  { at: 17.5, leftHand: [0.5, 0.8, 0.2], rightHand: [-0.3, -0.25, 0.25], rightFoot: [-0.22, 0, 0.04], hips: [0.1, -0.05, 0], pelvis: [0, 0, 8], chest: [-5, 0, -8], head: [-6, 10, -6] },
  { at: 20, head: [-2, -8, 4] },
  { at: 21, leftHand: [0.75, 0.55, 0.3], rightHand: [-0.75, 0.55, 0.3], rightFoot: [0, 0, 0], hips: [0, 0, 0], pelvis: [0, 0, 0], chest: [-6, 0, 0], head: [-6, 0, 0] }, { at: SHOW_BEATS }] };

const query = new URLSearchParams(location.search), still = query.has("at"), sign = document.querySelector<HTMLElement>("#name")!, bar = document.querySelector<HTMLElement>("#bar")!;
const people = new Map(Object.entries(import.meta.glob<{ name: string; vrmPath?: string }>("../../../../src/prompts/companions/*/companion.json", { eager: true, import: "default" })).map(([path, file]) => [path.split("/").at(-2)!, { id: path.split("/").at(-2)!, name: file.name, body: file.vrmPath! }]));
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: still }); renderer.shadowMap.enabled = true; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0d0620); scene.fog = new THREE.Fog(0x0d0620, 9, 24);
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60), composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.32, 0.5, 0.92)); composer.addPass(new OutputPass());
scene.add(new THREE.HemisphereLight(0xffffff, 0x6a4bb8, 1.25)); const key = new THREE.DirectionalLight(0xfff2e0, 1.9); key.position.set(2, 5, 6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); scene.add(key); const rim = new THREE.DirectionalLight(0xff8fe0, 1.4); rim.position.set(-3, 4, -5); scene.add(rim);
const box = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); mesh.position.set(x, y, z); mesh.receiveShadow = true; scene.add(mesh); return mesh; };
box(40, 0.1, 40, new THREE.MeshStandardMaterial({ color: 0x160b33 }), 0, -0.36, 0); box(2.6, 0.3, 11, new THREE.MeshStandardMaterial({ color: 0xe9dcff, roughness: 0.25, metalness: 0.15 }), 0, -0.15, -1.5);
const glow = new THREE.MeshBasicMaterial({ color: 0xff7ad9 }), edges = [-1.33, 1.33].map((x) => box(0.05, 0.06, 11, glow, x, 0.0, -1.5)), lamps: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
box(40, 12, 0.2, new THREE.MeshStandardMaterial({ color: 0x2a1458 }), 0, 2, -7.2); const arch = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.07, 12, 60, Math.PI), glow); arch.position.set(0, 0.9, -7.02); scene.add(arch);
for (let i = 0; i < 26; i++) { const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff0c0 })); const a = (i / 25) * Math.PI; lamp.position.set(Math.cos(a) * 2.05, 0.9 + Math.sin(a) * 2.05, -7); scene.add(lamp); lamps.push(lamp); }
const crowd = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.2, 0.42, 4, 10), new THREE.MeshStandardMaterial({ color: 0x4b2d8f }), 72), place = new THREE.Object3D(), seats = Array.from({ length: 72 }, (_, i) => ({ x: (i % 2 ? 1 : -1) * (2.1 + Math.floor(i / 2) % 3 * 0.62), z: -6 + Math.floor(i / 6) * 0.78, p: i * 1.7 })); scene.add(crowd);
const flashes = Array.from({ length: 6 }, () => { const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 })); scene.add(mesh); return mesh; });

type Model = { body: Body; mixer: THREE.AnimationMixer; move: (t: number) => void; leg: number; tall: number; look: Look };
const ready = new Map<string, Promise<Model>>(); let on: Model | null = null, from = 0, asked = 0, stop = () => {}, all = false;
const prepare = (look: Look) => ready.get(look.for) ?? ready.set(look.for, loadBody(people.get(look.for)!, []).then((body) => {
  const { vrm } = body; vrm.scene.rotation.y = body.v0 ? Math.PI : 0; vrm.scene.updateMatrixWorld(true); const tall = new THREE.Box3().setFromObject(vrm.scene).max.y, joint = (name: string) => vrm.humanoid!.getNormalizedBoneNode(name as never)!.position.length();
  const move = wearLook(vrm, look), mixer = new THREE.AnimationMixer(vrm.scene), clip = bakeDance(catwalk, vrm); if (clip) { const action = mixer.clipAction(clip); action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
  return { body, mixer, move, leg: joint("leftLowerLeg") + joint("leftFoot"), tall, look };
})).get(look.for)!;
async function show(id: string, sound: boolean) {
  const turn = ++asked, look = LOOKS.find((one) => one.for === id)!; for (const button of bar.children) button.classList.toggle("on", (button as HTMLElement).dataset.id === id || (all && !(button as HTMLElement).dataset.id));
  const model = await prepare(look); if (turn !== asked) return; stop(); if (on) scene.remove(on.body.vrm.scene); on = model; scene.add(model.body.vrm.scene); model.mixer.stopAllAction(); for (const clip of [model.mixer.clipAction(bakeDance(catwalk, model.body.vrm)!)]) { clip.setLoop(THREE.LoopOnce, 1); clip.clampWhenFinished = true; clip.reset().play(); }
  from = performance.now(); sign.textContent = look.name; const who = document.createElement("small"); who.textContent = `${people.get(id)!.name}: ${look.why}`; sign.append(who); stop = sound ? playDanceBeat(catwalk) : () => {};
  const next = LOOKS[(LOOKS.indexOf(look) + 1) % LOOKS.length]; if (!still) void prepare(next).catch(failed);
}
function draw(t: number, dt: number) {
  const w = innerWidth, h = innerHeight; if (camera.aspect !== w / h) { renderer.setSize(w, h); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  seats.forEach((seat, i) => { place.position.set(seat.x, 0.1 + Math.abs(Math.sin(t * 2 + seat.p)) * 0.05, seat.z); place.updateMatrix(); crowd.setMatrixAt(i, place.matrix); }); crowd.instanceMatrix.needsUpdate = true;
  lamps.forEach((lamp, i) => lamp.material.color.setScalar(0.35 + 0.65 * Math.max(0, Math.sin(t * 5 - i * 0.6)))); void edges;
  flashes.forEach((flash) => { const m = flash.material as THREE.MeshBasicMaterial; m.opacity = Math.max(0, m.opacity - dt * 7); if (Math.random() < dt * 0.9) { const seat = seats[Math.floor(Math.random() * seats.length)]; flash.position.set(seat.x * 0.95, 0.75, seat.z); m.opacity = 1; } });
  if (on) {
    const beat = (t * BPM) / 60, going = Math.min(WALK_BEATS, beat), z = (going - WALK_BEATS) * 2 * STEP * on.leg + 0.9, k = on.tall / 1.5; on.body.vrm.scene.position.z = z; on.mixer.setTime(Math.min(t, (SHOW_BEATS * 60) / BPM - 0.01)); on.move(t);
    on.body.vrm.expressionManager?.setValue("happy", 0.55); on.body.vrm.update(Math.max(dt, 1 / 120));
    const close = Math.min(1, Math.max(0, (beat - 7) / 2)), around = beat > 12 ? Math.sin(Math.min(1, (beat - 12) / 10) * Math.PI) * 0.32 : 0, far = (4.1 - close * 0.4) * k;
    camera.position.set(Math.sin(around + 0.12) * far, (0.75 + 0.35 * close) * k, z + Math.cos(around) * far); camera.lookAt(0, 0.8 * k, z);
  }
  composer.render();
}
const failed = (error: unknown) => { sign.textContent = String(error); console.error(" 🎮 [fashion-lab] [failed]", error); };
const add = (label: string, id: string | null) => { const button = document.createElement("button"); button.textContent = label; if (id) button.dataset.id = id; button.onclick = () => { all = !id; void show(id ?? LOOKS[0].for, true).catch(failed); }; bar.append(button); };
add("▶ All", null); for (const look of LOOKS) add(people.get(look.for)!.name, look.for);
if (still) void show(query.get("c") ?? "princess", false).then(() => {
  const moment = (at: number) => { for (let i = 30; i >= 0; i--) draw(Math.max(0, at - i / 30), 1 / 30); };
  Object.assign(window, { moment }); moment(Number(query.get("at"))); document.body.dataset.ready = "1"; // a script can ask for more moments without loading her again
}).catch(failed);
else {
  void show(query.get("c") ?? LOOKS[0].for, false).catch(failed); let last = performance.now();
  renderer.setAnimationLoop(() => { const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000), t = on ? (now - from) / 1000 : 0; last = now; if (all && on && t > (SHOW_BEATS * 60) / BPM + 1) { from = now + 1e6; void show(LOOKS[(LOOKS.indexOf(on.look) + 1) % LOOKS.length].for, true).catch(failed); return; } draw(Math.max(0, t), dt); });
}
