# BONUS-01 — The bonus star shows only on the board map

## User story
As a child doing a stop on my board, I want the bonus star to stay on the map, so that nothing glows over the
lesson I am learning from. When I go back to the map, the star is still there for me to tap.

## Steps to reproduce (kiosk, bonus enabled)
1. Start a session and finish the first stop on the board.
2. The beam drops the bonus star onto the map.
3. Tap the next stop so its activity opens.

## Expected
The star and its beam are gone while the activity is open. They are only ever drawn on the board map: never
inside an activity or game, never over a stop's lesson screen, never on the subject doors, never on a loading or
waiting screen. Back on the map, the star is there again, without a second beam or announcement.

## Actual
The star and its glowing beam stay on top of every activity, in front of the teaching content.

## Cause (seen in code, not guessed)
- `web/src/bonus/BonusLayer.tsx:53`: the `ready` prop only gates the one-time beam effect.
- `web/src/bonus/BonusLayer.tsx:133`: the star renders whenever `stage === "star"`; `ready` is never checked there.
- `web/src/App.tsx:2428`: `ready = completed stops > 0 && !plannerBoardLaunch && !postActivityEngagement`. The layer
  stays mounted while an activity is open (the game iframe is drawn later in the same tree), so once the stage is
  "star" it stays drawn after `ready` turns false.
- Subject doors (the hallway replaces its children), the board-building wait, the preparation screen and the loading
  curtain are other branches of the App render, so the layer is not mounted there at all. `ready` therefore already
  means "the map is on screen".

## Why the human caught it and the lab did not
The owner saw it on the kiosk because the star is a bright, animated overlay in front of the lesson. Logs showed
nothing: no state changed when the activity opened, so nothing was logged. The lab's bonus tests only rendered the
layer with `ready` fixed to true and never flipped it to false after the beam.

## Fix
One rule in one place: the star is drawn only when `stage === "star" && ready`. The stage stays "star" off the map,
so coming back shows it again without re-beaming. One log line when the star is hidden because she left the map.
No App.tsx change. The curtain, check, waiting and lesson flows she chose by tapping the star are unchanged.

## Acceptance criteria
| # | Criterion | Test |
|---|-----------|------|
| a | Star and beam not rendered while an activity is open (`ready` false) | `web/src/tests/BonusStarOnlyOnMap.test.tsx` |
| b | Not rendered on subject doors, loading or waiting screens | Those surfaces unmount the layer (App.tsx branches); any surface that keeps it mounted has `ready` false, covered by the same test as (a) |
| c | Rendered on the map after her first finished stop, as today | `BonusStarOnlyOnMap.test.tsx` first assertion; `BonusWayOut.test.tsx` |
| d | Back on the map, the star shows again with no second beam or announcement | `BonusStarOnlyOnMap.test.tsx`: star back, companion "star" moment fired once |
| e | Tapping the star still opens the curtain/check flow | `BonusWayOut.test.tsx` (existing check and lesson tests) |
| f | Log line when the star is hidden because she left the map: ` 🎮 [bonus-layer] [star] [hidden-off-map]` | `BonusStarOnlyOnMap.test.tsx` asserts the console line |
