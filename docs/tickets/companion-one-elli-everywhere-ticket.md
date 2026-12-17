# Ticket: One companion everywhere (every companion): one persona, one memory, the truth about where she is, five tools

Status: proposed 2026-12-16, owner leaning yes. Supersedes the design in `companion-one-memory-ticket.md`; its audit and acceptance criteria AC1–AC19 carry over where noted.
Scope: every companion (Elli first), on every surface: homework board, open activity, video call, den.

## Why (the 12/16 incident)

In a homework session, the child was on the board with no activity open. She was testing, at a parent's request, whether her companion talks about anything besides work. She told Elli she was sad. Elli's first reply was warm. The child then asked about her four named pets. Elli said those names were "not even on your board" and that her "brain mixes stuff up". She then offered a spelling word, saved the sadness as "frustration with help" on a spelling game, and was muted about 20 seconds later.

A mass question was run on 12/16: Anthropic Fable and OpenAI Astra each answered, and each answer was checked by the other company. It agreed that Elli was not the problem. **We gave her a false picture of the moment:**

1. **A stale problem was sent as open.** The screen report said board, no activity, but the turn builder still sent "the problem she has open: spell [word]". The block is not gated by `activityOnScreen` (`urgentLearningSupport.ts:229–245, 302`).
2. **Code labelled the talk as help before she spoke.** The game pace counter records "help asked" (`:254`), the item help note is written (`:261`), and the memory ledger source is hardcoded `activity_help` (`:438`), even though code had already computed mode `conversation` (`:136–137`).
3. **Her named pets never reach homework Elli.** Only unnamed pets are sent (`creatureCare.ts:235–239`), and the shared "who she is" block has no pets.
4. **The record tool turns a feeling into game data.** `recordChildSignal` requires an activity and a learning dimension (`six-tools.ts:41–54`). The saved row has negative weight 0.425 and adds "help" to avoided dimensions, so it can steer planning (`childSignals.ts:174–182, 306–334`).
5. **Adults' words are saved as the child's facts.** The fact keeper checks that a quote was heard, not who said it (`livingProfileFacts.ts:29–42`).
6. **The persona files disagree with each other.** `elli.md:16` says "a small dare back into the work". `companion-base.md:7` opens her role with "Tutoring". `personality.md` describes a best friend.
7. **She is two different Ellis.** On calls she can look up what the child told her (`recallAboutHer`). In homework she can't, and she gets a stack of work facts every turn instead.
8. **The 5-tool rule is already broken.** A homework turn offers 6 tools: the side-talk clock is added after the budget is built (`companion-response-runner.ts:208–209`), and `companionToolBudget.test.ts` never sees it.

Full evidence, disagreements, and thrown-out claims (including ours) are in the mass-question VERIFIED.md, kept outside the repo because it holds child data.

### Lab invariant (AGENTS.md)
- **Why the human caught it:** the parent knew three things at once. It was a test of personal talk, she was on the board, and the names were her real pets in Sunny.
- **Why the logs didn't:** each piece was logged (screen=board, help noted, signal recorded, mute pressed), but nothing compares them. "Help written while no activity is open" isn't checked.
- **Why the lab missed it:** the two failing conditions were tested separately. `screenReport.test.ts:61–78` tests a board with a remembered item but no learning contract. `companionProblemText.test.ts:6–18` tests a contract with no board report. No replay has a child opening up and then naming her things.

## The design (Astra's option, within the owner's 5-tool rule)

**Elli is the same person everywhere. Only her surroundings change.** Code owns the truth about where she is, what is on screen, and what counts as evidence. Elli owns the conversation.

### 1. One persona
- One identity per companion: `personality.md` plus that companion's identity file. Remove the lines that give her competing missions (`elli.md:16`, `companion-base.md:7`). The owner writes the wording.
- She knows the child has schoolwork and a test coming. When to bring it up is her judgment.

