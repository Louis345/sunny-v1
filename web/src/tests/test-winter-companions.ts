import { execFileSync } from "node:child_process";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { describe, expect, it } from "vitest";
import { COMPANION_MANIFEST } from "../companion/companions.generated";
import { CompanionMotor } from "../companion/CompanionMotor";
import { resolveShowroomContainedSlotFraming } from "../components/CompanionShowroom";

describe.each(["icequeen", "starangel"])("%s, a small winter companion like the others", (id) => {
  const entry = COMPANION_MANIFEST.find((companion) => companion.id === id);

  it("can be picked on the character screen, with her own model marked private", () => {
    expect(entry).toMatchObject({ vrmUrl: `/companions/${id}.vrm`, privateModel: true });
  });

  it("has likes, dislikes and a voice of her own", () => {
    expect(entry?.showroom?.likes?.length).toBeGreaterThanOrEqual(3);
    expect(entry?.showroom?.dislikes?.length).toBeGreaterThanOrEqual(3);
    const voices = COMPANION_MANIFEST.filter((companion) => companion.id !== id).flatMap((companion) => companion.voices.map((voice) => voice.id));
    const own = entry?.voices.find((voice) => voice.default)?.id;
    expect(own).toMatch(/^[A-Za-z0-9]{20}$/);
    expect(voices).not.toContain(own);
  });

  it("is marked as big-headed, so the call camera looks for her face where it is", () => {
    expect(entry?.companionConfig?.bigHead).toBe(true);
  });

  it("keeps her model file out of the public repo", () => {
    expect(execFileSync("git", ["ls-files", "public/companions"], { encoding: "utf8" })).not.toContain(`${id}.vrm`);
  });
});

/** Seen on a call, 2027-01-01: one lost her head and the other showed only her crown. Feet to head joint 0.55, top 1.5. */
function smallBody(): VRM {
  const scene = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.5, 0.7), new THREE.MeshBasicMaterial());
  mesh.position.y = 0.75;
  const bones: Record<string, THREE.Object3D> = { head: new THREE.Bone(), leftFoot: new THREE.Bone() };
  bones.head.position.y = 0.59; bones.leftFoot.position.y = 0.05;
  scene.add(mesh, bones.head, bones.leftFoot);
  return { scene, humanoid: { getRawBoneNode: (name: string) => bones[name] ?? null }, expressionManager: { setValue() {}, getExpression: () => ({}) }, update() {} } as unknown as VRM;
}

describe("the call camera and a big head", () => {
  it("keeps the whole head in view, from the floor to the top", () => {
    const motor = new CompanionMotor(), camera = new THREE.PerspectiveCamera();
    motor.setCamera(camera);
    const config = COMPANION_MANIFEST.find((companion) => companion.id === "starangel")?.companionConfig;
    motor.attachVrm(smallBody(), new THREE.Scene(), 300, 400, config);
    camera.updateMatrixWorld(true);
    expect(new THREE.Vector3(0, 1.49, 0).project(camera).y).toBeLessThan(1);
    expect(new THREE.Vector3(0, 0.01, 0).project(camera).y).toBeGreaterThan(-1);
  });

  it("does not enlarge her past the edges of the frame, and changes nobody else", () => {
    expect(resolveShowroomContainedSlotFraming({ contained: true, displayScale: 1, bigHead: true }).cssScale).toBe(1);
    expect(resolveShowroomContainedSlotFraming({ contained: true, displayScale: 1 }).cssScale).toBe(1.38);
    expect(COMPANION_MANIFEST.filter((companion) => companion.companionConfig?.bigHead).map((companion) => companion.id)).toEqual(["icequeen", "starangel"]);
  });
});
