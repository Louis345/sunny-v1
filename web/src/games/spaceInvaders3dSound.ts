/**
 * Every sound of the big Space Invaders is made here, from nothing: plucks, bells, soft bass, wind and sparkles, in a
 * small room of their own with one limiter at the end, so a busy moment gets fuller but never harsh. The march is played
 * by the fleet itself: it hurries when the fleet hurries, climbs in pitch and gains drums as fewer invaders are left.
 * No recorded files and no voices. A helper can render every cue without speakers: see `renderCue`.
 */
import { getGameSfxSensory, getSharedAudioContext } from "../utils/gameSfx";

export const CUES = ["star", "matestar", "pop", "bigpop", "dent", "fizz", "crumble", "splat", "bubble", "unbubble", "saucer", "gift", "caught", "petready", "ice", "flowers", "comet", "dive", "bosshit", "bosseye", "taken", "rescued", "angry", "danger", "held", "townsaved", "together", "cleared", "lost", "arrive", "saved", "tap", "boom"] as const;
export type Cue = (typeof CUES)[number];
const GAP: Partial<Record<Cue, number>> = { star: 60, matestar: 90, pop: 40, dent: 60, fizz: 50, bosshit: 60, bosseye: 60, splat: 80, crumble: 60 }, last: Partial<Record<Cue, number>> = {};

/** How much louder or softer (dB) each sound plays, set from measured loudness: the march stays under everything a child must hear. */
const TRIM: Partial<Record<Cue | "march" | "party", number>> = { march: -7.5, party: -4, star: 8, matestar: 9, pop: 6, dent: 9, fizz: 9, crumble: 11, splat: 6, bubble: 6, saucer: 10, dive: 6, bosshit: 10, bosseye: 7, tap: 8, danger: 5, held: 5, taken: 5, together: 5, arrive: 4, petready: 4, angry: 1, ice: 3, lost: 1 };
const loud = (what: Cue | "march" | "party") => Math.pow(10, (TRIM[what] ?? 0) / 20);

// ---------- the room: volume and brightness from her chart, an echo, and a limiter ----------
type Room = { dry: AudioNode; wet: AudioNode; level: GainNode; hiss: AudioBuffer; tone: BiquadFilterNode };
const rooms = new WeakMap<BaseAudioContext, Room>(), CUTOFF = { soft: 2_400, standard: 6_500, bright: 16_000 } as const;
function room(a: BaseAudioContext): Room {
  const known = rooms.get(a); if (known) return known;
  const rate = a.sampleRate, hiss = a.createBuffer(1, rate * 2, rate), h = hiss.getChannelData(0); for (let i = 0; i < h.length; i++) h[i] = Math.random() * 2 - 1;
  const echo = a.createBuffer(2, Math.ceil(rate * 1.7), rate); for (let c = 0; c < 2; c++) { const d = echo.getChannelData(c); let soft = 0; for (let i = 0; i < d.length; i++) { const k = i / d.length; soft += ((Math.random() * 2 - 1) - soft) * (0.55 - 0.42 * k); d[i] = soft * Math.pow(1 - k, 3.2); } }
  const level = a.createGain(), dry = a.createGain(), wet = a.createGain(), space = a.createConvolver(), tone = a.createBiquadFilter(), limit = a.createDynamicsCompressor(), end = a.createGain();
  space.buffer = echo; wet.gain.value = 0.5; tone.type = "lowpass"; limit.threshold.value = -11; limit.knee.value = 8; limit.ratio.value = 14; limit.attack.value = 0.002; limit.release.value = 0.16; end.gain.value = 0.8;
  dry.connect(level); wet.connect(space).connect(level); level.connect(tone).connect(limit).connect(end).connect(a.destination);
  const made = { dry, wet, level, hiss, tone }; rooms.set(a, made); return made;
}

