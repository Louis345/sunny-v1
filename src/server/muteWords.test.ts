import { describe, expect, it } from "vitest";
import { isMuteRequest, muteRequest } from "../shared/muteWords";
import { isOnlyStopWords } from "../shared/stopWords";

const names = ["Elli", "Matilda"];

describe("the spoken word that mutes her companion", () => {
  it.each(["mute", "Mute.", "mute mute", "mute yourself", "go on mute", "go mute", "please mute", "mute please", "can you mute", "can you please go on mute?", "okay mute now"])("a whole turn that only asks for mute: %s", (said) => {
    expect(muteRequest(said, names)).toEqual({ named: false });
  });

  it.each(["Elli, mute", "hey Matilda, go on mute", "mute, Elli", "Sunny mute yourself please", "Ellie mute"])("said to her by name: %s", (said) => {
    expect(muteRequest(said, names)).toEqual({ named: true });
  });

  it.each(["the TV is on mute", "mute the TV", "what does mute mean", "how do you spell mute", "I was mute", "don't mute", "unmute", "is mute a verb", "m u t e", "mute button", "Elli", "", "stop", "shh", "be quiet"])("anything longer or different is not a command: %s", (said) => {
    expect(isMuteRequest(said, names)).toBe(false);
  });

  it("a bare stop keeps its own meaning, and mute is not a stop word", () => {
    for (const said of ["stop", "shh", "quiet", "be quiet please"]) expect(isOnlyStopWords(said)).toBe(true);
    expect(isOnlyStopWords("mute")).toBe(false);
  });
});
