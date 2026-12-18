import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { libraryGameForStep, libraryGameOffer } from "./libraryGames";
import { spellingSuccessorToolkit, type SuccessorFacts } from "./spellingSuccessorTools";
import { GAME_CSP, ENCOUNTER_GOAL, builderModelFor, gameBuilderModel, spellingGameProblems, withoutSecurityRule } from "./spellingGameBuilder";
import { adaptiveProgressionModel } from "./directMathExperience";
import { GAME_VERDICTS, encounterHistory, normalizeGameVerdict, shelfFrom } from "./gameTrackRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";

// Owner, 2026-12-07, after a five-model Boss bench both children loved: Quest and Boss stops are always a new game, so
// each one is a surprise and an honest check of what she has mastered. On the kiosk, 23 of 31 Quest/Boss stops had been
// a library repeat or a built-in (one library Boss four times; the twins got each other's games). Opus 5.5 builds
// Quest and Boss; Sonnet 5.5 builds everything else. Finished Quest/Boss games grow her own shelf for practice stops.

describe("Quest and Boss are always a new game", () => {
  it("never places a library game on a Quest or Boss; a library game goes on a practice step", () => {
    expect(libraryGameForStep("opus-reina", "quest")).toBeUndefined();
    expect(libraryGameForStep("fable-reina", "boss")).toBeUndefined();
    expect(libraryGameForStep("opus-reina", "baseline")).toBe("opus-reina");
    expect(libraryGameForStep("elli-classroom", "baseline")).toBe("elli-classroom");
    expect(libraryGameForStep("elli-classroom", "quest")).toBeUndefined();
  });

  it("never serves her twin's library game, even from an older saved decision", () => {
    expect(libraryGameForStep("opus-reina", "baseline", "ila")).toBeUndefined();
    expect(libraryGameForStep("opus-reina", "baseline", "reina")).toBe("opus-reina");
    expect(libraryGameForStep("elli-classroom", "baseline", "ila")).toBe("elli-classroom");
  });

  it("offers a child only her own library games, never her twin's", () => {
    expect(libraryGameOffer({ subject: "math", encounterOffered: true, childId: "reina" }).games.map(game => game.id).sort()).toEqual(["fable-reina", "opus-reina"]);
    expect(libraryGameOffer({ subject: "math", encounterOffered: true, childId: "ila" }).games).toEqual([]);
    expect(libraryGameOffer({ subject: "math", encounterOffered: true, childId: "reina" }).line).not.toMatch(/on your quest or boss step/i);
  });

  const problem = (id: string, prompt: string, expected: number) => ({ id, prompt, response: { mode: "numeric", expected, acceptedForms: [String(expected)] },
    lineage: { exposure: "unseen", measurementRole: "practice" } }) as never;
  const facts = (): SuccessorFacts => ({
    builtIns: [], rerunnable: () => true, evaluationIds: [], allowedActions: ["generate_quest"], idPrefix: "next",
    activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }, { id: "number-line", checkpoint: true, setup: { type: "number-line" } }],
    problems: [problem("hw-r-1", "Share 12 counters into 3 equal groups.", 4), problem("hw-r-2", "How many groups of 5 make 20?", 4)],
    libraryGames: { games: [{ id: "opus-reina", title: "Squad Gym", role: "quest" }] },
  });
  const addStep = () => spellingSuccessorToolkit(facts()).tools.find(tool => tool.name === "add_step")!;
  const step = (extra: Record<string, unknown>) => ({ built_in: "generated-game", problems: ["hw-r-1"], check_first: true, title: "Lantern Vault", purpose: "Check sharing on her own.",
    story: "The vault opens for fair shares.", picture: "A glowing vault", ...extra });
  const decided = () => ({ next: 0, steps: [], decision: { progressionAction: "generate_quest" } }) as never;

  it("refuses a library game on the Quest step and accepts it on a practice step", () => {
    const tool = addStep();
    const refused = tool.run(decided(), tool.schema.parse(step({ encounter: "quest", library_game: "opus-reina" })));
    expect(refused.ok).toBe(false);
    expect(refused.ok ? "" : refused.error).toMatch(/always a new game/i);
    const practice = tool.run(decided(), tool.schema.parse(step({ encounter: "none", check_first: false, library_game: "opus-reina" })));
    expect(practice.ok).toBe(true);
  });

  it("refuses a menu game that is not built new for her on the Quest step", () => {
    const tool = addStep();
    const out = tool.run(decided(), tool.schema.parse(step({ encounter: "quest", built_in: "number-line" })));
    expect(out.ok).toBe(false);
    expect(out.ok ? "" : out.error).toMatch(/generated-game/);
  });
});

