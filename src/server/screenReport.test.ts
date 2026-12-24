import { describe, expect, it } from "vitest";
import { describeScreenForCompanion, normalizeScreenReport } from "./screenReport";

// 2026-10-22 human catch: Elli described an "independent evaluation" while the kiosk showed "Planning your
// map". Startup guessed the screen from the voice wake setting, and the server kept whichever activity event
// arrived last. Logs never compared Elli's request with the visible screen, so every test of emitted events
// passed. One rule: the kiosk's own report is the only screen description, checked against the server board.
const activity = "[Internal live board state]\nCurrent activity: word-radar\nCurrent item: word-3";
// The homework's published boards, oldest first; the last one is the newest.
const boards = { published: ["b1", "b2"], newest: "b2" };

it("says the screen is unknown, and describes nothing, before the kiosk has reported", () => {
  const text = describeScreenForCompanion({ report: null, boards, activityContext: activity, activityNodeId: "radar" });
  expect(text).toMatch(/screen is unknown/i);
  expect(text).not.toContain("word-radar");
});

it("says the screen is updating when the kiosk shows a board this homework does not have", () => {
  const report = normalizeScreenReport({ screen: "board", boardId: "other-homework:board:1" })!;
  const text = describeScreenForCompanion({ report, boards, activityContext: activity, activityNodeId: "radar" });
  expect(text).toMatch(/updating/i);
  expect(text).not.toContain("word-radar");
});

it("describes the finished board the kiosk shows and says the next board is ready for the next visit", () => {
  const report = normalizeScreenReport({ screen: "board", boardId: "b1", boardTitle: "Long i Adventure" })!;
  const text = describeScreenForCompanion({ report, boards, activityContext: activity, activityNodeId: "radar" });
  expect(text).toContain("Long i Adventure");
  expect(text).toMatch(/next board is ready for the next visit/i);
});

it("describes the board without any leftover activity state when no activity is open", () => {
  const report = normalizeScreenReport({ screen: "board", boardId: "b2", boardTitle: "Long i Rescue" })!;
  const text = describeScreenForCompanion({ report, boards, activityContext: activity, activityNodeId: "radar" });
  expect(text).toContain("Long i Rescue");
  expect(text).toMatch(/no activity is open/i);
  expect(text).not.toContain("word-radar");
});

it("includes an activity's live state only when that exact activity is the one on screen", () => {
  const open = normalizeScreenReport({ screen: "activity", boardId: "b2", nodeId: "radar", activityTitle: "Final Radar" })!;
  expect(describeScreenForCompanion({ report: open, boards, activityContext: activity, activityNodeId: "radar" })).toContain("Current item: word-3");
  const opening = describeScreenForCompanion({ report: open, boards, activityContext: activity, activityNodeId: "letter-rush" });
  expect(opening).toMatch(/Final Radar is opening/);
  expect(opening).not.toContain("Current item");
});

it("describes the waiting screen from the kiosk's own words", () => {
  const report = normalizeScreenReport({ screen: "waiting", boardId: "b2", waiting: { step: "Your map is ready!", ready: 3, total: 3 } })!;
  const text = describeScreenForCompanion({ report, boards, activityContext: "", activityNodeId: undefined });
  expect(text).toContain("Your map is ready!");
  expect(text).toContain("3 of 3");
});

it("rejects a malformed report instead of guessing", () => {
  expect(normalizeScreenReport({ screen: "dance-party" })).toBeNull();
  expect(normalizeScreenReport("board")).toBeNull();
});