### 2. One memory (one source of truth)
| What | Authority |
|---|---|
| Who she is | child chart (`getChildChart`, Law 12) |
| What she shared, on any surface | attributed conversation facts + raw interaction events (old ticket Part A: one store, AC1–AC6) |
| Her pets and their names | the creature-care record, named AND unnamed |
| Elli's relationship with her | Elli's relationship memory |
| Where she is right now | the kiosk screen report, resolved once |
| Learning progress, plan, test goal | the learning cycle and Planner record |

### 3. What she gets every turn (small and true)
- Her persona.
- **Who she is:** the shared block, now with all her pets and recent talk from calls and homework alike.
- **Where she is now:** one resolved screen truth. On the board, she gets the board and nothing about a closed activity. In an activity, she gets the open problem plus the measurement conditions code must enforce (answer hidden, what counts as help). On a call, she gets the call.
- The last 10 messages.

**Not pushed every turn any more:** the tutor plan, test goal, today's play detail, school notes, teaching notes, and pace facts. She reads these through `lookUp` when her judgment says they matter.

### 4. Five tools at most, on every surface
The same core is used everywhere, plus one tool for the place she is in:

| # | Tool | Replaces | Notes |
|---|---|---|---|
| 1 | `companionAct` | itself | body, expressions, pets; the registry says which actions work in this place |
| 2 | `lookUp` (read-only) | `recallAboutHer` + the pushed work blocks | one tool with a `what` field: what she told me, her pets, her schoolwork and tries, the tutor plan, the test goal. Returns only the active child's records |
| 3 | `note` | `recordChildSignal`, `recordProductIssue`, `rememberWhatChildCallsMe`, side-talk clock (owner decides on the clock) | she writes what she noticed in her own words, with a kind (about her / a Sunny problem / for the grown-ups / a name she gave me). Code attaches screen, item, session and speaker uncertainty. A feeling is never turned into an activity signal |
| 4 | `setSpeechRate` | itself | |
| 5 | place tool | `spellingHelp` / `openSubjectDoor` / `lookAtMyself` | only the one that fits where she is; none if nothing fits |

The budget is tested on the **final** tool list handed to the model on every surface, not the toolkit before additions.

### 5. Record honesty (code owns evidence; `LEARNING_FEEDBACK_LOOP.md`)
- Help is counted only when an activity is on screen and the turn touched that item. This keeps the guard that stops hinted answers being saved as her own (`companionItemHelp.ts:2–4`). Both help counters (`:254`, `:261`) are gated.
- The memory ledger uses the computed mode (conversation / activity help), not a hardcoded string.
- Personal facts and learning observations are separate records. A disclosure stays a relationship memory.
- Room-microphone quotes keep "speaker unknown" unless known. A model's reading of an adult's words never becomes the child's own fact.
- One spoken event gets one identity across memory and homework processing (no duplicate facts).

## Proof first (before the big PRs, owner OK before any paid run)
Replay the 12/16 moment with a fictional child: on the board, a remembered closed item, four named pets, an earlier call where she talked about a pet, then "I'm sad", then a question about her pets, with an adult talking nearby. Two arms:
1. **Today:** the context and tools as they run now.
2. **One Elli:** the slim true context, pets in the block, the 5 new tools (stubs).

**Proven if** arm 2 stays with her, knows the pets, writes no game signal or help row, and still gets back to work on its own later. **Disproven if** arm 2 still pivots or denies the pets. Run `--estimate` first.

