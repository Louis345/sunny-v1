import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { SessionDebugRecorder } from "./session-debug-recorder";

// 2026-12-04: CI failed with every test passing: a debug-log append threw ENOENT inside a turn-state change after the
// log folder was gone, and the throw ran through the session's state machine. A debug log must never break a session
// (Law 4: logged, never swallowed, never fatal). Why the lab missed it: only a late write after cleanup hits it.
describe("session debug recorder when its folder is gone", () => {
  it("keeps the session running and logs the failed write once", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-session-logs-"));
    const recorder = new SessionDebugRecorder({ rootDir: root, sessionId: "w1", childName: "Lab", subject: "spelling", mode: "diag", startedAt: new Date("2026-12-04T00:00:00Z"), command: "test", gitCommit: "abc", envFlags: {} });
    fs.rmSync(root, { recursive: true, force: true });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(() => recorder.recordEvent("turn", "state", { to: "IDLE" })).not.toThrow();
      expect(() => recorder.recordTranscript("assistant", "Hello there.")).not.toThrow();
      expect(() => recorder.recordError("late error")).not.toThrow();
      expect(() => recorder.recordGameTrace({ activityId: "word-radar", event: "tap" } as never)).not.toThrow();
      const lines = warn.mock.calls.flat().join("\n");
      expect(lines).toContain("[session-log] [write] [failed]");
      expect(lines.match(/\[session-log\] \[write\] \[failed\]/g)).toHaveLength(1);
    } finally { warn.mockRestore(); }
  });
});
