import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { recordFact } from "../chart/spelling/record";
import { readSoulWithCurrentFacts } from "../profiles/soulCurrentFacts";
import { recordCompanionInteractionEvent } from "./companionInteractionMemory";
import { LOOK_UP_TOOL, applyCompanionCoreToolUses, showroomCallTools } from "./companionCoreTools";
import { runForgetChildFact } from "../scripts/forgetChildFact";
import { readLivingProfile } from "./livingProfileFacts";

// The living profile reaches the Planner through her soul, companions can recall older things on demand, and the owner
// removes a wrong fact with one command (2026-11-11).
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "living-readers-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  fs.mkdirSync(path.join(root, "src/context/lab-reina"), { recursive: true });
  fs.writeFileSync(path.join(root, "src/context/lab-reina/soul.md"), "# Reina\n## Favorite things\n- wrestling with dad\n");
  const db = openChart("lab-reina");
  const fact = (factId: string, topic: string, statement: string, quote: string, at: string) => recordFact(db, "child.fact_learned",
    { factId, topic, kind: "like", statement, quote, speaker: "caller_child", sessionId: "call", companionId: "hikari", sourceEventIds: ["e1"] } as never, { occurred_at: at });
  fact("f1", "wrestling", "Reina loves wrestling with her dad.", "I love wrestling", "2026-11-01T22:00:00.000Z");
  fact("f2", "wrestling", "Reina doesn't like wrestling anymore; she got hurt.", "I got hurt", "2026-11-11T22:00:00.000Z");
  db.close();
});
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

it("the Planner's soul carries what she said lately, ahead of the older profile", () => {
  const soul = readSoulWithCurrentFacts("lab-reina", { rootDir: root });
  expect(soul).toContain("Reina doesn't like wrestling anymore; she got hurt.");
  expect(soul).not.toContain("Reina loves wrestling with her dad.");
  expect(soul.indexOf("got hurt")).toBeLessThan(soul.indexOf("wrestling with dad"));
});

it("any companion can recall older things she said, with dates, including what a newer fact replaced", () => {
  recordCompanionInteractionEvent({ childId: "lab-reina", companionId: "elli", callSource: "showroom", relationshipState: "earned_reward", eventType: "companion_talk_completed",
    questionText: "my wrestling coach is mean", companionText: "Oh no.", commandCount: 0, visionUsed: false, createdAt: "2026-11-09T22:00:00.000Z" }, { rootDir: root });
  // 12/16 (Part 4): recallAboutHer became lookUp her_words, on every surface.
  expect(showroomCallTools({ mode: "video_call" }).map(tool => tool.name)).toContain(LOOK_UP_TOOL);
  const [result] = applyCompanionCoreToolUses({ childId: "lab-reina", companionId: "hikari", content: [{ type: "tool_use", id: "t1", name: LOOK_UP_TOOL, input: { what: "her_words", query: "wrestling" } }] }, { rootDir: root });
  expect(result.is_error).toBe(false);
  const lines = result.content.split("\n");
  expect(lines).toContain("- 2026-11-11, to hikari: Reina doesn't like wrestling anymore; she got hurt. Her words: \"I got hurt\"");
  expect(lines).toContain("- 2026-11-01, to hikari: Reina loves wrestling with her dad. Her words: \"I love wrestling\" (replaced by something newer she said)");
  expect(lines).toContain("- 2026-11-09, she said to elli: \"my wrestling coach is mean\"");
});

it("one command removes a wrong fact, and the topic falls back to the one before", async () => {
  const lines: string[] = [];
  await runForgetChildFact(["--child", "lab-reina", "--fact", "f2", "--reason", "That was her sister"], { log: line => lines.push(line) });
  expect(readLivingProfile("lab-reina")!.current.map(fact => fact.factId)).toEqual(["f1"]);
  await runForgetChildFact(["--child", "lab-reina", "--list"], { log: line => lines.push(line) });
  expect(lines.join("\n")).toContain("f1");
  await expect(runForgetChildFact(["--child", "lab-reina", "--fact", "f2"], { log: () => undefined })).rejects.toThrow("reason");
});

// Owner 2026-11-23: facts a child told her companions reached the older soul reader but not the chart's childVoice,
// which the learning-cycle Planner and the game builder read. Why the lab missed it: the test above checked only the
// older reader.
it("the chart's childVoice, which the Planner and game builder read, carries what she told her companions", async () => {
  const { getChildChart } = await import("../profiles/childChart");
  fs.writeFileSync(path.join(root, "src/context/lab-reina/learning_profile.json"), JSON.stringify({
    demographics: { age: 9, grade: 3, diagnoses: [], learningStyle: "mixed", attentionSpan: "moderate", iepActive: false },
    rewardPreferences: {}, sessionStats: { totalSessions: 0, totalWordsMastered: 0, currentStreak: 0 }, moodHistory: [] }));
  const aboutHer = getChildChart("lab-reina", { rootDir: root }).childVoice.aboutHer ?? "";
  expect(aboutHer).toContain("Reina doesn't like wrestling anymore; she got hurt.");
  expect(aboutHer).toContain('Her words: "I got hurt"');
  expect(aboutHer).not.toContain("Reina loves wrestling with her dad.");
});

// Owner 2026-12-03: the night before a test, the Planner cut a board to one stop because one sentence two days
// earlier ("I don't want to do this anymore", said while tired and partly to a parent) was labelled avoidance,
// negative. Why the human caught it: an underwhelming board the night before a test. Why the logs did not: the
// Planner gave the reason in words; nothing measured it. Why the lab missed it: no test asked which of her words
// reach the Planner as mood verdicts. Invariant: the Planner reads what she likes, never a mood label on her words.
it("the chart's childVoice carries what she likes, never mood verdicts on her words", async () => {
  const { getChildChart } = await import("../profiles/childChart");
  const { recordChildSignal } = await import("../engine/childSignals");
  fs.writeFileSync(path.join(root, "src/context/lab-reina/learning_profile.json"), JSON.stringify({
    demographics: { age: 9, grade: 3, diagnoses: [], learningStyle: "mixed", attentionSpan: "moderate", iepActive: false },
    rewardPreferences: {}, sessionStats: { totalSessions: 0, totalWordsMastered: 0, currentStreak: 0 }, moodHistory: [] }));
  const signal = (signalType: "stated_preference" | "theme_affinity" | "avoidance" | "frustration" | "autonomy_pushback" | "confidence" | "engagement", text: string) =>
    recordChildSignal({ childId: "lab-reina", activityId: "lab", domain: "math", signalType, dimension: "competition", valence: "negative", confidence: 0.8, evidenceText: text, source: "companion_micro_probe" }, { rootDir: root });
  signal("stated_preference", "likes wrestling games");
  signal("theme_affinity", "championship belts");
  for (const kind of ["avoidance", "frustration", "autonomy_pushback", "confidence", "engagement"] as const) signal(kind, `a ${kind} label`);
  const kinds = getChildChart("lab-reina", { rootDir: root }).childVoice.recentSignals.map(row => row.kind);
  expect(kinds).toEqual(["stated_preference", "theme_affinity"]);
});
