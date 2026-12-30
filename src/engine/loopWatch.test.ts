import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ChartEvent } from "../chart/eventTypes";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { afterStop, watchChildren, watchLoop } from "./loopWatch";

// Contract 83 (owner, 2026-12-23: "we watch the watcher"). The first game made only for a mistake that kept coming back
// failed to build and was never tried again. The log said so; nobody reads the log. The lab missed it because every test
// asked whether a part works, and none asked whether the loop as a whole had stopped.
const at = (day: number, hour = 12) => new Date(Date.UTC(2026, 11, day, hour + 5)).toISOString();
const event = (type: string, day: number, payload: object, hour = 12) => ({ type, occurred_at: at(day, hour), payload }) as unknown as ChartEvent;
const look = (day: number, homeworkId: string, names: string[], subject = "anything") => event("look_back.recorded", day, { homeworkId, subject, from: "2026-10-01", to: "2026-12-01", answers: 9, wrong: 3, model: "lab",
  problems: names.map((name, i) => ({ problemId: `p${i + 1}`, name, seemsTo: "s", fault: "child", answers: [{ id: `${name}${day}`, on: "2026-12-01", asked: "a", wrote: "b" }] })) });
const questions = (["right_after", "next_day", "week_later"] as const).flatMap(set => [1, 2].map(n => ({ id: `${set}-${n}`, set, kind: "word", ask: "", word: "cabin", answer: "cabin" })));
const made = (day: number, attempt = 1, problemId = "p1") => event("fix_it.made", day, { lessonId: `${problemId}-${attempt}`, subject: "anything", problemId, attempt, title: "Which Way?", story: "s", picture: "p", cause: "c", approach: "a", why: "w", sources: [], model: "lab", costUsd: 0.4, steps: [["say", "x"]], questions });
const answered = (day: number, set: string, correct: boolean, lessonId = "p1-1") => [1, 2].map(n => event("fix_it.answered", day, { lessonId, set, questionId: `${set}-${n}`, asked: "cabin", wrote: "x", correct }));
const notMade = (day: number, reason = "credit balance is too low") => event("fix_it.not_made", day, { subject: "anything", problemId: "p1", on: `2026-12-${String(day).padStart(2, "0")}`, outcome: "failed", reason });
type Stop = { state?: string; fixIt?: { lessonId: string; set: string } };
const homework = (id: string, created: number, boards: Array<{ day: number; stops: Stop[] }> = [], wrong = true) => ({ childId: "c", homeworkId: id, domain: "anything", createdAt: at(created), nodes: boards.flatMap((board, b) => board.stops.map((stop, s) => ({ nodeId: `${id}-${b}-${s}`, state: "ready", ...stop }))),
  boards: boards.map((board, b) => ({ publishedAt: at(board.day), nodeIds: board.stops.map((_, s) => `${id}-${b}-${s}`) })),
  observations: [{ observationId: `${id}-o`, sourceId: "x", itemId: "i", observedAt: at(created, 13), prompt: "a", childResponse: "b", result: { correct: !wrong } }] }) as unknown as LearningCycleRecordV2;
const kinds = (events: ChartEvent[], cycles: LearningCycleRecordV2[], day: number) => watchLoop({ events, cycles, now: new Date(at(day)) }).stuck.map(row => row.kind);
const done: Stop = { state: "completed" };

