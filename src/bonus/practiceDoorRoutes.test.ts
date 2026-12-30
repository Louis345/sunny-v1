import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordFact } from "../chart/spelling/record";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { speechFileName } from "../server/narratorSpeech";
import { bonusDir, appendBonusEvent, readBonusEvents, readBonusState, writeBonusState } from "./bonusStore";
import type { BonusState } from "./bonusPhase";
import { lessonEvidence } from "./lessonWatch";
import { everyAnswer } from "../engine/recordQuery";

/** Contract 85 at the routes: a subject's own tutor door, from the waiting lesson to the prize. The child and the words are invented. */
const WORDS = Array.from("abcdefghijklmnopqrstuvwxyz").slice(0, 12).map((letter) => `bl${letter}rn`);
let root = "", clock = new Date("2027-01-10T20:00:00.000Z"), stop: () => void = () => {};
const speak = vi.fn(async () => Buffer.from("new")), grantPrize = vi.fn(), nextLesson = vi.fn(async () => undefined);
const lesson = { lessonId: "p:lesson-1", subject: "spelling", problemId: "p", attempt: 1, title: "The Lab Bed", story: "s", picture: "x", cause: "c", approach: "a", why: "w", sources: [], model: "m", costUsd: 1, steps: [["say", "Look here."], ["askWord", "dab", ""]],
  questions: ["dib", "bod"].map((word, i) => ({ id: `q${i}`, set: "right_after" as const, kind: "word" as const, ask: "", word, answer: word })) };
/** Every test here starts after her opening check, except the ones about it. */
const checked = () => appendBonusEvent("lab", { type: "door_check_done", skill: "spelling", at: "2026-12-30T20:00:00.000Z" }, root);
beforeEach(() => {
  process.env.SUNNY_FAMILY_TIME_ZONE = "America/New_York"; clock = new Date("2027-01-10T20:00:00.000Z"); grantPrize.mockClear(); speak.mockClear(); nextLesson.mockClear();
  root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sunny-door-")), "src", "context"); fs.mkdirSync(root, { recursive: true }); vi.stubEnv("SUNNY_CHART_DIR", fs.mkdtempSync(path.join(os.tmpdir(), "sunny-door-chart-")));
  openChart("lab").close();
  writeBonusState({ childId: "lab", cycle: null, plan: null, checks: [], bonuses: [] } as BonusState, root); checked();
  const app = express(); app.use(express.json());
  registerBonusRoutes(app, { contextRoot: root, env: { SUNNY_BONUS_NODE: "lab" }, now: () => clock, loadChart: () => ({}), deliver: vi.fn(), speak, grantPrize, prizeReady: () => true, nextLesson } as unknown as BonusRouteDeps);
  const server = app.listen(0); stop = () => server.close(); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/lab/door/spelling`;
});
afterEach(() => { stop(); vi.unstubAllEnvs(); fs.rmSync(path.resolve(root, "..", ".."), { recursive: true, force: true }); });
let base = "";
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const view = async () => await (await fetch(base)).json() as Json;
const page = async (id: string) => await (await fetch(`${base}/lesson/${id}`)).text();
const post = async (route: string, body: unknown) => { const res = await fetch(`${base}/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as Json }; };
const fact = (...args: [Parameters<typeof recordFact>[1], unknown, string]) => { const db = openChart("lab"); recordFact(db, args[0], args[1] as never, { occurred_at: args[2] }); db.close(); };
const missed = (words: string[], at: string) => { for (const word of words) appendBonusEvent("lab", { type: "practice_set_answer", skill: "spelling", setId: "old", itemId: word, prompt: word, response: "zz", correct: false, at }, root); };

