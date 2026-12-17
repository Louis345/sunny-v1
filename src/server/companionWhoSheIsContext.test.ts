import { expect, it, vi } from "vitest";

/**
 * Lab invariant (child session, December 2026): the child told her parent "Elli only talks about work".
 * - Why the human caught it: in homework the companion answered her own ideas with one line and a promise of
 *   "later", then steered back to the task, and never brought the idea back.
 * - Why logs did not: every turn logged as a normal, successful companion reply.
 * - Why the lab missed it: no test compared what a homework turn knows about the child with what a video call
 *   knows. Calls get her chart facts, what she told any companion, her world and the companion's memory; homework
 *   turns got only the companion's memory, so the persona had nothing about her to build on.
 * One "who she is" block, the same text in both modes; the persona decides what to do with it.
 */
const memory = { relationshipFacts: ["They invented a hedgehog mail carrier together"] };

vi.mock("../profiles/childChart", () => ({
  getChildChart: () => ({
    identity: { displayName: "Mira", ttsName: "Meera" },
    childVoice: { favorites: ["drawing"], aboutHer: null },
    demographics: { age: 9, grade: 3 },
    learningCycle: undefined,
    homework: {},
  }),
}));
vi.mock("./livingProfileFacts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./livingProfileFacts")>()),
  readLivingProfile: () => ({}),
  livingProfileLines: () => "[What she has told her companions]\n- She wants to build a bakery for dogs.",
}));
vi.mock("./companionWorldFacts", () => ({ companionWorldLines: () => "It is a snowy Saturday." }));
vi.mock("./todaysPlayFacts", () => ({ todaysPlayLines: () => undefined }));
const ensureCompanionRelationship = vi.fn(() => ({ memory }));
vi.mock("./companionInteractionMemory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./companionInteractionMemory")>()),
  ensureCompanionRelationship: (...args: unknown[]) => ensureCompanionRelationship(...(args as [])),
  readCompanionCareMemoryForPrompt: () => memory,
  recordCompanionInteractionEvent: vi.fn(),
  maybeCompactCompanionInteractionMemory: vi.fn(async () => null),
}));

it("tells her homework companion who the child is: chart facts, what she shared, her world, shared memory", async () => {
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  const context = buildActivityCompanionContext({ childId: "lab-child", companionId: "Elli", presence: "summoned", snapshot: null });
  expect(context).toContain("Things she loves: drawing");
  expect(context).toContain("bakery for dogs");
  expect(context).toContain("snowy Saturday");
  expect(context).toContain("hedgehog mail carrier");
});

it("gives homework the same who-she-is block a video call gets", async () => {
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  const { buildCompanionCallContext } = await import("./companionChildFacts");
  const call = buildCompanionCallContext({ childId: "lab-child", companionId: "elli" });
  expect(call).toBeTruthy();
  const homework = buildActivityCompanionContext({ childId: "lab-child", companionId: "Elli", presence: "summoned", snapshot: null });
  expect(homework).toContain(call!);
});

it("only reads memory in homework: a homework turn never creates a relationship file", async () => {
  // CI catch on this change: building a homework turn created companion_relationships/charlotte.json in the real
  // creator context, because the call path's first-contact helper creates the file. Homework turns read; calls create.
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  ensureCompanionRelationship.mockClear();
  buildActivityCompanionContext({ childId: "lab-child", companionId: "Elli", presence: "summoned", snapshot: null });
  expect(ensureCompanionRelationship).not.toHaveBeenCalled();
});
