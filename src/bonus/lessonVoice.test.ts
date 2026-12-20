import { afterEach, describe, expect, it, vi } from "vitest";
import { COMPANIONS_BY_CHILD } from "../companions/loader";
import { speakWithElevenLabs } from "./bonusRoutes";

/**
 * Lab invariant (December 2026): one child's tutor lesson played silent. Her companion's voice is a default in the
 * companion file, and the lesson looked only at the environment, so it found none. The log said bonus_voice_unconfigured;
 * no test ran a lesson line for a child whose voice is the default.
 */
describe("a tutor lesson speaks in her companion's voice", () => {
  afterEach(() => vi.unstubAllGlobals());
  const said = async (childId: string, env: Record<string, string>) => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal("fetch", fetchMock);
    await speakWithElevenLabs(childId, "Hello.", env);
    return String((fetchMock.mock.calls[0] as unknown[])[0]);
  };

  it("with no voice set in the environment, every child's lesson uses her own companion's voice", async () => {
    for (const [child, companion] of Object.entries(COMPANIONS_BY_CHILD)) {
      expect(await said(child.toLowerCase(), { ELEVENLABS_API_KEY: "test" })).toContain(`/text-to-speech/${companion.voiceId}?`);
    }
  });

  it("a voice set in the environment still wins, and an unknown child with none still fails loudly", async () => {
    expect(await said("reina", { ELEVENLABS_API_KEY: "test", ELEVENLABS_VOICE_ID_REINA: "set-voice" })).toContain("/text-to-speech/set-voice?");
    await expect(speakWithElevenLabs("nobody", "Hello.", { ELEVENLABS_API_KEY: "test" })).rejects.toThrow("bonus_voice_unconfigured");
  });
});
