import { describe, expect, it } from "vitest";
import { plannerToolDefinitions } from "./plannerToolLoop";
import { strictBudget } from "./plannerTransport";
import { spellingSuccessorToolkit, type SuccessorFacts } from "./spellingSuccessorTools";
import type { LearningCycleMathItem } from "./learningCycleRepository";

// 2026-11-10, Ila on the kiosk: after board 8 the provider refused the next-board request with
// "The compiled grammar is too large", and she sat about 15 minutes on "next board coming".
// Why the human caught it: the only visible symptom was a child waiting on a board that never came.
// Why the logs did not alert: the 400 was logged by planner-transport, but nothing raised a parent alert for it.
// Why the lab missed it: every fixture had 2 or 3 games, a few words and evaluations. The strict tools listed
// her played games, built-ins, words, problems and evaluation ids as enums, so the compiled grammar grew with
// every board, and only a real 8-board history reached the provider's limit. Invariant: the strict grammar
// is the same size for a long history as for a short one; the history's ids are checked by code instead.
const longId = (i: number) => `hw-spelling-caaeebeb:b${i % 9}:hw-spelling-caaeebeb-r${300 + i}-step-${i % 5}`;
const wordId = (i: number) => `hw-spelling-caaeebeb:word-${i}-${"x".repeat(12)}`;
const problem = (id: string): LearningCycleMathItem => ({ id, prompt: `Problem ${id}`, lineage: { sourceEvidenceIds: ["school:lab"], exposure: "unseen", measurementRole: "practice" }, response: { mode: "numeric", expected: 4 } } as LearningCycleMathItem);
const activities: NonNullable<SuccessorFacts["activities"]> = [
  { id: "word-radar:hidden_word_recall", checkpoint: true, setup: { type: "word-radar" } },
  { id: "generated-game", checkpoint: false, setup: { type: "generated-game" } },
];
const history = (size: { games: number; words: number; evaluations: number; problems?: number }): SuccessorFacts => {
  const words = Array.from({ length: size.words }, (_, i) => wordId(i));
  return {
    builtIns: Array.from({ length: size.games }, (_, i) => ({ nodeId: longId(i), title: `Game ${i}`, implementationType: "word-radar", wordIds: words.slice(i % words.length, (i % words.length) + 3), responseMode: "spelling_letters", checkpoint: i % 2 === 0 })),
    activities, explainer: { grade: "3", words: words.map((id, i) => ({ wordId: id, word: `word${i}` })) },
    evaluationIds: Array.from({ length: size.evaluations }, (_, i) => `eval:hw-spelling-caaeebeb:r${i}:prediction-${i}`),
    allowedActions: ["generate_support", "generate_quest", "collect_more_evidence"], idPrefix: "next-r9",
    creatureEncounters: true, selfReview: true, aimedGames: true, rewardBreak: true,
    playedGames: Array.from({ length: size.games }, (_, i) => ({ nodeId: `${longId(i)}-built`, title: `Built ${i}`, answers: 4, right: 2 })),
    record: { lifecycle: "board_ready", observations: [] },
    ...(size.problems ? { builtIns: [], problems: Array.from({ length: size.problems }, (_, i) => problem(`hw-math-feedbeef:item-${i}`)), answeredProblemIds: [], writeProblems: true } : {}),
    rerunnable: () => true,
  };
};
const small = { games: 2, words: 3, evaluations: 2 }, large = { games: 40, words: 60, evaluations: 200 };
/** What the provider compiles: every strict tool's schema without its descriptions, which are read, never compiled. */
const grammar = (facts: SuccessorFacts) => {
  const strict = plannerToolDefinitions(spellingSuccessorToolkit(facts).tools).filter(tool => (tool as { strict?: boolean }).strict);
  const strip = (node: unknown): unknown => Array.isArray(node) ? node.map(strip)
    : node && typeof node === "object" ? Object.fromEntries(Object.entries(node).filter(([key]) => key !== "description").map(([key, value]) => [key, key === "properties"
      ? Object.fromEntries(Object.entries(value as object).map(([field, sub]) => [field, strip(sub)])) : strip(value)])) : node;
  const enums: string[] = [];
  const collect = (node: unknown): void => { if (Array.isArray(node)) node.forEach(collect); else if (node && typeof node === "object") for (const [key, value] of Object.entries(node)) key === "enum" ? enums.push(...(value as string[])) : collect(value); };
  strict.forEach(tool => collect(tool.input_schema));
  return { chars: JSON.stringify(strict.map(tool => ({ name: tool.name, input_schema: strip(tool.input_schema) }))).length, enumChars: enums.join("").length, budget: strictBudget(strict) };
};

