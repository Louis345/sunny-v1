import { beforeEach, expect, it, vi } from "vitest";
import type { ChartEvent } from "../chart/eventTypes";
import { buildValueReport, renderValueReport } from "./valueReport";

// Contract 71 (owner 2026-12-03): "constantly prove that Sunny works or does not work". If someone says "these are cute
// 3D games with no value", the owner pulls a report generated from the record. It counts only first tries done alone,
// lists every assignment (bad weeks too), and prints missing data as missing.
beforeEach(() => { vi.stubEnv("SUNNY_FAMILY_TIME_ZONE", "UTC"); vi.spyOn(console, "log").mockImplementation(() => {}); });

const node = (nodeId: string, role: string) => ({ nodeId, role, title: nodeId, evidenceContract: {} });
let n = 0;
const obs = (sourceId: string, itemId: string, correct: boolean, at: string, extra: Record<string, unknown> = {}) => ({
  observationId: `o${++n}`, sourceId, itemId, prompt: `${itemId} problem`, childResponse: "x", constructLinks: [], result: { correct },
  assistance: { status: "unassisted", scaffolds: [] }, exposure: "unseen", provenance: "independent_probe", observedAt: at, confounds: ["first_response"], ...extra });
const day = (d: number, h = 15) => `2026-11-${String(d).padStart(2, "0")}T${h}:00:00.000Z`;

const mathCycle = {
  childId: "lab-child", homeworkId: "hw-math-lab", domain: "math", createdAt: day(16, 12), updatedAt: day(20), assignment: { title: "Lab rounding" },
  nodes: [node("e1", "evaluation"), node("b1", "baseline"), node("q1", "quest"), node("z1", "boss")],
  observations: [
    obs("evaluation:e1", "p1", false, day(16)), obs("evaluation:e1", "p2", true, day(16, 16)), obs("evaluation:e1", "p3", false, day(16, 17)),
    obs("activity:s1:b1", "p1", true, day(17), { assistance: { status: "assisted", scaffolds: ["hint_shown"] }, provenance: "practice" }),
    obs("activity:s1:b1", "p5", true, day(17, 16)),
    obs("activity:s1:b1", "p6", false, day(17, 17), { assistance: { status: "unassisted", scaffolds: ["answer_shown"] } }),
    obs("activity:s1:b1", "p3", true, day(17, 18), { confounds: ["retry"] }),
    obs("activity:s1:b1", "p7", true, day(17, 19), { assistance: { status: "unknown", scaffolds: [] } }),
    obs("activity:s2:q1", "p8", true, day(18)), obs("activity:s2:z1", "p9", false, day(18, 16)),
    obs("activity:s2:b1", "p2", true, day(19), { provenance: "delayed_reassessment", exposure: "previously_practiced" }),
    obs("paper:test", "p1", true, day(20), { provenance: "graded_work" }),
  ],
  decisionHistory: [],
  schoolForecasts: [
    { modelId: "claude-lab", constructId: "hw-math-lab:school-test-score", expectedMetric: { key: "school_test_percent", min: 0.85, max: 0.95 }, lockedAt: day(18), createdAt: day(18) },
    { modelId: "code-baseline-v1", constructId: "hw-math-lab:school-test-score", expectedMetric: { key: "school_test_percent", min: 0.5, max: 0.5 }, lockedAt: day(18), createdAt: day(18) },
  ],
} as never;
const spellingCycle = { childId: "lab-child", homeworkId: "hw-spell-lab", domain: "spelling", createdAt: day(10), updatedAt: day(10), assignment: { title: "Lab words" },
  nodes: [], observations: [], decisionHistory: [] } as never;

let seq = 0;
const ev = (type: string, payload: Record<string, unknown>, occurred_at = day(17)): ChartEvent =>
  ({ event_id: `e${++seq}`, child_id: "lab-child", type, occurred_at, recorded_at: occurred_at, actor: "system", cites: [], payload, sequence: seq } as never);
