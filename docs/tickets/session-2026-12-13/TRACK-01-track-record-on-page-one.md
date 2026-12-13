# TRACK-01: The forecaster sees its own track record on page one

Owner, 2026-12-13. Follows LOOP-01 (investigation) and REPS-01 points 4-6. Tests first (AGENTS.md Law 1): the red tests are in
`src/engine/trackRecordPageOne.test.ts`. The owner said "implement" on 2026-12-13 (see "Decision and what was built").

Base: `origin/main` at `584907a7` (after #103, #72, #81). Every `file:line` below is on that commit.

## User story
As a parent, I want each forecast to see how its past forecasts compared with her real results, so forecasts get closer
over time.

## What happens today
Each forecast of a school test is scored alone. No forecaster is ever shown its own error as a series, so a pattern in
that error (always too low, always too high) is invisible to the one making the next forecast.

| Forecast | Made by | Scored where | What the next forecaster of that kind sees |
|---|---|---|---|
| `readiness.forecast` (spelling, per word, once per list) | Spelling-department Planner, stage `forecast`, requested when the first spelling board completes (`src/server/routes.ts:1145-1146`); made once, never remade (`src/chart/spelling/originalForecast.ts:32`), refused after the result (`:33`) | `evaluateForecast` (`src/chart/spelling/projections.ts:73-83`), per word: pCorrect, actual, error (pCorrect minus actual), Brier | Raw per-word rows in `packet.accuracy` (`projections.ts:92-100`, built at `originalForecast.ts:40`). No series, no summary. The canonical Planner never reads this forecast. |
| `school_test_forecast` at every board decision (spelling: chance per word; math: score range) | Canonical Planner, `decide` (`src/engine/spellingSuccessorTools.ts:270-275`); locked beside `code-baseline-v1` (`src/engine/schoolForecast.ts:10,39-66`) | Spelling: bonded per word into `prediction.scored` (`src/chart/spelling/predictionBond.ts:18-50`; locks copied to the chart for spelling only, `src/engine/predictionBond.ts:89-90,145`). Math: `evaluateSchoolTestForecasts` (`src/engine/longitudinalLearning.ts:171-198`), called from `recordConfirmedReturnedWork` (`:255-260`), which is reached from the upload script (`src/scripts/uploadGradedHomework.ts:415`) and, since #72, from `recordGradedTest.ts` when the paper names its homework (`src/scripts/recordGradedTest.ts:64,76-101`) | Spelling: per-word bond lines behind `read_past_weeks week <id>` (`src/engine/pastWeeks.ts:148,233`). Math: raw rows behind `read_record prediction_evaluations` / `school_forecasts` (`src/engine/learningCycleRuntime.ts:1149-1151`) and a count line "N evaluated, M inside" in a week view (`pastWeeks.ts:231`). Page one (`src/engine/tutorOpening.ts:106-132`) has no forecast line; `pastWeeksLine` (`pastWeeks.ts:330-335`) gives each earlier week's school score but not what was forecast. |
| `set_test_plan` (reps to pass, score range, per-day reps) | Canonical Planner, `decide` (`src/engine/dailyGoals.ts:40-67`); locked on the cycle (`src/engine/testPlan.ts:31-49`) | `testPlanReport` (`testPlan.ts:86-97`): reps reached vs reps to pass, score in range, error, code baseline error | Nobody: only `npm run sunny:test-plan:report` (`src/scripts/testPlanReport.ts:1-9`, "run it at the day-30 review"). The tool text asks the Planner to plan "from ... how your past forecasts compared with her results" (`dailyGoals.ts:42`), but nothing puts that comparison in front of it. |
| School test conditions (accommodations) | Parent, on the transcription | `graded_test.recorded.accommodations` (`src/chart/spelling/schemas.ts:42`); a spelling `school_test.recorded` has no such field (`schemas.ts:61`, strict) | One teaching note among the newest five on page one (`src/chart/schoolRecord.ts:33-35`; `tutorOpening.ts:127-128`), never beside a score; the cycle observations written from the paper carry no conditions (`longitudinalLearning.ts:215-237`). The spelling-department forecaster never sees them (its profile is `child.profile_set`). |

Seen in the red test run on `584907a7`: a math paper recorded through `recordGradedTest` with `homeworkIds` and a printed
score is scored (`[school-forecast] [scored] ... off_by=10pts`), and the next math homework's next-board opening carries
that week only as `school test ... (90%)` in "Her earlier weeks", with no forecast, no error, no plan and no
accommodation beside it.

## Expected behaviour (facts, not orders)
Code computes; the AI decides what to do with it. No wording tells the forecaster how to adjust, and no threshold hides a row.

1. **One computed series per child, subject and kind of forecast.** For each graded school test: what was forecast
   (the latest lock before the test day, and how many days before the test it was locked; the count of earlier locks),
   her score, the **signed error = forecast minus her score, in percentage points** (negative = the forecast was below
   her score; for a range, against its middle, and whether she landed inside it), and code's baseline locked beside it
   with its own signed error. Kinds: `readiness.forecast`, canonical `school_test_forecast`, `set_test_plan` (reps to
   pass vs reps reached, and score range vs score). Code computes it in two halves, the chart's (`src/chart/spelling/trackRecord.ts`) and the cycles' (`src/engine/forecastTrackRecord.ts`); every
   reader below uses that module (one fact, one place).
2. **The test's recorded conditions beside its score:** the accommodations on the paper (`graded_test.recorded`
   already has them; `school_test.recorded` gains the same optional field) and, when recorded, that Sunny's own checks
   were taken without them (not built: Sunny records no conditions on its own checks yet; out of scope below).
