/**
 * The closet and store's item rules (wardrobe revamp PR 2, 2026-12-07). Pure: which items each room shows, how each
 * store item is got, and her companion's wish. Every price and tier comes from the item ledger; fit comes from the
 * wardrobe store's fit check (only what renders on her).
 */
import { COMPANION_MANIFEST } from "../../companion/companions.generated";
import { COMPANION_CLOSET, LEDGER_ITEMS, type LedgerItem, type RewardRarity } from "../../../../src/shared/itemLedger";
import { resolvePreparedWardrobePresentation } from "../../lib/wardrobeBodyProfiles";
import { lookForOutfit } from "../../lib/companionLooks";
import { WARDROBE_STORE_CATALOG, isWardrobeStoreItemCompatible, type WardrobeStoreItem } from "../../lib/wardrobeStore";

export type ClosetSlot = "clothes" | "head";
export type ClosetShape = "dress" | "hoodie" | "blazer" | "crown" | "cat" | "halo";
export type ClosetItem = {
  /** The wardrobe item id (what her chart's wearing and the dresser use). */
  id: string;
  /** The ledger's reward id (what the purchase route and her owned list use). */
  rewardId: string;
  name: string;
  /** The ledger's picture for items with no drawn shape (the Christmas and kimono pieces). */
  icon: string;
  slot: ClosetSlot;
  shape: ClosetShape | null;
  colour: string;
  tier: RewardRarity;
  /** Coins to buy it; null when it is never sold (chest-only). */
  price: number | null;
  season?: string;
  /** What unlocks it before it can be bought; absent when nothing has to. */
  unlockedBy?: "surprise room" | "chest";
  styleTags: readonly string[];
  storeItem: WardrobeStoreItem;
};

const OUTFIT_SHAPE: Record<string, ClosetShape> = { "sleeveless-dress": "dress", "comet-hoodie": "hoodie", "constellation-blazer": "blazer" };
/** A garment's own colour when its tint is white (white means "no dye": the fitted garment's original colours). */
const UNDYED_COLOUR: Record<string, string> = { "sleeveless-dress": "#26306b", "comet-hoodie": "#6b5bd6", "constellation-blazer": "#1d2a5c" };
const ACCESSORY_SHAPE: Record<string, { shape: ClosetShape; colour: string }> = {
  crown: { shape: "crown", colour: "#ffc93c" },
  "cat-ears": { shape: "cat", colour: "#7c3aed" },
  halo: { shape: "halo", colour: "#ffe27a" },
};

function toClosetItem(row: LedgerItem, storeItem: WardrobeStoreItem): ClosetItem {
  const asset = storeItem.asset;
  const accessory = asset.kind === "accessory" ? ACCESSORY_SHAPE[asset.accessoryId] : undefined;
  return {
    id: storeItem.id,
    rewardId: row.id,
    name: row.name,
    icon: row.icon,
    slot: asset.kind === "outfit" ? "clothes" : "head",
    shape: asset.kind === "outfit" ? lookForOutfit(asset.outfitId) ? null : OUTFIT_SHAPE[asset.outfitId] ?? "dress" : accessory?.shape ?? null,
    colour: asset.kind === "outfit"
      ? (asset.materialVariant.tint.toLowerCase() === "#ffffff" ? UNDYED_COLOUR[asset.outfitId] ?? "#8a7fd6" : asset.materialVariant.tint)
      : accessory?.colour ?? "#ffffff",
    tier: row.rarity,
    price: row.price ?? null,
    ...(row.season ? { season: row.season } : {}),
    ...(row.goal ? { unlockedBy: "surprise room" as const } : row.wonFirst ? { unlockedBy: "chest" as const } : {}),
    styleTags: storeItem.styleTags,
    storeItem,
  };
}

