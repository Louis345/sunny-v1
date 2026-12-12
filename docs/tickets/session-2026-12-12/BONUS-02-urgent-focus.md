# BONUS-02: The bonus tutor can pause its plan and teach the child's urgent topic

**Type:** Bug + experiment change · **Priority:** Highest · **Works with:** bonus-node ticket, BONUS-01

## User story
As a parent, when my child has a test coming and her current homework shows one main misunderstanding, I want to point
the bonus tutor at that homework for a while, so that the bonus star she already taps teaches that misunderstanding
the most efficient way the tutor knows, she still earns her prize bars, and the paused bonus experiment picks up
exactly where it was when I clear the focus.

## What went wrong (seen on the kiosk, 12/12)
The child took both day-0 checks. The tutor then started building and the request was cut at exactly 300 s
(`[planner-transport] [request] [failed] elapsed_ms=300006 error=Request was aborted.`). The tutor has never produced
a lesson.

**Cause:** the request was small (about 12k characters in), so the time is all output: Opus at high effort thinks, then
writes a whole HTML page inside one tool call. At the ~100 tokens/s seen in the same day's logs, 300 s holds about
30k output tokens; a page plus its thinking can be more. The transport aborts on a fixed wall clock
(`AbortSignal.timeout(300000)`), so a reply that is still streaming is killed and paid for.

## Scope
1. **Timeout:** a streamed request can be bounded by silence instead of the wall clock: it is cut only when no stream
   event arrives for a set time, under a long hard ceiling. The bonus tutor uses it. One retry of a failed tutor call,
   counted in the existing two-attempt bound.
2. **Urgent focus:** a per-child `focus` record in the bonus state: mode `urgent`, homework id, why, set by, set at.
   A CLI sets and clears it. While set, the blind checks are skipped, the tutor is given her current homework record
   (wrong answers with what she answered, items, the Planner's latest reason and stop focus, what was tried and how it
   went, the test date) read through `getChildChart` / `getLearningCycle`, and its lesson teaches that misconception.
   Practice answers from the lesson are recorded as practice from the bonus tutor, never as checks.
3. **Paused, not reset:** the rounding cycle, plan, checks and lessons are not touched while the focus is set. Urgent
   lessons and their prize bars live in the focus record; clearing the focus moves it to history and the rounding
   flow resumes as it was.

## Acceptance criteria

| # | Criterion | Test |
|---|-----------|------|
| 1 | A streamed request that keeps sending events is not cut at the old wall clock | `plannerTransport.test.ts` |
| 2 | A streamed request that goes silent is cut after the silence limit, with a clear error | `plannerTransport.test.ts` |
| 3 | The tutor call uses the silence limit; a failed call is retried once, then shows not ready | `bonusRoutes.test.ts`, `bonusTutor.test.ts` |
| 4 | Setting a focus keeps cycle, plan, checks and lessons byte-for-byte; clearing moves it to history | `bonusFocus.test.ts` |
| 5 | While urgent, no blind check is due; the phase is building/ready/waiting/complete from the focus meter | `bonusFocus.test.ts` |
| 6 | The urgent brief holds wrong answers with her answer, items, Planner reason and stop focus, what was tried, test date | `bonusFocus.test.ts` |
| 7 | The urgent prompt is pinned; the lesson must report completion and never use a browser voice | `bonusTutor.test.ts` |
| 8 | Finishing an urgent lesson fills one bar and grants the prize once on the last bar | `bonusRoutes.test.ts` |
| 9 | Practice answers are recorded with provenance `practice` and source `bonus-tutor` | `bonusRoutes.test.ts`, `bonusFlow.test.ts` |
| 10 | With no focus, the rounding flow and its tests are unchanged | existing bonus tests |
| 11 | Log lines: focus set/cleared, tutor building for focus, lesson ready, lesson finished | `bonusRoutes.test.ts`, CLI |

## Not in scope
No new checks for the child in urgent mode: results are read from the existing next-board quiet checks.
No change to the Planner, the board, or the learning cycle record.
