import { afterEach, expect, it, vi } from "vitest";

const runAgent = vi.hoisted(() => vi.fn());
vi.mock("../agents/elli/run", () => ({ runAgent }));
import { setCompanionSpeechMuted } from "./companionItemHelp";
import { runCompanionResponseForSession, speculateCompanionResponse } from "./companion-response-runner";

// 2026-12-24, owner: "if I mute it, I shouldn't be making any API calls." The log showed a reply asked for and paid
// after the mute press; the lab only checked that a muted voice made no sound, never that nothing was asked.
const session = () => ({ chartChildId: "demo-child", companionPresence: "summoned", companionInteractionMode: "conversation",
  turnSM: { getState: () => "PROCESSING", onInterrupt: vi.fn() }, voiceLatency: { beginResponse: vi.fn(), cancelTurn: vi.fn() } });

afterEach(() => { setCompanionSpeechMuted("demo-child", false, "test"); runAgent.mockReset(); });

it.each(["user", "system"] as const)("asks for no reply while her companion is muted (%s)", async (source) => {
  setCompanionSpeechMuted("demo-child", true);
  const s = session();
  await runCompanionResponseForSession(s, "Are you there?", source);
  expect(runAgent).not.toHaveBeenCalled();
  expect(s.voiceLatency.beginResponse).not.toHaveBeenCalled();
  expect(s.turnSM.onInterrupt).toHaveBeenCalledTimes(1); // the turn ends, so nothing waits on a reply
});

it("starts no early reply while muted", () => {
  setCompanionSpeechMuted("demo-child", true);
  const s = { ...session(), turnSM: { getState: () => "IDLE", onInterrupt: vi.fn() } };
  expect(speculateCompanionResponse(s, "Are you there?")).toBeNull();
  expect(runAgent).not.toHaveBeenCalled();
});