describe("spelling Quest and Boss are new games too", () => {
  const spellingFacts = (): SuccessorFacts => ({
    builtIns: [{ nodeId: "radar-check", title: "Radar Check", implementationType: "word-radar", wordIds: ["w-1"], responseMode: "typed", checkpoint: true }],
    activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }, { id: "word-radar:hidden", checkpoint: true, setup: { type: "word-radar" } }],
    rerunnable: () => true, evaluationIds: [], allowedActions: ["generate_quest"], idPrefix: "next",
  } as unknown as SuccessorFacts);
  const spellingStep = (built_in: string) => ({ built_in, words: ["w-1"], title: "Lantern Vault", purpose: "Check her words.", story: "The vault opens.", picture: "A vault", encounter: "quest" });
  const decided = () => ({ next: 0, steps: [], decision: { progressionAction: "generate_quest" } }) as never;

  it("refuses a hidden-word check or a re-run as the Quest, and accepts a new game", () => {
    const tool = spellingSuccessorToolkit(spellingFacts()).tools.find(row => row.name === "add_step")!;
    for (const id of ["word-radar:hidden", "radar-check"]) {
      const out = tool.run(decided(), tool.schema.parse(spellingStep(id)));
      expect(out.ok ? "" : out.error).toMatch(/always a new game built for her/);
    }
    expect(tool.run(decided(), tool.schema.parse(spellingStep("generated-game"))).ok).toBe(true);
  });
});

describe("who builds which game", () => {
  it("Opus 5.5 builds Quest and Boss; Sonnet 5.5 builds every other game", () => {
    expect(gameBuilderModel({ role: "quest" })).toBe("claude-opus-5-5");
    expect(gameBuilderModel({ role: "boss" })).toBe("claude-opus-5-5");
    expect(gameBuilderModel({ role: "baseline" })).toBe("claude-sonnet-5-5");
    expect(adaptiveProgressionModel({ role: "boss" })).toBe("claude-opus-5-5");
    expect(adaptiveProgressionModel({ role: "baseline" })).toBe("claude-sonnet-5-5");
  });

  it("records who made a bound game: the model, or recorded/replay when no model call made it now", () => {
    expect(builderModelFor("model", { role: "boss" })).toBe("claude-opus-5-5");
    expect(builderModelFor("recorded", { role: "boss" })).toBe("recorded");
    expect(builderModelFor("replay", { role: "baseline" })).toBe("replay");
    // A build whose bind lost the race to her session is still the model's.
    expect(fs.readFileSync(path.join(__dirname, "spellingGameBuilder.ts"), "utf8")).toMatch(/requestHash, elapsedMs: 0, inputTokens: 0, outputTokens: 0, builtBy: "model"/);
  });
});

describe("room to be creative", () => {
  it("lets a game load a library from an approved CDN, and nothing else from outside", () => {
    const three = `<script src="https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js"></script><script type="module">import * as T from "https://unpkg.com/three@0.170.0/build/three.module.js";</script>`;
    expect(spellingGameProblems(three).join(" ")).not.toMatch(/reaches outside/);
    expect(spellingGameProblems(`<script src="https://evil.example.com/x.js"></script>`).join(" ")).toMatch(/reaches outside/);
    expect(spellingGameProblems(`<script>fetch("https://cdn.jsdelivr.net/x")</script>`).join(" ")).toMatch(/reaches outside/);
    expect(GAME_CSP).toContain("https://cdn.jsdelivr.net");
    expect(GAME_CSP).toContain("connect-src 'none'");
  });

  it("flags a module import from a site outside the approved ones", () => {
    expect(spellingGameProblems(`<script type="module">import * as T from "https://evil.example.com/three.js";</script>`).join(" ")).toMatch(/reaches outside/);
    expect(spellingGameProblems(`<script type="module">const T = await import("https://evil.example.com/x.js");</script>`).join(" ")).toMatch(/reaches outside/);
    expect(spellingGameProblems(`<script type="module">import * as T from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";</script>`).join(" ")).not.toMatch(/reaches outside/);
  });

  it("strips an older game's security rule before a rebuild, so a new library is never blocked", () => {
    const old = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src 'none'"><p>game</p>`;
    expect(withoutSecurityRule(old)).toBe("<p>game</p>");
    expect(withoutSecurityRule(`${GAME_CSP}<p>game</p>`)).toBe("<p>game</p>");
  });

  it("asks for an intense, rewarding Quest/Boss and lets it use any approved library", () => {
    expect(ENCOUNTER_GOAL.boss).toMatch(/intense/i);
    expect(ENCOUNTER_GOAL.boss).toMatch(/impress her any way you can/i);
    expect(ENCOUNTER_GOAL.quest).toMatch(/new/i);
  });

  it("puts no size cap on a game", () => {
    for (const file of ["directMathExperience.ts", "canonicalProgressionGenerator.ts"]) {
      expect(fs.readFileSync(path.join(__dirname, file), "utf8")).not.toMatch(/under 24,000 characters/);
    }
  });
});

