import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";
import { tutorDoorLook } from "../bonus/bonusFlow";
import type { DoorClaim } from "../components/SubjectDoors/doorTrip";

let play = vi.fn(async () => {});
vi.mock("/bonus/curtain/prize-reveal.js", () => ({ createPrizeReveal: () => ({ play: () => play(), destroy: () => {} }) }));

afterEach(forgetBonusSessions); // each case is a fresh session (the once-per-session state lives outside the layer)

/**
 * TUTOR-01 lab invariant (docs/tickets/session-2026-12-19/TUTOR-01-the-tutor-door.md): a child whose homework doors were
 * all locked had nothing to do, and the bonus star could not reach her (it dropped only after a finished board stop).
 * Logs showed `[subject-door] [refused]`, which looks correct; the lab had no invariant that a hallway offers an open
 * door while review is due. The star is gone: the tutor's visits are a door in her hallway, beside the subject doors.
 * It keeps the star's rules (BONUS-01): never over an activity, announced once per session, one visit per session.
 */
const prize = { id: "game:chess", name: "Chess", previewVideo: "/v.webm", poster: "/p.jpg" };
const items = [{ id: "rounding:day0:1", prompt: "Round 46 to the nearest ten.", transfer: "near" as const }];

function stubBonus(view: Record<string, unknown> = { phase: "check", checkpoint: "day0", skill: "rounding", items, door: { state: "glowing" } }, answer: Record<string, unknown> = { saved: true, finished: true }) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith("/answer")) return new Response(JSON.stringify(answer), { status: 200 });
    if (url.endsWith("/door-opened")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
    return new Response(JSON.stringify({ enabled: true, meter: { filled: 0, total: 3, unlocked: false }, prize, ...view }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const door = () => screen.findByRole("button", { name: "tutor door" });

async function finishOneCheck() {
  { const tap = await door(); await act(async () => { fireEvent.click(tap); }); }
  await screen.findByText("Round 46 to the nearest ten.");
  fireEvent.click(screen.getByRole("button", { name: "4" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
  await waitFor(() => expect(screen.queryByText("Round 46 to the nearest ten.")).toBeNull());
}

describe("the tutor door's look", () => {
  it("glows when a visit is due, sleeps when the next is days away or she already had it this session, and is absent when off", () => {
    const fresh = { check: false, lesson: false };
    const lesson = { enabled: true, phase: "ready" as const, bonusId: "b1", lessonUrl: "/lesson", door: { state: "glowing" as const } };
    expect(tutorDoorLook(lesson, fresh)).toBe("glowing");
    expect(tutorDoorLook({ enabled: true, phase: "waiting", door: { state: "sleeping", nextAt: "2026-12-22T00:00:00.000Z" } }, fresh)).toBe("sleeping");
    expect(tutorDoorLook(lesson, { check: false, lesson: true })).toBe("sleeping");
    expect(tutorDoorLook({ enabled: false }, fresh)).toBeNull();
    expect(tutorDoorLook(null, fresh)).toBeNull();
  });
});

describe("the tutor door in her hallway", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("shows only in the hallway, never over her board or an activity", async () => {
    stubBonus();
    const view = render(<BonusLayer childId="door-child-a" inHallway onCompanion={vi.fn()} />);
    expect((await door()).getAttribute("data-state")).toBe("glowing");
    view.rerender(<BonusLayer childId="door-child-a" inHallway={false} onCompanion={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "tutor door" })).toBeNull();
  });

  it("is not drawn at all when the bonus is off for her, and says so to the hallway", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ enabled: false }), { status: 200 })));
    const onDoorChange = vi.fn();
    render(<BonusLayer childId="door-child-off" inHallway onCompanion={vi.fn()} onDoorChange={onDoorChange} />);
    await tick();
    expect(screen.queryByRole("button", { name: "tutor door" })).toBeNull();
    expect(onDoorChange).toHaveBeenLastCalledWith(false);
  });

  it("tells the hallway it has a door when the bonus is on", async () => {
    stubBonus();
    const onDoorChange = vi.fn();
    render(<BonusLayer childId="door-child-on" inHallway={false} onCompanion={vi.fn()} onDoorChange={onDoorChange} />);
    await waitFor(() => expect(onDoorChange).toHaveBeenLastCalledWith(true));
  });

  it("her companion hears about the glowing door once per session, however often the hallway is drawn", async () => {
    stubBonus();
    const onCompanion = vi.fn();
    const first = render(<BonusLayer childId="door-child-b" inHallway onCompanion={onCompanion} />);
    await door();
    await waitFor(() => expect(onCompanion.mock.calls.filter(([m]) => m.moment === "door")).toHaveLength(1));
    first.unmount();
    render(<BonusLayer childId="door-child-b" inHallway onCompanion={onCompanion} />);
    await door();
    await tick();
    expect(onCompanion.mock.calls.filter(([m]) => m.moment === "door")).toHaveLength(1);
  });

  it("records the visit, with whether her homework doors were all locked", async () => {
    const fetchMock = stubBonus();
    render(<BonusLayer childId="door-child-f" inHallway homeworkLocked onCompanion={vi.fn()} />);
    { const tap = await door(); await act(async () => { fireEvent.click(tap); }); }
    const sent = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/door-opened"));
    expect(JSON.parse(String(sent?.[1]?.body))).toEqual({ homeworkLocked: true });
  });

  it("after one visit the door sleeps for the rest of the session, and glows again next session", async () => {
    stubBonus();
    const view = render(<BonusLayer childId="door-child-c" sessionId="session-1" inHallway onCompanion={vi.fn()} />);
    await finishOneCheck();
    expect((await door()).getAttribute("data-state")).toBe("sleeping");
    { const tap = await door(); await act(async () => { fireEvent.click(tap); }); } // a sleeping door does not open
    expect(screen.queryByText("Round 46 to the nearest ten.")).toBeNull();
    view.rerender(<BonusLayer childId="door-child-c" sessionId="session-2" inHallway onCompanion={vi.fn()} />);
    await waitFor(async () => expect((await door()).getAttribute("data-state")).toBe("glowing"));
  });

  it("a sleeping door (next visit days away) does not open", async () => {
    stubBonus({ phase: "waiting", nextAt: "2026-12-22T00:00:00.000Z", door: { state: "sleeping", nextAt: "2026-12-22T00:00:00.000Z" } });
    const onCompanion = vi.fn();
    render(<BonusLayer childId="door-child-g" inHallway onCompanion={onCompanion} />);
    expect((await door()).getAttribute("data-state")).toBe("sleeping");
    { const tap = await door(); await act(async () => { fireEvent.click(tap); }); }
    expect(onCompanion.mock.calls.some(([m]) => m.moment === "reveal")).toBe(false);
  });

  it("not yet on the mastery test: she sees the prize again with empty bars, never a score", async () => {
    stubBonus({ phase: "check", checkpoint: "mastery-1", skill: "rounding", kind: "mastery", items, door: { state: "glowing" } }, { saved: true, finished: true, outcome: "not-yet" });
    const onCompanion = vi.fn();
    render(<BonusLayer childId="door-child-h" inHallway onCompanion={onCompanion} />);
    await finishOneCheck();
    await waitFor(() => expect(onCompanion.mock.calls.some(([m]) => m.moment === "not-yet")).toBe(true));
    expect(document.body.textContent ?? "").not.toMatch(/\d+\s*(\/|of)\s*10/);
    expect(onCompanion.mock.calls.some(([m]) => m.moment === "unlock")).toBe(false);
  });

  it("a pass on the mastery test plays the unlock", async () => {
    stubBonus({ phase: "check", checkpoint: "mastery-1", skill: "rounding", kind: "mastery", items, door: { state: "glowing" } }, { saved: true, finished: true, outcome: "passed", unlocked: true });
    const onCompanion = vi.fn();
    render(<BonusLayer childId="door-child-i" inHallway onCompanion={onCompanion} />);
    await finishOneCheck();
    await waitFor(() => expect(onCompanion.mock.calls.some(([m]) => m.moment === "unlock")).toBe(true));
  });

  it("a tap that loses the race to leaving the hallway never opens the curtain over her board", async () => {
    const plain = stubBonus();
    const impl = plain.getMockImplementation()!;
    const onCompanion = vi.fn();
    const view = render(<BonusLayer childId="door-child-d" inHallway onCompanion={onCompanion} />);
    const tap = await door();
    let answer: () => void = () => {};
    plain.mockImplementation((url: string) => new Promise<Response>((done) => { answer = () => { void impl(url).then(done); }; }));
    fireEvent.click(tap); // she taps the door ...
    view.rerender(<BonusLayer childId="door-child-d" inHallway={false} onCompanion={onCompanion} />); // ... and a subject door opens first
    await act(async () => { answer(); await new Promise((r) => setTimeout(r, 20)); });
    expect(onCompanion.mock.calls.some(([m]) => m.moment === "reveal")).toBe(false);
    expect(screen.queryByText("Round 46 to the nearest ten.")).toBeNull();
  });

  it("the App draws the bonus beside her hallway, not on her board (the star no longer drops onto boards)", () => {
    const app = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const lines = app.split("\n").filter((row) => row.includes("<BonusLayer "));
    expect(lines).toHaveLength(2); // her first tutor door, and spelling's own (contract 85)
    for (const line of lines) { expect(line).toContain("inHallway={subjectHallway.shown}"); expect(line).toContain("doorClaim={doorClaim}"); expect(line).not.toContain("locallyCompletedPlannerNodeIds"); }
  });
});

