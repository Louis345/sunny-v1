import { describe, expect, it } from "vitest";
import { voiceBoost, VOICE_TARGET } from "../components/arena/voices";

// A child, after a battle: the companions should be louder and clearer. Each voice is brought to one level, so a quiet
// companion is not at a disadvantage, and a limiter (not this number) keeps the peaks from cracking.
const tone = (level: number, silent = 0) => Float32Array.from({ length: 48_000 }, (_, i) => (i < silent ? 0 : Math.sin(i / 8) * level * Math.SQRT2));

describe("how loud a companion speaks", () => {
  it("brings a quiet and a loud voice to the same level", () => {
    for (const level of [0.06, 0.1, 0.15]) expect(voiceBoost(tone(level)) * level).toBeCloseTo(VOICE_TARGET, 2);
  });
  it("does not count her pauses as a quiet voice", () => {
    expect(voiceBoost(tone(0.1, 24_000))).toBeCloseTo(voiceBoost(tone(0.1)), 1);
  });
  it("never turns her down, never blows up a near-silent clip, and leaves silence alone", () => {
    expect(voiceBoost(tone(0.6))).toBe(1);
    expect(voiceBoost(tone(0.015))).toBeLessThanOrEqual(5);
    expect(voiceBoost(new Float32Array(48_000))).toBe(1);
  });
});