const events = [
  ev("session.started", { sessionId: "s1", childId: "lab-child", subject: "homework", homeworkId: "hw-math-lab", startedAt: day(17, 14) }),
  ev("session.ended", { sessionId: "s1", startedAt: day(17, 14), endedAt: day(17, 15), durationMs: 1_800_000, how: "ended_normally", minutes: { learning: 20, total: 30 } }),
  ev("ai_usage.recorded", { sessionId: "s1", familyDay: "2026-11-17", model: "m", part: "planner", calls: 2, costUsd: 0.5, source: "session" }),
  ev("teaching.source", { childId: "lab-child", subject: "math", isoWeek: "2026-W47", who: "sunny", note: null, recordedAt: day(18) }),
  ev("graded_test.recorded", { testId: "t1", assignmentId: "hw-math-lab", subject: "math", title: "Rounding quiz", testDate: "2026-11-20", documentId: "d1",
    score: { points: 8, max: 10, markedBy: "teacher" }, accommodations: [], items: [{ n: "1", skill: null, prompt: "p1 problem", points: null, response: null, key: null, teacherMark: "right", help: [], ownWork: true }] }, day(20)),
];

it("counts only first tries done alone, before and after teaching, with every exclusion counted", () => {
  const report = buildValueReport({ childId: "lab-child", cycles: [mathCycle, spellingCycle], events });
  expect(report.assignments.map(row => row.homeworkId)).toEqual(["hw-spell-lab", "hw-math-lab"]); // oldest first, empty ones too
  const math = report.assignments[1];
  expect(math.firstCheck).toMatchObject({ right: 1, total: 3, from: "2026-11-16" });
  expect(math.later).toMatchObject({ right: 2, total: 2 });
  expect(math.quest).toEqual({ right: 1, total: 1 });
  expect(math.boss).toEqual({ right: 0, total: 1 });
  expect(math.excluded).toEqual({ helped: 1, unknownHelp: 1, answerShown: 1, retries: 1 });
  expect(math.graded).toMatchObject([{ title: "Rounding quiz", points: 8, max: 10, date: "2026-11-20" }]);
  expect(math.sessions).toMatchObject({ count: 1, minutes: 30, learningMinutes: 20, costUsd: 0.5 });
  expect(math.whoTaught).toEqual([{ week: "2026-W47", who: "sunny" }]);
  expect(math.forecast).toMatchObject({ planner: 0.9, arithmetic: 0.5, paper: 0.8, closer: "planner" });
  const p1 = math.items.find(row => row.itemId === "p1")!;
  expect(p1).toMatchObject({ firstCheck: false, latestOwn: false, paper: true });
});

it("prints missing data as missing, never as zero", () => {
  const report = buildValueReport({ childId: "lab-child", cycles: [spellingCycle], events: [] });
  const text = renderValueReport(report);
  expect(text).toContain("Lab words");
  expect(text).toMatch(/First check: none recorded/);
  expect(text).toMatch(/Graded test: not recorded/);
  expect(text).toMatch(/Minutes and AI cost: not recorded/);
  expect(text).toMatch(/Who taught: not recorded/);
  expect(text).toMatch(/What this cannot show/);
});

it("filters by subject and date but never drops a bad week inside the range", () => {
  const report = buildValueReport({ childId: "lab-child", cycles: [mathCycle, spellingCycle], events, subject: "math", since: "2026-11-01" });
  expect(report.assignments.map(row => row.homeworkId)).toEqual(["hw-math-lab"]);
  expect(buildValueReport({ childId: "lab-child", cycles: [mathCycle, spellingCycle], events, since: "2026-11-15" }).assignments.map(row => row.homeworkId)).toEqual(["hw-math-lab"]);
  const text = renderValueReport(report);
  expect(text).toContain("First check: 1 of 3 right");
  expect(text).toContain("Not counted: 1 helped, 1 with unknown help, 1 with the answer shown, 1 retries");
  expect(text).toMatch(/Planner forecast 90%.*arithmetic 50%.*paper 80%/);
  expect(text).toMatch(/## Summary/);
});

it("reads only saved learning cycles from her folder and builds without a chart", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path");
  const { readCycles } = await import("../scripts/valueReport");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "value-report-"));
  try {
    const dir = path.join(root, "src/context/lab-child/homework/cycles");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "hw-math-lab.json"), JSON.stringify({ ...(mathCycle as object), schemaVersion: 2 }));
    fs.writeFileSync(path.join(dir, "old.json"), JSON.stringify({ homeworkId: "old", wordList: ["a"] }));
    fs.writeFileSync(path.join(dir, "broken.json"), "{");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cycles = readCycles("lab-child", root);
    expect(cycles.map(cycle => cycle.homeworkId)).toEqual(["hw-math-lab"]);
    expect(renderValueReport(buildValueReport({ childId: "lab-child", cycles, events: [] }))).toContain("Minutes and AI cost: not recorded");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
