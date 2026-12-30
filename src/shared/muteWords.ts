/**
 * The code word that mutes her companion (owner, 2026-12-27: "sometimes she babbles"). One rule for the homework screens
 * (server companionVoiceMute) and the video call (CompanionShowroom). It is a whole turn that asks for mute and nothing
 * else, so "what does mute mean" and "mute the TV" are ordinary talk. Coming back is a tap: a muted microphone hears
 * nothing. A bare "stop" or "shh" is another thing (stopWords.ts): it ends one reply.
 */
const SHARED_NAMES = ["sunny", "sonny", "sony", "eddie", "ellie"];
const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const ASKS_FOR_MUTE = /^(?:(?:hey|ok|okay|please) )*(?:(?:can|could) you )?(?:please )?(?:go (?:on )?)?mute(?: mute)*(?: yourself)?(?: (?:please|now))*$/;

/** Null when she did not ask for mute; `named` when she said it to her companion by name. */
export function muteRequest(text: string, companionNames: readonly string[] = []): { named: boolean } | null {
  const said = words(text);
  const names = [...SHARED_NAMES, ...companionNames.map(words)].filter(Boolean).join("|");
  const unnamed = said.replace(new RegExp(`(?<=^| )(?:${names})(?= |$)`, "gu"), " ").replace(/\s+/g, " ").trim();
  return ASKS_FOR_MUTE.test(unnamed) ? { named: unnamed !== said } : null;
}

export const isMuteRequest = (text: string, companionNames: readonly string[] = []): boolean => muteRequest(text, companionNames) !== null;
