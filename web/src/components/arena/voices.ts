/**
 * A companion's own words for one moment of a face-off. The server hands her the facts and returns her line and her
 * voice; nothing she says is written here.
 */
import { getSharedAudioContext } from "../../utils/gameSfx";

export type Line = { text: string; audio: string };
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Her line, or null when the moment cannot be held for her (nothing to teach, the line could not be made). Never throws. */
export async function faceOffLine(childId: string, body: { companionId: string; opponentId: string; moment: string; language?: string; question?: string; stars?: { mine: number; theirs: number } }): Promise<Line | null> {
  try {
    const response = await fetch(`/api/child-experience/${encodeURIComponent(childId)}/face-off/line`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const result = await response.json().catch(() => null) as { ok?: boolean; text?: string; audio?: string; error?: string } | null;
    if (!response.ok || !result?.ok || !result.text || !result.audio) {
      console.log(` 🎮 [arena] [line] [none] companion=${body.companionId} moment=${body.moment} reason=${result?.error ?? `status_${response.status}`}`);
      return null;
    }
    return { text: result.text, audio: result.audio };
  } catch (error) {
    console.warn(` 🎮 [arena] [line] [failed] companion=${body.companionId} moment=${body.moment}`, error);
    return null;
  }
}

/** Plays her line; `mouth` gets her voice level (0..1) about 20 times a second, then 0 when she stops. */
export async function playLine(spoken: Line, mouth: (level: number) => void): Promise<void> {
  const audio = new Audio(`data:audio/mpeg;base64,${spoken.audio}`);
  let level = () => 0.25 + 0.2 * Math.sin(performance.now() / 60);
  try {
    const context = getSharedAudioContext(); // one audio context for the whole app: browsers cap how many may be open
    if (!context) throw new Error("no audio context");
    void context.resume();
    const analyser = context.createAnalyser(); analyser.fftSize = 256;
    context.createMediaElementSource(audio).connect(analyser); analyser.connect(context.destination);
    const samples = new Uint8Array(analyser.fftSize);
    level = () => { analyser.getByteTimeDomainData(samples); let sum = 0; for (const v of samples) sum += (v - 128) * (v - 128); return Math.min(1, Math.sqrt(sum / samples.length) / 36); };
  } catch (error) { console.warn(" 🎮 [arena] [voice] [no-analyser] her mouth moves on a simple beat", error); }
  const guess = Math.min(20000, 1500 + spoken.text.length * 90);
  const ended = new Promise<void>((resolve) => { audio.onended = () => resolve(); audio.onerror = () => resolve(); });
  const timer = setInterval(() => mouth(level()), 50);
  try { await audio.play(); await Promise.race([ended, sleep(guess * 2 + 4000)]); }
  catch (error) { console.warn(" 🎮 [arena] [voice] [not-played] the browser blocked sound; holding for the line's length", error); await sleep(guess); }
  clearInterval(timer); mouth(0);
  audio.pause(); // her turn is over: nothing of her line may run on under the next voice
}
