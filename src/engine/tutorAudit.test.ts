import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordFact } from "../chart/spelling/record";
import { gameTrackRecord } from "./gameTrackRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";
import { auditMarks, type CalendarRow } from "./auditMarks";
import { sitDown } from "./tutorMind";
import { wordCalendar } from "./wordsDue";

// Contract 89 (owner, 2026-12-27): the tutor behind the door also audits the teaching. A person saw that a class had moved
// on from a skill a child never understood; nothing in Sunny asked whether what it taught had stuck, or said so to the
// builder of the next game. The log showed each game as finished, and no test asked for a mark that rests on later answers.
const CHILD = "lab-child";
type Row = [asked: string, wrote: string, right: boolean, day: string, help?: string];
const homework = (id: string, title: string, rows: Row[], game = "Kite Race") => ({ schemaVersion: 2, childId: CHILD, homeworkId: id, domain: "glyphs", createdAt: `${rows[0]![3]}T15:00:00.000Z`, assignment: { title, targets: [] },
  nodes: [{ nodeId: "n", title: game, role: "practice", state: "completed", implementationType: "generated-game", mechanic: "game", evidenceContract: { itemContracts: Object.fromEntries(rows.map(([asked]) => [asked, { id: asked, prompt: asked }])) } }], decisionHistory: [], boardInstances: [],
  observations: rows.map(([asked, wrote, correct, day, help = "unassisted"], i) => ({ observationId: `${id}-${i}`, sourceId: "activity:n", itemId: asked, prompt: asked, childResponse: wrote, constructLinks: [], result: { correct }, assistance: { status: help, scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt: `${day}T16:0${i}:00.000Z`, confounds: [] })) }) as unknown as LearningCycleRecordV2;
const FIRST = homework("hw1", "Turning glyphs", [["turn zib", "biz", false, "2026-10-02"], ["turn mup", "pum", true, "2026-10-02"]]);
const LATER = homework("hw2", "More glyphs", [["turn wug", "guw", true, "2026-10-09"], ["turn dax", "dax", false, "2026-10-09"], ["turn fep", "pef", true, "2026-10-09", "assisted"]], "Boat Day");
const CALENDAR: CalendarRow[] = [{ id: "review:naming", what: "naming glyphs, a review", dueOn: "2026-10-08" }, { id: "review:flips", what: "flips, a review", dueOn: "2026-11-01" }];

let root = "", logs: string[] = [];
beforeEach(() => {
  logs = []; root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-audit-"));
  for (const kind of ["log", "warn", "error"] as const) vi.spyOn(console, kind).mockImplementation((...line: unknown[]) => { logs.push(line.map(String).join(" ")); });
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts")); vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
  openChart(CHILD).close();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
const events = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db); } finally { db.close(); } };
const sit = (day = "2026-10-12", cycles = [FIRST, LATER], over = {}) => sitDown({ childId: CHILD, tutor: { subject: "glyphs" }, model: "lab", cycles, events: events(), child: () => ({}), calendar: () => CALENDAR, now: new Date(`${day}T21:00:00.000Z`), ...over });
const row = (over = {}) => ({ id: "hw1/n", mark: "repair", why: "Only one way of asking", change: "Ask it backwards too", answers: [{ day: "2026-10-09", asked: "turn dax", wrote: "dax" }], choice: "", ...over });
const audit = (rows: unknown[], day?: string) => sit(day).desk!.audit.run(null, { rows } as never) as unknown as { ok: boolean; result: { kept: string[]; refused: { id: string; why: string }[] } };

describe("what she sees", () => {
  it("lists what school and Sunny taught, how it went alone, whether it was tried alone again, and what is due", () => {
    const text = sit().desk!.text();
    expect(text).toMatch(/T4 \(game, from T3\) "Kite Race", last 2026-10-02, alone 1 of 2/);
    expect(text).toMatch(/T3 \(school\) "Turning glyphs"/);
    expect(text).toMatch(/review:naming .*due 2026-10-08/);
    expect(text).not.toMatch(/review:flips/); // not due: a calendar, not a nag
    expect(text).toMatch(/not marked yet/);
    expect(text).toMatch(/T4 .*it asked: "turn zib", "turn mup"/);
  });
  it("is told the calendar never decides for her", () => expect(sit().desk!.text()).toMatch(/calendar.*you decide/is));
});

