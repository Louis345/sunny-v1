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
| 12 | After each urgent lesson (when the focus names `--check division-rules`), code makes a 6-item transfer check: n÷n, n÷1, 0÷n in words, n÷?=n, a huge n÷n, 0÷huge | `blindCheck.test.ts` |
| 13 | No number above 1 in the check is one she has seen (her items, her answers, the worksheet text, earlier checks) | `blindCheck.test.ts`, `bonusFocus.test.ts`, `bonusRoutes.test.ts` |
| 14 | Shown and answered like the blind check (same screen, `/answer`), saved as she gives each answer, first try only | `bonusRoutes.test.ts`, `bonusFlow.test.ts` |
| 15 | Each answer is tagged unassisted, first try, maker `bonus-tutor`, the homework id, provenance `independent_transfer_check`; graded log line `[bonus] [transfer-check] [graded] child=… maker=bonus-tutor right=x/y` | `bonusRoutes.test.ts` |
| 16 | The prize bar is still credited when the lesson finishes, not by the check | `bonusRoutes.test.ts` |
| 17 | "Seen" also covers the urgent lessons' own HTML (text and scripts; not styles or attribute values) and her practice answers in them | `bonusFocus.test.ts`, `bonusRoutes.test.ts` |
| 18 | The never-seen guard is proven with a dense seen set (every number 2..99 but one); the test fails with the guard removed | `blindCheck.test.ts` |
| 19 | A full meter whose prize game is not installed (no reward-catalog entry with a registered game) grants nothing and logs `[bonus] [prize] [waiting] prize=… reason=game_not_installed`; once the game exists, the prize is granted once and the unlock plays once | `bonusRoutes.test.ts`, `bonusPrize.test.ts`, `bonusFlow.test.ts` |
| 20 | The two meters never grant or celebrate the same prize twice (`state.prizes`) | `bonusRoutes.test.ts` |
| 21 | An empty ✓ on the transfer check is ignored (her first real try counts) | `bonusRoutes.test.ts`, `bonusFlow.test.ts` |

## Head-to-head transfer check (owner update, same day)
The Planner and the bonus tutor each teach the same misconception, and each teacher's stop ends with a check on
numbers the child has never seen. Results are tagged by the teacher who made the stop and compared over weeks.
A rule only counts as learned when it holds on new numbers, including very large ones, not on the worksheet's numbers.

Transfer answers are kept in the bonus record (`state.json` → `focus.transferChecks`, then `pastFocuses[].transferChecks`;
one `transfer_check_graded` event per check in `events.ndjson`). They are not written to the learning cycle. The
nearest canonical provenance is `independent_probe`, but adding them there is a separate decision.

## Not in scope
No change to the Planner, the board, or the learning cycle record.
