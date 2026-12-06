/**
 * SANDBOX ONLY. Live-stream style body emotes, one per entry of the shared COMPANION_EMOTES list, plus "darn".
 * The real emotes PR (epic subtask 4) would add "darn" to src/shared/companionEmotes.ts itself; the sandbox
 * extends the list here so the kiosk's tool schemas are untouched.
 */
import { COMPANION_EMOTES, type CompanionEmote } from "../../../src/shared/companionEmotes";

export const SANDBOX_EMOTES = [...COMPANION_EMOTES, "darn"] as const;
export type SandboxEmote = CompanionEmote | "darn";

export type BodyEffect = "hearts" | "sparkle" | "bounce" | "shake-flash" | "sad-drop" | "thinking-dots" | "wow" | "wink" | "none";
/** VRM 1.0 preset expressions every companion model has. */
export type VrmFace = "happy" | "sad" | "angry" | "surprised" | "relaxed" | "neutral";

export type EmotePairing = { effect: BodyEffect; face: VrmFace; faceWeight: number; animation?: string };

/** Each emote pairs a body effect with one of her model's built-in faces (epic decision 6). */
export const EMOTE_PAIRINGS: Record<SandboxEmote, EmotePairing> = {
  happy: { effect: "hearts", face: "happy", faceWeight: 0.9, animation: "blow_a_kiss" },
  excited: { effect: "sparkle", face: "happy", faceWeight: 1 },
  celebrating: { effect: "bounce", face: "happy", faceWeight: 1, animation: "dance_victory" },
  surprised: { effect: "wow", face: "surprised", faceWeight: 1, animation: "surprise_jump" },
  sad: { effect: "sad-drop", face: "sad", faceWeight: 0.85 },
  thinking: { effect: "thinking-dots", face: "relaxed", faceWeight: 0.6, animation: "think" },
  wink: { effect: "wink", face: "relaxed", faceWeight: 0.8 },
  neutral: { effect: "none", face: "neutral", faceWeight: 0 },
  darn: { effect: "shake-flash", face: "angry", faceWeight: 0.45, animation: "shrug" },
};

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
