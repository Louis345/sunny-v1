import { beforeEach, describe, expect, it, vi } from "vitest";
import { tool } from "ai";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { z } from "zod";

const model = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@ai-sdk/anthropic", () => ({ anthropic: vi.fn(() => model.current), createAnthropic: vi.fn(() => vi.fn(() => model.current)) }));
vi.mock("../agents/elli/tools/generateToolDocs", () => ({ ALL_TOOLS: {} }));

import { runAgent } from "../agents/elli/run";
import { COMPANION_SPOKEN_TURN_PROMPT } from "./companionTurnTaking";

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };

function modelStep(parts: Array<Record<string, unknown>>, finish: "stop" | "tool-calls") {
  return {
    stream: simulateReadableStream({
      chunks: [{ type: "stream-start", warnings: [] }, ...parts,
        { type: "finish", finishReason: { unified: finish, raw: finish }, usage }] as never[],
    }),
  };
}
const text = (id: string, words: string) => [
  { type: "text-start", id }, { type: "text-delta", id, delta: words }, { type: "text-end", id },
];
const recordCall = (toolName: string) => ({
  type: "tool-call", toolCallId: `call-${toolName}`, toolName,
  input: JSON.stringify({ evidenceText: "the gate clue was confusing" }),
});

describe("the companion speaks before she records", () => {
  // Human catch (Reina, 2026-11-04): replies took ~5.3s instead of ~2.2s; every slow
  // reply logged tool_steps=1. A record-only tool cost a whole second model round trip
  // before or after her words. Labs stubbed streamText and never ran the real tool loop.
  let events: string[];
  let releaseRecord: () => void;
  let tools: Record<string, unknown>;

  beforeEach(() => {
    events = [];
    const recorded = new Promise<void>((resolve) => { releaseRecord = resolve; });
    const record = (name: string) => tool({
      description: name, inputSchema: z.object({ evidenceText: z.string() }),
      execute: async () => { events.push(`${name}:started`); await recorded; events.push(`${name}:resolved`); return { ok: true }; },
    });
    tools = { recordProductIssue: record("recordProductIssue"), recordChildSignal: record("recordChildSignal") };
  });

  it("hears one reply: words stream before the record tool resolves, and no second model call follows", async () => {
    const doStream = vi.fn()
      .mockResolvedValueOnce(modelStep([...text("t1", "Oops, that gate was confusing. Try the blue one!"), recordCall("recordProductIssue")], "tool-calls"))
      .mockResolvedValueOnce(modelStep(text("t2", "I wrote that down for the grown-ups."), "stop"));
    model.current = new MockLanguageModelV3({ doStream });
    const spoken: string[] = [];
    const turn = runAgent({ history: [], userMessage: "This gate is broken.", profile: { systemPrompt: "Talk to Reina." } as never,
      tools: tools as never, quiet: true, onToken: (chunk) => { events.push("spoke"); spoken.push(chunk); } });
    await vi.waitFor(() => expect(events).toContain("recordProductIssue:started"));
    expect(events.indexOf("spoke")).toBeLessThan(events.indexOf("recordProductIssue:started"));
    releaseRecord();
    await turn;

    expect(spoken.join("")).toBe("Oops, that gate was confusing. Try the blue one!");
    expect(doStream).toHaveBeenCalledOnce();
  });

  it("still asks for her words when she recorded before speaking (exactly one spoken reply)", async () => {
    const doStream = vi.fn()
      .mockResolvedValueOnce(modelStep([recordCall("recordChildSignal")], "tool-calls"))
      .mockResolvedValueOnce(modelStep(text("t2", "You picked the dragon gate!"), "stop"));
    model.current = new MockLanguageModelV3({ doStream });
    releaseRecord();
    const spoken: string[] = [];
    await runAgent({ history: [], userMessage: "Dragon!", profile: { systemPrompt: "Talk to Reina." } as never,
      tools: tools as never, quiet: true, onToken: (chunk) => spoken.push(chunk) });

    expect(spoken.join("")).toBe("You picked the dragon gate!");
    expect(doStream).toHaveBeenCalledTimes(2);
  });

  // 12/16 (one companion, Part 2): the line "your turn ends when you call recordChildSignal" invited a record call
  // on conversation turns. Words-before-tools is enforced by the runtime above, not by the prompt.
  it("does not tell her a record call ends her turn", () => {
    expect(COMPANION_SPOKEN_TURN_PROMPT).not.toMatch(/turn ends when you call|recordChildSignal|recordProductIssue/i);
  });

  // Part 4b (12/16): lookUp's description says speak first, then look up. On the board the result must reach her:
  // a step with words and a lookUp is not record-only, so the model gets the result and continues. A note still ends it.
  it("continues after words + lookUp (one more model call, its words spoken after hers); words + note ends the turn", async () => {
    const lookUp = tool({ description: "lookUp", inputSchema: z.object({ what: z.string() }), execute: async () => "Her pet Pickle Moon is napping." });
    const note = tool({ description: "note", inputSchema: z.object({ kind: z.string(), text: z.string() }), execute: async () => ({ saved: true }) });
    const call = (toolName: string, input: Record<string, unknown>) => ({ type: "tool-call", toolCallId: `call-${toolName}`, toolName, input: JSON.stringify(input) });
    const doStream = vi.fn()
      .mockResolvedValueOnce(modelStep([...text("t1", "Let me check! "), call("lookUp", { what: "pets" })], "tool-calls"))
      .mockResolvedValueOnce(modelStep(text("t2", "Pickle Moon is napping."), "stop"));
    model.current = new MockLanguageModelV3({ doStream });
    const spoken: string[] = [];
    await runAgent({ history: [], userMessage: "How are my pets?", profile: { systemPrompt: "Talk to her." } as never,
      tools: { lookUp, note } as never, quiet: true, onToken: (chunk) => spoken.push(chunk) });
    expect(doStream).toHaveBeenCalledTimes(2);
    expect(spoken.join("")).toBe("Let me check! Pickle Moon is napping.");

    const noteStream = vi.fn()
      .mockResolvedValueOnce(modelStep([...text("t1", "Snow forts are the best!"), call("note", { kind: "about_her", text: "She likes snow forts." })], "tool-calls"))
      .mockResolvedValueOnce(modelStep(text("t2", "I noted that."), "stop"));
    model.current = new MockLanguageModelV3({ doStream: noteStream });
    await runAgent({ history: [], userMessage: "I built a snow fort", profile: { systemPrompt: "Talk to her." } as never,
      tools: { lookUp, note } as never, quiet: true, onToken: () => undefined });
    expect(noteStream).toHaveBeenCalledOnce();
  });
});
