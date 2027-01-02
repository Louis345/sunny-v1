import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { describe, expect, it, vi } from "vitest";
import { bakeDance, danceProblems, danceSeconds, DANCE_FILES, type Dance } from "../components/arena/dances";
import { runEvent, type ArenaApi, type ArenaEvent } from "../components/arena/contract";

/**
 * Owner, 2027-01-01: every companion shared four recorded dances, and the most elegant one did hip hop. Each now has a
 * dance of her own, written as data: where her hands, feet and hips are on each beat. Code bends the arms and legs to
 * get there, so the same dance fits a tall body and a small one and no foot goes through the floor.
 */
const BONES: Array<[string, string | null, [number, number, number]]> = [
  ["hips", null, [0, 0.9, 0]], ["spine", "hips", [0, 0.1, 0]], ["chest", "spine", [0, 0.15, 0]], ["neck", "chest", [0, 0.2, 0]], ["head", "neck", [0, 0.1, 0]],
  ...(["left", "right"] as const).flatMap((side): Array<[string, string, [number, number, number]]> => { const s = side === "left" ? 1 : -1; return [
    [`${side}UpperArm`, "chest", [s * 0.15, 0.15, 0]], [`${side}LowerArm`, `${side}UpperArm`, [s * 0.25, 0, 0]], [`${side}Hand`, `${side}LowerArm`, [s * 0.25, 0, 0]],
    [`${side}UpperLeg`, "hips", [s * 0.1, -0.05, 0]], [`${side}LowerLeg`, `${side}UpperLeg`, [0, -0.4, 0]], [`${side}Foot`, `${side}LowerLeg`, [0, -0.4, 0]]]; })];
/** A body of plain bones. `old` is the older file kind, which looks the other way. */
function body(size = 1, old = false): { vrm: VRM; root: THREE.Object3D; at(bone: string): THREE.Vector3 } {
  const nodes = new Map<string, THREE.Object3D>(), root = new THREE.Object3D(), turn = old ? -1 : 1;
  for (const [name, parent, [x, y, z]] of BONES) { const node = new THREE.Object3D(); node.name = `N_${name}`; node.position.set(x * size * turn, y * size, z * size * turn); (parent ? nodes.get(parent)! : root).add(node); nodes.set(name, node); }
  const vrm = { scene: root, meta: { metaVersion: old ? "0" : "1" }, humanoid: { getNormalizedBoneNode: (name: string) => nodes.get(name) ?? null } } as unknown as VRM;
  return { vrm, root, at: (bone) => { root.updateMatrixWorld(true); const p = nodes.get(bone)!.getWorldPosition(new THREE.Vector3()); return old ? new THREE.Vector3(-p.x, p.y, -p.z) : p; } };
}
const dance: Dance = { id: "test-dance", for: "tester", style: "plain", why: "a dance only for this test", bpm: 120, beat: { kick: "x---", clap: "--x-", hat: "xxxx", notes: ["A3", "C4"] },
  moves: [{ at: 0 }, { at: 8, leftHand: [0, 0.9, 0.1], hips: [0, -0.2, 0] }, { at: 16, leftHand: [0.7, 0, 0.5], rightFoot: [-0.2, 0.3, 0.1] }, { at: 24 , turn: 360, rightFoot: [0, 0, 0], hips: [0, 0, 0] }] };
function pose(seconds: number, size = 1, old = false) {
  const made = body(size, old), mixer = new THREE.AnimationMixer(made.root), clip = bakeDance(dance, made.vrm)!;
  mixer.clipAction(clip).play(); mixer.setTime(seconds); return made;
}

