import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type FakeSpeakerRecord = {
  sent: string[];
  finished: boolean;
  stopped: boolean;
};

const anthropicState = vi.hoisted(() => ({
  streamCalls: [] as Array<Record<string, unknown>>,
  createCalls: [] as Array<Record<string, unknown>>,
  textDeltas: ["Hi ", "friend! ", "Let's chat."],
  finalContent: [{ type: "text", text: "Hi friend! Let's chat." }] as unknown[],
}));

const speakerState = vi.hoisted(() => ({
  created: [] as FakeSpeakerRecord[],
}));

vi.mock("@anthropic-ai/sdk", () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: {
      stream: (params: Record<string, unknown>) => {
        anthropicState.streamCalls.push(params);
        const handlers: Record<string, Array<(arg: string) => void>> = {};
        return {
          on(event: string, cb: (arg: string) => void) {
            (handlers[event] ??= []).push(cb);
            return this;
          },
          async finalMessage() {
            for (const delta of anthropicState.textDeltas) {
              for (const cb of handlers.text ?? []) cb(delta);
            }
            return { content: anthropicState.finalContent, stop_reason: anthropicState.finalContent.length ? "end_turn" : "max_tokens" };
          },
        };
      },
      create: async (params: Record<string, unknown>) => {
        anthropicState.createCalls.push(params);
        return { content: [{ type: "text", text: "Follow-up line." }] };
      },
    },
  })),
}));

vi.mock("./companionTalkStream", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./companionTalkStream")>();
  const createFake: typeof actual.createElevenLabsPcmSpeaker = (opts) => {
    const record: FakeSpeakerRecord = { sent: [], finished: false, stopped: false };
    speakerState.created.push(record);
    return {
      connect: async () => {},
      sendText: (chunk: string) => {
        record.sent.push(chunk);
      },
      finish: async () => {
        record.finished = true;
        opts.onAudioChunk("ZmFrZS1wY20=");
      },
      stop: () => {
        record.stopped = true;
      },
    };
  };
  return { ...actual, createElevenLabsPcmSpeaker: createFake };
});

import { callEffort } from "../shared/voiceEffort";
import { setupRoutes } from "./routes";

type SseFrame = { event: string; data: Record<string, unknown> };

function parseSseFrames(body: string): SseFrame[] {
  return body
    .split("\n\n")
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const eventLine = block.split("\n").find((line) => line.startsWith("event: "));
      const dataLine = block.split("\n").find((line) => line.startsWith("data: "));
      return {
        event: eventLine?.slice("event: ".length) ?? "",
        data: dataLine
          ? (JSON.parse(dataLine.slice("data: ".length)) as Record<string, unknown>)
          : {},
      };
    });
}

