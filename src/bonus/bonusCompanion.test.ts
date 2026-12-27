import { describe, expect, it, vi } from "vitest";
import { bonusBoardEventText, handleBonusGameEvent } from "./bonusCompanion";

/** Elli is told facts only, and reacts in her own words (no scripted lines in code). */
describe("bonusBoardEventText", () => {
  it("says which tutor door it is when it is not her first one", () => {
    const at = { type: "bonus_event", moment: "door", prize: "Ships", filled: 1, total: 5 };
    expect(bonusBoardEventText({ ...at, door: "spelling" })).toContain("Her spelling tutor door"); expect(bonusBoardEventText(at)).toContain("Her tutor door");
    expect(bonusBoardEventText({ ...at, moment: "unlock", door: "spelling" })).toContain("words she had missed before");
    const s = {}; expect(handleBonusGameEvent(s, at)).not.toBeNull(); expect(handleBonusGameEvent(s, { ...at, door: "spelling" })).not.toBeNull();
  });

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
    const text = bonusBoardEventText({ type: "bonus_event", moment: "door", prize: "Chess", seen: true, filled: 1, total: 3 }) ?? "";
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
    setCompanionPresence: vi.fn(),
    bonusCheckOpen: false as boolean | undefined,
  });

  it("puts her companion to sleep when a check opens, says nothing, and every open does it again", () => {
    const s = session();
    expect(handleBonusGameEvent(s, { type: "bonus_event", moment: "check-open" })).toBeNull();
    expect(s.bonusCheckOpen).toBe(true);
    expect(s.setCompanionPresence).toHaveBeenCalledWith("collapsed", "client");
    expect(handleBonusGameEvent(s, { type: "bonus_event", moment: "check-closed" })).toBeNull();
    expect(s.bonusCheckOpen).toBe(false);
    handleBonusGameEvent(s, { type: "bonus_event", moment: "check-open" });
    expect(s.bonusCheckOpen).toBe(true);
    expect(s.setCompanionPresence).toHaveBeenCalledTimes(2);
  });
});

/** TUTOR-02 part 1: the facts her companion gets match the new door (practice goes on; a full meter is not the win). */
describe("the practice loop's moments (TUTOR-02)", () => {
  it("a lit bar no longer says the door sleeps: she can keep practising", () => {
    const text = bonusBoardEventText({ type: "bonus_event", moment: "bar", prize: "Chess", filled: 2, total: 5 }) ?? "";
    expect(text).toContain("2 of 5");
    expect(text).toMatch(/practice set or a tutor lesson/);
    expect(text).not.toMatch(/sleeps/);
  });

  it("the reveal says what fills the meter and that the test, on a later day, wins the prize", () => {
    const text = bonusBoardEventText({ type: "bonus_event", moment: "reveal", prize: "Chess", filled: 0, total: 5 }) ?? "";
    expect(text).toMatch(/practice set/);
    expect(text).toMatch(/later day/);
  });

  it("a full meter waiting for tomorrow is the wrapped prize with a moon, never a win", () => {
    const text = bonusBoardEventText({ type: "bonus_event", moment: "wrapped", prize: "Chess", filled: 5, total: 5 }) ?? "";
    expect(text).toMatch(/wrapped/);
    expect(text).toMatch(/moon/);
    expect(text).toMatch(/not hers yet/);
    expect(text).not.toMatch(/\bsay\b|"[^"]+!"/i);
  });
});

describe("after the test (TUTOR-02 part 2): what her companion is told", () => {
  it("a pass that wins no new prize is told as a pass, never as winning the prize again", () => {
    const text = bonusBoardEventText({ type: "bonus_event", moment: "passed", prize: "Chess", filled: 5, total: 5, owned: true }) ?? "";
    expect(text).toContain("[board_event]");
    expect(text).toMatch(/passed her test/);
    expect(text).toMatch(/already has Chess/);
    expect(text).toMatch(/door sleeps until there is a new prize/); // TUTOR-04: no next skill is picked after a win
    expect(text).not.toMatch(/hers now|won Chess again|unlocked/i);
    expect(text).not.toMatch(/\bsay\b|"[^"]+!"/i);
  });

  it("with the prize already hers, no moment promises it again", () => {
    for (const moment of ["door", "reveal", "progress", "bar", "not-yet"]) {
      const text = bonusBoardEventText({ type: "bonus_event", moment, prize: "Chess", filled: 2, total: 5, owned: true }) ?? "";
      expect(text).toContain("Chess");
      expect(text).toMatch(/already won|already has/);
      expect(text).not.toMatch(/Chess is hers\.|is what wins|practising for|still there for her/);
    }
    // Not owned: the promise stays as it was.
    expect(bonusBoardEventText({ type: "bonus_event", moment: "reveal", prize: "Chess", filled: 2, total: 5 })).toMatch(/when she passes it, Chess is hers/);
  });
});

// 2026-12-27, human-caught: her companion's greeting named the new prize before the curtain that was meant to reveal it.
// The logs held the whole line, but nothing knew it was a spoiler; the lab only checked that the fact named the prize.
// Invariant: until she has seen a prize's curtain show, its name reaches no companion.
it("never tells the companion a prize she has not seen revealed", () => {
  const at = { type: "bonus_event", moment: "door", prize: "Moon Kite", filled: 0, total: 5 };
  for (const door of [undefined, "spelling"]) {
    const unseen = bonusBoardEventText({ ...at, door }) ?? "";
    expect(unseen).not.toContain("Moon Kite");
    expect(unseen).toContain("a surprise");
    expect(bonusBoardEventText({ ...at, door, seen: true })).toContain("Moon Kite");
  }
  expect(bonusBoardEventText({ ...at, moment: "reveal" })).toContain("Moon Kite");
});
