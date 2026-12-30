/**
 * Companion capability registry barrel (COMPANION-API-001+).
 * New capability: add *.capability.ts and one import line below.
 */

import type { CapabilityDefinition } from "../companionContract";
import { animateCapability } from "./animate.capability";
import { cameraCapability } from "./camera.capability";
import { checkBackInCapability } from "./check-back-in.capability";
import { emoteCapability } from "./emote.capability";
import { moveCapability } from "./move.capability";
import { muteCapability } from "./mute.capability";
import { petCapability } from "./pet.capability";
import { showLevelPathCapability } from "./show-level-path.capability";

const entries: CapabilityDefinition[] = [
  emoteCapability,
  cameraCapability,
  animateCapability,
  moveCapability,
  showLevelPathCapability,
  checkBackInCapability,
  petCapability,
  muteCapability,
];

export const COMPANION_CAPABILITIES: Map<string, CapabilityDefinition> = new Map(
  entries.map((def) => [def.type, def]),
);

/** What companionAct's own description says on every surface: each action she has there, in the registry's words. The only list. */
export function companionActDescription(types: readonly string[] = [...COMPANION_CAPABILITIES.keys()]): string {
  return ["Your body, your camera and what you can do on her screen. A gesture is done here, not said aloud. Each `type`, with an example payload:",
    ...types.map((type) => {
      const { description, whenToUse, defaultPayload } = COMPANION_CAPABILITIES.get(type)!;
      return `- ${type} ${JSON.stringify(defaultPayload)}: ${description.replace(/\s+/g, " ")} ${whenToUse.join(" ")}`;
    })].join("\n");
}
