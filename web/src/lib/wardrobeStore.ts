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
import { REWARD_CATALOG } from "../../../src/shared/rewardCatalog";

export type WardrobeAccessoryId = "none" | "crown" | "cat-ears" | "halo" | ChristmasAccessoryId | KimonoAccessoryId;
export type WardrobeOutfitId =
  | "none"
  | "sleeveless-dress"
  | "comet-hoodie"
  | "constellation-blazer";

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
      fit: "skinned_xwear";
      materialVariant: {
        id: string;
        tint: string;
        print?: "sakura" | "wave";
      };
    };

type WardrobeCompatibility =
  | { kind: "universal" }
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
      price: 130,
      styleTags: ["elegant", "navy", "classic", "ribbon"],
      material: { tint: "#ffffff" },
      qa: { status: "approved" },
    },
    {
      id: "plum-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Plum Ribbon Dress",
      price: 150,
      styleTags: ["elegant", "purple", "magical", "ribbon"],
      material: { tint: "#c878ff" },
      qa: { status: "approved" },
    },
    {
      id: "teal-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Teal Ribbon Dress",
      price: 130,
      styleTags: ["playful", "teal", "bright", "ribbon"],
      material: { tint: "#64ffd2" },
      qa: { status: "approved" },
    },
    {
      id: "rose-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Rose Ribbon Dress",
      price: 150,
      styleTags: ["cute", "rose", "sparkly", "ribbon"],
      material: { tint: "#ff8fb2" },
      qa: { status: "approved" },
    },
    // More colours of the same fitted dress (owner, 2026-11-12: "the rewards are never bland").
    {
      id: "sky-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Sky Ribbon Dress",
      price: 130,
      styleTags: ["classic", "blue", "bright", "ribbon"],
      material: { tint: "#7cc8ff" },
      qa: { status: "approved" },
    },
    {
      id: "sunflower-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Sunflower Ribbon Dress",
      price: 140,
      styleTags: ["bold", "gold", "royal", "ribbon"],
      material: { tint: "#ffd24a" },
      qa: { status: "approved" },
    },
    {
      id: "sunset-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Sunset Ribbon Dress",
      price: 140,
      styleTags: ["playful", "heroic", "bright", "ribbon"],
      material: { tint: "#ff8a4c" },
      qa: { status: "approved" },
    },
    // Waiting for Saori's try-on (owner, 2026-11-14): shown in testing mode only until priced in the reward catalog.
    {
      id: "mint-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Mint Ribbon Dress",
      price: 130,
      styleTags: ["calm", "green", "fresh", "ribbon"],
      material: { tint: "#7be0b5" },
      qa: { status: "approved" },
    },
    {
      id: "lavender-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Lavender Ribbon Dress",
      price: 130,
      styleTags: ["dreamy", "purple", "soft", "ribbon"],
      material: { tint: "#b9a2ff" },
      qa: { status: "approved" },
    },
    {
      id: "ruby-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Ruby Ribbon Dress",
      price: 140,
      styleTags: ["bold", "red", "royal", "ribbon"],
      material: { tint: "#e0384f" },
      qa: { status: "approved" },
    },
    {
      id: "snow-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Snow Ribbon Dress",
      price: 140,
      styleTags: ["elegant", "white", "classic", "ribbon"],
      material: { tint: "#f4f6ff" },
      qa: { status: "approved" },
    },
    // Christmas drop 2026 (owner, 2026-11-25): chest-only, so no reward price; the shop price here is never charged.
    {
      id: "holly-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Holly Red Dress",
      price: 0,
      styleTags: ["christmas", "red", "festive", "ribbon"],
      material: { tint: "#e8323f" },
      qa: { status: "approved" },
    },
    {
      id: "evergreen-ribbon-dress",
      templateId: "ribbon-dress",
      name: "Evergreen Dress",
      price: 0,
      styleTags: ["christmas", "green", "festive", "ribbon"],
      material: { tint: "#36b864" },
      qa: { status: "approved" },
    },
    // Kimono outfit (owner, 2026-12-02): the ribbon dress printed in code, with an obi tied around its measured waist
    // (kimonoGarment.ts). Waiting for Saori's try-on; planned price just above the dearest dress (150), since the obi comes with it.
    {
      id: "sakura-kimono",
      templateId: "ribbon-dress",
      name: "Sakura Kimono",
      price: 160,
      styleTags: ["kimono", "red", "pink", "flower", "elegant"],
      material: { tint: "#c8283c", print: "sakura" },
      qa: { status: "approved" },
      fitsOn: KIMONO_OUTFIT_FITS.fitsOn,
    },
    {
      id: "wave-kimono",
      templateId: "ribbon-dress",
      name: "Wave Kimono",
      price: 160,
      styleTags: ["kimono", "blue", "classic", "elegant"],
      material: { tint: "#1f2b6b", print: "wave" },
      qa: { status: "approved" },
      fitsOn: KIMONO_OUTFIT_FITS.fitsOn,
    },
  ],
});

