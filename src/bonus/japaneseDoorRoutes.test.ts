import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { registerBonusRoutes, type BonusRouteDeps } from "./bonusRoutes";
import { readBonusEvents, readBonusState, writeBonusState } from "./bonusStore";
import type { BonusState } from "./bonusPhase";
import { GAME_WORDS, MYSTERY_ID } from "./japaneseTrack";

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
    await pick(); await visit((word) => word.length === 1); day("2027-01-11");
    const { words, seen } = await visit(() => true);
    expect(seen.visit).toBe("words"); expect(words).toContain("あ"); expect(words.some((word) => word.length > 1)).toBe(false);
  });

  it("asks about the mystery three days later, and says what rose: its words or any words", async () => {
    await pick(); await visit((word) => word.length === 1); day("2027-01-11");
    expect((await post("door/japanese/game-done", { game: MYSTERY_ID, clues: [{ id: "word", firstTry: true, helped: false }] })).status).toBe(200);
    expect((await post("door/japanese/game-done", { game: "other" })).status).toBe(400);
    day("2027-01-13"); expect((await door()).visit).toBe("words"); day("2027-01-14");
    const { seen, steps, end } = await visit((word) => (GAME_WORDS as readonly string[]).includes(word));
    expect(seen.visit).toBe("check"); expect(steps).toHaveLength(12); expect(steps.every(([name]) => name === "check")).toBe(true); expect(end.sheet).toBeUndefined();
    expect(readBonusEvents("lab", root).filter((row) => row.type === "game_recall_graded")).toMatchObject([{ game: MYSTERY_ID, days: 3, gameWords: { after: { right: 6, asked: 6 } }, partnerWords: { after: { right: 0, asked: 6 } } }]);
    day("2027-01-15"); const next = await visit(() => true); expect(next.seen.visit).toBe("words"); expect(next.words).toContain("とり");
  });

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
});
