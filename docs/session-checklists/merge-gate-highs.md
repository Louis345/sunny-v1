# High bugs before PR #59 merges (owner deal, 2026-11-17)

The owner holds Claude to these bugs; Claude holds the owner to "no new features" (they go to BUGS.md's parked list).
A bug leaves this sheet and BUGS.md only when **both** proofs pass: the lab test (fails without the fix) and the Saori check from a real session.

| # | Bug | Lab proof (fails without the fix) | Saori proof (after a real session) | Status |
|---|---|---|---|---|
| S11 | A repeated answer is logged as a new first try, inflating "on her own" | A game answers the same problem twice: only the first answer counts as on her own | Her saved record: a problem answered again in a replay is tagged retry, not first try | **proven on Saori 11/29**: "challenge" in Beat Bridge across 3 relaunches and yesterday's Kiko loop: only the first answer is `first_response`, every later one `repeated_attempt` |
| S15 | Ila's spelling test date vanished overnight | Saving or restoring a lane keeps the test date | After her next session ends, homework/current.json still shows spelling 11/19 and math 11/23 | **fix held 11/29**: math date 11/24 kept; the new spelling assignment hw-spelling-8b41b733 never had a date entered (needs the owner's date, not a code fix) |
| S3 | One dropped request blocks the next board; a failed Quest or Boss is skipped, not retried | A request that fails once is retried, and the board still builds | Log: no board left unbuilt after a single failed request | **holds 11/29**: no dropped connection since 11/17, so `[canonical-progression] [retry] [automatic]` never fired; no board left unbuilt; the strict-grammar 400 retries on every board and builds |
| E1 | A grown-up's voice or coaching during a check is saved as "on her own" | Help heard during a check marks that answer as helped | Ila's next check: answers given while someone spoke to her are not "on her own" | **built 11/29 (a913125e, contract 65)**: adult quotes that help with the answer are timed from heard lines; answers within 2 min after are assisted `adult_in_room`. Saori proof: a session where an adult explains, then `[room-help] [marked]` |

Remaining merge gate (BUGS.md): every Medium and Low is fixed or parked by the owner; the daily checklist is graded; graded school tests are back (spelling 11/19, math 11/23); sessions stable on Saori.
