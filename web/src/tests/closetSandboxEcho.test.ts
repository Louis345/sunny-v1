import { describe, expect, it } from "vitest";
import { soundsLikeHerVoice } from "../closetSandbox/useClosetConversation";

describe("her own voice coming back through the speakers is not the child talking", () => {
  const hers = "Ooh, a repeat-after-me game?! I'm so in, okay okay, hit me with it, I'm ready!";
  it("ignores her own words picked up by the mic", () => {
    expect(soundsLikeHerVoice("okay okay hit me with it", hers)).toBe(true);
    expect(soundsLikeHerVoice("repeat after me game", hers)).toBe(true);
  });
  it("hears the child when she says something else", () => {
    expect(soundsLikeHerVoice("do you like the purple dress", hers)).toBe(false);
    expect(soundsLikeHerVoice("stop", "")).toBe(false);
  });
});
