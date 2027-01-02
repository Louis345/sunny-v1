import { expect, it } from "vitest";
import type { ChartEvent } from "../chart/eventTypes";
import { everyAnswer } from "./recordQuery";
/** Found while building the track (2027-01-01): every subject but spelling and reading was filed as math, so the Planner would have read a Japanese answer as a math one. */
it("a Japanese answer keeps its own subject in her record", () => {
  const event = { event_id: "e1", type: "tutor.practice_answer", occurred_at: "2027-01-02T20:00:00.000Z", payload: { correct: false, itemId: "ねこ", prompt: "ねこ", response: "ぬこ", setId: "japanese-words-1", skill: "japanese" } } as unknown as ChartEvent;
  expect(everyAnswer([], [event], new Date("2027-01-03T20:00:00.000Z"))).toMatchObject([{ subject: "japanese", asked: "ねこ", wrote: "ぬこ", mark: "wrong" }]);
});
