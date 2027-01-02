import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildKioskWeb } from "./fixtures/wayBackLab";
import { KIOSK_CHROME, pretendChildWalk, type WalkResult } from "./pretendChild";

/**
 * Human-caught 2026-12-30: Chrome's graphics acceleration was off in the kiosk's own profile, so the 3D hallway went flat
 * and every tutor-door lesson died at its start. Why the human caught it: a child stood in front of it, three times.
 * Why the logs did not: the page did log its broken lesson, but only after she had tapped, and the start-up check reads
 * homework and boards, never a drawn screen. Why the lab missed it: the lab walks with --disable-3d-apis in Playwright's
 * own browser and ignores WebGL errors as expected (wayBackLab.ts), so no test ever drew with the kiosk's Chrome settings.
 * Here the pretend child walks twice in the real Chrome: with the setting on she gets through, with it off she must not.
 */
const canDraw = process.platform === "darwin" && fs.existsSync(KIOSK_CHROME); // Linux CI has no Metal and no kiosk Chrome
const step = (result: WalkResult, name: string) => result.steps.find((row) => row.name === name);
const leftovers = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith("sunny-pretend-"));

describe.skipIf(!canDraw)("the pretend child on the kiosk's own Chrome", { timeout: 150_000 }, () => {
  let dist: string, before: string[];
  beforeAll(async () => { before = leftovers(); dist = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-walk-web-")); await buildKioskWeb(dist); }, 180_000);
  afterAll(() => { fs.rmSync(dist, { recursive: true, force: true }); });
  const walk = (enabled: boolean, more: { changeLesson?: (html: string) => string } = {}) => pretendChildWalk({ dist, chromeSettings: { hardware_acceleration_mode: { enabled } }, ...more });
  const nothingLeft = () => {
    expect(leftovers()).toEqual(before);
    expect(execFileSync("ps", ["-axo", "command="], { encoding: "utf8" })).not.toMatch(/--user-data-dir=\S*sunny-pretend-/);
  };

  it("gets through every door and both lessons when graphics acceleration is on", async () => {
    const result = await walk(true);
    expect(result.steps.filter((row) => !row.ok)).toEqual([]);
    expect(result).toMatchObject({ outcome: "passed", hallway: "3d" });
    expect(result.steps.map((row) => row.name)).toEqual(["child picker", "hallway", "math door", "spelling door", "reading door", "math tutor lesson", "spelling tutor lesson"]);
    nothingLeft();
  });

  it("fails naming the missing 3D and each lesson when graphics acceleration is off", async () => {
    const result = await walk(false);
    expect(result).toMatchObject({ outcome: "failed", hallway: "flat" });
    expect(step(result, "hallway")).toMatchObject({ ok: false, reason: expect.stringMatching(/3D/) });
    for (const lesson of ["math tutor lesson", "spelling tutor lesson"]) expect(step(result, lesson)).toMatchObject({ ok: false, reason: expect.stringMatching(/WebGL/) });
    // The flat doors do open; her companion on the map behind them is what cannot be drawn.
    expect(step(result, "reading door")).toMatchObject({ ok: false, reason: expect.stringMatching(/the page threw an error: .*WebGL/) });
    expect(step(result, "math tutor lesson")!.reason).toContain("the lesson broke at its start");
    nothingLeft();
  });

  it("catches a lesson page that throws", async () => {
    const thrown = await walk(true, { changeLesson: (html) => html.replace("<head>", "<head><script>setTimeout(() => { throw new Error('broken on purpose'); }, 1500)</script>") });
    expect(thrown.outcome).toBe("failed");
    expect(step(thrown, "math tutor lesson")).toMatchObject({ ok: false, reason: expect.stringContaining("broken on purpose") });
    expect(step(thrown, "hallway")).toMatchObject({ ok: true });
    nothingLeft();
  });

  it("catches a lesson page that loads and then never plays", async () => {
    const silent = await walk(true, { changeLesson: () => "<!doctype html><body style='background:#12061f'></body>" });
    expect(step(silent, "math tutor lesson")).toMatchObject({ ok: false, reason: expect.stringMatching(/never started playing/) });
    nothingLeft();
  });
});
