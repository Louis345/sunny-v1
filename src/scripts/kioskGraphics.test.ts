import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { turnOnKioskGraphics } from "./kioskBrowserLaunch";

// Human-caught, twice (2026-12-30 and 2027-01-01): graphics were switched off in the kiosk's own Chrome, so the character
// screen stuttered or stayed empty. It was fixed by hand once and came back off, so every start now puts it on.
describe("the kiosk's Chrome draws with the graphics chip", () => {
  let profile = "";
  const file = () => path.join(profile, "Local State");
  const read = () => JSON.parse(fs.readFileSync(file(), "utf8"));
  beforeEach(() => { profile = fs.mkdtempSync(path.join(os.tmpdir(), "kiosk-graphics-")); });
  afterEach(() => { fs.rmSync(profile, { recursive: true, force: true }); });

  it("switches it on when someone switched it off, and keeps every other setting", () => {
    fs.writeFileSync(file(), JSON.stringify({ hardware_acceleration_mode: { enabled: false }, browser: { kept: 1 } }));
    expect(turnOnKioskGraphics(profile)).toBe("switched-on");
    expect(read()).toEqual({ hardware_acceleration_mode: { enabled: true }, browser: { kept: 1 } });
  });

  it("leaves the file alone when it is already on, or was never touched", () => {
    expect(turnOnKioskGraphics(profile)).toBe("already-on");
    fs.writeFileSync(file(), JSON.stringify({ browser: {} }));
    expect(turnOnKioskGraphics(profile)).toBe("already-on");
    expect(read()).toEqual({ browser: {} });
  });

  it("never stops the kiosk from starting when the file cannot be read", () => {
    fs.writeFileSync(file(), "not json");
    expect(turnOnKioskGraphics(profile)).toBe("unreadable");
    expect(fs.readFileSync(file(), "utf8")).toBe("not json");
  });

  it("runs after the old browser is gone and before the new one opens", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/launch-kiosk.ts"), "utf8");
    const at = source.indexOf("turnOnKioskGraphics(BROWSER_PROFILE_DIR)");
    expect(at).toBeGreaterThan(source.indexOf("await stopStaleSunnyKiosks(BROWSER_PROFILE_DIR)"));
    expect(at).toBeLessThan(source.indexOf("kioskBrowserCommand(process.platform"));
  });
});
