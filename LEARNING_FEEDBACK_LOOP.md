# Sunny Learning Feedback Loop

Contract version: 67

This document is the **sole normative** authority for how Sunny forms, tests, and revises learning claims. Product changes that alter this loop must update this contract version before implementation. Other documents may describe infrastructure or history, but they must link here instead of creating another learning doctrine.

## Product claim

Sunny should become better at choosing instruction for a child because it compares preregistered beliefs with real outcomes over time. A beautiful activity is an intervention and a measurement instrument; it is not proof that learning occurred.

```text
child chart + prior cycles + returned graded work
→ theory
→ preregistered prediction
→ intervention
→ immutable observations
→ prediction evaluation
→ exactly one theory decision
→ next intervention or stop
→ delayed or graded calibration
```

## Planner-chosen opening (contract 54, owner 2026-11-07)

How a new list begins is the Planner's decision. It may check every word first, check only the words it is unsure of, open with teaching and place short checks inside activities, or any mix, and it may spread checks across stops so no stop feels like a test. No board order is required: the probe board is one option, not a prerequisite for teaching. If the child asks for help on any word, the companion helps, and that answer is recorded as assisted. The rest of this contract describes the probe-first path; where it says a probe or Discovery must come first, read it as the path the Planner chose, not a requirement.

These record-keeping rules stay because they keep the record true, not because they limit choices: every answer is recorded as independent, assisted or practice exactly as it happened and code never upgrades one into another; a word with no independent answer is unknown; a word taught before it was ever checked is marked seen before baseline, so a later correct answer is not counted as learning gain; graded school results remain the final check of every prediction; and each Planner decision records its reasons and cited evidence.

Measured per list against lists started the old way: graded test score, independent accuracy at Quest and Boss, time to the first reward, help requests, sessions that reach the end-of-board call, and the child's rating.

## The Planner reviews itself (contract 56, owner 2026-11-08)

Every board should be a better try than the last, for a reason anyone can read; the goal is the child passing the test. Before each next-board decision the Planner reads two records laid out by code as facts: her track record on each word (on her own and with help, right out of total, what she wrote when wrong, which activities and boards she practiced it in, and her latest answer on her own), and its own journal (for each earlier decision on this list: what it said it would change and test, the stops it built, and her answers on those words on her own before and after). It then writes a self-review (what it tried, what happened, why, and what it changes now), stored with the decision and appended to `homework/planner-journal/<homework>.md` in her folder. Nothing in code tells it what to conclude: no thresholds, no required switch of approach. The built-for-her game can be aimed at one error the Planner names; that focus goes to the game builder. Decisions saved before this contract have no self-review and replay as they were. Measured: whether a word missed on more than one board gets a changed approach, and her later independent accuracy on those words.

## Creature encounters are rewards the Planner places (contract 55, owner 2026-11-08)

A creature encounter is a reward, not an educational encounter like Quest or Boss. On a next board the Planner may mark at most one step for it and records why (for example, words close to secure); code never places one and caps it at one per board. When she finishes that step, the server rolls which creature appears, from the creature catalog's rules (starter, milestone, weekly try, seasonal try, otherwise a familiar friend she has caught). That randomness picks only the reward, like a chest's contents; it never selects an educational step, and the encounter never authorizes Quest or Boss. Her throws come from that step itself: each of its words she got right is one throw, capped by the creature's rarity, with at least one. No new answers are asked for the encounter, so it adds no observations; the step's answers stay recorded exactly as they happened. Throwing, catching, missing, the creature, its bond and the den are engagement and reward records only; they never enter academic evidence. Measured against boards without one: replay, persistence, help requests, time to the end-of-board call, her rating, and later independent accuracy on the same words.

Birthday gift (owner exception, 2026-11-21): on her birthday, once a year, the first stop she finishes where the Planner placed no creature opens a present and Orb Catcher, with a Starwhal to catch. This is a gift, not a board reward, and the only encounter code places. Its orbs load from that stop's own questions asked again; those answers are practice inside a reward, are never recorded as observations, and never enter academic evidence. The catch joins her den like any encounter.

## Evidence-gated board progression

For homework boards, the inner learning loop is:

```text
school assignment
→ AI-authored independent Probe Board prepared before the child session
→ one probe chapter covering the Planner-selected assignment concepts
→ factual evidence with instrument confounds separated
→ targeted Planner program and preregistered predictions
→ Fable board design
→ complete Teaching Board (immutable instance)
→ factual baseline scorecard
→ exactly one Planner decision
→ one complete successor board: targeted support, or Quest-authorized
→ factual Quest transfer scorecard
→ exactly one Planner decision
→ one complete successor board: targeted support, or Boss-authorized; or defer
→ factual Boss synthesis scorecard
→ awaiting calibration
→ returned graded or delayed work
→ prediction evaluation and exactly one theory decision
→ improved next intervention
```

Prepared, verified activities on spelling Teaching and successor boards are selectable without completing earlier activities. The authored path recommends an order; it is not an activity launch prerequisite. Unavailable activities remain unavailable, and probe/evaluation navigation, actual exposure records, selected-route completion and learning claims keep their existing contracts.

The child completes the selected route frontier, not every cosmetic route merely to satisfy a gate. A route selection is engagement evidence only. When the selected frontier is complete, code records observations, closes that board's evidence batch, and enters an evaluating lifecycle; it never chooses the educational next step. The Planner then makes exactly one evidence-citing choice: prescribe support, generate Quest, generate Boss when Quest evidence exists, collect more evidence, or await calibration. Every choice except `await_calibration` authors one complete successor program, which becomes exactly one new board instance (see *Immutable board instances*).

The Planner decides when Quest or Boss is justified (contract 54, owner 2026-11-07); code adds no evidence gate before offering either as an action. The decision cites the evidence it used. Answers inside an encounter are recorded exactly as they happened, so an encounter chosen on thin evidence shows up as such in the record and in later calibration.

Every session is an honest chapter with a visible endpoint. Finishing the selected route does not reveal surprise required work in that same session. The child receives completion feedback and may replay completed nodes of the current board until its successor is published, while Sunny reduces the session into factual scorecards and asks the Planner for exactly one next-step decision in the background.

After the selected spelling Teaching/successor route closes its evidence batch, prepared activities on that current board remain available for optional practice. These later responses are practice, cannot revise the closed checkpoint or prediction evaluations, and do not initiate a new Planner decision. Saved completion and current successor work remain intact.

Replaying a completed teaching instrument appends practice evidence without resetting the current lifecycle, sibling readiness, or completed next-step work. The server derives replay from the canonical node state, not a generated claim. Repeated completion deliveries remain idempotent; replay does not initiate another Planner call or award completion credit again. Raw activity messages remain audit facts rather than a second scoring authority, and engagement ratings cannot override canonical academic observations.

When multiple academically valid interventions exist, the Planner may preregister a contextual agency experiment. It states the factual context, what academics remain comparable, one uncertain engagement hypothesis per route, predicted outcomes, falsifying evidence, and measurement keys. The board only projects the Planner's routes and records what was shown, selected, started, abandoned, completed, replayed, or switched. Selection alone never establishes preference; later interpretation must consider behavior, support, interaction, academic outcomes, and calibration together.

For math and spelling, the Planner authors the semantic journey (identities, labels, bindings, ordered paths, choices and educational evidence relationships). The existing Experience Creator authors the visual composition (artwork, palette, landscape/portrait positions and edge geometry/styles) without changing that semantic journey. The assembled AdventureBoardDefinition is frozen into the canonical board before publication. Checkpoint coverage and exposure lineage are validated on each executable path; inventory order is not chronology. A convergent checkpoint may cite candidate interventions from alternative paths; only interventions actually encountered contribute exposure provenance. All references must exist and precede that checkpoint on each path containing both. The Planner owns practice scope; code does not reject a valid plan for revisiting secure words or choosing a subset of gaps. The Planner explicitly authors any common opening and convergence. Choice opening, selection and switching record engagement evidence separately from academic outcomes; they never establish mastery or a durable child preference.

Presentation diagnostics never authorize publication, across spelling intake, Discovery, Teaching, math and successor boards. Missing artwork, overlap, invalid CSS and unavailable screenshot tools are logged for human review, without a presentation correction purchase. Verified activity artifacts and honest academic/evidence contracts still control readiness. A preparation check can publish a fully prepared board even when there is no canvas receipt; an incomplete or failed activity remains unavailable. Existing canvas receipts stay readable as diagnostics, never fabricated to permit progress. This extends presentation non-veto to the initial authoring paths without changing their separate academic contracts.

Successor board presentation is decoupled from the educational decision. A readable successor response is not rejected for missing activity portals, redundant shared path stops, missing drawn edges, overlap, absent artwork or failed screenshot tooling. Runtime binds explicitly referenced activity IDs to their canonical instruments, resumes shared root stops once after an option, and derives connections from that authored order. It preserves existing presentation and logs mechanical bindings or fallback positions. This does not select activities, reorder instruction, invent a missing journey, or change academic claims. Canvas measurements are operational diagnostics; successor publication depends on verified activity artifacts, not a canvas approval receipt. There is no paid journey-correction turn. Existing published boards, evidence and provider receipts are retained. A wholly unreadable response, unsupported academic action or invalid evidence remains an explicit failure; no success or learning observation is fabricated.

