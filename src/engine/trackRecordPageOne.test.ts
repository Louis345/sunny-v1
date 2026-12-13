import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { openChart, type ChartDatabase } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { buildPlannerPacket } from "../chart/spelling/projections";
import { recordFact, recordPriors } from "../chart/spelling/record";
import { seedSpellingLab } from "../scripts/fixtures/spellingEvidenceFirst";
import { plainDraw } from "../scripts/fixtures/successorToolConversation";
import { openingOf, readDoorRequest } from "../scripts/fixtures/plannerDoorRequest";
import { runItemsIntake } from "../scripts/itemsIntake";
import { recordGradedTest } from "../scripts/recordGradedTest";
import { familyDay } from "../utils/familyCalendar";
import { cycleTrackRecordRows } from "./forecastTrackRecord";
import { getLearningCycle } from "./learningCycleRepository";
import { returnedWorkCalibrationId } from "./longitudinalLearning";
import * as runtime from "./learningCycleRuntime";
import type { ToolLoopRequest } from "./plannerToolLoop";
import type { SpellingGameClient } from "./spellingGameBuilder";
import * as trackRecordModule from "../chart/spelling/trackRecord";
import { FORECAST_TRACK_RECORD_BUDGET_CHARS, trackRecordSection as renderTrackRecord, type TrackRecordRow } from "../chart/spelling/trackRecord";
import { longHistoryCycle } from "../scripts/fixtures/longHistory";
import { OPENING_BUDGET_CHARS, tutorOpening } from "./tutorOpening";

// TRACK-01 (owner, 2026-12-13; ticket docs/tickets/session-2026-12-13/TRACK-01-track-record-on-page-one.md). On every
// scored school test was compared with its forecast one at a time, and no forecaster was shown the comparison.
// Why a human caught it: he put the forecasts beside the graded papers by hand. Why the logs did not: each forecast is
// scored alone (a ` 🎮 [school-forecast] [scored]` line, a bond row per word) and nothing ever lines the scores up as a
// series. Why the lab missed it: every forecast test checks one forecast against one test; none checks that the next
// forecaster is shown how the earlier ones did. Invariant: code computes, per child, subject and kind of forecast, the
// forecast-vs-actual series with signed error (forecast minus her score) by test, with the test's recorded conditions
// beside it, and puts a short plain summary on page one of every decision that makes a forecast. Facts only: no
// threshold hides a row, and no wording tells the forecaster how to adjust.
// All children, words, problems and numbers below are invented.

