import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { PowerUpEffect } from "../companion/powerUpEffect";

const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 1, 5); camera.updateMatrixWorld();
function body() {
  const rim = { parametricRimColorFactor: { value: new THREE.Color(0.5, 0.4, 0.3) }, parametricRimFresnelPowerFactor: { value: 100 }, rimLightingMixFactor: { value: 1 } };
  const material = new THREE.ShaderMaterial({ uniforms: rim }); material.name = "HAIR";
  const scene = new THREE.Group(); scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material)); scene.position.set(2, 0, 1);
  const head = new THREE.Object3D(); head.position.y = 1.4; scene.add(head);
  const bone = new THREE.Object3D(); bone.name = "J_Sec_Hair1_01";
  const settings = { gravityPower: 0.1, gravityDir: new THREE.Vector3(0, -1, 0) };
  return { rim, settings, vrm: { scene, humanoid: { getRawBoneNode: () => head }, springBoneManager: { joints: new Set([{ bone, settings }]) } } as unknown as VRM };
}
const run = (fx: PowerUpEffect, seconds: number) => { const seen: number[] = []; for (let i = 0; i < seconds * 60; i++) { fx.tick(1 / 60, camera); seen.push(fx.power); } return seen; };

describe("the power-up", () => {
  it("swells and fades slowly, one way at a time: never a flash", () => {
    const fx = new PowerUpEffect(); fx.setBody(body().vrm); fx.setPower(1);
    const up = run(fx, 1.5); fx.setPower(0); const down = run(fx, 1);
    expect(up.findIndex((p) => p >= 1) / 60).toBeGreaterThan(0.8);
    for (const [i, p] of up.entries()) { if (!i) continue; expect(p).toBeGreaterThanOrEqual(up[i - 1]); expect(p - up[i - 1]).toBeLessThan(0.03); }
    for (const [i, p] of down.entries()) if (i) expect(p).toBeLessThanOrEqual(down[i - 1]);
    expect(fx.power).toBe(0); expect(fx.group.visible).toBe(false);
  });
  it("burns where she stands, and gives her own light and hair back when it is out", () => {
    const { rim, settings, vrm } = body(), fx = new PowerUpEffect(); fx.setBody(vrm); fx.setPower(1); run(fx, 1.2);
    expect(fx.group.position.toArray()).toEqual([2, 0, 1]);
    expect(rim.parametricRimFresnelPowerFactor.value).toBeLessThan(5); expect(settings.gravityPower).toBeGreaterThan(0.1);
    fx.setPower(0); run(fx, 1);
    expect(rim.parametricRimColorFactor.value.toArray()).toEqual([0.5, 0.4, 0.3]);
    expect(rim.parametricRimFresnelPowerFactor.value).toBe(100); expect(rim.rimLightingMixFactor.value).toBe(1);
    expect(settings.gravityPower).toBe(0.1); expect(settings.gravityDir.toArray()).toEqual([0, -1, 0]);
  });
  it("closing the screen puts it out at once", () => {
    const { rim, vrm } = body(), fx = new PowerUpEffect(); fx.setBody(vrm); fx.setPower(1); run(fx, 1); fx.dispose();
    expect(rim.parametricRimFresnelPowerFactor.value).toBe(100); expect(fx.group.visible).toBe(false);
  });
  it("on the first screen it is a picture button, and turning, calling, pausing and closing all put it out", () => {
    const stage = readFileSync(resolve(__dirname, "../components/neon/NeonPickerStage.tsx"), "utf8");
    expect(stage).toContain("<PowerUpButton");
    for (const why of ["tapped again", "switched away", "call", "burned out", "paused", "closed"]) expect(stage).toContain(`endPower("${why}")`);
  });
});
