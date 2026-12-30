import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lab invariant (12/16 child session, one companion everywhere, Part 4): she told her companion "I'm sad", and the
 * companion's record tool saved it as frustration with the game's help: an activity signal with negative weight that
 * can steer planning. Why the human caught it: he read the saved row and saw a feeling filed as a game problem. Why the
 * logs did not: they printed "[child-signal] recorded", a normal write. Why the lab missed it: no test asked where a
 * feeling goes; the tool's required activity and dimension fields forced it into game data. One `note` tool now writes
 * each kind to the store its readers already use, and a feeling is a fact about her, never an activity signal.
 */
const signals = vi.hoisted(() => ({ recordChildSignal: vi.fn() }));
vi.mock("../engine/childSignals", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../engine/childSignals")>()),
  recordChildSignal: signals.recordChildSignal,
}));

import { noteForCompanion, applyCompanionCoreToolUses, type CompanionPlace } from "./companionCoreTools";
import { readLivingProfile, livingProfileLines } from "./livingProfileFacts";
import { companionReportsSince, listChildProductIssues, recordProductIssue } from "../engine/productIssues";
import { readCompanionCareMemoryForPrompt } from "./companionInteractionMemory";
import { sideTalkLine } from "./companionSideTalk";
import { sideTalkKey } from "./companionChildFacts";
import { spokeThenOnlyRecorded } from "../agents/elli/run";

let root: string;
const place = (over: Partial<CompanionPlace> = {}): CompanionPlace => ({
  childId: "lab-juno", companionId: "elli", surface: "board", sessionId: "s-1", screen: "activity", activityOnScreen: true,
  activityId: "word-radar", nodeId: "n1", itemId: "i1", heardBy: "room_mic", persist: true, turnState: "LISTENING",
  activityState: { game: "word-radar" }, rootDir: root, ...over,
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-note-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  fs.mkdirSync(path.join(root, "src/context/lab-juno"), { recursive: true });
  signals.recordChildSignal.mockClear();
});
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

