import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { COMPANION_WAKE_NAMES, companionForSession, wakeNamesFor } from "../companions/loader";
import { getChildChart } from "../profiles/childChart";
import { CompanionRegistry } from "../prompts/companions/registry";

/**
 * Companion swap plan, step 4: any companion in the registry can be a child's companion. Before this, only three
 * hand-listed companions loaded: the chart threw for the others and the live session fell back to Elli.
 */
const roots: string[] = [];
afterEach(() => { roots.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })); });

/** A throwaway context root whose one invented child is given `companionId` by the config. */
function rootWithChild(companionId: string): string {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-registry-"));
  roots.push(rootDir);
  const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), "children.config.json"), "utf8")) as { childCompanionIds: Record<string, string> };
  config.childCompanionIds = { tester: companionId };
  fs.writeFileSync(path.join(rootDir, "children.config.json"), JSON.stringify(config));
  fs.mkdirSync(path.join(rootDir, "src", "context", "tester"), { recursive: true });
  fs.copyFileSync(path.join(process.cwd(), "src/context/qa_map/learning_profile.json"), path.join(rootDir, "src", "context", "tester", "learning_profile.json"));
  return rootDir;
}

describe("any registry companion can be her companion", () => {
  const hikari = CompanionRegistry.getById("hikari");

  it("the live session runs a registry companion as herself, in her own voice", () => {
    const companion = companionForSession("creator", "hikari");
    expect(companion.name).toBe("Hikari");
    expect(companion.voiceId).toBe(hikari.voiceId);
    expect(companion.wakeNames).toContain("Hikari");
    expect(companion.childName).toBe("creator");
    expect(fs.existsSync(companion.markdownPath)).toBe(true);
  });

  it("her own name wakes her, the shared names still do, and other companions' names do not", () => {
    const names = wakeNamesFor(companionForSession("creator", "hikari"));
    expect(names).toEqual(expect.arrayContaining(["Hikari", ...COMPANION_WAKE_NAMES]));
    expect(names).not.toContain("Princess"); // an everyday word: only her own session listens for it
    expect(fs.readFileSync(path.join(__dirname, "session-manager.ts"), "utf8")).not.toContain("COMPANION_WAKE_NAMES");
  });

  it("her chart resolves a registry companion with her own name and body", () => {
    const chart = getChildChart("tester", { rootDir: rootWithChild("hikari") });
    expect(chart.companion.presetId).toBe("hikari");
    expect(chart.companion.displayName).toBe("Hikari");
    expect(chart.companion.config.companionId).toBe("hikari");
    expect(chart.companion.config.vrmUrl).toBe(hikari.vrmPath);
  });

  it("an id nobody knows degrades to the default companion, so her chart still opens", () => {
    const chart = getChildChart("tester", { rootDir: rootWithChild("not-a-companion") });
    expect(chart.companion.presetId).toBe("elli");
  });
});
