import { describe, expect, it } from "vitest";
import { askText, costFor, PRICES, providerFor } from "./providers";

type Call = { url: string; init: { method?: string; headers?: Record<string, string>; body?: string } };
const fakeFetch = (reply: unknown, calls: Call[]) => (async (url: string, init: Call["init"]) => {
  calls.push({ url, init });
  return { ok: true, status: 200, json: async () => reply, text: async () => typeof reply === "string" ? reply : JSON.stringify(reply) };
}) as unknown as typeof fetch;

describe("one ask, any provider", () => {
  it("routes each contestant to its company", () => {
    expect(providerFor("claude-opus-5-5")).toBe("anthropic");
    expect(providerFor("gpt-6.2-sol")).toBe("openai");
    expect(providerFor("gemini-4-neon")).toBe("google");
    expect(() => providerFor("mystery-model")).toThrow(/sandbox_unknown_provider/);
  });

  it("asks OpenAI through the Responses API at the same effort and reads its tokens", async () => {
    const calls: Call[] = [];
    const reply = { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "<html>ok</html>" }] }], usage: { input_tokens: 120, output_tokens: 3400 } };
    const result = await askText({ model: "gpt-6.2-sol", maxOutput: 64000, effort: "high", messages: [{ role: "user", content: "Build a game" }] }, { fetch: fakeFetch(reply, calls), env: { OPENAI_API_KEY: "test-key" } });
    expect(calls[0]!.url).toBe("https://api.openai.com/v1/responses");
    const body = JSON.parse(calls[0]!.init.body!);
    expect(body).toMatchObject({ model: "gpt-6.2-sol", max_output_tokens: 64000, reasoning: { effort: "high" } });
    expect(JSON.stringify(body.input)).toContain("Build a game");
    expect(calls[0]!.init.headers!.Authorization).toBe("Bearer test-key");
    expect(result).toMatchObject({ text: "<html>ok</html>", inputTokens: 120, outputTokens: 3400 });
  });

  // 2026-12-06: a long Boss build waited past Node's 5-minute header timeout ("fetch failed"). Streaming sends
  // headers at once, so a long build never times out; the chunks are joined back into one answer.
  it("streams Google's Gemini API, joins the chunks, and bills thinking tokens as output", async () => {
    const calls: Call[] = [];
    const chunk = (body: unknown) => `data: ${JSON.stringify(body)}\r\n\r\n`;
    const reply = chunk({ candidates: [{ content: { parts: [{ text: "<html>" }] } }] })
      + chunk({ candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: "hi</html>" }] } }] })
      + chunk({ candidates: [{ finishReason: "STOP", content: { parts: [] } }], usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 2000, thoughtsTokenCount: 500 } });
    const result = await askText({ model: "gemini-4-neon", maxOutput: 64000, effort: "high", messages: [{ role: "user", content: "Build a game" }] }, { fetch: fakeFetch(reply, calls), env: { GEMINI_API_KEY: "test-key" } });
    expect(result.stop).toBe("STOP");
    expect(calls[0]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse");
    expect(calls[0]!.init.headers!["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(calls[0]!.init.body!);
    expect(body.generationConfig).toMatchObject({ maxOutputTokens: 64000, thinkingConfig: { thinkingLevel: "high" } });
    expect(result).toMatchObject({ text: "<html>hi</html>", inputTokens: 90, outputTokens: 2500 });
  });

  it("sends the repair screenshot to every provider, as an image", async () => {
    const messages = [
      { role: "user" as const, content: "Build a game" },
      { role: "assistant" as const, content: "<html>v1</html>" },
      { role: "user" as const, content: [{ type: "image" as const, pngBase64: "AAAA" }, { type: "text" as const, text: "Fix it" }] },
    ];
    const openai: Call[] = [], google: Call[] = [];
    await askText({ model: "gpt-6.2-sol", maxOutput: 1000, effort: "high", messages }, { fetch: fakeFetch({ output: [], usage: {} }, openai), env: { OPENAI_API_KEY: "k" } });
    await askText({ model: "gemini-4-neon", maxOutput: 1000, effort: "high", messages }, { fetch: fakeFetch({ candidates: [], usageMetadata: {} }, google), env: { GEMINI_API_KEY: "k" } });
    expect(openai[0]!.init.body).toContain("data:image/png;base64,AAAA");
    expect(google[0]!.init.body).toContain("\"mimeType\":\"image/png\"");
    expect(JSON.parse(google[0]!.init.body!).contents.map((row: { role: string }) => row.role)).toEqual(["user", "model", "user"]);
  });

  it("names the missing key instead of failing quietly", async () => {
    await expect(askText({ model: "gemini-4-neon", maxOutput: 10, effort: "high", messages: [{ role: "user", content: "x" }] }, { fetch: fakeFetch({}, []), env: {} })).rejects.toThrow(/sandbox_missing_key:GEMINI_API_KEY/);
  });

  it("names a provider error with its status", async () => {
    const failing = (async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => "model not found" })) as unknown as typeof fetch;
    await expect(askText({ model: "gpt-6.2-sol", maxOutput: 10, effort: "high", messages: [{ role: "user", content: "x" }] }, { fetch: failing, env: { OPENAI_API_KEY: "k" } })).rejects.toThrow(/sandbox_provider_failed:openai:404/);
  });
});

describe("cost is never a silent zero", () => {
  it("prices the new contestants from their companies' pages", () => {
    expect(PRICES["gpt-6.2-sol"]).toEqual({ input: 2, output: 10 });
    expect(PRICES["gemini-4-neon"]).toEqual({ input: 3, output: 15 });
    expect(PRICES["claude-fable-5-2"]).toEqual({ input: 8, output: 40 });
    expect(costFor("gpt-6.2-sol", 1_000_000, 1_000_000)).toBe(12);
  });

  it("refuses a model it cannot price", () => {
    expect(() => costFor("mystery-model", 10, 10)).toThrow(/sandbox_unknown_price:mystery-model/);
  });
});
