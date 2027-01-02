import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { VRM } from "@pixiv/three-vrm";
import prepared from "../lib/wardrobePrepared.generated.json";
import { LEDGER_ITEMS, ledgerItemForWardrobe } from "../../../src/shared/itemLedger";
import { buyState, closetItems, closetShelf, whoCanWear } from "../components/closet/closetItems";
import { dressingRoomLook, resolveSlotWardrobeOutfit } from "../components/CompanionShowroom";
import { companionLookNames } from "../lib/boardPortraitLook";
import { COMPANION_LOOKS, lookForOutfit } from "../lib/companionLooks";
import { dressCompanionVrm, planCompanionLook } from "../lib/dressCompanion";
import { wearLook } from "../lib/wearLook";

/**
 * The fashion show looks are sold as complete outfits (owner, 2027-01-01): each is made for one companion, costs more
 * than a dress and less than a kimono, and is worn in every room like any other outfit.
 */
const bodies = prepared as Array<{ companionId: string; modelUrl: string }>;
const body = (id: string) => bodies.find((row) => row.companionId === (id === "hikari" ? "matilda" : id === "matilda" ? "elli" : id))?.modelUrl ?? `/companions/${id}.vrm`;
const items = closetItems({ testing: false });
const store = (id: string) => closetShelf(items, { view: "store", slot: "clothes", owned: new Set(), companion: { id, modelUrl: body(id) } }).map((entry) => entry.item.id);

describe("the looks in the store", () => {
  it("sells all nine, above every dress and below the kimonos", () => {
    expect(COMPANION_LOOKS).toHaveLength(9);
    const dress = Math.max(...LEDGER_ITEMS.filter((row) => row.kind === "outfit" && !row.goal && !lookForOutfit(`look:${row.wardrobeItemId}`)).map((row) => row.price ?? 0));
    for (const look of COMPANION_LOOKS) {
      const row = ledgerItemForWardrobe(look.id);
      expect(row, look.id).toMatchObject({ kind: "outfit", rarity: "epic", slot: "body", wonFirst: true });
      expect(row!.goal, look.id).toBeUndefined();
      expect(row!.price!, look.id).toBeGreaterThan(dress);
      expect(row!.price!, look.id).toBeLessThan(ledgerItemForWardrobe("sakura-kimono")!.price!);
    }
  });

  it("offers each look only on the companion it was made for, and says who can wear it", () => {
    for (const look of COMPANION_LOOKS) {
      expect(store(look.for), look.id).toContain(look.id);
      for (const other of COMPANION_LOOKS) if (other.for !== look.for) expect(store(other.for), `${look.id} on ${other.for}`).not.toContain(look.id);
      expect(whoCanWear(items.find((item) => item.id === look.id)!, "nobody").map((row) => row.id)).toEqual([look.for]);
    }
  });

  it("stands first on the shelf, in the store and in her closet, so she sees it without scrolling", () => {
    expect(store("elli")[0]).toBe("animal-island");
    const hers = closetShelf(items, { view: "closet", slot: "clothes", owned: new Set(["plum-ribbon-dress", "animal-island"]), companion: { id: "elli", modelUrl: body("elli") } });
    expect(hers.map((entry) => entry.item.id)).toEqual(["animal-island", "plum-ribbon-dress"]);
  });

  it("shows a picture of its own, never the plain dress shape", () => {
    const pictures = COMPANION_LOOKS.map((look) => items.find((item) => item.id === look.id)!);
    for (const item of pictures) expect(item.shape, item.id).toBeNull();
    expect(new Set(pictures.map((item) => item.icon)).size).toBe(9);
  });

  it("is worn in every room from her chart, by name; a companion it was not made for keeps her own clothes", () => {
    for (const look of COMPANION_LOOKS) {
      const planned = planCompanionLook({ companionId: look.for, vrmUrl: body(look.for), wearing: { outfitItemId: look.id } });
      expect(planned).toMatchObject({ modelUrl: body(look.for), look: { outfitId: `look:${look.id}` } });
      expect(companionLookNames(planned.look).outfit).toBe(ledgerItemForWardrobe(look.id)!.name);
    }
    expect(planCompanionLook({ companionId: "matilda", vrmUrl: "/companions/sample.vrm", wearing: { outfitItemId: "animal-island" } })).toEqual({ modelUrl: "/companions/sample.vrm", look: { accessoryId: "none", outfitId: "none" } });
  });

  it("is drawn on FaceTime and in the closet, only on her", () => {
    const wants = { outfitId: "look:animal-island" as const, modelUrl: body("elli") };
    expect(dressingRoomLook({ ...wants, testing: false, accessoryId: "none", companionId: "elli" }).outfitId).toBe("look:animal-island");
    expect(resolveSlotWardrobeOutfit({ ...wants, companionId: "elli" })).toBe("look:animal-island");
    expect(resolveSlotWardrobeOutfit({ ...wants, companionId: "matilda" })).toBe("none");
    expect(resolveSlotWardrobeOutfit({ ...wants, companionId: "elli", dressFailed: true })).toBe("none");
  });
});

