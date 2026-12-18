# NOTEBOOK-01 — The Planner starts every board from its own past notes on the child

## User story
As the owner, I want the tutor (Planner) to start every decision from what it already concluded about my child, so
that it does not rediscover the same thing about her on every new topic, from scratch.

## What happens today (seen in the record, LEARN-01 investigation, 2026-12-12)
- The Planner's conclusions about a child live as prose: each `theory_decided` row in a homework cycle carries its
  `reason`, its `experiment` (`trying` / `why` / `conclusionOnLast`) or an older `selfReview`; the planner journal
  repeats them; a few cross-week claims live in the chart (`learner.hypothesis`).
- The next-board opening (`src/engine/tutorOpening.ts`, REL-01) shows only the last bet of the current list. Earlier
  weeks are one line of titles (`pastWeeksLine`), with everything behind `read_past_weeks` (index, week, search,
  conclusions). Intake questions (math intake, spelling intake, the Teaching board) carry the same one line.
- The Planner rarely calls `read_past_weeks conclusions`. On one child's record, the same conclusion about how she
  answers (repeating a number she can see instead of working it out) was reached from scratch on four separate days
  across three math homeworks in twelve days. Each board starts stateless.

## Expected
Before every Planner decision (math and spelling; intake, Teaching board and every next board), code puts the
Planner's own earlier conclusions about this child near the top of the opening, under a plain title:
"What you concluded about her before (your own notes)". Each line: date · subject · homework · the conclusion in the
Planner's own words · what her first tries on her own did after it, when the record shows that · a claim's score
from code, when it is a scored claim. The Planner decides what to do with them. Everything else stays one look away.

## Decision (owner, 2026-12-12)
"The tutor's notebook, in the simplest form." Deterministic selection only: no summarizer, no new AI call.

## Selection rule (code, explainable)
- Source: the same past-weeks archive the question already reads (`readPastWeeks` over the canonical cycles, plus
  her scored claims from the chart), plus, on a next board, the current list's own earlier decisions (`pastWeekOf`).
- A note per decision: `experiment.why` (where the Planner states the pattern it sees), then a short
  `conclusionOnLast`; else the self-review's why + what it kept. A decision with only a reason has no note.
  Clipped to 280 characters. Scored claims (`learner.hypothesis`) are notes too, with code's status (subject
  "unknown" when its list is not in the archive).
- Order: same subject first; then lists that share one of her words or problems (or an operation sign) with this
  list, generic title words never counting; then newest first.
- At most 3 notes per earlier homework and 1 from the current one (its last bet is already on the page), so earlier
  lists get the room.
- The title says these are history to weigh, not instructions (no prohibition wording: the opening carries no do-not or never lines), and that code's counts are the record.
- Budget 2,400 characters for the whole section (today's REL-01 opening is about 14,500). Lines that do not fit are
  left out and counted in the closing line, which points to `read_past_weeks conclusions`.
- No history: no section at all.

## Frozen questions
A next-board question is frozen in `*-tools.question.json` with its prompt, so a saved decision replays unchanged.
Intake questions rebuild their prompt from a frozen past-weeks archive; an archive frozen before this change has no
`pageOneNotes` mark and replays without the section, so its saved turns keep their request hash (no
`provider_stage_request_changed`).

## Review of the PR (2026-12-12)
A reviewer ran the first version on a copy of real records: 5 notes, 3 of them bet scorecards from the current list,
and the repeated pattern only in passing. Fixed: why first, reason dropped, current list capped at 1, generic title
words ignored. Re-run on a read-only copy: 4 notes, about 2,000 characters, 3 from earlier lists, and the repeated
pattern named in two of them.

## Done criteria
1. A conclusion from an earlier homework appears on page one of a new homework's first decision (intake) and of a
   next board.
2. Ordering: same subject, then shared words, then newest; at most 3 per homework.
3. The section stays within the budget and says how many notes were left out.
4. Empty history renders nothing.
5. Log per decision: ` 🎮 [planner-notebook] [included|none|frozen-question|failed] child=… stage=… notes=n chars=c`;
   a reader failure leaves the page without the notebook.
6. An intake archive frozen before this change replays with the same prompt.

## Why the human caught it and the lab did not
The owner read the decisions side by side and saw the same discovery written four times. Logs could not show it:
each question logged its size and the tools it called, never whether a past conclusion was on its first page. The
lab's past-weeks tests asserted the opposite on purpose (contract 59: one line, the rest behind a tool), and checked
that the tool could find a conclusion, never that the Planner saw one without asking.
