# TUTOR-02: practice as much as she wants, toward one prize

**Type:** feature refinement · **Status:** waiting for the owner's go · **Builds on:** TUTOR-01 (the tutor door, live)

**Story:** As a child, I can open my tutor door and practice as much as I want, and see how close I am to my prize.

## What we are delivering

Today the tutor door lets her do one thing per session, then goes to sleep. After this ticket:

1. The door stays open for as much practice as she wants.
2. Each finished practice set lights one of 5 bars.
3. Five bars earn her a test the next day.
4. Passing the test wins the prize (chess first) and starts the next skill.
5. Skills she passed come back as a surprise check 30 and 60 days later.

## What it looks like

Mocks, not the finished screens.

![Eight screens: hallway, prize and meter, practice set, bar lights up, meter full with a moon, next-day test, pass, not yet](img/tutor-02-mock.png)

## Where the skill comes from

The AI tutor reads her record and picks the skill she most needs, from 8 maths skills the app can already write and
grade questions for: rounding, 3-digit addition, 3-digit subtraction, multiplication facts, division facts, multiplying
by tens, area of rectangles and elapsed time. It knows only what is in her record. Spelling is not in this ticket.

## How often

| What | How often |
|---|---|
| Practice set (10 questions) | As many as she wants, any day |
| Tutor lesson (the AI teaches) | At most one per session, on days the tutor chooses |
| Test for the prize | Once per full meter, the next day at the earliest |
| If she does not pass | Fill 5 bars again, one of them a tutor lesson. After 3 misses on one skill, the tutor switches skills and the owner gets an alert |
| Surprise check on a passed skill | Day 30 and day 60 |

Fastest win: 5 sets today, pass the test tomorrow.

## Done when

- [ ] After a check, lesson or practice set, the door still opens to practice in the same session.
- [ ] A finished set or lesson lights exactly one bar. A check lights none. The meter always shows 5 bars.
- [ ] Right or wrong shows after every practice question. A miss comes back with new numbers later in the set, and again
      at the start of the next set.
- [ ] A blank answer does not count, and an answer is saved before the next question appears.
- [ ] A full meter shows the wrapped prize, never the win. The test opens the next day, never the same day.
- [ ] Passing is 8 of 10 with at least 3 of the 4 word problems. Only a pass wins the prize on the stage.
- [ ] After a "not yet", the next test needs at least one tutor lesson among the 5 bars.
- [ ] After a pass, the tutor picks a new skill and a new meter starts. With no new prize ready, the stage shows the one
      she won, practice goes on, and the owner gets one alert.
- [ ] A lesson she left, or one still building or broken, never blocks practice. A check or test she left is finished first.
- [ ] The companion can see a practice question and help. She stays quiet on checks and tests.
- [ ] The tutor gets her practice answers before it makes the next lesson.

## Not in this ticket

Spelling, small drops along the way, new prize games, and the system making its own games. The owner makes the second
prize game; chess is the only one today.

## How we will know it worked

- **Main number:** first-try test passes out of tests taken, next to the sets she did before each one. Many sets and few
  passes means tapping, not learning.
- **Did it last:** does the skill still hold at day 30, compared with a skill we did not teach?
- **It failed if** homework boards drop because she only does this, or 10 sets in a row lead to no pass.
- Read 30 days after deploy. Day-30 checks are read 45 days after the first pass.
- **Turn it off:** the same `SUNNY_BONUS_NODE` switch.

<details><summary>For the builder: what changes in the code</summary>

Practice opens once her first check on the taught skill is done. During an urgent homework focus the door works as today.
The passed skill and the comparison skill stay out of practice until their day-60 checks; the same comparison skill is
kept for the next skill. The tutor's "ready for test" shortcut goes away: only a full meter opens the test.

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

</details>

<details><summary>The research behind it</summary>

| Finding | Limit |
|---|---|
| Extra problems in one sitting did not help maths scores 1 or 4 weeks later ([Rohrer & Taylor 2006](https://digitalcommons.usf.edu/psy_facpub/1770/)) | College students |
| Mixed problem types beat blocks on a later surprise test, 61% vs 38% ([Rohrer 2020](https://ies.ed.gov/ncee/wwc/Study/88770)) | 7th grade. Scores during mixed practice can drop, so lower practice scores are not a failure sign |
| For 3rd graders, spread-out maths practice helped at 1 week but was not shown to help at 6 ([2019](https://onlinelibrary.wiley.com/doi/full/10.1002/acp.3485)) | The closest evidence to these children, and it is modest |
| Promised prizes can lower interest in something already enjoyed ([Deci 1999](https://pubmed.ncbi.nlm.nih.gov/10589297/)) | Applies to the big prize too. Not tested on this app |

Mostly read from abstracts. **The one-night wait is our choice, not a research finding.** A pass means she can do it now.
We say a skill lasted only if it holds at day 30 and day 60.

What it means here: spreading practice out helps, but for children this age the help may fade. That is why a pass is not
the end, and the skill is checked again at day 30 and day 60.

</details>

Audited 2026-12-19 by two AI companies, each checking the other, before this rewrite. Two rules were added after the
audit and were not checked: the lesson after a "not yet", and the prize being won only by its test.
