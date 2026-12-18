import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readLivingProfile, saveSessionChildFacts } from "./livingProfileFacts";

// SES-1209-07, human catch (owner, 2026-12-09): during homework a child told her companion twice that she dislikes a
// food the board used as a theme. Nothing saved it; her old profile still listed it as a favorite and the Planner kept
// using it. Why the human caught it: he heard her say it and saw the next board themed on it again. Why the logs did not:
// `[living-profile] [facts]` lines are written only after FaceTime/shop talk, so a homework session had no line to be
// missing. Why the lab missed it: every living-profile test fed FaceTime talk; no test asked whether homework talk
// reaches her chart. Invariant: what she says in a homework session, to her companion or in the room, goes through the
// same fact extractor and recorder as FaceTime talk, and the Planner reads a newer fact above the older profile.
const extract = vi.hoisted(() => vi.fn());
const summary = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: summary }; } }));
const persist = vi.hoisted(() => ({ on: false }));
vi.mock("./childFactExtractor", async (original) => ({ ...(await original<object>()), extractChildFactsWithHaiku: extract }));
// Only the end-of-session wiring test turns persistence on; the session's other writers are stubbed so nothing real is written.
vi.mock("../utils/runtimeMode", async (original) => ({ ...(await original<object>()), shouldPersistSessionData: () => persist.on }));
vi.mock("./roomTalk", async (original) => ({ ...(await original<object>()), summarizeAndSaveRoomTalk: vi.fn(async () => undefined) }));
vi.mock("../agents/elli/run", () => ({ runAgent: vi.fn(async (opts: { onToken?: (t: string) => void }) => { opts.onToken?.("Okay! "); return "Okay! "; }) }));
vi.mock("../agents/slp-recorder/recorder", () => ({ recordSession: vi.fn(async () => undefined) }));
vi.mock("../agents/elli/tools/logReward", () => ({ appendRewardLog: vi.fn() }));
vi.mock("../engine/progression", () => ({ computeProgression: vi.fn(() => ({})) }));
vi.mock("../engine/clockTracker", async (original) => ({ ...(await original<object>()), finalizeClockSession: vi.fn() }));
vi.mock("../engine/learningEngine", async (original) => ({ ...(await original<object>()),
  finalizeSession: vi.fn(() => ({ totalAttempts: 0, accuracy: 0 })) }));

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "homework-facts-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
  extract.mockReset();
  persist.on = false;
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); persist.on = false; fs.rmSync(root, { recursive: true, force: true }); });

const DISLIKE = "I don't like turnips, can we do something else?";
const ids = { childId: "lab-child", companionId: "Elli", sessionId: "lab-session-1" };
const logged = (log: { mock: { calls: unknown[][] } }) => log.mock.calls.map((call) => call.join(" ")).join("\n");

// Part 5c: the kiosk mic cannot tell who spoke, so a homework fact is kept with speaker "unknown" (heard by the room mic),
// never stamped as her own words; a line the extractor marks someone_else is still dropped.
it("a dislike said during homework becomes a dated chart fact marked as heard by the room mic; adult room talk does not", async () => {
  persist.on = true; // S5: fact writes follow the run's persistence rule, like every chart writer
  const log = vi.spyOn(console, "log");
  extract.mockResolvedValue([
    { topic: "turnips", kind: "dislike", judgment: "contradicts", statement: "She doesn't like turnips.", quote: "I don't like turnips", speaker: "child" },
    { topic: "pears", kind: "like", judgment: "new", statement: "She loves pears.", quote: "she loves pears", speaker: "someone_else" },
  ]);
  const saved = await saveSessionChildFacts([{ at: "2026-12-09T00:25:38.000Z", text: DISLIKE }],
    [{ at: "2026-12-09T00:26:00.000Z", text: "Dad here, she loves pears" }], ids);

  expect(saved).toBe(1);
  expect(extract).toHaveBeenCalledOnce();
  // Room lines are marked, so the speaker judgment knows anyone in the room may have said them.
  expect(extract.mock.calls[0][0].events.map((event: { questionText: string; companionText?: string }) => [event.questionText, event.companionText ?? ""]))
    .toEqual([[DISLIKE, ""], ["Dad here, she loves pears", "(room, companion minimized)"]]);
  const profile = readLivingProfile("lab-child")!;
  expect(profile.current).toHaveLength(1);
  expect(profile.current[0]).toMatchObject({ topic: "turnips", kind: "dislike", quote: "I don't like turnips", speaker: "unknown", heardBy: "room_mic",
    companionId: "elli", sessionId: "lab-session-1", judgment: "contradicts", learnedAt: "2026-12-09T00:25:38.000Z" });
  expect(logged(log)).toMatch(/\[living-profile\] \[facts\] \[saved\] child=lab-child source=homework_session facts=1/);
});

