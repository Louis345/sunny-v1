# Design: companions as instances, swapped when the big door opens

- **Opened:** 2026-12-12 (owner request 2026-12-11). Design only; no production code in this PR.
- **Type:** data-model change plus one new reward. Runs as a 30-day timed trial once built (owner policy).
- **Owner's wish, condensed:** when the big door opens after the child reaches her goal, she earns the right to swap her
  companion. A big magical moment, scarce like a game respec. Companions help differently because of their personalities.
  Data model like a relational database: Elli and Matilda may share a base model, but each companion-for-this-child is its
  own instance with a unique id related to the child; the instance owns its clothes, customizations and relationship
  history; companions are independent; it scales to more kids and more companions; one source of truth, never several.
- **Verified against:** `origin/main` at `1c67049f` (2026-12-12), plus a read-only look at the kiosk's data shapes (keys
  only; no child data copied here). The kiosk checkout was on the `bonus-node` branch at the time, not main.
- **Related:** `big-door-epic.md` (parked; its subtask 5 is this), `companion-closet-ticket.md` (closet PRs; its rule 5
  "her tastes are saved facts in the chart" is a prerequisite for instance-owned tastes), `2026-12-11-plan-to-the-test.md`
  (the goal arch and test path the door shows today). The first two live in the `sunny-saori-session-readiness` worktree
  and are not on main yet.

---

## 1. Current state map (seen on main, file:line)

### 1.1 Every place that decides "which companion"

The 2026-12-11 review counted 4 stored places and ~7 direct readers. On main today there are **5 stored places** and
**39 code references** to the three id lookups (`childCompanionIds`, `COMPANIONS_BY_CHILD`, `getCompanionConfig`).

| # | Where | What it decides | Seen |
|---|---|---|---|
| 1 | `src/profiles/childChart.ts:452-458` | The chart's `companion.presetId`: `SUNNY_COMPANION_ID` env (only the value `elli` counts) → `child_profile.json` `companion.companionId` → `learning_profile.json` `companion.companionId` → `children.config.json` `childCompanionIds[child]` → `defaultCompanionId` → `"elli"` | yes |
| 1b | `src/profiles/childChart.ts:459-463` | Throws `unknown companion preset` when the id is not one of the `companions` presets in `children.config.json`. Only `elli`, `matilda`, `creator` exist there (`children.config.json:70-130`). A swap to Hikari with today's code never loads a board. | yes |
| 1c | `src/profiles/childChart.ts:414-415` | A child with no `child_profile.json` gets a fallback manifest from `childCompanionIds`. On the kiosk, Kid A has **no** `child_profile.json`; Kid B has one with `companion: { companionId }`. The two children already resolve through different branches. | yes (kiosk) |
| 2 | `src/companions/loader.ts:139-150` | `COMPANIONS_BY_CHILD = { <KidA>: ELLI, <KidB>: MATILDA, creator: CHARLOTTE_CREATOR }` and `getCompanionConfig(childName)`. A TypeScript map keyed by the `ChildName` union of three literal names. | yes |
| 2b | `src/server/session-manager.ts:598-601` | **The live voice session** takes its companion from map 2, not from the chart. The env override can only force Elli. This is the 12/11 finding, still true. | yes |
| 2c | `src/agents/psychologist/psychologist.ts:557` | Post-session agent names the companion from map 2. | yes |
| 3 | `src/server/routes.ts:368-371` | A second hardcoded map `{ <KidA>: ELLI, <KidB>: MATILDA }`; the kiosk picker rows (`routes.ts:2017-2021`) take emoji/voice/opening line from `ELLI` or `MATILDA` by id and fall back to the child's legacy entry for any other id. A third companion would show the old companion's voice and emoji on the start screen. | yes |
| 4 | `src/prompts/companions/<id>/companion.json` `defaultFor` | The FaceTime/showroom registry (`src/prompts/companions/registry.ts`) and the generated web manifest (`web/src/companion/companions.generated.ts`) carry `defaultFor: "<kidA id>"` on Elli and `defaultFor: "<kidB id>"` on Matilda. A fifth stored place the 12/11 review did not list. | yes |
| 5 | `children.config.json:3-7` `childCompanionIds` | Read directly by `src/server.ts:83` (**the list of children at startup is the keys of this map**), `src/profiles/childrenConfig.ts:81` (dopamine game slugs), `src/profiles/legacyHikariRead.ts:23` (whether Matilda may read the 11/10 hikari file), `src/scripts/sunnyCertification.ts:188,374`. | yes |
| 6 | `src/profiles.ts:79,92`, `src/sessions/<child>.ts` (one file per child) | Legacy CLI sessions import `ELLI`/`MATILDA` directly. Not on the kiosk path. | yes |
| 7 | `web/src/App.tsx:1112,1139,1264,1764` | Browser fallbacks `?? "elli"` when the packet has no companion. | yes |
| 8 | `src/engine/assignmentPlanner.ts:1129-1130,2864,2915-2925` | The Planner's packet carries `selectedCompanionId`/`selectedCompanionName` from the chart (good: one read). | yes |

