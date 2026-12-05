import { expect, it, vi } from "vitest";

// 2026-11-09 owner: every session ends with a shift handoff for the Planner, for every child and companion.
// It starts from the saved packet and never blocks or throws into the session's end.
vi.mock("../utils/runtimeMode", async (load) => ({ ...(await load<typeof import("../utils/runtimeMode")>()), shouldPersistSessionData: () => persist }));
let persist = true;

it("starts the handoff for the child's saved session, with the homework she played when known", async () => {
  const { startSessionHandoff } = await import("./session-debug-recorder");
  const write = vi.fn(async () => undefined);
  // No other subjects here: this unit test never reads a real child's chart (a full chart read can exceed the timeout).
  startSessionHandoff({ chartChildId: "reina", debugRecorder: { sessionDir: "/logs/s1" }, spellingLaunch: { homeworkId: "hw-math-1" } }, write as never, { lanes: () => [] });
  startSessionHandoff({ chartChildId: "ila", debugRecorder: { sessionDir: "/logs/s2" } }, write as never);
  expect(write.mock.calls).toEqual([[{ childId: "reina", sessionDir: "/logs/s1", homeworkId: "hw-math-1" }], [{ childId: "ila", sessionDir: "/logs/s2" }]]);
  persist = false;
  startSessionHandoff({ chartChildId: "ila", debugRecorder: { sessionDir: "/logs/s3" } }, write as never);
  expect(write).toHaveBeenCalledTimes(2);
  persist = true;
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  startSessionHandoff({ chartChildId: "ila", debugRecorder: { sessionDir: "/logs/s4" } }, (async () => { throw Error("boom"); }) as never);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(error.mock.calls.flat().join(" ")).toContain("[handoff] [failed] child=ila reason=boom");
});

// 2026-12-02 (human-caught on Saori): she opened the math door, came back, and answered in spelling. The scorecard and
// handoff read only the homework the session started on, so her spelling answers were reported as "play only". The
// logs showed it (reps counted, scorecard answers=0) but nothing compared them; the lab had no door switch mid-session.
it("writes a scorecard and handoff for every subject she answered in after switching doors, not only the one she started on", async () => {
  const { startSessionHandoff } = await import("./session-debug-recorder");
  const write = vi.fn(async (_input: { homeworkId?: string }) => undefined);
  const scorecard = vi.fn((input: { homeworkId?: string; onlyIfAnswered?: boolean }) => (input.homeworkId === "hw-math-1" || input.homeworkId === "hw-spelling-2" ? { homeworkId: input.homeworkId } : undefined));
  startSessionHandoff({ chartChildId: "reina", debugRecorder: { sessionDir: "/logs/s5" }, spellingLaunch: { homeworkId: "hw-math-1" } }, write as never,
    { lanes: () => ["hw-math-1", "hw-spelling-2", "hw-reading-3"], scorecard: scorecard as never, bond: () => undefined,
      stops: (id: string) => [`${id}:stop`] });
  // Each subject's card sets the other subjects' stops apart, so their time is never its play (2026-12-02).
  expect(scorecard.mock.calls.map(([input]) => (input as { otherSubjectStops?: string[] }).otherSubjectStops)).toEqual([
    ["hw-spelling-2:stop", "hw-reading-3:stop"], ["hw-math-1:stop", "hw-reading-3:stop"], ["hw-math-1:stop", "hw-spelling-2:stop"]]);
  expect(scorecard.mock.calls.map(([input]) => [input.homeworkId, Boolean(input.onlyIfAnswered)])).toEqual([["hw-math-1", false], ["hw-spelling-2", true], ["hw-reading-3", true]]);
  expect(write.mock.calls.map(([input]) => input.homeworkId)).toEqual(["hw-math-1", "hw-spelling-2"]);
});
