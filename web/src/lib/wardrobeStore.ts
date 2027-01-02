import { createWardrobeVariantCatalog } from "./wardrobeContentFactory";
import {
  resolveWardrobeBodyProfileId,
  resolveWardrobeTemplateCertification,
  isWardrobePairApproved,
  wardrobeBodyOwnerId,
  type WardrobeEngineeringReview,
} from "./wardrobeBodyProfiles";
import engineeringReviews from "./wardrobeEngineeringReview.json";
import preparedBodies from './wardrobePrepared.generated.json';
import fittedGarments from './wardrobeFitted.generated.json';
import { getXwearOutfitDefinition, isXwearOutfitApprovedForAvatar } from "./xwearDress";
import assetVersions from './wardrobeAssetVersions.generated.json';
import { CHRISTMAS_ACCESSORY_IDS, type ChristmasAccessoryId } from "./christmasAccessories";
import type { KimonoAccessoryId } from "./kimonoAccessories";
import { accessoryFitId } from "./wardrobeAccessoryFit";
import { KIMONO_OUTFIT_FITS } from "./kimonoGarment";
import { COMPANION_LOOKS, lookForOutfit, type LookOutfitId } from "./companionLooks";
import { LEDGER_ITEMS, REWARD_CATALOG, ledgerItemForWardrobe } from "../../../src/shared/itemLedger";

/** A store item's coin price, read from the item ledger (the one price list); 0 means chest-only, never sold. */
const ledgerPrice = (wardrobeItemId: string): number => ledgerItemForWardrobe(wardrobeItemId)?.price ?? 0;

export type WardrobeAccessoryId = "none" | "crown" | "cat-ears" | "halo" | ChristmasAccessoryId | KimonoAccessoryId;
export type WardrobeOutfitId =
  | "none"
  | "sleeveless-dress"
  | "comet-hoodie"
  | "constellation-blazer"
  | LookOutfitId;

export type WardrobeSelection = {
  accessoryId: WardrobeAccessoryId;
  outfitId: WardrobeOutfitId;
  outfitMaterialVariant?: {
    id: string;
    tint: string;
    print?: "sakura" | "wave";
  };
};

type WardrobeAsset =
  | {
      kind: "accessory";
      accessoryId: Exclude<WardrobeAccessoryId, "none">;
    }
  | {
      kind: "outfit";
      outfitId: Exclude<WardrobeOutfitId, "none">;
      fit: "skinned_xwear" | "look";
      materialVariant: {
        id: string;
        tint: string;
        print?: "sakura" | "wave";
      };
    };

type WardrobeCompatibility =
  | { kind: "universal" }
  | { kind: "companion"; companionId: string }
  | { kind: "approved_body_profiles"; bodyProfileIds: readonly string[] };

export type WardrobeStoreItem = {
  id: string;
  templateId?: string;
  name: string;
  icon: string;
  price: number;
  styleTags: readonly string[];
  asset: WardrobeAsset;
  compatibility: WardrobeCompatibility;
};

