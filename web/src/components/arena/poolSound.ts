import { playSfxFile, playSynth, tone } from "../../utils/gameSfx";

/**
 * The sounds of the swim race: water, whistle, drum and countdown are made here; the crowd is two recordings we already
 * have. `at` is seconds from now, so the same cues can be played live or written to a file. No words are spoken.
 */
export type PoolCue = "stroke" | "burst" | "splash" | "whistle" | "ready" | "go" | "drum" | "cheer" | "touch";
let noise: AudioBuffer | null = null;
const noiseFor = (context: BaseAudioContext) => {
  if (noise?.sampleRate === context.sampleRate) return noise;
  noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate); const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return noise;
};
/** Water: a puff of noise whose brightness falls as it dies away. */
export function puff(context: BaseAudioContext, out: AudioNode, at: number, length: number, peak: number, from: number, to: number) {
  const source = context.createBufferSource(), band = context.createBiquadFilter(), gain = context.createGain(), start = context.currentTime + at;
  source.buffer = noiseFor(context); band.type = "bandpass"; band.Q.value = 0.7;
  band.frequency.setValueAtTime(from, start); band.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(0.0001, start); gain.gain.exponentialRampToValueAtTime(peak, start + 0.025); gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  source.connect(band); band.connect(gain); gain.connect(out); source.start(start, Math.random() * 1.2); source.stop(start + length + 0.05);
}
/** A referee's whistle: two close high notes with the pea rattling inside. */
function whistle(context: BaseAudioContext, out: AudioNode, at: number, length: number) {
  const start = context.currentTime + at, gain = context.createGain(), pea = context.createOscillator(), depth = context.createGain();
  gain.gain.setValueAtTime(0.0001, start); gain.gain.exponentialRampToValueAtTime(0.13, start + 0.02); gain.gain.setValueAtTime(0.13, start + length - 0.06); gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  pea.frequency.value = 34; depth.gain.value = 0.06; pea.connect(depth); depth.connect(gain.gain); pea.start(start); pea.stop(start + length);
  for (const pitch of [2350, 2560]) { const note = context.createOscillator(); note.type = "triangle"; note.frequency.value = pitch; note.connect(gain); note.start(start); note.stop(start + length); }
  gain.connect(out);
}
export function poolCue(context: BaseAudioContext, out: AudioNode, cue: PoolCue, at = 0): void {
  const live = context as AudioContext;
  if (cue === "stroke") puff(context, out, at, 0.34, 0.2, 1900, 500);
  if (cue === "burst") { puff(context, out, at, 0.6, 0.45, 3200, 600); tone(live, out, 240, at, 0.3, 0.12, "sine", 620); }
  if (cue === "splash") { puff(context, out, at, 1.1, 0.8, 2600, 260); puff(context, out, at + 0.12, 0.8, 0.4, 5000, 900); }
  if (cue === "touch") tone(live, out, 90, at, 0.25, 0.5, "sine", 50);
  if (cue === "ready") tone(live, out, 440, at, 0.22, 0.25, "triangle");
  if (cue === "go") { tone(live, out, 880, at, 0.55, 0.3, "triangle"); whistle(context, out, at, 0.7); }
  if (cue === "whistle") { whistle(context, out, at, 0.22); whistle(context, out, at + 0.3, 0.22); whistle(context, out, at + 0.6, 0.9); }
  if (cue === "drum") { tone(live, out, 130, at, 0.2, 0.38, "sine", 48); puff(context, out, at, 0.07, 0.1, 2200, 1200); }
  if (cue === "cheer") { tone(live, out, 392, at, 0.12, 0.1, "square"); tone(live, out, 523, at + 0.1, 0.2, 0.1, "square"); }
}
export const CROWD = { loop: "/a3d/sfx/crowd-loop.mp3", cheer: "/a3d/sfx/crowd-cheer.mp3" };

export type PoolSound = { cue(cue: PoolCue): void; roar(): void; stop(): void };
/** Live sound for one race. The crowd plays until `stop`, at most `MOST_LOOPS` times (Law 2). */
export function livePoolSound(): PoolSound {
  const MOST_LOOPS = 6, crowd: { stop?: () => void } = {}; let loops = 0, stopped = false;
  const again = () => {
    if (stopped || ++loops > MOST_LOOPS) return;
    playSfxFile(CROWD.loop, { label: "pool-crowd", volume: 0.4, controller: crowd, onEnded: again, onError: () => { stopped = true; } });
  };
  again();
  return {
    cue: (cue) => { playSynth(`pool-${cue}`, (context, out) => poolCue(context, out, cue)); },
    roar: () => { playSfxFile(CROWD.cheer, { label: "pool-roar", volume: 0.65 }); },
    stop: () => { stopped = true; crowd.stop?.(); },
  };
}
