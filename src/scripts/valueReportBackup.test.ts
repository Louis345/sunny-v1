import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readBackup } from "./valueReport";

// INSPECT-01 step 5: the monthly inspection runs away from the kiosk, on the private nightly backup. The report command
// refuses to read a real child's folder from anywhere but the kiosk's own context root, and that guard stays. A backup
// has its own layout (`<dir>/<child>/homework-cycles/*.json`, `<dir>/<child>/chart-events.ndjson`), read here read-only.
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "backup-")); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it("reads her cycles and chart rows from a backup folder, skipping what it cannot read", () => {
  const child = path.join(dir, "lab-child");
  fs.mkdirSync(path.join(child, "homework-cycles"), { recursive: true });
  fs.writeFileSync(path.join(child, "homework-cycles", "hw-a.json"), JSON.stringify({ schemaVersion: 2, childId: "lab-child", homeworkId: "hw-a", nodes: [], observations: [] }));
  fs.writeFileSync(path.join(child, "homework-cycles", "old.json"), JSON.stringify({ schemaVersion: 1 }));
  fs.writeFileSync(path.join(child, "homework-cycles", "broken.json"), "{not json");
  fs.writeFileSync(path.join(child, "chart-events.ndjson"), `${JSON.stringify({ type: "tutor.check_taken", payload: {} })}\n{broken\n\n${JSON.stringify({ type: "session.started", payload: {} })}\n`);
  const backup = readBackup(dir, "lab-child");
  expect(backup.cycles.map(row => row.homeworkId)).toEqual(["hw-a"]);
  expect(backup.events.map(row => row.type)).toEqual(["tutor.check_taken", "session.started"]);
});

it("reads nothing, without throwing, when the child is not in the backup", () => {
  expect(readBackup(dir, "lab-missing")).toEqual({ cycles: [], events: [] });
});
