import { describe, expect, it, vi } from "vitest";
import { bonusBoardEventText, handleBonusGameEvent } from "./bonusCompanion";

/** Elli is told facts only, and reacts in her own words (no scripted lines in code). */
describe("bonusBoardEventText", () => {
  it("tells her about the reveal with the prize and the meter", () => {
    const text = bonusBoardEventText({ type: "bonus_event", moment: "reveal", prize: "Chess", filled: 0, total: 3 });
    expect(text).toContain("[board_event]");
    expect(text).toContain("Chess");
    expect(text).toContain("0 of 3");
  });

  it("tells her when a bar fills and when the prize unlocks", () => {
    expect(bonusBoardEventText({ type: "bonus_event", moment: "bar", prize: "Chess", filled: 2, total: 3 })).toContain("2 of 3");
    expect(bonusBoardEventText({ type: "bonus_event", moment: "unlock", prize: "Chess", filled: 3, total: 3 })).toContain("hers now");
  });

  it("gives her facts, never lines to say", () => {
    const text = bonusBoardEventText({ type: "bonus_event", moment: "reveal", prize: "Chess", filled: 0, total: 3 }) ?? "";
    expect(text).not.toMatch(/\bsay\b|"[^"]+!"/i);
  });

  it("ignores unknown moments and strips odd characters from the prize name", () => {
    expect(bonusBoardEventText({ type: "bonus_event", moment: "dance" })).toBeNull();
    expect(bonusBoardEventText({ type: "bonus_event", moment: "reveal", prize: "Chess<script>", filled: 0, total: 3 })).not.toContain("<");
  });
});

describe("the tutor door's moments (TUTOR-01)", () => {
  it("tells her the door in her hallway is glowing, not that a star dropped on her board", () => {
    const text = bonusBoardEventText({ type: "bonus_event", moment: "door", prize: "Chess", filled: 1, total: 3 }) ?? "";
    expect(text).toContain("door");
    expect(text).toContain("Chess");
    expect(text).not.toMatch(/star onto her board/);
  });

  it("a test that was not yet a pass reaches her companion with no score, and the prize still in sight", () => {
    const text = bonusBoardEventText({ type: "bonus_event", moment: "not-yet", prize: "Chess", filled: 0, total: 4 }) ?? "";
    expect(text).toContain("Chess");
    expect(text).not.toMatch(/\d+ (of|out of) 10|score|fail/i);
  });

  it("the unlock now follows her mastery test", () => {
    expect(bonusBoardEventText({ type: "bonus_event", moment: "unlock", prize: "Chess", filled: 3, total: 3 })).toMatch(/test/);
  });
});


/** 2026-12-19 human catch: her companion talked through her blind check and answered a question she thought aloud. */
describe("a check keeps her companion quiet (human catch 12/19)", () => {
  const session = () => ({
    chartChildId: "demo-child",
    handleEndOfTurn: vi.fn(async () => undefined),
    setCompanionPresence: vi.fn(),
    bonusCheckOpen: false as boolean | undefined,
  });

  it("puts her companion to sleep when a check opens, says nothing, and every open does it again", () => {
    const s = session();
    handleBonusGameEvent(s, { type: "bonus_event", moment: "check-open" });
    expect(s.bonusCheckOpen).toBe(true);
    expect(s.setCompanionPresence).toHaveBeenCalledWith("collapsed", "client");
    expect(s.handleEndOfTurn).not.toHaveBeenCalled();
    handleBonusGameEvent(s, { type: "bonus_event", moment: "check-closed" });
    expect(s.bonusCheckOpen).toBe(false);
    handleBonusGameEvent(s, { type: "bonus_event", moment: "check-open" });
    expect(s.bonusCheckOpen).toBe(true);
    expect(s.setCompanionPresence).toHaveBeenCalledTimes(2);
    expect(s.handleEndOfTurn).not.toHaveBeenCalled();
  });
});
