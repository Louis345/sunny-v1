# TUTOR-05: the tutor teaches what each child needs next, and proves it lasts

**Type:** feature (refine of the live tutor door) · **Status:** approved 12/21 (one PR; Crystal Chess and Classroom separate) · **Subject:** math first
**Source:** four-model review on 12/21 (Opus 5.5, Opus 5.6, Fable 5.2, Astra 6.3, cross-checked). Private notes hold the
child details; this ticket stays generic.

**Story:** As the parent, I want the tutor to pick the right next skill for each child, teach it, and check her on fresh
questions a week and a month later, so that I know Sunny really taught her something that stuck, not just that she
finished a game.

## What I get (the value, in the four models' words)

| Without the tutor | With the tutor |
|---|---|
| A game says "80%", but she may have learned the game, not the math | A plain, unseen check on a later day says whether the skill is really hers |
| "She did well this week" | Before score → after score → still there at day 30 and day 60, done alone |
| Every child gets the same kind of next step | A child who is behind closes the gap first; a child who is solid moves ahead of her class |
| We hope the games teach | Every game is graded by whether the skill shows up later, outside the game |
| A shiny prize for finishing | A prize for proven learning, and the reviews keep the skill from fading |

All four models agreed on the jobs: **(1) teach one skill and prove it lasts; (2) check that the instruments (games,
lessons, the checks themselves) really measure what they claim; plus one report card** that shows what was done alone,
with help, and what is unknown.

## The goal: when this ships, I can say these five things

1. **Proof she learned, not just the game.** A plain, unseen check on a later day says whether the skill is hers.
2. **A before and after I can trust.** Fair checks: wide answer ranges, fresh questions, blanks counted as "not
   answered", read aloud where her chart says tests are read to her. Before → after → day 30 → day 60, done alone.
3. **The right next step.** The tutor reads her whole record and picks: close a gap if she has one, move ahead if she
   is solid. Nothing is "forever untaught".
4. **A way to grade the games.** For each skill a game practised, the report puts the game's own first tries next to
   her later plain check, and says "agrees", "disagrees" or "not enough yet".
5. **Reviews that stop the skill from fading.** Reviews run on their due day even when there is no new prize.

## Success, written first (30-day trial, report on day 30)

1. Every new clock check draws answers across 10–55 minutes and past the hour.
2. No child gets a cold check on a skill the tutor is forbidden to teach; the comparison skill is retired, its history kept.
3. A review that is due opens the door for that review alone, even with no prize left; nothing promises a prize.
4. Checks are read aloud in the narrator voice (ElevenLabs) when her chart says tests are read; each answer records it.
5. The tutor report shows, per skill: before, after, day 30, day 60, and a games column (game first tries vs later check).
6. Every check, review and prize game reaches her chart.

Failure: any of these is still false on day 30, or a child is shown a question she was promised she would not get.

## Delivery: one PR

All of the above in one PR. Separate tickets, separate chats: **Crystal Chess** (the next prize) and **the Classroom**
(CLASSROOM-01).

## Owner decisions

- Should the Classroom also teach a brand-new idea at the start of a skill, or only rescue after a not-yet? (CLASSROOM-01
  says rescue only.)
