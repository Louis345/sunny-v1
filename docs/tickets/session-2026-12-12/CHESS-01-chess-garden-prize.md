# CHESS-01: Chess Garden is the bonus-round prize

## User story
As a child who finishes a lesson from the bonus tutor, I want chess to unlock for me (the prize curtain plays once), so
that from then on I can pick Chess Garden as a reward game, with my companion at the table speaking in her real voice.

## Why now (owner, 2026-12-12)
The bonus meter already names chess as its prize (`BONUS_PRIZE.id = "game:chess"`), but chess was never installed, so
`prizeGameInstalled` was false and every full meter only logged `[prize] [waiting]`. The finished Chess Garden build sat
uncommitted in a side worktree. In urgent focus the meter could take several days to fill; the owner wants chess as the
reward for finishing a tutor session.

## Change
- Ship the Chess Garden game files (`web/public/games/chess.html`, `web/public/games/chess/`: rules UI, AI worker,
  `lines.js`, recorded voice clips, sound effects) and register it as a reward game (`game:chess`).
- `game:chess` is a prize: only the bonus unlock grants it. Chests never drop it, and the "owns no games, offer all"
  reward-break fallback never offers it.
- Urgent focus: finishing ONE urgent lesson grants the prize (once) and plays the unlock curtain (once). Later lessons
  still fill their bars. The rounding experiment's meter is unchanged (prize on the last bar).
- A prize that was waiting for its game grants late through the existing `[prize] [granted-late]` path, now also for a
  focus with at least one finished lesson.

## Acceptance
| # | Check | How |
|---|-------|-----|
| 1 | `game:chess` is in the reward catalog and the registry, so `prizeGameInstalled("game:chess")` is true | `src/bonus/bonusPrize.test.ts` |
| 2 | First finished urgent lesson (of 3) grants chess and returns `unlocked: true`; lessons 2 and 3 do not grant again | `src/bonus/bonusRoutes.test.ts` |
| 3 | A focus with 1 of 3 lessons done while chess was not installed grants late once, ceremony once | `src/bonus/bonusRoutes.test.ts` |
| 4 | Experiment meter still grants only on its last bar | existing bonus route test |
| 5 | Chests never drop chess; the no-games fallback never offers it; owning it offers it | `src/engine/rewardBreakGames.test.ts`, `src/engine/rewardCatalog.test.ts` |
| 6 | No browser speech, no live ElevenLabs calls, a recorded clip for every line | `web/src/tests/chessVoices.test.ts` |
| 7 | In a call, chess opens full screen and the call comes back after her end screen | `web/src/tests/CallGamePlayer.test.tsx` |
| 8 | Played on the kiosk by a child | not verified in this change (human test) |