For the spelling Teaching board, the Planner authors the journey as one sequence: a shared opening, an optional choice whose options each order their own activities, and a shared closing. Code expands that sequence into portals, paths and connections the same way every time, and derives each checkpoint's candidate exposure lineage from journey order and target words; the Planner no longer authors lineage and code no longer validates it. An activity the Planner does not place is logged and left off the board. The Experience Creator's composition is accepted as submitted: it places stops freely, names its design pattern, may preview the real render at most twice before submitting, and code does not reject, repair or reposition its map. A portal it left unplaced is drawn on a plain, deterministic fallback layout and logged. If the Creator refuses or returns nothing readable, the board still publishes: from the Creator's last previewed composition when one exists, otherwise entirely on the fallback layout, logged with the provider's stated reason. The partial output of a refusal is never used and the refusal is never sent back for another turn. No Planner or Creator response is sent back for correction. Truth checks protect the child's record, not the art: an unassigned target word, a nonexistent evidence ID, or an unsupported activity type or native configuration marks that one portal not ready. The board still publishes, the portal is left off the child's screen and passed over (a choice keeps only the options she can play; a choice left with one is a straight path), no observation or prediction is created for it, and its missing measurement stays explicit as not collected. Incomplete final-check coverage is likewise logged and explicit, never a reason to withhold the board. A response that cannot be read at all stops the job visibly with no further provider call. No Teaching map is shown during preparation: it appears once every activity is either prepared or not ready. Generation diagnostics (timings, previews used, not-ready portals, measured overlaps) are operational records; they never feed back into a run and never enter a child's chart. Boards published under earlier contracts stay readable and are not rewritten.

When the targeted spelling Planner selects Visual Explainer, the artifact is an assisted teaching intervention. The Planner authors the word chunks, strategy, and practice check from committed evidence; code only validates assignment-word coverage, frozen identity, and truthful event provenance. Seeing a spelling, receiving a strategy, answering inside the explainer, or asking Elli for help remains practice/exposure and is never mastery. A later hidden-word recall checkpoint must cite the explainer intervention and capture a fresh unassisted response before Sunny may evaluate the prediction. The checkpoint—not the explainer—provides independent academic evidence.

The Probe Board establishes the child's independent starting point before targeted instruction. It is the complete first chapter for the assignment, not a single generated node followed by a child-visible generation wait. The Planner owns its construct coverage, activity count, item count, response formats, and evidence limits; the Experience Creator designs one coherent board from that frozen program. The complete Planner-authored map may appear after its program and design are frozen. Each probe node is implemented and verified before that node unlocks; unfinished siblings remain locked, and no unverified content can launch.

Probe items are fresh and may not teach or reveal the answer before recording the observation. Incorrect, uncertain, skipped, and `Not sure` responses advance without trapping the child. Companion reading or clarification remains available, but substantive help is recorded as assistance and cannot become independent evidence. Correctness, assistance, exposure, prompt ambiguity, reading friction, interface friction, and response-mode friction remain separate facts. Completion commits one evidence packet before targeted planning begins; ratings may inform later design hypotheses but cannot alter academic conclusions or gate academic completion. Reported reading/interface friction accompanies the canonical attempt even when emitted separately by the instrument. If the child exits early, Sunny preserves the original board and observations and reports incomplete coverage honestly.

The Probe Board program and coherent map design are generated after caregiver ingestion and before child play. The Probe Board is the only board instance that may publish before every node is verified; its topology is still frozen at publication. The first verified probe node may open while remaining nodes continue building independently. Those unfinished nodes use the board's ordinary lock state and unlock only after their own artifacts pass verification; generation never interrupts or auto-opens a node. Completing the Probe Board ends that child chapter normally and queues exactly one targeted Teaching Board job for the same assignment identity. The Teaching Board is generated asynchronously from committed probe evidence and prior chart history, continuing between sessions if the child leaves. It never appears as surprise required work in the completed probe session. For the approved spelling evaluation → loading → playable-board journey, a child who stays may explicitly choose to begin the Teaching chapter when its entire board is implemented, verified, and published; completion never forces stopping or automatically launches an activity. Choosing Stop for now preserves the completed evaluation and preparation for a later session. The Teaching Board remains a distinct successor instance; another ingestion is neither required nor permitted.

For spelling elicited by audio, an alternative written response with the same pronunciation is instrument-ambiguous unless the frozen item supplied meaning-bearing context. It is not a spelling error and cannot become independent evidence merely because the activity expected one orthography.

Probe Board completion is idempotent: replaying it returns the existing cycle without changing the original completion time, evidence, revision, or later lifecycle. Reconnection or a repeated completion request cannot send a published Teaching Board back into evaluation or planning.

The targeted program and complete board design are frozen before the targeted map appears, and every node artifact is verified before publication. Until then the child sees the truthful between-board preparation experience outside any board; optional status polling never opens a board, interrupts the current activity, or creates evidence. `Preparing` is operational generation state, while `evidence_locked` is an academic lifecycle state. The child may exit and return without losing either state. When a route frontier is complete, its unselected route is no longer required; its nodes are presented as not taken and are never relocked, removed, or repurposed.

Quest and Boss never launch automatically. They exist only as nodes of a successor board whose Planner decision authorized them, and they are visible from that board's first render. The authored journey controls when their portal is the next playable activity; code adds no second academic gate. Chapter completion follows the selected path's endpoint, including any declared tail after an encounter. Quest requires the baseline evidence boundary above; Boss requires valid unseen, unassisted Quest evidence and the existing mastery gate. An unauthorized encounter is entirely absent: no locked, hidden, teaser, preview, or "coming soon" marker appears on any board. Quest uses unseen transfer material. Boss uses unseen synthesis material and always ends in `awaiting_calibration`; in-app performance alone cannot close the cycle. For spelling (owner, 2026-11-05), Quest and Boss use the assignment's own words in new, generated content: Quest is the primer and Boss the final check before the graded test. Each word is hidden and typed without help, and those answers are recall of practiced words, the same thing the school test measures; they are recorded as independent but never as unseen. Boss requires such Quest evidence. A reward drop follows a completed Boss and never authorizes Quest or Boss. Experiment (owner, 2026-11-05, spelling): so a Quest opens the moment her board ends, the Planner and game builder may run ahead on a sandbox copy of her cycle, deciding from the evidence she has so far; her real data is not written until her real board finishes, when the runtime checks that saved decision exactly as a fresh one and refuses it if it no longer fits. Answers from her remaining stops still count and feed the next decision.

The immutable AI-authored AdventureBoardDefinition, assembled from the frozen Planner semantics and Creator composition, is the single authority for the journey: portal identity, activity bindings, ordered paths, choices, convergence, and composition. It is stored and hashed inside the canonical board instance. Node inventories do not imply chronology. Rendering, navigation, and exposure eligibility interpret the same authored paths without removing, adding, or reordering educational choices. Alternate paths may traverse shared instruments in different orders; portal identity is separate from instrument identity, and repeated measurements require distinct instrument identities.

Runtime overlays readiness, artifact bindings, completion, and selected options onto that definition. The Planner cannot author earned completion or verified readiness. A child may change an available route between activities without resetting completed evidence; only the selected frontier is required. Choice is engagement evidence, never mastery. Historical saved definitions remain read-only; missing historical presentation must not be invented from an inventory. A static compatibility file may not hide or override a newer canonical revision.

### Immutable board instances

Each published board is a complete, immutable instance recorded inside the assignment's single canonical `LearningCycleRecordV2`; it is not a second store. An instance records its unique `boardId`, `predecessorBoardId`, the `plannerDecisionId` and cited evidence IDs that authorized it, its frozen topology, a `topologyHash`, and `publishedAt`.

- **Frozen at publication and covered by the hash:** identity, predecessor, decision, cited evidence, node identities and order, node roles, Planner-authored academic contracts (targets, item and response-contract identities), Creator-authored titles, mechanics and themes, and route choices. The complete authored definition, including its explicit paths, choices, positions, and edge geometry, is also covered by the hash. Runtime may not reconstruct it.
- **Forward-only after publication:** a node never returns to `generating` once playable and never leaves `completed`. Route navigation inside the board's frozen choice (which route's next node is open) is not a lifecycle change. An artifact binding is written once and never replaced; a verified artifact that later fails a safety or semantic audit may be retired, leaving its node `blocked`, but any replacement belongs to a successor board.
- **Forbidden:** appending, removing, relocking, replacing, or repurposing a node of a published board. "Nodes change after completion" always means a new board instance with a new identity.

Completing a board's evidence batch leads to at most one Planner decision and at most one successor board; `await_calibration` produces none. Except for the optional, fully verified spelling Teaching continuation described above, the successor is prepared for a later session. It never opens automatically and never interrupts the child. Once a successor is published, its predecessor is read-only history rendered exactly as experienced; it accepts no new attempts.

Encounter variability belongs to the Planner, not to code. Code never draws randomness to select an educational step. Reproducibility comes from the committed decision and from raw provider checkpoints saved before validation: a restart from the same frozen snapshot reuses that decision or checkpoint, makes no new provider call, and prepares the same successor. Rewards, engagement, play frequency, and randomness cannot authorize Quest or Boss. Presentation variety (theme, skin, narrative) remains the Experience Creator's.

A checkpointed Planner response with unreadable educational intent or invalid academic/evidence claims, or a provider call whose outcome is uncertain, blocks the cycle visibly for a person; it is never re-bought automatically, with two exceptions: a primary next-plan request whose connection was lost before any answer arrived is retried once automatically, and one cut off by a restart or a dropped connection is retried once at the next session or server start (both below). Successor canvas bookkeeping and quality are not such failures. A successor activity that fails to build or fails its check becomes one Not ready portal that keeps its recorded reason, and the rest of the board builds and publishes; nothing downstream of the Planner holds a board back, and no automatic rebuild follows a restart.

### Spelling boards: orders, the formulary and the chart (contract 53)

Spelling follows a hospital model. The Planner is the doctor and writes orders; the child chart (the canonical cycle) is the one record; the board is the hospital and its activities are rooms; code is the technician that carries out each order as written; Elli is the nurse who talks with the child from the live chart and never writes orders.

