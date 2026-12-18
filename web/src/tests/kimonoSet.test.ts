import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { REWARD_CATALOG } from "../../../src/shared/rewardCatalog";
import { KIMONO_ACCESSORY_IDS } from "../lib/kimonoAccessories";
import { attachWardrobeAccessory, removeWardrobeAccessory } from "../lib/wardrobeAccessory";
import { accessoryFitId } from "../lib/wardrobeAccessoryFit";
import { resolvePreparedWardrobePresentation } from "../lib/wardrobeBodyProfiles";
import { AWAITING_TRY_ON_ITEM_IDS, WARDROBE_STORE_CATALOG, getCompatibleWardrobeItems } from "../lib/wardrobeStore";
import { closetItems } from "../components/closet/closetItems";

// Kimono set (owner, 2026-12-02: both girls keep asking for a kimono). Only the safe paths of
// docs/WARDROBE_CONTENT_PIPELINE.md: hair pieces built in code on the crown's proven fit. A new kimono garment shape
// needs a licensed clothing file and a human review, so it is not in this set. Every piece waits for Saori's try-on:
// the testing closet lends it, the kids' shop and chests do not have it until she approves it.

const storeItem = (id: string) => WARDROBE_STORE_CATALOG.find(item => item.id === id);
const BODIES = ["elli", "matilda"].map(id => ({ id, modelUrl: resolvePreparedWardrobePresentation(id)!.bodyModelUrl }));

function head() {
  const root = new THREE.Group();
  const neck = new THREE.Bone(); neck.position.set(0, 1.3, 0); root.add(neck);
  const bone = new THREE.Bone(); bone.position.set(0, 0.074, 0); neck.add(bone);
  root.updateMatrixWorld(true);
  return bone;
}
const visibleMeshes = (object: THREE.Object3D) => {
  const meshes: THREE.Mesh[] = [];
  object.traverseVisible(child => { if (child instanceof THREE.Mesh) meshes.push(child); });
  return meshes;
};

describe("the kimono set", () => {
  it("is a small set of hair pieces with short picture-like names and an icon each", () => {
    expect(KIMONO_ACCESSORY_IDS.length).toBeGreaterThanOrEqual(3);
    expect(KIMONO_ACCESSORY_IDS.length).toBeLessThanOrEqual(5);
    for (const id of KIMONO_ACCESSORY_IDS) {
      const item = storeItem(id);
      expect(item, id).toBeDefined();
      expect(item!.asset).toEqual({ kind: "accessory", accessoryId: id });
      expect(item!.name.split(" ").length, item!.name).toBeLessThanOrEqual(2);
      expect(item!.icon.length).toBeGreaterThan(0);
      expect(item!.styleTags).toContain("kimono");
      // Goal items (owner, 2026-12-02): won like the kimonos, then 500 coins each.
      expect(item!.price).toBe(500);
    }
  });

  it("wears the crown's proven fit, so no new fitting file is needed", () => {
    for (const id of KIMONO_ACCESSORY_IDS) expect(accessoryFitId(id), id).toBe("crown");
  });

  // Owner approved the hair pieces 2026-12-02 as goal items, "following the same procedure" as the kimonos: off the
  // try-on list, in the reward catalog at 500 coins, unlocked by the surprise room after the kimonos, never in chests.
  it("is approved as goal items: off the try-on list, 500 coins in both catalogs, on the shop shelf", () => {
    for (const id of KIMONO_ACCESSORY_IDS) {
      expect(AWAITING_TRY_ON_ITEM_IDS, id).not.toContain(id);
      expect(REWARD_CATALOG.find(row => row.wardrobeItemId === id), id).toMatchObject({ price: 500, goal: true, slot: "head" });
    }
    const shelf = closetItems({ testing: false }).filter(item => item.price !== null).map(item => item.id);
    for (const id of KIMONO_ACCESSORY_IDS) expect(shelf, id).toContain(id);
  });

  for (const body of BODIES) {
    it(`the testing closet can show every piece on ${body.id}`, () => {
      const offered = getCompatibleWardrobeItems(WARDROBE_STORE_CATALOG, body.modelUrl, body.id).map(item => item.id);
      for (const id of KIMONO_ACCESSORY_IDS) expect(offered, id).toContain(id);
    });

    it.each([...KIMONO_ACCESSORY_IDS])(`%s sits on ${body.id}'s head, drawn and head-sized`, (id) => {
      const bone = head();
      const worn = attachWardrobeAccessory(bone, id, body.modelUrl);
      worn.updateMatrixWorld(true);
      expect(worn.parent).toBe(bone);
      const meshes = visibleMeshes(worn);
      expect(meshes.length).toBeGreaterThan(0);
      const box = new THREE.Box3();
      for (const mesh of meshes) box.expandByObject(mesh);
      const size = box.getSize(new THREE.Vector3());
      const headAt = bone.getWorldPosition(new THREE.Vector3());
      expect(Math.max(size.x, size.z)).toBeGreaterThan(0.06);
      expect(Math.max(size.x, size.y, size.z)).toBeLessThan(0.45);
      // On her head, not floating: it reaches down near the head bone and up over it, within her head's width.
      expect(box.min.y - headAt.y).toBeLessThan(0.3);
      expect(box.max.y - headAt.y).toBeGreaterThan(0.12);
      expect(Math.abs((box.min.x + box.max.x) / 2 - headAt.x)).toBeLessThan(0.14);
      removeWardrobeAccessory(worn);
    });
  }

  // Rendered on every dressable companion (owner, 2026-12-02; photos in docs/wardrobe/kimono-review). Where a piece
  // floats off her hair or hides inside it, it is not for her: Hikari wears all three; Kefla's hair swallows all three.
  it("is offered only on the bodies where the photos show it fitting", () => {
    const fitsOn: Record<string, string[]> = {
      "sakura-pin": ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "tene-long-arm-v1"],
      "fan-clip": ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "melty-compact-v1", "towa-athletic-v1"],
      "fox-mask": ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "tene-long-arm-v1"],
    };
    for (const id of KIMONO_ACCESSORY_IDS) {
      expect(storeItem(id)!.compatibility, id).toEqual({ kind: "approved_body_profiles", bodyProfileIds: fitsOn[id] });
    }
    const hikari = resolvePreparedWardrobePresentation("hikari")!;
    const onHikari = getCompatibleWardrobeItems(WARDROBE_STORE_CATALOG, hikari.bodyModelUrl, "hikari").map(item => item.id);
    for (const id of KIMONO_ACCESSORY_IDS) expect(onHikari, id).toContain(id);
    for (const id of KIMONO_ACCESSORY_IDS) expect(storeItem(id)!.compatibility, id).not.toEqual(expect.objectContaining({ bodyProfileIds: expect.arrayContaining(["kefla-v1"]) }));
  });
});
