import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVoiceFloor } from "../utils/voiceFloor";
import { createDoorAnnouncer, DOOR_LINE_WAIT_LIMIT_MS } from "../components/SubjectDoors/doorAnnouncer";

// Subject doors (owner, 2026-12-01): when a door opens, the announcer says that subject's one recorded line. One voice
// at a time: it waits while her companion is mid-sentence, stops the moment her companion starts or she speaks, and
// never overlaps her companion. A missing clip never blocks the door: it is logged and the door opens silently. The
// announcer never answers her; it only says its fixed line.
const BANK = { childId: "ila", week: "2026-W49", clips: [
  { id: "slot-door-math", event: "slot", slot: "door:math", text: "[excited] The Math Door swings wide... a new adventure begins!", lang: "en", file: "clips/slot-door-math.mp3" },
] };

function lab(bank: unknown = BANK) {
  const floor = createVoiceFloor();
  const played: string[] = [];
  const stopped: string[] = [];
  let finish: (() => void) | null = null;
  const announcer = createDoorAnnouncer({
    floor,
    fetchBank: vi.fn(async () => bank as never),
    play: (src, onEnded) => { played.push(src); finish = onEnded; return () => stopped.push(src); },
  });
  return { floor, played, stopped, announcer, end: () => finish?.() };
}

let logs: string[] = [];
beforeEach(() => { logs = []; vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("the announcer's door line", () => {
  it("plays the subject's recorded clip on a free floor, holding the floor until it ends", async () => {
    const { floor, played, announcer, end } = lab();
    await expect(announcer.open("ila", "math")).resolves.toBe("played");
    expect(played).toEqual(["/generated/announcer/ila/clips/slot-door-math.mp3"]);
    expect(floor.current()).toBe("announcer");
    end();
    expect(floor.current()).toBe("free");
  });

  it("waits while her companion is mid-sentence, then plays", async () => {
    const { floor, played, announcer } = lab();
    floor.companionStarted();
    const result = announcer.open("ila", "math");
    await Promise.resolve(); await Promise.resolve();
    expect(played).toEqual([]);
    floor.companionEnded();
    await expect(result).resolves.toBe("played");
    expect(played).toHaveLength(1);
  });

  it("drops the line if her companion keeps the floor past the wait limit (bounded)", async () => {
    vi.useFakeTimers();
    const { floor, played, announcer } = lab();
    floor.companionStarted();
    const result = announcer.open("ila", "math");
    await vi.advanceTimersByTimeAsync(DOOR_LINE_WAIT_LIMIT_MS + 10);
    await expect(result).resolves.toBe("dropped");
    floor.companionEnded();
    expect(played).toEqual([]);
  });

  it("stops the moment her companion starts talking, and never overlaps her", async () => {
    const { floor, stopped, announcer } = lab();
    await announcer.open("ila", "math");
    floor.companionStarted();
    expect(stopped).toHaveLength(1);
    expect(floor.current()).toBe("companion");
  });

  it("stops when she speaks, and gives the floor back", async () => {
    const { floor, stopped, announcer } = lab();
    await announcer.open("ila", "math");
    announcer.childSpoke();
    expect(stopped).toHaveLength(1);
    expect(floor.current()).toBe("free");
  });

  it("a missing clip never blocks the door: it is logged and nothing plays", async () => {
    const { played, announcer, floor } = lab();
    await expect(announcer.open("ila", "science")).resolves.toBe("missing");
    expect(logs).toContain(" 🎮 [subject-door] [announcer] [missing] domain=science");
    const noBank = lab(null);
    await expect(noBank.announcer.open("reina", "math")).resolves.toBe("missing");
    expect(played).toEqual([]);
    expect(floor.current()).toBe("free");
  });
});
