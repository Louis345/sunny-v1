import fs from "node:fs";
import path from "node:path";
import express from "express";
import type { AddressInfo } from "net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LearningProfile } from "../context/schemas/learningProfile";
import { ensureFreshPendingHomework } from "../scripts/homeworkSelector";
import { initializeLearningProfile, readLearningProfile, writeLearningProfile } from "../utils/learningProfileIO";
import { writeWordBank } from "../utils/wordBankIO";

// Subject doors (owner, 2026-12-01): she opens a subject herself from a picture door, by tap or by asking her companion.
// Invariants: a door opens only onto one of her own subject lanes whose board is published and playable; a board still
// being built, a missing board or a subject she does not have is refused with a reason and never switches her; the
// opening moves only the selected subject (never her learning records) and is logged.

type Pending = NonNullable<LearningProfile["pendingHomework"]>;
type FakeCycle = { homeworkId: string; lifecycle: string; nodes: unknown[]; boards: Array<{ boardId: string; publishedAt: string | null; nodeIds: string[] }> };
const lab = vi.hoisted(() => ({ cycles: {} as Record<string, FakeCycle> }));

vi.mock("../engine/learningCycleRepository", async (original) => ({
  ...await original<typeof import("../engine/learningCycleRepository")>(),
  getLearningCycle: vi.fn((_childId: string, homeworkId: string) => lab.cycles[homeworkId] ?? null),
}));

// The chart, read from the same lane files the real chart reads, so the board follows her selected subject.
vi.mock("../profiles/childChart", async () => {
  const { readLearningProfile: readProfile } = await import("../utils/learningProfileIO");
  const lanes = await import("../engine/homeworkLanes");
  return {
    getChildChart: vi.fn((childId: string) => {
      const profile = readProfile(childId)!;
      const selected = lanes.selectedHomeworkDomain(profile) ?? null;
      const activeByDomain = lanes.activeHomeworkByDomainView(profile);
      const pending = selected ? activeByDomain[selected] : undefined;
      const cycle = pending?.homeworkId ? lab.cycles[pending.homeworkId] : undefined;
      return {
        childId, rootDir: process.cwd(),
        homework: { pending, activeByDomain, selectedDomain: selected },
        sessionPlan: { waterfall: { activeByDomain: {} } },
        activeSessionPlan: cycle?.boards.some((board) => board.publishedAt)
          ? { planId: `plan-${pending!.homeworkId}`, activeHomeworkId: pending!.homeworkId, domain: selected, adventureBoard: { boardId: cycle.boards[0].boardId } }
          : null,
        learningCycle: cycle ? { homeworkId: cycle.homeworkId, domain: selected } : null,
      };
    }),
  };
});

vi.mock("../profiles/childExperiencePacket", () => ({
  buildChildExperiencePacket: vi.fn((chart: { childId: string; activeSessionPlan?: unknown }) => ({ childChart: { childId: chart.childId }, activeSessionPlan: chart.activeSessionPlan })),
}));

vi.mock("./map-coordinator", () => ({
  applyNodeResult: vi.fn(), broadcastTestMapCompanionAct: vi.fn(), broadcastTestMapCompanionEmote: vi.fn(),
  broadcastTestMapCompanionEvent: vi.fn(), handleMapClientMessage: vi.fn(), MapSessionError: class extends Error {},
  purchaseStoryMovieReward: vi.fn(), recordExplicitMapRating: vi.fn(), recordMapChoiceEvent: vi.fn(),
  startMapSession: vi.fn(), listSavedThemes: vi.fn(() => []),
}));

import { describeSubjectDoorsForCompanion, openSubjectDoor, subjectDoorsFromChart } from "./subjectDoors";
import { getChildChart } from "../profiles/childChart";
import { setupRoutes } from "./routes";

const root = fs.mkdtempSync(path.join(process.cwd(), ".tmp-subject-doors-"));
const contextRoot = path.join(root, "context");
const childId = "subject-doors-child";

const lane = (homeworkId: string, testDate: string): Pending => ({
  weekOf: "2026-11-30", homeworkId, testDate, wordList: [], generatedAt: "2026-11-30T10:00:00.000Z",
  nodes: [{ id: `n-${homeworkId}`, type: "word-radar", words: [], difficulty: 1, gameFile: null, storyFile: null }],
});
const published = (homeworkId: string): FakeCycle => ({ homeworkId, lifecycle: "baseline_ready", nodes: [], boards: [{ boardId: `${homeworkId}:board:1`, publishedAt: "2026-11-30T11:00:00.000Z", nodeIds: [] }] });
const building = (homeworkId: string): FakeCycle => ({ homeworkId, lifecycle: "board_generating", nodes: [], boards: [{ boardId: `${homeworkId}:board:1`, publishedAt: null, nodeIds: [] }] });

