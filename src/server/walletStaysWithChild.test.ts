import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assignCompanion } from "../chart/companionAssignment";
import { getChildChart } from "../profiles/childChart";
import { saveCompanionCarePlan } from "../profiles/companionCarePlan";
import { walletForChild } from "./currencyAward";

/**
 * Companion swap plan, step 6: her coins, the things she owns and her saved looks are hers, whoever her companion is.
 * They were filed under the companion (companion_care/<companion>.json), so a new companion would have opened a new,
 * nearly empty file. Her wallet now stays in the file it has always been in; no data is moved.
 */
const roots: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); roots.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })); });

function rootWithChild(): string {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-wallet-"));
  roots.push(rootDir);
  vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "charts"));
  const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), "children.config.json"), "utf8")) as { childCompanionIds: Record<string, string> };
  config.childCompanionIds = { tester: "elli" };
  fs.writeFileSync(path.join(rootDir, "children.config.json"), JSON.stringify(config));
  fs.mkdirSync(path.join(rootDir, "src", "context", "tester"), { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), "src/context/qa_map/learning_profile.json"), path.join(rootDir, "src", "context", "tester", "learning_profile.json"));
  return rootDir;
}
const careFiles = (rootDir: string) => fs.readdirSync(path.join(rootDir, "src", "context", "tester", "companion_care")).sort();

describe("her wallet stays hers when her companion changes", () => {
  it("keeps her coins, what she owns and her saved looks, in the same file", () => {
    const rootDir = rootWithChild();
    const before = getChildChart("tester", { rootDir });
    saveCompanionCarePlan(before, { ...before.companionCare.plan,
      economy: { ...before.companionCare.plan.economy, coins: 345 },
      inventory: { ...before.companionCare.plan.inventory, rewards: ["invented-hat"], wearing: { elli: { outfitItemId: "invented-dress", changedAt: "2026-01-02T10:00:00.000Z" } } } });
    expect(careFiles(rootDir)).toEqual(["elli.json"]);

    expect(assignCompanion("tester", { companionId: "hikari", fromCompanionId: "elli", via: "door_swap", at: "2026-01-05T10:00:00.000Z" })).toBe("written");
    const after = getChildChart("tester", { rootDir });
    expect(after.companion.presetId).toBe("hikari");

    const wallet = walletForChild("tester", { rootDir });
    expect(wallet.coins).toBe(345);
    expect(wallet.ownedRewardIds).toEqual(["invented-hat"]);
    expect(wallet.wearing.elli?.outfitItemId).toBe("invented-dress");
    expect(careFiles(rootDir)).toEqual(["elli.json"]); // no second, nearly empty wallet for the new companion
  });

  it("saves after the change go to the same wallet, and the new companion gets her own look in it", () => {
    const rootDir = rootWithChild();
    const before = getChildChart("tester", { rootDir });
    saveCompanionCarePlan(before, { ...before.companionCare.plan, economy: { ...before.companionCare.plan.economy, coins: 50 } });
    assignCompanion("tester", { companionId: "hikari", fromCompanionId: "elli", via: "door_swap", at: "2026-01-05T10:00:00.000Z" });

    const after = getChildChart("tester", { rootDir });
    saveCompanionCarePlan(after, { ...after.companionCare.plan, economy: { ...after.companionCare.plan.economy, coins: 75 },
      inventory: { ...after.companionCare.plan.inventory, wearing: { ...(after.companionCare.plan.inventory.wearing ?? {}), hikari: { changedAt: "2026-01-06T10:00:00.000Z" } } } });

    expect(careFiles(rootDir)).toEqual(["elli.json"]);
    const wallet = walletForChild("tester", { rootDir });
    expect(wallet.coins).toBe(75);
    expect(Object.keys(wallet.wearing)).toEqual(["hikari"]);
  });
});
