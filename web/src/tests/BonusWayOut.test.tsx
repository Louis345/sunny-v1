import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";

afterEach(forgetBonusSessions); // each case is a fresh session (the once-per-session state lives outside the layer)

/**
 * Lab invariant (AGENTS.md "every child-facing screen has a visible way out"): a human caught a child stuck
 * inside the bonus check and lesson because both covered the whole screen with no button out. Logs showed
 * nothing wrong (no error, just no progress), and the lab only checked the happy path to the end.
 */
const prize = { id: "game:chess", name: "Chess", previewVideo: "/v.webm", poster: "/p.jpg" };
const items = [
  { id: "rounding:day0:1", prompt: "Round 46 to the nearest ten.", transfer: "near" as const },
  { id: "rounding:day0:2", prompt: "Round 83 to the nearest ten.", transfer: "near" as const },
];

function stubBonus(view: Record<string, unknown>, after?: { answer: Record<string, unknown>; view: Record<string, unknown> }) {
  let current = view;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    void init; // kept so tests can read the body the layer sent
    if (url.endsWith("/answer")) {
      if (after) current = after.view;
      return new Response(JSON.stringify(after?.answer ?? { saved: true, finished: false }), { status: 200 });
    }
    if (url.startsWith("/api/bonus/") && !url.includes("/start") && !url.includes("/say")) {
      view = current;
      return new Response(JSON.stringify({ enabled: true, meter: { filled: 0, total: 3, unlocked: false }, prize, ...view }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function openBonus() {
  render(<BonusLayer childId="demo-child" inHallway onCompanion={() => {}} />);
  const door = await screen.findByRole("button", { name: "tutor door" });
  await act(async () => { fireEvent.click(door); });
}

describe("bonus screens always have a way out", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("the blind check shows a way-out button that returns her to the hallway with the tutor door still there", async () => {
    stubBonus({ phase: "check", checkpoint: "day0", skill: "rounding", items });
    await openBonus();
    await screen.findByText("Round 46 to the nearest ten.");
    const out = screen.getByRole("button", { name: "Leave" });
    expect(out.textContent ?? "").not.toMatch(/[a-z]/i); // a picture, not words
    fireEvent.click(out);
    await waitFor(() => expect(screen.queryByText("Round 46 to the nearest ten.")).toBeNull());
    expect(screen.getByRole("button", { name: "tutor door" })).toBeTruthy();
  });

  it("the mastery test (TUTOR-01) shows the same way-out button, and leaving keeps her answers", async () => {
    stubBonus({ phase: "check", checkpoint: "mastery-1", skill: "rounding", kind: "mastery", items });
    await openBonus();
    await screen.findByText("Round 46 to the nearest ten.");
    const out = screen.getByRole("button", { name: "Leave" });
    expect(out.textContent ?? "").not.toMatch(/[a-z]/i);
    fireEvent.click(out);
    await waitFor(() => expect(screen.queryByText("Round 46 to the nearest ten.")).toBeNull());
    expect(screen.getByRole("button", { name: "tutor door" })).toBeTruthy();
  });

  it("the tutor's lesson shows a way-out button above the lesson page", async () => {
    stubBonus({ phase: "ready", bonusId: "b1", lessonUrl: "/api/bonus/demo-child/lesson/b1" });
    await openBonus();
    await screen.findByTitle("Bonus");
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(screen.queryByTitle("Bonus")).toBeNull());
    expect(screen.getByRole("button", { name: "tutor door" })).toBeTruthy();
  });
});

describe("bonus check saves each answer", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("sends each answer when she taps done, and resumes at the first question she hasn't answered", async () => {
    const fetchMock = stubBonus({ phase: "check", checkpoint: "day0", skill: "rounding", items, answered: ["rounding:day0:1"] });
    await openBonus();
    await screen.findByText("Round 83 to the nearest ten.");
    fireEvent.click(screen.getByRole("button", { name: "8" }));
    fireEvent.click(screen.getByRole("button", { name: "0" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    const sent = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/answer"));
    expect(JSON.parse(String(sent?.[1]?.body))).toEqual({ checkpoint: "day0", skill: "rounding", itemId: "rounding:day0:2", response: "80" });
  });

  it("after she finishes one check, the door sleeps until her next session instead of starting the next check", async () => {
    stubBonus(
      { phase: "check", checkpoint: "day0", skill: "rounding", items, answered: ["rounding:day0:1"] },
      { answer: { saved: true, finished: true, right: 1, total: 2 }, view: { phase: "check", checkpoint: "day0", skill: "three-digit-subtraction", items: [{ id: "s:1", prompt: "412 - 158", transfer: "near" }], answered: [] } },
    );
    await openBonus();
    await screen.findByText("Round 83 to the nearest ten.");
    fireEvent.click(screen.getByRole("button", { name: "8" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await waitFor(() => expect(screen.queryByText("Round 83 to the nearest ten.")).toBeNull());
    expect(screen.queryByText("412 - 158")).toBeNull();
    expect(screen.getByRole("button", { name: "tutor door" }).getAttribute("data-state")).toBe("sleeping");
  });
});

describe("leaving the lesson silences it", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("a lesson line still loading when she leaves never plays", async () => {
    let finishSay: (r: Response) => void = () => {};
    const fetchMock = stubBonus({ phase: "ready", bonusId: "b1", lessonUrl: "/api/bonus/demo-child/lesson/b1" });
    const plain = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url.endsWith("/say") ? new Promise<Response>((resolve) => { finishSay = resolve; }) : plain(url, init));
    const played = vi.fn();
    vi.stubGlobal("Audio", vi.fn(() => ({ play: () => { played(); return Promise.resolve(); }, pause: () => {} })));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
    await openBonus();
    const frame = (await screen.findByTitle("Bonus")) as HTMLIFrameElement;
    // The lesson listens once its effect has run (it also records the start then); a line sent before that is not heard.
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/start"))).toBe(true));
    await act(async () => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: "bonus_say", id: 1, text: "Hop to the closest house." }, source: frame.contentWindow }));
    });
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith("/say"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    await act(async () => { finishSay({ ok: true, status: 200, blob: async () => ({}) } as unknown as Response); await new Promise((r) => setTimeout(r, 20)); });
    expect(played).not.toHaveBeenCalled();
  });
});

describe("a resumed check never asks an answered question again", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("skips questions she already answered when moving to the next one", async () => {
    const three = [...items, { id: "rounding:day0:3", prompt: "Round 27 to the nearest ten.", transfer: "near" as const }];
    stubBonus({ phase: "check", checkpoint: "day0", skill: "rounding", items: three, answered: ["rounding:day0:2"] });
    await openBonus();
    await screen.findByText("Round 46 to the nearest ten.");
    fireEvent.click(screen.getByRole("button", { name: "5" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await screen.findByText("Round 27 to the nearest ten.");
    expect(screen.queryByText("Round 83 to the nearest ten.")).toBeNull();
  });
});
