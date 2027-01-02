import "dotenv/config";
import { runningBuilds, waitForBuildsBeforeQuit } from "./kioskBuildWait";
import { resolveContextRoot } from "../utils/contextRoot";
import { acceptVisibleMacKiosk, bringKioskToFront, countMacWindows, kioskBrowserCommand, kioskBrowserExitAction, kioskWindowWatchAction, macShutdownBrowserTargets, kioskDebugArgs, kioskMediaArgs, KIOSK_DISK_CACHE_ARG, nextEmptyWindowChecks, offerKioskGraphics, watchKioskForeignTabs } from "./kioskBrowserLaunch";
import { writeCanvasCapabilities } from "../utils/generateCanvasCapabilities";
writeCanvasCapabilities();

import { spawn, type ChildProcess } from "child_process";
import { execFileSync, execSync } from "child_process";
import { randomUUID } from "crypto";
import path from "path";
import fs from "fs";
import {
  acceptOrStopKioskCandidate,
  buildKioskAppUrl,
  findStaleSunnyKioskPids,
  healthMatchesCertificationRun,
  kioskReadyMatches,
  mayReplaceExistingPortOwner,
  ownedKioskShutdownTargets,
  terminateProcessTargets,
} from "../server/certificationRuntime";
import { assertHumanAcceptanceAudioEnvironment } from "../server/humanAcceptanceAudio";
import { localNpmScriptCommand, localTsxCommand } from "./localRuntimeCommand";
import { startPretendChild } from "./pretendChildLaunch";
import { installServerLogFile } from "../server/serverLogFile";
import { KIOSK_MARKER_FILE, enforceStoragePolicy } from "../server/storagePolicy";

const PORT = parseInt(process.env.PORT || "3001", 10);
const root = path.resolve(process.cwd());
// kiosk-run.log is overwritten at each restart; the kiosk's own lifecycle lines also go to the dated server log.
installServerLogFile({ dir: path.join(root, "logs", "server") });
const WEB_DIR = path.join(root, "web");
const DIST_DIR = path.join(WEB_DIR, "dist");
const KIOSK_TOKEN = randomUUID();
const BROWSER_PROFILE_DIR = process.env.SUNNY_BROWSER_PROFILE_DIR?.trim()
  || path.join(process.env.HOME || root, ".sunny", "kiosk-browser-profile");
const HOME_DIR = process.env.HOME || root;
enforceStoragePolicy({ repoRoot: root, homeDir: HOME_DIR, browserProfileDir: BROWSER_PROFILE_DIR, isKiosk: fs.existsSync(path.join(HOME_DIR, KIOSK_MARKER_FILE)) });
const processTargetOps = {
  sendSignal: (target: number, signal: NodeJS.Signals) => process.kill(target, signal),
  isAlive: (target: number) => {
    try {
      process.kill(target, 0);
      return true;
    } catch {
      return false;
    }
  },
  wait: (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds)),
};

function needsRebuild(): boolean {
  const distHtml = path.join(DIST_DIR, "index.html");
  if (!fs.existsSync(distHtml)) return true;

  const distMtime = fs.statSync(distHtml).mtimeMs;
  const pkgPath = path.join(WEB_DIR, "package.json");
  if (fs.existsSync(pkgPath) && fs.statSync(pkgPath).mtimeMs > distMtime) {
    return true;
  }
  const srcDir = path.join(WEB_DIR, "src");
  if (fs.existsSync(srcDir)) {
    const files = fs.readdirSync(srcDir, { recursive: true }) as string[];
    for (const f of files) {
      const full = path.join(srcDir, f);
      if (fs.statSync(full).isFile() && fs.statSync(full).mtimeMs > distMtime) {
        return true;
      }
    }
  }
  return false;
}

