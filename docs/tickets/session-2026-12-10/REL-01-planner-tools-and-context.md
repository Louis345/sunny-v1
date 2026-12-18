# REL-01: Planner works like a tutor's notebook: 4 tools, a short opening, long memory on demand

## User story
As a parent, I want the Planner to plan each board the way a good tutor plans a session: knowing the goal and the
deadline, where she stands on each word or skill, what was tried last time and whether it worked, and looking up
details only when it needs them, so that every board is a logical next step toward the test, and the plan does not
get worse as her history grows.

## What a human tutor does before a session (the model we copy)
1. **Goal and clock:** what the test covers and how many days are left.
2. **Where she stands, one line per word or skill:** solid, shaky, missed, not seen yet, and when it was last practiced.
3. **Last bet and result:** "I tried X because Y, expected Z; she got W." Keep, change or drop it.
4. **The child:** what holds her attention now, her energy, her accommodations.
5. **A review schedule:** shaky items come back at growing gaps; in the last days, the weakest items daily.
6. **Looks things up only when needed:** an old worksheet, an earlier game, a past week. Never rereads every page of the file.

Long-term memory lives in the chart and the Planner's journal, not in the prompt. The prompt is the one-page summary.

## Today (seen in the 12/10 logs and code)
- 16-17 tools per next-board decision (`spellingSuccessorTools.ts`, `recordDoorTools`).
- Opening question about 86k characters plus about 33k characters of tool definitions, growing with every board
  (board 15 carried 14 boards of history).
- Allowed-value lists (every past game and word) live inside the tool schemas: the provider rejects the strict grammar
  as too large on most decisions; the loop retries with provider checks off (`plannerToolLoop.ts`).
- 2 of 7 turns on board 15 were spent fixing tool mistakes.
- No size log per turn; no measure of what the Planner actually reads.

## Scope
1. **Measure first:** log per board the opening size, each turn's added size, and which record sections the Planner read.
2. **Four tools:** `look` (any part of her record, journal, past weeks, shelf, board wording, a page at a time),
   `decide` (status, reason, forecast, daily goal, notes for parents, verdicts on games), `build` (add, change or remove
   a step, a problem, an explainer, a reward break), `finish`.
3. **Allowed-value lists move out of the schemas** into the opening facts; code keeps validating every answer.
4. **One-page opening (the tutor's summary):** goal and days left, a per-item status table, last bet and result, the
   child's current interests and accommodations, items due for review. Everything else is reachable with `look`.

Out of scope: game-builder speed, safe retries, keep-awake, build ahead (separate tickets).

## The four tools (production descriptions, shown to the model as written)
Every description says what it does, when to use it, when not to, what it returns, and its errors.

### `look`
**Does:** Reads one part of her record from the chart database: per-item status (solid, shaky, missed, unseen, last
practiced), past attempts, the Planner's journal (past bets and results), past weeks, her shelf of games she played
with her first-try results, the exact wording a past board showed her, her talk and interest facts, and parent notes.
Lists come a page at a time (`offset`, `limit` up to 50).
**Use when:** the opening summary does not answer something you need for this board: why an item is shaky, what a past
game made her produce, whether your last bet worked, what she said she likes.
**Do not use:** to reread what the opening summary already gives you; to page through a whole section "just in case";
more than once for the same page.
**Returns:** `{ section, total, offset, rows }`, or `{ section, value }` for a single fact. Every row carries its date
and source.
**Errors:** `unknown_section` (lists the valid sections; pick one, do not retry the same name), `out_of_range`
(offset past the end; the total is given), `record_unavailable` (temporary; retry once, then plan without it).

### `decide`
**Does:** Records your decision for this board: status, the reason in one or two sentences, your forecast (what score
you expect and on what), the daily goal, and optionally notes for her parents and your verdict on any game she played.
Calling it again replaces the earlier decision.
**Use when:** first, after reading what you need, before `build`; again if what you learn while building changes the plan.
**Do not use:** to write the board's stops (that is `build`); to leave notes unrelated to her learning.
**Returns:** `{ saved: true, missing: [...] }`: the fields still needed before `finish`.
**Errors:** `invalid_field` (names the field and the allowed values; fix and call again), `forecast_missing` (an
academic board needs a forecast; add it and call again).

### `build`
**Does:** Changes the board's stops, one action per call: `add` a stop (a game from the menu with her items, a
problem you write with its arithmetic, an explainer page, or a reward break), `change` a stop, `remove` a stop, or set
the order. Code computes every answer key and checks every item against her assignment.
**Use when:** after `decide`, to place each stop the decision calls for.
**Do not use:** before `decide`; to reuse a game she has not played (only games on her shelf can be rebuilt); to invent
items outside her assignment, except problems written with `add` and their arithmetic.
**Returns:** `{ step_id, role, items }` for the stop, plus the board so far in one line per stop.
**Errors:** `decide_first` (call `decide`, then this again), `unknown_item` / `unknown_game` (lists close matches;
pick from them, do not retry the same id), `not_allowed` (says why, for example a Quest must be a generated game;
choose differently, do not retry as is), `invalid_input` (names the field; fix and call again).

