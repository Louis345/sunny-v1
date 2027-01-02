**Freedom first (owner, 2026-12-13):** I'm paying for the AI's judgment, not a pipeline. Never steer Sunny's AI with if-else logic, keyword checks, caps or orders in prompts to force an outcome; that is the easy path, and it is wrong here. Give the AI the facts, every tool, and an open door ("feel free to use the companion in any game if it's warranted; be creative, be thoughtful"), then let it decide, and measure whether it worked. Code owns only safety, truth and the honest record. When a fix feels like "tell the AI to do X", the fix is a missing fact or tool instead.

Organic first: Sunny is an adaptive learning system, so code must route truth, evidence, and safety while Elli handles human conversation from live context instead of canned scripted responses.
Every child-facing full-screen screen has a visible way out: a picture button (no words needed) that leaves the screen without losing what she already did. Each such screen has a test that fails if it renders without that button (first instance: the bonus check and lesson, where a child got stuck with no exit while the logs showed nothing wrong).
XState owns every voice and turn-taking state. One voice at a time: the game's narrator reads only on-screen text and test words, the companion is the only one who converses, and when the child speaks both stop (`src/server/voiceFloor.ts`, `web/src/utils/voiceFloor.ts`).

Required learning authority: read [`LEARNING_FEEDBACK_LOOP.md`](./LEARNING_FEEDBACK_LOOP.md) before changing learning evidence, prediction, theory, or adaptation behavior. It is the sole normative learning-loop contract [Laws 13, 14]: Sunny is accountable to reality, every activity is a measurement instrument first and a game second, and private game scores or synthetic learning claims are forbidden. Design stance: [`AI_DESIGN_PRINCIPLES.md`](./AI_DESIGN_PRINCIPLES.md).

# The vision (read first)

- **The founding idea:** Sunny learns from patterns, not from if-statements: watch, understand, find children like her in the research, predict, hide it in play, test, then change or double down. The full text opens [`LEARNING_FEEDBACK_LOOP.md`](./LEARNING_FEEDBACK_LOOP.md).
- **The goal:** each girl passes her real school test, and she wants to come back to Sunny tomorrow. Everything serves those two.
- **One Planner, one menu, one source of truth:** there is one Planner for every subject and stage. Each subject only fills in its facts. Each fact and each list lives in one place; if you are about to copy one, derive it instead.
- **The Planner thinks like a tutor:** each board, it writes its theory, checks whether she improved and why, and changes course. Help it by giving it facts and its own track record, not rules.
- **Full toolbox at every stage:** a doctor gets every instrument. Restrict only for child safety or an honest record, and say why, in one place.
- **Honest records:** help is help, practice is not a check, and play is play. Code owns truth; the AI owns judgment.
- **Fun is part of learning:** variable rewards, her companion, choices she makes. Today the Planner owns the boards; the reward economy and a designer agent come next, as separate agents with their own missions.
- **The children are real:** nothing reaches them untested, and nothing merges until the owner has tested it with them.

When a change fights this vision, stop and ask. Tests catch drift after the fact; this page is what keeps an agent from drifting in the first place.

## Two tracks (owner, 2027-01-02)

| | Learning track: the big doors | Testing track: the tutor doors below them |
|---|---|---|
| For | Learning while having fun | Finding what is missing, teaching that gap, and proving it lasts |
| Feels like | Generated lessons and games, 3D, companions, surprises | A test center (Pearson VUE): quiet, no games, nothing that distracts |
| Reward | Along the way, inside the fun | One prize to work toward. When she taps the door she sees what she is playing for and how far she is. It waits outside the questions and the lesson, and pays for honest work, never for speed or taps |
| Her companion | Takes part | A proctor: explains how it works when asked, never hints |
| Who decides | The Planner | A separate AI, the tutor, who reads her answers and never the Planner's theories |
| Counts as proof | Only a check she does alone, never play or practice | What she does alone, marked by code, asked again on later days |

A new subject gets both. Never bring fun from the left into a check on the right, and never take a game score on the left as proof. How the right side works is contract 85 in [`LEARNING_FEEDBACK_LOOP.md`](./LEARNING_FEEDBACK_LOOP.md).

# When a human notices a problem: why did the AI need them?

