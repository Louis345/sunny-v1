# TUTOR-02: practice as much as she wants, toward one prize

**Status:** draft for audit. Nothing here is built. Builds on TUTOR-01 (the tutor door).

**Owner ask (2026-12-19):** "We have a meter, and every time that they do it, the meter just fills up, and if the meter
fills up, they get their test. So if they want to spam it, it's all good. They have to pass the test."

## Why

A child finished her visit and asked for another. The door went to sleep instead: one visit per session, then days of
waiting. She also could not see how far away the prize was. Wanting more practice should never meet a closed door.

## What she sees (one picture, no reading)

1. **The prize on its stage**, like a game show. She always knows what she is playing for.
2. **One meter under it.** Every practice set fills it a little. She can do as many sets as she likes.
3. **Meter full:** the prize wraps itself up with a moon on it. Her test is there the next day.
4. **The test.** Pass: the prize is hers, and the next prize comes on stage. Not yet: the same prize, a new meter.

That is the whole game. Spacing, lessons, skill picks and old-skill reviews happen behind the one door and are never
explained to her. The door does not sleep while there is something to practice, so it needs no countdown.

## What is behind the door

She taps the same door every time. Code decides what opens, first match wins:

1. A check that is due (day 7/14/30, a day-30/60 retention check), or her test.
2. A tutor lesson that is due: the AI teaches, with its own gaps between lessons.
3. Otherwise a **practice set**, as many as she wants.

A finished lesson and a finished practice set each fill one step of the meter. Eight steps fill it (a starting guess).
Checks do not count.

## How a practice set is made (not random)

Code writes the questions and grades them, so a set is instant and costs nothing. Three things choose *which* questions:

| Who | Decides |
|---|---|
| The tutor (AI), at most once a day | Which question types to work on, from her actual misses. It reads results; it does not write these questions |
| Code, inside the set | What comes next, from the answer she just gave |
| Her record | Which older skills come back |

Rules inside a set. The numbers are starting guesses to tune, not findings:

- **10 questions, new numbers.** She learns the skill, not the answers.
- **A miss comes back** 2 or 3 questions later as the same type with new numbers, and again at the start of her next set.
- **Right or wrong is shown after each answer.** (On checks and the test, only at the end.)
- **Mixed:** about a third word problems, and about a quarter from skills she has already passed.
- **Harder when it is easy, easier when it is not.** This needs difficulty levels, which the question code lacks today.
- **Under half right on first tries:** stop drilling. Repeating a misunderstanding does not fix it, so the tutor is asked
  for a lesson on that question type.

**Two fences:**

- Practice never shows a question reserved for a check or a test. Where a skill has too few facts for that (times
  tables), the report says how many were reused.
- The comparison skill is never practiced here, or we lose the proof that the tutor is what helped.

## What the science says, and how sure we are

| Finding | What we do with it | How sure |
|---|---|---|
| Extra problems crammed into one sitting did not help maths scores 1 or 4 weeks later; spreading them out helped at 4 weeks ([Rohrer & Taylor 2006](https://digitalcommons.usf.edu/psy_facpub/1770/)) | Spamming is allowed but never counts as proof; the test waits a night and checks come back at day 30 and 60 | College students, one problem type |
| Mixed problem types beat blocks of one type on a later surprise test, 61% vs 38% ([Rohrer et al. 2020](https://ies.ed.gov/ncee/wwc/Study/88770)) | Word problems and older skills are mixed into each set | Strong trial, but 7th grade |
| Practise until right, then again on later days, gives less forgetting ([successive relearning](https://journals.sagepub.com/doi/full/10.1177/09637214221100484)) | A miss returns in the set and in the next one | Mostly facts and vocabulary; we found no direct maths evidence |
| The best gap grows with how long it must last ([Cepeda et al. 2008](https://pubmed.ncbi.nlm.nih.gov/19076480/)) | The tutor's gaps grow; checks at day 30 and 60 | Adults, facts |
| Promised prizes can lower interest in something a person already enjoys ([Deci et al. 1999](https://pubmed.ncbi.nlm.nih.gov/10589297/)) | Small rewards come second, and are measured (below) | 128 studies, debated |

Read from abstracts and summaries, not the full papers. The auditor should check them.

**The honest limit:** a pass the day after filling the meter shows she can do it now. It does not show mastery. Mastery
is claimed only when the skill still holds at day 30 and again at day 60.

## The loop after a pass

- The next prize comes on stage and the tutor picks the next skill from her record: the weakest, or one not seen for
  months.
- The old skill's day-30 and day-60 checks appear behind the same door. Holds: it rests. Slips: it goes back in the
  queue, and the prize she won stays hers.
- Every answer goes back to the tutor, so its next pick and next lesson start from what happened.
- **Not yet:** TUTOR-01's rules stay (new plan from her misses, at most 3 loops on one skill, then a different skill and
  one parent alert).

## Prizes

- **Big prizes are games the owner makes with AI.** Chess is the first, and the only one today. They go on a shelf in
  order.
- **The next one must exist before the first is won.** If the shelf is empty, the stage shows a covered prize, practice
  still counts, and the owner gets one alert.
- **Later, its own ticket:** once there are at least 3 games the children like, use them as examples so the system can
  propose new ones for the owner to approve.

## Small rewards along the way: second, on purpose

The owner's pull: in World of Warcraft you chase the big sword, but small drops along the way feel good too. The risk:
this child asked for more before any small reward existed, and paying for it could weaken that.

- **Phase 1, 14 days: the meter only.** Count the sets she starts on her own.
- **Phase 2, 14 days: a small surprise after some sets.** Existing common items and coins only, never announced
  beforehand, never the big prize.
- **Keep the drops** only if sets per day rise and first-try accuracy does not fall.

Two children and one before/after is a hint, not proof.

## Build order

1. The loop: practice sets, meter, the one-night wait, the test.
2. The next skill and the prize shelf.
3. Small drops.
4. Spelling, with her old words.

A loop already running keeps its prize, its skill and its filled bars.

## Success, written first (check 30 days after deploy)

- **Number to watch:** skills that still hold at day 30 after a pass, compared with the untaught skill. This is
  TUTOR-01's retention gain.
- She never meets a closed door while something is left to practice. Target: 0 refusals in the log.
- Sets started on her own, per child per week.
- Test pass rate after a one-day fill vs a fill spread over 3 or more days. If one-day fills pass but slip at day 30,
  the meter must start needing separate days.
- No practice question ever appeared on a check or test, apart from the reported small-fact-set reuse.

**Failure:** homework boards drop because she only does this, or first-try accuracy falls while sets rise (tapping for
the meter). **Rollback:** the same `SUNNY_BONUS_NODE` switch.

## Questions for the auditor

1. Is one night enough before the test, or should the meter need practice on at least 3 separate days?
2. Is 8 practice sets or lessons a sensible meter? It is a guess.
3. Can she fill the meter by tapping anything? Should a set count only with a minimum of honest first tries?
4. Do the inside-the-set rules match the evidence for 3rd graders, including children who find reading hard?
5. What here is more complicated than it needs to be? What would you delete?
6. Does the comparison skill still prove anything once practice is unlimited on the other skills?

## Out of scope

New prize games, system-made games, new store items, changes to homework boards.
