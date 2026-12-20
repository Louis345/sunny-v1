# TUTOR-02: practice as much as she wants, toward one prize

**Type:** feature refinement · **Status:** approved by the owner 2026-12-19, building · **Builds on:** TUTOR-01 (the tutor door, live)

**Story:** As a child, I can open my tutor door and practice as much as I want, and see how close I am to my prize.

## What we are delivering

Today the tutor door lets her do one thing per session, then goes to sleep. After this ticket:

1. The door stays open for as much practice as she wants.
2. Each finished practice set lights one of 5 bars.
3. Five bars earn her a test the next day.
4. Passing the test wins the prize (chess first) and starts the next skill.
5. Not passing starts the loop again: the tutor studies what she missed, and her companion teaches it in the Classroom.
6. A skill she passed keeps coming back in small reviews, further and further apart, until it is mastered.

## What it looks like

Mocks, not the finished screens.

![Ten screens: hallway, prize and meter, practice set, bar lights up, meter full with a moon, next-day test, pass, not yet, Classroom lesson, old skill in a set](img/tutor-02-mock.png)

## Where the skill comes from

The AI tutor reads her record and picks the skill she most needs, from 8 maths skills the app can already write and
grade questions for: rounding, 3-digit addition, 3-digit subtraction, multiplication facts, division facts, multiplying
by tens, area of rectangles and elapsed time. It knows only what is in her record. Spelling is not in this ticket.

## If she does not pass: the Classroom

