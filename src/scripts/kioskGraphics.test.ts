import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kioskGraphicsQuestion, offerKioskGraphics } from "./kioskBrowserLaunch";

// Owner, 2027-01-01: 3D is switched off in the kiosk's Chrome on purpose, to mirror the screen, and on to play. A start step
// once put it back on each time, so it could not be switched off at all. Why the human caught it: he was mirroring. The log
// did say [graphics] [switched-on], but as good news. The lab missed it because its test asked for exactly that.
// Rule now (same evening): at a start with 3D off Sunny asks, and only a "yes" changes it. No answer is a no.
describe("3D in the kiosk's Chrome", () => {
  let dir = ""; const file = () => path.join(dir, "Local State");
  const write = (enabled?: boolean) => fs.writeFileSync(file(), JSON.stringify({ browser: { keep: "me" }, ...(enabled === undefined ? {} : { hardware_acceleration_mode: { enabled } }) }));
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiosk-3d-")); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it("off, and somebody says yes: on, and nothing else in the file changes", async () => {
    write(false); const ask = vi.fn(async () => true);
    expect(await offerKioskGraphics(dir, ask)).toBe("switched-on");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fs.readFileSync(file(), "utf8"))).toEqual({ browser: { keep: "me" }, hardware_acceleration_mode: { enabled: true } });
  });
  it.each([["no, or no answer", async () => false], ["the question could not be shown", async () => { throw new Error("no screen"); }]])("off, and %s: it stays off, byte for byte", async (_why, ask) => {
    write(false); const before = fs.readFileSync(file(), "utf8");
    expect(await offerKioskGraphics(dir, ask)).toBe("kept-off");
    expect(fs.readFileSync(file(), "utf8")).toBe(before);
  });
  it("already on, a new profile, or a file nobody can read: no question, no change", async () => {
    const ask = vi.fn(async () => true);
    expect(await offerKioskGraphics(dir, ask)).toBe("already-on");
    write(true); expect(await offerKioskGraphics(dir, ask)).toBe("already-on");
    write(); expect(await offerKioskGraphics(dir, ask)).toBe("already-on");
    fs.writeFileSync(file(), "{broken"); expect(await offerKioskGraphics(dir, ask)).toBe("kept-off");
    expect(ask).not.toHaveBeenCalled(); expect(fs.readFileSync(file(), "utf8")).toBe("{broken");
  });
  it("the question's own default is no, and it goes away by itself so a start never hangs", () => {
    const { script, seconds } = kioskGraphicsQuestion;
    expect(script).toMatch(/default button "Keep it off"/); expect(script).toContain(`giving up after ${seconds}`);
    expect(seconds).toBeLessThanOrEqual(30);
  });
  it("it is asked once a start, with that Chrome closed, and never when a closed window reopens", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/launch-kiosk.ts"), "utf8");
    expect(source.match(/offerKioskGraphics\(/g)).toHaveLength(1);
    const offer = source.indexOf("offerKioskGraphics(");
    const reopen = source.indexOf("const openVisibleBrowser");
    expect(source.lastIndexOf("await stopStaleSunnyKiosks(BROWSER_PROFILE_DIR)", offer)).toBeGreaterThan(-1); expect(offer).toBeLessThan(reopen);
    expect(source).not.toMatch(/--(enable|disable|ignore)-gpu/);
  });
});
