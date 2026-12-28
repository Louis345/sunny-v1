import { assign, createActor, setup } from "xstate";

/**
 * Whose turn it is on a call (Ila 11/22: "she doesn't listen when I say stop… I want to speak"). Her voice always
 * wins: speaking over the companion, or a stop word while it is still thinking, ends the companion's turn at once,
 * and a bare stop is never sent to the companion as a question (it answered "stop" with "want to hear more?").
 * Code only routes the turn; what the companion says next comes from the live call.
 */
import { isOnlyStopWords, stopRequest } from "../../../src/shared/stopWords";
import { COMPANION_MANIFEST } from "../companion/companions.generated";

export { isOnlyStopWords };

/** What she asked for with her last stop (contract 92), as on her boards: "wait" until her next words, any other until she calls or taps. */
type Rest = "until_called" | "until_next_words" | null;
const NAMES = ["sunny", ...COMPANION_MANIFEST.map((entry) => entry.name.toLowerCase())];
const saysHerName = (text: string) => text.toLowerCase().split(/[^\p{L}]+/u).some((word) => NAMES.includes(word));
const listeners = new Set<() => void>();
let rest: Rest = null;
export const callRest = {
  get: () => rest,
  set(next: Rest, why: string) {
    if (next === rest) return;
    console.log(` 🎮 [call-turn] [rest] [${next ?? "over"}] by=${why}`);
    rest = next;
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};

type Ctx = { turn: number };
type Ev =
  | { type: "TURN_STARTED"; turn: number }
  | { type: "SPEAKING" }
  | { type: "TURN_ENDED"; turn: number }
  | { type: "SPOKE_OVER" }
  | { type: "STOP_HEARD" }
  | { type: "CHILD_ANSWERED" };

export const callTurnMachine = setup({
  types: { context: {} as Ctx, events: {} as Ev },
  guards: { isCurrentTurn: ({ context, event }) => event.type === "TURN_ENDED" && event.turn === context.turn },
  actions: { rememberTurn: assign({ turn: ({ event }) => (event.type === "TURN_STARTED" ? event.turn : 0) }) },
}).createMachine({
  id: "callTurn",
  initial: "listening",
  context: { turn: 0 },
  on: { TURN_STARTED: { target: ".thinking", actions: "rememberTurn" } },
  states: {
    listening: {},
    thinking: { on: { SPEAKING: "speaking", TURN_ENDED: { guard: "isCurrentTurn", target: "listening" }, SPOKE_OVER: "interrupted", STOP_HEARD: "listening" } },
    speaking: { on: { TURN_ENDED: { guard: "isCurrentTurn", target: "listening" }, SPOKE_OVER: "interrupted", STOP_HEARD: "listening" } },
    interrupted: { on: { CHILD_ANSWERED: "listening" } },
  },
});

export type CallTurnState = "listening" | "thinking" | "speaking" | "interrupted";
export type ChildFinalRoute = "answer" | "listen" | "busy";

export function createCallTurnFloor() {
  const actor = createActor(callTurnMachine).start();
  const current = () => actor.getSnapshot().value as CallTurnState;
  let last = current();
  actor.subscribe((snapshot) => {
    const next = snapshot.value as CallTurnState;
    if (next !== last) console.log(` 🎮 [call-turn] [changed] ${last} -> ${next}`);
    last = next;
  });
  let nextTurn = 0;
  let stopTurn: (() => void) | null = null;
  const endTurnNow = (why: string) => {
    const stop = stopTurn;
    stopTurn = null;
    console.log(` 🎮 [call-turn] [companion-stopped] reason=${why}`);
    try { stop?.(); } catch (error) { console.error(" 🎮 [call-turn] [stop] [failed]", error); }
  };
  const busy = () => current() === "thinking" || current() === "speaking";
  return {
    current,
    /** A companion turn begins; `stop` ends its speech and its stream. Returns the turn's id for companionTurnEnded. */
    companionTurnStarted(stop: () => void): number {
      nextTurn += 1;
      stopTurn = stop;
      actor.send({ type: "TURN_STARTED", turn: nextTurn });
      return nextTurn;
    },
    companionSpeaking: () => actor.send({ type: "SPEAKING" }),
    companionTurnEnded(turn: number) {
      if (turn === nextTurn) stopTurn = null;
      actor.send({ type: "TURN_ENDED", turn });
    },
    /** Her voice over the companion's: the companion stops now. True when there was a turn to stop. */
    childSpokeOver(): boolean {
      if (!busy()) return false;
      endTurnNow("spoke_over");
      actor.send({ type: "SPOKE_OVER" });
      return true;
    },
    /** What to do with words she finished saying. */
    childFinal(text: string): ChildFinalRoute {
      const asked = stopRequest(text, NAMES);
      const stopOnly = asked !== null;
      if (asked) callRest.set(asked === "wait" ? "until_next_words" : "until_called", "stop");
      else if (rest === "until_called" && !saysHerName(text)) return "listen";
      else callRest.set(null, "her_words");
      if (busy()) {
        if (!stopOnly) return "busy";
        endTurnNow("stop_word");
        actor.send({ type: "STOP_HEARD" });
        return "listen";
      }
      if (stopOnly) return "listen";
      actor.send({ type: "CHILD_ANSWERED" });
      return "answer";
    },
  };
}

export type CallTurnFloor = ReturnType<typeof createCallTurnFloor>;
