import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";
import { LESSON_WATCH, lessonBroken, lessonBeat, lessonOf, type LessonPulse } from "../bonus/bonusFlow";
import type { TutorScreen } from "../utils/kioskScreenReport";

/**
 * TUTOR-02 part 3 (docs/tickets/session-2026-12-19/TUTOR-02-practice-as-much-as-she-wants.md): the Classroom lesson plays
 * in the tutor door's frame. Its page says what step it is on (bonus_progress); the door passes the line on her screen
 * to her companion's screen record (never an answer), and when the page breaks (it says so, or goes quiet) she is taken
 * back to her hallway, the break is recorded, and nothing is left covering her screen. Every child here is invented.
 */
const prize = { id: "game:lab", name: "Lab Prize", previewVideo: "/v.webm", poster: "/p.jpg" };
const classroom = { bonusId: "b2", lessonUrl: "/api/bonus/demo-child/lesson/b2", kind: "classroom" as const };

function stubBonus(readyLesson: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    void init;
    if (url.endsWith("/finish")) return new Response(JSON.stringify({ before: { filled: 4 }, meter: { filled: 5, total: 5, unlocked: false, wrapped: true } }), { status: 200 });
    if (/\/(start|say|practice|place|door-opened|show-seen|lesson-broken)$/.test(url)) return new Response("{}", { status: 200 });
    return new Response(JSON.stringify({ enabled: true, phase: "complete", practice: true, showSeen: true, meter: { filled: 4, total: 5, unlocked: false }, prize, door: { state: "glowing" }, readyLesson }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const posts = (fetchMock: ReturnType<typeof stubBonus>, path: string) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(path)).map(([, init]) => JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);

async function openLesson() {
  const seen: Array<TutorScreen | null> = [];
  render(<BonusLayer childId="demo-child" inHallway onCompanion={() => {}} onScreen={(s) => seen.push(s)} />);
  const door = await screen.findByRole("button", { name: "tutor door" });
  await act(async () => { fireEvent.click(door); });
  const frame = (await screen.findByTitle("Bonus")) as HTMLIFrameElement;
  const say = async (data: Record<string, unknown>) => { await act(async () => { window.dispatchEvent(new MessageEvent("message", { data, source: frame.contentWindow })); }); };
  return { frame, say, seen };
}

afterEach(() => { forgetBonusSessions(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("a Classroom lesson in the tutor door", () => {
  it("opens in the same sandboxed frame as any lesson", async () => {
    stubBonus(classroom);
    const { frame } = await openLesson();
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("src")).toBe(classroom.lessonUrl);
    expect(lessonOf({ enabled: true, readyLesson: classroom })).toEqual(classroom);
  });

  // Lab-caught 2026-12-28: she typed on the real keyboard and nothing came, until she clicked inside the lesson. A key
  // that lands on the page around the frame logs nothing, and every earlier check tapped the keys on the screen.
  it("her keyboard types into the lesson as soon as it opens, and again after she tapped something else", async () => {
    stubBonus(classroom);
    const { frame, say } = await openLesson();
    expect(document.activeElement).not.toBe(frame);
    fireEvent.load(frame); expect(document.activeElement).toBe(frame);
    frame.blur(); await say({ type: "bonus_progress", calls: 6, tool: "say", waiting: false, line: "" }); expect(document.activeElement).not.toBe(frame);
    await say({ type: "bonus_progress", calls: 7, tool: "askWord", waiting: true, line: "" }); expect(document.activeElement).toBe(frame);
  });

  it("her companion's screen record carries the line on her screen, never an answer", async () => {
    const fetchMock = stubBonus(classroom);
    const { say, seen } = await openLesson();
    await waitFor(() => expect(seen.at(-1)).toEqual({ stage: "lesson" }));
    await say({ type: "bonus_progress", calls: 6, tool: "ask", waiting: true, line: "Which ten is 24 closer to, 20 or 30?", answer: 20, correct: true });
    await waitFor(() => expect(seen.at(-1)).toEqual({ stage: "lesson", question: "Which ten is 24 closer to, 20 or 30?" }));
    await say({ type: "bonus_progress", calls: 7, tool: "clearBoard", waiting: false, line: "" });
    await waitFor(() => expect(seen.at(-1)).toEqual({ stage: "lesson" }));
    // Lines coming and going never start the lesson again.
    expect(posts(fetchMock, "/start")).toHaveLength(1);
  });

  it("keeps her place after each step, in order, without stopping the lesson", async () => {
    const fetchMock = stubBonus(classroom);
    const { say, frame } = await openLesson();
    await say({ type: "bonus_save", state: { step: 3 } });
    await say({ type: "bonus_save", state: { step: 5 } });
    await waitFor(() => expect(posts(fetchMock, "/place")).toEqual([{ bonusId: "b2", state: { step: 3 } }, { bonusId: "b2", state: { step: 5 } }]));
    expect(frame.isConnected).toBe(true);
  });

  it("each graded answer is saved as practice, and the lesson finishes exactly once", async () => {
    const fetchMock = stubBonus(classroom);
    const { say } = await openLesson();
    await say({ type: "bonus_answer", correct: true, prompt: "Which ten is 24 closer to, 20 or 30?", response: "20" });
    await waitFor(() => expect(posts(fetchMock, "/practice")).toEqual([{ bonusId: "b2", correct: true, prompt: "Which ten is 24 closer to, 20 or 30?", response: "20" }]));
    await say({ type: "bonus_complete", right: 2, total: 2 });
    await say({ type: "bonus_complete", right: 2, total: 2 });
    await waitFor(() => expect(posts(fetchMock, "/finish")).toEqual([{ bonusId: "b2", right: 2, total: 2 }]));
    expect(posts(fetchMock, "/lesson-broken")).toEqual([]);
  });

  it("the page says it broke -> she is back in her hallway, it is logged and recorded, and it cannot finish afterwards", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = stubBonus(classroom);
    const { say } = await openLesson();
    await say({ type: "bonus_broken", reason: "script_error: boom" });
    await waitFor(() => expect(screen.queryByTitle("Bonus")).toBeNull());
    expect(await screen.findByRole("button", { name: "tutor door" })).toBeTruthy();
    expect(posts(fetchMock, "/lesson-broken")).toEqual([{ bonusId: "b2", reason: "script_error: boom" }]);
    expect(error.mock.calls.some((call) => String(call[0]).includes("[bonus-layer] [lesson] [broken] bonus=b2 reason=script_error: boom"))).toBe(true);
    expect(posts(fetchMock, "/finish")).toEqual([]);
  });

  it("a page that never says anything is called broken after the start wait: she is not left with a dead screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = stubBonus(classroom);
    await openLesson();
    await act(async () => { vi.advanceTimersByTime(LESSON_WATCH.startMs - 5000); });
    expect(screen.queryByTitle("Bonus")).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(8000); });
    await waitFor(() => expect(posts(fetchMock, "/lesson-broken")).toEqual([{ bonusId: "b2", reason: "no_start_signal" }]));
    await waitFor(() => expect(screen.queryByTitle("Bonus")).toBeNull());
  });

  it("a page that goes quiet mid-lesson is called broken; one that keeps saying she is thinking is not", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = stubBonus(classroom);
    const { say } = await openLesson();
    // Five minutes on one question, the page still alive: fine.
    for (let n = 0; n < 75; n++) { await say({ type: "bonus_progress", calls: 6, tool: "ask", waiting: true, line: "Which ten?" }); await act(async () => { vi.advanceTimersByTime(4000); }); }
    expect(posts(fetchMock, "/lesson-broken")).toEqual([]);
    expect(screen.queryByTitle("Bonus")).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(LESSON_WATCH.silenceMs + 4000); });
    await waitFor(() => expect(posts(fetchMock, "/lesson-broken")).toEqual([{ bonusId: "b2", reason: "no_progress_signal" }]));
  });

  it("the tutor's own page is not watched: it sends no progress signal, and is never called broken for it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = stubBonus({ bonusId: "b1", lessonUrl: "/api/bonus/demo-child/lesson/b1" });
    const { say } = await openLesson();
    await act(async () => { vi.advanceTimersByTime(10 * 60 * 1000); });
    await say({ type: "bonus_broken", reason: "made up by the page" });
    expect(screen.queryByTitle("Bonus")).not.toBeNull();
    expect(posts(fetchMock, "/lesson-broken")).toEqual([]);
  });
});

