# RETRY-01: A board blocked by a restart or dropped connection retries once at the next session start

Owner, 2026-12-15. Tests first (AGENTS.md Law 1): the red tests are in
`src/server/blockedBoardRetryAtSessionStart.test.ts`. The owner approved the fix before this ticket was written; the
work runs red then green in one pass (autonomous milestone mode). This is a 30-day timed trial.

Base: `origin/main` at `b311d4cc` (after #104). Every `file:line` below is on that commit.

## User story
As a parent, I want her next board to be ready when she sits down, not waiting for me to approve a retry because the
kiosk restarted or the connection dropped while the tutor was deciding.

## What the owner saw
Four weeks of records (2026-11-16 to 2026-12-14): she finishes a board; the Planner's decision for the next board is
interrupted by a kiosk restart (deploy) or a dropped connection mid-call; the decision is marked blocked; the board
then waits until the owner approves a retry by hand.

- 9 of 12 Planner blocks were these two kinds, costing about 182 hours of waiting.
- The owner approved 14 of 15 Planner retries by hand, one of them across a test morning.
- Breakdowns were 75-89% of all waiting between boards.

## What the code does today
- **In-call retry, dropped connection only:** `advanceCanonicalCycleOnce`, `src/engine/learningCycleRuntime.ts:1409-1432`.
  At most two attempts; on attempt 1 only, a block whose reason is `provider_outcome_uncertain` and matches
  `DROPPED_CONNECTION` (`:1436`) is authorized once more through `authorizeCanonicalPlannerRetry`, unless a retry
  already followed the last decision (`retriedSinceLastDecision`, `:1439-1442`). The owner set this on 2026-11-17
  ("the lost request may already have been billed").
- **The restart case is never retried automatically.** After a restart the saved receipt is still `in_flight`, so the
  next ask throws `provider_outcome_uncertain:<receipt file>` with no message (`src/engine/adaptiveMathDiscovery.ts:893`,
  `:897`). That reason does not match `DROPPED_CONNECTION`, so the cycle is blocked and waits.
- A dropped connection that drops twice in one call (`adaptiveMathDiscovery.ts:953`) is blocked and waits.
- Both reasons are already on the owner-retryable list: `isRetryablePlannerBlock`,
  `src/engine/learningCycleRepository.ts:574-586` (`provider_outcome_uncertain:`).
- **Session start and server start skip blocked boards:** `successorResumeAction` returns null for a blocked cycle
  (`src/engine/learningBoardInstances.ts:303-305`), used by `resumeSuccessorAtSessionStart`
  (`src/server/session-bootstrap.ts:505-517`) and by startup recovery `resumeSuccessorBoards`
  (`src/server/routes.ts:169-192`, run from `runStartupRecovery`, `:163-166`).
- **Owner retry path:** `authorizeCanonicalPlannerRetry` (`learningCycleRuntime.ts:888-923`) via
  `src/scripts/authorizePlannerRecovery.ts --approve-retry`. It sets the cut-off attempt's saved turns aside (never
  deleted) and records a `planner_retry_authorized` row in `decisionHistory`.

## The owner's decision (2026-12-15)
Allow ONE more automatic Planner retry for a decision blocked by a restart/deploy or a dropped connection, at the next
session start or server start, instead of waiting for him. Everything else stays as it is.

## The fix (refinement only)
One rule in one place, `retryCutOffDecisionAtStart` in `src/engine/learningCycleRuntime.ts`, called by both
`resumeSuccessorAtSessionStart` (session start) and `resumeSuccessorBoards` (server start, current homework only):
1. The cycle is blocked and its latest lifecycle change is a `block` whose reason is a cut-off Planner request:
   `provider_outcome_uncertain:<receipt>.json` with nothing after it (a restart left it in flight) or with a
   dropped-connection message (the existing `DROPPED_CONNECTION`).
2. No automatic session-start retry has followed the last committed decision (`theory_decided`), read from the saved
   `decisionHistory`, so it survives restarts. A second block after that retry waits for the owner. Counter guard
   (Law 2): more than one such row since the last decision throws `planner_session_start_retry_limit` and nothing runs.
