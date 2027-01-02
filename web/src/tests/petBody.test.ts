import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CREATURE_CATALOG } from "../../../src/shared/capturedMonsterCatalog";
import { PET_PERSONALITY } from "../../../src/shared/petPersonality";
import { limbs, PET_LOOK, petVoice } from "../games/petBody";

// petBody.ts is plain code the type checker skips, and her farm draws with it too: a name left behind in the move hid every hopping pet (2027-01-02).
describe.each(CREATURE_CATALOG.map((row) => row.id))("the body of %s", (id) => {
  it("moves in every mood without breaking, and has its own look and voice", () => {
    const part = new Proxy({} as Record<string, THREE.Object3D>, { get: (all, name: string) => (all[name] ??= new THREE.Object3D()) });
    for (const mood of [{ play: true }, { eat: true }, { zz: true }, {}]) for (const mv of [0, 1]) {
      const pose = limbs({ gait: PET_PERSONALITY[id].gait, part }, { t: 1.3, f: 2.1, br: 0.4, mv, run: 0.5, play: false, eat: false, zz: false, ...mood });
      expect(Object.values(pose).every((value) => Number.isFinite(value))).toBe(true);
    }
    expect(Object.values(part).every((node) => Number.isFinite(node.rotation.x + node.rotation.y + node.rotation.z))).toBe(true);
    expect(PET_LOOK[id]).toBeDefined(); expect(typeof petVoice(id)).toBe("function");
  });
});
