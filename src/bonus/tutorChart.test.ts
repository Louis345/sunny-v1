import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openChart } from "../chart/db";
import { exportEvents } from "../chart/exportEvents";
import { validatePayload } from "../chart/eventTypes";
import { appendBonusEvent } from "./bonusStore";
import { backfillTutorChart, tutorFacts } from "./tutorChart";

// INSPECT-01 step 2 (owner 2026-12-21, and 2026-12-02: "everything gets in the database"). The tutor's blind checks are
// the neutral test of whether she learned, but they lived only in the tutor's own folder: not in her chart, not in the
// nightly backup, and invisible to any report that asks whether a game helped. Why a human caught it: he asked how the
// tutor's results join to the games and nothing did. Why logs did not: each check logs `[bonus] [check] [graded]` and
// looks complete. Why the lab missed it: no invariant said a tutor result must reach her chart.
const CHILD = "lab-child";
const at = "2026-12-01T15:00:00.000Z";

describe("which chart rows a tutor event becomes", () => {
  it("a skill pick names the taught skill and the untaught comparison", () => {
    expect(tutorFacts({ at, type: "skills_picked", runId: "r1", taught: "division-facts", control: "rounding", why: "she guesses up by one", costUsd: 0.2, attempts: 1 }))
      .toEqual([{ type: "tutor.skills_picked", payload: { runId: "r1", taught: "division-facts", control: "rounding", why: "she guesses up by one" } }]);
  });

  it("a blind check keeps its skill, checkpoint and near and far scores", () => {
    // TUTOR-05: how many questions were read to her goes into the chart with the check.
    expect(tutorFacts({ at, type: "check_taken", skill: "rounding", checkpoint: "day0", right: 3, total: 10, nearRight: 2, farRight: 1, readAloud: 10 })[0].payload).toMatchObject({ readAloud: 10 });
    expect(tutorFacts({ at, type: "check_taken", skill: "rounding", checkpoint: "day7", right: 7, total: 10, nearRight: 5, farRight: 2 }))
      .toEqual([{ type: "tutor.check_taken", payload: { skill: "rounding", checkpoint: "day7", runId: "r1", kind: "blind", right: 7, total: 10, nearRight: 5, farRight: 2, outcome: null } }]);
  });

  it("a retention check carries how it settled, and a later run is read from the check's own name", () => {
    expect(tutorFacts({ at, type: "check_taken", skill: "rounding", checkpoint: "retain30@r2", right: 9, total: 10, nearRight: 6, farRight: 3, retention: "held", runId: "r2", round: 1 })[0].payload)
      .toMatchObject({ checkpoint: "retain30@r2", runId: "r2", kind: "retention", outcome: "held" });
  });

  it("a mastery test carries pass or not yet", () => {
    expect(tutorFacts({ at, type: "mastery_test_graded", runId: "r1", skill: "division-facts", loop: 2, outcome: "not-yet", checkpoint: "mastery-2", right: 6, total: 10, nearRight: 5, nearTotal: 6, farRight: 1, farTotal: 4, bets: [] }))
      .toEqual([{ type: "tutor.check_taken", payload: { skill: "division-facts", checkpoint: "mastery-2", runId: "r1", kind: "mastery", right: 6, total: 10, nearRight: 5, farRight: 1, outcome: "not-yet" } }]);
  });

  it("a practice answer is kept as practice, with the question and what she wrote", () => {
    expect(tutorFacts({ at, type: "practice_set_answer", provenance: "practice", source: "practice-set", runId: "r1", setId: "s3", itemId: "s3-4", skill: "division-facts", transfer: "near", prompt: "24 ÷ 6", response: "4", correct: true }))
      .toEqual([{ type: "tutor.practice_answer", payload: { runId: "r1", setId: "s3", itemId: "s3-4", skill: "division-facts", reviewId: null, transfer: "near", prompt: "24 ÷ 6", response: "4", correct: true } }]);
  });

  it("events that are not learning facts make no row, and every row passes the chart's own schema", () => {
    expect(tutorFacts({ at, type: "tutor_door_opened", homeworkLocked: true })).toEqual([]);
    expect(tutorFacts({ at, type: "prize_granted", prizeId: "p1" })).toEqual([]);
    for (const row of tutorFacts({ at, type: "check_taken", skill: "rounding", checkpoint: "day0", right: 4, total: 10, nearRight: 3, farRight: 1 })) expect(() => validatePayload(row.type, row.payload)).not.toThrow();
  });
});

describe("the tutor's record reaches her chart", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-chart-"));
    vi.stubEnv("SUNNY_CHART_DIR", path.join(root, "charts"));
    vi.stubEnv("SUNNY_CERTIFICATION_RUN_ID", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    openChart(CHILD).close();
  });
  afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });
  const rows = () => { const db = openChart(CHILD, { readonly: true }); try { return exportEvents(db).filter(row => row.type.startsWith("tutor.")); } finally { db.close(); } };

  it("mirrors each tutor event as it is saved, dated when it happened", () => {
    appendBonusEvent(CHILD, { type: "check_taken", skill: "rounding", checkpoint: "day0", right: 4, total: 10, nearRight: 3, farRight: 1 }, path.join(root, "context"));
    const written = rows();
    expect(written.map(row => [row.type, row.payload.skill, row.payload.right])).toEqual([["tutor.check_taken", "rounding", 4]]);
    expect(Date.parse(written[0].occurred_at)).toBeGreaterThan(0);
  });

  it("backfills her earlier tutor history once: a second run adds nothing", () => {
    const events = [
      { at, type: "skills_picked", runId: "r1", taught: "division-facts", control: "rounding", why: "her record" },
      { at, type: "check_taken", skill: "division-facts", checkpoint: "day0", right: 3, total: 10, nearRight: 3, farRight: 0 },
      { at, type: "tutor_door_opened", homeworkLocked: false },
    ];
    expect(backfillTutorChart(CHILD, events)).toBe(2);
    expect(backfillTutorChart(CHILD, events)).toBe(0);
    expect(rows().map(row => row.type)).toEqual(["tutor.skills_picked", "tutor.check_taken"]);
    expect(rows()[1].occurred_at).toBe(at);
  });

  it("never throws and never blocks the tutor when she has no chart", () => {
    expect(() => appendBonusEvent("lab-no-chart", { type: "check_taken", skill: "rounding", checkpoint: "day0", right: 4, total: 10, nearRight: 3, farRight: 1 }, path.join(root, "context"))).not.toThrow();
    expect(fs.existsSync(path.join(root, "context", "lab-no-chart", "bonus", "events.ndjson"))).toBe(true);
  });
});
