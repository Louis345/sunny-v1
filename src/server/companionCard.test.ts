import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { assignCompanion } from "../chart/companionAssignment";
import { getChildChart } from "../profiles/childChart";
import { saveCompanionCarePlan } from "../profiles/companionCarePlan";
import { CompanionRegistry } from "../prompts/companions/registry";
import { companionCardForChild, recordCallForChild } from "./companionCard";

// Owner, 2026-12-23: "Everything is pulled from one area. This is a hard rule." During a call with a companion she was
// visiting, chess would have seated her saved one. Why the human caught it: he asked before it was seen. Why logs missed it:
// the card line never said who was on the call. Why the lab missed it: chess was only tested outside a call.
let rootDir = "";
beforeEach(() => {
  rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-card-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "charts"));
  const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), "children.config.json"), "utf8")) as { childCompanionIds: Record<string, string> };
  config.childCompanionIds = { tester: "elli" };
  fs.writeFileSync(path.join(rootDir, "children.config.json"), JSON.stringify(config));
  fs.mkdirSync(path.join(rootDir, "src", "context", "tester"), { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), "src/context/qa_map/learning_profile.json"), path.join(rootDir, "src", "context", "tester", "learning_profile.json"));
  const chart = getChildChart("tester", { rootDir });
  saveCompanionCarePlan(chart, { ...chart.companionCare.plan, inventory: { ...chart.companionCare.plan.inventory, wearing: { melty: { outfitItemId: "invented-dress" } } } });
});
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(rootDir, { recursive: true, force: true }); });
const at = (nowIso: string) => ({ rootDir, nowIso });

it("a call written on her chart changes who every game seats, with that companion's own body, voice and clothes", () => {
  expect(companionCardForChild("tester", at("2026-01-05T10:00:00.000Z")).companionId).toBe("elli");
  expect(recordCallForChild("tester", "melty", true, at("2026-01-05T10:00:00.000Z"))).toBe(true);
  const melty = CompanionRegistry.getById("melty");
  expect(companionCardForChild("tester", at("2026-01-05T10:10:00.000Z"))).toEqual({ companionId: "melty", name: melty.name, vrmUrl: melty.vrmPath, voiceId: melty.voiceId, wearing: { outfitItemId: "invented-dress" } });
  expect(getChildChart("tester", { rootDir }).companion.presetId).toBe("elli"); // a visit never changes who is hers
});

it("goes back to her own companion when the call ends", () => {
  recordCallForChild("tester", "melty", true, at("2026-01-05T10:00:00.000Z"));
  recordCallForChild("tester", "melty", false, at("2026-01-05T10:05:00.000Z"));
  expect(companionCardForChild("tester", at("2026-01-05T10:06:00.000Z")).companionId).toBe("elli");
});

it("a late goodbye from an older call never ends the new one", () => {
  recordCallForChild("tester", "melty", true, at("2026-01-05T10:00:00.000Z"));
  recordCallForChild("tester", "hikari", true, at("2026-01-05T10:05:00.000Z"));
  recordCallForChild("tester", "melty", false, at("2026-01-05T10:05:01.000Z"));
  expect(companionCardForChild("tester", at("2026-01-05T10:06:00.000Z")).companionId).toBe("hikari");
});

it("a call that never said goodbye is forgotten, and an unknown companion is refused", () => {
  recordCallForChild("tester", "melty", true, at("2026-01-05T10:00:00.000Z"));
  expect(companionCardForChild("tester", at("2026-01-05T14:00:00.000Z")).companionId).toBe("elli");
  expect(recordCallForChild("tester", "nobody", true, at("2026-01-05T15:00:00.000Z"))).toBe(false);
});

it("a swap on her chart is on the next card with nothing else to update", () => {
  assignCompanion("tester", { companionId: "hikari", fromCompanionId: "elli", via: "door_swap", at: "2026-01-05T10:00:00.000Z" });
  expect(companionCardForChild("tester", at("2026-01-05T10:00:01.000Z")).companionId).toBe("hikari");
});
