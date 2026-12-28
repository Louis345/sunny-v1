import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

vi.mock("../agents/elli/run", () => ({ runAgent: vi.fn(async () => "") }));

import { runAgent } from "../agents/elli/run";
import { handleGameEventForSession } from "./game-event-handler";
import { describeScreenForCompanion, normalizeScreenReport } from "./screenReport";
import { SessionManager } from "./session-manager";
import { runCompanionResponseForSession } from "./companion-response-runner";

/**
 * Lab invariant (child session at the tutor door, December 2026): system moments (tutor door glowing, curtain, a shut
 * subject door tapped) reached her companion through the child-speech pipeline. The human caught it because the
 * companion ignored the curtain she had just watched open and kept talking about an old board. Logs did not flag it:
 * they printed each moment as the child's own line ("<child>: [board_event] ..."), so it looked like a normal accepted
 * turn, and when the companion was asleep it was logged as ambient room talk, which is a normal drop. The AI lab missed
 * it because every moment test stopped at "handleEndOfTurn was called"; none followed the text into the transcript,
 * the room-talk buffer or the next turn's context. Rule: a system moment is a fact on the screen record, never her
 * words; it rides with the screen report it happened on until that report moves to another surface or stage.
 */
const HEADER = "[Just happened on her screen]";
const door = { type: "bonus_event", moment: "door", prize: "Lantern Kite", filled: 1, total: 3 };
const refused = { type: "subject_door", action: "refused", domain: "math", via: "tap", reason: "board_building" };

function session(presence: "summoned" | "collapsed") {
  const s = new SessionManager({ readyState: WebSocket.OPEN, OPEN: WebSocket.OPEN, send: vi.fn() } as unknown as WebSocket, "creator");
  const h = s as any;
  h.companionPresence = presence;
  h.companionInteractionMode = "conversation";
  h.updateScreenReport({ screen: "hallway", tutor: { stage: "door", door: "glowing" } });
  return h;
}
const userText = (h: any) => JSON.stringify([
  h.conversationHistory.filter((m: { role: string }) => m.role === "user"),
  h.roomTalk.lines(),
  h.turnSM.consumePendingTranscript?.() ?? null,
]);
const logged = (log: ReturnType<typeof vi.spyOn>) => log.mock.calls.map((call) => call.map(String).join(" ")).join("\n");