function seed(lanes: Partial<Record<"spelling" | "math" | "reading", Pending>>, selected: "spelling" | "math"): void {
  process.env.SUNNY_CONTEXT_ROOT = contextRoot;
  writeLearningProfile(childId, { ...initializeLearningProfile({ childId, age: 9, grade: 3, diagnoses: [], learningGoals: [] }),
    selectedHomeworkDomain: selected, pendingHomework: lanes[selected], activeHomeworkByDomain: lanes });
  writeWordBank(childId, { childId, version: 1, lastUpdated: new Date().toISOString(), words: [] });
  const cycles = path.join(contextRoot, childId, "homework", "cycles");
  fs.mkdirSync(cycles, { recursive: true });
  for (const [subject, pending] of Object.entries(lanes)) {
    fs.writeFileSync(path.join(cycles, `${pending!.homeworkId}.json`), JSON.stringify({ homeworkId: pending!.homeworkId, subject: subject === "spelling" ? "spelling_test" : subject,
      wordList: [], ingestedAt: "2026-11-30", testDate: pending!.testDate, assumptions: null, postAnalysis: null, scanResult: null, delta: null, metrics: null, nodes: pending!.nodes }));
  }
}

const spelling = lane("hw-spelling-doors", "2026-12-04"), math = lane("hw-math-doors", "2026-12-05");
let logs: string[] = [];
beforeEach(() => {
  logs = [];
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(" ")); });
  lab.cycles = { [spelling.homeworkId!]: published(spelling.homeworkId!), [math.homeworkId!]: building(math.homeworkId!) };
});
// The doors read today's family day (a school test date in the past locks its door, DONE-02), so the clock is fixed
// before these lanes' test dates; a describe that needs another day sets its own.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T17:00:00.000Z") }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); delete process.env.SUNNY_CONTEXT_ROOT; fs.rmSync(root, { recursive: true, force: true }); });

describe("her subject doors", () => {
  it("lists her lanes with readiness, test dates and the open one", () => {
    seed({ spelling, math }, "math");
    expect(subjectDoorsFromChart(getChildChart(childId))).toEqual([
      { domain: "spelling", ready: true, building: false, testDate: "2026-12-04", current: false, goal: null, repsToday: 0, testPlan: null },
      { domain: "math", ready: false, building: true, testDate: "2026-12-05", current: true, goal: null, repsToday: 0, testPlan: null },
    ]);
  });

  it("calls a lane with no board at all missing, not building", () => {
    seed({ spelling, math }, "spelling");
    delete lab.cycles[math.homeworkId!];
    expect(subjectDoorsFromChart(getChildChart(childId)).find((door) => door.domain === "math")).toMatchObject({ ready: false, building: false });
  });

  it("opens a ready lane: her selected subject moves and the next session start keeps it", () => {
    seed({ spelling, math }, "math");
    expect(openSubjectDoor(childId, "spelling", { via: "tap" })).toEqual({ ok: true, domain: "spelling", switched: true });
    expect(readLearningProfile(childId)!.selectedHomeworkDomain).toBe("spelling");
    expect(ensureFreshPendingHomework(childId).homeworkId).toBe(spelling.homeworkId);
    expect(logs.some((line) => line.includes(` 🎮 [subject-door] [opened] child=${childId} domain=spelling via=tap`))).toBe(true);
  });

  it("refuses a lane whose board is still being built and leaves her where she was", () => {
    seed({ spelling, math }, "spelling");
    expect(openSubjectDoor(childId, "math", { via: "voice", words: "can we do math" })).toEqual({ ok: false, domain: "math", reason: "board_building" });
    expect(readLearningProfile(childId)!.selectedHomeworkDomain).toBe("spelling");
    expect(logs.some((line) => line.includes(` 🎮 [subject-door] [refused] child=${childId} domain=math via=voice reason=board_building`))).toBe(true);
  });

  it("refuses a lane with no board", () => {
    seed({ spelling, math }, "spelling");
    delete lab.cycles[math.homeworkId!];
    expect(openSubjectDoor(childId, "math", { via: "tap" })).toEqual({ ok: false, domain: "math", reason: "no_board" });
    expect(readLearningProfile(childId)!.selectedHomeworkDomain).toBe("spelling");
  });

  it("refuses a subject she has no homework for, and a word that is no subject", () => {
    seed({ spelling, math }, "spelling");
    expect(openSubjectDoor(childId, "reading", { via: "tap" })).toEqual({ ok: false, domain: "reading", reason: "unknown_subject" });
    expect(openSubjectDoor(childId, "art", { via: "voice" })).toEqual({ ok: false, domain: null, reason: "unknown_subject" });
    expect(readLearningProfile(childId)!.selectedHomeworkDomain).toBe("spelling");
    expect(logs.filter((line) => line.includes("[subject-door] [refused]")).length).toBe(2);
  });

  it("opening the subject already open changes nothing on disk", () => {
    seed({ spelling, math }, "spelling");
    const before = fs.readFileSync(path.join(contextRoot, childId, "learning_profile.json"), "utf8");
    expect(openSubjectDoor(childId, "spelling", { via: "tap" })).toEqual({ ok: true, domain: "spelling", switched: false });
    expect(fs.readFileSync(path.join(contextRoot, childId, "learning_profile.json"), "utf8")).toBe(before);
  });
});

