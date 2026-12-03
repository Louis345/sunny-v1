import { playSynth } from "../../utils/gameSfx";

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
type Tone = (f: number, f2: number | null, type: OscillatorType, t: number, d: number, g: number) => void;
type Noise = (t: number, d: number, g: number, f1: number, f2: number, type?: BiquadFilterType) => void;

/**
 * The hallway's sounds (approved mock, 2026-12-01), synthesized on the shared game-sound context at her chart's sensory
 * volume (gameSfx is the one owner). The 3D hallway and the flat picture doors play the same sounds.
 */
export class HallwaySfx {
  private noiseBuf: AudioBuffer | null = null;
  init(): void { playSynth("subject-door-wake", () => undefined); }
  close(): void { this.noiseBuf = null; }
  private run(label: string, play: (tone: Tone, noise: Noise) => void): void {
    playSynth(`subject-door-${label}`, (ac, out) => {
      if (!this.noiseBuf || this.noiseBuf.sampleRate !== ac.sampleRate) {
        this.noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const nd = this.noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      }
      const buffer = this.noiseBuf;
      play((f, f2, type, t, d, g) => {
        const t0 = ac.currentTime + t, o = ac.createOscillator(), e = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t0);
        if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d);
        e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(g, t0 + 0.005); e.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
        o.connect(e); e.connect(out); o.start(t0); o.stop(t0 + d + 0.05);
      }, (t, d, g, f1, f2, type = "bandpass") => {
        const t0 = ac.currentTime + t, src = ac.createBufferSource(); src.buffer = buffer; const fl = ac.createBiquadFilter(); fl.type = type;
        fl.frequency.setValueAtTime(f1, t0); fl.frequency.exponentialRampToValueAtTime(f2, t0 + d);
        const e = ac.createGain(); e.gain.setValueAtTime(0, t0); e.gain.linearRampToValueAtTime(g, t0 + 0.02); e.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
        src.connect(fl); fl.connect(e); e.connect(out); src.start(t0); src.stop(t0 + d + 0.05);
      });
    });
  }
  click(): void { this.run("click", (tone, noise) => { tone(2200, 1300, "square", 0, 0.025, 0.035); noise(0, 0.04, 0.06, 3000, 5000, "highpass"); }); }
  rattle(): void { this.run("rattle", (tone, noise) => [0, 0.07, 0.14].forEach((t) => { tone(260, 200, "triangle", t, 0.04, 0.08); noise(t, 0.04, 0.05, 1800, 1400); })); }
  creak(): void { this.run("creak", (tone, noise) => { tone(75, 118, "sawtooth", 0, 0.9, 0.05); noise(0, 0.85, 0.08, 300, 1200); }); }
  thud(): void { this.run("thud", (tone) => tone(130, 60, "sine", 0, 0.22, 0.2)); }
  whoosh(up: boolean): void { this.run("whoosh", (_tone, noise) => noise(0, 1.1, 0.16, up ? 300 : 3000, up ? 4000 : 300)); }
  /** A star lights on her arch: each one a step higher. */
  chime(k: number): void {
    const m = [76, 79, 81, 84, 86, 88, 91][Math.min(6, Math.max(0, k))];
    this.run("chime", (tone) => { tone(hz(m), null, "triangle", 0, 0.9, 0.12); tone(hz(m + 12), null, "sine", 0.06, 0.6, 0.05);
      for (let i = 0; i < 4; i++) tone(hz(96 + Math.floor(Math.random() * 8)), null, "sine", 0.04 + i * 0.04, 0.25, 0.025); });
  }
  /** A door's arch is full: it turns gold. */
  goldChord(): void {
    this.run("gold", (tone) => { [60, 64, 67, 72, 76].forEach((m, i) => tone(hz(m), null, "triangle", i * 0.02, 1.8, 0.065)); tone(hz(48), null, "sine", 0, 1.5, 0.12);
      [84, 88, 91, 96, 100].forEach((m, i) => tone(hz(m), null, "sine", 0.15 + i * 0.06, 0.5, 0.05)); });
  }
  /** Her board appears after a door (owner 2026-12-02: "a magical sound when seeing the board, it's a new experience"):
   *  a rising sparkle over a soft shimmer, then a warm landing chord. */
  reveal(): void {
    this.run("reveal", (tone, noise) => {
      noise(0, 1.4, 0.05, 2500, 9000, "highpass");
      [72, 76, 79, 84, 88, 91, 96].forEach((m, i) => tone(hz(m), null, "sine", i * 0.07, 0.7, 0.06));
      [96, 100, 103, 108].forEach((m, i) => tone(hz(m), null, "triangle", 0.3 + i * 0.09, 0.35, 0.025));
      [60, 67, 72, 76].forEach((m) => tone(hz(m), null, "triangle", 0.55, 1.6, 0.05));
    });
  }
  /** The grand door swings open. */
  fanfare(): void {
    this.run("fanfare", (tone) => {
      ([[67, 0, 0.15], [72, 0.17, 0.15], [76, 0.34, 0.15], [79, 0.51, 0.45], [76, 1.0, 0.15], [79, 1.17, 1.1]] as const)
        .forEach(([m, t, d]) => { tone(hz(m), null, "sawtooth", t, d, 0.06); tone(hz(m - 12), null, "square", t, d, 0.03); });
      [72, 76, 79, 84].forEach((m) => tone(hz(m), null, "triangle", 1.17, 1.6, 0.06));
      tone(90, 40, "sine", 1.17, 0.7, 0.3);
    });
  }
}
