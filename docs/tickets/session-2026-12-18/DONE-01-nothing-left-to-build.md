# DONE-01: A subject with no new homework is a locked door, never an endless waiting screen

Owner, 2026-12-18: "Shouldn't there be an explanation when entering the math door to stop an infinite load screen",
then: "we don't need to ingest the math homework, just error handling so that if there are no assignments the door is
locked." Tests first (AGENTS.md Law 1). A 30-day timed trial; success and failure are written below before any code.

Base: `origin/main` at `0826b25c` (after #111).

## What happened (human-caught, so it becomes a lab invariant)
A child opened her math door on the morning of a school test. Her only math assignment on the kiosk was an older one:
every board played, lifecycle `awaiting_calibration` (waiting for the graded test). The newer week's math had never
been taken in. She saw her finished board, then the waiting screen ("You did it!"), and nothing ever came. The room mic
heard her say the screen told her she had already done it. Her companion was asleep and said nothing.

- **Why the human caught it:** they were in the room and saw a child stuck on a screen that never moved.
- **Why the logs did not:** the door logged `[subject-door] [opened]` and the kiosk `screen=waiting`, but no line said
  "nothing will be built"; the door called the finished assignment `ready`.
- **Why the lab missed it:** no test opens a subject whose assignment is finished and waiting for graded work. Every
  lab journey ends by publishing the next board.

## What the code does today
- The subject door (`src/server/subjectDoors.ts`) calls a lane `ready` when any board was ever published, so a fully
  played assignment opens like a new one, and the companion is told "board ready".
- After the door opens, the waiting screen has no end state for "nothing comes next" (not changed here; the locked door
  keeps her from reaching it).

## Scope
1. **One rule:** `nothingLeftToBuild(cycle)` in `src/engine/learningBoardInstances.ts`: lifecycle `awaiting_calibration`
   (reason `waiting_for_graded_work`) or `complete` (reason `assignment_complete`); anything else is `null`.
2. **Locked door (server):** such a lane's door is `done` (the reason), not ready and not building. Opening it, by tap or
   voice, is refused with `no_new_homework` and leaves her where she was. Her companion's subject facts say the door is
   locked until new homework comes in.
3. **Locked door (kiosk):** the hallway keeps the door, drawn greyed with a lock; a tap wobbles it, as a building door
   does. The doors-shown record and log say `locked`.
4. **Explanation:** a tap on the locked door tells her companion, as a fact, why it stayed shut; the companion explains
   in its own words (no scripted speech).
5. **Parent:** a refused locked door raises one parent alert a family day per subject (`no_new_homework:<subject>`),
   through the existing `raiseParentAlert` (new optional `once` key).

Not in scope: taking in missing homework (intake), the waiting screen's own end state, door art.

## Lab invariant (tests)
- A finished assignment's door is locked with its reason and never opens; her selected subject does not move.
- The kiosk shows the locked door with a lock and never switches her; the doors-shown record says `locked`.
- Her companion is told why the door stayed shut; the parent alert is raised once a family day.

## Known limit
- If a finished subject is the only subject she has, there is no hallway and her board opens directly, as today.

## Success by 2027-01-17 (30 days)
- No session log shows `[subject-door] [opened]` for a subject whose assignment is `awaiting_calibration` or `complete`.
- Every tap on such a door logs `[subject-door] [refused] ... reason=no_new_homework done=<reason>`, and, once that day,
  `[parent-alert] [raised] ... kind=no_new_homework:<subject>`.
- No `screen=waiting` lasting over 2 minutes after a door opened on a finished assignment.

## Failure / rollback
- A subject with a board she can still play shows a locked door (a false `nothingLeftToBuild`), or a parent gets more
  than one alert a day per subject: revert this PR.
