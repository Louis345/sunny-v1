# GAME-01: The game builder sees its own game at her screen size before she plays it

## Owner approval (explicit, 2026-12-12)
The owner approved adding one image "look" step to the Experience Creator's math game build:
"AI gets to see an image of its work, like an artist." This stays inside the existing Experience Creator role (the
builder in `src/engine/spellingGameBuilder.ts`); no new AI role is added. It is one more turn of the same builder per
math game, bounded at one look and one revision. Under "features are timed trials" it runs as a 30-day trial from the
first deploy; it can be switched off with `SUNNY_GAME_SELF_LOOK=off`.

## User story
As a child playing a math game Sunny built for me, I want the game to fill my whole screen and to be made for how I
read and pay attention, so that I see the pictures and the problem at once instead of a small box in one corner.

As her parent, I want the builder to look at what she will actually see, the way the board-map artist already does,
so that a game that does not fit her is caught before she plays it, not by me looking over her shoulder.

## Steps to reproduce (seen on the kiosk, 2026-12-12)
1. The Planner orders a math stop whose type is `generated-game`.
2. `buildMathGameAsk` tells the builder "It fills a frame about 900×650 pixels".
3. The builder sets `body{width:900px;height:650px}`; the game passes every code check and is bound.
4. On the kiosk (1470×923 CSS px) the game uses about 43% of the screen; the rest is black.

## Expected
- The builder is told the game fills the whole window (viewport units), at the kiosk's real size.
- The build check renders the game at the kiosk's real size (1470×923; the old 1470×956 size is dropped), measures
  how much of the screen the game paints (text, pictures, canvas, controls, and backgrounds unlike the page's; the page
  and plain containers do not count, and a gradient or picture behind the whole page counts as full), and sends a fill
  under 75% back through the existing repair round. A low fill that survives the repair is logged; the board publishes.
- The brief carries no empty or false facts that contradict her records (an empty diagnosis list, "no IEP").
- After a math game passes its code checks, Sunny renders it at 1470×923 (the first screen, and the first problem
  screen when a few clicks reach it) and gives the builder one look: the screenshots plus a short brief of who will
  play it, built at runtime from her chart, her teaching notes and her reading settings. The builder writes
  "What I see" first, then keeps the game or returns one revised game.
- A revision replaces the game only if it passes the same code checks and its layout is not worse (no more problems,
  fill not lower); a revision the check cannot render is kept out.
- Any failure of the look (timeout, stall, refusal, error, unreadable reply) keeps the already-passing game.
- She waits while the board builds, so the look is bounded: 3 minutes per look, 6 minutes for all looks on one board
  (later stops skip theirs, `reason=board_budget`), and a stream silent for 60 s is cut. A timed-out or stalled stream is
  aborted so it stops generating; its cost is logged as uncertain (`[self-look] [cost-uncertain]`) with its receipt.

## Actual
The prompt asked for 900×650; the only render checked covered controls at 1470×956; no model or check ever saw a
screenshot of a passing game; the brief stated the chart's empty defaults (`diagnoses: []`, `iepActive: false`) as facts, which can contradict other
records in the same brief.

## Why the human caught it, why logs and the lab did not
- Human: the owner looked at her screen and saw the empty two fifths at once.
- Logs: they recorded plumbing ("built", "bound"); nothing measured fill or showed a screenshot.
- Lab: the only render asked one question (is a control covered?), and it rendered the game without Sunny's contract,
  so it could not even see a game that reads its problems at play time. No test asserted the frame size in the prompt.

## Lab invariants (tests)
| # | Acceptance criterion | Test |
|---|---|---|
| 1 | The builder's ask has no fixed-frame size and asks for the whole window (both spelling and math asks) | `gameBuilderSelfLook.test.ts` "asks for the whole window" |
| 2 | The ask has no empty diagnosis list and no false IEP flag | same test |
| 3 | A game that uses too little of the kiosk screen (1470×923) goes to the existing repair round with the measured fill | "sends a game that fills too little of her screen back" |
| 4 | The look sends the screenshot(s) and the audience brief (age, grade, reading settings, newest teaching notes) | "shows the builder its own game and who will play it" |
| 5 | A revision that passes the code checks replaces the game | "keeps the builder's revision" |
| 6 | A failed look keeps the passing game | "keeps the passing game when the look fails" |
| 7 | At most one look and one revision per game; a revision that breaks the contract is dropped | "looks once" |
| 8 | Fill counts painted things: centred 900×650 stage in a full-height body ≈ 43%; painted start screen and full-screen canvas ≈ 100% | "the screen-fill measure counts what is painted" |
| 9 | A revision with a worse layout keeps the original | "keeps the passing game when the revision fills less" |
| 10 | A look past its time (or silent) is aborted, cost logged uncertain, game kept, board published | "aborts a look that runs past its time", "aborts a look whose stream goes quiet" |
| 11 | A Start tap that opens the problem gives a second screenshot | "taps Start to reach her first problem" |
| 12 | Looks on one board share one budget; later stops skip with `board_budget` | "spends at most the board's look budget" |

## Cost and latency (estimate)
Per math game, one extra Sonnet turn: the original ask (~6-8k tokens) + the built game (~10-20k) + one or two
1470×923 screenshots (~1.8k tokens each). Keeping the game: ~25-35k input, ~1-3k output, about 30-60 s.
Revising: the same input plus a whole new game (~15-30k output), a few minutes. Each look is capped by
`SUNNY_GAME_LOOK_TIMEOUT_MS` (default 3 minutes) and a board's looks by `SUNNY_GAME_LOOK_BOARD_BUDGET_MS` (default
6 minutes, per process: a restart starts the budget again); `SUNNY_GAME_LOOK_STALL_MS` (default 60 s) cuts a silent
stream. Past any of these the passing game is kept. At most ~6 extra minutes per board.
A restart whose look request differs (a changed brief or fill) is refused by the receipt check and keeps the passing
game: never bought twice, never blocking. A math Quest or Boss is built by
Opus here, so its look costs Opus prices. Games that cost nothing (a prebuilt kit, the free demo, a replayed game) get no look.

## Out of scope
Option C (the Planner's design fields and a chart-derived brief in the first ask), the empty engagement theory,
spelling games' look (the approval names math; spelling games do get the whole-window ask and the fill check). GAME-02 (2026-12-16, owner-approved) gives spelling games the same one look.
