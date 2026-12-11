# REL-04: A deploy or restart never changes what the child can play

**Type:** Bug · **Priority:** Highest (test-day failure) · **Size:** M · **Works with:** REL-02, REL-03

## Summary
A deploy restarted Sunny overnight. During startup a new rule closed the child's current board, and Sunny started
building the next board inside startup. The build died. Startup and the deploy both reported success. In the morning
she had one optional stop left and then nothing.

## What the child experienced (12/9 night to 12/10 morning)
1. Evening: she finished the Quest on board 15. Only the Mystery (optional) was left. She went to bed.
2. Night: a deploy restarted Sunny. A rule shipped that night ("an optional Mystery does not hold a board open")
   ran during startup on her existing board, closed board 15, and started building board 16 inside startup.
3. The startup check said "passed" and the deploy said "done" while that build was still running.
4. The build died (machine asleep; REL-02, REL-05).
5. Morning, test day: she opened spelling, played the Mystery, then got "getting ready" for 35 minutes. Nothing else
   to play.

## Industry practice (what we copy, nothing invented)
| Practice | Where it comes from | What it means here |
|---|---|---|
| **Keep the last good version until the new one is ready (atomic swap)** | Blue/green deploys, stale-while-revalidate caching | Board 15 stays open and playable until board 16 is fully built; then they swap in one step. Never "old closed, new not ready". |
| **New rules apply at the next natural break, not to work in progress** | Online games patch between matches; apps update on next launch; data migrations are versioned | A rule shipped in a deploy applies to boards created after it, never retroactively to her open board. |
| **Startup does no side effects; work goes to a queue after ready** | Kubernetes readiness vs liveness; job queues | Startup only loads and checks. Builds run as queued jobs after startup, with REL-02 retries. No paid calls during boot. |
| **Ready means really ready** | Readiness probes, post-deploy smoke tests | "Passed" means every child has a playable board right now. The deploy waits for that. |
| **Roll back or heal automatically, then alert** | Auto-rollback on failed health checks; on-call paging | Not playable after restart: reopen the last good board, retry the build, alert the parent. |

## Steps to reproduce
1. Leave a child's board with only optional stops open.
2. Deploy a commit that changes when a board counts as finished.
3. Make the next-board build fail (cut the connection).
4. Open her subject door.

## Expected
- After the restart she sees exactly the board she had, with the same open stops.
- The new "finished" rule applies only to boards created after the deploy.
- No board is built during startup; any pending build runs after startup as a queued job with retries.
- Her current board stays playable until the next one is ready, then swaps in.
- Startup and deploy report ready only when every child has a playable board; otherwise heal (reopen the last good
  board), then alert.

## Actual
- Board 15 was closed by a rule shipped that night.
- Board 16 was started inside startup and died.
- Startup and deploy said done.
- After the Mystery, nothing to play. No alert.

## Where (code)
- `closeStuckFinishedBoard` (the optional-Mystery close rule) and the startup recovery that runs it.
- `src/server/sunnyHealth.ts` (startup check), `src/server/routes.ts` (order of resume vs check).
- `src/engine/learningCycleRepository.ts` (needs a reopen transition for `finished_board_closed`).
- `scripts/deploy-saori.sh` (waits for `kiosk-visible` today).

## Acceptance criteria
| # | Criterion | Test |
|---|---|---|
| 1 | A restart never closes, finishes or edits a published board she can still play | Unit: startup recovery on a board with open optional stops leaves it open |
| 2 | Rules that change when a board is finished apply only to boards created after them | Unit: board stamped with the rule version it was created under |
| 3 | No provider call during startup; pending builds are queued and start after ready | Unit: fake client counts 0 calls during boot |
| 4 | The current board stays playable until the next is ready; the swap is one step | Unit: no state where the old board is closed and the new is not published |
| 5 | Startup check fails if any child has no playable board; heals by reopening the last good board, then alerts once | Unit: blocked cycle + closed board returns `not_playable`, heal, alert called once |
| 6 | Deploy waits for `[readiness] [child] [playable]` for every child and prints it | Shell test with a fake log |
| 7 | Real use: deploy to Saori with a board mid-way; she sees the same board after | Owner proves it |

## Out of scope
Safe retries (REL-02), loading door (REL-03), keep-awake (REL-05).

## Done when
All 7 pass, tests first, second-agent review, owner proves row 7 and ships.
