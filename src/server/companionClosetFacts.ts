/**
 * Closet and store facts for her talk (owner, 2026-12-06: "I want to see if the companions have agency").
 * Code only states what is true on the screen: what she wears, what is being tried on her, the child's coins,
 * her taste seed, her one wish, and every item with colour, tier, price, whether it is owned and whether it is locked. There are no
 * moods, verdicts or lines for her to say: whatever she likes, dislikes or wants comes from her persona.
 */

export type ShowroomClosetItemFact = {
  name: string;
  slot: "clothes" | "head";
  colour: string;
  tier: string;
  /** Null: not sold in the store (earned from a Boss or Quest, or a chest). */
  price: number | null;
  owned: boolean;
  styleTags: string[];
  season?: string;
  /** A goal item (the kimono set): sold only after the child unlocks it by her own work. */
  locked?: boolean;
};

export type ShowroomClosetFacts = {
  screen: "closet" | "store";
  coins: number;
  wearing: { clothes: string | null; head: string | null };
  tryingOn: string[];
  taste?: { loves: string[]; dislikes: string[] };
  wish?: { name: string; colour: string; tier: string; price: number | null } | null;
  items: ShowroomClosetItemFact[];
  /** What just happened on the screen (a tap, a purchase), when this turn is a reaction rather than her words. */
  event?: string;
};

const MAX_TEXT = 60;
const MAX_EVENT = 240;
const MAX_ITEMS = 80;
const MAX_TAGS = 8;

function text(value: unknown, max = MAX_TEXT): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

function textList(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.map((entry) => text(entry)).filter((entry): entry is string => Boolean(entry)).slice(0, max);
}

function price(value: unknown): number | null | undefined {
  if (value === null) return null;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined;
}

function item(value: unknown): ShowroomClosetItemFact | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const name = text(raw.name);
  const cost = price(raw.price);
  if (!name || (raw.slot !== "clothes" && raw.slot !== "head") || cost === undefined || typeof raw.owned !== "boolean") return null;
  const season = text(raw.season);
  return {
    name,
    slot: raw.slot,
    colour: text(raw.colour, 20) ?? "unknown",
    tier: text(raw.tier, 20) ?? "unknown",
    price: cost,
    owned: raw.owned,
    styleTags: textList(raw.styleTags, MAX_TAGS) ?? [],
    ...(season ? { season } : {}),
    ...(raw.locked === true ? { locked: true } : {}),
  };
}

/** Undefined when the screen sent none; null when what it sent is malformed (the route answers 400). */
export function resolveClosetFacts(value: unknown): ShowroomClosetFacts | undefined | null {
  if (value == null) return undefined;
  if (typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (raw.screen !== "closet" && raw.screen !== "store") return null;
  if (typeof raw.coins !== "number" || !Number.isFinite(raw.coins) || raw.coins < 0) return null;
  if (!Array.isArray(raw.items)) return null;
  const wearing = (raw.wearing && typeof raw.wearing === "object" ? raw.wearing : {}) as Record<string, unknown>;
  const tasteRaw = raw.taste && typeof raw.taste === "object" ? (raw.taste as Record<string, unknown>) : null;
  const wishRaw = raw.wish && typeof raw.wish === "object" ? (raw.wish as Record<string, unknown>) : null;
  const wishName = wishRaw ? text(wishRaw.name) : null;
  const wishPrice = wishRaw ? price(wishRaw.price) : undefined;
  const event = text(raw.event, MAX_EVENT);
  return {
    screen: raw.screen,
    coins: Math.floor(raw.coins),
    wearing: { clothes: text(wearing.clothes), head: text(wearing.head) },
    tryingOn: textList(raw.tryingOn, 4) ?? [],
    ...(tasteRaw ? { taste: { loves: textList(tasteRaw.loves, MAX_TAGS) ?? [], dislikes: textList(tasteRaw.dislikes, MAX_TAGS) ?? [] } } : {}),
    wish: wishName ? { name: wishName, colour: text(wishRaw!.colour, 20) ?? "unknown", tier: text(wishRaw!.tier, 20) ?? "unknown", price: wishPrice ?? null } : null,
    items: raw.items.slice(0, MAX_ITEMS).map(item).filter((entry): entry is ShowroomClosetItemFact => Boolean(entry)),
    ...(event ? { event } : {}),
  };
}

const lockedText = (entry: ShowroomClosetItemFact) =>
  entry.locked ? " | locked: unlocked by the child's own work first, then bought with coins" : "";

const priceText = (value: number | null) => (value === null ? "not for sale (earned from a Boss or Quest)" : `${value} coins`);

/** Her prompt's closet/store facts: what is true right now, nothing she should think or say. */
export function closetFactLines(facts: ShowroomClosetFacts): string[] {
  const lines = [
    `Closet and store facts (code-provided truth right now; the screen shows the ${facts.screen}):`,
    `You are wearing: clothes = ${facts.wearing.clothes ?? "your own clothes"}; on your head = ${facts.wearing.head ?? "nothing"}.`,
    `Being tried on you right now (not bought): ${facts.tryingOn.join(", ") || "nothing"}.`,
    `The child's coins (her real saved coins): ${facts.coins}.`,
    "The child controls spending. You may express a preference, but you cannot buy, promise a purchase, pressure the child, or treat your wish as spending authority.",
  ];
  if (facts.taste) {
    lines.push(`Your own taste, seeded from your persona: you love ${facts.taste.loves.join(", ") || "nothing listed"}; you dislike ${facts.taste.dislikes.join(", ") || "nothing listed"}.`);
  }
  lines.push(facts.wish
    ? `Your wish: the ${facts.wish.name} (${facts.wish.colour}, ${facts.wish.tier}, ${priceText(facts.wish.price)}).`
    : "Your wish: none right now.");
  lines.push("Every item in the closet and store (name | slot | colour | tier | price | owned | style):");
  for (const entry of facts.items) {
    lines.push(`- ${entry.name} | ${entry.slot} | ${entry.colour} | ${entry.tier} | ${priceText(entry.price)} | ${entry.owned ? "owned" : "not owned"} | ${entry.styleTags.join(", ") || "-"}${entry.season ? ` | ${entry.season}` : ""}${lockedText(entry)}`);
  }
  if (facts.event) lines.push(`Just now on the screen (this is not the child's words): ${facts.event}`);
  return lines;
}

/** The items she named in her reply, for the turn log (read afterwards to judge her agency; never changes her turn). */
export function closetItemsNamed(reply: string, facts: ShowroomClosetFacts): string[] {
  const lower = reply.toLowerCase();
  return facts.items.filter((entry) => lower.includes(entry.name.toLowerCase())).map((entry) => entry.name);
}