/**
 * 2026-12-19 human catch: during a child's first blind check her companion kept talking, answered the clock question
 * she was thinking aloud, and still thought she was on a board. The layer never told the session a check was open.
 * Why logs missed it: the turns logged as ordinary conversation. Why the lab missed it: no invariant tied a check to a
 * quiet companion.
 */
describe("her companion goes quiet for a check (human catch 12/19)", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("tells the session when a check opens and when it closes", async () => {
    stubBonus();
    const onCompanion = vi.fn();
    render(<BonusLayer childId="door-child-quiet" inHallway onCompanion={onCompanion} />);
    { const tap = await door(); await act(async () => { fireEvent.click(tap); }); }
    await screen.findByText("Round 46 to the nearest ten.");
    await waitFor(() => expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "check-open" })));
    expect(onCompanion).not.toHaveBeenCalledWith(expect.objectContaining({ moment: "check-closed" }));
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await waitFor(() => expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "check-closed" })));
  });

  // 2026-12-19, third catch: the quiet covered checks only, so her companion chatted over her tutor's lesson until she said
  // "stop". Logs showed ordinary replies; the lab missed it because only a check was ever tested for quiet.
  it("is mute for a tutor lesson as well, until she leaves it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ enabled: true, phase: "ready", bonusId: "b1", lessonUrl: "about:blank",
      door: { state: "glowing" }, prize: { id: "game:chess", name: "Chess" }, meter: { filled: 1, total: 5, unlocked: false } }), { status: 200 })));
    const onCompanion = vi.fn();
    render(<BonusLayer childId="door-child-lesson" inHallway onCompanion={onCompanion} />);
    { const tap = await door(); await act(async () => { fireEvent.click(tap); }); }
    await screen.findByTitle("Bonus");
    await waitFor(() => expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "check-open" })));
    expect(onCompanion).not.toHaveBeenCalledWith(expect.objectContaining({ moment: "check-closed" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Leave" })); });
    await waitFor(() => expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "check-closed" })));
  });
});

