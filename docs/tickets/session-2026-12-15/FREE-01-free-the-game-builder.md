Key: FREE-01
Summary: Free the game builder: delete what the code tells it to make; keep honesty, safety and the record; give it facts; record what each game is
Type: Story
Priority: High
Labels: game-builder, freedom-first, quest-boss, measurement, trial-30d
Trial: 30 days, review 2027-01-15

## Why (owner's words + evidence)

Owner, 2026-12-15: "Let's turn the Sonnet free. Remove the shackles. I did like the 3D animations and stuff. It should just be able to use whatever it wants. I did want the boss and quest node to be big ordeals. But what they are, how they're done, how they're tracked, just let AI. Let them just create stuff that's going to get them to learn."

Standing authority: `AGENTS.md:1` "Freedom first (owner, 2026-12-13)": no orders in prompts to force an outcome; facts in, AI decides, code keeps safety and the honest record.

Evidence (code at `main` b311d4cc; both companies' reviews agree on every row below):
1. The live builder is `prepareGeneratedSpellingGame` for both subjects (`canonicalProgressionGenerator.ts:824-825`). Its asks still dictate genre, mood, novelty, clue form and input (`spellingGameBuilder.ts:54-58, 150, 156, 160, 174, 194`) and its self-look re-imposes a style (`:517, :519`).
2. Quest/Boss reuse is blocked in five places by an "always new" rule (Delete, rows 14-19), so the AI cannot choose a familiar mechanic even when the evidence favours it.
3. Honesty does not live in the steering lines. It lives in the contract calls and code checks listed under Keep.
4. Owner observation (not a measured cause): the biggest creative moment so far came right after earlier steering text was removed. Trade-off to expect: `ENCOUNTER_GOAL` (`:52`) is the 12/06 Boss-bench ask the children liked; the first freed Boss may feel different.

## Scope: delete

| file:line | current text (short quote) | why it is a shackle |
|---|---|---|
| `src/engine/spellingGameBuilder.ts:54` | "Make it an adventure she wants to finish: real stakes ... a reward" | Genre, mood and reward structure. Keep the clause before it (see Keep). |
| `spellingGameBuilder.ts:55`, `:58` | "Impress her any way you can ... Invent something new for her" | Spectacle and novelty orders. Capabilities stay as facts (`:64`). |
| `spellingGameBuilder.ts:56-57` | "one fight against a boss. Make it intense ... a moment of triumph ... most exciting" | Combat genre, mood, replay demand. |
| `spellingGameBuilder.ts:63` (technique only) | "Size the page with viewport units or flex (100vw × 100vh)" | Implementation technique. The screen-size fact on the same line stays. |
| `spellingGameBuilder.ts:140`, `:184` | "what she does counts more than what she says ..." | Evidence weighting in prose; give counts, dates and sources instead. |
| `spellingGameBuilder.ts:150` | "something she will gasp at" / "Invent a world ... avoid the first idea" | Emotional and originality orders. "helps her spell these words without help" stays. |
| `spellingGameBuilder.ts:156` (second half) | "give a clue instead: a picture or emoji, or a sentence with a blank" | Clue form. "do not show that word on screen" stays. |
| `spellingGameBuilder.ts:160` (second half) | "by typing or tapping letters. A wrong answer never ends the game." | Input method and what a miss costs. "spells each word at least once" stays. |
| `spellingGameBuilder.ts:161` | "(for example listen, tap, type, check)" | Implied action sequence. The `reportStep` call stays. |
| `spellingGameBuilder.ts:174` | "Do not repeat or copy them; invent something new for her:" | Novelty order. Her earlier encounters become facts (below). |
| `spellingGameBuilder.ts:194` | "something she will gasp at and want to play again" | Same emotional order in math. "solve these problems on her own" stays. |
| `spellingGameBuilder.ts:517` | "pictures and motion over words ... big things to tap, and she knows right or wrong the moment she answers" | Universal style and feedback timing in self-review. |
| `spellingGameBuilder.ts:519` (clause) | "whether the picture she needs is on screen" | Assumes a picture. Keep "describe what the screenshots actually show". |
| `spellingGameBuilder.ts:93-97` | `reason=quest_or_boss_is_always_new` (drops `build_from`) | Ruling 12/15: reusing a mechanic for a Quest/Boss is the AI's call. |
| `src/engine/spellingSuccessorTools.ts:225` | "a ${encounter} is always a new game made for her ... leave out library_game" | Same rule, library path. Keep `:224` (teach game never on a check). |
| `spellingSuccessorTools.ts:353-354`, `:401-402` | "always a new game built for her: use generated-game" | Same rule, tool path. Keep `:356-357` (unseen problems, `check_first`). |
| `spellingSuccessorTools.ts:362-363`, `:394-395` | "always a new game, so the content stays fresh: leave out build_from" | Same rule. Fresh content is guaranteed by fresh items, not a fresh mechanic. |
| `src/engine/libraryGames.ts:24-25`, `:34` | "never on a Quest or Boss" / `role === "baseline" ? game.id` | Same rule. Keep `:29-32` refused-twin guard. |
| `src/engine/learningCycleRepository.ts:1511-1516`, `:1529`, `:1556-1557` | `[always-new]` / `!encounterStop` | Same rule re-applied downstream to saved decisions. |
| `src/engine/learningCycleRuntime.ts:1238` (clause) | "a hidden-word check or her generated-game, where each word is hidden and she types it" | Fixes the encounter's game type and input. Keep "own list words ... hidden ... without help". |
| `src/engine/engagementTheory.ts:287-288`, `:294-296`, `:305` | `MIN_CONFIDENCE = 0.6; MIN_EVIDENCE = 5`; "withheld as too weak to act on" | Hides facts. Show every dimension with its count and confidence, labelled weak (owner A8, 12/14). Also feeds the Planner; see Risks. |

Net: `spellingGameBuilder.ts` shrinks; additions are only the voice guard and the mechanic record below.

## Scope: keep (guarantees)

| file:line | guarantee | why it must stay |
|---|---|---|
| `spellingGameBuilder.ts:54` (first clause), `spellingSuccessorTools.ts:356-357`, `learningCycleRuntime.ts:1215-1217, 1238` (own words, hidden, without help) | A Quest/Boss measures her own items: math problems she has not answered, `check_first`; spelling list words hidden while she spells, recorded with their true exposure | The honest check. Contract 64 forbids practice items reused as unseen evidence (`LEARNING_FEEDBACK_LOOP.md:250`). |
| `spellingGameBuilder.ts:156` (first half), `:199` | "do not show that word on screen"; "an answer already showing counts as help" | Answers hidden until answered (contract 66, `LEARNING_FEEDBACK_LOOP.md:448`). |
| `spellingGameBuilder.ts:154-155`, `:198`, `:238-239`, `:436-438` | Words/problems read from `window.GAME_PARAMS` at play time; hard-coded item ids rejected | Targets read at play time (11/25 lost-answers incident at `:236`). |
| `spellingGameBuilder.ts:157`, `:200`, `:261` | `fireAttemptEvent` for every attempt, retries too; Sunny scores | Every attempt recorded truthfully (contract 58). |
| `spellingGameBuilder.ts:160` (first clause) | "She spells each word at least once" | Coverage: every target gets an observation. An early end keeps partial work. |
| `spellingGameBuilder.ts:163`, `:205`, `:245-247`, `:263` | `reportHint` before any hint, or `data-sunny-no-help` | Help recorded; unknown help never counts as on her own (`LEARNING_FEEDBACK_LOOP.md:438`). |
| `spellingGameBuilder.ts:161`, `:203`, `:265`; `:164`, `:206`, `:262` | `reportStep`; `sendNodeComplete` | Companion presence and lifecycle. Step names belong to the game. |
| `spellingGameBuilder.ts:51`, `:64` (network clause), `:252-259`, `:367-371` | `GAME_CSP` `connect-src 'none'`; library hosts only | Network/CSP/library allowlist. "Use whatever it wants" = any library from the allowed hosts. |
| `spellingGameBuilder.ts:132`, `:158`, `AGENTS.md:6` | Companion words go through `fireCompanionEvent` (never written on screen); narration via `narration_request`; "speechSynthesis is not Sunny's voice" | The app owns every voice; one voice at a time. |
| `spellingGameBuilder.ts:103`, `libraryGames.ts:29-32` | Another child's game is refused (`refused-twin`) | No other child's content. A universal (`childId: "any"`) mechanic is fine; the child's own content only. |
| `spellingGameBuilder.ts:112-128` | `build_from`: "keep its mechanic, its look and its steps"; repair = one named change | The Planner's own order (contract 64 "Repairs keep the mechanic", `LEARNING_FEEDBACK_LOOP.md:432`), not code taste. |
| `spellingGameBuilder.ts:61-63` (screen fact), `:271`, `:331`, `:452-453`, `:546-549` | `KIOSK_SCREEN`; `MIN_SCREEN_FILL = 0.75`; revision "no worse" rule | Human-caught GAME-01 invariant (43% screen). One repair at most; the board still publishes. |
| `spellingGameBuilder.ts:162`, `:204` | `data-sunny-key`; nothing covers what she needs | Usability, not style. |
| `spellingGameBuilder.ts:440-451`, `:503-506` | Bounded build + one repair; a broken revision keeps the passing game | Law 2; no unbounded spend. |
| `spellingGameBuilder.ts:566-590` | Provenance: model, prompt hash, HTML hash, tokens, `reportsHints` | The authoritative game record (`game.created` covers only a fraction). Extend, never weaken. |
| `src/engine/plannerMenu.ts:35` | `"generated-game": ["practice"]` | Honest role label; encounters get `fresh_checkpoint` separately (`spellingSuccessorTools.ts:411`). |
| `plannerMenu.ts:21-28` | `STAGE_EXCEPTIONS`, each `honest-record` | One menu; untouched. |
| `AGENTS.md:5`, `:43` | Picture exit keeping progress; Quest/Boss revealed, never shown locked | Child-facing invariants; untouched. |

## Scope: facts to give instead

Facts, dated, with counts and sources. No "do", "never", "prefer" added by code.
1. **Her past games and how she did.** Extend `encounterHistory` (`gameTrackRecord.ts:91-95`, titles only today) and the shelf (`:73-87`) into cards: title, role, subject, declared mechanic or "unknown", built vs played vs completed, answers, right, first tries alone. A built-but-unplayed game is never described as played.
2. **Her reactions, where the link is defensible.** Engagement rows already carry `nodeId`; give those per game. Session-level remarks are not attributed to a game. Weak engagement dimensions shown with counts (Delete, last row).
3. **The owner's dated preference.** "Owner, 2026-12-15: wants Quest and Boss to be big ordeals; leaves what they are, how they are done and how they are tracked to you. He liked the 3D games." A fact to weigh, not an order.
4. **Capabilities that exist.** Any library from the allowed hosts (three.js/3D, WebGL, canvas, SVG, Web Audio for non-speech sound) (`:64`); the narration route for on-screen text (`:158`); the companion event interface, limited to the triggers `map-coordinator.ts:448-470` routes (read from code, never promise more); the full kiosk screen (`:61`).
5. **Unchanged:** the Planner's title, story, purpose and focus (`:145-148`, `:189-192`).

## Scope: record for measurement

1. **Declared mechanic, when present.** The ask says the builder *may* put one line on `<body data-sunny-mechanic="...">` (what the child does). Code copies it into `creativeProvenance.mechanic`; missing = `"unknown"`, logged ` 🎮 [game-builder] [mechanic] [unknown]`. Never a reason to reject, repair or regenerate.
2. **The builder request itself.** Save the full ask text beside the existing provider receipt in the child's private draft folder and record its path in provenance (today only a hash, `:586`). Needs a lifetime row in `src/server/storagePolicy.ts` (AGENTS.md section 4).
3. **Reuse lineage.** Record `buildFrom` / `libraryGame` on Quest/Boss nodes now that reuse is allowed, so new vs familiar can be split.
4. **Big-deal rating.** After each Quest/Boss, one dated yes/no/can't-tell from the owner, and separately from the child if offered, stored in the private chart with source and nodeId.
5. **Cost link.** Builder `ai_usage.recorded` rows carry `nodeId` and `boardId` so cost per board reconciles to the ledger (today those rows have no node or board key).

Not recorded: HTML-trait extraction or any novelty/Jaccard score (dropped).

## Out of scope

- `src/engine/directMathExperience.ts` Creator prompts (`:525`, `:1529-1531`, `:2508`, `:2511`, `:2519-2520`, `:2731`, `:2738-2750`, `:2766`), `learningCycleRuntime.ts:992-996, 1099` design fields, and `validateGeneratedGame.ts:158-167` (companion call / `#sunny-companion` anchor). Only `generateCanonicalProgressionArtifact` reaches them; 0 in-window stops went that way and 0 nodes carry `design`. Separate "dead or planned?" ticket.
- Model, effort, price or routing changes (`spellingGameBuilder.ts:37-42`).
- Shared rental library (A7), math built-ins (A4), the companion's own prompts, the kiosk browser-TTS fallback in `web/src/hooks/useSession.ts` (own ticket under the no-robot-voice rule).
- Any new AI role, judge, classifier or paid review call.

## Acceptance criteria (testable, red-first)

Order: record first (AC5-AC7), then voice guard (AC4), then deletions (AC1-AC3), so the first free games are measured.
1. **Steering gone (red today).** `spellingGameBuilder.test.ts` with a fake client: ordinary, Quest and Boss asks for spelling and math, and the self-look ask, contain none of the quoted strings in Delete. Test only those strings, not a vocabulary (Planner stories may say anything).
2. **Guarantees still said (green, stays as guard).** Same asks still contain `GAME_PARAMS`, `openSpellingItem`/`openItem`, `fireAttemptEvent`, `reportHint`, `data-sunny-no-help`, `reportStep`, `sendNodeComplete`, the library hosts, "do not show that word on screen", "speechSynthesis is not Sunny's voice" (spelling) and the narrator route (both).
3. **Quest/Boss may reuse (red today).** `questBossAlwaysNew.test.ts` and `libraryGameOffer.test.ts` rewritten in the same commit: a Quest step with `build_from` or an own-child `library_game` is accepted and recorded; a math encounter with answered problems or without `check_first` is still refused; a twin's library game is still refused (`refused-twin`); a teach game on an encounter is still refused.
4. **Browser speech rejected (red today).** `spellingGameProblems` / `gameProblems` return a problem for `speechSynthesis` or `SpeechSynthesisUtterance` in either subject (mirrors `src/bonus/bonusTutor.ts:115`); Web Audio sound effects pass.
5. **Mechanic recorded, never enforced (red today).** A game with `data-sunny-mechanic` binds with `creativeProvenance.mechanic` set; a game without it binds with `"unknown"` and no repair call (fake client call count = 1).
6. **History as cards (red today).** A Quest ask lists her earlier encounters with role, mechanic or "unknown", played/completed and first tries alone; an unplayed build is labelled unplayed; another child's games never appear.
7. **Weak evidence shown (red today).** `engagementTheoryEvidenceContext` returns every dimension with `evidenceCount` and `confidence`; the "withheld" sentence is gone; every consumer's test updated.
8. **Request saved, cost linked (red today).** A build writes the ask text next to its receipt and its path into provenance; the builder's ledger row carries `nodeId`/`boardId`.
9. **Law 7 + robot.** `npm run build`, `npm run test`, and the $0 `src/scripts/spellingNextBoardAcceptance.test.ts` green; owner kiosk test with the children before `/ship`.
10. **Day-30 report.** `npm run sunny:report:value -- --free-builder --from 2026-12-16 --through 2027-01-14` (extends `src/scripts/valueReport.ts`, no second report) prints every Success row per child with n, missing and "unknown"; it never decides keep or remove.

## Success by review date (numbers, with today's baseline and the exact command to compute each)

Reported, not promised: n is small for two children over 30 days. A row with too few observations is "inconclusive", not success or failure. Baseline numbers per child are in the **private baseline file** (`FREE-01-baselines-private.md`); only rows both companies' reviews reproduced are given there as baselines. Caveat: the 30-day baseline (2026-11-15..12-14, America/New_York) straddles the 12/07 Opus switch for Quest/Boss.

| # | Measure | Today's baseline | Reported at review |
|---|---|---|---|
| S1 | Mechanic variety among new games | Unknown, recorded from day 1 (no generated game records a mechanic today; private file) | Distinct declared mechanics / new games per child; unknown count; largest mechanic's share |
| S2 | Later-day unseen first try alone, after a new vs a familiar mechanic, per child | True comparison unknown, recorded from day 1. Two build-lineage proxies in private file (both reproduced; neither is a mechanic comparison) | correct/n per arm per child, games and constructs per arm, missing or immature follow-ups; inconclusive if an arm has n < 10 |
| S3 | Completion from recorded work | Game-reported completion in private file; recorded-work version unknown, from day 1 | Stops started that end with every bound item attempted in the record, / stops started; game-reported alongside |
| S4 | Human-caught content bugs per session | Unknown, recorded from day 1 (no complete register today) | Confirmed human-caught content bugs (answer shown, wrong target, wrong word, robot voice) / watched sessions, plus lab-caught count |
| S5 | Cost per board, reconciled to the ledger | Provenance estimate in private file; ledger reconciliation unknown (the two sources differ ~30% today) | Per board: ledger USD (via AC8 link), median, p90, games per board, unlinked-cost count |
| S6 | Quest/Boss "felt like a big deal" | Unknown, recorded from day 1 | yes / no / can't tell / missing, per role, owner and child separately, denominator shown; completion alongside |

Commands (read-only, `python3 -I`, run outside the records folder; `RECORDS` = the private records root):
- S1, S3 today: `python3 -I -c "import json,glob,collections,sys;R=sys.argv[1]
for i,c in enumerate(sorted(glob.glob(R+'/*/'))):
  ns=[n for f in glob.glob(c+'homework-cycles/*.json') for n in json.load(open(f)).get('nodes',[]) if n.get('implementationType')=='generated-game']
  print('Child',chr(65+i),dict(collections.Counter(n.get('state') for n in ns)),'mechanic',sum(1 for n in ns if ((n.get('artifactBinding')or{}).get('creativeProvenance')or{}).get('mechanic')))" "$RECORDS"`
- S2, S5 proxies: exact scripts in the private baseline file.
- S4: `awk '/^## 2026-12-/{p=1} p' BUGS.md | grep -c "human-caught"` over `session.started` rows (private file).
- All rows at review: the AC10 report command.

## Failure (what makes us roll it back)

Immediate revert of the affected change, no waiting for day 30:
- Any honesty guarantee broken: an answer shown before she answers counted as her own, a target hard-coded, an attempt or help event lost or invented, a Quest/Boss measuring items she had already answered.
- A robot voice (browser speech) reaches a child.
- Another child's content reaches a child.

At review (needs enough observations; else inconclusive):
- Human-caught content bugs per session rise above the trial's first-week rate or the pre-trial count.
- Cost per board up more than 25% (ledger-reconciled) without a learning gain in S2 or S3.

A missed variety number alone triggers a look at facts and capabilities, never a new novelty instruction.

## Risks

- **Contract 64 (`LEARNING_FEEDBACK_LOOP.md:434`, "Quest and Boss never come from or go onto the shelf") must be updated in the same PR. Owner confirmed 12/15 ("Yes, build it").** It also conflicts with `gameTrackRecord.ts:69-71` today.
- **Library games on an encounter are served as-is** and skip `gameProblems`. AC3 must show they still bind unseen own items, hidden answers and attempts; if a library game cannot, the tool refuses it with that reason (honest-record), not because it is old.
- **Engagement filter removal reaches the Planner too**, not only the builder. The code comment records why it was added (a 0.25-confidence observation once stripped stakes from every Quest); counts plus the "not instructions" line are the mitigation. Owner to confirm.
- **Request-text retention** adds child-context prompts to disk; lifetime row needed. Owner to confirm the lifetime.
- **Freer games, more surface.** Answer leaks through art, animation or narration are not static-checkable. Contract 66 labels exposed answers; S4 counts what humans catch; each catch becomes a lab invariant (AGENTS.md:4).
- **Longer, costlier builds** (3D, Opus). Watched by S5; existing repair and look budgets stay.
- **Bench trade-off.** The first freed Boss may be flatter than the 12/06 bench winners.
- **Test pins** (`questBossAlwaysNew.test.ts`, `libraryGameOffer.test.ts`, builder tests) are rewritten in the commit that changes them, never skipped.

## Rollback

1. `git revert` the FREE-01 deletion commits (one behaviour each), newest first; this restores the asks and the always-new rule for future builds only.
2. Keep the voice guard, mechanic record, saved requests, cost link and big-deal ratings: they are safety and record, not steering.
3. If contract 64 was changed, revert it with the always-new commits.
4. Never touch published games, bindings, attempts or receipts.
5. `npm run build`, `npm run test`, the $0 robot, then deploy to the kiosk with the deploy skill after the owner's OK.
6. Keep the day-30 report as the trial's result in the private records.

## Merge notes

- Rows kept only where one ticket had them and the other company's review confirmed or corrected them. Corrections applied: `:161` only (not `:203`); visible-target and companion-validator rows moved out (validator is not on the live path).
- Reviewer conflict, decided in code: the OpenAI review said `validateGeneratedGame` runs on the active path; the Anthropic review said not. `canonicalProgressionGenerator.ts:824-825` sends generated games to `prepareGeneratedSpellingGame`; `validateGeneratedGame` is called only via `textCheckFailures` inside `generateCanonicalProgressionArtifact` (`:183-195`, `:563`) and legacy files. Anthropic's reading holds; those rows are out of scope.
- Conflict on `build_from` "keep its mechanic, its look" (`:123-126`): one ticket deleted it, both reviews said keep; kept (Planner's order).
- Conflict on always-new rows: both reviews said hold for the owner; the 12/15 ruling settles it as delete, with contract 64 flagged above.
- `MIN_SCREEN_FILL`: one ticket deleted it; kept per ruling (human-caught invariant, does not block the board, `:452-453`).
- Dropped: HTML-trait/Jaccard novelty score; regeneration for missing mechanic; `directMathExperience.ts` and design-field rows; `:64`, `:132`, `:155/:199` example rows (reviewer: trivial); validator re-test items; a second report command.
- Thresholds from both tickets (60% distinct, n ≥ 20, ≥ 75% rated) removed: neither had a demonstrated baseline.
