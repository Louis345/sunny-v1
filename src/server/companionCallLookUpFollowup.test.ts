import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const anthropic = vi.hoisted(() => ({
  createCalls: [] as Array<Record<string, unknown>>,
  streamCalls: [] as Array<Record<string, unknown>>,
  nextContent: [] as unknown[][],
}));

function nextContent(): unknown[] {
  return anthropic.nextContent.shift() ?? [{ type: "text", text: "Hi!" }];
}

vi.mock("@anthropic-ai/sdk", () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: {
      create: async (params: Record<string, unknown>) => {
        anthropic.createCalls.push(params);
        return { content: nextContent() };
      },
      stream: (params: Record<string, unknown>) => {
        anthropic.streamCalls.push(params);
        const content = nextContent();
        const handlers: Record<string, Array<(arg: string) => void>> = {};
        return {
          on(event: string, cb: (arg: string) => void) {
            (handlers[event] ??= []).push(cb);
            return this;
          },
          async finalMessage() {
            for (const block of content as Array<{ type: string; text?: string }>) {
              if (block.type === "text" && block.text) for (const cb of handlers.text ?? []) cb(block.text);
            }
            return { content };
          },
        };
      },
    },
  })),
}));

vi.mock("@elevenlabs/elevenlabs-js", () => ({
  ElevenLabsClient: vi.fn().mockImplementation(() => ({
    textToSpeech: { convert: vi.fn(async () => Buffer.from("mp3-bytes")) },
  })),
}));

vi.mock("./companionTalkStream", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./companionTalkStream")>();
  const createFake: typeof actual.createElevenLabsPcmSpeaker = () => ({
    connect: async () => {},
    sendText: () => {},
    finish: async () => {},
    stop: () => {},
  });
  return { ...actual, createElevenLabsPcmSpeaker: createFake };
});

import { setupRoutes } from "./routes";
import { claimCallFollowup } from "./companionCoreTools";

/**
 * Part 4b (12/16, one companion everywhere): lookUp's description says to speak to her first and then look things up.
 * On a call the follow-up model request ran only when the first reply had NO words, so a companion that said "let me
 * check" and called lookUp lost the result: she never heard what was looked up. Why the human would catch it: the
 * companion says "let me check" and then nothing. Why logs would not: lookUp logs [ok]; nothing logs a dropped result.
 * Why the lab missed it: call tests only covered tools used without words. Invariant: a turn with words and a lookUp
 * runs exactly one follow-up (tool results in, no tools out) and its words continue what she already heard; a
 * note-only turn with words still ends with no second request.
 */
function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function seedWren(root: string): void {
  writeJson(path.join(root, "children.config.json"), {
    defaultCompanionId: "elli",
    childCompanionIds: { wren: "elli" },
    childProfiles: { wren: { ttsName: "Wren" } },
    companions: { elli: { name: "Elli", vrmUrl: "/companions/elli.vrm", expressions: {}, faceCamera: { position: [0, 1.4, 0.8], target: [0, 1.4, 0] }, dopamineGames: [] } },
  });
  writeJson(path.join(root, "src/context/wren/learning_profile.json"), {
    demographics: { age: 8, grade: 3, diagnoses: [], learningStyle: "mixed", attentionSpan: "moderate", iepActive: false },
    sessionStats: { totalSessions: 0, totalWordsMastered: 0, currentStreak: 0 }, moodHistory: [], companionCurrency: 0,
  });
}

const lookUpPets = { type: "tool_use", id: "tu_look", name: "lookUp", input: { what: "pets" } };
const noteAboutHer = { type: "tool_use", id: "tu_note", name: "note", input: { kind: "about_her", text: "She likes snow forts." } };

type Block = { type: string; tool_use_id?: string };
const userBlocks = (params: Record<string, unknown> | undefined) =>
  ((params?.messages as Array<{ role: string; content: unknown }> | undefined) ?? []).flatMap((m) => (Array.isArray(m.content) ? (m.content as Block[]) : []));

describe("on a call, what she looks up reaches her next words", () => {
  const servers: Array<{ close: () => void }> = [];
  const roots: string[] = [];
  const originalCwd = process.cwd();
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.ELEVENLABS_API_KEY = "test-key";
    anthropic.createCalls.length = 0;
    anthropic.streamCalls.length = 0;
    anthropic.nextContent.length = 0;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-call-lookup-"));
    roots.push(root);
    seedWren(root);
    process.chdir(root);
  });

  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
    process.chdir(originalCwd);
    for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
    process.env = { ...originalEnv };
  });

  async function post(route: "talk" | "talk/stream", question: string): Promise<string> {
    const app = express();
    app.use(express.json({ limit: "2mb" }));
    setupRoutes(app);
    const server = app.listen(0);
    servers.push(server);
    const port = (server.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/companions/elli/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ childId: "wren", question, mode: "video_call", showroomTheme: "sky", callSource: "game_reward",
        relationshipState: "earned_reward", conversationIntent: "social" }),
    });
    expect(res.status).toBe(200);
    return res.text();
  }

  it("talk: words + lookUp run one follow-up with the result, and its words continue hers", async () => {
    anthropic.nextContent.push([{ type: "text", text: "Ooh, let me check!" }, lookUpPets]);
    // Even if the follow-up asked for another tool, there is no second follow-up.
    anthropic.nextContent.push([{ type: "text", text: "Your pets are napping." }, lookUpPets]);
    const body = JSON.parse(await post("talk", "How are my pets?"));
    expect(anthropic.createCalls).toHaveLength(2);
    expect(userBlocks(anthropic.createCalls[1])).toEqual(expect.arrayContaining([expect.objectContaining({ type: "tool_result", tool_use_id: "tu_look" })]));
    expect(anthropic.createCalls[1].tool_choice).toEqual({ type: "none" });
    expect(body.text).toBe("Ooh, let me check! Your pets are napping.");
  });

  it("talk/stream: the follow-up's words are streamed as a continuation", async () => {
    anthropic.nextContent.push([{ type: "text", text: "Ooh, let me check!" }, lookUpPets]);
    anthropic.nextContent.push([{ type: "text", text: "Your pets are napping." }]);
    const sse = await post("talk/stream", "How are my pets?");
    expect(anthropic.streamCalls).toHaveLength(1);
    expect(anthropic.createCalls).toHaveLength(1);
    expect(userBlocks(anthropic.createCalls[0])).toEqual(expect.arrayContaining([expect.objectContaining({ type: "tool_result", tool_use_id: "tu_look" })]));
    expect(sse).toContain("Ooh, let me check!");
    expect(sse).toContain(" Your pets are napping.");
  });

  it("words + note only: no second request (record-only rule)", async () => {
    anthropic.nextContent.push([{ type: "text", text: "Snow forts are the best!" }, noteAboutHer]);
    const body = JSON.parse(await post("talk", "I built a snow fort"));
    expect(anthropic.createCalls).toHaveLength(1);
    expect(body.text).toBe("Snow forts are the best!");
    anthropic.nextContent.push([{ type: "text", text: "Snow forts are the best!" }, noteAboutHer]);
    await post("talk/stream", "I built a snow fort");
    expect(anthropic.createCalls).toHaveLength(1);
  });

  it("the per-turn guard allows exactly one follow-up (Law 2)", () => {
    const guard = { count: 0 };
    claimCallFollowup(guard);
    expect(() => claimCallFollowup(guard)).toThrow("call_followup_limit_exceeded:2");
  });
});
