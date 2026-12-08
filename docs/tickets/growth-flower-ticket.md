# Ticket: Growth flower on the report card

**Type:** Story · **Status:** draft, awaiting owner approval · **Size:** S (one component, one prop, one chart read)

**Summary:** Replace the `✓ 3 → 4` line on the end-of-board report card with a flower that grows toward a goal outline. The child's own right answers fall into the pot as water drops.

---

## Why
- Kid feedback: seeing what they got right is their favorite part of Sunny. A missing score feels like their work didn't count.
- The report card (`AdventurePreparationScreen`) already shows *what* she got right. The only progress signal is `✓ 3 → 4`, and a child can't read that (it breaks the pictures-not-text rule).
- She needs a goal she can see and reach, not just a count for this board.

## Before → after
| | Before | After |
|---|---|---|
| Report card header | "You did it!" + `✓ 3 → 4` | "You did it!" + flower in a pot on the left |
| Right answers (✓, ✨) | Chips | Same chips; each one sends a drop into the pot, and the flower grows a step |
| Helped answers (🤝) | Chips | Same chips; no drop (helped answers don't count toward the goal) |
| Missed (🌱) | Chip | Same chip; a seed lands beside the pot ("water me next time") |
| Goal | none | Dashed outline of the full bloom, visible from the first board |
| Companion | Elli's slot | Elli gets the result as a fact (grew / bloomed / thirsty) and reacts from her persona; no scripted line |
| Map-building steps | Bottom row | Unchanged |

No new screen, no button, no tap needed. It plays by itself in about 5 seconds while the next map builds.

## The six states (pictures, no text)
| # | State | What she sees | What causes it (from evidence) |
|---|---|---|---|
| 1 | Seed | A seed in the pot under the dashed outline | First board on this assignment |
| 2 | Growing | Drops fall, stem and leaves climb | Her own right answers |
| 3 | Bloom | Full flower with sparkles | Every item right on her own and passed a later-day check |
| 4 | Thirsty | Flower droops, soil turns dry, an empty drop bubble appears | Items are due for review (the spaced-repetition schedule) and not yet practiced |
| 5 | Wilted | Head hangs, petals fall, colour fades | Several review days missed, or later-day checks failed |
| 6 | Back! | One board of drops and it springs back up with sparkles | She practises the due items |

- **It never dies.** Wilted is the lowest state and one practice board always brings it back. A dead plant punishes the child; a thirsty one invites her back.
- **Height never goes down.** Height is what she has learned. Droop, dry soil and fading show what's due. Forgetting looks like thirst, not like losing ground.
- **Thirst comes from the schedule, not the calendar alone.** A day off with nothing due leaves it healthy; a skipped day with due items makes it thirsty. That keeps it honest.
- **She first sees thirst when she opens Sunny,** before the board: the drooping flower plus the drop bubble. Elli gets the fact and reacts from her persona.

## Placement
`web/src/components/AdventurePreparation/AdventurePreparationScreen.tsx`, the `ap-progress` block (currently around line 119). The flower takes the left column; the chip groups stay on the right.

## Component (reusable, subject-agnostic)
```ts
<GrowthFlower
  progress={0.62}        // 0..1 toward the goal
  before={0.5}           // where it was before this board (animates from here)
  dropsFrom={chipRefs}   // the own-correct chips that send a drop
  thirst={0 | 1 | 2}     // 0 healthy, 1 thirsty, 2 wilted: droops, never shrinks
  goal={{ kind: "test" | "mastery" | "unlock", date?: string }}
/>
```
- Knows nothing about subjects. The same component works for math, spelling, reading, science and history.
- Pure display. Never writes evidence (Law 14).

## Data (one function, built from the child chart, Law 12)
`growthFlowerFromChart(chart, assignmentId)`:
- **Goal** = the distinct items in the current assignment.
- **progress** = items she has gotten right **on her own** at least once ÷ goal.
- **before** = the same number before this board.
- **thirst** = 1 when items are due for review and not yet practiced; 2 when review days were missed repeatedly or later-day checks failed (thresholds are an open question).
- **Full bloom** = every item right on her own **and** passed a later-day check (proves she kept it, not just got it once).
- Helped answers, and answers where the answer was shown, never count.

## Acceptance criteria
1. The `✓ before → now` text no longer renders; the flower renders in its place.
2. One drop animates per own-correct chip (✓ and ✨). Helped (🤝) and missed (🌱) chips send none.
3. The flower's height matches `progress`; the dashed outline is always visible.
4. A helped-only board leaves `progress` unchanged.
5. The six states render from the data rules above. Thirsty and wilted droop the flower but never lower its height, and nothing ever kills it.
6. Full bloom only when every item is right on her own and passed a later-day check.
7. Same rendering for a math assignment and a spelling assignment (same props, different items).
8. The first board (no `before`) grows from a seed.
9. Elli receives the grew/bloomed/thirsty fact; no hard-coded speech.
10. With motion reduced, the flower shows its final state without the animation.
11. The board, the map steps and Let's go still work when chart data is missing; the flower falls back to the seed and the card still publishes (degrade, don't block).

## Tests first (Law 1)
- `growthFlowerFromChart` unit tests: own vs helped vs shown, before/now, thirsty, bloom rule, math and spelling fixtures (invented data only).
- `AdventurePreparationScreen` test: the `ap-progress` text is gone and the flower is present; drop count equals own-correct chips.
- Storybook stories: first board, mid-way, thirsty, full bloom.

## Out of scope (later tickets)
- Watering can filling during the board.
- A flower on each subject door.
- A garden or yard of finished blooms.
- A companion tool to show the flower during FaceTime.
- Closet unlocks tied to a bloom.

## Open questions for the owner
1. What happens at full bloom? It could be moved to a garden, a new seed for the next goal, and/or a closet unlock.
2. Is the goal the current assignment's items (proposed), or the test date?
3. Should helped answers give a small drop or none? Proposed: none.
4. Art: flat SVG like the mock, or Sunny's illustrated style?