const RIBBON_DRESS_VARIANTS = createWardrobeVariantCatalog({
  templates: [
    {
      id: "ribbon-dress",
      outfitId: "sleeveless-dress",
      icon: "👗",
      compatibility: {
        kind: "approved_body_profiles",
        bodyProfileIds: preparedBodies.map(body => body.bodyProfileId),
      },
      qa: {
        status: "approved",
        approvedBodyProfileIds: ["sunny-standard-v1"],
      },
    },
  ],
  variants: [
    {
      id: "sleeveless-dress",
      templateId: "ribbon-dress",
      name: "Navy Ribbon Dress",
      styleTags: ["elegant", "navy", "classic", "ribbon"],
      material: { tint: "#ffffff" },
      qa: { status: "approved" },
    },
    {
      id: "plum-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Plum Ribbon Dress",
      styleTags: ["elegant", "purple", "magical", "ribbon"],
      material: { tint: "#c878ff" },
      qa: { status: "approved" },
    },
    {
      id: "teal-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Teal Ribbon Dress",
      styleTags: ["playful", "teal", "bright", "ribbon"],
      material: { tint: "#64ffd2" },
      qa: { status: "approved" },
    },
    {
      id: "rose-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Rose Ribbon Dress",
      styleTags: ["cute", "rose", "sparkly", "ribbon"],
      material: { tint: "#ff8fb2" },
      qa: { status: "approved" },
    },
    // More colours of the same fitted dress (owner, 2026-11-12: "the rewards are never bland").
    {
      id: "sky-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Sky Ribbon Dress",
      styleTags: ["classic", "blue", "bright", "ribbon"],
      material: { tint: "#7cc8ff" },
      qa: { status: "approved" },
    },
    {
      id: "sunflower-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Sunflower Ribbon Dress",
      styleTags: ["bold", "gold", "royal", "ribbon"],
      material: { tint: "#ffd24a" },
      qa: { status: "approved" },
    },
    {
      id: "sunset-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Sunset Ribbon Dress",
      styleTags: ["playful", "heroic", "bright", "ribbon"],
      material: { tint: "#ff8a4c" },
      qa: { status: "approved" },
    },
    // Waiting for a grown-up's try-on (owner, 2026-11-14): held back in the item ledger, shown in testing mode only.
    {
      id: "mint-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Mint Ribbon Dress",
      styleTags: ["calm", "green", "fresh", "ribbon"],
      material: { tint: "#7be0b5" },
      qa: { status: "approved" },
    },
    {
      id: "lavender-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Lavender Ribbon Dress",
      styleTags: ["dreamy", "purple", "soft", "ribbon"],
      material: { tint: "#b9a2ff" },
      qa: { status: "approved" },
    },
    {
      id: "ruby-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Ruby Ribbon Dress",
      styleTags: ["bold", "red", "royal", "ribbon"],
      material: { tint: "#e0384f" },
      qa: { status: "approved" },
    },
    {
      id: "snow-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Snow Ribbon Dress",
      styleTags: ["elegant", "white", "classic", "ribbon"],
      material: { tint: "#f4f6ff" },
      qa: { status: "approved" },
    },
    // Christmas drop 2026 (owner, 2026-11-25): chest-only, so the ledger gives no price.
    {
      id: "holly-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Holly Red Dress",
      styleTags: ["christmas", "red", "festive", "ribbon"],
      material: { tint: "#e8323f" },
      qa: { status: "approved" },
    },
    {
      id: "evergreen-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Evergreen Dress",
      styleTags: ["christmas", "green", "festive", "ribbon"],
      material: { tint: "#36b864" },
      qa: { status: "approved" },
    },
    // Kimono outfit (owner, 2026-12-02): the ribbon dress printed in code, with an obi tied around its measured waist
    // (kimonoGarment.ts). Owner approved both 2026-12-02 as goal items: unlocked by the surprise room, then 1,500 coins.
    {
      id: "sakura-kimono",
      templateId: "ribbon-dress",
      name: "Sakura Kimono",
      styleTags: ["kimono", "red", "pink", "flower", "elegant"],
      material: { tint: "#c8283c", print: "sakura" },
      qa: { status: "approved" },
      fitsOn: KIMONO_OUTFIT_FITS.fitsOn,
    },
    {
      id: "wave-kimono",
      templateId: "ribbon-dress",
      name: "Wave Kimono",
      styleTags: ["kimono", "blue", "classic", "elegant"],
      material: { tint: "#1f2b6b", print: "wave" },
      qa: { status: "approved" },
      fitsOn: KIMONO_OUTFIT_FITS.fitsOn,
    },
  ],
});

