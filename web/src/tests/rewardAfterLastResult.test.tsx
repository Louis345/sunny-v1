import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LAST_RESULT_HOLD_MS, PostActivityEngagementOverlay } from "../components/PostActivityEngagementOverlay";

// Human-caught (owner, 2026-11-30): Ila answered the last word and the reward screen covered the game at once, so she
// never saw whether that last answer was right. Why the human caught it: they watched her face at the end of a stop.
// Why logs did not: the answer was saved and the overlay opened, both logged as success; nothing logs what she could see.
// Why the lab missed it: overlay tests rendered the reward on mount and never asked what stays on screen first.
// One rule in one place: a finished stop's reward waits LAST_RESULT_HOLD_MS, so the game's own last result shows first.
describe("the reward waits for her last result", () => {
  afterEach(() => vi.useRealTimers());

  it("leaves the game visible, then shows the treasure", () => {
    vi.useFakeTimers();
    render(<PostActivityEngagementOverlay title="Letter Rush" outcome={{ completed: true }} onAction={vi.fn()} onFinished={vi.fn()}
      treasure={(finish) => <button type="button" onClick={finish}>Collect treasure</button>} />);
    expect(screen.queryByTestId("post-activity-treasure-stage")).toBeNull();
    act(() => { vi.advanceTimersByTime(LAST_RESULT_HOLD_MS - 1); });
    expect(screen.queryByTestId("post-activity-treasure-stage")).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.getByTestId("post-activity-treasure-stage")).toBeTruthy();
  });

  it("does not leave for the map before her last result has shown", () => {
    vi.useFakeTimers();
    const onFinished = vi.fn();
    render(<PostActivityEngagementOverlay title="Letter Rush" outcome={{ completed: true }} onAction={vi.fn()} onFinished={onFinished} />);
    expect(onFinished).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(LAST_RESULT_HOLD_MS); });
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it("shows a stop that did not finish right away (nothing to wait for)", () => {
    vi.useFakeTimers();
    render(<PostActivityEngagementOverlay title="Letter Rush" outcome={{ completed: false }} onAction={vi.fn()} />);
    expect(screen.getByTestId("post-activity-engagement-overlay")).toBeTruthy();
  });

  it("holds long enough to read a result, short enough not to stall", () => {
    expect(LAST_RESULT_HOLD_MS).toBeGreaterThanOrEqual(1500);
    expect(LAST_RESULT_HOLD_MS).toBeLessThanOrEqual(3000);
  });
});