describe("the lesson watch (pure)", () => {
  const opened: LessonPulse = { openedAt: 0, lastBeatAt: null, calls: -1, movedAt: 0, waiting: false };

  it("waits for the first signal, then for silence, then for a step that never moves on", () => {
    expect(lessonBroken(opened, LESSON_WATCH.startMs)).toBeNull();
    expect(lessonBroken(opened, LESSON_WATCH.startMs + 1)).toBe("no_start_signal");
    const alive = lessonBeat(opened, { calls: 0, waiting: false }, 30000);
    expect(lessonBroken(alive, 30000 + LESSON_WATCH.silenceMs)).toBeNull();
    expect(lessonBroken(alive, 30000 + LESSON_WATCH.silenceMs + 1)).toBe("no_progress_signal");
    // Still talking to the door, but on the same step for too long while not waiting for her: stuck.
    let pulse = alive;
    for (let t = 34000; t <= 30000 + LESSON_WATCH.stuckMs; t += 4000) { pulse = lessonBeat(pulse, { calls: 0, waiting: false }, t); expect(lessonBroken(pulse, t)).toBeNull(); }
    const late = 30000 + LESSON_WATCH.stuckMs + 4000;
    expect(lessonBroken(lessonBeat(pulse, { calls: 0, waiting: false }, late), late)).toBe("stuck_step");
    // A new step, or waiting for her answer, is not stuck.
    expect(lessonBroken(lessonBeat(pulse, { calls: 1, waiting: false }, late), late)).toBeNull();
    expect(lessonBroken(lessonBeat(pulse, { calls: 0, waiting: true }, late), late)).toBeNull();
  });
});
