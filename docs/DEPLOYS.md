# Deploy list: what is on Saori, and what goes next

Owner, 2026-11-25: every deploy has a list of what it carries. `scripts/deploy-saori.sh` prints the same list
(`[deploy] [list] [going-out]`) before it touches Saori. Move a row to "On Saori" only after the deploy's
`[done]` line, and note what to check in the logs afterwards.

## Next deploy (approved by owner 2026-11-25; deploy when Saori is reachable and no child is playing)

| Commit | What it does | Check after deploy |
|---|---|---|
| e01d3a3f | A replayed game with its old problem ids is rebuilt, so her answers count | No `[library] [replay] [bound]` for a game carrying old ids |
| 92960660 | Startup names any game on her board that carries another board's problem ids | Read `[startup-check] [stale-game]` for Ila's board 17 and Reina's board 5 |
| 698f6202 | A new math game that writes problem ids into its code goes back for repair | Builder repair lines on the next math board |
| 7de67ac2 | A failed game repairs itself once, with no one asking | `[board] [auto-repair]` lines after a Not ready stop |
| d890818a | Her outfit follows her companion everywhere (closet, board, FaceTime, 3D Quest/Boss) | `[wardrobe] [wearing] [migrated]` once per companion; `[library-game] [dress] [wearing]` in a Quest. Games already on a board keep starter clothes until that stop is rebuilt. |
| 68313e5d | The deploy script prints this list before it touches Saori | `[deploy] [list] [going-out]` lines |
| dfe6046a | The 3D Quest and Boss games are always on the tutor's menu (no parent note needed) | `[library-game] [offered] ... games=` on every board question |
| 70e3d1b8 | A problem whose wording holds its answer is flagged to the Planner and never counts as a clean check (Reina's 9 x 4 Boss) | `[planner-tools] [problem-written] ... answer_in_wording=` |
| 241c60fe | The pace her companion picks for its own talking sticks across games and sessions (Reina: Matilda too fast) | `[companion-speech] [pace] [saved]` |
| cc301a37 | Elli and Matilda keep 5 tools or fewer; spelling replay and teach are one tool (owner: keep tool calls low) | `[companion] [teach-word] [granted]` and no sessionStatus/spinWheel tool calls |
| 27a03fa4 | Help she could not hear (companion muted) is no longer saved as companion help | `[companion-help] [not-heard] ... reason=muted` after a mute press; no `[companion-help] [noted]` while muted |
| 5da78f72 | Elli and Matilda are told when the child has them muted, and that the mic hears everyone and cannot tell who spoke | `[companion-context] [voice-muted]` after a mute press; fewer replies while muted and fewer replies to adult talk |
| 8dd3d480 | After a Boss the tutor can still build boards before the test; the owner's replan works on a waiting record | `[canonical-progression] [actions-offered] ... lifecycle=boss_evaluating` lists generate_support; Reina gets a new board after the replan |

## On Saori

| Date | Commit | What it carried |
|---|---|---|
| 2026-11-25 (morning) | 8d810d6e | Experiment ledger commits (b2757cf7, 8d810d6e) |
| 2026-11-26 (2:03 pm) | 1f068530 | Elli speaks without thinking first (03f58462). On Saori, three voice calls outside any session logged `[companion] [thinking] [off] tokens=0`, first word 816, 489 and 492 ms. Still to check on the next child sessions: `tokens=0` on every spoken turn and Claude first-word p90 under 1.5 s on `npm run sunny:voice:latency-report` (was 2.4 s). Fails if Elli contradicts the answer key more or coaches worse by ear: add `SUNNY_VOICE_THINKING=on` to Saori's `.env` and restart the kiosk, or `git revert 03f58462` |
| 2026-11-28 (12:45 pm) | 72b595f6 | Games that improve with her (contract 64): note_game verdicts, repair orders (build_from + change), read_shelf, verdict track record; built games must report hints or declare none; paper problems marked seen or unseen; Classroom page ignores lab URL settings. Check on the next boards: `[planner-tools] [game-note] [saved]`, `[spelling-game] [build-from] [included] ... repair=yes` when the Planner orders a repair, `[library-game] [offered] ... elli-classroom:teach` for both girls, and no new answers saved as help `unknown` from games built after this deploy. Revert: `git revert -m 1 72b595f6` |
| 2026-11-28 (2:30 pm) | bc5723d9 | A Quest or Boss is always a new game (8e24515f); a finished Boss board earns the Call Matilda/Elli button again (6ea88331); a Classroom or library game stop binds against the latest record and a lost bind can be retried for free (e35d474c). Reina's board 8 Classroom stop was retried after the deploy and is ready. Check: no `[library] [replay] [bound]` on a Quest/Boss node; `[spelling-game] [build-from] [ignored] ... quest_or_boss_is_always_new` for older orders; a Call button after her next Boss; `[library-game] [bind] [rebased]` when a save lands during a Classroom bind. |
| 2026-11-28 (3:00 pm) | fcfd9046 | Her pet shows on every screen while it is out, on the top layer (20000), drifting gently; tap or the companion sends it home (926105eb). Check: the pet visible over games and the board map, and taps on the screen under it still work. |
| 2026-11-28 (4:40 pm) | ff7a555d | The Planner's question starts a third smaller: newest two boards in full, older boards one line each, every answer/game/talk one read_record away (lab on Ila's record: 171,588 -> 111,535 chars). Check: `[planner-question] [size]` on the next board for each girl, and the Planner still citing her older answers via read_record when it needs them. |
| 2026-11-28 (7:17 pm) | a0edff6e | A practice stop resumes with only the words she has not yet got right (c5b809fc); Elli is told the open spelling word and her tries on it (88d4ce8d); the kiosk closes any tab that is not Sunny every 3 s (bc0d9a88); owned outfits, Christmas set included, show dimmed with who can wear them (d19dc922 + merge). Check: Ila's Kiko stop opens with suddenly and challenge only; Elli helps on a repeated miss; `[kiosk] [foreign-tab] [closed]` if a tab is opened. |
| 2026-11-29 (2:34 pm) | 959345e6 | Elli knows the word a built game opened even when the screen report leaves it out (16b591c7; Ila heard "I can't peek at your exact screen" twice on challenge); a built-in stop is set up against the latest record so a picture save no longer leaves it Not ready (b2402fa8; board 4 explainer); one chart read per companion turn (b27d8b21). Idle gate overridden with the owner's OK (Ila at lunch; the waiting screen writes the log every few seconds). Check: no `[companion-context] [problem-unseen]` while a spelling word is open; `[successor-preparation] [rebased]` instead of a revision conflict on the next board. Board 4 explainer stays Not ready (the fix does not bring it back). |
| 2026-11-29 (3:56 pm) | a156b538 | Help heard in the room is recorded as help (E1, contract 65, a913125e): adult quotes that explain part of a solution mark answers within 2 min after as assisted `adult_in_room`; a built-in stop that lost its save repairs itself at $0 (0f64ebbe). Ila board 4 explainer repaired after the deploy (`[retry-cut-off-stop] [rebuilt] binds=built-in`). Check: `[room-help] [marked]` or `[none]` after each session with room talk; no built-in stop left Not ready by a revision conflict. |