describe("the next-board strict grammar does not grow with her history", () => {
  for (const [subject, extra] of [["spelling", {}], ["math", { problems: 30 }]] as const) {
    it(`${subject}: a 40-game history compiles to the same strict grammar as a 2-game one`, () => {
      const short = grammar(history({ ...small, ...(subject === "math" ? { problems: 3 } : {}) })), long = grammar(history({ ...large, ...extra }));
      expect(long.chars).toBe(short.chars);
      expect(long.enumChars).toBe(short.enumChars);
      expect(long.budget.unsupported).toEqual([]);
      expect(long.budget).toEqual(short.budget);
    });
  }
});

// 2026-12-03, Reina on the kiosk: after her Boss the next math board was refused with "Schemas contains too many
// optional parameters (25)" and she got "I'll finish it for next time" the night before her test. Why the human
// caught it: a short board and a wait. Why the logs did not alert: the 400 was logged, but nothing raised it. Why the lab
// missed it: the fixture below asks the older questions (selfReview), not today's (experiment, game verdicts, shelf,
// daily goal, live record), so a new optional field (experience_bet) was never counted. Invariant: today's question fits.
describe("today's next-board question fits the strict limits", () => {
  for (const [subject, extra] of [["spelling", {}], ["math", { problems: 30 }]] as const) {
    it(`${subject}: experiment, game verdicts, shelf, library, daily goal and live record together stay within 24 optional fields`, () => {
      const facts: SuccessorFacts = { ...history({ ...large, ...extra }), selfReview: false, experiment: true, gameVerdicts: true, dailyGoal: true,
        shelf: [{ ref: "hw-lab-1/game-1", title: "Lab game", homeworkId: "hw-lab-1", playedOn: "2026-12-01", answerForm: "numeric", answers: 4, right: 3, firstTries: { alone: 2, aloneRight: 1, of: 4 } as never }],
        playedGames: [{ nodeId: "hw-lab:b1:game", title: "Played", answers: 4, right: 2 }],
        libraryGames: { games: [{ id: "lab-quest", title: "Lab Quest", role: "quest" }, { id: "lab-teach", title: "Lab Classroom", role: "teach" }] }, childEvidence: { childId: "lab", homeworkId: "hw-lab", asOf: "2026-12-03T00:00:00.000Z" } };
      const strict = plannerToolDefinitions(spellingSuccessorToolkit(facts).tools).filter(tool => (tool as { strict?: boolean }).strict);
      const budget = strictBudget(strict);
      console.log(` 🎮 [strict-budget] [today] [${subject}] tools=${strict.map(tool => `${tool.name}:${strictBudget([tool]).optional}`).join(",")} optional=${budget.optional}`);
      expect(budget.unsupported).toEqual([]);
      expect(budget.optional).toBeLessThanOrEqual(24);
      expect(budget.unions).toBeLessThanOrEqual(16);
    });
  }
});

// P5 (2026-11-14): with the grammar small again, the next-board stage starts strict (memory expires). Invariant: the
// strict tools stay within the documented limits (24 optional fields, 16 either-or fields, nothing unsupported), and no
// strict enum is ever built from her history again: no allowed value is a game, word, evaluation or problem id of hers.
describe("the next-board strict tools fit and list nothing from her history", () => {
  for (const [subject, extra] of [["spelling", {}], ["math", { problems: 30 }]] as const) {
    it(`${subject}: within the documented strict limits, with no history value as an enum`, () => {
      const facts = history({ ...large, ...extra });
      const strict = plannerToolDefinitions(spellingSuccessorToolkit(facts).tools).filter(tool => (tool as { strict?: boolean }).strict);
      const budget = strictBudget(strict);
      console.log(` 🎮 [strict-budget] [${subject}] tools=${strict.length} optional=${budget.optional} unions=${budget.unions}`);
      expect(budget.unsupported).toEqual([]);
      expect(budget.optional).toBeLessThanOrEqual(24);
      expect(budget.unions).toBeLessThanOrEqual(16);
      const enums: string[] = [];
      const collect = (node: unknown): void => { if (Array.isArray(node)) node.forEach(collect); else if (node && typeof node === "object") for (const [key, value] of Object.entries(node)) key === "enum" ? enums.push(...(value as unknown[]).map(String)) : collect(value); };
      strict.forEach(tool => collect(tool.input_schema));
      const hers = new Set<string>([
        ...(facts.builtIns ?? []).flatMap(row => [row.nodeId, ...row.wordIds]), ...(facts.playedGames ?? []).map(row => row.nodeId),
        ...facts.evaluationIds, ...(facts.explainer?.words ?? []).flatMap(row => [row.wordId, row.word]), ...(facts.problems ?? []).map(row => row.id),
      ]);
      expect(hers.size).toBeGreaterThan(100);
      expect(enums.filter(value => hers.has(value))).toEqual([]);
    });
  }
});

