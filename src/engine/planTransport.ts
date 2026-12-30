import { spawn } from "node:child_process";
import os from "node:os";
import type Anthropic from "@anthropic-ai/sdk";

/**
 * Lessons written on the owner's Claude plan instead of the paid API (owner, 2026-12-24). The signed-in `claude` program
 * is asked for the same answer in the same shape; whoever asked cannot tell the difference. Only work that can wait is
 * sent here, never live talk. Off unless SUNNY_LESSONS_ON_PLAN=on. Null = it could not answer, and the caller uses the API.
 */
const LIMIT_MS = 15 * 60 * 1000;
type Params = Anthropic.Messages.MessageCreateParamsNonStreaming;
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 200);

export async function askOnPlan(params: Params): Promise<Anthropic.Messages.Message | null> {
  if (process.env.SUNNY_LESSONS_ON_PLAN !== "on") return null;
  const tools = (params.tools ?? []) as Anthropic.Messages.Tool[], said = inWords(params.messages), started = Date.now();
  if (!tools.length || !said || params.system) return null;
  const only = tools.length === 1 ? tools[0]! : null;
  const schema = only ? only.input_schema : { type: "object", required: ["choose"], properties: { choose: { type: "string", enum: tools.map((tool) => tool.name) }, ...Object.fromEntries(tools.map((tool) => [tool.name, tool.input_schema])) } };
  const how = only ? `Your answer is the input of ${only.name}: ${only.description ?? ""}`
    : `Your answer names one of these in "choose" and gives its input under that name:\n${tools.map((tool) => `- ${tool.name}: ${tool.description ?? ""}`).join("\n")}`;
  try {
    const out = JSON.parse(await run(["-p", "--model", params.model, "--output-format", "json", "--json-schema", JSON.stringify(schema), "--tools", "", "--setting-sources", "", "--no-session-persistence"], `${said}\n\n${how}`)) as { is_error?: boolean; result?: unknown; structured_output?: unknown; usage?: { input_tokens?: number; output_tokens?: number } };
    const answer = out.structured_output as Record<string, unknown> | undefined;
    if (out.is_error || !answer || typeof answer !== "object") throw new Error(`plan_no_answer ${String(out.result ?? "").slice(0, 120)}`);
    const name = only ? only.name : String(answer.choose), input = only ? answer : answer[name];
    if (!input || typeof input !== "object") throw new Error("plan_answer_incomplete");
    console.log(` 🎮 [plan-transport] [request] [received] model=${params.model} tool=${name} elapsed_ms=${Date.now() - started} output_tokens=${out.usage?.output_tokens ?? "unknown"} api_cost_usd=0`);
    // Usage is what the API bills, so it is zero: the plan paid.
    return { id: `plan-${started}`, type: "message", role: "assistant", model: params.model, stop_reason: "tool_use", stop_sequence: null, content: [{ type: "tool_use", id: `plan-${started}`, name, input }],
      usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } as unknown as Anthropic.Messages.Message;
  } catch (error) {
    console.warn(` 🎮 [plan-transport] [request] [used-api] model=${params.model} elapsed_ms=${Date.now() - started} reason=${reasonOf(error)}`);
    return null;
  }
}

/** The talk so far as one text: the program is asked afresh each turn, so what was looked up is told again. Null when it holds more than words. */
function inWords(messages: Params["messages"]): string | null {
  const parts = messages.flatMap(({ content }) => typeof content === "string" ? [content] : content.map((block) => block.type === "text" ? block.text
    : block.type === "tool_use" ? `You used ${block.name}: ${JSON.stringify(block.input)}` : block.type === "tool_result" && typeof block.content === "string" ? `It answered: ${block.content}`
    : block.type === "thinking" || block.type === "redacted_thinking" ? "" : null));
  return parts.includes(null) ? null : parts.filter(Boolean).join("\n\n");
}

/** Runs the program once. Her record goes in on its input, never on its command line; the API key is taken out, because with it the API would be billed. */
function run(args: string[], input: string): Promise<string> {
  const { ANTHROPIC_API_KEY: _key, ANTHROPIC_AUTH_TOKEN: _token, ...env } = process.env;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.SUNNY_CLAUDE_BIN || "claude", args, { cwd: os.tmpdir(), env, stdio: ["pipe", "pipe", "ignore"], timeout: LIMIT_MS });
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (part: string) => { out += part; });
    child.stdin.on("error", () => { /* it closed before reading: the exit below says why */ });
    child.on("error", reject);
    child.on("close", (code, signal) => (code === 0 || out.trim().startsWith("{") ? resolve(out) : reject(new Error(`plan_exit code=${code} signal=${signal}`))));
    child.stdin.end(input);
  });
}
