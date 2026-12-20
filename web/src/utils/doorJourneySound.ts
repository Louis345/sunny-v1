import { getSharedAudioContext, playSynth } from "./gameSfx";
import { voiceFloor, type VoiceFloorState } from "./voiceFloor";

/**
 * The sound of one trip from a subject door to her board: latch, door, a flight that holds for as long as the board
 * takes, and a landing in the same key (C major). Recorded files (src/scripts/buildDoorJourneySounds.ts) played through
 * gameSfx, the one game-sound owner, at her chart's volume and brightness. Nothing ever stops dead: what ends early fades.
 */
export type DoorJourneySound = {
  tap(): void;
  open(): void;
  /** Starts the flight; it holds until land() or cancel(). */
  fly(): void;
  /** Her board is there ("board"), or it is still being made ("waiting": calm, and "board" may still follow). */
  land(kind: "board" | "waiting"): void;
  /** One board stop appears; each index is a step higher. */
  stopPop(index: number): void;
  /** A door shuts behind her: the latch, lower and softer. */
  close(): void;
  /** The door failed or she left: fade everything out. */
  cancel(): void;
};

export const DOOR_JOURNEY_FILES = {
  latch: "/sfx/door-journey/latch.mp3",
  open: "/sfx/door-journey/open.mp3",
  flight: "/sfx/door-journey/flight.mp3",
  land: "/sfx/door-journey/land.mp3",
  landQuiet: "/sfx/door-journey/land-quiet.mp3",
  pathPop: "/sfx/door-journey/path-pop.mp3",
} as const;
type Sound = keyof typeof DOOR_JOURNEY_FILES;

const VOLUME: Record<Sound, number> = { latch: 0.8, open: 0.8, flight: 1.25, land: 1, landQuiet: 0.9, pathPop: 0.35 };
/** The file's first, quieter half second: skipped, so the flight is up before the door's own sound is gone. */
const FLIGHT_SKIP_S = 0.45;
/** The part of flight.mp3 that repeats without a seam (cut that way by scripts/masterDoorJourneySounds.sh). */
export const FLIGHT_LOOP = { start: 1.2, end: 10 } as const;
/** How long anything that stops early takes to fade. */
export const FADE_S = 0.2;
/** The flight fades under the landing's first notes. */
const LANDING_CROSSFADE_S = 0.45;
/** The flight grows louder and brighter over this long, as she speeds up. */
const SWELL_S = 1.5;
/** Her board's request gives up after 15 s, so a flight this old belongs to nobody. */
const FLIGHT_LIMIT_MS = 30_000;
/** Level under someone's voice. */
const DUCK: Record<VoiceFloorState, number> = { free: 1, companion: 0.3, announcer: 0.55 };
/** Semitones above C: a pentatonic climb, so every pop fits the landing chord. */
const POP_STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