describe("the daily check on the loop", () => {
  it("says nothing when the loop is running, or when she has simply not worked", () => {
    expect(kinds([], [], 20)).toEqual([]);
    expect(kinds([look(3, "h1", ["mix-up"])], [homework("h1", 3)], 20)).toEqual([]);
    const running = [look(3, "h1", ["mix-up"]), made(4), ...answered(5, "right_after", true)];
    expect(kinds(running, [homework("h1", 3, [{ day: 4, stops: [done] }, { day: 5, stops: [{ ...done, fixIt: { lessonId: "p1-1", set: "right_after" } }] }])], 6)).toEqual([]);
  });

  it("a new homework that was never looked back over", () => {
    const events = [look(3, "h1", [])], worked = [{ day: 9, stops: [done] }];
    expect(kinds(events, [homework("h1", 3), homework("h2", 9, worked)], 10)).toEqual(["no_look_back"]);
    // Not before the first retry could run, not for homework older than the feature, not with nothing wrong to look at.
    expect(kinds(events, [homework("h2", 9)], 10)).toEqual([]);
    expect(kinds(events, [homework("h0", 1, worked)], 10)).toEqual([]);
    expect(kinds(events, [homework("h2", 9, worked, false)], 10)).toEqual([]);
  });

  it("a listed problem nobody is treating although she keeps working", () => {
    const events = [look(3, "h1", ["mix-up"])];
    expect(kinds(events, [homework("h1", 3, [{ day: 3, stops: [done] }])], 10)).toEqual([]);
    expect(kinds(events, [homework("h1", 3, [{ day: 3, stops: [done] }, { day: 6, stops: [done] }])], 10)).toEqual(["untreated"]);
  });

  it("a lesson or later check that was due and left off her board", () => {
    const events = [look(3, "h1", ["mix-up"]), made(4), ...answered(5, "right_after", true)];
    const { stuck } = watchLoop({ events, now: new Date(at(9)), cycles: [homework("h1", 3, [{ day: 5, stops: [{ ...done, fixIt: { lessonId: "p1-1", set: "right_after" } }] }, { day: 8, stops: [done] }])] });
    expect(stuck).toMatchObject([{ kind: "left_off_board" }]);
    expect(stuck[0]!.text).toMatch(/mix-up/);
  });

  it("answers that never arrived although she finished the stop", () => {
    expect(kinds([look(3, "h1", ["mix-up"]), made(4)], [homework("h1", 3, [{ day: 5, stops: [{ ...done, fixIt: { lessonId: "p1-1", set: "right_after" } }] }])], 6)).toEqual(["answers_lost"]);
  });

  it("a check that has waited a week, and says whether it is her board or her turn", () => {
    const events = [look(3, "h1", ["mix-up"]), made(4)];
    const waiting = (boards: Parameters<typeof homework>[2]) => watchLoop({ events, now: new Date(at(12)), cycles: [homework("h1", 3, boards)] }).stuck;
    expect(waiting([])).toMatchObject([{ kind: "waiting", text: expect.stringMatching(/no new anything board/) }]);
    expect(waiting([{ day: 5, stops: [{ fixIt: { lessonId: "p1-1", set: "right_after" } }] }])).toMatchObject([{ kind: "waiting", text: expect.stringMatching(/not opened/) }]);
  });

  it("lessons that cannot be made, with the reason, and a problem that needs a person", () => {
    const once = [look(3, "h1", ["mix-up"]), notMade(4)];
    expect(kinds(once, [], 5)).toEqual([]);
    const twice = watchLoop({ events: [...once, notMade(5)], cycles: [], now: new Date(at(6)) }).stuck;
    expect(twice).toMatchObject([{ kind: "lesson_not_made", text: expect.stringMatching(/2 times.*credit balance/) }]);
    const three = [look(2, "h1", ["mix-up"]), ...[1, 2, 3].flatMap(n => [made(2 + n, n), ...answered(2 + n, "right_after", false, `p1-${n}`)])];
    expect(kinds(three, [], 7)).toEqual(["needs_a_person"]);
  });

  it("counts whether the teaching lasts, from her own answers", () => {
    const events = [look(3, "h1", ["mix-up", "other"]), made(4), ...answered(4, "right_after", true), ...answered(5, "next_day", true), ...answered(12, "week_later", true), made(13, 1, "p2"), ...answered(13, "right_after", false, "p2-1")];
    expect(watchLoop({ events, cycles: [], now: new Date(at(13)) }).score).toBe("2 lessons made: 1 taught it right after, 1 lasted a day, 1 lasted a week.");
  });

  it("tries a failed look-back again after her next stop, before the next lesson is chosen, and only once at a time", async () => {
    const order: string[] = [], cycle = homework("h2", 9, [{ day: 9, stops: [done] }]), events = [look(3, "h1", ["mix-up"])];
    let finish = () => {};
    const look2 = vi.fn(() => new Promise<void>(resolve => { order.push("look"); finish = resolve; })), make = vi.fn(async () => { order.push("make"); return undefined; });
    const run = () => afterStop({ childId: "c", cycle, cycles: () => [cycle], events: () => events, lookBack: look2, makeFixIt: make });
    const first = run(), second = run();
    await second; finish(); await first;
    expect(look2).toHaveBeenCalledTimes(1); expect(order).toEqual(["look", "make"]);
    // Nothing missing: straight to the lesson, no second look.
    await afterStop({ childId: "c", cycle: homework("h1", 3), cycles: () => [], events: () => events, lookBack: look2, makeFixIt: make });
    expect(look2).toHaveBeenCalledTimes(1);
  });

  it("tries the look again even when every miss is in her earlier homework", async () => {
    const look2 = vi.fn(async () => undefined), old = homework("h1", 3), fresh = homework("h2", 9, [{ day: 9, stops: [done] }], false);
    await afterStop({ childId: "c", cycle: fresh, cycles: () => [old, fresh], events: () => [look(3, "h1", [])], lookBack: look2, makeFixIt: async () => undefined });
    expect(look2).toHaveBeenCalledTimes(1);
  });

  it("never says all is well about records it could not read, and raises nothing for a profile that has none", () => {
    const lines = watchChildren(["well", "broken", "damaged", "empty"], id => {
      if (id === "broken") throw new Error("disk full");
      return id === "empty" ? undefined : { events: [], cycles: [], unreadable: id === "damaged" ? ["h9.json"] : [] };
    });
    expect(lines).toEqual(["WATCH well OK No lesson made yet.", "WATCH broken STUCK her records could not be read: disk full", "WATCH damaged STUCK No lesson made yet.",
      expect.stringMatching(/damaged - \[unreadable\].*h9\.json/), "WATCH empty NO RECORDS", "WATCH DONE read=2"]);
  });

  it("names no subject and no problem", () => {
    expect(fs.readFileSync(path.resolve("src/engine/loopWatch.ts"), "utf8")).not.toMatch(/["'`](spelling|math|reading)["'`]/);
  });
});
