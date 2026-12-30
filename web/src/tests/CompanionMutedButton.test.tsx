import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CompanionMutedButton } from "../components/CompanionMutedButton";

const source = (file: string) => readFileSync(resolve(__dirname, "..", file), "utf8");

// 2026-12-27: with mute by voice she can be muted on a screen that has no mute control (her doors, her farm, a call with
// the camera off, the closet), and voice cannot bring her back. Every such screen shows one big picture; a tap undoes it.
describe("the way back from mute", () => {
  afterEach(cleanup);

  it("is one big picture without words, and a tap undoes the mute", () => {
    const onUnmute = vi.fn();
    render(<CompanionMutedButton onUnmute={onUnmute} />);
    const button = screen.getByRole("button", { name: "Unmute companion" });
    expect([...button.querySelectorAll("*")].filter((el) => el.tagName !== "STYLE" && el.childElementCount === 0 && el.textContent)).toEqual([]);
    expect(parseInt(button.style.width, 10)).toBeGreaterThanOrEqual(80);
    fireEvent.click(button);
    expect(onUnmute).toHaveBeenCalledOnce();
  });

  it("is on the homework page and on the call", () => {
    expect(source("App.tsx")).toMatch(/companionSpeechMuted && !mutedPortraitShown[\s\S]{0,200}<CompanionMutedButton/);
    expect(source("components/CompanionShowroom.tsx")).toMatch(/callHearing === "muted"[\s\S]{0,200}<CompanionMutedButton/);
  });
});

describe("the code word on a call", () => {
  const showroom = source("components/CompanionShowroom.tsx");
  it("uses the shared rule before her words can become a question, and the call's one mute", () => {
    const heard = showroom.slice(showroom.indexOf("const handleDeepgramVideoCallFinalTranscript"));
    const mute = heard.indexOf("isMuteRequest(transcript");
    expect(mute).toBeGreaterThan(heard.indexOf("callHearingRef.current.hears()"));
    expect(mute).toBeLessThan(heard.indexOf("childFinal(transcript)"));
    expect(showroom).toMatch(/from "\.\.\/\.\.\/\.\.\/src\/shared\/muteWords"/);
    expect(showroom.match(/callHearingRef\.current\.mute\(/g)).toHaveLength(1);
  });
  it("a microphone tapped while muted takes the mute off, in the closet and with the camera off", () => {
    expect(showroom).toMatch(/current\(\) === "muted"\) return setCallMute\(false, "microphone_tap"\)/);
    expect(showroom.match(/onAskVoice(?:=\{|: )askByVoice/g)).toHaveLength(2);
  });
  it("applies her companion's own mute from both kinds of reply", () => {
    expect(showroom.match(/mutedHerself\(/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