const node = (nodeId: string, role: string, title: string) => ({ nodeId, role, title, state: "completed", implementationType: "generated-game",
  artifactBinding: { localArtifactPath: `/homework/games/${nodeId}.html` }, academicTarget: { domain: "math" } });
const cycle = (childId: string, homeworkId: string, nodes: unknown[]) => ({ childId, homeworkId, domain: "math", nodes, observations: [], decisionHistory: [] }) as unknown as LearningCycleRecordV2;

describe("her library grows from Quest and Boss", () => {
  it("puts her finished Quest and Boss games on her shelf, and never her twin's", () => {
    const cycles = [cycle("kid-a", "hw-1", [node("q1", "quest", "Lantern Vault"), node("b1", "boss", "Moon Titan"), node("p1", "baseline", "Counter Camp")]),
      cycle("kid-b", "hw-1", [node("q9", "quest", "Twin's Quest")])];
    const shelf = shelfFrom(cycles, { childId: "kid-a", homeworkId: "hw-2", domain: "math" });
    expect(shelf.map(game => game.title).sort()).toEqual(["Counter Camp", "Lantern Vault", "Moon Titan"]);
  });

  it("lists the Quest and Boss games she already has, so the next one is new", () => {
    const cycles = [cycle("kid-a", "hw-1", [node("q1", "quest", "Lantern Vault"), node("p1", "baseline", "Counter Camp")]), cycle("kid-b", "hw-1", [node("b9", "boss", "Twin's Boss")])];
    expect(encounterHistory(cycles, { childId: "kid-a", domain: "math" })).toEqual(["Lantern Vault (quest)"]);
  });
});

describe("one list of what can happen to a game", () => {
  it("is new, reuse, repair, enhance, retire or watch, and older notes keep their meaning", () => {
    expect([...GAME_VERDICTS]).toEqual(["new", "reuse", "repair", "enhance", "retire", "watch"]);
    expect(normalizeGameVerdict("keep")).toBe("reuse");
    expect(normalizeGameVerdict("fix")).toBe("repair");
    expect(normalizeGameVerdict("rebuild")).toBe("new");
    expect(normalizeGameVerdict("demote")).toBe("retire");
    expect(normalizeGameVerdict("not_enough_yet")).toBe("watch");
    expect(normalizeGameVerdict("enhance")).toBe("enhance");
    expect(normalizeGameVerdict("nonsense")).toBeUndefined();
  });

  it("offers the Planner the six on note_game", () => {
    const played = { nodeId: "p1", title: "Counter Camp", answers: 4, right: 3 };
    const tool = spellingSuccessorToolkit({ builtIns: [], rerunnable: () => true, evaluationIds: [], allowedActions: ["generate_support"], idPrefix: "next",
      activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }], gameVerdicts: true, playedGames: [played] } as SuccessorFacts).tools.find(row => row.name === "note_game")!;
    for (const verdict of GAME_VERDICTS) expect(() => tool.schema.parse({ game: "p1", verdict, why: "from her first tries", ...(verdict === "repair" || verdict === "enhance" ? { change: "one change" } : {}) })).not.toThrow();
    expect(() => tool.schema.parse({ game: "p1", verdict: "keep", why: "x" })).toThrow();
  });
});
