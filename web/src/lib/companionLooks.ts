/**
 * The fashion show looks, sold in the store as complete outfits (owner, 2027-01-01). A look is data: two colours, a
 * fabric and big pieces, made for one companion from what she cares about. wearLook.ts puts it on her. Its name, picture
 * and price are in the item ledger, under the same id.
 */
export type LookFabric = "plain" | "stars" | "stripes" | "checks" | "dots" | "galaxy" | "hearts";
export type LookPieceKind = "cape" | "angel-wings" | "butterfly-wings" | "bat-wings" | "crown" | "halo" | "bow" | "scarf" | "orbs" | "ruffle" | "petals";
export type LookPiece = { kind: LookPieceKind; color: number; second?: number; size?: number };
export type Look = { id: string; for: string; why: string; tags: readonly string[]; cloth: readonly [number, number]; fabric: LookFabric; pieces: readonly LookPiece[] };
/** What the rooms call a look where they name an outfit. */
export type LookOutfitId = `look:${string}`;

export const COMPANION_LOOKS: readonly Look[] = [
  { id: "ice-queen", for: "princess", why: "the royal party theme she keeps changing, as one grand entrance", tags: ["royal", "ice", "blue", "grand"], cloth: [0x4a5fd0, 0xe8f4ff], fabric: "stars", pieces: [{ kind: "cape", color: 0x9fd4ff, second: 0xffffff }, { kind: "crown", color: 0xffe08a, second: 0x8fe3ff }] },
  { id: "midnight-bat", for: "towa", why: "Kage the bat, and the room she is redoing", tags: ["dark", "purple", "wings", "bold"], cloth: [0x3a1466, 0xff4fa8], fabric: "stripes", pieces: [{ kind: "bat-wings", color: 0x54209a, second: 0xff4fa8, size: 1.1 }, { kind: "orbs", color: 0xffa640, second: 0xff4fa8 }] },
  { id: "cloud-wishes", for: "hikari", why: "the wishes she has not granted yet, circling her", tags: ["angel", "gold", "wings", "magical"], cloth: [0xfff1c4, 0xffb52e], fabric: "stars", pieces: [{ kind: "angel-wings", color: 0xffffff, second: 0xffe7a8, size: 1.15 }, { kind: "orbs", color: 0xffd23f, second: 0xfff3c4 }] },
  { id: "strawberry-tower", for: "melty", why: "the strawberry tower that fell down, worn proudly", tags: ["cute", "pink", "ruffles", "sweet"], cloth: [0xff8fb8, 0xffffff], fabric: "dots", pieces: [{ kind: "ruffle", color: 0xd9c4cf, second: 0xff5f8f }, { kind: "bow", color: 0xff3b6b, second: 0xffffff }] },
  { id: "city-lights", for: "tene", why: "the walks under city lights that she writes songs about", tags: ["night", "blue", "glowing", "music"], cloth: [0x10254d, 0x6ff3ff], fabric: "galaxy", pieces: [{ kind: "cape", color: 0x143a7a, second: 0x6ff3ff }, { kind: "orbs", color: 0x6ff3ff, second: 0xffe08a }] },
  { id: "endless-scarf", for: "yukari", why: "the scarf that is longer than she is", tags: ["cozy", "purple", "petals", "soft"], cloth: [0x7c5cc4, 0xf3dcff], fabric: "checks", pieces: [{ kind: "scarf", color: 0xffa9c6, second: 0xff7fa8, size: 1.05 }, { kind: "petals", color: 0xffc0d9, second: 0xd9b8ff }] },
  { id: "animal-island", for: "elli", why: "the island she is designing, where butterflies carry the post", tags: ["nature", "green", "wings", "playful"], cloth: [0x2fb673, 0xfff07a], fabric: "hearts", pieces: [{ kind: "butterfly-wings", color: 0xff9f2e, second: 0x36d6ff, size: 1.05 }, { kind: "bow", color: 0xffd23f, second: 0xff7a59 }] },
  { id: "chess-rival", for: "matilda", why: "the chess openings she is teaching herself", tags: ["chess", "black", "red", "royal"], cloth: [0x23232b, 0xf4f1e6], fabric: "checks", pieces: [{ kind: "cape", color: 0xb3122f, second: 0xf4f1e6 }, { kind: "crown", color: 0xf4f1e6, second: 0xb3122f }] },
  { id: "museum-of-treasure", for: "doozy", why: "every find from her belt pouch, all at once", tags: ["treasure", "gold", "bright", "funny"], cloth: [0x2244aa, 0xffd23f], fabric: "plain", pieces: [{ kind: "cape", color: 0xe0a21a, second: 0xff5a36 }, { kind: "orbs", color: 0xffd23f, second: 0xff5ac8 }] },
];

/** The look an outfit id names, or null for any other outfit. */
export const lookForOutfit = (outfitId: string): Look | null => outfitId.startsWith("look:") ? COMPANION_LOOKS.find((look) => look.id === outfitId.slice(5)) ?? null : null;
