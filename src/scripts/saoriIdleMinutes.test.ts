import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";

// Human-caught 2026-11-29 and 11-30 (two deploys refused, one needed an owner override): the deploy idle gate read the
// server log's last write, and weather refreshes and the waiting screen write it with no child there.
// Why logs did not catch it: the refusal said "a child may be playing", which looked like the gate working.
// Why the lab missed it: the gate was never run against a kiosk that sits open and idle.
const script = path.resolve(__dirname, "../../scripts/saori-idle-minutes.sh");
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

function kiosk(sessionMinutesAgo: number | null, serverMinutesAgo: number): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "idle-")); roots.push(root);
  const age = (file: string, minutes: number) => { const t = new Date(Date.now() - minutes * 60_000); fs.utimesSync(file, t, t); };
  fs.mkdirSync(path.join(root, "logs/server"), { recursive: true });
  const log = path.join(root, "logs/server/2026-11-30.log"); fs.writeFileSync(log, "[live-weather] [refresh]\n"); age(log, serverMinutesAgo);
  if (sessionMinutesAgo !== null) {
    const dir = path.join(root, "logs/sessions/2026/11/2026-11-30T12-38-25_ila_homework_a1a4ac"); fs.mkdirSync(dir, { recursive: true });
    const events = path.join(dir, "events.ndjson"); fs.writeFileSync(events, "{}\n"); age(events, sessionMinutesAgo);
  }
  return root;
}
const idle = (root: string) => Number(execFileSync("bash", [script], { cwd: root, encoding: "utf8" }).trim());

it("counts minutes since her session last wrote, not since the weather or waiting screen wrote the server log", () => {
  expect(idle(kiosk(120, 1))).toBeGreaterThanOrEqual(119);
});

it("a child playing now reads as busy", () => {
  expect(idle(kiosk(2, 1))).toBeLessThan(10);
});

it("a board the Planner is still building reads as busy, even with no child there", () => {
  const root = kiosk(120, 1);
  const cycles = path.join(root, "src/context/ila/homework/cycles/.planner/hw-1"); fs.mkdirSync(cycles, { recursive: true });
  fs.writeFileSync(path.join(cycles, "progression-decision-r9-tools.question.json"), "{}");
  expect(idle(root)).toBeLessThan(10);
});

it("no session ever recorded reads as idle", () => {
  expect(idle(kiosk(null, 1))).toBe(9999);
});

// 2026-12-19: a deploy restarted the kiosk 3 minutes after a child's last answer. With thousands of session files the file
// list was split into batches and the batches' times were printed as one long number, so the gate said "idle" every time.
// Why logs did not catch it: the line said [ok] with a 16-digit number of minutes. Why the lab missed it: one file per test.
it("a child playing now reads as busy with thousands of old session files beside hers", () => {
  const root = kiosk(2, 1);
  const old = path.join(root, "src/context/demo/homework/cycles"); fs.mkdirSync(old, { recursive: true });
  const then = new Date(Date.now() - 600 * 60_000);
  for (let i = 0; i < 5200; i++) { const file = path.join(old, `hw-${i}.json`); fs.writeFileSync(file, "{}"); fs.utimesSync(file, then, then); }
  const minutes = idle(root);
  expect(minutes).toBeGreaterThanOrEqual(0);
  expect(minutes).toBeLessThan(10);
}, 30_000);