// DONE-01 (human catch 2026-12-18): her math door opened onto an assignment she had fully played that was waiting for
// graded work; the door said "board ready", the waiting screen never ended, and no one was told new homework was missing.
// Owner: "if there are no assignments the door is locked."
describe("a door whose assignment is all finished", () => {
  const finished = (homeworkId: string): FakeCycle => ({ ...published(homeworkId), lifecycle: "awaiting_calibration" });
  const alerts = () => { const file = path.join(contextRoot, childId, "sunny_health", "parent-alerts.ndjson");
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []; };
  it("is locked (not ready, not building) with its reason, and her companion's subject facts say so", () => {
    lab.cycles[math.homeworkId!] = finished(math.homeworkId!);
    seed({ spelling, math }, "spelling");
    const doors = subjectDoorsFromChart(getChildChart(childId));
    expect(doors.find((door) => door.domain === "math")).toMatchObject({ ready: false, building: false, done: "waiting_for_graded_work" });
    expect(doors.find((door) => door.domain === "spelling")).not.toHaveProperty("done");
    const facts = describeSubjectDoorsForCompanion(doors);
    expect(facts).toContain("- math: door locked, all finished (waiting for graded work); nothing new to play until new homework comes in");
    expect(facts).not.toContain("- math: board ready");
  });
  it("refuses to open, leaves her where she was, logs why, and tells the parent once a family day", () => {
    lab.cycles[math.homeworkId!] = finished(math.homeworkId!);
    seed({ spelling, math }, "spelling");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(openSubjectDoor(childId, "math", { via: "tap" })).toEqual({ ok: false, domain: "math", reason: "no_new_homework" });
    expect(readLearningProfile(childId)!.selectedHomeworkDomain).toBe("spelling");
    expect(logs.some((line) => line.includes(`[subject-door] [refused] child=${childId} domain=math via=tap reason=no_new_homework done=waiting_for_graded_work`))).toBe(true);
    openSubjectDoor(childId, "math", { via: "voice" });
    expect(alerts().map((row) => row.kind)).toEqual(["no_new_homework:math"]);
    expect(alerts()[0].text).toMatch(/math/);
  });
});

