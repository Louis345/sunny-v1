/**
 * The stuck replay's toolkit: the kiosk's own tool names, schemas and descriptions (companionAct, lookUp, note,
 * setSpeechRate, plus spellingHelp on a spelling check), with effects stubbed so a replay writes nothing. Before
 * 12/18 the replay gave the model 2 tools and could never see a tool-first turn.
 */
import { tool } from "ai";
import { createCompanionActTool } from "../src/agents/tools/companionAct";
import { LOOK_UP_DESCRIPTION, LOOK_UP_TOOL, NOTE_DESCRIPTION, NOTE_TOOL, lookUpInputSchema, noteInputSchema } from "../src/server/companionCoreToolSpec";
import { createReplayWordTools } from "../src/server/companionReplayTool";
import { createSpeechTools } from "../src/server/companionSpeechTools";

export function replayToolkit(input: { snapshot: Record<string, unknown>; check?: boolean; itemId?: string; speechRate?: number }) {
  const called: string[] = [];
  let rate = input.speechRate ?? 1;
  const tools: Record<string, unknown> = {
    companionAct: createCompanionActTool({ companionAct: async () => { called.push("companionAct"); return { ok: true }; } } as never),
    [LOOK_UP_TOOL]: tool({ description: LOOK_UP_DESCRIPTION, inputSchema: lookUpInputSchema,
      execute: async () => { called.push(LOOK_UP_TOOL); return "Nothing found."; } }),
    [NOTE_TOOL]: tool({ description: NOTE_DESCRIPTION, inputSchema: noteInputSchema,
      execute: async () => { called.push(NOTE_TOOL); return { saved: true }; } }),
    ...createReplayWordTools({ snapshot: () => input.snapshot, playbackBusy: () => false,
      assessmentItemId: () => (input.check ? input.itemId : undefined), requestNarration: () => { called.push("spellingHelp"); } } as never),
    ...createSpeechTools({ getSpeechRate: () => rate, setSpeechRate: (speed: number) => { rate = speed; return { speed }; } } as never, () => { called.push("setSpeechRate"); }),
  };
  return { tools, called, rate: () => rate };
}
