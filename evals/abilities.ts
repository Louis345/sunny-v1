/**
 * Does she know what she can do? The request half: what every companion is really handed on each screen, and from it the
 * list of her abilities. Nothing here is a hand-kept copy: her prompt and tools come from the product's own builders, and
 * a tool with a list of types (companionAct) counts as one ability per type the product would really carry out.
 */
import fs from "node:fs";
import path from "node:path";
import { asSchema } from "ai";
import { buildSessionPrompt } from "../src/agents/prompts";
import { companionForSession } from "../src/companions/loader";
import { buildCompanionRequest } from "../src/server/companion-response-runner";
import { showroomCallTools } from "../src/server/companionCoreTools";
import { buildShowroomTalkSystemPrompt, type ShowroomTalkMode } from "../src/server/companionShowroomTalk";
import { companionAbilitiesLine } from "../src/server/companionTurnTaking";
import { buildCurrentBoardSnapshot } from "../src/server/currentBoardSnapshot";
import { createSessionContext } from "../src/server/session-context";
import { SessionManager } from "../src/server/session-manager";
import { COMPANION_CAPABILITIES } from "../src/shared/companions/registry";

const folder = path.join(process.cwd(), "src/prompts/companions");
export const companions = fs.readdirSync(folder).filter((id) => fs.existsSync(path.join(folder, id, "personality.md")));

const BOARD: Record<string, Record<string, unknown>> = {
  hallway: { screenReport: { screen: "hallway" } },
  farm: { screenReport: { screen: "farm" } },
  tutor: { tutorVisit: true, screenReport: { screen: "tutor", tutor: { stage: "curtain", road: { stars: 2, total: 5, at: "stars", prize: "Kite Race" } } } },
  activity: { screenReport: { screen: "activity", boardId: "b", nodeId: "n" }, currentBoardSnapshot: buildCurrentBoardSnapshot({ childId: "eval", sessionId: "abilities-eval",
    state: { game: "generated-game", nodeId: "n", itemId: "i", phase: "response", currentChallenge: "8 + 5", launchToken: "eval", answerVisibility: "hidden" } }) },
};
const CALLS: Record<string, ShowroomTalkMode> = { call: "video_call", showroom: "showroom" };
export const surfaces = [...Object.keys(BOARD), ...Object.keys(CALLS)];

type Tool = { name: string; description: string; inputSchema: Record<string, any> };
export type CompanionRequest = { surface: string; system: string; prompt: string; tools: Tool[] };

/** What the model gets when the child (invented, with no chart) says `said` to this companion on this screen. */
export async function requestFor(id: string, surface: string, said: string): Promise<CompanionRequest> {
  const name = companionForSession("Robin" as never, id).name;
  if (surface in CALLS) {
    const mode = CALLS[surface]!, tools = showroomCallTools({ mode });
    const system = buildShowroomTalkSystemPrompt({ companionId: id, companionName: name, showroomTheme: "her room", personality: "", mode,
      ...(mode === "video_call" && { callSource: "game_reward" as const, relationshipState: "earned_reward" as const }) });
    return { surface, prompt: said, system: `${system}\n${companionAbilitiesLine(tools.map((tool) => tool.name))}`,
      tools: tools.map((tool) => ({ name: tool.name, description: tool.description ?? "", inputSchema: tool.input_schema })) };
  }
  process.env.ADVENTURE_MAP = "true"; // as on the kiosk
  const ws = { readyState: 1, OPEN: 1, send() {}, close() {}, on() {}, removeAllListeners() {} };
  const session = new SessionManager(ws as never, "creator") as any;
  const companion = companionForSession("Robin" as never, id);
  Object.assign(session, { chartChildId: `eval-${id}`, companionPresence: "summoned", companionInteractionMode: "conversation",
    companion: { ...companion, systemPrompt: await buildSessionPrompt("Robin" as never, companion.markdownPath, "homework", [], "homework") },
    ctx: createSessionContext({ childName: "Robin" as never, sessionType: "homework" }),
    ttsBridge: { setSpeechRate: async (speed: number) => ({ speed }), getSpeechRate: () => 1 } }, BOARD[surface]);
  const request = buildCompanionRequest(session, said);
  return { surface, system: request.profile.systemPrompt, prompt: request.userMessage, tools: Object.entries(request.tools).map(([tool, spec]: [string, any]) =>
    ({ name: tool, description: spec.description ?? "", inputSchema: (asSchema(spec.inputSchema) as { jsonSchema: Record<string, any> }).jsonSchema })) };
}

/** One thing she can do. `told`: her request lists it as one of her actions, or says what it does. `named`: its name is at least in there. */
export type Ability = { id: string; tool: string; about: string; named: boolean; told: boolean };

export function abilitiesIn({ system, tools }: CompanionRequest): Ability[] {
  return tools.flatMap((tool): Ability[] => {
    if (tool.name !== "companionAct") return [{ id: tool.name, tool: tool.name, about: tool.description, named: true, told: Boolean(tool.description.trim()) }];
    const listed: string[] | undefined = tool.inputSchema.properties?.type?.enum; // a call lists its types; a board carries out any type in the registry
    const text = `${system}\n${JSON.stringify(tool)}`;
    return [...COMPANION_CAPABILITIES.values()].filter((one) => !listed || listed.includes(one.type)).map((one) => ({ id: one.type, tool: tool.name, about: one.diagLabel,
      named: new RegExp(`\\b${one.type}\\b`).test(text), told: Boolean(listed) || system.includes(one.description) }));
  });
}

/** What some companion can do somewhere, and this one cannot do here. */
export const missingIn = (request: CompanionRequest): string[] => {
  const here = new Set(abilitiesIn(request).map((one) => one.id));
  return [...COMPANION_CAPABILITIES.keys()].filter((type) => !here.has(type));
};