- **The formulary.** A next-board spelling step is an order for one tested game: a re-run of a built-in activity the child has already played on this assignment (`spelling.builtInActivityId`, with its words, all of them or fewer), or any certified game and mode on the Teaching menu (`spelling.activity`, set up fresh for the words the Planner gives it). Each step has a measurement role code derives from the game (only a hidden-word Radar is an independent check), a response mode, a child-facing title, a story and a picture. The Planner is not asked to design games. One order is different (owner, 2026-11-04): `generated-game` on a next board is a new game Sunny's spelling builder makes for her from her chart and the step's story, so it can sit in a choice beside hand-made games and her pick becomes a taste signal. It is practice only. Code loads Sunny's game contract into it, keeps it off the internet, and requires every word to open through `openSpellingItem`, so each answer binds to her frozen item exactly as in a hand-made game; a game that still fails those checks after one repair is one Not ready room. The Teaching board never offers it, because it is published before anything can be built.
- **The reward break.** Every board's menu, at every stage and in every subject (Teaching, next boards, Quest and Boss, math intake), offers the same reward break (`add_reward`, AGENTS.md Law 16): a Mystery stop placed where the Planner chooses, with no words or problems and no prediction. Code binds it as a built-in Mystery with no provider call. What she does there is recorded as play, never as learning evidence.
- **Carrying out the order.** The re-run keeps the built-in's answer forms, with fresh occasion IDs, and never shows a word the new board does not score (a setup that stores spellings rather than IDs re-runs only with all of its words). An order no built-in can fill is one Not ready room; the rest of the board opens.
- **The one record.** The order is the single source of which activity runs. The Planner writes no separate catalog list: each order that re-runs a built-in records that built-in's catalog reuse, cited by its own recorded answers. The kiosk's saved plan is always rewritten from the chart. No title rule can make the record unreadable.
- **Checks.** Generated activities on next boards (math encounters and support, and spelling `generated-game`) pass only the text check before they open; there is no browser run and no AI screenshot review. The child playing it and the server's scoring of captured answers are the check. Initial math boards keep their browser verification for now.
- **Repair.** A person may repair a Not ready room on the current board in place, once, with no provider call. A spelling step is re-pointed to the built-in it named (older steps named it by repeating its activity ID); this is the one allowed change to a published node's frozen implementation, its board's topology hash is recomputed, and every other room must stay unchanged. A refusal names its reason. Other subjects bind the first of the room's own saved Creator attempts that passes the text check.
- **When a technician may refuse.** Only for the wrong child or assignment, an activity outside the formulary, a corrupt record, or a provider purchase that would repeat one already made. Uncertain evidence should be recorded as practice rather than refused; the answer refusals that remain are listed in `BUGS.md` for removal.

A person may explicitly authorize one replacement attempt for a received primary next-plan response cut off by `max_tokens`. Authorization names the current blocking decision and records a reason. It preserves the closed evidence batch, prior receipt, predictions, observations and completed board; it creates a separate, durable attempt identity before any new purchase. Restart may continue that authorized attempt, but cannot authorize another. At most one decision and successor may be committed for the batch. The same one-attempt authorization applies to a primary next-plan request whose provider outcome is uncertain because the connection was lost before any answer arrived (owner, 2026-11-04): the cut-off attempt's saved turns are set aside, never deleted, and the person accepts that the lost request may already have been billed. The owner gave this approval standing (2026-11-17: the children start Sunny without a person present): Sunny records the same one-attempt authorization itself, at most once after each decision, and only when no retry has followed that decision; a second loss stays blocked for a person. The owner widened it once (RETRY-01, 2026-12-15): when her next session opens or the server starts, a primary next-plan decision blocked because a restart cut the request off (its receipt left in flight) or because the connection dropped receives the same authorization from Sunny once more, at most once after each decision (read from the saved decision history), only for the chart's current homework at server start, and never while a stop of that board is building; a block after that retry, and every other block, waits for a person. This recovery does not apply to correction-stage truncation, refusals or other validation failures; those remain blocked for separate diagnosis.

The same person may approve one paid rebuild of a built-game stop on the current board that is Not ready because its build was cut off before any answer arrived (owner, 2026-11-11). The approval is recorded on the cycle before any purchase and can be given once per stop; the cut-off receipts are set aside, never deleted; the stop is rebuilt once through the board's own builder, and the person accepts that the lost request may already have been billed. A failed or interrupted rebuild leaves the stop Not ready with its new reason. Other Not ready reasons keep the no-provider repair above.

After a successor reader repair, an operator may explicitly replay a complete received primary response previously blocked by board-definition or canvas validation. This is not replacement authorization: no provider is called, no evaluating/purchase state is opened, and no receipt is changed. The existing academic/action/reference checks run before one atomic decision/successor commit from the blocked state. That decision records the named failure, original request and receipt hashes, and operator reason. Interrupted validation leaves the original block intact; repeating a committed replay returns the current saved cycle. Truncated, refused, uncertain, missing, unreadable or academically invalid responses cannot use this operation. Existing closed observations, predictions and evaluations are not recomputed or rewritten by operational replay.

Replay does not execute catalog/profile updates outside that atomic cycle commit. Any valid catalog recommendations in the received response are preserved verbatim as explicitly deferred proposals in its replay provenance, with a diagnostic log; they are not represented as applied catalog changes. Normal fresh Planner decisions retain their existing catalog path. Applying those saved proposals needs separate explicit handling; recovery of a board does not silently discard them or claim catalog atomicity.

Cycles written before contract 21 lack board instances. They remain readable as one synthesized legacy instance with no Planner decision attribution; they are never rewritten to claim one. Work already in flight on a legacy cycle finishes through the legacy path, re-ingestion never deletes its existing Quest or Boss evidence, and restarts never start a Planner call for it. Its first new Planner decision records the legacy instance and continues with successor boards.

## Authority and storage

Developer impersonation runs may exercise the complete production lifecycle only inside a physically isolated workspace snapshot. Their observations use the canonical schema for runtime fidelity but have simulation authority and may never enter a real child's chart, prediction evaluation, mastery, rewards, preferences, calibration, catalog decisions, or published board. Simulation authority cannot be promoted. The source child context is read-only during certification and its before/after inventory is part of certification evidence.

After the complete isolated journey has passed browser/runtime verification and explicit human acceptance, Sunny may promote only the immutable independent Discovery instrument into a pristine real-child cycle. Promotion is a content-provenance operation, not an evidence operation. It must revalidate the assignment fingerprint, child-profile snapshot, implementation and verifier versions, academic/design/artifact hashes, runtime proof, and blind visual approval. It then creates a new `evaluation_ready` cycle with zero observations. The impersonator cycle, attempts, summaries, predictions, decisions, targeted program, board, rewards, preferences, and generated teaching nodes are never copied. A matching promotion is idempotent; any conflicting real cycle or changed child snapshot blocks it.

- One canonical `LearningCycleRecordV2` JSON is writable for each assignment cycle.
- Raw uploads are immutable source artifacts referenced by that cycle.
- Raw event logs are immutable supporting facts referenced by ID.
- `getChildChart()` derives longitudinal history by reading canonical cycles.
- **No second writable factsheet** may summarize or override the cycles.
- Board, homework, session, and care-plan files are compatibility projections, never competing decision state.
- **Predictions bonded to graded tests (owner 2026-11-12: "garbage in is garbage out").** Each spelling week's locked Planner predictions are copied, unchanged, into her append-only chart database as `prediction.locked` facts (word, metric, expected range, confidence, model when recorded, lock time), at every session's end and again before a graded test is recorded. The chart refuses any lock once that week's `school_test.recorded` exists. Recording a graded test writes, in one transaction, the test and one `prediction.scored` fact: code's word-by-word pairing of every earlier lock with what she wrote and whether it was right, plus the list-level call (the latest lock per word, summed) and whether her score fell inside it. The chart recomputes that pairing and refuses any difference, and neither fact can be corrected. If the chart is missing or refuses, the upload records nothing and stops loudly. The Planner reads these bonds in each earlier week (`read_past_weeks`), and `npm run sunny:predictions -- --child CHILD` prints them for any reader. These facts copy the cycle's locks; they never replace the cycle as the working record.

Code owns identity, provenance, immutability, mathematical/source truth, exposure tracking, and safe lifecycle transitions. New math instruments freeze the Planner item identities, response contracts and exposure before generation. Canonical scoring uses captured responses against those contracts, never generated correctness claims. Explanations without independent rubric interpretation, missing contracts and uncaptured or malformed responses remain unscored; duplicate item submissions in one completion are rejected. Historical records are not rewritten. The AI Planner owns educational hypotheses, predictions, interpretation, and the next intervention. Neither Playwright nor generated content may write child-learning conclusions.

For generated math interventions, the Planner's academic contract is locked before creative design. A design artifact may choose presentation, interaction, stakes, recovery, and payoff, but it cannot alter the academic contract. Builder-model identity, artifact hashes, prompt hashes, and child-response measurements are recorded before launch so later model comparisons remain factual and observational. Builder ratings from unlike activities are not causal evidence and never select a model automatically.

Before that lock, the math domain adapter validates explicit representation facts against the item answer contract. Contradictory states—for example, a minute hand on 12 paired with an hour hand described as past the hour for an `:00` answer—cannot proceed to creative design or implementation repair. The same Planner may receive one bounded correction request containing the exact factual contradiction and immutable evidence identities. A correction may repair the academic contract but may not reinterpret child evidence, add a new learning theory, or bypass the ordinary parser. Downstream design and implementation start only after the corrected program passes the same truth gate.

Generation checkpoints are operational state, not learning authority. Valid Planner-authored nodes and Creator artifacts are preserved independently, and missing siblings may be requested without regenerating completed work. The board does not judge or rewrite activity count, route length, pedagogy, mechanics, themes, or presentation. The complete frozen Probe topology publishes before child use, while each verified artifact is bound and unlocked independently. After probe evidence is committed, the Teaching Board and every later successor publish only after every node artifact is verified. The optional spelling continuation above permits opening a complete Teaching Board now; later successors retain their between-session chapter boundary. A failed candidate never removes the previously safe published experience.

