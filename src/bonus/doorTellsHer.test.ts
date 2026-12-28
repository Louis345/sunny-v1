import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { recordFact } from "../chart/spelling/record";
import { setCompanionSpeechMuted } from "../server/companionItemHelp";
import { noteScreenMoment } from "../server/screenReport";
import { bonusBoardEventText, handleBonusGameEvent } from "./bonusCompanion";
import type { BonusState } from "./bonusPhase";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { appendBonusEvent, readBonusEvents, readBonusState, writeBonusState } from "./bonusStore";
import { BAR_RIGHT, MAKING_LIMIT_MS } from "./doorStars";
import { REVIEW_WAIT_MS } from "./lessonWatch";

/**
 * Contract 91: a tutor door says where she is and what comes next. A child did a round, got most of it wrong, and the door
 * stayed lit: nothing told her how she did or how far her star was, and it offered the same skill again while a lesson on it
 * was being made. A person beside her saw it. The log had every fact and called none of them wrong; the lab checked that a
 * lesson is asked for, never what the door offers meanwhile. The child here is invented.
 */
const START = "2027-01-10T20:00:00.000Z", TOMORROW = "2027-01-11T20:00:00.000Z";
const page = '<html><script>parent.postMessage({ type: "bonus_say", id: 1, text: "Hi" }, "*"); parent.postMessage({ type: "bonus_answer", correct: true, prompt: "1", response: "1" }, "*"); parent.postMessage({ type: "bonus_complete", right: 1, total: 1 }, "*");</script></html>';
const usage = { inputTokens: 1, outputTokens: 1 };
const delivered = () => ({ plan: { plannedBonuses: 1, spacingDays: [0] }, bet: { plan: "p", why: "w", expectedScore: 7 }, lessonHtml: page, usage });
const planDone = (): BonusState => ({
  childId: "lab", skills: { taught: "rounding", why: "w", pickedAt: "2027-01-01T15:00:00.000Z" },
  checks: [{ skill: "rounding", checkpoint: "day0", right: 5, total: 10, takenAt: "2027-01-07T15:00:00.000Z", answers: [] }],
  cycle: { childId: "lab", taughtSkill: "rounding", plannedBonuses: 1, prizeId: "game:chess", startedAt: "2027-01-08T15:00:00.000Z", finished: [{ bonusId: "b1", finishedAt: "2027-01-08T16:00:00.000Z", score: { right: 3, total: 5 } }] },
  plan: { plannedBonuses: 1, spacingDays: [0], why: "w", expectedScore: 7, decidedAt: "2027-01-08T15:00:00.000Z" },
  bonuses: [{ bonusId: "b1", builtAt: "2027-01-08T15:00:00.000Z", startedAt: "2027-01-08T15:00:00.000Z", finishedAt: "2027-01-08T16:00:00.000Z", costUsd: 1 }],
});
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let root = "", base = "", clock = new Date(START), stop: () => void = () => {}, making: number | undefined, finishLesson: (made: unknown) => void, failLesson: (error: Error) => void, logs: string[] = [];
const deliver = vi.fn();
function open(more: Partial<BonusRouteDeps> = {}) {
  const app = express(); app.use(express.json());
  registerBonusRoutes(app, { contextRoot: root, env: { SUNNY_BONUS_NODE: "lab" }, now: () => clock, loadChart: () => ({}), deliver, grantPrize: vi.fn(), prizeReady: () => true, lessonBeingMade: () => making, ...more } as unknown as BonusRouteDeps);
  const server = app.listen(0); stop = () => server.close(); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/lab`;
}
beforeEach(() => {
  clock = new Date(START); making = undefined; logs = []; deliver.mockReset(); deliver.mockImplementation(() => new Promise((done, fail) => { finishLesson = done; failLesson = fail; }));
  for (const kind of ["log", "warn", "error"] as const) vi.spyOn(console, kind).mockImplementation((...row: unknown[]) => { logs.push(row.map(String).join(" ")); });
  vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "America/New_York"); vi.stubEnv("SUNNY_CHART_DIR", fs.mkdtempSync(path.join(os.tmpdir(), "sunny-tells-chart-")));
  root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sunny-tells-")), "src", "context"); fs.mkdirSync(root, { recursive: true });
  openChart("lab").close(); writeBonusState(planDone(), root); open();
});
afterEach(() => { stop(); vi.restoreAllMocks(); vi.unstubAllEnvs(); fs.rmSync(path.resolve(root, "..", ".."), { recursive: true, force: true }); });
const view = async (door = "") => await (await fetch(`${base}${door}`)).json() as Json;
const post = async (route: string, body: unknown = {}) => { const res = await fetch(`${base}/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as Json }; };
const settle = () => vi.waitFor(() => expect(logs.some((row) => /\[(ready|not-ready)\]/.test(row))).toBe(true));
const started = () => readBonusEvents("lab", root).filter((row) => row.type === "practice_set_started").map((row) => row.lessonBeingMade);
/** One round of ten with this many right; the misses first. */
async function round(right: number): Promise<Json> {
  const opened = await post("set"); expect(opened.status).toBe(200);
  let set = opened.body.set, last: Json = {};
  for (let i = 0; i < 10; i++) {
    const now = readBonusState("lab", root).practice!.open!, answer = i >= 10 - right ? String(now.items[now.answers.length]!.answer) : "999999";
    last = (await post("set/answer", { setId: set.setId, itemId: set.item.id, response: answer })).body; set = last.set;
  }
  return last;
}

