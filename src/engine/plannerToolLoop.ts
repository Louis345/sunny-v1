import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { assertPlannerResponseComplete, strictTool } from "./plannerTransport";
import { allowedValuesBlock, doorOf, plannerDoors, toolError, type ToolError } from "./plannerDoors";

/** One small locked tool (an instrument). The model fills in decisions; `run` is code: it stamps identity,
 * keeps the board so far, and answers. A mistake is an answer the model can fix, never a throw. */
export type ToolOutcome = { ok: true; result: unknown } | { ok: false; error: string | ToolError; code?: string };
export type PlannerTool<S, I = any> = {
  name: string;
  description: string;
  schema: z.ZodType<I>;
  /** Locked by default. A tool whose content is too large for the API's strict grammar sets false:
   * its handler still validates every field and answers mistakes in the conversation. */
  strict?: boolean;
  /** What the model is shown instead of the schema (the four doors: lists moved out, actions behind one field). */
  inputSchema?: Record<string, unknown>;
  run: (state: S, input: I) => ToolOutcome;
};
/** Types each handler's input from its own schema: `const tool = toolFor<State>(); tool({ ... })`. */
export const toolFor = <S>() => <Sch extends z.ZodType>(tool: Omit<PlannerTool<S, z.infer<Sch>>, "schema"> & { schema: Sch }): PlannerTool<S> => tool as PlannerTool<S>;
/** maxErrors counts consecutive turns that each held a mistake, not mistakes in total: every mistake goes back to the
 * model to fix (Ila board 13, 2026-11-23: three bad calls in one parallel turn ended the decision before it could read
 * them). maxCalls and maxTurns stay the runaway guard (Law 2). */
export type ToolLoopCaps = { maxCalls: number; maxErrors: number; maxTurns: number };
export const DEFAULT_TOOL_LOOP_CAPS: ToolLoopCaps = { maxCalls: 40, maxErrors: 3, maxTurns: 16 };
export type ToolLoopStop = "finished" | "cap_calls" | "cap_errors" | "cap_turns";
export type ToolLoopRequest = {
  model: string; max_tokens: number; system?: string;
  messages: Anthropic.Messages.MessageParam[];
  tools: Anthropic.Messages.Tool[];
  tool_choice: { type: "auto" };
};

export function plannerToolDefinitions(tools: ReadonlyArray<PlannerTool<any>>, opts: { unlocked?: boolean } = {}): Anthropic.Messages.Tool[] {
  return tools.map(tool => {
    const definition = { name: tool.name, description: tool.description, input_schema: (tool.inputSchema ?? z.toJSONSchema(tool.schema, { io: "input" })) as Anthropic.Messages.Tool.InputSchema };
    return tool.strict === false || opts.unlocked ? definition : strictTool(definition);
  });
}

const COUNT_ASK = "The board is accepted. One thing is missing before she sees it: her count for this homework. Call set_daily_goal, then set_test_plan, with your best estimate from her record. If no count applies (no open work, or the test is past), answer \"none\" without calling a tool and the board goes out as it is.";

/** How many runs a stage refused as "grammar too large" starts unlocked before it tries its strict tools again. */
export const STRICT_RETRY_AFTER_RUNS = 3;
/** Stages whose strict grammar the provider rejected as too large, with the unlocked starts left: the next few boards do
 * not pay for one rejected request first (2026-11-11), but the memory expires, so a grammar that shrank is strict again
 * without a server restart (P5, 2026-11-14). */
const GRAMMAR_TOO_LARGE = new Map<string, number>();

/** The Planner talks to Sunny through four tools (look, decide, build, finish; REL-01) over the stage's instruments
 * until the board is finished. Every call in a turn runs in order and all answers return together. Bounded by caps
 * (Law 2): a stuck conversation stops; it never loops or buys a correction. A saved turn that names an instrument
 * directly (asked before REL-01) still runs, through the same checks. */
