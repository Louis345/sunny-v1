import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isCompanionCallPath } from "../utils/callPagePath";

// BUGS.md 2026-11-07 (AI-caught in the demo): the server redirects /companions to /companions/, and the
// app only opened the call on the exact path, so the earned call landed back on the map.
it("opens the earned call on either spelling of its address", () => {
  expect(isCompanionCallPath("/companions")).toBe(true);
  expect(isCompanionCallPath("/companions/")).toBe(true);
  expect(isCompanionCallPath("/companions/elli.vrm")).toBe(false);
  expect(isCompanionCallPath("/")).toBe(false);
  // The call page is chosen before the homework app mounts, so no homework session starts behind the call.
  const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../main.tsx"), "utf8");
  expect(main).toMatch(/companionShowroomEnabled = [^;]*isCompanionCallPath\(window\.location\.pathname\)/);
  const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../App.tsx"), "utf8");
  expect(app).not.toContain("<CompanionShowroomPage");
});
