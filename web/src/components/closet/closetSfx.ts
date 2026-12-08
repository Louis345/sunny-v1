/**
 * Closet sound effects: Sunny's own committed SFX files for coins, chests and pops, plus a
 * synthesised magic swish + chime for dressing her, so each change sounds a little different (random notes).
 * Everything plays through the one game-sound owner (gameSfx.ts): its shared context and the child's sensory sheet.
 * Every failure logs.
 */
import { getGameSfxSensory, getSharedAudioContext, playSfxFile, sfxOutput } from "../../utils/gameSfx";

export type LedgerTier = "common" | "rare" | "epic" | "legendary";

const FILES = {
  coin: "/a3d/sfx/coin.mp3",
  tick: "/sfx/loot/tick.mp3",
  pop: "/sfx/pronunciation/hit_pop.wav",
  thunk: "/sfx/pronunciation/miss_thunk.wav",
  riser: "/a3d/sfx/riser.mp3",
  common: "/sfx/loot/common.mp3",
  rare: "/sfx/loot/rare.mp3",
  epic: "/sfx/loot/epic.mp3",
  legendary: "/sfx/loot/legendary.mp3",
  fanfare: "/sfx/loot/fanfare.mp3",
} as const;
type FileSound = keyof typeof FILES;

export type ClosetSound =
  | "wear" | "try-on" | "take-off" | "wear-look" | "buy" | "cant-afford" | "save-look" | "tab"
  | "emote-send" | "chest-rattle" | "chest-miss" | "chest-game" | "chest-hit" | "door" | "register";

/** Background music for the store: the loop the family picked in the sandbox, already in Sunny's public folder (a
 * cook-off game's asset path, not child data). */
export const STORE_MUSIC = {
  cart: "/games/cookoff/fable-ila/assets/sfx/cart-music.mp3",
} as const;
export type StoreMusic = keyof typeof STORE_MUSIC | "off";

