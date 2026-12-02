import type { AnnouncerBank } from "../../../../src/shared/announcer";
import { playSfxFile } from "../../utils/gameSfx";
import { voiceFloor as sharedFloor, type VoiceFloor } from "../../utils/voiceFloor";

/** How long a door line waits for her companion to finish before it is dropped (it is about this moment only). */
export const DOOR_LINE_WAIT_LIMIT_MS = 8000;

export type DoorLineResult = "played" | "missing" | "dropped" | "silent";

type Deps = {
  floor?: VoiceFloor;
  fetchBank?: (childId: string) => Promise<AnnouncerBank | null>;
  /** Plays a clip; returns its stop, or null when it cannot play (silent sensory sheet, no audio). */
  play?: (src: string, onEnded: () => void, onMissing: () => void) => (() => void) | null;
};

async function fetchBankFile(childId: string): Promise<AnnouncerBank | null> {
  try {
    const response = await fetch(`/generated/announcer/${encodeURIComponent(childId)}/bank.json`);
    return response.ok ? ((await response.json()) as AnnouncerBank) : null;
  } catch (error) {
    console.warn(` 🎮 [subject-door] [announcer] [bank-unavailable] child=${childId}`, error);
    return null;
  }
}

function playFile(src: string, onEnded: () => void, onMissing: () => void): (() => void) | null {
  const controller: { stop?: () => void } = {};
  const ok = playSfxFile(src, { label: "subject-door-announcer", volume: 1, onEnded, onError: onMissing, controller });
  return ok ? () => controller.stop?.() : null;
}

/**
 * The announcer's line when a subject door opens (owner, 2026-12-01): the subject's one recorded clip from her bank,
 * through the kiosk's one voice floor. It waits while her companion is mid-sentence (bounded), stops the moment her
 * companion starts or she speaks, and never overlaps her companion. A missing clip is logged; the door never waits.
 */
export function createDoorAnnouncer(deps: Deps = {}) {
  const floor = deps.floor ?? sharedFloor;
  const fetchBank = deps.fetchBank ?? fetchBankFile;
  const play = deps.play ?? playFile;
  const banks = new Map<string, Promise<AnnouncerBank | null>>();
  let line: { stop: () => void; unsubscribe: () => void } | null = null;
  let cancelWait: (() => void) | null = null;

  const finish = () => {
    if (!line) return;
    const done = line;
    line = null;
    done.unsubscribe();
    if (floor.current() === "announcer") floor.announcerEnded();
  };
  const stopLine = () => { if (line) { line.stop(); finish(); } };

  /** Resolves true when the floor is free, false when the wait is cancelled or runs past the limit. */
  const waitForFreeFloor = () => new Promise<boolean>((resolve) => {
    let settled = false;
    const settle = (free: boolean) => { if (settled) return; settled = true; clearTimeout(timer); unsubscribe(); cancelWait = null; resolve(free); };
    const unsubscribe = floor.onChange((holder) => { if (holder === "free") settle(true); });
    const timer = setTimeout(() => settle(false), DOOR_LINE_WAIT_LIMIT_MS);
    cancelWait = () => settle(false);
  });

  return {
    async open(childId: string, domain: string): Promise<DoorLineResult> {
      if (!banks.has(childId)) banks.set(childId, fetchBank(childId));
      const bank = await banks.get(childId)!;
      const clip = bank?.clips.find((candidate) => candidate.event === "slot" && candidate.slot === `door:${domain}`);
      if (!clip) {
        console.log(` 🎮 [subject-door] [announcer] [missing] domain=${domain}`);
        return "missing";
      }
      stopLine();
      cancelWait?.();
      if (floor.companionSpeaking()) {
        console.log(` 🎮 [subject-door] [announcer] [held] [companion-talking] domain=${domain}`);
        if (!(await waitForFreeFloor())) {
          console.log(` 🎮 [subject-door] [announcer] [dropped] domain=${domain}`);
          return "dropped";
        }
      }
      floor.announcerStarted();
      const unsubscribe = floor.onChange((holder) => {
        if (holder !== "companion" || !line) return;
        console.log(` 🎮 [subject-door] [announcer] [yield] [companion-talking] domain=${domain}`);
        stopLine();
      });
      const stop = play(`/generated/announcer/${childId}/${clip.file}`, finish,
        () => console.log(` 🎮 [subject-door] [announcer] [missing] domain=${domain} file=${clip.file}`));
      if (!stop) {
        unsubscribe();
        if (floor.current() === "announcer") floor.announcerEnded();
        console.log(` 🎮 [subject-door] [announcer] [silent] domain=${domain}`);
        return "silent";
      }
      line = { stop, unsubscribe };
      console.log(` 🎮 [subject-door] [announcer] [played] domain=${domain}`);
      return "played";
    },
    /** She spoke: the announcer stops at once (her companion answers her, never the announcer). */
    childSpoke(): void {
      cancelWait?.();
      if (line) { console.log(" 🎮 [subject-door] [announcer] [stopped] [child-spoke]"); stopLine(); }
    },
    dispose(): void { cancelWait?.(); stopLine(); },
  };
}

export type DoorAnnouncer = ReturnType<typeof createDoorAnnouncer>;
