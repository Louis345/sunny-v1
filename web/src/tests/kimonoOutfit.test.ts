import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { REWARD_CATALOG } from "../../../src/shared/rewardCatalog";
import { KIMONO_OUTFIT_FITS, KIMONO_PRINTS, applyGarmentPrint, dressKimonoGarment } from "../lib/kimonoGarment";
import { createWardrobeVariantCatalog } from "../lib/wardrobeContentFactory";
import {
  AWAITING_TRY_ON_ITEM_IDS,
  WARDROBE_STORE_CATALOG,
  createInitialWardrobeStoreState,
  getCompatibleWardrobeItems,
  resolveEquippedWardrobeSelection,
} from "../lib/wardrobeStore";
import { resolvePreparedWardrobePresentation } from "../lib/wardrobeBodyProfiles";
import { closetItems } from "../components/closet/closetItems";
import prepared from "../lib/wardrobePrepared.generated.json";

// Kimono outfit (owner, 2026-12-02: both girls asked for a kimono; nothing may be bought). A printed variant of the
// approved ribbon dress, with an obi sash (and wide sleeves where they do not clip), all drawn in code and fitted from
// the dress's own measured shape on each body. Waits for Saori's try-on like the kimono hair set.

const KIMONO_IDS = ["sakura-kimono", "wave-kimono"] as const;
const storeItem = (id: string) => WARDROBE_STORE_CATALOG.find(item => item.id === id);

describe("the kimono outfit in the catalog", () => {
  it("is a printed variant of the approved ribbon dress, one per print", () => {
    expect(Object.keys(KIMONO_PRINTS).sort()).toEqual(["sakura", "wave"]);
    for (const id of KIMONO_IDS) {
      const item = storeItem(id);
      expect(item, id).toBeDefined();
      expect(item!.templateId).toBe("ribbon-dress");
      expect(item!.asset.kind).toBe("outfit");
      if (item!.asset.kind !== "outfit") continue;
      expect(item!.asset.outfitId).toBe("sleeveless-dress");
      expect(item!.asset.materialVariant.id).toBe(id);
      expect(Object.keys(KIMONO_PRINTS)).toContain(item!.asset.materialVariant.print);
      expect(item!.styleTags).toContain("kimono");
      expect(item!.name.split(" ").length).toBeLessThanOrEqual(2);
    }
  });

  it("a variant can narrow its template's bodies, never widen them", () => {
    const template = {
      id: "t", outfitId: "o", icon: "x",
      compatibility: { kind: "approved_body_profiles" as const, bodyProfileIds: ["a", "b"] },
      qa: { status: "approved" as const, approvedBodyProfileIds: ["a"] },
    };
    const [narrow, wide] = createWardrobeVariantCatalog({
      templates: [template],
      variants: [
        { id: "n", templateId: "t", name: "N", price: 1, styleTags: [], material: { tint: "#fff" }, qa: { status: "approved" }, fitsOn: ["b"] },
        { id: "w", templateId: "t", name: "W", price: 1, styleTags: [], material: { tint: "#fff" }, qa: { status: "approved" }, fitsOn: ["b", "z"] },
      ],
    });
    expect(narrow.compatibility).toEqual({ kind: "approved_body_profiles", bodyProfileIds: ["b"] });
    expect(wide.compatibility).toEqual({ kind: "approved_body_profiles", bodyProfileIds: ["b"] });
  });

  // Owner approved both prints 2026-12-02: they are goal items now, 1,500 coins each, unlocked by the surprise room.
  it("is approved: off the try-on list, priced 1,500 coins in both catalogs, on the shop shelf, never in a chest", () => {
    const shelf = closetItems({ testing: false }).filter(item => item.price !== null).map(item => item.id);
    for (const id of KIMONO_IDS) {
      expect(AWAITING_TRY_ON_ITEM_IDS).not.toContain(id);
      expect(REWARD_CATALOG.find(row => row.wardrobeItemId === id), id).toMatchObject({ price: 1500, goal: true });
      expect(storeItem(id)!.price).toBe(1500);
      expect(shelf).toContain(id);
    }
    // The hair pieces were approved the same day as goal items (kimonoSet.test.ts).
    for (const id of ["sakura-pin", "fan-clip", "fox-mask"]) expect(AWAITING_TRY_ON_ITEM_IDS).not.toContain(id);
  });

  it("is offered only on the bodies where the review renders show it fitting", () => {
    for (const id of KIMONO_IDS) {
      expect(storeItem(id)!.compatibility).toEqual({ kind: "approved_body_profiles", bodyProfileIds: KIMONO_OUTFIT_FITS.fitsOn });
    }
    for (const body of prepared) {
      const offered = getCompatibleWardrobeItems(WARDROBE_STORE_CATALOG, body.modelUrl, body.companionId).map(item => item.id);
      for (const id of KIMONO_IDS) expect(offered.includes(id), `${id} on ${body.companionId}`).toBe(KIMONO_OUTFIT_FITS.fitsOn.includes(body.bodyProfileId));
    }
    // Elli and Matilda share one body, so both girls see it.
    for (const companion of ["elli", "matilda"]) {
      const body = resolvePreparedWardrobePresentation(companion)!;
      const offered = getCompatibleWardrobeItems(WARDROBE_STORE_CATALOG, body.bodyModelUrl, companion).map(item => item.id);
      for (const id of KIMONO_IDS) expect(offered, `${id} on ${companion}`).toContain(id);
    }
  });

  it("carries its print to the look the rooms draw", () => {
    const state = { ...createInitialWardrobeStoreState(), ownedItemIds: ["sakura-kimono"], equippedByCompanion: { elli: { outfitItemId: "sakura-kimono" } } };
    const body = resolvePreparedWardrobePresentation("elli")!.bodyModelUrl;
    expect(resolveEquippedWardrobeSelection(state, "elli", body).outfitMaterialVariant).toEqual(expect.objectContaining({ id: "sakura-kimono", print: "sakura" }));
  });
});

