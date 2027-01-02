/**
 * The Arena (companion swap): its own 3D world for a face-off between two companions, behind the big door. It owns
 * the world, the companions, their voices, the stars and her judge seat. Rounds, looks and shows are data files in this
 * folder (found automatically); a round can only act through the contract in contract.ts. What the companions say
 * comes from the server, one line at a time, and is never written here.
 */
import * as THREE from "three";
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { celebrate, loadDressedBody, play, type Body } from "./bodies";
import { createArenaFloor } from "./arenaFloor";
import { askHer } from "./herQuestion";
import { bakeDance, DANCE_FILES, danceSeconds, playDanceBeat } from "./dances";
import { judgeAndHear, sayInTurn } from "./turns";
import { playShow, type ArenaApi, type ArenaEvent, type ArenaShow, type Contestant, type RoundMoment, type RoundRecord, type ShowResult, type SideId } from "./contract";
import { buildProps, nextStage, type ArenaStage } from "./stages";
import { livePoolSound } from "./poolSound";
import { openSwimRace, type SwimRace } from "./swimPool";
import { refereeFor } from "./swimRules";
import { faceOffLine, playLine, type Line } from "./voices";

const found = <T extends { id: string }>(modules: Record<string, unknown>) => new Map(Object.values(modules).map((value) => [(value as T).id, value as T]));
export const EVENTS = found<ArenaEvent>(import.meta.glob("./events/*.json", { eager: true, import: "default" }));
export const SHOWS = found<ArenaShow>(import.meta.glob("./shows/*.json", { eager: true, import: "default" }));
export const SKINS = found<ArenaStage>(import.meta.glob("./skins/*.json", { eager: true, import: "default" }));
const log = (action: string, result: string) => console.log(` 🎮 [arena] [${action}] ${result}`);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const easeOutBack = (x: number) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2);

type Actor = { who: Contestant; body: Body; vrm: VRM; mixer: THREE.AnimationMixer; actions: Record<string, THREE.AnimationAction>; current: string; mouth: number; happy: number; yaw: number; facing: number; v0: boolean };
const CLIPS = ["idle_stand", "talking", "defeated", "wave"];

async function loadActor(who: Contestant): Promise<Actor> {
  const body = await loadDressedBody(who, [...CLIPS, who.win]), { vrm, v0 } = body, mixer = new THREE.AnimationMixer(vrm.scene);
  const actor: Actor = { who, body, vrm, mixer, actions: {}, current: "idle_stand", mouth: 0, happy: 0, yaw: 0, facing: 0, v0 };
  mixer.addEventListener("finished", (ev) => { if (ev.action !== actor.actions.idle_stand) play(actor, "idle_stand", 0.45); });
  for (const [name, clip] of Object.entries(body.clips)) actor.actions[name] = mixer.clipAction(clip);
  const dance = DANCE_FILES.get(who.id), clip = dance && bakeDance(dance, vrm);
  if (clip) actor.actions.dance = mixer.clipAction(clip); else log("dance", `none of her own, she celebrates instead id=${who.id}`);
  actor.actions.idle_stand?.play();
  return actor;
}

