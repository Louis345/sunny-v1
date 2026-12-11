import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardBuildingWait } from "../components/AdventurePreparation/BoardBuildingWait";
import { buildPictureLevel } from "../components/AdventurePreparation/preparationStatusAdapter";
import type { GenerationStatus } from "../hooks/useAdaptiveMathGenerationRefresh";

// REL-03 (owner, 2026-12-10, test-day morning): her next board could not be built, and the screen kept saying it was
// getting ready, in words she cannot read, with no way out and no end. She sat on it for 35 minutes and answered nothing.
// Why the human caught it: only a person in the room sees "waiting" turn into "stuck". Why the logs did not: the kiosk
// reported `screen=waiting` and nothing else; the waiting screen had no line of its own. Why the lab missed it: tests
// checked the status card's words, never that a child who cannot read had a picture way out and a picture of real
// progress. The held-board waiting screen is now pictures only: her growth flower, the words she got right, a build
// picture that fills only on real server steps, a way to rest, and the new board the moment the server publishes it.

const status = (phase: string, nodes: GenerationStatus["nodes"] = []): GenerationStatus => ({ phase, updatedAt: "t", nodes });
const flower = { progress: 0.4, before: 0.3, drops: 2, thirst: 0 as const, bloom: false };

function wait(overrides: Partial<Parameters<typeof BoardBuildingWait>[0]> = {}) {
  const onReady = vi.fn();
  const onRest = vi.fn();
  const props = { childId: "kid-a", status: status("board_generating", [{ nodeId: "a", status: "preparing" }]), flower, rightWords: ["lantern", "harbor"], blocked: false, onReady, onRest, ...overrides };
  const view = render(<BoardBuildingWait {...props} />);
  return { ...view, onReady, onRest, props };
}

beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("the build picture moves only on real build steps (row 3)", () => {
  it("is empty with no status, and full only when the server published the board", () => {
    expect(buildPictureLevel(null)).toBe(0);
    expect(buildPictureLevel(status("successor_published"))).toBe(1);
    expect(buildPictureLevel(status("board_ready"))).toBe(1);
  });

  it("climbs with the server's phases and its prepared activities, never past full before publishing", () => {
    const planning = buildPictureLevel(status("targeted_planning"));
    const designing = buildPictureLevel(status("board_designing"));
    const none = buildPictureLevel(status("board_generating", [{ nodeId: "a", status: "preparing" }, { nodeId: "b", status: "preparing" }]));
    const half = buildPictureLevel(status("board_generating", [{ nodeId: "a", status: "ready" }, { nodeId: "b", status: "preparing" }]));
    const all = buildPictureLevel(status("board_generating", [{ nodeId: "a", status: "ready" }, { nodeId: "b", status: "ready" }]));
    expect(planning).toBeGreaterThan(0);
    expect(designing).toBeGreaterThan(planning);
    expect(none).toBeGreaterThanOrEqual(designing);
    expect(half).toBeGreaterThan(none);
    expect(all).toBeGreaterThan(half);
    expect(all).toBeLessThan(1);
  });

  it("an unknown phase with nothing built shows nothing built (no invented progress)", () => {
    expect(buildPictureLevel(status("something_new"))).toBe(0);
  });

  it("the picture does not move while time passes on the same status (no fake spinner)", async () => {
    vi.useFakeTimers();
    wait();
    const before = screen.getByTestId("build-picture").getAttribute("data-level");
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    expect(screen.getByTestId("build-picture").getAttribute("data-level")).toBe(before);
  });

  it("the picture fills when the server reports a step", () => {
    const { rerender, props } = wait({ status: status("board_generating", [{ nodeId: "a", status: "preparing" }, { nodeId: "b", status: "preparing" }]) });
    const before = Number(screen.getByTestId("build-picture").getAttribute("data-level"));
    rerender(<BoardBuildingWait {...props} status={status("board_generating", [{ nodeId: "a", status: "ready" }, { nodeId: "b", status: "preparing" }])} />);
    expect(Number(screen.getByTestId("build-picture").getAttribute("data-level"))).toBeGreaterThan(before);
  });
});

