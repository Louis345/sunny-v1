# TUTOR-01: the tutor door

**Owner ask (2026-12-19):** "fueled by space repetition ... ai picks a skill the kids see a prize they practice for x
amount of times once kid shows mastery test is applied if passed reward if failed start loop over."
Mock: the owner's "Tutor door mock" canvas (private claude.ai artifact). Builds on BONUS-03 (the tutor picks the skill).

## Why (human catch)

A child whose homework doors are all locked (test over, everything played) had nothing to do on the kiosk, and the
bonus star could not reach her: it only drops after a finished board stop. The tutor's review already exists as the
bonus. It needs its own door. This is a refine: the star moves from the board to a door, and nothing new is invented
for the child to learn.

Why logs did not catch it: a locked hallway logs `[subject-door] [refused]` and looks correct. Nothing says "this
child has nothing at all to do". Why the lab missed it: no invariant says a hallway always offers at least one open
door while review is due.

## The loop (seven screens, as in the mock)

1. **Hallway:** a third door beside the subject doors, with a star. It glows when a visit is due and sleeps
   (moon) when the next visit is days away. Homework doors keep their own rules (DONE-01, DONE-02).
2. **Prize reveal:** first visit only. The tutor picks the taught skill and the untaught comparison from her chart
   (BONUS-03). Day-0 blind checks on both, then the curtains, the prize video and the empty meter.
3. **Practice:** the tutor's lesson. Finishing lights one bar, whatever the score.
4. **Come back later:** the tutor's spacing (its own days, as today's cycle plan). The door sleeps until the next
   visit is due.
5. **Mastery test:** when the tutor says she has it (a new field in its delivery: `readyForTest`), or when the last
   planned visit is done. 10 new code-written blind-check items. The tutor never writes or sees them.
6. **Pass:** the prize unlocks and the ceremony plays once (existing).
7. **Not yet:** the bars reset, the prize stays in sight, and the tutor gets the miss (which items, near vs far) and
   writes a new plan. She never sees a failing score. Bounded: at most 3 loops on one skill, then the tutor must
   pick a different skill, and the owner gets one parent alert.

**Pass rule (code):** at least 8 of 10 on the mastery test, including at least 3 of the 4 word problems. A high
score on drills alone is not mastery.

## What exists vs what is new

- **Exists (reuse, do not rebuild):** the skill pick and menu (BONUS-03), the code-written blind checks, the
  cycle/meter/prize/ceremony, the tutor lessons and its spacing plan, the verdict report, the ElevenLabs voice.
- **New:** the door in both hallways (flat and 3D) and its states (glowing, sleeping, locked when the bonus is off
  for the child); the mastery test trigger; the pass rule; the "not yet" loop with its 3-loop bound; the
  after-pass retention checks (below).
- **Removed:** the bonus star dropping onto a board after a finished stop (the door replaces it).

## How we know it is long-term skill, not a good day (success, written first)

1. **Retention:** after a pass, blind checks on the taught skill and the untaught one at day 30 and day 60 after
   the pass, with no teaching on that skill in between. Code-written, never-seen numbers.
2. **The number to watch:** retention gain = (taught at day 30 after pass − taught at day 0) − (untaught at the same
   day − untaught at day 0). Above zero and still above zero at day 60 = the tutor taught something that lasted.
3. **Meaning, not procedure:** the word-problem half of each check is reported on its own. A drill gain with no word
   problem gain is flagged.
4. **School work:** her graded school work on that skill after the pass (from intake): fewer misses on that skill.
   Reported, not used as a gate.
5. **The tutor's bets:** its expected score before each lesson vs what she scored, logged per loop.

Report: `valueReport --tutor-door` prints, per child and per loop: skill, why, loops, test score (near/far),
retention gain at day 30 and 60, and the tutor's bet vs result.

## 30-day check (2027-01-18)

- Each enabled child opened the tutor door on at least 3 days when her homework doors were locked.
- At least one loop reached the mastery test.
- No child saw a failing score; no loop ran past 3 on one skill.
- The day-30 retention gain is reported for any pass (may be too early to judge; say so plainly).

**Rollback:** if the door hides or blocks a homework door, or a child is shown a fail, turn it off (the same
`SUNNY_BONUS_NODE` switch) and revert.

## Out of scope

New prizes, a store, more menu skills, spelling skills (math menu only for now), and reward changes.
