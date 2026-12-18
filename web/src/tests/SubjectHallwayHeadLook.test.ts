import * as THREE from "three";
import { expect, it } from "vitest";
import { SubjectHallwayScene } from "../components/SubjectDoors/subjectHallwayScene";

// SES-1209-06: in the subject-door hallway the companion's head spun ~360° in a fraction of a second. The head look-at
// was multiplied onto the head bone every frame, which only stays bounded when an animation clip rewrites the head
// first. Before the clips load (or when one fails) nothing rewrites it, so the turn compounded. The look-at must be a
// bounded offset from the rest/animated pose, never cumulative. (Visual-only bug: no log line fired at the moment, and
// the lab never drove the hallway companion without its clips.) Note three.js's mixer only rewrites a bone when the clip
// value changed, so a held head pose compounded too, not just the no-clip window.

const HEAD_LIMIT = 0.7 * 0.75 + 0.075; // the look clamp times the head share, plus tolerance

function stubScene(withIdleClip: boolean) {
  const root = new THREE.Group();
  const head = new THREE.Object3D();
  head.name = "head";
  head.position.set(0, 1.5, 0);
  root.add(head);
  const mixer = new THREE.AnimationMixer(root);
  const actions: Record<string, THREE.AnimationAction> = {};
  if (withIdleClip) {
    const still = new THREE.Quaternion().toArray();
    const track = new THREE.QuaternionKeyframeTrack("head.quaternion", [0, 1], [...still, ...still]);
    actions.idle_stand = mixer.clipAction(new THREE.AnimationClip("idle_stand", 1, [track]));
    actions.idle_stand.play();
  }
  const vrm = {
    scene: root,
    meta: { metaVersion: "1" },
    humanoid: { getNormalizedBoneNode: (name: string) => (name === "head" ? head : null) },
    expressionManager: null,
    update: () => {},
  };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 12);
  // A fake `this` with only the fields updateCompanion reads: constructing the real scene needs WebGL.
  const self = Object.create(SubjectHallwayScene.prototype) as Record<string, unknown>;
  Object.assign(self, {
    companion: { vrm, mixer, actions, current: "idle_stand", happy: 1, blinkAt: 2, lookYaw: 0, bodyYaw: 0 },
    hover: "math",
    chosen: null,
    doors: [{ domain: "math", x: 6 }],
    camHome: { pos: new THREE.Vector3(0, 2, 12) },
    companionPos: new THREE.Vector3(0, 0, 4.3),
    camera,
    tmp2: new THREE.Vector3(),
    headQ: new THREE.Quaternion(),
    eul: new THREE.Euler(),
    opts: { mouthLevel: () => 0 },
  });
  const update = (SubjectHallwayScene.prototype as unknown as { updateCompanion: (now: number, dt: number) => void }).updateCompanion;
  return { head, step: (frame: number) => update.call(self, frame / 60, 1 / 60) };
}

const headYaw = (head: THREE.Object3D) => new THREE.Euler().setFromQuaternion(head.quaternion, "YXZ").y;
const headTurn = (head: THREE.Object3D) => 2 * Math.acos(Math.min(1, Math.abs(head.quaternion.w)));

it("keeps the head turn bounded over 120 frames when no animation clip has loaded", () => {
  const { head, step } = stubScene(false);
  let maxTurn = 0;
  for (let frame = 0; frame < 120; frame++) { step(frame); maxTurn = Math.max(maxTurn, headTurn(head)); }
  expect(maxTurn).toBeLessThanOrEqual(HEAD_LIMIT);
  expect(Math.abs(headYaw(head))).toBeGreaterThan(0.3); // still looking toward the door
});

it("keeps the head turn bounded with an idle clip, and turns the head toward the focus", () => {
  const { head, step } = stubScene(true);
  let maxTurn = 0;
  for (let frame = 0; frame < 120; frame++) { step(frame); maxTurn = Math.max(maxTurn, headTurn(head)); }
  expect(maxTurn).toBeLessThanOrEqual(HEAD_LIMIT);
  expect(headYaw(head)).toBeGreaterThan(0.3); // the door is to her right (+x), so she turns toward +yaw
});
