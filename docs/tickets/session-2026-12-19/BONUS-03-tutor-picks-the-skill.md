# BONUS-03: the bonus tutor picks the skill from her chart

**Owner decision (2026-12-19):** "let the ai determine what she needs to learn", option A: the tutor picks from a menu of
skills whose blind checks are written by code.

## Why

The bonus experiment had one skill fixed in code for every child (rounding taught, three-digit subtraction as the
untaught comparison). That was the owner's pick for the first child. A second child would be taught rounding
whatever her record says. Freedom first: the tutor reads her chart and picks.

The blind checks stay code-written. The tutor never writes or sees the items that measure its own teaching, so a
gain on the taught skill against the untaught one is still honest evidence (Law 13, LEARNING_FEEDBACK_LOOP.md).

## What changes

- **Menu:** blind checks for six more grade-3 skills join the two that exist: three-digit addition, multiplication
  facts, division facts, multiplying by multiples of ten, area of rectangles, elapsed time. Each check is still
  6 near-transfer and 4 far-transfer items, seeded per child, skill and checkpoint, with no item repeated across
  day 0, 7, 14 and 30.
- **Pick:** before her first day-0 check, the tutor gets her chart and the menu and returns a taught skill, an
  untaught comparison skill and why. This is one small tool call on the tutor model. Code checks that both skills are
  on the menu and differ. A failed or invalid pick shows "not ready", the same as a failed lesson. There is no silent
  fallback to rounding.
- **The pick is saved** in her bonus state and logged as a `skills_picked` event. Day-0 checks, the cycle, the lessons
  and the verdict all use it.
- **Unchanged:** the star, the curtains with the prize video, the meter, the tutor's lessons, urgent focus, and any
  child whose experiment already started. A state with a cycle or with checks already taken keeps its skills
  (rounding and subtraction), so a running experiment is never switched partway through.

## Success (written first)

- A newly enabled child gets `[bonus] [skills] [picked] taught=<menu skill> control=<menu skill>` and then her
  day-0 checks on exactly those two skills.
- No running experiment changes skill (its taught skill before and after deploy is the same).
- The pick costs under $0.50 (logged).

## 30-day check (2027-01-18)

For each child enabled after this ships: is the picked skill one her chart shows a gap in? Owner reads the `why`.
Did she finish the day-0 checks and at least one lesson? Rollback if a pick is off-menu, or a running experiment
switched skill.