export async function runPlannerToolLoop<S>(input: {
  label: string; prompt: string; model: string; maxTokens: number;
  /** Persona, and how the first message wraps the prompt (for example with the worksheet page). */
  system?: string; content?: (prompt: string) => Anthropic.Messages.MessageParam["content"];
  tools: ReadonlyArray<PlannerTool<S>>; state: S; finished: (state: S) => boolean;
  send: (request: ToolLoopRequest, turn: number) => Promise<Anthropic.Messages.Message>;
  caps?: ToolLoopCaps;
  /** This homework has open work and no count on her door yet: a finish with no plan asks once more for it. */
  countExpected?: boolean;
}): Promise<{ state: S; stats: { turns: number; calls: number; errors: number; stop: ToolLoopStop } }> {
  const caps = input.caps ?? DEFAULT_TOOL_LOOP_CAPS;
  const doors = plannerDoors(input.tools);
  const byName = new Map(doors.tools.map(tool => [tool.name, tool]));
  // The bounded allowed values the tools no longer carry open the conversation with the facts; all of it is cached,
  // so later turns re-read it cheaply.
  const allowed = allowedValuesBlock(doors.lists);
  const calling = doors.tools.some(tool => (tool.inputSchema as { properties?: { action?: unknown } } | undefined)?.properties?.action)
    ? `Calling the tools: ${doors.tools.map(tool => tool.name).join(", ")}. A tool with several actions takes the action's name in action and its fields in input; every action named above is called through its tool.` : "";
  const prompt = [input.prompt, calling, allowed].filter(Boolean).join("\n");
  const opening = input.content?.(prompt) ?? prompt;
  const blocks: Anthropic.Messages.ContentBlockParam[] = typeof opening === "string" ? [{ type: "text", text: opening }] : [...opening];
  blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: { type: "ephemeral" } } as Anthropic.Messages.ContentBlockParam;
  const messages: Anthropic.Messages.MessageParam[] = [{ role: "user", content: blocks }];
  // COST-01: every turn resends the whole conversation, so the newest message also carries a cache marker and each turn
  // pays full price only for what is new. One rolling marker plus the opening's: two, under the provider's four.
  let rolling: Anthropic.Messages.ContentBlockParam[] | undefined;
  const addTurn = (content: Anthropic.Messages.ContentBlockParam[]) => {
    if (rolling?.length) { const { cache_control: _, ...plain } = rolling[rolling.length - 1] as { cache_control?: unknown }; rolling[rolling.length - 1] = plain as Anthropic.Messages.ContentBlockParam; }
    content[content.length - 1] = { ...content[content.length - 1], cache_control: { type: "ephemeral" } } as Anthropic.Messages.ContentBlockParam;
    rolling = content;
    messages.push({ role: "user", content });
  };
  const unlockedLeft = GRAMMAR_TOO_LARGE.get(input.label) ?? 0;
  let unlocked = unlockedLeft > 0;
  if (unlocked) GRAMMAR_TOO_LARGE.set(input.label, unlockedLeft - 1);
  else if (GRAMMAR_TOO_LARGE.delete(input.label)) console.log(` 🎮 [planner-tools] [${input.label}] [strict-grammar-too-large] [memory-expired] retry-strict`);
  let tools = plannerToolDefinitions(doors.tools, { unlocked });
  if (unlocked) console.log(` 🎮 [planner-tools] [${input.label}] [strict-grammar-too-large] [start-unlocked] tools=${tools.length} left=${unlockedLeft - 1}`);
  // REL-01 step 1: what each board's conversation is made of, so growth is seen before it hurts.
  console.log(` 🎮 [planner-question] [size] label=${input.label} opening_chars=${prompt.length} tool_chars=${JSON.stringify(tools).length} tools=${tools.length}`);
  let turns = 0, calls = 0, errors = 0, erringTurns = 0, repeats = 0, size = JSON.stringify(messages).length;
  const read: string[] = [];
  const refused = new Set<string>();
  // Her count (owner 2026-12-21): a board for a homework with no count yet (countExpected) that would finish with no
  // plan asks for it once more. One extra turn at most (countAsked); no count, or a failed ask, is logged and never
  // holds back the board.
  const noCount = () => Boolean(input.countExpected) && doors.has("set_test_plan") && !(input.state as { dailyGoal?: { plan?: unknown } }).dailyGoal?.plan;
  let countAsked = false;
  const done = (stop: ToolLoopStop) => {
    if (stop === "finished" && noCount()) console.log(` 🎮 [test-plan] [missing] label=${input.label} asked_again=${countAsked}`);
    console.log(` 🎮 [planner-tools] [${input.label}] [${stop}] turns=${turns} calls=${calls} errors=${errors} repeat_errors=${repeats}`);
    return { state: input.state, stats: { turns, calls, errors, stop } };
  };
  while (true) {
    if (turns >= caps.maxTurns) return done("cap_turns");
    turns += 1;
    const ask = () => input.send({ model: input.model, max_tokens: input.maxTokens, ...(input.system ? { system: input.system } : {}), messages: structuredClone(messages), tools, tool_choice: { type: "auto" } }, turns);
    // A real child's history outgrew the provider's strict grammar (2026-11-10). REL-01 took every history list out of
    // the schemas, but the provider still refused the four doors live (2026-12-10, opus-5-5, long-history next board with
    // past weeks and claims; main's 16 strict tools were refused too), so the cause is not fixed and a refusal is an alarm:
    // this board goes out on the same tools unlocked (code checks every answer) and the next few start unlocked too.
    const response = await ask().catch(async (error: unknown) => {
      if (countAsked && input.finished(input.state)) { console.error(` 🎮 [test-plan] [ask-failed] label=${input.label} reason=${error instanceof Error ? error.message : String(error)}`); return null; }
      if (unlocked || !/compiled grammar is too large/i.test(error instanceof Error ? error.message : String(error))) throw error;
      unlocked = true; GRAMMAR_TOO_LARGE.set(input.label, STRICT_RETRY_AFTER_RUNS); tools = plannerToolDefinitions(doors.tools, { unlocked });
      console.error(` 🎮 [planner-tools] [grammar-too-large] [alarm] label=${input.label} turn=${turns} tools=${tools.length} tool_chars=${JSON.stringify(tools).length} this-board-unlocked`);
      return ask();
    });
    if (!response) return done("finished");
    // An answer to the extra ask that was cut off is a failed ask: the accepted board goes out without it.
    if (countAsked && input.finished(input.state) && ["max_tokens", "refusal", "model_context_window_exceeded", "pause_turn"].includes(response.stop_reason ?? "")) {
      console.error(` 🎮 [test-plan] [ask-failed] label=${input.label} reason=planner_response_${response.stop_reason}`);
      return done("finished");
    }
    assertPlannerResponseComplete(response);
    messages.push({ role: "assistant", content: response.content });
    const uses = response.content.filter((block): block is Anthropic.Messages.ToolUseBlock => block.type === "tool_use");
    if (!uses.length && countAsked && input.finished(input.state)) return done("finished");
    if (!uses.length) {
      errors += 1; erringTurns += 1;
      console.log(` 🎮 [planner-tools] [${input.label}] [text-only] turn=${turns}`);
      if (erringTurns >= caps.maxErrors) return done("cap_errors");
      addTurn([{ type: "text", text: "Use the tools to build the board. Call finish when it is complete." }]);
      continue;
    }
    const answers: Anthropic.Messages.ToolResultBlockParam[] = [];
    const countTurn = countAsked;
    let capped: ToolLoopStop | undefined;
    const errorsBefore = errors;
    for (const use of uses) {
      if (calls >= caps.maxCalls) { capped = "cap_calls"; break; }
      calls += 1;
      const door = byName.get(use.name);
      if (!door && doors.has(use.name)) console.log(` 🎮 [planner-tools] [${input.label}] [legacy-name] tool=${use.name} turn=${turns}`);
      // A door with several actions names one in `action`; a one-action door and a saved instrument call are the action.
      const multi = Boolean((door?.inputSchema as { properties?: { action?: unknown } } | undefined)?.properties?.action);
      const fields = (multi ? use.input : { action: door ? doors.actionOf(use.name) : use.name, input: use.input }) as { action?: unknown; input?: unknown };
      const action = typeof fields.action === "string" ? fields.action : use.name;
      // The extra ask is for the count alone: the accepted board is not rebuilt in it.
      const outcome: ToolOutcome = countTurn && action !== "set_daily_goal" && action !== "set_test_plan" ? { ok: false, error: "the board is already accepted; only set_daily_goal and set_test_plan run now" }
        : door ? door.run(input.state, use.input) : doors.run(input.state, use.name, use.input);
      const section = (fields.input as { section?: unknown } | undefined)?.section;
      if (outcome.ok && (use.name === "look" || doorOf(action) === "look")) read.push(`${action}${typeof section === "string" ? `:${section}` : ""}`);
      const error = outcome.ok ? undefined : typeof outcome.error === "string" ? toolError(outcome.code ?? "invalid_input", outcome.error) : outcome.error;
      console.log(` 🎮 [planner-tools] [${input.label}] [call] [${outcome.ok ? "ok" : "error"}] tool=${use.name}${action !== use.name ? `:${action}` : ""} turn=${turns}${error ? ` code=${error.code} reason=${error.message}` : ""}`);
      if (!error) { answers.push({ type: "tool_result", tool_use_id: use.id, content: JSON.stringify((outcome as { result: unknown }).result) }); continue; }
      errors += 1;
      // A mistake the Planner was told not to send again, sent again as it was: counted, so replays can measure it.
      const key = `${use.name}:${JSON.stringify(use.input)}`;
      if (refused.has(key)) { repeats += 1; console.log(` 🎮 [planner-tools] [repeat-error] label=${input.label} tool=${use.name} code=${error.code} turn=${turns} repeats=${repeats}`); }
      if (!error.retryable) refused.add(key);
      answers.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: JSON.stringify(error) });
    }
    if (capped) return done(capped);
    const askCount = !countAsked && turns < caps.maxTurns && input.finished(input.state) && noCount();
    if (askCount) countAsked = true;
    addTurn(askCount ? [...answers, { type: "text", text: COUNT_ASK }] : answers);
    const grown = JSON.stringify(messages).length;
    console.log(` 🎮 [planner-tools] [${input.label}] [turn-size] turn=${turns} added_chars=${grown - size} total_chars=${grown}`);
    size = grown;
    if (read.length) console.log(` 🎮 [planner-tools] [${input.label}] [sections-read] turn=${turns} ${read.join(",")}`);
    if (countTurn || (input.finished(input.state) && !askCount)) return done("finished");
    erringTurns = errors > errorsBefore ? erringTurns + 1 : 0;
    if (erringTurns >= caps.maxErrors) return done("cap_errors");
    if (errors > errorsBefore) console.log(` 🎮 [planner-tools] [${input.label}] [errors] [returned-to-model] turn=${turns} errors=${errors - errorsBefore} erring_turns=${erringTurns}/${caps.maxErrors}`);
  }
}
