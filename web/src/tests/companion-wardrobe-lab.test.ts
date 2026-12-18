import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { shouldRevealWardrobeCompanionCanvas } from "../components/CompanionShowroom";

function readShowroomSource(): string {
  // The accessory helpers moved to lib/wardrobeAccessory.ts (2026-11-25) so the 3D games can share them.
  return readFileSync(resolve(__dirname, "../components/CompanionShowroom.tsx"), "utf8")
    + readFileSync(resolve(__dirname, "../lib/wardrobeAccessory.ts"), "utf8");
}

function readClosetSource(file: string): string {
  return readFileSync(resolve(__dirname, "../components/closet", file), "utf8");
}

function readXwearSource(): string {
  return readFileSync(resolve(__dirname, "../lib/xwearDress.ts"), "utf8");
}

function readViteConfig(): string {
  return readFileSync(resolve(__dirname, "../../vite.config.ts"), "utf8");
}

function readMainSource(): string {
  return readFileSync(resolve(__dirname, "../main.tsx"), "utf8");
}

function readRootPackage(): string {
  return readFileSync(resolve(__dirname, "../../../package.json"), "utf8");
}

describe("companion wardrobe feasibility lab", () => {
  it("can pin the wardrobe sandbox to its matching backend instead of another worktree on port 3001", () => {
    const config = readViteConfig();

    expect(config).toContain("VITE_API_PROXY_TARGET");
    expect(config).toContain('const apiProxyTarget =');
    expect(config).toContain('target: apiProxyTarget');
  });

  it("keeps the closet behind the earned call or the explicit wardrobe lab opt-in", () => {
    const source = readShowroomSource();

    expect(source).toContain('get("wardrobeLab") === "true"');
    expect(source).toContain("<ClosetStore");
    expect(source).toContain("handleWardrobeStoreChange");
    expect(source).toContain("wardrobeStoreOpen");
    expect(source).toContain("onGoShopping=");
    // The closet opens with the lab flag or inside an earned call on her saved coins (owner, 2026-11-07); never otherwise.
    expect(source).toContain("wardrobeShopEnabled && wardrobeStoreOpen");
    expect(source).toContain("const wardrobeShopEnabled = wardrobeLabEnabled || Boolean(earnedCallWallet);");
    expect(source).toContain("onExit={closeWardrobeStore}");
  });

  it("opens the closet from the showroom and from the call through one wordless closet door", () => {
    const source = readShowroomSource();

    expect(source).toContain("renderClosetDoorButton");
    expect(source).toContain('aria-label="Closet"');
    expect(source).not.toContain("Go Shopping");
    expect(source).toContain('setWardrobeStoreReturnTarget("showroom")');
    expect(source).toContain('setWardrobeStoreReturnTarget("call")');
  });

  it("dresses her real VRM in the closet, drawn by the call", () => {
    const showroomSource = readShowroomSource();

    expect(showroomSource).toContain("companionPreview={");
    expect(showroomSource).not.toContain("companionPortrait={");
    expect(showroomSource).toContain("<CompanionSlot");
    expect(showroomSource).toContain("contained");
    expect(showroomSource).toContain("displayScaleOverride={4}");
    expect(showroomSource).toContain('cameraAngleOverride="full-body"');
  });

  it("never reveals Elli's standard body while another store identity is loading", () => {
    expect(
      shouldRevealWardrobeCompanionCanvas({
        requiresReady: true,
        presentationState: "loading",
      }),
    ).toBe(false);
    expect(
      shouldRevealWardrobeCompanionCanvas({
        requiresReady: true,
        presentationState: "failed",
      }),
    ).toBe(false);
    expect(
      shouldRevealWardrobeCompanionCanvas({
        requiresReady: true,
        presentationState: "ready",
      }),
    ).toBe(true);
    expect(
      shouldRevealWardrobeCompanionCanvas({
        presentationState: "loading",
      }),
    ).toBe(true);
  });

  // Wardrobe PR 2 (2026-12-07): closet moments reach her through the call's one talk path (one voice at a time): the
  // closet never speaks or streams audio itself, and its facts ride every call turn while it is open.
  it("sends closet moments through the call's own talk turn, with facts only and no speech text on screen", () => {
    const source = readShowroomSource();
    const closet = readClosetSource("ClosetStore.tsx");

    expect(source).toContain("openShowroomVideoChat({ handsFree: false }, ");
    expect(source).toContain('submitTalkRef.current?.("(something just happened on the screen)", { source: "video_call", closetEvent: event })');
    expect(source).toContain("closetFacts: options?.closetEvent?.facts ?? closetFactsRef.current");
    expect(source).not.toContain("shoppingContext");
    expect(closet).not.toMatch(/streamCompanionTalk|AudioContext|new Audio\(/);
    expect(closet).not.toContain("responseText");
  });

  it("routes intro mode directly to the showroom before normal session hooks mount", () => {
    const mainSource = readMainSource();

    expect(mainSource).toContain(
      'const companionShowroomEnabled = import.meta.env.VITE_MODE === "intro"',
    );
    expect(mainSource).toContain(
      "companionShowroomEnabled ? (\n        <CompanionShowroomPage />",
    );
  });

  it("provides one verified wardrobe launcher with intro mode and an explicit env source", () => {
    const packageSource = readRootPackage();

    expect(packageSource).toContain('"wardrobe:lab"');
    expect(packageSource).toContain("VITE_MODE=intro");
    expect(packageSource).toContain("DOTENV_CONFIG_PATH");
    expect(packageSource).toContain("SUNNY_ENV_PATH");
  });

  it("uses explicit store microphone turns instead of hands-free audio that can overwrite item reactions", () => {
    const source = readShowroomSource();

    expect(source).toContain("openShowroomVideoChat({ handsFree: false }, ");
    expect(source).toContain("disableWardrobeHandsFreeListening");
    expect(source).toContain(
      "(!videoChatContinuousListenRef.current && !wardrobeStoreOpen)",
    );
    expect(source).toContain("[wardrobe-store-lab] hands_free disabled");
  });

  it("removes showroom background music and its controls", () => {
    const source = readShowroomSource();

    expect(source).not.toContain("createAmbientMusic");
    expect(source).not.toContain("Turn background music off");
    expect(source).not.toContain("Turn background music on");
  });

  it("renders a single complete prepared identity without source overlays or synthesized identity geometry",()=>{
    const source=readShowroomSource();expect(source).toContain("resolvePreparedWardrobePresentation");expect(source).toContain("wardrobeStoreEntry");
    for(const retired of ["identityOverlayModelUrl","configureIdentityCompositeVisibility","createWardrobeIdentityHeadwear","pinIdentityOverlayToStandardHead"])expect(source).not.toContain(retired);
  });

  it("prevents stale async outfit loads from restoring an older garment", () => {
    const source = readShowroomSource();

    expect(source).toContain("wardrobeOutfitRequestGenerationRef");
    expect(source).toContain("reconcileVrmBaseClothingVisibility");
    // Behavioral cancellation, visibility and out-of-order coverage lives in
    // verifyWardrobeSwitching.mjs; a count of duplicate effects proves nothing.
    expect(source).toContain(
      "outfit_variant stale_result_discarded",
    );
  });

  it("fills the dynamic viewport in the original showroom without stretching companions", () => {
    const source = readShowroomSource();

    expect(source).toContain('height: "100dvh"');
    expect(source).toContain('bottom: "clamp(48px, 7dvh, 78px)"');
    expect(source).not.toContain('height: "72vh"');
    expect(source).not.toContain('top: wardrobeLabEnabled ? "calc(62vh - 36px)"');
    expect(source).toContain('height: "min(66vh, 560px)"');
  });

  it("keeps every companion inside the camera and exposes per-character resize controls", () => {
    const source = readShowroomSource();

    expect(source).toContain("SHOWROOM_MAX_DISPLAY_SCALE = 1.05");
    expect(source).toContain("showroomCharacterScaleOverrides");
    expect(source).toContain(
      "displayScaleOverride={showroomCharacterScaleOverrides[slot.entry.id]}",
    );
    expect(source).toContain('aria-label={`Make ${current.name} smaller`}');
    expect(source).toContain('aria-label={`Make ${current.name} larger`}');
    expect(source).toContain("character_resize applied");
    expect(source).toContain("displayScale: motorDisplayScale");
    expect(source).not.toContain("motorDisplayScale !== displayScale");
  });

  it("attaches generated accessories to the loaded companion head bone", () => {
    const source = readShowroomSource();

    expect(source).toContain("createWardrobeAccessory");
    expect(source).toContain('getRawBoneNode("head")');
    expect(source).toContain("head.add(accessory)");
    expect(source).toContain("wardrobeAccessoryId");
  });

  it("converts world-up placement into each VRM head bone's local coordinates", () => {
    const source = readShowroomSource() + readFileSync(resolve(__dirname, "../lib/wardrobeAccessoryFit.ts"), "utf8");

    expect(source).toContain("applyReferenceAccessoryFit");
    expect(source).toContain("head.getWorldPosition");
    expect(source).toContain("head.worldToLocal");
    expect(source).toContain("head.getWorldQuaternion");
    expect(source).toContain("invert()");
  });

  it("replaces and disposes the prior preview instead of stacking meshes", () => {
    const source = readShowroomSource();

    expect(source).toContain("removeWardrobeAccessory");
    expect(source).toContain("removeFromParent()");
    expect(source).toContain("geometry.dispose()");
    expect(source).toContain("material.dispose()");
    expect(source).toContain(
      " 🎮 [companion-wardrobe-lab] accessory_preview applied",
    );
  });

  it("does not sell rigid bone-attached primitives as clothing", () => {
    const source = readShowroomSource();

    expect(source).toContain("removeWardrobeOutfit");
    expect(source).not.toContain("createGalaxyHeroOutfit");
    expect(source).not.toContain("createCometHoodieOutfit");
    expect(source).not.toContain('wardrobeOutfitId === "galaxy-hero"');
    expect(source).not.toContain('wardrobeOutfitId === "comet-hoodie"');
  });

  it("keeps unverified downloaded outfits off incompatible character designs", () => {
    const source = readShowroomSource();
    const closetRules = readClosetSource("closetItems.ts");

    expect(source).toContain("isXwearOutfitApprovedForAvatar");
    expect(source).toContain("isWardrobeOutfitCompatible");
    expect(source).toContain("effectiveWardrobeOutfitId");
    expect(closetRules).toContain("isWardrobeStoreItemCompatible");
  });

  it("reloads a shared fitted outfit when its selected product palette changes", () => {
    const source = readShowroomSource();
    const xwearSource = readXwearSource();

    expect(source).toContain("wardrobeOutfitMaterialVariant");
    expect(source).toContain(
      "attachXwearOutfit(vrm.scene, outfitDefinition, selectedMaterialVariant, showroomCompanionConfig.vrmUrl)",
    );
    expect(source).toContain(
      "const selectionKey = JSON.stringify([entry.id, slotModelUrl, wardrobeOutfitId, wardrobeOutfitMaterialVariant, wardrobeAccessoryId])",
    );
    expect(xwearSource).toContain(
      "applyXwearMaterialVariant(materials, materialVariant)",
    );
  });
});
