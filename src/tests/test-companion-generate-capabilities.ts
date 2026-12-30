import { describe, expect, it } from "vitest";
import { COMPANION_CAPABILITIES, companionActDescription } from "../shared/companions/registry";
import { ANIMATION_IDS } from "../shared/companions/animations.generated";
import { z } from "zod";

describe("companionAct describes itself", () => {
  it("names every action in the registry, with when to use it", () => {
    const text = companionActDescription();
    for (const type of COMPANION_CAPABILITIES.keys()) expect(text).toContain(`- ${type} `);
    expect(text).toMatch(/show_level_path[\s\S]*never open it proactively/i);
  });

  it("leaves out an action a surface does not have", () => {
    expect(companionActDescription(["mute"])).not.toContain("- pet ");
  });

  it("animate capability schema only accepts FBX-backed animation IDs from animations.generated.ts", () => {
    const animateDef = COMPANION_CAPABILITIES.get("animate");
    if (!animateDef) throw new Error("animate capability not registered");

    // Every ANIMATION_IDS entry is valid
    for (const id of ANIMATION_IDS) {
      const result = animateDef.payloadSchema.safeParse({ animation: id });
      expect(result.success, `expected ${id} to be valid`).toBe(true);
    }

    // A conceptual name without an FBX (e.g. "walk") is rejected
    const rejected = animateDef.payloadSchema.safeParse({ animation: "walk" });
    expect(rejected.success).toBe(false);
  });

  it("animate capability diagControls options match ANIMATION_IDS", () => {
    const animateDef = COMPANION_CAPABILITIES.get("animate");
    if (!animateDef) throw new Error("animate capability not registered");

    const dropdown = animateDef.diagControls.find(
      (c) => c.kind === "dropdown" && c.key === "animation",
    );
    expect(dropdown).toBeDefined();
    if (dropdown?.kind !== "dropdown") throw new Error("not a dropdown");

    expect(new Set(dropdown.options)).toEqual(new Set(ANIMATION_IDS));
  });
});
