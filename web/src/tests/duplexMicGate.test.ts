import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// 12/18 duplex review: the walkie-talkie was one line, `if (isPlayingRef.current) return;`, which dropped every mic
// frame while Elli talked. The mic gate now goes through the duplex mode the server sends at session start.
describe("session mic gate follows the duplex mode", () => {
  const source = readFileSync(join(__dirname, "..", "hooks", "useSession.ts"), "utf8");
  it("drops mic frames during playback only through shouldSendMicFrame", () => {
    expect(source).toContain("shouldSendMicFrame({ playing: isPlayingRef.current, mode: duplexModeRef.current })");
    expect(source).not.toContain("Do not send it to\n          // Deepgram or use it to interrupt");
  });
  it("reads the mode from session_started", () => {
    expect(source).toMatch(/duplexModeRef\.current = readDuplexMode\(/);
  });
});
