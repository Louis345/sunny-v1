import { describe, expect, it } from "vitest";
import { prizeGameInstalled, withPrize } from "./bonusPrize";
import type { CompanionCarePlan } from "../shared/companionCareTypes";

describe("withPrize", () => {
  const plan = { inventory: { food: [], rewards: ["game:asteroid"] } } as unknown as CompanionCarePlan;

  it("adds the prize to what she owns", () => {
    const out = withPrize(plan, "game:chess");
    expect(out.granted).toBe(true);
    expect(out.plan.inventory.rewards).toEqual(["game:asteroid", "game:chess"]);
  });

  it("grants it only once", () => {
    const once = withPrize(plan, "game:chess").plan;
    expect(withPrize(once, "game:chess")).toEqual({ plan: once, granted: false });
  });
});

describe("prizeGameInstalled (BONUS-02 review)", () => {
  it("is true only for a catalog prize whose game is in the registry", () => {
    expect(prizeGameInstalled("game:asteroid")).toBe(true);
    expect(prizeGameInstalled("game:chess")).toBe(true); // CHESS-01: Chess Garden is installed, so the unlock can play
    expect(prizeGameInstalled("game:not-a-game")).toBe(false);
  });
});
