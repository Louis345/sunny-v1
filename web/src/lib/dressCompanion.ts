/**
 * Dressing a companion from her chart (owner, 2026-11-25): "When they change their clothes, they should be wearing
 * their clothes throughout the entire experience." The chart is the patient card; every room (board portrait, FaceTime,
 * 3D games) plans the look from it and dresses the model the same way, with the same fit rules. One file, so a new room
 * gets her clothes for free. The 3D games load it as /companion/sunny-dress.js (web/vite.dress.config.ts).
 */
import type * as THREE from "three";
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { lookForOutfit } from "./companionLooks";
import { wearLook } from "./wearLook";
import { fittedCallLook } from "./callStartLook";
import { attachWardrobeAccessory } from "./wardrobeAccessory";
import { retainIntrinsicAccessories } from "./wardrobeAccessoryFit";
import { resolvePreparedWardrobePresentation } from "./wardrobeBodyProfiles";
import { attachWardrobeHairCollisions } from "./wardrobeHairCollision";
import { createInitialWardrobeStoreState, isWardrobeOutfitCompatible, resolveEquippedWardrobeSelection, type WardrobeSelection } from "./wardrobeStore";
import type { ChartWearing } from "./wardrobeWallet";
import { attachXwearOutfit, captureXwearAvatarBindPose, getXwearOutfitDefinition, isXwearOutfitApprovedForAvatar, setVrmBaseClothingVisible } from "./xwearDress";

export { captureXwearAvatarBindPose };

export type PlannedCompanionLook = { modelUrl: string; look: WardrobeSelection };

const OWN_CLOTHES: WardrobeSelection = { accessoryId: "none", outfitId: "none" };

/**
 * The model and look a room draws, from the companion card alone: her dressable body wearing what fits it, or her own
 * model when she wears nothing from the shop. The card's items were checked against what she owns when they were saved.
 */
export function planCompanionLook(card: { companionId: string; vrmUrl: string; wearing?: ChartWearing | null }): PlannedCompanionLook {
  const plain = { modelUrl: card.vrmUrl, look: OWN_CLOTHES };
  let body = resolvePreparedWardrobePresentation(card.companionId)?.bodyModelUrl;
  const wearing = card.wearing;
  // A companion with no dressable body can still wear a look: it is cut from whatever body she has.
  if (!body && wearing?.outfitItemId && isWardrobeOutfitCompatible(`look:${wearing.outfitItemId}`, card.vrmUrl, card.companionId) && lookForOutfit(`look:${wearing.outfitItemId}`)) body = card.vrmUrl;
  if (!body || !wearing || (!wearing.outfitItemId && !wearing.accessoryItemId)) return plain;
  const equipped = {
    ...(wearing.outfitItemId ? { outfitItemId: wearing.outfitItemId } : {}),
    ...(wearing.accessoryItemId ? { accessoryItemId: wearing.accessoryItemId } : {}),
  };
  const state = {
    ...createInitialWardrobeStoreState(),
    ownedItemIds: [wearing.outfitItemId, wearing.accessoryItemId].filter((id): id is string => Boolean(id)),
    equippedByCompanion: { [card.companionId]: equipped },
  };
  const look = fittedCallLook(resolveEquippedWardrobeSelection(state, card.companionId, body), body, card.companionId);
  return look.outfitId === "none" && look.accessoryId === "none" ? plain : { modelUrl: body, look };
}

/**
 * Puts the planned outfit and accessory on a loaded companion. A failure leaves her in her own clothes and is logged;
 * it never throws into the room, so a game keeps playing (outfit-follows-companion F2).
 */
