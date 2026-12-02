import type { RewardItem, RewardRarity } from "../../../src/shared/rewardCatalog";
import "./TryOnTray.css";

/**
 * The try-on room for the kids (owner 2026-11-15 mock): one row over the live companion, no scrolling, no lists, almost
 * no words. Each thing she owns that fits this companion is a circle in its real colour; tapping it dresses her at
 * once. Locked things show the chest they come from. Things she owns that do not fit this companion still show
 * (2026-11-28: Ila thought her items were gone on Yukari), dimmed, never worn, with a tiny tag of who can wear them.
 */
export type FitsOnCompanion = { id: string; name: string };
export type TryOnEntry = { item: RewardItem; owned: boolean; fits: boolean; fitsOn?: readonly FitsOnCompanion[]; tint?: string; chest?: RewardRarity; worn: boolean;
  /** A goal item not yet hers (reward goals, 2026-12-02): locked until the surprise room unlocks it, then buyable. */
  goal?: "locked" | "unlocked" };

/** Who can wear this: one small face-circle per companion (her initial; no portrait images exist yet). */
export function FitsOnTags({ companions }: { companions: readonly FitsOnCompanion[] }) {
  if (companions.length === 0) return null;
  return (
    <span className="fits-on-tags">
      {companions.slice(0, 3).map(companion => (
        <span key={companion.id} className="fits-on-tag" data-testid={`fits-on-${companion.id}`} role="img" aria-label={`Fits ${companion.name}`}>
          {companion.name.slice(0, 1)}
        </span>
      ))}
    </span>
  );
}

export function TryOnTray({ entries, onWear, onLocked, onBuy, onNoFit, onOriginal, onClose, companionName }: {
  entries: readonly TryOnEntry[];
  onWear: (item: RewardItem) => void;
  onLocked?: (entry: TryOnEntry) => void;
  /** A tap on an unlocked goal item she has not bought: asks to buy it with her saved coins. */
  onBuy?: (item: RewardItem) => void;
  /** A tap on an owned item this companion cannot wear: never wears it (owner 11/12: only what renders). */
  onNoFit?: (entry: TryOnEntry) => void;
  onOriginal: () => void;
  onClose: () => void;
  companionName: string;
}) {
  // Owned items show on every companion; ones this body cannot wear are dimmed with who can (Ila 11/28: her Santa set vanished on Yukari).
  const shown = entries.filter(entry => entry.item.kind === "outfit" && !entry.item.season && !(entry.item.goal && !entry.owned));
  // Goal items she has not bought yet: their own row, a dark named shape until unlocked, then in colour with a price.
  // A goal item that does not fit this companion is left out here; it shows on the companions it fits.
  const goals = entries.filter(entry => entry.item.kind === "outfit" && entry.item.goal && !entry.owned && entry.fits);
  // A seasonal set (Christmas 2026) is a second row of its own shapes, greyed until she wins each (no padlocks, no words).
  const season = entries.filter(entry => entry.item.kind === "outfit" && entry.item.season);
  return (
    <div className="try-on-tray" role="dialog" aria-label={`${companionName}’s closet`} data-testid="try-on-tray">
      <button type="button" className="try-on-tray__close" aria-label="Close" onClick={onClose}>✕</button>
      <div className="try-on-tray__row">
        <button type="button" className="try-on-tray__item try-on-tray__original" aria-label="Her own clothes" onClick={onOriginal}>↺</button>
        {shown.map(entry => entry.owned && !entry.fits ? (
          <button key={entry.item.id} type="button" className="try-on-tray__item try-on-tray__nofit" data-testid={`try-on-${entry.item.id}`} data-worn="false" data-fits="false"
            aria-disabled="true" aria-label={entry.item.name} style={entry.tint ? { backgroundColor: entry.tint } : undefined} onClick={() => onNoFit?.(entry)}>
            <span aria-hidden="true">{entry.item.icon}</span>
            <FitsOnTags companions={entry.fitsOn ?? []} />
          </button>
        ) : entry.owned ? (
          <button key={entry.item.id} type="button" className="try-on-tray__item" data-testid={`try-on-${entry.item.id}`} data-worn={entry.worn ? "true" : "false"}
            aria-label={`Wear ${entry.item.name}`} style={entry.tint ? { backgroundColor: entry.tint } : undefined} onClick={() => onWear(entry.item)}>
            <span aria-hidden="true">{entry.item.icon}</span>
          </button>
        ) : (
          <button key={entry.item.id} type="button" className="try-on-tray__item try-on-tray__locked" data-testid={`try-on-${entry.item.id}`} data-chest={entry.chest ?? "none"}
            aria-label={`${entry.item.name}, locked`} onClick={() => onLocked?.(entry)}>
            <span aria-hidden="true">🔒</span>
          </button>
        ))}
      </div>
      {goals.length ? (
        <div className="try-on-tray__row try-on-tray__goals" data-testid="try-on-goal-row">
          {goals.map(entry => entry.goal === "unlocked" ? (
            <button key={entry.item.id} type="button" className="try-on-tray__item try-on-tray__goal" data-testid={`try-on-${entry.item.id}`} data-goal="unlocked"
              aria-label={`Buy ${entry.item.name} for ${entry.item.price} coins`} style={entry.tint ? { backgroundColor: entry.tint } : undefined} onClick={() => onBuy?.(entry.item)}>
              <span aria-hidden="true">{entry.item.icon}</span>
              <small>{entry.item.name}</small>
              <small>🪙 {entry.item.price}</small>
            </button>
          ) : (
            <button key={entry.item.id} type="button" className="try-on-tray__item try-on-tray__greyed try-on-tray__goal" data-testid={`try-on-${entry.item.id}`} data-goal="locked"
              data-shape="greyed" aria-label={`${entry.item.name}, locked`} onClick={() => onLocked?.(entry)}>
              <span aria-hidden="true">{entry.item.icon}</span>
              <small>{entry.item.name}</small>
            </button>
          ))}
        </div>
      ) : null}
      {season.length ? (
        <div className="try-on-tray__row try-on-tray__season" data-testid="try-on-season-row" data-season={season[0]!.item.season}>
          {season.map(entry => entry.owned && !entry.fits ? (
            <button key={entry.item.id} type="button" className="try-on-tray__item try-on-tray__nofit" data-testid={`try-on-${entry.item.id}`} data-worn="false" data-fits="false"
              aria-disabled="true" aria-label={entry.item.name} style={entry.tint ? { backgroundColor: entry.tint } : undefined} onClick={() => onNoFit?.(entry)}>
              <span aria-hidden="true">{entry.item.icon}</span>
              <FitsOnTags companions={entry.fitsOn ?? []} />
            </button>
          ) : entry.owned ? (
            <button key={entry.item.id} type="button" className="try-on-tray__item" data-testid={`try-on-${entry.item.id}`} data-worn={entry.worn ? "true" : "false"}
              aria-label={`Wear ${entry.item.name}`} style={entry.tint ? { backgroundColor: entry.tint } : undefined} onClick={() => onWear(entry.item)}>
              <span aria-hidden="true">{entry.item.icon}</span>
            </button>
          ) : (
            <button key={entry.item.id} type="button" className="try-on-tray__item try-on-tray__greyed" data-testid={`try-on-${entry.item.id}`} data-shape="greyed"
              data-chest={entry.chest ?? "none"} aria-label={`${entry.item.name}, not found yet`} onClick={() => onLocked?.(entry)}>
              <span aria-hidden="true">{entry.item.icon}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
