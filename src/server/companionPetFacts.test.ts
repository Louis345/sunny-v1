import { beforeEach, expect, it, vi } from "vitest";
import { createStarterCompanionCarePlan } from "../engine/companionCareEngine";

/**
 * Lab invariant (child session, December 2026): a child named her own pets in her den, then asked her companion about
 * them, and it said they were not real.
 * - Why the human caught it: she heard her companion deny pets she could see and had named herself.
 * - Why logs did not: every turn logged a normal reply; nothing logged which pets the prompt carried.
 * - Why the lab missed it: the only pet test checked that UNNAMED pets reach the homework turn. Named pets reached no
 *   prompt, and calls got no pets at all; no test compared the den with what any surface knows.
 * One pet block, from the den roster, inside the shared "who she is" block every surface gets.
 */
const plans: Record<string, unknown> = {};
const planWith = (childId: string, creatures: Array<{ creatureId: string; nickname: string; named?: boolean; bond?: number }>) => ({
  ...createStarterCompanionCarePlan({ childId, companionId: "elli" }),
  creatures: { den: { creatures: creatures.map((c) => ({ bond: 40, caughtAt: "2026-12-01T15:00:00.000Z", ...c })), sidekickId: null } },
});

vi.mock("../profiles/childChart", () => ({
  getChildChart: (childId: string) => {
    if (childId === "lab-broken") return { identity: { displayName: "Broken", ttsName: "Broken" }, childVoice: { favorites: [], aboutHer: null }, learningCycle: undefined, homework: {},
      get companionCare(): never { throw new Error("care record unreadable"); } };
    return {
      identity: { displayName: childId === "lab-sister" ? "Tova" : "Wren", ttsName: "Wren" },
      childVoice: { favorites: [], aboutHer: null },
      learningCycle: undefined,
      homework: {},
      companionCare: { plan: plans[childId] },
    };
  },
}));
vi.mock("./livingProfileFacts", () => ({ readLivingProfile: () => ({}), livingProfileLines: () => undefined }));
vi.mock("./companionWorldFacts", () => ({ companionWorldLines: () => undefined }));
vi.mock("./todaysPlayFacts", () => ({ todaysPlayLines: () => undefined }));
vi.mock("./companionInteractionMemory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./companionInteractionMemory")>()),
  ensureCompanionRelationship: () => ({ memory: undefined }),
  readCompanionCareMemoryForPrompt: () => undefined,
  recordCompanionInteractionEvent: vi.fn(),
  maybeCompactCompanionInteractionMemory: vi.fn(async () => null),
}));

beforeEach(() => {
  plans["lab-wren"] = planWith("lab-wren", [
    { creatureId: "lumipuff", nickname: "Pickle Moon", named: true },
    { creatureId: "dewbun", nickname: "Dew" },
  ]);
  plans["lab-sister"] = planWith("lab-sister", [{ creatureId: "glowmoth", nickname: "Captain Fizz", named: true }]);
});

const homeworkTurn = async (childId: string) =>
  (await import("./urgentLearningSupport")).buildActivityCompanionContext({ childId, companionId: "Elli", presence: "summoned", snapshot: null });
const callPrompt = async (childId: string) => {
  const { buildCompanionCallContext } = await import("./companionChildFacts");
  const { buildShowroomTalkSystemPrompt } = await import("./companionShowroomTalk");
  return buildShowroomTalkSystemPrompt({ companionId: "elli", companionName: "Elli", showroomTheme: "meadow", personality: "", mode: "video_call",
    companionMemory: buildCompanionCallContext({ childId, companionId: "elli", mode: "video_call" }) });
};

it("the who-she-is block lists every pet, named and unnamed, with her names", async () => {
  const { buildCompanionWhoSheIsContext } = await import("./companionChildFacts");
  const block = buildCompanionWhoSheIsContext({ childId: "lab-wren", companionId: "elli" }, {}) ?? "";
  expect(block).toContain("Pickle Moon");
  expect(block).toContain("Lumipuff");
  expect(block).toMatch(/Dewbun[^\n]*not named/i);
});

it("homework turns and calls both know her named pets", async () => {
  expect(await homeworkTurn("lab-wren")).toContain("Pickle Moon");
  expect(await callPrompt("lab-wren")).toContain("Pickle Moon");
});

// 2027-01-02: her calls have the pet tool too, so both are told.
it("the board and her calls, where the pet tool exists, are told to save a name with it", async () => {
  expect(await homeworkTurn("lab-wren")).toMatch(/pet tool/);
  expect(await callPrompt("lab-wren")).toMatch(/pet tool/);
});

it("a homework turn carries one pet block, not two", async () => {
  const turn = await homeworkTurn("lab-wren");
  expect(turn.match(/Dewbun/g)).toHaveLength(1);
  expect(turn.match(/Pickle Moon/g)).toHaveLength(1);
});

it("a sibling's pets never appear", async () => {
  expect(await homeworkTurn("lab-wren")).not.toContain("Captain Fizz");
  expect(await callPrompt("lab-wren")).not.toContain("Captain Fizz");
  expect(await callPrompt("lab-sister")).not.toContain("Pickle Moon");
});

it("an unreadable care record sends no pet block, logs, and never throws", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const { buildCompanionWhoSheIsContext } = await import("./companionChildFacts");
  const block = buildCompanionWhoSheIsContext({ childId: "lab-broken", companionId: "elli" }, {}) ?? "";
  expect(block).not.toMatch(/pets/i);
  expect(warn.mock.calls.some((args) => String(args[0]).includes("[pet] [facts] [unavailable] child=lab-broken"))).toBe(true);
  warn.mockRestore();
});
