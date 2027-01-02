import fs from "node:fs";
import path from "node:path";
import { toHiragana } from "./japaneseTrack";

/** The recorded Japanese voice (ElevenLabs), one file for each letter or word, named by its code points. Katakana says the same sound. */
export const JAPANESE_VOICE_DIR = path.join(process.cwd(), "web", "public", "japanese", "voice");
export const isJapanese = (text: string): boolean => /[\u3040-\u30ff]/.test(text);
export const japaneseVoiceFile = (text: string): string => `${[...toHiragana(text.trim())].map((ch) => ch.codePointAt(0)!.toString(16)).join("-")}.mp3`;
export function japaneseRecording(text: string): string | undefined {
  const file = path.join(JAPANESE_VOICE_DIR, japaneseVoiceFile(text));
  return fs.existsSync(file) ? file : undefined;
}
