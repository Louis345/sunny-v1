import { describe, expect, it, vi } from "vitest";
import {
  WARDROBE_STORE_CATALOG,
  createInitialWardrobeStoreState,
  equipWardrobeItem,
  getCompatibleWardrobeItems,
  resolveEquippedWardrobeSelection,
} from "../lib/wardrobeStore";
import { resolveWardrobeTemplateCertification } from "../lib/wardrobeBodyProfiles";

describe("wardrobe store domain", () => {
  it("filters shopping fixtures by their supplied companion approval", () => {
    // The dressing room shows each companion on her prepared body; garments are offered only where they render.
    const sampleItems = getCompatibleWardrobeItems(
      WARDROBE_STORE_CATALOG,
      "/companions/elli-wardrobe-identity-preserved-v1.vrm",
      "elli",
    );
    const keflaItems = getCompatibleWardrobeItems(
      WARDROBE_STORE_CATALOG,
      "/companions/kefla-wardrobe-native-identity-v1.vrm",
      "kefla",
    );
    const matildaItems = getCompatibleWardrobeItems(
      WARDROBE_STORE_CATALOG,
      "/companions/elli-wardrobe-identity-preserved-v1.vrm",
      "matilda",
    );
    // On the raw starter model (prepared body missing) the hoodie and blazer would not render, so they are not offered.
    expect(getCompatibleWardrobeItems(WARDROBE_STORE_CATALOG, "/companions/sample.vrm", "elli").map(item => item.id))
      .not.toContain("comet-hoodie");

    expect(sampleItems.map((item) => item.id)).toEqual([
      "royal-crown",
      "cat-ears",
      "star-halo",
      "sleeveless-dress",
      "plum-ribbon-dress",
      "teal-ribbon-dress",
      "rose-ribbon-dress",
      "sky-ribbon-dress",
      "sunflower-ribbon-dress",
      "sunset-ribbon-dress",
      "mint-ribbon-dress",
      "lavender-ribbon-dress",
      "ruby-ribbon-dress",
      "snow-ribbon-dress",
      "holly-ribbon-dress",
      "evergreen-ribbon-dress",
      "sakura-kimono",
      "wave-kimono",
      // Owner, 2026-11-10: an automated visual pass is approval, so garments with a passed review are listed too.
      "comet-hoodie",
      "constellation-blazer",
      // Christmas 2026: dyed garments and code-built headwear that wears the crown's proven fit.
      "candy-cane-hoodie",
      "evergreen-blazer",
      "santa-hat", "elf-hat", "earmuffs", "pompom-beanie", "candy-cane-bow", "jingle-bell-bow", "mistletoe-headband",
      "gingerbread-clip", "reindeer-antlers", "holly-crown", "star-topper", "snowflake-tiara",
      "sakura-pin", "fan-clip", "fox-mask",
      "animal-island", // her own fashion show look
    ]);
    // Kefla's garments passed the automated visual review, so they are hers to wear without a human sign-off.
    // The kimono hair pieces are the exception: Kefla's spiky hair swallows them (review photos, 2026-12-02).
    const kimono = ["sakura-pin", "fan-clip", "fox-mask"], shared = sampleItems.map((item) => item.id).filter((id) => id !== "animal-island");
    expect(keflaItems.map((item) => item.id)).toEqual(shared.filter(id => !kimono.includes(id)));
    expect(matildaItems.map((item) => item.id)).toEqual([...shared, "chess-rival"]); // the same body, her own look
    expect(resolveWardrobeTemplateCertification("elli", "ribbon-dress").status).toBe(
      "approved",
    );
    expect(resolveWardrobeTemplateCertification("matilda", "ribbon-dress").status).toBe(
      "approved",
    );
    expect(resolveWardrobeTemplateCertification("kefla", "ribbon-dress").status).toBe(
      "candidate",
    );
  });

  it("keeps every clothing candidate backed by skinned XWear", () => {
    const outfits = WARDROBE_STORE_CATALOG.filter(
      (item) => item.asset.kind === "outfit" && item.compatibility.kind !== "companion", // the looks: storeLooks.test.ts
    );

    expect(outfits.map((item) => item.name)).toEqual([
      "Navy Ribbon Dress",
      "Plum Ribbon Dress",
      "Teal Ribbon Dress",
      "Rose Ribbon Dress",
      "Sky Ribbon Dress",
      "Sunflower Ribbon Dress",
      "Sunset Ribbon Dress",
      "Mint Ribbon Dress",
      "Lavender Ribbon Dress",
      "Ruby Ribbon Dress",
      "Snow Ribbon Dress",
      "Holly Red Dress",
      "Evergreen Dress",
      "Sakura Kimono",
      "Wave Kimono",
      "Comet Hoodie",
      "Constellation Blazer",
      "Candy Cane Hoodie",
      "Evergreen Blazer",
    ]);
    expect(
      outfits.every(
        (item) => item.asset.kind === "outfit" && item.asset.fit === "skinned_xwear",
      ),
    ).toBe(true);
    expect(
      outfits.every(
        (item) =>
          item.compatibility.kind === "approved_body_profiles" &&
          item.compatibility.bodyProfileIds.includes("sunny-standard-v1"),
      ),
    ).toBe(true);
    expect(WARDROBE_STORE_CATALOG.some((item) => item.id === "galaxy-hero")).toBe(false);
    expect(WARDROBE_STORE_CATALOG.some((item) => item.id === "ruby-comet-hoodie")).toBe(false);
    expect(WARDROBE_STORE_CATALOG.some((item) => item.id === "celtic-sweater")).toBe(false);
  });

  it("carries the selected product palette separately from its shared fitted silhouette", () => {
    const roseDress = WARDROBE_STORE_CATALOG.find(
      (item) => item.id === "rose-ribbon-dress",
    );

    expect(roseDress).toBeDefined();
    const wearing = { ...createInitialWardrobeStoreState(), equippedByCompanion: { elli: { outfitItemId: roseDress!.id } } };
    expect(resolveEquippedWardrobeSelection(wearing, "elli", "/companions/sample.vrm", { testing: true })).toEqual({
      accessoryId: "none",
      outfitId: "sleeveless-dress",
      outfitMaterialVariant: {
        id: "rose-ribbon-dress",
        tint: "#ff8fb2",
      },
    });
  });

  it("keeps ownership separate from each companion's equipped wardrobe", () => {
    const purchased = { state: { ...createInitialWardrobeStoreState(), ownedItemIds: ["royal-crown"] } };
    const equipped = equipWardrobeItem(
      purchased.state,
      "elli",
      "royal-crown",
      "/companions/sample.vrm",
    );
    const rejected = equipWardrobeItem(
      createInitialWardrobeStoreState(),
      "elli",
      "royal-crown",
      "/companions/sample.vrm",
    );

    expect(equipped.status).toBe("equipped");
    expect(equipped.state.equippedByCompanion.elli?.accessoryItemId).toBe(
      "royal-crown",
    );
    expect(rejected.status).toBe("not_owned");
    expect(rejected.state.equippedByCompanion.elli).toBeUndefined();
  });

});

// Shopping behavior uses explicit synthetic approvals. Real assets stay quarantined;
// wardrobe-certification.test.ts exercises the unmocked, version-bound gate.
vi.mock("../lib/wardrobeBodyProfiles", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/wardrobeBodyProfiles")>();
  return {...actual, isWardrobePairApproved: () => true, resolveWardrobeTemplateCertification: (companionId: string, templateId: string) => ({
    companionId, templateId,
    status: (["royal-crown", "cat-ears", "star-halo"].includes(templateId) || (templateId === "ribbon-dress" && ["elli", "matilda"].includes(companionId))) ? "approved" : "candidate",
    reason: "TEST FIXTURE ONLY — synthetic human approval for shopping behavior",
  })};
});
