/** Every sound of the big Space Invaders is made here: small toys and bells, and a bass that walks in step with the fleet. */
import { playSynth } from "../utils/gameSfx";

export type Cue = "star" | "matestar" | "pop" | "bigpop" | "dent" | "fizz" | "crumble" | "splat" | "bubble" | "unbubble" | "saucer" | "gift" | "caught" | "petready" | "ice" | "flowers" | "comet" | "dive" | "bosshit" | "bosseye" | "taken" | "rescued" | "angry" | "together" | "cleared" | "lost" | "arrive" | "saved" | "tap" | "boom";
const GAP: Partial<Record<Cue, number>> = { star: 60, matestar: 90, pop: 40, dent: 60, bosshit: 60, bosseye: 60, splat: 80, crumble: 60 }, last: Partial<Record<Cue, number>> = {};
const SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319]; let run = 0, ran = 0;

type Kit = { tone: (f0: number, f1: number, d: number, v: number, dt?: number, type?: OscillatorType) => void; noise: (type: BiquadFilterType, f0: number, f1: number, d: number, v: number, dt?: number) => void; tune: (notes: number[], gap: number, v: number, end?: number) => void };
function kit(a: AudioContext, out: AudioNode): Kit {
  const t = a.currentTime + 0.005;
  const tone: Kit["tone"] = (f0, f1, d, v, dt = 0, type = "sine") => { const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + dt); o.frequency.exponentialRampToValueAtTime(f1, t + dt + d); g.gain.setValueAtTime(0.0001, t + dt); g.gain.linearRampToValueAtTime(v, t + dt + 0.006); g.gain.exponentialRampToValueAtTime(0.0008, t + dt + d); o.connect(g).connect(out); o.start(t + dt); o.stop(t + dt + d + 0.02); };
  const noise: Kit["noise"] = (type, f0, f1, d, v, dt = 0) => { const b = a.createBuffer(1, Math.ceil(a.sampleRate * d), a.sampleRate), x = b.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1; const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; f.type = type; f.frequency.setValueAtTime(f0, t + dt); f.frequency.exponentialRampToValueAtTime(f1, t + dt + d); g.gain.setValueAtTime(v, t + dt); g.gain.exponentialRampToValueAtTime(0.0008, t + dt + d); s.connect(f).connect(g).connect(out); s.start(t + dt); };
  return { tone, noise, tune: (notes, gap, v, end = 0.5) => notes.forEach((f, i) => { tone(f, f, i === notes.length - 1 ? end : gap * 1.7, v, i * gap, "triangle"); tone(f * 2, f * 2, gap, v * 0.25, i * gap); }) };
}
const MADE: Record<Cue, (k: Kit) => void> = {
  star: (k) => k.tone(1250, 620, 0.08, 0.05, 0, "triangle"), matestar: (k) => k.tone(980, 500, 0.08, 0.028, 0, "triangle"),
  // popping several quickly climbs a scale, so a good run sounds like a little song
  pop: (k) => { const now = performance.now(); run = now - ran < 900 ? run + 1 : 0; ran = now; const f = SCALE[Math.min(run, 14) % 8] * (run > 7 ? 2 : 1); k.tone(f, f, 0.2, 0.13, 0, "triangle"); k.tone(f * 1.5, f * 1.5, 0.14, 0.05, 0.04); k.noise("bandpass", 900, 2600, 0.06, 0.12); },
  bigpop: (k) => { k.noise("lowpass", 1400, 120, 0.4, 0.3); k.tune([392, 523, 659], 0.07, 0.16, 0.3); }, dent: (k) => k.tone(300, 180, 0.07, 0.12, 0, "square"), fizz: (k) => k.noise("highpass", 2500, 7000, 0.16, 0.1), crumble: (k) => k.noise("bandpass", 1500, 400, 0.12, 0.2),
  splat: (k) => { k.tone(210, 70, 0.3, 0.24); k.noise("lowpass", 700, 160, 0.22, 0.22); }, bubble: (k) => { k.tone(220, 660, 0.28, 0.2); k.tone(330, 990, 0.24, 0.1, 0.1); }, unbubble: (k) => { k.noise("bandpass", 1200, 3000, 0.05, 0.25); k.tune([659, 880, 1175], 0.07, 0.17, 0.3); },
  saucer: (k) => { for (let i = 0; i < 8; i++) k.tone(i % 2 ? 740 : 880, i % 2 ? 880 : 740, 0.14, 0.04, i * 0.14, "triangle"); }, gift: (k) => k.tune([784, 988, 1175, 1568], 0.07, 0.14, 0.4), caught: (k) => k.tune([523, 784, 1047, 1319], 0.06, 0.16, 0.4), petready: (k) => k.tune([880, 1175], 0.1, 0.12, 0.3),
  ice: (k) => { [1568, 2093, 2637, 3136].forEach((f, i) => k.tone(f, f, 0.7, 0.06, i * 0.06)); k.noise("highpass", 4000, 8000, 0.6, 0.06); }, flowers: (k) => k.tune([523, 659, 784, 988, 1175, 1568], 0.08, 0.13, 0.7), comet: (k) => { k.noise("bandpass", 400, 3000, 1.1, 0.35); k.tone(300, 1400, 1, 0.1, 0, "triangle"); },
  dive: (k) => k.tone(900, 260, 0.8, 0.055, 0, "triangle"), bosshit: (k) => k.tone(170, 110, 0.07, 0.13, 0, "triangle"), bosseye: (k) => { k.tone(420, 260, 0.1, 0.15, 0, "square"); k.tone(840, 520, 0.08, 0.06); }, taken: (k) => { k.tone(140, 480, 1.1, 0.16, 0, "triangle"); k.tone(210, 720, 1.1, 0.08); }, rescued: (k) => k.tune([523, 659, 784, 1047, 1319], 0.08, 0.18, 0.6), angry: (k) => { k.tone(120, 60, 0.9, 0.32); k.noise("lowpass", 500, 90, 0.8, 0.3); },
  together: (k) => { k.tone(110, 880, 2.2, 0.12, 0, "triangle"); k.tone(165, 1320, 2.2, 0.07); }, cleared: (k) => k.tune([523, 659, 784, 1047, 784, 1047], 0.12, 0.18, 0.8), lost: (k) => k.tune([523, 494, 440, 392], 0.2, 0.13, 0.7), arrive: (k) => { k.noise("bandpass", 300, 1600, 1.3, 0.12); k.tone(110, 220, 1.2, 0.1); }, tap: (k) => k.tone(660, 990, 0.09, 0.14),
  boom: (k) => { k.noise("lowpass", 1600, 50, 1.6, 0.6); k.tone(100, 30, 1.2, 0.5); }, saved: (k) => { k.tune([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.14, 0.2, 1.4); [262, 330, 392].forEach((f) => k.tone(f, f, 2.2, 0.08, 0.98, "triangle")); },
};
export function sound(cue: Cue): void { const now = performance.now(); if (now - (last[cue] ?? -999) < (GAP[cue] ?? 30)) return; last[cue] = now; playSynth(`space-invaders-3d-${cue}`, (a, out) => MADE[cue](kit(a, out))); }

/** The famous four steps, with a small tune over them. It is played by the march itself, so it hurries when the fleet hurries. */
const BASS = [[110, 98, 87.3, 82.4], [110, 130.8, 98, 87.3], [82.4, 98, 110, 73.4], [73.4, 77.8, 73.4, 65.4]], OVER = [[440, 0, 523, 0, 659, 0, 523, 0], [440, 523, 0, 659, 0, 784, 659, 0], [659, 0, 494, 0, 587, 0, 440, 0], [294, 0, 311, 0, 294, 0, 220, 0]];
export function marchBeat(n: number, wave: number): void { playSynth("space-invaders-3d-march", (a, out) => { const k = kit(a, out), f = BASS[wave][n % 4], g = OVER[wave][n % 8]; k.tone(f, f * 0.94, 0.16, 0.26, 0, "triangle"); k.tone(f * 2, f * 1.9, 0.1, 0.06, 0, "square"); k.noise("highpass", 6000, 9000, 0.03, 0.03); if (g) k.tone(g, g, 0.22, 0.032, 0, "triangle"); }); }
