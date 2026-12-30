import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import type { SideId } from "./contract";
import type { Body } from "./bodies";
import { cheer, cheerReady, newPractice, newRace, POOL_LENGTH, practiceStep, practiceTap, raceStep, type Race } from "./swimRules";
import type { PoolSound } from "./poolSound";

/**
 * The swim race's own place (owner, 2026-12-23): a pool that fills the screen, the two companions themselves swimming,
 * a cheer button for each, and a referee on the side. The rules are in swimRules.ts; this file only shows them.
 * It borrows the two companions from the Arena and hands them back exactly as they were (`close`).
 */
export type SwimRace = { frame(dt: number): void; done: Promise<SideId | null>; race: Race; close(): void };
const SIDES = ["L", "R"] as const, LEN = POOL_LENGTH + 0.75, LANE_Z = { L: -1.25, R: 1.15 }, GEAR = { L: 0xff8a1f, R: 0xff2f92 }, BUTTON = { L: "#ffb547", R: "#ff7ab8" };
const COUNT = [0.9, 1.7, 2.5], GO_AT = 3.3, AFTER_FINISH = 7;
const PRONE = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0)));
const STYLE = `<style>
.ar.racing .ar-side,.ar.racing .ar-judge,.ar.racing .ar-cap{display:none}
.sw button{position:absolute;bottom:3vh;width:21vmin;height:21vmin;border-radius:50%;border:.9vmin solid #fff;padding:0;cursor:pointer;box-shadow:0 1vmin 3vmin rgba(0,0,0,.45);transition:transform .15s,filter .15s;touch-action:manipulation}
.sw button{border:0;padding:1.5vmin;background:conic-gradient(#fff calc(var(--full,1)*360deg),rgba(5,15,40,.55) 0)}
.sw button:not(.wait){animation:ar-bob .8s ease-in-out infinite}.sw button.wait{transform:scale(.84)}.sw button.wait canvas{filter:saturate(.4) brightness(.75)}
.sw button.early{animation:sw-no .25s linear}@keyframes sw-no{25%{transform:scale(.84) translateX(-1.4vmin)}75%{transform:scale(.84) translateX(1.4vmin)}}
.sw-hand{position:absolute;bottom:-2vmin;font-size:15vmin;line-height:1;pointer-events:none;z-index:2;filter:drop-shadow(0 1vmin 1.4vmin rgba(0,0,0,.5));animation:sw-tap .9s ease-in-out infinite}.sw-hand.L{left:calc(4vw + 9vmin)}.sw-hand.R{right:calc(4vw + 3vmin)}
@keyframes sw-tap{0%,100%{transform:translateY(5vmin) scale(1.1)}50%{transform:translateY(0) scale(.92)}}
.sw-fly{position:absolute;font-size:7vmin;line-height:1;pointer-events:none;transform:translate(-50%,-50%)}
.sw button canvas{width:100%;height:100%;border-radius:50%;display:block}.sw button span{position:absolute;right:-3vmin;top:-3vmin;font-size:8vmin}
.sw .L{left:4vw}.sw .R{right:4vw}.sw.over button{display:none}
.sw-bar{position:absolute;top:11.5vmin;left:20vw;right:20vw;height:2.6vmin;border-radius:3vmin;background:rgba(5,15,40,.6);border:.4vmin solid #fff}
.sw-bar canvas{position:absolute;width:8vmin;height:8vmin;margin-left:-4vmin;border-radius:50%;border:.5vmin solid #fff}.sw-bar .L{bottom:2.8vmin}.sw-bar .R{top:2.8vmin}.sw-bar span{position:absolute;right:-7vmin;top:-2vmin;font-size:5vmin}
.sw-lights{position:absolute;left:50%;top:26vh;transform:translateX(-50%);display:flex;gap:2vmin;padding:1.6vmin 2.4vmin;border-radius:3vmin;background:rgba(5,10,25,.8)}
.sw-lights i{width:8vmin;height:8vmin;border-radius:50%;background:#39405a}.sw-lights i.on{background:#ff4d4d;box-shadow:0 0 3vmin #ff4d4d}.sw-lights.go i{background:#4dff88;box-shadow:0 0 3vmin #4dff88}
</style>`;

