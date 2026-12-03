import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, expect, it } from "vitest";

// Contract 70: a deploy used to overwrite ~/kiosk-run.log, so the last kiosk run's log was lost on every restart.
// The deploy now moves it to a timestamped copy first and keeps the newest 30.
const roots: string[] = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const SCRIPT = path.join(process.cwd(), "scripts/rotate-kiosk-log.sh");
const rotate = (log: string, dir: string) => execFileSync("bash", [SCRIPT, log, dir], { encoding: "utf8" });

it("moves the current log to a timestamped copy and keeps only the newest 30", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-rotate-")); roots.push(home);
  const log = path.join(home, "kiosk-run.log"), dir = path.join(home, "kiosk-run-logs");
  fs.mkdirSync(dir);
  for (let i = 0; i < 31; i++) {
    const file = path.join(dir, `kiosk-run-20261101-0000${String(i).padStart(2, "0")}.log`);
    fs.writeFileSync(file, `old ${i}`);
    const at = new Date(Date.parse("2026-11-01T00:00:00Z") + i * 60_000);
    fs.utimesSync(file, at, at);
  }
  fs.writeFileSync(log, "the last run");
  const out = rotate(log, dir);
  expect(out).toContain("[deploy] [kiosk-log] [rotated]");
  expect(fs.existsSync(log)).toBe(false);
  const kept = fs.readdirSync(dir).sort();
  expect(kept).toHaveLength(30);
  expect(kept.map(name => fs.readFileSync(path.join(dir, name), "utf8"))).toContain("the last run");
  expect(kept).not.toContain("kiosk-run-20261101-000000.log");
});

it("does nothing harmful when there is no log yet", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-rotate-")); roots.push(home);
  expect(rotate(path.join(home, "kiosk-run.log"), path.join(home, "kiosk-run-logs"))).toContain("[kiosk-log] [none]");
});
