import { tool } from "ai";
import { z } from "zod";
import { COMPANION_CAPABILITIES, companionActDescription } from "../../shared/companions/registry";

/** The registry's strict payload shapes are the only source: the model reads exactly what the validator accepts. */
const registryPayloadSchemas = [...COMPANION_CAPABILITIES.values()].map((def) => def.payloadSchema) as unknown as [
  z.ZodTypeAny,
  z.ZodTypeAny,
  ...z.ZodTypeAny[],
];

export interface CompanionActHost {
  companionAct(args: Record<string, unknown>): Promise<Record<string, unknown>>;
}

/**
 * Single root object schema so Anthropic tool input_schema stays type: "object".
 */
const companionActInputSchema = z.object({
  type: z
    .enum([...COMPANION_CAPABILITIES.keys()] as [string, ...string[]])
    .describe("Which action; each is described above."),
  payload: z
    .union(registryPayloadSchemas)
    .describe("Payload for that capability: exactly one of these shapes, no other keys (animate takes animation, emote takes emote)."),
  presenceAfterSpeech: z
    .enum(["standby_after_speech", "await_child_response"])
    .optional()
    .describe(
      "For child-requested help only: omit to return to standby after speaking, or await_child_response when your response ends with one useful question.",
    ),
});

export function createCompanionActTool(host: CompanionActHost) {
  return tool({
    description:
      `${companionActDescription()}\nFacial expressions can also be inline tags. During requested activity help, presenceAfterSpeech may keep one useful follow-up open; otherwise you return to standby.`,
    inputSchema: companionActInputSchema,
    execute: async (args) =>
      host.companionAct(args as Record<string, unknown>),
  });
}
