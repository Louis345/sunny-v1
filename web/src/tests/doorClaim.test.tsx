import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions, type DoorClaim } from "../bonus/BonusLayer";

// Lab recording, 2026-12-19: tutor door, then a subject door while the tutor's answer was slow: the curtain covered the
// trip and both soundtracks played. The first door accepted wins; the other answers, and stays shut.
let play = vi.fn(async () => {});
vi.mock("/bonus/curtain/prize-reveal.js", () => ({ createPrizeReveal: () => ({ play: () => play(), destroy: () => {} }) }));
const view = { enabled: true, phase: "check", checkpoint: "day0", skill: "rounding", items: [{ id: "lab:1", prompt: "Round 46.", transfer: "near" }], meter: { filled: 0, total: 3, unlocked: false },
  prize: { id: "game:lab", name: "Lab Prize", previewVideo: "/v.webm", poster: "/p.jpg" }, door: { state: "glowing" } };
let extra: Record<string, unknown> = {}, answer: () => void = () => {}, slow = false;
const fetchMock = vi.fn(async (_url: string) => { if (slow) await new Promise<void>((resolve) => { answer = resolve; }); return new Response(JSON.stringify({ ...view, ...extra })); });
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
