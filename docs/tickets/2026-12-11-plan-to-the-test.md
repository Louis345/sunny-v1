# Ticket: the Planner plans to the school test, and the door shows it

- **Opened:** 2026-12-11 (owner request, priority).
- **Type:** major change, run as a 30-day timed trial (owner policy: features are timed trials).
- **Trial window:** 2026-12-11 to 2027-01-10. **Day-30 review:** 2027-01-10 (scheduled; see "Day-30 review").
- **Scope:** refinement of the existing goal tool, the subject door and the forecast record. No new game, no new model call.

## Why

A tutor with a test in two days plans the two days. Sunny's Planner is asked one board at a time, so nothing commits a
plan to the test. Its daily goal is "from now until the end of today", so a goal set after a session usually lapses
unseen and the next morning has no arch. Nobody predicts, shows or scores how much work she needs to be ready.

Evidence (2026-12-11, details kept out of this public repo): the same Planner model, asked plainly "plan her days to the
test" with read-only access to her record, wrote a better plan than the operator's in a blind review by a different
model (decisive on 6 of 7 criteria). The model was not the limit; the question and what it may hand back were.

## Change

1. **One goal tool becomes the plan to the test.** `set_daily_goal` keeps today's reps and why, and takes an optional
   `plan` when a school test date is recorded:
   - `testDate`: the date in the question.
   - `repsToPass`: how many of her own right answers (a rep, as `isOwnRep` defines it) she needs from now to the test
     to pass it.
   - `testScore`: the score range she will get on the paper test if she follows the plan (0–1).
   - `days`: each day until the test: reps and a one-line focus.
   The plan is locked on the cycle (`testPlans`) with its time. Each planned day becomes that day's goal, so her door
   has an arch every day until the test (no lapse overnight). A later decision replaces the days still ahead.
2. **The door shows it.** The subject door carries `testPlan`: `repsToPass`, her own reps since the plan was locked,
   and the test date. The hallway draws it as a path that fills toward a flag on the subject door: a picture, not text.
3. **The plan is scored from her record.** `npm run sunny:test-plan:report` lists every plan with: reps she reached
   before the test vs `repsToPass`, the graded score vs `testScore`, and code's baseline forecast vs the same score.
   No new write path: scoring is computed from what is already recorded.
4. **The question asks for it.** The tool description tells the Planner to plan to the test when a date is recorded.

Known limit: a child with only one subject goes straight to her board (no hallway), so she sees no path until the
hallway shows for one subject too.

Not in this ticket: deleting stage-specific tools (next ticket, measured separately); putting plans in the chart
database (they live on the cycle record today, which the nightly backup carries).

## Measurable success (written before the build)

Over the trial window, from logs and records:

| # | Measure | Target | How |
|---|---|---|---|
| S1 | Board decisions made with a future test date that include a plan | ≥ 90% | report: decisions vs `testPlans` |
| S2 | Days between a plan and its test with a goal arch on the door | 100% | report: planned days vs `dailyGoals` |
| S3 | Graded tests where the Planner's `testScore` range contains the real score, or its error is no larger than code's baseline | ≥ 2 of 3 graded tests | report |
| S4 | Reps prediction: tests where she reached `repsToPass` and scored ≥ the low end of `testScore` | report the hit rate; target ≥ 2 of 3 | report |
| S5 | Boards or sessions lost because of this change | 0 | kiosk log `[subject-door]`, `[test-plan]` |

**Fails if:** S1 or S2 misses its target, S5 > 0, or S3 is worse than the baseline on most graded tests.

## Day-30 review (2027-01-10)

Run `npm run sunny:test-plan:report` on the kiosk and answer, in this ticket:
1. Did it meet S1–S5? Numbers per measure.
2. For each graded test: what the Planner predicted (reps, score), what happened, and why it was wrong where it was
   wrong (from its plan's own reasons vs her record).
3. What to change in the question or the tool.
4. Owner decides: keep, extend, or remove. If removed, the `plan` field and the door path come out; nothing else
   depends on them.

## Review checklist (for the reviewer)

- Laws 1–7: red tests first; one change; no silent failures; logs in the `🎮 [component] [action] [result]` form.
- A plan never blocks a board: a bad plan is logged and dropped; the board still publishes.
- A rep is only her own right answer (no help, answer not on screen); reps before the plan was locked never count.
- No child data in code, tests, docs or commit messages (public repo).
- The door stays picture-first.

## Outcome

_To be filled at the day-30 review._