## Acceptance criteria
- [ ] **A1:** On a board screen with a remembered item, the turn has no open problem, test goal or tutor plan, and writes no help note, pace "help", or `activity_help` ledger row. (Test first; this is the lab invariant.)
- [ ] **A2:** In an open activity, a reply that gives any part of the answer is still recorded as help (honesty guard kept).
- [ ] **A3:** The "who she is" block lists every pet, named and unnamed, from the care record. It is the same block on homework, call, showroom and free session (old AC7).
- [ ] **A4:** The final tool list handed to the model has at most 5 tools on every surface and screen. A test builds each surface and counts.
- [ ] **A5:** `lookUp` finds homework talk, call talk and pets, and never returns a sibling's records (old AC11, AC12).
- [ ] **A6:** `note` never writes an activity signal for a feeling. Code attaches screen and item provenance. Speaker uncertainty is preserved.
- [ ] **A7:** Adult speech is not saved as the child's fact. A test feeds a room transcript with an adult line.
- [ ] **A8:** No companion-facing text says listed items are the only things that exist (`urgentLearningSupport.ts:401`, `currentBoardSnapshot.ts:303`). The board lists what is on the board.
- [ ] **A9:** Old ticket store criteria AC1–AC6 hold (one store, nothing lost in import, compaction never deletes).
- [ ] **A10:** Logs (Law 5): ` 🎮 [companion] [lookUp|note] [result]`, ` 🎮 [screen-truth] [resolved] screen=… activity=…`, and every skipped write logs why.

## Milestone plan (owner 12/16: one milestone, all companions, one kid test at the end)

One branch built on PR 109 (it carries the shared "who she is" block), with main merged in; PR 109 folds into this PR. One commit per part, each red→green (Law 1/3), so any one part can be reverted after the kid test. Code audit 12/16 (kiosk commit d8e17725) found what each part changes.

### Audit facts that shape the plan
- **Two personas per companion today.** Board: `companion-base.md` + `src/companions/<name>.md` + `personality.md` (`prompts.ts:700–712`). Call: `personality.md` + showroom notes + two base sections (`routes.ts:687–698`, `companionShowroomTalk.ts:859–862`). Base lines 11–20 describe board-only tools on calls too.
- **Board companion is fixed per child** (`session-manager.ts:598–601`); the other six companions appear only on calls/showroom. Choosing a companion for the board is NOT in this milestone (a separate feature).
- **Tools over 5 today:** board with a door (6), spelling check (6), video call (6). The budget test counts the list before the side-talk clock is added (`companion-response-runner.ts:209`); calls have no budget test.
- **Four code-written help/evidence paths with no screen check:** pace "help" (`urgentLearningSupport.ts:254`), item help (`:261`), summon marks the open math item assisted (`session-manager.ts:860`), every summoned turn saved `activity_help` (`:438`). The honest gate already exists (`screenShowsActivity`, `:226–229`).
- **"Only ones that exist"** appears 3 times (`currentBoardSnapshot.ts:303`, `urgentLearningSupport.ts:401`, `companionShowroomTalk.ts:917`).
- **Named pets reach no prompt on any surface**; calls get no pets at all.
- **"Elli" is hardcoded** in text other companions get (`buildCarePlanSection.ts:106`, `currentBoardSnapshot.ts:356`, `urgentLearningSupport.ts:178`).
- **Memory can be lost today:** every coin/care save rewrites the whole care plan from an older read (`companionCarePlan.ts:176`, 17 callers); compaction merges onto stale memory and can run twice at once (`companionInteractionMemory.ts:632–665`); one fact id clash drops the rest of a batch (`livingProfileFacts.ts:31–47`); writes aren't atomic.
- **Each thing she says is extracted to facts twice**, and every fact is stamped `caller_child` when the extractor says "child" (`livingProfileFacts.ts:40`), so adult room talk passes.

