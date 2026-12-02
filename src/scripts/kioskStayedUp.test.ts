import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, expect, it } from "vitest";

// 2026-12-02 (owner pass, before #59 merges): a deploy printed "[kiosk-visible] [confirmed]" and "[done]" while Sunny
// quit seconds later, so "done" did not mean Sunny was up. The deploy now checks again ~30 s after Sunny opens.
const roots: string[] = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const SCRIPT = path.join(process.cwd(), "scripts/kiosk-stayed-up.sh");
function check(log: string, portUp: boolean): { code: number; out: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-stayed-up-")); roots.push(dir);
  const file = path.join(dir, "kiosk-run.log"); fs.writeFileSync(file, log);
  try {
    const out = execFileSync("bash", [SCRIPT, file], { env: { ...process.env, KIOSK_PORT_CHECK: portUp ? "true" : "false" }, encoding: "utf8" });
    return { code: 0, out };
  } catch (error) { const e = error as { status: number; stdout: string }; return { code: e.status, out: e.stdout }; }
}

it("passes when Sunny is still up after it opened", () => {
  const result = check("x 🎮 [kiosk] [kiosk-visible] [confirmed] port=3001\nx 🎮 [kiosk] [window-closed] [detected]\nx 🎮 [kiosk] [kiosk-visible] [confirmed] port=3001\n", true);
  expect(result).toMatchObject({ code: 0 });
  expect(result.out).toContain("[kiosk] [stayed-up] [ok]");
});

it("fails when Sunny shut down after it opened, or nothing is listening", () => {
  const quit = check("x 🎮 [kiosk] [kiosk-visible] [confirmed] port=3001\nx 🎮 [kiosk] [shutdown] [complete] signal=browser-exit:0\n", true);
  expect(quit.code).toBe(1);
  expect(quit.out).toContain("[kiosk] [stayed-up] [failed] reason=shut-down-after-opening");
  const down = check("x 🎮 [kiosk] [kiosk-visible] [confirmed] port=3001\n", false);
  expect(down.code).toBe(1);
  expect(down.out).toContain("reason=not-listening");
});
