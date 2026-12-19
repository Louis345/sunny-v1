# TUTOR-02: practice as much as she wants, toward one prize

**Status:** audited 2026-12-19 by two AI companies, each checking the other; revised. Not built. Waiting for the owner's
go. Builds on TUTOR-01.

**Owner ask (2026-12-19):** "We have a meter, and every time that they do it, the meter just fills up, and if the meter
fills up, they get their test. So if they want to spam it, it's all good. They have to pass the test."

## What she sees

1. The prize on its stage, with one meter of **5 bars** under it.
2. She taps the door and practices. Every finished set lights a bar. She can do as many as she likes.
3. Meter full: the prize wraps up with a moon on it. Her test is there the next day. She can keep practicing.
4. Pass: the prize is hers. Not yet: same prize, new meter.

## The one rule for the door

**At most one check or test and one tutor lesson per session. Every other tap is practice.**

- A due check or test comes first, then a lesson that is ready, then practice.
- A lesson she left, one still being built, or one that failed to build never blocks practice.
- A check or test she left partway is finished before anything else opens.
- Practice opens once her first check on the taught skill is done.
- While an urgent homework focus runs, the door works as it does today.

## The meter

- A finished set or a finished lesson lights one bar. Checks light none.
- Always 5 bars. This also fixes the "0 of 0" meter a child sees before the tutor has made a plan.
- A blank answer does not count as an answer, a set lights its bar once, and the screen moves on only after the answer
  is saved.
- Guessing is allowed. The test protects the prize.
- A full meter is the only thing that opens the test. The tutor's "ready for test" shortcut goes away.
- **After a "not yet", one of the next 5 bars must be a tutor lesson.** Otherwise three guessed meters could fail three
  tests in a few days, which drops the skill for good (TUTOR-01) without her being taught.

## A practice set: 10 questions, one piece of logic

- Code writes and grades them, so a set is instant and makes no AI call. Drill and word problems are both in it.
- She sees right or wrong after each answer.
- **A miss comes back** as the same type with new numbers, two or three questions later and again at the start of her
  next set.
- The question on screen goes into the companion's screen record, so she can read it aloud or help if asked. On checks
  and tests she stays quiet, as today.
- Her answers go to the tutor the next time it makes a lesson. They do not reach it today.

## After a pass

- The tutor picks the next skill from her record, and the meter starts again.
- The passed skill rests until its day-30 and day-60 checks. If it slips, the tutor can pick it again.
- The passed skill and the comparison skill stay out of practice until those checks are done. The same comparison skill
  is kept for the next skill.
- **No next prize yet?** The stage shows the one she already won and practice goes on. Nothing is promised that does not
  exist. The owner gets one alert.
- **The prize on the stage is won only by passing its test.** Today one finished urgent homework lesson can also win it.

## What must change in the code

| Today | Change |
|---|---|
| Finished lessons drive the test, the gaps and the day-7/14/30 clock | Count sets in their own field, so practice never moves the lesson gaps |
| The day-7/14/30 clock starts at the first finished lesson | It starts at the first finished lesson or set, whichever is first |
| After a pass no new skill starts, and scores are stored by skill and checkpoint only | Give each run its own id, so a later run never inherits or overwrites old scores |
| The test avoids only earlier check questions | Save every practice question. The test avoids them, and practice avoids the numbers the day-0/7/14/30 checks use |
| Swapped facts (3 × 7, 7 × 3) count as different | Count them as the same, and report the reuse. Times tables have only 45 facts, so some reuse is certain |
| The tutor is told that finishing lessons wins the prize | Correct it: the meter opens the test, the test wins the prize |
| The win can play even if the prize was not granted | Play it only when the server says it was granted |

Already fixed separately: a full meter played the win celebration before the test (PR #124).

## What the science supports

| Finding | Limit |
|---|---|
| Extra problems in one sitting did not help maths scores 1 or 4 weeks later ([Rohrer & Taylor 2006](https://digitalcommons.usf.edu/psy_facpub/1770/)) | College students |
| Mixed problem types beat blocks on a later surprise test, 61% vs 38% ([Rohrer 2020](https://ies.ed.gov/ncee/wwc/Study/88770)) | 7th grade. Scores during mixed practice can drop, so lower practice scores are not a failure sign |
| For 3rd graders, spread-out maths practice helped at 1 week but was not shown to help at 6 ([2019](https://onlinelibrary.wiley.com/doi/full/10.1002/acp.3485)) | The closest evidence to these children, and it is modest |
| Promised prizes can lower interest in something already enjoyed ([Deci 1999](https://pubmed.ncbi.nlm.nih.gov/10589297/)) | Applies to the big prize too. Not tested on this app |

Mostly read from abstracts. **The one-night wait is our choice, not a research finding.** A pass means she can do it now.
We say a skill lasted only if it holds at day 30 and day 60.

## Success, written first

- **Number to watch:** first-try test passes out of tests taken, shown with the number of sets before each test. Many
  sets and few passes means she is tapping, not learning.
- 0 times the door refuses her while practice is possible.
- Sets she starts on her own, per week.
- Read 30 days after deploy. The day-30 results come later, so read those 45 days after the first pass.
- **The proof:** the taught skill's gain over the comparison skill at day 30. It shows that the door helped, not which
  part of it did. Two children is a hint. Flag any first check the companion talked through.

**Failure:** homework boards drop because she only does this, or 10 sets in a row pass no test. **Rollback:** the same
`SUNNY_BONUS_NODE` switch.

## Cut by the audit

A daily AI choice of question types, difficulty levels, fixed mixing percentages, small drops, the 8-bar meter, spelling
and prize-making by the system. Small drops, spelling and system-made games can each be their own ticket later.
