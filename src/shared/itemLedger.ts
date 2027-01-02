/**
 * The item ledger (wardrobe revamp PR 1, 2026-12-07): the one place every earnable item, its tier, coin price, season
 * window and status lives, with the chest, rarity-odds, call-time and price tables. Every screen, chest and purchase
 * reads these; no other file keeps a price. Values are the ones the kiosk ran before the move, unchanged.
 * The rules that use them (drops, seasons, the collection) stay in rewardCatalog.ts.
 */
import type { BossDropTier } from "./companionCareTypes";

/** Everything a child can earn (owner, 2026-11-07). She sees all of it, greyed out until a chest drops it,
 * so new content is one more entry here, never new plumbing. Rewards follow the learning; they never change
 * learning evidence or choose an educational step. Placeholder rarities and odds until the owner tunes them. */
export type RewardRarity = BossDropTier;
export type RewardItem = {
  id: string;
  kind: "game" | "outfit";
  name: string;
  icon: string;
  rarity: RewardRarity;
  /** A key of REWARD_GAMES in the game registry. */
  gameId?: string;
  /** An item id in the wardrobe store catalog. */
  wardrobeItemId?: string;
  /** Coins to buy it outright (the wardrobe store's price); absent means it can only be found in chests. */
  price?: number;
  /** Where she wears it: on her head (an accessory) or as her clothes. */
  slot?: "head" | "body";
  /** A seasonal drop: chests give it only inside the season's window; once won it is hers forever. */
  season?: string;
  /** A goal item (owner, 2026-12-02, reward-goals model): she sees it from the start, unlocks it by her own work
   * (the surprise room), then saves up and buys it. Never dropped by a chest. */
  goal?: true;
  /** A complete outfit (owner, 2027-01-01): a chest wins her the right to buy it, then she buys it. She can always see
   * it and try it on. */
  wonFirst?: true;
  /** A bonus-round prize (CHESS-01, owner 2026-12-12): only the bonus tutor's unlock grants it. Never dropped by a
   * chest, never offered before she owns it. */
  prize?: true;
  /** A game that takes over the whole call screen instead of the call's game tray (owner, 2026-12-09: chess). */
  fullScreen?: boolean;
};

/** A ledger row: a reward item, or one held back (awaiting a grown-up's try-on) that is never sold or dropped. */
export type LedgerItem = RewardItem & { status?: "awaiting_try_on" };

/** Christmas drop 2026 (owner, 2026-11-25): chest-only items, dropped Nov 27 to Jan 6 (inclusive). Opened early on 11-27 so the kids see it this weekend. */
export const CHRISTMAS_2026 = { id: "christmas-2026", name: "Christmas", from: "2026-11-27", until: "2027-01-06" } as const;
export const SEASON_WINDOWS: Readonly<Record<string, { from: string; until: string }>> = { [CHRISTMAS_2026.id]: CHRISTMAS_2026 };
const christmas = (wardrobeItemId: string, name: string, icon: string, rarity: RewardRarity, slot: "head" | "body"): RewardItem =>
  ({ id: `outfit:${wardrobeItemId}`, kind: "outfit", name, icon, rarity, wardrobeItemId, slot, season: CHRISTMAS_2026.id });

