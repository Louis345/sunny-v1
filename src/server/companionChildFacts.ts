import { livingProfileLines, readLivingProfile } from "./livingProfileFacts";
import { getChildChart } from "../profiles/childChart";
import { buildShowroomTalkMemoryPrompt } from "./companionShowroomTalk";
import { ensureCompanionRelationship } from "./companionInteractionMemory";
import { readCompanionCareMemoryForPrompt } from "./companionInteractionMemory";
import { petFacts } from "./creatureCare";
import { todaysPlayLines } from "./todaysPlayFacts";
import { companionWorldLines } from "./companionWorldFacts";
import { sideTalkLine } from "./companionSideTalk";
import { callScreenControlsBlock } from "../shared/companions/callScreenControls";
import type { CompanionCareMemory } from "../shared/companionCareTypes";

/** Facts any companion gets about the child, read from her chart (Law 12). No clinical notes. */
export type CompanionChildFacts = {
  name: string;
  sayName: string;
  age?: number;
  grade?: number;
  favorites: string[];
};

const MAX_FAVORITE_LINES = 10;

function favoriteThingsFromSoul(aboutHer: string | null): string[] {
  if (!aboutHer) return [];
  const section = aboutHer.split(/^(?=## )/m).find((part) => /^## favorite things/i.test(part.trim()));
  if (!section) return [];
  return section
    .split("\n")
    .slice(1)
    .map((line) => line.replace(/^\s*[-*]\s*/, "").trim())
    .filter((line) => line && !/^-+$/.test(line))
    .map((line) => line.slice(0, 160));
}

export function readCompanionChildFacts(
  childId: string,
  opts: { rootDir?: string; chart?: ReturnType<typeof getChildChart> } = {},
): CompanionChildFacts | null {
  try {
    const chart = opts.chart ?? getChildChart(childId, { rootDir: opts.rootDir });
    const favorites = [...chart.childVoice.favorites, ...favoriteThingsFromSoul(chart.childVoice.aboutHer)];
    return {
      name: chart.identity.displayName,
      sayName: chart.identity.ttsName,
      ...(typeof chart.demographics?.age === "number" && { age: chart.demographics.age }),
      ...(typeof chart.demographics?.grade === "number" && { grade: chart.demographics.grade }),
      favorites: [...new Set(favorites)].slice(0, MAX_FAVORITE_LINES),
    };
  } catch (err: unknown) {
    // A call still happens without facts; the log says the companion is talking to someone it cannot name.
    console.warn(
      ` 🎮 [companion-memory] [child_facts] [unavailable] child=${childId} reason=${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

export function formatCompanionChildFacts(facts: CompanionChildFacts | null): string | undefined {
  if (!facts) return undefined;
  return [
    "Who you are talking to (facts from the child's chart; you already know her, so never ask her name):",
    `Name: ${facts.name} (say it ${facts.sayName}).`,
    [facts.age != null && `age ${facts.age}`, facts.grade != null && `grade ${facts.grade}`].filter(Boolean).join(", ") || null,
    facts.favorites.length ? `Things she loves: ${facts.favorites.join("; ")}.` : null,
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");
}

/**
 * Everything a companion knows before it speaks to a child: her chart facts and its own memory of her. First contact
 * creates the relationship, so a companion she has never called still starts remembering from this turn.
 */
export function buildCompanionCallContext(
  input: { childId: string; companionId: string; mode?: string; callSource?: string },
  opts: { rootDir?: string } = {},
): string | undefined {
  const parts = [
    buildCompanionWhoSheIsContext(input, opts),
    // Her own side-conversation clock, when she set one (owner 2026-11-15). Homework adds it to each turn itself.
    sideTalkLine(sideTalkKey(input.childId, input.companionId)),
    callScreenLines(input),
  ].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join("\n") : undefined;
}

/**
 * Who she is: one block for every mode, video call and homework alike (December 2026: "Elli only talks about work";
 * homework turns knew only the companion's memory). `shapeMemory` lets a mode drop memory its live facts already own.
 */
export function buildCompanionWhoSheIsContext(
  input: { childId: string; companionId: string },
  opts: {
    rootDir?: string;
    /** Her chart when the caller already read it this turn (one chart read per homework turn). */
    chart?: ReturnType<typeof getChildChart>;
    shapeMemory?: (memory: CompanionCareMemory | undefined) => CompanionCareMemory | undefined;
    /** Homework turns read memory only; a call is first contact and creates the relationship. */
    readOnly?: boolean;
    /** The surface offers the pet tool (the board), so the pet block says how to save a name she gives. */
    petTool?: boolean;
  } = {},
): string | undefined {
  let memory: CompanionCareMemory | undefined;
  try {
    memory = opts.readOnly
      ? readCompanionCareMemoryForPrompt(input.childId, input.companionId, opts)
      : ensureCompanionRelationship(input.childId, input.companionId, opts).memory;
  } catch (err: unknown) {
    console.error(
      ` 🔴 [companion-memory] [relationship_ensure] [error] child=${input.childId} companion=${input.companionId}`,
      err instanceof Error ? err.message : String(err),
    );
  }
  const parts = [
    formatCompanionChildFacts(readCompanionChildFacts(input.childId, opts)),
    // Shared by every companion: what she told any of them. Each companion's own memory follows.
    livingProfileLines(readLivingProfile(input.childId)),
    // Shared by every companion: today's board play from her learning record (nothing when she did not play today).
    todaysPlayLines(input.childId, opts),
    // Every pet in her own den, named and unnamed (owner 12/16: she named her pets and her companion said they were not real).
    input.childId === "showroom" ? undefined : petFacts(input.childId, { chart: opts.chart, rootDir: opts.rootDir, petTool: opts.petTool }),
    // Her world: day, light, weather, birthday, time since you last talked, recent school results (owner 2026-11-15).
    input.childId === "showroom" ? undefined : companionWorldLines(input.childId, input.companionId, opts),
    buildShowroomTalkMemoryPrompt(opts.shapeMemory ? opts.shapeMemory(memory) : memory),
  ].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join("\n") : undefined;
}

/** In a video call, the controls really on her screen, from the same constant the call overlay draws (2026-11-11). */
function callScreenLines(input: { childId: string; mode?: string; callSource?: string }): string | undefined {
  if (input.mode !== "video_call") return undefined;
  const own = input.childId !== "showroom";
  const block = callScreenControlsBlock({ games: own, shop: own && input.callSource === "game_reward" });
  console.log(` 🎮 [companion-context] [screen-controls] [included] count=${block.count}`);
  return block.text;
}

/** One clock per child and companion, the same key in a call and in a homework session. */
export function sideTalkKey(childId: string, companionId: string): string {
  return `${childId.trim().toLowerCase()}:${companionId.trim().toLowerCase()}`;
}

