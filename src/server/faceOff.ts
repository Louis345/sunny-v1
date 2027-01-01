import { assignCompanion, FIRST_STAGE, grantFaceOffRow, readFaceOffGrants, readFaceOffs, recordFaceOffRow, type FaceOffRound } from "../chart/companionAssignment";
import { familyDay } from "../utils/familyCalendar";
import { getChildChart } from "../profiles/childChart";
import { CompanionRegistry } from "../prompts/companions/registry";
import type { CompanionWearing } from "../shared/companionCareTypes";
import { barFull, barSections, type SubjectDoor } from "../shared/subjectDoor";
import { subjectDoorsFromChart } from "./subjectDoors";

/**
 * The face-off behind the big door (companion swap). Her own work toward her tests fills her one bar; each bar she
 * fills earns one face-off between her companion and a challenger she picks. She is the judge. Code owns the truth
 * here: whether one is offered, who may be in it, and what the result changes. What the companions say is theirs.
 */
/** `wearing` is what she dressed this companion in, from her chart: every room she stands in dresses her the same way. */
export type FaceOffContestant = { id: string; name: string; body: string; wearing: CompanionWearing | null };
export type FaceOffOffer = {
  available: boolean; reason?: "no_bar" | "bar_not_full" | "already_held" | "no_challenger";
  /** The bar she filled: the same id for as long as her tests are the same, so one bar earns one face-off. */
  offerId: string | null; current: FaceOffContestant; challengers: FaceOffContestant[];
  /** The stages of her battles so far, oldest first. */
  stagesSeen: string[];
};
export type FaceOffResult =
  | { ok: true; changed: boolean; companionId: string }
  | { ok: false; reason: "no_bar" | "bar_not_full" | "no_such_offer" | "unknown_challenger" | "winner_not_in_face_off" | "no_chart" };
type Options = { rootDir?: string; doors?: SubjectDoor[]; nowIso?: string };

/** The id of the bar she filled: its subjects and their test days. New tests make a new bar, and a new face-off. */
export function barOfferId(doors: SubjectDoor[]): string | null {
  const parts = doors.flatMap((door) => (door.testPlan && door.testPlan.repsToPass > 0 ? [`${door.domain}@${door.testPlan.testDate}`] : [])).sort();
  return parts.length ? `bar:${parts.join("|")}` : null;
}

/** Every companion who can stand in a face-off: marked ready for it in her own file, with her own body and voice. */
function contestants(wearing: (id: string) => CompanionWearing | null): FaceOffContestant[] {
  return CompanionRegistry.getAll().filter((companion) => companion.faceOff === true && companion.vrmPath && companion.voiceId)
    .map((companion) => ({ id: companion.id, name: companion.name, body: companion.vrmPath, wearing: wearing(companion.id) }));
}

export function faceOffOffer(childId: string, opts: Options = {}): FaceOffOffer {
  const chart = getChildChart(childId, opts.rootDir ? { rootDir: opts.rootDir } : undefined);
  const doors = opts.doors ?? subjectDoorsFromChart(chart), sections = barSections(doors), barId = barOfferId(doors);
  const past = readFaceOffs(chart.childId), held = new Set(past.map((row) => row.offerId));
  // Her own filled bar comes first. Otherwise one the owner opened for her early, if it has not been held yet.
  const earned = Boolean(barId) && barFull(sections) && !held.has(barId!);
  const granted = earned ? undefined : readFaceOffGrants(chart.childId).map((row) => row.offerId).filter((id) => !held.has(id)).at(-1);
  const offerId = granted ?? barId;
  const wearing = (id: string) => chart.companionCare.plan.inventory.wearing?.[id] ?? null;
  const current: FaceOffContestant = { id: chart.companion.presetId, name: chart.companion.displayName, body: chart.companion.config.vrmUrl, wearing: wearing(chart.companion.presetId) };
  const challengers = contestants(wearing).filter((companion) => companion.id !== current.id);
  const reason = !challengers.length ? "no_challenger" as const
    : granted || earned ? undefined
      : !sections.length || !barId ? "no_bar" as const
        : !barFull(sections) ? "bar_not_full" as const : "already_held" as const;
  return { available: !reason, ...(reason && { reason }), offerId, current, challengers, stagesSeen: past.map((row) => row.stage ?? FIRST_STAGE) };
}

