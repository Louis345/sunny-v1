import crypto from "node:crypto";
import { NARRATOR_VOICE_ID } from "./narratorVoice";

/** A lesson line in the narrator's ElevenLabs voice, never her companion's, so she does not think she can talk back to it (owner, 2026-12-20). */
export async function speakWithElevenLabs(childId: string, text: string, env: Partial<Record<string, string | undefined>> = process.env): Promise<Buffer> {
  const key = env.ELEVENLABS_API_KEY;
  if (!key) throw new Error(`bonus_voice_unconfigured child=${childId}`);
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${NARRATOR_VOICE_ID}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: env.SUNNY_BONUS_VOICE_ENGINE ?? "eleven_multilingual_v2" }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`bonus_voice_failed ${response.status}: ${(await response.text()).slice(0, 200)}`);
  return Buffer.from(await response.arrayBuffer());
}

/** One recording per line and voice: a line kept in another voice is never replayed as the narrator's. */
export const speechFileName = (text: string, voiceId = NARRATOR_VOICE_ID): string => `${crypto.createHash("sha1").update(`${voiceId}\n${text}`).digest("hex")}.mp3`;
