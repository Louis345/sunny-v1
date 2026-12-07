import Anthropic from "@anthropic-ai/sdk";
import { requestForModel } from "../../src/engine/plannerTransport";

/**
 * One ask, any company's model. Every contestant gets the same messages at the same effort; each answer comes back
 * as plain text with its token counts, so cost is compared on the same footing. Plain fetch for OpenAI and Google:
 * no new packages for a sandbox.
 */
export type Provider = "anthropic" | "openai" | "google";
export type Part = { type: "text"; text: string } | { type: "image"; pngBase64: string };
export type BenchMessage = { role: "user" | "assistant"; content: string | Part[] };
export type AskRequest = { model: string; maxOutput: number; effort: "high"; messages: BenchMessage[] };
export type AskResult = { text: string; inputTokens: number; outputTokens: number; stop: string };
export type AskDeps = { fetch?: typeof fetch; env?: Record<string, string | undefined>; anthropic?: Pick<Anthropic, "messages"> };

/** Dollars per million tokens, from each company's own pricing page (checked 2026-12-06). */
export const PRICES: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-fable-5-1": { input: 10, output: 50 },
  "claude-fable-5-2": { input: 8, output: 40 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "gpt-6.2-sol": { input: 2, output: 10 },
  "gemini-4-neon": { input: 3, output: 15 },
};

/** The names the kids' page shows. */
export const LABELS: Record<string, string> = {
  "claude-sonnet-5-5": "Sonnet 5.5", "claude-opus-5-5": "Opus 5.5", "claude-fable-5-2": "Fable 5.2", "claude-fable-5-1": "Fable 5.1",
  "gpt-6.2-sol": "GPT-6.2 Sol", "gemini-4-neon": "Gemini 4 Neon",
};
export const labelFor = (model: string) => LABELS[model] ?? model;

export function providerFor(model: string): Provider {
  if (model.startsWith("claude-")) return "anthropic";
  if (model.startsWith("gpt-")) return "openai";
  if (model.startsWith("gemini-")) return "google";
  throw new Error(`sandbox_unknown_provider:${model}`);
}

/** A model we cannot price never runs: a $0 cost column would lie (Law 4). */
export function costFor(model: string, inputTokens: number, outputTokens: number): number {
  const price = PRICES[model];
  if (!price) throw new Error(`sandbox_unknown_price:${model}`);
  return (inputTokens * price.input + outputTokens * price.output) / 1e6;
}

const keyFor = (env: Record<string, string | undefined>, name: string) => {
  const key = env[name]?.trim();
  if (!key) throw new Error(`sandbox_missing_key:${name}`);
  return key;
};
const parts = (content: BenchMessage["content"]): Part[] => typeof content === "string" ? [{ type: "text", text: content }] : content;

async function postJson(fetcher: typeof fetch, provider: Provider, url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  const response = await fetcher(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`sandbox_provider_failed:${provider}:${response.status}:${(await response.text()).slice(0, 200)}`);
  return response.json();
}

async function askOpenAI(request: AskRequest, fetcher: typeof fetch, env: Record<string, string | undefined>): Promise<AskResult> {
  const input = request.messages.map(message => ({
    role: message.role,
    content: parts(message.content).map(part => part.type === "text"
      ? { type: message.role === "assistant" ? "output_text" : "input_text", text: part.text }
      : { type: "input_image", image_url: `data:image/png;base64,${part.pngBase64}` }),
  }));
  const reply = await postJson(fetcher, "openai", "https://api.openai.com/v1/responses", { Authorization: `Bearer ${keyFor(env, "OPENAI_API_KEY")}` },
    { model: request.model, input, max_output_tokens: request.maxOutput, reasoning: { effort: request.effort } });
  const text = (reply.output ?? []).flatMap((item: any) => item.type === "message" ? (item.content ?? []).filter((c: any) => c.type === "output_text").map((c: any) => c.text) : []).join("\n");
  return { text, inputTokens: reply.usage?.input_tokens ?? 0, outputTokens: reply.usage?.output_tokens ?? 0, stop: String(reply.status ?? reply.incomplete_details?.reason ?? "") };
}

async function askGoogle(request: AskRequest, fetcher: typeof fetch, env: Record<string, string | undefined>): Promise<AskResult> {
  const contents = request.messages.map(message => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: parts(message.content).map(part => part.type === "text" ? { text: part.text } : { inlineData: { mimeType: "image/png", data: part.pngBase64 } }),
  }));
  // Streamed (2026-12-06): a long build without streaming outlived Node's 5-minute header timeout. Thought summaries
  // keep chunks flowing while it thinks; they never enter the answer.
  const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${request.model}:streamGenerateContent?alt=sse`, { method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": keyFor(env, "GEMINI_API_KEY") },
    body: JSON.stringify({ contents, generationConfig: { maxOutputTokens: request.maxOutput, thinkingConfig: { thinkingLevel: request.effort, includeThoughts: true } } }) });
  if (!response.ok) throw new Error(`sandbox_provider_failed:google:${response.status}:${(await response.text()).slice(0, 200)}`);
  const chunks = (await response.text()).split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => JSON.parse(line.slice(5)));
  const text = chunks.flatMap(chunk => chunk.candidates?.[0]?.content?.parts ?? []).filter((part: any) => typeof part.text === "string" && !part.thought).map((part: any) => part.text).join("");
  const candidate = [...chunks].reverse().find(chunk => chunk.candidates?.[0]?.finishReason)?.candidates?.[0];
  const usage = [...chunks].reverse().find(chunk => chunk.usageMetadata)?.usageMetadata ?? {};
  // Google bills thinking tokens as output.
  return { text, inputTokens: usage.promptTokenCount ?? 0, outputTokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0), stop: String(candidate?.finishReason ?? "") };
}

async function askAnthropic(request: AskRequest, client: Pick<Anthropic, "messages">): Promise<AskResult> {
  const messages = request.messages.map(message => ({
    role: message.role,
    content: typeof message.content === "string" ? message.content : message.content.map(part => part.type === "text"
      ? { type: "text" as const, text: part.text }
      : { type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data: part.pngBase64 } }),
  }));
  const message = await client.messages.stream(requestForModel({ model: request.model, max_tokens: request.maxOutput, output_config: { effort: request.effort }, messages } as Anthropic.Messages.MessageStreamParams)).finalMessage();
  const text = message.content.flatMap(block => block.type === "text" ? [block.text] : []).join("\n");
  return { text, inputTokens: message.usage?.input_tokens ?? 0, outputTokens: message.usage?.output_tokens ?? 0, stop: String(message.stop_reason ?? "") };
}

export async function askText(request: AskRequest, deps: AskDeps = {}): Promise<AskResult> {
  const env = deps.env ?? process.env, fetcher = deps.fetch ?? fetch;
  const provider = providerFor(request.model);
  if (provider === "openai") return askOpenAI(request, fetcher, env);
  if (provider === "google") return askGoogle(request, fetcher, env);
  return askAnthropic(request, deps.anthropic ?? new Anthropic({ apiKey: keyFor(env, "ANTHROPIC_API_KEY"), maxRetries: 0 }));
}
