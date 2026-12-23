import { getChildChart } from "../profiles/childChart";
import { saveCompanionCarePlan } from "../profiles/companionCarePlan";
import { CompanionRegistry } from "../prompts/companions/registry";
import type { CompanionWearing } from "../shared/companionCareTypes";

/**
 * Who is with her now, from her chart and nowhere else (owner, 2026-12-23: "everything is pulled from one area; this is a
 * hard rule"). Every 3D room and game asks for this card. A call writes who she is calling on her chart; a game is never told.
 */
export type CompanionCard = { companionId: string; name: string; vrmUrl: string; voiceId: string; wearing: CompanionWearing | null };
type Opts = { rootDir?: string; nowIso?: string };
/** A call that never said goodbye (the kiosk lost power) stops counting after this long. */
const CALL_FORGOTTEN_MS = 3 * 60 * 60 * 1000;
const chartOf = (childId: string, opts: Opts) => getChildChart(childId, opts.rootDir ? { rootDir: opts.rootDir } : {});
const registered = (companionId: string) => CompanionRegistry.getAll().find((row) => row.id === companionId);

export function companionCardForChild(childId: string, opts: Opts = {}): CompanionCard {
  const chart = chartOf(childId, opts);
  const { calling, inventory } = chart.companionCare.plan;
  const saved = chart.companion.config.companionId;
  const age = calling ? Date.parse(opts.nowIso ?? new Date().toISOString()) - Date.parse(calling.at) : NaN;
  const visiting = calling && calling.companionId !== saved && age < CALL_FORGOTTEN_MS ? registered(calling.companionId) : undefined;
  const companionId = visiting?.id ?? saved;
  const definition = visiting ?? registered(saved);
  if (!definition) console.warn(` 🎮 [companion] [current] [no-registry-voice] child=${childId} companion=${saved}`);
  // The card carries what she wears (owner, 2026-11-25), so every 3D room dresses her the same way.
  const wearing = inventory.wearing?.[companionId] ?? null;
  const card = { companionId, name: visiting?.name ?? (chart.companion.displayName || definition?.name || ""), vrmUrl: visiting?.vrmPath ?? chart.companion.config.vrmUrl, voiceId: definition?.voiceId ?? "", wearing };
  console.log(` 🎮 [companion] [current] [ok] child=${childId} companion=${companionId} on-call=${visiting ? "visiting" : "no-visit"} saved=${saved} vrm=${card.vrmUrl} outfit=${wearing?.outfitItemId ?? "own"} accessory=${wearing?.accessoryItemId ?? "none"}`);
  return card;
}

/** Writes on her chart that a call opened, or that it ended. False when nobody knows that companion. */
export function recordCallForChild(childId: string, companionId: string, open: boolean, opts: Opts = {}): boolean {
  if (!registered(companionId)) {
    console.warn(` 🎮 [companion] [call] [refused] child=${childId} companion=${companionId} reason=unknown_companion`);
    return false;
  }
  const chart = chartOf(childId, opts);
  const { calling, ...plan } = chart.companionCare.plan;
  if (!open && calling?.companionId !== companionId) return true; // a late goodbye never ends a newer call
  saveCompanionCarePlan(chart, open ? { ...plan, calling: { companionId, at: opts.nowIso ?? new Date().toISOString() } } : plan);
  console.log(` 🎮 [companion] [call] [${open ? "opened" : "ended"}] child=${childId} companion=${companionId}`);
  return true;
}
