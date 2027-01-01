import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFaceOffs, recordFaceOffRow } from "../chart/companionAssignment";
import { companionStandingLines } from "./companionWorldFacts";
import { readCompanionInteractionEvents } from "./companionInteractionMemory";
import { faceOffRounds, faceOffStepLine, keepFaceOffLine, summarizeFaceOffForBoth } from "./faceOffMemory";
import { faceOffReport } from "./faceOffReport";

/**
 * 2026-12-22: after a show only the final stars were kept. The rounds, her questions and what each companion answered
 * were gone, so nobody could see how a show went and the companions could not remember it. Now each line spoken is a
 * turn in the one companion memory, the rounds are on the face-off row, and a show left halfway still says so.
 */
const roots: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); roots.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })); });
const chart = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-face-off-memory-")); roots.push(dir); vi.stubEnv("SUNNY_CHART_DIR", path.join(dir, "charts")); vi.stubEnv("SUNNY_STATELESS_RUN", "false"); return dir; };
const row = { offerId: "bar:math@2027-01-15", currentId: "elli", challengerId: "hikari", winnerId: "hikari", starsCurrent: 1, starsChallenger: 5, at: "2027-01-10T16:00:00.000Z" };
const rounds = [
  { id: "why-pick-me", chosenBy: "the show", held: true, star: "current" as const, decidedBy: "her" as const, seconds: 31 },
  { id: "swim-race", chosenBy: "her", held: true, star: "challenger" as const, decidedBy: "page" as const, seconds: 20 },
  { id: "who-knows-me", chosenBy: "the show", held: true, star: "challenger" as const, decidedBy: "her" as const, seconds: 40, question: "What color is my kite?" }];

describe("a show is kept", () => {
  it("each line a companion says is a turn in her memory, with the child's own question as the child's words", () => {
    const rootDir = chart(), base = { childId: "tester", offerId: row.offerId };
    keepFaceOffLine({ ...base, companionId: "elli", moment: "why", text: "Because we built a fort." }, { rootDir });
    keepFaceOffLine({ ...base, companionId: "elli", moment: "answer", question: "What color is my kite?", text: "It is green!" }, { rootDir });
    const turns = readCompanionInteractionEvents("tester", "elli", { rootDir });
    expect(turns.map((turn) => [turn.questionText, turn.companionText])).toEqual([["", "Because we built a fort."], ["What color is my kite?", "It is green!"]]);
    expect(turns[0]).toMatchObject({ callSource: "face_off", sessionId: `face-off:${row.offerId}`, activityContext: { activityId: "face_off", eventType: "why" } });
    // Every other companion can look up what she asked.
    expect(readCompanionInteractionEvents("tester", null, { rootDir })).toHaveLength(2);
  });

  // 2027-01-01: companions asked "what is it?" and nothing could hear her. What she tells them is hers, and is kept as hers.
  it("what she tells them after a question is kept as her own words", () => {
    const rootDir = chart();
    keepFaceOffLine({ childId: "tester", offerId: row.offerId, companionId: "elli", moment: "told", question: "What color is my kite?", told: "It is green", text: "Green! I will remember." }, { rootDir });
    expect(readCompanionInteractionEvents("tester", "elli", { rootDir })[0]).toMatchObject({ questionText: "It is green", companionText: "Green! I will remember.", eventType: "companion_talk_completed" });
  });

  it("the rounds are kept on the face-off row, cleaned and bounded", () => {
    chart();
    expect(recordFaceOffRow("tester", { ...row, rounds, seconds: 300 })).toBe("written");
    expect(readFaceOffs("tester")).toEqual([{ ...row, rounds, seconds: 300 }]);
    expect(faceOffRounds([...rounds, { id: "" }, null, { id: "x", held: true, star: "nobody", chosenBy: 4, seconds: -9, question: "q".repeat(900) }])).toEqual([...rounds, { id: "x", chosenBy: "unknown", held: true, seconds: 0, question: "q".repeat(300) }]);
    expect(faceOffRounds("nope")).toEqual([]);
    expect(faceOffRounds(Array(80).fill(rounds[0]))).toHaveLength(20);
  });

  it("an older row without rounds still reads", () => {
    chart(); recordFaceOffRow("tester", row);
    expect(readFaceOffs("tester")).toEqual([row]);
  });
});