describe("code checks every history id the grammar no longer lists", () => {
  const session = (facts: SuccessorFacts) => {
    const kit = spellingSuccessorToolkit(facts), state = kit.initialState();
    const call = (name: string, input: Record<string, unknown>) => {
      const tool = kit.tools.find(row => row.name === name)!;
      const parsed = tool.schema.safeParse(input);
      return parsed.success ? tool.run(state, parsed.data) : { ok: false as const, error: parsed.error.issues.map(issue => issue.message).join("; ") };
    };
    return { call, facts };
  };
  const decide = (facts: SuccessorFacts, overrides: Record<string, unknown> = {}) => ({ status: "revised", reason: "r", progression_action: "generate_support", preserve: [], change: [], test_next: [], next_evidence_required: [],
    prediction_evaluation_ids: [facts.evaluationIds[5]], revised_hypothesis: "",
    self_review: { what_i_tried: "a", what_happened: "b", why: "c", what_i_keep: "d", what_i_change_now: "e" }, ...overrides });
  const step = { title: "Stop", purpose: "p", story: "s", picture: "pic", encounter: "none" };
  const fixable = (result: unknown, bad: string) => expect(result).toMatchObject({ ok: false, error: expect.stringMatching(new RegExp(`${bad.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is not one of .*valid:`)) });

  it("decide: prediction_evaluation_ids, game_notes.game and expect_on_her_own.item", () => {
    const { call, facts } = session(history(large));
    fixable(call("decide", decide(facts, { prediction_evaluation_ids: ["eval-made-up"] })), "eval-made-up");
    fixable(call("decide", decide(facts, { game_notes: [{ game: "game-made-up", verdict: "keep", why: "w" }] })), "game-made-up");
    fixable(call("decide", decide(facts, { expect_on_her_own: [{ item: "word-made-up", right: true }] })), "word-made-up");
    expect(call("decide", decide(facts, { game_notes: [{ game: facts.playedGames![39].nodeId, verdict: "keep", why: "w" }], expect_on_her_own: [{ item: wordId(41), right: true }] }))).toMatchObject({ ok: true });
  });

  it("spelling add_step: built_in, words and build_from", () => {
    const { call, facts } = session(history(large));
    call("decide", decide(facts));
    fixable(call("add_step", { ...step, built_in: "radar-made-up", words: [] }), "radar-made-up");
    fixable(call("add_step", { ...step, built_in: "generated-game", words: ["word-made-up"] }), "word-made-up");
    fixable(call("add_step", { ...step, built_in: "generated-game", words: [wordId(1)], build_from: "game-made-up" }), "game-made-up");
    expect(call("add_step", { ...step, built_in: longId(7), words: [] })).toMatchObject({ ok: true });
    expect(call("add_step", { ...step, built_in: "generated-game", words: [wordId(1)], build_from: facts.playedGames![12].nodeId })).toMatchObject({ ok: true });
  });

  // 2026-11-13: the Planner's school-test forecast, word by word, is checked by code before it is locked.
  // 2026-11-23 (contract 63): the forecast may name some of her words; "every word" was a forced field and is gone.
  it("school_test_forecast: her words only, chances 0 to 1; math: a score range in order", () => {
    const { call, facts } = session(history(small));
    const words = [...new Set(facts.builtIns.flatMap(row => row.wordIds))];
    const all = words.map(word => ({ word, chance: 0.7, why: "w" }));
    expect(call("decide", decide(facts, { prediction_evaluation_ids: [facts.evaluationIds[0]], school_test_forecast: all.slice(1) }))).toMatchObject({ ok: true });
    expect(call("decide", decide(facts, { prediction_evaluation_ids: [facts.evaluationIds[0]], school_test_forecast: [...all, { word: "word-made-up", chance: 0.5, why: "w" }] }))).toMatchObject({ ok: false, error: expect.stringContaining("word-made-up is not one of her words") });
    expect(call("decide", decide(facts, { prediction_evaluation_ids: [facts.evaluationIds[0]], school_test_forecast: [...all.slice(1), { word: words[0], chance: 1.4, why: "w" }] }))).toMatchObject({ ok: false, error: expect.stringContaining("between 0 and 1") });
    expect(call("decide", decide(facts, { prediction_evaluation_ids: [facts.evaluationIds[0]], school_test_forecast: all }))).toMatchObject({ ok: true });
    const math = session(history({ ...small, problems: 3 }));
    expect(math.call("decide", decide(math.facts, { prediction_evaluation_ids: [math.facts.evaluationIds[0]], school_test_forecast: { min: 0.9, max: 0.6, why: "w" } }))).toMatchObject({ ok: false });
    expect(math.call("decide", decide(math.facts, { prediction_evaluation_ids: [math.facts.evaluationIds[0]], school_test_forecast: { min: 0.6, max: 0.8, why: "w" } }))).toMatchObject({ ok: true });
  });

  // 2026-11-16: per concept, the chance she gets it right alone on paper; code scores it against her next paper.
  it("ready_on_paper: chances 0 to 1, each concept once, saved on the decision", () => {
    for (const facts of [history(small), history({ ...small, problems: 3 })]) {
      const { call } = session(facts);
      const ok = { concept: "Rounding", chance: 0.85, why: "w", proof: "Lesson 1.2 sheet" };
      expect(call("decide", decide(facts, { prediction_evaluation_ids: [facts.evaluationIds[0]], ready_on_paper: [{ ...ok, chance: 1.2 }] }))).toMatchObject({ ok: false, error: expect.stringContaining("between 0 and 1") });
      expect(call("decide", decide(facts, { prediction_evaluation_ids: [facts.evaluationIds[0]], ready_on_paper: [ok, { ...ok, concept: " rounding " }] }))).toMatchObject({ ok: false, error: expect.stringContaining("once") });
      const kit = spellingSuccessorToolkit(facts), state = kit.initialState(), tool = kit.tools.find(row => row.name === "decide")!;
      expect(tool.run(state, tool.schema.parse(decide(facts, { prediction_evaluation_ids: [facts.evaluationIds[0]], ready_on_paper: [ok] })) as never)).toMatchObject({ ok: true });
      expect((state as { decision?: { readyOnPaper?: unknown } }).decision?.readyOnPaper).toEqual([{ concept: "Rounding", chance: 0.85, why: "w", proof: "Lesson 1.2 sheet" }]);
    }
  });

  it("ready_on_paper.items: her problems or words, checked by code like every history id", () => {
    for (const facts of [history(small), history({ ...small, problems: 3 })]) {
      const { call } = session(facts);
      const real = facts.problems ? facts.problems[0].id : wordId(0);
      const ok = { concept: "Rounding", chance: 0.85, why: "w", proof: "p" };
      fixable(call("decide", decide(facts, { prediction_evaluation_ids: [facts.evaluationIds[0]], ready_on_paper: [{ ...ok, items: ["made-up-item"] }] })), "made-up-item");
      const kit = spellingSuccessorToolkit(facts), state = kit.initialState(), tool = kit.tools.find(row => row.name === "decide")!;
      expect(tool.run(state, tool.schema.parse(decide(facts, { prediction_evaluation_ids: [facts.evaluationIds[0]], ready_on_paper: [{ ...ok, items: [real] }] })) as never)).toMatchObject({ ok: true });
      expect((state as { decision?: { readyOnPaper?: Array<{ items?: string[] }> } }).decision?.readyOnPaper?.[0].items).toEqual([real]);
    }
  });

  it("math: expect_on_her_own.item, add_step problems and build_from, add_problem based_on", () => {
    const { call, facts } = session(history({ ...large, problems: 30 }));
    const real = facts.problems![29].id;
    fixable(call("decide", decide(facts, { expect_on_her_own: [{ item: "item-made-up", right: true }] })), "item-made-up");
    expect(call("decide", decide(facts, { expect_on_her_own: [{ item: real, right: false }] }))).toMatchObject({ ok: true });
    fixable(call("add_step", { ...step, built_in: "generated-game", problems: ["item-made-up"], check_first: false }), "item-made-up");
    fixable(call("add_step", { ...step, built_in: "generated-game", problems: [real], check_first: false, build_from: "game-made-up" }), "game-made-up");
    expect(call("add_step", { ...step, built_in: "generated-game", problems: [real], check_first: false, build_from: facts.playedGames![3].nodeId })).toMatchObject({ ok: true });
    fixable(call("add_problem", { based_on: "item-made-up", prompt: "2 + 2", answer_expression: "2 + 2", why: "w" }), "item-made-up");
    expect(call("add_problem", { based_on: real, prompt: "2 + 2", answer_expression: "2 + 2", why: "w" })).toMatchObject({ ok: true, result: { problem_id: "next-r9-problem-1" } });
    // A written problem's placeholder id is still accepted once written, and never before.
    expect(call("add_step", { ...step, built_in: "generated-game", problems: ["next-r9-problem-1"], check_first: false })).toMatchObject({ ok: true });
    expect(call("add_step", { ...step, built_in: "generated-game", problems: ["next-r9-problem-2"], check_first: false })).toMatchObject({ ok: false, error: expect.stringContaining("add_problem") });
  });

  it("keeps the none sentinel when there is nothing to name", () => {
    const { call, facts } = session({ ...history(small), playedGames: [], evaluationIds: [] });
    expect(call("decide", decide(facts, { prediction_evaluation_ids: [], expect_on_her_own: [{ item: wordId(0), right: true }] }))).toMatchObject({ ok: true });
  });
});