describe("note: one write tool, each kind to the store its readers use", () => {
  // Review N3 (12/16 branch): every feeling note shared the topic "feeling", so the living profile kept only the newest
  // feeling and her companion forgot the earlier ones. Distinct feelings coexist; the same one noted again is one fact.
  it("about_her: two different feelings on different days both stay; the same feeling noted again is one", () => {
    noteForCompanion(place(), { kind: "about_her", text: "She is sad her cat Momo is at the vet.", herWords: "Momo is sick", feeling: true, about: "her cat Momo" }, new Date("2026-12-10T18:00:00.000Z"));
    noteForCompanion(place(), { kind: "about_her", text: "She is excited about the school trip.", feeling: true }, new Date("2026-12-12T18:00:00.000Z"));
    const both = readLivingProfile("lab-juno")!.current.map(fact => fact.statement);
    expect(both).toEqual(expect.arrayContaining(["She is sad her cat Momo is at the vet.", "She is excited about the school trip."]));
    expect(livingProfileLines(readLivingProfile("lab-juno"))).toContain("Momo is at the vet");
    noteForCompanion(place(), { kind: "about_her", text: "She is excited about the school trip.", feeling: true }, new Date("2026-12-13T18:00:00.000Z"));
    noteForCompanion(place(), { kind: "about_her", text: "Momo is home and she is happy.", feeling: true, about: "Her cat  Momo" }, new Date("2026-12-14T18:00:00.000Z"));
    const current = readLivingProfile("lab-juno")!.current;
    expect(current.map(fact => fact.statement).sort()).toEqual(["Momo is home and she is happy.", "She is excited about the school trip."]);
  });
  it("about_her: a feeling becomes a fact about her, never an activity signal, with where it was noticed", () => {
    const traitFile = path.join(root, "src/context/lab-juno/learning_profile.json");
    fs.writeFileSync(traitFile, JSON.stringify({ activityTraitModel: { word_radar: { help: 0 } } }));
    const result = noteForCompanion(place(), { kind: "about_her", text: "She feels sad today.", herWords: "I'm sad", feeling: true });
    expect(result).toMatchObject({ saved: true, kind: "about_her" });
    const [fact] = readLivingProfile("lab-juno")!.current;
    expect(fact).toMatchObject({ kind: "feeling", statement: "She feels sad today.", quote: "I'm sad", speaker: "companion_observation",
      companionId: "elli", sessionId: "s-1", heardBy: "room_mic", screen: "activity", itemId: "i1" });
    // Never an activity signal, never a trait-model change.
    expect(signals.recordChildSignal).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(root, "src/context/lab-juno/child_signals"))).toBe(false);
    expect(JSON.parse(fs.readFileSync(traitFile, "utf8"))).toEqual({ activityTraitModel: { word_radar: { help: 0 } } });
    // Her companions read it as what the companion noticed, with the mic caveat, not as her verified words.
    const lines = livingProfileLines(readLivingProfile("lab-juno"))!;
    expect(lines).toContain("elli noticed: She feels sad today.");
    expect(lines).toContain("cannot tell who spoke");
  });

  it("about_her on a call is not filed under an activity", () => {
    noteForCompanion(place({ surface: "call", screen: "video_call", activityOnScreen: false, activityId: undefined, nodeId: undefined, itemId: undefined, heardBy: "call" }),
      { kind: "about_her", text: "Her dog is called Biscuit.", herWords: "my dog Biscuit" });
    const [fact] = readLivingProfile("lab-juno")!.current;
    expect(fact).toMatchObject({ kind: "other", screen: "video_call", heardBy: "call" });
    expect(fact).not.toHaveProperty("itemId");
  });

  it("sunny_problem: lands in the product issues every reader lists, with turn and activity state", () => {
    const result = noteForCompanion(place(), { kind: "sunny_problem", text: "The gate clue did not match the picture.", herWords: "this gate is broken", severity: "high" });
    expect(result).toMatchObject({ saved: true, kind: "sunny_problem" });
    const [issue] = listChildProductIssues("lab-juno", { rootDir: root });
    expect(issue).toMatchObject({ issueType: "bug_report", severity: "high", childUtterance: "this gate is broken", evidenceText: "The gate clue did not match the picture.",
      source: "child_utterance", sessionId: "s-1", activityId: "word-radar", nodeId: "n1", turnState: "LISTENING", activityState: { game: "word-radar" }, heardBy: "room_mic" });
    expect(signals.recordChildSignal).not.toHaveBeenCalled();
  });

  // 2026-12-28: a report from a tutor lesson said only "unknown_activity", and the nightly note never listed one.
  it("sunny_problem in a tutor lesson keeps what was on her screen, and reaches the nightly note", () => {
    noteForCompanion(place({ screen: "tutor", activityOnScreen: false, activityId: undefined, nodeId: undefined, itemId: undefined, activityState: null,
      screenReport: { screen: "tutor", tutor: { stage: "lesson", question: "7 x 6" } } }), { kind: "sunny_problem", text: "The picture does not match.", herWords: "the picture is wrong" });
    noteForCompanion(place(), { kind: "sunny_problem", text: "The gate stayed shut." }); // noticed by her companion, not said
    recordProductIssue({ childId: "lab-juno", activityId: "session_look", issueType: "bug_report", severity: "medium", childUtterance: "x", evidenceText: "x", confidence: 0.5, source: "observed_behavior" }, { rootDir: root });
    const filed = companionReportsSince("lab-juno", "2000-01-01", { rootDir: root });
    expect(filed.map(row => row.activityId)).toEqual(["tutor_lesson", "word-radar"]); // the nightly look lists its own finds itself
    expect(filed[0]).toMatchObject({ childUtterance: "the picture is wrong", activityState: { tutor: { stage: "lesson", question: "7 x 6" } } });
    expect(companionReportsSince("lab-juno", "2999-01-01", { rootDir: root })).toEqual([]);
    expect(fs.readFileSync(path.join(process.cwd(), "src/scripts/noticedReport.ts"), "utf8")).toMatch(/companionReportsSince\(childId, since\)/);
  });

  it("sunny_problem with no activity on screen is not filed under the last game", () => {
    noteForCompanion(place({ screen: "board", activityOnScreen: false, activityId: undefined, nodeId: undefined, itemId: undefined }),
      { kind: "sunny_problem", text: "The board took a long time to load." });
    // Saved to the same store; readers list only what was heard (an observed row never crowds out her words).
    const dir = path.join(root, "src/context/lab-juno/product_issues");
    const [issue] = fs.readdirSync(dir).flatMap(file => fs.readFileSync(path.join(dir, file), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)));
    expect(issue).toMatchObject({ activityId: "unknown_activity", source: "observed_behavior", severity: "medium" });
    expect(issue).not.toHaveProperty("nodeId");
    expect(listChildProductIssues("lab-juno", { rootDir: root })).toEqual([]);
  });

  it("name_she_gave_me: kept in the names she gave her companion (nickname or role)", () => {
    noteForCompanion(place(), { kind: "name_she_gave_me", text: "Captain Sparkle", herWords: "you are Captain Sparkle" });
    noteForCompanion(place(), { kind: "name_she_gave_me", text: "space queen", role: true });
    expect(readCompanionCareMemoryForPrompt("lab-juno", "elli", { rootDir: root })?.childGivenNames).toEqual([
      expect.objectContaining({ name: "Captain Sparkle", kind: "nickname", childWords: "you are Captain Sparkle" }),
      expect.objectContaining({ name: "space queen", kind: "role" }),
    ]);
  });

  it("side_talk: keeps the clock her next turn reads; minutes 0 ends it", () => {
    const key = sideTalkKey("lab-juno", "elli");
    expect(noteForCompanion(place(), { kind: "side_talk", text: "her lost tooth", minutes: 3 })).toMatchObject({ saved: true });
    expect(sideTalkLine(key)).toContain("\"her lost tooth\"");
    noteForCompanion(place(), { kind: "side_talk", text: "her lost tooth", minutes: 0 });
    expect(sideTalkLine(key)).toBeUndefined();
  });

  it("a bad note answers the companion and logs, never throws", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(noteForCompanion(place(), { kind: "about_her", text: "" })).toMatchObject({ saved: false });
    expect(noteForCompanion(place(), { kind: "nonsense", text: "x" })).toMatchObject({ saved: false });
    expect(noteForCompanion(place(), null)).toMatchObject({ saved: false });
    expect(log.mock.calls.flat().join("\n")).toMatch(/🎮 \[companion\] \[note\] \[skipped\]/);
    log.mockRestore();
  });

  it("a call note goes through the call's tool results and is answered", () => {
    const [result] = applyCompanionCoreToolUses({ childId: "lab-juno", companionId: "elli", mode: "video_call",
      content: [{ type: "tool_use", id: "t1", name: "note", input: { kind: "name_she_gave_me", text: "Moonbeam" } }] }, { rootDir: root });
    expect(result).toMatchObject({ type: "tool_result", tool_use_id: "t1", is_error: false });
    expect(readCompanionCareMemoryForPrompt("lab-juno", "elli", { rootDir: root })?.childGivenNames?.[0]?.name).toBe("Moonbeam");
  });

  it("a note-only step after she spoke ends the turn (no second model round trip)", () => {
    const steps = [{ text: "Oh no, I'm sorry you're sad.", toolCalls: [{ toolName: "note" }] }];
    expect(spokeThenOnlyRecorded({ steps } as never)).toBe(true);
    expect(spokeThenOnlyRecorded({ steps: [{ text: "Let me check.", toolCalls: [{ toolName: "lookUp" }] }] } as never)).toBe(false);
  });
});