1. The tutor reads the test she just took: each question she missed and what she answered. (Today it gets only "drill or
   word problem, right or wrong".) Those questions are never used again.
2. It works out what she is struggling with and writes a Classroom lesson on that. What to teach and how is its call.
3. Her companion teaches it at the chalkboard. The lesson lights one of the 5 new bars. Practice can light only 4 of them,
   so one always waits for the lesson.
4. She fills the rest and takes a new test. Passing it after the lesson is how we see whether the teaching helped.

**Every Classroom lesson is tracked as an intervention**, so we can tell whether it teaches. One record per lesson, kept
in her chart:

| Saved | Example |
|---|---|
| What she missed, and what the tutor thinks is behind it | Rounds down every time |
| How the lesson taught it | Number line, which ten is closer |
| Test before, test after | 5 of 10, then 8 of 10 |
| Did it last | Day-30 and day-60 checks |

The tutor reads these records before its next lesson, so it can see what worked for her and what did not. What it does
with them is its call. Practice sets between the lesson and the next test can help too, so a better score is a good sign
for the lesson, not proof.

The Classroom already runs on homework boards, but its two lessons were made by hand. New here: the tutor writes the
lesson as a Classroom script in place of its usual page, so this adds no extra AI call, and the Classroom opens from the
tutor door.

## After she passes: spaced repetition until it is mastered

- The skill comes back as 2 or 3 questions inside a normal practice set, after about **3 days, then 7, then 14**.
- 3 questions each time. All right: the next wait is longer. Any wrong: back to the wait before (never under 3 days).
- Full surprise checks at **day 30 and day 60**. Pass both and the skill is **mastered**: reviews stop.
- Miss one and the reviews start again at 3 days, with new day-30 and day-60 checks counted from that miss. The tutor can
  pick the skill again. She keeps the prize she won.
- If she is not there on the day, the review waits for her next set.
- 3, 7 and 14 are starting guesses, to be adjusted from her results.

## How often

| What | How often |
|---|---|
| Practice set (10 questions) | As many as she wants, any day |
| Tutor lesson (the AI teaches) | At most one per session, on days the tutor chooses |
| Test for the prize | Once per full meter, the next day at the earliest |
| Big curtain show | Once per prize. After that, the stage with her bars appears right away |
| If she does not pass | Fill 5 bars again, one of them a Classroom lesson on what she missed. After 3 misses on one skill, the tutor switches skills and the owner gets an alert |
| Review of a passed skill | 2 or 3 questions inside a set, after about 3, 7 and 14 days |
| Surprise check on a passed skill | Day 30 and day 60 after the pass |

Fastest win: 5 sets today, pass the test tomorrow.

## Done when

- [ ] After a check, lesson or practice set, the door still opens to practice in the same session.
- [ ] The prize and her bars show every time she opens the door. The big curtain show plays once per prize.
- [ ] A finished set or lesson lights exactly one bar. A check lights none. The meter always shows 5 bars.
- [ ] Right or wrong shows after every practice question. A miss comes back with new numbers later in the set, and again
      at the start of the next set.
- [ ] A blank answer does not count, and an answer is saved before the next question appears.
- [ ] A full meter shows the wrapped prize, never the win. The test opens the next day, never the same day.
- [ ] Passing is 8 of 10 with at least 3 of the 4 word problems. Only a pass wins the prize on the stage.
- [ ] After a "not yet", the tutor gets each missed question with her answer, and no later test reuses those questions.
- [ ] After a "not yet", the next test needs a finished Classroom lesson among the 5 bars. If the lesson cannot be built
      or breaks while she plays it, the tutor's usual lesson counts instead. If that fails too, practice fills the last bar,
      so she is never stuck.
- [ ] Each Classroom lesson leaves one record: the misses, the approach, the test before, the test after, and the day-30
      and day-60 results. The tutor gets these records before it makes the next lesson.
- [ ] In a Classroom lesson, the answer is never on screen while she is being asked.
- [ ] A passed skill comes back inside practice sets when its review is due. Right moves it further out, wrong moves it
      back. Passing day 30 and day 60 marks it mastered and stops the reviews.
- [ ] After a pass, the tutor picks a new skill and a new meter starts. With no new prize ready, the stage shows the one
      she won, practice goes on, and the owner gets one alert.
- [ ] A lesson she left, or one still building or broken, never blocks practice. A check or test she left is finished first.
- [ ] The companion can see a practice question and help. She stays quiet on checks and tests.
- [ ] The tutor gets her practice answers before it makes the next lesson.

## Build order

1. **What she touches the first day:** open door, 5-bar meter, practice sets, one-time curtain show, next-day test.
2. **After a pass:** next skill, reviews, mastered.
3. **After a "not yet":** the missed questions go to the tutor, the Classroom lesson and its record. Until this lands, the
   tutor's usual lesson takes its place.

A test can come the day after part 1 goes live, so parts 2 and 3 follow right behind it.

## Not in this ticket

Spelling, small drops along the way, new prize games, and the system making its own games. The owner makes the second
prize game; chess is the only one today.

## How we will know it worked

- **Main number:** first-try test passes out of tests taken, next to the sets she did before each one. Many sets and few
  passes means tapping, not learning.
- **Did it last:** does the skill still hold at day 30, compared with a skill we did not teach? This now measures
  the tutoring and the reviews together.
- **It failed if** homework boards drop because she only does this, or 10 sets in a row lead to no pass.
- **Did the Classroom help:** test score before the lesson vs after it.
- **We read the results** 30 days after deploy. Day-30 checks are read 45 days after the first pass.
- **Turn it off:** the same `SUNNY_BONUS_NODE` switch.

<details><summary>For the builder: what changes in the code</summary>

Practice opens once her first check on the taught skill is done. During an urgent homework focus the door works as today.
The comparison skill stays out of practice until its day-60 check, and is kept for the next skill. The passed skill is
no longer kept out: TUTOR-01's "no teaching between retention checks" is replaced by the reviews, and the facts the tutor
is given must say so. The tutor's "ready for test" shortcut goes away: only a full meter opens the test.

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
audit and were not checked: the lesson after a "not yet", and the prize being won only by its test. The reviews and the Classroom
lesson were added later the same day at the owner's request and were not audited either.
