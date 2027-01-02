import { livingProfileLines, readLivingProfile } from "./livingProfileFacts";
import { getChildChart } from "../profiles/childChart";
import { buildShowroomTalkMemoryPrompt } from "./companionShowroomTalk";
import { readCompanionCareMemoryForPrompt } from "./companionInteractionMemory";
import { petFacts } from "./creatureCare";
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
  /** What works and what does not work for her, as her chart says it (12/19: she said her companion talks too much; only the Planner was told). */
  works: string[];
  doesNotWork: string[];
};

const MAX_FAVORITE_LINES = 10;

/** One section of her chart's about-her text, as plain lines. */
function aboutHerSection(aboutHer: string | null, title: RegExp): string[] {
  const section = aboutHer?.split(/^(?=## )/m).find((part) => title.test(part.trim()));
  if (!section) return [];
  return section
    .split("\n")
    .slice(1)
    .map((line) => line.replace(/^\s*[-*]\s*/, "").replace(/\*\*/g, "").trim())
    .filter((line) => line && !/^-+$/.test(line))
    .map((line) => line.slice(0, 160));
}

export function readCompanionChildFacts(
  childId: string,
  opts: { rootDir?: string; chart?: ReturnType<typeof getChildChart> } = {},
): CompanionChildFacts | null {
  try {
    const chart = opts.chart ?? getChildChart(childId, { rootDir: opts.rootDir });
    const aboutHer = chart.childVoice.aboutHer;
    const favorites = [...chart.childVoice.favorites, ...aboutHerSection(aboutHer, /^## favorite things/i)];
    const works = aboutHerSection(aboutHer, /^## what works/i), doesNotWork = aboutHerSection(aboutHer, /^## what doesn.?t work/i);
    console.log(` 🎮 [companion-memory] [child_facts] [included] child=${childId} works=${works.length} does_not_work=${doesNotWork.length}`);
    return {
      name: chart.identity.displayName,
      sayName: chart.identity.ttsName,
      ...(typeof chart.demographics?.age === "number" && { age: chart.demographics.age }),
      ...(typeof chart.demographics?.grade === "number" && { grade: chart.demographics.grade }),
      favorites: [...new Set(favorites)].slice(0, MAX_FAVORITE_LINES),
      works,
      doesNotWork,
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
    facts.works.length ? `What works for her: ${facts.works.join("; ")}.` : null,
    facts.doesNotWork.length ? `What does not work for her: ${facts.doesNotWork.join("; ")}.` : null,
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");
}

/**
 * Everything a companion knows before it speaks to a child: her chart facts and its own memory of her. A companion she
 * has never called starts remembering from her first turn, which is a row in her chart.
 */
export function buildCompanionCallContext(
  input: { childId: string; companionId: string; mode?: string; callSource?: string },
  opts: { rootDir?: string } = {},
): string | undefined {
  const parts = [
    buildCompanionWhoSheIsContext(input, { ...opts, petTool: true }),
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
    /** The surface offers the pet tool (the board and her calls), so the pet block says how to save a name she gives. */
    petTool?: boolean;
  } = {},
): string | undefined {
  let memory: CompanionCareMemory | undefined;
  try {
    // One memory (Part 5b): every surface reads this companion's view of her from her chart; nothing is created by reading.
    memory = readCompanionCareMemoryForPrompt(input.childId, input.companionId, opts);
  } catch (err: unknown) {
    console.error(
      ` 🔴 [companion-memory] [read] [error] child=${input.childId} companion=${input.companionId}`,
      err instanceof Error ? err.message : String(err),
    );
  }
  const parts = [
    formatCompanionChildFacts(readCompanionChildFacts(input.childId, opts)),
    // Shared by every companion: what she told any of them. Each companion's own memory follows.
    livingProfileLines(readLivingProfile(input.childId)),
    // Every pet in her own den, named and unnamed (owner 12/16: she named her pets and her companion said they were not real).
    input.childId === "showroom" ? undefined : petFacts(input.childId, { chart: opts.chart, rootDir: opts.rootDir, petTool: opts.petTool }),
    // Her world: day, light, weather, birthday, time since you last talked (owner 2026-11-15). Today's play and school
    // results are work detail: lookUp schoolwork (Part 6).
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

