# SPEED-02: A game build that stalls is stopped and rebuilt once, instead of holding the board

Owner, 2026-12-16. From the same board-wait mass question as SPEED-01; both answers and both checks kept it. Tests
first (AGENTS.md Law 1). A 30-day timed trial; success and failure are written below before any code. Lands as its own
PR after SPEED-01.

Base: `origin/main` at `5403b8c1` (after #108).

## User story
As a child waiting for my next board, I never wait most of an hour because one game's build hung.

## What the code does today
- A safe time limit already exists: `boundedMessage` (`src/engine/spellingGameBuilder.ts:373-392`) aborts a stream
  past `timeoutMs`, or after `stallMs` with no stream event, so it stops generating and billing, and the call fails.
- Only the self-look uses it (`spellingGameBuilder.ts:534`). The game's first build and its one repair call
  `ask(...)` with no bounds (`:446`, `:452`), so a stream that hangs holds the whole board.
- A stop whose build was cut off already becomes one Not ready portal (the board still publishes) and then rebuilds
  itself once (`autoRepairNotReadyStops`, `src/engine/canonicalProgressionGenerator.ts:690-779`, cut-off reasons
  only, one paid rebuild).

## Scope
1. Pass bounds to the first build and the repair call, reusing `boundedMessage`: a no-event stall limit (for example
   2 min) and an overall limit set well above the slowest healthy build in the records (healthy Sonnet builds up to
   about 12 min; Opus Quest/Boss up to about 15 min), so a slow but working build is never cut. Both limits are
   environment-tunable like the self-look's.
2. Today a timed-out build would fail as `successor_node_failed:timeout_after_...`, which the automatic rebuild does
   not accept: it only rebuilds reasons starting `successor_node_failed:provider_outcome_uncertain:`
   (`CUT_OFF_STOP_REASON`, `src/engine/learningCycleRepository.ts:550`). Record a cut-off build under that cut-off
   reason (or add the timeout reason to the accepted list), so it rebuilds once through the existing path. No new
   retry path.

Out of scope: changing models, effort, prompts, or how many rebuilds a stop gets; the Planner's own call (RETRY-01
covers the decision side).

## Acceptance criteria (red first)
1. A fake build stream that sends nothing for longer than the stall limit is aborted, and the stop becomes Not ready
   with a cut-off reason; the board publishes.
2. That stop is rebuilt once by `autoRepairNotReadyStops`, and only once.
3. A fake build that keeps streaming slowly but finishes inside the overall limit is never cut.
4. An aborted stream stops: `abort()` is called, so it stops billing.
5. Law 7: build, full test suite, and the $0 `spellingNextBoardAcceptance` pass; kiosk test before `/ship`.

## Baseline (private records through 2026-12-16 02:00)
- 11 of 100 waits (of 90 min or less) were over 30 min; 11 of 124 board changes had a stop that ended Not ready.
- 11 builds over 20 min across all 124 board changes; the records show one 46.7-min stall and one 58.5-min build (a
  failure plus a rebuild).
- Slowest 10% of all waits since November: 31.4 min.

## Success by 2027-01-16
- No build of one stop longer than the overall limit; zero waits over 30 min caused by a hung build (the report from
  SPEED-01 shows the cause per long wait).
- Cut-off stops rebuild once and the rebuild binds in most cases (count shown, with n).
- No healthy build cut: no stop cut off whose earlier rebuild of the same kind finished under the limit.

## Failure (roll back)
- A healthy build cut off (the limit is too tight): raise the limit first; roll back if it recurs.
- Cost up from rebuilding stops that would have finished.

## Rollback
Remove the bounds from the two `ask` calls; everything else is unchanged.