/** 2026-12-19 human catch: she finished a check and nothing told her how she did; she wanted a score sheet. */
describe("her score sheet after a check (human catch 12/19)", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("shows each question with her answer marked right or wrong, then goes on when she taps", async () => {
    stubBonus(undefined, { saved: true, finished: true, sheet: [{ prompt: "Round 46 to the nearest ten.", response: "4", correct: false }] });
    const onCompanion = vi.fn();
    render(<BonusLayer childId="door-child-sheet" inHallway onCompanion={onCompanion} />);
    { const tap = await door(); await act(async () => { fireEvent.click(tap); }); }
    await screen.findByText("Round 46 to the nearest ten.");
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    const sheet = await screen.findByRole("list", { name: "score sheet" });
    expect(sheet.textContent).toContain("Round 46 to the nearest ten.");
    expect(sheet.textContent).toContain("4");
    expect(screen.getByLabelText("wrong")).toBeTruthy();
    expect(onCompanion).not.toHaveBeenCalledWith(expect.objectContaining({ moment: "check-closed" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Next" })); });
    await waitFor(() => expect(screen.queryByRole("list", { name: "score sheet" })).toBeNull());
  });
});

describe("one door at a time", () => {
  // Lab recording, 2026-12-19: tutor door, then a subject door while the tutor's answer was slow: the curtain covered the
  // trip and both soundtracks played. The first door accepted wins; the other answers, and stays shut.
  const view = { enabled: true, phase: "check", checkpoint: "day0", skill: "rounding", items: [{ id: "lab:1", prompt: "Round 46.", transfer: "near" }], meter: { filled: 0, total: 3, unlocked: false },
    prize: { id: "game:lab", name: "Lab Prize", previewVideo: "/v.webm", poster: "/p.jpg" }, door: { state: "glowing" } };
  let extra: Record<string, unknown> = {}, answer: () => void = () => {}, slow = false;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/ceremony-shown")) return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("timed out"))));
    if (slow) await new Promise<void>((resolve) => { answer = resolve; }); return new Response(JSON.stringify({ ...view, ...extra }));
  });
  const mount = async (doorClaim: { current: DoorClaim }) => { render(<BonusLayer childId="kid-a" inHallway onCompanion={() => {}} doorClaim={doorClaim} />); return screen.findByRole("button", { name: "tutor door" }); };
  beforeEach(() => { extra = {}; slow = false; play = vi.fn(async () => {}); fetchMock.mockClear(); vi.stubGlobal("fetch", fetchMock); vi.spyOn(console, "log").mockImplementation(() => {}); });
  afterEach(() => { forgetBonusSessions(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("holds the claim from the tap, while the tutor's answer is slow, and shows it is opening", async () => {
    const claim: { current: DoorClaim } = { current: null }, door = await mount(claim);
    slow = true; fireEvent.click(door);
    expect(claim.current).toBe("tutor");
    expect(door.getAttribute("data-opening")).toBe("true");
    slow = false; await act(async () => { answer(); await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(play).toHaveBeenCalledTimes(1);
    expect(claim.current).toBe("tutor"); // her check is open over the hallway
    fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
    expect(claim.current).toBeNull();
  });

  it("a subject door was first: the tutor door shakes, records nothing and plays no curtain", async () => {
    const claim: { current: DoorClaim } = { current: "subject" }, door = await mount(claim);
    fetchMock.mockClear(); fireEvent.click(door); await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();
    expect(claim.current).toBe("subject");
    expect(screen.getByRole("button", { name: "tutor door" }).getAttribute("data-shake")).toBe("true");
  });

  it("a late prize never drops its curtain over a trip", async () => {
    extra = { prizeCeremony: true, prizeCeremonyId: "game:lab" };
    await mount({ current: "subject" }); await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(play).not.toHaveBeenCalled();
  });

  it("a late prize whose record never answers gives the doors back", async () => {
    const limit = new AbortController(), claim: { current: DoorClaim } = { current: null };
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal); vi.spyOn(console, "error").mockImplementation(() => {});
    extra = { prizeCeremony: true, prizeCeremonyId: "game:lab" };
    await mount(claim); await act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
    expect(claim.current).toBe("tutor");
    await act(async () => { limit.abort(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(claim.current).toBeNull();
  });

  it("the bonus turns off while she waits for her visit: her subject doors open again", async () => {
    const claim: { current: DoorClaim } = { current: null };
    extra = { phase: "building" };
    const door = await mount(claim);
    vi.useFakeTimers();
    try {
      await act(async () => { fireEvent.click(door); await vi.advanceTimersByTimeAsync(50); });
      expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();
      expect(claim.current).toBe("tutor");
      extra = { enabled: false };
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(claim.current).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

// TUTOR-05 review: a review came due while she stood in the hallway, and the sleeping door never woke, because the door
// refreshed only on entering the hallway. Its sleep has a time on it; the door looks again when that time comes.
describe("a sleeping door wakes when its time comes", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it("looks again at the time the server gave, and glows if a visit is due", async () => {
    const soon = new Date(Date.now() + 600).toISOString();
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/door-opened")) return new Response(JSON.stringify({ ok: true }), { status: 200 });
      calls++;
      const view = Date.now() < Date.parse(soon) ? { phase: "waiting", door: { state: "sleeping", nextAt: soon } } : { phase: "check", checkpoint: "day0", skill: "rounding", items, door: { state: "glowing" } };
      return new Response(JSON.stringify({ enabled: true, meter: { filled: 0, total: 5, unlocked: false }, prize, ...view }), { status: 200 });
    }));
    render(<BonusLayer childId="demo-child" inHallway onCompanion={() => {}} />);
    expect((await door()).getAttribute("data-state")).toBe("sleeping");
    await waitFor(() => expect(screen.getByRole("button", { name: "tutor door" }).getAttribute("data-state")).toBe("glowing"), { timeout: 4000 });
  });
});
