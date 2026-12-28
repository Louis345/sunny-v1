import type { CompanionEventPayload } from "../../../src/shared/companionTypes";
import { COMPANION_MANIFEST } from "./companions.generated";

/** Her power-up move as her own file describes it (a `battle_aura`), or null when she has none. */
export function powerUpMove(companionId: string | null | undefined): { animation?: string; audioUrl?: string } | null {
  const move = COMPANION_MANIFEST.find((entry) => entry.id === companionId)?.showroom?.signatureMove;
  return move?.vfx.includes("battle_aura") ? move : null;
}

export const canPowerUp = (companionId: string | null | undefined): boolean => powerUpMove(companionId) !== null;

function numericMetadataValue(
  metadata: Record<string, unknown> | undefined,
  keys: string[],
): number | null {
  if (!metadata) return null;
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return null;
}

function newestEvent(events: CompanionEventPayload[]): CompanionEventPayload | null {
  return events.reduce<CompanionEventPayload | null>((latest, event) => {
    if (!latest || event.timestamp >= latest.timestamp) return event;
    return latest;
  }, null);
}

function streakFromEvents(events: CompanionEventPayload[]): number | null {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const streak = numericMetadataValue(events[i]?.metadata, [
      "correctStreak",
      "streak",
    ]);
    if (streak != null) return streak;
  }
  return null;
}

/** How strongly her power burns for a run of right answers: 0 (off) to 1. A miss puts it out. */
export function streakPower({
  companionId,
  correctStreak,
  companionEvents = [],
}: {
  companionId: string | null | undefined;
  correctStreak?: number | null;
  companionEvents?: CompanionEventPayload[];
}): number {
  if (!canPowerUp(companionId)) return 0;

  const newest = newestEvent(companionEvents);
  if (newest?.trigger === "wrong_answer") return 0;

  const streak =
    typeof correctStreak === "number" && Number.isFinite(correctStreak)
      ? correctStreak
      : streakFromEvents(companionEvents) ?? 0;

  if (streak >= 5) return 1;
  if (streak >= 3) return 0.78;
  if (streak >= 2) return 0.52;
  return 0;
}
