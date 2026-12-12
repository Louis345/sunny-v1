import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BonusLayer } from "../bonus/BonusLayer";

/**
 * Lab invariant (docs/tickets/session-2026-12-12/BONUS-01-star-only-on-the-map.md): a human saw the bonus star and
 * its beam glowing over the activity she was being taught in. Logs were silent because nothing changed state when
 * the activity opened, and the lab only rendered the layer with `ready` fixed to true. The star belongs on the map.
 */
const prize = { id: "game:chess", name: "Chess", previewVideo: "/v.webm", poster: "/p.jpg" };

function stubBonus() {
  vi.stubGlobal("fetch", vi.fn(async () =>
    new Response(JSON.stringify({ enabled: true, phase: "check", checkpoint: "day0", skill: "rounding", items: [], meter: { filled: 0, total: 3, unlocked: false }, prize }), { status: 200 })));
}

describe("the bonus star shows only on the board map", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("hides the star while an activity is open and brings it back on the map without a second beam", async () => {
    stubBonus();
    const logs = vi.spyOn(console, "log");
    const onCompanion = vi.fn();
    const view = render(<BonusLayer childId="demo-child" ready onCompanion={onCompanion} />);
    await screen.findByRole("button", { name: "Bonus" }); // on the map after her first stop, as today
    expect(onCompanion).toHaveBeenCalledTimes(1);

    view.rerender(<BonusLayer childId="demo-child" ready={false} onCompanion={onCompanion} />); // she opened a stop
    expect(screen.queryByRole("button", { name: "Bonus" })).toBeNull();
    expect(logs.mock.calls.some(([line]) => String(line).includes(" 🎮 [bonus-layer] [star] [hidden-off-map]"))).toBe(true);

    view.rerender(<BonusLayer childId="demo-child" ready onCompanion={onCompanion} />); // back on the map
    await waitFor(() => expect(screen.getByRole("button", { name: "Bonus" })).toBeTruthy());
    expect(onCompanion).toHaveBeenCalledTimes(1); // no second beam or announcement
  });
});