async function waitForServer(timeoutMs = 15000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://localhost:${PORT}/api/health`);
      if (res.ok && healthMatchesCertificationRun(await res.json(), process.env)) return true;
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

async function waitForKioskReady(timeoutMs = 15000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://localhost:${PORT}/api/kiosk/ready?token=${encodeURIComponent(KIOSK_TOKEN)}`);
      if (res.ok && kioskReadyMatches(await res.json(), KIOSK_TOKEN)) return true;
    } catch {
      // The visible browser has not completed this launch yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function isPortInUse(): Promise<boolean> {
  try {
    const res = await fetch(`http://localhost:${PORT}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForPortFree(timeoutMs = 15000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (!(await isPortInUse())) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return !(await isPortInUse());
}

function killProcessOnPort(port: number): void {
  try {
    const out = execSync(`lsof -tiTCP:${port} -sTCP:LISTEN`, { encoding: "utf8" }).trim();
    if (!out) return;
    const pids = out.split("\n").map((line) => line.trim()).filter(Boolean);
    for (const pid of pids) {
      try {
        process.kill(Number(pid), "SIGTERM");
        console.log(`  🔄 Stopped stale process on port ${port} (pid ${pid})`);
      } catch {
        // process may already be gone
      }
    }
    execSync("sleep 0.5");
  } catch {
    // port not in use or lsof unavailable
  }
}

function runningProcessTable(): string {
  try {
    return execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" });
  } catch (error) {
    console.error(" 🎮 [kiosk] [process-inventory] [failed]", error);
    throw error;
  }
}

async function stopStaleSunnyKiosks(profileDir: string): Promise<void> {
  const stalePids = findStaleSunnyKioskPids(runningProcessTable(), profileDir)
    .filter((pid) => pid !== process.pid);
  if (stalePids.length === 0) return;
  for (const pid of stalePids) {
    console.log(` 🎮 [kiosk] [stale-browser] [stopping] pid=${pid}`);
  }
  const { forceKilled } = await terminateProcessTargets(stalePids, processTargetOps);
  for (const pid of forceKilled) console.warn(` 🎮 [kiosk] [stale-browser] [force-stopped] pid=${pid}`);
  console.log(" 🎮 [kiosk] [stale-browser] [stopped]");
}

async function main() {
  assertHumanAcceptanceAudioEnvironment(process.env);
  console.log("\n  🌟 Project Sunny — Starting up...\n");

  if (await isPortInUse()) {
    if (!mayReplaceExistingPortOwner(process.env)) {
      console.error(`  ⚠️  Certification port ${PORT} is already owned by another process. Nothing was stopped.`);
      process.exit(1);
    }
    console.log(`  🔄 Port ${PORT} busy — restarting Sunny server for fresh bundle...`);
    killProcessOnPort(PORT);
    const released = await waitForPortFree(15000);
    if (!released) {
      console.error(
        `  ⚠️  Port ${PORT} is still in use. Stop the other Sunny process (lsof -ti tcp:${PORT} | xargs kill) and retry.`,
      );
      process.exit(1);
    }
  }

  // Check web/ exists
  if (!fs.existsSync(WEB_DIR)) {
    console.error("  web/ directory not found. Run 'npm run web:build' first.");
    process.exit(1);
  }

  // Step 1: Build frontend if dist doesn't exist or is stale
  if (needsRebuild()) {
    console.log("  📦 Building frontend...");
    const build = localNpmScriptCommand(root, "build");
    execFileSync(build.executable, build.args, { cwd: WEB_DIR, stdio: "inherit" });
    console.log("  ✅ Frontend built\n");
  }

  // Step 2: Start the server (serves both API and static files)
  console.log("  🚀 Starting server...");
  const serverCommand = localTsxCommand(root, "src/server.ts", ["--serve-static"]);
  const server = spawn(serverCommand.executable, serverCommand.args, {
    stdio: "inherit",
    env: { ...process.env, PORT: String(PORT), SUNNY_KIOSK_TOKEN: KIOSK_TOKEN },
  });

  let chromium: ChildProcess | null = null;
  let macBrowserPid: number | undefined;
  let pendingChromium: ChildProcess | null = null;
  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;
  const shutdown = (signal: string, exitCode = 0): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      shuttingDown = true;
      console.log(` 🎮 [kiosk] [shutdown] [running] signal=${signal}`);
      const targets = process.platform === "darwin"
        ? [...macShutdownBrowserTargets(macBrowserPid, runningProcessTable(), BROWSER_PROFILE_DIR), chromium?.pid ?? pendingChromium?.pid, server.pid].filter((pid): pid is number => Boolean(pid))
        : ownedKioskShutdownTargets(server.pid, chromium?.pid, pendingChromium?.pid);
      let finalExitCode = exitCode;
      try {
        // A grown-up closing the window: it closes now, and Sunny quits once any board being built is done (2026-12-02).
        if (signal.startsWith("browser-exit") && server.pid) {
          const browsers = targets.filter(pid => pid !== server.pid);
          if (browsers.length) await terminateProcessTargets(browsers, processTargetOps);
          await waitForBuildsBeforeQuit({ running: () => runningBuilds(resolveContextRoot()) });
          targets.splice(0, targets.length, server.pid);
        }
        const { forceKilled } = await terminateProcessTargets(targets, processTargetOps);
        if (forceKilled.length > 0) {
          console.warn(` 🎮 [kiosk] [shutdown] [force-stopped] targets=${forceKilled.join(",")}`);
        }
        console.log(` 🎮 [kiosk] [shutdown] [complete] signal=${signal}`);
      } catch (error) {
        finalExitCode = 1;
        console.error(" 🎮 [kiosk] [shutdown] [failed]", error);
      }
      process.exit(finalExitCode);
    })();
    return shutdownPromise;
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGHUP", () => void shutdown("SIGHUP"));
  server.once("exit", (code, signal) => {
    if (!shuttingDown) void shutdown(`server-exit:${signal ?? code ?? "unknown"}`, code ?? 1);
  });

  try {
    const ready = await waitForServer();
    if (!ready) throw new Error("sunny_server_not_ready");

    const noBrowser = process.argv.includes("--no-browser");

    if (noBrowser) {
      console.log(`  🌐 App ready → http://localhost:${PORT}\n`);
      return;
    }

    fs.mkdirSync(BROWSER_PROFILE_DIR, { recursive: true });
    if (process.platform === "darwin" && mayReplaceExistingPortOwner(process.env)) { // never in a certification run
      await stopStaleSunnyKiosks(BROWSER_PROFILE_DIR);
      await offerKioskGraphics(BROWSER_PROFILE_DIR);
    }
    const browserExitTimes: number[] = [];
    // The server keeps the first launch's visible-identity proof, so a reopened window
    // is accepted by its matched profile and kiosk URL rather than a fresh page handshake.
    const openVisibleBrowser = async (): Promise<void> => {
      chromium = null;
      await stopStaleSunnyKiosks(BROWSER_PROFILE_DIR);
      // Step 3: Launch a full-size Sunny window the family can minimize (--kiosk refuses to on macOS).
      const browsers = process.platform === "darwin" ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"] : [
        "chromium-browser", // Pi OS
        "chromium", // Some Linux
        "google-chrome", // Mac/Linux with Chrome
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", // macOS
      ];

      for (const browser of browsers) {
        if (shuttingDown) throw new Error("kiosk_startup_cancelled");
        let candidate: ChildProcess;
        const browserArgs = [
          ...kioskDebugArgs(process.env),
          // The kiosk's browser cache stays bounded on any machine (BUGS.md S39): 500 MB.
          KIOSK_DISK_CACHE_ARG,
          "--start-maximized",
          "--no-first-run",
          "--no-default-browser-check",
          "--disable-sync",
          "--password-store=basic",
          "--use-mock-keychain",
          ...kioskMediaArgs(BROWSER_PROFILE_DIR, PORT),
          "--noerrdialogs",
          "--disable-infobars",
          "--disable-session-crashed-bubble",
          "--disable-restore-session-state",
          "--autoplay-policy=no-user-gesture-required",
          `--user-data-dir=${BROWSER_PROFILE_DIR}`,
          `--app=${buildKioskAppUrl(PORT, KIOSK_TOKEN)}`,
        ];
        try {
          const command = kioskBrowserCommand(process.platform, browser, browserArgs);
          candidate = spawn(
            command.executable, command.args,
            {
              stdio: "ignore",
              detached: true,
            }
          );
          pendingChromium = candidate;
          candidate.on("error", (error) => {
            console.warn(` 🎮 [kiosk] [browser-launch] [failed] browser=${browser}`, error);
            if (pendingChromium === candidate) pendingChromium = null;
          });
          candidate.unref();
        } catch (error) {
          console.warn(` 🎮 [kiosk] [browser-launch] [failed] browser=${browser}`, error);
          continue;
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
        let accepted: boolean;
        if (process.platform === "darwin") {
          // open -W stays alive for this new app instance. Readiness still comes
          // from the visible page, never from open's exit status.
          const visible = Boolean(candidate.pid) && await waitForKioskReady();
          ({ accepted, browserPid: macBrowserPid } = acceptVisibleMacKiosk(visible, runningProcessTable(), browser, browserArgs));
          if (!accepted) {
            await terminateProcessTargets([macBrowserPid, candidate.pid].filter((pid): pid is number => Boolean(pid)), processTargetOps);
            macBrowserPid = undefined;
          } else {
            console.log(` 🎮 [kiosk] [macos-launch] [launchservices] browserPid=${macBrowserPid}`);
            await bringKioskToFront(macBrowserPid);
          }
        } else {
          accepted = await acceptOrStopKioskCandidate(
            candidate.pid, waitForKioskReady,
            async (target) => { await terminateProcessTargets([target], processTargetOps); },
          );
        }
        if (accepted) {
          chromium = candidate;
          pendingChromium = null;
          console.log(` 🎮 [kiosk] [kiosk-visible] [confirmed] port=${PORT}`);
          console.log(`  🖥️  Chromium kiosk launched → http://localhost:${PORT}\n`);
          break;
        }
        if (pendingChromium === candidate) pendingChromium = null;
      }

      if (!chromium?.pid) {
        throw new Error("visible_kiosk_not_confirmed");
      }
      const visibleBrowser = chromium;
      visibleBrowser.once("exit", (code, signal) => {
        if (shuttingDown) return;
        const exit = `browser-exit:${signal ?? code ?? "unknown"}`;
        browserExitTimes.push(Date.now());
        if (kioskBrowserExitAction(browserExitTimes) === "shutdown") {
          console.warn(` 🎮 [kiosk] [browser-exit] [shutting-down] ${exit} closes=${browserExitTimes.length} reason=closed-twice-within-a-minute-or-reopen-guard`);
          return void shutdown(exit, code ?? 1);
        }
        console.warn(` 🎮 [kiosk] [browser-exit] [reopening] ${exit} reopen=${browserExitTimes.length}`);
        openVisibleBrowser().catch(async (error) => {
          console.error(" 🎮 [kiosk] [browser-reopen] [failed]", error);
          await shutdown("browser-reopen-failed", 1);
        });
      });
      if (process.platform === "darwin" && macBrowserPid) watchMacKioskWindow(macBrowserPid, visibleBrowser);
    };
    // A closed window on macOS leaves Chrome running windowless; close that Chrome so the exit rule above
    // reopens the kiosk (or shuts Sunny down on a second close within a minute, as a grown-up stopping it).
    const watchMacKioskWindow = (browserPid: number, browser: ChildProcess) => {
      let emptyChecks = 0;
      let counting = false;
      const timer = setInterval(() => {
        if (shuttingDown || browser.exitCode !== null || browser.signalCode !== null) return void clearInterval(timer);
        if (counting) return;
        counting = true;
        countMacWindows(browserPid).then(async (windows) => {
          emptyChecks = nextEmptyWindowChecks(emptyChecks, windows);
          if (kioskWindowWatchAction(emptyChecks) === "wait") return;
          clearInterval(timer);
          console.warn(` 🎮 [kiosk] [window-closed] [detected] browserPid=${browserPid} closing windowless Chrome so the kiosk reopens`);
          await terminateProcessTargets([browserPid], processTargetOps);
        }).catch((error) => {
          console.error(" 🎮 [kiosk] [window-closed] [close-failed]", error);
        }).finally(() => { counting = false; });
      }, 5000);
      timer.unref();
    };
    await openVisibleBrowser();
    // One watchdog for the whole run: it reads the debug port, so it keeps working across kiosk reopens.
    watchKioskForeignTabs(process.env, PORT, () => shuttingDown);
    // A pretend child walks the doors and starts a lesson before the girls do (2026-12-30). In the background; the kiosk never waits for it.
    startPretendChild({ root, env: process.env });
  } catch (error) {
    console.error(" 🎮 [kiosk] [startup] [failed]", error);
    await shutdown("startup-failed", 1);
  }
}

void main().catch((error) => {
  console.error(" 🎮 [kiosk] [startup] [failed]", error);
  process.exitCode = 1;
});
