import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { answersOutLoud } from "../utils/spokenActivities";

// 2026-12-24: mute stops the microphone too. An earlier mute left Word Radar deaf, so an activity she answers out loud keeps it.
it("keeps the microphone only for activities she answers out loud", () => {
  for (const type of ["karaoke", "reading", "pronunciation", "word-radar", "word_radar"]) expect(answersOutLoud(type)).toBe(true);
  for (const type of ["quest", "boss", "spell-check", "word-builder", null, undefined]) expect(answersOutLoud(type)).toBe(false);
});

it("the board page holds the microphone off while her companion is muted", () => {
  const app = readFileSync(resolve(__dirname, "../App.tsx"), "utf8");
  expect(app).toMatch(/holdMic\(companionSpeechMuted && !spokenActivityOpen\)/);
});