describe("a system moment is a fact on her screen, never her words", () => {
  afterEach(() => { vi.mocked(runAgent).mockClear(); vi.restoreAllMocks(); });

  it("awake: her companion gets a system turn, nothing is her speech, and her next turn still carries the moment", async () => {
    const log = vi.spyOn(console, "log");
    const h = session("summoned");
    handleGameEventForSession(h, door);
    await vi.waitFor(() => expect(runAgent).toHaveBeenCalledOnce());
    expect(vi.mocked(runAgent).mock.calls[0]![0].source).toBe("system");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(userText(h)).not.toContain("board_event");
    expect(logged(log)).not.toMatch(/💬 .*board_event/);
    expect(h.buildCurrentBoardContextForTurn("what is that?")).toContain(`${HEADER}\nHer tutor door in the hallway`);
  });

  it("asleep: nothing is room talk or her speech, and the moment is in her context when she wakes", async () => {
    const log = vi.spyOn(console, "log");
    const h = session("collapsed");
    handleGameEventForSession(h, refused);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(runAgent).not.toHaveBeenCalled();
    expect(userText(h)).not.toContain("board_event");
    expect(logged(log)).not.toMatch(/ambient|💬 .*board_event/);
    const context = h.buildCurrentBoardContextForTurn("Elli, why won't it open?");
    const screenAt = context.indexOf("[Screen: what the child sees");
    expect(screenAt).toBeGreaterThanOrEqual(0);
    expect(context.indexOf(HEADER)).toBeGreaterThan(screenAt);
    expect(context).toContain("She tapped her math door");
  });

  it("the moment stays while the same screen is reported again, and is gone once her screen moves to another stage", () => {
    const h = session("collapsed");
    handleGameEventForSession(h, door);
    h.updateScreenReport({ screen: "hallway", tutor: { stage: "door", door: "glowing" } });
    expect(h.buildCurrentBoardContextForTurn("hi")).toContain(HEADER);
    h.updateScreenReport({ screen: "tutor", tutor: { stage: "curtain" } });
    expect(h.buildCurrentBoardContextForTurn("hi")).not.toContain(HEADER);
  });

  it("a newer moment replaces the older one", () => {
    const h = session("collapsed");
    handleGameEventForSession(h, door);
    handleGameEventForSession(h, refused);
    const context = h.buildCurrentBoardContextForTurn("hi");
    expect(context).toContain("She tapped her math door");
    expect(context).not.toContain("Her tutor door in the hallway");
  });

  it("an open tutor check: a moment never wakes her companion", async () => {
    const h = session("summoned");
    handleGameEventForSession(h, { type: "bonus_event", moment: "check-open" });
    h.companionPresence = "summoned"; // even if something summoned her during the check
    handleGameEventForSession(h, { type: "bonus_event", moment: "bar", prize: "Lantern Kite", filled: 2, total: 3 });
    handleGameEventForSession(h, refused);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(runAgent).not.toHaveBeenCalled();
    expect(userText(h)).not.toContain("board_event");
  });

  // Contract 91: silent through the whole visit; back at her doors her companion wakes and tells her how it went, whoever the companion is.
  it("a round that is over is told once she is out of the tutor door, not before", async () => {
    const h = session("summoned"), send = (moment: string, more = {}) => handleGameEventForSession(h, { type: "bonus_event", moment, ...more });
    const over = { id: "r1", what: "practice", right: 2, asked: 10, filled: 1, total: 5, spots: { right: 4, of: 7 }, next: "making" };
    send("tutor-open"); send("check-open"); send("check-closed"); send("round", over);
    await new Promise((resolve) => setTimeout(resolve, 10)); expect(runAgent).not.toHaveBeenCalled();
    send("tutor-closed"); expect(h.companionPresence).toBe("collapsed"); send("round", { ...over, id: "r2" });
    await vi.waitFor(() => expect(runAgent).toHaveBeenCalledTimes(1)); expect(h.companionPresence).toBe("summoned");
    expect(JSON.stringify(vi.mocked(runAgent).mock.calls[0])).toContain(`${over.right} of ${over.asked} right`);
  });

  it("a door closed for a lesson, and how far each next star is, are on her screen record; made-up looks are not", () => {
    const says = (tutor: Record<string, unknown>) => describeScreenForCompanion({ report: normalizeScreenReport({ screen: "hallway", tutor: { stage: "door", ...tutor } })! } as never);
    expect(says({ door: "making", spellingDoor: "glowing", spellingSpots: { right: 3, of: 7 } })).toMatch(/turning hourglass on it, while her next lesson is being made[\s\S]*3 of the 7/);
    expect(normalizeScreenReport({ screen: "hallway", tutor: { stage: "door", door: "open wide", spots: { right: "3", of: 7 } } })!.tutor).toEqual({ stage: "door" });
  });

  // 2026-12-19, second catch: the check put her companion to sleep, but a greeting already playing talked on over question 1.
  // Logs missed it: they showed "quiet" while the sound went on. The lab missed it: every test opened the check in silence.
  it("a check that opens while her companion is talking cuts the sound off at once", () => {
    const h = session("summoned");
    const send = vi.spyOn(h.ws, "send");
    const cuts = () => send.mock.calls.filter(([frame]) => String(frame).includes('"audio_cancel"')).length;
    h.turnSM.onEndOfTurn?.();
    const turn = Number(h.companionResponseTurnId ?? 0);
    handleGameEventForSession(h, { type: "bonus_event", moment: "check-open" });
    expect(cuts()).toBe(1);
    expect(h.companionResponseTurnId).toBeGreaterThan(turn); // the reply still being written is thrown away too
    expect(h.turnSM.getState()).toBe("IDLE");
    handleGameEventForSession(h, { type: "bonus_event", moment: "check-closed" });
    expect(cuts()).toBe(1);
  });

  it("no reply of any kind starts while a check is open, whoever asks for it", async () => {
    const h = session("summoned");
    h.bonusCheckOpen = true;
    for (const source of ["system", "user"] as const) await runCompanionResponseForSession(h, "Something happened.", source);
    expect(runAgent).not.toHaveBeenCalled();
  });
});
