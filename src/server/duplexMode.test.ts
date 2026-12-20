// Full duplex, step by step (owner 12/18): "off" is the old walkie-talkie (mic dropped while Elli talks); "shadow" keeps
// the mic open and only logs what would have interrupted her; "live" lets the child really cut in.
import { describe, expect, it } from "vitest";
import { readDuplexMode, shouldSendMicFrame } from "../shared/duplexMode";

describe("duplex mode", () => {
  it("defaults to shadow; reads off, shadow and live; anything else is shadow", () => {
    expect(readDuplexMode(undefined)).toBe("shadow");
    expect(readDuplexMode("off")).toBe("off");
    expect(readDuplexMode("LIVE")).toBe("live");
    expect(readDuplexMode("banana")).toBe("shadow");
  });

  it("off drops the mic while her voice plays; shadow and live keep it open", () => {
    expect(shouldSendMicFrame({ playing: true, mode: "off" })).toBe(false);
    expect(shouldSendMicFrame({ playing: true, mode: "shadow" })).toBe(true);
    expect(shouldSendMicFrame({ playing: true, mode: "live" })).toBe(true);
    expect(shouldSendMicFrame({ playing: false, mode: "off" })).toBe(true);
  });
});
