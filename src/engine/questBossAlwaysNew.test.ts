import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { libraryGameForStep, libraryGameOffer } from "./libraryGames";
import { spellingSuccessorToolkit, type SuccessorFacts } from "./spellingSuccessorTools";
import { GAME_CSP, ENCOUNTER_GOAL, builderModelFor, gameBuilderModel, spellingGameProblems, withoutSecurityRule } from "./spellingGameBuilder";
import { adaptiveProgressionModel } from "./directMathExperience";
import { GAME_VERDICTS, encounterHistory, normalizeGameVerdict, shelfFrom } from "./gameTrackRecord";
import type { LearningCycleRecordV2 } from "./learningCycleRepository";

// Owner, 2026-12-07, after a five-model Boss bench both children loved: Opus 5.5 builds Quest and Boss; Sonnet 5.5
// builds everything else. FREE-01 (owner 2026-12-15): whether a Quest or Boss is a new game or a familiar mechanic is
// the AI's call. What stays in code is the honest check: her own items, unseen problems with check_first in math, her
// list words hidden in spelling, never a teach game, never another child's game (contract 64).

describe("a Quest or Boss may be a new game or a familiar one; the check stays honest", () => {
  it("places her own library game on a Quest or Boss, never a teach game there, never her twin's", () => {
    expect(libraryGameForStep("opus-reina", "quest")).toBe("opus-reina");
    expect(libraryGameForStep("fable-reina", "boss")).toBe("fable-reina");
    expect(libraryGameForStep("opus-reina", "baseline")).toBe("opus-reina");
    expect(libraryGameForStep("elli-classroom", "baseline")).toBe("elli-classroom");
    expect(libraryGameForStep("elli-classroom", "quest")).toBeUndefined();
    expect(libraryGameForStep("opus-reina", "quest", "ila")).toBeUndefined();
    expect(libraryGameForStep("opus-reina", "baseline", "ila")).toBeUndefined();
    expect(libraryGameForStep("opus-reina", "baseline", "reina")).toBe("opus-reina");
    expect(libraryGameForStep("elli-classroom", "baseline", "ila")).toBe("elli-classroom");
  });

  it("offers a child only her own library games, never her twin's, for any step", () => {
    expect(libraryGameOffer({ subject: "math", encounterOffered: true, childId: "reina" }).games.map(game => game.id).sort()).toEqual(["fable-reina", "opus-reina"]);
    expect(libraryGameOffer({ subject: "math", encounterOffered: true, childId: "ila" }).games).toEqual([]);
    expect(libraryGameOffer({ subject: "math", encounterOffered: true, childId: "reina" }).line).not.toMatch(/always a new game/i);
  });

  const problem = (id: string, prompt: string, expected: number) => ({ id, prompt, response: { mode: "numeric", expected, acceptedForms: [String(expected)] },
    lineage: { exposure: "unseen", measurementRole: "practice" } }) as never;
  const played = [{ nodeId: "g1", title: "Title Match", answers: 8, right: 7 }];
  const facts = (): SuccessorFacts => ({
    builtIns: [], rerunnable: () => true, evaluationIds: [], allowedActions: ["generate_quest"], idPrefix: "next", playedGames: played, gameVerdicts: true,
    activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }, { id: "number-line", checkpoint: true, setup: { type: "number-line" } }, { id: "number-line:teach", checkpoint: false, setup: { type: "number-line" } }],
    problems: [problem("hw-r-1", "Share 12 counters into 3 equal groups.", 4), problem("hw-r-2", "How many groups of 5 make 20?", 4)], answeredProblemIds: ["hw-r-2"],
    libraryGames: { games: [{ id: "opus-reina", title: "Squad Gym", role: "quest" }, { id: "elli-classroom", title: "Elli's Classroom", role: "teach" }] },
  } as SuccessorFacts);
  const addStep = () => spellingSuccessorToolkit(facts()).tools.find(tool => tool.name === "add_step")!;
  const step = (extra: Record<string, unknown>) => ({ built_in: "generated-game", problems: ["hw-r-1"], check_first: true, title: "Lantern Vault", purpose: "Check sharing on her own.",
    story: "The vault opens for fair shares.", picture: "A glowing vault", encounter: "quest", ...extra });
  const decided = () => ({ next: 0, steps: [], decision: { progressionAction: "generate_quest" } }) as never;
  const run = (extra: Record<string, unknown>) => { const tool = addStep(), state = decided(); const out = tool.run(state, tool.schema.parse(step(extra))); return { out, state: state as { steps: Array<Record<string, unknown>> } }; };

  it("accepts and records her library game or a game to build from on the Quest step", () => {
    const library = run({ library_game: "opus-reina" });
    expect(library.out.ok).toBe(true);
    expect(library.state.steps[0]).toMatchObject({ encounter: "quest", libraryGame: "opus-reina", problemIds: ["hw-r-1"], checkFirst: true });
    const from = run({ build_from: "g1" });
    expect(from.out.ok).toBe(true);
    expect(from.state.steps[0]).toMatchObject({ encounter: "quest", buildFrom: "g1" });
  });

  it("still refuses a math Quest on problems she has answered, or without check_first, whatever its game", () => {
    for (const extra of [{ library_game: "opus-reina", problems: ["hw-r-2"] }, { build_from: "g1", check_first: false }, { problems: ["hw-r-2"] }]) {
      const { out } = run(extra);
      expect(out.ok).toBe(false);
      expect(out.ok ? "" : out.error).toMatch(/has not seen, on her own/);
    }
  });

  it("still refuses a teach game or a game that does not check her on the Quest step", () => {
    const teach = run({ library_game: "elli-classroom" });
    expect(teach.out.ok).toBe(false);
    expect(teach.out.ok ? "" : teach.out.error).toMatch(/teaches/);
    const practice = run({ built_in: "number-line:teach" });
    expect(practice.out.ok).toBe(false);
    expect(practice.out.ok ? "" : practice.out.error).toMatch(/checks her on her own/);
    expect(run({ built_in: "number-line" }).out.ok).toBe(true);
  });
});