it("feeds Elli's real per-turn context: activity details appear only while the kiosk shows that activity", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const { vi } = await import("vitest");
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-screen-report-"));
  vi.stubEnv("SUNNY_CONTEXT_ROOT", root);
  try {
    const snapshot = { childId: "screen-lab", sessionId: "s", nodeId: "radar", itemId: "word-3", activityId: "word-radar", targetIsSpeakable: false,
      answerVisibility: "hidden" as const, allowedActivities: [], updatedAt: "now" };
    const turn = (report: unknown) => buildActivityCompanionContext({ snapshot, childId: "screen-lab", companionId: "Elli", presence: "summoned",
      screenReport: report === undefined ? null : normalizeScreenReport(report) });
    const onBoard = turn({ screen: "board", boardTitle: "Long i Rescue" });
    expect(onBoard).toContain("No activity is open");
    expect(onBoard).not.toMatch(/word-radar|word-3|Activity-help objective/);
    const inActivity = turn({ screen: "activity", nodeId: "radar", activityTitle: "Final Radar" });
    expect(inActivity).toContain("Final Radar is open");
    expect(inActivity).toContain("Current item: word-3");
    expect(inActivity).not.toContain("Activity-help objective"); // 11/23: no rules, only what is on screen
    expect(turn(undefined)).toMatch(/screen is unknown/i);
  } finally {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("tells Elli whether a word is a check or practice, as a fact, with no instructions on how to help", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const { vi } = await import("vitest");
  const { buildActivityCompanionContext } = await import("./urgentLearningSupport");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-try-first-"));
  vi.stubEnv("SUNNY_CONTEXT_ROOT", root);
  try {
    const snapshot = { childId: "try-lab", sessionId: "s", nodeId: "check", itemId: "w1", activityId: "word-radar", targetIsSpeakable: false,
      answerVisibility: "hidden" as const, allowedActivities: [], updatedAt: "now" };
    const assessment = (instrument: "recall_check" | "practice") => ({ audioPlaybacks: 1, instrument, nodeId: "check", homeworkId: "hw", itemId: "w1",
      word: "night", artifactHash: "h", audioDelivered: true, supportIds: [], lettersVisible: false });
    const turn = (instrument: "recall_check" | "practice") => buildActivityCompanionContext({ snapshot, childId: "try-lab", companionId: "Elli",
      presence: "summoned", spellingAssessment: assessment(instrument) });
    expect(turn("recall_check")).toContain("This word is a check: it measures what she spells on her own.");
    expect(turn("practice")).toContain("This word is practice");
    for (const text of [turn("recall_check"), turn("practice")]) expect(text).not.toMatch(/own try before|Ways to help|must not be revealed/);
  } finally {
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("accepts the kiosk's resting screen", () => {
  expect(normalizeScreenReport({ screen: "resting" })).toEqual({ screen: "resting" });
});

// 2026-11-15 human catch (W8): "Elli, look at your dress" — she could not see what she was wearing and denied it.
// The kiosk reports the look it draws, so she knows what her own body shows; names are quoted data.
it("tells her what she is wearing on the child's screen, from the kiosk's own report", () => {
  const report = normalizeScreenReport({ screen: "board", boardId: "b2", companionLook: { outfit: "Sky Ribbon Dress", accessory: "Cat Ears" } })!;
  expect(report.companionLook).toEqual({ outfit: "Sky Ribbon Dress", accessory: "Cat Ears" });
  const text = describeScreenForCompanion({ report, boards, activityContext: "", activityNodeId: undefined });
  expect(text).toContain(`On her screen you are wearing: "Sky Ribbon Dress", accessory "Cat Ears".`);
  const plain = describeScreenForCompanion({ report: normalizeScreenReport({ screen: "board", boardId: "b2", companionLook: { outfit: "", accessory: "" } })!, boards, activityContext: "", activityNodeId: undefined });
  expect(plain).toContain("On her screen you are wearing: your own clothes, no accessory.");
  expect(describeScreenForCompanion({ report: normalizeScreenReport({ screen: "board", boardId: "b2" })!, boards, activityContext: "", activityNodeId: undefined })).not.toContain("wearing");
  expect(normalizeScreenReport({ screen: "board", companionLook: { outfit: "x\ny".repeat(100), accessory: 3 } })!.companionLook!.outfit).not.toContain("\n");
});

// W8 (11/15 "Elli, you stole someone's dress"): the homework Elli has been told her outfit since 952c988b, but the
// received-report log line never said what she wore, so no log could show whether she knew. Why the human caught it:
// she denied the dress he saw. Why the logs missed it: the look was only in the prompt. Why the lab missed it: no test
// read the log line.
describe("the server log says what the companion wears on her screen", () => {
  it("names the outfit and accessory from the kiosk's report", async () => {
    const { screenReportLogLine } = await import("./screenReport");
    const report = normalizeScreenReport({ screen: "board", boardId: "b1", companionLook: { outfit: "Navy Ribbon Dress", accessory: "Star Halo" } });
    expect(screenReportLogLine(report!)).toBe(' 🎮 [screen] [report] [received] screen=board board=b1 node=none look="Navy Ribbon Dress"/"Star Halo"');
  });
  it("says look=unknown when the kiosk sent none", async () => {
    const { screenReportLogLine } = await import("./screenReport");
    expect(screenReportLogLine(normalizeScreenReport({ screen: "board" })!)).toMatch(/look=unknown$/);
  });
});

/**
 * TUTOR-02 part 1: during a practice set the question on her screen is in her screen record, so her companion can read
 * it aloud or help; the answer never is. Checks and tests still report only progress.
 */
describe("the practice set on her screen record (TUTOR-02)", () => {
  it("keeps the question and progress, and drops anything else the page sends", async () => {
    const { normalizeScreenReport, describeScreenForCompanion } = await import("./screenReport");
    const report = normalizeScreenReport({ screen: "tutor", tutor: { stage: "practice", question: "Round 67 to the\nnearest ten.", answered: 3, total: 10, answer: 70, response: "60" } });
    expect(report).toEqual({ screen: "tutor", tutor: { stage: "practice", question: "Round 67 to the nearest ten.", answered: 3, total: 10 } });
    const block = describeScreenForCompanion({ report, boards: { published: [], newest: undefined }, activityContext: "", activityNodeId: undefined });
    expect(block).toContain("Round 67 to the nearest ten.");
    expect(block).toContain("3 of 10");
    expect(block).toMatch(/practice, not a check or a test/);
    expect(block).not.toMatch(/\b70\b/);
  });

  // TUTOR-02 part 3: in a tutor lesson the line or question on her screen is in the record; an answer never is.
  it("a lesson keeps the line on her screen, and drops an answer the page sent with it", async () => {
    const { normalizeScreenReport, describeScreenForCompanion } = await import("./screenReport");
    const report = normalizeScreenReport({ screen: "tutor", tutor: { stage: "lesson", question: "Which ten is 24 closer to,\n20 or 30?", answer: 20, correct: true } });
    expect(report).toEqual({ screen: "tutor", tutor: { stage: "lesson", question: "Which ten is 24 closer to, 20 or 30?" } });
    const block = describeScreenForCompanion({ report, boards: { published: [], newest: undefined }, activityContext: "", activityNodeId: undefined });
    expect(block).toContain("Which ten is 24 closer to, 20 or 30?");
    expect(block).toMatch(/speaks its own lines/);
    const plain = describeScreenForCompanion({ report: normalizeScreenReport({ screen: "tutor", tutor: { stage: "lesson" } }), boards: { published: [], newest: undefined }, activityContext: "", activityNodeId: undefined });
    expect(plain).toMatch(/speaks its own lines/);
    expect(plain).not.toMatch(/line on her screen now/);
  });

  it("a check never carries a question, even if the page sent one", async () => {
    const { normalizeScreenReport } = await import("./screenReport");
    expect(normalizeScreenReport({ screen: "tutor", tutor: { stage: "check", question: "Round 67 to the nearest ten.", answered: 1, total: 10 } }))
      .toEqual({ screen: "tutor", tutor: { stage: "check", answered: 1, total: 10 } });
  });
});

// Owner, 2026-12-24: "the companion should be able to explain that if she has questions".
describe("the spelling door's light, as facts for her companion", () => {
  const says = (tutor: Record<string, unknown>, screen = "hallway") => describeScreenForCompanion({ report: normalizeScreenReport({ screen, tutor }), boards: { published: [], newest: undefined }, activityContext: "", activityNodeId: undefined });
  it("says why it is off, that she can still play, and that stars are one a day", () => {
    const off = says({ stage: "door", spellingDoor: "sleeping", spellingLight: "earned" });
    expect(off).toContain("already lit today's star"); expect(off).toContain("tomorrow"); expect(off).toContain("no star"); expect(off).toContain("one star a day at most");
    expect(says({ stage: "door", spellingDoor: "glowing" })).toContain("a star to earn now");
    expect(says({ stage: "door", spellingDoor: "sleeping", spellingLight: "nothing-new" })).toContain("nothing new is waiting");
    expect(says({ stage: "lesson", subject: "spelling", again: true }, "tutor")).toContain("it earns no star");
  });
  it("describes the spelling road by its own rules, and the first door's by its own", () => {
    const road = { stars: 2, total: 5, at: "stars", prize: "Lab Prize" };
    expect(says({ stage: "curtain", subject: "spelling", road }, "tutor")).toContain("at most one a day"); expect(says({ stage: "curtain", subject: "spelling", road }, "tutor")).not.toContain("word problems");
    expect(says({ stage: "curtain", road }, "tutor")).toContain("each finished practice set or tutor lesson lights one");
  });
});
