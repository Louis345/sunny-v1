# COST-02: A spelling game she played well comes back with new words, without a new build

## What the owner saw
The credit runs out fast. Most of the cost after the Planner is building a new game for every ordinary stop on every
board. The owner: reusing games that worked "is the point" of the library ("a rental store").

## What the code does today (main)
- The shelf already exists (`550f68cb`). The Planner sees every game she played, how she did on it, and what bringing it
  back costs (`playedGamesOf`, `src/engine/learningCycleRuntime.ts`). It can save a verdict (`note_game`) and order a stop
  built from an old game (`buildFrom`).
- **Math** games can come back unchanged, with the new step's problems, at no cost: `replaySourceFor` in
  `src/engine/spellingGameBuilder.ts` binds the saved file (log line `[library] [replay] [bound] ... provider_calls=0`).
- **Spelling** games never can. `replaySourceFor` returns nothing when `cycle.domain === "spelling"`, and `playedGamesOf`
  tells the Planner every spelling game comes back as "rebuilt from it, a full build". So reusing a spelling game she
  loved still pays for a whole new Sonnet build, plus checks and repairs.
- Why it was excluded: a spelling game gets its words in `window.GAME_PARAMS.words`, but the build request also lists
  the words, and a game can write them into its own code. Served again, it would show the old board's words and report
  answers under the wrong items.

## The fix (one rule, one place)
Same rule as math: **a played game that reads its targets at play time, with none of the old ones in its code, can come
back as it is.**
- `replayableGame` checks spelling the same way it checks math: the game reads `GAME_PARAMS.words`, and none of the
  source stop's words (or item ids) appear in its code.
- Remove the spelling exclusion from `replaySourceFor` and from `playedGamesOf`'s `comesBack`, so the Planner sees the
  true price of each game.
- The spelling build request says plainly: her words arrive in `GAME_PARAMS.words` when she plays; do not write them
  into the game. That makes new games replayable.

Nothing tells the Planner what to pick. It still decides, from her record on each game, whether to reuse, repair or build
new. Code only reports the honest price and keeps the record honest. Quest and Boss stay new games (owner 12/07,
`gameSource`).

## Done when
- [ ] Failing tests (red on main), in `src/engine/spellingGameBuilder.test.ts`:
  - A played spelling game that reads `GAME_PARAMS.words` and contains none of its old words is replayed: zero provider
    calls, bound to the new stop's words.
  - A played spelling game with an old word written in its code is not replayed (full build), so no answer is recorded
    under the wrong word.
  - `playedGamesOf` reports "no build cost" for the first and "a full build" for the second.
  - The spelling build request tells the builder the words arrive at play time.
- [ ] Implementation makes them green; the builder and runtime suites stay green.
- [ ] Before deploy, count on the kiosk how many played spelling games already qualify (read-only script over the saved
  game files), so the owner knows how much the shelf saves on day one.
- [ ] After deploy: `[library] [replay] [bound]` appears on spelling boards when the Planner picks a game she did well
  on, and the board's answers land under the new words in her chart.
- [ ] Reported to the owner: builds per board and cost per evening, before and after.

## Known risks
- Old spelling games mostly have their words written in. They will not qualify; only games built after this change will.
  The day-one count above says how big that gap is.
- A game that reads its words at play time but still hints at an old word in pictures or story text: the check covers
  words and ids in code, not art. Watch the first replays.

## Not in this ticket (next, owner's call)
- **Shared shelf (steering answer A7):** games belong to no one child; each child's results on a game are recorded per
  child. Today `gameSource` and the library refuse another child's games. A separate PR after this one.
- Per-board cost line in the log (all paid calls), so savings are measured instead of estimated.
- Not building boards that are never played.
