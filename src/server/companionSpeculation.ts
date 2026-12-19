/**
 * Think early, speak on time (duplex review 12/18). On the early end-of-turn signal the companion's Claude call starts,
 * but nothing leaves it: words, step and tool-call events are buffered, and every tool waits on a gate. When the turn is
 * confirmed with the same request, the turn's own runner attaches: the buffer replays through its normal path (answer
 * gate, expression tags, voice, help records) and the rest streams live. A resumed or changed turn discards it: the model
 * call is aborted and held tools are refused, so a discarded speculation leaves no word, write or emote behind.
 */
import type { RunAgentOptions } from "../agents/elli/run";

export type SpeculationEvents = Pick<RunAgentOptions, "onToken" | "onStepFinish" | "experimentalOnStepStart" | "experimentalOnToolCallStart">;
type ToolLike = { execute?: (...args: any[]) => unknown } & Record<string, unknown>;
type SpeculationState = "running" | "attached" | "discarded";

export type CompanionSpeculation = {
  readonly key: string;
  readonly startedAt: number;
  state(): SpeculationState;
  matches(key: string): boolean;
  attach(events: SpeculationEvents, signal: AbortSignal): Promise<string>;
  discard(reason: string): void;
};

export function startCompanionSpeculation(input: {
  key: string;
  tools: Record<string, unknown>;
  run: (run: { events: SpeculationEvents; tools: Record<string, unknown>; signal: AbortSignal }) => Promise<string>;
  now?: () => number;
}): CompanionSpeculation {
  const abort = new AbortController();
  let state: SpeculationState = "running";
  let sink: SpeculationEvents | null = null;
  const buffered: Array<(events: SpeculationEvents) => unknown> = [];
  let chain: Promise<unknown> = Promise.resolve();

  let openGate!: () => void;
  let refuseGate!: (error: Error) => void;
  const gate = new Promise<void>((resolve, reject) => { openGate = resolve; refuseGate = reject; });
  void gate.catch(() => undefined); // refused only on discard; each held tool sees the refusal itself

  // Events run in order: synchronously while nothing async is pending (so the first word is not a tick late), and
  // behind the pending step finish otherwise.
  let pending = 0;
  const deliver = (event: (events: SpeculationEvents) => unknown, target: SpeculationEvents): unknown => {
    if (pending === 0) {
      const out = event(target);
      if (!(out instanceof Promise)) return out;
      pending += 1;
      chain = out.finally(() => { pending -= 1; });
      return chain;
    }
    pending += 1;
    chain = chain.then(() => event(target)).finally(() => { pending -= 1; });
    return chain;
  };
  const forward = (event: (events: SpeculationEvents) => unknown): unknown => {
    if (state === "discarded") return undefined;
    if (!sink) { buffered.push(event); return undefined; }
    return deliver(event, sink);
  };
  const events: SpeculationEvents = {
    onToken: (text) => void forward((e) => e.onToken(text)),
    onStepFinish: async (step) => { await forward((e) => e.onStepFinish?.(step)); },
    experimentalOnStepStart: ((arg: never) => void forward((e) => (e.experimentalOnStepStart as ((a: never) => unknown) | undefined)?.(arg))) as never,
    experimentalOnToolCallStart: ((arg: never) => void forward((e) => (e.experimentalOnToolCallStart as ((a: never) => unknown) | undefined)?.(arg))) as never,
  };

  const tools: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(input.tools)) {
    const tool = value as ToolLike;
    tools[name] = typeof tool?.execute === "function"
      ? { ...tool, execute: async (...args: unknown[]) => { await gate; return tool.execute!(...args); } }
      : value;
  }

  const result = input.run({ events, tools, signal: abort.signal });
  void result.catch((error: unknown) => {
    if (state === "running") console.log(` 🎮 [speculation] [model-failed] reason=${error instanceof Error ? error.message : String(error)}`);
  });

  return {
    key: input.key,
    startedAt: (input.now ?? Date.now)(),
    state: () => state,
    matches: (key) => state === "running" && key === input.key,
    attach(target, signal) {
      if (state !== "running") throw new Error(`speculation_${state}`);
      state = "attached";
      sink = target;
      if (signal.aborted) abort.abort();
      else signal.addEventListener("abort", () => abort.abort(), { once: true });
      // Replay in order: buffered words land now; an async step finish chains the rest behind it.
      for (const event of buffered.splice(0)) void deliver(event, target);
      openGate();
      return result.then(async (text) => { await chain; return text; });
    },
    discard(reason) {
      if (state !== "running") return;
      state = "discarded";
      buffered.length = 0;
      refuseGate(new Error("speculation_discarded"));
      abort.abort();
      console.log(` 🎮 [speculation] [discarded] reason=${reason}`);
    },
  };
}