/** Every wearable item in the ledger. Items held back for a grown-up's try-on appear only in testing mode. */
export function closetItems(options: { testing: boolean }): ClosetItem[] {
  return LEDGER_ITEMS.flatMap((row) => {
    if (row.kind !== "outfit" || !row.wardrobeItemId) return [];
    if (row.status === "awaiting_try_on" && !options.testing) return [];
    const storeItem = WARDROBE_STORE_CATALOG.find((item) => item.id === row.wardrobeItemId);
    return storeItem ? [toClosetItem(row, storeItem)] : [];
  });
}

/** Every companion she can call, on the body the closet dresses (the showroom's wardrobe model rule). */
const FIT_ROSTER = COMPANION_MANIFEST.filter((entry) => !entry.introOnly).map((entry) => ({
  id: entry.id,
  name: entry.name,
  modelUrl: resolvePreparedWardrobePresentation(entry.id)?.bodyModelUrl ?? entry.companionConfig?.vrmUrl ?? entry.vrmUrl,
}));

export type ClosetCompanion = { id: string; modelUrl: string };
export type WornBy = { id: string; name: string };

/** Which other companions can wear this item, by the fit check the store uses (only what renders). */
export function whoCanWear(item: ClosetItem, exceptCompanionId: string): WornBy[] {
  return FIT_ROSTER
    .filter((companion) => companion.id !== exceptCompanionId && isWardrobeStoreItemCompatible(item.storeItem, companion.modelUrl, companion.id))
    .map(({ id, name }) => ({ id, name }));
}

export type ShelfEntry = { item: ClosetItem; fits: boolean; wornBy: WornBy[] };

/**
 * One shelf. The closet: every item she owns; one that does not fit this companion shows dimmed with who can wear it,
 * never hidden (epic decision 22). The store: what she does not own yet and that fits this companion.
 * Testing mode lends everything and checks no fit.
 */
export function closetShelf(items: readonly ClosetItem[], options: {
  view: "closet" | "store"; slot: ClosetSlot; owned: ReadonlySet<string>; companion: ClosetCompanion; testing?: boolean;
}): ShelfEntry[] {
  const fitsHer = (item: ClosetItem) => options.testing === true || isWardrobeStoreItemCompatible(item.storeItem, options.companion.modelUrl, options.companion.id);
  // The looks made for her stand first: the shelf scrolls, and at its end no one would find them.
  const made = (item: ClosetItem) => Number(item.storeItem.compatibility.kind === "companion");
  return items.filter((item) => item.slot === options.slot).sort((a, b) => made(b) - made(a)).flatMap((item) => {
    const owned = options.owned.has(item.id);
    if (options.view === "closet") {
      if (!owned) return [];
      const fits = fitsHer(item);
      return [{ item, fits, wornBy: fits ? [] : whoCanWear(item, options.companion.id) }];
    }
    if (owned || !fitsHer(item)) return [];
    return [{ item, fits: true, wornBy: [] }];
  });
}

export type BuyState = "owned" | "buy" | "short" | "locked" | "chest_only";

/** How she gets a store item now. `unlocked` holds the ledger reward ids her own work has unlocked. */
export function buyState(item: ClosetItem, her: { owned: ReadonlySet<string>; unlocked: ReadonlySet<string>; coins: number }): BuyState {
  if (her.owned.has(item.id)) return "owned";
  if (item.price === null) return "chest_only";
  if (item.unlockedBy && !her.unlocked.has(item.rewardId)) return "locked";
  return her.coins < item.price ? "short" : "buy";
}

/** Her one wish: the first of her ledger wishes the child does not own yet; null when she has none. */
export function companionWish(companionId: string, owned: ReadonlySet<string>): string | null {
  return COMPANION_CLOSET[companionId]?.wishes.find((id) => !owned.has(id)) ?? null;
}

/** Her taste from the ledger, as facts for her model. */
export function companionTaste(companionId: string): { loves: string[]; dislikes: string[] } | null {
  const row = COMPANION_CLOSET[companionId];
  return row ? { loves: [...row.taste.loves], dislikes: [...row.taste.dislikes] } : null;
}