describe("her progress while she waits", () => {
  it("shows her growth flower and the words she got right", () => {
    wait();
    expect(screen.getByTestId("growth-flower")).toBeTruthy();
    expect(screen.getByText("lantern")).toBeTruthy();
    expect(screen.getByText("harbor")).toBeTruthy();
  });
});

describe("the new board opens without a reload (row 4)", () => {
  it("asks for the new board exactly once when the server publishes it", () => {
    const { rerender, onReady, props } = wait();
    expect(onReady).not.toHaveBeenCalled();
    rerender(<BoardBuildingWait {...props} status={status("successor_published")} />);
    expect(onReady).toHaveBeenCalledTimes(1);
    rerender(<BoardBuildingWait {...props} status={{ ...status("successor_published"), updatedAt: "t2" }} />);
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});

describe("a refresh that fails after the board is published (REL-03 review)", () => {
  it("tries once more after a short wait, then stops and logs (Law 2)", async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const onReady = vi.fn(async () => null);
    const { rerender, props } = wait({ onReady });
    rerender(<BoardBuildingWait {...props} status={status("successor_published")} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(onReady).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(onReady).toHaveBeenCalledTimes(2);
    const lines = log.mock.calls.map((call) => String(call[0]));
    expect(lines.some((line) => line.includes("[board-build] [waiting-door] [refresh-retry]"))).toBe(true);
    expect(lines.some((line) => line.includes("[board-build] [waiting-door] [refresh-gave-up]"))).toBe(true);
  });

  it("does not retry when the board came back", async () => {
    vi.useFakeTimers();
    const onReady = vi.fn(async () => ({ ok: true }));
    const { rerender, props } = wait({ onReady });
    rerender(<BoardBuildingWait {...props} status={status("successor_published")} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});

describe("the castle fills its body in step with the build (REL-03 review)", () => {
  it("half built fills half of the castle body", () => {
    wait({ status: status("board_generating", [{ nodeId: "a", status: "ready" }, { nodeId: "b", status: "preparing" }]) });
    const level = Number(screen.getByTestId("build-picture").getAttribute("data-level"));
    const top = Number(screen.getByTestId("build-fill").getAttribute("y"));
    // The body runs from y=100 (ground) to y=40 (walls' top).
    expect(top).toBeCloseTo(100 - 60 * level, 1);
    expect(top).toBeGreaterThan(55);
  });

  it("a paused build shows a cloud, not a moon that looks like the rest button", () => {
    wait({ blocked: true, status: status("needs_attention") });
    expect(screen.getByTestId("build-paused-cloud")).toBeTruthy();
  });
});

describe("a build that failed for good (row 5, backup board not built yet)", () => {
  it("shows her progress and a resting picture, and logs once that no backup board is available", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { rerender, props } = wait({ blocked: true, status: status("needs_attention") });
    expect(screen.getByTestId("build-picture").getAttribute("data-paused")).toBe("true");
    expect(screen.getByText("lantern")).toBeTruthy();
    rerender(<BoardBuildingWait {...props} blocked status={{ ...status("needs_attention"), updatedAt: "t2" }} />);
    const lines = log.mock.calls.map((call) => String(call[0])).filter((line) => line.includes("[board-build] [backup-board] [not-available]"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("child=kid-a");
  });
});

describe("no reading needed (row 7)", () => {
  it("has no words on screen but her own right words", () => {
    const { container } = wait();
    expect((container.textContent ?? "").replace(/\s+/g, "")).toBe("lanternharbor");
  });

  it("has a picture button to rest for now, which keeps her work and ends only on her tap", () => {
    const { onRest } = wait();
    const rest = screen.getByRole("button", { name: "rest for now" });
    expect(rest.textContent?.trim()).toBe("");
    fireEvent.click(rest);
    fireEvent.click(rest);
    expect(onRest).toHaveBeenCalledTimes(1);
  });

  it("never uses browser speech", async () => {
    vi.useFakeTimers();
    const speak = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [] });
    const { rerender, props } = wait();
    rerender(<BoardBuildingWait {...props} status={status("successor_published")} />);
    fireEvent.click(screen.getByRole("button", { name: "rest for now" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(speak).not.toHaveBeenCalled();
  });
});
