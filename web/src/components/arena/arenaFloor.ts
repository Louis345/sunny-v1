import { createActor, setup } from "xstate";
import type { SideId } from "./contract";

/**
 * Who has the floor in the Arena (owner, 2026-12-22: one companion talks, never two). A state machine: nobody, one
 * companion, or the child asking her question. A turn begins only from "quiet", so a second voice, or an open
 * microphone, over someone who is talking is not a state this machine has. Turns wait in line in the order asked.
 */
export type FloorHolder = "quiet" | SideId | "her";
export const arenaFloorMachine = setup({ types: { events: {} as { type: "L" } | { type: "R" } | { type: "her" } | { type: "RELEASE" } } }).createMachine({
  id: "arenaFloor",
  initial: "quiet",
  states: {
    quiet: { on: { L: "L", R: "R", her: "her" } },
    L: { on: { RELEASE: "quiet" } },
    R: { on: { RELEASE: "quiet" } },
    her: { on: { RELEASE: "quiet" } },
  },
});

export type ArenaFloor = {
  holder(): FloorHolder;
  /** Waits until the floor is free, holds it for the whole turn, and always gives it back. */
  take<T>(who: SideId | "her", turn: () => Promise<T>): Promise<T>;
  onChange(listener: (holder: FloorHolder) => void): void;
};

export function createArenaFloor(): ArenaFloor {
  const actor = createActor(arenaFloorMachine).start();
  const holder = () => actor.getSnapshot().value as FloorHolder;
  let line: Promise<unknown> = Promise.resolve();
  return {
    holder,
    take(who, turn) {
      const mine = line.then(async () => {
        actor.send({ type: who });
        console.log(` 🎮 [arena] [floor] ${who}`);
        try { return await turn(); } finally { actor.send({ type: "RELEASE" }); }
      });
      line = mine.catch(() => undefined); // her caller hears about the failure; the next one in line still gets her turn
      return mine;
    },
    onChange(listener) {
      let last = holder();
      actor.subscribe((snapshot) => { const next = snapshot.value as FloorHolder; if (next !== last) { last = next; listener(next); } });
    },
  };
}
