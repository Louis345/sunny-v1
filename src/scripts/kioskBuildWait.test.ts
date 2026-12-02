import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { runningBuilds, waitForBuildsBeforeQuit } from "./kioskBuildWait";

// 2026-12-02 (human-caught: "the kids' sessions felt short"). Closing the kiosk window twice quit Sunny at once and
// cut off Ila's next board mid-build (12/1, 8:14 pm); restarts cut off 3 of the 10 stops lost since 11/15. The log
// said "shutting-down" but nothing asked whether a board was building; the lab never closed the kiosk mid-build.
// Now the window closes at once and Sunny quits only after the boards being built are done (bounded wait).
afterEach(() => vi.restoreAllMocks());

it("finds boards being built from their live build leases, ignoring a dead owner's", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-build-wait-"));
  try {
    const lease = (child: string, homework: string, ownerPid: number) => {
      const dir = path.join(root, child, "homework/direct-drafts", homework);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "adaptive-generation-job.json.worker-lock"), JSON.stringify({ token: "t", ownerPid }));
    };
    lease("ila", "hw-math-1", 101); lease("reina", "hw-spelling-2", 202);
    expect(runningBuilds(root, pid => pid === 101)).toEqual(["ila/hw-math-1"]);
    expect(runningBuilds(path.join(root, "missing"), () => true)).toEqual([]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

it("waits until no board is building, and quits anyway after its last check", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const sleep = vi.fn(async () => undefined);
  const states = [["ila/hw-math-1"], ["ila/hw-math-1"], []];
  await expect(waitForBuildsBeforeQuit({ running: () => states.shift()!, sleep, checks: 5, everyMs: 1 })).resolves.toBe("finished");
  expect(sleep).toHaveBeenCalledTimes(2);
  await expect(waitForBuildsBeforeQuit({ running: () => [], sleep, checks: 5, everyMs: 1 })).resolves.toBe("none");
  const running = vi.fn(() => ["ila/hw-math-1"]);
  await expect(waitForBuildsBeforeQuit({ running, sleep, checks: 3, everyMs: 1 })).resolves.toBe("gave-up");
  expect(running).toHaveBeenCalledTimes(3);
});
