import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import type { ChartEvent } from "../chart/eventTypes";
import { exportEvents } from "../chart/exportEvents";
import { recordFact } from "../chart/spelling/record";
import { watchLoop } from "./loopWatch";
import { ideas, patternLook, patternLookDue, patternProgress, patternQuestion, patternsForTeachers, type PatternReply } from "./patternLook";
import type { RecordAnswer } from "./recordQuery";

// Contract 88 (owner, 2026-12-25: "it really needs to look for patterns, and it needs to be measured"). A family member
// named a mistake that had come back for months. The lab missed it because every AI that could have seen it was busy
// making the next board: in a trial on real boards, looking for patterns lost to that job every time but one.
const answer = (id: string, day: string, subject: string, asked: string, wrote: string, right = false, help: RecordAnswer["help"] = "alone"): RecordAnswer =>
  ({ id, at: `${day}T20:00:00.000Z`, subject, homework: "hw", asked, wrote, mark: right ? "right" : "wrong", help });
const record = [answer("a1", "2026-10-02", "glyphs", "zib", "zid"), answer("a2", "2026-10-02", "counting", "3 of 4", "34"), answer("a3", "2026-11-03", "glyphs", "bon", "don"),
  answer("a4", "2026-11-20", "glyphs", "mup", "mup", true), answer("a5", "2026-12-01", "counting", "2 of 5", "25")];
const idea = (over: Partial<PatternReply["ideas"][number]> = {}): PatternReply["ideas"][number] => ({ same_as: "", kind: "not_yet", idea: "She copies the parts and skips what joins them", because: "It is in both subjects", others: "Common early on",
  subjects: ["glyphs", "counting"], refs: [1, 2, 3], sure: "likely", would_also: [{ asked: "1 of 3", would_write: "13" }], test: "Hide a new one in a game", change: "Let her say the joining part", ...over });
const reply = (over: Partial<PatternReply> = {}): PatternReply => ({ ideas: [idea()], earlier: [], for_parent: "She leaves out the joining part.", could_not_tell: "Who sat with her.", ...over });

let dir = "";
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-patterns-")); vi.stubEnv("SUNNY_CHART_DIR", dir); openChart("lab-child").close(); });
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(dir, { recursive: true, force: true }); });
const events = (): ChartEvent[] => { const db = openChart("lab-child", { readonly: true }); try { return exportEvents(db); } finally { db.close(); } };
const look = (day: string, over: Partial<Parameters<typeof patternLook>[0]> = {}) => patternLook({ childId: "lab-child", now: new Date(`${day}T22:00:00.000Z`), answers: record, cycles: [],
  ask: async () => ({ reply: reply(), model: "lab", costUsd: 0.4 }), ...over });

