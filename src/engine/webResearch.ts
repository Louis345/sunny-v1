import Anthropic from "@anthropic-ai/sdk";
import { claudeCostUsd } from "../shared/aiPriceTable";
import { requestPlannerMessage } from "./plannerTransport";

/** One AI reads the web and writes notes (contract 82). It is not a tutor: it is never told who she is or what she wrote. */
export type Research = { notes: string; sources: { title: string; url: string }[]; costUsd?: number };
const SEARCHES = 4, SEARCH_PRICE = 0.01;
const RESEARCH_TOOL = { type: "web_search_20260318", name: "web_search", max_uses: SEARCHES, allowed_callers: ["direct"] };

export async function searchWeb(question: string, model: string, stallMs: number): Promise<Research> {
  const message = await requestPlannerMessage(new Anthropic({ maxRetries: 0 }), { model, max_tokens: 16_000, tools: [RESEARCH_TOOL as unknown as Anthropic.Messages.Tool], messages: [{ role: "user", content: question }] }, { stallTimeout: stallMs, thinkingDisplay: "summarized" });
  const blocks = message.content as unknown as Array<{ type: string; text?: string; content?: unknown }>;
  const sources = new Map(blocks.filter(block => block.type === "web_search_tool_result" && Array.isArray(block.content)).flatMap(block => (block.content as { url?: string; title?: string }[]).filter(row => row.url).map(row => [row.url!, { title: (row.title || row.url!).slice(0, 200).trim(), url: row.url! }] as const)));
  const used = message.usage, searches = (used as { server_tool_use?: { web_search_requests?: number } }).server_tool_use?.web_search_requests ?? 0;
  const read = claudeCostUsd(model, { input: used.input_tokens, output: used.output_tokens, cacheRead: used.cache_read_input_tokens ?? 0, cacheWrite: used.cache_creation_input_tokens ?? 0 }) ?? 0;
  // A long search can pause before its notes (stop_reason pause_turn); with no notes the lesson is made without them.
  return { notes: blocks.filter(block => block.type === "text").map(block => block.text ?? "").join("").trim(), sources: [...sources.values()].slice(0, 12), costUsd: read + searches * SEARCH_PRICE };
}