export const WARDROBE_STORE_CATALOG: readonly WardrobeStoreItem[] = [
  {
    id: "royal-crown",
    name: "Royal Crown",
    icon: "👑",
    price: 50,
    styleTags: ["gold", "royal", "sparkly", "bold"],
    asset: { kind: "accessory", accessoryId: "crown" },
    compatibility: { kind: "universal" },
  },
  {
    id: "cat-ears",
    name: "Cat Ears",
    icon: "🐱",
    price: 40,
    styleTags: ["cute", "playful", "purple", "magical"],
    asset: { kind: "accessory", accessoryId: "cat-ears" },
    compatibility: { kind: "universal" },
  },
  {
    id: "star-halo",
    name: "Star Halo",
    icon: "✨",
    price: 60,
    styleTags: ["celestial", "sparkly", "gold", "magical"],
    asset: { kind: "accessory", accessoryId: "halo" },
    compatibility: { kind: "universal" },
  },
  ...RIBBON_DRESS_VARIANTS,
  // Fitted and approved on the prepared bodies; priced 2026-11-12 so the shop shows them.
  ...([
    {id: "comet-hoodie", name: "Comet Hoodie", icon: "🧥", price: 110, styleTags: ["playful", "celestial", "bold", "cozy"]},
    {id: "constellation-blazer", name: "Constellation Blazer", icon: "🧥", price: 120, styleTags: ["classic", "elegant", "celestial", "blue"]},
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
    id: candidate.id, name: candidate.name, icon: "🧥", price: 0, styleTags: candidate.styleTags,
    templateId: candidate.outfitId,
    asset: {kind: "outfit" as const, outfitId: candidate.outfitId, fit: "skinned_xwear" as const,
      materialVariant: {id:candidate.id,tint:candidate.tint}},
    compatibility: {kind: "approved_body_profiles" as const,bodyProfileIds:preparedBodies.map(body => body.bodyProfileId)},
  })),
  // Christmas headwear (owner, 2026-11-25), built in code like the crown and worn with the crown's fit.
  ...CHRISTMAS_ACCESSORY_IDS.map(id => {
    const reward = REWARD_CATALOG.find(row => row.wardrobeItemId === id);
    return {
      id, name: reward?.name ?? id, icon: reward?.icon ?? "🎄", price: 0, styleTags: ["christmas", "festive"],
      asset: { kind: "accessory" as const, accessoryId: id },
      compatibility: { kind: "universal" as const },
    };
  }),
  // Kimono set (owner, 2026-12-02), built in code and worn with the crown's fit. Year-round, so once Saori approves
  // a piece it is sold at this price and drops from chests like the crown (planned tier: pin and fan common, mask rare).
  // Offered only on the bodies where the review photos show it fitting (docs/wardrobe/kimono-review): it floats off
  // Melty's and Towa's smaller heads (pin, mask), hides in Kefla's hair, and half-hides in Tene's buns (fan).
  ...([
    { id: "sakura-pin", name: "Sakura Pin", icon: "🌸", price: 45, styleTags: ["kimono", "pink", "cute", "flower"],
      fitsOn: ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "tene-long-arm-v1"] },
    { id: "fan-clip", name: "Fan Clip", icon: "🪭", price: 50, styleTags: ["kimono", "red", "elegant", "dance"],
      fitsOn: ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "melty-compact-v1", "towa-athletic-v1"] },
    { id: "fox-mask", name: "Fox Mask", icon: "🦊", price: 60, styleTags: ["kimono", "festival", "playful", "mystery"],
      fitsOn: ["sunny-standard-v1", "vroid-slim-v1", "princess-tall-v1", "yukari-long-leg-v1", "tene-long-arm-v1"] },
  ] as const).map(({ fitsOn, ...piece }) => ({
    ...piece,
    asset: { kind: "accessory" as const, accessoryId: piece.id },
    compatibility: { kind: "approved_body_profiles" as const, bodyProfileIds: fitsOn },
  })),
] as const;