describe("POST /api/companions/:companionId/talk/stream", () => {
  const servers: Array<{ close: () => void }> = [];
  const roots: string[] = [];
  const originalCwd = process.cwd();
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.ELEVENLABS_API_KEY = "test-key";
    process.env.TTS_ENABLED = "true";
    delete process.env.SUNNY_COMPANION_TALK_MODEL;
    delete process.env.SUNNY_COMPANION_GAME_MODEL;
    delete process.env.SUNNY_CALL_EFFORT;
    anthropicState.streamCalls.length = 0;
    anthropicState.createCalls.length = 0;
    anthropicState.textDeltas = ["Hi ", "friend! ", "Let's chat."];
    anthropicState.finalContent = [{ type: "text", text: "Hi friend! Let's chat." }];
    speakerState.created.length = 0;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-talk-stream-route-"));
    roots.push(root);
    process.chdir(root);
  });

  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
    process.chdir(originalCwd);
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
    process.env = { ...originalEnv };
    vi.clearAllMocks();
  });

  async function postStream(body: Record<string, unknown>) {
    const app = express();
    app.use(express.json({ limit: "2mb" }));
    setupRoutes(app);
    const server = app.listen(0);
    servers.push(server);
    const port = (server.address() as AddressInfo).port;
    const res = await fetch(
      `http://127.0.0.1:${port}/api/companions/elli/talk/stream`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    return { status: res.status, contentType: res.headers.get("content-type"), body: await res.text() };
  }

  it("streams text deltas, audio chunks, and a done frame with latency spans", async () => {
    const result = await postStream({
      childId: "ila",
      question: "hi elli, how are you?",
      mode: "video_call",
      showroomTheme: "crystal",
      callSource: "dev_preview",
      relationshipState: "selected",
      conversationIntent: "social",
    });

    expect(result.status).toBe(200);
    expect(result.contentType).toContain("text/event-stream");
    const frames = parseSseFrames(result.body);
    const events = frames.map((frame) => frame.event);
    expect(events[0]).toBe("meta");
    expect(events).toContain("text_delta");
    expect(events).toContain("audio");
    expect(events).toContain("audio_done");
    expect(events[events.length - 1]).toBe("done");

    const meta = frames.find((frame) => frame.event === "meta")?.data;
    expect(meta?.model).toBe("claude-sonnet-5");
    expect(meta?.pcmSampleRate).toBe(24000);

    const done = frames.find((frame) => frame.event === "done")?.data;
    expect(done?.ok).toBe(true);
    expect(done?.text).toBe("Hi friend! Let's chat.");
    const spans = done?.latencySpans as Record<string, unknown>;
    expect(typeof spans.firstTokenMs).toBe("number");
    expect(typeof spans.requestToResponseMs).toBe("number");
    expect(spans.toolFollowupMs).toBe(0);

    expect(anthropicState.streamCalls).toHaveLength(1);
    expect(anthropicState.streamCalls[0]?.model).toBe("claude-sonnet-5");
    expect(anthropicState.createCalls).toHaveLength(0);
    expect(speakerState.created).toHaveLength(1);
    expect(speakerState.created[0]?.sent.join("")).toContain("Hi friend!");
    expect(speakerState.created[0]?.finished).toBe(true);
  });

  // Owner, 2026-12-23: on a call the companion answered late or not at all. Why the human caught it: a child introduced
  // someone and heard nothing. Why logs missed it: a reply with no words was logged as "completed", with no stop reason.
  // Why the lab missed it: no test looked at the call route's effort or word limit (only the board's voice).
  it("asks for a quick think and leaves room for words after it, first reply and follow-up", async () => {
    anthropicState.textDeltas = [];
    anthropicState.finalContent = [{ type: "tool_use", id: "tu_1", name: "companionAct", input: { type: "animate", payload: { animation: "wave", loop: false } } }];
    await postStream({ childId: "ila", question: "hello!", mode: "video_call", showroomTheme: "crystal", conversationIntent: "social" });
    for (const request of [anthropicState.streamCalls[0], anthropicState.createCalls[0]]) {
      expect(request?.output_config).toEqual({ effort: "low" });
      expect(request?.max_tokens).toBe(400);
    }
  });

  it("SUNNY_CALL_EFFORT changes it without a deploy, and the fast game model is never sent a field it refuses", async () => {
    process.env.SUNNY_CALL_EFFORT = "medium";
    const call = { childId: "ila", question: "hello!", mode: "video_call", showroomTheme: "crystal", conversationIntent: "social" };
    await postStream(call);
    expect(anthropicState.streamCalls[0]?.output_config).toEqual({ effort: "medium" });
    expect(callEffort("claude-haiku-4-5-20251001")).toEqual({});
  });

  it("logs why a reply ended, so a silent one is visible", async () => {
    const log = vi.spyOn(console, "log");
    anthropicState.textDeltas = [];
    anthropicState.finalContent = [];
    await postStream({ childId: "ila", question: "hello!", mode: "video_call", showroomTheme: "crystal", conversationIntent: "social" });
    expect(log.mock.calls.map((call) => String(call[0])).some((line) => line.includes("[companion-talk-stream] [reply] [silent]") && line.includes("stop=max_tokens"))).toBe(true);
    log.mockRestore();
  });

  it("runs the follow-up fallback and speaks its text when the stream is tool-only", async () => {
    anthropicState.textDeltas = [];
    anthropicState.finalContent = [
      {
        type: "tool_use",
        id: "tu_1",
        name: "companionAct",
        input: { type: "animate", payload: { animation: "wave", loop: false } },
      },
    ];

    const result = await postStream({
      childId: "ila",
      question: "hello!",
      mode: "video_call",
      showroomTheme: "crystal",
      conversationIntent: "social",
    });

    expect(result.status).toBe(200);
    const frames = parseSseFrames(result.body);
    const done = frames.find((frame) => frame.event === "done")?.data;
    expect(done?.text).toBe("Follow-up line.");
    expect(anthropicState.createCalls).toHaveLength(1);
    expect(speakerState.created[0]?.sent.join("")).toContain("Follow-up line.");
    const commands = done?.companionCommands as unknown[];
    expect(commands.length).toBe(1);
  });

  // Owner, 2026-12-06: the streamed call dropped shoppingEvent and the store facts, so the store never reached her in calls.
  // Why the human caught it: she said nothing about what was tried on her. Why logs missed it: the stream route logged no
  // closet facts. Why the lab missed it: only the non-streamed route's prompt was tested.
  it("gives her the closet and store facts in a streamed call, after the cached part (the stream used to drop them)", async () => {
    await postStream({
      childId: "showroom",
      question: "do you like it?",
      mode: "video_call",
      showroomTheme: "crystal",
      callSource: "dev_preview",
      relationshipState: "selected",
      shoppingEvent: { type: "try_on_started", itemId: "plum-ribbon-dress" },
      closetFacts: {
        screen: "store",
        coins: 240,
        wearing: { clothes: "Teal Ribbon Dress", head: null },
        tryingOn: ["Plum Ribbon Dress"],
        taste: { loves: ["purple"], dislikes: ["brown"] },
        wish: { name: "Plum Ribbon Dress", colour: "#c878ff", tier: "rare", price: 150 },
        items: [{ name: "Plum Ribbon Dress", slot: "clothes", colour: "#c878ff", tier: "rare", price: 150, owned: false, styleTags: ["purple"] }],
        event: "The child just tried the Plum Ribbon Dress on you.",
      },
    });
    const system = anthropicState.streamCalls[0]?.system as Array<{ text: string }>;
    expect(system[0].text).not.toContain("Closet and store facts");
    const facts = system.slice(1).map((block) => block.text).join("\n");
    expect(facts).toContain("Closet and store facts");
    expect(facts).toContain("Plum Ribbon Dress | clothes | #c878ff | rare | 150 coins | not owned");
    expect(facts).toContain("Live store event: the child just tried on item id=plum-ribbon-dress.");
  });

  it("refuses malformed closet facts", async () => {
    const result = await postStream({ childId: "showroom", question: "hi", mode: "video_call", closetFacts: { screen: "kitchen", coins: 1, items: [] } });
    expect(result.status).toBe(400);
    expect(result.body).toContain("invalid_closet_facts");
  });

  // Owner, 2026-11-21 (Nuance Labs comparison): Claude took 1.3–2.0 s to start each FaceTime reply. Why the human caught
  // it: a side-by-side call felt slow. Why logs missed it: cache use was never logged on this route. Why the lab missed
  // it: no test checked that the cached part of the prompt stays the same from one turn to the next.
  it("keeps the cached opening of the prompt identical across turns of one call, and times the context build", async () => {
    const base = { childId: "ila", mode: "video_call", showroomTheme: "crystal", callSource: "dev_preview", relationshipState: "selected" };
    await postStream({ ...base, question: "hi elli!", conversationIntent: "social" });
    const second = await postStream({ ...base, question: "can you see my dress?", conversationIntent: "visual", lastVisualSummary: "a blue dress" });
    const [first, next] = anthropicState.streamCalls.map((call) => call.system as Array<{ text: string; cache_control?: unknown }>);
    expect(first[0].cache_control).toEqual({ type: "ephemeral" });
    expect(next[0].text).toBe(first[0].text);
    expect(first[0].text).not.toContain("Conversation intent");
    expect(next.slice(1).map((block) => block.text).join("\n")).toContain("Conversation intent: visual.");
    const done = parseSseFrames(second.body).find((frame) => frame.event === "done")?.data;
    expect(typeof (done?.latencySpans as Record<string, unknown>).contextMs).toBe("number");
  });
});
