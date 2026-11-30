import { expect, it, vi } from "vitest";

// Ila 2026-11-28 (human-caught): stuck on "suddenly" and "challenge" for 10 minutes in a built spelling game, she asked
// Elli four times "what's the word?" / "can you help me?". Elli answered "I can't peek at your screen" each time. Sunny
// knew the open word (the game opened it, the narrator spoke it), but the open-problem fact only read math problems,
// so Elli was told "Sunny cannot see which problem is on her screen". The logs showed the bound item; the lab only
// tested math games. Elli is told the word she is spelling and her tries on it: facts for her judgment, no rule.
const word = { id: "w-sud", word: "suddenly", wordId: "suddenly", lineage: { measurementRole: "practice" }, response: { mode: "spelling_letters", acceptedForms: ["suddenly"], caseSensitive: false } };
const cycle = { childId: "ila-lab", homeworkId: "hw-sp", domain: "spelling", lifecycle: "baseline_ready", boards: [], observations: [], decisionHistory: [],
  nodes: [{ nodeId: "kiko", title: "Kiko's Memory Stitches", role: "baseline", state: "active", evidenceIds: [], openingScreen: { purpose: "Spelling" }, evidenceContract: { spellingItems: { "w-sud": word } } }] };
vi.mock("../profiles/childChart", () => ({ getChildChart: () => ({ learningCycle: cycle, homework: { waterfall: { current: { testDate: null } } } }) }));
vi.mock("./companionInteractionMemory", () => ({ maybeCompactCompanionInteractionMemory: vi.fn(), recordCompanionInteractionEvent: vi.fn(), readCompanionCareMemoryForPrompt: () => null }));

it("tells the companion the word she is spelling and her tries on it, never that it cannot see it", async () => {
  const { noteItemOpened, noteItemAnswer } = await import("./itemAttemptFacts");
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  const t0 = Date.parse("2026-11-28T22:21:00Z");
  noteItemOpened("ila-lab", "kiko", "w-sud", t0);
  for (const [i, value] of ["subentle", "subently", "suddle", "suddently", "suddentle", "sudentle"].entries()) noteItemAnswer("ila-lab", "kiko", "w-sud", value, cycle as never, t0 + i * 60_000);
  const context = buildActivityCompanionContext({ childId: "ila-lab", companionId: "Elli", presence: "summoned",
    snapshot: { childId: "ila-lab", sessionId: "s", nodeId: "kiko", itemId: "w-sud", game: "generated-game", targetIsSpeakable: true, answerVisibility: "hidden", allowedActivities: [], updatedAt: "2026-11-28T22:36:09.000Z" } as never });
  expect(context).not.toMatch(/cannot see which problem/);
  expect(context).toContain('"suddenly"');
  expect(context).toMatch(/subentle \(not right\).*sudentle \(not right\)/s);
});

// Ila 2026-11-29 (human-caught, again): the 11/28 fix read the word only from the screen report's itemId, but the
// built game reports the open word to the attempt record, not on the screen report (logs: `[item-attempts] [opened]`
// for "challenge", then `[companion-context] [problem-unseen]`). Elli said "I can't peek at your exact screen" again.
// The lab missed it because the 11/28 test put itemId on the snapshot, which the real game never does.
it("knows the word the game opened even when the screen report does not name it", async () => {
  const { noteItemOpened, noteItemAnswer } = await import("./itemAttemptFacts");
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  const t0 = Date.parse("2026-11-29T19:00:00Z");
  noteItemOpened("ila-lab-2", "kiko", "w-sud", t0);
  noteItemAnswer("ila-lab-2", "kiko", "w-sud", "suddnly", cycle as never, t0 + 30_000);
  const context = buildActivityCompanionContext({ childId: "ila-lab-2", companionId: "Elli", presence: "summoned",
    snapshot: { childId: "ila-lab-2", sessionId: "s", nodeId: "kiko", game: "generated-game", targetIsSpeakable: true, answerVisibility: "hidden", allowedActivities: [], updatedAt: "2026-11-29T19:01:00.000Z" } as never });
  expect(context).not.toMatch(/cannot see which problem/);
  expect(context).toContain('"suddenly"');
  expect(context).toMatch(/suddnly \(not right\)/);
});

// Ila 2026-11-29 21:17, after the fix above was deployed: "Ellie, can you help me?" and `[problem-unseen]` again on Beat
// Bridge Again, while the game had opened a word that is in her record. The screen report's item id is trusted first;
// when it names nothing in her record, the game's own opened item is the open problem.
it("uses the game's opened word when the screen report names an item that is not in her record", async () => {
  const { noteItemOpened } = await import("./itemAttemptFacts");
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  noteItemOpened("ila-lab-3", "kiko", "w-sud", Date.parse("2026-11-29T21:16:00Z"));
  const context = buildActivityCompanionContext({ childId: "ila-lab-3", companionId: "Elli", presence: "summoned",
    snapshot: { childId: "ila-lab-3", sessionId: "s", nodeId: "kiko", itemId: "plank-3", game: "generated-game", targetIsSpeakable: true, answerVisibility: "hidden", allowedActivities: [], updatedAt: "2026-11-29T21:17:00.000Z" } as never });
  expect(context).not.toMatch(/cannot see which problem/);
  expect(context).toContain('"suddenly"');
});