export type CompanionStoreDesire = {
  id: string;
  label: string;
  styleTags: readonly string[];
  matchingItemIds: readonly string[];
};

type CompanionStoreProfile = {
  favoriteStyleTags: readonly string[];
  desires: readonly CompanionStoreDesire[];
};

const COMPANION_STORE_PROFILES: Readonly<Record<string, CompanionStoreProfile>> = {
  elli: {
    favoriteStyleTags: ["celestial", "sparkly", "magical", "purple"],
    desires: [
      {
        id: "elli-celestial-headpiece",
        label: "a celestial headpiece",
        styleTags: ["celestial", "sparkly"],
        matchingItemIds: ["star-halo"],
      },
      {
        id: "elli-elegant-outfit",
        label: "an elegant new outfit",
        styleTags: ["elegant", "dress"],
        matchingItemIds: ["sleeveless-dress"],
      },
    ],
  },
  matilda: {
    favoriteStyleTags: ["classic", "elegant", "blue", "magical"],
    desires: [
      {
        id: "matilda-elegant-outfit",
        label: "a clever, classic outfit",
        styleTags: ["classic", "elegant"],
        matchingItemIds: ["sleeveless-dress"],
      },
      {
        id: "matilda-magical-accessory",
        label: "one magical finishing touch",
        styleTags: ["magical"],
        matchingItemIds: ["star-halo", "cat-ears"],
      },
    ],
  },
  kefla: {
    favoriteStyleTags: ["bold", "gold", "heroic"],
    desires: [
      {
        id: "kefla-bold-crown",
        label: "something bold and gold",
        styleTags: ["bold", "gold"],
        matchingItemIds: ["royal-crown"],
      },
    ],
  },
  melty: {
    favoriteStyleTags: ["cute", "playful", "sparkly"],
    desires: [
      {
        id: "melty-playful-ears",
        label: "a playful new accessory",
        styleTags: ["cute", "playful"],
        matchingItemIds: ["cat-ears"],
      },
    ],
  },
  princess: {
    favoriteStyleTags: ["royal", "gold", "elegant"],
    desires: [
      {
        id: "princess-royal-crown",
        label: "a royal golden crown",
        styleTags: ["royal", "gold"],
        matchingItemIds: ["royal-crown"],
      },
    ],
  },
  tene: {
    favoriteStyleTags: ["celestial", "bold", "purple"],
    desires: [
      {
        id: "tene-celestial-halo",
        label: "a bright cosmic accessory",
        styleTags: ["celestial", "bold"],
        matchingItemIds: ["star-halo"],
      },
    ],
  },
  towa: {
    favoriteStyleTags: ["playful", "magical", "purple"],
    desires: [
      {
        id: "towa-magical-ears",
        label: "something quietly magical",
        styleTags: ["magical", "purple"],
        matchingItemIds: ["cat-ears"],
      },
    ],
  },
  yukari: {
    favoriteStyleTags: ["cute", "purple", "magical"],
    desires: [
      {
        id: "yukari-cat-ears",
        label: "cat ears with extra personality",
        styleTags: ["cute", "purple"],
        matchingItemIds: ["cat-ears"],
      },
    ],
  },
};