describe("a dance fits the body it is danced by", () => {
  it("lasts as long as its beats", () => { expect(danceSeconds(dance)).toBe(12); expect(bakeDance(dance, body().vrm)!.duration).toBeCloseTo(12, 1); });
  it("puts the hand where the dance says, on a big and a small body and on both kinds of file", () => {
    for (const [size, old] of [[1, false], [0.6, false], [1, true]] as const) {
      const made = pose(4, size, old), hand = made.at("leftHand"), shoulder = made.at("leftUpperArm");
      expect(hand.y - shoulder.y, `size ${size} old ${old}`).toBeCloseTo(0.9 * 0.5 * size, 1);
      expect(Math.abs(hand.x - shoulder.x)).toBeLessThan(0.05);
    }
  });
  it("bends the knees when she goes down, forward, and keeps both feet on the floor", () => {
    const made = pose(4);
    for (const side of ["left", "right"]) { expect(made.at(`${side}Foot`).y).toBeCloseTo(0.05, 1); expect(made.at(`${side}LowerLeg`).z).toBeGreaterThan(0.1); }
    expect(made.at("hips").y).toBeLessThan(0.8);
  });
  it("lifts only the foot the dance lifts", () => { const made = pose(8); expect(made.at("rightFoot").y).toBeGreaterThan(0.25); expect(made.at("leftFoot").y).toBeLessThan(0.1); });
  it("never stretches an arm or a leg", () => {
    for (let s = 0; s < 12; s += 0.5) { const made = pose(s); expect(made.at("leftHand").distanceTo(made.at("leftLowerArm"))).toBeCloseTo(0.25, 3); expect(made.at("rightFoot").distanceTo(made.at("rightLowerLeg"))).toBeCloseTo(0.4, 3); }
  });
});

describe("a dance file that would look broken is refused", () => {
  const bad = (change: object) => danceProblems({ ...dance, ...change } as Dance);
  it("accepts a sound one", () => expect(danceProblems(dance)).toEqual([]));
  it("too short, too long, out of order, out of reach, off her spot, or ending with her back to the child", () => {
    expect(bad({ bpm: 60 })).not.toEqual([]); expect(bad({ moves: dance.moves.slice(0, 2) })).not.toEqual([]);
    expect(bad({ moves: [dance.moves[0], dance.moves[2], dance.moves[1], dance.moves[3]] })).not.toEqual([]);
    expect(bad({ moves: [...dance.moves.slice(0, 3), { at: 24, turn: 180 }] })).not.toEqual([]);
    expect(bad({ moves: [dance.moves[0], { at: 8, leftHand: [2, 0, 0] }, ...dance.moves.slice(2)] })).not.toEqual([]);
    expect(bad({ moves: [dance.moves[0], { at: 8, hips: [2, 0, 0] }, ...dance.moves.slice(2)] })).not.toEqual([]);
    expect(bad({ beat: { ...dance.beat, kick: "boom" } })).not.toEqual([]); expect(bad({ beat: { ...dance.beat, notes: ["H9"] } })).not.toEqual([]);
  });
});

describe("the dances", () => {
  it("every companion who can battle has her own, and every file is sound", () => {
    const ready = Object.entries(import.meta.glob<{ id?: string; faceOff?: boolean }>("../../../src/prompts/companions/*/companion.json", { eager: true, import: "default" })).filter(([, file]) => file.faceOff).map(([path]) => path.split("/").at(-2)!);
    expect(ready.length).toBeGreaterThan(5);
    for (const id of ready) expect(DANCE_FILES.get(id), id).toBeTruthy();
    for (const file of DANCE_FILES.values()) expect(danceProblems(file), file.for).toEqual([]);
    expect(new Set([...DANCE_FILES.values()].map((file) => JSON.stringify(file.moves))).size).toBe(DANCE_FILES.size);
  });
});

describe("the dance-off", () => {
  it("they dance one at a time, each when the child says go", async () => {
    const order: string[] = [], api = { act: vi.fn(), wait: vi.fn(), go: async (side: string) => { order.push(`go ${side}`); }, dance: async (side: string) => { order.push(`dance ${side}`); } } as unknown as ArenaApi;
    expect(await runEvent({ id: "d", kind: "dance", icon: "x", name: "D", serves: "reward" } as ArenaEvent, api, 1)).toBeNull();
    expect(order).toEqual(["go R", "dance R", "go L", "dance L"]);
  });
});
