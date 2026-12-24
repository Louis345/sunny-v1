import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createCallHearing } from "../utils/callHearing";

// 2026-12-24, owner: two children played each other at chess on a call and every sentence they said to each other got a
// full spoken reply; the call had no mute, and mute on the homework screen still paid for a reply nobody heard.
// Why the human caught it: he heard the companion talk into their game. Why logs missed it: each reply looked normal.
// Why the lab missed it: it never played a two-person game with room talk, and never counted replies after a mute.
describe("what her companion hears on a call (XState)", () => {
  it("hears her all the time on an ordinary call", () => {
    const hearing = createCallHearing();
    expect(hearing.hears()).toBe(true);
    expect(hearing.mayAnswer("child")).toBe(true);
    expect(hearing.mayAnswer("app")).toBe(true);
  });

  it("goes quiet when two people play each other: nothing heard, nothing answered, no clock moment", () => {
    const hearing = createCallHearing();
    hearing.twoPlayers(true);
    expect(hearing.current()).toBe("quiet");
    expect(hearing.hears()).toBe(false);
    expect(hearing.mayAnswer("child")).toBe(false);
    expect(hearing.mayAnswer("app")).toBe(false);
  });

  it("a tap opens the microphone for one question, one answer, then quiet again", () => {
    const hearing = createCallHearing();
    hearing.twoPlayers(true);
    hearing.tapped();
    expect(hearing.current()).toBe("asking");
    expect(hearing.hears()).toBe(true);
    hearing.heardHer();
    expect(hearing.current()).toBe("answering");
    expect(hearing.hears()).toBe(false);
    expect(hearing.mayAnswer("child")).toBe(true);
    hearing.answered();
    expect(hearing.current()).toBe("quiet");
  });

  it("a tap she says nothing after, and an answer that never comes, both end in quiet", () => {
    vi.useFakeTimers();
    try {
      const hearing = createCallHearing();
      hearing.twoPlayers(true);
      hearing.tapped();
      vi.advanceTimersByTime(12_000);
      expect(hearing.current()).toBe("quiet");
      hearing.tapped();
      hearing.heardHer();
      vi.advanceTimersByTime(60_000);
      expect(hearing.current()).toBe("quiet");
    } finally { vi.useRealTimers(); }
  });

  it("mute beats everything, and taking it off goes back to what the game needs", () => {
    const hearing = createCallHearing();
    hearing.mute(true);
    hearing.tapped();
    hearing.twoPlayers(true);
    expect(hearing.current()).toBe("muted");
    expect(hearing.mayAnswer("child")).toBe(false);
    hearing.mute(false);
    expect(hearing.current()).toBe("quiet");
    hearing.mute(true);
    hearing.twoPlayers(false);
    hearing.mute(false);
    expect(hearing.current()).toBe("open");
  });

  it("hears her again when the two-player game closes, and a new call starts unmuted", () => {
    const hearing = createCallHearing();
    hearing.twoPlayers(true);
    hearing.twoPlayers(false);
    expect(hearing.current()).toBe("open");
    hearing.mute(true);
    hearing.newCall();
    expect(hearing.current()).toBe("open");
  });

  it("tells the page each change once", () => {
    const seen: string[] = [];
    const hearing = createCallHearing((state) => seen.push(state));
    hearing.twoPlayers(true);
    hearing.twoPlayers(true);
    hearing.mute(true);
    expect(seen).toEqual(["quiet", "muted"]);
  });
});

describe("the call page obeys it", () => {
  const page = readFileSync(resolve(__dirname, "../components/CompanionShowroom.tsx"), "utf8");
  const body = (from: string, length = 1800) => { const at = page.indexOf(from); expect(at).toBeGreaterThan(-1); return page.slice(at, at + length); };
  it("asks before every paid reply, before listening, and before a goodbye", () => {
    expect(body("const submitShowroomTalkQuestion = useCallback(")).toMatch(/callHearingRef\.current\.mayAnswer\(/);
    expect(body("const startShowroomVideoCallListening = useCallback(")).toMatch(/callHearingRef\.current\.hears\(\)/);
    expect(body("const handleDeepgramVideoCallFinalTranscript = useCallback(")).toMatch(/callHearingRef\.current\.hears\(\)/);
    expect(body("const endShowroomVideoChatWithFarewell = useCallback(")).toMatch(/callHearingRef\.current\.current\(\) === "muted"/);
  });
});
