import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BonusLayer, forgetBonusSessions } from "../bonus/BonusLayer";

afterEach(forgetBonusSessions); // each case is a fresh session (the once-per-session state lives outside the layer)

/**
 * Lab invariant (docs/tickets/session-2026-12-12/BONUS-01-star-only-on-the-map.md): a human saw the bonus star and
 * its beam glowing over the activity she was being taught in. Logs were silent because nothing changed state when
 * the activity opened, and the lab only rendered the layer with `ready` fixed to true. The star belongs on the map,
 * and it lands (beam + announcement) once per session, however often the layer is drawn again.
 */
const prize = { id: "game:chess", name: "Chess", previewVideo: "/v.webm", poster: "/p.jpg" };
const items = [{ id: "rounding:day0:1", prompt: "Round 46 to the nearest ten.", transfer: "near" as const }];

function stubBonus(view: Record<string, unknown> = { phase: "check", checkpoint: "day0", skill: "rounding", items: [] }) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/answer")) return new Response(JSON.stringify({ saved: true, finished: true }), { status: 200 });
    return new Response(JSON.stringify({ enabled: true, meter: { filled: 0, total: 3, unlocked: false }, prize, ...view }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

describe("the bonus star shows only on the board map", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("hides the star while an activity is open and brings it back on the map without a second beam", async () => {
    stubBonus();
    const logs = vi.spyOn(console, "log");
    const onCompanion = vi.fn();
    const view = render(<BonusLayer childId="map-child-a" ready onCompanion={onCompanion} />);
    await screen.findByRole("button", { name: "Bonus" }); // on the map after her first stop, as today
    expect(onCompanion).toHaveBeenCalledTimes(1);

    view.rerender(<BonusLayer childId="map-child-a" ready={false} onCompanion={onCompanion} />); // she opened a stop
    expect(screen.queryByRole("button", { name: "Bonus" })).toBeNull();
    expect(logs.mock.calls.some(([line]) => String(line).includes(" 🎮 [bonus-layer] [star] [hidden-off-map]"))).toBe(true);

    view.rerender(<BonusLayer childId="map-child-a" ready onCompanion={onCompanion} />); // back on the map
    await waitFor(() => expect(screen.getByRole("button", { name: "Bonus" })).toBeTruthy());
    expect(onCompanion).toHaveBeenCalledTimes(1); // no second beam or announcement
  });

  it("is off the map while her reward-break picker is open (App feeds that into ready)", () => {
    const app = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
    const line = app.split("\n").find((row) => row.includes("<BonusLayer ")) ?? "";
    expect(line).toContain("!rewardBreakPick");
  });

  it("going to her doors and back (the layer is drawn again) shows the star with no second beam", async () => {
    stubBonus();
    const onCompanion = vi.fn();
    const first = render(<BonusLayer childId="map-child-b" ready onCompanion={onCompanion} />);
    await screen.findByRole("button", { name: "Bonus" });
    first.unmount();
    render(<BonusLayer childId="map-child-b" ready onCompanion={onCompanion} />);
    await screen.findByRole("button", { name: "Bonus" });
    expect(onCompanion).toHaveBeenCalledTimes(1);
  });

  it("after a finished check the bonus rests for the session, even when the layer is drawn again", async () => {
    stubBonus({ phase: "check", checkpoint: "day0", skill: "rounding", items });
    const onCompanion = vi.fn();
    const first = render(<BonusLayer childId="map-child-c" ready onCompanion={onCompanion} />);
    const star = await screen.findByRole("button", { name: "Bonus" });
    await act(async () => { fireEvent.click(star); });
    await screen.findByText("Round 46 to the nearest ten.");
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await waitFor(() => expect(screen.queryByText("Round 46 to the nearest ten.")).toBeNull());
    first.unmount();
    render(<BonusLayer childId="map-child-c" ready onCompanion={onCompanion} />);
    await tick();
    expect(screen.queryByRole("button", { name: "Bonus" })).toBeNull();
    expect(onCompanion.mock.calls.filter(([m]) => m.moment === "star")).toHaveLength(1);
  });

  it("a new session on the same page (no reload) beams the star again after the last session's check rested", async () => {
    stubBonus({ phase: "check", checkpoint: "day0", skill: "rounding", items });
    const onCompanion = vi.fn();
    const view = render(<BonusLayer childId="map-child-e" sessionId="session-1" ready onCompanion={onCompanion} />);
    const star = await screen.findByRole("button", { name: "Bonus" });
    await act(async () => { fireEvent.click(star); });
    await screen.findByText("Round 46 to the nearest ten.");
    fireEvent.click(screen.getByRole("button", { name: "4" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Done" })); });
    await waitFor(() => expect(screen.queryByText("Round 46 to the nearest ten.")).toBeNull());
    expect(screen.queryByRole("button", { name: "Bonus" })).toBeNull(); // session 1 rests

    view.rerender(<BonusLayer childId="map-child-e" sessionId="session-2" ready onCompanion={onCompanion} />); // her next session
    await screen.findByRole("button", { name: "Bonus" });
    expect(onCompanion.mock.calls.filter(([m]) => m.moment === "star")).toHaveLength(2);
  });

  it("a tap that loses the race to a stop opening never opens the curtain over the activity", async () => {
    const plain = stubBonus({ phase: "check", checkpoint: "day0", skill: "rounding", items });
    const impl = plain.getMockImplementation()!;
    const onCompanion = vi.fn();
    const view = render(<BonusLayer childId="map-child-d" ready onCompanion={onCompanion} />);
    const star = await screen.findByRole("button", { name: "Bonus" });
    let answer: () => void = () => {};
    plain.mockImplementation((url: string) => new Promise<Response>((done) => { answer = () => { void impl(url).then(done); }; }));
    fireEvent.click(star); // she taps the star ...
    view.rerender(<BonusLayer childId="map-child-d" ready={false} onCompanion={onCompanion} />); // ... and a stop opens first
    await act(async () => { answer(); await new Promise((r) => setTimeout(r, 20)); });
    expect(onCompanion.mock.calls.some(([m]) => m.moment === "reveal")).toBe(false);
    expect(screen.queryByText("Round 46 to the nearest ten.")).toBeNull();
  });
});