const STORE_ITEMS: readonly Omit<WardrobeStoreItem, "price">[] = [
  {
    id: "royal-crown",
    name: "Royal Crown",
    icon: "👑",
    styleTags: ["gold", "royal", "sparkly", "bold"],
    asset: { kind: "accessory", accessoryId: "crown" },
    compatibility: { kind: "universal" },
  },
  {
    id: "cat-ears",
    name: "Cat Ears",
    icon: "🐱",
    styleTags: ["cute", "playful", "purple", "magical"],
    asset: { kind: "accessory", accessoryId: "cat-ears" },
    compatibility: { kind: "universal" },
  },
  {
    id: "star-halo",
    name: "Star Halo",
    icon: "✨",
    styleTags: ["celestial", "sparkly", "gold", "magical"],
    asset: { kind: "accessory", accessoryId: "halo" },
    compatibility: { kind: "universal" },
  },
  ...RIBBON_DRESS_VARIANTS,
  // Fitted and approved on the prepared bodies; priced 2026-11-12 so the shop shows them.
  ...([
    {id: "comet-hoodie", name: "Comet Hoodie", icon: "🧥", styleTags: ["playful", "celestial", "bold", "cozy"]},
    {id: "constellation-blazer", name: "Constellation Blazer", icon: "🧥", styleTags: ["classic", "elegant", "celestial", "blue"]},
  ] as const).map(candidate => ({
    ...candidate,
    templateId: candidate.id,
    asset: {kind: "outfit" as const, outfitId: candidate.id, fit: "skinned_xwear" as const,
      materialVariant: {id:candidate.id,tint:"#ffffff"}},
    compatibility: {kind: "approved_body_profiles" as const,bodyProfileIds:preparedBodies.map(body => body.bodyProfileId)},
  })),
  // Christmas colours of the fitted hoodie and blazer (owner, 2026-11-25), dyed the way the ribbon dresses are.
  ...([
    {id: "candy-cane-hoodie", outfitId: "comet-hoodie", name: "Candy Cane Hoodie", tint: "#ff4a5a", styleTags: ["christmas", "red", "cozy", "festive"]},
    {id: "evergreen-blazer", outfitId: "constellation-blazer", name: "Evergreen Blazer", tint: "#4fd27e", styleTags: ["christmas", "green", "elegant", "festive"]},
  ] as const).map(candidate => ({
    id: candidate.id, name: candidate.name, icon: "🧥", styleTags: candidate.styleTags,
    templateId: candidate.outfitId,
    asset: {kind: "outfit" as const, outfitId: candidate.outfitId, fit: "skinned_xwear" as const,
      materialVariant: {id:candidate.id,tint:candidate.tint}},
    compatibility: {kind: "approved_body_profiles" as const,bodyProfileIds:preparedBodies.map(body => body.bodyProfileId)},
  })),
  // Christmas headwear (owner, 2026-11-25), built in code like the crown and worn with the crown's fit.
  ...CHRISTMAS_ACCESSORY_IDS.map(id => {
    const reward = REWARD_CATALOG.find(row => row.wardrobeItemId === id);
    return {
      id, name: reward?.name ?? id, icon: reward?.icon ?? "🎄", styleTags: ["christmas", "festive"],
      asset: { kind: "accessory" as const, accessoryId: id },
      compatibility: { kind: "universal" as const },
    };
  }),
  // Kimono set (owner, 2026-12-02), built in code and worn with the crown's fit. Owner approved them the same day as
  // goal items: won by the surprise room after the kimonos, then 500 coins each; never in chests.
  // Offered only on the bodies where the review photos show it fitting (docs/wardrobe/kimono-review): it floats off
  // Melty's and Towa's smaller heads (pin, mask), hides in Kefla's hair, and half-hides in Tene's buns (fan).
  ...([
    { id: "sakura-pin", name: "Sakura Pin", icon: "🌸", styleTags: ["kimono", "pink", "cute", "flower"],
      fitsOn: ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "tene-long-arm-v1"] },
    { id: "fan-clip", name: "Fan Clip", icon: "🪭", styleTags: ["kimono", "red", "elegant", "dance"],
      fitsOn: ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "melty-compact-v1", "towa-athletic-v1"] },
    { id: "fox-mask", name: "Fox Mask", icon: "🦊", styleTags: ["kimono", "festival", "playful", "mystery"],
      fitsOn: ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "tene-long-arm-v1"] },
  ] as const).map(({ fitsOn, ...piece }) => ({
    ...piece,
    asset: { kind: "accessory" as const, accessoryId: piece.id },
    compatibility: { kind: "approved_body_profiles" as const, bodyProfileIds: fitsOn },
  })),
  // The fashion show looks (owner, 2027-01-01): complete outfits, each made for one companion.
  ...COMPANION_LOOKS.map(look => ({
    id: look.id, name: ledgerItemForWardrobe(look.id)?.name ?? look.id, icon: ledgerItemForWardrobe(look.id)?.icon ?? "👗", styleTags: look.tags,
    asset: { kind: "outfit" as const, outfitId: `look:${look.id}` as const, fit: "look" as const,
      materialVariant: { id: look.id, tint: `#${look.cloth[0].toString(16).padStart(6, "0")}` } },
    compatibility: { kind: "companion" as const, companionId: look.for },
  })),
] as const;

