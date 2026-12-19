/**
 * A test word that has no recorded clip, spoken in the companion's ElevenLabs voice through the server's
 * speak route. Never the browser's device voice (owner rule 12/9). With no companion, or if the voice route
 * fails, the word is not spoken and the failure is logged: silence beats a robot voice.
 */
export async function playVoicedTestWord(input: {
  companionId: string | undefined;
  word: string;
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
}): Promise<boolean> {
  const word = input.word.trim();
  if (!word) return false;
  if (!input.companionId) {
    console.warn(` 🎮 [test-word-voice] [skipped] reason=no_companion word=${word}`);
    return false;
  }
  try {
    const res = await fetch(`/api/companions/${encodeURIComponent(input.companionId)}/speak`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: "game_test_word", text: word }),
    });
    if (!res.ok) throw new Error(`speak_${res.status}`);
    const url = URL.createObjectURL(await res.blob());
    const audio = new Audio(url);
    if (input.rate) audio.playbackRate = Math.max(0.5, Math.min(1.5, input.rate));
    audio.onplay = () => input.onStart?.();
    audio.onended = () => {
      URL.revokeObjectURL(url);
      input.onEnd?.();
    };
    await audio.play();
    console.log(` 🎮 [test-word-voice] [played] word=${word}`);
    return true;
  } catch (error) {
    console.error(` 🎮 [test-word-voice] [failed] word=${word}`, error);
    input.onEnd?.();
    return false;
  }
}
