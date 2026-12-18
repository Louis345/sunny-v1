# Heart loop: one source of truth about who she is (owner, 2026-12-02)

Builds on `docs/specs/child-knowledge-store.md`. That spec defines one store, says every row records who said it, gives what a child says a tutor's judgment, and adds a short learner card. This is its first slice: what she tells her companions, plus retiring `soul.md`.

No child data in this repo: real quotes, counts and dated events live only in the chart and the private records backup.

## Why (the human catch)
On 12/2 the owner asked why one child's boards kept returning to the same old interest. An audit of the kiosk's real data found three problems:
- **Her words weren't being saved.** She had talked with her companion hundreds of times over three weeks, but her chart held only a handful of `child.fact_learned` rows, none of them likes or dislikes. Things she clearly cared about (an outing she loved, ideas for her companion's outfits) were never saved.
- **`soul.md` always won.** It is hand-written and undated, and about 6 consumers read it raw. Nothing ages it, so an interest written there months ago stays "current" forever.
- **AI notes echoed it.** Session notes appended to `<child>_context.md` repeat the profile's interests back many times over.

**Why the human caught it:** he knew what she had come home excited about, and the board didn't show it.

**Why the logs didn't:** when the summarizer proposed zero facts, `recordLivingFactsFromCall` returned 0 without a log line. A silent zero.

**Why the lab didn't:** `livingProfileFacts.test.ts` injected ready-made `childFacts` through a fake summarizer, so the real prompt was never measured.

**Replay proof:** a real call was run through the compaction code 3 times in a scratch copy, so nothing on the kiosk changed.
- 0 facts were proposed in all 3 runs.
- The outing landed only in the companion's private `relationshipFacts`.
- Cause: `childFacts` was an optional side field on a tool whose job is the relationship summary.

After the fix (its own required step), the same replay saved the outing 3 of 3 times. Adult speech in the room was dropped as `someone_else` 3 of 3 times.

## Owner decisions (12/2)
1. Heart loop first, Neon picker second.
2. `soul.md` is imported into her chart as dated "Dad's profile" facts, then deleted. Any readable view is built from the chart on read.
3. Imported facts fade after 60 days to "unconfirmed, re-check": still visible, weighted lower until she renews them. This is provisional; keep it to one constant.
4. Companions may draw pictures in calls. Each picture costs the child coins, capped at 2 per call.
5. Diary retention: keep in the chart, parent can delete, no auto-delete (default; not yet confirmed).

## Slices (each one red test, then green, then a kid test)

### 1. Capture: facts are their own step (done)
`childFactExtractor.ts` is its own Haiku call:
- the tool requires `childFacts`
- each fact carries the judgment label (`consistent`, `new`, `contradicts`, `playful`)
- the exact-words quote check and the speaker check are unchanged
- a zero from real talk logs `[living-profile] [facts] [none]`
- an extractor error logs and never blocks compaction

### 2. One truth: soul.md into the chart, then deleted
- Each "about her" bullet becomes a dated row with source `parent`.
- Clinical sections become school/evaluation rows and never reach a companion.
- Readers switch to the learner card, built from the chart on read:
  - `readSoul`, `readSoulWithCurrentFacts`, `childChart.readChildVoice`
  - `companionChildFacts.favoriteThingsFromSoul`
  - the psychologist, SLP and curriculum prompts
- The ingester and SLP recorder stop appending to `soul.md`.
- **Tests:**
  - No production code opens `soul.md`.
  - The learner card shows source and date.
  - No clinical text reaches a companion prompt.

### 3. Fading
- One constant: `FACT_RECHECK_DAYS = 60`.
- An unrenewed fact older than that shows as "unconfirmed, re-check".
- Renewal comes from a newer `child_said` fact on the same topic, or her choices in play.
- **Test:** with a fixed clock, an old unrenewed profile interest shows as re-check, and a recent one she said shows as current.

### 4. Companion curiosity
- Companions get the dated learner card.
- The persona decides whether and how to check in on an old interest. No scripted line, no rule.

### 5. Stop the echo
- AI session notes are labeled as `tutor` observations and never feed "about her".

### Neon picker and pictures
- The Neon stage replaces the showroom picker (`?picker=classic` keeps the old one).
- At the glow it hands off to the existing call screen, which opens answered.
- A `showPicture` tool follows later:
  - priced in coins in the item ledger (`src/shared/itemLedger.ts`)
  - capped at 2 per call
  - saved to her chart with the words that made it

## Done when
- After a real call, her chart has what she said: dated, quoted and labeled.
- Her next board request carries it in the learner card.
- `soul.md` is gone and nothing reads it.
- Old profile interests show as "re-check" until she brings them up again.