/**
 * The owner opens one face-off for her before her bar is full (his call; the same idea as opening a waiting tutor
 * challenge early). One per family day. It is his grant with its date; it never changes her reps or her bar.
 */
export function grantFaceOff(childId: string, opts: { nowIso?: string } = {}): { ok: true; offerId: string } | { ok: false; reason: "no_chart" } {
  const at = opts.nowIso ?? new Date().toISOString(), offerId = `owner:${familyDay(at)}`;
  const outcome = grantFaceOffRow(childId.trim().toLowerCase(), { offerId, by: "owner", at });
  return outcome === "written" || outcome === "duplicate" ? { ok: true, offerId } : { ok: false, reason: "no_chart" };
}

/**
 * Her verdict. The face-off is recorded once per offer; her companion changes only when the challenger won. A repeated
 * confirm for the same offer gives the first answer again and writes nothing new.
 */
export function recordFaceOff(childId: string, input: { offerId: string; challengerId: string; winnerId: string; stars: { current: number; challenger: number }; rounds?: FaceOffRound[]; seconds?: number; stage?: string }, opts: Options = {}): FaceOffResult {
  const chart = getChildChart(childId, opts.rootDir ? { rootDir: opts.rootDir } : undefined);
  const held = readFaceOffs(chart.childId).find((row) => row.offerId === input.offerId);
  if (held) {
    // Finish a change a crash interrupted: the face-off row is there, the assignment row may not be.
    if (held.winnerId !== held.currentId) assignCompanion(chart.childId, { companionId: held.winnerId, fromCompanionId: held.currentId, via: "door_swap", at: held.at });
    return { ok: true, changed: held.winnerId !== held.currentId, companionId: held.winnerId };
  }
  const offer = faceOffOffer(childId, opts);
  if (offer.reason === "no_bar" || offer.reason === "bar_not_full") return { ok: false, reason: offer.reason };
  if (!offer.available || offer.offerId !== input.offerId) return { ok: false, reason: "no_such_offer" };
  const challengerId = input.challengerId.trim().toLowerCase(), winnerId = input.winnerId.trim().toLowerCase();
  if (!offer.challengers.some((challenger) => challenger.id === challengerId)) return { ok: false, reason: "unknown_challenger" };
  if (winnerId !== offer.current.id && winnerId !== challengerId) return { ok: false, reason: "winner_not_in_face_off" };
  const at = opts.nowIso ?? new Date().toISOString(), clamp = (stars: number) => Math.max(0, Math.min(9, Math.floor(Number(stars) || 0)));
  const outcome = recordFaceOffRow(chart.childId, { offerId: input.offerId, currentId: offer.current.id, challengerId, winnerId, starsCurrent: clamp(input.stars.current), starsChallenger: clamp(input.stars.challenger), at,
    ...(/^[a-z0-9-]{3,40}$/.test(input.stage ?? "") && { stage: input.stage }), ...(input.rounds?.length && { rounds: input.rounds }), ...(input.seconds && { seconds: Math.max(0, Math.min(7200, Math.round(input.seconds))) }) });
  if (outcome === "blocked" || outcome === "failed") return { ok: false, reason: "no_chart" };
  const changed = winnerId !== offer.current.id;
  if (changed && assignCompanion(chart.childId, { companionId: winnerId, fromCompanionId: offer.current.id, via: "door_swap", at }) === "failed") return { ok: false, reason: "no_chart" };
  return { ok: true, changed, companionId: winnerId };
}
