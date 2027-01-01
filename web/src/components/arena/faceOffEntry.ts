import type { ChartWearing } from "../../lib/wardrobeWallet";
import type { Contestant, ShowResult, SideId } from "./contract";

/**
 * How she gets to the face-off and back (companion swap). The face-off is its own place behind the big door, like the
 * call page: the homework app is not mounted there, so nothing else runs behind it.
 */
export type OfferContestant = { id: string; name: string; body: string; wearing?: ChartWearing | null };
export type FaceOffOffer = { ok?: boolean; available: boolean; reason?: string; offerId: string | null; current: OfferContestant; challengers: OfferContestant[]; stagesSeen?: string[] };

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
 * When the hallway may ask whether a face-off is offered: she is in the hallway, not on her way through a door, and
 * the big door's own ceremony (its finale, her chest, her goal card) is not on screen. The door does not have to be
 * open: the server alone decides, and the owner may have opened one for her early.
 */
export const hallwayMayAskForFaceOff = (state: { inHallway: boolean; onWay: boolean; finale: boolean; chestShown: boolean; goalCardShown: boolean }): boolean =>
  state.inHallway && !state.onWay && !state.finale && !state.chestShown && !state.goalCardShown;

/** What the server is told when the show is over: companions by name, never by the side of the stage they stood on. */
export function verdictBody(who: { offerId: string | null; currentId: string; challengerId: string }, result: ShowResult) {
  const role = (side: SideId) => (side === "L" ? "current" as const : "challenger" as const);
  return { ...(result.stage && { stage: result.stage }), offerId: who.offerId, challengerId: who.challengerId, winnerId: result.winner === "L" ? who.currentId : who.challengerId, stars: { current: result.stars.L, challenger: result.stars.R }, seconds: result.seconds,
    rounds: result.rounds.map(({ star, ...round }) => ({ ...round, ...(star && { star: role(star) }) })) };
}

const COLORS = [0xffb347, 0xb08cff, 0xff8fb8, 0x6fe0ff, 0x9be564, 0xffd23f, 0xff7a59, 0x8a63e6, 0x3fb2a4];
/** Each companion's own dance. One who has none listed celebrates with the victory dance. */
const DANCES: Record<string, string> = { elli: "silly_dancing", matilda: "salsa_dancing", hikari: "salsa_dancing", melty: "hip_hop_dancing", tene: "hip_hop_dancing_2", yukari: "silly_dancing", towa: "salsa_dancing", princess: "hip_hop_dancing_2", doozy: "hip_hop_dancing" };
/** How each one celebrates a win. Watch a movement before naming it here: some files are copies under a wrong name, and the breakdance is for trousers. */
const WINS: Record<string, string> = { elli: "silly_dancing", matilda: "salsa_dancing", yukari: "blow_a_kiss", hikari: "silly_dancing", towa: "hip_hop_dancing", tene: "hip_hop_dancing_2", melty: "hip_hop_dancing_2", princess: "salsa_dancing", doozy: "dance_victory" };
/** A companion as the Arena needs her: the server says who she is and her body; her stage colour and dance are looks. */
export const asContestant = (companion: OfferContestant, index: number): Contestant =>
  ({ ...companion, color: COLORS[index % COLORS.length], dance: DANCES[companion.id] ?? "salsa_dancing", win: WINS[companion.id] ?? "salsa_dancing" });
