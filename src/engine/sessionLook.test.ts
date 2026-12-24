import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordFact } from "../chart/spelling/record";
import { watchLoop } from "./loopWatch";
import { lookAtSession, lookProgress, lookQuestion, noticedForTeachers, notices, registerLookHelper, sessionsNotLooked, type LookReply } from "./sessionLook";

// Contract 84 (owner, 2026-12-23: "if I notice these issues, it should have"). A child told the room that a lesson
// confused her, missed the same kind of step again and again, and lost her place when she left. Every signal was in
// Sunny's own log. The lab missed it because every AI had one narrow job and none was asked how the session went.
const reply = (over: Partial<LookReply> = {}): LookReply => ({ feeling: "frustrated", feeling_why: "She said it went too fast.", notices: [
  { same_as: "", what: "The new words went by too fast", quote: "the page talks too fast", rows: [2, 4], sure: "sure", who: "teaching", subject: "counting", change: "Drop the new words", expect: "First tries right on the same step" },
  { same_as: "", what: "Her place was lost when she left", quote: "", rows: [], sure: "sure", who: "app", subject: "", change: "Keep her place", expect: "" }],
  earlier: [], helped_rows: [5], lesson: "change", for_parent: "She got stuck on the words, not the maths.", could_not_tell: "Who spoke.", ...over });

const began = (db: ReturnType<typeof openChart>, sessionId: string, startedAt: string) => recordFact(db, "session.started", { sessionId, childId: "lab-child", subject: null, homeworkId: null, companion: null, startedAt, gitCommit: null, host: null, userAgent: null, network: { interface: null, vpnLikely: null }, source: "live" }, { occurred_at: startedAt });
let dir = "", unregister = () => {};
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-look-")); vi.stubEnv("SUNNY_CHART_DIR", dir);
  const db = openChart("lab-child"); began(db, "s1", "2026-12-10T20:00:00.000Z"); db.close(); });
afterEach(() => { unregister(); unregister = () => {}; vi.unstubAllEnvs(); fs.rmSync(dir, { recursive: true, force: true }); });

const lab = (acts: unknown[] = []) => registerLookHelper({ name: "lab", evidence: () => ({ rows: [
  { at: "2026-12-10T20:01:00.000Z", text: 'answered "3 + 4" -> "7" right', answer: { id: "a1", right: true } }, { at: "2026-12-10T20:03:00.000Z", text: 'answered "cover" -> not saved, wrong', answer: { id: "a2", right: false } },
  { at: "2026-12-10T20:04:00.000Z", text: 'answered "5 + 5" -> "10" right', answer: { id: "a3", right: true } }], given: ["THE LESSON PAGE"], openLesson: "Lab lesson" }), act: async (_child, look) => { acts.push(look); } });
const heard = [{ at: "2026-12-10T20:02:00.000Z", text: "The page talks too fast for me." }];
const events = () => { const db = openChart("lab-child", { readonly: true }); try { return exportEvents(db); } finally { db.close(); } };
const run = (over: Partial<Parameters<typeof lookAtSession>[0]> = {}) => lookAtSession({ childId: "lab-child", sessionId: "s1", heard, now: new Date("2026-12-10T20:10:00.000Z"), cycles: [], fault: () => {}, ask: async () => ({ reply: reply(), model: "lab", costUsd: 0.1 }), ...over });