3. **A short plain summary on page one of every decision that makes a forecast:**
   - the canonical Planner's opening (`tutorOpening`), which is also the page `set_test_plan` and `school_test_forecast`
     are decided from: a section titled `Your forecasts against her graded tests` with one `- ` line per scored test,
     oldest first (the rows in order are the series; built without a separate series line);
   - the spelling forecaster's packet: a `trackRecord` field beside the raw `accuracy` rows, `{ rows, summary }`, with
     the same summary text.
   The raw rows stay reachable: `read_record school_forecasts` / `prediction_evaluations`, `read_past_weeks week`, and
   a new `read_record forecast_track_record` with every lock (not only the latest).
4. **Bounded by tests, not by history:** at most one line per graded test per kind, so the section grows with graded
   tests, not with boards. The REL-01 budget (`OPENING_BUDGET_CHARS`, `tutorOpening.ts:12`) still holds; if a child
   ever has more graded tests than fit, the oldest are counted in a closing line that points to the tool, never dropped
   silently.
5. **Logged:** ` 🎮 [forecast-track-record] [included] child=<id> stage=<stage> subject=<subject> rows=<n> tests=<n> chars=<n>` (built without `kind`; the rows carry it), and `[none]`
   when there is no scored test yet (no section then).
6. **Frozen questions replay unchanged:** a question frozen before this change (`*-tools.question.json`) keeps its
   saved prompt, like NOTEBOOK-01.

Naming note: `read_record track_record` already exists and means her answers per item
(`learningCycleRuntime.ts:1153`). The new section is called the forecast track record everywhere to avoid confusion.

## One forecast series per test (for the owner to decide)
Today a spelling test has three forecasts of the same paper:
- `readiness.forecast`: the spelling-department Planner, once, right after her first recall check (day one of the list),
  per word, frozen. This is the one the owner's table measured.
- canonical `school_test_forecast`: the next-board Planner, at every board decision, per word, bonded to the paper in
  the chart (`prediction.scored`), latest lock per word counted.
- `code-baseline-v1`: plain arithmetic beside the canonical one.

They are different questions: the first is a day-one snapshot made before any teaching; the second is updated as she
practises, and the last one before the test is the closest thing to "what will she write on Friday". Math has only the
canonical one plus the baseline.

Options, with tradeoffs:
- **A. Keep both, show both series side by side** on both pages. Nothing lost; the day-one forecast becomes an honest
  "horizon" measure (how far a first look is from the paper). Cost: two numbers per test; the spelling-department
  forecaster stays a separate model call each list.
- **B. Merge: the canonical `school_test_forecast` is the one series**; the department `forecast` stage is retired and
  its day-one value is replaced by the canonical Planner's first lock on the list (already locked at the first board
  decision, with its horizon recorded). One forecaster, one series, one place; matches "one Planner, one menu". Cost: the
  existing `readiness.forecast` history stays readable but stops growing; the `forecast` stage, its packet and its
  scorer would be deleted (a deletion, net lines down).
- **C. Keep `readiness.forecast` as the series and stop asking the canonical Planner per word.** Not recommended: it is
  the one made with the least evidence and never updated.

This ticket does not decide. The track record shows whichever series exist; the red tests cover both pages.

## Decision and what was built (2026-12-13)
- Owner: implement; for the two spelling forecasts, option B (merge into the canonical series and retire the day-one
  stage as a forecast the system acts on), unless B needs more than this scope, in which case show A for now.
- B needs more than this scope, so A is built. Retiring the day-one stage is not one line: the stage is started from
  `src/server/routes.ts:1148`, but the parent page has a "Try forecast again" recovery button and forecast display
  (`web/src/components/SpellingParentPage.tsx:40-42`, `src/server/originalSpellingParent.ts:38`), the browser acceptance
  test drives that recovery (`src/scripts/spellingBrowserAcceptance.test.ts:135,698-714`), and the department journey
  keeps a `forecast` stage before `await_calibration` (`src/chart/spelling/journey.ts:70-73,155-156`). That is a separate
  change to a parent-facing flow, for its own ticket.