const DEFAULT_STORE_PROFILE: CompanionStoreProfile = {
  favoriteStyleTags: ["magical"],
  desires: [
    {
      id: "default-magical-accessory",
      label: "a magical accessory",
      styleTags: ["magical"],
      matchingItemIds: ["star-halo", "cat-ears"],
    },
  ],
};

export type WardrobeOpinionVerdict = "love" | "like" | "unsure" | "reject";

export type CompanionShoppingMood = {
  id: string;
  label: string;
  favoredStyleTags: readonly string[];
  avoidedStyleTags: readonly string[];
};

export type CompanionItemOpinion = {
  verdict: WardrobeOpinionVerdict;
  reasons: string[];
  companionConsentsToWear: boolean;
};

export type CompanionShoppingVisit = {
  id: string;
  companionId: string;
  mood: CompanionShoppingMood;
  itemOpinions: Record<string, CompanionItemOpinion>;
};

const COMPANION_SHOPPING_MOODS: readonly CompanionShoppingMood[] = [
  {
    id: "dreamy",
    label: "dreamy and cosmic",
    favoredStyleTags: ["celestial", "magical", "sparkly", "purple"],
    avoidedStyleTags: ["classic", "royal"],
  },
  {
    id: "adventurous",
    label: "bold and adventurous",
    favoredStyleTags: ["bold", "heroic", "playful", "gold"],
    avoidedStyleTags: ["classic", "elegant"],
  },
  {
    id: "polished",
    label: "polished and elegant",
    favoredStyleTags: ["elegant", "classic", "royal", "blue"],
    avoidedStyleTags: ["playful", "heroic"],
  },
  {
    id: "whimsical",
    label: "cute and whimsical",
    favoredStyleTags: ["cute", "playful", "magical", "sparkly"],
    avoidedStyleTags: ["bold", "classic"],
  },
] as const;

function stableWardrobeHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function matchingTags(
  item: WardrobeStoreItem,
  candidates: readonly string[],
): string[] {
  const candidateSet = new Set(candidates);
  return item.styleTags.filter((tag) => candidateSet.has(tag));
}

/**
 * Creates code-owned companion opinions for one store visit. The seed makes
 * the mood and verdicts stable during that visit while allowing a later visit
 * to feel different. The lowest-ranked 40% get a "not for me today" opinion, which she says but which never
 * blocks the child (owner, 2026-11-12: locked items looked broken to the kids).
 */
