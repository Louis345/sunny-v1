import fs from "node:fs";
import os from "node:os";
import { afterAll, expect } from "vitest";
import { removeTempDirsMadeSince } from "./tempLeakGuard";

// I2: every test file removes the sunny-* temp folders it made (see removeTempDirsMadeSince). The snapshot is taken
// when this setup file loads, before the test file's own imports run, so folders made at import time count too.
const before = new Set(fs.existsSync(os.tmpdir()) ? fs.readdirSync(os.tmpdir()) : []);
afterAll(() => { removeTempDirsMadeSince(os.tmpdir(), before, expect.getState().testPath ?? "unknown"); });

// S40: the built-game layout check launches a browser; tests that build games with fake replies skip it unless a test
// turns it on (spellingGameBuilder.test.ts does, with a real browser).
process.env.SUNNY_GAME_LAYOUT_CHECK ??= "off";
// GAME-01: the builder's one look at its own game is a model call; tests with recorded builders turn it on themselves.
process.env.SUNNY_GAME_SELF_LOOK ??= "off";
// Review S5 (12/16): a chart folder inherited from the shell (a kiosk exports the real one) is never written by tests;
// a test that needs a chart stubs SUNNY_CHART_DIR to its own temp folder.
if (process.env.SUNNY_CHART_DIR) {
  console.log(" 🎮 [tests] [chart-dir] [cleared] reason=inherited_from_shell");
  delete process.env.SUNNY_CHART_DIR;
}
