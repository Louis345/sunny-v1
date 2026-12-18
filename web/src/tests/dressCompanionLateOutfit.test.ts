import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { afterEach, expect, it, vi } from "vitest";

// SES-1209-02 review: after the 4 s dress timeout she is shown in her own clothes. When the hung outfit finally
// arrives, attachXwearOutfit has already hidden her base top/bottom; discarding only the garment left her visibly
// missing clothes. The discard path must put her own clothes back.
const lab = vi.hoisted(() => ({ part: null as null | { removeFromParent: () => void } }));

vi.mock("../lib/xwearDress", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/xwearDress")>();
  return {
    ...actual,
    getXwearOutfitDefinition: vi.fn(() => ({ id: "test-outfit", slots: { replaces: ["top", "bottom"] } })),
    isXwearOutfitApprovedForAvatar: vi.fn(() => true),
    attachXwearOutfit: vi.fn(async (scene: THREE.Object3D) => {
      // Like the real attach: the garment is added and her base clothing hidden before it returns.
      actual.setVrmBaseClothingVisible(scene, false, ["top", "bottom"], "test-outfit");
      const part = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      scene.add(part);
      lab.part = part;
      return part;
    }),
  };
});

import { dressCompanionVrm } from "../lib/dressCompanion";
import type { WardrobeSelection } from "../lib/wardrobeStore";

afterEach(() => { vi.restoreAllMocks(); lab.part = null; });

function companionInOwnClothes() {
  const scene = new THREE.Group();
  const top = new THREE.MeshBasicMaterial({ name: "Tops_01" });
  const bottom = new THREE.MeshBasicMaterial({ name: "Bottoms_01" });
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), [top, bottom]));
  const vrm = { scene, humanoid: { getRawBoneNode: () => null } } as unknown as VRM;
  return { vrm, scene, top, bottom };
}

it("a late outfit after the timeout is discarded and her own clothes stay visible", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const { vrm, scene, top, bottom } = companionInOwnClothes();
  await dressCompanionVrm(vrm, { accessoryId: "none", outfitId: "test-outfit" as WardrobeSelection["outfitId"] }, "/companions/body.vrm", () => true, "test-room");
  expect(lab.part).not.toBeNull();
  expect(scene.children).not.toContain(lab.part);
  expect(top.visible).toBe(true);
  expect(bottom.visible).toBe(true);
});

it("an outfit that arrives in time still replaces her own clothes", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const { vrm, scene, top, bottom } = companionInOwnClothes();
  await dressCompanionVrm(vrm, { accessoryId: "none", outfitId: "test-outfit" as WardrobeSelection["outfitId"] }, "/companions/body.vrm", () => false, "test-room");
  expect(scene.children).toContain(lab.part);
  expect(top.visible).toBe(false);
  expect(bottom.visible).toBe(false);
});
