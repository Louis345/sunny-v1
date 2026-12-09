import { describe, expect, it } from "vitest";
import { withPrize } from "./bonusPrize";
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
