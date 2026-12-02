import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { maybeCompactCompanionInteractionMemory, recordCompanionInteractionEvent } from "./companionInteractionMemory";
import { readLivingProfile } from "./livingProfileFacts";

// Human catch (owner, 2026-12-02): a child told her companion about an outing she loved and nothing reached her chart;
// her boards kept an old interest from a hand-written profile. Replay of the real call: 0 facts proposed in 3 of 3 runs, because
// childFacts was an optional side field on the relationship-summary tool. Logs were silent on a zero; the lab
// (livingProfileFacts.test.ts) injected ready-made facts through a fake summarizer, so the real prompt was never measured.
// Invariant: what she says about herself is extracted by its own step, and a zero from real talk is visible.
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "child-fact-extraction-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

function talk(questionText: string, minute: number) {
  recordCompanionInteractionEvent({ childId: "lab-child", companionId: "matilda", callSource: "showroom", relationshipState: "earned_reward",
    eventType: "companion_talk_completed", questionText, companionText: "That sounds amazing!", commandCount: 0, visionUsed: false,
    createdAt: `2026-12-01T21:0${minute}:00.000Z` }, { rootDir: root });
}

// The relationship summary as the real model wrote it in the replay: the outing landed in the companion's private notes only.
const relationshipOnly = async () => ({
  lastSessionSummary: "She told her companion about her class trip.", lastEmotionalMoment: "Excited about the trip.",
  relationshipFacts: ["She went to the aquarium with her class"], favoriteMoments: [], companionSelfNotes: [],
});

it("saves what she said about herself even when the relationship summary has no facts (the replayed real call)", async () => {
  talk("So today my class went to the aquarium and I saw a sea turtle. It was so cool.", 0);
  talk("Okay. I think she should wear a blue scarf, and maybe some sparkly shoes.", 1);
  const seen: number[] = [];
  await maybeCompactCompanionInteractionMemory({ childId: "lab-child", companionId: "matilda" }, { rootDir: root, minEvents: 1,
    summarize: relationshipOnly,
    extractFacts: async ({ events }: { events: unknown[] }) => {
      seen.push(events.length);
      return [{ topic: "aquarium visit", kind: "life_event", judgment: "new", statement: "She went to the aquarium with her class and loved the sea turtle.",
        quote: "my class went to the aquarium", speaker: "child" }];
    },
  } as never);
  expect(seen).toEqual([2]);
  expect(readLivingProfile("lab-child")!.current.map((fact) => fact.topic)).toEqual(["aquarium visit"]);
});

it("logs when real talk yields no facts about her, so a silent zero is visible", async () => {
  const log = vi.spyOn(console, "log");
  talk("So today my class went to the aquarium and I saw a sea turtle. It was so cool.", 0);
  await maybeCompactCompanionInteractionMemory({ childId: "lab-child", companionId: "matilda" }, { rootDir: root, minEvents: 1,
    summarize: relationshipOnly, extractFacts: async () => [] } as never);
  expect(log.mock.calls.map((call) => call.join(" ")).join("\n"))
    .toMatch(/\[living-profile\] \[facts\] \[none\] child=lab-child companion=matilda spoken=1/);
});

it("the fact extractor's tool requires childFacts, so the model cannot skip it", async () => {
  const mod = await import("./childFactExtractor").catch(() => null) as { CHILD_FACTS_TOOL?: { input_schema: { required: string[] } } } | null;
  expect(mod?.CHILD_FACTS_TOOL?.input_schema.required).toContain("childFacts");
});
