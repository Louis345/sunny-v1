import { describe, expect, it } from "vitest";
import {
  normalizeShowroomBanterSpeechText,
  readShowroomPersonality,
  shouldUseShowroomBanterSpeech,
} from "./routes";

describe("showroom companion speak route", () => {
  it("allows short explicit game banter and video-call greeting text through the voice route", () => {
    expect(
      shouldUseShowroomBanterSpeech({
        source: "video_game_banter",
        text: "Nice corner move. I need to think.",
      }),
    ).toBe(true);
    expect(
      shouldUseShowroomBanterSpeech({
        source: "video_call_greeting",
        text: "Hiii Ila! I was hoping you'd call.",
      }),
    ).toBe(true);
    expect(
      shouldUseShowroomBanterSpeech({
        source: "video_call_farewell",
        text: "Go save that dragon.",
      }),
    ).toBe(true);
    // A game's test word with no recorded clip is voiced here in her ElevenLabs voice, never the device voice.
    expect(
      shouldUseShowroomBanterSpeech({
        source: "game_test_word",
        text: "because",
      }),
    ).toBe(true);
    expect(
      shouldUseShowroomBanterSpeech({
        source: "showroom_intro",
        text: "Nice corner move. I need to think.",
      }),
    ).toBe(false);
    expect(
      shouldUseShowroomBanterSpeech({
        source: "video_game_banter",
        text: "",
      }),
    ).toBe(false);
  });

  it("normalizes and caps voiced game banter so arbitrary text cannot balloon TTS cost", () => {
    expect(normalizeShowroomBanterSpeechText("  my   turn, tiny sparkle.  ")).toBe(
      "my turn, tiny sparkle.",
    );
    expect(normalizeShowroomBanterSpeechText("x".repeat(220))).toHaveLength(180);
    expect(normalizeShowroomBanterSpeechText(42)).toBe("");
  });

  it("builds companion talk personality from the full showroom profile, not only one sentence", () => {
    const personality = readShowroomPersonality("elli", "");

    expect(personality).toContain("Warm, funny, playful");
    expect(personality).toContain("Tags: sparkly, funny, brave");
    expect(personality).toContain("Likes: riddles, word games, silly ideas");
    // 11/22 audit: catchphrases made every call repeat stock lines; they never reach the call prompt.
    expect(personality).not.toContain("Catchphrases:");
    // Part 6: the showroom.json role ("learning buddy") never reaches a call; her persona says who she is.
    expect(personality).not.toContain("Role:");
  });
});