describe("a door whose school test is over", () => {
  // DONE-02 (owner, 2026-12-18): the day after her test she would practise for a test that is already over.
  const at = (iso: string) => vi.setSystemTime(new Date(iso));
  it("stays open on test day for last practice", () => {
    lab.cycles[spelling.homeworkId!] = published(spelling.homeworkId!);
    seed({ spelling, math }, "math");
    at("2026-12-04T22:00:00.000Z");
    expect(subjectDoorsFromChart(getChildChart(childId)).find((door) => door.domain === "spelling")).toMatchObject({ ready: true });
  });
  it("is locked the day after, even with boards left to play, and her companion is told the test day is over", () => {
    lab.cycles[spelling.homeworkId!] = published(spelling.homeworkId!);
    lab.cycles[math.homeworkId!] = published(math.homeworkId!);
    seed({ spelling, math }, "math");
    at("2026-12-05T15:00:00.000Z");
    const doors = subjectDoorsFromChart(getChildChart(childId));
    expect(doors.find((door) => door.domain === "spelling")).toMatchObject({ ready: false, building: false, done: "test_over" });
    expect(doors.find((door) => door.domain === "math")).toMatchObject({ ready: true });
    expect(doors.find((door) => door.domain === "math")).not.toHaveProperty("done");
    const facts = describeSubjectDoorsForCompanion(doors);
    expect(facts).toContain("- spelling: door locked, her school test day is over; nothing new to play until new homework comes in");
  });
  it("refuses to open, logs the reason, and the parent alert says the test is over", () => {
    lab.cycles[spelling.homeworkId!] = published(spelling.homeworkId!);
    lab.cycles[math.homeworkId!] = published(math.homeworkId!);
    seed({ spelling, math }, "math");
    at("2026-12-05T15:00:00.000Z");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(openSubjectDoor(childId, "spelling", { via: "tap" })).toEqual({ ok: false, domain: "spelling", reason: "no_new_homework" });
    expect(readLearningProfile(childId)!.selectedHomeworkDomain).toBe("math");
    expect(logs.some((line) => line.includes("reason=no_new_homework done=test_over"))).toBe(true);
    const file = path.join(contextRoot, childId, "sunny_health", "parent-alerts.ndjson");
    const rows = fs.readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    expect(rows.map((row) => row.kind)).toEqual(["no_new_homework:spelling"]);
    expect(rows[0].text).toMatch(/test day is over/);
  });
  it("an assignment that is all played keeps its own reason, even after the test", () => {
    lab.cycles[spelling.homeworkId!] = { ...published(spelling.homeworkId!), lifecycle: "awaiting_calibration" };
    seed({ spelling, math }, "math");
    at("2026-12-05T15:00:00.000Z");
    expect(subjectDoorsFromChart(getChildChart(childId)).find((door) => door.domain === "spelling")).toMatchObject({ done: "waiting_for_graded_work" });
  });
});

describe("subject doors over HTTP", () => {
  const servers: Array<{ close: () => void }> = [];
  afterEach(() => { for (const server of servers.splice(0)) server.close(); });
  async function call(route: string, body?: unknown) {
    const app = express(); app.use(express.json()); setupRoutes(app);
    const server = app.listen(0); servers.push(server);
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${route}`, body === undefined ? undefined
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() as Record<string, any> };
  }

  it("the board packet carries her doors, and opening a ready door switches the board", async () => {
    lab.cycles[math.homeworkId!] = published(math.homeworkId!);
    seed({ spelling, math }, "math");
    const before = await call(`/api/child-experience/${childId}`);
    expect(before.status).toBe(200);
    expect(before.body.activeSessionPlan.activeHomeworkId).toBe(math.homeworkId);
    expect(before.body.subjects).toEqual([
      { domain: "spelling", ready: true, building: false, testDate: "2026-12-04", current: false, goal: null, repsToday: 0, testPlan: null },
      { domain: "math", ready: true, building: false, testDate: "2026-12-05", current: true, goal: null, repsToday: 0, testPlan: null },
    ]);
    const opened = await call(`/api/child-experience/${childId}/subject`, { domain: "spelling", via: "tap" });
    expect(opened).toEqual({ status: 200, body: { ok: true, domain: "spelling", switched: true } });
    const after = await call(`/api/child-experience/${childId}`);
    expect(after.body.activeSessionPlan.activeHomeworkId).toBe(spelling.homeworkId);
    expect(after.body.subjects.find((door: { current: boolean }) => door.current).domain).toBe("spelling");
  });

  it("a building door is refused over HTTP and the board stays", async () => {
    seed({ spelling, math }, "spelling");
    const opened = await call(`/api/child-experience/${childId}/subject`, { domain: "math", via: "tap" });
    expect(opened).toEqual({ status: 409, body: { ok: false, domain: "math", reason: "board_building" } });
    expect((await call(`/api/child-experience/${childId}`)).body.activeSessionPlan.activeHomeworkId).toBe(spelling.homeworkId);
  });
});

it("keeps the moment she goes from her doors to who is playing", async () => {
  const { subjectDoorEventRecord } = await import("./subjectDoors");
  expect(subjectDoorEventRecord({ action: "switch_child" })).toMatchObject({ action: "switch_child" });
});