3. Nothing of that board is generating (no node in `generating`) and the math worker holds no live lease for that
   homework (`mathGenerationWorkerRunning`, the lease's own staleness rule in `adaptiveMathDiscovery.ts`; a stale lease
   does not block); otherwise nothing happens (`why=build_running` or `why=worker_running`).
4. The retry is authorized through the existing `authorizeCanonicalPlannerRetry` with the reason
   "Automatic: one retry at session start after a restart or dropped connection (owner, 2026-12-15)"; the existing
   decision path then runs (`successorResumeAction` returns `decide`).
5. Logs: ` 🎮 [canonical-progression] [retry] [session-start] at=session|startup homework=... reason=...` and
   ` 🎮 [canonical-progression] [retry] [skipped] at=... homework=... why=...` when it does not retry.

The in-call retry is unchanged; after a session-start retry it does not fire again (a retry already followed the
decision), so one blocked decision costs at most one extra Planner call through this rule.
No new module, pipeline, model call or prompt change.

## Out of scope (also in BUGS.md)
- Decisions that stall with no block recorded: a credit refusal (`provider_request_rejected`) or an HTTP-status error
  is rethrown without a block (`learningCycleRuntime.ts:1416-1417`), so nothing records why the board waits.
- A time limit on the game-build call.
- Credit-empty handling for stop builds.
- Parallel game builds.
- Any other block reason (invalid decision, refused request, truncated answer, stage collision): still waits for the owner.

## Success by 2027-01-15 (written before any code)
- **(a)** Hours boards sat blocked per week for restart or dropped-connection reasons near 0. Baseline: 9 such blocks,
  about 182 h, over 4 weeks.
- **(b)** Owner-approved Planner retries for these reasons: 0.
- **(c)** Never more than one automatic session-start retry per blocked decision.
- **(d)** Report the cost of the automatic retries (provider receipts; `ai_usage.recorded` as a cross-check) and how
  many succeeded (the next lifecycle change after the retry is a decision, not another block).
- **(e)** Report the typical and worst wait between boards beside the baseline (median about 6 min spelling,
  13-15 min math; worst 45 h).

## Failure
Any decision retried more than once by this rule, any retry during a running build, any loop, or blocks of these kinds
still waiting more than one session.

## Review
2027-01-15: the owner keeps, extends or removes.

Commands (read-only, from a restored records backup; `ROOT` holds `src/context/<child>/homework/cycles`; run from a
checkout of this branch or later; replace `<child>`):