describe("she can see how far today's star is", () => {
  it("one spot for each right answer the star takes, and what she earned earlier is already in them", async () => {
    expect((await view()).meter).toMatchObject({ filled: 1, spots: { right: 0, of: BAR_RIGHT } });
    expect(await round(2)).toMatchObject({ finished: true, lit: false, round: { right: 2, asked: 10 }, before: { spots: { right: 0 } }, meter: { spots: { right: 2, of: BAR_RIGHT } } });
    expect((await view()).meter.spots).toEqual({ right: 2, of: BAR_RIGHT });
    const done = await round(5); // 2 + 5 fill it
    expect(done).toMatchObject({ lit: true, before: { filled: 1, spots: { right: 2 } }, meter: { filled: 2 } });
    expect(done.meter.spots).toBeUndefined(); // today's star is lit: nothing more to fill
    expect((await view()).door).toMatchObject({ state: "sleeping" });
  });

  it("a right answer inside a lesson fills a third of a spot", async () => {
    writeBonusState({ ...planDone(), bonuses: [...planDone().bonuses, { bonusId: "b2", builtAt: START, startedAt: START, finishedAt: null, costUsd: 1, right: 3 }] }, root);
    expect((await view()).meter.spots).toEqual({ right: 1, of: BAR_RIGHT });
  });

  it("when only a finished lesson can light the last star, no spots are drawn", async () => {
    const set = (n: number) => ({ setId: `s${n}`, skill: "rounding" as const, finishedAt: `2027-01-0${n}T20:00:00.000Z`, right: 8, total: 10, lit: true, last: { itemId: "x", correct: true } });
    writeBonusState({ ...planDone(), cycle: { ...planDone().cycle!, finished: [] }, bonuses: [{ bonusId: "b2", builtAt: START, startedAt: null, finishedAt: null, costUsd: 1 }],
      loops: [{ skill: "rounding", loop: 1, why: "w", startedAt: START, endedAt: START, outcome: "not-yet", test: { checkpoint: "mastery-1", right: 4, total: 10, nearRight: 3, nearTotal: 6, farRight: 1, farTotal: 4 }, bets: [], items: [] }],
      practice: { started: 4, sets: [5, 6, 7, 8].map(set), open: null, carry: [], prompts: {}, reused: 0 } }, root);
    const { meter } = await view(); expect(meter).toMatchObject({ filled: 4, needsLesson: true }); expect(meter.spots).toBeUndefined();
  });
});

