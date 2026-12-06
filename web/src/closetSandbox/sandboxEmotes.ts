/**
 * SANDBOX ONLY. Live-stream style body emotes, one per entry of the shared COMPANION_EMOTES list, plus "darn".
 * The real emotes PR (epic subtask 4) would add "darn" to src/shared/companionEmotes.ts itself; the sandbox
 * extends the list here so the kiosk's tool schemas are untouched.
 */
import { COMPANION_EMOTES, type CompanionEmote } from "../../../src/shared/companionEmotes";
import type { AnimationName } from "../../../src/shared/companions/companionContract";

export const SANDBOX_EMOTES = [...COMPANION_EMOTES, "darn"] as const;
export type SandboxEmote = CompanionEmote | "darn";

export type BodyEffect = "hearts" | "sparkle" | "bounce" | "shake-flash" | "sad-drop" | "thinking-dots" | "wow" | "wink" | "none";
/** VRM 1.0 preset expressions every companion model has. */
export type VrmFace = "happy" | "sad" | "angry" | "surprised" | "relaxed" | "neutral";

/** `animations`: the moves she can do for this emote; one is picked at random, never the same one twice in a row. */
export type EmotePairing = { effect: BodyEffect; face: VrmFace; faceWeight: number; animations: AnimationName[] };

/** Each emote pairs a body effect with one of her model's built-in faces (epic decision 6). */
export const EMOTE_PAIRINGS: Record<SandboxEmote, EmotePairing> = {
  happy: { effect: "hearts", face: "happy", faceWeight: 0.9, animations: ["blow_a_kiss", "wave", "quick_formal_bow", "silly_laugh"] },
  excited: { effect: "sparkle", face: "happy", faceWeight: 1, animations: ["hip_hop_dancing", "silly_dancing", "surprise_jump", "hip_hop_dancing_2"] },
  celebrating: { effect: "bounce", face: "happy", faceWeight: 1, animations: ["dance_victory", "salsa_dancing", "hip_hop_dancing_2", "silly_dancing"] },
  surprised: { effect: "wow", face: "surprised", faceWeight: 1, animations: ["surprise_jump"] },
  sad: { effect: "sad-drop", face: "sad", faceWeight: 0.85, animations: ["defeated"] },
  thinking: { effect: "thinking-dots", face: "relaxed", faceWeight: 0.6, animations: ["think", "thinking_2", "ponder_moment"] },
  wink: { effect: "wink", face: "relaxed", faceWeight: 0.8, animations: ["blow_a_kiss", "quick_formal_bow"] },
  neutral: { effect: "none", face: "neutral", faceWeight: 0, animations: [] },
  darn: { effect: "shake-flash", face: "angry", faceWeight: 0.45, animations: ["shrug"] },
};

let lastAnimation: AnimationName | null = null;
/** A random move for this emote, avoiding the move she just did when the emote has more than one. */
export function pickAnimation(emote: SandboxEmote): AnimationName | null {
  const options = EMOTE_PAIRINGS[emote].animations;
  if (!options.length) return null;
  const fresh = options.length > 1 ? options.filter((name) => name !== lastAnimation) : options;
  lastAnimation = fresh[Math.floor(Math.random() * fresh.length)];
  return lastAnimation;
}

export function isSandboxEmote(value: unknown): value is SandboxEmote {
  return typeof value === "string" && (SANDBOX_EMOTES as readonly string[]).includes(value);
}

/** What the child can send her from the tray. */
export const CHILD_EMOTES = ["heart", "laugh", "wow", "sad"] as const;
export type ChildEmote = (typeof CHILD_EMOTES)[number];

/**
 * STUB for muted mode and for talk-off: the epic says her model picks the emote from live context with no
 * fixed event-to-emote table. With talk off there is no model call, so the sandbox uses this table instead.
 */
export const STUB_REACTION: Record<string, SandboxEmote> = {
  "child:heart": "happy",
  "child:laugh": "celebrating",
  "child:wow": "surprised",
  "child:sad": "sad",
  "chest:hit": "celebrating",
  "chest:miss": "darn",
  "chest:game": "excited",
  "chest:rattle": "thinking",
  "wore:loved": "happy",
  "wore:disliked": "thinking",
  "wore:other": "excited",
  "bought:any": "celebrating",
};
