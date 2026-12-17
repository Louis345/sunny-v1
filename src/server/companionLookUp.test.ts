import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStarterCompanionCarePlan } from "../engine/companionCareEngine";

/**
 * Part 4 (one companion everywhere): `lookUp` is the companion's one read tool. It replaces recallAboutHer (calls only)
 * and reads what she told any companion, her pets, her schoolwork, her tutor's plan and her test goal, for the active
 * child only. Lab invariant behind it: twins share a kiosk, so a read that crosses children is a privacy bug no human
 * would see in a reply until it happened.
 */
const plans: Record<string, unknown> = {};
vi.mock("../profiles/childChart", () => ({
  getChildChart: (childId: string) => ({
    identity: { displayName: childId, ttsName: childId }, childVoice: { favorites: [], aboutHer: null }, learningCycle: undefined, homework: {},
    companionCare: { plan: plans[childId] },
  }),
}));

import { lookUpForCompanion, applyCompanionCoreToolUses, type CompanionPlace, type LookUpReaders } from "./companionCoreTools";
import { openChart } from "../chart/db";
import { recordFact } from "../chart/spelling/record";
import { recordCompanionInteractionEvent } from "./companionInteractionMemory";

let root: string;
const place = (childId: string, over: Partial<CompanionPlace> = {}): CompanionPlace => ({
  childId, companionId: "elli", surface: "board", sessionId: "s-1", screen: "activity", activityOnScreen: true, nodeId: "n1", itemId: "i1",
  heardBy: "room_mic", persist: false, rootDir: root, ...over,
});
const planWith = (childId: string, nickname: string) => ({
  ...createStarterCompanionCarePlan({ childId, companionId: "elli" }),
  creatures: { den: { creatures: [{ creatureId: "lumipuff", nickname, named: true, bond: 40, caughtAt: "2026-12-01T15:00:00.000Z" }], sidekickId: null } },
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-lookup-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  for (const [childId, statement, quote] of [["lab-juno", "Juno loves the snow.", "I love snow"], ["lab-tova", "Tova loves the snow too.", "snow is the best"]]) {
    const db = openChart(childId);
    recordFact(db, "child.fact_learned", { factId: `f-${childId}`, topic: "snow", kind: "like", statement, quote, speaker: "caller_child",
      sessionId: "call", companionId: "hikari", sourceEventIds: ["e1"] }, { occurred_at: "2026-12-10T22:00:00.000Z" });
    db.close();
    recordCompanionInteractionEvent({ childId, companionId: "elli", callSource: "showroom", relationshipState: "earned_reward", eventType: "companion_talk_completed",
      questionText: `${childId} said: we built a snow fort`, companionText: "Fun!", commandCount: 0, visionUsed: false, createdAt: "2026-12-11T22:00:00.000Z" }, { rootDir: root });
  }
  plans["lab-juno"] = planWith("lab-juno", "Pickle Moon");
  plans["lab-tova"] = planWith("lab-tova", "Captain Fizz");
});
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

describe("lookUp: the active child's records, never her sister's", () => {
  it("her_words: what she told any companion (chart facts and call words), searched word by word", () => {
    const text = lookUpForCompanion(place("lab-juno"), { what: "her_words", query: "snow fort" });
    expect(text).toContain("we built a snow fort");
    expect(text).not.toContain("lab-tova");
    const all = lookUpForCompanion(place("lab-juno"), { what: "her_words" });
    expect(all).toContain("Juno loves the snow.");
    expect(all).not.toContain("Tova");
  });

  it("pets: her den, named, never her sister's", () => {
    const text = lookUpForCompanion(place("lab-juno"), { what: "pets" });
    expect(text).toContain("Pickle Moon");
    expect(text).not.toContain("Captain Fizz");
  });

  it("schoolwork, tutor_plan and test_goal read the active child's chart where she is", () => {
    const seen: Array<[string, string]> = [];
    const readers: Partial<LookUpReaders> = {
      schoolwork: (p) => { seen.push(["schoolwork", p.childId]); return "Today: 4 right, 1 missed."; },
      tutorPlan: (p) => { seen.push(["tutor_plan", p.childId]); return "The tutor is trying picture clues."; },
      testGoal: (p) => { seen.push(["test_goal", p.childId]); return "School test: Friday."; },
    };
    expect(lookUpForCompanion(place("lab-juno"), { what: "schoolwork" }, readers)).toContain("4 right");
    expect(lookUpForCompanion(place("lab-juno"), { what: "tutor_plan" }, readers)).toContain("picture clues");
    expect(lookUpForCompanion(place("lab-juno"), { what: "test_goal" }, readers)).toContain("Friday");
    expect(seen).toEqual([["schoolwork", "lab-juno"], ["tutor_plan", "lab-juno"], ["test_goal", "lab-juno"]]);
  });

  it("answers 'nothing found' when the record is empty", () => {
    expect(lookUpForCompanion(place("lab-juno"), { what: "her_words", query: "volcano" })).toMatch(/nothing found/i);
    expect(lookUpForCompanion(place("lab-empty"), { what: "pets" })).toMatch(/nothing found/i);
    // No learning cycle in the chart: the real readers find nothing, and say so.
    expect(lookUpForCompanion(place("lab-juno"), { what: "tutor_plan" })).toMatch(/nothing found/i);
    expect(lookUpForCompanion(place("lab-juno"), { what: "test_goal" })).toMatch(/nothing found/i);
  });

  it("a failing reader is logged and answered, never thrown to the model", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const text = lookUpForCompanion(place("lab-juno"), { what: "schoolwork" }, { schoolwork: () => { throw new Error("disk gone"); } });
    expect(text).toMatch(/could not read/i);
    expect(warn.mock.calls.flat().join("\n")).toMatch(/🎮 \[companion\] \[lookUp\] \[failed\] child=lab-juno what=schoolwork/);
    expect(lookUpForCompanion(place("lab-juno"), { what: "everything" })).toMatch(/could not read|unknown/i);
    warn.mockRestore();
  });

  it("on a call, lookUp answers through the call's tool results for the calling child only", () => {
    const [result] = applyCompanionCoreToolUses({ childId: "lab-tova", companionId: "elli", mode: "video_call",
      content: [{ type: "tool_use", id: "t1", name: "lookUp", input: { what: "pets" } }] }, { rootDir: root });
    expect(result).toMatchObject({ type: "tool_result", tool_use_id: "t1", is_error: false });
    expect(result.content).toContain("Captain Fizz");
    expect(result.content).not.toContain("Pickle Moon");
  });

  it("answers every lookUp a call turn made, past the limit too, so the follow-up request stays valid (review N1)", () => {
    const content = ["t1", "t2", "t3"].map(id => ({ type: "tool_use", id, name: "lookUp", input: { what: "pets" } }));
    const results = applyCompanionCoreToolUses({ childId: "lab-tova", companionId: "elli", mode: "video_call", content }, { rootDir: root });
    expect(results.map(result => result.tool_use_id)).toEqual(["t1", "t2", "t3"]);
    expect(results[2]).toMatchObject({ is_error: true, content: "skipped: limit" });
  });
});
