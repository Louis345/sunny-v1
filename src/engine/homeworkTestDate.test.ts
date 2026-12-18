import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordAssignment } from "../chart/spelling/record";
import { projectTestSchedule } from "../chart/spelling/schedule";
import { setHomeworkTestDate } from "../profiles/homeworkTestDate";
import { schoolTestFacts } from "./schoolTestObjective";

// 2026-11-12 (owner): Reina has a math test Monday, but her math week (set up 11/10) had no test date, so the Planner
// read "School test date: not recorded." A date could only be set when the homework was first added. A parent now sets
// it on the existing week, every row that names that homework gets it, and the change is logged.
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

function reinaRoot() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-testdate-")); roots.push(rootDir);
  const dir = path.join(rootDir, "src/context/reina/homework"); fs.mkdirSync(dir, { recursive: true });
  const math = { homeworkId: "hw-math-1", weekOf: "2026-11-10", testDate: null, testDateSource: null };
  const spelling = { homeworkId: "hw-spelling-1", weekOf: "2026-11-10", testDate: null, testDateSource: null };
  fs.writeFileSync(path.join(dir, "current.json"), JSON.stringify({ version: 1, childId: "reina", selectedDomain: "math", current: math, activeByDomain: { spelling, math } }));
  return { rootDir, file: path.join(dir, "current.json") };
}

it("sets a parent's test date on every row for that homework, so the Planner reads it, and logs the change", () => {
  const { rootDir, file } = reinaRoot();
  setHomeworkTestDate("reina", "hw-math-1", "2026-11-16", "parent, 2026-11-12", { rootDir });
  const json = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const row of [json.current, json.activeByDomain.math]) expect(row).toMatchObject({ testDate: "2026-11-16", testDateSource: "human_confirmed", testDateConfirmed: true });
  expect(json.activeByDomain.spelling.testDate).toBeNull();
  const facts = schoolTestFacts({ waterfall: { current: json.current }, activeByDomain: json.activeByDomain }, "hw-math-1", new Date(2026, 10, 12));
  expect(facts).toMatchObject({ testDate: "2026-11-16", weekday: "Monday", daysLeft: 4 });
  expect(fs.readFileSync(path.join(rootDir, "src/context/reina/sunny_health/profile-changes.ndjson"), "utf8")).toContain('"testDate":{"from":null,"to":"2026-11-16"}');
});

it("refuses a bad date or a homework the child does not have, and changes nothing", () => {
  const { rootDir, file } = reinaRoot();
  const before = fs.readFileSync(file, "utf8");
  expect(() => setHomeworkTestDate("reina", "hw-math-1", "Monday", "parent", { rootDir })).toThrow("test_date_must_be_yyyy_mm_dd");
  expect(() => setHomeworkTestDate("reina", "hw-math-9", "2026-11-16", "parent", { rootDir })).toThrow("homework_not_found:hw-math-9");
  expect(() => setHomeworkTestDate("reina", "hw-math-1", "2026-11-16", " ", { rootDir })).toThrow("source_required");
  expect(fs.readFileSync(file, "utf8")).toBe(before);
});

// 2026-12-02 chart-clock audit: a child's 12/4 test date lived only in homework/current.json; her chart had no
// test_schedule.set, so the chart could not tell a lock made before the test from one made after it. Why the human
// caught it: Friday's tests are the first to score locked predictions. Why logs missed it: setting a date logged only
// the JSON change. Why the lab missed it: no test date test opened a chart. Synthetic child.
describe("a parent's test date reaches the chart", () => {
  function labRoot(withChartAssignment: boolean) {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-testdate-chart-")); roots.push(rootDir);
    const dir = path.join(rootDir, "src/context/lab-child/homework"); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "current.json"), JSON.stringify({ version: 1, childId: "lab-child", current: { homeworkId: "hw-words-1", testDate: null } }));
    vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "chart"));
    const db = openChart("lab-child");
    if (withChartAssignment) recordAssignment(db, { assignmentId: "hw-words-1", words: ["night"], testDate: null, sourcePhotoHash: "a".repeat(64) });
    return { rootDir, db };
  }
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("writes test_schedule.set for the week, once per date, and the chart projects it", () => {
    const { rootDir, db } = labRoot(true);
    try {
      expect(setHomeworkTestDate("lab-child", "hw-words-1", "2026-12-04", "parent, 2026-12-02", { rootDir, chart: db })).toEqual({ chart: "recorded" });
      expect(projectTestSchedule(exportEvents(db), "hw-words-1")).toMatchObject({ testDate: "2026-12-04" });
      expect(setHomeworkTestDate("lab-child", "hw-words-1", "2026-12-04", "parent, again", { rootDir, chart: db })).toEqual({ chart: "already" });
      expect(exportEvents(db).filter(e => e.type === "test_schedule.set")).toHaveLength(1);
      setHomeworkTestDate("lab-child", "hw-words-1", "2026-12-05", "parent moved it", { rootDir, chart: db });
      expect(projectTestSchedule(exportEvents(db), "hw-words-1")).toMatchObject({ testDate: "2026-12-05" });
    } finally { db.close(); }
  });

  it("opens the kiosk chart itself when none is passed", () => {
    const { rootDir, db } = labRoot(true);
    db.close();
    expect(setHomeworkTestDate("lab-child", "hw-words-1", "2026-12-04", "parent", { rootDir })).toEqual({ chart: "recorded" });
    const again = openChart("lab-child");
    try { expect(projectTestSchedule(exportEvents(again), "hw-words-1").testDate).toBe("2026-12-04"); } finally { again.close(); }
  });

  it("says plainly when the week is not in the chart (a math week), and still sets the date the Planner reads", () => {
    const { rootDir, db } = labRoot(false);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(setHomeworkTestDate("lab-child", "hw-words-1", "2026-12-04", "parent", { rootDir, chart: db })).toEqual({ chart: "skipped" });
      expect(log.mock.calls.some(call => String(call[0]).includes("[homework-test-date] [chart] [skipped]") && String(call[0]).includes("assignment_not_in_chart"))).toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(rootDir, "src/context/lab-child/homework/current.json"), "utf8")).current.testDate).toBe("2026-12-04");
    } finally { db.close(); }
  });
});
