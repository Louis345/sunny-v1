import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// Part 5c (12/16), A7. Human catch: in a homework session an adult's words near the kiosk were saved as the child's own
// fact, and the child's "I'm sad" was saved twice. Why the human caught it: the parent knew who had said it and saw the
// fact twice. Why the logs did not: each save logged `[fact] [recorded]` with no speaker evidence and no source id, so a
// duplicate and an adult quote looked like two good facts. Why the lab missed it: the test that "proved" adult talk is
// dropped used a fake extractor that already answered someone_else, and no test sent one utterance down both paths.
// Invariant: the code, not the model, decides who said it, and the same fact from one spoken event is saved once.
// Part 5d (review catch): "one event, one fact" over-corrected and lost the second fact in "I have a turtle and I hate
// broccoli"; no lab sent a two-fact sentence. Identity is now event + fact.
const extract = vi.hoisted(() => vi.fn());
vi.mock("./childFactExtractor", async (original) => ({ ...(await original<object>()), extractChildFactsWithHaiku: extract }));

import { maybeCompactCompanionInteractionMemory, recordCompanionInteractionEvent } from "./companionInteractionMemory";
import { readLivingProfile, recordLivingFactsFromCall, saveSessionChildFacts } from "./livingProfileFacts";
import { RoomTalkBuffer, saveSessionChildFacts as saveRoomTalkFacts } from "./roomTalk";
import { recordActivityCompanionHelp } from "./urgentLearningSupport";

const CHILD = "lab-wren";
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "honest-facts-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  extract.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

const summarize = async () => ({ lastSessionSummary: "They talked.", lastEmotionalMoment: "Quiet.", relationshipFacts: [], favoriteMoments: [], companionSelfNotes: [] });
// The turn starts its own background compaction (below threshold); let it finish so the one-at-a-time guard is free.
const settle = () => new Promise(resolve => setTimeout(resolve, 20));
const homeworkTurn = (text: string) => recordActivityCompanionHelp({ childId: CHILD, companionId: "elli", userMessage: text, companionText: "I'm listening.",
  snapshot: null, presence: "summoned" as never, mode: "conversation" as never, activityOnScreen: false, sessionId: "lab-session" });

it("A7: an adult's line in a room transcript never becomes her own fact, even when the model says the child said it", async () => {
  extract.mockResolvedValue([{ topic: "pears", kind: "like", judgment: "new", statement: "She loves pears.", quote: "she loves pears", speaker: "child" }]);
  await saveSessionChildFacts([], [{ at: "2026-12-16T18:00:00.000Z", text: "Grown-up here, she loves pears" }], { childId: CHILD, companionId: "elli", sessionId: "lab-session" });
  const facts = readLivingProfile(CHILD)?.history ?? [];
  expect(facts.filter(fact => fact.speaker === "caller_child")).toEqual([]);
  expect(facts.every(fact => fact.speaker === "unknown")).toBe(true);
});

it("homework talk is heard by the room mic: a fact from it is speaker unknown; a call turn of hers is caller_child", async () => {
  homeworkTurn("I'm sad today");
  await settle();
  extract.mockResolvedValue([{ topic: "mood", kind: "feeling", judgment: "new", statement: "She felt sad.", quote: "I'm sad today", speaker: "child" }]);
  await maybeCompactCompanionInteractionMemory({ childId: CHILD, companionId: "elli" }, { rootDir: root, minEvents: 1, summarize });
  recordCompanionInteractionEvent({ childId: CHILD, companionId: "hikari", callSource: "showroom", relationshipState: "selected", eventType: "companion_talk_completed",
    questionText: "I got a new bike", companionText: "Cool!", commandCount: 0, visionUsed: false }, { rootDir: root });
  extract.mockResolvedValue([{ topic: "bike", kind: "life_event", judgment: "new", statement: "She got a new bike.", quote: "I got a new bike", speaker: "child" }]);
  await maybeCompactCompanionInteractionMemory({ childId: CHILD, companionId: "hikari" }, { rootDir: root, minEvents: 1, summarize });

  const byTopic = Object.fromEntries(readLivingProfile(CHILD)!.current.map(fact => [fact.topic, fact.speaker]));
  expect(byTopic).toEqual({ mood: "unknown", bike: "caller_child" });
});

it("A7: one utterance through both paths (turn memory and session end) becomes one fact", async () => {
  const sad = "I'm sad today";
  homeworkTurn(sad);
  await settle();
  extract.mockResolvedValue([{ topic: "mood", kind: "feeling", judgment: "new", statement: "She felt sad.", quote: sad, speaker: "child" }]);
  await maybeCompactCompanionInteractionMemory({ childId: CHILD, companionId: "elli" }, { rootDir: root, minEvents: 1, summarize });

  // Session end: before 5c it sent her companion lines to the extractor again under new ids ("sadness" beside "mood").
  extract.mockResolvedValue([{ topic: "sadness", kind: "feeling", judgment: "new", statement: "She said she was sad.", quote: sad, speaker: "child" }]);
  await saveRoomTalkFacts(new RoomTalkBuffer(), { childId: CHILD, companionId: "Elli", sessionId: "lab-session" });

  expect(readLivingProfile(CHILD)!.history.map(fact => fact.topic)).toEqual(["mood"]);
  expect(extract).toHaveBeenCalledOnce();
});

it("the same fact from the same spoken event is saved once, however often it is proposed (logged)", () => {
  const events = [{ id: "turn-1", createdAt: "2026-12-16T18:00:00.000Z", questionText: "I have a turtle named Pebble", heardBy: "call" as const }];
  const fact = { topic: "pets", kind: "other", statement: "She has a turtle.", quote: "I have a turtle", speaker: "child" };
  expect(recordLivingFactsFromCall({ childId: CHILD, companionId: "elli", events, proposed: [fact] })).toBe(1);
  const log = vi.spyOn(console, "log");
  expect(recordLivingFactsFromCall({ childId: CHILD, companionId: "elli", events,
    proposed: [fact, { ...fact, statement: "She has a pet turtle.", quote: "turtle" }, { ...fact, topic: "Pets " }] })).toBe(0);
  expect(log.mock.calls.flat().join("\n")).toMatch(/\[living-profile\] \[fact\] \[dropped\].*reason=already_extracted/);
  expect(readLivingProfile(CHILD)!.history).toHaveLength(1);
});

it("one sentence carrying two different facts keeps both (Part 5d)", () => {
  const events = [{ id: "turn-2", createdAt: "2026-12-16T18:05:00.000Z", questionText: "I have a turtle named Pebble and I hate broccoli", heardBy: "call" as const }];
  expect(recordLivingFactsFromCall({ childId: CHILD, companionId: "elli", events, proposed: [
    { topic: "pets", kind: "other", statement: "She has a turtle named Pebble.", quote: "turtle named Pebble", speaker: "child" },
    { topic: "food", kind: "dislike", statement: "She hates broccoli.", quote: "I hate broccoli", speaker: "child" },
  ] })).toBe(2);
  // A later run over the same sentence adds a third, different fact and repeats neither.
  expect(recordLivingFactsFromCall({ childId: CHILD, companionId: "elli", events, proposed: [
    { topic: "food", kind: "dislike", statement: "She hates broccoli.", quote: "hate broccoli", speaker: "child" },
    { topic: "pet name", kind: "other", statement: "Her turtle is called Pebble.", quote: "named Pebble", speaker: "child" },
  ] })).toBe(1);
  expect(readLivingProfile(CHILD)!.history).toHaveLength(3);
});