vi.setConfig({ testTimeout: 60_000 });
const roots: string[] = [];
afterAll(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

/** The page-one section TRACK-01 adds (its title is fixed by the ticket). */
const TRACK_RECORD_TITLE = /Your forecasts against her graded tests/;
/** The section's own lines: from its title to the next line that is not a "- " row. */
function trackRecordSection(opening: string): string[] {
  const lines = opening.split("\n");
  const start = lines.findIndex(line => TRACK_RECORD_TITLE.test(line));
  if (start < 0) return [];
  const rows: string[] = [lines[start]];
  for (const line of lines.slice(start + 1)) { if (!line.startsWith("- ")) break; rows.push(line); }
  return rows;
}
const ORDER_WORDS = /\b(should|must|adjust|raise|lower|increase|decrease|aim higher|be more)\b/i;

// ---------------------------------------------------------------------------------------------------------------
// Math, end to end on today's code: a forecast and a test plan locked at a board decision, the graded paper recorded
// through the upload path, then the next math homework's next-board opening.
// ---------------------------------------------------------------------------------------------------------------
const childId = "test-child";
const dayFromNow = (days: number) => familyDay(new Date(Date.now() + days * 86_400_000));
const parity = (id: string, problem: string, correct: "even" | "odd") => ({ id, problem, page_number: 1,
  answer: { kind: "choice", options: [{ id: "even", label: "Even" }, { id: "odd", label: "Odd" }], correct_option_id: correct } });
const prediction = { expected_correct_min: 0.4, expected_correct_max: 0.8, confidence: 0.5, why: "Invented lab prediction." };
const message = (turn: string, model: string, calls: Array<{ name: string; input: unknown }>) => ({ id: turn, type: "message", role: "assistant", model, stop_reason: "tool_use", stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 }, content: calls.map((call, index) => ({ type: "tool_use", id: `${turn}-${index}`, ...call })) }) as never;
const intakeSend = async (request: ToolLoopRequest, turn: number) => message(`intake-${turn}`, request.model, [
  { name: "record_items", input: { items: [parity("p1", "7 + 6. Is the sum even or odd?", "odd"), { id: "p2", problem: "15 - 8 =", page_number: 1, answer: { kind: "number", value: 7 } },
    parity("p3", "4 + 8. Is the sum even or odd?", "even")], source_notes: [] } },
  { name: "add_stop", input: { title: "Scout Camp", story: "A lab race", picture: "Lanterns", purpose: "See what she knows first", item_ids: ["p1", "p2"], check_first: true, prediction } },
  { name: "add_stop", input: { title: "River Run", story: "A lab raft", picture: "A raft", purpose: "Practice", item_ids: ["p3"], check_first: false, prediction } },
  { name: "finish_intake", input: { title: "Lab sums", theory: "Invented lab theory." } },
]);
const GAME = `<!doctype html><html><head><title>Game</title></head><body><p id="q"></p><input id="box"><script>
const items = window.GAME_PARAMS.itemBindings; let i = 0;
const open = () => { document.getElementById("q").textContent = items[i].display; window.openItem(items[i].itemId, "Camp " + (i + 1)); };
open();
document.getElementById("box").onchange = event => { window.fireAttemptEvent({ target: items[i].itemId, attemptedValue: event.target.value });
  i += 1; if (i < items.length) open(); else { window.reportStep("done", "All answered."); window.sendNodeComplete({ completed: true }); } };
function hint(id) { window.reportHint(id, "Count by twos"); }
</script></body></html>`;
const builder: SpellingGameClient = { messages: { stream: () => ({ finalMessage: async () => ({ content: [{ type: "text", text: GAME }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: "end_turn" }) as never }) } } as never;

/** The next-board Planner as a robot: one decision with a school forecast (50-80%), today's goal and a test plan. */
function forecastingRobot(plan: { testDate: string; days: string[] }) {
  const requests: any[] = [];
  const stream = vi.fn((request: any) => {
    requests.push(structuredClone(request));
    const conv = readDoorRequest(request);
    const send = (calls: Array<{ name: string; input: unknown }>) => message(`next-${requests.length}`, request.model, calls.map(call => conv.call(call.name, call.input)));
    const reply = () => {
      const looks = conv.lookFirst();
      if (looks.length) return message(`next-${requests.length}`, request.model, looks);
      const none = conv.properties("add_step")?.encounter ? { encounter: "none" } : {};
      if (conv.turn === 0) return send([
        { name: "decide", input: { status: "revised", reason: "Lab reason.", progression_action: "generate_support", preserve: [], change: ["Lab change."], test_next: ["p1 on her own"], next_evidence_required: ["p1 on her own"],
          prediction_evaluation_ids: conv.offered("decide", "prediction_evaluation_ids").slice(0, 1), revised_hypothesis: "",
          experiment: { trying: "A lab experiment.", why: "Lab why.", conclusion_on_last: "First experiment.", experience_bet: { plays_every_stop: 0.7, comes_back: 0.6, why: "Lab bet." } },
          school_test_forecast: { min: 0.5, max: 0.8, why: "Lab forecast." } } },
        { name: "set_daily_goal", input: { reps: 3, why: "Lab goal." } },
        { name: "set_test_plan", input: { test_date: plan.testDate, reps_to_pass: 5, test_score: { min: 0.6, max: 0.85 }, days: plan.days.map(day => ({ day, reps: 3, focus: "Lab focus." })) } },
        { name: "add_step", input: { built_in: "generated-game", problems: ["p1", "p3"], title: "Lab Raft", purpose: "Practice.", story: "A lab raft.", picture: "A raft", check_first: false, focus: "lab focus", ...none } },
        { name: "add_step", input: { built_in: "generated-game", problems: ["p1"], title: "Lab Check", purpose: "Check p1 on her own.", story: "A lab lantern.", picture: "A lantern", check_first: true, ...none } },
      ]);
      if (conv.results.some(row => row?.board_as_served)) return send([{ name: "finish_board", input: { title: "Lab River", endpoint_label: "Finish", single_path_reason: "One path." } }]);
      const ids = conv.results.filter(row => row?.step_id).map(row => row.step_id as string);
      return send([{ name: "set_order", input: { opening: ids, closing: [] } }, { name: "finish_board", input: { title: "Lab River", endpoint_label: "Finish", single_path_reason: "One path." } }]);
    };
    return { finalMessage: async () => reply() };
  });
  return { requests, client: { messages: { stream } } as never };
}

/** One math homework: intake, its first board played (p1 missed, p2 and p3 right, all on her own). */
async function playedMathHomework(rootDir: string, text: string, testDate: string) {
  const sourceFile = path.join(rootDir, `${text.length}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(sourceFile, text);
  const opts = { rootDir };
  const { homeworkId } = await runItemsIntake({ childId, sourceFile, rootDir, testDate }, { send: intakeSend, draw: plainDraw, gameClient: builder });
  const [check, practice] = getLearningCycle(childId, homeworkId, opts)!.nodes;
  runtime.recordCanonicalNodeCompletion({ childId, homeworkId, sessionId: "lab-1", nodeId: check!.nodeId, result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
    targetResults: [{ target: "p1", correct: false, attemptedValue: "even", screenAtOpen: "Camp 1. 7 + 6" }, { target: "p2", correct: true, attemptedValue: "7", screenAtOpen: "Camp 2. 15 - 8" }] as never } }, opts);
  runtime.recordCanonicalNodeCompletion({ childId, homeworkId, sessionId: "lab-1", nodeId: practice!.nodeId, result: { completed: true, accuracy: 1, timeSpent_ms: 1000,
    targetResults: [{ target: "p3", correct: true, attemptedValue: "even", screenAtOpen: "Camp 1. 4 + 8" }] as never } }, opts);
  return homeworkId;
}

type MathLab = { rootDir: string; first: string; second: string; scoredEvaluations: Array<{ predictedMetric: { min: number; max: number }; observedMetric: number | null }>; opening: string; logs: string[] };
let mathLab: Promise<MathLab> | undefined;
/** Built once for the math tests below (each step is real code; only the AI calls are recorded robots). */
function buildMathLab(): Promise<MathLab> { return mathLab ??= mathLabRun(); }
/** One run of the math lab; beforeSecondAdvance runs just before week 2's next-board question is asked. */
function mathLabRun(beforeSecondAdvance?: (rootDir: string) => void): Promise<MathLab> {
  return (async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-track-record-")); roots.push(rootDir);
    vi.stubEnv("SUNNY_CONTEXT_ROOT", path.join(rootDir, "src/context"));
    vi.stubEnv("ANTHROPIC_API_KEY", ""); vi.stubEnv("OPENAI_API_KEY", ""); vi.stubEnv("GROK_API_KEY", "");
    // Her chart, where the paper and its accommodations are recorded (the kiosk sets the same variable).
    vi.stubEnv("SUNNY_CHART_DIR", path.join(rootDir, "charts"));
    vi.stubGlobal("fetch", () => { throw Error("lab_forbids_network"); });
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined), logStart = log.mock.calls.length;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    seedSpellingLab(rootDir, ["lab"], "", childId);
    const testDate = dayFromNow(3);
    // Week 1: the Planner locks a forecast of 50-80% and a test plan of 5 reps, 60-85%.
    const first = await playedMathHomework(rootDir, "Lab sums week one\n1. 7 + 6. Is the sum even or odd?\n2. 15 - 8 = ___\n3. 4 + 8. Is the sum even or odd?\n", testDate);
    const robot = forecastingRobot({ testDate, days: [dayFromNow(1), dayFromNow(2)] });
    await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId: first, client: robot.client, draw: plainDraw }, { rootDir });
    // Her graded paper comes back 9 of 10, taken with an accommodation, recorded through the upload path (PR #72).
    const original = path.join(rootDir, "lab-paper.pdf"); fs.writeFileSync(original, "%PDF invented lab paper");
    recordGradedTest({ childId, originalFile: original, transcription: {
      document: { documentId: "doc-lab", kind: "graded_test", subject: "math", documentDate: testDate, author: "teacher", pages: 1 },
      test: { testId: "lab-quiz", assignmentId: null, homeworkIds: [first], subject: "math", title: "Lab quiz", testDate,
        score: { points: 9, max: 10, markedBy: "teacher" }, accommodations: ["test read aloud"],
        items: [{ n: "1", skill: "parity", prompt: "7 + 6. Is the sum even or odd?", points: 1, response: "odd", key: "odd", teacherMark: "right", help: [], ownWork: true }] } } as never },
      { chartDir: path.join(rootDir, "charts"), archiveDir: path.join(rootDir, "documents"), rootDir });
    const scoredEvaluations = (getLearningCycle(childId, first, { rootDir })!.predictionEvaluations ?? [])
      .filter(row => row.predictedMetric.min === 0.5 && row.predictedMetric.max === 0.8);
    // Week 2: a new math homework, first board played; its next board is the next forecast.
    const second = await playedMathHomework(rootDir, "Lab sums week two\n1. 7 + 6. Is the sum even or odd?\n2. 15 - 8 = ___\n3. 4 + 8. Is the sum even or odd?\nweek two\n", dayFromNow(10));
    const next = forecastingRobot({ testDate: dayFromNow(10), days: [dayFromNow(4)] });
    beforeSecondAdvance?.(rootDir);
    await runtime.advanceCanonicalCycleFromEvidence({ childId, homeworkId: second, client: next.client, draw: plainDraw }, { rootDir }).catch(() => undefined);
    return { rootDir, first, second, scoredEvaluations, opening: openingOf(next.requests[0]), logs: log.mock.calls.slice(logStart).map(call => String(call[0])) };
  })();
}

describe("TRACK-01: the canonical Planner sees its own track record on page one (math, end to end)", () => {
  it("a math graded test recorded through the upload path is scored, and the next homework's opening shows that scored forecast", async () => {
    const lab = await buildMathLab();
    // Already true on main (PR #72): the upload path scores the forecast against the teacher's printed score.
    expect(lab.scoredEvaluations).toHaveLength(1);
    expect(lab.scoredEvaluations[0].observedMetric).toBe(0.9);
    // The gap: the next forecaster's page one has no line about it.
    const section = trackRecordSection(lab.opening);
    expect(section.length, "no track-record section on the next-board opening").toBeGreaterThan(1);
    expect(section.some(line => line.includes(lab.first))).toBe(true);
  });

  it("the page-one line gives forecast, her score and the signed error (forecast minus score), with code's baseline beside it", async () => {
    const lab = await buildMathLab();
    const row = trackRecordSection(lab.opening).find(line => line.includes(lab.first)) ?? "";
    expect(row, "no row for the scored week").not.toBe("");
    expect(row).toMatch(/50-80%/);
    expect(row).toMatch(/\b90%/);
    // Midpoint 65% against 90%: -25 points (negative = the forecast was below her score).
    expect(row).toMatch(/-25\b/);
    expect(row).toMatch(/code baseline/);
    expect(trackRecordSection(lab.opening).join("\n")).not.toMatch(ORDER_WORDS);
  });

  it("the school test's recorded accommodations appear beside its score", async () => {
    const lab = await buildMathLab();
    const row = trackRecordSection(lab.opening).find(line => line.includes(lab.first)) ?? "";
    expect(row).toContain("test read aloud");
  });

  it("the scored test plan (reps to pass vs reached, score range vs her score) is on the same page", async () => {
    const lab = await buildMathLab();
    const section = trackRecordSection(lab.opening).join("\n");
    expect(section).toMatch(/test plan/i);
    expect(section).toMatch(/5 reps to pass/);
    expect(section).toMatch(/60-85%/);
  });
});

describe("TRACK-01 at implement: budget, frozen questions, the log", () => {
  it("logs once per decision: none before any graded test, included (with counts) after one", async () => {
    const lab = await buildMathLab();
    const lines = lab.logs.filter(line => line.includes("[forecast-track-record]"));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^ 🎮 \[forecast-track-record\] \[none\] child=test-child stage=\S+ subject=math rows=0 tests=0 chars=0$/);
    expect(lines[1]).toMatch(/^ 🎮 \[forecast-track-record\] \[included\] child=test-child stage=\S+ subject=math rows=2 tests=1 chars=\d+$/);
  });

  it("a question frozen before this change replays its saved prompt byte for byte, without the section", async () => {
    const lab = await buildMathLab();
    const rel = (fs.readdirSync(lab.rootDir, { recursive: true }) as string[]).map(String).find(name => name.endsWith("tools.question.json") && name.includes(lab.second))!;
    const saved = JSON.parse(fs.readFileSync(path.join(lab.rootDir, rel), "utf8")) as { prompt: string };
    const section = trackRecordSection(saved.prompt);
    expect(section.length).toBeGreaterThan(1);
    // The same question as it was frozen before TRACK-01: no forecast section.
    const before = saved.prompt.replace(`${section.join("\n")}\n`, "");
    const replay = await mathLabRun(rootDir => {
      const file = path.join(rootDir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ ...saved, prompt: before }));
    });
    expect(replay.second).toBe(lab.second);
    expect(replay.opening.startsWith(before)).toBe(true);
    expect(replay.opening).not.toMatch(TRACK_RECORD_TITLE);
    expect(replay.logs.some(line => line.startsWith(" 🎮 [forecast-track-record] [frozen-question] child=test-child"))).toBe(true);
  });

  it("with twelve graded tests the opening stays inside the REL-01 budget, and rows left out are counted", () => {
    const rows: TrackRecordRow[] = Array.from({ length: 12 }, (_, index) => (["school_test_forecast", "test_plan", "readiness_forecast"] as const).map(kind => ({
      subject: "spelling", kind, homeworkId: `hw-lab-${String(index).padStart(2, "0")}`, testDate: `2026-${String(1 + index).padStart(2, "0")}-15`,
      forecast: { min: 0.4, max: 0.6 }, lockedAt: `2026-${String(1 + index).padStart(2, "0")}-10T12:00:00.000Z`, locks: 4, score: 0.9, baseline: 0.5,
      accommodations: ["words read aloud twice", "a quiet room"], ...(kind === "test_plan" ? { plan: { repsToPass: 30, repsReached: 24 } } : {}) }))).flat();
    const section = renderTrackRecord(rows);
    expect(section.length).toBeLessThanOrEqual(FORECAST_TRACK_RECORD_BUDGET_CHARS);
    const shown = section.split("\n").filter(line => line.startsWith("- "));
    expect(shown.at(-1)).toContain("hw-lab-11");
    const left = Number(section.match(/\((\d+) older rows? not shown: look read_record forecast_track_record\)/)?.[1] ?? 0);
    expect(shown.length + left).toBe(rows.length);
    const page = (trackRecord?: string) => tutorOpening({ cycle: longHistoryCycle({ boards: 15, words: 60 }), now: new Date("2026-12-10T18:00:00Z"), childName: "Lab", subject: "spelling",
      goal: "The goal.", schoolTest: { line: "Test in 5 days.", daysLeft: 5 }, menu: ["generated-game"], allowedActions: ["generate_support"], child: {}, notes: [], lookSections: ["observations"], trackRecord });
    expect(page(section).length).toBeLessThanOrEqual(OPENING_BUDGET_CHARS);
    expect(page(section).length - page().length).toBeLessThanOrEqual(FORECAST_TRACK_RECORD_BUDGET_CHARS + 1);
    expect(section).not.toMatch(ORDER_WORDS);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Spelling: the scored readiness forecast (src/chart/spelling/originalForecast.ts) is asked with raw per-word rows only.
// ---------------------------------------------------------------------------------------------------------------
const words = ["lumo", "brisk", "tavel", "orrin"];
const at = "2026-10-03T12:00:00.000Z";
function spellingWeeks(db: ChartDatabase, weeks: number, school: (id: string) => Record<string, unknown> = () => ({}), beforeSchool?: (id: string, fact: (type: any, payload: any) => unknown) => void) {
  const fact = (type: any, payload: any, cites: string[] = []) => recordFact(db, type, payload, { occurred_at: at, cites });
  const answer = (assignmentId: string, word: string, instrument: string, sessionId: string) => {
    const p = fact("item.presented", { assignmentId, sessionId, itemId: `${sessionId}:${word}`, word, acceptedForms: [word], instrument, role: "measure", protocolVersion: 1, shown: { lettersVisible: false, hint: false, companionHelp: false } });
    return fact("response.observed", { assignmentId, sessionId, itemId: `${sessionId}:${word}`, attempt: 1, rawResponse: word, status: "answered", support: { audioReplays: 0, spellingShown: false, hint: false, companionHelp: false } }, [p.event_id]);
  };
  for (let week = 1; week <= weeks; week++) {
    const id = `lab-week${week}`;
    const a = fact("assignment.ingested", { assignmentId: id, words, testDate: "2026-10-09", sourcePhotoHash: String(week).repeat(64).slice(0, 64) });
    fact("words.tagged", { assignmentId: id, taxonomyVersion: 1, tags: words.map(word => ({ word, patterns: ["spelling.silent_letters"] })) }, [a.event_id]);
    recordPriors(db, words.map(word => ({ assignmentId: id, word, pCorrect: 0.4, expectedError: "lab", confidence: 0.5 })), { occurred_at: at, cites: [a.event_id] });
    words.forEach(word => answer(id, word, "discovery", id));
    const recall = words.map(word => answer(id, word, "recall_check", `${id}-recall`));
    // Each week the forecaster says 40% per word; she gets every word right on the paper: 40% vs 100%, -60 points.
    fact("readiness.forecast", { assignmentId: id, probabilities: words.map(word => ({ word, pCorrect: 0.4 })), uncertainty: "lab", missingEvidence: [], responseIds: recall.map(r => r.event_id) }, recall.map(r => r.event_id));
    beforeSchool?.(id, fact);
    fact("school_test.recorded", { assignmentId: id, testDate: "2026-10-09", photoHash: "b".repeat(64), results: words.map(word => ({ word, correct: true, writtenResponse: word })), ...school(id) });
  }
  const next = "lab-week-next";
  fact("assignment.ingested", { assignmentId: next, words, testDate: "2026-10-30", sourcePhotoHash: "c".repeat(64) });
  return next;
}
function withChart<T>(run: (db: ChartDatabase) => T): T {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-track-record-chart-")); roots.push(dir);
  const db = openChart("test-child", { chartDir: dir });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  try { return run(db); } finally { db.close(); }
}
const summaryOf = (packet: unknown) => String((packet as { trackRecord?: { summary?: unknown } }).trackRecord?.summary ?? "");

describe("TRACK-01: the spelling forecaster packet carries its own series", () => {
  it("the forecaster's packet has a plain summary with the signed error of every earlier scored forecast, oldest first", () => {
    withChart(db => {
      const next = spellingWeeks(db, 3);
      const packet = buildPlannerPacket(exportEvents(db), next);
      // Today the packet has only raw per-word rows (accuracy[].forecast.rows): the series is there in pieces, never lined up.
      expect((packet as Record<string, unknown>).trackRecord, "the packet has no trackRecord").toBeDefined();
      const summary = summaryOf(packet);
      expect(summary.match(/-60\b/g) ?? []).toHaveLength(3);
      expect(summary.indexOf("lab-week1")).toBeGreaterThanOrEqual(0);
      expect(summary.indexOf("lab-week1")).toBeLessThan(summary.indexOf("lab-week2"));
      expect(summary.indexOf("lab-week2")).toBeLessThan(summary.indexOf("lab-week3"));
      expect(summary).not.toMatch(ORDER_WORDS);
    });
  });

  it("a spelling school test can record its accommodations, and they appear beside its score in the summary", () => {
    withChart(db => {
      // Today school_test.recorded is a strict schema with no field for the test's conditions: this write is refused.
      const next = spellingWeeks(db, 1, () => ({ accommodations: ["words read aloud twice"] }));
      expect(summaryOf(buildPlannerPacket(exportEvents(db), next))).toContain("words read aloud twice");
    });
  });
});

// Review of the TRACK-01 PR (2026-12-13): the guards a reader would otherwise have to trust.
describe("TRACK-01 review: the spelling bond, coverage, the baseline and failures", () => {
  it("the Planner's per-word school forecasts count only school_test_correct locks, and a word with no lock is named as coverage, not dropped", () => {
    withChart(db => {
      const lock = (id: string, word: string, chance: number, modelId: string, metric = "school_test_correct", day = "2026-10-05") => ({ assignmentId: id, predictionId: `${id}:${word}:${modelId}:${metric}:${day}`, word, metric,
        expected: { min: chance, max: chance }, confidence: null, predictedErrors: [], rationale: null, horizon: null, modelId, lockedAt: `${day}T12:00:00.000Z` });
      const next = spellingWeeks(db, 1, () => ({}), (id, fact) => {
        // Three of four words forecast by the Planner (two locks on "lumo"), code's baseline on the same three, and a
        // recall prediction of another metric that must not be read as a school forecast.
        for (const [word, chance] of [["lumo", 0.2], ["brisk", 0.5], ["tavel", 0.5]] as const) {
          fact("prediction.locked", lock(id, word, chance, "claude-lab"));
          fact("prediction.locked", lock(id, word, 0.5, "code-baseline-v1"));
        }
        fact("prediction.locked", lock(id, "lumo", 0.5, "claude-lab", "school_test_correct", "2026-10-06"));
        fact("prediction.locked", lock(id, "orrin", 0.99, "claude-lab", "unassisted_recall_accuracy"));
      });
      const summary = summaryOf(buildPlannerPacket(exportEvents(db), next));
      const row = summary.split("\n").find(line => line.includes("your school_test_forecast")) ?? "";
      expect(row, summary).toContain("forecast 50%");
      expect(row).toContain("her score on the 3 of 4 tested words it covered 100%");
      expect(row).toContain("error -50 pts");
      expect(row).toContain("code baseline 50%, error -50 pts");
      expect(row).toContain("latest lock 2026-10-06");
      expect(row).toContain("2 locks in all");
    });
  });

  it("a spelling test plan shows no whole-test baseline made from one word's chance", () => {
    const cycle = { childId: "test-child", homeworkId: "hw-lab-spelling", domain: "spelling", observations: [],
      evidenceSources: [{ sourceId: "graded:lab", type: "graded_work", fileFingerprint: "f".repeat(64), sourceFile: "lab.pdf", provenance: "caregiver", capturedAt: "2026-10-10T00:00:00.000Z", testDate: "2026-10-09",
        assignmentLink: { homeworkId: "hw-lab-spelling", method: "explicit_selection", confidence: 1, confirmedBy: "caregiver" }, status: "confirmed" }],
      calibrations: [{ calibrationId: returnedWorkCalibrationId("graded:lab", "hw-lab-spelling"), gradedAt: "2026-10-09T12:00:00.000Z", score: 1, status: "inconclusive", gradedItems: [] }],
      schoolForecasts: [{ predictionId: "b1", modelId: "code-baseline-v1", constructId: "spelling:lumo", expectedMetric: { key: "school_test_correct", min: 0.25, max: 0.25 }, createdAt: "2026-10-05T12:00:00.000Z", lockedAt: "2026-10-05T12:00:00.000Z" }],
      testPlans: [{ planId: "p1", stage: "next-board", lockedAt: "2026-10-05T12:00:00.000Z", why: "lab", testDate: "2026-10-09", repsToPass: 8, testScore: { min: 0.6, max: 0.8 }, days: [] }] } as never;
    const plan = cycleTrackRecordRows(cycle).find(row => row.kind === "test_plan");
    expect(plan).toBeDefined();
    expect(plan!.baseline).toBeNull();
  });

  it("the spelling forecaster's packet says its track record is unavailable instead of failing the stage", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = new Proxy([], { get: (target, key) => key === "filter" || key === Symbol.iterator ? () => { throw new Error("lab reader broke"); } : Reflect.get(target, key) }) as never;
    const { packetTrackRecord } = trackRecordModule;
    expect(packetTrackRecord(broken)).toEqual({ rows: [], summary: "Track record unavailable: lab reader broke" });
    expect(error.mock.calls.map(call => String(call[0]))).toContain(" 🎮 [forecast-track-record] [packet] [failed] reason=lab reader broke");
  });

  it("every row is one look away: read_record forecast_track_record in the frozen next-board question", async () => {
    const lab = await buildMathLab();
    const rel = (fs.readdirSync(lab.rootDir, { recursive: true }) as string[]).map(String).find(name => name.endsWith("tools.question.json") && name.includes(lab.second))!;
    const record = (JSON.parse(fs.readFileSync(path.join(lab.rootDir, rel), "utf8")) as { facts: { record: Record<string, unknown> } }).facts.record;
    expect((record.forecast_track_record as TrackRecordRow[]).map(row => [row.homeworkId, row.kind])).toEqual([[lab.first, "school_test_forecast"], [lab.first, "test_plan"]]);
  });
});

