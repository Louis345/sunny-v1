import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SIDEKICK_CHEER_MS, SIDEKICK_SLEEP_MS, SidekickBuddy } from "../components/SidekickBuddy";
import { CREATURE_CATALOG } from "../../../src/shared/capturedMonsterCatalog";

const playSfx = vi.hoisted(() => vi.fn());
vi.mock("../utils/sparkOrbSfx", () => ({
  playSparkOrbSfx: playSfx,
  startSparkOrbPullTone: () => null,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  playSfx.mockClear();
});

describe("SidekickBuddy", () => {
  const glowmoth = CREATURE_CATALOG.find((species) => species.id === "glowmoth")!;

  it("cheers when she gets one right, then settles; dozes when nothing happens", () => {
    vi.useFakeTimers();
    const { rerender } = render(<SidekickBuddy creature={glowmoth} nickname="Glow" cheerKey={0} onDismiss={vi.fn()} />);
    const buddy = screen.getByTestId("sidekick-buddy");
    expect(buddy).toHaveAttribute("data-mood", "idle");
    rerender(<SidekickBuddy creature={glowmoth} nickname="Glow" cheerKey={1} onDismiss={vi.fn()} />);
    expect(buddy).toHaveAttribute("data-mood", "cheer");
    act(() => vi.advanceTimersByTime(SIDEKICK_CHEER_MS));
    expect(buddy).toHaveAttribute("data-mood", "idle");
    act(() => vi.advanceTimersByTime(SIDEKICK_SLEEP_MS));
    expect(buddy).toHaveAttribute("data-mood", "sleep");
  });

  it("tapping the sidekick sends it home", () => {
    const onDismiss = vi.fn();
    render(<SidekickBuddy creature={glowmoth} nickname="Glow" cheerKey={0} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole("button", { name: /Send Glow home/ }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("the pet beside her companion feels alive", () => {
  const glowmoth = CREATURE_CATALOG.find((species) => species.id === "glowmoth")!;

  it("the sidekick fidgets while awake and keeps still while it sleeps", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    render(<SidekickBuddy creature={glowmoth} nickname="Glow" cheerKey={0} onDismiss={vi.fn()} />);
    const buddy = screen.getByTestId("sidekick-buddy");
    act(() => vi.advanceTimersByTime(2_700));
    expect(buddy).toHaveAttribute("data-idle-fidget", "hop");
    act(() => vi.advanceTimersByTime(SIDEKICK_SLEEP_MS));
    expect(buddy).toHaveAttribute("data-mood", "sleep");
    expect(buddy).not.toHaveAttribute("data-idle-life");
    expect(buddy).not.toHaveAttribute("data-idle-fidget");
  });
});
