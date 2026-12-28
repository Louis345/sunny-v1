# The way back: every screen a child can reach

One control, `web/src/components/WayBack.tsx`: a round picture, top left, 84 px, no words. A house goes one level up;
two faces go to "who is playing?". A new full screen without a way back fails `web/src/tests/wayBack.test.tsx`; the
real app is walked in `src/scripts/wayBackBrowser.test.ts`.

Levels: **who is playing → her doors → a board, the tutor, or a call → one activity or game.**

| Screen | How she leaves | Where she lands | What is kept |
|---|---|---|---|
| Who is playing | picks a child | that child's doors | top level, nothing to keep |
| Her doors (3D or flat) | two faces | who is playing | session ended and recorded; coins, stars and boards are already on the server |
| Card in front of a door (call price, locked door) | X, or tap beside it | her doors | nothing is paid until she pays |
| Homework map | house (two faces when she has no doors) | her doors | stops done, stop in progress, coins |
| Spelling first check | house | her doors | each answer as it is given; opens again at the words left; not graded as finished |
| Math first check | house | her doors | tries are saved; the page itself starts again at its first problem |
| Spelling stop on the map | house | her map | answered words; opens again at the words left |
| Other stop on the map (math, framed game) | house | her map | tries are saved, the stop is not marked done; the page starts again |
| Finished-stop screens, chest, picture ending | "Back to map", or by itself | her map | reward already saved |
| Creature to catch | catching it, or it gets away | her map | result saved. No way to leave during the throws |
| Creature den | its own button, bottom centre | her map | care already saved (being replaced elsewhere) |
| Board being built | house, or the moon to rest | her doors | the build goes on |
| Board loading | house | her doors, or who is playing before the doors exist | nothing to lose |
| Board missing | two faces | who is playing | nothing to lose |
| Connection lost / "get a grown-up" | two faces (and "try again" when a retry can help) | who is playing | work already saved |
| Session over, or resting | two faces, or start | who is playing, or the same child again | session recorded |
| Tutor stage (curtain) | house | her doors | nothing after the curtain opens; it plays again next time |
| Tutor check, challenge, practice | house | her doors | each answer; opens at the question she was on; not graded until the last answer |
| Tutor lesson | house | her doors | the step she was on |
| Tutor prize game | house in the game's bar | her doors | recorded as left; the game starts over |
| Call: choosing a companion | house | her doors | minutes left on the call |
| Call | house, X, or red phone | her doors | minutes left on the call |
| Games list in a call | "Back to call" | the call | owned games |
| Game in a call | house | the games list | recorded as left; the game starts over |
| Closet and store | back picture, top left | the call page | what she bought and wears |
| Companion battle | house, also while loading | her doors | before the pick nothing is lost; the show itself starts over |

## Cannot be resumed at the same place

- Math pages (first check and stops): the tries are kept, but the page opens at its first problem.
- Pronunciation game and word stops that are not spelling: start over.
- Arcade and prize games (chess, sea battle, air hockey and the rest): start over, recorded as left.
- A companion battle left in the middle of the show, and the tutor's curtain.
- The creature throw has no way out until it is caught or gets away.

## Changing child

Two faces → her session ends (microphone and companion voice stop at the tap) → the app waits for the server's
goodbye, at most 5 seconds → the page loads fresh at "who is playing", so nothing of the first child is left in it.
The end-of-session notes are written on the server, for the child who left, as after any session.
If the kiosk was started for one child only, only that child's records are open.
