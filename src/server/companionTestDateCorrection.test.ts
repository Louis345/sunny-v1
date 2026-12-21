import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { recordAssignment } from "../chart/spelling/record";
import { projectTestSchedule } from "../chart/spelling/schedule";
import { isAssumedTestDate, setHomeworkTestDate } from "../profiles/homeworkTestDate";
import { MAX_TEST_DATE_CALLS, assumedTestDateFacts, correctTestDateFromChild } from "./companionTestDateCorrection";
import { noteForCompanion, type CompanionPlace } from "./companionCoreTools";

// A test date nobody gave (the intake assumed it) is a guess. On the hallway of subject doors her companion is told it
// is a guess, and when the child gives the real date one tool records it as the child's own correction. Each child's
// dates are her own, and a parent's later change still wins. Synthetic children and dates throughout.
// Her chart's homework lanes are her own homework/current.json; the rest of a chart is not needed here.
vi.mock("../profiles/childChart", () => ({ getChildChart: (childId: string, opts: { rootDir: string }) => ({ childId,
  homework: { activeByDomain: JSON.parse(fs.readFileSync(path.join(opts.rootDir, "src/context", childId, "homework/current.json"), "utf8")).activeByDomain } }) }));

const NOW = new Date("2027-03-01T15:00:00Z"), TODAY = "2027-03-01";
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const assumed = { testDate: "2027-03-05", testDateSource: "inferred_next_friday", testDateConfirmed: false };
function lanesFor(rootDir: string, childId: string, extra: Record<string, unknown> = {}) {
  const dir = path.join(rootDir, "src/context", childId, "homework"); fs.mkdirSync(dir, { recursive: true });
  const spelling = { homeworkId: `hw-words-${childId}`, weekOf: "2027-03-01", wordList: [], ...assumed, ...extra };
  const math = { homeworkId: `hw-math-${childId}`, weekOf: "2027-03-01", wordList: [], testDate: "2027-03-10", testDateSource: "human_confirmed", testDateConfirmed: true };
  const file = path.join(dir, "current.json");
  fs.writeFileSync(file, JSON.stringify({ version: 1, childId, selectedDomain: "spelling", current: spelling, activeByDomain: { spelling, math } }));
  return { file, read: () => JSON.parse(fs.readFileSync(file, "utf8")) };
}
function lab() {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-child-testdate-")); roots.push(rootDir);
  vi.spyOn(console, "log").mockImplementation(() => {});
  return { rootDir, child: lanesFor(rootDir, "lab-child"), sibling: lanesFor(rootDir, "lab-sibling") };
}
const call = (rootDir: string, over: Record<string, unknown> = {}) => correctTestDateFromChild({ childId: "lab-child", subject: "spelling", date: "2027-03-04",
  screen: "hallway", calls: { count: 0 }, persist: true, rootDir, now: NOW, ...over } as Parameters<typeof correctTestDateFromChild>[0]);

describe("the fact her companion is given", () => {
  const lanes = (row: Record<string, unknown>) => ({ spelling: { homeworkId: "hw-1", ...row } });
  it("names the subject and the date, and says it is a guess, only while the date is assumed and the test is ahead", () => {
    const text = assumedTestDateFacts(lanes(assumed), TODAY);
    expect(text).toContain("spelling");
    expect(text).toContain("2027-03-05");
    expect(text).toMatch(/assumed/);
    expect(assumedTestDateFacts(lanes({ ...assumed, testDate: "2027-02-26" }), TODAY)).toBe("");
    expect(assumedTestDateFacts(lanes({ testDate: "2027-03-05", testDateSource: "human_confirmed", testDateConfirmed: true }), TODAY)).toBe("");
    expect(assumedTestDateFacts(lanes({ testDate: "2027-03-05", testDateSource: "extracted", testDateConfirmed: false }), TODAY)).toBe("");
    expect(assumedTestDateFacts(lanes({ testDate: "2027-03-05", testDateSource: "child_corrected", testDateConfirmed: true }), TODAY)).toBe("");
    expect(assumedTestDateFacts(lanes({ testDate: null }), TODAY)).toBe("");
    expect(assumedTestDateFacts(undefined, TODAY)).toBe("");
  });
  it("gives facts, never words to say", () => {
    expect(assumedTestDateFacts(lanes(assumed), TODAY)).not.toMatch(/\bsay\b|tell her|ask her:/i);
  });
  it("an assumed date is any inferred, unconfirmed one (math intake marks its guess the same way)", () => {
    expect(isAssumedTestDate({ testDate: "2027-03-05", testDateSource: "inferred_next_friday", testDateConfirmed: false })).toBe(true);
    expect(isAssumedTestDate({ testDate: "2027-03-05", testDateSource: "inferred_next_friday", testDateConfirmed: true })).toBe(false);
    expect(isAssumedTestDate({ testDate: "2027-03-05" })).toBe(false);
    expect(isAssumedTestDate(null)).toBe(false);
  });
});

