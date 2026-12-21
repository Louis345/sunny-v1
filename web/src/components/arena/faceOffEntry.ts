import type { Contestant } from "./contract";

/**
 * How she gets to the face-off and back (companion swap). The face-off is its own place behind the big door, like the
 * call page: the homework app is not mounted there, so nothing else runs behind it.
 */
export type OfferContestant = { id: string; name: string; body: string };
export type FaceOffOffer = { ok?: boolean; available: boolean; reason?: string; offerId: string | null; current: OfferContestant; challengers: OfferContestant[] };

const withToken = (search: string, child: string): URLSearchParams => {
  const next = new URLSearchParams({ child }), token = new URLSearchParams(search).get("sunnyKioskToken")?.trim();
  if (token) next.set("sunnyKioskToken", token);
  return next;
};
/** The face-off page for this child, keeping the kiosk's token. */
export const faceOffUrl = (childId: string, search: string): string => `/face-off?${withToken(search, childId.trim().toLowerCase())}`;
/** Her board, from the face-off page. Null when the page was opened without a child. */
export function boardUrlFromFaceOff(search: string): string | null {
  const child = new URLSearchParams(search).get("child")?.trim().toLowerCase();
  return child ? `/?${withToken(search, child)}` : null;
}

/**
 * The hallway takes her to the face-off by itself once per offer and browser session, after her chest. If she leaves
 * without finishing, it does not pull her back in again and again; the offer is still hers next time the app starts.
 */
export function shouldEnterFaceOff(offer: Pick<FaceOffOffer, "available" | "offerId"> | null, entered: (key: string) => boolean): boolean {
  return Boolean(offer?.available && offer.offerId && !entered(`sunny-face-off-entered:${offer.offerId}`));
}
/**
 * When the hallway may ask whether a face-off is offered: she is in the hallway, not on her way through a door, and
 * the big door's own ceremony (its finale, her chest, her goal card) is not on screen. The door does not have to be
 * open: the server alone decides, and the owner may have opened one for her early.
 */
export const hallwayMayAskForFaceOff = (state: { inHallway: boolean; onWay: boolean; finale: boolean; chestShown: boolean; goalCardShown: boolean }): boolean =>
  state.inHallway && !state.onWay && !state.finale && !state.chestShown && !state.goalCardShown;
export const enteredKey = (offerId: string) => `sunny-face-off-entered:${offerId}`;

const COLORS = [0xffb347, 0xb08cff, 0xff8fb8, 0x6fe0ff, 0x9be564, 0xffd23f, 0xff7a59, 0x8a63e6, 0x3fb2a4];
/** Each companion's own dance. One who has none listed celebrates with the victory dance. */
const DANCES: Record<string, string> = { elli: "silly_dancing", matilda: "salsa_dancing", hikari: "salsa_dancing", melty: "hip_hop_dancing" };
/** A companion as the Arena needs her: the server says who she is and her body; her stage colour and dance are looks. */
export const asContestant = (companion: OfferContestant, index: number): Contestant =>
  ({ ...companion, color: COLORS[index % COLORS.length], dance: DANCES[companion.id] ?? "dance_victory" });