export async function dressCompanionVrm(
  vrm: VRM,
  look: WardrobeSelection,
  modelUrl: string,
  isCancelled: () => boolean = () => false,
  room = "companion",
): Promise<void> {
  const made = lookForOutfit(look.outfitId);
  let worn = "none";
  if (made) {
    try { wearLook(vrm, made, { hat: look.accessoryId !== "none" }); worn = look.outfitId; }
    catch (error: unknown) { console.error(` 🎮 [${room}] [outfit] [failed] outfit=${look.outfitId} model=${modelUrl}`, error); }
  }
  const head = vrm.humanoid?.getRawBoneNode("head") ?? null;
  const intrinsic = retainIntrinsicAccessories(vrm.scene, look.accessoryId);
  if (head && look.accessoryId !== "none" && !intrinsic) {
    try {
      attachWardrobeAccessory(head, look.accessoryId, modelUrl);
    } catch (error: unknown) {
      console.error(` 🎮 [${room}] [accessory] [failed] accessory=${look.accessoryId}`, error);
    }
  }
  const outfit = look.outfitId === "none" ? null : getXwearOutfitDefinition(look.outfitId);
  if (!outfit || !isXwearOutfitApprovedForAvatar(outfit, modelUrl)) {
    console.log(` 🎮 [${room}] [look] [wearing] outfit=${worn} accessory=${look.accessoryId} model=${modelUrl}`);
    return;
  }
  try {
    const part: THREE.Object3D = await attachXwearOutfit(vrm.scene, outfit, look.outfitMaterialVariant ?? null, modelUrl);
    if (isCancelled()) {
      // The attach already hid her own clothes under the garment; put them back so a late outfit never strips her.
      part.removeFromParent();
      setVrmBaseClothingVisible(vrm.scene, true);
      VRMUtils.deepDispose(part);
      console.log(` 🎮 [${room}] [look] [late-outfit-discarded] outfit=${outfit.id} drawing=own-clothes`);
      return;
    }
    part.userData.disposeWardrobeColliders = attachWardrobeHairCollisions(vrm, outfit.id);
    console.log(` 🎮 [${room}] [look] [wearing] outfit=${outfit.id} accessory=${look.accessoryId} model=${modelUrl}`);
  } catch (error: unknown) {
    console.error(` 🎮 [${room}] [outfit] [failed] outfit=${outfit.id} model=${modelUrl}`, error);
  }
}

/** How long a room waits for her outfit before showing her in her own clothes (SES-1209-02 review). */
export const DRESS_TIMEOUT_MS = 4000;

/**
 * Runs a room's dress, but never lets it hold her back longer than `ms`: a hung outfit download shows her in her own
 * clothes, and the dress is told it was cancelled so a late outfit is discarded instead of swapping her clothes in view.
 * Never rejects.
 */
export function dressWithin(
  dress: (isCancelled: () => boolean) => Promise<void>,
  isCancelled: () => boolean,
  room: string,
  ms = DRESS_TIMEOUT_MS,
): Promise<void> {
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      console.warn(` 🎮 [${room}] [look] [dress-timeout] drawing=own-clothes after=${ms}ms`);
      resolve();
    }, ms);
  });
  const dressed = Promise.resolve()
    .then(() => dress(() => timedOut || isCancelled()))
    .catch((error: unknown) => console.warn(` 🎮 [${room}] [look] [dress-failed] drawing=own-clothes`, error));
  return Promise.race([dressed, timeout]).finally(() => clearTimeout(timer));
}

/**
 * A companion for a room, in the clothes her chart says she wears: the body that can wear them is loaded and dressed.
 * A dressable body that will not load leaves her in her own clothes, so the room always opens. `load` is the room's own
 * way of loading a model; it is called again only for that fall-back.
 */
export async function loadDressedCompanion<T>(
  card: Parameters<typeof planCompanionLook>[0],
  load: (modelUrl: string) => Promise<T>,
  vrmOf: (loaded: T) => VRM | null,
  room: string,
  isCancelled: () => boolean = () => false,
): Promise<T> {
  const planned = planCompanionLook(card);
  let loaded: T;
  try { loaded = await load(planned.modelUrl); }
  catch (error: unknown) {
    if (planned.modelUrl === card.vrmUrl) throw error;
    console.error(` 🎮 [${room}] [body] [failed] companion=${card.companionId} model=${planned.modelUrl} drawing=own-clothes`, error);
    return load(card.vrmUrl);
  }
  const vrm = vrmOf(loaded), { look } = planned;
  if (!vrm || (look.outfitId === "none" && look.accessoryId === "none")) return loaded;
  if (look.outfitId !== "none") captureXwearAvatarBindPose(vrm.scene);
  await dressWithin((cancelled) => dressCompanionVrm(vrm, look, planned.modelUrl, cancelled, room), isCancelled, room);
  return loaded;
}