it("a session where she said nothing logs none and makes no model call", async () => {
  const log = vi.spyOn(console, "log");
  expect(await saveSessionChildFacts([], [], ids)).toBe(0);
  expect(extract).not.toHaveBeenCalled();
  expect(logged(log)).toMatch(/\[living-profile\] \[facts\] \[none\] child=lab-child .*source=homework_session/);
});

it("complaining about the work is not a dislike: the extractor is told so, and nothing is saved when it proposes nothing", async () => {
  const { CHILD_FACTS_SYSTEM } = await import("./childFactExtractor");
  expect(CHILD_FACTS_SYSTEM).toMatch(/homework session/);
  expect(CHILD_FACTS_SYSTEM).toMatch(/complaints about the work itself[^.]*are not likes or dislikes unless she names a theme, food or thing/i);
  expect(CHILD_FACTS_SYSTEM).toContain("(room, companion minimized)");
  extract.mockResolvedValue([]);
  expect(await saveSessionChildFacts([{ at: "2026-12-09T00:20:00.000Z", text: "I don't want to do this one, it's too hard" }], [], ids)).toBe(0);
  expect(readLivingProfile("lab-child")?.current ?? []).toEqual([]);
});

it("the Planner's read of her lists the newer homework dislike above the older profile favorite", async () => {
  persist.on = true; // S5: fact writes follow the run's persistence rule
  const { getChildChart } = await import("../profiles/childChart");
  const dir = path.join(root, "src/context/lab-child");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "soul.md"), "# Lab child\n## Favorite things\n- turnip soup\n");
  fs.writeFileSync(path.join(dir, "learning_profile.json"), JSON.stringify({
    demographics: { age: 9, grade: 3, diagnoses: [], learningStyle: "mixed", attentionSpan: "moderate", iepActive: false },
    rewardPreferences: {}, sessionStats: { totalSessions: 0, totalWordsMastered: 0, currentStreak: 0 }, moodHistory: [] }));
  extract.mockResolvedValue([{ topic: "turnips", kind: "dislike", judgment: "contradicts", statement: "She doesn't like turnips.", quote: "I don't like turnips", speaker: "child" }]);
  await saveSessionChildFacts([{ at: "2026-12-09T00:25:38.000Z", text: DISLIKE }], [], ids);

  const aboutHer = getChildChart("lab-child", { rootDir: root }).childVoice.aboutHer ?? "";
  expect(aboutHer).toContain('She doesn\'t like turnips. Words heard: "I don\'t like turnips"');
  expect(aboutHer.indexOf("doesn't like turnips")).toBeLessThan(aboutHer.indexOf("turnip soup"));
});

// The wiring itself (review of PR #78): a real session hears her line, ends, and the extractor gets that line. Fails if
// either the turn stops reaching the one companion memory or end() stops extracting it (Part 5c: by the memory's
// compaction, the one path for her companion turns).
it("a real session that heard her dislike sends that line to the fact extractor when it ends", async () => {
  const { SessionManager } = await import("./session-manager");
  extract.mockResolvedValue([]);
  summary.mockResolvedValue({ content: [{ type: "tool_use", name: "save_companion_memory_summary", input: { lastSessionSummary: "Turnip talk." } }] });
  const ws = { readyState: WebSocket.OPEN, OPEN: WebSocket.OPEN, send: vi.fn() } as unknown as WebSocket;
  const session = new SessionManager(ws, "creator");
  Object.assign(session, { companionPresence: "summoned", companionInteractionMode: "conversation" });
  persist.on = true;
  await (session as unknown as { handleEndOfTurn: (text: string) => Promise<void> }).handleEndOfTurn(DISLIKE);
  await session.end();
  await vi.waitFor(() => expect(extract).toHaveBeenCalledOnce());
  expect(extract.mock.calls[0][0].events.map((event: { questionText: string }) => event.questionText)).toEqual([DISLIKE]);
  // One spoken event, one identity (Part 5c): the extractor sees her turn by its memory id, once, never a session-line copy.
  expect(extract.mock.calls[0][0].events.map((event: { id: string; heardBy?: string }) => [event.id.split("_")[0], event.heardBy])).toEqual([["companion", "room_mic"]]);
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(extract).toHaveBeenCalledOnce();
}, 30_000); // loading the whole session module takes seconds
