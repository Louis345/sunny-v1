// Duplex step "think early, speak on time" (owner approved 12/18). Kiosk logs 12/11-12/16: the companion conversation
// held every early end-of-turn for ~750 ms (p50 751 ms, cap 750) before Claude was even called. The speculation starts
// Claude on the early signal but lets nothing out (no word, no tool, no emote) until the turn is confirmed; a resumed or
// changed turn discards it with no trace. These tests pin that boundary.
import { describe, expect, it, vi } from "vitest";
import { startCompanionSpeculation, type SpeculationEvents } from "./companionSpeculation";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
}

function sink() {
  const seen: string[] = [];
  const events: SpeculationEvents = {
    onToken: (t) => { seen.push(`token:${t}`); },
    onStepFinish: async () => { seen.push("step"); },
    experimentalOnStepStart: () => { seen.push("stepStart"); },
    experimentalOnToolCallStart: () => { seen.push("toolStart"); },
  };
  return { seen, events };
}

describe("companion speculation", () => {
  it("buffers words until attach, then replays them in order and forwards the rest", async () => {
    const more = deferred();
    const spec = startCompanionSpeculation({
      key: "k",
      tools: {},
      run: async ({ events }) => {
        events.onToken("Hi ");
        events.onToken("there");
        await more.promise;
        events.onToken("!");
        await events.onStepFinish?.({} as never);
        return "Hi there!";
      },
    });
    await Promise.resolve();
    const { seen, events } = sink();
    const done = spec.attach(events, new AbortController().signal);
    expect(seen).toEqual(["token:Hi ", "token:there"]);
    more.resolve();
    await expect(done).resolves.toBe("Hi there!");
    expect(seen).toEqual(["token:Hi ", "token:there", "token:!", "step"]);
  });

  it("holds every tool until attach: nothing a tool does happens during speculation", async () => {
    const execute = vi.fn(async () => "saved");
    let toolPromise: Promise<unknown> | undefined;
    const spec = startCompanionSpeculation({
      key: "k",
      tools: { note: { description: "d", execute } },
      run: async ({ tools }) => {
        toolPromise = (tools.note as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute({}, {});
        return String(await toolPromise);
      },
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(execute).not.toHaveBeenCalled();
    const result = spec.attach(sink().events, new AbortController().signal);
    await expect(result).resolves.toBe("saved");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("discard aborts the model call and refuses held tools, and never calls the sink", async () => {
    const execute = vi.fn(async () => "saved");
    let signal: AbortSignal | undefined;
    let toolResult: Promise<unknown> | undefined;
    const spec = startCompanionSpeculation({
      key: "k",
      tools: { note: { description: "d", execute } },
      run: async (input) => {
        signal = input.signal;
        input.events.onToken("Hello");
        toolResult = (input.tools.note as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute({}, {});
        await toolResult.catch(() => undefined);
        return "";
      },
    });
    await new Promise((r) => setTimeout(r, 5));
    spec.discard("turn_resumed");
    expect(signal?.aborted).toBe(true);
    await expect(toolResult).rejects.toThrow(/speculation_discarded/);
    expect(execute).not.toHaveBeenCalled();
    expect(spec.state()).toBe("discarded");
    expect(() => spec.attach(sink().events, new AbortController().signal)).toThrow(/discarded/);
  });

  it("an abort after attach (barge-in) aborts the model call", async () => {
    let signal: AbortSignal | undefined;
    const spec = startCompanionSpeculation({
      key: "k",
      tools: {},
      run: async (input) => {
        signal = input.signal;
        await new Promise((r) => setTimeout(r, 20));
        return "";
      },
    });
    const turnAbort = new AbortController();
    const done = spec.attach(sink().events, turnAbort.signal);
    turnAbort.abort();
    expect(signal?.aborted).toBe(true);
    await done;
  });

  it("matches only the same key, once", () => {
    const spec = startCompanionSpeculation({ key: "same", tools: {}, run: async () => "" });
    expect(spec.matches("other")).toBe(false);
    expect(spec.matches("same")).toBe(true);
    spec.attach(sink().events, new AbortController().signal);
    expect(spec.matches("same")).toBe(false);
  });

  it("a speculation whose model call fails before attach rethrows on attach so the turn can run normally", async () => {
    const spec = startCompanionSpeculation({ key: "k", tools: {}, run: async () => { throw new Error("overloaded"); } });
    await new Promise((r) => setTimeout(r, 5));
    await expect(spec.attach(sink().events, new AbortController().signal)).rejects.toThrow("overloaded");
  });
});
