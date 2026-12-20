/**
 * Subject doors (owner, 2026-12-01): what she does at her doors goes into the session record, through the same game
 * event path as every other kiosk moment: the doors shown (subjects and states), a door chosen (order in the session,
 * time to choose, tap or voice and her words), home pressed (from which subject, stops done there), and the renderer.
 * A tap on a door whose board is still being built does not switch her; her companion is told, as a fact.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleGameEventForSession } from "./game-event-handler";

const session = () => ({ recordDebugEvent: vi.fn(), recordGameTrace: vi.fn(), chartChildId: "lab-child", childName: "demo-child",
  companionPresence: "summoned", runCompanionResponse: vi.fn().mockResolvedValue(undefined) });
const door = (payload: Record<string, unknown>) => ({ type: "subject_door", payload });
let logs: string[] = [];
afterEach(() => vi.restoreAllMocks());
const spyLogs = () => { logs = []; vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); }); };

describe("her subject doors in the session record", () => {
  it("records doors shown, a door chosen, and home pressed, and logs each", () => {
    spyLogs();
    const s = session();
    handleGameEventForSession(s as never, door({ action: "shown", subjects: [{ domain: "spelling", ready: true, building: false }, { domain: "math", ready: false, building: true }] }));
    handleGameEventForSession(s as never, door({ action: "chosen", domain: "spelling", order: 1, msToChoose: 4200, via: "voice", words: "spelling please", junk: "x" }));
    handleGameEventForSession(s as never, door({ action: "home", from: "spelling", stopsDone: 2 }));
    expect(s.recordDebugEvent.mock.calls).toEqual([
      ["subject-door", "shown", { subjects: [{ domain: "spelling", ready: true, building: false }, { domain: "math", ready: false, building: true }] }],
      ["subject-door", "chosen", { domain: "spelling", order: 1, msToChoose: 4200, via: "voice", words: "spelling please" }],
      ["subject-door", "home", { from: "spelling", stopsDone: 2 }],
    ]);
    expect(logs).toContain(" 🎮 [subject-door] [shown] child=lab-child subjects=spelling:ready,math:building");
    expect(logs).toContain(" 🎮 [subject-door] [chosen] child=lab-child domain=spelling via=voice order=1 ms=4200");
    expect(logs).toContain(" 🎮 [subject-door] [home] child=lab-child from=spelling stopsDone=2");
    expect(s.runCompanionResponse).not.toHaveBeenCalled();
  });

  it("logs the kiosk's flat fallback with its frame rate", () => {
    spyLogs();
    const s = session();
    handleGameEventForSession(s as never, door({ action: "renderer", renderer: "flat", fps: 22, level: 3 }));
    expect(logs).toContain(" 🎮 [subject-door] [renderer] [flat-fallback] fps=22 level=3 child=lab-child");
    expect(s.recordDebugEvent).toHaveBeenCalledWith("subject-door", "renderer", { renderer: "flat", fps: 22, level: 3 });
    handleGameEventForSession(s as never, door({ action: "renderer", renderer: "3d", fps: 44, level: 1 }));
    expect(s.recordDebugEvent).toHaveBeenLastCalledWith("subject-door", "renderer", { renderer: "3d", fps: 44, level: 1 });
  });

  it("records a trip that had to turn back, with its reason (door to board, 2026-12-19)", () => {
    spyLogs();
    const s = session();
    handleGameEventForSession(s as never, door({ action: "turned_back", domain: "math", via: "voice", reason: "packet_unavailable" }));
    expect(s.recordDebugEvent).toHaveBeenCalledWith("subject-door", "turned_back", { domain: "math", via: "voice", reason: "packet_unavailable" });
    expect(logs).toContain(" 🎮 [subject-door] [turned_back] child=lab-child domain=math via=voice reason=packet_unavailable");
  });

  it("ignores an unknown door action", () => {
    spyLogs();
    const s = session();
    handleGameEventForSession(s as never, door({ action: "explode" }));
    expect(s.recordDebugEvent).not.toHaveBeenCalled();
  });

  it("tells her companion when she tapped a door whose board is still being built", () => {
    spyLogs();
    const s = session();
    handleGameEventForSession(s as never, door({ action: "refused", domain: "math", via: "tap", reason: "board_building" }));
    expect(s.recordDebugEvent).toHaveBeenCalledWith("subject-door", "refused", { domain: "math", via: "tap", reason: "board_building" });
    expect(s.runCompanionResponse).toHaveBeenCalledTimes(1);
    const [note, source] = s.runCompanionResponse.mock.calls[0]!;
    expect(note).toMatch(/^\[board_event\]/);
    expect(note).toContain("math");
    expect(note).toContain("still being built");
    expect(source).toBe("system"); // a system turn, never her words
  });

  // DONE-01 (human catch 2026-12-18): all of a subject's homework was played and nothing new had come in; the door is
  // locked, and her companion gets that as a fact so it can explain in its own words, never a scripted line.
  it("a locked door is recorded and logged as locked, and her companion is told why it stayed shut", () => {
    spyLogs();
    const s = session();
    handleGameEventForSession(s as never, door({ action: "shown", subjects: [{ domain: "spelling", ready: true, building: false }, { domain: "math", ready: false, building: false, locked: true }] }));
    expect(logs).toContain(" 🎮 [subject-door] [shown] child=lab-child subjects=spelling:ready,math:locked");
    handleGameEventForSession(s as never, door({ action: "refused", domain: "math", via: "tap", reason: "no_new_homework" }));
    expect(s.runCompanionResponse).toHaveBeenCalledTimes(1);
    const [note, source] = s.runCompanionResponse.mock.calls[0]!;
    expect(note).toMatch(/^\[board_event\]/);
    expect(note).toContain("math");
    expect(note).toContain("locked until new homework");
    expect(note).toContain("new homework");
    expect(source).toBe("system"); // a system turn, never her words
  });
});
