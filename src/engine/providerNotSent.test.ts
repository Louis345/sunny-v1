import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";

const roots: string[] = [];
afterAll(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const root = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-not-sent-")); roots.push(dir); return dir; };

// 2026-12-02 (human-caught: "the kids' sessions felt short"). On 12/1 Saori's network dropped and five stops' builds
// failed in 25 ms with "Connection error." They never reached the provider, so nothing was paid, but every one was
// saved as "outcome uncertain" and never sent again. Logs showed the receipts; nothing compared the 25 ms to a real
// build, and the lab only cut connections after sending. A request that never left is "not sent" and may go again.
it("marks a request that never reached the provider as not sent and sends it again with no approval; a timeout stays uncertain", async () => {
  const { runMathProviderStage } = await import("./adaptiveMathDiscovery");
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const request = { model: "m", max_tokens: 10, messages: [{ role: "user", content: "build her game" }] };
  const draftDir = path.join(root(), "draft"); let calls = 0;
  await expect(runMathProviderStage({ draftDir, stage: "game", model: "m", request,
    execute: async () => { calls++; throw new Anthropic.APIConnectionError({ message: "Connection error.", cause: Object.assign(new Error("fetch failed"), { cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.anthropic.com"), { code: "ENOTFOUND" }) }) }); } })).rejects.toThrow(/provider_outcome_uncertain:.*not_sent/);
  const receipt = fs.readdirSync(path.join(draftDir, "provider-receipts")).find(name => /^[a-f0-9]{64}\.json$/.test(name))!;
  expect(JSON.parse(fs.readFileSync(path.join(draftDir, "provider-receipts", receipt), "utf8")).status).toBe("not_sent");
  await expect(runMathProviderStage({ draftDir, stage: "game", model: "m", request,
    execute: async () => { calls++; return { content: [{ type: "text", text: "her game" }] }; } })).resolves.toMatchObject({ content: [{ text: "her game" }] });
  expect(calls).toBe(2);
  // A connection error with no "never connected" cause may have gone out after sending: uncertain, not sent again.
  const reset = path.join(root(), "draft-reset");
  await expect(runMathProviderStage({ draftDir: reset, stage: "game", model: "m", request,
    execute: async () => { throw new Anthropic.APIConnectionError({ message: "Connection error.", cause: Object.assign(new Error("socket"), { code: "ECONNRESET" }) }); } })).rejects.toThrow(/provider_outcome_uncertain:(?!.*not_sent)/);
  const sent = path.join(root(), "draft-timeout");
  await expect(runMathProviderStage({ draftDir: sent, stage: "game", model: "m", request,
    execute: async () => { throw new Anthropic.APIConnectionTimeoutError(); } })).rejects.toThrow("provider_outcome_uncertain");
  await expect(runMathProviderStage({ draftDir: sent, stage: "game", model: "m", request,
    execute: async () => { calls++; return { content: [] }; } })).rejects.toThrow("provider_outcome_uncertain");
  expect(calls).toBe(2);
});
