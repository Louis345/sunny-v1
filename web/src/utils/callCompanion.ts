/** The companion an earned call opens on: the one its address names (BUGS.md 2026-11-08), else the first. */
export function callCompanionIndex(entries: ReadonlyArray<{ id: string }>, search: string): number {
  const wanted = new URLSearchParams(search).get("companion")?.trim().toLowerCase();
  const index = wanted ? entries.findIndex(entry => entry.id.toLowerCase() === wanted) : -1;
  return index >= 0 ? index : 0;
}

/** The FaceTime door's call (owner, 2026-12-22): her own companion answers, and the kiosk token keeps the way back. */
export function facetimeDoorUrl(childId: string, companionId: string | null, search: string): string {
  const query = new URLSearchParams({ child: childId, callSource: "game_reward", relationshipState: "earned_reward", rewardId: "facetime_door", companion: companionId ?? "elli" });
  const token = new URLSearchParams(search).get("sunnyKioskToken");
  if (token) query.set("sunnyKioskToken", token);
  return `/companions?${query.toString()}`;
}

/**
 * What the call's portrait draws (BUGS.md 2026-11-08: a bought dress was missing in the call): in an earned
 * call, the dressable body wearing her outfit and accessory; otherwise the plain companion.
 */
export function callPortraitLook<E, V>(input: {
  shopEnabled: boolean; current: E; dressable: E | null; outfitId: string; accessoryId: string; materialVariant: V | null;
  /** The dressable body failed to load (2026-11-10, Princess had no face): draw her own model instead. */
  dressableFailed?: boolean;
}): { entry: E; outfitId: string; accessoryId: string; materialVariant: V | null } {
  if (!input.shopEnabled || !input.dressable || input.dressableFailed) return { entry: input.current, outfitId: "none", accessoryId: "none", materialVariant: null };
  return { entry: input.dressable, outfitId: input.outfitId, accessoryId: input.accessoryId, materialVariant: input.materialVariant };
}