## The many-to-many evidence model

Evidence is **many-to-many**:

- One assignment can test several constructs.
- One item can provide a primary construct and optional secondary constructs.
- Several observations can evaluate one prediction.
- One returned assignment can evaluate several predictions.
- A construct can accumulate observations, interventions, prediction errors, and decisions across many cycles.

Construct IDs are stable and namespaced, for example `math.multiplication.equal_groups`. Mappers reuse existing IDs before introducing a new one.

## Preregistered academic predictions

Before an intervention launches, its academic prediction records:

- construct and context;
- time horizon;
- expected metric range;
- predicted error patterns;
- confidence;
- evidence that informed the prediction;
- selected intervention;
- maximum evidence claim.

Prediction evaluation uses only observations after registration, keeps source batches separate, and obeys explicit source and time-window eligibility. Unknown legacy eligibility is insufficient evidence, not an inferred outcome window. Several interventions preceding an outcome imply observational association, not causal attribution.

The prediction is immutable after launch. A later observation can disagree with it but cannot rewrite it. UX-oriented design predictions remain separate and cannot stand in for an academic prediction.

## Observations are facts, not decisions

Each `LearningObservation` records the item, construct links, result, assistance, exposure, provenance, source, and confounds. Valid evidence sources include activities, independent probes, returned graded work, delayed reassessment, teacher notes, and caregiver observations.

Evidence streams remain separate:

- academic evidence describes performance;
- interaction evidence describes use of the interface;
- support evidence describes demos, hints, scaffolds, or companion help;
- engagement evidence describes choice, persistence, replay, frustration, and ratings;
- companion evidence records contextual observations.

Practice and assisted success can guide the next teaching choice but cannot establish mastery. Engagement and companion evidence cannot become academic mastery. Teacher notes are qualitative unless they include explicit scored results. Interface hesitation cannot become academic failure.

## Returned graded work

The caregiver selects the original assignment before uploading returned graded work. That explicit selection supplies the original `homeworkId`; the marked file's new fingerprint identifies a source, not a new assignment.

Sunny extracts score, item text, child response, teacher mark or note, correctness, construct links, and extraction confidence. Uncertain extraction remains pending until a caregiver confirms it. Confirmed fingerprints are idempotent. Unmatched or unconfirmed files never block the published child board.

Confirmed returned graded work and delayed reassessment may calibrate prior predictions. Raw upload facts are recorded first and cannot directly change the theory.

## Evaluation and one decision

For one confirmed evidence batch:

1. Code matches observations to preregistered predictions and computes factual prediction error.
2. The Planner receives the current theory, matched observations, evaluations, contradictions, and prior history.
3. The Planner writes exactly one decision: `supported`, `revised`, `falsified`, `inconclusive`, or `awaiting_calibration`.
4. The decision cites observation and prediction-evaluation IDs and records what to preserve, change, test next, and what evidence is still required.
5. Only that decision may revise the theory or prescribe the next intervention.

Provider failure leaves the factual batch pending for later interpretation. It never discards evidence or blocks an already published child board.

## Longitudinal planning

The child chart supplies the Planner a compact, relevant cross-cycle history:

- chronological scored observations and assistance conditions;
- external calibration versus practice results;
- persistent error patterns and contradictions;
- prior interventions and theory decisions;
- prediction accuracy;
- missing evidence;
- profile-backed support constraints;
- engagement history in a separate presentation section.

Every new prediction explains which historical evidence informed it. Re-ingestion starts from this history rather than from zero.

Adaptive memory carries factual observations, provenance, confidence, and uncertainty—not reusable behavioral commands. Derived labels such as preferred, avoided, low-pressure, competitive, or consequence-free cannot become authoritative Planner instructions. Generated mission, recovery, stakes, reward, and Creator prose are outputs of a prior intervention, not observations, and may not be fed forward as child evidence. The one exception is presentation history: the map Creator may be told the named patterns and themes of the child's earlier published boards so it can make a new design. That history never reaches the Planner or any academic decision. The Planner receives the underlying facts and independently decides what to preserve, vary, or test next.

## Forbidden patterns

- Retrospective predictions written after seeing the result.
- Completion, fun, or dopamine treated as mastery.
- Practice items reused as unseen assessment evidence.
- AI-generated observations or AI self-verification.
- Playwright or synthetic QA evidence entering the child chart.
- Raw observations directly revising theory.
- Automatic mastery thresholds that bypass one evidence-citing decision.
- Game-specific private scores that do not enter the canonical cycle.
- Parallel factsheets, writable mirrors, or competing learning-loop doctrines.
- Appending, removing, relocking, or repurposing nodes of a published board.
- Locked, teaser, or placeholder markers for an encounter the Planner has not authorized.
- Code-level randomness selecting an educational step or encounter. (Rolling which creature appears in a Planner-placed creature encounter picks a reward, not a step.)

## Cross-domain contract

The cycle records and evidence rules are domain-neutral. Math validates relationships and representations; spelling tracks canonical forms and delayed recall; reading separates passage exposure, decoding, and comprehension; science grounds claims and causal explanations in source evidence. Domain adapters verify truth but do not choose pedagogy.

How a new spelling cycle opens is the Planner's choice (see *Planner-chosen opening*); when it chooses Discovery, Discovery covers the targets it selects. Not sure, skipped, and untested targets remain unknown. Exit and resume preserve the original responses. Hearing the whole word is the elicitation stimulus, not spelling assistance; seeing its canonical spelling, hearing its letters, hints, or uncertain speech capture must be recorded separately. Assistance attaches only to the item where that support occurred; an open companion from an earlier item cannot contaminate later responses. The instrument never forces a model-answer round before evaluation.

The existing intake Planner selects the opening spelling diagnostic from explicitly validated catalog capabilities, using the source and child-chart evidence. A generic diagnostic label on a practice game is not validation. The decision records rationale, cited evidence, uncertainty, and next evidence needed; a frozen capability snapshot and hash accompany the canonical evaluation. Code validates eligibility and projects this selection, not a preferred game. If no available instrument fits, the Planner records `needs_instrument`; no fallback publishes or additional model call starts automatically. Device context is unknown unless observed. Selection does not establish that an instrument is best, engaging, or effective. Legacy saved intake requests and cycles remain readable as legacy fixed-instrument behavior, never retroactively attributed to the Planner. Raw provider responses are checkpointed before validation and reused on restart.

Spelling items freeze word identity, accepted forms, response mode, measurement role, and source evidence. In a server-bound item whose frozen measurement role is instruction or practice, hiding written letters does not revoke requested spoken teaching. Elli may use the canonical target, language knowledge and available pronunciation reference to choose sounds, syllables, blending, letter names, spelling relationships or worked demonstrations, and set supported speech pace. Missing dictionary coverage is uncertainty, not a prohibition on teaching. Such help is recorded as assistance on that item. Evaluation, fresh checkpoints, Quest and Boss retain their independent-answer conditions; browser practice or visibility flags cannot reclassify a frozen measurement role. A requested slower whole-word replay remains elicitation, not a syllable or letter hint. A selected rate is bound to its item and launch. Another item uses its normal default at stream initialization unless Elli chooses a rate for it; a snapshot update must not stop already-owned incoming-item audio. When the typed chart is active and a presentation is bound, each spelling playback acknowledgement records a typed `stimulus.played` fact citing that presentation, including actual generated speech rates (or unknown), playback identity and delivery outcome. Otherwise the session playback trace retains those conditions and typed-record unavailability is logged; no typed fact is invented. A receipt write failure is logged and does not withhold playback completion. These are presentation conditions, never academic outcomes. A speech setting or provider response is not proof of audible delivery, comprehension or learning. A later unassisted recall opportunity can measure performance after practice, but the word remains previously exposed. Immediate recall is not delayed retention. Neither a new item ID nor a successful game resets word exposure. The final recall check includes targeted and initially secure words, and incomplete coverage remains explicit.

Verified implementation-repair evidence is operational evidence, not child-learning evidence. Reusable engineering lessons may describe only implementation conditions, reproduced defects, verified changes, provenance and uncertainty. Failed or incompatible repairs cannot become trusted lessons. Selecting a lesson is not evidence that it improved a later artifact; recurrence, verification, latency, and cost remain separate measured outcomes. These records cannot change academic contracts, weaken verifiers, create child preferences, or promote simulation observations into a real chart.


## Spelling chart authority — approved, not yet activated

Milestone 1 supplies a standalone spelling department. Until an explicit cutover,
legacy production paths remain authoritative; this section does not activate it.
The new department records small, strictly validated typed facts in the child's
append-only SQLite chart. Views, scoring, evaluations, pattern history, reports
and Planner packets are pure projections; no legacy cycle commands, SM2 fields
or JSON learning records are inputs. Missing history stays missing.

Commit sequence and server-recorded time establish what was known when. Caller
clocks cannot reorder facts or establish preregistration. Priors precede every
Discovery response for the assignment; forecasts precede recorded school results.
That latter boundary alone does not prove a forecast preceded the actual test.
Rooms submit raw responses; code scores frozen accepted forms. Assistance is
per response, including presentation support; audio replay alone is not help.
Only first, unassisted Discovery measurements with known outcomes evaluate
priors. Prior word exposure remains visible across sessions. Unknown, skipped
and ambiguous outcomes remain missing evidence, not failures. Coverage accompanies
accuracy. Plans cite reproducible evaluations and their actual input responses.
Corrections preserve identity and cannot alter facts already depended on.
The shared chart infrastructure is subject-neutral; spelling owns its schemas,
taxonomy and measurements. No kiosk, Planner or other subject is wired here.