describe("one AI watches the whole session", () => {
  it("is shown everything in order, what she was given and how long each step took, and asked an open question", async () => {
    unregister = lab(); let asked = "";
    await run({ ask: async question => { asked = question; return { reply: reply(), model: "lab" }; } });
    expect(asked.indexOf("The page talks too fast")).toBeGreaterThan(asked.indexOf('"3 + 4"'));
    expect(asked).toMatch(/\+60 s/); expect(asked).toMatch(/THE LESSON PAGE/); expect(asked).toMatch(/What do you notice, and what would you do differently/);
    // No hint of what to look for: the signals are hers, the reading is the AI's.
    expect(lookQuestion({ rows: [], given: [], earlier: [], subjects: [] })).not.toMatch(/bread|rounding|spelling|too long/i);
  });

  it("writes the look, gives teachers what to change, files the software fault, and lets the lesson's owner act", async () => {
    const acts: unknown[] = [], faults: unknown[] = []; unregister = lab(acts);
    const look = await run({ fault: row => { faults.push(row); } });
    expect(look).toMatchObject({ feeling: "frustrated", lesson: "change", answers: 3, right: 2, alone: 2, aloneRight: 1 });
    expect(noticedForTeachers(events(), "counting")).toMatch(/new words went by too fast.*Do differently: Drop the new words/s);
    expect(noticedForTeachers(events(), "counting")).not.toMatch(/place was lost/);
    expect(faults).toMatchObject([{ what: "Her place was lost when she left" }]);
    expect(acts).toMatchObject([{ lesson: "change", why: expect.stringContaining("Drop the new words") }]);
  });

  it("keeps only words that were really heard", async () => {
    unregister = lab();
    await run({ ask: async () => ({ reply: reply({ notices: [{ ...reply().notices[0]!, quote: "I hate this game" }] }), model: "lab" }) });
    expect(notices(events())[0]).toMatchObject({ quote: "", seen: 1 });
  });

  it("asks next time whether its own change helped, and never repeats one that did not", async () => {
    unregister = lab(); await run();
    const db = openChart("lab-child"); began(db, "s2", "2026-12-11T20:00:00.000Z"); db.close();
    let asked = "";
    await run({ sessionId: "s2", now: new Date("2026-12-11T20:10:00.000Z"), ask: async question => { asked = question; return { reply: reply({ notices: [{ ...reply().notices[0]!, same_as: "N1", change: "Use a picture" }], earlier: [{ id: "N1", verdict: "did_not_help", because: "She missed it again" }] }), model: "lab" }; } });
    expect(asked).toMatch(/N1.*Drop the new words/s);
    const [first] = notices(events());
    expect(first).toMatchObject({ seen: 2, change: "Use a picture", failed: ["Drop the new words"] });
    expect(noticedForTeachers(events(), "counting")).toMatch(/Already tried and did not help: Drop the new words/);
  });

  it("looks once per session, never at a session where nothing happened, and records a failure", async () => {
    const ask = vi.fn(async () => ({ reply: reply(), model: "lab" }));
    expect(await run({ ask, heard: [] })).toBeUndefined(); expect(ask).not.toHaveBeenCalled();
    unregister = lab(); await run({ ask }); await run({ ask }); expect(ask).toHaveBeenCalledTimes(1);
    const db = openChart("lab-child"); began(db, "s3", "2026-12-10T20:00:00.000Z"); db.close();
    expect(await run({ sessionId: "s3", ask: async () => { throw new Error("provider down"); } })).toBeUndefined();
    expect(events().find(row => row.type === "session_look.failed")).toMatchObject({ payload: { sessionId: "s3", reason: "provider down" } });
  });

  it("counts for the owner: what was watched, how she felt, what helped, and faults", async () => {
    unregister = lab(); await run();
    expect(lookProgress(events(), "2026-12-01")).toMatchObject({ sessions: 1, looks: 1, frustrated: 1, changes: 1, helped: 0, didNotHelp: 0, faults: ["Her place was lost when she left"] });
  });

  it("tells the daily check when nobody managed to look at a session she worked in", async () => {
    unregister = lab(); await run({ ask: async () => { throw new Error("provider down"); } });
    expect(sessionsNotLooked(events())).toEqual(["s1"]);
    expect(watchLoop({ events: events(), cycles: [], now: new Date("2026-12-11T12:00:00.000Z") }).stuck).toMatchObject([{ kind: "not_watched", text: expect.stringContaining("provider down") }]);
  });

  it("names no subject, no child and no problem", () => {
    expect(fs.readFileSync(path.resolve("src/engine/sessionLook.ts"), "utf8")).not.toMatch(/["'`](spelling|math|reading)["'`]|bread|rounding/);
  });
});
