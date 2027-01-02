/**
 * A companion's own words for one moment of a face-off. The server hands her the facts and returns her line and her
 * voice; nothing she says is written here.
 */
import { getSharedAudioContext } from "../../utils/gameSfx";

export type Line = { text: string; audio: string };
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Her line, or null when the moment cannot be held for her (nothing to teach, the line could not be made). Never throws. */
export async function faceOffLine(childId: string, body: { companionId: string; opponentId: string; moment: string; language?: string; question?: string; told?: string; justSaid?: string; stars?: { mine: number; theirs: number } }): Promise<Line | null> {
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

/** The level every companion speaks at (RMS, about -14 dB), and the most a quiet clip is turned up. */
export const VOICE_TARGET = 0.2;
const MOST_BOOST = 5;
/** How much to turn this voice up to reach the one level, measured where she is speaking, not in her pauses. */
export function voiceBoost(samples: Float32Array): number {
  const block = 2400, levels: number[] = [];
  for (let at = 0; at < samples.length; at += block) {
    const end = Math.min(samples.length, at + block); let sum = 0;
    for (let i = at; i < end; i++) sum += samples[i] * samples[i];
    levels.push(sum / (end - at));
  }
  const floor = Math.max(0, ...levels) * 0.05, speaking = levels.filter((power) => power > floor);
  if (!speaking.length) return 1;
  return Math.min(MOST_BOOST, Math.max(1, VOICE_TARGET / Math.sqrt(speaking.reduce((sum, power) => sum + power, 0) / speaking.length)));
}

/** Her voice, louder and clearer: turned up to the one level, a little more presence, and a limiter so it never cracks. */
export async function voiceChain(context: BaseAudioContext, audio: string): Promise<AudioNode> {
  const gain = context.createGain(), presence = context.createBiquadFilter(), limiter = context.createDynamicsCompressor(), trim = context.createGain();
  try {
    const bytes = Uint8Array.from(atob(audio), (char) => char.charCodeAt(0));
    gain.gain.value = voiceBoost((await context.decodeAudioData(bytes.buffer)).getChannelData(0));
  } catch (error) { gain.gain.value = 1.6; console.warn(" 🎮 [arena] [voice] [not-measured] turned up by the usual amount", error); }
  console.log(` 🎮 [arena] [voice] boost=${gain.gain.value.toFixed(2)}`);
  presence.type = "peaking"; presence.frequency.value = 3000; presence.Q.value = 0.8; presence.gain.value = 3;
  limiter.threshold.value = -6; limiter.knee.value = 3; limiter.ratio.value = 20; limiter.attack.value = 0.002; limiter.release.value = 0.12;
  gain.connect(presence); presence.connect(limiter); limiter.connect(trim); trim.gain.value = 0.9; trim.connect(context.destination); // the limiter adds level of its own
  return gain;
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
    const chain = await voiceChain(context, spoken.audio);
    context.createMediaElementSource(audio).connect(analyser); analyser.connect(chain);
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