/** Every store item with its coin price read from the item ledger, so the price shown is the price charged. */
export const WARDROBE_STORE_CATALOG: readonly WardrobeStoreItem[] = STORE_ITEMS.map(item => ({ ...item, price: ledgerPrice(item.id) }));

export type WardrobeLedgerEntry = {
  id: string;
  type: "opening_credit" | "purchase";
  amount: number;
  itemId?: string;
  companionId?: string;
  occurredAt: string;
};

export type WardrobePreferenceEvent = {
  id: string;
  companionId: string;
  itemId: string;
  action: "previewed" | "purchased" | "equipped" | "left_try_on";
  evidenceStream: "engagement" | "companion";
  occurredAt: string;
};

export type EquippedWardrobe = {
  accessoryItemId?: string;
  outfitItemId?: string;
};

export type WardrobeStoreState = {
  version: 1;
  ledger: WardrobeLedgerEntry[];
  ownedItemIds: string[];
  savedItemIds: string[];
  equippedByCompanion: Record<string, EquippedWardrobe>;
  preferenceEvents: WardrobePreferenceEvent[];
};

export const WARDROBE_STORE_STORAGE_KEY = "sunny:wardrobe-store-lab:v1";

export function createInitialWardrobeStoreState(
  options: { initialCoins?: number } = {},
): WardrobeStoreState {
  const initialCoins = Math.max(0, Math.floor(options.initialCoins ?? 100));
  return {
    version: 1,
    ledger: [
      {
        id: "store-lab-opening-credit",
        type: "opening_credit",
        amount: initialCoins,
        occurredAt: "2026-08-08T00:00:00.000Z",
      },
    ],
    ownedItemIds: [],
    savedItemIds: [],
    equippedByCompanion: {},
    preferenceEvents: [],
  };
}

export function isWardrobeStoreItemCompatible(
  item: WardrobeStoreItem,
  companionModelUrl: string,
  companionId: string,
) {
  // A look is cut from her own body when she puts it on, so it fits the companion it was made for and no one else.
  if (item.compatibility.kind === "companion") return item.compatibility.companionId === companionId;
  const bodyProfileId = resolveWardrobeBodyProfileId(companionModelUrl);
  const bodyCompatible =
    item.compatibility.kind === "universal" ||
    (bodyProfileId !== null &&
      item.compatibility.bodyProfileIds.includes(bodyProfileId));
  if (!bodyCompatible) return false;
  // Offer a garment only where the renderer will draw it (owner 2026-11-12: Towa's shop sold dresses that never showed).
  if (item.asset.kind === "outfit") {
    const outfit = getXwearOutfitDefinition(item.asset.outfitId);
    if (!outfit || !isXwearOutfitApprovedForAvatar(outfit, companionModelUrl)) return false;
  }
  // A human review or an automated visual pass is approval (owner, 2026-11-10: no human sign-off required).
  return wardrobeItemEvidence(item, companionModelUrl, companionId) !== "none";
}

/** What vouches for one item on this companion: a human-reviewed fit, an automated pass, or nothing yet. */
export function wardrobeItemEvidence(item: WardrobeStoreItem, companionModelUrl: string, companionId: string, records: readonly WardrobeEngineeringReview[] = engineeringReviews): WardrobePairEvidence {
  // A piece built on another's fit (the Christmas headwear wears the crown's) is vouched for wherever that fit is.
  if (item.asset.kind === "accessory" && accessoryFitId(item.asset.accessoryId) !== item.asset.accessoryId) {
    const fitId = accessoryFitId(item.asset.accessoryId);
    const base = WARDROBE_STORE_CATALOG.find(row => row.asset.kind === "accessory" && row.asset.accessoryId === fitId);
    return base ? wardrobeItemEvidence(base, companionModelUrl, companionId, records) : "none";
  }
  if (item.asset.kind === "outfit" && lookForOutfit(item.asset.outfitId)) return "automated";
  const templateId = item.templateId ?? (item.asset.kind === "accessory" ? item.id : null);
  if (!templateId) return "none";
  if (resolveWardrobeTemplateCertification(companionId, templateId, companionModelUrl).status === "approved") return "human";
  const record = records.find(r => r.companionId === wardrobeBodyOwnerId(companionId));
  if (record?.automated !== "passed") return "none";
  if (item.asset.kind === "accessory") {
    const accessoryId = item.asset.accessoryId;
    return record.supplemental?.some(e => e.check.endsWith(`:${accessoryId}`) && e.path.trim()) ? "automated" : "none";
  }
  const outfitId = item.asset.outfitId;
  return record.garments.some(g => g.outfitId === outfitId && g.visual === "passed") ? "automated" : "none";
}

