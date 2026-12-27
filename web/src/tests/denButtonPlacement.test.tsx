import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FarmButton } from "../components/PetFarmOverlay";
import type { PetFarmView } from "../../../src/shared/petFarmRules";
import { LEVEL_CARD_BOTTOM_PX } from "../components/XPBar";

// Owner, 2026-11-21 (Reina's board screenshot): the "Den · 1" pill sat on top of the "Level 77" card; both were pinned
// top-left (12 px and 16 px). Why the human caught it: overlapping labels are obvious on screen. Why logs missed it:
// layout is never logged. Why the lab missed it: the Den button is new and no test placed it against the level card.
// 2026-12-27: the round farm button took the pill's place, and the rule stays.
describe("the farm button and the level card", () => {
  it("the farm button sits below the level card, not on it", () => {
    render(<FarmButton place="map" farm={{ pets: [], shop: [{ id: "dewbun", books: 0, needs: 4 }], dreamId: null, waitingBooks: 0 } as unknown as PetFarmView} onOpen={() => undefined} />);
    const top = parseFloat(screen.getByTestId("farm-button").style.top);
    expect(top).toBeGreaterThanOrEqual(LEVEL_CARD_BOTTOM_PX + 8);
  });
});
