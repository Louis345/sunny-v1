import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFinishedBoard, watchForNextBoard } from "../hooks/useFinishedBoard";
import { useAdaptiveMathGenerationRefresh } from "../hooks/useAdaptiveMathGenerationRefresh";
import { resolvePreparationSurface, useAppAdventurePreparation } from "../components/AdventurePreparation/useAppAdventurePreparation";
import { isPublishedStatus } from "../components/AdventurePreparation/preparationStatusAdapter";
import { hasPendingLearningGeneration, shouldHoldTargetedBoardForPreparation } from "../utils/adventureBoardLaunch";

// Lab invariant (kiosk, 2026-12-21). A child finished one subject's board, opened the other subject's door, and saw
// "building" on a board that had been ready for hours; three visits, no way in.
// Why a human caught it: she was in front of it. Why the logs did not: they said screen=waiting, which is also true of a
// real build, and nothing compared it with the published board. Why the lab missed it: every test finished a board and
// waited in the same subject; none switched doors in between.
type Lifecycle = "baseline_evaluating" | "baseline_ready" | "quest_ready";
const packetFor = (domain: "math" | "spelling", board: number, lifecycle: Lifecycle) => ({
  activeSessionPlan: { domain, activeHomeworkId: `hw-${domain}`, planId: `plan:${domain}`, nodePlan: [{ targets: ["one"] }],
    adventureBoard: { boardId: `hw-${domain}:board:${board}`, choiceSets: [], nodes: [{ id: "a", kind: "activity", activityId: "generated-game", state: "available", action: { type: "launch-activity", payloadId: "a" } }] } },
  childChart: { learningCycle: { lifecycle, boardKind: "successor" } },
}) as never;
const phases: Record<string, string> = {};

/** The App's own wiring of the finished board, the status watch and the waiting screen. */
function useKiosk({ packet }: { packet: never }) {
  const { finishedBoardId, clearFinishedBoard } = useFinishedBoard(packet);
  const homeworkId = (packet as { activeSessionPlan: { activeHomeworkId: string } }).activeSessionPlan.activeHomeworkId;
  const held = shouldHoldTargetedBoardForPreparation(packet);
  const progress = useAdaptiveMathGenerationRefresh({ childId: "lab", homeworkId, holdUntilPublished: true, onStatusChanged,
    enabled: watchForNextBoard(hasPendingLearningGeneration(packet, false) || held, finishedBoardId) });
  const surface = resolvePreparationSurface({ packet, directDiscoveryMode: false, handoff: null, held, preview: false, published: isPublishedStatus(progress.status) });
  const preparation = useAppAdventurePreparation({ surface, packet, childId: "lab", homeworkId, finishedBoardId, status: progress.status,
    finished: false, checkNow: progress.checkNow, onFinish: noop, onReveal: clearFinishedBoard, sendMessage: noop });
  return { waiting: preparation.screen !== null, ready: preparation.readyAt !== null };
}
const noop = () => undefined;
const onStatusChanged = () => ({});
const settle = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe("a finished board belongs to its own subject", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const homework = url.split("/assignments/")[1]!.split("/")[0]!;
      return { ok: true, json: async () => ({ phase: phases[homework], updatedAt: phases[homework], startedAt: new Date().toISOString(), nodes: [] }) };
    }));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("opens the other subject's ready board instead of a waiting screen", async () => {
    phases["hw-math"] = "successor_preparing"; phases["hw-spelling"] = "successor_published";
    const kiosk = renderHook(useKiosk, { initialProps: { packet: packetFor("math", 2, "baseline_evaluating") } });
    await settle(1_000);
    expect(kiosk.result.current.waiting).toBe(true);
    kiosk.rerender({ packet: packetFor("spelling", 9, "quest_ready") });
    await settle(60_000);
    expect(kiosk.result.current.waiting).toBe(false);
  });

  it("is wired into the App itself, not only this lab", () => {
    const app = readFileSync(join(process.cwd(), "src/App.tsx"), "utf8");
    expect(app).toContain("useFinishedBoard(plannerBoardPacket)");
    expect(app).toContain("enabled: watchForNextBoard(targetedMathGenerationPending, finishedBoardId)");
  });

  it("offers Let's go when she returns and the next board was built while she was away", async () => {
    phases["hw-math"] = "successor_preparing"; phases["hw-spelling"] = "successor_published";
    const kiosk = renderHook(useKiosk, { initialProps: { packet: packetFor("math", 2, "baseline_evaluating") } });
    await settle(1_000);
    kiosk.rerender({ packet: packetFor("spelling", 9, "quest_ready") });
    await settle(1_000);
    phases["hw-math"] = "successor_published";
    kiosk.rerender({ packet: packetFor("math", 3, "baseline_ready") });
    await settle(60_000);
    expect(kiosk.result.current).toEqual({ waiting: true, ready: true });
  });
});