export const LEDGER_ITEMS: readonly LedgerItem[] = [
  { id: "game:asteroid", kind: "game", name: "Asteroid", icon: "🚀", rarity: "common", gameId: "asteroid" },
  { id: "game:space-frogger", kind: "game", name: "Space Frogger", icon: "🐸", rarity: "common", gameId: "space-frogger" },
  { id: "game:space-invaders", kind: "game", name: "Space Invaders", icon: "👾", rarity: "common", gameId: "space-invaders" },
  { id: "game:chess", kind: "game", name: "Chess", icon: "♟️", rarity: "legendary", gameId: "chess", prize: true, fullScreen: true },
  { id: "game:sea-battle", kind: "game", name: "Sea Battle", icon: "⚓", rarity: "legendary", gameId: "sea-battle", prize: true, fullScreen: true },
  { id: "game:air-hockey", kind: "game", name: "Air Hockey", icon: "🏒", rarity: "legendary", gameId: "air-hockey", prize: true, fullScreen: true },
  { id: "game:space-invaders-3d", kind: "game", name: "Space Invaders 3D", icon: "🛸", rarity: "legendary", gameId: "space-invaders-3d", prize: true, fullScreen: true },
  { id: "game:ninja-neko", kind: "game", name: "Ninja Neko", icon: "🥷", rarity: "legendary", gameId: "ninja-neko", prize: true, fullScreen: true },
  { id: "game:kingyo-sukui", kind: "game", name: "Kingyo Sukui", icon: "🐠", rarity: "legendary", gameId: "kingyo-sukui", prize: true, fullScreen: true },
  { id: "outfit:cat-ears", kind: "outfit", name: "Cat Ears", icon: "🐱", rarity: "common", wardrobeItemId: "cat-ears", price: 40 },
  { id: "outfit:royal-crown", kind: "outfit", name: "Royal Crown", icon: "👑", rarity: "common", wardrobeItemId: "royal-crown", price: 50 },
  { id: "outfit:star-halo", kind: "outfit", name: "Star Halo", icon: "✨", rarity: "rare", wardrobeItemId: "star-halo", price: 60 },
  { id: "outfit:comet-hoodie", kind: "outfit", name: "Comet Hoodie", icon: "🧥", rarity: "rare", wardrobeItemId: "comet-hoodie", price: 110 },
  { id: "outfit:constellation-blazer", kind: "outfit", name: "Constellation Blazer", icon: "🧥", rarity: "epic", wardrobeItemId: "constellation-blazer", price: 120 },
  { id: "outfit:navy-ribbon-dress", kind: "outfit", name: "Navy Ribbon Dress", icon: "👗", rarity: "epic", wardrobeItemId: "sleeveless-dress", price: 130 },
  { id: "outfit:teal-ribbon-dress", kind: "outfit", name: "Teal Ribbon Dress", icon: "👗", rarity: "epic", wardrobeItemId: "teal-ribbon-dress", price: 130 },
  { id: "outfit:plum-ribbon-dress", kind: "outfit", name: "Plum Ribbon Dress", icon: "👗", rarity: "epic", wardrobeItemId: "plum-ribbon-dress", price: 150 },
  { id: "outfit:rose-ribbon-dress", kind: "outfit", name: "Rose Ribbon Dress", icon: "👗", rarity: "legendary", wardrobeItemId: "rose-ribbon-dress", price: 150 },
  { id: "outfit:sky-ribbon-dress", kind: "outfit", name: "Sky Ribbon Dress", icon: "👗", rarity: "epic", wardrobeItemId: "sky-ribbon-dress", price: 130 },
  { id: "outfit:sunflower-ribbon-dress", kind: "outfit", name: "Sunflower Ribbon Dress", icon: "👗", rarity: "epic", wardrobeItemId: "sunflower-ribbon-dress", price: 140 },
  { id: "outfit:sunset-ribbon-dress", kind: "outfit", name: "Sunset Ribbon Dress", icon: "👗", rarity: "epic", wardrobeItemId: "sunset-ribbon-dress", price: 140 },
  christmas("santa-hat", "Santa Hat", "🎅", "common", "head"),
  christmas("elf-hat", "Elf Hat", "🧝", "common", "head"),
  christmas("earmuffs", "Snow Earmuffs", "❄️", "common", "head"),
  christmas("pompom-beanie", "Pom-pom Beanie", "🧶", "common", "head"),
  christmas("candy-cane-bow", "Candy Cane Bow", "🍬", "rare", "head"),
  christmas("jingle-bell-bow", "Jingle Bell Bow", "🔔", "rare", "head"),
  christmas("mistletoe-headband", "Mistletoe Headband", "🌿", "rare", "head"),
  christmas("gingerbread-clip", "Gingerbread Clip", "🍪", "rare", "head"),
  christmas("reindeer-antlers", "Reindeer Antlers", "🦌", "epic", "head"),
  christmas("holly-crown", "Holly Crown", "🎄", "epic", "head"),
  christmas("star-topper", "Tree-top Star", "⭐", "epic", "head"),
  christmas("snowflake-tiara", "Snowflake Tiara", "💎", "legendary", "head"),
  christmas("holly-ribbon-dress", "Holly Red Dress", "👗", "rare", "body"),
  christmas("evergreen-ribbon-dress", "Evergreen Dress", "👗", "rare", "body"),
  christmas("candy-cane-hoodie", "Candy Cane Hoodie", "🧥", "epic", "body"),
  christmas("evergreen-blazer", "Evergreen Blazer", "🧥", "epic", "body"),
  // Goal items (owner approved the kimonos, 2026-12-02): unlocked by the surprise room in this order, then bought.
  { id: "outfit:sakura-kimono", kind: "outfit", name: "Sakura Kimono", icon: "👘", rarity: "legendary", wardrobeItemId: "sakura-kimono", price: 1500, slot: "body", goal: true },
  { id: "outfit:wave-kimono", kind: "outfit", name: "Wave Kimono", icon: "👘", rarity: "legendary", wardrobeItemId: "wave-kimono", price: 1500, slot: "body", goal: true },
  // The kimono hair pieces (owner approved 2026-12-02, "the same procedure"): won after the kimonos, then 500 coins.
  { id: "outfit:sakura-pin", kind: "outfit", name: "Sakura Pin", icon: "🌸", rarity: "epic", wardrobeItemId: "sakura-pin", price: 500, slot: "head", goal: true },
  { id: "outfit:fan-clip", kind: "outfit", name: "Fan Clip", icon: "🪭", rarity: "epic", wardrobeItemId: "fan-clip", price: 500, slot: "head", goal: true },
  { id: "outfit:fox-mask", kind: "outfit", name: "Fox Mask", icon: "🦊", rarity: "epic", wardrobeItemId: "fox-mask", price: 500, slot: "head", goal: true },
  // Released 2026-12-27 (owner: no more waiting on a person for dresses; code and a rendered check decide). Held since 11/14.
  { id: "outfit:mint-ribbon-dress", kind: "outfit", name: "Mint Ribbon Dress", icon: "👗", rarity: "common", wardrobeItemId: "mint-ribbon-dress", price: 130 },
  { id: "outfit:lavender-ribbon-dress", kind: "outfit", name: "Lavender Ribbon Dress", icon: "👗", rarity: "common", wardrobeItemId: "lavender-ribbon-dress", price: 130 },
  { id: "outfit:ruby-ribbon-dress", kind: "outfit", name: "Ruby Ribbon Dress", icon: "👗", rarity: "rare", wardrobeItemId: "ruby-ribbon-dress", price: 140 },
  { id: "outfit:snow-ribbon-dress", kind: "outfit", name: "Snow Ribbon Dress", icon: "👗", rarity: "rare", wardrobeItemId: "snow-ribbon-dress", price: 140 },
  // The fashion show looks (owner, 2027-01-01: "just charge something to reflect that"): complete outfits, each for the
  // companion it was made for. Wings, or a cape with a crown, cost 600; the others 500. About a week and a half of boards.
  // Won from a chest first, then bought. Epic, because ordinary play almost never gives a legendary chest.
  { id: "outfit:ice-queen", kind: "outfit", name: "Snow Queen", icon: "👸", rarity: "epic", wardrobeItemId: "ice-queen", price: 600, slot: "body", wonFirst: true },
  { id: "outfit:midnight-bat", kind: "outfit", name: "Midnight Purple", icon: "🦇", rarity: "epic", wardrobeItemId: "midnight-bat", price: 600, slot: "body", wonFirst: true },
  { id: "outfit:cloud-wishes", kind: "outfit", name: "Wish Cloud", icon: "🌟", rarity: "epic", wardrobeItemId: "cloud-wishes", price: 600, slot: "body", wonFirst: true },
  { id: "outfit:animal-island", kind: "outfit", name: "Animal Island", icon: "🦋", rarity: "epic", wardrobeItemId: "animal-island", price: 600, slot: "body", wonFirst: true },
  { id: "outfit:chess-rival", kind: "outfit", name: "Checkmate", icon: "♟️", rarity: "epic", wardrobeItemId: "chess-rival", price: 600, slot: "body", wonFirst: true },
  { id: "outfit:strawberry-tower", kind: "outfit", name: "Strawberry Cake", icon: "🍓", rarity: "epic", wardrobeItemId: "strawberry-tower", price: 500, slot: "body", wonFirst: true },
  { id: "outfit:city-lights", kind: "outfit", name: "City Lights", icon: "🌃", rarity: "epic", wardrobeItemId: "city-lights", price: 500, slot: "body", wonFirst: true },
  { id: "outfit:endless-scarf", kind: "outfit", name: "The Endless Scarf", icon: "🧣", rarity: "epic", wardrobeItemId: "endless-scarf", price: 500, slot: "body", wonFirst: true },
  { id: "outfit:museum-of-treasure", kind: "outfit", name: "Everything Is Treasure", icon: "💎", rarity: "epic", wardrobeItemId: "museum-of-treasure", price: 500, slot: "body", wonFirst: true },
];

