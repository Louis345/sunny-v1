import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// Owner, 2027-01-01: 3D is switched off in the kiosk's Chrome on purpose, to mirror the screen, and on to play. Switching
// it makes Chrome relaunch, and a start step put it back on each time, so it could not be switched off at all. Why the
// human caught it: he was mirroring. The log did say [graphics] [switched-on], but as good news. The lab missed it
// because its test asked for exactly that. Rule now: Sunny may read the setting (the pretend child does), never change it.
it("starting Sunny never changes the graphics setting in the kiosk's Chrome", () => {
  const dir = path.join(process.cwd(), "src/scripts");
  for (const name of ["launch-kiosk.ts", "kioskBrowserLaunch.ts"]) {
    const source = fs.readFileSync(path.join(dir, name), "utf8");
    expect(source, name).not.toMatch(/hardware_acceleration_mode|Local State|turnOnKioskGraphics/);
    expect(source, name).not.toMatch(/--(enable|disable|ignore)-gpu/);
  }
});
