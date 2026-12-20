import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  COMPANION_SPOKEN_TURN_PROMPT,
  companionSpokenTurnPrompt,
  PRE_AUDIO_RESTART_LIMIT,
  preAudioSpeechAction,
  isBackchannel,
  isEchoOfCompanion,
  estimateHeardText,
  interruptedExchange,
  shouldBargeIn,
} from "./companionTurnTaking";

describe("barge-in policy", () => {
  // Human request (Oct 20): "people want to overtalk the AI. That's critical."
  // Before: Elli could only be interrupted after 1.5s of speaking, by any sound.
  const speaking = { companionSpoken: "Great job on that word! Now let's look at science.", speakingForMs: 900 };

  it("stops Elli as soon as the child says two real words", () => {
    expect(shouldBargeIn({ ...speaking, interim: "wait can" })).toBe(true);
  });

  it("waits for real words instead of any sound", () => {
    expect(shouldBargeIn({ ...speaking, interim: "um" })).toBe(false);
    expect(shouldBargeIn({ ...speaking, interim: "" })).toBe(false);
  });

  it("lets Elli keep talking through backchannels", () => {
    for (const text of ["uh-huh", "Mm-hmm.", "okay okay", "yeah", "oh right"]) {
      expect(isBackchannel(text)).toBe(true);
      expect(shouldBargeIn({ ...speaking, interim: text })).toBe(false);
    }
    expect(isBackchannel("yes please")).toBe(false);
  });

  it("ignores Elli's own voice coming back through the speakers", () => {
    expect(isEchoOfCompanion("now let's look at science", speaking.companionSpoken)).toBe(true);
    expect(shouldBargeIn({ ...speaking, interim: "now let's look at science" })).toBe(false);
    expect(isEchoOfCompanion("I don't want science", speaking.companionSpoken)).toBe(false);
  });

  it("guards the first 300ms of Elli's speech against her own opening echo", () => {
    expect(shouldBargeIn({ ...speaking, speakingForMs: 150, interim: "wait can" })).toBe(false);
    expect(shouldBargeIn({ ...speaking, speakingForMs: 300, interim: "wait can" })).toBe(true);
  });
});

describe("Elli's spoken-turn rule", () => {
  // Human catch (Oct 20 PR #21 session): Ila said "You're talking so much", the
  // adults said "reduce the speaking", and five times Ila waited 9-17s behind
  // a long reply. One reply also spoke Elli's private note aloud ("They seem
  // confused... Let me clarify gently").

  it("states the live-talk facts without a sentence quota", () => {
    expect(COMPANION_SPOKEN_TURN_PROMPT).not.toMatch(/one or two short sentences/i);
    expect(COMPANION_SPOKEN_TURN_PROMPT).toContain("your voice starts as soon as your first sentence is written");
  });

  it("tells Elli that every word is spoken aloud, so private notes never reach the child", () => {
    expect(COMPANION_SPOKEN_TURN_PROMPT).toMatch(/every word you write is spoken aloud/i);
  });

  it("names no child or companion, since it serves every session", () => {
    for (const name of ["Ila", "Reina", "Elli", "Matilda"]) {
      expect(COMPANION_SPOKEN_TURN_PROMPT).not.toContain(name);
    }
  });
});