const log = (action: string, result: string, detail = "") => console.log(` 🎮 [door-journey-sound] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);

const buffers = new Map<Sound, AudioBuffer>();
let loading: Promise<void> | null = null;

/** Fetches and decodes the sounds while her doors are on screen. Never rejects; a file that failed is tried again next time. */
export function preloadDoorJourneySounds(): Promise<void> {
  if (loading) return loading;
  const wanted = (Object.keys(DOOR_JOURNEY_FILES) as Sound[]).filter((name) => !buffers.has(name));
  if (!wanted.length) return Promise.resolve();
  const run = loadSounds(wanted).finally(() => { if (loading === run) loading = null; });
  loading = run;
  return run;
}

async function loadSounds(wanted: Sound[]): Promise<void> {
  const context = getSharedAudioContext();
  if (!context) { log("load", "no-audio"); return; }
  await Promise.all(wanted.map(async (name) => {
    try {
      const response = await fetch(DOOR_JOURNEY_FILES[name]);
      if (!response.ok) throw new Error(`status ${response.status}`);
      buffers.set(name, await context.decodeAudioData(await response.arrayBuffer()));
    } catch (error) {
      console.warn(` 🎮 [door-journey-sound] [load] [failed] sound=${name}`, error);
    }
  }));
  log("load", "done", `ready=${buffers.size}/${Object.keys(DOOR_JOURNEY_FILES).length}`);
}

/** Test seam: forget decoded sounds. */
export function resetDoorJourneySoundsForTests(): void { buffers.clear(); loading = null; }

type Voice = { fadeOut: (seconds: number) => void; duck: (level: number, seconds: number) => void };

export function createDoorJourneySound(): DoorJourneySound {
  const voices = new Set<Voice>();
  let unsubscribe: (() => void) | null = null;
  let flight: Voice | null = null;
  let flightLimit: ReturnType<typeof setTimeout> | null = null;
  let flying = false;
  let landed: "board" | "waiting" | null = null;

  const listen = () => {
    unsubscribe ??= voiceFloor.onChange((holder) => voices.forEach((voice) => voice.duck(DUCK[holder], holder === "free" ? 0.25 : 0.06)));
  };
  const drop = (voice: Voice) => {
    voices.delete(voice);
    if (!voices.size) { unsubscribe?.(); unsubscribe = null; }
  };

  const play = (name: Sound, options: { rate?: number; level?: number; swell?: boolean } = {}): Voice | null => {
    const buffer = buffers.get(name);
    if (!buffer) { log(name, "not-ready"); return null; }
    let voice: Voice | null = null;
    const heard = playSynth(`door-journey-${name}`, (context, out) => {
      const now = context.currentTime;
      const source = context.createBufferSource(), fade = context.createGain(), duck = context.createGain();
      source.buffer = buffer;
      source.playbackRate.value = options.rate ?? 1;
      fade.gain.value = 1;
      duck.gain.value = DUCK[voiceFloor.current()];
      const level = context.createGain();
      level.gain.value = VOLUME[name] * (options.level ?? 1);
      let head: AudioNode = source;
      if (options.swell) {
        source.loop = true; source.loopStart = FLIGHT_LOOP.start; source.loopEnd = FLIGHT_LOOP.end;
        const bright = context.createBiquadFilter();
        bright.type = "lowpass";
        bright.frequency.setValueAtTime(3000, now);
        bright.frequency.exponentialRampToValueAtTime(16_000, now + SWELL_S);
        level.gain.setValueAtTime(VOLUME[name] * 0.75, now);
        level.gain.linearRampToValueAtTime(VOLUME[name], now + SWELL_S);
        source.connect(bright);
        head = bright;
      }
      head.connect(level); level.connect(fade); fade.connect(duck); duck.connect(out);
      let fading = false;
      const made: Voice = {
        fadeOut(seconds) {
          if (fading) return;
          fading = true;
          const from = context.currentTime;
          fade.gain.setValueAtTime(1, from);
          fade.gain.linearRampToValueAtTime(0, from + seconds);
          source.stop(from + seconds + 0.02);
        },
        duck(to, seconds) { duck.gain.setTargetAtTime(to, context.currentTime, seconds); },
      };
      source.onended = () => drop(made);
      source.start(now, options.swell ? FLIGHT_SKIP_S : 0);
      voice = made;
      voices.add(made);
      listen();
    });
    log(name, heard && voice ? "playing" : "silent");
    return voice;
  };

  const endFlight = (seconds: number) => {
    flying = false;
    if (flightLimit) clearTimeout(flightLimit);
    flightLimit = null;
    flight?.fadeOut(seconds);
    flight = null;
  };

  const startFlight = () => {
    flight = play("flight", { swell: true });
    if (!flight) return;
    flightLimit = setTimeout(() => { log("flight", "timed-out"); endFlight(FADE_S); }, FLIGHT_LIMIT_MS);
  };

  return {
    tap() { landed = null; play("latch"); },
    open() { landed = null; play("open"); },
    fly() {
      if (flying) return;
      flying = true;
      landed = null;
      if (buffers.has("flight")) { startFlight(); return; }
      log("flight", "waiting-for-file");
      preloadDoorJourneySounds()
        .then(() => { if (flying && !flight) startFlight(); })
        .catch((error: unknown) => console.warn(" 🎮 [door-journey-sound] [flight] [failed]", error));
    },
    land(kind) {
      if (landed === kind || landed === "board") return;
      landed = kind;
      play(kind === "board" ? "land" : "landQuiet");
      endFlight(LANDING_CROSSFADE_S);
    },
    stopPop(index) {
      const step = POP_STEPS[Math.max(0, Math.min(POP_STEPS.length - 1, Math.floor(index) || 0))];
      play("pathPop", { rate: 2 ** (step / 12) });
    },
    close() { play("latch", { rate: 0.75, level: 0.5 }); },
    cancel() {
      endFlight(FADE_S);
      landed = null;
      if (!voices.size) return;
      voices.forEach((voice) => voice.fadeOut(FADE_S));
      log("cancel", "faded");
    },
  };
}
