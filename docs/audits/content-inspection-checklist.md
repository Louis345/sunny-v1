# Content inspection checklist

Status: draft 2 for owner review, 2026-12-21. Not yet a contract. It adds no code.

Draft 1 was a ten-point pass/fail scorecard. Two models from two companies reviewed it against the real record and each
checked the other. Both said: keep the goal and the schedule, drop the pass/fail table, because the record cannot
support it yet. This draft is the result.

## The rule

Every piece of content, new or existing, states what it is for and has a working way to measure that. A piece that
cannot be measured does not go on a board. We cannot improve what we do not measure.

This follows `LEARNING_FEEDBACK_LOOP.md` (contract 64). Where they differ, the loop contract wins.

## Games are the treatment. The neutral check is the lab test.

A score inside a game never shows learning. Learning is shown only by a later answer, on her own, with no game, no help
and no decoration.

| Subject | The neutral check | Who writes it |
|---|---|---|
| Math | The tutor's blind checks and mastery tests (`src/bonus/blindCheck.ts`) | Code. Neither the Planner nor the tutor writes or sees the items. |
| Spelling | The quiet hidden-word check | Code, from the assigned words. |
| Both | The graded school test | The school. |

The tutor is a second AI. It gets her record and never the Planner's thinking, so it does not share the Planner's
biases. It also keeps one untaught comparison skill, which shows what happens with no teaching.

## What each kind of piece is for, and how it is measured

| Kind | What it is for | Its measure |
|---|---|---|
| Practice game | Learning | Words or skills she missed on her own come back right on a later neutral check. |
| Lesson or explainer | Teaching | The next neutral check after it. Help inside the lesson is expected and is not a failure. |
| Reward | Enjoyment | She picks it, finishes it and comes back to it. Never judged on learning. |
| Check | Measuring | Help status is known and no answer is shown before her try. |

## Three tiers

1. **Every piece, at any time: does it work, and is the record honest?**
   It was built and played, answers were recorded, help status is known, no answer was shown early, no defect.
   One sighting of a problem is enough to act.

2. **Standing formats and reused games, per child: does it teach?**
   Of the words or skills she first missed on her own, how many did she get right on her own on a later family day.
   Always shown as a fraction, with how many missed items got a later check at all.
   A single one-off game is played too little for this. It is judged on tier 1 and on its ingredients (below).

3. **The whole system, after each graded test.**
   Paper and school results, the gaps between practice days, and whether the Planner's and the tutor's own
   predictions came true.

## How the AI finds the patterns

- **A story line per word and per skill.** Neutral check before, which games touched it and how (tries, help, days),
  neutral check after.
- **Count words and skills, not children.** Each child is her own comparison across many items.
- **Judge the ingredients.** Each game declares what she does in it: types or taps, word hidden or shown, sound cue,
  return after a gap. A pattern found on an ingredient carries to every game that has it.
- **Read the mistake.** The exact wrong answer before and after, not only right or wrong.
- **Fair comparisons.** Some missed items go to one kind of game and some to another, then the same neutral check.
- **Score the bets.** Each written prediction is marked right or wrong by the neutral check.
- **Fill the blanks.** The neutral check goes first to items nobody has rechecked.

## Verdicts

The verdict words are the ones the code already uses: reuse, repair, enhance, retire, watch, new.

- Each inspection writes the facts, the counts and what is still unknown. The Planner and the owner decide.
- Retire when a defect cannot be repaired, or when a format fails tier 2 for that child once there is enough to tell.
- Watch is an honest verdict. It states what evidence would settle it.
- There is no fixed minimum count. Show the count and the range.
- Not used for 60 days is a reminder to inspect and decide. It is not a failure.

## Content that works

- Write down why it works, with the proof.
- An upgrade is a new version with the same core mechanic. The original always stays. A favourite is never rewritten.
- A new version does not replace the original on small numbers. Too little evidence of harm is not evidence that it
  is as good.

## When it runs

- Monthly, per child. Each run is saved so months can be compared.
- After each graded school test, tier 3 runs again.

## Holes to close before the first real run

These came out of the review. Each is a repair to measuring, not a new feature.

1. The tutor keeps its own record (`<child>/bonus/`), apart from the chart. Nothing joins tutor results to games.
2. Games and the tutor do not share skill labels. The tutor has eight named math skills; game answers do not carry them.
3. The tutor covers math only.
4. Practice games record their answers as practice, by design: the record never upgrades practice into her own work. The report labels them so, and a practice game is judged only by her later tries alone. Answers with help unknown outside practice are still a gap.
5. Most missed items never get a later check on her own.
6. A retire verdict is recorded but nothing takes the game off the shelf.
7. Rewards have no measure: chosen replays are not recorded.
8. The first audit scripts miscounted (retries, pooled children, day boundary, math items) and must be corrected.

## Limits

- These are patterns, not proof, until fair comparisons exist.
- A neutral check must never practise the exact items of an upcoming school test.
- With few children, every number is small. More children make the shared library cards stronger; the checklist
  itself does not change.

## Sources

1. Soderstrom & Bjork (2015). Learning versus performance: an integrative review. *Perspectives on Psychological Science* 10(2).
2. Roediger & Karpicke (2006). Test-enhanced learning. *Psychological Science* 17(3).
3. Dunlosky et al. (2013). Improving students' learning with effective learning techniques. *Psychological Science in the Public Interest* 14(1).
4. Cepeda et al. (2006). Distributed practice in verbal recall tasks. *Psychological Bulletin* 132(3).
5. Barnett & Ceci (2002). When and where do we apply what we learn? *Psychological Bulletin* 128(4).
6. Habgood & Ainsworth (2011). Motivating children to learn effectively. *Journal of the Learning Sciences* 20(2).
7. Kalyuga, Ayres, Chandler & Sweller (2003). The expertise reversal effect. *Educational Psychologist* 38(1).

Sources 1, 6 and 7 were checked against the web on 2026-12-21. The others are well-known works cited from memory.