// ---------- instruments ----------
type Shape = { dt?: number; type?: OscillatorType; pan?: number; wet?: number; attack?: number; wide?: number; bright?: number };
type Kit = ReturnType<typeof kit>;
function kit(a: BaseAudioContext, from: number, gain = 1) {
  const r = room(a);
  /** Where a sound goes: a little left or right, and how much of it into the echo. */
  const way = (pan: number, wet: number) => { const p = a.createStereoPanner(); p.pan.value = pan; p.connect(r.dry); if (wet) { const w = a.createGain(); w.gain.value = wet; p.connect(w).connect(r.wet); } return p; };
  const env = (g: GainNode, t: number, v: number, attack: number, d: number) => { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v * gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0006, t + Math.max(attack + 0.01, d)); };
  /** A note that may slide, played by two slightly different voices when it is wide. */
  const tone = (f0: number, f1: number, d: number, v: number, o: Shape = {}) => { const { dt = 0, type = "sine", pan = 0, wet = 0.2, attack = 0.006, wide = 0, bright = 0 } = o, t = from + dt, g = a.createGain(); env(g, t, v, attack, d); let into: AudioNode = g; if (bright) { const f = a.createBiquadFilter(); f.type = "lowpass"; f.Q.value = 2; f.frequency.setValueAtTime(bright, t); f.frequency.exponentialRampToValueAtTime(Math.max(120, bright * 0.18), t + d); f.connect(g); into = f; } g.connect(way(pan, wet)); for (const c of wide ? [-wide, wide] : [0]) { const s = a.createOscillator(); s.type = type; s.detune.value = c; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + d); s.connect(into); s.start(t); s.stop(t + d + 0.03); } };
  /** Wind, splashes, brushes. */
  const noise = (type: BiquadFilterType, f0: number, f1: number, d: number, v: number, o: Shape & { q?: number } = {}) => { const { dt = 0, pan = 0, wet = 0.15, attack = 0.003, q = 0.8 } = o, t = from + dt, s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = r.hiss; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + d); env(g, t, v, attack, d); s.connect(f).connect(g).connect(way(pan, wet)); s.start(t, Math.random()); s.stop(t + d + 0.03); };
  /** A glass bell: one voice shakes another. */
  const bell = (f: number, d: number, v: number, o: Shape & { ratio?: number } = {}) => { const { dt = 0, pan = 0, wet = 0.45, ratio = 3.01 } = o, t = from + dt, c = a.createOscillator(), m = a.createOscillator(), k = a.createGain(), g = a.createGain(); c.frequency.value = f; m.frequency.value = f * ratio; k.gain.setValueAtTime(f * 1.6, t); k.gain.exponentialRampToValueAtTime(f * 0.02, t + d * 0.6); env(g, t, v, 0.003, d); m.connect(k).connect(c.frequency); c.connect(g).connect(way(pan, wet)); for (const x of [c, m]) { x.start(t); x.stop(t + d + 0.03); } };
  const pluck = (f: number, d: number, v: number, o: Shape = {}) => tone(f, f, d, v, { type: "sawtooth", wide: 7, bright: f * 7, wet: 0.25, ...o });
  const thump = (v: number, o: Shape & { f?: number } = {}) => { const { f = 150 } = o; tone(f, 42, 0.24, v, { wet: 0.05, ...o }); noise("lowpass", 1800, 200, 0.03, v * 0.35, o); };
  const brush = (v: number, o: Shape = {}) => { noise("bandpass", 1900, 1100, 0.13, v, { q: 0.6, ...o }); tone(210, 150, 0.08, v * 0.5, { type: "triangle", ...o }); };
  const shaker = (v: number, o: Shape = {}) => noise("highpass", 7000, 9000, 0.045, v, { wet: 0.05, ...o });
  /** A little tune: plucked, with a bell on top. */
  const tune = (notes: number[], gap: number, v: number, end = 0.6) => notes.forEach((f, i) => { const d = i === notes.length - 1 ? end : gap * 2.2, pan = (i / Math.max(1, notes.length - 1) - 0.5) * 0.7; pluck(f, d, v * 0.62, { dt: i * gap, pan }); bell(f * 2, d * 1.3, v * 0.42, { dt: i * gap, pan: -pan }); });
  const chord = (notes: number[], d: number, v: number, o: Shape = {}) => notes.forEach((f, i) => tone(f, f, d, v, { type: "sawtooth", wide: 9, bright: 2600, attack: 0.03, wet: 0.5, pan: (i / Math.max(1, notes.length - 1) - 0.5) * 0.9, ...o }));
  return { tone, noise, bell, pluck, thump, brush, shaker, tune, chord };
}

const SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319], side = () => Math.random() * 0.8 - 0.4, near = (f: number) => f * (0.97 + Math.random() * 0.06); let run = 0, ran = 0;
const MADE: Record<Cue, (k: Kit) => void> = {
  star: (k) => { const f = near(1); k.tone(1500 * f, 700 * f, 0.09, 0.05, { type: "triangle", wet: 0.12 }); k.bell(1760 * f, 0.12, 0.022); }, matestar: (k) => { const f = near(1); k.tone(1050 * f, 520 * f, 0.09, 0.032, { type: "triangle", pan: 0.25, wet: 0.12 }); },
  // popping several quickly climbs a scale, so a good run sounds like a little song
  pop: (k) => { const now = performance.now(); run = now - ran < 900 ? run + 1 : 0; ran = now; const f = SCALE[Math.min(run, 14) % 8] * (run > 7 ? 2 : 1), pan = side(); k.tone(f * 0.5, f * 1.02, 0.07, 0.16, { pan }); k.bell(f, 0.34, 0.13, { dt: 0.03, pan }); k.bell(f * 1.5, 0.24, 0.05, { dt: 0.08, pan }); k.noise("bandpass", 1100, 3200, 0.05, 0.16, { pan }); },
  bigpop: (k) => { k.thump(0.36, { f: 190 }); k.noise("lowpass", 2400, 160, 0.5, 0.3, { wet: 0.4 }); k.tune([392, 523, 659, 784], 0.06, 0.26, 0.6); }, dent: (k) => { k.tone(near(420), 230, 0.07, 0.1, { type: "square", bright: 1800 }); k.bell(near(1200), 0.09, 0.04); }, fizz: (k) => { k.noise("highpass", 2600, 7400, 0.2, 0.09, { pan: side() }); k.tone(near(600), 1500, 0.12, 0.06); },
  crumble: (k) => { for (let i = 0; i < 4; i++) k.noise("bandpass", 1900 - i * 260, 700, 0.06, 0.2 - i * 0.03, { dt: i * 0.028, q: 2, pan: side() }); k.tone(260, 120, 0.12, 0.1, { type: "triangle" }); },
  splat: (k) => { k.thump(0.3, { f: 210 }); k.noise("lowpass", 900, 180, 0.3, 0.26, { wet: 0.3 }); k.tone(330, 165, 0.42, 0.07, { type: "triangle", dt: 0.04 }); }, bubble: (k) => { k.tone(220, 760, 0.3, 0.2, { wet: 0.4 }); k.tone(330, 1100, 0.26, 0.1, { dt: 0.09, wet: 0.4 }); k.noise("bandpass", 500, 2200, 0.3, 0.08, { q: 3 }); }, unbubble: (k) => { k.noise("bandpass", 1500, 4200, 0.06, 0.3); k.tune([659, 880, 1175, 1319], 0.06, 0.24, 0.5); },
  saucer: (k) => { for (let i = 0; i < 12; i++) k.tone(i % 2 ? 740 : 932, i % 2 ? 932 : 740, 0.16, 0.05, { dt: i * 0.14, type: "triangle", pan: -0.8 + i * 0.145, wet: 0.4 }); }, gift: (k) => { k.tune([784, 988, 1175, 1568], 0.065, 0.24, 0.7); k.noise("highpass", 5000, 9000, 0.6, 0.04, { attack: 0.1 }); }, caught: (k) => k.tune([523, 784, 1047, 1319], 0.055, 0.26, 0.6), petready: (k) => { k.bell(880, 0.5, 0.13, { pan: -0.3 }); k.bell(1175, 0.7, 0.14, { dt: 0.12, pan: 0.3 }); k.bell(1760, 0.8, 0.06, { dt: 0.24 }); },
  ice: (k) => { [1568, 1976, 2349, 2637, 3136, 3951].forEach((f, i) => k.bell(f, 1.1, 0.065, { dt: i * 0.055, pan: i * 0.3 - 0.75, wet: 0.8, ratio: 2.41 })); k.noise("highpass", 3500, 9000, 0.9, 0.07, { attack: 0.2, wet: 0.6 }); k.tone(196, 98, 0.8, 0.12, { type: "triangle" }); }, flowers: (k) => { k.tune([523, 659, 784, 988, 1175, 1568], 0.075, 0.24, 0.9); k.chord([262, 330, 392, 494], 1.3, 0.035); },
  comet: (k) => { k.noise("bandpass", 350, 3400, 1.2, 0.4, { attack: 0.25, q: 1.4, pan: -0.4, wet: 0.5 }); k.tone(180, 1500, 1.1, 0.09, { type: "sawtooth", wide: 14, bright: 3000, attack: 0.2 }); k.thump(0.4, { dt: 0.95 }); }, dive: (k) => k.tone(1100, 240, 0.9, 0.06, { type: "triangle", wide: 10, wet: 0.4, pan: side() }), bosshit: (k) => { k.tone(near(190), 110, 0.08, 0.15, { type: "triangle" }); k.noise("bandpass", 900, 500, 0.04, 0.08); }, bosseye: (k) => { k.tone(460, 250, 0.12, 0.13, { type: "square", bright: 2600 }); k.bell(near(990), 0.2, 0.08); },
  taken: (k) => { k.tone(120, 620, 1.3, 0.15, { type: "sawtooth", wide: 16, bright: 2200, attack: 0.1, wet: 0.5 }); for (let i = 0; i < 9; i++) k.tone(400 + i * 60, 600 + i * 70, 0.1, 0.055, { dt: i * 0.13, pan: i % 2 ? 0.5 : -0.5 }); }, rescued: (k) => { k.tune([523, 659, 784, 1047, 1319], 0.075, 0.3, 0.9); k.chord([262, 330, 392, 523], 1.4, 0.05, { dt: 0.3 }); }, angry: (k) => { k.tone(130, 55, 1.1, 0.26, { type: "sawtooth", wide: 20, bright: 900, wet: 0.5 }); k.noise("lowpass", 700, 90, 0.9, 0.32, { wet: 0.4 }); k.thump(0.45); },
  // the town is in danger: two falling horns and a whistle that comes nearer; then a big soft catch; then everything blooms
  danger: (k) => { for (let i = 0; i < 3; i++) k.chord([311 - i * 18, 370 - i * 22], 0.34, 0.085, { dt: i * 0.42, bright: 1700 }); k.tone(1700, 420, 3.1, 0.05, { type: "triangle", attack: 0.6, wide: 8, wet: 0.5 }); k.noise("lowpass", 200, 900, 3, 0.14, { attack: 1.4 }); }, held: (k) => { k.thump(0.5, { f: 120 }); k.noise("bandpass", 600, 2600, 0.35, 0.22, { wet: 0.5 }); k.chord([196, 294, 392, 587], 1.5, 0.05, { bright: 3400 }); k.tone(196, 392, 1.45, 0.1, { type: "triangle", attack: 0.2 }); },
  townsaved: (k) => { k.thump(0.42); k.noise("lowpass", 5000, 300, 0.9, 0.2, { wet: 0.6 }); k.tune([523, 659, 784, 1047, 1319, 1568, 2093], 0.07, 0.3, 1.2); k.chord([262, 392, 523, 659], 1.8, 0.055, { dt: 0.1 }); k.chord([349, 440, 523, 698], 1.6, 0.04, { dt: 0.75 }); },
  together: (k) => { k.tone(110, 880, 2.3, 0.1, { type: "sawtooth", wide: 12, bright: 3200, attack: 0.3, wet: 0.5 }); k.tone(165, 1320, 2.3, 0.06, { attack: 0.3, wide: 8 }); for (let i = 0; i < 14; i++) k.brush(0.03 + i * 0.011, { dt: 2.2 * (1 - Math.pow(1 - i / 14, 1.6)) }); }, cleared: (k) => { k.tune([523, 659, 784, 1047, 784, 1047, 1319], 0.12, 0.3, 1.1); k.chord([262, 330, 392], 0.5, 0.05); k.chord([349, 440, 523], 0.45, 0.05, { dt: 0.4 }); k.chord([392, 494, 587, 784], 1.3, 0.05, { dt: 0.78 }); for (let i = 0; i < 4; i++) k.thump(0.24, { dt: i * 0.24 }); },
  lost: (k) => { k.tune([523, 494, 440, 392], 0.24, 0.2, 1); k.chord([196, 262, 330], 1.8, 0.035, { dt: 0.2, bright: 1300 }); }, arrive: (k) => { k.noise("bandpass", 260, 2000, 1.5, 0.16, { attack: 0.8, wet: 0.5, q: 1.2 }); k.tone(98, 196, 1.4, 0.12, { type: "sawtooth", wide: 12, bright: 900, attack: 0.4 }); k.bell(784, 0.6, 0.05, { dt: 1.1 }); }, tap: (k) => { k.tone(660, 990, 0.09, 0.14); k.bell(1319, 0.2, 0.06, { dt: 0.03 }); },
  boom: (k) => { k.noise("lowpass", 2600, 50, 2.2, 0.5, { wet: 0.8 }); k.tone(110, 28, 1.6, 0.45); k.thump(0.5); for (let i = 0; i < 16; i++) k.bell(SCALE[i % 8] * (i > 7 ? 4 : 2), 0.7, 0.045, { dt: 0.25 + i * 0.075, pan: side() * 2, wet: 0.8 }); },
  saved: (k) => { k.tune([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.15, 0.32, 1.6); [[262, 330, 392], [349, 440, 523], [392, 494, 587], [523, 659, 784, 1047]].forEach((c, i) => k.chord(c, i === 3 ? 2 : 0.34, 0.055, { dt: i * 0.3 })); for (let i = 0; i < 5; i++) k.thump(0.28, { dt: i * 0.3 }); },
};

// ---------- playing ----------
let quiet = 1;
function play(label: Cue | "march" | "party", make: (k: Kit) => void): void {
  const sheet = getGameSfxSensory(); if (!sheet.soundEnabled || sheet.soundVolume <= 0) return;
  try {
    const a = getSharedAudioContext(); if (!a) return; void a.resume?.()?.catch((error: unknown) => console.warn(" 🎮 [space-invaders-3d] [sound] [blocked]", { label, error }));
    const r = room(a); r.level.gain.setTargetAtTime(sheet.soundVolume * quiet, a.currentTime, 0.08); r.tone.frequency.value = CUTOFF[sheet.soundBrightness]; make(kit(a, a.currentTime + 0.005, loud(label)));
  } catch (error) { console.warn(" 🎮 [space-invaders-3d] [sound] [failed]", { label, error }); }
}
export function sound(cue: Cue): void { const now = performance.now(); if (now - (last[cue] ?? -999) < (GAP[cue] ?? 30)) return; last[cue] = now; play(cue, MADE[cue]); }
/** While her companion speaks, the game goes quiet under the voice. */
export function duck(on: boolean): void { quiet = on ? 0.35 : 1; const a = getSharedAudioContext(); if (a) room(a).level.gain.setTargetAtTime(getGameSfxSensory().soundVolume * quiet, a.currentTime, 0.12); }

// ---------- the march ----------
/** The famous four steps; each wave has its own, and its own small tune over them. */
const BASS = [[110, 98, 87.3, 82.4], [110, 130.8, 98, 87.3], [82.4, 98, 110, 73.4], [73.4, 77.8, 73.4, 65.4]], OVER = [[440, 0, 523, 0, 659, 0, 523, 0], [440, 523, 0, 659, 0, 784, 659, 0], [659, 0, 494, 0, 587, 0, 440, 0], [294, 0, 311, 0, 294, 0, 220, 0]];
/** `heat` goes from 0 (a full fleet) to 1 (nobody left): the whole march climbs up to five half-steps, and drums join in. */
export const climb = (heat: number) => Math.pow(2, Math.floor(Math.min(0.999, Math.max(0, heat)) * 6) / 12);
export function march(k: Kit, n: number, wave: number, heat: number): void {
  const up = climb(heat), f = BASS[wave][n % 4] * up, g = OVER[wave][n % 8] * up, on = n % 2 === 0;
  k.tone(f, f * 0.97, 0.2, 0.2, { type: "sawtooth", wide: 6, bright: 700 + 900 * heat, wet: 0.08 }); k.tone(f, f * 0.94, 0.18, 0.2, { wet: 0 }); if (on) k.thump(0.22 + 0.08 * heat); else k.shaker(0.05);
  if (g) k.pluck(g, 0.24, 0.05 + 0.02 * heat, { pan: n % 4 ? 0.35 : -0.35 }); if (heat > 0.3 && !on) k.brush(0.09); if (heat > 0.55) { k.shaker(0.04, { dt: 0.07, pan: 0.4 }); k.bell(f * 8, 0.12, 0.022, { pan: -0.4 }); } if (heat > 0.8) k.pluck(f * 4, 0.1, 0.045, { dt: 0.06, pan: 0.2 });
}
export const marchBeat = (n: number, wave: number, heat: number): void => play("march", (k) => march(k, n, wave, heat));
/** Everybody dances at the end: four chords, round and round. */
const DANCE = [[262, 330, 392], [220, 262, 330], [175, 220, 262], [196, 247, 294]], SONG = [1047, 0, 784, 880, 0, 1047, 1319, 0, 1175, 0, 1047, 880, 0, 784, 659, 0, 698, 0, 880, 1047, 0, 880, 698, 0, 784, 880, 988, 1175, 0, 988, 784, 0];
function party(k: Kit, n: number): void { const c = DANCE[(n >> 3) % 4]; if (n % 2 === 0) { k.thump(0.24); k.pluck(c[0] / 2, 0.2, 0.12, { bright: 600 }); } else { k.brush(0.08); k.chord(c, 0.16, 0.03, { attack: 0.005 }); } k.shaker(0.03, { dt: 0.05 }); const f = SONG[n % 32]; if (f) { k.pluck(f, 0.26, 0.06, { pan: 0.25 }); k.bell(f * 2, 0.3, 0.03, { pan: -0.25 }); } }
export const partyBeat = (n: number): void => play("party", (k) => party(k, n));

/** Renders a cue, or a stretch of march, without speakers, so its loudness can be measured. */
export async function renderCue(what: Cue | "march" | "busy" | "party", seconds = 4, heat = 0): Promise<AudioBuffer> {
  const a = new OfflineAudioContext(2, Math.ceil(44_100 * seconds), 44_100), r = room(a); r.level.gain.value = 1; r.tone.frequency.value = CUTOFF.bright; const beat = 0.62 - 0.44 * heat;
  if (what === "party") for (let n = 0; n * 0.238 < seconds - 0.4; n++) party(kit(a, 0.01 + n * 0.238, loud("party")), n);
  else if (what !== "march" && what !== "busy") MADE[what](kit(a, 0.01, loud(what)));
  if (what === "march" || what === "busy") for (let n = 0; n * beat < seconds - 0.3; n++) march(kit(a, 0.01 + n * beat, loud("march")), n, 0, heat);
  if (what === "busy") for (let t = 0; t < seconds - 0.5; t += 0.11) (["star", "pop", "matestar", "fizz", "pop", "splat", "bosseye", "crumble", "bigpop"] as const).forEach((c, i, all) => { if (Math.round(t / 0.11) % all.length === i) MADE[c](kit(a, 0.02 + t, loud(c))); });
  if (what === "busy") { MADE.boom(kit(a, 1, loud("boom"))); MADE.townsaved(kit(a, 1.3, loud("townsaved"))); }
  return a.startRendering();
}