describe("recording the date the child gives", () => {
  it("writes her date to her lane marked as hers, and logs the call", () => {
    const { rootDir, child } = lab();
    expect(call(rootDir)).toEqual({ saved: true, subject: "spelling", testDate: "2027-03-04", previous: "2027-03-05" });
    const json = child.read();
    for (const row of [json.current, json.activeByDomain.spelling]) expect(row).toMatchObject({ testDate: "2027-03-04", testDateSource: "child_corrected", testDateConfirmed: true });
    expect(json.activeByDomain.math.testDate).toBe("2027-03-10");
    expect(fs.readFileSync(path.join(rootDir, "src/context/lab-child/sunny_health/profile-changes.ndjson"), "utf8")).toContain('"source":"child_correction_via_companion"');
    expect(vi.mocked(console.log).mock.calls.some(row => String(row[0]).includes(" 🎮 [companion] [test-date] [saved] child=lab-child subject=spelling"))).toBe(true);
    expect(assumedTestDateFacts(json.activeByDomain, TODAY)).toBe("");
  });

  it("leaves a sibling's lanes untouched", () => {
    const { rootDir, sibling } = lab();
    const before = fs.readFileSync(sibling.file, "utf8");
    expect(call(rootDir).saved).toBe(true);
    expect(fs.readFileSync(sibling.file, "utf8")).toBe(before);
    expect(fs.existsSync(path.join(rootDir, "src/context/lab-sibling/sunny_health"))).toBe(false);
  });

  it("refuses a past, same-day, far-off or malformed date, an unknown subject, and a subject with no open homework", () => {
    const { rootDir, child } = lab();
    const before = fs.readFileSync(child.file, "utf8");
    expect(call(rootDir, { date: "2027-02-27" })).toEqual({ saved: false, reason: "date_not_after_today" });
    expect(call(rootDir, { date: TODAY })).toEqual({ saved: false, reason: "date_not_after_today" });
    expect(call(rootDir, { date: "2027-05-15" })).toEqual({ saved: false, reason: "date_more_than_60_days_away" });
    expect(call(rootDir, { date: "next Friday" })).toEqual({ saved: false, reason: "date_must_be_yyyy_mm_dd" });
    expect(call(rootDir, { subject: "history" })).toEqual({ saved: false, reason: "unknown_subject" });
    expect(call(rootDir, { subject: "science" })).toEqual({ saved: false, reason: "no_open_homework_for_subject" });
    expect(fs.readFileSync(child.file, "utf8")).toBe(before);
  });

  it("refuses a date a parent gave, and refuses away from the hallway, in quiet moments and in a preview run", () => {
    const { rootDir, child } = lab();
    const before = fs.readFileSync(child.file, "utf8");
    expect(call(rootDir, { subject: "math", date: "2027-03-12" })).toEqual({ saved: false, reason: "date_was_given_not_assumed" });
    expect(call(rootDir, { screen: "activity" })).toEqual({ saved: false, reason: "only_on_the_hallway" });
    expect(call(rootDir, { screen: "tutor" })).toEqual({ saved: false, reason: "only_on_the_hallway" });
    expect(call(rootDir, { quiet: "tutor_quiet" })).toEqual({ saved: false, reason: "tutor_quiet" });
    expect(call(rootDir, { persist: false })).toEqual({ saved: false, reason: "preview_run" });
    expect(fs.readFileSync(child.file, "utf8")).toBe(before);
  });

  it("counts every call, accepted or refused, and refuses the fourth of a session without writing", () => {
    const { rootDir, child } = lab();
    const calls = { count: 0 };
    expect(MAX_TEST_DATE_CALLS).toBe(3);
    expect(call(rootDir, { calls, date: "2027-03-04" }).saved).toBe(true);
    expect(call(rootDir, { calls, date: "2027-02-01" }).saved).toBe(false);
    expect(call(rootDir, { calls, date: "2027-03-03" }).saved).toBe(true);
    expect(calls.count).toBe(3);
    expect(call(rootDir, { calls, date: "2027-03-02" })).toEqual({ saved: false, reason: "session_limit_reached" });
    expect(calls.count).toBe(4);
    expect(child.read().activeByDomain.spelling.testDate).toBe("2027-03-03");
  });

  it("a parent's later change overrides the child's", () => {
    const { rootDir, child } = lab();
    expect(call(rootDir).saved).toBe(true);
    setHomeworkTestDate("lab-child", "hw-words-lab-child", "2027-03-08", "parent", { rootDir });
    expect(child.read().activeByDomain.spelling).toMatchObject({ testDate: "2027-03-08", testDateSource: "human_confirmed", testDateConfirmed: true });
    expect(call(rootDir, { date: "2027-03-09" })).toEqual({ saved: false, reason: "date_was_given_not_assumed" });
  });

  it("records the chart fact as the child's, and a parent's later fact is the one the chart projects", () => {
    const { rootDir } = lab();
    vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "chart"));
    const db = openChart("lab-child");
    try {
      recordAssignment(db, { assignmentId: "hw-words-lab-child", words: ["night"], testDate: null, sourcePhotoHash: "a".repeat(64) });
      expect(call(rootDir, { chart: db }).saved).toBe(true);
      const fact = exportEvents(db).filter(event => event.type === "test_schedule.set");
      expect(fact).toHaveLength(1);
      expect(fact[0]).toMatchObject({ actor: "child", payload: { kind: "assignment", assignmentId: "hw-words-lab-child", testDate: "2027-03-04" } });
      expect(projectTestSchedule(exportEvents(db), "hw-words-lab-child").testDate).toBe("2027-03-04");
      setHomeworkTestDate("lab-child", "hw-words-lab-child", "2027-03-08", "parent", { rootDir, chart: db });
      const after = exportEvents(db).filter(event => event.type === "test_schedule.set");
      expect(after.at(-1)).toMatchObject({ actor: "parent", payload: { testDate: "2027-03-08" } });
      expect(projectTestSchedule(exportEvents(db), "hw-words-lab-child").testDate).toBe("2027-03-08");
    } finally { db.close(); }
  });
});