export function createCompanionShoppingVisit(input: {
  companionId: string;
  items: readonly WardrobeStoreItem[];
  state: WardrobeStoreState;
  visitSeed: string;
}): CompanionShoppingVisit {
  const profile = COMPANION_STORE_PROFILES[input.companionId] ?? DEFAULT_STORE_PROFILE;
  const mood =
    COMPANION_SHOPPING_MOODS[
      stableWardrobeHash(`${input.companionId}:${input.visitSeed}`) %
        COMPANION_SHOPPING_MOODS.length
    ];
  const desire = resolveCompanionStoreDesire(input.companionId, input.state);
  const ranked = input.items
    .map((item) => {
      const favoriteMatches = matchingTags(item, profile.favoriteStyleTags);
      const moodMatches = matchingTags(item, mood.favoredStyleTags);
      const moodConflicts = matchingTags(item, mood.avoidedStyleTags);
      const desireMatch = desire.matchingItemIds.includes(item.id);
      const score =
        (desireMatch ? 4 : 0) +
        favoriteMatches.length * 2 +
        moodMatches.length * 3 -
        moodConflicts.length * 4 +
        (input.state.ownedItemIds.includes(item.id) ? 0.75 : 0) +
        (input.state.savedItemIds.includes(item.id) ? 0.5 : 0) +
        (stableWardrobeHash(`${input.visitSeed}:${item.id}`) % 100) / 100;
      return {
        item,
        score,
        desireMatch,
        favoriteMatches,
        moodMatches,
        moodConflicts,
      };
    })
    .sort((left, right) => left.score - right.score || left.item.id.localeCompare(right.item.id));
  const rejectionCount =
    ranked.length <= 1
      ? 0
      : Math.min(ranked.length - 1, Math.max(1, Math.round(ranked.length * 0.4)));
  const rejectedItemIds = new Set(
    ranked.slice(0, rejectionCount).map(({ item }) => item.id),
  );
  const highestAcceptedScore = ranked
    .filter(({ item }) => !rejectedItemIds.has(item.id))
    .reduce((highest, { score }) => Math.max(highest, score), Number.NEGATIVE_INFINITY);
  const itemOpinions: Record<string, CompanionItemOpinion> = {};

  for (const entry of ranked) {
    const rejected = rejectedItemIds.has(entry.item.id);
    const verdict: WardrobeOpinionVerdict = rejected
      ? "reject"
      : entry.score === highestAcceptedScore
        ? "love"
        : entry.score >= 3
          ? "like"
          : "unsure";
    const reasons = rejected
      ? entry.moodConflicts.length > 0
        ? [`not feeling ${entry.moodConflicts[0]} today`]
        : [`wants something more ${mood.favoredStyleTags[0]} today`]
      : entry.desireMatch
        ? ["matches the current wish"]
        : entry.moodMatches.length > 0
          ? [`in a ${entry.moodMatches[0]} mood`]
          : entry.favoriteMatches.length > 0
            ? [`always likes ${entry.favoriteMatches[0]}`]
            : ["curious about a different style"];
    itemOpinions[entry.item.id] = {
      verdict,
      reasons,
      companionConsentsToWear: true,
    };
  }

  return {
    id: `wardrobe-visit-${stableWardrobeHash(`${input.companionId}:${input.visitSeed}`).toString(36)}`,
    companionId: input.companionId,
    mood,
    itemOpinions,
  };
}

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

/** New items waiting for a grown-up's try-on in testing mode (owner, 2026-11-14). They stay out of the kids' shop
 * (no reward price) until approved; then the id leaves this list and gets its price in the reward catalog. */
export const AWAITING_TRY_ON_ITEM_IDS: readonly string[] = ["mint-ribbon-dress", "lavender-ribbon-dress", "ruby-ribbon-dress", "snow-ribbon-dress",
  "sakura-pin", "fan-clip", "fox-mask", "sakura-kimono", "wave-kimono"];

export function getCompatibleWardrobeItems(
  catalog: readonly WardrobeStoreItem[],
  companionModelUrl: string,
  companionId: string,
) {
  return catalog.filter((item) =>
    isWardrobeStoreItemCompatible(item, companionModelUrl, companionId),
  );
}

