import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { describe, expect, it } from "vitest";
import { arrivalPose } from "../companion/arrivalPose";
import { COMPANION_MANIFEST } from "../companion/companions.generated";

/** A body with one arm hanging down, as the idle leaves it. `side` is where her right arm points at rest: VRM 0 and VRM 1 differ. */
function body(side: 1 | -1) {
  const scene = new THREE.Group(), bones: Record<string, THREE.Object3D> = {};
  const bone = (name: string, parent: THREE.Object3D, x: number, y: number) => { const b = new THREE.Object3D(); b.position.set(x, y, 0); parent.add(b); bones[name] = b; return b; };
  const upper = bone("rightUpperArm", scene, side * 0.1, 0.5), lower = bone("rightLowerArm", upper, side * 0.15, 0);
  bone("rightHand", lower, side * 0.15, 0);
  if (side === 1) scene.rotation.y = Math.PI; // VRM 0 is turned round to face her
  const idle = () => { upper.rotation.set(0, 0, -side * 1.3); lower.rotation.set(0, 0, 0); };
  idle();
  const hand = () => bones.rightHand.getWorldPosition(new THREE.Vector3());
  return { vrm: { scene, humanoid: { getNormalizedBoneNode: (name: string) => bones[name] ?? null } } as unknown as VRM, hand, idle };
}
const STAGE_CLIPS = ["idle_stand", "wave", "surprise_jump", "blow_a_kiss", "quick_formal_bow", "silly_laugh", "shrug", "dance_victory"];
const run = (move: NonNullable<ReturnType<typeof arrivalPose>>, b: ReturnType<typeof body>, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 30) { b.idle(); move.tick(1 / 30); move.pose(); }
};

describe("the move a companion makes when the screen turns to her (owner, 2027-01-01)", () => {
  it("every companion the girls can choose has her own; an unknown one keeps the wave", () => {
    for (const { id } of COMPANION_MANIFEST) expect(arrivalPose(id), id).not.toBeNull();
    expect(arrivalPose("nobody")).toBeNull();
    expect(arrivalPose(undefined)).toBeNull();
  });

  it.each([1, -1] as const)("she lifts her hand, whichever way her model is built (side %i), and puts it down again", (side) => {
    const b = body(side), move = arrivalPose("icequeen")!, low = b.hand().y;
    move.start(b.vrm, 1); run(move, b, 1.8);
    expect(b.hand().y).toBeGreaterThan(low + 0.3);
    expect(b.hand().x).toBeLessThan(-0.1); // toward what she is making, on the left of the screen
    run(move, b, move.seconds);
    expect(b.hand().y).toBeCloseTo(low, 2);
  });

  it("ice grows, is over in a few seconds, and ends by itself", () => {
    const b = body(1), move = arrivalPose("icequeen")!;
    expect(move.group.visible).toBe(false);
    move.start(b.vrm, 1); run(move, b, 1.8);
    expect(move.group.visible).toBe(true); expect(move.active).toBe(true);
    expect(move.seconds).toBeLessThanOrEqual(5);
    run(move, b, move.seconds);
    expect(move.active).toBe(false); expect(move.group.visible).toBe(false);
  });

  it.each(COMPANION_MANIFEST.map((c) => c.id))("%s: short, ends by itself, stops at once, and its sounds and clips fall inside it", (id) => {
    const b = body(1), move = arrivalPose(id)!;
    expect(move.group.visible).toBe(false); expect(move.seconds).toBeLessThanOrEqual(6);
    for (const cue of move.cues) { expect(cue.at).toBeGreaterThanOrEqual(0); expect(cue.at).toBeLessThan(move.seconds); if (cue.clip && !STAGE_CLIPS.includes(cue.clip)) expect(move.clips).toContain(cue.clip); }
    for (const clip of move.clips) expect(fs.existsSync(path.join(__dirname, `../../public/animations/${clip}.fbx`)), clip).toBe(true);
    move.start(b.vrm, 1); run(move, b, move.seconds / 2); expect(move.group.visible).toBe(true);
    move.group.traverse((o) => { for (const n of [...o.position.toArray(), ...o.scale.toArray(), ...o.quaternion.toArray()]) expect(Number.isFinite(n), `${id} ${o.name}`).toBe(true); });
    move.stop(); expect(move.active).toBe(false); expect(move.group.visible).toBe(false); expect(move.aura).toBe(0);
    move.start(b.vrm, 1); run(move, b, move.seconds + 0.1); expect(move.active).toBe(false); expect(move.lookAt).toBeNull();
  });

  it("Kefla's energy goes to the rice pot beside her, never toward the child, and her fire only swells and fades", () => {
    const b = body(1), move = arrivalPose("kefla")!, ball = move.group.getObjectByName("energy")!; move.start(b.vrm, 1);
    let last = 0, farthest = 0;
    for (let t = 0; t < move.seconds; t += 1 / 30) {
      b.idle(); move.tick(1 / 30); move.pose();
      const at = ball.getWorldPosition(new THREE.Vector3()); if (ball.scale.x > 0.01) { expect(at.z).toBeLessThan(0.8); farthest = Math.min(farthest, at.x); }
      if (move.active) expect(Math.abs(move.aura - last)).toBeLessThan(0.2); last = move.aura;
    }
    expect(farthest).toBeLessThan(-0.6);
  });

  it("stops at once when the child moves on, and can be made again", () => {
    const b = body(1), move = arrivalPose("icequeen")!;
    move.start(b.vrm, 1); run(move, b, 1); move.stop();
    expect(move.group.visible).toBe(false); expect(move.active).toBe(false);
    const low = b.hand().y; b.idle(); move.pose(); expect(b.hand().y).not.toBeGreaterThan(low);
    move.start(b.vrm, 1); run(move, b, 1); expect(move.active).toBe(true);
  });

  it("a move that was cut short takes its waiting sounds with it, even when the same companion starts again at once", () => {
    // Her flame, tapped during her demo, starts the same move again: the first one's boom still went off (2027-01-01, heard in a recording).
    const source = fs.readFileSync(path.join(__dirname, "../components/neon/NeonPickerStage.tsx"), "utf8");
    expect(source).toContain("const run = ++arrivalRun"); expect(source).toMatch(/if \(!arriving \|\| run !== arrivalRun\) return;/);
  });

  it("the stage ends it on a turn, a call, a power-up, a pause and a close, and draws it once while loading", () => {
    const source = fs.readFileSync(path.join(__dirname, "../components/neon/NeonPickerStage.tsx"), "utf8");
    for (const why of ["switched away", "call", "power-up", "paused", "closed"]) expect(source).toContain(`endArrival("${why}")`);
    expect(source).toMatch(/const warm = async[\s\S]*arrivals\.get\(c\)[\s\S]*const castShadow/);
  });
});
