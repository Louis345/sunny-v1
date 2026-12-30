import { afterEach, describe, expect, it, vi } from "vitest";
import { CHARLOTTE_CREATOR, ELLI, MATILDA } from "../companions/loader";
import { readChildrenConfig } from "../profiles/childrenConfig";
import { NARRATOR_VOICE_ID } from "../server/narratorVoice";
import { speakWithElevenLabs, speechFileName } from "../server/narratorSpeech";
import { LESSON_CONTRACT } from "./bonusTutor";

/**
 * Lab invariant (December 2026): one child's tutor lesson played silent, because the lesson looked for her companion's
 * voice in the environment only. The log said bonus_voice_unconfigured; no test spoke a lesson line for a child with no
 * voice set. Owner's rule with the fix: a lesson is read by the narrator, never in a companion's voice, so a child does
 * not think she can talk back to it.
 */
describe("a tutor lesson is read by the narrator, not by her companion", () => {
  afterEach(() => vi.unstubAllGlobals());
  const said = async (childId: string, env: Record<string, string>) => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal("fetch", fetchMock);
    await speakWithElevenLabs(childId, "Hello.", env);
    return String((fetchMock.mock.calls[0] as unknown[])[0]);
  };

  it("every child hears the narrator, with no voice set and with a companion voice set", async () => {
    for (const child of Object.keys(readChildrenConfig().childCompanionIds ?? {})) {
      const id = child.toLowerCase();
      expect(await said(id, { ELEVENLABS_API_KEY: "test" })).toContain(`/text-to-speech/${NARRATOR_VOICE_ID}?`);
      expect(await said(id, { ELEVENLABS_API_KEY: "test", [`ELEVENLABS_VOICE_ID_${child.toUpperCase()}`]: "companion-voice" })).toContain(`/text-to-speech/${NARRATOR_VOICE_ID}?`);
    }
  });

  it("the narrator is nobody's companion", () => {
    expect([ELLI, MATILDA, CHARLOTTE_CREATOR].map((companion) => companion.voiceId)).not.toContain(NARRATOR_VOICE_ID);
  });

  it("a line saved in another voice is never replayed as the narrator's", () => {
    expect(speechFileName("Hello.", "voice-a")).not.toBe(speechFileName("Hello.", "voice-b"));
    expect(speechFileName("Hello.")).toBe(speechFileName("Hello.", NARRATOR_VOICE_ID));
  });

  it("the tutor is told who reads its lines", () => {
    expect(LESSON_CONTRACT).toContain("a narrator's voice, not her companion's");
    expect(LESSON_CONTRACT).not.toContain("companion's real voice");
  });

  it("with no key it still fails loudly", async () => {
    await expect(speakWithElevenLabs("nobody", "Hello.", {})).rejects.toThrow("bonus_voice_unconfigured");
  });
});
