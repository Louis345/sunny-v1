# TRACK-02: Graded math papers reach the Planner's forecast track record

Owner, 2026-12-15. Follows TRACK-01 (the track record on page one). Tests first (AGENTS.md Law 1): the red tests are in
`src/engine/mathPapersReachTrackRecord.test.ts`. The owner approved the fix before this ticket was written; the work ran
red then green in one pass (autonomous milestone mode).

Base: `origin/main` at `b311d4cc` (after #104). Every `file:line` below is on that commit.

## User story
As a parent, I want Sunny's guesses to get closer to what is actually happening. Its math guesses are never checked
against her graded papers, so it cannot learn that they run low.

## What the owner saw
Two independent reviews of the records found two graded math papers, 39 whole-test forecasts locked earlier in their
homework cycles, and 0 matching `predictionEvaluations`. The Planner's page one (TRACK-01) therefore shows no math row,
while the value report (`npm run sunny:report:value`) shows a forecast beside each of those papers. On the historical
papers the forecasts were below the paper (the figure is kept out of this public repo; the command below recomputes it).

## What the code does today
Three places decide which whole-test forecasts a graded paper judges, with two different rules:

| Where | Rule | Effect |
|---|---|---|
| `evaluateSchoolTestForecasts`, `src/engine/longitudinalLearning.ts:175-178` | `lockedAt >= Date.parse(testDate + "T00:00:00Z")` drops the lock: **UTC midnight** | A lock made on the family's evening before the test (after 19:00 in New York) has a UTC time on the test day and is dropped as a test-day lock. Nothing logs the drop. |
| `cycleTrackRecordRows`, `src/engine/forecastTrackRecord.ts:36` | `familyDay(lockedAt) < testDate`: **family day, strictly before** | Correct clock. |
| `forecastOf`, `src/engine/valueReport.ts:60-61` | `day(lockedAt) <= testDate`: family day, **test day included** | Counts a lock made on the test day itself, which the other two never count. |

Spelling's bond already uses the family day (`src/chart/spelling/predictionBond.ts:22-31`, `familyDay` from
`src/utils/familyCalendar.ts:17-23`).

Which papers are judged also differs:
- The scorer runs only when a paper is filed into its homework cycle as graded work: `recordConfirmedReturnedWork`
  (`longitudinalLearning.ts:236-283`, scoring at `:256-260`), reached from `fileIntoCycle`
  (`src/scripts/recordGradedTest.ts:76-100`) only for the weeks a transcription lists in `homeworkIds` (`:64`).
- The track record reads only cycles' `graded_work` sources and their calibrations (`forecastTrackRecord.ts:28-44`).
  The chart half (`src/chart/spelling/trackRecord.ts:70, 88-97`) reads spelling `school_test.recorded` rows only.
- The two historical papers were recorded before linked filing existed (#72), so their cycles have no `graded_work`
  source: neither the scorer nor the track record ever sees them.
- The value report joins the chart's `graded_test.recorded` row to the cycle by `assignmentId`
  (`valueReport.ts:103-112, 156-157`), so it shows those papers, with its own date rule.

## The fix (refinement only)
1. **One rule, one place:** `lockedBeforeTestDay(forecast, testDate)` in `src/engine/schoolForecast.ts`: a lock counts
   when its family day is before the test's family day. Used by the scorer, the track record and the value report. A
   lock on the family's test day is never counted (unchanged for the scorer and track record; the value report stops
   counting it). The scorer logs how many locks it left out and why.
2. **Refile through the existing path:** `recordGradedTest.ts --refile` reads the child's chart, and for every graded
   math paper whose row names its homework (`assignmentId`), or one paper named with `--test=<id> --homework=<id>`,
   rebuilds the transcription from the chart rows and calls the same `fileIntoCycle`. Dry run by default (logs
   `would-file`); `--apply` writes. A paper already in the week's cycle (same file fingerprint) is skipped, so a second
   run, or a later normal recording of the same paper, never counts it twice. Concepts for ready-on-paper calls are not
   in the chart, so refiled items carry none (as before for unconfirmed concepts).
3. No new pipeline, module, model call or fallback. No prompt changes: code reports the record, the Planner decides.

## Out of scope
- Prompt wording about math forecasts; any correction factor; any cap.
- Scoring the Planner's per-concept ready-on-paper calls on refiled papers (needs a person to confirm concepts again).
- Spelling's bond (already on the family clock).
- Refiling on the kiosk: a separate owner-approved step after deploy.

## Success by 2027-01-14 (written before any code)
- **(a)** Every graded math paper recorded in the trial window has its eligible forecasts scored: unscored share 0%.
  Baseline: 2 of 2 historical papers and 39 of 39 forecasts unscored.
- **(b)** The Planner's math track record lists every graded math paper.
- **(c)** No paper is counted twice (one `graded_work` source per paper per cycle), and no lock from the family's test
  day is scored.
- **(d)** Report the math forecast miss (signed error, forecast minus score) on papers scored in the window beside the
  backfilled baseline (the mean miss on the two historical papers once refiled, recomputed by the command below). Report only; no trend claimed from fewer than 4
  papers.
