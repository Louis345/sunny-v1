import { describe, expect, it } from "vitest";
import { bonusBoardEventText } from "./bonusCompanion";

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
