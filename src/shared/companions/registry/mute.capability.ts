import { z } from "zod";
import type { CapabilityDefinition } from "../companionContract";

/** Her companion's own mute (owner, 2026-12-27: "she has the ability to mute herself"). The same mute as the button. */
export const muteCapability: CapabilityDefinition = {
  type: "mute",
  version: "1.0",
  phase: 0.5,
  description: `Mute yourself, the same mute as the button on her screen. It is immediate: your voice stops there, so words in the same reply are not heard.
     While muted you hear nothing and say nothing, and a question she has asked stays unanswered. You cannot undo it; a tap on the crossed-out picture brings you back. Test words and activity sounds still play.
     It is for when she wants you silent for a while; one reply she cuts short needs no mute. She can also do it herself by saying only "mute".`,
  whenToUse: ["When she lets you know, in her own words, that she wants you quiet so she can think or work."],
  payloadSchema: z.object({}).strict(),
  defaultPayload: {},
  diagLabel: "Mute herself",
  diagControls: [],
};