- **(e)** Report math practice planned per board before vs after, as an observation only (the Planner's choice).

## Failure
Any graded math paper in the window unscored, any double count, any test-day lock scored, or the Planner's track record
and the value report disagree on which forecasts count.

## Review
2027-01-14: the owner keeps, extends or removes.

Commands (read-only, from a restored records backup; `ROOT` holds `src/context/<child>/homework/cycles`, `CHARTS` holds
the chart files; replace `<child>`):

```sh
export SUNNY_FAMILY_TIME_ZONE=America/New_York ROOT=<backup root> CHARTS=<backup charts dir> CHILD=<child>
# (a)-(d): per graded math paper: filed into its cycle?, forecasts locked before its family day, how many scored,
# test-day locks scored (must be 0), graded_work sources per paper (must be 1), in the track record, signed error, and
# whether the value report agrees. Run from a checkout of this branch or later.
SUNNY_CHART_DIR=$CHARTS npx tsx -e '
import { openChart } from "./src/chart/db"; import { exportEvents } from "./src/chart/exportEvents";
import { orderedFacts } from "./src/chart/spelling/projections"; import { readCanonicalCycles } from "./src/engine/longitudinalLearning";
import { forecastTrackRecordRows } from "./src/engine/forecastTrackRecord"; import { lockedBeforeTestDay } from "./src/engine/schoolForecast";
import { signedError } from "./src/chart/spelling/trackRecord"; import { buildValueReport } from "./src/engine/valueReport";
const child = process.env.CHILD!, db = openChart(child, { readonly: true }); const events = orderedFacts(exportEvents(db)); db.sql.close();
const cycles = readCanonicalCycles(child, process.env.ROOT).filter(c => c.domain === "math");
const rows = forecastTrackRecordRows({ subject: "math", cycles, events }).filter(r => r.kind === "school_test_forecast");
for (const test of events.filter(e => e.type === "graded_test.recorded" && e.payload.subject === "math")) {
  const p = test.payload as any, cycle = cycles.find(c => c.homeworkId === p.assignmentId);
  const locks = (cycle?.schoolForecasts ?? []).filter(f => f.expectedMetric.key === "school_test_percent");
  const eligible = locks.filter(f => lockedBeforeTestDay(f, p.testDate)), ids = new Set((cycle?.predictionEvaluations ?? []).map(e => e.predictionId));
  const sources = (cycle?.evidenceSources ?? []).filter(s => s.type === "graded_work" && s.testDate === p.testDate).length;
  const row = rows.find(r => r.homeworkId === p.assignmentId && r.testDate === p.testDate);
  const value = cycle && buildValueReport({ childId: child, cycles: [cycle], events }).assignments[0].forecast;
  console.log(JSON.stringify({ test: p.testId, homework: p.assignmentId, recorded: test.recorded_at.slice(0, 10), filedSources: sources,
    eligible: eligible.length, scored: eligible.filter(f => ids.has(f.predictionId)).length,
    testDayLocksScored: locks.filter(f => !lockedBeforeTestDay(f, p.testDate) && ids.has(f.predictionId)).length,
    inTrackRecord: Boolean(row), signedErrorPts: row ? signedError(row.forecast, row.score) : null,
    // Agreement: valueReportPlanner must equal trackRecordMid (the middle of the track record forecast).
    trackRecordMid: row ? Math.round((row.forecast.min + row.forecast.max) / 2 * 1000) / 1000 : null, valueReportPlanner: value?.planner ?? null }));
}'
# (e): math items planned per published board, by publish date (compare boards before and after the merge date).
npx tsx -e '
import { readCanonicalCycles } from "./src/engine/longitudinalLearning";
for (const c of readCanonicalCycles(process.env.CHILD!, process.env.ROOT).filter(c => c.domain === "math"))
  for (const b of c.boards ?? []) if (b.publishedAt) console.log(b.publishedAt.slice(0, 10), c.homeworkId, b.boardId,
    b.nodeIds.reduce((n, id) => n + Object.keys(c.nodes.find(x => x.nodeId === id)?.evidenceContract?.itemContracts ?? {}).length, 0));'
```

## Done criteria (acceptance)
All in `src/engine/mathPapersReachTrackRecord.test.ts`. Invented fixtures only ("lab-child", invented numbers).

| # | Criterion | Test |
|---|---|---|
| 1 | A forecast locked on the family's evening before the test is scored; a lock on the family's test day is not | `a forecast locked on the family's evening before the test is scored; one locked on the family's test day is not` |
| 2 | A graded math paper filed through the existing path is scored and appears in the Planner's track record with the evening-before lock | `a graded math paper filed through the existing path appears scored in the Planner's track record` |
| 3 | A paper recorded before linked filing is refiled from the chart: dry run changes nothing, apply files it once, a second apply and a later normal recording do not count it again | `a paper recorded before linked filing is refiled from her chart once: dry run by default, never counted twice` |
| 4 | The value report and the track record count the same forecasts | `the value report and the track record count the same forecasts` |