For the unactivated spelling department, forecasts and Planner decisions cannot
be corrected into different predictions or decisions at their original time.
Response corrections can only downgrade reliability or add support: never replace
a typed answer with another answer, upgrade an unknown result, or remove help.
Pattern tags freeze when priors exist. Protocol 1 accepts only the canonical word
frozen by the assignment; a presenter cannot add alternative answers. Hearing an
unanswered audio-only prompt is elicitation, so resuming it preserves eligibility.
Prior answered attempts and visible/support/practice exposure remain exclusions.

## Spelling kiosk cutover — implementation authorized, activation explicit

The approved next milestone connects the typed-fact department to a dedicated
spelling kiosk journey. `SUNNY_SPELLING_CHART=1` selects that path; an unavailable
chart fails visibly and never falls back to JSON cycles or SM2. Other departments
retain their existing authority. The child-chart doorway provides spelling facts
and profile facts from SQLite only. Parent-confirmed assignment input creates the
source artifact; the Planner alone supplies pattern tags, priors, the teaching
program and the forecast. Code validates those proposals and measures responses.
No default probabilities, simulated answers or fallback teaching plans are allowed.

Discovery covers the assignment before a teaching plan is requested. Each launched
item has a server identity, frozen instrument and assistance conditions. Exit and
resume use committed facts; duplicate submissions cannot create new attempts.
Practice is visibly separate from hidden recall. Recall covers initially secure
as well as targeted words. The school result is entered explicitly by a parent;
missing results remain missing and are not filled with failures. Each fact can
currently be corrected at most once; the parent UI must disclose that limitation.

Provider requests use durable operational checkpoints outside the event stream:
claim before calling, preserve the response before validation, and reuse it on
restart. Each explicit user retry creates a separately preserved attempt after a
recorded failure, with at most three attempts per explicitly opened batch for a stage
or spoken word. Exhaustion pauses requests; a parent may explicitly acknowledge
and open another bounded batch without deleting any earlier checkpoint. No retry
runs automatically. After any failed audio attempt, further provider attempts
require the parent recovery action; child taps and restarts cannot drain the budget. A request with no recorded outcome requires an explicit parent
acknowledgment before another attempt; an active in-process request cannot be
recovered concurrently. Saved invalid output and failures remain auditable. Request checkpoints name the explicitly configured model. New prior provenance
records its input sequence cutoff and model; citations identify supplied facts,
not every unrelated chart event. These checkpoints never supply child
observations. Verification uses synthetic charts and recorded provider fixtures;
those fixtures cannot be selected for a real child. Activation and host readiness
must be proved separately from module and browser tests before child acceptance.

Parent-transcribed sources declare `sourceKind: parent_transcription`; a text
hash is never presented as proof that a school photograph was attached. The
existing hash field names remain readable for earlier typed facts.

The spelling parent screen is not access-controlled on the kiosk; there is no
parent PIN. Kiosk identity still restricts requests to the active local session.
A one-time, explicit legacy-profile adapter may prepare a draft containing only
display name, interests, companion, support needs and reading level. A parent must
review/confirm it before one child.profile_set fact is appended. The draft is not
Planner input. No word bank, SM2 history, old cycles, scores, session notes or XP
may cross this boundary. Verification uses synthetic profiles only. Existing
source files are retained unchanged; installation may prepare the draft, while
confirmation belongs to the first parent testing/setup screen.

## Original-kiosk spelling plumbing — authorized integration

The original kiosk, board, companion and activities remain the child experience.
The separate spelling-only UI is superseded. The approved integration records typed
SQLite facts alongside the legacy cycle projections still needed by those screens;
legacy projections do not override typed facts or supply invented history. The
existing targeted-board Planner remains on its current decision path in this
milestone. Assignment capture preserves an absent scheduled test date as explicit
`null`; it never guesses a date. Parent-entered school results still require the
actual test date, and forecast prospectivity continues to use that actual date.

Engagement facts record a session, launched node, optional presented item, unique
observation identity, named metric and nonnegative integer measurement. Only the
room or system may append them. Timing, replay, erase, repeated-attempt, skip,
help, quit and later-day-return metrics are operational observations, never
correctness or mastery. Missing measurements are not replaced with zero.

Original-kiosk presentations retain server launch ID, canonical node ID and source
item ID as immutable provenance. Responses retain their source attempt ID for
idempotent delivery. A response must cite a previously committed presentation;
retry cannot replace its captured answer or move it to another item.

Unmeasured per-item support is explicit null, never false or zero. Original
instruments whose presentation support is not fully measured are practice. Raw
answers may still be scored, but unknown support cannot establish independent
evidence. Corrections cannot replace unknown support with an asserted absence.

Parent test schedules are append-only parent facts: a usual weekday or an explicit
assignment date (including explicit unset). An assignment exception takes precedence
over the latest usual weekday. The default means the first chosen weekday strictly
after the assignment ingestion calendar date (UTC); the parent page shows that
date and offers an exception. Printed dates remain proposals. With no parent fact,
the effective date is null. Projections retain the responsible schedule fact ID;
new original-kiosk forecasts must cite the fact supporting their scheduled date.
Schedule changes never rewrite a saved forecast or actual school result date.

Original activity limitation facts preserve server launch provenance, captured non-spelling choices and reported aggregates separately. They explicitly state that per-word spelling responses are unavailable or the response is not a spelling answer. They never create scored word responses or independent evidence. Shown explainer chunks record exposure only when rendered, not when the node launches.

## Keyboard input mode is not a spelling answer (contract 57, owner 2026-11-10)

A Japanese-input keyboard turns typed letters into kana ("forgot" arrives as "フォrゴt"). Code reads the kana back to the letters she typed before scoring and keeps the keyboard's raw text as a fact beside the answer. When two keystroke spellings make the same kana and only one is the word (カ is "ka" or "ca"), or the text cannot become plain letters, the answer is not scored: it is neither right nor wrong. The companion is told, as a fact, that her keyboard is in Japanese input mode. Answers saved before this rule may be re-scored only by an explicit operator command that appends an `observation_rescored` record through the repository: each record keeps the old answer and result, names its source and reason, and lists the evaluations and decisions that cited the old result. Those are history and are not recomputed. A re-score never changes a board, a lifecycle or a seal, and refuses when a published board's seal no longer matches. The spelling chart's own response facts are not rewritten by it.

## Every try is saved (contract 58, owner 2026-11-10)

Each answer she gives on an item is its own observation, in order, with its try number. Only the first try can be independent evidence; a retry on the same item is practice and is marked as a retry. The game contract, not the game, hands over every try it saw for each item. First-try accuracy and how many tries she took are read from these records; a retry is never reported as a lost answer.

## The Planner remembers earlier weeks (contract 59, owner 2026-11-10)

A tutor remembers the student week to week, and so does the Planner. Every Planner question that plans a board (the first board of a new list in spelling and math intake, the Teaching board, and every next board) carries one short line naming her earlier weeks, and a `read_past_weeks` tool that pulls them from her records: an index of every earlier homework cycle (any subject, any status), one week in full a page at a time, a search across weeks by word, ending (`-ant`) or text, and every self-review the Planner wrote. Code reads the canonical cycles, the planner-journal files and the session scorecards; nothing is summarized by an AI and nothing recommends (contract 72 orders the Planner's own notes for page one by a fixed rule). For each week it lists her words or problems, her first tries on her own over time (a retry, help and the school test kept apart), the boards and stops, the Planner's decisions with their self-reviews and her first tries on that board's targets before and after each decision, the Planner's checked calls, preregistered predictions inside or outside their range, learning and play minutes when recorded, and the graded school test for that homework id or that none was uploaded. The week being planned is left out. The archive a question reads is frozen with that question so a restart asks the same question; questions started before this contract replay without it. The tool's schema is the same for every history: week ids are free text checked by code. A reader failure leaves the question without past weeks and is logged; it never stops a board. Her own conclusions here are the Planner's earlier words, labelled by week and date, beside counted results: history to weigh, never an instruction. Measured: whether a new list's first board cites an earlier week, and her first-try accuracy on targets that share a pattern with an earlier week.

## Ready on paper (contract 60, owner 2026-11-16)

At each decision the Planner may give, per concept, the chance she gets it right alone on paper now, with why and which paper would show it. The judgment is the Planner's; code saves it on the decision, logs any concept at 0.8 or more as ready for the parent, and shows every call back to the Planner beside her paper result. A parent tags each paper item with its concept. A call is scored only by her next paper done alone after it: a school test, or a home check recorded as done alone; paper done with help, and practice in Sunny, never score it. Across calls and assignments code checks whether a higher chance has gone with a better paper result (Spearman's rank correlation), and says nothing until 5 calls are scored. Ranking is not enough: code also reports calibration, the average chance against the average paper result (too optimistic or too cautious, in points). When the Planner names a concept's problems or words, code locks plain arithmetic's guess beside the call (her last 10 first tries on her own on them before the decision, smoothed), scores it against the same paper, and reports which has been closer: the AI must beat arithmetic to earn its cost. A ready call is advice to a parent, never mastery and never a gate.

## The Planner reads its theory back (contract 61, owner 2026-11-22)

Both parents saw in five minutes that Ila followed the rounding rule without the concept ("I don't understand the concept"); the Planner drilled the rule. Before each next board the question now carries, laid out by code as facts with ids the Planner can cite: a parent's or tutor's dated teaching notes, read first as outside knowledge (`teaching_notes.md` in her folder, never committed); her own words about understanding to her companions on this assignment, verbatim; problems or words right only with help; and her wrong answers exactly as she gave them, grouped by the Planner's own concept tags. Code names no misconception. In `decide` the Planner reads its last theory back and grades it supported, revised, falsified or unclear against that evidence, states one belief about how she thinks about the skill (not her score, game order or mood) and a competing explanation, and says which problems on the board tell them apart. Code owns the shape only: a grade citing no offered id is saved as unclear with the grade it claimed, and a decision with no read-back is saved as unclear and logged; neither stops the board. The read-back is stored on the decision and in her planner journal, and the next question shows it back. Decisions saved before this contract have none. Measured: whether a read-back names her misconception on its own, and her later independent accuracy on the items its board aimed at.

