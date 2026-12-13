# TIMING-01: How fast the child answers reaches the Planner

**Type:** Bug (human-caught) · **Priority:** High · **Contract:** LEARNING_FEEDBACK_LOOP.md contract 73

## User story
As the parent, when my child taps answers very fast without reading, I want Sunny's tutor (the Planner) to see how
long each answer took, measured by Sunny and not by the game, so that it can think like a human tutor sitting beside
her: notice the speed, weigh it with her right and wrong answers, and decide what to try next. I also want to know
whether what she learns carries over, which needs more honest data points per answer.

## What happened
The owner watched the child play a math board and saw her tap answers very fast without reading the problem. Nothing
in the record could show it.

- Why the human caught it: they watched her hands, not the record.
- Why the logs did not: the server logged each answer as it arrived (`[item-attempts] [answer]`), with the time it
  arrived, but the saved answer (`LearningObservation`) kept no time, so no record, report or Planner question could
  show speed.
- Why the AI lab missed it: lab children answer with no clock, and no test asked how long an answer took.

## What exists (traced 2026-12-13)
| Step | Where | Timing today |
|------|-------|--------------|
| Experience Creator prompt asks games for `responseTimeMs` per first answer | `src/engine/directMathExperience.ts` (runtime contract, ~2518-2521) | Measured by AI-written game code from a start point it picks. Not trustworthy as a measurement. |
| Built games (game builder) report through Sunny's game contract | `web/public/games/_contract.js` (`openItem`, `fireAttemptEvent`) | The contract keeps `at` per try in the browser; no open time. |
| Server notes each problem open and each answer as it arrives | `src/server/itemAttemptFacts.ts` (`noteItemOpened`, `noteItemAnswer`), called from `src/server/game-event-handler.ts` | Times kept in memory for the companion's live view only. |
| Completion keeps code's tries | `takeServerTries` / `withServerTries` in `itemAttemptFacts.ts`, used by `src/server/routes.ts` completion route and the left-early path | **Dropped here:** tries were handed over without their times. |
| Completion becomes saved answers | `observationsForCompletion` in `src/engine/learningCycleRuntime.ts` | **Dropped here:** `responseTime_ms` / `responseTimeMs` on a row were never read; the observation had no time field. |
| Saved answers mirrored to the chart | `src/chart/mathAnswers.ts`, schema `math.answer_observed` in `src/chart/spelling/schemas.ts` | No time field. |
| Planner sees answers | `read_record` sections `every_answer`, `track_record`, `ledger` (`src/engine/plannerIntrospection.ts`), raw `observations` | No time anywhere. |
| Attempt events | `src/server/learningAttemptEvents.ts` parses `responseTimeMs` onto the attempt | Used only for the old word bank path; canonical math scoring is deferred, so it never reaches the cycle. |
| Spelling | `src/server/recordWordRadarAttempts.ts`, `map-coordinator.ts` keep `responseTime_ms` in the word bank; typed spelling commits each answer as it arrives (`commitOriginalSpellingAttempt` path in `game-event-handler.ts`) | The word bank keeps a game-reported time; the canonical spelling observation keeps only `observedAt`. |
| Bonus tutor transfer checks | `src/bonus/bonusRoutes.ts` `/api/bonus/:childId/answer` | Each answer saved with server `answeredAt`; no "shown at", so the gap between answers is the only time. |

## Expected
Each saved answer carries how long it took, with who measured it; the Planner reads it as a plain fact. Code never
calls an answer fast or slow, adds no threshold, and blocks nothing. No new AI role or model call.

