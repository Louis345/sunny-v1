import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CompanionEventPayload } from "../../../src/shared/companionTypes";
import {
  canPowerUp,
  streakPower,
} from "../companion/companionVfxState";

function event(
  trigger: CompanionEventPayload["trigger"],
  metadata: Record<string, unknown> = {},
): CompanionEventPayload {
  return {
    trigger,
    metadata,
    childId: "lab-child",
    timestamp: Date.now(),
  };
}

describe("companion streak VFX state", () => {
  it("keeps non-Saiyan companions out of Kefla's streak aura", () => {
    expect(canPowerUp("matilda")).toBe(false);
    expect(streakPower({ companionId: "matilda", correctStreak: 5 }))
      .toBe(0);
  });

  it("maps Kefla streaks into visible Saiyan aura levels", () => {
    expect(streakPower({ companionId: "kefla", correctStreak: 0 }))
      .toBe(0);
    expect(streakPower({ companionId: "kefla", correctStreak: 2 }))
      .toBe(0.52);
    expect(streakPower({ companionId: "kefla", correctStreak: 3 }))
      .toBe(0.78);
    expect(streakPower({ companionId: "kefla", correctStreak: 5 }))
      .toBe(1);
  });

  it("can derive the streak from companion event metadata", () => {
    expect(streakPower({
      companionId: "kefla",
      companionEvents: [event("correct_answer", { correctStreak: 5 })],
    })).toBe(1);
  });

  it("drops the aura immediately after the newest event is a miss", () => {
    expect(streakPower({
      companionId: "kefla",
      correctStreak: 5,
      companionEvents: [
        event("correct_answer", { correctStreak: 5 }),
        event("wrong_answer"),
      ],
    })).toBe(0);
  });

  it("is drawn by the one power-up effect, on the companion herself", () => {
    const source = readFileSync(resolve(__dirname, "../components/CompanionLayer.tsx"), "utf8");
    expect(source).toContain("setPower(streakPower(");
    expect(source).toContain("powerUpRef.current?.setBody(vrm)");
  });
});
