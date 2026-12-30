import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestPlannerMessage } from "./plannerTransport";

/** Lessons written on the owner's Claude plan (2026-12-24): a stand-in for the claude program records what it was given. */
let dir = "";
const bin = (body: string) => { const file = path.join(dir, "claude"); fs.writeFileSync(file, `#!${process.execPath}\nconst fs=require("fs");const input=fs.readFileSync(0,"utf8");fs.writeFileSync(${JSON.stringify(path.join(dir, "seen.json"))},JSON.stringify({args:process.argv.slice(2),input,key:process.env.ANTHROPIC_API_KEY??null,token:process.env.CLAUDE_CODE_OAUTH_TOKEN??null}));\n${body}`, { mode: 0o755 }); vi.stubEnv("SUNNY_CLAUDE_BIN", file); };
const seen = () => JSON.parse(fs.readFileSync(path.join(dir, "seen.json"), "utf8")) as { args: string[]; input: string; key: string | null; token: string | null };
const good = (out: unknown) => `console.log(JSON.stringify({type:"result",subtype:"success",is_error:false,structured_output:${JSON.stringify(out)},usage:{input_tokens:12,output_tokens:34}}))`;
const tool = (name: string) => ({ name, description: `${name} it`, input_schema: { type: "object", properties: { word: { type: "string" } }, required: ["word"] } }) as Anthropic.Messages.Tool;
const api = { id: "from-api", content: [], stop_reason: "end_turn", usage: {} };
const create = vi.fn(async () => api), client = { messages: { stream: () => ({ on: () => {}, finalMessage: create }), create } } as unknown as Anthropic;
const ask = (tools = [tool("deliver")], onPlan = true) => requestPlannerMessage(client, { model: "claude-opus-5-6", max_tokens: 1000, tools, tool_choice: { type: "any" }, messages: [{ role: "user", content: "Make one." }] }, { onPlan });
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-plan-")); create.mockClear(); vi.stubEnv("SUNNY_LESSONS_ON_PLAN", "on"); vi.stubEnv("ANTHROPIC_API_KEY", "not-a-real-key"); vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", "not-a-real-token"); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(dir, { recursive: true, force: true }); });

describe("a lesson written on the plan", () => {
  it("never carries the API key, gives no tools or settings, and comes back as the tool's answer at no cost", async () => {
    bin(good({ word: "blorn" }));
    const message = await ask();
    expect(message.content).toEqual([expect.objectContaining({ type: "tool_use", name: "deliver", input: { word: "blorn" } })]);
    expect(message.usage).toMatchObject({ input_tokens: 0, output_tokens: 0 }); expect(create).not.toHaveBeenCalled();
    const { args, input, key, token } = seen();
    expect(key).toBeNull(); expect(token).toBe("not-a-real-token"); expect(input).toContain("Make one.");
    expect(args[args.indexOf("--tools") + 1]).toBe(""); expect(args[args.indexOf("--setting-sources") + 1]).toBe(""); expect(args[args.indexOf("--model") + 1]).toBe("claude-opus-5-6");
    expect(args.join(" ")).not.toContain("Make one."); // her record is never on a command line, where other programs can read it
  });
  it("lets it choose between two answers", async () => {
    bin(good({ choose: "decline", decline: { word: "no" } }));
    expect((await ask([tool("deliver"), tool("decline")])).content).toEqual([expect.objectContaining({ name: "decline", input: { word: "no" } })]);
  });
  it("keeps a tutor that looked something up on the plan, with what it asked and what came back", async () => {
    bin(good({ choose: "deliver", deliver: { word: "x" } }));
    const messages = [{ role: "user", content: [{ type: "text", text: "Make one." }] }, { role: "assistant", content: [{ type: "tool_use", id: "a", name: "look", input: { sql: "SELECT 7" } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "seven rows" }] }] as Anthropic.Messages.MessageParam[];
    const message = await requestPlannerMessage(client, { model: "claude-opus-5-6", max_tokens: 1000, tools: [tool("look"), tool("deliver")], messages }, { onPlan: true });
    expect(message.content).toEqual([expect.objectContaining({ name: "deliver" })]); expect(create).not.toHaveBeenCalled();
    expect(seen().input).toMatch(/Make one\..*look.*SELECT 7.*seven rows/s);
  });
  it.each([["the plan's limit is reached", `console.log(JSON.stringify({type:"result",is_error:true,result:"limit reached"}))`], ["it is not signed in", "process.exit(1)"], ["the answer is not one", `console.log("hello")`]])("uses the API and says so when %s", async (_why, body) => {
    bin(body); expect(await ask()).toBe(api);
    expect(vi.mocked(console.warn).mock.calls.flat().join(" ")).toContain("[plan-transport] [request] [used-api]");
  });
  it("uses the API when the program is not there, when the switch is off, and for every other request", async () => {
    vi.stubEnv("SUNNY_CLAUDE_BIN", path.join(dir, "nothing")); expect(await ask()).toBe(api);
    bin(good({ word: "x" })); expect(await ask(undefined, false)).toBe(api);
    vi.stubEnv("SUNNY_LESSONS_ON_PLAN", ""); expect(await ask()).toBe(api); expect(fs.existsSync(path.join(dir, "seen.json"))).toBe(false);
  });
});
