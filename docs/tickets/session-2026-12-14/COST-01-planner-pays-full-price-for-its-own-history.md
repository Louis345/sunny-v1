# COST-01: The Planner pays full price for its own conversation on every step

## What the owner saw
The API credit ran out in about a day. A human tutor may cost less than Sunny.

## What the log shows
- The Planner takes about 10 steps (turns) per board. The API keeps nothing between steps, so every step resends the whole conversation so far: instructions, the child's facts, and every earlier tool answer.
- The API bills text it has seen recently at about a tenth of the price, but only up to a marker the caller sets.
- `runPlannerToolLoop` (`src/engine/plannerToolLoop.ts:72`) sets that marker once, on the opening message. Each later step pays full price again for every earlier answer.
- Kiosk log, one board, step 8: `input=18995 cache_read=21684`. That's about 19k tokens at full price that the provider had already seen.
- Across one evening (3 boards, 44 Planner steps): about 637k input tokens billed at full price, against 822k read from cache. The Planner was roughly $5 of an estimated $10–12 evening.

## The fix (one rule, one place)
At each step, also mark the newest message, so everything up to it counts as already seen:
- Keep the marker on the opening.
- Move a second, rolling marker to the last block of the newest user message, and remove it from the one before. That's two markers, under the provider's limit of four, at any turn count.
- Send the text-only nudge as a content block so it can carry the marker too.

Nothing the Planner reads, decides or is offered changes. Same model, same tools, same facts.

## Done when
- [x] Failing test: `plannerToolLoop.test.ts` "caches the whole conversation so far ... (COST-01)" (red on main).
- [ ] Implementation makes it green; the whole tool-loop suite stays green.
- [ ] On the kiosk, one board's `[usage]` lines show `input=` staying at a few thousand per step instead of growing to ~20k, and `cache_read=` growing instead.
- [ ] Reported to the owner: full-price tokens per board before and after, from the log.

## Known side effect
Saved turns are replayed by request content after a restart (`runMathProviderStage`). A board that is mid-build when this deploys re-asks its next step once. Deploy only when nothing is generating, as always.

## Not in this ticket (owner's call)
- Reusing a game she already played well for ordinary stops instead of building a new Sonnet game each board. This changes what she sees.
- A per-board cost line in the log (all paid calls, not only the Planner), so cost is measured instead of estimated.