describe("the spelling tutor door", () => {
  it("is not there for a child with nothing to practise", async () => { expect(await view()).toEqual({ enabled: false }); });

  it("opens the waiting lesson, saves her new answers, fills her star by the ones she got right, and sleeps", async () => {
    fact("fix_it.made", lesson, "2027-01-10T12:00:00.000Z");
    const seen = await view();
    expect(seen).toMatchObject({ enabled: true, everyVisit: true, door: { state: "glowing" }, prize: { id: "game:sea-battle" }, meter: { filled: 0, total: 5 }, readyLesson: { kind: "classroom" } });
    const id = seen.readyLesson.bonusId as string, html = await page(id);
    expect(html).toContain('"door":true'); expect(html).toContain("dib"); expect(html).toContain("Look here.");
    expect((await post("check", { visitId: id, id: "q0", wrote: "dib" })).status).toBe(200);
    // She left: the lesson opens again without the question she answered.
    const again = await page(id); expect(again).not.toContain('"word":"dib"');
    // Her new questions had begun, so the teaching is not played again and her old place in it is not used.
    await post("place", { bonusId: id, state: { step: 2 } }); const back = await page(id); expect(back).not.toContain("Look here."); expect(back).not.toContain('{"step":2}');
    await post("check", { visitId: id, id: "q1", wrote: "dod" });
    expect((await post("finish", { bonusId: id })).body).toMatchObject({ before: { filled: 0 }, meter: { filled: 0, part: 0.5, total: 5 } });
    const db = openChart("lab"); expect(exportEvents(db).filter((row) => row.type === "fix_it.answered").map((row) => row.payload.correct)).toEqual([true, false]); db.close();
    expect((await view()).door.state).toBe("sleeping");
    clock = new Date("2027-01-11T20:00:00.000Z"); // the word she missed is asked again the next day
    const next = await view(); expect(next.door.state).toBe("glowing"); expect(await page(next.readyLesson.bonusId)).toContain('["practice",{"id":"bod","word":"bod"}]');
  });

  it("brings back missed words, counts only her first try, and refuses a word it did not ask", async () => {
    missed(WORDS.slice(0, 3), "2027-01-09T20:00:00.000Z");
    const id = (await view()).readyLesson.bonusId as string; await page(id);
    expect((await post("check", { visitId: id, id: WORDS[0], wrote: ` ${WORDS[0]!.toUpperCase()} ` })).body).toMatchObject({ saved: true });
    expect((await post("check", { visitId: id, id: WORDS[0], wrote: "zz" })).body).toMatchObject({ saved: false });
    expect((await post("check", { visitId: id, id: "other", wrote: "zz" })).status).toBe(404);
    expect(readBonusEvents("lab", root).filter((row) => row.setId === id)).toMatchObject([{ prompt: WORDS[0], correct: true, skill: "spelling" }]);
    expect((await view()).meter.part).toBe(0.14);
  });

  // 2026-12-24: a child finished a lesson and its test, asked for her test, and left the words after it three times.
  // The test was drawn as more lesson, and nothing recorded that she left. Every test here asked whether steps play, never what she sees.
  it("draws the test as the tutor's test sheet, ends on it, and shows how each one went", async () => {
    fact("fix_it.made", lesson, "2027-01-10T12:00:00.000Z");
    const id = (await view()).readyLesson.bonusId as string, steps = async () => JSON.parse(/id="classroom-lesson">(.*?)<\/script>/s.exec(await page(id))![1]!).steps as unknown[][];
    const played = await steps(), sheet = played.findIndex((row) => row[0] === "sheet");
    expect(played[sheet]).toEqual(["sheet", "test", 0]); expect(played.findIndex((row) => row[0] === "check")).toBeGreaterThan(sheet); expect(played.at(-1)![0]).toBe("check");
    await post("check", { visitId: id, id: "q0", wrote: "dib" });
    expect(await steps()).toContainEqual(["sheet", "test", 1]);
    await post("check", { visitId: id, id: "q1", wrote: "dod" });
    expect((await post("finish", { bonusId: id })).body.sheet).toEqual([{ prompt: "dib", response: "dib", correct: true }, { prompt: "bod", response: "dod", correct: false }]);
  });

  it("draws words that come back as the practice sheet, with no score sheet after, and says on the door what is behind it", async () => {
    missed(WORDS.slice(0, 3), "2027-01-09T20:00:00.000Z");
    const seen = await view(), id = seen.readyLesson.bonusId as string; expect(seen.visit).toBe("words");
    expect(await page(id)).toContain('"steps":[["sheet","practice",0],["practice"');
    await post("check", { visitId: id, id: WORDS[0], wrote: "zz" });
    expect(await page(id)).toContain('["sheet","practice",1]');
    expect((await post("finish", { bonusId: id })).body.sheet).toBeUndefined();
  });

  it("records that she left, how soon and with how many answers, and tells the observer", async () => {
    expect((await post("left", { bonusId: "spelling-words-1", seconds: 9, answers: 0 })).status).toBe(200);
    expect(readBonusEvents("lab", root).at(-1)).toMatchObject({ type: "bonus_left", bonusId: "spelling-words-1", seconds: 9, answers: 0 });
    expect(lessonEvidence("lab", { from: "2027-01-10T00:00:00.000Z", to: "2027-01-11T00:00:00.000Z" }, root).rows.map((row) => row.text)).toEqual(["left tutor lesson spelling-words-1 after 9 s with no answers"]);
    expect((await fetch(`${base.replace("/door/spelling", "")}/left`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bonusId: "b1", seconds: 30, answers: 2 }) })).status).toBe(200);
    expect(readBonusEvents("lab", root).at(-1)).toMatchObject({ type: "bonus_left", bonusId: "b1", answers: 2 });
  });

  // 2026-12-24: a child left a lesson in the silence before its first line. The line was already recorded when the lesson was
  // made, but the door asked for it again. The log showed a line being recorded, not that it was a second time.
  it("speaks a lesson's line from the recording made with the lesson, and never pays for it twice", async () => {
    const dir = path.join(bonusDir("lab", root), "..", "fix-it", "voice"); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `fix-it-${speechFileName("Look here.")}`), "ready");
    const say = async (text: string) => await (await fetch(`${base.replace("/door/spelling", "")}/say`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) })).text();
    expect(await say("Look here.")).toBe("ready"); expect(speak).not.toHaveBeenCalled();
    expect(await say("Another line.")).toBe("new"); expect(speak).toHaveBeenCalledTimes(1);
  });

  // Owner, 2026-12-24: "if she clicks it, she can play, but only when the light lights up" is there a star to earn.
  it("keeps the light off once today's star is lit, and a tap plays her last lesson again for no star and no mark", async () => {
    fact("fix_it.made", lesson, "2027-01-10T12:00:00.000Z"); missed(WORDS.slice(0, 3), "2027-01-01T20:00:00.000Z");
    const id = (await view()).readyLesson.bonusId as string; await page(id);
    await post("check", { visitId: id, id: "q0", wrote: "dib" }); await post("check", { visitId: id, id: "q1", wrote: "bod" });
    expect((await post("finish", { bonusId: id })).body.meter).toMatchObject({ filled: 1 });
    const seen = await view(), again = seen.readyLesson.bonusId as string;
    expect(seen).toMatchObject({ again: true, door: { state: "sleeping", nextAt: expect.any(String) }, meter: { filled: 1 } }); expect(seen.visit).toBeUndefined();
    const html = await page(again); expect(html).toContain("Look here."); expect(html).not.toContain('"dib"');
    const before = readBonusEvents("lab", root).length;
    expect(await post("place", { bonusId: again, state: { step: 1 } })).toMatchObject({ status: 200, body: { saved: false } });
    expect(await post("check", { visitId: again, id: "q0", wrote: "zz" })).toMatchObject({ status: 200, body: { saved: false } });
    expect(readBonusEvents("lab", root)).toHaveLength(before);
    clock = new Date("2027-01-11T20:00:00.000Z"); expect((await view()).door.state).toBe("glowing"); expect((await view()).again).toBeUndefined();
  });

  // 2026-12-27: homework words older than 62 days dropped out of the door, so nothing could be shown to last. No log said so.
  it("never forgets a word she missed on a board, however long ago", async () => {
    const dir = path.join(root, "lab", "homework", "cycles"); fs.mkdirSync(dir, { recursive: true });
    const old = { schemaVersion: 2, revision: 1, childId: "lab", homeworkId: "hw-old", domain: "spelling", createdAt: "2026-06-01T15:00:00.000Z", updatedAt: "2026-06-01T15:00:00.000Z", assignment: { title: "t", targets: [], contentFingerprint: "f" },
      evidenceSources: [], academicPredictions: [], assumptions: [], predictionEvaluations: [], nodes: [{ nodeId: "n", title: "Stop", role: "baseline", state: "completed", evidenceIds: [], artwork: {}, evidenceContract: { itemContracts: { i1: { id: "i1", prompt: "blorn" } } } }],
      observations: [{ observationId: "o1", sourceId: "activity:hw-old:n", itemId: "i1", childResponse: "blern", constructLinks: [], result: { correct: false }, assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "practice", observedAt: "2026-06-01T15:00:00.000Z", confounds: [] }] };
    fs.writeFileSync(path.join(dir, "hw-old.json"), JSON.stringify(old));
    const id = (await view()).readyLesson?.bonusId as string; expect(await page(id)).toContain('"blorn"');
  });

  it("with no lesson yet, a tap with the light off plays her last words again, and they prove nothing", async () => {
    missed(WORDS.slice(0, 7), "2027-01-01T20:00:00.000Z");
    const id = (await view()).readyLesson.bonusId as string; await page(id);
    for (const word of WORDS.slice(0, 7)) await post("check", { visitId: id, id: word, wrote: word });
    const seen = await view(), before = readBonusEvents("lab", root).length; expect(seen).toMatchObject({ again: true, meter: { filled: 1 } });
    expect(await page(seen.readyLesson.bonusId)).toContain(`["practice",{"id":"${WORDS[0]}"`);
    expect((await post("check", { visitId: seen.readyLesson.bonusId, id: WORDS[0], wrote: "zz" })).body).toMatchObject({ saved: false });
    expect(readBonusEvents("lab", root)).toHaveLength(before);
  });

  const fillMeter = () => { for (let i = 0; i < 35; i++) appendBonusEvent("lab", { type: "practice_set_answer", skill: "spelling", setId: "s", itemId: `w${i}`, prompt: "glorp", response: "glorp", correct: true, at: `2027-01-0${5 + Math.floor(i / 7)}T20:00:00.000Z` }, root); };
  it("wins its own prize only by passing the challenge, and says so once", async () => {
    missed(WORDS, "2027-01-01T20:00:00.000Z"); fillMeter();
    const seen = await view(); expect(seen).toMatchObject({ challenge: true, meter: { filled: 5 } });
    const id = seen.readyLesson.bonusId as string, html = await page(id), asked = WORDS.filter((word) => html.includes(`"word":"${word}"`));
    expect(asked).toHaveLength(10); expect(html).not.toContain('["practice"'); expect(grantPrize).not.toHaveBeenCalled();
    for (const [i, word] of asked.entries()) await post("check", { visitId: id, id: word, wrote: i < 2 ? "zz" : word });
    expect((await post("finish", { bonusId: id })).body).toMatchObject({ outcome: "passed", unlocked: true, prize: { id: "game:sea-battle" }, sheet: expect.arrayContaining([{ prompt: asked[0], response: "zz", correct: false }]) });
    expect((await post("finish", { bonusId: id })).body).toMatchObject({ outcome: "passed", unlocked: false });
    expect(grantPrize.mock.calls).toEqual([["lab", "game:sea-battle"]]); expect(readBonusState("lab", root).prizes).toHaveProperty(["game:sea-battle"]);
    expect(await view()).toMatchObject({ meter: { filled: 0, unlocked: false }, prize: { id: "game:air-hockey" } });
  });

  it("starts the stars again after a challenge she does not pass", async () => {
    missed(WORDS, "2027-01-01T20:00:00.000Z"); fillMeter();
    const id = (await view()).readyLesson.bonusId as string, html = await page(id);
    for (const word of WORDS.filter((word) => html.includes(`"word":"${word}"`))) await post("check", { visitId: id, id: word, wrote: "zz" });
    expect((await post("finish", { bonusId: id })).body).toMatchObject({ outcome: "not-yet", unlocked: false, meter: { filled: 0 } });
    expect(grantPrize).not.toHaveBeenCalled();
  });

  it("never promises the prize her other tutor door plays for", async () => {
    missed(WORDS, "2027-01-01T20:00:00.000Z");
    const won = { grantedAt: "x", ceremonyAt: "x" };
    writeBonusState({ ...readBonusState("lab", root), prizes: { "game:chess": won } }, root);
    expect(await view()).toMatchObject({ prize: { id: "game:air-hockey" } });
    writeBonusState({ ...readBonusState("lab", root), prizes: { "game:chess": won, "game:sea-battle": won }, doorPrizes: undefined }, root);
    expect(await view()).toMatchObject({ prize: { id: "game:space-invaders-3d" } });
    writeBonusState({ ...readBonusState("lab", root), prizes: { "game:chess": won, "game:sea-battle": won, "game:space-invaders-3d": won }, doorPrizes: undefined }, root);
    expect(await view()).toEqual({ enabled: false });
  });

  // Contract 90 (owner, 2026-12-28): spelling starts with a check, as math does. The doors were judged for weeks with no score from before the teaching.
  describe("the opening check", () => {
    const answerAll = async (right: (word: string) => boolean) => {
      const id = (await view()).readyLesson.bonusId as string, html = await page(id), steps = (JSON.parse(/id="classroom-lesson">(.*?)<\/script>/s.exec(html)![1]!).steps as [string, Json][]).filter((row) => row[0] === "check").map((row) => row[1]);
      const skipped = new Set<string>(); let asked = 0;
      for (const step of steps) { if (skipped.has(step.id)) continue; asked++; const out = await post("check", { visitId: id, id: step.id, wrote: right(step.word) ? step.word : "zz" }); expect(out.body.correct).toBeUndefined(); for (const gone of out.body.skip ?? []) skipped.add(gone); }
      return { id, asked, steps };
    };
    beforeEach(() => { fs.rmSync(bonusDir("lab", root), { recursive: true, force: true }); writeBonusState({ childId: "lab", cycle: null, plan: null, checks: [], bonuses: [] } as BonusState, root); });

    it("comes before the waiting lesson, once, and tells her nothing about right or wrong", async () => {
      fact("fix_it.made", lesson, "2027-01-10T12:00:00.000Z");
      const seen = await view(); expect(seen).toMatchObject({ visit: "check", door: { state: "glowing" } });
      const { id, asked, steps } = await answerAll(() => false);
      expect(asked).toBe(7); expect(steps.length).toBe(20);
      const end = (await post("finish", { bonusId: id })).body; expect(end.sheet).toBeUndefined(); expect(end.outcome).toBeUndefined(); expect(end.meter.filled).toBe(0);
      expect((await view()).visit).toBe("lesson");
    });

    it("goes on where she left, on a later day too, with the same words", async () => {
      missed(WORDS.slice(0, 3), "2027-01-01T20:00:00.000Z");
      const id = (await view()).readyLesson.bonusId as string, first = JSON.parse(/id="classroom-lesson">(.*?)<\/script>/s.exec(await page(id))![1]!).steps.filter((row: unknown[]) => row[0] === "check").map((row: Json[]) => row[1]!.id) as string[];
      await post("check", { visitId: id, id: first[0], wrote: "zz" });
      clock = new Date("2027-01-12T20:00:00.000Z");
      expect((await view()).readyLesson.bonusId).toBe(id);
      const again = JSON.parse(/id="classroom-lesson">(.*?)<\/script>/s.exec(await page(id))![1]!).steps as [string, Json, number?][];
      expect(again).toContainEqual(["sheet", "test", 1]); expect(again.filter((row) => row[0] === "check").map((row) => row[1].id)).toEqual(first.slice(1));
    });

    it("keeps reading apart from spelling, and each answer in her record", async () => {
      missed(WORDS.slice(0, 3), "2027-01-01T20:00:00.000Z");
      await answerAll(() => true);
      const rows = readBonusEvents("lab", root).filter((row) => row.type === "practice_set_answer" && row.setId === "spelling-opening-check");
      expect(rows).toHaveLength(20); expect(new Set(rows.map((row) => row.skill))).toEqual(new Set(["spelling", "reading"]));
      const db = openChart("lab"), kept = everyAnswer([], exportEvents(db), new Date("2027-02-01T00:00:00.000Z")).filter((row) => row.homework === "opening check"); db.close();
      expect(kept).toHaveLength(20); expect(kept.filter((row) => row.subject === "reading").length).toBeGreaterThanOrEqual(3); expect(kept.some((row) => row.subject === "math")).toBe(false);
    });
  });
});
