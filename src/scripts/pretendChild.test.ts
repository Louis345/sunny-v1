import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawingSettings, scrubEnv, summaryLine, writeResult, type WalkResult } from "./pretendChild";
import { startPretendChild } from "./pretendChildLaunch";

const result = (more: Partial<WalkResult> = {}): WalkResult => ({ at: "2026-01-06T13:00:00.000Z", outcome: "passed", hallway: "3d", seconds: 12, steps: [{ name: "hallway", ok: true }], ...more });
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-robot-test-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe("what the pretend child takes and leaves", () => {
  it("copies only the drawing setting out of the kiosk's Chrome profile", () => {
    const file = path.join(dir, "Local State");
    fs.writeFileSync(file, JSON.stringify({ hardware_acceleration_mode: { enabled: false }, profile: { info_cache: { Default: { user_name: "private" } } }, os_crypt: { key: "private" } }));
    expect(drawingSettings(file)).toEqual({ hardware_acceleration_mode: { enabled: false } });
    fs.writeFileSync(file, "{}");
    expect(drawingSettings(file)).toEqual({}); // never touched: Chrome's own default
    expect(() => drawingSettings(path.join(dir, "missing"))).toThrow(/kiosk_chrome_profile_missing/); // could not look is not "fine"
  });

  it("lets no key or real record path through to the stand-in server", () => {
    const env: NodeJS.ProcessEnv = { PATH: "/bin", HOME: "/Users/x", TMPDIR: "/tmp", ANTHROPIC_API_KEY: "k", ELEVENLABS_API_KEY: "k", SUNNY_CHART_DIR: "/real", SUNNY_CONTEXT_ROOT: "/real" };
    scrubEnv(env, "/tmp/pretend");
    expect(env).toEqual({ PATH: "/bin", HOME: "/tmp/pretend", TMPDIR: "/tmp", DOTENV_CONFIG_PATH: "/dev/null", SUNNY_CONTEXT_ROOT: "/tmp/pretend/src/context" });
  });

  it("says in one line what broke, and writes the result whole and private", () => {
    expect(summaryLine(result())).toBe(" 🎮 [pretend-child] [walk] [passed] steps=1/1 hallway=3d seconds=12");
    expect(summaryLine(result({ outcome: "failed", steps: [{ name: "hallway", ok: true }, { name: "math tutor lesson", ok: false, reason: "the lesson broke" }] })))
      .toBe(" 🎮 [pretend-child] [walk] [failed] steps=1/2 hallway=3d seconds=12 broke=math tutor lesson: the lesson broke");
    expect(summaryLine(result({ outcome: "could-not-run", steps: [], reason: "no built app" }))).toContain("[could-not-run]");
    const file = path.join(dir, "deep", "pretend-child.json");
    writeResult(file, result());
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual(result());
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(path.dirname(file))).toEqual(["pretend-child.json"]);
  });
});

describe("the kiosk starts it once and never waits for it", () => {
  const start = (env: NodeJS.ProcessEnv = {}, limitMs = 60_000) => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(), unref: vi.fn() });
    const spawn = vi.fn(() => child), notify = vi.fn(), log = vi.fn();
    startPretendChild({ root: "/repo", env, limitMs, spawn: spawn as never, notify, log });
    const end = async (code: number | null, lines = "") => { child.stdout.end(lines); child.stderr.end(); await new Promise((resolve) => setTimeout(resolve, 5)); child.emit("close", code, null); };
    return { child, spawn, notify, log, end, lines: () => log.mock.calls.map((call) => String(call[0])).join("\n") };
  };

  it("passes its lines on, and shows nothing when all is well", async () => {
    const run = start();
    expect(run.spawn).toHaveBeenCalledTimes(1);
    await run.end(0, `${summaryLine(result())}\n`);
    expect(run.lines()).toContain("[walk] [passed]");
    expect(run.notify).not.toHaveBeenCalled();
  });

  it("shows one plain note when something broke", async () => {
    const run = start();
    await run.end(1, `${summaryLine(result({ outcome: "failed", steps: [{ name: "math tutor lesson", ok: false, reason: "x" }] }))}\n`);
    expect(run.notify).toHaveBeenCalledTimes(1);
    expect(run.notify.mock.calls[0]![0]).toMatch(/math tutor lesson/);
  });

  it.each([["a crash", 7, ""], ["a kill", null, ""], ["a quiet exit that never said passed", 0, ""]])("calls %s could-not-run, never passed", async (_name, code, lines) => {
    const run = start();
    await run.end(code, lines);
    expect(run.lines()).toContain("[could-not-run]");
    expect(run.lines()).not.toContain("[passed]");
    expect(run.notify).not.toHaveBeenCalled();
  });

  it("survives a spawn that throws or errors, stops one that hangs, and can be turned off", async () => {
    const log = vi.fn();
    expect(() => startPretendChild({ root: "/repo", env: {}, log, notify: vi.fn(), spawn: (() => { throw new Error("no node"); }) as never })).not.toThrow();
    expect(String(log.mock.calls[0]![0])).toContain("[could-not-run]");
    const failed = start();
    failed.child.emit("error", new Error("ENOENT"));
    expect(failed.lines()).toContain("[could-not-run]");
    const hung = start({}, 10);
    await vi.waitFor(() => expect(hung.child.kill).toHaveBeenCalled());
    await hung.end(null);
    expect(hung.lines().match(/could-not-run/g)).toHaveLength(1);
    const off = start({ SUNNY_PRETEND_CHILD: "off" });
    expect(off.spawn).not.toHaveBeenCalled();
    expect(off.lines()).toContain("[off]");
  });

  it("is started by the kiosk after the screen is up, without waiting", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/launch-kiosk.ts"), "utf8");
    expect(source).toMatch(/await openVisibleBrowser\(\);[\s\S]*\n\s*startPretendChild\(/);
    expect(source).not.toMatch(/await startPretendChild/);
  });
});
