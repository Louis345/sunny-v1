# DONE-02: A subject whose school test is over is a locked door

**Owner, 2026-12-18:** "If the test date ends, we lock the door." A child's spelling test was today; her spelling door still showed open,
so tonight and tomorrow she could practise for a test that is already over.

## Why a human caught it (lab invariant)
- **Human:** looked at what each child had left to do after the test day and saw a door with nothing worth doing behind it.
- **Logs:** a door only locked when every part of its assignment was played (DONE-01, `nothingLeftToBuild`). A test date in the past
  was never a reason, so nothing logged it.
- **Lab:** every lab journey ends before or on its test date; no lab opened a door the day after.

## Scope
1. A door locks the day after its lane's school test date (family day, so test day itself stays open for last practice), with
   reason `test_over`. The existing DONE-01 reasons win when both apply.
2. Everything else is DONE-01's locked door, unchanged: padlock in both hallways, a tap wobbles it, refused with `no_new_homework`,
   the companion told why as a fact, one parent alert a family day per subject.
3. The companion's fact and the parent alert name the reason in plain words (test day is over, or all of it is played).
4. New homework for that subject brings a new lane and a new test date, so the door opens again by itself.

Not in scope: the tutor door, intake, what a board shows after the test.

## Success by 2027-01-17
- No `[subject-door] [opened]` for a subject the day after its test date.
- Every tap on such a door logs `[subject-door] [refused] ... reason=no_new_homework done=test_over`.
- No false lock: no door locked with `test_over` on or before its test date.

## Rollback
Revert the PR. Roll back on any false lock (a door locked before or on its test date, or locked while new homework for that
subject was already taken in).