describe("the companions remember it", () => {
  const lines = (companionId: string, faceOffs = [{ ...row, rounds }]) => companionStandingLines({ companionId, assignments: [], faceOffs, today: "2027-01-24", nameOf: (id) => ({ elli: "Elli", hikari: "Hikari" })[id] ?? id }).join("\n");
  it("each one knows which rounds she won and what the child asked", () => {
    expect(lines("elli")).toContain('You got the star for: why pick me. Hikari got it for: swim race; her question "What color is my kite?".');
    expect(lines("hikari")).toContain('You got the star for: swim race; her question "What color is my kite?". Elli got it for: why pick me.');
    expect(lines("melty")).toBe("");
  });
  it("only the newest show is told round by round", () => {
    expect(lines("elli", [{ ...row, rounds }, { ...row, offerId: "bar:math@2027-02-01", at: "2027-01-20T16:00:00.000Z", rounds }]).match(/You got the star for/g)).toHaveLength(1);
  });
  it("both memories are summarized, and one failing neither stops the other nor throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const asked: string[] = [];
    await summarizeFaceOffForBoth("tester", ["elli", "hikari"], async ({ companionId }) => { asked.push(companionId); if (companionId === "elli") throw new Error("down"); return { compacted: true }; });
    expect(asked.sort()).toEqual(["elli", "hikari"]);
  });
});

describe("a show can be watched and looked back at", () => {
  it("a step is one log line of known fields only, and never her words", () => {
    expect(faceOffStepLine({ step: "round", id: "who-knows-me", star: "challenger", decidedBy: "her", chosenBy: "the show", seconds: 40.4, fps: 58, asked: "typed", question: "my secret", stars: "1-5\n[deploy] fake" }))
      .toBe("[round] id=who-knows-me star=challenger decidedBy=her chosenBy=the_show seconds=40 fps=58 asked=typed stars=1-5_deploy_fake");
    expect(faceOffStepLine({ step: "left", why: "house", round: "swim-race" })).toBe("[left] round=swim-race why=house");
    expect(faceOffStepLine({ step: "round", id: "swim-race", decidedBy: "race", cheers: "7-4", referee: "doozy" })).toBe("[round] id=swim-race decidedBy=race cheers=7-4 referee=doozy");
    expect(faceOffRounds([{ id: "swim-race", chosenBy: "her", held: true, star: "current", decidedBy: "race", seconds: 20 }])).toMatchObject([{ decidedBy: "race" }]);
    expect(faceOffStepLine({ step: "drop table" })).toBeNull();
  });

  it("the report shows each show, its rounds and answers, and one that was never finished", () => {
    const rootDir = chart(), say = (offerId: string, companionId: string, text: string, question?: string) => keepFaceOffLine({ childId: "tester", offerId, companionId, moment: question ? "answer" : "why", text, ...(question && { question }) }, { rootDir });
    say(row.offerId, "elli", "It is green!", "What color is my kite?"); say(row.offerId, "hikari", "It is red!", "What color is my kite?");
    say("owner:2027-01-20", "elli", "Pick me!");
    recordFaceOffRow("tester", { ...row, rounds, seconds: 300 });
    const text = faceOffReport("tester", { rootDir });
    expect(text).toContain("elli 1 - 5 hikari, winner hikari, 5.0 min");
    expect(text).toMatch(/who-knows-me .*star=hikari.*What color is my kite\?/);
    expect(text).toContain("elli: It is green!");
    expect(text).toMatch(/owner:2027-01-20.*NOT FINISHED/);
  });
});
