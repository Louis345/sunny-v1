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
  means "the map is on screen" — except for the reward-break picker (review of PR #89): tapping a mystery stop sets
  `rewardBreakPick` (App.tsx ~1249) before any launch, so `ready` stayed true and the star (fixed, z-120) drew over the
  picker (z-60).
- `web/src/bonus/BonusLayer.tsx:36`: "beamed once" was a `useRef`, so going to the doors and back (the layer unmounts
  and mounts again) beamed and announced the star a second time, and after her one check a remount brought the star
  back in the same session.
- `tapStar` awaited a refresh, then opened the curtain without checking she was still on the map, so a tap followed by
  a stop opening could put the curtain over the activity.

## Why the human caught it and the lab did not
The owner saw it on the kiosk because the star is a bright, animated overlay in front of the lesson. Logs showed
nothing: no state changed when the activity opened, so nothing was logged. The lab's bonus tests only rendered the
layer with `ready` fixed to true and never flipped it to false after the beam.

## Fix
- One rule in one place: the star is drawn only when `stage === "star" && ready`. The stage stays "star" off the map,
  so coming back shows it again without re-beaming. One log line when the star is hidden because she left the map.
- App.tsx, one line: `ready` also needs `!rewardBreakPick`.
- The once-per-session state ("beamed", then "resting" after her finished check) lives in a module-level map keyed by
  child and her voice session id (`state.voiceSessionId` from `useSession`, set from the server's session id when a
  session starts), so it survives the layer being drawn again. The kiosk page is not reloaded between sessions, so a
  day key would have kept her second session of the day from getting the star; with the session id her next session
  beams the star again. App.tsx passes `sessionId={state.voiceSessionId}` on the same BonusLayer line.
- `tapStar` ignores a tap whose refresh finishes after she left the map (` 🎮 [bonus-layer] [star] [tap-ignored-off-map]`).
- The curtain, check, waiting and lesson flows she chose by tapping the star are otherwise unchanged.

## Acceptance criteria
| # | Criterion | Test |
|---|-----------|------|
| a | Star and beam not rendered while an activity is open (`ready` false) | `web/src/tests/BonusStarOnlyOnMap.test.tsx` |
| b | Not rendered on subject doors, loading or waiting screens, or over the reward-break picker | Doors, loading and waiting screens unmount the layer (App.tsx branches). The picker keeps it mounted, so App's `ready` includes `!rewardBreakPick`: `BonusStarOnlyOnMap.test.tsx` "reward-break picker" (wiring) + test (a) for `ready` false |
| c | Rendered on the map after her first finished stop, as today | `BonusStarOnlyOnMap.test.tsx` first assertion; `BonusWayOut.test.tsx` |
| d | Back on the map, the star shows again with no second beam or announcement | `BonusStarOnlyOnMap.test.tsx`: star back, companion "star" moment fired once |
| e | Tapping the star still opens the curtain/check flow | `BonusWayOut.test.tsx` (existing check and lesson tests) |
| d2 | Going to the doors and back (layer drawn again) shows the star with no second beam or announcement | `BonusStarOnlyOnMap.test.tsx` "going to her doors and back" |
| d3 | After her finished check, the bonus rests for the session even when the layer is drawn again | `BonusStarOnlyOnMap.test.tsx` "rests for the session" |
| d4 | A new session on the same page (no reload) beams the star again after the last session's check rested | `BonusStarOnlyOnMap.test.tsx` "a new session on the same page" |
| e2 | A tap that loses the race to a stop opening never opens the curtain over the activity | `BonusStarOnlyOnMap.test.tsx` "loses the race" |
| f | Log line when the star is hidden because she left the map: ` 🎮 [bonus-layer] [star] [hidden-off-map]` | `BonusStarOnlyOnMap.test.tsx` asserts the console line |
