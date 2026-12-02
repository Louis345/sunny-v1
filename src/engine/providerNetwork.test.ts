import { expect, it, vi } from "vitest";
import { waitForProviderNetwork } from "./providerNetwork";

// 2026-12-02: a repair waits for the provider to be reachable, checking a bounded number of times (Law 2).
it("waits until the provider is reachable, and gives up after its last check", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const sleep = vi.fn(async () => undefined);
  const answers = [false, false, true];
  await expect(waitForProviderNetwork({ checks: 5, everyMs: 1, sleep, reachable: async () => answers.shift()! })).resolves.toBe(true);
  expect(sleep).toHaveBeenCalledTimes(2);
  const reachable = vi.fn(async () => false);
  await expect(waitForProviderNetwork({ checks: 3, everyMs: 1, sleep, reachable })).resolves.toBe(false);
  expect(reachable).toHaveBeenCalledTimes(3);
});