## A companion that states an open problem's answer is recorded as help (contract 62, owner 2026-11-23)

Every reply sentence is checked against the open problem's frozen answer. A sentence that states it is spoken as she wrote it, and the item is recorded as assisted, whatever its measurement role (owner 2026-11-23: honesty lives in the record, not in gagging the persona). How to help stays the companion's judgment.


## The Planner is a tutor, not a procedure (contract 63, owner 2026-11-24)

The next-board Planner is asked as the child's tutor: a persona (a tutor with twenty years of experience, who knows this child from her record), the goal (she wants to come back, and she does this work on her own by the school test), her work laid out plainly (every answer on the assignment, oldest first: date, problem, her answer, right or missed, on her own or with help), her words, the notes from her family, its own journal and checked calls, and what it can do with its tools. No step order is given. Reading back its theory, a competing explanation, a self-review, item calls, a school-test forecast and ready-on-paper calls are offered in `decide`, never required; code locks and scores any it makes, exactly as before. Each question still records one decision (`status`, `reason`, `progression_action`), so where this contract above says a decision must cite evaluations or record what to preserve, change and test next, read it as offered; the same holds for the read-back in contract 61. `ask_parents` lets the Planner leave a dated note or question for her parents in her planner journal; it never waits for a reply and never blocks a board. Record honesty (who helped, unseen checks, scoring by code) and safety stay in code. Measured: whether the Planner names a missing concept that a parent names, whether it changes approach after repeated misses, and her first answers on her own afterwards.

## Games that improve with her: cards, verdicts, repair and the shelf (contract 64, owner 2026-11-28)

The owner's claim: if games can be repaired for her from honest signals, the more she plays the better her games fit her, new boards start from what has worked rather than from zero, and her grades on paper done alone stay level or rise, for both twins, whatever their brains. Two AI roles remain (Planner and Experience Creator); code owns every fact below.

**Game card.** Each played game has an identity (game id, version, parent version, the order that made it, builder model, hash) and declares at build what it is: concept, representation, what she must produce (for example taps a choice, or types the whole rounded number), and whether help is on screen before a try. Its card is a view computed by code over the canonical cycle and her interaction events, never a second writable store, and per child: one child's card never shows the other twin's evidence. It holds counts with totals, never labels: each play's first tries on her own, helped or unknown, seen or unseen; interaction counts; her results on everything else that day; what came next on that concept done alone and unseen (next check, Quest, Boss, paper); and the Planner's verdicts and predictions on it with their outcomes.

