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