```sh
export ROOT=<backup root> CHILD=<child> SINCE=2026-12-16
# (a)-(d): every restart/dropped-connection Planner block since SINCE, who retried it, hours waited, outcome, and cost.
npx tsx -e '
import fs from "node:fs"; import path from "node:path"; import { claudeCostUsd } from "./src/shared/aiPriceTable";
const dir = path.join(process.env.ROOT!, "src/context", process.env.CHILD!, "homework/cycles"), since = process.env.SINCE!;
const AUTO = "Automatic: one retry at session start";
const cutOff = (r: string) => /^provider_outcome_uncertain:[^:]+\.json$/.test(r) || (r.startsWith("provider_outcome_uncertain:")
  && /aborted|timed? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EPIPE|socket hang up|fetch failed|network|connection (?:error|lost|closed)/i.test(r));
const weeks: Record<string, number> = {}; let owner = 0, auto = 0, ok = 0, maxPerDecision = 0, cost = 0;
const receipts = (hw: string) => { const out: any[] = []; const walk = (d: string) => { if (!fs.existsSync(d)) return;
  for (const n of fs.readdirSync(d)) { const f = path.join(d, n); if (fs.statSync(f).isDirectory()) walk(f);
    else if (/^[a-f0-9]{64}\.json$/.test(n)) try { out.push(JSON.parse(fs.readFileSync(f, "utf8"))); } catch {} } };
  walk(path.join(dir, ".planner", hw)); return out; };
for (const file of fs.readdirSync(dir).filter(n => n.endsWith(".json"))) {
  const c = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")), h = c.decisionHistory as any[];
  let autoSinceDecision = 0;
  h.forEach((row, i) => {
    if (row.eventType === "theory_decided") autoSinceDecision = 0;
    if (row.eventType === "planner_retry_authorized" && row.reason.includes(AUTO)) maxPerDecision = Math.max(maxPerDecision, ++autoSinceDecision);
    if (row.eventType !== "block" || row.createdAt.slice(0, 10) < since || !cutOff(row.reason)) return;
    const next = h.slice(i + 1).find(r => r.fromLifecycle !== r.toLifecycle);
    const end = next ? Date.parse(next.createdAt) : Date.now(), hours = (end - Date.parse(row.createdAt)) / 36e5;
    const week = new Date(Date.parse(row.createdAt) - new Date(row.createdAt).getUTCDay() * 864e5).toISOString().slice(0, 10);
    weeks[week] = (weeks[week] ?? 0) + hours;
    if (next?.eventType === "planner_retry_authorized") {
      if (!next.reason.includes(AUTO)) { owner += 1; return; }
      auto += 1;
      const after = h.slice(h.indexOf(next) + 1).find(r => r.fromLifecycle !== r.toLifecycle);
      if (after?.eventType === "theory_decided") ok += 1;
      const stop = after ? Date.parse(after.createdAt) : Date.now();
      for (const r of receipts(c.homeworkId)) { const t = Date.parse(r.startedAt), u = r.response?.usage ?? r.response?.message?.usage ?? r.response?.plannerMessage?.usage;
        if (t >= Date.parse(next.createdAt) && t <= stop && u) cost += claudeCostUsd(r.model, { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0,
          cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 }) ?? 0; }
    }
  });
}
console.log(JSON.stringify({ a_hoursBlockedByWeek: weeks, b_ownerRetries: owner, c_maxAutoRetriesPerDecision: maxPerDecision,
  d_autoRetries: auto, d_succeeded: ok, d_costUsdFromReceipts: Math.round(cost * 100) / 100 }, null, 1));'
# (e): minutes from a board's evidence batch closing (the cycle entering *_evaluating) to the next board's publication,
# per domain (median, worst).
npx tsx -e '
import fs from "node:fs"; import path from "node:path";
const dir = path.join(process.env.ROOT!, "src/context", process.env.CHILD!, "homework/cycles"), since = process.env.SINCE!; const waits: Record<string, number[]> = {};
for (const file of fs.readdirSync(dir).filter(n => n.endsWith(".json"))) {
  const c = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")), h = c.decisionHistory as any[];
  for (const b of (c.boards ?? []).filter((b: any) => b.publishedAt && b.kind === "successor" && b.publishedAt.slice(0, 10) >= since)) {
    const at = h.findIndex(r => r.decisionId === b.plannerDecisionId);
    const closed = h.slice(0, at).reverse().find(r => /_evaluating$/.test(r.toLifecycle) && r.fromLifecycle !== r.toLifecycle);
    if (at >= 0 && closed) (waits[c.domain] ??= []).push((Date.parse(b.publishedAt) - Date.parse(closed.createdAt)) / 6e4);
  }
}
for (const [domain, w] of Object.entries(waits)) { w.sort((x, y) => x - y);
  console.log(domain, "boards", w.length, "median_min", Math.round(w[Math.floor(w.length / 2)]), "worst_h", Math.round(w.at(-1)! / 6) / 10); }'
# Cross-check (d): ai_usage.recorded rows for the Planner on the days of each automatic retry (chart db, read-only).
```

A board whose decision row cannot be found is skipped and the printed count is lower; that is reported, never guessed.

## Done criteria (acceptance)
All in `src/server/blockedBoardRetryAtSessionStart.test.ts`. Invented fixtures only ("retry-lab").

| # | Criterion |
|---|---|
| 1 | A decision blocked by a restart (receipt left in flight) is retried once when her next session opens, through the existing authorization, recorded in decision history |
| 2 | A decision blocked by a dropped connection is retried once likewise |
| 3 | A second session start after the retry was blocked again does not retry again |
| 4 | Other block reasons (truncated answer, server error, invalid decision) are not retried |
| 5 | Nothing happens while a stop of that board is generating |
| 6 | Server start retries a current homework's cut-off decision once, and not again on the next server start |
| 7 | The counter guard refuses a history that already has two automatic retries since the last decision |
| 8 | A live math-worker lease for the same homework stops the retry; a stale lease or a lease for another homework does not |