**Lookups, not loading.** The next-board question carries only the cards of games she just played and one line per shelf game for the assignment's concepts. `read_game` and `read_shelf` (by concept or by declared trait: representation, what she must produce, help before a try) return more on request. Raw interaction events never enter the Planner's question. Pooling by trait lets thin evidence per game add up across games that share a trait. The same holds for her work (owner 2026-11-28, context engineering: Ila's question was ~100k tokens before any lookup): where contract 63 lays out every answer on the assignment, the question shows the two newest boards answer by answer and each older board as one tally line, the games from the two newest boards, and her 25 newest spoken lines; every answer (`every_answer`), every played game (`played_games`) and all her talk (`her_talk`) stay one `read_record` away and remain citable. Code logs each question's starting size.

**Verdicts and bets.** For each game she played, the Planner may record a verdict: keep, repair (with a one-sentence change), rebuild (what to keep and drop), build on, demote, retire, or not enough yet. Each verdict is its own small saved write, never part of one large answer; none is required, and a missing or failed verdict never blocks a board. With a verdict it may lock a prediction with two separate lines: a play line (interaction evidence only, never academic) and a learning line, scored only by her later first tries done alone on unseen problems and by paper done alone. Code scores both beside plain arithmetic (her last 10 first tries alone on that concept) and keeps a track record of whether games it promoted were followed by better alone, unseen and paper results than games it demoted; the Planner sees that record as an observation, not proof.

**Repair and build on.** When the Planner orders a repair or build-on, the Experience Creator receives that game's code, its card, and the order, and returns a new version for her next board only. This is the one exception to Creator output not being fed forward: a prior game is material to edit, never child evidence. Published boards and artifact bindings are never touched. Repairs keep the mechanic and use fresh problems; graded-test items never enter a game. A failed repair leaves that stop off the board, or uses the prior version only when the order named it; the board always publishes.

**The shelf.** Her shelf is a view: games with standing for this child and concept, as mechanics without problems; the Planner supplies fresh problems on every use and code marks any seen. Quest and Boss may come from or go onto the shelf, and may be a library game: new or familiar is the AI's call (FREE-01, owner 2026-12-15). Whatever the game, a Quest or Boss checks her own items on her own (unseen problems with `check_first`; her list words hidden while she spells), never with a teach game, and never with a game built for another child from her record; its lineage (`buildFrom`, `libraryGame`) is recorded on the node. The hand-built 3D library games are shared: every child is offered each one in her subject, tried on her own evidence, and one her own tutor or parent retires leaves her menu only (owner, 2026-12-21); her items, scores and verdicts never reach another child. Retirement is the Planner's, a parent's, or code's for safety only; code never promotes, demotes, retires or picks a game. A retired game has no standing: her shelf leaves out a game whose latest Planner verdict is retire, and a game a parent retired (a `game.retired` row in her chart written as the parent's). A later Planner verdict can bring its own retirement back; a parent's stands (INSPECT-01, owner 2026-12-21).

**Safety net.** If no successor board is ready, she keeps her current board and may play any game from her shelf. It is recorded as practice and starts no decision.

**Honest inputs.** Help status unknown never counts as on her own. Paper entry asks whether it was done alone, and code marks each paper problem seen or unseen from her exposure record. Interaction events (time to first touch, help opened before a first try, idle, answer changed, quit point, replays she chose) are interaction evidence only.

Measured: whether her first tries alone on unseen problems and her paper done alone rise above her own baseline after repairs begin; whether verdicts beat arithmetic; whether the twins' shelves diverge on the same kind of skill (identical shelves would mean adapting to the topic, not the child); and whether each new chapter reaches paper-ready in fewer sessions.

## Help heard in the room is recorded as help (contract 65, owner 2026-11-29)

A grown-up explaining a problem while she answers it is help, even when her companion is minimized and the game saw nothing (E1; Ila 11/28: an answer given right after an adult explained was saved as on her own). At session end the room-talk digest marks each adult quote with whether it gives or explains part of a solution (a number, letter, step or method); praise, encouragement, offers of a break and talk about the app do not. Code, not the model, finds when that quote was heard from the session's own heard lines, and every answer of that session saved within two minutes after it is raised to assisted with the scaffold `adult_in_room` and a confound naming the digest. Only support is added: the answer, its score, exposure and measurement role are unchanged, an assisted answer stays assisted, and the change is one recorded transition with its reason. Her own words, reasoning aloud included, never mark help. Room talk marks help and is never academic evidence on its own; no quote or digest becomes an observation. A digest that cannot be made or read changes nothing and is logged. Measured: how often adult help is found per session, and whether her answers marked helped this way differ from her answers on her own on the same words.

## A question that shows her answer is recorded as answer shown (contract 66, owner 2026-12-01)

Issue #61 (Ila, 12/1): a pattern question read "Which one is sudden + ly?", so the answer could be read off her screen. Code compares what the screen said when the item opened (kept by the game contract, never by the game) with the item's answer: for a word, the whole word, its parts joined, or its letters in order, outside her choices (lines of one word each, two or more of them, are choices, where a spelling belongs); for a number, the problem's own wording (`answerInWording`). A hit saves the answer as assisted with the scaffold `answer_shown` and logs ` 🎮 [answer-shown] [flagged] item=… where=question|screen`. It is a label only: the answer, its score and the board are unchanged and nothing is refused. Such an answer is never her own work. Measured: hits per session, checked against real screens for false alarms before anything beyond the label reads them.

## Today's goal per subject is the Planner's bet (contract 67, owner 2026-12-01)

Each Planner board decision, at every stage, may set today's goal for its subject with `set_daily_goal`: a number of her own right answers today and one line why, from her record. It is a prediction: code locks it on the cycle (`dailyGoals`, with its family day, stage, lock time and expected metric `own_correct_answers_today`) and logs ` 🎮 [subject-door] [goal] [set]`; the latest goal of a family day stands. Code never invents a number: with no goal set today, her door shows no arch. A rep is one observation that day (the family clock) on that subject that is right, unassisted and not answer shown (contract 66); only reps after the goal's lock time count toward it, so a goal is a bet on what comes next, never on work already done (2026-12-02); a retry that is right counts, a wrong answer, help of any kind, unknown help and finishing a game do not. Code counts reps in one place from her record (` 🎮 [subject-door] [rep] [counted]`, ` [arch] [full]`); the kiosk only displays. Reps and goals are interaction facts for her door, never mastery. When every subject with a goal today is full, the grand door opens once a family day and she gets a chest from the existing loot table, saved with its receipt (` 🎮 [subject-door] [surprise] [opened]`). Measured: how often her day's reps reach the Planner's goal (the goal's calibration), and her first tries alone on unseen problems and paper done alone on days with and without goals.

## A first check finds where she is and what she can already do (contract 68, owner 2026-12-02)

A new assignment's first board opens with a short check before any teaching. The tutor's goal says a good first check "finds where she is and what she can already do underneath it, and stays short", and at intake the tutor may write problems of its own with `add_problem` (easier, underneath or different from the worksheet; Sunny computes each answer; the same tool as later boards). Why: a check made only of worksheet problems can show a child is lost without showing where to start. Code adds no pretest and no minimum; the tutor decides what to check. Written problems are unseen and carry `planner-written:<id>` provenance.
Measured, per new assignment: how many first-check problems and minutes; how many sit below the worksheet and how she does on them; whether the first teaching stop starts at the level the check found; her first-try accuracy on that teaching stop compared with the previous new assignment's; and quit, "not sure" or rapid-wrong signals during the check (it must stay short).

## The tutor bets on her experience and sees how its boards were played (contract 69, owner 2026-12-02)

A child's boards shrank to two stops after she said she was tired of the app: the tutor read "tired" as "give her less". The owner: "I want to know why it didn't know." It had a scored loop for her learning and none for her experience. Before each next board the question now shows, counted by code from her play, how she played each recent board: stops finished out of the board's stops, the family day she first played it, and the first later family day she came back to this subject (or not yet). With its experiment the tutor may lock an experience bet: the chance she plays every stop of this board, the chance she comes back to this subject on a later day, and why. Code scores it only from her play on the board it was made for (a chance of 0.5 or more is a bet that it happens; finishing is known once every stop is done or a later board replaced it; coming back is known once she plays on a later day) and shows the result beside its word bets. Code names no cause and sets no board length; what makes a board worth coming back to is the tutor's to learn. These are interaction facts, never learning evidence or mastery. Measured: how often its experience bets come true over time, stops finished per board, and days she comes back, with her first tries alone and paper done alone unchanged or better.


## Every session is recorded (contract 70, owner 2026-12-03)

Why: as AI gets smarter, nothing of value is lost; a year from now we can ask how many times and when she used Sunny on a given day, for how long, and what it cost. Each session writes to her chart a `session.started` row (session, subject, homework, companion, commit, host, browser, the default network interface and whether it looks like a VPN) and a `session.ended` row (start, end, duration, how it ended: `ended_normally`, `closed`, `recovered_after_crash` when the server finds a started session that never finalized, or `backfilled`; minutes by kind from `sessionTime`, stops played and completed, companion time to first audio p50/p90). Every Claude call names its session and child when known; at session end one `ai_usage.recorded` row per model and part holds calls, tokens and `costUsd` from the dated price table in `src/shared/aiPriceTable.ts` (`priceTableVersion`; a model not in the table costs null, never guessed), and `voice_usage.recorded` holds text-to-speech characters and speech-to-text seconds by provider. A call for a known child outside a session gets its own row with no session. Each saved Planner decision names its model and sha256 hashes of its prompt and full request (`provenance` on the decision, `planner.decision_recorded` in the chart), and its request copies are kept compressed. Every reward receipt is mirrored as `reward.recorded`. A session folder's record files (metadata, summary, transcript, events, game traces, post-session truth) are kept forever. `npm run sunny:ledger:backfill -- --dry-run` counts, and without the flag writes, rows for older sessions, daily usage totals and receipts; it is safe to run twice. Recording never blocks or breaks a session: a failed write logs ` 🎮 [session-ledger] [write] [failed]` and the session goes on. These are interaction and usage facts, never learning evidence: no row here is an observation, a mastery claim or a reason for a decision. Measured: the share of sessions with both rows, the share ended by `recovered_after_crash`, and the share of Claude cost attributed to a child.

## Sunny proves its value from the record (contract 71, owner 2026-12-03)

Why: "constantly prove that Sunny works or does not work", so that when someone says these are cute 3D games with no value, the owner pulls a report generated from the record, not from memory. Four pieces. (1) Every math answer is in her chart: each save of a math learning cycle mirrors the answers it added or changed as `math.answer_observed` rows (homework, item, stop, prompt, her answer, right or not, help status and scaffolds, exposure, provenance, measurement role, observed time, confounds); a later change such as help heard in the room or a re-score appends the answer as it then stood, and the latest row per answer is the answer. `npm run sunny:ledger:backfill -- --math-answers` (with `--dry-run` first) mirrors every older math answer once. Spelling answers were already chart rows. (2) Who taught: a parent records `teaching.source` (child, subject, ISO week, `sunny`, `parent`, `both` or `school_only`, optional note) with `npm run sunny:teaching:who`; a later row for the same week supersedes an earlier one. (3) `npm run sunny:report:value -- --child <id>` is read-only and lists every assignment in range, oldest first, with no filtering out of bad weeks: the first check (her first tries alone before any teaching on that assignment; teaching starts at her first answer in a stop that is not a check, on an item that is not a fresh checkpoint, or with help), later first tries alone on unseen problems or delayed checks, Quest and Boss, the graded test, each word or problem (first check, latest try alone, paper), session minutes and AI cost (contract 70 rows), who taught, and the Planner's forecast beside plain arithmetic and the paper. Only first tries done alone count; helped, unknown help, answer shown (contract 66) and retries are left out and counted beside. Missing data is printed as missing, never guessed or shown as zero. (4) `npm run sunny:ledger:check -- [--day]` reads one family day per child (sessions started and ended and how, minutes, AI cost, answers, rewards, failed ledger writes in a given log) and flags gaps: a session with no end row, learning minutes with no answers, sessions with no AI usage rows. It is a report, never a gate, and always exits 0. Recording never blocks or slows a session: a failed mirror logs ` 🎮 [session-ledger] [write] [failed]` and the save goes on. What these cannot show, and every report says so: there is no held-back comparison (no child skipped Sunny on the same work), there are two children, the first check is the tutor's own choice of problems, seeing a problem again can raise a score by itself, and who taught is a parent's own record. Measured: the share of math answers in the chart, the share of days the check finds no gap, and, per assignment, first check against later tries alone and paper done alone.

## The tutor's notebook: its own past notes on page one (contract 72, owner 2026-12-12)

Why: the Planner reached the same conclusion about a child on separate days across homeworks, each time from scratch, because its earlier conclusions sat behind `read_past_weeks`, a tool it rarely called. Every Planner question that plans a board (math and spelling intake, the Teaching board, every next board) opens, under the tutor's persona, with "What you concluded about her before (your own notes)": code selects the Planner's own earlier words about this child across all her homeworks and subjects, including the current list's earlier decisions on a next board. A note is a decision's experiment why (then a short conclusion on the last board), else its self-review's why and what it kept, clipped; a decision with none of these has no note; a cross-week claim is a note with code's score. Each line carries the date, subject, homework and, when the record shows it, her first tries on her own before and after that decision. Order is a fixed rule: same subject, then lists sharing one of her words or an operation sign (generic title words never count), then newest; at most 3 per earlier list and 1 from the current list (its last bet is already on the page); cut at a 2,400-character budget with the count left out pointing to `read_past_weeks conclusions`. No AI summarizes, nothing is ranked by judgment, and the section's title says what contract 59 and Longitudinal planning say, without prohibition wording (contract 63): history to weigh, not instructions; code's counts are the record. The Planner decides what to do with them. No history, no section. An archive frozen before this contract replays without the section, so saved turns keep their request; a frozen next-board question keeps its saved prompt. Each question logs ` 🎮 [planner-notebook] [included|none|frozen-question|failed] child=… stage=… notes=n chars=c`. Measured: how often a decision's reason or experiment cites an earlier note without a `read_past_weeks` call, and repeated discoveries of the same pattern across homeworks.

## How long each answer took is a fact on the answer (contract 73, owner 2026-12-13)

Why: watching a child play, the owner saw her tap answers very fast without reading; the record could not show it, because a saved answer kept no time. A saved answer may now carry `responseTime`: whole milliseconds, what the time is measured from (`item_opened`, `previous_try`, or `unknown`), and whose clock measured it. `sunny_server` is Sunny's server clock: the game contract reported the problem open, then each answer, and the server noted when each arrived (the same times the companion already reads). `game` is the game's own timer for a first answer that Sunny's clock did not time; its start point is unknown. Sunny's clock wins over the game's. A time outside 0 to 1 hour, a game's 0, or a time code cannot place on a try is left out, never replaced with zero. The time is mirrored into `math.answer_observed` only when present, so an untimed answer's row is unchanged. The Planner reads it as a fact: each answer line in her math answers says how long it took and whose clock, and each board in "How she played each board" counts its timed first answers (how many, by which clock, median, fastest, slowest) and its timed tries again (how many, median). Code names no speed as fast or slow, sets no threshold, and blocks or changes nothing; what a time means (reading, guessing, knowing it cold) is the Planner's to judge with everything else it sees. Times are interaction facts, never correctness or mastery. Measured: how often the Planner's reasons cite answer times, and whether first tries on her own after it changes course on fast answers improve.

## Each forecaster sees its own track record (contract 74, owner 2026-12-13)

Why: each forecast of a school test was scored alone, and no forecaster was ever shown how its earlier ones compared with the graded results, so a forecaster could not see a pattern in its own error. Code computes, per child, subject and kind of forecast, one row per graded school test: what was forecast (the latest lock before the test day, how many days before the test it was locked, how many locks in all), her score, the signed error (forecast minus her score, in points, against the middle of a range; negative means the forecast was below her score), whether she landed inside it, code's baseline locked beside it with its own error, and the accommodations recorded on the paper. Kinds: the Planner's `school_test_forecast` (math from the cycle; spelling from the chart bond), its test plan (reps to pass and reps reached, score range), and the day-one `readiness.forecast` shown beside them while both spelling forecasts exist (owner decision 2026-12-13: merge into the Planner's series is wanted; retiring the day-one stage is a separate change). The canonical Planner's opening carries the section "Your forecasts against her graded tests" for its subject (this is the page `school_test_forecast` and `set_test_plan` are decided from), oldest first, within a 4,000-character budget whose older rows are counted and point to `read_record forecast_track_record`; the spelling forecaster's packet carries `trackRecord` beside its raw accuracy rows. A spelling `school_test.recorded` may carry `accommodations` like a graded test. No row is hidden by a threshold, no wording says how to adjust, and code applies no correction: the forecaster decides. A frozen question keeps its saved prompt. A spelling-department packet whose summary cannot be built says so in the packet and logs ` 🎮 [forecast-track-record] [packet] [failed]`; the stage goes on. A spelling row counts only the Planner's `school_test_correct` locks and says how many tested words it covered. Each next-board question logs ` 🎮 [forecast-track-record] [included|none|frozen-question|failed] child=… stage=… subject=… rows=n tests=n chars=c`. Measured (30-day trial, ticket TRACK-01): the gap between forecast and graded result shrinks over the tests in the window and beats the code baseline locked beside it; failure is no shrink after 3+ tests, or the record seen and the forecasts unchanged.

## School papers file themselves (contract 75, owner 2026-12-08)

Why: papers ingested by hand through chat loaded one twin's packet for the other. A parent now drops a scanned paper into `Sunny Inbox` named date, child, subject, kind (the scan date); the sorter (`docs/SCHOOL_PAPER_SORTER.md`) files it. It never guesses the child: the name written on the paper must be the child in the file name and not her sister, or the paper is moved to `Needs a look` with one sentence; newsletters carry no name and are written only to the child in the file name, so a date is never copied between twins. Page text comes from free on-device OCR and one cheap vision-model call per paper reads the rest (one config value); every row names what read it so a stronger reader can re-check it later. It backs up her chart, keeps the original by fingerprint, and writes `document.ingested`, one `document.page_read` per page with its full text, one `paper.question` per question of a non-test paper with the Go Math lesson and state standard beside the free-text skill, and `school.date_noted` for each announced date (only ever added; a changed date is logged in `record-changes.log`). A test goes through `recordGradedTest`, the one path for graded tests, with the teacher's marks as the record and Sunny's reading as `paper.read` only where it disagrees. A spelling test is linked to her list by its words; a test already in her record is matched by content and not recorded twice. These rows are records of the paper: they are AI readings beside the teacher's marks, they never calibrate or score a prediction (that remains returned graded work confirmed above and `prediction.scored`), and homework is only handed to the existing intake's inbox; the Planner starts when a parent says go. Measured: papers in `Needs a look` per week and why, and human-caught filing mistakes (target zero).


## Each piece of content is inspected against her record (contract 76, owner 2026-12-21)

Why: nobody could say whether an old game still worked, and standing formats had never been judged. A hand audit then miscounted, because it used its own counting rule. `valueReport --content` is a read-only report from one child's cycles: every standing format, library game and built game she was given, how often it was placed and played, the last day it was played, and her first tries done alone under contract 71's one rule (help, unknown help, an answer shown and retries are left out and counted beside), on the family calendar. It follows each word or problem whose first try alone was a miss to her first try alone on a later family day, once per item, and names the pieces that touched it in between. A piece that recorded no answers is listed as never played; a missed item with no later try is listed as such. These are facts for the monthly inspection (`docs/audits/content-inspection-checklist.md`) and the owner. Code gives no verdict, retires nothing and changes nothing a child sees. A pattern across pieces is an observation, never proof that a piece taught her. Measured: per child, how many missed items get a later try alone, and how many of those are right.

## The tutor's checks are in her chart (contract 77, owner 2026-12-21)

Why: the tutor's code-written checks are the neutral test of whether she learned, but they lived only in the tutor's own folder, outside her chart and its backup, so no report could set them beside her games. Each saved tutor event that is a learning fact is mirrored into her chart as it is saved: the skill the tutor picked (`tutor.skills_picked`; its untaught comparison is retired by contract 80 and is null on new rows), each blind, mastery or retention check with its near and far scores and how it settled (`tutor.check_taken`), and each practice-set answer with the question and what she wrote (`tutor.practice_answer`). A practice answer is practice and never a check. Doors, prizes and builds make no row. The mirror never blocks or changes the tutor: with no chart it writes nothing, a failure is logged ` 🎮 [session-ledger] [write] [failed]`, and the tutor's own files remain its working record. Earlier history is backfilled once; a row already in her chart is not written again. The rows carry the tutor's skill names; code does not label a game's answers with them. Measured: every tutor check in her tutor folder has a row in her chart.

## Every game she plays is in her chart (contract 78, owner 2026-12-21)

Why: she won chess as her tutor prize and played it for about an hour, and the only trace was one log line, so nobody could say what she liked, when she quit, or when the prize grew old. The game player that hosts a prize or a call game now sends each game once to her chart as `game.played`: where she played it (prize or call), how it ended (win, lose, draw, finished, or left before the end), when it started and ended, and the game's own counts when it keeps them (moves, level, captures, undos, hints, idle moments). This is play, never learning evidence: no row is a check, a score on a skill or a reason to change her plan. Recording never blocks the game: a failure is logged and the game goes on. Measured: every game she opens in the game player has one row.

## Her count is expected before she sees the board (contract 79, owner 2026-12-21)

Why: a homework with no plan had no count, so its door could never open, and a first board could not carry one. `set_test_plan` now says the count is expected for every homework with open work and is sized from her record on similar work and from how past counts compared with her results; it is still the Planner's bet and code never invents a number. Both intakes offer the goal and plan tools (spelling locks as stage `spelling-intake`). An intake with no test date assumes the Friday after today (one function for both subjects), tells the Planner it is assumed, saves it as `inferred_next_friday`, unconfirmed, and logs ` 🎮 [spelling-discovery|math-intake] [test-date] [assumed]`; a date a parent gave always wins. An intake with a test date, or a next-board decision for a homework that has no plan yet and whose test is still ahead, that would finish with no plan asks once more in the same conversation: one extra turn at most, in which only `set_daily_goal` and `set_test_plan` run, so the accepted board is not rebuilt. No count, or a failed ask (` 🎮 [test-plan] [ask-failed]`), logs ` 🎮 [test-plan] [missing]` and the board goes out; a missing count never holds back a board. When the latest plan asked for more than her door shows, the next-board opening says both numbers in one line. Measured: boards published with ` [test-plan] [missing]` per week (target zero for homework with open work), and plan counts against reps reached at the graded test (contract 74).

## The tutor door proves what lasts (contract 80, owner 2026-12-21)

Why: the tutor door is meant to answer whether she learned a skill and kept it, and a review of its record by four models from three companies found it could not say so plainly. Its clock checks had only a few different answers, so a child could learn the answers, not the skill; an untaught comparison skill added a check that a real child found unfair and was too small to prove anything at two children; once the prize was won the door slept for a month, so the 3-, 7- and 14-day reviews never reached her; and the report never set her games beside a plain check. Five rules. (1) A fair check: every code-written check of a skill has many different answers; each elapsed-time check on its own has 10 different answers and at least 3 questions across the hour. Each half-done answer saves its question; a half-done check whose questions changed under it, or one on a retired comparison skill, is set aside with a log line, never graded. (2) The untaught comparison is retired: the tutor picks one skill from her whole record (a gap first if she is behind her class, ahead if her foundations are solid) and says why; no new check is asked on a comparison skill, and old checks and rows keep theirs. (3) A due review opens the door by itself, also after the prize is won: 3 questions on the passed skill, no bar on the meter, then the door sleeps until the next review or day-30 check, and a sleeping door looks again when that time comes. A due day-30 or day-60 check comes first, a half-done review never opens past urgent help or a half-done check, and a missed day-30 or day-60 check starts its new round of checks even with the prize won. (4) Read-aloud: when her chart's reading profile asks for it, the narrator (ElevenLabs, never a browser voice) reads each check question to her, urgent transfer checks included, and she can hear it again; only the newest question may play and nothing plays after she leaves. An answer records read-aloud only when the narrator finished that question and the server voiced it for her; the check row in her chart counts them. A page cannot claim read-aloud for a child whose chart does not ask for it. (5) `valueReport --tutor-door` shows, per passed skill, the check before teaching and the passed test, then day 30 and day 60 done alone (saying how many questions reused facts she had seen), and the blank answers counted apart; and a games column: each math homework game (each game of a homework apart) tied to exactly one tutor skill by its title alone (a mixed homework, or one about fractions, decimals or money, is left out, never guessed), her first tries alone in it under contract 71's rule (help, an answer shown and retries are left out), and the first plain check of that skill at least 3 days after her last play of any kind. The game agrees when the two are within 20 points, and is "not enough yet" under 6 tries or with no such check. Code gives no verdict beyond that and changes nothing a child sees. What this cannot show, and the report says so: two children, no held-back comparison, and seeing the skill again can raise a score by itself. Measured: per passed skill, day-30 and day-60 against before teaching; reviews taken against reviews due; and games that agree against games that disagree.

## Sunny looks back before every homework (contract 81, owner 2026-12-23)

When a new homework arrives, in any subject and for any child, one AI reads that child's last two months of answers in that subject before the Planner is asked anything, and names what keeps going wrong. The look is written once (`src/engine/lookBack.ts`): a subject brings only its saved answers, and no rule in it names a subject. Code owns which answers exist, every count and every date; the AI only points at answers and names what it sees. A pattern counts as a problem when it shows on at least three different questions on at least two days, both starting choices; one stuck question is not a problem of this kind. Each look is a `look_back.recorded` fact. A problem stays open on the list whether or not a later look names it, until later proof closes it. Every Planner question in that subject opens with the open problems, as facts to weigh and never as orders. A cause the AI puts down to the question or the typing is kept apart and never told to the Planner as the child's gap. The names are a reading, not learning evidence, and never change a score, a forecast or a mastery claim. A look that fails is logged and the homework goes on. For a math homework this is one AI call beside the Planner and Experience Creator, approved by the owner on 2026-12-23. `npm run sunny:look-back -- --child <id> --on <date>` prints the list as it stood on a day.

Why: a mistake with one cause came back for six weeks across ten questions and three homeworks. Each Planner saw only its own week, so no one saw the pattern until a human asked an AI to look at the whole record. The old pattern finder read files that had stopped seven months earlier and knew one subject; this replaces it.
