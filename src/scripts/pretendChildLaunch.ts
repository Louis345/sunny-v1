import { execFile, spawn as nodeSpawn } from "node:child_process";
import { localTsxCommand } from "./localRuntimeCommand";

type Start = { root: string; env: NodeJS.ProcessEnv; limitMs?: number; spawn?: typeof nodeSpawn; log?: (line: string) => void; notify?: (text: string) => void };
const WALK = " 🎮 [pretend-child] [walk]";

function notifyMac(text: string): void {
  execFile("/usr/bin/osascript", ["-e", `display notification ${JSON.stringify(text)} with title "Sunny"`], (error) => { if (error) console.warn(" 🎮 [pretend-child] [note] [failed]", error.message); });
}

/**
 * Starts the pretend child beside the kiosk, once, and never waits for it. Nothing here can throw into the kiosk. Only
 * its own "passed" line counts as passed: a crash, a kill or silence is could-not-run. SUNNY_PRETEND_CHILD=off turns it off.
 */
export function startPretendChild({ root, env, limitMs = 150_000, spawn = nodeSpawn, log = console.log, notify = notifyMac }: Start): void {
  if (env.SUNNY_PRETEND_CHILD === "off" || env.SUNNY_CERTIFICATION_RUN_ID) { log(`${WALK} [off]`); return; }
  let said = "", over = false;
  const end = (why: string) => {
    if (over) return;
    over = true;
    const outcome = said.match(/\[walk\] \[(passed|failed|could-not-run)\]/)?.[1];
    if (!outcome) log(`${WALK} [could-not-run] ${why}`);
    if (outcome !== "failed") return;
    const broke = [...said.matchAll(/\[pretend-child\] \[([^\]]+)\] \[failed\]/g)].map((row) => row[1]).filter((name) => name !== "walk");
    notify(`Sunny's test robot found something broken: ${broke.join(", ") || said.match(/broke=([^:]+)/)?.[1] || "see the log"}.`);
  };
  try {
    const command = localTsxCommand(root, "src/scripts/pretendChild.ts");
    const child = spawn(command.executable, command.args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
    const stop = () => { child.kill("SIGTERM"); }, timer = setTimeout(stop, limitMs);
    process.once("exit", stop);
    for (const stream of [child.stdout, child.stderr]) stream?.on("data", (chunk) => { said = (said + String(chunk)).slice(-20_000); for (const line of String(chunk).split("\n")) if (line.trim()) log(line); });
    child.once("error", (error) => { clearTimeout(timer); end(`it did not start: ${error.message}`); });
    child.once("close", (code, signal) => { clearTimeout(timer); process.off("exit", stop); end(`it stopped without a result (${signal ?? code ?? "killed"})`); });
    child.unref();
  } catch (error) { end(`it did not start: ${error instanceof Error ? error.message : String(error)}`); }
}
