import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { appendBonusEvent, bonusDir, readBonusEvents, readBonusState, writeBonusState } from "./bonusStore";
import type { BonusState } from "./bonusPhase";
import { GAME_WORDS, JAPANESE_SYLLABUS, MYSTERY_ID, PARTNER_WORDS } from "./japaneseTrack";
import { japaneseRecording } from "./japaneseVoice";

/** The Japanese tutor door at the routes, walked by an invented child on a moved clock: check, practice, mystery, recall test, prize. */
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let root = "", base = "", clock = new Date("2027-01-10T20:00:00.000Z"), stop: () => void = () => {};
const env: Record<string, string> = {}, speak = vi.fn(async () => Buffer.from("paid")), grantPrize = vi.fn(), nextLesson = vi.fn(async () => undefined), workFinished = vi.fn();
beforeEach(() => {
  process.env.SUNNY_FAMILY_TIME_ZONE = "America/New_York"; clock = new Date("2027-01-10T20:00:00.000Z"); for (const mock of [speak, grantPrize, nextLesson, workFinished]) mock.mockClear();
  Object.assign(env, { SUNNY_BONUS_NODE: "lab", SUNNY_JAPANESE: "lab" });
  root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sunny-ja-")), "src", "context"); fs.mkdirSync(root, { recursive: true }); vi.stubEnv("SUNNY_CHART_DIR", fs.mkdtempSync(path.join(os.tmpdir(), "sunny-ja-chart-")));
  openChart("lab").close(); writeBonusState({ childId: "lab", cycle: null, plan: null, checks: [], bonuses: [] } as BonusState, root);
  const app = express(); app.use(express.json());
  registerBonusRoutes(app, { contextRoot: root, env, now: () => clock, loadChart: () => ({}), deliver: vi.fn(), speak, grantPrize, prizeReady: () => true, nextLesson, workFinished } as unknown as BonusRouteDeps);
  const server = app.listen(0); stop = () => server.close(); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bonus/lab`;
});
afterEach(() => { stop(); vi.unstubAllEnvs(); fs.rmSync(path.resolve(root, "..", ".."), { recursive: true, force: true }); });
const door = async () => await (await fetch(`${base}/door/japanese`)).json() as Json;
const post = async (route: string, body: unknown) => { const res = await fetch(`${base}/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json().catch(() => ({})) as Json }; };
const asked = async (id: string) => (JSON.parse(/id="classroom-lesson">(.*?)<\/script>/s.exec(await (await fetch(`${base}/door/japanese/lesson/${id}`)).text())![1]!).steps as [string, Json][]).filter((row) => row[0] === "check" || row[0] === "practice");
/** One whole visit; `right` says which she knows. */
const visit = async (right: (word: string) => boolean) => {
  const seen = await door(), id = seen.readyLesson.bonusId as string, steps = await asked(id), gone = new Set<string>(), words: string[] = [];
  for (const [, step] of steps) { if (gone.has(step.id)) continue; words.push(step.word); const out = await post("door/japanese/check", { visitId: id, id: step.id, wrote: right(step.word) ? step.word : "ん" }); for (const skip of out.body.skip ?? []) gone.add(skip); }
  return { seen, id, steps, words, end: (await post("door/japanese/finish", { bonusId: id })).body };
};
const day = (date: string) => { clock = new Date(`${date}T20:00:00.000Z`); };
const CLUES = ["dog", "rabbit", "feet", "dango", "who"].map((id) => ({ id, firstTry: true, helped: false }));
const solve = (playId = "play-1") => post("door/japanese/game-done", { game: MYSTERY_ID, playId, clues: CLUES });
/** The kiosk stopped between saving her last answer and saving that she is done. */
const lose = (type: string) => { const at = path.join(bonusDir("lab", root), "events.ndjson"); fs.writeFileSync(at, fs.readFileSync(at, "utf8").split("\n").filter((line) => !line.includes(`"type":"${type}"`)).join("\n")); };
/** Her reading check is behind her and found nothing to split, so practice runs as it did. */
const readAlready = () => appendBonusEvent("lab", { at: clock.toISOString(), type: "reading_groups", skill: "japanese", pairs: [], first: [], waiting: [], tooFew: true }, root);
const pick = () => post("door/japanese/prize", { prizeId: "game:ninja-neko" });