const rot = (x: number, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const setBone = (body: Body, bone: string, q: THREE.Quaternion) => body.vrm.humanoid?.getNormalizedBoneNode(bone as never)?.quaternion.set(body.v0 ? -q.x : q.x, q.y, body.v0 ? -q.z : q.z, q.w);
/** Points an arm along `to` (her own left is +x, up is +y, her front is +z), with the forearm along `low` when it bends. */
function aim(body: Body, side: "left" | "right", to: THREE.Vector3, low = to): void {
  const rest = new THREE.Vector3(side === "left" ? 1 : -1, 0, 0), upper = new THREE.Quaternion().setFromUnitVectors(rest, to.clone().normalize());
  setBone(body, `${side}UpperArm`, upper);
  setBone(body, `${side}LowerArm`, new THREE.Quaternion().setFromUnitVectors(rest, low.clone().normalize().applyQuaternion(upper.clone().invert())));
}
const boneAt = (vrm: VRM, bone: string) => { const at = new THREE.Vector3(), node = vrm.humanoid?.getRawBoneNode(bone as never); return node ? { node, at: node.getWorldPosition(at) } : null; };

/** Bright swim gear, so each one is seen in the water: her clothes in her lane's colour, and arm bands. Returns the undo. */
function dressForSwimming(body: Body, color: number): () => void {
  const undo: Array<() => void> = [], lane = new THREE.Color(color);
  body.vrm.scene.traverse((object) => {
    const mesh = object as THREE.Mesh; if (!mesh.isMesh) return;
    for (const material of [mesh.material].flat() as Array<THREE.Material & Record<string, unknown>>) {
      if (!/CLOTH/i.test(material.name) || /Accessory/i.test(material.name)) continue;
      const flat = material.color as THREE.Color | undefined, shade = material.shadeColorFactor as THREE.Color | undefined, was = { flat: flat?.clone(), shade: shade?.clone(), map: material.map, shadeMap: material.shadeMultiplyTexture };
      undo.push(() => { if (was.flat) flat?.copy(was.flat); if (was.shade) shade?.copy(was.shade); material.map = was.map; if ("shadeMultiplyTexture" in material) material.shadeMultiplyTexture = was.shadeMap; material.needsUpdate = true; });
      flat?.copy(lane); shade?.copy(lane).multiplyScalar(0.6); material.map = null; if ("shadeMultiplyTexture" in material) material.shadeMultiplyTexture = null; material.needsUpdate = true;
    }
  });
  for (const side of ["left", "right"]) {
    const shoulder = boneAt(body.vrm, `${side}UpperArm`), elbow = boneAt(body.vrm, `${side}LowerArm`); if (!shoulder || !elbow) continue;
    const along = elbow.at.clone().sub(shoulder.at), size = along.length(), band = new THREE.Mesh(new THREE.TorusGeometry(size * 0.2, size * 0.13, 12, 24), new THREE.MeshStandardMaterial({ color: 0xffe14d, roughness: 0.35 }));
    band.position.copy(shoulder.at).addScaledVector(along, 0.62); band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), along.normalize());
    shoulder.node.attach(band); undo.push(() => { band.removeFromParent(); band.geometry.dispose(); (band.material as THREE.Material).dispose(); });
  }
  return () => undo.forEach((step) => step());
}

/** Puts a body in a group with her hips (or feet) at the group's origin, in her rest pose. Returns how to undo it all. */
export function borrow(body: Body, scene: THREE.Scene, origin: "hips" | "feet") {
  const { vrm } = body, root = vrm.scene, parent = root.parent, was = { p: root.position.clone(), turn: root.rotation.clone(), s: root.scale.clone(), visible: root.visible };
  const bones = Object.keys(vrm.humanoid?.humanBones ?? {}).flatMap((name) => { const node = vrm.humanoid?.getNormalizedBoneNode(name as never); return node ? [{ node, p: node.position.clone(), q: node.quaternion.clone() }] : []; });
  const group = new THREE.Group(); scene.add(group); group.add(root); root.visible = true;
  root.position.set(0, 0, 0); root.scale.setScalar(1); root.rotation.set(0, body.v0 ? Math.PI : 0, 0);
  vrm.humanoid?.resetNormalizedPose(); vrm.humanoid?.update(); group.updateMatrixWorld(true);
  const hips = boneAt(vrm, "hips")?.at.y ?? 0.9; if (origin === "hips") root.position.y = -hips;
  group.updateMatrixWorld(true); vrm.springBoneManager?.reset();
  return { group, hips, scale: hips / 0.9, giveBack: () => { root.position.copy(was.p); root.rotation.copy(was.turn); root.scale.copy(was.s); root.visible = was.visible; bones.forEach(({ node, p, q }) => { node.position.copy(p); node.quaternion.copy(q); }); if (parent) parent.add(root); else root.removeFromParent(); vrm.springBoneManager?.reset(); } };
}

