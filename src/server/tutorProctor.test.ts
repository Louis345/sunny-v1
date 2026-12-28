import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";

vi.mock("../agents/elli/run", () => ({ runAgent: vi.fn(async () => "") }));

import { runAgent } from "../agents/elli/run";
import { handleGameEventForSession } from "./game-event-handler";
import { SessionManager } from "./session-manager";
import { normalizeScreenReport } from "./screenReport";
import { routeCompanionPresenceTranscript } from "./urgentLearningSupport";

/**
 * TUTOR-04 lab invariant (human catch, 2026-12-20). With her meter full, a child asked out loud whether to do one more,
 * and her companion was asleep. Her parent caught it by hearing her. The log filed it as ambient room talk, which is a
 * normal drop. The lab missed it because no test asked a question on the stage. Owner's rule: in tutor mode her companion
 * is a quiet proctor. She never speaks first; on the road screen she answers a question; while the child works she is mute.
 */
const event = (moment: string, more: Record<string, unknown> = {}) => ({ type: "bonus_event", moment, prize: "Lantern Kite", filled: 5, total: 5, ...more });
const road = { stage: "curtain", road: { stars: 5, total: 5, at: "moon", prize: "Lantern Kite" } };
function session(presence: "summoned" | "collapsed" = "summoned") {
  const s = new SessionManager({ readyState: WebSocket.OPEN, OPEN: WebSocket.OPEN, send: vi.fn() } as unknown as WebSocket, "creator") as any;
  s.companionPresence = presence;
  s.companionInteractionMode = "conversation";
  s.updateScreenReport({ screen: "tutor", tutor: road });
  return s;
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("her companion in tutor mode is a proctor", () => {
  afterEach(() => { vi.mocked(runAgent).mockClear(); vi.restoreAllMocks(); });

  it("never speaks first: no moment of a visit makes her talk, awake or not", async () => {
    const h = session("summoned");
    for (const moment of ["reveal", "progress", "bar", "wrapped", "unlock", "passed", "not-yet"]) handleGameEventForSession(h, event(moment));
    await settle();
    expect(runAgent).not.toHaveBeenCalled();
  });

  it("opening the visit cuts off what she was saying and puts her to sleep", () => {
    const h = session("summoned");
    h.bargeIn = vi.fn();
    handleGameEventForSession(h, event("tutor-open"));
    expect(h.bargeIn).toHaveBeenCalledOnce();
    expect(h.companionPresence).toBe("collapsed");
  });

  it("on the road a question reaches her without her name; other room talk does not, even after she has answered", async () => {
    const h = session("collapsed");
    handleGameEventForSession(h, event("tutor-open"));
    h.runCompanionResponse = vi.fn(async () => {});
    await h.handleEndOfTurn("Thirty five.");
    expect(h.runCompanionResponse).not.toHaveBeenCalled();
    await h.handleEndOfTurn("Do I do another set?");
    expect(h.runCompanionResponse).toHaveBeenCalledOnce();
    await h.handleEndOfTurn("I love my new shoes.");
    expect(h.runCompanionResponse).toHaveBeenCalledOnce();
  });

  it("while she works nothing reaches her, and leaving the visit puts her back to sleep", async () => {
    const h = session("collapsed");
    handleGameEventForSession(h, event("tutor-open"));
    handleGameEventForSession(h, event("check-open"));
    h.runCompanionResponse = vi.fn(async () => {});
    await h.handleEndOfTurn("Matilda, what is the answer?");
    expect(h.runCompanionResponse).not.toHaveBeenCalled();
    handleGameEventForSession(h, event("check-closed"));
    await h.handleEndOfTurn("Am I done?");
    expect(h.companionPresence).toBe("summoned");
    handleGameEventForSession(h, event("tutor-closed"));
    expect(h.companionPresence).toBe("collapsed");
    expect(h.tutorVisit).toBe(false);
  });

  it("her context has the true road, and her part in it", () => {
    const context = session().buildCurrentBoardContextForTurn("Do I do another set?") as string;
    expect(context).toContain("5 of 5 stars");
    expect(context).toMatch(/done for today/i);
    expect(context).toMatch(/8 of 10/);
    expect(context).toMatch(/proctor/i);
    expect(context).toMatch(/no hints/i);
    expect(context).toMatch(/something wrong in Sunny/i); // 12/28: a report was put off until after tutor time
  });

  it("a road report keeps only its known fields", () => {
    expect(normalizeScreenReport({ screen: "tutor", tutor: { stage: "curtain", road: { stars: 2, total: 5, at: "stars", prize: "Kite", answer: "35" } } })?.tutor)
      .toEqual({ stage: "curtain", road: { stars: 2, total: 5, at: "stars", prize: "Kite" } });
    expect(normalizeScreenReport({ screen: "tutor", tutor: { stage: "curtain", road: { at: "nowhere" } } })?.tutor).toEqual({ stage: "curtain" });
  });

  it("a question is told from room talk by its shape", () => {
    const route = (transcript: string) => routeCompanionPresenceTranscript({ transcript, presence: "summoned", companionWakeNames: ["Matilda"], proctor: true }).action;
    for (const asked of ["Do I do another set?", "am I done", "um, how do I get chess", "Matilda what's next", "wait what is the moon"]) expect(route(asked), asked).toBe("summon_and_respond");
    for (const talk of ["Wow.", "I got all of them", "thirty five", "this is fun"]) expect(route(talk), talk).toBe("ignore_ambient");
  });
});
