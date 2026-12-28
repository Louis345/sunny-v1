import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";
import { bothTutorScreens, type TutorScreen } from "../utils/kioskScreenReport";
import type { DoorClaim } from "../components/SubjectDoors/doorTrip";

/** Contract 85: a subject's own tutor door beside the first one. Same stage, same Classroom, its own prize and stars. Children are invented. */
vi.mock("/bonus/curtain/prize-reveal.js", () => ({ createPrizeReveal: () => ({ play: async () => {}, destroy: () => {} }) }));
const prize = (id: string) => ({ id, name: "Lab Prize", previewVideo: "/v.webm", poster: "/p.jpg" });
const visit = (id: string) => ({ bonusId: id, lessonUrl: `/api/bonus/demo-child/door/spelling/lesson/${id}`, kind: "classroom" });
let finish: Record<string, unknown> = {}, over: Record<string, unknown> = {}, failChecks = 0;
function stub() {
  const mock = vi.fn(async (url: string, init?: RequestInit) => {
    void init;
    if (url.endsWith("/check") && failChecks-- > 0) return new Response("{}", { status: 503 });
    if (url.endsWith("/finish")) return new Response(JSON.stringify(finish), { status: 200 });
    if (/\/(start|say|practice|place|door-opened|show-seen|check|lesson-broken|left)$/.test(url)) return new Response("{}", { status: 200 });
    if (url.endsWith("/door/spelling")) return new Response(JSON.stringify({ enabled: true, phase: "ready", everyVisit: true, showSeen: true, meter: { filled: 1, total: 5, unlocked: false }, prize: prize("game:sea-battle"), door: { state: "glowing" }, readyLesson: visit("spelling-words-1"), ...over }), { status: 200 });
    return new Response(JSON.stringify({ enabled: true, phase: "complete", practice: true, showSeen: true, meter: { filled: 2, total: 5, unlocked: false }, prize: prize("game:lab"), door: { state: "glowing" } }), { status: 200 });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const sentTo = (mock: ReturnType<typeof stub>, path: string) => mock.mock.calls.filter(([url]) => String(url) === path).map(([, init]) => JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
const BASE = "/api/bonus/demo-child/door/spelling";
async function open(onCompanion = vi.fn()) {
  render(<BonusLayer childId="demo-child" subject="spelling" inHallway onCompanion={onCompanion} />);
  const door = await screen.findByRole("button", { name: "spelling tutor door" });
  await act(async () => { fireEvent.click(door); });
  const frame = (await screen.findByTitle("Bonus")) as HTMLIFrameElement;
  return { frame, onCompanion, say: async (data: Record<string, unknown>) => { await act(async () => { window.dispatchEvent(new MessageEvent("message", { data, source: frame.contentWindow })); }); } };
}
afterEach(() => { forgetBonusSessions(); finish = {}; over = {}; failChecks = 0; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the spelling tutor door", () => {
  it("stands on the other side from the first tutor door, each with its own picture", async () => {
    stub();
    const claim: { current: DoorClaim } = { current: null };
    render(<><BonusLayer childId="demo-child" inHallway onCompanion={() => {}} doorClaim={claim} /><BonusLayer childId="demo-child" subject="spelling" inHallway onCompanion={() => {}} doorClaim={claim} /></>);
    const spelling = await screen.findByRole("button", { name: "spelling tutor door" }), math = await screen.findByRole("button", { name: "tutor door" });
    expect(spelling.style.left).not.toBe(""); expect(spelling.style.right).toBe(""); expect(math.style.right).not.toBe("");
    expect(spelling.querySelector("[data-emblem]")!.getAttribute("data-emblem")).toBe("spelling"); expect(math.querySelector("[data-emblem]")!.getAttribute("data-emblem")).toBe("math");
  });

  // Contract 55: her pet farm waits for the lit doors; a tap on the grey farm makes them wiggle.
  it("wiggles when her closed farm points at it, only while it is lit", async () => {
    stub();
    const layer = (calls: number) => <BonusLayer childId="demo-child" subject="spelling" inHallway onCompanion={() => {}} farmCalls={calls} />;
    const { rerender } = render(layer(0)), door = await screen.findByRole("button", { name: "spelling tutor door" });
    expect(door.getAttribute("data-shake")).toBe("false");
    rerender(layer(1));
    await waitFor(() => expect(door.getAttribute("data-shake")).toBe("true"));
  });
  it("does not wiggle when it turns out to be asleep", async () => {
    stub();
    const layer = (calls: number) => <BonusLayer childId="demo-child" subject="spelling" inHallway onCompanion={() => {}} farmCalls={calls} />;
    const { rerender } = render(layer(0)), door = await screen.findByRole("button", { name: "spelling tutor door" });
    over = { again: true, door: { state: "sleeping" } };
    rerender(layer(1));
    await waitFor(() => expect(door.getAttribute("data-state")).toBe("sleeping"));
    expect(door.getAttribute("data-shake")).toBe("false");
  });
  it("tells her farm its light: work to do, off (also while a lesson is being made), or dark for this session though the server has work", async () => {
    stub();
    const onLight = vi.fn(), layer = (calls: number) => <BonusLayer childId="demo-child" subject="spelling" inHallway onCompanion={() => {}} onLight={onLight} farmCalls={calls} />, { rerender } = render(layer(0));
    await waitFor(() => expect(onLight).toHaveBeenLastCalledWith("work"));
    over = { phase: "building", readyLesson: null, door: { state: "making" } }; rerender(layer(1));
    await waitFor(() => expect(onLight).toHaveBeenLastCalledWith("off"));
    over = { phase: "waiting", readyLesson: null, door: { state: "glowing" } }; rerender(layer(2));
    await waitFor(() => expect(onLight).toHaveBeenLastCalledWith("dark"));
    over = { phase: "waiting", readyLesson: null, door: { state: "sleeping" } }; rerender(layer(3));
    await waitFor(() => expect(onLight).toHaveBeenLastCalledWith("off"));
  });

  it("sends each first try to be marked, keeps trying when it does not land, and finishes only when all are in", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); failChecks = 1; finish = { before: { filled: 1 }, meter: { filled: 1, total: 5, unlocked: false, part: 0.3 } };
    const mock = stub(), { say } = await open();
    await say({ type: "bonus_check", id: "blorn", wrote: "blorn" });
    await say({ type: "bonus_complete", right: 0, total: 0 });
    await waitFor(() => expect(sentTo(mock, `${BASE}/finish`)).toHaveLength(1), { timeout: 4000 });
    expect(sentTo(mock, `${BASE}/check`)).toEqual([{ visitId: "spelling-words-1", id: "blorn", wrote: "blorn" }, { visitId: "spelling-words-1", id: "blorn", wrote: "blorn" }]);
    const order = mock.mock.calls.map(([url]) => String(url)); expect(order.lastIndexOf(`${BASE}/check`)).toBeLessThan(order.indexOf(`${BASE}/finish`));
  });

  it("opens again the same day when there is more, because each visit is a new one", async () => {
    finish = { before: { filled: 1 }, meter: { filled: 2, total: 5, unlocked: false } };
    stub(); const { say } = await open();
    await say({ type: "bonus_complete", right: 0, total: 0 });
    await waitFor(() => expect(screen.queryByTitle("Bonus")).toBeNull());
    expect((await screen.findByRole("button", { name: "spelling tutor door" })).getAttribute("data-state")).toBe("glowing");
  });

  // Owner, 2026-12-24: the light means a star to earn; with it off she may still play her last lesson again.
  it("with the light off, a tap plays her last lesson again: no stage, no star, and back to her doors", async () => {
    over = { again: true, earnedToday: true, phase: "waiting", door: { state: "sleeping" }, readyLesson: visit("spelling-again-1") };
    const mock = stub(), screens: (TutorScreen | null)[] = [], onCompanion = vi.fn();
    render(<BonusLayer childId="demo-child" subject="spelling" inHallway onCompanion={onCompanion} onScreen={(row) => screens.push(row)} />);
    const door = await screen.findByRole("button", { name: "spelling tutor door" });
    expect(door.getAttribute("data-state")).toBe("sleeping"); expect(door.style.cursor).toBe("pointer");
    await waitFor(() => expect(screens.at(-1)).toMatchObject({ stage: "door", door: "sleeping", light: "earned" }));
    await act(async () => { fireEvent.click(door); });
    const frame = (await screen.findByTitle("Bonus")) as HTMLIFrameElement; expect(frame.getAttribute("src")).toContain("spelling-again-1");
    expect(screens.at(-1)).toMatchObject({ stage: "lesson", again: true });
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { data: { type: "bonus_complete", right: 1, total: 1 }, source: frame.contentWindow })); });
    await waitFor(() => expect(screen.queryByTitle("Bonus")).toBeNull());
    expect(sentTo(mock, `${BASE}/finish`)).toHaveLength(0);
    expect(onCompanion.mock.calls.map(([row]) => (row as { moment: string }).moment).filter((row) => ["door", "reveal", "progress", "bar"].includes(row))).toEqual([]);
  });

  it("shows the challenge on the door, and a pass wins this door's prize", async () => {
    over = { challenge: true }; finish = { outcome: "passed", unlocked: true, owned: false, prize: prize("game:sea-battle"), before: { filled: 5 }, meter: { filled: 0, total: 5, unlocked: true } };
    stub(); const { say, onCompanion } = await open();
    await say({ type: "bonus_complete", right: 0, total: 0 });
    await waitFor(() => expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "unlock", door: "spelling" })));
    expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "prize-play" }));
  });

  it("shows the score sheet after a test, and her star only once she has seen it", async () => {
    finish = { before: { filled: 1 }, meter: { filled: 2, total: 5, unlocked: false }, sheet: [{ prompt: "blorn", response: "blorn", correct: true }, { prompt: "glim", response: "glin", correct: false }] };
    stub(); const { say, onCompanion } = await open();
    await say({ type: "bonus_complete", right: 0, total: 0 });
    const sheet = await screen.findByRole("list", { name: "score sheet" });
    expect(sheet.querySelectorAll("[aria-label=right]")).toHaveLength(1); expect(sheet.textContent).toContain("glin");
    expect(onCompanion).not.toHaveBeenCalledWith(expect.objectContaining({ moment: "bar" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Next" })); });
    await waitFor(() => expect(onCompanion).toHaveBeenCalledWith(expect.objectContaining({ moment: "bar" })));
    await waitFor(() => expect(screen.queryByTitle("Bonus")).toBeNull()); expect(screen.queryByRole("list", { name: "score sheet" })).toBeNull();
  });

  it("says when she leaves, with what she answered, and says nothing when she finishes", async () => {
    const mock = stub(), { say } = await open();
    await say({ type: "bonus_check", id: "blorn", wrote: "blorn" });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Leave" })); });
    expect(sentTo(mock, `${BASE}/left`)).toEqual([{ bonusId: "spelling-words-1", seconds: 0, answers: 1 }]);
    finish = { before: { filled: 1 }, meter: { filled: 1, total: 5, unlocked: false } };
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "spelling tutor door" })); });
    const frame = (await screen.findByTitle("Bonus")) as HTMLIFrameElement;
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { data: { type: "bonus_complete", right: 0, total: 0 }, source: frame.contentWindow })); });
    await waitFor(() => expect(screen.queryByTitle("Bonus")).toBeNull());
    expect(sentTo(mock, `${BASE}/left`)).toHaveLength(1);
  });

  // 2026-12-24: the frame was plain white for about nine seconds while its page loaded, and a child left twice in that time.
  it("shows the spinning star, never a white screen, until the page is there", async () => {
    stub(); const { frame } = await open();
    expect(screen.getByRole("img", { name: "getting ready" })).toBeTruthy(); expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();
    fireEvent.load(frame);
    expect(screen.queryByRole("img", { name: "getting ready" })).toBeNull();
  });

  it("shows a pencil on the door for words that come back, and a star for a lesson", async () => {
    over = { visit: "words" }; stub();
    const { unmount } = render(<BonusLayer childId="demo-child" subject="spelling" inHallway onCompanion={() => {}} />);
    expect((await screen.findByRole("button", { name: "spelling tutor door" })).querySelector("[data-testid=tutor-door-pencil]")).not.toBeNull(); unmount();
    over = { visit: "lesson" }; render(<BonusLayer childId="demo-child" subject="spelling" inHallway onCompanion={() => {}} />);
    expect((await screen.findByRole("button", { name: "spelling tutor door" })).querySelector("[data-testid=tutor-door-pencil]")).toBeNull();
  });

  it("the screen report names the door she is behind, and both doors in her hallway", () => {
    const first: TutorScreen = { stage: "door", door: "sleeping" }, second: TutorScreen = { stage: "door", door: "glowing", subject: "spelling" };
    expect(bothTutorScreens(first, second)).toEqual({ stage: "door", door: "sleeping", spellingDoor: "glowing" });
    expect(bothTutorScreens(first, { stage: "lesson", subject: "spelling" })).toEqual({ stage: "lesson", subject: "spelling" });
    expect(bothTutorScreens({ stage: "practice" }, second)).toEqual({ stage: "practice" });
    expect(bothTutorScreens(null, null)).toBeNull(); expect(bothTutorScreens(null, second)).toEqual({ stage: "door", spellingDoor: "glowing" });
  });
});