/** Her own movements while she is not swimming. `play` keeps repeating one; `stop` leaves her free for the stroke. */
function mover({ vrm, clips }: Body) {
  const mixer = new THREE.AnimationMixer(vrm.scene); let now: THREE.AnimationAction | null = null, name = "";
  return {
    play(next: string) { if (next === name) return; name = next; const clip = clips[next] ?? clips.idle_stand; if (!clip) return; const action = mixer.clipAction(clip).reset().setLoop(THREE.LoopRepeat, Infinity).play(); if (now && now !== action) now.crossFadeTo(action, 0.25, false); now = action; },
    stop() { if (!name) return; mixer.stopAllAction(); now = null; name = ""; },
    step: (dt: number) => { mixer.update(dt); },
    end() { mixer.stopAllAction(); mixer.uncacheRoot(vrm.scene); },
  };
}

const WAVE = "float h(vec2 p){return .045*sin(p.x*1.7+t*1.6)+.03*sin(p.y*3.1-t*1.9+p.x)+.02*sin(p.x*4.3+p.y*2.2+t*2.7);}";
const waveAt = (x: number, z: number, t: number) => 0.045 * Math.sin(x * 1.7 + t * 1.6) + 0.03 * Math.sin(z * 3.1 - t * 1.9 + x) + 0.02 * Math.sin(x * 4.3 + z * 2.2 + t * 2.7);
const waterMaterial = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, a: { value: new THREE.Vector2() }, b: { value: new THREE.Vector2() }, foam: { value: 0 } },
  vertexShader: `uniform float t;varying vec3 w;${WAVE}void main(){w=(modelMatrix*vec4(position,1.)).xyz;w.y+=h(w.xz);gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
  fragmentShader: `uniform float t,foam;uniform vec2 a,b;varying vec3 w;${WAVE}
  float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec4 r=fract(sin(vec4(dot(i,vec2(127,311)),dot(i+vec2(1,0),vec2(127,311)),dot(i+vec2(0,1),vec2(127,311)),dot(i+1.,vec2(127,311))))*43758.5);return mix(mix(r.x,r.y,f.x),mix(r.z,r.w,f.x),f.y);}
  float wake(vec2 s){vec2 d=w.xz-s;float back=-d.x;if(back<-1.1||back>6.)return 0.;float sp=.26+max(0.,back)*.1;float e=smoothstep(sp+.22,sp,abs(d.y))*(1.-smoothstep(1.,6.,back))*smoothstep(-1.1,-.3,back);return e*smoothstep(.34,.72,n(w.xz*7.-vec2(t*2.,0.))*.65+n(w.xz*17.)*.35);}
  void main(){vec2 p=w.xz;float e=.03;vec3 N=normalize(vec3(h(p)-h(p+vec2(e,0)),e*.7,h(p)-h(p+vec2(0,e))));vec3 V=normalize(cameraPosition-w);float f=pow(1.-max(dot(N,V),0.),3.);
  vec2 c=p*1.5;c+=vec2(n(c+t*.5),n(c.yx-t*.4))*1.2;float ca=pow(1.-abs(2.*n(c*1.3)-1.),7.);vec3 col=mix(vec3(.02,.42,.78),vec3(.25,.82,.95),.35+h(p)*4.)+ca*vec3(.35,.5,.5);col=mix(col,vec3(.62,.5,.95),f*.6);
  col+=pow(max(dot(reflect(-normalize(vec3(-4,9,7)),N),V),0.),70.)*.8;float m=clamp(wake(a)+wake(b),0.,1.)*foam;gl_FragColor=vec4(mix(col,vec3(1),m*.92),mix(.66+f*.25,1.,m));}` });

export function openSwimRace(host: { root: HTMLElement; renderer: THREE.WebGLRenderer; bodies: Record<SideId, Body>; referee: Body | null; sound: PoolSound }): SwimRace {
  const { root, renderer, bodies, referee, sound } = host, race = newRace(), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.1, 90), dummy = new THREE.Object3D();
  scene.background = new THREE.Color(0x120a35); scene.fog = new THREE.Fog(0x1a0f4a, 16, 46);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a7bd0, 1.5)); const sun = new THREE.DirectionalLight(0xfff2dd, 1.7); sun.position.set(-4, 9, 7); scene.add(sun);

  // ------------------------------------------------------------ the pool
  const put = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); scene.add(mesh); return mesh; };
  const solid = (color: number, glow = 0) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: glow, roughness: 0.5 }), tones = [0x7b5cff, 0xff6fb5, 0x4fc3f7, 0xffc15a, 0x6fdc8c], stone = solid(0xf4ead8);
  put(new THREE.BoxGeometry(LEN + 8, 0.1, 5.4), solid(0x1c8fd6), LEN / 2, -1.5, -0.05);
  for (const side of SIDES) put(new THREE.BoxGeometry(LEN, 0.02, 0.22), solid(0x0b3f86), LEN / 2, -1.43, LANE_Z[side]);
  put(new THREE.BoxGeometry(LEN + 16, 0.5, 2.2), stone, LEN / 2, 0, -3.95); put(new THREE.BoxGeometry(LEN + 16, 0.08, 0.16), solid(0xff3fae, 1.2), LEN / 2, 0.28, -2.9);
  put(new THREE.BoxGeometry(0.5, 2.1, 5.6), stone, LEN + 0.95, -0.6, 0); put(new THREE.BoxGeometry(0.5, 2.1, 5.6), stone, -1.2, -0.6, 0);
  for (let row = 0; row < 4; row++) put(new THREE.BoxGeometry(LEN + 18, 0.5, 1), solid(0x2b1a66), LEN / 2, 0.3 + row * 0.55, -5.4 - row);
  for (let i = 0; i < 24; i++) put(new THREE.SphereGeometry(0.1, 10, 8), solid(tones[i % 5], 1.6), i * 1.5 - 5, 4.3 + Math.sin(i * 1.05) * 0.25, -6);
  const checks = document.createElement("canvas"); checks.width = 512; checks.height = 64; const g = checks.getContext("2d");
  if (g) for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? "#111" : "#fff"; g.fillRect(x * 32, y * 32, 32, 32); }
  // The banner hangs from the far side only: nothing stands between her and the finish.
  put(new THREE.BoxGeometry(0.15, 0.62, 5.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(checks) }), LEN + 0.7, 2.75, 0); put(new THREE.CylinderGeometry(0.09, 0.09, 3, 12), solid(0xffd23f, 0.3), LEN + 0.7, 1.4, -2.85);
  const float = new THREE.CylinderGeometry(0.085, 0.085, 0.15, 14).rotateZ(Math.PI / 2), FLOATS = 146;
  const ropes = [-2.55, -0.05, 2.45].map((z) => { const rope = new THREE.InstancedMesh(float, new THREE.MeshStandardMaterial({ roughness: 0.35 }), FLOATS); for (let i = 0; i < FLOATS; i++) rope.setColorAt(i, new THREE.Color(Math.floor(i / 5) % 2 ? 0xffffff : 0xff4d6d)); rope.frustumCulled = false; scene.add(rope); return { rope, z }; });
  const crowd = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.24, 0.5, 4, 10), new THREE.MeshStandardMaterial({ roughness: 0.8 }), 160); crowd.frustumCulled = false; scene.add(crowd);
  for (let i = 0; i < 160; i++) crowd.setColorAt(i, new THREE.Color(tones[(i * 7) % 5]).multiplyScalar(0.7));
  const water = waterMaterial(); put(new THREE.PlaneGeometry(LEN + 2, 5.35, 260, 50).rotateX(-Math.PI / 2), water, LEN / 2 - 0.2, 0, 0).renderOrder = 2;
  const DROPS = 900, at = new Float32Array(DROPS * 3).fill(-9), going = new Float32Array(DROPS * 3), dropShape = new THREE.BufferGeometry(); let nextDrop = 0; dropShape.setAttribute("position", new THREE.BufferAttribute(at, 3));
  const round = document.createElement("canvas"); round.width = round.height = 32; const r = round.getContext("2d"); if (r) { r.fillStyle = "#fff"; r.arc(16, 16, 14, 0, 7); r.fill(); }
  const drops = new THREE.Points(dropShape, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(round), color: 0xeafaff, size: 0.075, transparent: true, opacity: 0.9, depthWrite: false })); drops.frustumCulled = false; drops.renderOrder = 3; scene.add(drops);
  const splash = (x: number, y: number, z: number, count: number, up: number) => { for (let i = 0; i < count; i++) { const k = (nextDrop++ % DROPS) * 3; at.set([x, y, z], k); going.set([(Math.random() - 0.35) * 1.8, up * (0.4 + Math.random()), (Math.random() - 0.5) * 1.8], k); } };

  // ------------------------------------------------------------ the swimmers and the referee
  const swimmers = Object.fromEntries(SIDES.map((side, i) => {
    const held = borrow(bodies[side], scene, "hips"), undress = dressForSwimming(bodies[side], GEAR[side]);
    return [side, { body: bodies[side], ...held, undress, moves: mover(bodies[side]), stroke: i * 2.2, standing: 1, touched: false, leap: 0 }];
  })) as Record<SideId, ReturnType<typeof borrow> & { body: Body; undress(): void; moves: ReturnType<typeof mover>; stroke: number; standing: number; touched: boolean; leap: number }>;
  const judge = referee ? { body: referee, ...borrow(referee, scene, "feet"), moves: mover(referee), up: { left: 0, right: 0 } } : null, flags: Partial<Record<"left" | "right", THREE.MeshStandardMaterial>> = {};
  if (judge) {
    // A referee's black cap, and a flag in each hand that takes the winner's colour.
    const head = boneAt(judge.body.vrm, "head"), top = new THREE.Box3().setFromObject(judge.body.vrm.scene).max.y;
    if (head) {
      const cap = new THREE.Group(), size = judge.scale, black = solid(0x15151d); cap.add(new THREE.Mesh(new THREE.CylinderGeometry(0.1 * size, 0.125 * size, 0.085 * size, 24), black));
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * size, 0.13 * size, 0.014 * size, 24, 1, false, -Math.PI / 2, Math.PI), black); brim.position.set(0, -0.036 * size, 0.06 * size); cap.add(brim);
      const badge = new THREE.Mesh(new THREE.SphereGeometry(0.022 * size, 12, 8), solid(0xffd23f, 0.6)); badge.position.set(0, 0.005, 0.115 * size); cap.add(badge);
      cap.position.set(head.at.x, head.at.y + Math.min(0.9, Math.max(0.16, top - head.at.y)) * 0.95, head.at.z); head.node.attach(cap);
    }
    for (const side of ["left", "right"] as const) {
      const hand = boneAt(judge.body.vrm, `${side}Hand`); if (!hand) continue;
      const out = side === "left" ? 1 : -1, cloth = solid(0xffffff, 0.35), flag = new THREE.Group(); cloth.side = THREE.DoubleSide; flags[side] = cloth;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.62, 8).rotateZ(Math.PI / 2), solid(0xdedede)); pole.position.x = out * 0.28; flag.add(pole);
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.4), cloth); sheet.position.set(out * 0.42, 0.2, 0); flag.add(sheet);
      flag.position.copy(hand.at); flag.position.x += out * 0.06; hand.node.attach(flag);
    }
    judge.group.position.set(1.7, 0.25, -3.25);
  }
  // The winner is lifted out of the water on a golden raft, so all of her is seen celebrating.
  const raft = new THREE.Group(); raft.add(new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.72, 0.16, 48), solid(0xffd23f, 0.35))); const rim = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.07, 12, 48).rotateX(Math.PI / 2), solid(0xffffff, 0.5)); rim.position.y = 0.06; raft.add(rim); raft.position.y = -3; scene.add(raft);
  function swim(side: SideId, t: number, dt: number): void {
    const s = swimmers[side], { body } = s, lane = race.lanes[side], z = LANE_Z[side], y = waveAt(lane.x, z, t), won = race.winner === side || (race.over && !race.winner);
    if (lane.x >= POOL_LENGTH && !s.touched) { s.touched = true; splash(lane.x + 1, 0.1, z, 70, 3); sound.cue("splash"); sound.cue("touch"); }
    const swimming = clock >= GO_AT && !s.touched; s.standing += ((swimming ? 0 : 1) - s.standing) * Math.min(1, dt * (swimming ? 7 : 4.5));
    if (!swimming) { // standing: waiting for the start, or done
      const lifted = s.touched && race.winner === side ? s.standing : 0; s.leap = Math.max(0, s.leap - dt * 1.6);
      s.moves.play(lifted ? s.body.win ?? "idle_stand" : s.touched || s.leap > 0 ? "wave" : "idle_stand"); s.moves.step(dt);
      const x = lane.x - (s.touched ? 0.5 * s.standing : 0), inWater = y - 0.1 * s.scale * s.standing + Math.sin(s.leap * Math.PI) * 0.55;
      s.group.quaternion.slerpQuaternions(PRONE, new THREE.Quaternion(), s.standing); s.group.position.set(x, inWater + (0.16 + y + s.hips - inWater) * lifted, z);
      if (race.winner === side && s.touched) raft.position.set(x, y + 0.08 - 1.6 * (1 - s.standing), z);
      body.vrm.expressionManager?.setValue("happy", won || s.leap > 0 ? 0.9 : 0.35); body.vrm.update(dt); return;
    }
    s.moves.stop();
    const before = s.stroke; s.stroke += dt * (4.2 + lane.boost * 3); const th0 = s.stroke;
    s.group.quaternion.copy(PRONE).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(th0) * 0.42)).slerp(new THREE.Quaternion(), s.standing > 0.02 ? s.standing : 0); s.group.position.set(lane.x, y - 0.02, z);
    for (const [arm, out, off] of [["left", 1, 0], ["right", -1, Math.PI]] as const) {
      const th = th0 + off, back = Math.max(0, -Math.sin(th)), to = new THREE.Vector3(out * (0.16 + back * 0.4), Math.cos(th), Math.sin(th)).normalize();
      aim(body, arm, to, to.clone().add(new THREE.Vector3(0, 0.9 * back, 0.55 * back)));
      if (Math.floor((before + off) / (2 * Math.PI)) !== Math.floor(th / (2 * Math.PI))) { splash(lane.x + 1.15 * s.scale, y + 0.05, z - out * 0.2, 26, 1.7); sound.cue("stroke"); } // the hand goes in
      const kick = Math.sin(th0 * 3 + off) * 0.3; setBone(body, `${arm}UpperLeg`, rot(kick)); setBone(body, `${arm}LowerLeg`, rot(Math.max(0, -kick) * 0.9 + 0.08)); setBone(body, `${arm}Foot`, rot(0.9));
    }
    setBone(body, "neck", rot(-0.42)); setBone(body, "head", rot(-0.62, -0.75 * Math.max(0, Math.sin(th0)) - 0.25));
    if (Math.random() < dt * 40) splash(lane.x - 0.85 * s.scale, y + 0.04, z + (Math.random() - 0.5) * 0.3, 4 + Math.round(lane.boost * 9), 1.5 + lane.boost * 1.6);
    body.vrm.expressionManager?.setValue("happy", 0.4 + lane.boost * 0.5); body.vrm.update(dt);
  }
  function officiate(t: number, dt: number): void {
    if (!judge) return;
    if (Math.max(race.lanes.L.x, race.lanes.R.x) > POOL_LENGTH / 2) judge.group.position.x = LEN - 3.3; // off screen by then: she is at the finish when they get there
    // One arm up before the start, down on "go"; at the end the winner's flag, or both when it is too close to call.
    const winner = race.over ? race.winner : null, both = race.over && !winner, want = { left: both || Boolean(winner) ? 1 : 0, right: both || (clock > 0.3 && clock < GO_AT) ? 1 : 0 };
    flags.left?.color.setHex(winner ? GEAR[winner] : race.over ? GEAR.L : 0xffffff); flags.left?.emissive.copy(flags.left.color); flags.right?.color.setHex(both ? GEAR.R : 0xffffff); flags.right?.emissive.copy(flags.right.color);
    judge.moves.play("idle_stand"); judge.moves.step(dt);
    for (const arm of ["left", "right"] as const) {
      judge.up[arm] += (want[arm] - judge.up[arm]) * Math.min(1, dt * 9); const out = arm === "left" ? 1 : -1, q = judge.up[arm], angle = -1.25 + q * 2.6 + (q > 0.6 && race.over ? Math.sin(t * 7) * 0.12 : 0);
      aim(judge.body, arm, new THREE.Vector3(out * Math.max(0.12, Math.cos(angle)), Math.sin(angle), 0.12));
    }
    judge.body.vrm.expressionManager?.setValue("happy", race.over ? 0.8 : 0.3); judge.body.vrm.update(dt);
  }

  // ------------------------------------------------------------ her buttons: a face, never a name
  const hud = document.createElement("div"); hud.className = "sw"; hud.innerHTML = `${STYLE}<div class="sw-bar"><span>🏁</span></div><div class="sw-lights"><i></i><i></i><i></i></div>`;
  const faces = {} as Record<SideId, HTMLCanvasElement>, buttons = {} as Record<SideId, HTMLButtonElement>, bar = hud.querySelector<HTMLElement>(".sw-bar")!, lights = hud.querySelector<HTMLElement>(".sw-lights")!;
  const portrait = (side: SideId): HTMLCanvasElement => {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 220; const s = swimmers[side], sky = scene.background, fog = scene.fog;
    s.group.position.set(0, 60, 0); s.group.updateMatrixWorld(true); s.body.vrm.update(0); const head = boneAt(s.body.vrm, "head")?.at ?? new THREE.Vector3(0, 60.5, 0);
    // Framed by how far her own head reaches above its joint, so a small face and a very big one both fill the circle.
    const reach = Math.min(0.9, Math.max(0.2, new THREE.Box3().setFromObject(s.body.vrm.scene).max.y - head.y)), eye = head.y + reach * 0.36;
    camera.position.set(head.x, eye, head.z + reach * 2.5 + 0.12); camera.lookAt(head.x, eye, head.z); camera.aspect = renderer.domElement.width / Math.max(1, renderer.domElement.height); camera.updateProjectionMatrix();
    scene.background = new THREE.Color(BUTTON[side]); scene.fog = null; renderer.render(scene, camera); scene.background = sky; scene.fog = fog; s.group.position.set(0, -60, 0); // out of the other one's picture
    const size = Math.min(renderer.domElement.width, renderer.domElement.height);
    canvas.getContext("2d")?.drawImage(renderer.domElement, (renderer.domElement.width - size) / 2, (renderer.domElement.height - size) / 2, size, size, 0, 0, 220, 220);
    return canvas;
  };
  // Her cheer flies from the button to the one she cheered for: that is how the two are seen to belong together.
  const fly = (side: SideId) => {
    const from = buttons[side].getBoundingClientRect(), box = root.getBoundingClientRect(), to = new THREE.Vector3(race.lanes[side].x, 0.35, LANE_Z[side]).project(camera);
    const x0 = from.left - box.left + from.width / 2, y0 = from.top - box.top + from.height / 2, x1 = ((to.x + 1) / 2) * box.width, y1 = ((1 - to.y) / 2) * box.height;
    ["⭐", "💛", "⭐"].forEach((sign, i) => {
      const star = document.createElement("span"); star.className = "sw-fly"; star.textContent = sign; star.style.left = `${x0}px`; star.style.top = `${y0}px`; hud.append(star);
      const gone = () => star.remove(); if (!star.animate) { gone(); return; }
      const trip = star.animate([{ transform: "translate(-50%,-50%) scale(.6)" }, { transform: `translate(calc(-50% + ${x1 - x0}px),calc(-50% + ${y1 - y0}px)) scale(1.1)` }], { duration: 420, delay: i * 70, easing: "cubic-bezier(.3,.1,.5,1)", fill: "both" });
      trip.onfinish = gone; trip.oncancel = gone;
    });
  };
  const practice = newPractice(), hand = document.createElement("div"); hand.className = "sw-hand L"; hand.textContent = "👆"; hud.append(hand);
  for (const side of SIDES) {
    const face = portrait(side), small = document.createElement("canvas"); small.width = small.height = 220; small.getContext("2d")?.drawImage(face, 0, 0); small.className = side; faces[side] = small; bar.append(small);
    const button = document.createElement("button"), horn = document.createElement("span"); horn.textContent = "📣"; button.className = `${side} wait`; button.setAttribute("aria-label", side === "L" ? "Cheer for the left one" : "Cheer for the right one"); button.append(face, horn);
    button.onpointerdown = () => {
      const trying = practice.pointsAt !== null;
      if (trying) { practiceTap(practice, side); swimmers[side].leap = 1; }
      else if (clock < GO_AT || !cheer(race, side)) { button.classList.remove("early"); void button.offsetWidth; button.classList.add("early"); return; } // not yet: it shakes its head
      sound.cue("cheer"); sound.cue("burst"); splash(race.lanes[side].x - (trying ? 0 : 0.9), 0.1, LANE_Z[side], 40, 2.4); fly(side);
    };
    buttons[side] = button; hud.append(button);
  }
  lights.style.visibility = "hidden";
  for (const side of SIDES) { const s = swimmers[side]; s.group.quaternion.identity(); s.group.position.set(0, -0.1 * s.scale, LANE_Z[side]); } // at the start, with her hair at rest
  scene.updateMatrixWorld(true); for (const one of [swimmers.L, swimmers.R, judge]) one?.body.vrm.springBoneManager?.reset();
  root.append(hud); root.classList.add("racing");

  // ------------------------------------------------------------ each frame
  let pointing: SideId | null = "L", tide = 0, clock = 0, overFor = 0, lit = 0, beat = 0, looking = 1.2, finish = 0, whistled = false, settle: (winner: SideId | null) => void = () => {};
  const done = new Promise<SideId | null>((resolve) => { settle = resolve; });
  const draw = () => {
    const t = tide, canvas = renderer.domElement, aspect = canvas.width / Math.max(1, canvas.height); if (Math.abs(camera.aspect - aspect) > 1e-3) { camera.aspect = aspect; camera.updateProjectionMatrix(); }
    for (const { rope, z } of ropes) { for (let i = 0; i < FLOATS; i++) { const x = i * 0.175 - 0.7; dummy.position.set(x, waveAt(x, z, t) + 0.02, z); dummy.updateMatrix(); rope.setMatrixAt(i, dummy.matrix); } rope.instanceMatrix.needsUpdate = true; }
    const lively = race.over ? 0.3 : 0.12 + 0.12 * (Math.max(race.lanes.L.x, race.lanes.R.x) / POOL_LENGTH);
    for (let i = 0; i < 160; i++) { const row = Math.floor(i / 40); dummy.position.set((i % 40) * 0.98 - 7 + (row % 2) * 0.4, 1 + row * 0.55 + Math.abs(Math.sin(t * 4 + i * 1.7)) * lively, -5.4 - row); dummy.updateMatrix(); crowd.setMatrixAt(i, dummy.matrix); } crowd.instanceMatrix.needsUpdate = true;
    camera.position.set(looking + 2.5 * (1 - finish), 1.75 - 0.35 * finish, 4.5 + 1.4 * finish); camera.lookAt(looking + 0.05, 0.3 + 0.45 * finish, -0.4);
    water.uniforms.t.value = t; water.uniforms.foam.value = Math.min(1, Math.max(0, clock - GO_AT)); water.uniforms.a.value.set(race.lanes.L.x, LANE_Z.L); water.uniforms.b.value.set(race.lanes.R.x, LANE_Z.R);
    for (const side of SIDES) { faces[side].style.left = `${(race.lanes[side].x / POOL_LENGTH) * 100}%`; const full = practice.pointsAt ? (practice.pointsAt === side ? 1 : 0) : clock < GO_AT ? 0 : cheerReady(race.lanes[side]); buttons[side].classList.toggle("wait", full < 1); buttons[side].style.setProperty("--full", String(full)); }
    renderer.render(scene, camera);
  };
  const frame = (dt: number) => {
    tide += dt; practiceStep(practice, dt);
    if (practice.pointsAt !== pointing) { pointing = practice.pointsAt; hand.className = `sw-hand ${practice.pointsAt ?? ""}`; if (!practice.pointsAt) { hand.remove(); lights.style.visibility = "visible"; } }
    if (!practice.pointsAt) clock += dt; // the start lights wait until she has tried both
    const t = clock;
    while (lit < COUNT.length && t >= COUNT[lit]) { lights.children[lit].classList.add("on"); sound.cue("ready"); lit += 1; }
    if (t >= GO_AT) {
      if (!whistled) { whistled = true; lights.classList.add("go"); sound.cue("go"); for (const side of SIDES) splash(0.6, 0.1, LANE_Z[side], 60, 2.6); sound.cue("splash"); }
      if (t > GO_AT + 0.8) lights.style.display = "none";
      const wasOver = race.over; raceStep(race, dt);
      const lead = Math.max(race.lanes.L.x, race.lanes.R.x) / POOL_LENGTH;
      beat -= dt; if (!race.over && beat <= 0) { sound.cue("drum"); beat = 0.62 - 0.3 * lead; } // the drum quickens toward the wall
      if (race.over && !wasOver) { hud.classList.add("over"); sound.roar(); sound.cue("whistle"); console.log(` 🎮 [arena] [swim] finish winner=${race.winner ?? "too_close"} cheers=${race.lanes.L.cheers}-${race.lanes.R.cheers} seconds=${race.seconds.toFixed(1)}`); }
      if (race.over) { overFor += dt; if (overFor > AFTER_FINISH) settle(race.winner); }
    }
    const middle = Math.max(1.0, Math.min(LEN - 1.8, (race.lanes.L.x + race.lanes.R.x) / 2 + 0.3)); looking += ((race.over ? LEN - 1.9 : middle) - looking) * Math.min(1, dt * 5); finish += ((race.over ? 1 : 0) - finish) * Math.min(1, dt * 3);
    for (const side of SIDES) swim(side, tide, dt); officiate(tide, dt);
    for (let k = 0; k < DROPS * 3; k += 3) { if (at[k + 1] < -0.1) { at[k + 1] = -9; continue; } going[k + 1] -= dt * 6; at[k] += going[k] * dt; at[k + 1] += going[k + 1] * dt; at[k + 2] += going[k + 2] * dt; } dropShape.attributes.position.needsUpdate = true;
    draw();
  };
  const close = () => {
    sound.stop(); hud.remove(); root.classList.remove("racing"); judge?.moves.end(); for (const side of SIDES) { swimmers[side].moves.end(); swimmers[side].undress(); swimmers[side].giveBack(); } judge?.group.removeFromParent();
    scene.traverse((object) => { const mesh = object as THREE.Mesh; if (!mesh.isMesh && !(object as THREE.Points).isPoints) return; mesh.geometry.dispose(); for (const material of [mesh.material].flat()) { (material as THREE.MeshBasicMaterial).map?.dispose(); material.dispose(); } });
  };
  return { frame, done, race, close };
}
