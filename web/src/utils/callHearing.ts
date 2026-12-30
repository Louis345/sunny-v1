import { assign, createActor, setup } from "xstate";
import { callRest } from "./callTurnFloor";

/**
 * What her companion hears on a call (owner, 2026-12-24). Two children playing each other talk to each other, not to
 * the companion, so then it hears nothing until one of them taps it: one question, one answer, quiet again. Muted, it
 * hears nothing and is asked for nothing, so a muted call costs nothing. Code decides only when it hears; what the
 * companion says is its own.
 */
export type CallHearingState = "open" | "quiet" | "asking" | "answering" | "muted";

/** A tap nobody speaks after. */
const ASK_MS = 10_000;
/** An answer that never reports its end (a dropped stream) must not leave her companion stuck. */
const ANSWER_MS = 45_000;

type Ctx = { two: boolean };
type Ev = { type: "TWO"; two: boolean } | { type: "TAP" } | { type: "HEARD" } | { type: "ANSWERED" } | { type: "MUTE"; on: boolean } | { type: "NEW_CALL" };

const machine = setup({
  types: { context: {} as Ctx, events: {} as Ev },
  guards: {
    two: ({ context }) => context.two,
    becomesTwo: ({ context, event }) => event.type === "TWO" && event.two && !context.two,
    becomesOne: ({ context, event }) => event.type === "TWO" && !event.two && context.two,
    mutes: ({ event }) => event.type === "MUTE" && event.on,
    unmutes: ({ event }) => event.type === "MUTE" && !event.on,
  },
  actions: { rememberTwo: assign({ two: ({ context, event }) => (event.type === "TWO" ? event.two : context.two) }) },
}).createMachine({
  id: "callHearing",
  initial: "open",
  context: { two: false },
  on: {
    NEW_CALL: { target: ".open", actions: assign({ two: false }) },
    MUTE: { guard: "mutes", target: ".muted" },
    TWO: [{ guard: "becomesTwo", target: ".quiet", actions: "rememberTwo" }, { guard: "becomesOne", target: ".open", actions: "rememberTwo" }],
  },
  states: {
    open: {},
    quiet: { on: { TAP: "asking" } },
    asking: { on: { HEARD: "answering" }, after: { [ASK_MS]: "quiet" } },
    answering: { on: { ANSWERED: "quiet", TAP: "asking" }, after: { [ANSWER_MS]: "quiet" } },
    muted: { on: { TWO: { actions: "rememberTwo" }, MUTE: [{ guard: "mutes" }, { guard: "two", target: "quiet" }, { guard: "unmutes", target: "open" }] } },
  },
});

export function createCallHearing(onChange?: (state: CallHearingState) => void) {
  const actor = createActor(machine).start();
  const current = () => actor.getSnapshot().value as CallHearingState;
  let last = current();
  actor.subscribe((snapshot) => {
    const next = snapshot.value as CallHearingState;
    if (next === last) return;
    console.log(` 🎮 [call-hearing] [changed] ${last} -> ${next}`);
    last = next;
    onChange?.(next);
  });
  return {
    current,
    /** Whether her microphone is sent anywhere now. */
    hears: () => current() === "open" || current() === "asking",
    /** Whether a paid reply may start: to words said to the companion, or to a moment the app noticed. */
    mayAnswer: (to: "child" | "app") => (current() === "open" && !(to === "app" && callRest.get())) || (to === "child" && (current() === "asking" || current() === "answering")),
    twoPlayers: (two: boolean) => actor.send({ type: "TWO", two }),
    tapped: () => { callRest.set(null, "tap"); actor.send({ type: "TAP" }); },
    heardHer: () => actor.send({ type: "HEARD" }),
    answered: () => actor.send({ type: "ANSWERED" }),
    mute: (on: boolean) => actor.send({ type: "MUTE", on }),
    newCall: () => { callRest.set(null, "new_call"); actor.send({ type: "NEW_CALL" }); },
  };
}

export type CallHearing = ReturnType<typeof createCallHearing>;
