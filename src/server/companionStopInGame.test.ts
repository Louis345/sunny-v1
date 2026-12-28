import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { isOnlyStopWords } from "../shared/stopWords";
import { handleStop } from "./companionVoiceMute";

// Owner eval 11/22 (C6, homework surface): the companion talks on after "Stop". a5811f4c made her stop win on FaceTime
// only (web callTurnFloor). In a game, her speech barged in, but a bare "stop" then went to the companion as a new turn
// and was answered. Why the human caught it: Ila said stop and Elli kept talking. Why logs did not: a barge-in followed
// by a normal reply looks like any turn. Why the lab missed it: the stop test covered the call screen only.
describe("a bare stop ends her companion's turn in a game too, and is never answered", () => {
  it("one shared rule decides what a bare stop is, on the call and in a game", () => {
    expect(isOnlyStopWords("Stop.")).toBe(true);
    expect(isOnlyStopWords("wait wait")).toBe(true);
    expect(isOnlyStopWords("stop, what is 52 minus 3?")).toBe(false);
    expect(fs.readFileSync(path.join(process.cwd(), "web/src/utils/callTurnFloor.ts"), "utf8")).toMatch(/from "\.\.\/\.\.\/\.\.\/src\/shared\/stopWords"/);
  });

  it("the in-game turn path stops on a bare stop before any companion turn starts", () => {
    const session = fs.readFileSync(path.join(process.cwd(), "src/server/session-manager.ts"), "utf8");
    const stop = session.indexOf("handleStop(this, transcript, "), urgent = session.indexOf("state === \"IDLE\" &&\n      this.shouldSuppressTranscriptDuringKaraoke(transcript)");
    expect(stop).toBeGreaterThan(0);
    expect(stop).toBeLessThan(urgent);
    expect(session.slice(stop, stop + 80)).toMatch(/\)\) return;/);
  });

  it.each(["PROCESSING", "SPEAKING"])("cuts her off and asks her nothing (%s)", (state) => {
    const session = { companionPresence: "summoned", turnSM: { getState: () => state, clearPendingTranscript: vi.fn() }, bargeIn: vi.fn(), setCompanionPresence: vi.fn(), companion: { wakeNames: ["elli"] },
      debugRecorder: { recordTranscript: vi.fn() }, send: vi.fn(), voiceLatency: { discardLatest: vi.fn() } };
    expect(handleStop(session, "stop", false)).toBe(true);
    expect(session.bargeIn).toHaveBeenCalledWith("child_speech");
    expect(session.send.mock.calls.map(([type]) => type)).toEqual(["final"]); // a stop is not a mute
    expect(handleStop(session, "stop, what is 52 minus 3?", false)).toBe(false);
  });
});
