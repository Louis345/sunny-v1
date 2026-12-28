/**
 * One persona per companion, on every surface (owner 12/16, one-companion milestone Part 2).
 *
 * Human catch: a child said "I'm sad" on her board; the companion logged it as a game signal and steered her
 * "back to work". The board persona was a second identity sheet ("study buddy", "a small dare back into the work")
 * that calls never saw, the shared base opened with a "Tutoring" mission, and the prompt listed frustration as
 * something to record. Logs showed the record call but nothing flagged that the persona itself pulled toward work;
 * no lab compared the board persona with the call persona.
 */
import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { companionPersonaMarkdown, readCompanionBaseMarkdown } from "../companions/loader";
import { buildShowroomTalkSystemPrompt } from "./companionShowroomTalk";
import { COMPANION_SPOKEN_TURN_PROMPT } from "./companionTurnTaking";
import { buildCarePlanSection } from "../agents/prompts/buildCarePlanSection";
import type { PsychologistStructuredOutput } from "../agents/psychologist/today-plan";
import { buildCurrentBoardSnapshot, buildCurrentBoardSnapshotContext } from "./currentBoardSnapshot";
import { prepareInstructionReadRequest } from "./urgentLearningSupport";

const srcDir = path.resolve(__dirname, "..");
/** The opening of her page: who she is. Her life items are looked up, not carried (companionHello.test.ts). */
const whoSheIs = (id: string) => fs.readFileSync(path.resolve(srcDir, "prompts/companions", id, "personality.md"), "utf8").split("## Her life")[0].trim();
const WITH_HER =
  "**With her.** You're her friend first, wherever you meet: on her board, in a game, on a call. She has schoolwork in Sunny and you know how it's going; helping her understand it and do it on her own is one of the things you do together. When she brings you something else (a feeling, a pet, a story), that's the conversation. When the work comes back is your call.";

async function boardPrompt(companionId: "elli" | "matilda", homework = "Assigned spelling words") {
  vi.stubEnv("ADVENTURE_MAP", "true");
  const { buildSessionPrompt } = await import("../agents/prompts");
  return buildSessionPrompt("synthetic-prompt-probe" as never, path.resolve(srcDir, "companions", `${companionId}.md`),
    homework, [], homework ? "homework" : "free", {});
}

function callPrompt(companionId: string, companionName: string, mode: "video_call" | "showroom" = "video_call") {
  return buildShowroomTalkSystemPrompt({ companionId, companionName, showroomTheme: "meadow", personality: "", mode });
}

afterEach(() => vi.unstubAllEnvs());

describe("one persona composition for each companion on every surface", () => {
  it.each([["elli", "Elli"], ["matilda", "Matilda"]] as const)("%s's board prompt and call prompt carry the same persona", async (id, name) => {
    const persona = companionPersonaMarkdown(id);
    expect(persona).toContain(whoSheIs(id));
    expect(persona).toContain(fs.readFileSync(path.resolve(srcDir, "companions", `${id}.md`), "utf8").trim());
    expect(persona).toContain(readCompanionBaseMarkdown());
    expect(await boardPrompt(id)).toContain(persona);
    expect(await boardPrompt(id, "")).toContain(persona);
    expect(callPrompt(id, name)).toContain(persona);
    expect(callPrompt(id, name, "showroom")).toContain(persona);
  });

  it("a call-only companion gets the same shared base and her own personality", () => {
    const persona = companionPersonaMarkdown("hikari");
    expect(persona).toContain(readCompanionBaseMarkdown());
    expect(persona).toContain(whoSheIs("hikari"));
    expect(callPrompt("hikari", "Hikari")).toContain(persona);
  });
});

describe("no persona pulls her back to work", () => {
  it("the shared base holds the owner's 'With her.' paragraph and no Tutoring mission", () => {
    const base = readCompanionBaseMarkdown();
    expect(base).toContain(WITH_HER);
    expect(base).not.toContain("**Tutoring.**");
  });

  it.each(["elli", "matilda"] as const)("%s's built prompts never dare her back into the work", async (id) => {
    const name = id === "elli" ? "Elli" : "Matilda";
    for (const prompt of [await boardPrompt(id), await boardPrompt(id, ""), callPrompt(id, name), callPrompt(id, name, "showroom")]) {
      expect(prompt).not.toMatch(/back into the work|dare back/i);
      expect(prompt).not.toMatch(/^\*\*Tutoring\.\*\*/m);
      expect(prompt).not.toMatch(/^- Role: .*study buddy inside Sunny$/m);
    }
  });
});

describe("a call does not describe board-only tools", () => {
  it.each([["elli", "Elli"], ["matilda", "Matilda"], ["hikari", "Hikari"]])("%s's call prompt names no board tool", (id, name) => {
    for (const prompt of [callPrompt(id, name), callPrompt(id, name, "showroom")]) {
      for (const tool of ["spellingHelp", "endSession", "recordChildSignal", "setSpeechRate"]) expect(prompt).not.toContain(tool);
    }
  });

  it("the board still carries the measurement truths and its own tools", async () => {
    const prompt = await boardPrompt("elli");
    expect(prompt).toContain("not the transcript, says whether she was right");
    expect(prompt).toContain("recorded as help");
    expect(prompt).toContain("spellingHelp");
    expect(prompt).toContain("setSpeechRate");
  });
});

describe("text another companion receives does not name Elli", () => {
  const plan: PsychologistStructuredOutput = {
    todaysPlan: [{ activity: "Compound spelling", priority: 1, required: true, reason: "Priority target", timeboxMinutes: 12, words: ["sun", "flower"] }],
    childProfile: "Needs visual anchors; short bursts.",
    stopAfter: "One solid success or 25 minutes.",
    rewardPolicy: "Game after 3 correct attempts.",
  } as PsychologistStructuredOutput;

  it("Matilda's board prompt, the care-plan section, the snapshot and the read request", async () => {
    expect(buildCarePlanSection(plan)).not.toContain("Elli");
    expect(await boardPrompt("matilda", "")).not.toMatch(/\bElli\b/);
    const snapshot = buildCurrentBoardSnapshot({ childId: "lab-child", sessionId: "one-persona",
      state: { game: "monster-stampede", currentWord: "myself", answerVisibility: "visible" } });
    expect(buildCurrentBoardSnapshotContext(snapshot)).not.toMatch(/\bElli\b/);
    const read = prepareInstructionReadRequest({ nodeId: "N1", activityId: "a", itemId: "i", prompt: "Which one?",
      requestCount: 1, answerVisibility: "hidden", previousRequestKey: null });
    expect(read?.prompt).not.toMatch(/\bElli\b/);
  });
});

describe("a feeling is not a learning signal, and no tool call ends her turn", () => {
  it("the record guidance lists no frustration or feelings as things to record", async () => {
    const prompt = await boardPrompt("elli");
    // 12/16 (Part 4): the kiosk's record guidance names note (and lookUp), never recordChildSignal.
    const probe = prompt.slice(prompt.indexOf("## Looking things up and noting"), prompt.indexOf("## Your tools"));
    expect(probe).toContain("note keeps what you noticed");
    expect(probe).toContain("a feeling she shares is about her, not about a game");
    expect(prompt).not.toContain("recordChildSignal");
    expect(probe).not.toMatch(/frustration|strong reaction/i);
  });

  it("the spoken-turn facts do not say a tool call ends her turn", async () => {
    expect(COMPANION_SPOKEN_TURN_PROMPT).not.toMatch(/turn ends when you call/i);
    expect(await boardPrompt("elli")).not.toMatch(/turn ends when you call/i);
  });
});