/** New items waiting for a grown-up's try-on in testing mode (owner, 2026-11-14): the ledger's held-back rows. They
 * stay out of the kids' shop until approved; then their ledger status goes and they are sold. */
export const AWAITING_TRY_ON_ITEM_IDS: readonly string[] = LEDGER_ITEMS.filter(row => row.status === "awaiting_try_on").map(row => row.wardrobeItemId!);

export function getCompatibleWardrobeItems(
  catalog: readonly WardrobeStoreItem[],
  companionModelUrl: string,
  companionId: string,
) {
  return catalog.filter((item) =>
    isWardrobeStoreItemCompatible(item, companionModelUrl, companionId),
  );
}

function getWardrobeStoreItem(itemId: string) {
  return WARDROBE_STORE_CATALOG.find((item) => item.id === itemId);
}

export function getWardrobePairVersion(requestedCompanionId:string,modelUrl:string,outfitItemId:string,accessoryItemId:string){
 const companionId=wardrobeBodyOwnerId(requestedCompanionId);
 const body=preparedBodies.find(b=>b.companionId===companionId&&b.modelUrl===modelUrl),outfit=getWardrobeStoreItem(outfitItemId),accessory=getWardrobeStoreItem(accessoryItemId);
 if(!body||outfit?.asset.kind!=='outfit'||accessory?.asset.kind!=='accessory')return '';
 const outfitVersion=(assetVersions as Record<string,string>)[outfit.templateId??''],accessoryVersion=(assetVersions as Record<string,string>)[accessory.templateId??accessory.id];
 const outfitId=outfit.asset.outfitId;
 const fit=fittedGarments.find(f=>f.companionId===companionId&&f.outfitId===outfitId&&f.bodySha256===body.preparedSha256&&f.sourceVersion===outfitVersion);
 if(!fit||!accessoryVersion)return '';
 return JSON.stringify({modelUrl,body:body.preparedSha256,recipe:body.recipeVersion,outfitItemId,accessoryItemId,outfitVersion,fit:fit.sha256,variant:outfit.asset.materialVariant,accessoryVersion});
}

/** What vouches for an outfit + accessory pair: an automated visual pass in the engineering review, a recorded
 * human review, or nothing yet. */
export type WardrobePairEvidence = "automated" | "human" | "none";
export function wardrobePairEvidence(requestedCompanionId:string,outfitItemId:string,accessoryItemId:string,modelUrl?:string,records:readonly WardrobeEngineeringReview[]=engineeringReviews):WardrobePairEvidence{
 const outfit=getWardrobeStoreItem(outfitItemId),accessory=getWardrobeStoreItem(accessoryItemId);
 const outfitAsset=outfit?.asset,accessoryAsset=accessory?.asset;
 if(outfitAsset?.kind!=='outfit'||accessoryAsset?.kind!=='accessory')return 'none';
 const outfitId=outfitAsset.outfitId;
 const record=records.find(r=>r.companionId===wardrobeBodyOwnerId(requestedCompanionId));
 const garment=record?.garments.find(g=>g.outfitId===outfitId);
 const pairCheck=`${outfitId}:${accessoryFitId(accessoryAsset.accessoryId)}`;
 if(record?.automated==='passed'&&garment?.visual==='passed'&&record.supplemental?.some(e=>e.check===pairCheck&&e.path.trim()))return 'automated';
 if(modelUrl&&isWardrobePairApproved(requestedCompanionId,outfitItemId,accessoryItemId,getWardrobePairVersion(requestedCompanionId,modelUrl,outfitItemId,accessoryItemId)))return 'human';
 return 'none';
}

/** Anything she earned she can wear, in any combination (owner, 2026-11-10: no human sign-off). A pair with no
 * automated evidence is still worn; it is flagged in the log so a broken look can be found, never refused. */
function flagUnverifiedPair(companionId:string,modelUrl:string,equipped:EquippedWardrobe):void{
 if(!equipped.outfitItemId||!equipped.accessoryItemId)return;
 if(wardrobePairEvidence(companionId,equipped.outfitItemId,equipped.accessoryItemId,modelUrl)!=='none')return;
 console.warn(` 🎮 [wardrobe-store] [pair] [unverified] companion=${companionId} outfit=${equipped.outfitItemId} accessory=${equipped.accessoryItemId}`);
}