// A dress-like skinned tube on a small humanoid skeleton facing +Z (like Elli's body), waist narrowest at y = 1.0.
function syntheticDress(facing: 1 | -1 = 1) {
  const scene = new THREE.Group();
  const bone = (name: string, at: [number, number, number], parent: THREE.Object3D) => {
    const b = new THREE.Bone(); b.name = name; parent.add(b);
    parent.updateMatrixWorld(true);
    b.position.copy(parent.worldToLocal(new THREE.Vector3(...at)));
    b.updateMatrixWorld(true);
    return b;
  };
  const hips = bone("J_Bip_C_Hips", [0, 0.9, 0], scene);
  const spine = bone("J_Bip_C_Spine", [0, 0.96, 0], hips);
  const neck = bone("J_Bip_C_Neck", [0, 1.31, 0], spine);
  const arms = [1, -1].flatMap(side => {
    const prefix = side * facing > 0 ? "J_Bip_L_" : "J_Bip_R_";
    const upper = bone(`${prefix}UpperArm`, [side * 0.11, 1.27, 0], spine);
    const lower = bone(`${prefix}LowerArm`, [side * 0.33, 1.27, 0], upper);
    const hand = bone(`${prefix}Hand`, [side * 0.54, 1.27, 0], lower);
    return [upper, lower, hand];
  });
  const bones = [hips, spine, neck, ...arms];
  const geometry = new THREE.CylinderGeometry(0.14, 0.2, 1.0, 32, 20, true);
  geometry.translate(0, 0.85, 0);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    const pinch = 1 - 0.35 * Math.exp(-((y - 1.0) ** 2) / 0.004);
    position.setXYZ(i, position.getX(i) * pinch, y, position.getZ(i) * pinch);
  }
  const skinIndex: number[] = [], skinWeight: number[] = [];
  for (let i = 0; i < position.count; i += 1) {
    const upper = position.getY(i) > 0.98 ? 1 : 0;
    skinIndex.push(upper, 0, 0, 0); skinWeight.push(1, 0, 0, 0);
  }
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
  // Two layers like the ribbon dress: the visible bodice (1, the upper rows) and the long layer its texture hides (0).
  const half = Math.floor(geometry.index!.count / 6) * 3;
  geometry.clearGroups(); geometry.addGroup(0, half, 1); geometry.addGroup(half, geometry.index!.count - half, 0);
  const garment = new THREE.SkinnedMesh(geometry, [0, 1].map(() => new THREE.MeshBasicMaterial({ map: new THREE.Texture() })));
  scene.add(garment);
  scene.updateMatrixWorld(true);
  garment.bind(new THREE.Skeleton(bones), garment.matrixWorld.clone());
  return { scene, garment, spine };
}

function horizontalRadius(point: THREE.Vector3) { return Math.hypot(point.x, point.z); }

