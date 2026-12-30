import { expect, it } from "vitest";
import { retentionCalendar, startRetention } from "./retention";

it("puts a passed skill on her tutor's calendar: the next review and the next full check (contract 89)", () => {
  const passed = startRetention({ runId: "r1", skill: "rounding", passedAt: "2026-10-02T20:00:00.000Z" });
  expect(retentionCalendar({ retention: [passed], checks: [] } as never).map((row) => row.id)).toEqual(["review:rounding", expect.stringMatching(/^check:.*:rounding$/)]);
});
