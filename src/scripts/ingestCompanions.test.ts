import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { CompanionRegistry } from "../prompts/companions/registry";
import { resolveManifestVrmUrl } from "../scripts/ingestCompanions";

const folder = path.resolve(process.cwd(), "src/prompts/companions/doozy");

describe("Doozy, a selectable companion with a private model", () => {
  it("is a full companion with her own voice", () => {
    const doozy = CompanionRegistry.getById("doozy");
    expect(doozy.name).toBe("Doozy");
    expect(doozy.voiceId).toBe("vHJNWJV1N8bIl6t3X90c");
    expect(doozy.getGrowthModifier(1)).toBeTruthy();
  });

  it("is never scary, pushy about coins or mean", () => {
    const persona = fs.readFileSync(path.join(folder, "personality.md"), "utf8");
    expect(persona).toMatch(/^## Never/m);
    expect(persona.split("## Never")[1]).toMatch(/scary/i);
    expect(persona.split("## Never")[1]).toMatch(/coins/i);
  });

  it("marks her model private, because its license forbids putting the file in a public repo", () => {
    const config = JSON.parse(fs.readFileSync(path.join(folder, "companion.json"), "utf8")) as { privateModel?: boolean };
    expect(config.privateModel).toBe(true);
  });
});

describe("a companion whose model is missing on the machine that runs the ingest", () => {
  const missing = "/companions/not-on-this-machine.vrm";
  it("is kept when its model is private", () => {
    expect(resolveManifestVrmUrl({ vrmPath: missing, privateModel: true })).toBe(missing);
  });
  it("is still dropped when its model should be in the repo", () => {
    expect(resolveManifestVrmUrl({ vrmPath: missing })).toBeNull();
  });
});