Ask this before any fix (owner, 2026-12-30; StrongDM's software factory asks "Why am I doing this?"). The goal is that Sunny notices, explains, fixes and proves on its own.

1. **Find the cause.** Prove it with evidence; do not guess (rule 5).
2. **Name each place a human was needed:** to notice, to explain, to fix, to confirm. Say why the logs and the lab missed it.
3. **Replace the human there** with the missing fact, tool or check, never with an if-statement for this one case.
4. **Fix it at the root,** so every child, companion and door inherits it.
5. **Prove it.** Bring the problem back on purpose: a test fails if it returns, and the AI catches it with no human help.
6. **Write down what still needs a human, and why.** That is the next thing to remove.

A human still decides what cannot be undone, what costs money, and what the children are taught.

## Sunny measures itself (owner, 2027-01-02)

The goal is the top of Dan Shapiro's scale, the dark factory: a goal goes in, a proven result comes out, and nobody stands in the middle. For Sunny that means a learning system that teaches, measures, finds its own mistakes and corrects itself.

- **Everything is measured inside the app.** No plan, test or check may need a parent to quiz, tick, listen, watch or read a log.
- **Writing "a parent does X" is the warning sign.** Stop, name what Sunny cannot see or hear yet, and build that instead.
- **What Sunny cannot measure yet is "not known".** It is not handed to the family, and it is never claimed.
- **School tests stay the outside truth.** They happen anyway; Sunny reads the marked paper by itself and checks its own predictions against it.

Why it is written here: an agent was asked how to prove the children's Japanese improves, and planned for a parent to test them on paper. Four AI models had suggested it and none was told this rule.

# Sunny: six rules for AI agents

Sunny is a voice-first learning companion for two girls, Reina and Ila, running as a kiosk on the family Mac (Saori). Elli is their AI companion. Sunny works like a hospital: the chart is the record, the Planner is the doctor, and everyone else is a nurse who carries out the orders. Old law numbers are kept in brackets because other files refer to them; the longer text these rules replaced is in [`docs/PLANNER_CANVAS_RULES.md`](./docs/PLANNER_CANVAS_RULES.md) and [`docs/PRODUCT_RULES.md`](./docs/PRODUCT_RULES.md).

## 1. The chart is the patient's record [Law 12]

There is one source of truth for each fact. New Planner, generator, care-plan and adaptive decision code starts from `getChildChart(childId)`, never from raw profile, word-bank, homework, attempt or vitals files (low-level IO adapters for the chart excepted). Never keep a second copy of a fact that can drift from the first.

## 2. The Planner is the doctor; the order form is the tool schema

- The Planner (and the map artist) decide; code writes down. Whatever arrives through a schema-valid tool call is accepted as the order.
- Code fills every code-owned field itself (IDs, configuration, measurement bookkeeping, the expanded journey) and never asks the Planner for them. Free to decide, fixed to write down.
- A tool that cannot accept an input says why in its tool result, inside the same conversation. No after-the-fact check may buy a correction or patch call, and nothing flows back up to veto a finished order.
- Tools are sent in strict mode. If the API cannot enforce a form, make the form smaller (split the tool, or let code fill the field); do not loosen the lock. Today only `add_explainer` is unlocked, for size, and its handler checks it.
- **One menu [Law 16]:** Games and Planner tools are declared once (activityToolCatalog contracts + `plannerMenu`); every Planner stage and subject derives its menu from it; a stage may remove a tool only via `STAGE_EXCEPTIONS` with a child-safety or honest-record reason; `plannerMenuParity.test.ts` enforces it.
- **Math Prompt Chain Boundary:** Math has one production ingestion path: assignment and child chart → Planner → Experience Creator → runtime verification. The only AI roles are the Planner and Experience Creator. No new math production module, model call, fallback, renderer, or pipeline may be added without explicit human approval. Owner-approved 2026-11-28 for every subject: the Creator may repair or build on a played game when the Planner orders it (LEARNING_FEEDBACK_LOOP contract 64); this adds no AI role.

## 3. Everyone else is a nurse

The canvas, the runtime and Elli carry out the order faithfully. They never veto, reorder, rewrite or second-guess it, and they never send it back. What physically cannot load is left off the child's screen and logged as ` 🎮 [board] [portal] [not-ready] reason=...`; the board always publishes. Elli talks from live screen state and context, never from canned scripts. Wrong orders belong to the Planner; unfaithful execution belongs to the nurse; a mismatch between tool and runtime belongs to the shared contract.

- **Quest and Boss are revealed, never shown locked [Law 17]:** she never sees a Quest or Boss before her path reaches it. Until then it is absent from her map (no padlock, no path drawn to it); when her path reaches it, it bursts out through the unlock ceremony. The Planner decides whether a board has one; code only decides when she sees it. `questBossHidden.test.ts` enforces it.

## 4. The children are real

- Never modify Reina's or Ila's data or charts from tests, labs or verification.
- No paid provider calls in verification unless the owner approves them first.
- Nothing merges until the owner has tested it with the child and comments `/ship` on the PR (`human-gate` plus CI). Green CI and AI approval are not acceptance. The AI never posts `/ship`.
- Human sessions start only through the kiosk launcher `npm run sunny:run -- ...`, without `--no-browser` (that flag is for automated runs only), and only after the log shows `🎮 [kiosk] [kiosk-visible] [confirmed]`.
- The automatic AI review is paused since 2026-10-22 for cost; do not wait for it or re-enable it unless the owner asks.
- Anything new that Sunny writes to disk gets a lifetime row in `src/server/storagePolicy.ts`, or it is a record kept forever. Labs, certifications and demos never run on the kiosk.

## 5. Treat the disease [Laws 3, 4, 5, 6, 15]

- Diagnose before you fix: post the decision chain that produced a human-caught bug (evidence → Planner → tool → component), name the earliest wrong decision with runtime evidence (a captured request, a robot run, logs, saved state). When the cause is proven and the fix is small and can be undone, fix it on its own branch, prove it, and tell the owner after. Wait for the owner first when the cause is still a guess, or when the fix touches the children's records, what they are taught, or money. Never diagnose from reading code alone.
- Diagnosis card before any proposal, even in conversation: (1) did it work before, and what changed? (2) what was seen directly versus guessed, labelled; (3) the cheapest test that could prove the theory wrong, run first when it costs $0. Only seen facts may drive a fix.
- Cure it at one point, preferring deletion and one source of truth over a new layer. One disease per change; log unrelated discoveries in `BUGS.md`. Ask first by risk, not by file count: a cure needs an approved plan, with its tradeoffs, when it is hard to undo, touches the children's records or what they are taught, costs money, adds something new, or changes how a main part of Sunny works. Otherwise go ahead, however many files it takes.
- No silent failures: every promise is handled, and every significant state change logs as ` 🎮 [component] [action] [result]`.
- A patch is allowed only when a child is waiting; it is labelled a patch, degrades safely, and links the root-cause ticket.

## 6. Every rule is a test [Laws 1, 2, 7]

- Red, then green: write the test, watch it fail, then implement. Never skip, weaken or delete a test to get green.
- Recursion, listeners and polling have a proven exit, a guard, and a test that checks it.
- Before handover, `npm run build` and the relevant tests pass, and before any child session the $0 next-board robot (`src/scripts/spellingNextBoardAcceptance.test.ts`) passes. Say plainly what was and was not verified, including what only a real session on Saori can prove.

## Autonomous milestones

When the owner approves a defined milestone to run unattended, that approval covers its files and its red-green steps without stopping at each one. It does not cover broader scope, destructive operations, publishing, paid calls, or weakening any rule above. Use bounded attempts, keep diagnostics, and stop with a precise blocker when credentials, providers or an unmade product decision block progress.

## Adding a new AI model

Models are swappable; Sunny is never tied to one.
1. **Request shape:** every call goes through `requestForModel` (`src/engine/plannerTransport.ts`). If a new model refuses something (today: a forced `tool_choice` for `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-fable-5-1`), add it to that one rule there; `src/engine/modelRequestShape.test.ts` fails if a call bypasses it.
2. **Try it for free first, then cheaply:** run the spelling sandbox (`experiments/spelling-creative-sandbox/README.md`) with `--dry`, then a paid run with `--models=<new id>` on the pretend children (the owner approves paid runs). It must build a working game for the child's profile; the sandbox also records its cost.
3. **Let the girls decide:** the winning model becomes a role's model through its env var (for example `SUNNY_SPELLING_GAME_MODEL`, which builds her spelling games). The chart's picks, replays and later-day accuracy per model decide whether it stays.