/** Everything she can earn now: the ledger without rows still held back. */
export const REWARD_CATALOG: readonly RewardItem[] = LEDGER_ITEMS.filter(item => item.status === undefined);

/** The ledger row for a wardrobe item, held-back rows included (the store's testing mode shows them). */
export function ledgerItemForWardrobe(wardrobeItemId: string): LedgerItem | undefined {
  return LEDGER_ITEMS.find(item => item.kind === "outfit" && item.wardrobeItemId === wardrobeItemId);
}

/** What coins buy (owner, 2026-11-07): coins must be scarce enough to mean something. One board pays about
 * 50-70 coins (option B, from the replay), enough for one or two treats, so she chooses or saves. */
export const PRICE_LIST = { gamePlay: 25, callMinutes5: 30 } as const;
/** Call time is rolled loot (owner, 2026-11-10): every finished stop's chest rolls one row. The common drop is
 * 10-20 seconds; a full minute is the rare drop. ONE tunable table: odds (`below`, cumulative) and amounts.
 * About 18 seconds a stop on average, so a board of six stops earns about two minutes of FaceTime. */
export const CALL_TIME_LOOT: ReadonlyArray<{ tier: RewardRarity; seconds: number; below: number }> = [
  { tier: "common", seconds: 10, below: 0.35 },
  { tier: "common", seconds: 15, below: 0.65 },
  { tier: "common", seconds: 20, below: 0.92 },
  { tier: "rare", seconds: 60, below: Infinity },
];
/** What each chest pays: coins always, call time from CALL_TIME_LOOT, and by chance a catalog item. */
/** Option B (owner, 2026-11-07), tuned on a replay of the girls' real history: about 50-70 coins a session,
 * so a call top-up or a game is a session's treat and a dress is a week's goal. */