export type WardrobeEquipStatus =
  | "equipped"
  | "not_owned"
  | "item_not_found"
  | "incompatible";

export function equipWardrobeItem(
  state: WardrobeStoreState,
  companionId: string,
  itemId: string,
  companionModelUrl: string,
  /** Testing mode (owner 2026-11-14): a human try-on, so fit is shown, never refused. */
  options: { testing?: boolean } = {},
): { state: WardrobeStoreState; status: WardrobeEquipStatus } {
  const item = getWardrobeStoreItem(itemId);
  if (!item) return { state, status: "item_not_found" };
  if (!state.ownedItemIds.includes(itemId)) {
    return { state, status: "not_owned" };
  }
  if (!options.testing && !isWardrobeStoreItemCompatible(item, companionModelUrl, companionId)) {
    return { state, status: "incompatible" };
  }

  const previous = state.equippedByCompanion[companionId] ?? {};
  const equipped =
    item.asset.kind === "accessory"
      ? { ...previous, accessoryItemId: item.id }
      : { ...previous, outfitItemId: item.id };
  flagUnverifiedPair(companionId,companionModelUrl,equipped);
  return {
    status: "equipped",
    state: {
      ...state,
      equippedByCompanion: {
        ...state.equippedByCompanion,
        [companionId]: equipped,
      },
    },
  };
}

function selectionFromItem(
  selection: WardrobeSelection,
  item: WardrobeStoreItem | undefined,
): WardrobeSelection {
  if (!item) return selection;
  return item.asset.kind === "accessory"
    ? { ...selection, accessoryId: item.asset.accessoryId }
    : {
        ...selection,
        outfitId: item.asset.outfitId,
        outfitMaterialVariant: item.asset.materialVariant,
      };
}

export function resolveEquippedWardrobeSelection(
  state: WardrobeStoreState,
  companionId: string,
  companionModelUrl: string,
  options: { testing?: boolean } = {},
): WardrobeSelection {
  const equipped = state.equippedByCompanion[companionId];
  const empty: WardrobeSelection = { accessoryId: "none", outfitId: "none" };
  if (!equipped) return empty;
  const accessory = getWardrobeStoreItem(equipped.accessoryItemId ?? "");
  const outfit = getWardrobeStoreItem(equipped.outfitItemId ?? "");
  // Testing mode draws whatever she put on; the renderer shows how it really fits (owner 2026-11-14).
  if (options.testing) return selectionFromItem(selectionFromItem(empty, accessory), outfit);
  const compatibleAccessory =
    accessory && isWardrobeStoreItemCompatible(accessory, companionModelUrl, companionId)
      ? accessory
      : undefined;
  const compatibleOutfit =
    outfit && isWardrobeStoreItemCompatible(outfit, companionModelUrl, companionId)
      ? outfit
      : undefined;
  return selectionFromItem(
    selectionFromItem(empty, compatibleAccessory),
    compatibleOutfit,
  );
}

export function isWardrobeOutfitCompatible(
  outfitId: WardrobeOutfitId,
  companionModelUrl: string,
  companionId: string,
) {
  if (outfitId === "none") return true;
  const item = WARDROBE_STORE_CATALOG.find(
    (candidate) =>
      candidate.asset.kind === "outfit" &&
      candidate.asset.outfitId === outfitId,
  );
  return Boolean(
    item && isWardrobeStoreItemCompatible(item, companionModelUrl, companionId),
  );
}

export function parseWardrobeStoreState(value: unknown): WardrobeStoreState | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<WardrobeStoreState>;
  const valid =
    candidate.version === 1 &&
    Array.isArray(candidate.ledger) &&
    Array.isArray(candidate.ownedItemIds) &&
    Boolean(candidate.equippedByCompanion) &&
    Array.isArray(candidate.preferenceEvents);
  if (!valid) return null;
  return {
    version: 1,
    ledger: candidate.ledger ?? [],
    ownedItemIds: candidate.ownedItemIds ?? [],
    savedItemIds: Array.isArray(candidate.savedItemIds) ? candidate.savedItemIds : [],
    equippedByCompanion: candidate.equippedByCompanion ?? {},
    preferenceEvents: candidate.preferenceEvents ?? [],
  };
}