## This PR
1. `LearningObservation.responseTime?: { ms, since: "item_opened" | "previous_try" | "unknown", measuredBy: "sunny_server" | "game" }`.
2. **Sunny's clock (code-owned), built inside the existing bridge:** the server already notes when the game contract
   reports a problem open and when each answer arrives. Those times are now carried through `takeServerTries` and a
   new `serverResponseTimes` (a `Map`, so nothing a kiosk sends as JSON can claim to be Sunny's clock) into the saved
   answer: first try = problem opened to first answer; later tries = gap from the try before. A problem the game
   answered without opening has no first-try time from Sunny.
3. The game's own `responseTimeMs` (or `responseTime_ms`) is kept only for a first answer Sunny did not time, labelled
   `game`, start `unknown`. Values outside 0 to 1 hour, a game's 0, or non-numbers are left out, never zero.
4. Mirrored into `math.answer_observed` only when present (untimed rows unchanged).
5. Planner: each math answer line adds e.g. `, 1.2 s after the problem opened (Sunny's clock)`; each board in "How she
   played each board" adds `First answers timed n (a by Sunny's clock, b by the game's own timer): median, fastest,
   slowest; tries again timed m: median … after the try before.` No tool schema changes (the 27,000-character tool cap
   is untouched).

## Acceptance

| # | Criterion | Test |
|---|-----------|------|
| 1 | Problem opened, two tries: first try saved with ms from the open (Sunny's clock), second with ms from the try before | `src/server/answerTiming.test.ts` "Sunny's clock…" |
| 2 | A problem answered without being opened has no Sunny first-try time; the game's own timer is kept, labelled `game`, start `unknown` | same test |
| 3 | Negative, zero, non-number game times are not saved; a plain object claiming to be Sunny's clock is ignored | `answerTiming.test.ts` "a game's own timer is never saved…" |
| 4 | A game closed before its end keeps Sunny's times on the saved tries | `answerTiming.test.ts` "keeps the times when she closes…" |
| 5 | The chart row carries the time and passes the schema; an untimed row has no `responseTime` key | `answerTiming.test.ts` "mirrors the time…" |
| 6 | Each Planner answer line says how long and whose clock | `answerTiming.test.ts` "each answer line…" |
| 7 | Each board line counts timed first answers (by clock, median, fastest, slowest) and tries again | `answerTiming.test.ts` "each board line…" |
| 8 | A board with no timed answers adds no timing words | `answerTiming.test.ts` "a board with no timed answers…" |
| 9 | Existing tries, hint and left-early behaviour unchanged; tool-size caps hold | `itemAttemptFacts.test.ts`, `mathLeftEarly.test.ts`, `plannerFourTools.test.ts`, `plannerQuestionSize.test.ts` |
| 10 | Logs: ` 🎮 [item-attempts] [times-kept] item=… timed=n of=m` | `answerTiming.test.ts` (runs the path) |

## Next PRs (not built here)
- **Direct math activities (Experience Creator path) get Sunny's first-try time.** Those games post
  `game_state_update` with `currentChallenge.id`, not the contract's `itemId`, so the server never notes the open.
  Change: `src/server/game-event-handler.ts` (call `noteItemOpened` from `currentChallenge.id` when it is one of the
  node's item ids), test beside `answerTiming.test.ts`. Then drop `responseTimeMs` from the Experience Creator's
  runtime contract in `src/engine/directMathExperience.ts` (replace, not add).
- **"Became answerable" owned by the host, not the game's `openItem` call.** Today the game decides when to call
  `openItem`. A stricter clock: `_contract.js` notes the first moment the open problem's input is enabled and visible.
  Files: `web/public/games/_contract.js`, `src/server/itemAttemptFacts.ts`, `src/tests/test-game-contracts.ts`.
- **Spelling answers.** Typed spelling commits each answer as it arrives; carry the server's open-to-answer time onto
  that observation and its chart response. Files: `src/server/game-event-handler.ts` (native spelling branch),
  `src/engine/learningCycleRuntime.ts` (`recordSpellingDiscoveryAttempt`), `src/chart/spelling/schemas.ts`.
- **Bonus tutor checks comparable with the Planner's.** Save "shown at" per transfer-check item and the same
  `responseTime` shape on each answer. Files: `src/bonus/bonusRoutes.ts`, `src/bonus/bonusStore.ts`, the bonus check screen.
- **Experience Creator sees times.** `gameTrackRecord` rows given to the game builder could carry the median first-answer
  time per game. Files: `src/engine/gameTrackRecord.ts`, `src/engine/spellingGameBuilder.ts`.

## Out of scope
- Any rule, threshold, alert, block or prompt instruction about speed. What speed means is the Planner's decision.
- New AI roles, model calls, or a new event pipeline.
- Backfilling times onto answers saved before this change (they were never kept).
- Pausing the clock while the companion is summoned; the saved help status already shows companion help on that problem.