describe("the companion's note tool carries it", () => {
  const place = (rootDir: string, over: Partial<CompanionPlace> = {}): CompanionPlace => ({ childId: "lab-child", companionId: "elli", surface: "board", screen: "hallway",
    heardBy: "room_mic", persist: true, rootDir, testDateCalls: { count: 0 }, ...over });
  const note = { kind: "test_date_she_gave", text: "she gave the real day", subject: "spelling", date: "2027-03-04" };

  it("saves through note on the hallway and returns the facts", () => {
    const { rootDir, child } = lab();
    expect(noteForCompanion(place(rootDir), note, NOW)).toEqual({ saved: true, kind: "test_date_she_gave", subject: "spelling", testDate: "2027-03-04", previous: "2027-03-05" });
    expect(child.read().activeByDomain.spelling.testDateSource).toBe("child_corrected");
  });

  it("is refused with a reason on a call, in an activity, in a check and in tutor mode", () => {
    const { rootDir, child } = lab();
    const before = fs.readFileSync(child.file, "utf8");
    expect(noteForCompanion(place(rootDir, { surface: "call", screen: "video_call", heardBy: "call", testDateCalls: undefined }), note, NOW)).toMatchObject({ saved: false, reason: "only_on_the_hallway" });
    expect(noteForCompanion(place(rootDir, { screen: "activity" }), note, NOW)).toMatchObject({ saved: false, reason: "only_on_the_hallway" });
    expect(noteForCompanion(place(rootDir, { quiet: "check_open" }), note, NOW)).toMatchObject({ saved: false, reason: "check_open" });
    expect(noteForCompanion(place(rootDir, { quiet: "tutor_quiet" }), note, NOW)).toMatchObject({ saved: false, reason: "tutor_quiet" });
    expect(fs.readFileSync(child.file, "utf8")).toBe(before);
  });
});