### `finish`
**Does:** Shows the board exactly as she will see it, once, next to your change list. Call it again to accept.
**Use when:** every stop the decision needs is placed.
**Do not use:** to check progress mid-build (the `build` reply already shows the board so far).
**Returns:** first call: the preview and any problems. Second call: `{ finished: true }`.
**Errors:** `incomplete` (lists exactly what is missing; fix with `decide` or `build`, then call again).

## Errors and retries
Every tool error is a `tool_result` with `is_error: true` whose content is one JSON object (structured, never free text):
`{ "category", "code", "message", "fix", "retryable" }`.

| `category` | Meaning | `retryable` | The Planner should | Codes |
|---|---|---|---|---|
| `transient` | Sunny could not do it right now (record not readable) | true | call again once, then plan without it | `record_unavailable` |
| `validation` | The input is wrong or out of order | true | fix the named field or call the named tool first, then call again | `unknown_section`, `out_of_range`, `invalid_field`, `invalid_input`, `forecast_missing`, `decide_first`, `unknown_item`, `unknown_game`, `incomplete` |
| `business` | The input is valid but a learning or safety rule forbids it | false | choose something else; never resend as is | `not_allowed` |
| `permission` | The Planner may not touch this (another child, a locked record) | false | stop that line; tell the parents with `decide` notes if it matters | `not_permitted` |

- `message` says what went wrong in one sentence; `fix` says the next step in one sentence and names a real tool or
  field. Each code has a test that it is returned with its category and that its `fix` names a real next step.
- A successful call never sets `is_error` and never carries a `category`.
- Tool descriptions list their codes by category, so the model knows before calling what can go wrong.
- **Provider and network failures are never the Planner's business.** A rejected grammar, a timeout, or an uncertain
  outcome is handled by code (safe retries are REL-02). The Planner never sees them.
- **The "grammar too large" rejection should stop happening.** After this ticket it is an alarm, not a quiet
  fallback: it logs `[planner-tools] [grammar-too-large] [alarm]` and alerts, and a test keeps the schemas under the
  limit.

## Success criteria (each checked by a test or a log line)
| # | Criterion | How it is checked |
|---|---|---|
| 1 | The Planner has at most 5 tools at every stage | Unit test fails over 5 |
| 2 | No `strict-grammar-too-large` for a 15-board, 60-word fixture; provider checks stay on | Unit test on serialized tool size + kiosk log |
| 3 | The opening does not grow with history: board 15's opening is within 20% of board 3's | Fixture test with 3 and 15 boards |
| 4 | Opening under a budget set from the step-1 measurement (target: at most half of today's) | Fixture test + `[planner-question] [size]` log |
| 5 | Tool-mistake turns average at most 1 per board (today 2 of 7) | Replay of the last 5 real boards per child in the harness |
| 6 | Every item due for review appears on the board, and in test week every list item is retrieved at least once before the test | Deterministic coverage check on replayed boards |
| 7 | No quality loss: replayed boards keep forecasts, review coverage and stop mix at least as good as the originals | Harness comparison, blind second-agent read |
| 9 | Every tool description has Does, Use when, Do not use, Returns, Errors | Unit test on the tool definitions |
| 10 | Every tool error is `is_error: true` with structured JSON `category` (transient, validation, business, permission), `code`, `message`, `fix` and `retryable`, matching the table; non-retryable errors repeated as-is are counted and logged | Unit tests per error code + `[planner-tools] [repeat-error]` log |
| 8 | Real use: one board per child built and played on Saori without a stuck or wrong-tool failure | Owner report after the session |

## Done when
All 10 rows pass, one small PR (tests first, second-agent review), owner /ship after the child test.