describe("the Japanese tutor door", () => {
  it("is not there for a child who does not learn Japanese", async () => {
    env.SUNNY_JAPANESE = ""; expect((await fetch(`${base}/door/japanese`)).status).toBe(404); expect((await post("door/japanese/game-done", { game: MYSTERY_ID })).status).toBe(404);
  });

  it("offers two prizes and keeps the one she picked; what was offered is in her record", async () => {
    const seen = await door(); expect(seen.choose.map((row: Json) => row.id).sort()).toEqual(["game:kingyo-sukui", "game:ninja-neko"]);
    expect((await post("door/japanese/prize", { prizeId: "game:chess" })).status).toBe(400); expect((await pick()).status).toBe(200);
    expect(await door()).toMatchObject({ prize: { id: "game:ninja-neko" } }); expect((await door()).choose).toBeUndefined();
    expect((await post("door/japanese/prize", { prizeId: "game:kingyo-sukui" })).status).toBe(409);
    expect(readBonusEvents("lab", root).find((row) => row.type === "prize_picked")).toMatchObject({ door: "japanese", prizeId: "game:ninja-neko", offered: seen.choose.map((row: Json) => row.id) });
  });

  it("never gives a Japanese prize to another door", async () => { await pick(); expect(Object.entries(readBonusState("lab", root).doorPrizes ?? {})).toEqual([["japanese", "game:ninja-neko"]]); expect((await (await fetch(base)).json() as Json).prize?.id).not.toMatch(/ninja|kingyo/); });

  it("starts with the level check in Japanese, tells her nothing, and opens the big door when it is done", async () => {
    await pick(); expect((await door()).bigDoor).toEqual({ open: false });
    const { seen, steps, end } = await visit(() => false);
    expect(seen.visit).toBe("check"); expect(steps.every(([, step]) => step.kind === "tiles" && step.tiles.length >= 6 && step.say === step.word)).toBe(true); 
    expect(end.sheet).toBeUndefined(); expect((await door()).bigDoor).toEqual({ open: true });
    expect(readBonusEvents("lab", root).filter((row) => row.type === "practice_set_answer").every((row) => row.skill === "japanese")).toBe(true);
  });

  it("brings back a word right the first time, keeps the mystery's words out of practice, and gives the next row", async () => {
    readAlready(); await pick(); await visit((word) => word.length === 1); day("2027-01-11");
    const { words, seen } = await visit(() => true);
    expect(seen.visit).toBe("words"); expect(words).toContain("あ"); expect(words.some((word) => word.length > 1)).toBe(false);
  });

  it("asks about the mystery three days later, and says what rose: its words or any words", async () => {
    readAlready(); await pick(); await visit((word) => word.length === 1); day("2027-01-11");
    expect((await solve()).status).toBe(200);
    expect((await post("door/japanese/game-done", { game: "other" })).status).toBe(400);
    day("2027-01-13"); expect((await door()).visit).toBe("words"); day("2027-01-14");
    const { seen, steps, end } = await visit((word) => (GAME_WORDS as readonly string[]).includes(word));
    expect(seen.visit).toBe("check"); expect(steps).toHaveLength(12); expect(steps.every(([name]) => name === "check")).toBe(true); expect(end.sheet).toBeUndefined();
    expect(readBonusEvents("lab", root).filter((row) => row.type === "game_recall_graded")).toMatchObject([{ game: MYSTERY_ID, days: 3, gameWords: { after: { right: 2, asked: 2 } }, partnerWords: { after: { right: 0, asked: 2 } }, notAskedBefore: { gameWords: { right: 4, asked: 4 }, partnerWords: { right: 0, asked: 4 } }, spoiled: [], enough: false }]);
    day("2027-01-15"); const next = await visit(() => true); expect(next.seen.visit).toBe("words"); expect(next.words).toContain("とり");
  });

  it("mends a level check or a recall test that lost its last save, so no door stays jammed", async () => {
    readAlready(); await pick(); await visit(() => false); lose("door_check_done"); expect(readBonusEvents("lab", root).some((row) => row.type === "door_check_done")).toBe(false);
    expect((await door()).bigDoor).toEqual({ open: true }); expect(readBonusEvents("lab", root).filter((row) => row.type === "door_check_done")).toHaveLength(1);
    await solve(); day("2027-01-13"); await visit(() => true); lose("game_recall_graded");
    await door(); expect(readBonusEvents("lab", root).filter((row) => row.type === "game_recall_graded")).toHaveLength(1);
    day("2027-01-14"); expect((await door()).visit).toBe("words");
  });

  it("shows and says a letter before it is ever asked; that first answer is kept as helped, and it comes back the next day", async () => {
    readAlready(); await pick(); await visit(() => false); day("2027-01-11");
    const seen = await door(), steps = (JSON.parse(/id="classroom-lesson">(.*?)<\/script>/s.exec(await (await fetch(`${base}/door/japanese/lesson/${seen.readyLesson.bonusId}`)).text())![1]!).steps as [string, Json][]);
    const met = steps.filter(([name]) => name === "meet").map(([, step]) => step.word), practised = steps.filter(([name]) => name === "practice").map(([, step]) => step.word);
    // Nothing she missed in the check was ever shown to her there, so all of it is new.
    expect(met).toEqual(practised); expect(steps.findIndex(([name]) => name === "practice")).toBeGreaterThan(steps.map(([name]) => name).lastIndexOf("meet"));
    await visit(() => true); const rows = readBonusEvents("lab", root).filter((row) => String(row.setId).startsWith("japanese-words")); expect(rows.length).toBeGreaterThan(4); expect(rows.every((row) => row.shown === true)).toBe(true);
    day("2027-01-12"); const next = await visit(() => true); expect(next.words).toContain(met[0]); expect(readBonusEvents("lab", root).filter((row) => row.itemId === met[0]).at(-1)?.shown).toBeUndefined();
  });

  it("finishes a level check she left after seven right answers, the same day", async () => {
    await pick(); const seen = await door(), id = seen.readyLesson.bonusId as string;
    for (const [, step] of (await asked(id)).slice(0, 7)) await post("door/japanese/check", { visitId: id, id: step.id, wrote: step.word });
    expect(await door()).toMatchObject({ visit: "check", readyLesson: { bonusId: id } });
  });

  it("counts one finish once, a whole one only, and none before the level check", async () => {
    await pick(); expect((await solve()).status).toBe(409); await visit(() => false);
    expect((await post("door/japanese/game-done", { game: MYSTERY_ID, playId: "p", clues: CLUES.slice(0, 2) })).status).toBe(400);
    await solve("play-1"); await solve("play-1"); expect(readBonusEvents("lab", root).filter((row) => row.type === "track_game_done")).toHaveLength(1);
    expect((await post("door/japanese/game-opened", { game: MYSTERY_ID })).status).toBe(200); expect(readBonusEvents("lab", root).some((row) => row.type === "track_game_opened")).toBe(true);
  });

  it("plays on for a Japanese prize when both are won, never for another door's", async () => {
    await pick(); const state = readBonusState("lab", root); writeBonusState({ ...state, prizes: { "game:ninja-neko": "2027-01-01", "game:kingyo-sukui": "2027-01-02" } as never, doorPrizes: {} }, root);
    expect((await door()).prize.id).toMatch(/ninja-neko|kingyo-sukui/);
  });

  it("has a recording for everything it can ask", async () => { for (const word of [...JAPANESE_SYLLABUS.flat(), ...GAME_WORDS, ...PARTNER_WORDS]) expect(japaneseRecording(word), word).toBeTruthy(); });

  it("wins the prize she picked by passing the challenge, and then plays for the other one", async () => {
    await pick(); await visit(() => true);
    for (let d = 11; d < 40 && !(await door()).challenge; d++) { day(d < 32 ? `2027-01-${d}` : `2027-02-0${d - 31}`); if ((await door()).visit && !(await door()).challenge) await visit(() => true); }
    expect((await door()).challenge).toBe(true); const { end, steps } = await visit(() => true);
    expect(steps).toHaveLength(10); expect(steps[0]![1].kind).toBe("tiles"); expect(end).toMatchObject({ outcome: "passed", unlocked: true, prize: { id: "game:ninja-neko" } });
    expect(grantPrize.mock.calls).toEqual([["lab", "game:ninja-neko"]]); expect((await door()).prize.id).toBe("game:kingyo-sukui"); expect((await door()).choose).toBeUndefined();
  });

  it("speaks Japanese from the checked recordings, and never from the English narrator", async () => {
    const res = await fetch(`${base}/say`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "ねこ" }) });
    expect(res.status).toBe(200); expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    expect((await post("say", { text: "ほげほげ" })).status).toBe(502); expect(speak).not.toHaveBeenCalled();
  });

  // The proof test (owner, 2027-01-02): measured behind this door, by Sunny, with no grown-up in it.
  const sitting = async (right: (word: string) => boolean) => { const seen = await door(), id = seen.readyLesson.bonusId as string, steps = await asked(id); for (const [, step] of steps) await post("door/japanese/check", { visitId: id, id: step.id, wrote: right(step.word) ? step.word : "?" }); return { seen, id, steps, words: steps.map(([, step]) => step.word as string), end: (await post("door/japanese/finish", { bonusId: id })).body }; };
  it("checks her reading on two days before it teaches, then teaches one half first and keeps the other out of sight", async () => {
    await pick(); await visit(() => false);
    const one = await sitting(() => false); expect(one.seen.visit).toBe("check"); expect(one.steps.every(([, step]) => step.kind === "sound" && step.sounds.length === 4 && step.say === undefined)).toBe(true); expect(one.end.sheet).toBeUndefined();
    const rest = await door(); expect(rest.readyLesson).toBeNull(); expect(rest.door.nextAt).toBeTruthy();
    day("2027-01-11"); await sitting(() => false);
    const groups = readBonusEvents("lab", root).find((row) => row.type === "reading_groups") as Json; expect(groups.first).toHaveLength(8);
    day("2027-01-12"); const practice = await visit(() => true); expect(practice.seen.visit).toBe("words"); expect(practice.words.filter((word) => groups.first.includes(word)).length).toBeGreaterThan(0);
    for (const [, step] of practice.steps) for (const tile of step.tiles as string[]) expect(groups.waiting, `${step.word} offers ${tile}`).not.toContain(tile);
    expect(readBonusEvents("lab", root).filter((row) => row.type === "practice_set_answer" && groups.waiting.includes(row.itemId) && String(row.setId).startsWith("japanese-words"))).toEqual([]);
  });
  it("always has room for the letters taught first, however much is coming back", async () => {
    await pick(); await visit(() => false); await sitting(() => false); day("2027-01-11"); await sitting(() => false); day("2027-01-26");
    const groups = readBonusEvents("lab", root).find((row) => row.type === "reading_groups") as Json; for (const word of JAPANESE_SYLLABUS.flat().filter((word) => ![...word].some((ch) => groups.first.includes(ch)) && !groups.waiting.includes(word)).slice(0, 12)) appendBonusEvent("lab", { at: "2027-01-12T20:00:00.000Z", type: "practice_set_answer", skill: "japanese", setId: "japanese-words-old", itemId: word, prompt: word, correct: false }, root);
    day("2027-01-20"); const { words } = await visit(() => true); expect(new Set(words.filter((word) => groups.first.includes(word))).size).toBeGreaterThanOrEqual(3); expect(new Set(words).size).toBe(7);
  });
  it("keeps the result itself two weeks later, and mends a sitting whose last save was lost", async () => {
    await pick(); await visit(() => false); await sitting(() => false); day("2027-01-11"); await sitting(() => false); lose("reading_groups"); await door();
    const groups = readBonusEvents("lab", root).find((row) => row.type === "reading_groups") as Json; expect(groups.first).toHaveLength(8);
    for (const n of [12, 14, 17]) { day(`2027-01-${n}`); for (let turn = 0; turn < 2; turn++) { const seen = await door(); if (seen.visit !== "words") break; await visit(() => true); } }
    for (const date of ["2027-01-23", "2027-01-24"]) { day(date); if ((await door()).visit === "challenge") await visit(() => true); expect((await sitting((word) => groups.first.includes([...word][0]!))).seen.visit).toBe("check"); }
    expect(readBonusEvents("lab", root).find((row) => row.type === "reading_proof_graded")).toMatchObject({ door: "japanese", round: "middle", verdict: "ahead", first: { read: 8 }, waiting: { read: 0 } });
  });
});