describe("after a hard round the next thing is a lesson, not another round", () => {
  it("one hard round is not yet a lesson: the door stays open", async () => { await round(1); expect(await view()).toMatchObject({ practice: true, door: { state: "glowing" } }); });

  it("closes while the lesson is made, lights when it is ready, and gives rounds again only after she had it", async () => {
    await round(1); await round(1);
    expect((await post("set")).status).toBe(409); // before anything asked how the door looks
    expect(await view()).toMatchObject({ phase: "building", practice: false, readyLesson: null, door: { state: "making" } });
    expect(await post("set")).toMatchObject({ status: 409, body: { error: "bonus_practice_lesson_first" } });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(started()).toEqual([false, false]); // what the 30-day check counts
    finishLesson(delivered()); await settle();
    expect(await view()).toMatchObject({ practice: false, readyLesson: { bonusId: "b2" }, door: { state: "glowing" } });
    expect((await post("set")).status).toBe(409);
    await post("start", { bonusId: "b2" }); await post("finish", { bonusId: "b2", right: 1, total: 1 });
    clock = new Date(TOMORROW); expect(await view()).toMatchObject({ practice: true, door: { state: "glowing" } }); expect((await post("set")).status).toBe(200);
  });

  const workNow = () => appendBonusEvent("lab", { type: "practice_set_answer", at: clock.toISOString(), skill: "rounding", correct: false }, root);
  it("is made at once, with every answer of the round in it, and never waits for the session to be looked at", async () => {
    stop(); open({ reviewFirst: true });
    await round(1); expect(deliver).not.toHaveBeenCalled(); workNow(); await round(1);
    expect(deliver).toHaveBeenCalledTimes(1); // nobody has asked for the door yet
    expect(JSON.stringify(deliver.mock.calls[0]).split("999999").length - 1).toBeGreaterThanOrEqual(18);
    workNow(); expect(await view()).toMatchObject({ phase: "building", door: { state: "making" } });
  });
  it("every other lesson still waits for the look, and her door stays open for rounds until it is really being made", async () => {
    stop(); open({ reviewFirst: true }); writeBonusState({ ...planDone(), plan: null } as never, root); workNow();
    expect(await view()).toMatchObject({ practice: true, door: { state: "glowing" } }); expect(deliver).not.toHaveBeenCalled(); expect((await post("set")).status).toBe(200);
    clock = new Date(clock.getTime() + REVIEW_WAIT_MS); expect((await view()).door.state).toBe("making"); expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("opens again when the lesson could not be made, and the log says so", async () => {
    deliver.mockRejectedValue(new Error("tutor down"));
    await round(1); await round(1); await view(); await settle();
    expect(await view()).toMatchObject({ practice: true, door: { state: "glowing" } }); expect((await post("set")).status).toBe(200);
    expect(logs.join("\n")).toMatch(/\[bonus\] \[door\] \[rounds-open-again\] child=lab reason=lesson-not-made/);
  });

  it("opens again when making it takes too long, and still gives her the lesson when it comes", async () => {
    await round(1); await round(1); await view();
    clock = new Date(clock.getTime() + MAKING_LIMIT_MS - 1); expect((await view()).door.state).toBe("making");
    clock = new Date(clock.getTime() + 1); expect(await view()).toMatchObject({ practice: true, door: { state: "glowing" } }); await view();
    expect(logs.filter((row) => /rounds-open-again\].*reason=lesson-late/.test(row))).toHaveLength(1);
    const begun = await post("set"); expect(begun.status).toBe(200); expect(started().at(-1)).toBe(true);
    finishLesson(delivered()); await settle();
    // She is in a round: it is not taken from her.
    expect((await post("set/answer", { setId: begun.body.set.setId, itemId: begun.body.set.item.id, response: "1" })).status).toBe(200);
    expect(await view()).toMatchObject({ practice: false, readyLesson: { bonusId: "b2" } });
  });

  it("a lesson she opened on an earlier day and never finished does not hold her rounds for ever", async () => {
    await round(1); await round(1); await view(); finishLesson(delivered()); await settle(); await post("start", { bonusId: "b2" });
    expect((await view()).practice).toBe(false); clock = new Date(TOMORROW); expect(await view()).toMatchObject({ practice: true, readyLesson: { bonusId: "b2" } });
  });

  it("a star lit today sleeps with the moon, also while a lesson is made", async () => {
    await round(3); await round(4);
    const seen = await view(); expect(deliver).toHaveBeenCalledTimes(1);
    expect(seen).toMatchObject({ practice: false, earnedToday: true, door: { state: "sleeping" } });
  });
});

describe("the spelling door, by the same rule", () => {
  const door = "/door/spelling", words = ["blarn", "blern", "blirn"];
  const missed = () => { for (const word of words) appendBonusEvent("lab", { type: "practice_set_answer", skill: "spelling", setId: "old", itemId: word, prompt: word, response: "zz", correct: false, at: "2027-01-05T20:00:00.000Z" }, root); };
  const checked = (at = "2027-01-01T20:00:00.000Z") => appendBonusEvent("lab", { type: "door_check_done", skill: "spelling", at }, root);

  it("shows her words round and the spots it fills", async () => {
    checked(); missed(); const seen = await view(door), id = seen.readyLesson.bonusId as string; expect(seen.meter.spots).toEqual({ right: 0, of: BAR_RIGHT });
    await fetch(`${base}${door}/lesson/${id}`); for (const [i, word] of words.entries()) await post("door/spelling/check", { visitId: id, id: word, wrote: i ? word : "zz" });
    expect((await post("door/spelling/finish", { bonusId: id })).body).toMatchObject({ what: "practice", round: { right: 2, asked: 3 }, before: { filled: 0, spots: { right: 0 } }, meter: { spots: { right: 2, of: BAR_RIGHT } } });
  });

  it("gives no words while her spelling lesson is being made, and does again when that ends or takes too long", async () => {
    checked(); missed(); making = clock.getTime();
    expect(await view(door)).toMatchObject({ phase: "building", readyLesson: null, door: { state: "making" } });
    expect((await view()).door.state).toBe("glowing"); // her other door stays open
    clock = new Date(clock.getTime() + MAKING_LIMIT_MS); expect(await view(door)).toMatchObject({ visit: "words", door: { state: "glowing" } });
    making = undefined; expect((await view(door)).door.state).toBe("glowing");
    const db = openChart("lab"); recordFact(db, "fix_it.made", { lessonId: "p:lesson-1", subject: "spelling", problemId: "p", attempt: 1, title: "t", story: "s", picture: "x", cause: "c", approach: "a", why: "w", sources: [], model: "m", costUsd: 1, steps: [["say", "Look."]], questions: [{ id: "q0", set: "right_after", kind: "word", ask: "", word: "dib", answer: "dib" }] } as never, { occurred_at: START }); db.close();
    expect(await view(door)).toMatchObject({ visit: "lesson", door: { state: "glowing" } });
  });

  // Contract 90: the opening check never tells her how she did, so that day the door draws no count of right answers.
  it("the day of her opening check it shows no spots and no count", async () => {
    missed(); const id = (await view(door)).readyLesson.bonusId as string; await fetch(`${base}${door}/lesson/${id}`);
    const first = readBonusStateDoor(id); await post("door/spelling/check", { visitId: id, id: first, wrote: "zz" });
    const end = (await post("door/spelling/finish", { bonusId: id })).body;
    expect(end.what).toBe("check"); expect(end.round).toBeUndefined(); expect(end.meter.spots).toBeUndefined(); expect(end.meter.part).toBeUndefined();
    checked(START); expect((await view(door)).meter.spots).toBeUndefined();
    clock = new Date(TOMORROW); expect((await view(door)).meter.spots).toBeDefined();
  });
  const readBonusStateDoor = (_id: string) => (JSON.parse(fs.readFileSync(path.join(root, "lab", "bonus", "door-spelling.json"), "utf8")) as { open: { words: string[] } }).open.words[0]!;
});

describe("her companion tells her afterwards", () => {
  const over = { type: "bonus_event", moment: "round", id: "s1", what: "practice", right: 2, asked: 10, filled: 1, total: 5, spots: { right: 3, of: 7 }, next: "making" };
  const session = (more = {}) => ({ chartChildId: "tells-lab", tutorVisit: false, bonusCheckOpen: false, companionPresence: "collapsed", setCompanionPresence(state: string) { this.companionPresence = state; }, turnSM: { getState: () => "IDLE" }, runCompanionResponse: vi.fn(async () => {}), ...more });
  const tell = (s: ReturnType<typeof session>, event: Json) => { const text = handleBonusGameEvent(s as never, event); if (text) noteScreenMoment(s as never, text); };

  it("facts: how it went, why the star is where it is, what comes next", () => {
    const text = bonusBoardEventText(over)!;
    expect(text).toContain(`${over.right} of ${over.asked} right`); expect(text).toContain(`${over.spots.right} of the ${over.spots.of}`); expect(text).toMatch(/lesson.*being made/); expect(text).toMatch(/own words/);
    expect(bonusBoardEventText({ ...over, lit: true, spots: undefined, next: "tomorrow" })).toMatch(/lit today's star.*tomorrow/s);
    // A finished lesson is a whole star whatever she had right in it, so her right answers are not given the credit.
    expect(bonusBoardEventText({ ...over, what: "lesson", lit: true, spots: undefined, next: "tomorrow" })).not.toMatch(/right answers lit|\d+ of \d+ right/);
    expect(bonusBoardEventText({ ...over, next: "more" })).toMatch(/4 more right answers/);
    expect(bonusBoardEventText({ ...over, next: "lesson" })).toMatch(/ready behind/);
    expect(bonusBoardEventText({ ...over, spots: undefined, needsLesson: true, next: "lesson" })).toMatch(/last star.*lesson/);
    expect(bonusBoardEventText({ ...over, door: "spelling" })).toContain("spelling tutor door");
  });

  it("after a check or a challenge: that it is done and what comes next, never how many were right", () => {
    for (const what of ["check", "not-yet", "passed"]) expect(bonusBoardEventText({ ...over, what })).not.toMatch(/\d+ of (the )?\d/);
    expect(bonusBoardEventText({ ...over, what: "check" })).toMatch(/done/);
  });

  it("wakes her companion once she is out, once a round, and not when the child muted her or is already studying again", () => {
    const s = session(); tell(s, over); tell(s, over); expect(s.runCompanionResponse).toHaveBeenCalledTimes(1);
    tell(s, { ...over, id: "s2" }); expect(s.runCompanionResponse).toHaveBeenCalledTimes(2);
    for (const busy of [{ tutorVisit: true }, { bonusCheckOpen: true }]) { const quiet = session(busy); tell(quiet, over); expect(quiet.runCompanionResponse).not.toHaveBeenCalled(); expect(quiet.companionPresence).toBe("collapsed"); }
    setCompanionSpeechMuted("tells-lab", true);
    try { const quiet = session(); tell(quiet, over); expect(quiet.runCompanionResponse).not.toHaveBeenCalled(); } finally { setCompanionSpeechMuted("tells-lab", false); }
  });
});
