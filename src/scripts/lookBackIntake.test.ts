import fs from "node:fs";
import { expect, it } from "vitest";

// Contract 81 (owner, 2026-12-23): the look back happens at every new homework, in every subject, before the Planner is
// asked. Pinned on the two intakes' own source order: each awaits it once, and before her past weeks are read, because
// past weeks carry the problem list to page one.
it.each([["src/scripts/itemsIntake.ts"], ["src/scripts/ingestHomework.ts"]])("%s looks back before her record is read for the Planner", file => {
  const source = fs.readFileSync(file, "utf8");
  const look = source.indexOf("await (options.lookBack ??"), read = source.indexOf("pastWeeksForDraft({");
  expect(look).toBeGreaterThan(0); expect(read).toBeGreaterThan(look);
  expect(source.split("await (options.lookBack ??")).toHaveLength(2);
});
