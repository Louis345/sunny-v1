import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOOR_JOURNEY_FILES, FADE_S, FLIGHT_LOOP, createDoorJourneySound, preloadDoorJourneySounds, resetDoorJourneySoundsForTests } from "../utils/doorJourneySound";
import { resetSharedAudioContextForTests, setGameSfxSensory } from "../utils/gameSfx";
import { voiceFloor } from "../utils/voiceFloor";

/** Human catch 2026-12-19: the door sounds cut off and the flight ended in silence before her board appeared. */
type Ramp = { to: number; at: number };
class FakeParam {
  value = 1;
  ramps: Ramp[] = [];
  targets: number[] = [];
  setValueAtTime(value: number) { this.value = value; }
  linearRampToValueAtTime(to: number, at: number) { this.ramps.push({ to, at }); }
  exponentialRampToValueAtTime(to: number, at: number) { this.ramps.push({ to, at }); }
  setTargetAtTime(to: number) { this.targets.push(to); }
}
class FakeNode {
  gain = new FakeParam(); frequency = new FakeParam(); playbackRate = new FakeParam();
  type = ""; loop = false; loopStart = 0; loopEnd = 0; buffer: { file: string } | null = null;
  onended: (() => void) | null = null;
  next: FakeNode | null = null;
  startedAt: number | null = null; stoppedAt: number | null = null;
  connect(node: FakeNode) { this.next = node; return node; }
  start(at: number) { this.startedAt = at; }
  stop(at: number) { this.stoppedAt = at; }
}
let contexts: FakeContext[] = [];
class FakeContext {
  currentTime = 0; state = "running"; destination = new FakeNode(); sources: FakeNode[] = [];
  constructor() { contexts.push(this); }
  resume() { return Promise.resolve(); }
  createGain() { return new FakeNode(); }
  createBiquadFilter() { return new FakeNode(); }
  createBufferSource() { const node = new FakeNode(); this.sources.push(node); return node; }
  decodeAudioData(data: { file: string; bad?: boolean }) { return data.bad ? Promise.reject(new Error("undecodable")) : Promise.resolve({ file: data.file }); }
}
let missing: string[] = [], undecodable: string[] = [];
const fetchFile = vi.fn((url: string) => Promise.resolve({
  ok: !missing.includes(url), status: missing.includes(url) ? 404 : 200,
  arrayBuffer: () => Promise.resolve({ file: url, bad: undecodable.includes(url) }),
}));
const played = (name: keyof typeof DOOR_JOURNEY_FILES) => contexts[0].sources.filter((node) => node.buffer?.file === DOOR_JOURNEY_FILES[name] && node.startedAt !== null);
/** The voice's nodes from the source to the speaker. */
const chain = (source: FakeNode) => { const nodes: FakeNode[] = []; for (let node: FakeNode | null = source.next; node && nodes.length < 10; node = node.next) nodes.push(node); return nodes; };
const fadeOf = (source: FakeNode) => chain(source).flatMap((node) => node.gain.ramps).find((ramp) => ramp.to === 0);