describe("a mark rests on later answers", () => {
  it("is kept with the answers it points at, and reaches the builder of the next game", () => {
    expect(audit([row()]).result).toEqual({ kept: ["hw1/n"], refused: [] });
    expect(auditMarks(events()).get("hw1/n")).toMatchObject({ mark: "repair", change: "Ask it backwards too", right: 0, total: 1 });
    expect(gameTrackRecord(FIRST)[0]).toMatchObject({ outsideTutor: expect.stringMatching(/^repair: Only one way of asking.*0 of 1/) });
    expect(sit().desk!.text()).toMatch(/T4 .*your mark: repair/);
  });
  it("takes the short name on the list as well as the whole one", () => expect(audit([row({ id: "T4" })]).result.kept).toEqual(["hw1/n"]));
  it.each([
    ["no later answer", { answers: [] }],
    ["an answer from the day it was taught", { answers: [{ day: "2026-10-02", asked: "turn zib", wrote: "biz" }] }],
    ["an answer she had help with", { answers: [{ day: "2026-10-09", asked: "turn fep", wrote: "pef" }] }],
    ["an answer that is not in her record", { answers: [{ day: "2026-10-09", asked: "turn dax", wrote: "xad" }] }],
  ])("%s proves nothing: only watch can be said", (_name, over) => {
    expect(audit([row(over)]).result.refused).toHaveLength(1);
    expect(auditMarks(events()).size).toBe(0);
    expect(audit([row({ ...over, mark: "watch", answers: [] })]).result.kept).toEqual(["hw1/n"]);
  });
  it("refuses something that was never taught, and keeps the rest", () => {
    const { kept, refused } = audit([row({ id: "hw9/z" }), row()]).result;
    expect(kept).toEqual(["hw1/n"]); expect(refused.map(r => r.id)).toEqual(["hw9/z"]);
    expect(logs.join("\n")).toMatch(/\[tutor-audit\] \[row\] \[refused\]/);
  });
});

describe("her choice", () => {
  it("what she puts off stays, with her reason, and ages", () => {
    expect(audit([{ id: "review:naming", mark: "", why: "A test on turning comes first", change: "", answers: [], choice: "later" }]).result.kept).toEqual(["review:naming"]);
    expect(sit("2026-10-20").desk!.text()).toMatch(/review:naming .*put it off 8 days ago.*A test on turning comes first/);
  });
  it("cannot skip without a reason", () => expect(audit([{ id: "review:naming", mark: "", why: " ", change: "", answers: [], choice: "later" }]).result.refused).toHaveLength(1));
});

it("a lesson of Sunny's is on the list too", () => {
  const db = openChart(CHILD);
  try { recordFact(db, "fix_it.made", { lessonId: "glyphs:p:lesson-1", subject: "glyphs", problemId: "glyphs:p", attempt: 1, title: "Flip it", story: "s", picture: "p", cause: "c", approach: "a", why: "w", sources: [], model: "lab", costUsd: 0, steps: [["say", "x"]], questions: [{ id: "q", set: "right_after", kind: "cards", ask: "x", answer: "x" }] } as never, { occurred_at: "2026-10-05T20:00:00.000Z" });
    recordFact(db, "fix_it.answered", { lessonId: "glyphs:p:lesson-1", set: "right_after", questionId: "q", asked: "x", wrote: "x", correct: true }, { occurred_at: "2026-10-05T20:10:00.000Z" }); } finally { db.close(); }
  expect(sit().desk!.text()).toMatch(/T\d \(lesson\) "Flip it"/);
});

it.each([[true, "2026-10-05", "0 of 1"], [false, "2026-10-06", "none"]])("a skill taught behind the tutor's own door is on the list, its pick saved or not (%s)", (saved, day, since) => {
  const db = openChart(CHILD), door = { runId: "r2", setId: "s1", skill: "big-turns", reviewId: null, transfer: null };
  try { if (saved) recordFact(db, "tutor.skills_picked", { runId: "r2", taught: "big-turns", control: null, why: "w" }, { occurred_at: "2026-10-05T20:00:00.000Z" });
    recordFact(db, "tutor.practice_answer", { ...door, itemId: "1", prompt: "turn a big zib", response: "zib", correct: false }, { occurred_at: "2026-10-06T20:00:00.000Z" }); } finally { db.close(); }
  const desk = sitDown({ childId: CHILD, tutor: { subject: "math" }, model: "lab", cycles: [], events: events(), child: () => ({}), now: new Date("2026-10-12T21:00:00.000Z") }).desk!;
  expect(desk.text()).toMatch(new RegExp(`T1 \\(tutor's door\\) "big turns", last ${day}.*since: ${since}`));
  if (saved) expect(desk.audit.run(null, { rows: [row({ id: "T1", answers: [{ day: "2026-10-06", asked: "turn a big zib", wrote: "zib" }] })] } as never)).toMatchObject({ result: { kept: ["door:big-turns"] } });
});

it("words she once missed reach the calendar from the one spacing engine", () => {
  const word = { id: "a", at: "2026-10-02T16:00:00.000Z", asked: "brindle", wrote: "x", mark: "wrong", help: "alone", subject: "spelling", homework: "h" } as const, now = new Date("2026-10-12T21:00:00.000Z");
  expect(wordCalendar([word], "spelling", now)).toMatchObject([{ id: "word:brindle" }]); expect(wordCalendar([word], "math", now)).toEqual([]);
});
