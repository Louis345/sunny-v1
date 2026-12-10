import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RoomTalkBuffer } from "./roomTalk";
import { SessionManager } from "./session-manager";
import { readLivingProfile } from "./livingProfileFacts";

// SES-1209-07, human catch (owner, 2026-12-09): during homework a child told her companion twice that she dislikes a
// food the board used as a theme. Nothing saved it; her old profile still listed it as a favorite and the Planner kept
// using it. Why the human caught it: he heard her say it and saw the next board themed on it again. Why the logs did not:
// `[living-profile] [facts]` lines are written only after FaceTime/shop talk, so a homework session had no line to be
// missing. Why the lab missed it: every living-profile test fed FaceTime talk; no test asked whether homework talk
// reaches her chart. Invariant: what she says in a homework session, to her companion or in the room, goes through the
// same fact extractor and recorder as FaceTime talk, and the Planner reads a newer fact above the older profile.
const extract = vi.hoisted(() => vi.fn());
vi.mock("./childFactExtractor", async (original) => ({ ...(await original<object>()), extractChildFactsWithHaiku: extract }));

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "homework-facts-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  extract.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

const DISLIKE = "I don't like turnips, can we do something else?";

function homeworkSession(companionLines: Array<[string, string]>) {
  const session = Object.create(SessionManager.prototype) as Record<string, unknown> & SessionManager;
  Object.assign(session, { chartChildId: "lab-child", sessionId: "lab-session-1", companion: { name: "Elli" }, childTalk: new RoomTalkBuffer() });
  for (const [at, text] of companionLines) (session as unknown as { childTalk: RoomTalkBuffer }).childTalk.add(at, text);
  return session as unknown as { saveSessionChildFacts: (room?: Array<{ at: string; text: string }>) => Promise<number> };
}

it("a dislike she tells her companion during homework becomes a dated chart fact in her words; adult room talk does not", async () => {
  const log = vi.spyOn(console, "log");
  extract.mockResolvedValue([
    { topic: "turnips", kind: "dislike", judgment: "contradicts", statement: "She doesn't like turnips.", quote: "I don't like turnips", speaker: "child" },
    { topic: "pears", kind: "like", judgment: "new", statement: "She loves pears.", quote: "she loves pears", speaker: "someone_else" },
  ]);
  const session = homeworkSession([["2026-12-09T00:25:38.000Z", DISLIKE]]);
  const saved = await session.saveSessionChildFacts([{ at: "2026-12-09T00:26:00.000Z", text: "Dad here, she loves pears" }]);

  expect(saved).toBe(1);
  expect(extract).toHaveBeenCalledOnce();
  expect(extract.mock.calls[0][0].events.map((event: { questionText: string }) => event.questionText)).toEqual([DISLIKE, "Dad here, she loves pears"]);
  const profile = readLivingProfile("lab-child")!;
  expect(profile.current).toHaveLength(1);
  expect(profile.current[0]).toMatchObject({ topic: "turnips", kind: "dislike", quote: "I don't like turnips", speaker: "caller_child",
    companionId: "elli", sessionId: "lab-session-1", judgment: "contradicts", learnedAt: "2026-12-09T00:25:38.000Z" });
  expect(log.mock.calls.map((call) => call.join(" ")).join("\n"))
    .toMatch(/\[living-profile\] \[facts\] \[saved\] child=lab-child source=homework_session facts=1/);
});

it("a session where she said nothing logs none and makes no model call", async () => {
  const log = vi.spyOn(console, "log");
  expect(await homeworkSession([]).saveSessionChildFacts([])).toBe(0);
  expect(extract).not.toHaveBeenCalled();
  expect(log.mock.calls.map((call) => call.join(" ")).join("\n"))
    .toMatch(/\[living-profile\] \[facts\] \[none\] child=lab-child .*source=homework_session/);
});

it("the Planner's read of her lists the newer homework dislike above the older profile favorite", async () => {
  const { getChildChart } = await import("../profiles/childChart");
  const dir = path.join(root, "src/context/lab-child");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "soul.md"), "# Lab child\n## Favorite things\n- turnip soup\n");
  fs.writeFileSync(path.join(dir, "learning_profile.json"), JSON.stringify({
    demographics: { age: 9, grade: 3, diagnoses: [], learningStyle: "mixed", attentionSpan: "moderate", iepActive: false },
    rewardPreferences: {}, sessionStats: { totalSessions: 0, totalWordsMastered: 0, currentStreak: 0 }, moodHistory: [] }));
  extract.mockResolvedValue([{ topic: "turnips", kind: "dislike", judgment: "contradicts", statement: "She doesn't like turnips.", quote: "I don't like turnips", speaker: "child" }]);
  await homeworkSession([["2026-12-09T00:25:38.000Z", DISLIKE]]).saveSessionChildFacts();

  const aboutHer = getChildChart("lab-child", { rootDir: root }).childVoice.aboutHer ?? "";
  expect(aboutHer).toContain('She doesn\'t like turnips. Her words: "I don\'t like turnips"');
  expect(aboutHer).toContain("2026-12-0");
  expect(aboutHer.indexOf("doesn't like turnips")).toBeLessThan(aboutHer.indexOf("turnip soup"));
});