describe("once a week one tutor only looks for patterns", () => {
  it("reads every answer in every subject, right ones too, however old, and is given no hint of what to find", async () => {
    let asked = "";
    await look("2026-12-05", { ask: async question => { asked = question; return { reply: reply(), model: "lab" }; } });
    for (const text of ['"zib"', '"3 of 4"', '"mup"', "2026-10-02", "right"]) expect(asked).toContain(text);
    expect(asked).toMatch(/seeing the pattern nobody else sees/);
    const bare = patternQuestion({ childName: "this child", answers: [], tried: [], noticed: "", problems: "", earlier: [], budget: 1000 }).question;
    expect(bare).not.toMatch(/\bb and d\b|silent|rounding|estimat|reversal|spelling|math/i);
  });

  it("keeps each idea with the answers it points at, counted by code, and drops one that points at nothing", async () => {
    const made = await look("2026-12-05", { ask: async () => ({ reply: reply({ ideas: [idea(), idea({ idea: "No proof", refs: [99] })] }), model: "lab" }) });
    expect(made!.ideas).toHaveLength(1);
    expect(ideas(events())[0]).toMatchObject({ kind: "not_yet", tries: 3, questions: 3, days: 2, first: "2026-10-02", last: "2026-11-03", state: "untested" });
  });

  it("goes to whoever makes her next board or lesson, only in the subjects it touches, as a bet to test", async () => {
    await look("2026-12-05");
    const told = patternsForTeachers(events(), "counting");
    expect(told).toMatch(/skips what joins them.*would also.*1 of 3.*13.*Hide a new one in a game/s);
    expect(told).toMatch(/not proof/);
    expect(patternsForTeachers(events(), "maps")).toBe("");
  });

  it("asks next week whether each idea held, and believes only answers she gave since", async () => {
    await look("2026-12-05");
    let asked = "";
    const verdict = (refs: number[], on: string, extra: RecordAnswer[]) => look(on, { answers: [...record, ...extra], ask: async question => { asked = question; return { reply: reply({ ideas: [], earlier: [{ id: "I1", verdict: "broke", because: "She got new ones right", refs }] }), model: "lab" }; } });
    await verdict([1], "2026-12-13", []);
    expect(asked).toMatch(/I1.*skips what joins them/s);
    expect(ideas(events())[0]).toMatchObject({ state: "untested" });
    await verdict([6], "2026-12-21", [answer("a6", "2026-12-18", "counting", "1 of 3", "1/3", true)]);
    expect(ideas(events())[0]).toMatchObject({ state: "broke" });
    // An idea that turned out wrong is not taught: teachers are told it was wrong.
    expect(patternsForTeachers(events(), "counting")).toMatch(/turned out wrong/i);
    expect(patternsForTeachers(events(), "counting")).not.toMatch(/Let her say the joining part/);
    expect(patternProgress(events())).toMatchObject({ looks: 3, ideas: 1, held: 0, broke: 1, untested: 0 });
  });

  it("calls an idea learned only when she got it right alone on two later days", async () => {
    await look("2026-12-05");
    const later = [answer("a6", "2026-12-15", "counting", "1 of 3", "1/3", true), answer("a7", "2026-12-15", "counting", "2 of 3", "2/3", true), answer("a8", "2026-12-20", "counting", "4 of 5", "4/5", true)];
    const say = (on: string, refs: number[]) => look(on, { answers: [...record, ...later], ask: async () => ({ reply: reply({ ideas: [], earlier: [{ id: "I1", verdict: "learned", because: "Right now", refs }] }), model: "lab" }) });
    await say("2026-12-21", [6, 7]);
    expect(ideas(events())[0]!.state).toBe("untested");
    await say("2026-12-29", [6, 8]);
    expect(ideas(events())[0]!.state).toBe("learned");
  });

  it("tells teachers to build on what works for her", async () => {
    await look("2026-12-05", { ask: async () => ({ reply: reply({ ideas: [idea({ kind: "works", idea: "Saying it aloud first", refs: [4], change: "Say it aloud in every game" })] }), model: "lab" }) });
    expect(patternsForTeachers(events(), "counting")).toMatch(/Works for her.*Saying it aloud first.*Say it aloud in every game/s);
  });

  it("looks once a week, tries a failed look again another day, and never throws", async () => {
    const day = (value: string) => new Date(`${value}T22:00:00.000Z`);
    expect(patternLookDue(events(), day("2026-12-05"))).toBe(true);
    const ask = vi.fn(async () => { throw new Error("provider down"); });
    expect(await look("2026-12-05", { ask })).toBeUndefined();
    expect(await look("2026-12-05", { ask })).toBeUndefined();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(patternLookDue(events(), day("2026-12-06"))).toBe(true);
    await look("2026-12-06");
    expect(patternLookDue(events(), day("2026-12-12"))).toBe(false);
    expect(patternLookDue(events(), day("2026-12-13"))).toBe(true);
    const quiet = vi.fn(async () => ({ reply: reply(), model: "lab" }));
    await look("2026-12-20", { answers: [], ask: quiet });
    expect(quiet).not.toHaveBeenCalled();
  });

  it("is missed out loud: the daily check says when the weekly look stopped happening", async () => {
    await look("2026-12-05");
    const db = openChart("lab-child");
    recordFact(db, "session.started", { sessionId: "s1", childId: "lab-child", subject: null, homeworkId: null, companion: null, startedAt: "2026-12-17T20:00:00.000Z", gitCommit: null, host: null, userAgent: null, network: { interface: null, vpnLikely: null }, source: "live" }, { occurred_at: "2026-12-17T20:00:00.000Z" }); db.close();
    const at = (now: string) => watchLoop({ events: events(), cycles: [], now: new Date(now) }).stuck.map(row => row.kind);
    expect(at("2026-12-10T22:00:00.000Z")).not.toContain("no_pattern_look");
    expect(at("2026-12-17T22:00:00.000Z")).toContain("no_pattern_look");
  });

  it("says what was left out when her record is too long to show", () => {
    const { question } = patternQuestion({ childName: "this child", answers: record, tried: [], noticed: "", problems: "", earlier: [], budget: 60 });
    expect(question).toMatch(/\d+ older questions? not shown/);
  });
});
