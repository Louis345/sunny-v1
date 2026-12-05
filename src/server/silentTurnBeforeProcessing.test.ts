import { describe, expect, it, vi } from "vitest";
import { TurnStateMachine } from "./session-state";
import { ServerVoiceFloor } from "./voiceFloor";

// 2026-12-04: a reward drop asked the companion for a reaction; the reply finished silently before the turn reached
// PROCESSING (BEGIN_PROCESSING waits one setImmediate). The finished turn was ignored, the turn then sat in PROCESSING,
// and the companion kept the voice floor: the next "Hear the word" waited 20 s in silence. Why the human would catch
// it: the word does not play. Why logs did not: each step logged fine; nothing logged a turn that never ended. Why the
// lab missed it: the drop that triggers the reaction is random, so the browser run failed only some of the time.
describe("a companion turn that ends before it starts processing", () => {
  it("returns to IDLE and frees the floor for the game's word", async () => {
    const floor = new ServerVoiceFloor();
    const states: string[] = [];
    const turn = new TurnStateMachine(vi.fn(), vi.fn(), state => { states.push(state); floor.companionTurn(state); });
    turn.onStartCompanionFromIdle();
    turn.onAgentComplete();
    turn.onSpeakingDone();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(turn.getState()).toBe("IDLE");
    expect(floor.current()).toBe("free");
    expect(floor.narratorMayStart("night", { word: "night" })).toBe(true);
  });
});
