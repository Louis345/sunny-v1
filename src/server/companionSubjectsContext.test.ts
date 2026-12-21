import { expect, it, vi } from "vitest";

// Subject doors (owner, 2026-12-01): on the hallway her companion is given her subjects as facts each turn (which she
// has, each board ready or still building, which is open), so she can talk about them in her own words.
const lanes = {
  spelling: { homeworkId: "hw-spell", weekOf: "2026-11-30", testDate: "2031-03-07", wordList: [], generatedAt: "", nodes: [] },
  math: { homeworkId: "hw-math", weekOf: "2026-11-30", testDate: null, wordList: [], generatedAt: "", nodes: [] },
};
vi.mock("../profiles/childChart", () => ({ getChildChart: () => ({ childId: "lab", rootDir: process.cwd(), learningCycle: null,
  homework: { activeByDomain: lanes, selectedDomain: "spelling", waterfall: { current: { testDate: null } } }, sessionPlan: { waterfall: { activeByDomain: {} } } }) }));
vi.mock("../engine/learningCycleRepository", async (original) => ({ ...await original<typeof import("../engine/learningCycleRepository")>(),
  getLearningCycle: (_child: string, homeworkId: string) => homeworkId === "hw-spell"
    ? { homeworkId, lifecycle: "baseline_ready", nodes: [], boards: [{ boardId: "b1", publishedAt: "2026-11-30", nodeIds: [] }] }
    : { homeworkId, lifecycle: "board_generating", nodes: [], boards: [{ boardId: "b2", publishedAt: null, nodeIds: [] }] } }));
vi.mock("./companionInteractionMemory", () => ({ maybeCompactCompanionInteractionMemory: vi.fn(), recordCompanionInteractionEvent: vi.fn(), readCompanionCareMemoryForPrompt: () => null }));

it("gives her companion her subjects as facts on the hallway", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  const text = buildActivityCompanionContext({ childId: "lab", companionId: "Elli", presence: "summoned", snapshot: null, screenReport: { screen: "hallway" } });
  expect(text).toContain("Her subject doors are showing");
  // Part 6: the date is work detail (lookUp test_goal); each turn says which doors she has and which is open.
  expect(text).toContain("spelling: board ready (open now)");
  expect(text).not.toContain("2031-03-07");
  expect(text).toContain("math: board still being built");
});

// A test date the intake only assumed is told to her companion as a guess, on the hallway and nowhere else.
it("tells her companion on the hallway which test date is assumed, and not on a board or once it is confirmed", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  const build = (screen: Record<string, unknown>) => buildActivityCompanionContext({ childId: "lab", companionId: "Elli", presence: "summoned", snapshot: null, screenReport: screen as never });
  const spelling = lanes.spelling as Record<string, unknown>;
  Object.assign(spelling, { testDateSource: "inferred_next_friday", testDateConfirmed: false });
  try {
    const hallway = build({ screen: "hallway" });
    expect(hallway).toContain("[Test dates Sunny assumed]");
    const block = hallway.slice(hallway.indexOf("[Test dates Sunny assumed]")).split("\n\n")[0];
    expect(block).toContain("- spelling:");
    expect(block).toContain("2031-03-07");
    expect(block).not.toContain("math");
    expect(build({ screen: "board", boardId: "b1" })).not.toContain("[Test dates Sunny assumed]");
    expect(build({ screen: "tutor" })).not.toContain("[Test dates Sunny assumed]");
    Object.assign(spelling, { testDateSource: "child_corrected", testDateConfirmed: true });
    expect(build({ screen: "hallway" })).not.toContain("[Test dates Sunny assumed]");
  } finally { delete spelling.testDateSource; delete spelling.testDateConfirmed; }
});