**Voice is decided twice.** `src/companions/loader.ts:112-130` keys the homework voice by **child**
(`ELEVENLABS_VOICE_ID_<CHILD>`, one env key per child, with hardcoded fallback ids), and the session's TTS bridge uses
that (`src/server/session-bootstrap.ts:1464-1604`). FaceTime and the showroom use the registry's per-companion
`voiceId` (`src/prompts/companions/elli/companion.json`, `matilda/companion.json`, `hikari/companion.json`), which are
different ids from the loader's fallbacks. So Elli may already speak with one voice on the board and another on
FaceTime, and after a swap the homework session would keep the **child's** env voice, whichever companion she chose.
`src/chart/spelling/voice.ts:5-8` always reads spelling test words with `ELLI.voiceId` (a measured stimulus, not a
persona; see open question 9).

### 1.2 Every place keyed by companion id (per child)

| Store | Path / row | Holds | Seen |
|---|---|---|---|
| Care plan | `src/context/<child>/companion_care/<companionId>.json` (`src/profiles/companionCarePlan.ts:34-38`) | `state` (vitals), `memory` (relationship: first met, summaries, facts, favourite moments, game record, rivalry, self notes, names she gave her), `inventory` (food, care items, found rewards, **`wearing` keyed by companion id for every companion she dresses**), `economy` (coins, store unlocks, purchase receipts, call tickets, bonus receipts, boss drops, node chests, call seconds, call-minute receipts, arcade minutes and receipts, chests-since-bonus, coin purchases, **`unlockedItemIds`** from the big door), `creatures` (den, sidekick), `speechPace` | yes (kiosk: Kid A's one file holds all 14 economy keys, hundreds of chest receipts, creatures, and the looks of 7 companions) |
| Relationship | `companion_relationships/<companionId>.json` (`src/server/companionInteractionMemory.ts:159-170`) | memory only, for a companion she calls who is not her own; "never coins or vitals, so a second companion can never fork her one coin balance" | yes (Kid A: 8 files, Kid B: 7) |
| Duplicate care plan | Kid B has **two** care files: `matilda.json` and a `hikari.json` last written after the 11/10-11/11 legacy window that `legacyHikariRead.ts` covers | a real fork of the economy exists today | yes (kiosk) |
| Coin mirrors | `learning_profile.json` `companionCurrency` + `tamagotchi` (`companionCarePlan.ts:186-202`); `child_profile.json` `economy.coinBalance` read at `childChart.ts:437-440` to seed a new plan | child-level copies of the one balance | yes |
| Chart rows | `reward.recorded` has `companionId`, keyed `[companionId, receiptId]` (`src/chart/spelling/schemas.ts:96,210`); `session.started` has `companion` (`src/server/sessionLedger.ts:54-59`); living-profile facts carry `companionId` (`src/server/livingProfileFacts.ts:40`) | history, already honest per session | yes |
| Signals | `wardrobe-signals.ndjson` (`src/server/wardrobeSignals.ts:26`), `companion_interactions/` ndjson, side-talk key `child:companion` (`src/server/companionChildFacts.ts:192`) | engagement records | yes |
| Web | `web/src/lib/wardrobeWallet.ts:30-35,102` wearing by companion id; `web/src/lib/wardrobeBodyProfiles.ts:239-247` maps a companion id to the body its clothes were fitted on; `web/src/components/closet/closetItems.ts:126-132` **tastes and wishes hardcoded per companion id in code** (closet ticket rule 5 says these belong in the chart) | look and fit | yes |
| Prompts | `src/server/urgentLearningSupport.ts:264` reads memory by companion id; `src/companions/elli.md`, `matilda.md` are the personas (base in `src/souls/companion-base.md`); `src/context/<child>/soul.md` is about the child | | yes |

### 1.3 What would break on a swap today

If an operator edited `childCompanionIds` (or `child_profile.json`) from `elli` to `matilda` for Kid A tonight:

1. **Two companions in one session.** The board portrait, the Planner packet and the closet would show Matilda (chart,
   row 1), while the live voice session would still load Elli's persona and voice (row 2b). This is the exact class of
   bug the owner caught on 2026-11-08 ("her call greeted her as the other companion") and 2026-11-09 (the angel shown
   under Matilda's name), only now on the homework board.
2. **Her purse, call time, creatures and unlocked goal items vanish from view.** A new `companion_care/matilda.json` is
   created with coins seeded from the child-level mirror (`childChart.ts:437-440`), but chests, call seconds, arcade
   minutes, receipts, boss drops, creatures and `unlockedItemIds` stay in `elli.json`. The receipt lists that make a
   retried tick or a replayed chest pay once would be empty, so a replay could pay twice.
3. **Naked companions.** Every saved look lives in `elli.json` `inventory.wearing`; the new plan has none.
4. **Wrong voice** on the board (child-keyed env), right voice on FaceTime (registry).
5. **Start screen** shows the right name but the old emoji and voice for a third companion (row 3).
6. **A third companion never loads** (row 1b throws before the board renders).
7. **Legacy Hikari read flips** (`legacyHikariRead.ts:23` tests the config value).
8. History rows stay honest: `session.started` and `reward.recorded` already carry the companion id per row.

The owner's line "it is just switching a reference if the code kept one source of truth" is right about the target and
wrong about today: today there are five references and the live session reads a sixth (a TypeScript constant).

### 1.4 How the big door works today

The epic describes a weekly door from scheduler-due items. What is built is a **daily** grand door from the Planner's
goal:

- `src/engine/dailyGoals.ts`: the Planner sets today's goal per subject with `set_daily_goal` (reps and why; a rep is one
  right answer on her own). `set_test_plan` makes each day to the test a goal.
- `src/server/subjectDoors.ts:79-120`: the grand door's surprise room is **ready when every subject with a goal today is
  full**, and opens **once a family day**. Opening grants an epic chest from the existing loot table, saved as a
  `nodeChests` receipt keyed `subject-doors:<day>` / `surprise-room`, and **unlocks the next goal item** in catalog order
  (`GOAL_ITEM_IDS`, `src/shared/rewardCatalog.ts:25`) into `economy.unlockedItemIds`. A second open the same day pays
  nothing and shows the same chest.
- `web/src/components/SubjectDoors/SubjectDoorsGate.tsx:226-249`: the kiosk asks the server once the arches settle; on
  `granted` it plays the hallway **finale** (`FINALE_MS = 3400`: lock off, doors swing, confetti, present opens;
  `subjectHallwayScene.ts` `startFinale`), then shows `NodeTreasureChest`, then the **goal-unlocked card** (big icon, name,
  tap to dismiss; lines 262-290).
- Reusable reveal pieces on main: the hallway finale above; `NodeTreasureChest` (`web/src/components/NodeTreasureChest.tsx`,
  colour = rarity, lid lifts after `CHEST_OPEN_MS`); the stage curtains in `web/src/components/SessionLoadingOverlay.tsx`
  (`sunny-curtain-left/right`, four palettes, `onCurtainOpen` after `curtainOpenMs`); the Quest/Boss `UnlockCeremony`
  timeline (dim, shake, rumble, pillar, rise, open, banner, with a 3 s build-up so the companion can react first). The
  bonus-node branch adds no separate curtain component; its curtain is the showroom's intro curtain.

---

## 2. Target data model

### 2.1 One source of truth

```text
child_profile.json  (the chart manifest; created for a child who has none)
  companion: { activeInstanceId: "<instanceId>" }        <- THE reference. Nothing else decides.

companion_instances/<instanceId>.json                     (one per companion-for-this-child)
  instanceId      "kida-elli-1"   (childId, base id, ordinal; never reused)
  childId         "kida"
  baseId          "elli"          (persona + model + voice from the registry; shared by every child's Elli)
  createdAt, activeSpans: [{ from, to? }], retiredAt?
  relationship    (today's CompanionCareMemory: first met, summaries, facts, game record, names she gave her)
  look            (today's wearing entry for this companion; gifts she received, with who gave them and when)
  tastes          (loves/dislikes as dated facts: persona seed, something she said, something the child told her)
  vitals          (today's CompanionCareState), speechPace

wallet.json  (one per child; was the economy half of the care plan)
  coins, callSeconds, arcadeMinutes, storeUnlocks, unlockedItemIds, swapTokens
  receipts: nodeChests, bossDrops, coinPurchases (each purchase records forInstanceId), callMinuteReceipts,
            arcadeMinuteReceipts, videoCallTickets, bonusRewardReceipts, chestsSinceBonus
  creatures (den, sidekick, pending encounters)
```

- The registry (`src/prompts/companions/<baseId>/`) is the only place a base companion's **name, persona markdown, model
  and voice** live. `children.config.json` `companions` presets (expressions, face camera, dopamine games) fold into it
  or are read per base id from the registry; the `unknown companion preset` throw goes away.
- `getChildChart(childId).companion` returns `{ instanceId, baseId, displayName, config, instance }`. Every consumer in
  section 1.1 reads this: the session manager, routes, the picker rows, the psychologist, the showroom default, the
  Planner packet. `COMPANIONS_BY_CHILD`, the routes map, `childCompanionIds`, `defaultFor` and the child-keyed voice env
  are deleted, not kept as fallbacks (Fix Protocol: deletions).
- The list of children for startup (`server.ts:83`) comes from `childProfiles` keys or the context directories, not from
  the companion map.
- Two children's Ellis are two instances with the same `baseId`; a new child or a new base companion adds a row, no code.

### 2.2 History stays honest

- `session.started` and `reward.recorded` keep `companion` and gain `instanceId` (additive). Past rows are not rewritten;
  a session played with Elli stays Elli's in every report, including `sunny:report:value` and the session ledger.
- A swap appends one chart row `companion.swapped { fromInstanceId, toInstanceId, tokenReceiptId, at, via }`. It is an
  interaction fact, never learning evidence (Law 14); no observation, prediction or decision cites it.
- A retired instance is never deleted. Its relationship memory, look and tastes stay; FaceTime can still call her
  (`companion_relationships` already does this for companions she is not paired with), and she can come back.

### 2.3 Migration (with backup; reversible)

`npm run sunny:companions:migrate -- --child <id> [--dry-run] [--undo]`:

1. Back up `companion_care/`, `companion_relationships/`, `child_profile.json`, `learning_profile.json` to
   `src/context/<child>/_backup/companion-instances-<timestamp>/` (inside the private context folder; never the repo).
2. For the active care file: create `companion_instances/<child>-<baseId>-1.json` from `state`, `memory`,
   `inventory.wearing[<baseId>]`, `speechPace`; create `wallet.json` from `economy` + `creatures` + `inventory.food/
   careItems/rewards`; for every other key in `inventory.wearing` and every `companion_relationships/*.json`, create a
   retired instance (`activeSpans: []`) holding that look or memory.
3. Write `child_profile.json` `companion.activeInstanceId` (creating the manifest for a child who has none, copying
   identity from `children.config.json` `childProfiles` as `childChart.ts:405-418` does today).
4. The old files are left in place and no longer read. `--undo` restores the backup byte for byte and removes the new
   files. `--dry-run` prints the plan and every balance it will move and exits 0.
5. **Kid B's two care files:** the dry run prints both economies side by side and refuses to merge; the operator passes
   `--wallet-from matilda` (the file today's legacy reader resolves). The other file's `memory` becomes a retired Hikari
   instance; its coins are reported, not summed, and the owner decides (open question 10). After the migration
   `legacyHikariRead.ts` is deleted.
6. Run on a copy of each real context folder first (rsync to a scratch dir on the kiosk, read-only source), then on the
   kiosk during a window with no child session, after `npm run sunny:ledger:check`.

---

## 3. The swap moment

### 3.1 When it unlocks

The big door is the only way in. Today the door opens once a family day when every subject with a Planner goal is full
and unlocks the next **goal item**. The swap rides the same channel:

- A **swap token** is a goal item (`REWARD_CATALOG` entry with `goal: true`, kind `swap`), so it is unlocked by the door's
  existing `GOAL_ITEM_IDS` order (`subjectDoors.ts:103-105`) and shown by the existing goal-unlocked card. Code places no
  new gate and draws no randomness; the Planner's goal still decides when the door opens.
- Scarcity is a **rate, never a cap** (owner rule): the token sits at a position in `GOAL_ITEM_IDS` so it comes after N
  full-goal days, and the next token is placed N further along. The owner picks N (section 5, question 4).
- Holding a token lights the swap door in the hallway (greyed until then, like reward goals). She may use it any day, not
  only the day it dropped.

### 3.2 The ceremony (reuse, no new ceremony engine)

1. The grand door finale plays as today (3.4 s), then her chest, then the goal-unlocked card now shows the token.
2. Tapping the lit swap door: the hallway's doors slide shut, the stage **curtains** close (`SessionLoadingOverlay`
   palette "royal"), her companion says one line in her own ElevenLabs voice from live context (she knows a swap is
   open; her persona decides what she says, never a scripted line, never a guilt trip; big-door epic decision 3).
3. **Picker:** curtains open on 3 or 4 companion figures on the stage (the conveyor's 3-4 limit), each her 3D model in
   her own saved look, idling. No text but their names under them. Tap one: she steps forward and introduces herself in
   her own ElevenLabs voice (`POST /api/companions/:id/speak` exists for the showroom). Two picture buttons: a heart
   (choose her) and a back arrow (back to the row). A house button on every screen returns to the hallway with the
   token kept.
4. Confirm on the heart: the Quest/Boss `UnlockCeremony` timeline plays once (dim, rumble, pillar, rise) with the new
   companion rising at the centre; the server swaps; the hallway redraws with her new companion standing in it (the
   hallway already draws the chart's companion, `SubjectHallway.tsx:9-10`), and she says hello.
5. The old companion is told at her next FaceTime, as a fact; her persona decides how she feels.

Kid screen rules: pictures and motion, near-zero text (names only), every spoken word through ElevenLabs (no browser TTS;
`everyVoicePathSaysHerName.test.ts` pattern), a way out on every screen, tap targets 120 px or more at 1470 × 923.

### 3.3 What happens to the old companion

Kept as a retired instance (section 2.2). She can be called on FaceTime, she keeps her memory and clothes, and she can be
chosen again with a later token (a new active span on the same instance; her memory continues). Nothing is deleted.

### 3.4 Scarcity rule: options for the owner

| Option | How | Trade-off |
|---|---|---|
| A. Token as goal item every N full-goal days (recommended) | Position in `GOAL_ITEM_IDS`; rate N | Earned by her own work; reuses the unlock channel; no new gate or timer |
| B. One swap per door open | Every finale offers the conveyor with a swap slot | Frequent swaps dilute the moment and the relationship memory |
| C. Token plus a coin price (like the 1,500-coin kimono) | Unlock by work, pay to use | Ties it to the economy she already understands; two-step delay may frustrate an 8-year-old |
| D. Owner-granted only | Operator command | Not scarce by her work; against "knowledge drives the reward" |

Recommendation: **A**, N = 5 (about a school week of full goals), reviewed at day 30 against how often she swaps and
whether she swaps back at once.

---

## 4. Open questions for the owner (each with a recommendation)

1. **Coins: child-level or per instance?** Recommend **child-level wallet**. The code already states this intent ("a second
   companion can never fork her one coin balance"), two child-level mirrors exist, and a swap that empties her purse
   punishes the reward. The instance owns relationship, look, tastes, vitals; the wallet owns money, time and receipts.
2. **Clothes: who owns a bought outfit?** Recommend **ownership is a fact, not a lock**: each purchase records
   `forInstanceId`, so "Elli's dress" is a true fact the companions can talk about (the "you stole someone's dress" bug);
   any instance whose body fits may wear it (closet rule 2: anything she bought can always be worn). Alternative: strict
   per-instance closets with a borrow conversation later (more scarcity, more code).
3. **Can she swap back?** Recommend **yes, with another token**; the old instance keeps its memory. Alternative: a free
   swap-back inside the same day as a "respec regret" window.
4. **How scarce?** Recommend option A with N = 5 full-goal days; tune the rate, never cap.
5. **How long does a swap last?** Recommend **until the next token is spent** (the epic asked one session or one day; a
   companion for a day is a visitor, not a friend).
6. **What are the companions told?** Recommend **dated facts only, persona decides**: the new companion knows she was
   chosen, when, and from whom (so she can be glad without putting the other down); the retired companion knows she was
   swapped and when; neither gets a line to say. Rule in the base soul: she may be sad, she never guilt-trips the child.
7. **What is the Planner told?** Recommend the packet carries `companion.instanceId`, `baseId`, `activeSince` and the
   swap history as facts (Law 12: from the chart), not as an instruction. The Planner may test whether a different
   persona helps her differently; code does not assume it does. Measured: her stuck-moment rate and help requests per
   session before and after a swap.
8. **Which voice is Elli's?** The homework session uses a child-keyed env voice (or a hardcoded fallback); FaceTime uses the
   registry's. Only the kiosk `.env` (not read for this design) says which one she hears on the board today. Recommend
   the registry's `voiceId` becomes the one voice per base companion and the owner confirms by ear which id goes there;
   an optional `ELEVENLABS_VOICE_ID_<BASEID>` env override replaces the child-keyed ones.
9. **Spelling test words:** today always read in Elli's voice as a measured stimulus. Recommend keep one fixed reader voice
   for comparability across cycles, independent of the companion; or switch to the active companion's voice and record
   the voice id on each stimulus. Owner's call; the first is simpler and keeps the record steady.
10. **Kid B's second care file (Hikari, after the legacy window):** which balance is hers? Recommend the Matilda file (the
    one read today); report the other's coins in the dry run and let the owner add them by an explicit operator command
    if they were really earned.
11. **Which companions are on the conveyor?** Recommend the two homework personas plus Hikari (own voice, own model, a
    fitted wardrobe body); the rest of the registry once each has a body (`W7` content item) and a voice.
12. **Daily door (built) or weekly door (epic)?** Out of scope here; the token works with either because it rides
    `GOAL_ITEM_IDS`.

---

## 5. Phased plan: small PRs, one issue each, tests first

Law 6: this document, once approved, is the architecture approval for the files each PR names. Each PR is child-tested
on the kiosk before the next starts; nothing deploys on red CI.

### PR 1 · One resolver, one voice per companion (1.5 days)

**Goal:** every path that decides "which companion" reads `getChildChart(childId).companion`; a third companion loads.

Changes (fix): `session-manager.ts:598-601` and `routes.ts:368-371, 2017-2021` and `psychologist.ts:557` read the chart;
`childChart.ts:459-463` resolves presets from the registry (`children.config.json` `companions` entries move to
`src/prompts/companions/<id>/companion.json`); `loader.ts` voice from the registry with `ELEVENLABS_VOICE_ID_<BASEID>`
override. Deletes: `COMPANIONS_BY_CHILD`, `getCompanionConfig(childName)`, the routes map, the child-keyed `ELEVENLABS_VOICE_ID_<CHILD>`
reads, `profiles.ts` imports. `childCompanionIds` stays for this PR only (PR 2 removes it).

Tests first (red, then green):
- `companionResolution.test.ts`: for a chart fixture with companion X, the session manager, picker rows, Planner packet,
  psychologist and showroom default all report X; one chart read per resolution.
- a chart fixture with `hikari` loads a board and a session without throwing.
- session TTS voice id equals the registry voice for the resolved base id; the child-keyed env is ignored (test fails if
  the env read returns).
- `everyVoicePathSaysHerName.test.ts` still green.

Acceptance: both children's sessions start with the same companion they have today, same voice the owner confirms by
ear (question 8), kiosk log ` 🎮 [companion] [resolved] child=… instance=… base=… voice=…` on session start.

### PR 2 · Instances and the wallet, with migration (2.5 days)

**Goal:** the data model of section 2 exists; migration runs on copies, then on the kiosk; old files unread.

Changes: `src/shared/companionCareTypes.ts` splits `CompanionCarePlan` into `CompanionInstance` and `ChildWallet` (view
types stay for the web); `companionCarePlan.ts` and `companionInteractionMemory.ts` read/write instances and the wallet;
`childChart.ts` reads `child_profile.json` `companion.activeInstanceId` as the one reference and builds the manifest for a
child without one; `schemas.ts` `reward.recorded` and `session.started` gain optional `instanceId`; the migration script
with `--dry-run`, backup and `--undo`. Deletes: `childCompanionIds`, `defaultFor`, the `childChart.ts:452-458` waterfall,
`legacyHikariRead.ts`, the `learning_profile.companionCurrency` mirror writes (`childChart.ts:437-440` reads the wallet).

Tests first:
- migration on a fixture shaped like the kiosk data (keys only; invented values): every economy key lands in the wallet,
  every `wearing` entry and relationship file becomes an instance, balances are equal before and after, `--undo` restores
  byte for byte, running twice is a no-op, two care files refuse without `--wallet-from`.
- a child with no `child_profile.json` gets one with `activeInstanceId`.
- chest, call-minute and arcade receipts still dedupe after migration (replay a saved receipt: paid once).
- `reward.recorded` rows written after migration carry `instanceId`; rows before do not change (snapshot test).
- `childEvidenceDrift.test.ts` and `test-child-chart.ts` updated for the new shape.

Acceptance: `sunny:ledger:check` shows no gap the day after; her coins, call seconds, creatures, looks and unlocked goal
items are unchanged on screen (owner checks the closet and den with her).

### PR 3 · The swap token and the swap route (1 day)

**Goal:** the server can swap; nothing in the UI yet beyond the token in the goal-unlocked card.

Changes: `rewardCatalog.ts` swap token as a goal item at rate N; `POST /api/child-experience/:childId/companion-swap
{ toBaseId, tokenReceiptId }` in `subjectDoors.ts` (same file as the surprise room): spends the token (idempotent by
receipt), creates or reactivates the instance, flips `activeInstanceId`, appends `companion.swapped`, logs
` 🎮 [companion-swap] [done] child=… from=… to=… token=…`; refused with a reason when no token is held or the base id is
not on the conveyor; the kiosk's `refreshPacket` redraws.

Tests first: token appears after the Nth full-goal open and not before; swap without a token is refused and logged;
same receipt twice swaps once; swap back reactivates the same instance (memory intact, new active span); `session.started`
after a swap carries the new instance; sessions before keep the old; no observation, prediction or decision row changes
(diff of the learning cycle before and after is empty).

### PR 4 · The ceremony and the picker (2 days)

**Goal:** section 3.2 on the kiosk at 1470 × 923.

Changes: `SubjectDoorsGate.tsx` lit swap door when a token is held; a `CompanionSwapStage` under `SubjectDoors/` reusing
the `SessionLoadingOverlay` curtain styles, `UnlockCeremony` timeline and the hallway companion loader; figures use the
web manifest models and each instance's saved look; voice lines through the existing speak route. Storybook
`SubjectDoors.stories.tsx` gains the stage at 1470 × 923 and 768 × 1024.

Tests first: the swap door is drawn only with a token; the stage has at most 4 figures; every screen has a house or back
control; text nodes on the stage are names only; a tapped figure requests speech from the ElevenLabs route and never
`speechSynthesis` (grep guard like the no-robotic-voices rule); heart posts the swap and the hallway redraws the new
companion; a refused swap returns to the hallway with the token kept; reduced motion skips the timelines.

### PR 5 · The companions and the Planner are told (1 day)

**Goal:** facts, not scripts.

Changes: the companion fact builder (`companionChildFacts.ts`) adds dated swap facts for the active and retired instance;
`companion-base.md` adds the one rule (she may be sad, never guilt-trips, never compares); the Planner packet carries
instance and swap history. Deletes: nothing scripted is added.

Tests first: the prompt of the chosen companion contains the swap fact and no scripted line; the retired companion's
FaceTime prompt contains hers; the Planner packet has `instanceId` and history; a replayed real turn (via
`companionReplayTool.ts`) shows the fact in context.

### PR 6 · Deletions and the day-30 report (0.5 day)

Remove dead fallbacks left for safety in PRs 1-2 (`?? "elli"` in `App.tsx`, `companionPickerRows.ts` legacy name path),
and add `npm run sunny:companion-swap:report`: swaps per child, days held, swap-backs, stuck-moment and help-request rate
per session by instance, from chart rows only.

**Total: about 8.5 days**, against the 12/11 rough 5-9 days. The economy/instance split (PR 2) is the costly part and is
where the data risk is, so it is one PR with its own child test.

### Thorough test plan (across PRs)

| Layer | What | Where |
|---|---|---|
| Unit | resolution, migration, token rate, swap idempotency, facts, voice source | vitest next to each source file |
| Migration on real-shaped data | copy both children's context folders to a scratch dir on the kiosk (read-only source), run `--dry-run`, run, run `--undo`, diff | kiosk, no child session running |
| Browser | hallway with lit swap door, stage, picker, ceremony at 1470 × 923 and 768 × 1024; reduced motion; flat-hallway fallback | Storybook + `web` vitest DOM tests |
| Voice and session continuity | start a session after a swap: the companion on the portrait, in the voice, in the Planner packet and in `session.started` is the same instance; `everyVoicePathSaysHerName`; latency p50 unchanged (companion latency assessment method) | kiosk log, replay tool |
| Economy correctness | coins, call seconds, arcade minutes, receipts, creatures equal before and after migration and after a swap; a replayed chest pays once; `sunny:ledger:check` no gaps | tests + kiosk report |
| Records | `sunny:report:value` output identical before and after migration for past assignments; no learning-cycle file changes | diff |
| Rollback | `--undo` after each kiosk step; `git revert` per PR (one issue each); the old care files are unread but intact for 30 days | kiosk |
| Child test | after PR 2: she sees her coins, closet and den unchanged; after PR 4: she reaches a swap or walks out without help, report taps and stuck moments | kiosk, owner report in the PR |

---

## 6. Risks and how each is tested

| Risk | Why it matters | Test |
|---|---|---|
| Records integrity: a migration drops or doubles a receipt | a replayed tick pays twice, or she loses call time she earned | balance equality and replay-pays-once tests on real-shaped fixtures; dry run prints every moved key; `--undo` byte-for-byte; ledger check next day |
| Learning evidence touched by accident | Law 14; a swap is never evidence | snapshot diff of the learning cycle and chart observation rows before and after a swap is empty |
| Voice mismatch (board vs FaceTime, or wrong companion's voice after a swap) | the owner hears it before the logs show it (11/09 lesson) | one voice source test; log line names voice id per session; owner confirms by ear on both children before PR 1 ships |
| Two companions in one session | the 11/08 bug class | the resolution test covers every consumer; kiosk log proves one instance id across portrait, session and packet |
| Child confusion: she swaps by accident or cannot get back | an 8-year-old with a modal and no way out | back control on every screen; two-step heart confirm; the token is kept on exit; a child test counts taps and stuck moments |
| Relationship memory lost on swap back | the companion "forgets" her: the illusion of a friend breaks | reactivation test on the same instance; FaceTime prompt contains the old memory |
| Third companion without a fitted body or voice | naked or silent figure on stage | conveyor lists only base ids with a wardrobe body assignment and a registry voice (test) |
| Kiosk mid-build restart during migration | 11/11 lesson: no restart mid-build | migration refuses when a build job or session is active (reads the same facts `subjectDoors.ts` uses) |
| Scope creep into the weekly door or the closet's taste work | one issue per PR | each PR's done-when table; review against this document |

---

## 7. Measurable success (written before the build; 30-day trial after PR 4)

| # | Measure | Target | How |
|---|---|---|---|
| S1 | Sessions where portrait, voice, Planner packet and `session.started` name one instance | 100% | kiosk log + chart rows |
| S2 | Receipts or balances changed by migration | 0 | dry-run diff, ledger check |
| S3 | Swaps completed by a child without adult help | report; target ≥ 2 of the first 3 | child test reports |
| S4 | Swap-backs within one day of a swap | report (a high rate means the picker or scarcity is wrong) | `companion.swapped` rows |
| S5 | Sessions or boards lost to this change | 0 | kiosk log `[companion-swap]`, `[companion]` |
| S6 | Stuck moments and help requests per session, by instance | report only; no claim | existing session facts |

**Fails if:** S1 < 100% in any week, S2 > 0, or S5 > 0. Day-30 review answers each measure in this file and the owner
keeps, extends or removes the feature.