export function getWardrobeBalance(state: WardrobeStoreState) {
  return state.ledger.reduce((total, entry) => total + entry.amount, 0);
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

export type WardrobePurchaseStatus =
  | "purchased"
  | "duplicate"
  | "already_owned"
  | "item_not_found"
  | "incompatible"
  | "insufficient_funds";

export function purchaseWardrobeItem(
  state: WardrobeStoreState,
  input: {
    itemId: string;
    companionId: string;
    companionModelUrl: string;
    transactionId: string;
    occurredAt: string;
  },
): { state: WardrobeStoreState; status: WardrobePurchaseStatus } {
  if (state.ledger.some((entry) => entry.id === input.transactionId)) {
    return { state, status: "duplicate" };
  }
  const item = getWardrobeStoreItem(input.itemId);
  if (!item) return { state, status: "item_not_found" };
  if (!isWardrobeStoreItemCompatible(item, input.companionModelUrl, input.companionId)) {
    return { state, status: "incompatible" };
  }
  if (state.ownedItemIds.includes(item.id)) {
    return { state, status: "already_owned" };
  }
  if (getWardrobeBalance(state) < item.price) {
    return { state, status: "insufficient_funds" };
  }
  return {
    status: "purchased",
    state: {
      ...state,
      ledger: [
        ...state.ledger,
        {
          id: input.transactionId,
          type: "purchase",
          amount: -item.price,
          itemId: item.id,
          companionId: input.companionId,
          occurredAt: input.occurredAt,
        },
      ],
      ownedItemIds: [...state.ownedItemIds, item.id],
      savedItemIds: state.savedItemIds.filter((itemId) => itemId !== item.id),
    },
  };
}

export type WardrobeSaveStatus =
  | "saved"
  | "already_saved"
  | "already_owned"
  | "item_not_found"
  | "incompatible";

export function saveWardrobeItemForLater(
  state: WardrobeStoreState,
  itemId: string,
  companionModelUrl: string,
  companionId: string,
): { state: WardrobeStoreState; status: WardrobeSaveStatus } {
  const item = getWardrobeStoreItem(itemId);
  if (!item) return { state, status: "item_not_found" };
  if (!isWardrobeStoreItemCompatible(item, companionModelUrl, companionId)) {
    return { state, status: "incompatible" };
  }
  if (state.ownedItemIds.includes(itemId)) {
    return { state, status: "already_owned" };
  }
  if (state.savedItemIds.includes(itemId)) {
    return { state, status: "already_saved" };
  }
  return {
    status: "saved",
    state: { ...state, savedItemIds: [...state.savedItemIds, itemId] },
  };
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

export function clearEquippedWardrobe(
  state: WardrobeStoreState,
  companionId: string,
): WardrobeStoreState {
  const equippedByCompanion = { ...state.equippedByCompanion };
  delete equippedByCompanion[companionId];
  return { ...state, equippedByCompanion };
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

export function resolveWardrobeItemSelection(
  item: WardrobeStoreItem,
): WardrobeSelection {
  return selectionFromItem(
    { accessoryId: "none", outfitId: "none" },
    item,
  );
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

export function resolveCompanionStoreDesire(
  companionId: string,
  state: WardrobeStoreState,
): CompanionStoreDesire {
  const profile = COMPANION_STORE_PROFILES[companionId] ?? DEFAULT_STORE_PROFILE;
  const active = profile.desires.find((desire) =>
    desire.matchingItemIds.every(
      (itemId) => !state.ownedItemIds.includes(itemId),
    ),
  );
  // Once her listed wishes are owned, she wishes for unowned items in her favourite styles (owner, 2026-11-12:
  // the wish is the goal the child works toward, so it never runs out while the shop has something left).
  return (
    active ?? {
      id: `${companionId}-explore-new-style`,
      label: "something that feels new",
      styleTags: profile.favoriteStyleTags,
      matchingItemIds: WARDROBE_STORE_CATALOG.filter((item) =>
        !state.ownedItemIds.includes(item.id) && item.styleTags.some((tag) => profile.favoriteStyleTags.includes(tag)),
      ).map((item) => item.id),
    }
  );
}

export function recordWardrobeInteraction(
  state: WardrobeStoreState,
  event: WardrobePreferenceEvent,
): WardrobeStoreState {
  if (state.preferenceEvents.some((candidate) => candidate.id === event.id)) {
    return state;
  }
  return {
    ...state,
    preferenceEvents: [...state.preferenceEvents, event],
  };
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

export function isWardrobeStoreState(value: unknown): value is WardrobeStoreState {
  return parseWardrobeStoreState(value) !== null;
}