beforeEach(() => {
  contexts = []; missing = []; undecodable = []; fetchFile.mockClear();
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("fetch", fetchFile);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  resetSharedAudioContextForTests(); resetDoorJourneySoundsForTests(); setGameSfxSensory(null);
});
afterEach(() => { voiceFloor.companionEnded(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("door journey sound", () => {
  it("every file it plays is in the public folder", () => {
    for (const file of Object.values(DOOR_JOURNEY_FILES)) expect(existsSync(resolve(__dirname, "../../public", `.${file}`)), file).toBe(true);
  });

  it("decodes each file once, however often the hallway asks", async () => {
    await Promise.all([preloadDoorJourneySounds(), preloadDoorJourneySounds()]);
    await preloadDoorJourneySounds();
    expect(fetchFile).toHaveBeenCalledTimes(Object.keys(DOOR_JOURNEY_FILES).length);
    expect(contexts).toHaveLength(1);
  });

  it("the flight holds until the board is there, then fades under a landing that starts at once", async () => {
    await preloadDoorJourneySounds();
    const sound = createDoorJourneySound();
    sound.tap(); sound.open(); sound.fly();
    const [flight] = played("flight");
    expect(flight).toMatchObject({ loop: true, loopStart: FLIGHT_LOOP.start, loopEnd: FLIGHT_LOOP.end, stoppedAt: null });
    contexts[0].currentTime = 14; // a very late board
    sound.land("board");
    expect(played("land")[0].startedAt).toBe(14);
    expect(fadeOf(flight)!.at).toBeGreaterThanOrEqual(14 + FADE_S);
    expect(flight.stoppedAt!).toBeGreaterThanOrEqual(fadeOf(flight)!.at);
    expect(played("latch")[0].stoppedAt).toBeNull(); // short sounds ring out
  });

  it("a board that is not ready gets the quiet landing, and the joyful one when it arrives", async () => {
    await preloadDoorJourneySounds();
    const sound = createDoorJourneySound();
    sound.fly(); sound.land("waiting"); sound.land("waiting");
    expect(played("landQuiet")).toHaveLength(1);
    expect(played("land")).toHaveLength(0);
    sound.land("board"); sound.land("board");
    expect(played("land")).toHaveLength(1);
  });

  it("each stop pops a little higher, and the top note is never shrill", async () => {
    await preloadDoorJourneySounds();
    const sound = createDoorJourneySound();
    for (let index = 0; index < 8; index += 1) sound.stopPop(index);
    sound.stopPop(99); sound.stopPop(-1);
    const rates = played("pathPop").map((node) => node.playbackRate.value);
    expect(rates.slice(0, 8)).toEqual([...rates.slice(0, 8)].sort((a, b) => a - b));
    expect(new Set(rates.slice(0, 8)).size).toBe(8);
    expect(rates[8]).toBeLessThanOrEqual(4);
    expect(rates[9]).toBe(1);
  });

  it("cancel fades everything, never a hard stop, and a later landing is a new journey's", async () => {
    await preloadDoorJourneySounds();
    const sound = createDoorJourneySound();
    sound.open(); sound.fly();
    contexts[0].currentTime = 1;
    sound.cancel(); sound.cancel();
    for (const source of [...played("open"), ...played("flight")]) {
      expect(fadeOf(source)!.at).toBeCloseTo(1 + FADE_S);
      expect(source.stoppedAt!).toBeGreaterThanOrEqual(1 + FADE_S);
    }
    sound.tap(); sound.fly();
    expect(played("flight")).toHaveLength(2);
  });

  it("ducks while her companion speaks, comes back after, and stops listening when the sounds are over", async () => {
    await preloadDoorJourneySounds();
    const sound = createDoorJourneySound();
    sound.fly();
    const targets = () => chain(played("flight")[0]).flatMap((node) => node.gain.targets);
    voiceFloor.companionStarted();
    expect(targets().at(-1)).toBeLessThan(0.5);
    voiceFloor.companionEnded();
    expect(targets().at(-1)).toBe(1);
    const before = targets().length;
    sound.cancel();
    played("flight")[0].onended?.();
    voiceFloor.companionStarted();
    expect(targets()).toHaveLength(before);
  });

  it("a sound that starts while her companion is already talking starts quiet", async () => {
    await preloadDoorJourneySounds();
    voiceFloor.companionStarted();
    createDoorJourneySound().land("board");
    expect(chain(played("land")[0]).some((node) => node.gain.value < 0.5)).toBe(true);
  });

  it("a second trip that never flew (board to board) still has its landing", async () => {
    await preloadDoorJourneySounds();
    const sound = createDoorJourneySound();
    sound.open(); sound.land("board"); sound.open(); sound.land("board");
    expect(played("land")).toHaveLength(2);
  });

  it("a door that closes is soft: quieter and lower than her tap", async () => {
    await preloadDoorJourneySounds();
    const sound = createDoorJourneySound();
    sound.tap(); sound.close();
    const [tap, close] = played("latch").map((node) => ({ rate: node.playbackRate.value, level: Math.min(...chain(node).map((link) => link.gain.value)) }));
    expect(close.level).toBeLessThan(tap.level);
    expect(close.rate).toBeLessThan(tap.rate);
  });

  it("a missing or broken file is logged and never stops the journey", async () => {
    missing = [DOOR_JOURNEY_FILES.flight]; undecodable = [DOOR_JOURNEY_FILES.open];
    await expect(preloadDoorJourneySounds()).resolves.toBeUndefined();
    const sound = createDoorJourneySound();
    expect(() => { sound.tap(); sound.open(); sound.fly(); sound.land("board"); }).not.toThrow();
    expect(played("land")).toHaveLength(1);
    expect(console.warn).toHaveBeenCalledTimes(2);
  });

  it("a flight asked for before its file is decoded joins as soon as it can, unless she has landed", async () => {
    const early = createDoorJourneySound(), landed = createDoorJourneySound();
    early.fly(); landed.fly(); landed.land("board");
    await preloadDoorJourneySounds();
    await Promise.resolve();
    expect(played("flight")).toHaveLength(1);
  });

  it("a flight nobody lands fades by itself", async () => {
    await preloadDoorJourneySounds();
    vi.useFakeTimers();
    createDoorJourneySound().fly();
    vi.advanceTimersByTime(60_000);
    expect(played("flight")[0].stoppedAt).not.toBeNull();
  });

  it("a child whose chart says silent hears nothing", async () => {
    await preloadDoorJourneySounds();
    setGameSfxSensory({ soundEnabled: false });
    const sound = createDoorJourneySound();
    sound.tap(); sound.open(); sound.fly(); sound.land("board"); sound.stopPop(0); sound.cancel();
    expect(contexts[0].sources.filter((node) => node.startedAt !== null)).toHaveLength(0);
  });
});
