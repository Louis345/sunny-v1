# SPEED-01: A board's games build side by side, and the wait to her first playable stop is recorded

Owner, 2026-12-16. A child complained that the wait between boards is too long. The owner asked the frontier models
for a plan (mass question, Anthropic and OpenAI, each answer checked by the other company); this ticket is the
change both answers and both checks kept. Tests first (AGENTS.md Law 1). This is a 30-day timed trial; success and
failure are written below before any code.

Base: `origin/main` at `5403b8c1` (after #108). Every `file:line` below is on that commit.

## User story
As a child who just finished a board, I want the next one on my screen sooner, without it caring any less about
what I just got wrong.

## Is "it has to be sequential" true? Partly.
- **The decision must wait for her.** The Planner reads how she did on the board she just finished before it picks
  the next one (the completion route, `src/server/routes.ts:1193-1197`, then `src/engine/learningCycleRuntime.ts:1481`). That
  step is short: median 2.8 min from her last answer in December. It stays exactly as it is.
- **The builds do not need each other.** Once the decision is saved, each stop's words or problems are fixed in its
  own contract, and no stop's build reads another stop's game. The code still builds them one at a time:
  `buildSuccessorBoard`, `src/engine/canonicalProgressionGenerator.ts:812-847`, a loop that awaits each stop's
  build before it starts the next. That is a code choice, not a learning need.

## What the code does today
- One board lease covers the whole build (`acquireMathGenerationLease`, `canonicalProgressionGenerator.ts:791`).
- The board's map is checked first (`:799-805`); pictures already paint at the same time as the builds (`:804`).
- The loop picks the next stop still `generating` and builds it (`:812-829`): her library game is bound, her own
  game goes to `prepareGeneratedSpellingGame`, built-ins and Mystery bind with no build.
- A failed stop becomes one Not ready portal and the board still publishes (`:835-843`).
- Each bind is a revision-checked save. `bindGameFile` already re-reads the latest cycle before it saves
  (`src/engine/spellingGameBuilder.ts:578-594`).
- All self-looks on one board share one time budget, 6 min by default (`lookSpentMs`, `spellingGameBuilder.ts:464-474`).
  That budget assumed the builds run one after another.
- A board publishes only when every stop is bound or Not ready (`src/engine/learningCycleRepository.ts:1602-1607`).
- After the build, each failed stop rebuilds itself once (`autoRepairNotReadyStops`, `canonicalProgressionGenerator.ts:690-779`).
- The kiosk checks for the new board at 30 s, 30 s, 60 s, 90 s, 2, 3, 4, then 5 min
  (`web/src/hooks/useAdaptiveMathGenerationRefresh.ts:11-21`), so a published board can reach her screen late. Nothing
  records when the first stop is actually playable on her screen.

## Scope
1. **Build the board's stops at the same time.** Start every pending stop's build together under the one board lease.
   Keep each save revision-checked (a save that loses a race re-reads and saves again; it never overwrites).
   Keep "a failed stop becomes one Not ready portal; the board still publishes". Keep one build per stop.
2. **Keep the self-look budget honest when builds overlap.** The 6-minute board budget is shared by looks that now run
   at the same time; reserve from it before a look starts, so two looks cannot both spend the same remaining time.
3. **Record the real wait.** The first time the kiosk's waiting screen reads the next board as published with a
   playable stop (its existing `generation-status` check, `src/server/routes.ts`), record one `board.seen` chart row
   (homeworkId, boardId, subject, publishedAt; occurred_at = when it was read). Code records it; it decides nothing.
   Found while building: the waiting screen already checks every 10 s; the 30 s → 5 min schedule applies elsewhere.
4. **One report, not two.** Extend `src/scripts/valueReport.ts` with `--board-waits [--since]` (no second report):
   per child and subject, median and slowest 10% for last answer → decision, decision → published, published → first playable,
   with n, split by "the board has a fresh Quest or Boss". Same definitions as the baseline below.

Out of scope: changing what the Planner decides or sees; starting the Planner before she finishes; building games
ahead of the decision; letting her start before the whole board is ready (reverses the owner's 2026-11-18 rule,
`BUGS.md:124`); model changes; the kiosk check schedule itself (measure first, see Success).

## What must not change
- Each board adapts to her latest answers: the decision still runs after she finishes, from her evidence.
- Answers stay hidden until she answers; help and retries are recorded; a Quest or Boss checks her on her own.
- One build per stop: same number of model calls, same models, same effort.
- A failed stop never holds back the board.
- Nothing is lost when two saves land at once.

## Acceptance criteria (red first)
1. A board with two generated games starts both builds before either finishes (fake builder with a delay; both
   requests are seen before the first reply).
2. With a 2-min and a 3-min fake build, the board publishes in about 3 min, not 5 (fake clock).
3. Two binds that finish together both land; the board has both games and its revision count is right.
4. One build failing while the other succeeds: one Not ready portal, the other stop bound, the board publishes, and the
   failed stop still gets its one automatic rebuild.
5. Two overlapping self-looks never spend more than the board budget in total.
6. The same board, built side by side, makes the same number of model calls as built one by one.
7. The kiosk's first read of a published, playable board records one `board.seen` row; later reads add none; a failed
   chart write never breaks the status read.
8. `npm run sunny:report:value -- --child <id> --board-waits --since <date>` prints the rows above.
9. Law 7: `npm run build`, `npm run test`, and the $0 `src/scripts/spellingNextBoardAcceptance.test.ts` pass; a kiosk
   test with the children before `/ship`.

## Baseline (today, from the private records backup through 2026-12-16 02:00)
Definitions: wait = next board published − her last answer on the board before; build = published − Planner decision
saved. Only waits of 90 min or less count (longer means she left). "Slowest 10%" is the nearest-rank 90th percentile.
Computed by `boardWaits` (acceptance criterion 8) over the private records backup; it reproduces the first hand count
(n=31, 6.3 / 16.5). The per-subject slowest-10% figures first written here (16.5 math, 11.2 spelling) used a rounding
that understated small groups; corrected above.

| | n | Median wait | Slowest 10% | Median build | Slowest 10% build |
|---|---|---|---|---|---|
| All, since 12/1 | 31 | 6.3 min | 16.5 min | 3.8 min | 13.9 min |
| Spelling, since 12/1 | 16 | 6.0 | 15.1 | 2.0 | 12.5 |
| Math, since 12/1 | 15 | 9.8 | 20.1 | 7.7 | 17.9 |

Replay of December with the stops built side by side (both cross-checks agree): about 3.8 min saved on a typical
board with two or more builds, about 30 min across the 31 waits, slowest 10% 16.5 → about 13.0 min. The median barely
moves (most spelling boards build one game or none). A fresh Opus Quest or Boss (7.6–14.7 min, n=4) sets the floor:
side by side cannot go below the longest single build.

Published → first playable on screen: unknown today, recorded from day 1.

## Success by 2027-01-16 (30-day review)
- Slowest 10% of waits (last answer → published) at or under 13 min, on boards with two or more builds, with n shown.
- Published → first playable on screen: measured on every board, with its median and slowest 10% shown. If its median
  is over 1 min, open a ticket for the kiosk check schedule.
- Same or fewer model calls per board, and cost per board within 5% of December's.
- No lost binds: every board's stops are bound or Not ready, none missing.
- No rise in Not ready stops per board compared with December (7 of 100 waits had one).

## Failure (roll back)
- Any lost or overwritten game, or a board that never publishes.
- Cost per board up more than 10% with no time saved.
- More Not ready stops than December.
- A child-visible bug that one-at-a-time builds did not have.

## Rollback
Revert the SPEED-01 commits; the loop returns to one stop at a time. The `board.seen` record and the
report can stay: they only measure.

## Risks
- Two builds at once double the peak load on the API for that minute; a rate limit could fail both. The existing
  one-rebuild-per-stop path covers it, and the board still publishes.
- Pictures already paint alongside; three things at once on the kiosk Mac. Watch build times for slowdowns.
- The shared self-look budget is the subtle part: test it directly (criterion 5).
