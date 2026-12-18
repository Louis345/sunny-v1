import "dotenv/config";
import { rebuildBoundGameStop, retryCutOffStop } from "../engine/canonicalProgressionGenerator";
import { defaultSessionLogRoot } from "../server/session-debug-recorder";
import { listSessionFolders, sessionFolderFacts } from "../server/sessionLedger";

/** A session of this child that has not ended and recorded something in the last hour: she may be playing now. */
export function runningSession(childId: string, root = defaultSessionLogRoot(), now = Date.now()): string | undefined {
  const hour = now - 60 * 60_000;
  return listSessionFolders(root).slice(-20).map(sessionFolderFacts)
    .find(facts => facts?.childId === childId && !facts.endedAt && Date.parse(facts.lastEventAt ?? facts.startedAt) > hour)?.sessionId;
}

/**
 * Operator-run: one person-approved PAID rebuild of a stop on the current board whose build was cut off
 * (Not ready for provider_outcome_uncertain). The lost request may already have been billed (owner, 2026-11-11).
 * With --rebuild-bound-game "why" (GAME-02), the stop's game is already bound but broken; it is rebuilt once.
 */
if (require.main === module) {
  void (async () => {
    const args = process.argv.slice(2);
    const value = (flag: string) => { const at = args.indexOf(flag); const next = at >= 0 ? args[at + 1] : undefined; return next && !next.startsWith("--") ? next : undefined; };
    const childId = value("--child"), homeworkId = value("--homework"), nodeId = value("--node");
    if (childId && homeworkId && nodeId && args.includes("--rebuild-bound-game")) {
      const reason = value("--rebuild-bound-game");
      if (!reason) throw new Error("Usage: npm run sunny:board:retry-cut-off-stop -- --child CHILD --homework HOMEWORK --node NODE_ID --rebuild-bound-game \"why\" [--dry-run]");
      const result = await rebuildBoundGameStop({ childId, homeworkId, nodeId, reason, dryRun: args.includes("--dry-run"), sessionRunning: () => runningSession(childId) });
      if (!result.rebuilt && !args.includes("--dry-run")) process.exitCode = 1;
      return;
    }
    if (!childId || !homeworkId || !nodeId || !args.includes("--approve-one-paid-retry")) {
      throw new Error("Usage: npm run sunny:board:retry-cut-off-stop -- --child CHILD --homework HOMEWORK --node NODE_ID --approve-one-paid-retry [--reason \"why\"]"
        + "\n   or: npm run sunny:board:retry-cut-off-stop -- --child CHILD --homework HOMEWORK --node NODE_ID --rebuild-bound-game \"why\" [--dry-run]");
    }
    const reason = value("--reason") ?? "Owner approved one paid rebuild of a stop cut off by a kiosk restart.";
    const result = await retryCutOffStop({ childId, homeworkId, nodeId, reason });
    console.log(` 🎮 [board] [retry-cut-off-stop] [done] rebuilt=${result.rebuilt} set_aside=${result.setAside.length} set_aside_dir=${result.setAsideDir ?? "none"}${result.failure ? ` reason=${result.failure}` : ""}`);
    if (!result.rebuilt) process.exitCode = 1;
  })().catch(error => {
    console.error(` 🎮 [board] [retry-cut-off-stop] [failed] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