- Built (A, side by side): `src/chart/spelling/trackRecord.ts` (rows from her chart: the Planner's bonded per-word
  forecasts and the day-one forecast; the line and section text; the packet field), `src/engine/forecastTrackRecord.ts`
  (rows from her cycles: whole-test forecasts and test plans, with the paper's accommodations from her chart; the
  page-one section and its log), wired into the next-board opening (`tutorOpening` `trackRecord`) and
  `read_record forecast_track_record`; `buildPlannerPacket` carries `trackRecord`; `school_test.recorded` gains optional
  `accommodations`. Contract 74 in `LEARNING_FEEDBACK_LOOP.md`.

## Done criteria (acceptance)
All in `src/engine/trackRecordPageOne.test.ts` unless named otherwise. Invented fixtures only ("test-child", invented
words and numbers).

| # | Criterion | Test |
|---|---|---|
| 1 | A math graded test recorded through the upload path is scored, and the next homework's next-board opening shows that scored forecast in a `Your forecasts against her graded tests` section | `a math graded test recorded through the upload path is scored, and the next homework's opening shows that scored forecast` |
| 2 | The page-one line gives forecast range, her score, the signed error (forecast minus score: 50-80% vs 90% is -25) and code's baseline; the section carries no ordering words | `the page-one line gives forecast, her score and the signed error (forecast minus score), with code's baseline beside it` |
| 3 | The school test's recorded accommodations appear beside its score | `the school test's recorded accommodations appear beside its score` |
| 4 | The scored test plan (reps to pass vs reached, score range vs her score) is on the same page | `the scored test plan (reps to pass vs reached, score range vs her score) is on the same page` |
| 5 | The spelling forecaster's packet has a plain summary with the signed error of every earlier scored forecast, oldest first (three tests: -60, -60, -60) | `the forecaster's packet has a plain summary with the signed error of every earlier scored forecast, oldest first` |
| 6 | A spelling school test can record its accommodations, and they appear beside its score in the summary | `a spelling school test can record its accommodations, and they appear beside its score in the summary` |
| 7 | Budget: the opening with the section stays within `OPENING_BUDGET_CHARS` and does not grow with boards | `with twelve graded tests the opening stays inside the REL-01 budget, and rows left out are counted` (and the REL-01 size test in `tutorOpening.test.ts`) |
| 8 | A question frozen before the change replays byte for byte | `a question frozen before this change replays its saved prompt byte for byte, without the section` |
| 9 | Logged once per decision with subject and counts | `logs once per decision: none before any graded test, included (with counts) after one` |
| 10 | Spelling rows count only the Planner's `school_test_correct` locks, and a word without a lock is named as coverage | `the Planner's per-word school forecasts count only school_test_correct locks, and a word with no lock is named as coverage, not dropped` |
| 11 | A spelling test plan never shows one word's baseline chance as a whole-test baseline | `a spelling test plan shows no whole-test baseline made from one word's chance` |
| 12 | The packet says the record is unavailable instead of failing the stage | `the spelling forecaster's packet says its track record is unavailable instead of failing the stage` |
| 13 | Every row is reachable by `read_record forecast_track_record` | `every row is one look away: read_record forecast_track_record in the frozen next-board question` |

## Out of scope
- Deciding the two-spelling-forecasts question (above); retiring any forecaster.
- Recording Sunny-side conditions per answer (timing is PR #101; hint-before-first-try is LEARN-01).
- Forecast horizon as its own schema field beyond "days before the test", item selection, math skill ids across weeks
  (LOOP-01 gap 3), the bonus tutor's unscored bet, game bet lines, daily-goal calibration.
- Any wording that tells the forecaster to raise or lower its numbers, any correction factor computed by code and applied
  to the forecast, any cap.
- The hallway bar and door (REPS-01 points 1-3).

## 30-day trial (timed trial, per the owner's rule)
- **Window:** 30 days from the merge; day-30 report from `npm run sunny:test-plan:report` and `npm run sunny:predictions`
  plus the new section's rows, per child and subject.
- **Success:** the gap between forecast and graded result shrinks over the tests in the window, and the forecast beats
  the code baseline locked beside it.
- **Failure:** no shrink after 3+ tests, or the AI sees the record and does not change.
- Adversary's check: a forecast that rises could be rising because the list got easier; the comparison is against the
  code baseline locked at the same moment, not against the raw score.
- Owner keeps, extends or removes at day 30.