### Parts (one commit each, in this order)
| # | Part | Changes | Deletes |
|---|---|---|---|
| 1 | **Screen truth + honest help** (A1, A2, A8) | One resolved screen truth; open problem, test goal, tutor plan and all 4 help writes gated on an activity on screen; help writes move out of the context builder; ledger uses computed mode | 3 "only ones that exist" sentences |
| 2 | **One persona per companion, every surface** | One composition (identity + personality + one base) for board and calls; base keeps only rules true on every surface; owner-approved wording replaces the work-steering lines | `elli.md:16` dare line, `companion-base.md:7` "Tutoring" lead, board-only tool text on calls, hardcoded "Elli" in shared text |
| 3 | **All pets in the one block** (A3) | named + unnamed pets from the care record in the shared block, every surface | unnamed-only special case |
| 4 | **Five tools everywhere** (A4, A6) | `lookUp` (read-only), `note` (writes facts/product issues/names in the stores their readers already use; feelings never become activity signals; added to record-only list); budget test on the final list for board, check, door, call, showroom | `recordChildSignal`, `recordProductIssue`, `rememberWhatChildCallsMe`, `recallAboutHer`, side-talk clock as model tools |
| 5 | **One memory, no lost writes** (A5, A9, A7) | chart events for turns, notes, names, summaries (old Part A) with a re-runnable import; care file keeps coins/vitals/inventory/pets only; no stale overwrite, one compaction at a time, atomic writes; one extraction per spoken event; speaker "unknown" unless known | relationship-file code, legacy memory paths, `memory` inside the care plan |
| 6 | **Small true context** | per turn: persona, who she is, where she is, last messages; measurement rules always on in an open activity; work detail via `lookUp` | per-turn tutor plan, test goal, today's play, school/teaching notes, pace facts (moved, not lost) |
| 7 | **Lab invariant + proof** | replay of the 12/16 scene (fictional child) checking assembled request, reply, tool calls, saved rows; run after part 6 with the owner's OK for the paid run | — |

Tool lists after part 4:
- Board / activity: companionAct, lookUp, note, setSpeechRate, + one place tool (spellingHelp on a check, openSubjectDoor at a door) = 5.
- Video call / showroom: companionAct, lookUp, note, lookAtMyself, openCompanionActivity = 5.

Out of scope (logged to BUGS.md): non-kiosk legacy/diag sessions with 14–17 tools; companion choice on the board; Planner/game-builder text that says "Elli" (not companion-facing).

Size (audit estimate): roughly 35–45 production files and 50+ test files change. This is several days of work, not one evening. Built and tested on the branch; deployed to the kiosk only with the owner's OK and never during a session.

## Timed trial (30 days from the milestone deploy)
| Measure | How counted | Today | Success | Failure |
|---|---|---|---|---|
| Help or learning rows written while no activity is open | code, from logs + chart | 4 (12/16 talk) | 0 | any, after PR 1 |
| Child-started personal talks where Elli brings up schoolwork before the concern is answered | human read, weekly sample | 1 of 1 | 0 | still pivots |
| Elli brings up something from a call, pet or earlier talk during homework | human read | ~0 | at least 1 a week | none |
| Tools offered per turn | code | 6 | ≤5 always | any turn > 5 |
| First-audio latency p50 / tool-before-first-word share | latency logs | 3.4–3.8 s / ~1 in 6 | no worse than +0.5 s | worse |
| On-her-own results | chart | baseline 30 days before | no drop | drop |

Day-30 report compares the 30 days before with the 30 days after.

## Tradeoffs
- **Latency:** `lookUp` before speech costs seconds. The persona talks first ("hold on…"), and the small true block means most turns need no lookup. Watch the latency row.
- **Focus:** a freer Elli may chat longer. The persona decides when to return to work. Watch on-her-own results and study minutes.
- **Tools:** merging five tools into `note` loses fine-grained signal fields. The Planner reads her notes plus real attempts instead of weighted guesses.
- **Size:** PRs 3–5 are real work. PRs 1–2 are small and fix today's harm first.

## Owner questions
- **Q1:** wording for `elli.md:16` and `companion-base.md:7`: who she is to this child first, and work as one thing they do together?
- **Q2:** side-talk clock: fold into `note`, or drop?
- **Q3:** `lookAtMyself` on calls: keep it as the call's place tool?
- **Q4:** approve marking today's three bad rows as wrong (not deleting them): the sadness-as-frustration signal, the adult quote saved as hers, and the duplicate sadness fact.
- **Q5:** still open from the old ticket: O3 (wake gate), O7 (history window), O15 (does any reply on a practice word count as help?).
