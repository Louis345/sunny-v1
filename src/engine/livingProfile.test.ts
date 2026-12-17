import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openChart, type ChartDatabase } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordFact } from "../chart/spelling/record";
import { projectLivingProfile } from "../chart/livingProfile";

// 2026-11-11 owner: "the soul.md file, it's not static. It grows… maybe Reina hates wrestling. She gets hurt… her soul
// file updates with that context. So then she's not constantly reminded." Facts come from her own words in a call she
// opened, each with her exact quote; the newest fact on a topic is what everyone reads; a parent can retract one.
let root: string, db: ChartDatabase;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "living-profile-")); db = openChart("lab-living", { chartDir: root }); });
afterEach(() => { db.close(); fs.rmSync(root, { recursive: true, force: true }); });

const learned = (factId: string, topic: string, statement: string, quote: string, at: string, kind = "like") =>
  recordFact(db, "child.fact_learned", { factId, topic, kind, statement, quote, speaker: "caller_child", sessionId: "call-1", companionId: "hikari", sourceEventIds: ["companion_interaction_1"] } as never, { occurred_at: at });

it("the newest fact on a topic is current; the older one stays in her history", () => {
  learned("f1", "Wrestling", "Reina loves wrestling with her dad.", "I love wrestling with daddy", "2026-11-01T22:00:00.000Z");
  learned("f2", "wrestling", "Reina doesn't like wrestling anymore; she got hurt.", "I don't like wrestling anymore I got hurt", "2026-11-11T22:00:00.000Z", "dislike");
  learned("f3", "unicorns", "Reina likes unicorns.", "unicorns are the best", "2026-11-05T22:00:00.000Z");
  const profile = projectLivingProfile(exportEvents(db));
  expect(profile.current.map(fact => fact.factId)).toEqual(["f2", "f3"]);
  expect(profile.current[0]).toMatchObject({ topic: "wrestling", kind: "dislike", quote: "I don't like wrestling anymore I got hurt", learnedOn: "2026-11-11", replaces: ["f1"] });
  expect(profile.history.map(fact => fact.factId)).toEqual(["f1", "f3", "f2"]);
});

it("a parent retraction removes a wrong fact from what everyone reads, and the topic falls back to the one before", () => {
  learned("f1", "wrestling", "Reina loves wrestling.", "I love wrestling", "2026-11-01T22:00:00.000Z");
  learned("f2", "wrestling", "Reina hates wrestling.", "I hate wrestling", "2026-11-11T22:00:00.000Z", "dislike");
  recordFact(db, "child.fact_retracted", { factId: "f2", reason: "That was her sister talking." } as never);
  const profile = projectLivingProfile(exportEvents(db));
  expect(profile.current.map(fact => fact.factId)).toEqual(["f1"]);
  expect(profile.retracted).toEqual([{ factId: "f2", reason: "That was her sister talking." }]);
});

it("refuses a fact without her words, from anyone but the caller, or a retraction of a fact that does not exist", () => {
  expect(() => recordFact(db, "child.fact_learned", { factId: "x", topic: "t", kind: "like", statement: "s", quote: "", speaker: "caller_child", sessionId: "c", companionId: "elli", sourceEventIds: ["e"] } as never)).toThrow("chart_payload_invalid");
  expect(() => recordFact(db, "child.fact_learned", { factId: "y", topic: "t", kind: "like", statement: "s", quote: "q", speaker: "parent", sessionId: "c", companionId: "elli", sourceEventIds: ["e"] } as never)).toThrow("chart_payload_invalid");
  expect(() => recordFact(db, "child.fact_retracted", { factId: "missing", reason: "wrong" } as never)).toThrow("chart_fact_missing");
});

// Review S6 (12/16 branch): room-mic facts are saved as speaker "unknown" (an adult or sibling may have spoken). The
// newest fact on a topic became current whoever spoke, so an adult's line overheard in the room replaced the child's
// own words from a call. An unknown-speaker fact never supersedes her own words or a companion's note; it sits beside.
const heard = (factId: string, topic: string, statement: string, at: string, speaker = "unknown") =>
  recordFact(db, "child.fact_learned", { factId, topic, kind: "like", statement, quote: statement, speaker, sessionId: "room-1", companionId: "pal", sourceEventIds: ["turn_1"] } as never, { occurred_at: at });
it("an overheard fact sits beside her own words on the same topic and never replaces them", () => {
  learned("own", "kites", "Tess loves kites.", "I love kites", "2026-11-01T22:00:00.000Z");
  heard("room", "Kites", "She doesn't like kites anymore.", "2026-11-11T22:00:00.000Z");
  const profile = projectLivingProfile(exportEvents(db));
  expect(profile.current.map(fact => fact.factId).sort()).toEqual(["own", "room"]);
  expect(profile.current.find(fact => fact.factId === "own")!.replaces).toEqual([]);
  expect(profile.current.find(fact => fact.factId === "room")!.replaces).toEqual([]);
});
it("an overheard fact does not replace a companion's own note either; her newer words still replace older overheard ones", () => {
  heard("note", "kites", "She lit up talking about kites.", "2026-11-01T22:00:00.000Z", "companion_observation");
  heard("room-old", "kites", "She flies kites at the park.", "2026-11-02T22:00:00.000Z");
  heard("room-new", "kites", "She is bored of kites.", "2026-11-03T22:00:00.000Z");
  learned("own", "kites", "Tess still loves kites.", "I still love kites", "2026-11-04T22:00:00.000Z");
  const profile = projectLivingProfile(exportEvents(db));
  expect(profile.current.map(fact => fact.factId)).toEqual(["own"]);
  heard("room-latest", "kites", "She hates kites.", "2026-11-05T22:00:00.000Z");
  const after = projectLivingProfile(exportEvents(db));
  expect(after.current.map(fact => fact.factId).sort()).toEqual(["own", "room-latest"]);
});