const HUD = `
<style>
.ar{position:absolute;inset:0;font-family:system-ui;color:#fff;overflow:hidden}
.ar canvas{display:block;width:100%;height:100%}
.ar-judge{position:absolute;left:50%;bottom:3vh;transform:translateX(-50%);width:12vmin;height:12vmin;border-radius:50%;background:#fff7e0;border:.7vmin solid #ffd23f;display:grid;place-items:center;font-size:6.5vmin;box-shadow:0 1vmin 3vmin rgba(0,0,0,.45)}
.ar-judge video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:50%;transform:scaleX(-1);display:none}
.ar-hat{position:absolute;left:50%;top:-4.6vmin;transform:translateX(-50%);width:10vmin;height:4.6vmin;background:#1c1c24;border-radius:5vmin 5vmin .6vmin .6vmin;border-bottom:1vmin solid #ffd23f;z-index:2}
.ar-side{position:absolute;bottom:4vh;width:30vmin;margin-left:-15vmin;text-align:center}
.ar-side.L{left:27%}.ar-side.R{left:73%}
.ar-side b{display:inline-block;font-size:2.5vmin;background:rgba(10,6,24,.72);padding:.4vmin 1.6vmin;border-radius:2vmin}
.ar-side.won b:before{content:"👑 "}
.ar-stars{font-size:4.4vmin;white-space:nowrap;color:rgba(255,255,255,.45);text-shadow:0 .3vmin .8vmin rgba(0,0,0,.6)}
.ar-stars i{font-style:normal;display:inline-block;transition:transform .4s,color .4s}.ar-stars i.on{color:#ffd23f;transform:scale(1.25)}
.ar-give,.ar-go{display:none;margin:1vmin auto 0;width:11vmin;height:11vmin;border-radius:50%;border:.7vmin solid #fff;background:#ffd23f;font-size:5.5vmin;cursor:pointer;box-shadow:0 1vmin 3vmin rgba(0,0,0,.45);animation:ar-bob 1.4s ease-in-out infinite}
.ar.judging .ar-give,.ar-go.on{display:block}.ar .ar-go{background:#3fb24f;color:#fff}
@keyframes ar-bob{50%{transform:translateY(-1.2vmin)}}
.ar-cap{position:absolute;left:50%;top:38.5vh;transform:translateX(-50%);max-width:54vw;padding:1vmin 2vmin;border-radius:2vmin;background:rgba(10,6,24,.8);font-size:2.2vmin;line-height:1.4;text-align:center}
.ar-cap:empty{display:none}.ar-cap b{color:#ffd23f}
.ar-ask{position:absolute;left:50%;top:62vh;transform:translateX(-50%);display:none;gap:1vmin}
.ar-ask.on{display:flex}.ar-ask input{display:none;width:44vmin;font-size:2.4vmin;padding:1.2vmin 1.6vmin;border-radius:2vmin;border:0}
.ar-ask.typed input{display:block}.ar-ask .ar-done{background:#3fb24f;color:#fff}
.ar-ask button{width:13vmin;height:13vmin;border-radius:50%;border:.7vmin solid #fff;background:#ffd23f;font-size:6.5vmin;cursor:pointer;box-shadow:0 1vmin 3vmin rgba(0,0,0,.45)}
.ar-ask.telling .ar-done{display:none}
.ar-ask.hearing button{background:#ff7aa8;animation:ar-bob .7s ease-in-out infinite}
.ar-home{position:absolute;left:2vmin;top:2vmin;width:9vmin;height:9vmin;border-radius:50%;border:.5vmin solid #fff;background:rgba(10,6,24,.6);font-size:4.6vmin;cursor:pointer}
.ar-cards{position:absolute;left:50%;top:42vh;transform:translateX(-50%);display:none;gap:3vmin}
.ar-cards.on{display:flex}
.ar-cards button{width:19vmin;height:23vmin;border-radius:3vmin;border:.7vmin solid #ffd23f;background:#fff7e0;cursor:pointer;display:grid;place-items:center;align-content:center;gap:.6vmin;box-shadow:0 1vmin 3vmin rgba(0,0,0,.45);animation:ar-bob 1.6s ease-in-out infinite}
.ar-cards button span{font-size:10vmin;line-height:1.1}.ar-cards button small{font-size:1.7vmin;color:#5a4a6a}
</style>
<div class="ar">
  <div class="ar-view" style="position:absolute;inset:0"></div>
  <div class="ar-side L"><b></b><div class="ar-stars"></div><button class="ar-give" data-side="L">⭐</button><button class="ar-go" aria-label="Go">▶</button></div>
  <div class="ar-side R"><b></b><div class="ar-stars"></div><button class="ar-give" data-side="R">⭐</button><button class="ar-go" aria-label="Go">▶</button></div>
  <div class="ar-judge"><div class="ar-hat"></div><span>🙂</span><video autoplay muted playsinline></video></div>
  <div class="ar-cap"></div>
  <div class="ar-cards"></div>
  <div class="ar-ask"><input aria-label="Her question"><button class="ar-mic" aria-label="Ask your question">🎤</button><button class="ar-done" aria-label="No more questions">✓</button></div>
  <button class="ar-home" aria-label="Back to my board">🏠</button>
</div>`;

