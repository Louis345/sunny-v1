import { expect, it } from "vitest";
import { schoolTestLine } from "./schoolTestObjective";

// AI-caught 2026-11-30 (Ila's parent note): the Planner wrote "2026-12-01: Ila now spells 7 of her 11…" on 11/30.
// Its question said "School test: Friday 2026-12-04, 4 days from today" but never said what today was, so it guessed.
// Why logs did not catch it: the note's header is stamped by code and was right; the wrong date was inside its text.
// Why the lab missed it: the menu test checked the test date and days left, never that today itself is named.
it("the Planner is told today's date beside the school test", () => {
  const line = schoolTestLine({ testDate: "2026-12-04", weekday: "Friday", today: "2026-11-30", daysLeft: 4 });
  expect(line).toContain("Today is 2026-11-30.");
  expect(line).toContain("School test: Friday 2026-12-04, 4 days from today.");
});