const log = (action: string, result: string, detail = "") => console.log(` 🎮 [closet-sfx] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);

/** Major pentatonic, so any random pick of notes sounds pleasant. */
const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

class ClosetSfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<FileSound, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private music: { stop?: () => void } | null = null;
  private musicTrack: StoreMusic = "off";
  private _muted = false;

  get muted(): boolean {
    return this._muted;
  }
  set muted(value: boolean) {
    if (value === this._muted) return;
    this._muted = value;
    if (this.musicTrack === "off") return;
    if (value) this.music?.stop?.();
    else this.playMusicOnce(this.musicTrack);
  }

  /** Starts (or switches) the store music. Call from a tap so the browser allows sound. It plays through the one
   * game-sound owner (gameSfx.ts) at the child's sensory volume, and loops until stopMusic (the exit: the track is
   * cleared, so the next ending does not restart it). */
  startMusic(track: StoreMusic): void {
    if (track === "off") return this.stopMusic();
    if (this.musicTrack === track) return;
    this.stopMusic();
    this.musicTrack = track;
    if (this._muted) {
      log("music", "ready-muted", `track=${track}`);
      return;
    }
    this.playMusicOnce(track);
  }

  private playMusicOnce(track: StoreMusic): void {
    if (track === "off") return;
    const controller: { stop?: () => void } = {};
    this.music = controller;
    const started = playSfxFile(STORE_MUSIC[track], {
      label: `closet-music:${track}`,
      volume: 0.22,
      controller,
      onEnded: () => {
        if (this.music === controller && this.musicTrack === track && !this._muted) this.playMusicOnce(track);
      },
    });
    log("music", started ? "playing" : "silent", `track=${track}`);
  }

  stopMusic(): void {
    if (this.musicTrack === "off") return;
    this.music?.stop?.();
    this.music = null;
    log("music", "stopped", `track=${this.musicTrack}`);
    this.musicTrack = "off";
  }

  private ensure(): AudioContext | null {
    if (!getGameSfxSensory().soundEnabled) return null;
    if (!this.ctx) {
      // The one shared context and the sensory sheet's output (BUGS.md 2026-11-08: one owner for game sound).
      this.ctx = getSharedAudioContext();
      if (!this.ctx) {
        log("context", "unavailable");
        return null;
      }
      const out = sfxOutput(this.ctx, getGameSfxSensory(), 0.7);
      this.master = this.ctx.createGain();
      this.master.connect(out);
      log("context", "shared");
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch((error) => log("context", "resume-failed", String(error)));
    if (!this.loading) this.loading = this.loadAll();
    return this.ctx;
  }

  private async loadAll(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    await Promise.all((Object.keys(FILES) as FileSound[]).map(async (name) => {
      try {
        const response = await fetch(FILES[name]);
        if (!response.ok) throw new Error(`status ${response.status}`);
        this.buffers.set(name, await ctx.decodeAudioData(await response.arrayBuffer()));
      } catch (error) {
        log("load", "failed", `sound=${name} error=${String(error)}`);
      }
    }));
    log("load", "done", `loaded=${this.buffers.size}/${Object.keys(FILES).length}`);
  }

  private file(name: FileSound, delay = 0, gain = 1): void {
    const ctx = this.ctx;
    const buffer = this.buffers.get(name);
    if (!ctx || !this.master) return;
    if (!buffer) {
      // First tap of the session: the files are still decoding. Play as soon as they are ready.
      void this.loading?.then(() => { if (this.buffers.has(name)) this.file(name, delay, gain); });
      return;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const level = ctx.createGain();
    level.gain.value = gain;
    source.connect(level).connect(this.master);
    source.start(ctx.currentTime + delay);
  }

  /** A filtered noise whoosh: up for putting on, down for taking off. */
  private swish(up: boolean, gain: number, duration = 0.32): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.2;
    const now = ctx.currentTime;
    filter.frequency.setValueAtTime(up ? 500 : 3500, now);
    filter.frequency.exponentialRampToValueAtTime(up ? 4200 : 400, now + duration);
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.0001, now);
    level.gain.exponentialRampToValueAtTime(gain, now + duration * 0.35);
    level.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter).connect(level).connect(this.master);
    source.start(now);
  }

  /** Little bell notes, rising, from a random spot on the scale. */
  private chime(notes: number, gain: number, delay = 0.08, step = 0.07): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const root = 880 * Math.pow(2, (Math.floor(Math.random() * 5) - 2) / 12);
    const start = Math.floor(Math.random() * 3);
    for (let i = 0; i < notes; i++) {
      const semis = PENTATONIC[Math.min(PENTATONIC.length - 1, start + i + (Math.random() < 0.3 ? 1 : 0))];
      const t = ctx.currentTime + delay + i * step;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = root * Math.pow(2, semis / 12);
      const sparkle = ctx.createOscillator();
      sparkle.type = "triangle";
      sparkle.frequency.value = osc.frequency.value * 2;
      const level = ctx.createGain();
      level.gain.setValueAtTime(0.0001, t);
      level.gain.exponentialRampToValueAtTime(gain, t + 0.01);
      level.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      const sparkleLevel = ctx.createGain();
      sparkleLevel.gain.value = 0.25;
      osc.connect(level);
      sparkle.connect(sparkleLevel).connect(level);
      level.connect(this.master);
      osc.start(t);
      sparkle.start(t);
      osc.stop(t + 0.5);
      sparkle.stop(t + 0.5);
    }
  }

  /** A camera shutter for saving a look. */
  private shutter(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    for (const offset of [0, 0.07]) {
      const length = Math.floor(ctx.sampleRate * 0.04);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = 1800;
      const level = ctx.createGain();
      level.gain.value = 0.5;
      source.connect(filter).connect(level).connect(this.master);
      source.start(ctx.currentTime + offset);
    }
  }

  /** A shop door bell: two soft notes, high then low. */
  private doorBell(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    [1318.5, 1046.5].forEach((freq, i) => {
      const t = ctx.currentTime + i * 0.22;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const level = ctx.createGain();
      level.gain.setValueAtTime(0.0001, t);
      level.gain.exponentialRampToValueAtTime(0.22, t + 0.01);
      level.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      osc.connect(level).connect(this.master!);
      osc.start(t);
      osc.stop(t + 1);
    });
  }

  play(sound: ClosetSound, tier?: LedgerTier): void {
    if (this._muted) return;
    if (!this.ensure()) return;
    switch (sound) {
      case "wear": this.swish(true, 0.35); this.chime(4, 0.12); break;
      case "try-on": this.swish(true, 0.25, 0.26); this.chime(2, 0.08); break;
      case "take-off": this.swish(false, 0.3); break;
      case "wear-look": this.swish(true, 0.4, 0.4); this.chime(6, 0.12, 0.1, 0.06); break;
      case "buy": this.file("coin"); this.file(tier ?? "common", 0.15, 0.9); break;
      case "cant-afford": this.file("thunk"); break;
      case "save-look": this.shutter(); this.file("tick", 0.15, 0.6); break;
      case "tab": this.file("tick", 0, 0.5); break;
      case "emote-send": this.file("pop"); break;
      case "chest-rattle": this.file("riser", 0, 0.8); break;
      case "chest-miss": this.file("thunk"); break;
      case "chest-game": this.file("epic"); break;
      case "door": this.doorBell(); break;
      case "register": this.file("coin"); this.chime(3, 0.14, 0.12, 0.05); this.file("tick", 0.3, 0.5); break;
      case "chest-hit":
        this.file(tier ?? "common");
        if (tier === "legendary") this.file("fanfare", 0.6, 0.8);
        break;
    }
    log("play", "ok", `sound=${sound}${tier ? ` tier=${tier}` : ""}`);
  }
}

export const closetSfx = new ClosetSfx();
