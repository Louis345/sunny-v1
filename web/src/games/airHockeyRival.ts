/**
 * Her companion at the far end of the table. Her usual standing movement runs underneath; on top of it her back leans,
 * her right hand holds the paddle wherever it goes, her left hand rests on the rail, and her head and eyes follow the puck.
 */
import * as THREE from "three";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";
import { loadDressedBody } from "../components/arena/bodies";
import type { planCompanionLook } from "../lib/dressCompanion";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
/** What she does when she lets go of the paddle. All made here from her own arms and back, so she always faces the child. */
export type Act = "cheer" | "oops" | "droop" | "clap" | "wave";
const FINGERS = ["Index", "Middle", "Ring", "Little"], JOINTS = ["Proximal", "Intermediate", "Distal"];
export type Rival = Awaited<ReturnType<typeof seatRival>>;

/** Loads her and stands her behind the table's far edge (`edge`, the z of its outside), `top` metres high. */
export async function seatRival(who: Parameters<typeof planCompanionLook>[0], scene: THREE.Scene, edge: number, top: number) {
  const body = await loadDressedBody({ id: who.companionId, body: who.vrmUrl, wearing: who.wearing }, ["idle_stand"], "air-hockey"), vrm = body.vrm, bone = (n: string) => vrm.humanoid.getNormalizedBoneNode(n as VRMHumanBoneName), root = vrm.scene;
  const front = V(0, 0, body.v0 ? -1 : 1), side = V().crossVectors(UP, front); root.rotation.y = body.v0 ? Math.PI : 0; scene.add(root);
  const mixer = new THREE.AnimationMixer(root); if (body.clips.idle_stand) mixer.clipAction(body.clips.idle_stand).play(); mixer.update(0.5); vrm.update(0);
  // the same height for every companion, and as close to the table as her clothes allow
  root.updateMatrixWorld(true); const head = vrm.humanoid.getRawBoneNode("head")!.getWorldPosition(V()).y; root.scale.setScalar(1.53 / head); root.updateMatrixWorld(true);
  let belly = 0.1; const p = V(); root.traverse((o) => { const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; for (let i = 0; i < m.geometry.attributes.position.count; i += 3) { m.getVertexPosition(i, p).applyMatrix4(m.matrixWorld); if (p.y > top - 0.12 && p.y < top + 0.02 && Math.abs(p.x) < 0.2) belly = Math.max(belly, p.z); } });
  const stand = edge - Math.min(belly, 0.3) - 0.01; root.position.set(0, 0, stand);
  console.log(` 🎮 [air-hockey] [companion] [standing] who=${who.companionId} z=${stand.toFixed(2)} clothes=${belly.toFixed(2)}`);
  const eye = new THREE.Object3D(); scene.add(eye); if (vrm.lookAt) vrm.lookAt.target = eye;

  // ---------- arms ----------
  const inv = new THREE.Quaternion(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m = new THREE.Matrix4(), m2 = new THREE.Matrix4();
  const basis = (out: THREE.Matrix4, a: THREE.Vector3, b: THREE.Vector3) => out.makeBasis(a, b, V().crossVectors(a, b));
  const where = (n: THREE.Object3D) => root.worldToLocal(n.getWorldPosition(V()));
  /** Turns a bone so that its resting directions (a, b) point along (toA, toB), both in her own space. */
  const point = (n: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, toA: THREE.Vector3, toB: THREE.Vector3, w: number) => {
    q.setFromRotationMatrix(basis(m, toA, toB).multiply(basis(m2, a, b).transpose())); n.parent!.getWorldQuaternion(q2).premultiply(inv).invert(); n.quaternion.slerp(q2.multiply(q), w); n.updateMatrixWorld(true);
  };
  const across = (v: THREE.Vector3, d: THREE.Vector3) => v.clone().addScaledVector(d, -v.dot(d)).normalize();
  function arm(which: "left" | "right", wristAt: THREE.Vector3, handWay: THREE.Vector3, palmWay: THREE.Vector3, curl: number, w: number) {
    const U = bone(`${which}UpperArm`), F = bone(`${which}LowerArm`), H = bone(`${which}Hand`); if (!U || !F || !H || w < 0.001) return 0;
    root.getWorldQuaternion(inv).invert(); const rest = F.position.clone().normalize(), a = F.position.length(), b = H.position.length(), s = where(U), t = root.worldToLocal(wristAt.clone()), d = t.clone().sub(s), far = d.length(), r = THREE.MathUtils.clamp(far, Math.abs(a - b) + 0.01, (a + b) * 0.995); d.normalize();
    const out = which === "left" ? 1 : -1, pole = across(side.clone().multiplyScalar(out * 0.75).addScaledVector(UP, -0.8).addScaledVector(front, -0.35), d), k = (a * a + r * r - b * b) / (2 * a * r);
    const elbow = s.clone().addScaledVector(d, a * k).addScaledVector(pole, a * Math.sqrt(Math.max(0, 1 - k * k))), wrist = s.clone().addScaledVector(d, r), upper = elbow.clone().sub(s).normalize(), fore = wrist.sub(elbow).normalize();
    point(U, rest, front, upper, across(fore, upper), w); point(F, rest, front, fore, across(upper.clone().negate(), fore), w);
    const way = handWay.clone().transformDirection(m.copy(root.matrixWorld).invert()).normalize(), palm = across(palmWay.clone().transformDirection(m.copy(root.matrixWorld).invert()), way); point(H, rest, UP.clone().negate(), way, palm, w);
    const bend = V().crossVectors(rest, UP.clone().negate()).normalize(); for (const f of FINGERS) JOINTS.forEach((j, i) => { const n = bone(which + f + j); if (n) n.quaternion.slerp(q.setFromAxisAngle(bend, curl * [0.75, 1, 0.6][i]), w); });
    const thumb = bone(`${which}ThumbProximal`); if (thumb) thumb.quaternion.slerp(q.setFromAxisAngle(UP, -out * (body.v0 ? -1 : 1) * 0.25 * curl), w);
    return Math.max(0, far - r) * root.scale.x; // how far short of the paddle she falls
  }

  let talking = false, grip = 0, holding = true, mood = "relaxed", moodK = 0.4, moodTill = 0, act: Act = "wave", actAt = 0, actK = 0, nod = 0, sway = 0, bodyX = 0, lean = 0.3, stretch = 0, twist = 0, short = 0, clock = 0, blink = 2; const gaze = V(0, top, 0);
  const spine = ["spine", "chest", "upperChest"].map(bone).filter((b): b is THREE.Object3D => Boolean(b)), moving = vrm.humanoid ? ["hips", "spine", "chest", "upperChest", "neck", "head", ...["left", "right"].flatMap((s) => ["UpperArm", "LowerArm", "Hand", "ThumbProximal", ...FINGERS.flatMap((f) => JOINTS.map((j) => f + j))].map((n) => s + n))].map(bone).filter((b): b is THREE.Object3D => Boolean(b)) : [];
  /** Head up from the bent back, turned to the puck. */
  function turnHead() {
    const H = bone("head"), N = bone("neck"); if (!H || !N) return; root.getWorldQuaternion(inv).invert(); const to = root.worldToLocal(gaze.clone()).sub(where(H)), yaw = THREE.MathUtils.clamp(Math.atan2(to.dot(side), to.dot(front)), -0.8, 0.8) * 0.9 + sway, dip = nod + THREE.MathUtils.clamp(Math.atan2(-to.y, Math.hypot(to.dot(side), to.dot(front))), -0.3, 0.9) * 0.55, want = new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(new THREE.Quaternion().setFromAxisAngle(side, dip));
    for (const [n, share] of [[N, 0.5], [H, 1]] as const) { n.parent!.getWorldQuaternion(q2).premultiply(inv); const chest = share < 1 ? q2.clone().slerp(want, share) : want; n.quaternion.slerp(q2.invert().multiply(chest), 0.25 + 0.75 * grip); n.updateMatrixWorld(true); }
  }
  return {
    vrm, eye, get short() { return short; }, get grip() { return grip; }, get act() { return holding ? "hold" : act; },
    /** Lets go of the table and shows how she feels, until she is asked to hold the paddle again. */
    react(what: Act, face: string, k: number, seconds: number) { holding = false; act = what; actAt = clock; mood = face; moodK = k; moodTill = clock + seconds; },
    hold() { holding = true; },
    /** On a call: her mouth moves while her companion's voice is speaking. */
    talk(on: boolean) { talking = on; },
    feel(face: string, k: number, seconds: number) { mood = face; moodK = k; moodTill = clock + seconds; },
    /** `knob` is the middle of the ball on top of her paddle. */
    update(dt: number, knob: THREE.Vector3, look: THREE.Vector3) {
      clock += dt; const ease = (rate: number) => 1 - Math.exp(-dt * rate); grip += ((holding ? 1 : 0) - grip) * ease(holding ? 7 : 14); mixer.update(dt); actK += ((holding ? 0 : 1) - actK) * ease(holding ? 14 : 9);
      const reachZ = THREE.MathUtils.clamp((knob.z - (edge + 0.22)) / 0.5, 0, 1); // 0 with the paddle at home, 1 at full stretch
      bodyX += ((holding ? knob.x * 0.62 + 0.11 : 0) - bodyX) * ease(9); lean += (0.3 + 0.3 * reachZ - lean) * ease(14); twist += (THREE.MathUtils.clamp((knob.x - bodyX + 0.14) * 0.7, -0.35, 0.35) + 0.16 + 0.26 * reachZ - twist) * ease(12); stretch *= 1 - ease(5); gaze.lerp(look, ease(9));
      const beat = clock - actAt, bounce = Math.abs(Math.sin(beat * 6.5)), low = act === "droop" ? 1 : 0; nod += ((low * 0.26 + (act === "oops" ? 0.12 : 0)) * actK - nod) * ease(8); sway = act === "oops" ? Math.sin(beat * 9) * 0.2 * actK : act === "cheer" ? Math.sin(beat * 6.5) * 0.1 * actK : 0;
      root.position.y = act === "cheer" ? bounce * 0.055 * actK : 0; root.position.x = bodyX; root.position.z = stand + 0.1 * reachZ * grip; const posed = moving.map((b) => b.quaternion.clone());
      // She bends as far as it takes for her hand to be on the paddle in this very frame.
      for (let tries = 0; tries < 6; tries++) {
        moving.forEach((b, i) => b.quaternion.copy(posed[i])); root.updateMatrixWorld(true);
        const bow = (b: THREE.Object3D | null, share: number) => b?.quaternion.slerp(q.setFromAxisAngle(side, ((lean + stretch) * grip + low * 0.34 * actK) * share).multiply(q2.setFromAxisAngle(UP, twist * grip * share)), Math.max(grip, low * actK));
        bow(bone("hips"), 0.3); for (const b of spine) bow(b, 0.7 / spine.length); root.updateMatrixWorld(true); turnHead();
        const shoulder = bone("rightUpperArm")!.getWorldPosition(V()), way = knob.clone().sub(shoulder).setY(0).normalize().setY(-0.32).normalize(), size = root.scale.x;
        short = arm("right", knob.clone().addScaledVector(way, -0.074 * size).add(V(0, 0.034, 0)), way, V(0, -1, 0), 0.8, grip); if (short < 0.004 || stretch >= 0.8 || grip < 0.3) break; stretch = Math.min(0.8, stretch + short * 1.7);
      }
      const rest = Math.min(Math.max(bodyX + 0.25, knob.x + 0.16), 0.56); // on the rail, or on the lower lip of her own goal when she stands far to the side
      arm("left", V(rest, top + 0.055 + 0.06 * THREE.MathUtils.smoothstep(Math.abs(rest), 0.22, 0.34), edge), V(-0.25, -0.18, 1).normalize(), V(0, -1, 0), 0.22, grip);
      if (actK > 0.01) for (const s of [-1, 1]) {
        const which = s < 0 ? "right" : "left", from = bone(`${which}UpperArm`)!.getWorldPosition(V()), cheek = bone("head")!.getWorldPosition(V()), k = actK;
        if (act === "cheer") arm(which, from.add(V(s * 0.17, 0.33 + bounce * 0.09, 0.1)), V(s * 0.12, 1, 0.1).normalize(), V(0, 0, 1), 0.9, k);
        if (act === "oops") arm(which, cheek.add(V(s * 0.125, -0.06, 0.1)), V(-s * 0.22, 1, 0).normalize(), V(-s, 0, -0.35).normalize(), 0.15, k);
        if (act === "clap") arm(which, V(bodyX + s * (0.055 + 0.075 * bounce), from.y - 0.13, from.z + 0.27), V(-s * 0.1, 0.75, 0.6).normalize(), V(-s, 0, 0), 0.08, k);
        if (act === "wave" && s < 0) arm(which, from.add(V(-0.2 + Math.sin(beat * 8) * 0.05, 0.2, 0.14)), V(Math.sin(beat * 8) * 0.4, 1, 0).normalize(), V(0, 0, 1), 0.08, k);
      }
      // face
      if (clock > moodTill) { mood = "relaxed"; moodK = 0.35; } blink -= dt; if (blink < -0.14) blink = 1.6 + Math.random() * 3; const face = vrm.expressionManager;
      if (face) { for (const e of ["happy", "sad", "surprised", "relaxed"]) { const now = face.getValue(e); if (now !== null) face.setValue(e, now + ((e === mood ? moodK : 0) - now) * ease(11)); } const oh = face.getValue("ou"); if (oh !== null) face.setValue("ou", oh + ((mood === "surprised" ? 0.6 : 0) - oh) * ease(11)); const ee = face.getValue("ee"); if (ee !== null) face.setValue("ee", ee + ((mood === "happy" ? 0.75 * moodK : 0) - ee) * ease(9)); const aa = face.getValue("aa"); if (aa !== null) face.setValue("aa", aa + ((talking ? 0.1 + 0.45 * Math.abs(Math.sin(clock * 9) * Math.sin(clock * 5.3)) : 0) - aa) * ease(16)); face.setValue("blink", blink < 0 && mood !== "happy" ? Math.sin(-blink / 0.14 * Math.PI) : 0); }
      eye.position.copy(gaze); vrm.update(dt);
    },
  };
}