describe("a spelling Quest or Boss checks her hidden words, in a new or a familiar game", () => {
  const spellingFacts = (): SuccessorFacts => ({
    builtIns: [{ nodeId: "radar-check", title: "Radar Check", implementationType: "word-radar", wordIds: ["w-1"], responseMode: "typed", checkpoint: true },
      { nodeId: "word-tour", title: "Word Tour", implementationType: "visual-explainer", wordIds: ["w-1"], responseMode: "typed", checkpoint: false }],
    activities: [{ id: "generated-game", checkpoint: false, setup: { type: "generated-game" } }, { id: "word-radar:hidden", checkpoint: true, setup: { type: "word-radar" } }, { id: "letter-rush:read", checkpoint: false, setup: { type: "letter-rush" } }],
    rerunnable: () => true, evaluationIds: [], allowedActions: ["generate_quest"], idPrefix: "next", playedGames: [{ nodeId: "g1", title: "Title Match", answers: 4, right: 3 }], gameVerdicts: true,
  } as unknown as SuccessorFacts);
  const spellingStep = (built_in: string, extra: Record<string, unknown> = {}) => ({ built_in, words: ["w-1"], title: "Lantern Vault", purpose: "Check her words.", story: "The vault opens.", picture: "A vault", encounter: "quest", ...extra });
  const decided = () => ({ next: 0, steps: [], decision: { progressionAction: "generate_quest" } }) as never;

  it("accepts a new game, a game to build from, a hidden-word check or a re-run of a check; refuses practice that shows her words", () => {
    const tool = spellingSuccessorToolkit(spellingFacts()).tools.find(row => row.name === "add_step")!;
    for (const id of ["generated-game", "word-radar:hidden", "radar-check"]) expect(tool.run(decided(), tool.schema.parse(spellingStep(id))).ok).toBe(true);
    const state = decided() as { steps: Array<Record<string, unknown>> };
    expect(tool.run(state as never, tool.schema.parse(spellingStep("generated-game", { build_from: "g1" }))).ok).toBe(true);
    expect(state.steps[0]).toMatchObject({ encounter: "quest", buildFrom: "g1" });
    for (const id of ["letter-rush:read", "word-tour"]) {
      const out = tool.run(decided(), tool.schema.parse(spellingStep(id)));
      expect(out.ok ? "" : out.error).toMatch(/checks her on her own/);
    }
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

  it("says what a Quest and a Boss are for, with no genre, mood or novelty order", () => {
    expect(ENCOUNTER_GOAL.quest).toMatch(/on her own with things she has not seen before/);
    for (const goal of Object.values(ENCOUNTER_GOAL)) expect(goal).not.toMatch(/intense|impress her|invent something new|fight/i);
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
  it("puts her finished Quest and Boss games on her shelf, and never her twin's (they may come back on any step)", () => {
    const cycles = [cycle("kid-a", "hw-1", [node("q1", "quest", "Lantern Vault"), node("b1", "boss", "Moon Titan"), node("p1", "baseline", "Counter Camp")]),
      cycle("kid-b", "hw-1", [node("q9", "quest", "Twin's Quest")])];
    const shelf = shelfFrom(cycles, { childId: "kid-a", homeworkId: "hw-2", domain: "math" });
    expect(shelf.map(game => game.title).sort()).toEqual(["Counter Camp", "Lantern Vault", "Moon Titan"]);
  });

  it("lists the Quest and Boss games she already has as cards: role, mechanic or unknown, how far she played, first tries alone", () => {
    const cycles = [cycle("kid-a", "hw-1", [node("q1", "quest", "Lantern Vault"), node("p1", "baseline", "Counter Camp"), { ...node("b1", "boss", "Moon Titan"), state: "ready" }]), cycle("kid-b", "hw-1", [node("b9", "boss", "Twin's Boss")])];
    expect(encounterHistory(cycles, { childId: "kid-a", domain: "math" })).toEqual([
      { title: "Lantern Vault", role: "quest", subject: "math", homeworkId: "hw-1", mechanic: "unknown", reusedFrom: "new", play: "finished", answers: 0, right: 0, firstTriesAlone: "0 right of 0" },
      { title: "Moon Titan", role: "boss", subject: "math", homeworkId: "hw-1", mechanic: "unknown", reusedFrom: "new", play: "built, not played", answers: 0, right: 0, firstTriesAlone: "0 right of 0" },
    ]);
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