/** A stick figure facing away from the child, turned and moved as a room may have left her. */
function figure() {
  const scene = new THREE.Group(), bones: Record<string, THREE.Object3D> = {};
  for (const [name, x, y] of [["hips", 0, 0.9], ["upperChest", 0, 1.2], ["head", 0, 1.4], ["leftUpperArm", -0.1, 1.3], ["rightUpperArm", 0.1, 1.3]] as const) { const bone = new THREE.Bone(); bone.position.set(x, y, 0); bones[name] = bone; scene.add(bone); }
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.1), new THREE.MeshBasicMaterial()); skull.position.y = 1.5; scene.add(skull);
  scene.position.set(3, 1, -2); scene.rotation.y = 0.7;
  return { vrm: { scene, humanoid: { getRawBoneNode: (name: string) => bones[name] ?? null } } as unknown as VRM, bones, scene };
}
const meshes = (root: THREE.Object3D) => { const found: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) found.push(o as THREE.Mesh); }); return found; };

describe("won first, then bought (owner, 2027-01-01)", () => {
  it("is locked in the store until a chest wins it, whatever she has saved, and then sells", () => {
    for (const look of COMPANION_LOOKS) {
      const item = items.find((row) => row.id === look.id)!, her = { owned: new Set<string>(), coins: 5000 };
      expect(buyState(item, { ...her, unlocked: new Set() }), look.id).toBe("locked");
      expect(buyState(item, { ...her, unlocked: new Set([item.rewardId]) }), look.id).toBe("buy");
    }
  });
});

describe("wearing a look", () => {
  const island = COMPANION_LOOKS.find((look) => look.id === "animal-island")!;

  it("puts the wings behind her and the bow on her head, and leaves her standing where the room put her", () => {
    const { vrm, bones, scene } = figure();
    wearLook(vrm, island);
    expect(scene.position.toArray()).toEqual([3, 1, -2]);
    expect(scene.rotation.y).toBeCloseTo(0.7);
    expect(meshes(bones.head).length).toBeGreaterThan(0);
    // She faces -z in her own space (left arm at -x), so behind her is +z.
    scene.updateMatrixWorld(true);
    const wings = scene.worldToLocal(bones.upperChest.children[0].children[0].getWorldPosition(new THREE.Vector3()));
    expect(wings.z).toBeGreaterThan(0.02);
  });

  it("moves by itself whenever a room draws her, so no room needs code for it", () => {
    const { vrm, bones } = figure(), clock = vi.spyOn(performance, "now").mockReturnValue(1000);
    wearLook(vrm, island);
    const pose = () => { const turns: number[] = []; bones.upperChest.traverse((o) => turns.push(o.rotation.y)); return turns.join(); };
    const draw = () => vrm.scene.traverse((o) => (o.onBeforeRender as () => void)());
    clock.mockReturnValue(1100); draw(); const before = pose();
    clock.mockReturnValue(1350); draw();
    expect(pose()).not.toBe(before);
    clock.mockRestore();
  });

  it("her hat takes the place of the look's own headpiece", () => {
    const { vrm, bones } = figure();
    wearLook(vrm, island, { hat: true });
    expect(meshes(bones.head)).toHaveLength(0);
    expect(meshes(bones.upperChest).length).toBeGreaterThan(0);
  });

  it("dresses her through the one door every room uses", async () => {
    const { vrm, bones } = figure();
    await dressCompanionVrm(vrm, { outfitId: "look:animal-island", accessoryId: "none" }, body("elli"), () => false, "test");
    expect(meshes(bones.upperChest).length).toBeGreaterThan(0);
  });
});