export type ArenaOptions = {
  childId: string; left: Contestant; right: Contestant; showId: string;
  /** The stages of her battles so far, oldest first: the next one is another. */
  stagesSeen: readonly string[];
  /** Every companion there is: the referee is drawn from those not competing. */
  everyone: Array<{ id: string; body: string }>;
  /** Words on screen for a grown-up watching (what was said, the round's name). Her own screen has none. */
  captions?: boolean;
  /** Hears one thing she says, on the call page's microphone. Rejects when it cannot hear her; the signal closes it. */
  listen(signal: AbortSignal): Promise<string>;
  /** She tapped the house: leave without a result. */
  onLeave(): void;
  note(text: string): void;
  /** Her stars have decided it: called once, before the closing words and the crown, so leaving then loses nothing. */
  decided(result: ShowResult): void;
  /** One step of the show for the kiosk's own log. */
  step(step: string, fields?: Record<string, string | number | boolean | undefined>): void;
};

export async function runArenaShow(host: HTMLElement, options: ArenaOptions): Promise<ShowResult> {
  const show = SHOWS.get(options.showId), skin = nextStage([...SKINS.values()], options.stagesSeen);
  if (!show) throw new Error(`unknown show ${options.showId}`);
  host.innerHTML = HUD;
  const root = host.querySelector<HTMLElement>(".ar")!, view = root.querySelector<HTMLElement>(".ar-view")!;
  const el = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;

  // ------------------------------------------------------------ the world
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(ratio); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; view.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(skin.sky); scene.fog = new THREE.Fog(skin.fog, 12, 34);
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 80); camera.position.set(0, 2.25, 8.2); camera.lookAt(0, 1.75, 0);
  const composer = new EffectComposer(renderer); composer.setPixelRatio(ratio);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), skin.bloom * 0.6, 0.5, 0.92); composer.addPass(bloom); composer.addPass(new OutputPass());
  scene.add(new THREE.HemisphereLight(0xffffff, skin.floor, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(2, 7, 6); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); scene.add(key);

  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: skin.floor, roughness: 0.55, metalness: 0.2 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const stage = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.4, 0.18, 64), new THREE.MeshStandardMaterial({ color: new THREE.Color(skin.floor).offsetHSL(0, 0, 0.08), roughness: 0.4 }));
  stage.position.y = 0.09; stage.receiveShadow = true; scene.add(stage);
  const ringMat = new THREE.MeshBasicMaterial({ color: skin.ring });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.06, 12, 96), ringMat); ring.rotation.x = Math.PI / 2; ring.position.y = 0.2; scene.add(ring);

  const set = buildProps(skin.props); scene.add(set.group);
  const spots: Record<SideId, THREE.Vector3> = { L: new THREE.Vector3(-1.7, 0.18, 0.6), R: new THREE.Vector3(1.7, 0.18, 0.6) };
  const cones: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>[] = [];
  (["L", "R"] as SideId[]).forEach((side) => {
    const color = (side === "L" ? options.left : options.right).color, at = spots[side];
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.0, 0.1, 48), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.3, roughness: 0.4 }));
    pad.position.set(at.x, 0.2, at.z); scene.add(pad);
    const light = new THREE.SpotLight(color, 14, 14, 0.42, 0.6); light.position.set(at.x * 1.2, 7.5, at.z + 2.5); light.target.position.set(at.x, 1, at.z); scene.add(light, light.target);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.5, 7.4, 32, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.position.set(at.x, 3.9, at.z); scene.add(cone); cones.push(cone);
  });

  // The big screen: the round's picture, or a page event's own little world.
  const screenCanvas = document.createElement("canvas"); screenCanvas.width = 1024; screenCanvas.height = 460;
  const screenTex = new THREE.CanvasTexture(screenCanvas); screenTex.colorSpace = THREE.SRGBColorSpace;
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 2.96), new THREE.MeshBasicMaterial({ map: screenTex }));
  screenMesh.position.set(0, 4.15, -4.4); scene.add(screenMesh);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(6.9, 3.26, 0.2), new THREE.MeshStandardMaterial({ color: 0x20123d, emissive: skin.ring, emissiveIntensity: 0.25 }));
  frame.position.set(0, 4.15, -4.52); scene.add(frame);
  const drawScreen = (icon: string, name: string) => {
    const g = screenCanvas.getContext("2d")!; g.fillStyle = skin.screen; g.fillRect(0, 0, 1024, 460);
    g.textAlign = "center"; g.textBaseline = "middle"; g.font = "210px system-ui"; g.fillText(icon, 512, icon ? 200 : 230);
    if (options.captions || !icon) { g.font = "600 64px system-ui"; g.fillStyle = skin.bloom > 0.5 ? "#ffffff" : "#3a2a55"; g.fillText(name, 512, icon ? 388 : 230); }
    screenTex.needsUpdate = true;
  };
  drawScreen("", show.name);

  // The crowd, and five silent judges at the side: they watch and nod, and never speak.
  const crowdGeo = new THREE.CapsuleGeometry(0.22, 0.5, 4, 8), crowd = new THREE.InstancedMesh(crowdGeo, new THREE.MeshBasicMaterial({ color: skin.crowd, transparent: true, opacity: 0.55 }), 90);
  const crowdAt: Array<{ x: number; z: number; ph: number }> = [];
  for (let i = 0; i < 90; i++) { const row = Math.floor(i / 30), a = Math.PI * (0.12 + 0.76 * ((i % 30) / 29)), r = 8.5 + row * 1.5; crowdAt.push({ x: Math.cos(a) * r, z: -Math.sin(a) * r + 2, ph: Math.random() * 6 }); }
  scene.add(crowd);
  const judges: THREE.Group[] = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Group(), gold = new THREE.MeshStandardMaterial({ color: 0xffd98a, emissive: 0xffb020, emissiveIntensity: 0.5, roughness: 0.5 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 4, 10), gold); body.position.y = 0.62; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), gold); head.position.y = 1.14; g.add(head);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.5), new THREE.MeshStandardMaterial({ color: 0x3a2a55 })); seat.position.y = 0.33; g.add(seat);
    g.position.set(4.6 + i * 0.75, 0.18, 2.6 - i * 0.55); g.rotation.y = -0.9; scene.add(g); judges.push(g);
  }
  const bursts: Array<{ points: THREE.Points; vel: THREE.Vector3[]; age: number; life: number }> = [];
  const burst = (origin: THREE.Vector3, color: number, count = 80) => {
    const pos = new Float32Array(count * 3), vel: THREE.Vector3[] = [];
    for (let i = 0; i < count; i++) { pos.set([origin.x, origin.y, origin.z], i * 3); vel.push(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 3.2, (Math.random() - 0.5) * 3)); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.09, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(points); bursts.push({ points, vel, age: 0, life: 1.4 });
  };

  // ------------------------------------------------------------ the companions and the loop
  options.note("The Arena: loading both companions.");
  const [actorL, actorR] = await Promise.all([loadActor(options.left), loadActor(options.right)]);
  const actors: Record<SideId, Actor> = { L: actorL, R: actorR };
  (["L", "R"] as SideId[]).forEach((side) => { const a = actors[side]; a.vrm.scene.position.copy(spots[side]).setY(0.25); a.yaw = a.facing = side === "L" ? 0.28 : -0.28; a.vrm.scene.scale.setScalar(0.001); scene.add(a.vrm.scene); });
  const tweens: Array<{ t: number; dur: number; fn: (q: number) => void; done: () => void }> = [];
  const tween = (dur: number, fn: (q: number) => void) => new Promise<void>((done) => { tweens.push({ t: 0, dur, fn, done }); });
  const wait = (seconds: number) => tween(seconds, () => {});
  const FIREWORK_COLORS = [0xffd23f, 0xff8fb8, 0x6fe0ff, 0x9be564, 0xb08cff];
  const fireworks = async (count: number) => {
    for (let i = 0; i < Math.min(count, 12); i++) { burst(new THREE.Vector3((Math.random() - 0.5) * 7, 3 + Math.random() * 1.6, -1.5 - Math.random()), FIREWORK_COLORS[i % FIREWORK_COLORS.length], 110); nod = 1; await wait(0.22); }
  };
  const crown = async (side: SideId) => {
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc93c, emissive: 0xffa800, emissiveIntensity: 0.45, metalness: 0.4, roughness: 0.3, side: THREE.DoubleSide }), g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.125, 0.07, 28, 1, true), gold));
    for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2, tip = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.11, 10), gold); tip.position.set(Math.cos(a) * 0.13, 0.085, Math.sin(a) * 0.13); g.add(tip); }
    const a = actors[side], head = a.vrm.humanoid?.getRawBoneNode("head"), at = new THREE.Vector3(), top = new THREE.Box3().setFromObject(a.vrm.scene).max.y;
    // How far her head reaches above its bone: a small face and a big one both wear it on top.
    const above0 = head ? Math.min(0.9, Math.max(0.16, top - head.getWorldPosition(at).y)) : 0;
    celebrate(a); scene.add(g);
    const rain = fireworks(12);
    const place = (above: number) => { if (head) head.getWorldPosition(at); else at.copy(spots[side]).setY(top); g.position.set(at.x, at.y + above0 + above, at.z); };
    await tween(1.6, (q) => { place((1 - easeOutBack(q)) * 2.2); g.rotation.y = (1 - q) * 9; });
    await tween(2.4, () => place(0)); await rain;
  };
  // One voice at a time: a companion's line and the child's question all go through this floor. Whoever is not talking
  // turns to the one who is; the light is on the one who has the floor.
  const talkFloor = createArenaFloor();
  talkFloor.onChange((holder) => { actors.L.facing = holder === "R" ? 0.95 : 0.28; actors.R.facing = holder === "L" ? -0.95 : -0.28; });
  let dancing = false, disposed = false, last = performance.now(), lastFrameAt = performance.now(), nod = 0, frames = 0, askedHow: string | undefined, toldHow: string | undefined, spokeFirst: SideId = "L", pool: SwimRace | null = null, raceNote: { cheers?: string; referee?: string } = {};
  const rounds: RoundRecord[] = [], showFrom = performance.now(); let roundFrom = showFrom;
  const dummy = new THREE.Object3D();
  const frameStep = () => {
    if (disposed) return;
    const now = performance.now(), real = (now - last) / 1000, dt = Math.min(0.05, real), t = now / 1000; last = now; lastFrameAt = now;
    const w = view.clientWidth || 1, h = view.clientHeight || 1;
    if (renderer.domElement.width !== Math.round(w * ratio) || renderer.domElement.height !== Math.round(h * ratio)) { renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
    for (let i = tweens.length - 1; i >= 0; i--) { const tw = tweens[i]; tw.t += dt; const q = Math.min(1, tw.t / tw.dur); tw.fn(q); if (q >= 1) { tweens.splice(i, 1); tw.done(); } }
    if (pool) { pool.frame(Math.min(0.25, real)); frames += 1; return; } // the race fills the screen; the stage waits
    for (const a of Object.values(actors)) {
      a.yaw += (a.facing - a.yaw) * Math.min(1, dt * 5);
      a.vrm.scene.rotation.y = a.yaw + (a.v0 ? Math.PI : 0); a.mixer.update(dt); a.happy = Math.max(0, a.happy - dt * 0.25);
      a.vrm.expressionManager?.setValue("happy", a.mouth > 0.02 ? 0 : Math.min(0.85, a.happy)); a.vrm.expressionManager?.setValue("aa", Math.min(0.8, a.mouth * 2.4)); a.vrm.update(dt);
    }
    crowdAt.forEach((c, i) => { dummy.position.set(c.x, 0.5 + Math.abs(Math.sin(t * 1.6 + c.ph)) * 0.12, c.z); dummy.rotation.z = Math.sin(t * 1.1 + c.ph) * 0.12; dummy.updateMatrix(); crowd.setMatrixAt(i, dummy.matrix); });
    crowd.instanceMatrix.needsUpdate = true;
    nod = Math.max(0, nod - dt); judges.forEach((g, i) => { g.children[1].position.y = 1.14 - Math.max(0, Math.sin((nod * 6) + i)) * 0.05 * Math.min(1, nod); });
    cones.forEach((cone, i) => { cone.material.opacity = (talkFloor.holder() === (i ? "R" : "L") && !dancing ? 0.13 : dancing ? 0.012 : 0.03) + 0.012 * Math.sin(t * 2 + i * 2); });
    set.frame(t); ring.scale.setScalar(1 + 0.01 * Math.sin(t * 3));
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i]; b.age += dt; const p = b.points.geometry.getAttribute("position") as THREE.BufferAttribute;
      b.vel.forEach((v, k) => { v.y -= dt * 3; p.setXYZ(k, p.getX(k) + v.x * dt, p.getY(k) + v.y * dt, p.getZ(k) + v.z * dt); }); p.needsUpdate = true;
      (b.points.material as THREE.PointsMaterial).opacity = 1 - b.age / b.life;
      if (b.age >= b.life) { scene.remove(b.points); b.points.geometry.dispose(); bursts.splice(i, 1); }
    }
    composer.render(); frames += 1;
  };
  renderer.setAnimationLoop(frameStep);
  const hiddenTimer = setInterval(() => { if (performance.now() - lastFrameAt > 200) frameStep(); }, 50); // a hidden tab draws no frames

  // ------------------------------------------------------------ her judge seat and the stars
  const sideEl = (side: SideId) => el(`.ar-side.${side}`);
  (["L", "R"] as SideId[]).forEach((side) => { sideEl(side).querySelector("b")!.textContent = actors[side].who.name; sideEl(side).querySelector(".ar-stars")!.innerHTML = "<i>★</i>".repeat(show.starsToWin); });
  el<HTMLButtonElement>(".ar-home").onclick = () => options.onLeave();
  const caption = (who: string, text: string) => { const cap = el(".ar-cap"); cap.textContent = ""; if (!text || !options.captions) return; if (who) { const b = document.createElement("b"); b.textContent = `${who}: `; cap.appendChild(b); } cap.appendChild(document.createTextNode(text)); };
  navigator.mediaDevices?.getUserMedia({ video: { width: 320, height: 320 } })
    .then((stream) => { const cam = el<HTMLVideoElement>(".ar-judge video"); cam.srcObject = stream; cam.style.display = "block"; })
    .catch((error: unknown) => log("judge-camera", `off (${error instanceof Error ? error.name : "blocked"}): showing the smiley`));
  const judge = (question?: string) => {
    nod = 3;
    // The one who answered first reacts to what she tells them; both keep it.
    return judgeAndHear(root, question ? { listen: options.listen, told: (how) => { toldHow = how; },
      heard: async (told) => speak(spokeFirst, await lineFor(spokeFirst, "told", { question, told })) } : undefined);
  };

  // ------------------------------------------------------------ the contract: all a round can do
  const other = (side: SideId): SideId => (side === "L" ? "R" : "L");
  const lineFor = (side: SideId, moment: string, extra: { language?: string; question?: string; told?: string; justSaid?: string; stars?: { mine: number; theirs: number } } = {}) =>
    faceOffLine(options.childId, { companionId: actors[side].who.id, opponentId: actors[other(side)].who.id, moment, ...extra });
  const speak = async (side: SideId, spoken: Line | null) => {
    if (!spoken) return;
    await talkFloor.take(side, async () => {
      const a = actors[side]; caption(a.who.name, spoken.text); play(a, "talking");
      await playLine(spoken, (level) => { a.mouth = level; }); play(a, "idle_stand");
    });
  };
  const api: ArenaApi = {
    sayBoth: async (first, moment: RoundMoment, extra) => {
      caption("", "…"); spokeFirst = first;
      return sayInTurn(first, (side, justSaid) => lineFor(side, moment, { ...extra, ...(justSaid && { justSaid }) }), speak, () => sleep(400));
    },
    act: (side, clip) => { const a = actors[side]; a.happy = 1; play(a, clip); },
    go: (side) => new Promise((resolve) => {
      const button = sideEl(side).querySelector<HTMLButtonElement>(".ar-go")!; button.classList.add("on");
      button.onclick = () => { button.onclick = null; button.classList.remove("on"); resolve(); };
    }),
    dance: (side) => talkFloor.take(side, async () => {
      const a = actors[side], dance = DANCE_FILES.get(a.who.id), seconds = a.actions.dance && dance ? danceSeconds(dance) : 5.5;
      const stopBeat = a.actions.dance && dance ? playDanceBeat(dance) : () => {}, near = (q: number) => { const k = q * q * (3 - 2 * q); camera.position.set(spots[side].x * 0.75 * k, 2.25 - 0.45 * k, 8.2 - 2.6 * k); camera.lookAt(spots[side].x * 0.85 * k, 1.75 - 0.5 * k, 0); };
      log("dance", `start id=${a.who.id} dance=${dance?.id ?? "none"} seconds=${seconds}`);
      dancing = true; a.happy = 1; a.facing = 0; play(a, a.actions.dance ? "dance" : a.who.win);
      try { await tween(0.9, near); await wait(Math.max(0, seconds - 0.9)); nod = 2; burst(spots[side].clone().setY(1.5), a.who.color, 120); play(a, "idle_stand", 0.45); await tween(0.8, (q) => near(1 - q)); } finally { dancing = false; stopBeat(); }
    }),
    race: async () => {
      // The referee is loaded only now, and a race without one is still a race.
      const drawn = refereeFor(options.everyone, [options.left.id, options.right.id]);
      const referee = drawn && await loadDressedBody(drawn, ["idle_stand"]).catch((error: unknown) => { console.warn(` 🎮 [arena] [referee] [not-loaded] id=${drawn.id}`, error); return null; });
      const held = openSwimRace({ root, renderer, bodies: { L: actors.L.body, R: actors.R.body }, referee, sound: livePoolSound() });
      log("swim", `start referee=${referee?.id ?? "none"}`); pool = held;
      try { return await held.done; } finally {
        pool = null; held.close(); if (referee) VRMUtils.deepDispose(referee.vrm.scene);
        raceNote = { cheers: `${held.race.lanes.L.cheers}-${held.race.lanes.R.cheers}`, referee: referee?.id ?? "none" };
      }
    },
    ask: () => talkFloor.take("her", () => askHer(el(".ar-ask"), options.listen, (how) => { askedHow = how; })),
  };

  // ------------------------------------------------------------ the show
  log("show", `start show=${show.id} skin=${skin.id} slots=${show.events.length} left=${options.left.id} right=${options.right.id}`);
  for (const side of ["L", "R"] as SideId[]) { const a = actors[side]; burst(spots[side].clone().setY(1.3), a.who.color, 110); a.happy = 1; play(a, "wave"); await tween(0.6, (q) => a.vrm.scene.scale.setScalar(Math.max(0.001, easeOutBack(q)))); }
  // The big entrance: names on the screen, then fireworks over the crowd while they strike a pose.
  drawScreen("", `${options.left.name}  ⚡  ${options.right.name}`); await fireworks(6); for (const a of [actors.L, actors.R]) play(a, a.who.win); await wait(1.2);
  if (show.opening) {
    options.note("Before it starts, each one speaks for herself.");
    play(actors.L, "defeated");
    await sayInTurn("L", (side, justSaid) => lineFor(side, "opening", { ...(justSaid && { justSaid }) }), speak);
  }
  // Who chooses each round: the show (fixed), her (picture cards), chance (mystery), or the Planner (what it is about).
  const pickCard = (pool: ArenaEvent[]) => new Promise<ArenaEvent>((resolve) => {
    const cards = el(".ar-cards"); cards.textContent = ""; drawScreen("👆", "");
    for (const event of pool) {
      const card = document.createElement("button"), icon = document.createElement("span");
      icon.textContent = event.icon; card.append(icon); card.setAttribute("aria-label", `Pick ${event.name}`);
      if (options.captions) { const name = document.createElement("small"); name.textContent = event.name; card.append(name); }
      card.onclick = () => { cards.classList.remove("on"); resolve(event); }; cards.appendChild(card);
    }
    cards.classList.add("on"); nod = 2;
  });
  const drawMystery = async (pool: ArenaEvent[]) => {
    for (let spin = 0; spin < 9; spin++) { drawScreen(pool[spin % pool.length].icon, ""); await wait(0.12 + spin * 0.035); } // bounded spin (Law 2)
    return pool[Math.floor(Math.random() * pool.length)];
  };
  const stars = await playShow(show, EVENTS, {
    api, judge, pick: { her: pickCard, chance: drawMystery },
    begin: async (event, chosenBy) => {
      log("event", `start id=${event.id} kind=${event.kind} chosenBy=${chosenBy}`); options.step("picked", { stage: skin.id, round: event.id, chosenBy });
      frames = 0; roundFrom = performance.now(); askedHow = toldHow = undefined; raceNote = {};
      options.note(`${event.name}, chosen by ${chosenBy}. (${event.serves})`);
      drawScreen(event.id === show.finale ? `${event.icon}❓` : event.icon, event.name); await wait(1.2);
    },
    ended: (round) => {
      rounds.push(round); caption("", "");
      if (!round.held) log("event", `skipped id=${round.id} reason=could_not_be_held`);
      options.step("round", { id: round.id, chosenBy: round.chosenBy, held: round.held, star: round.star && actors[round.star].who.id, decidedBy: round.decidedBy, seconds: round.seconds, fps: frames / Math.max(1, (performance.now() - roundFrom) / 1000), asked: askedHow, told: toldHow, ...raceNote });
    },
    star: async (winner, now, event, decidedBy) => {
      caption("", ""); sideEl(winner).querySelectorAll(".ar-stars i").forEach((star, index) => star.classList.toggle("on", index < now[winner]));
      api.act(winner, actors[winner].who.win); burst(spots[winner].clone().setY(1.4), 0xffd23f, 120); nod = 2;
      log("event", `done id=${event.id} star=${winner} decidedBy=${decidedBy} stars=${now.L}-${now.R}`);
      await wait(1.6);
    },
    finale: async () => { drawScreen("💛", ""); await fireworks(4); await speak("L", await lineFor("L", "invite")); },
  });
  // A tie is hers to break: she gives one last star.
  if (stars.L === stars.R) { drawScreen("⭐", ""); const last = await judge(); stars[last] += 1; rounds.push({ id: "tie-break", chosenBy: "the show", held: true, star: last, decidedBy: "her", seconds: 0 }); sideEl(last).querySelectorAll(".ar-stars i").forEach((star, index) => star.classList.toggle("on", index < stars[last])); }
  const winner: SideId = stars.L > stars.R ? "L" : "R", loser = other(winner);
  sideEl(winner).classList.add("won"); drawScreen("👑", actors[winner].who.name);
  burst(spots[winner].clone().setY(1.6), 0xffd23f, 200); burst(spots[winner].clone().setY(1.6), 0xffffff, 120);
  options.note(`${actors[winner].who.name} won ${stars[winner]} to ${stars[loser]}.`);
  const result: ShowResult = { stage: skin.id, winner, stars, rounds, seconds: Math.round((performance.now() - showFrom) / 1000) };
  // Their closing words are asked for first: once the verdict is saved, the server says who her companion is anew.
  const closing = show.closing ? await Promise.all([
      lineFor(loser, "lost", { stars: { mine: stars[loser], theirs: stars[winner] } }), lineFor(winner, "won", { stars: { mine: stars[winner], theirs: stars[loser] } })]) : null;
  options.decided(result);
  if (closing) {
    const [lost, won] = closing;
    await speak(loser, lost); play(actors[loser], "wave"); await wait(1.4);
    // She becomes light and goes to be with the other companions for now.
    burst(spots[loser].clone().setY(1.3), actors[loser].who.color, 160);
    await tween(0.6, (q) => actors[loser].vrm.scene.scale.setScalar(Math.max(0.001, 1 - q))); actors[loser].vrm.scene.visible = false;
    actors[winner].happy = 1; await speak(winner, won);
  }
  // The crowning: a gold crown comes down onto the winner while the fireworks go off.
  await crown(winner);
  caption("", ""); await wait(1.2);
  log("show", `done winner=${winner} stars=${stars.L}-${stars.R}`);

  disposed = true; clearInterval(hiddenTimer); renderer.setAnimationLoop(null);
  (el<HTMLVideoElement>(".ar-judge video").srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop());
  set.dispose(); renderer.dispose(); composer.dispose();
  return result;
}