export const CHEST_TABLE: Record<RewardRarity, { coins: number; coinRange: readonly [number, number]; bonusChance: number }> = {
  // Loot like World of Warcraft (owner, 2026-11-08): with ITEM_SHARE 0.75, an item drops from about 1/3 of
  // common chests, 1/2 of rare and 3/4 of epic and legendary.
  common: { coins: 8, coinRange: [5, 11], bonusChance: 0.45 },
  rare: { coins: 16, coinRange: [12, 20], bonusChance: 0.67 },
  epic: { coins: 30, coinRange: [24, 36], bonusChance: 1 },
  legendary: { coins: 60, coinRange: [50, 70], bonusChance: 1 },
};

/** Every chest is a surprise (owner, 2026-11-07, after a session): a stop's kind is only the floor; the chest
 * rolls its rarity from these odds, then its coins within that rarity's range. Average stays about 11 per stop. */
export const CHEST_RARITY_ODDS: ReadonlyArray<{ rarity: RewardRarity; below: number }> = [
  { rarity: "common", below: 0.7 },
  { rarity: "rare", below: 0.92 },
  { rarity: "epic", below: 0.99 },
  { rarity: "legendary", below: Infinity },
];
/** Of the lucky rolls, the share that drops a catalog item while she still has items to find. */
export const ITEM_SHARE = 0.75;

/** Each companion's wardrobe row (wardrobe revamp, 2026-12-07): her wishes in order (wardrobe item ids; the store
 * shows the first she does not own) and her taste as style tags, seeded from her persona. Facts for her model, not
 * rules: her opinions stay her own. A companion without a row has no wish card. */
export const COMPANION_CLOSET: Readonly<Record<string, { wishes: readonly string[]; taste: { loves: readonly string[]; dislikes: readonly string[] } }>> = {
  elli: { wishes: ["plum-ribbon-dress", "star-halo", "rose-ribbon-dress"], taste: { loves: ["sparkly", "celestial", "purple", "magical"], dislikes: ["brown"] } },
  matilda: { wishes: ["constellation-blazer", "sleeveless-dress", "star-halo"], taste: { loves: ["classic", "elegant", "blue"], dislikes: ["cute"] } },
  princess: { wishes: ["royal-crown", "star-halo"], taste: { loves: ["elegant", "royal", "gold"], dislikes: ["cozy"] } },
};
