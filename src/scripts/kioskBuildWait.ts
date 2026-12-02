/**
 * Closing the kiosk never cuts off a board being built (owner, 2026-12-02: "can it just build if the kiosk closes").
 * A build holds a lease file with its owner's pid; a live owner means a board is still being built.
 */
import fs from "node:fs";
import path from "node:path";

const LEASE = "adaptive-generation-job.json.worker-lock";

const pidAlive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Each `child/homework` whose build lease has a live owner. */
export function runningBuilds(contextRoot: string, isAlive: (pid: number) => boolean = pidAlive): string[] {
  if (!fs.existsSync(contextRoot)) return [];
  const running: string[] = [];
  for (const child of fs.readdirSync(contextRoot)) {
    const drafts = path.join(contextRoot, child, "homework", "direct-drafts");
    if (!fs.existsSync(drafts)) continue;
    for (const homework of fs.readdirSync(drafts)) {
      const file = path.join(drafts, homework, LEASE);
      if (!fs.existsSync(file)) continue;
      try {
        const { ownerPid } = JSON.parse(fs.readFileSync(file, "utf8")) as { ownerPid?: number };
        if (typeof ownerPid === "number" && isAlive(ownerPid)) running.push(`${child}/${homework}`);
      } catch (error) {
        console.warn(` 🎮 [kiosk] [build-lease] [unreadable] file=${file} reason=${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  return running;
}

/** Waits for boards being built to finish before Sunny quits; bounded (Law 2): 60 checks, 30 s apart, by default. */
export async function waitForBuildsBeforeQuit(options: {
  running: () => string[]; checks?: number; everyMs?: number; sleep?: (ms: number) => Promise<void>;
}): Promise<"none" | "finished" | "gave-up"> {
  const { running, checks = 60, everyMs = 30_000, sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)) } = options;
  for (let check = 1; check <= checks; check += 1) {
    const builds = running();
    if (builds.length === 0) {
      if (check > 1) console.log(` 🎮 [kiosk] [shutdown] [builds-finished] after_checks=${check}`);
      return check === 1 ? "none" : "finished";
    }
    if (check === 1) console.log(` 🎮 [kiosk] [shutdown] [waiting-for-builds] builds=${builds.join(",")} window=closed`);
    if (check < checks) await sleep(everyMs);
  }
  console.warn(` 🎮 [kiosk] [shutdown] [builds-still-running] checks=${checks} quitting; the next start picks them up`);
  return "gave-up";
}
