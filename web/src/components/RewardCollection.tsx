import { CHRISTMAS_2026, collectionView, type CollectionEntry, type RewardItem, type RewardRarity } from "../../../src/shared/rewardCatalog";
import "./RewardCollection.css";

const RARITY_NAME: Record<RewardRarity, string> = { common: "Common", rare: "Rare", epic: "Epic", legendary: "Legendary" };
/** A seasonal set (Christmas 2026) is its own row, first; everything else is grouped by kind. */
const SECTIONS: Array<{ key: string; kind: RewardItem["kind"] | "season"; title: string; holds: (entry: CollectionEntry) => boolean }> = [
  { key: "christmas", kind: "season", title: "🎄 Christmas", holds: entry => entry.item.season === CHRISTMAS_2026.id },
  { key: "game", kind: "game", title: "8-bit games", holds: entry => !entry.item.season && entry.item.kind === "game" },
  { key: "outfit", kind: "outfit", title: "Outfits", holds: entry => !entry.item.season && entry.item.kind === "outfit" },
];
/** A tutor prize is a surprise until its own curtain opens (2026-12-27). */
const hidden = (item: RewardItem, owned: boolean) => !owned && item.prize === true;
const percent = (chance: number) => `${(Math.round(chance * 1000) / 10).toString()}%`;

/** Everything she can earn (owner, 2026-11-07): owned in colour with Play or Wear, the rest greyed out with the
 * chest most likely to drop it and the real odds, so she knows what she is playing for. */
/** Wardrobe PR 2 (2026-12-07): the closet now dresses her; this collection serves the in-call games panel. */
export function RewardCollection({ ownedIds, onUse, kinds, nowIso }: {
  ownedIds: readonly string[]; onUse?: (item: RewardItem) => void; kinds?: ReadonlyArray<RewardItem["kind"]>; nowIso?: string;
}) {
  const entries = collectionView(ownedIds, nowIso).filter(entry => !kinds || kinds.includes(entry.item.kind));
  const found = entries.filter(entry => entry.owned).length;
  return (
    <div className="reward-collection">
      <header className="reward-collection__header">
        <h2>Your Collection</h2>
        <span className="reward-collection__count">{`${found} of ${entries.length} found`}</span>
        <div className="reward-collection__bar" aria-hidden="true"><span style={{ width: `${entries.length ? (found / entries.length) * 100 : 0}%` }} /></div>
      </header>
      {SECTIONS.filter(section => entries.some(section.holds)).map(section => (
        <section key={section.key} className="reward-collection__section" data-testid={`reward-section-${section.key}`} data-season={section.kind === "season" ? section.key : undefined}>
          <h3>{section.title}</h3>
          <div className="reward-collection__grid">
            {entries.filter(section.holds).map(({ item, owned, bestChest, bestChance }) => (
              <div key={item.id} className="reward-tile" data-testid={`reward-tile-${item.id}`} data-rarity={item.rarity} data-locked={owned ? "false" : "true"}>
                <span className="reward-tile__icon" aria-hidden="true">{hidden(item, owned) ? "❓" : item.icon}</span>
                {owned ? null : <span className="reward-tile__lock" aria-hidden="true">{bestChance ? "🎁" : "🔒"}</span>}
                <span className="reward-tile__rarity">{RARITY_NAME[item.rarity]}</span>
                <span className="reward-tile__name">{hidden(item, owned) ? "Surprise" : item.name}</span>
                {owned ? (
                  <button type="button" className="reward-tile__use" onClick={() => onUse?.(item)}>{item.kind === "game" ? "Play" : "Wear"}</button>
                ) : (
                  <span className="reward-tile__where">{item.goal ? `Fill the test bar · ${item.price} 🪙` : item.prize ? "Bonus star prize" : bestChest && bestChance ? `${RARITY_NAME[bestChest]} chest · ${percent(bestChance)}` : "Not in chests yet"}</span>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