describe("speech before the companion's reply is heard", () => {
  // Human-caught: on Nov 3 Reina asked Matilda for help nine times in 32 seconds and got no
  // answer: each new utterance (often just "Matilda" again) cancelled the reply before it
  // played. Logs showed barge_in every time; the lab never spoke twice before first audio.
  const wakeNames = ["Matilda", "Elli", "Ellie", "Sunny"];
  it("does not restart for her companion's name or the same request said again", () => {
    for (const transcript of ["Matilda.", "Lateilda. Matilda.", "Latilda", "Matilda. Matilda. Matilda. Matilda."]) {
      expect(preAudioSpeechAction({ transcript, inFlightRequest: "Can you help me with desired", restarts: 0, wakeNames })).toBe("repeat");
    }
    expect(preAudioSpeechAction({ transcript: "Matilda, can you help me with the word?", inFlightRequest: "Matilda, can you help me with the word?", restarts: 0, wakeNames })).toBe("repeat");
  });
  it("restarts for new words, at most twice per turn, then holds them for right after the reply", () => {
    const said = ["Help me.", "Foot tilt is only", "Look. What's this?", "Yeah.", "Help me."];
    let restarts = 0;
    const actions = said.map(transcript => {
      const action = preAudioSpeechAction({ transcript, inFlightRequest: "Matilda", restarts, wakeNames });
      if (action === "restart") restarts += 1;
      return action;
    });
    expect(actions).toEqual(["restart", "restart", "hold", "hold", "hold"]);
    expect(restarts).toBe(PRE_AUDIO_RESTART_LIMIT);
  });
  it("routes pre-audio speech through the rule in the session", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/server/session-manager.ts"), "utf8");
    expect(source).toContain("preAudioSpeechAction({");
    expect(source).toContain("[turn-taking] [pre-audio]");
  });
});

describe("prompt truth (12/18 duplex review)", () => {
  // The prompt promised "She can talk over you" while the browser stopped sending the mic during her audio,
  // so the promise almost never held (12 mid-speech interruptions vs 26 before audio in a week).
  it("never promises she can talk over Elli while the mic is paused during Elli's audio", () => {
    expect(COMPANION_SPOKEN_TURN_PROMPT).not.toMatch(/can talk over you/i);
    expect(COMPANION_SPOKEN_TURN_PROMPT).toMatch(/microphone is paused while your voice plays/i);
  });
});

describe("what the child heard before she cut in (12/18 duplex review)", () => {
  // spokenText() is text SENT to the voice, not text played: after a barge-in her memory claimed words the child never
  // heard. The heard part is now estimated from playback time, capped by the audio actually delivered.
  const reply = "Okay so first we look at the ones place, then we carry the ten over to the tens place and add.";

  it("no playback yet: she heard nothing", () => {
    expect(estimateHeardText(reply, { playedMs: 0, deliveredMs: 4000 })).toBe("");
  });

  it("about a second of audio: only the first few words", () => {
    const heard = estimateHeardText(reply, { playedMs: 1000, deliveredMs: 4000 });
    expect(heard.split(" ").length).toBeGreaterThanOrEqual(2);
    expect(heard.split(" ").length).toBeLessThanOrEqual(4);
    expect(reply.startsWith(heard)).toBe(true);
  });

  it("never more than the audio actually delivered, never more than the text", () => {
    expect(estimateHeardText(reply, { playedMs: 60_000, deliveredMs: 1000 }).split(" ").length).toBeLessThanOrEqual(4);
    expect(estimateHeardText(reply, { playedMs: 60_000, deliveredMs: 60_000 })).toBe(reply);
  });

  it("a slower voice covers fewer words in the same time", () => {
    const normal = estimateHeardText(reply, { playedMs: 3000, deliveredMs: 9000 }).split(" ").length;
    const slow = estimateHeardText(reply, { playedMs: 3000, deliveredMs: 9000, speechRate: 0.7 }).split(" ").length;
    expect(slow).toBeLessThan(normal);
  });

  it("the interrupted note says the heard part is an estimate", () => {
    const [, , note] = interruptedExchange("wait", "Okay so first", "SPEAKING");
    expect(String(note.content)).toMatch(/about/i);
  });
});

describe("the live-talk prompt follows the duplex mode", () => {
  it("live: she can talk over you; off and shadow: the mic is paused", () => {
    expect(companionSpokenTurnPrompt("live")).toMatch(/she can talk over you/i);
    expect(companionSpokenTurnPrompt("live")).not.toMatch(/paused/i);
    for (const mode of ["off", "shadow"] as const) {
      expect(companionSpokenTurnPrompt(mode)).toMatch(/microphone is paused while your voice plays/i);
      expect(companionSpokenTurnPrompt(mode)).not.toMatch(/can talk over you/i);
    }
  });
});
