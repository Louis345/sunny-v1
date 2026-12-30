import { describe, expect, it, vi } from "vitest";
import { callGameLines, resolveCallGame } from "./companionCallGameFacts";
import { buildShowroomTalkSystemPrompt, resolveShowroomTalkRequest } from "./companionShowroomTalk";

// 2026-12-23: a full-screen game on a call (chess, sea battle) told the page its state and the page dropped it, so the
// companion talked over a game she could not see. The human caught it by asking; no log said what she was told; the lab
// only covered the two small tray games, which have their own path.
const GAME = { name: "Sea Battle", fullScreen: true, facts: ["It is the child's turn to fire.", "Last shot: the child missed."] };

describe("the game on her call screen, as her companion is told it", () => {
  it("carries the game's own facts into the call prompt, on this turn only", () => {
    const resolved = resolveShowroomTalkRequest(
      { childId: "demo-child", companionId: "elli", question: "who is winning?", mode: "video_call", voiceId: "v1", callGame: GAME },
      { routeCompanionId: "elli", voiceOptions: [{ id: "v1", name: "one" } as never], fallbackVoiceId: "v1" },
    );
    if (!resolved.ok) throw new Error(resolved.error);
    expect(resolved.request.callGame).toEqual(GAME);
    const prompt = buildShowroomTalkSystemPrompt({ companionId: "elli", companionName: "Elli", showroomTheme: "aurora", personality: "", mode: "video_call", callGame: resolved.request.callGame });
    const stable = prompt.indexOf("Everything in the message text is spoken aloud");
    expect(prompt.indexOf("Sea Battle")).toBeGreaterThan(stable);
    expect(prompt).toContain("It is the child's turn to fire.");
    expect(prompt).toContain("Last shot: the child missed.");
  });

  it("says plainly when a game is open but tells nothing about itself", () => {
    const lines = callGameLines({ name: "Space Invaders", fullScreen: false, facts: [] }).join(" ");
    expect(lines).toContain("Space Invaders");
    expect(lines).toMatch(/cannot see/i);
  });

  it("keeps facts short and few, and a broken report never stops the call", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const long = resolveCallGame({ name: "Chess", facts: [...Array(60).fill("x".repeat(2000)), 7, "\nline\u0000"] })!;
    expect(long.facts.length).toBeLessThanOrEqual(12);
    expect(Math.max(...long.facts.map((f) => f.length))).toBeLessThanOrEqual(400);
    expect(resolveCallGame({ facts: ["no name"] })).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(resolveCallGame(undefined)).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
