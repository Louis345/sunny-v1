import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/**
 * Review S2 + S3 (12/16 branch, cost): a board turn read the whole companion store about four times and the whole chart
 * once before the model call, and grew with every turn ever saved; every third homework turn ran two paid summary
 * calls. Now a turn decodes her companion rows at most once (not again while nothing new was saved), the living
 * profile reads only facts, and homework turns are summarized once at session end. Invented child only.
 */
const { decoded } = vi.hoisted(() => ({ decoded: { rows: 0 } }));
vi.mock("../chart/exportEvents", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../chart/exportEvents")>();
  return { ...actual, decodeRow: (row: unknown) => { decoded.rows += 1; return actual.decodeRow(row); },
    exportEvents: (db: Parameters<typeof actual.exportEvents>[0]) => { const events = actual.exportEvents(db); decoded.rows += events.length; return events; } };
});
vi.mock("./companionInteractionMemory", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./companionInteractionMemory")>();
  return { ...actual, maybeCompactCompanionInteractionMemory: vi.fn(actual.maybeCompactCompanionInteractionMemory) };
});
vi.mock("../utils/runtimeMode", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/runtimeMode")>()),
  shouldPersistSessionData: () => true,
}));

const CHILD = "lab-quill";
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "turn-reads-"));
  vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

it("S2: one turn's who-she-is block decodes her companion rows once, and not again when nothing new was saved", async () => {
  const { recordCompanionInteractionEvent } = await import("./companionInteractionMemory");
  const { buildCompanionWhoSheIsContext } = await import("./companionChildFacts");
  const TURNS = 40;
  for (let minute = 0; minute < TURNS; minute++) recordCompanionInteractionEvent({ childId: CHILD, companionId: minute % 2 ? "elli" : "hikari",
    callSource: "showroom", relationshipState: "selected", eventType: "companion_talk_completed", questionText: `Kites number ${minute}`,
    companionText: "Nice!", commandCount: 0, visionUsed: false, createdAt: `2026-12-10T18:${String(minute).padStart(2, "0")}:00.000Z` }, { rootDir: root });
  decoded.rows = 0;
  buildCompanionWhoSheIsContext({ childId: CHILD, companionId: "elli" }, { rootDir: root });
  expect(decoded.rows).toBeLessThanOrEqual(TURNS);
  decoded.rows = 0;
  buildCompanionWhoSheIsContext({ childId: CHILD, companionId: "elli" }, { rootDir: root });
  expect(decoded.rows).toBe(0);
});

it("S3: homework turns never start a paid summary mid-session; the session end does", async () => {
  const memory = await import("./companionInteractionMemory");
  const { recordActivityCompanionHelp } = await import("./urgentLearningSupport");
  for (let turn = 0; turn < 7; turn++) recordActivityCompanionHelp({ childId: CHILD, companionId: "Elli", userMessage: `Turn ${turn}`,
    companionText: "Okay!", snapshot: null, presence: "summoned", mode: "activity_help", activityOnScreen: false, sessionId: "s-cost" });
  expect(vi.mocked(memory.maybeCompactCompanionInteractionMemory)).not.toHaveBeenCalled();
  expect(memory.readCompanionInteractionEvents(CHILD, "elli")).toHaveLength(7);
  const { RoomTalkBuffer, saveSessionChildFacts } = await import("./roomTalk");
  vi.mocked(memory.maybeCompactCompanionInteractionMemory).mockResolvedValueOnce({ compacted: false, reason: "below_threshold", eventCount: 0 } as never);
  await saveSessionChildFacts(new RoomTalkBuffer(), { childId: CHILD, companionId: "Elli", sessionId: "s-cost" });
  expect(vi.mocked(memory.maybeCompactCompanionInteractionMemory)).toHaveBeenCalledTimes(1);
  expect(vi.mocked(memory.maybeCompactCompanionInteractionMemory).mock.calls[0]![1]).toMatchObject({ minEvents: 1 });
});
