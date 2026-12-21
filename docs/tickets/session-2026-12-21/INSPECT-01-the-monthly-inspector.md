# INSPECT-01: the monthly Inspector

Status: draft for the owner's yes or no, 2026-12-21. Nothing is built.

**Owner ask (2026-12-21):** "We don't review the existing generated content ... Fire hydrants get inspected, removed and
repaired periodically. We should have the same thing." And: "a fixed pipeline ... its own AI ... runs once a month ...
comes back with a report on what it's going to change, why, and the improvements ... I give yay or nays ... over time,
if the system earns my trust, this could be done. True introspection."

The standard it inspects against is `docs/audits/content-inspection-checklist.md`.

## Why (human catch)

The owner asked whether old games still work and nobody could answer. A first audit and a two-company review found:

- Nothing inspects content on a schedule. Standing formats have never had a verdict.
- A reward activity stopped appearing on boards and nobody decided that.
- A retire verdict is recorded but removes nothing.
- The tutor's results and the games' results sit in two separate records with no shared skill names.

Why logs did not catch it: every placement and verdict logs correctly one at a time. Nothing looks across a month.
Why the lab missed it: no invariant says that every piece of content has a current verdict and a working measure.

## What the Inspector is

A third AI, separate from the Planner and the tutor. It does not teach and it does not build boards.

| Role | Job | Must not |
|---|---|---|
| Planner | Picks and builds games | Score its own games |
| Tutor | Teaches what she needs; its blind checks are the neutral test | See the Planner's thinking or write its own tests |
| Code | Writes blind checks, keeps the record, builds the monthly packet | Decide anything about teaching |
| Inspector | Once a month reads everything and proposes verdicts and work orders | Change anything without the owner's yes |

## The monthly run

1. **Packet (code).** Per child: a story line per word and skill (neutral check before, games that touched it, neutral
   check after), tutor check results, Planner verdicts and bets, game facts, defects from the logs.
2. **Inspection (frontier model).** Runs on the owner's Claude plan as a scheduled agent, so it can also open code and
   logs when the packet is not enough. No project API key.
3. **Report.** One page the owner can read on a phone. For every piece: a verdict, the reason, the count behind it,
   and what is still unknown. Then the work orders.
4. **Yes or no.** The owner answers each work order. Nothing changes on a no or on silence.
5. **Follow-through.** The next month's report first scores last month's approved orders: did the change help.

## Verdicts

The code already has six verdict words. The report shows the owner's plain words for them.

| In the report | In code | What the Inspector must say with it |
|---|---|---|
| Working | reuse | Why it works, with the proof |
| Repair | repair | The one named problem and the one named change |
| Upgrade | enhance | What improves, with a mock or a described before and after; the original stays |
| Retire | retire | Why, and whether it is for one child or the whole library |
| Too early to tell | watch | What evidence would settle it |
| New | new | Nothing to judge yet |

An upgrade is always a new version. A child's favourite is never rewritten in place.

## Human in the loop

- Months 1 and 2: propose only. Every order needs the owner's yes.
- After that the owner may let named kinds of order run without asking (for example: "refresh sounds on a game marked
  Working"). That is his decision, one kind at a time, and each can be taken back.
- Always the owner's call: retiring something a child loves, replacing an original, anything that needs code.

## Done when

1. A run on the 1st of the month produces a report with a verdict for every game and standing format, per child.
2. Every verdict shows its reason and count. A piece that cannot be measured is listed as such, never guessed.
3. Every Upgrade order shows how, with a mock or a before and after.
4. An approved Retire takes the game off that child's shelf, and a test proves it.
5. An unanswered or refused order changes nothing, and a test proves it.
6. The second report scores the first report's approved orders.
7. No child's name, score or quote enters the public repo. Reports live in the private records.

## Trial (written before building)

- **Window:** 60 days from the first report (two runs).
- **Success:** the owner reads each report in under ten minutes and approves or refuses every order; at least one
  approved order shows a measured gain on the next report; at least one stale or broken piece is retired or repaired.
- **Failure:** reports the owner does not read; verdicts with no count; an order that changed something without a yes;
  or two runs where nothing measurable changed.
- **Day-60 report:** keep, change or remove, decided by the owner.

## Order of work (one small PR at a time)

Each step is a repair to measuring until step 5. The Inspector is only as good as its packet.

1. **Correct the audit scripts and make them the packet builder.** Read-only. Fixes the miscounts from the first audit.
2. **Tutor results into the chart, under skill names the games also carry.** Closes the join between the two records.
3. **Practice answers labelled as practice in the report.** The standing practice formats leave help unknown on purpose (the record never upgrades practice into her own work), so the recording stays as it is and the report stops showing it as a fault.
4. **Retire takes a game off the shelf.**
5. **The Inspector's first run, propose only.**

Later, each its own ticket: spelling on the tutor's menu, a measure for rewards (chosen replays), more missed items
getting a later check on her own.

## Not in this ticket

- New games, new screens for the children, or any change to what a child sees.
- The Inspector acting without a yes.
- Sending the children's records to any other company.

## Open questions for the owner

1. The first run needs steps 1 to 4. Should a hand-run report come first, after step 1 only, to show the shape?
2. Where should the report arrive: a chat message, a private page, or a file in the private records?
