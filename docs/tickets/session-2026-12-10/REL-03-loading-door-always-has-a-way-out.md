# REL-03: While the next board builds, she can always leave and do something else

**Type:** Bug + UX · **Priority:** Highest (child stuck on test day) · **Size:** M · **Works with:** REL-02 (safe retries)

## The problem (seen 12/10, test morning)
The next board failed to build. The screen kept saying it was getting ready. There was no way out, nothing to do and
no end. The child sat on it for 35 minutes and answered nothing.

## User story
As a child, when my next board is still being made, I can look at my progress, leave, and go play something else, and
when I come back the board is there.
As a parent, I am told when a board cannot be built, and my child is never stuck on a screen.

## The fix: what she experiences
1. She finishes a board in one subject (say spelling). The next spelling board starts building right away from what
   she just did (still fully adaptive).
2. She sees her progress: the tree and the words she got right.
3. **The spelling door now opens to her progress plus the loading screen**: a picture that fills up as the build really
   moves along. No text to read.
4. **The loading screen always has a way out** to the hallway (a big house button, same as everywhere else).
5. Meanwhile she does anything else: another subject door, FaceTime, the store, chess. The build keeps going wherever
   she is.
6. When the build is done, the spelling door opens to the new board.
7. If the build fails for good (REL-02's retries used up), the door opens to a **backup board** (a game she already
   played and liked, with her weakest words, no AI build needed) and the parent gets an alert.

## Steps to reproduce (today)
1. Finish a board while the next one cannot be built (cut the connection, or let the machine sleep).
2. Open the subject door.
3. Try to leave.

## Expected
A progress picture, a way out to the hallway, other doors usable, the board appears when ready, a backup board and a
parent alert if it never can be built.

## Actual
"Getting ready" forever, no way out, no alert.

## Where (code)
- `web/src/components/LearningPreparationStatus.tsx`, `web/src/components/SessionLoadingOverlay.tsx`,
  `web/src/components/AdventurePreparation/`: today's waiting screens.
- `web/src/components/SubjectDoors/`: the hallway and doors.
- The board state the server already reports (building, blocked, ready) drives what the door shows.

## Acceptance criteria
| # | Criterion | Test |
|---|---|---|
| 1 | The loading screen always shows a way out to the hallway | Component test: exit button present in every building/blocked state |
| 2 | Other doors, FaceTime and the store stay usable while one subject builds | Component test on the hallway with one subject building |
| 3 | The progress picture moves only on real build steps (no fake spinner) | Unit: picture level comes from server build state |
| 4 | When the board is ready, the door opens to it without a reload | Component test: state change from building to ready |
| 5 | Build failed for good: the door opens a backup board from a game she played, with her weakest words, and logs `[board-build] [backup-board] [opened]` | Unit on backup selection + component test |
| 6 | Build failed for good: a parent alert is raised once | Unit: alert hook called once |
| 7 | No reading needed: pictures and motion only, any spoken line in her companion's voice (ElevenLabs), never browser speech | Component test: no speechSynthesis; screenshot review |
| 8 | Real use: on Saori, cut a build on purpose; she can leave, play another door, and come back to a board | Owner proves it with a screenshot set |

## Out of scope
Safe retries (REL-02), playable board after restart, keep-awake, building ahead.

## Done when
All 8 pass, tests first, second-agent review, owner proves row 8 and ships.