describe("dressing the ribbon dress as a kimono", () => {
  it("prints every garment material with the code-drawn pattern and keeps the fabric's light and shade", () => {
    const { scene, garment } = syntheticDress();
    dressKimonoGarment(garment, scene, "sakura");
    const materials = garment.material as THREE.MeshBasicMaterial[];
    expect(materials).toHaveLength(2);
    // The hidden long-sleeved layer is shown whole; the visible dress keeps its own cut.
    expect(materials.map(m => m.customProgramCacheKey())).toEqual(["sunny-kimono-sakura-reveal", "sunny-kimono-sakura"]);
    const revealed = { vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <map_fragment>", uniforms: {} as Record<string, THREE.IUniform> };
    materials[0].onBeforeCompile(revealed as never, undefined as never);
    expect(revealed.fragmentShader).toContain("sampledDiffuseColor.a = 1.0;");
    expect(materials[0].map).toBeInstanceOf(THREE.Texture);
    const shader = { vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <map_fragment>", uniforms: {} as Record<string, THREE.IUniform> };
    materials[1].onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain("sunnyKimonoSakura");
    expect(shader.fragmentShader).toContain("sampledDiffuseColor");
    expect(shader.vertexShader).toContain("vSunnyKimono = position");
    expect(shader.fragmentShader).not.toContain("sampledDiffuseColor.a = 1.0;");
    expect(Object.keys(shader.uniforms)).toEqual(expect.arrayContaining(["kimonoCenter", "kimonoFront", "kimonoHemTop", "kimonoCollar", "kimonoArm"]));
    // The hem band sits just above the revealed skirt's lowest edge all the way round (the skirt ends at y = 0.35).
    const hem = shader.uniforms.kimonoHemTop.value as number[];
    expect(hem).toHaveLength(48);
    for (const y of hem) expect(y).toBeCloseTo(0.35 + 0.055, 4);
    const wave = syntheticDress();
    dressKimonoGarment(wave.garment, wave.scene, "wave");
    expect((wave.garment.material as THREE.Material[])[1].customProgramCacheKey()).toBe("sunny-kimono-wave");
  });

  it("wraps an obi around the dress's measured waist, outside the fabric, bowed at her back", () => {
    for (const facing of [1, -1] as const) {
      const { scene, garment } = syntheticDress(facing);
      const { obi } = dressKimonoGarment(garment, scene, "sakura");
      expect(obi.parent).toBe(garment);
      expect(obi).toBeInstanceOf(THREE.SkinnedMesh);
      expect(obi.skeleton).toBe(garment.skeleton);
      const band = obi.userData.kimonoBand as { bottom: number; top: number };
      // Centered on the narrowest part of the dress (y = 1.0), a band of believable height.
      expect((band.bottom + band.top) / 2).toBeGreaterThan(0.96);
      expect((band.bottom + band.top) / 2).toBeLessThan(1.06);
      expect(band.top - band.bottom).toBeGreaterThan(0.07);
      expect(band.top - band.bottom).toBeLessThan(0.16);
      // Every dress point inside the band is inside the obi's inner surface: the obi never cuts into the fabric.
      const dress = garment.geometry.getAttribute("position");
      const obiPosition = obi.geometry.getAttribute("position");
      const ring = obi.userData.kimonoRing as number[];
      const point = new THREE.Vector3();
      for (let i = 0; i < dress.count; i += 1) {
        point.fromBufferAttribute(dress, i);
        if (point.y < band.bottom || point.y > band.top) continue;
        const slot = Math.round(((Math.atan2(facing * point.x, facing * point.z) + Math.PI) / (Math.PI * 2)) * ring.length) % ring.length;
        expect(horizontalRadius(point)).toBeLessThan(ring[slot]);
      }
      // Sized to her waist, not a hoop: no part of the band sits far off the dress.
      for (const radius of ring) expect(radius).toBeLessThan(0.17);
      // The bow is at her back: the point furthest from the body is behind her.
      let far = new THREE.Vector3(), farDistance = 0;
      for (let i = 0; i < obiPosition.count; i += 1) {
        point.fromBufferAttribute(obiPosition, i);
        if (horizontalRadius(point) > farDistance) { farDistance = horizontalRadius(point); far = point.clone(); }
      }
      expect(Math.sign(far.z)).toBe(-facing);
      expect(farDistance).toBeGreaterThan(0.14);
      // It moves with the dress: each obi vertex wears the skin weights of the dress beside it.
      const weights = obi.geometry.getAttribute("skinWeight");
      for (let i = 0; i < weights.count; i += 1) expect(weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i)).toBeCloseTo(1, 5);
    }
  });

  it("measures from the dress's bind pose, so an animated body gets the same obi", () => {
    const still = syntheticDress();
    const moving = syntheticDress();
    moving.spine.rotation.z = 0.6; moving.scene.updateMatrixWorld(true);
    const a = dressKimonoGarment(still.garment, still.scene, "wave").obi.userData.kimonoRing as number[];
    const b = dressKimonoGarment(moving.garment, moving.scene, "wave").obi.userData.kimonoRing as number[];
    expect(b).toEqual(a);
  });
});

describe("the dressing path", () => {
  it("prints only a variant that names a print, and leaves every other dress as it was", () => {
    const plain = syntheticDress();
    const before = plain.garment.material;
    applyGarmentPrint(plain.garment, plain.scene, { id: "rose-ribbon-dress", tint: "#ff8fb2" });
    expect(plain.garment.material).toBe(before);
    expect(plain.garment.children).toHaveLength(0);
    const kimono = syntheticDress();
    applyGarmentPrint(kimono.garment, kimono.scene, { id: "wave-kimono", tint: "#1f2b6b", print: "wave" });
    expect(kimono.garment.children.map(child => child.name)).toEqual(["sunny-wardrobe-kimono-obi-wave"]);
  });

  it("a body it cannot measure keeps the plain tinted dress and says so in the log", () => {
    const { scene, garment } = syntheticDress();
    garment.skeleton.bones.forEach(bone => { bone.name = `unnamed-${bone.id}`; });
    const before = garment.material;
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => applyGarmentPrint(garment, scene, { id: "sakura-kimono", tint: "#c8283c", print: "sakura" })).not.toThrow();
    expect(garment.material).toBe(before);
    expect(garment.children).toHaveLength(0);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("[wardrobe-kimono] [print] [failed]"), expect.anything());
    error.mockRestore();
  });
});
