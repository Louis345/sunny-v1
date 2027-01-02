import fs from "node:fs";
import path from "node:path";
import { execFile } from "child_process";
import { findStaleSunnyKioskPids } from "../server/certificationRuntime";

/** LaunchServices makes Chrome the responsible application for macOS TCC.
 * Directly spawning its executable inherits hardened Node's responsibility,
 * which cannot request microphone consent without an audio-input entitlement.
 */
export function kioskBrowserCommand(platform: string, browser: string, args: string[]): { executable: string; args: string[] } {
  if (platform !== "darwin") return { executable: browser, args };
  const suffix = "/Contents/MacOS/Google Chrome";
  if (!browser.endsWith(suffix)) throw new Error("mac_kiosk_requires_chrome_app");
  return { executable: "/usr/bin/open", args: ["-n", "-W", "-a", browser.slice(0, -suffix.length), "--args", ...args] };
}

/** open's PID is a waiter, not the browser. Match both profile and fresh token
 * before managing Chrome; never signal a LaunchServices process group.
 */
export function macKioskBrowserPid(table: string, browser: string, args: string[]): number | undefined {
  const identity = args.filter(arg => arg.startsWith("--user-data-dir=") || arg.startsWith("--app="));
  if (identity.length !== 2) throw new Error("mac_kiosk_identity_required");
  const matches = table.split("\n").flatMap(line => {
    const row = line.match(/^\s*(\d+)\s+(.+)$/);
    if (!row || !row[2].startsWith(browser + " ")) return [];
    const commandArgs = row[2].slice(browser.length + 1).split(/\s+/);
    return identity.every(arg => commandArgs.includes(arg)) ? [Number(row[1])] : [];
  });
  if (matches.length > 1) throw new Error("mac_kiosk_identity_ambiguous");
  return matches[0];
}

/** The visible page is the proof the kiosk works. A pid only helps close Chrome at
 * shutdown, so a pid that cannot be matched is logged and never closes a visible kiosk.
 */
export function acceptVisibleMacKiosk(visible: boolean, table: string, browser: string, args: string[]): { accepted: boolean; browserPid?: number } {
  let browserPid: number | undefined;
  try {
    browserPid = macKioskBrowserPid(table, browser, args);
  } catch (error) {
    console.warn(` 🎮 [kiosk] [macos-launch] [pid-unmatched] reason=${error instanceof Error ? error.message : String(error)}`);
  }
  if (visible && !browserPid) console.warn(" 🎮 [kiosk] [macos-launch] [pid-unmatched] visible=true continuing; shutdown closes Chrome by its kiosk profile");
  return { accepted: visible, browserPid };
}

/** A child closing the kiosk window must never end Sunny, so it always reopens. Two closes within a minute are a
 * grown-up deliberately stopping Sunny (2026-11-12: a lifetime limit of one reopen shut Sunny down on a close made
 * long after the first). Law 2 guard: the reopen loop ends after KIOSK_BROWSER_REOPEN_GUARD reopens.
 * `exitTimes` holds every browser exit this run, oldest first, including the one being decided.
 */
export const KIOSK_DOUBLE_CLOSE_MS = 60_000;
export const KIOSK_BROWSER_REOPEN_GUARD = 10;
export function kioskBrowserExitAction(exitTimes: number[]): "reopen" | "shutdown" {
  if (exitTimes.length > KIOSK_BROWSER_REOPEN_GUARD) return "shutdown";
  const [previous, latest] = exitTimes.slice(-2);
  return exitTimes.length >= 2 && latest - previous <= KIOSK_DOUBLE_CLOSE_MS ? "shutdown" : "reopen";
}

/** Owner 2026-11-12: on macOS, closing the kiosk window leaves Chrome running with no window, so the quit
 * rule above never fired and Ila's test morning had no Sunny on screen. Two empty checks in a row count as
 * the window closing; a failed count (null) never does, so a slow check can't close a working kiosk.
 */
export const KIOSK_EMPTY_WINDOW_CHECKS = 2;
export function kioskWindowWatchAction(emptyChecksInARow: number): "wait" | "close-browser" {
  return emptyChecksInARow >= KIOSK_EMPTY_WINDOW_CHECKS ? "close-browser" : "wait";
}
export function nextEmptyWindowChecks(previous: number, windows: number | null): number {
  if (windows === null) return previous;
  return windows === 0 ? previous + 1 : 0;
}
// Every window the kiosk's Chrome has, minimized included (owner 2026-12-02: "it should always stay minimized").
// On-screen-only counting (option 1) saw a minimized kiosk as closed, reopened it full screen, and quit on a second minimize.
export const MAC_WINDOW_COUNT_JXA = `ObjC.import("CoreGraphics");
function run(argv) { const pid = parseInt(argv[0]); let onScreen = 0, offScreen = 0;
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(0 | 16, 0)));
  for (const w of list) if (w.kCGWindowOwnerPID === pid && w.kCGWindowLayer === 0 && w.kCGWindowBounds.Height > 200) { if (w.kCGWindowIsOnscreen) onScreen++; else offScreen++; }
  return JSON.stringify({ onScreen: onScreen, offScreen: offScreen }); }`;
/** Open windows, on screen or minimized; null when the answer can't be read. */
export function parseMacWindowCount(stdout: string): number | null {
  try {
    const counts = JSON.parse(stdout.trim()) as { onScreen?: unknown; offScreen?: unknown };
    return typeof counts.onScreen === "number" && typeof counts.offScreen === "number" ? counts.onScreen + counts.offScreen : null;
  } catch { return null; }
}
/** Counts a process's real windows, minimized included (no permission prompt needed); null when the count fails. */
export function countMacWindows(pid: number): Promise<number | null> {
  return new Promise((resolve) => {
    execFile("/usr/bin/osascript", ["-l", "JavaScript", "-e", MAC_WINDOW_COUNT_JXA, String(pid)], { timeout: 4000 }, (error, stdout) => {
      if (error) {
        console.warn(` 🎮 [kiosk] [window-count] [failed] pid=${pid} ${error.message}`);
        return resolve(null);
      }
      resolve(parseMacWindowCount(stdout));
    });
  });
}

/** Owner 2026-11-05: the kiosk could load behind other windows. Activate the kiosk's own Chrome by pid
 * (NSRunningApplication needs no Automation permission and never picks a personal Chrome instance).
 */
const MAC_ACTIVATE_JXA = `ObjC.import("AppKit");
function run(argv) { const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(parseInt(argv[0]));
  if (!app || app.isNil()) return "false";
  return String(app.activateWithOptions(3)); }`;
export function kioskBringToFrontCommand(platform: string, pid: number | undefined): { executable: string; args: string[] } | null {
  if (platform !== "darwin" || !pid) return null;
  return { executable: "/usr/bin/osascript", args: ["-l", "JavaScript", "-e", MAC_ACTIVATE_JXA, String(pid)] };
}
export function bringKioskToFront(pid: number | undefined): Promise<void> {
  const command = kioskBringToFrontCommand(process.platform, pid);
  if (!command) {
    console.warn(` 🎮 [kiosk] [bring-to-front] [skipped] platform=${process.platform} browserPid=${pid ?? "unmatched"}`);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    execFile(command.executable, command.args, { timeout: 4000 }, (error, stdout) => {
      if (error) console.warn(` 🎮 [kiosk] [bring-to-front] [failed] browserPid=${pid} ${error.message}`);
      else console.log(` 🎮 [kiosk] [bring-to-front] [${stdout.trim() === "true" ? "activated" : "not-activated"}] browserPid=${pid}`);
      resolve();
    });
  });
}

export function macShutdownBrowserTargets(browserPid: number | undefined, table: string, profileDir: string): number[] {
  return browserPid ? [browserPid] : findStaleSunnyKioskPids(table, profileDir);
}

/** The kiosk browser cache stays bounded on any machine (BUGS.md S39): 500 MB. */
export const KIOSK_DISK_CACHE_ARG = "--disk-cache-size=524288000";

/** Owner 2027-01-02: Chrome showed its "unsupported command-line flag" bar over every screen, because of the flag that
 * lets Sunny use the microphone and camera unasked. The kiosk's own profile now says yes for Sunny's page instead.
 * Call it while the kiosk's Chrome is closed (Chrome writes this file when it quits). If the profile cannot be read or
 * saved, the flag comes back: a bar is better than a companion who cannot hear.
 */
const MEDIA_FLAG = "--use-fake-ui-for-media-stream";
export function kioskMediaArgs(profileDir: string, sunnyPort: number): string[] {
  const file = path.join(profileDir, "Default", "Preferences"), page = `http://localhost:${sunnyPort},*`;
  try {
    const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    const exceptions = ((saved.profile ??= {}).content_settings ??= {}).exceptions ??= {};
    const missing = ["media_stream_mic", "media_stream_camera"].filter((kind) => exceptions[kind]?.[page]?.setting !== 1);
    for (const kind of missing) exceptions[kind] = { ...exceptions[kind], [page]: { ...exceptions[kind]?.[page], setting: 1 } };
    if (missing.length) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.sunny`, JSON.stringify(saved), { mode: 0o600 });
      fs.renameSync(`${file}.sunny`, file);
    }
    console.log(` 🎮 [kiosk] [microphone-camera] [${missing.length ? "allowed" : "already-allowed"}] page=http://localhost:${sunnyPort}`);
    return [];
  } catch (error) {
    console.warn(` 🎮 [kiosk] [microphone-camera] [profile-failed] using the flag, so Chrome shows its bar: ${error instanceof Error ? error.message : String(error)}`);
    return [MEDIA_FLAG];
  }
}

/** Opt-in console access for the operator (owner 2026-11-09): a debugging port on this Mac only, never the network. */
export function kioskDebugArgs(env: Partial<Record<string, string | undefined>>): string[] {
  const port = env.SUNNY_KIOSK_DEBUG_PORT?.trim();
  if (!port || !/^\d{2,5}$/.test(port)) return [];
  console.log(` 🎮 [kiosk] [debug-port] [enabled] port=${port} address=127.0.0.1`);
  return [`--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1"];
}

/** Owner 2026-11-28: a child opened poki.com in a new kiosk tab while Sunny hid behind it. The kiosk shows only
 * Sunny: every top-level page off Sunny's own origin is closed. Frames, workers and browser internals are
 * ignored. With no Sunny page present nothing is closed, so the watchdog never closes the kiosk window itself.
 * Law 2 guard: one check closes at most KIOSK_FOREIGN_TAB_CLOSE_GUARD tabs.
 */
export const KIOSK_FOREIGN_TAB_CLOSE_GUARD = 10;
export const KIOSK_FOREIGN_TAB_POLL_MS = 3000;
type DebugTarget = { id?: unknown; type?: unknown; url?: unknown };
export function kioskForeignTabPlan(targets: DebugTarget[], sunnyPort: number): { closeIds: string[]; closeOrigins: string[]; sunnyId: string | undefined } {
  const pages = targets.flatMap((target) => {
    if (target.type !== "page" || typeof target.id !== "string" || typeof target.url !== "string") return [];
    let url: URL;
    try { url = new URL(target.url); } catch { return []; }
    if (url.protocol !== "http:" && url.protocol !== "https:") return [];
    const sunny = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.port === String(sunnyPort);
    return [{ id: target.id, origin: url.origin, sunny }];
  });
  const sunnyId = pages.find((page) => page.sunny)?.id;
  const foreign = sunnyId ? pages.filter((page) => !page.sunny).slice(0, KIOSK_FOREIGN_TAB_CLOSE_GUARD) : [];
  return { closeIds: foreign.map((page) => page.id), closeOrigins: foreign.map((page) => page.origin), sunnyId };
}

/** One watchdog check over the local debug port. Returns how many tabs were closed; an unreachable port is 0.
 * It never activates Sunny: that un-minimizes a window the family put away (owner 2027-01-01). */
export async function closeKioskForeignTabs(debugPort: string, sunnyPort: number, fetchImpl: typeof fetch = fetch): Promise<number> {
  const base = `http://127.0.0.1:${debugPort}/json`;
  let targets: DebugTarget[];
  try {
    const response = await fetchImpl(`${base}/list`, { signal: AbortSignal.timeout(2000) });
    if (!response.ok) return 0;
    const body: unknown = await response.json();
    targets = Array.isArray(body) ? body : [];
  } catch {
    return 0;
  }
  const plan = kioskForeignTabPlan(targets, sunnyPort);
  let closed = 0;
  for (const [index, id] of plan.closeIds.entries()) {
    try {
      const response = await fetchImpl(`${base}/close/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(2000) });
      if (!response.ok) throw new Error(`status_${response.status}`);
      closed++;
      console.warn(` 🎮 [kiosk] [foreign-tab] [closed] origin=${plan.closeOrigins[index]}`);
    } catch (error) {
      console.warn(` 🎮 [kiosk] [foreign-tab] [close-failed] origin=${plan.closeOrigins[index]} ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return closed;
}

/** Polls every KIOSK_FOREIGN_TAB_POLL_MS while the kiosk runs; needs SUNNY_KIOSK_DEBUG_PORT, otherwise logs and skips. */
export function watchKioskForeignTabs(env: Partial<Record<string, string | undefined>>, sunnyPort: number, isStopped: () => boolean): void {
  const debugPort = env.SUNNY_KIOSK_DEBUG_PORT?.trim();
  if (!debugPort || !/^\d{2,5}$/.test(debugPort)) {
    console.warn(" 🎮 [kiosk] [foreign-tab] [watch-skipped] reason=no-debug-port");
    return;
  }
  console.log(` 🎮 [kiosk] [foreign-tab] [watching] everyMs=${KIOSK_FOREIGN_TAB_POLL_MS}`);
  let checking = false;
  const timer = setInterval(() => {
    if (isStopped()) return void clearInterval(timer);
    if (checking) return;
    checking = true;
    closeKioskForeignTabs(debugPort, sunnyPort)
      .catch((error) => console.error(" 🎮 [kiosk] [foreign-tab] [check-failed]", error))
      .finally(() => { checking = false; });
  }, KIOSK_FOREIGN_TAB_POLL_MS);
  timer.unref();
}

/** 3D off is the owner's choice, for mirroring the screen (2027-01-01), so a start may only ask. "No" is the default and the answer when nobody is there. */
export const kioskGraphicsQuestion = { seconds: 20, script: `display dialog "3D is off on this screen. The characters and games need it.

Keep it off if you are mirroring the screen." with title "Sunny" buttons {"Keep it off", "Turn on 3D"} default button "Keep it off" giving up after 20` };
function askForKioskGraphics(): Promise<boolean> {
  return new Promise((resolve, reject) => {
    execFile("/usr/bin/osascript", ["-e", "activate", "-e", kioskGraphicsQuestion.script], { timeout: (kioskGraphicsQuestion.seconds + 5) * 1000 }, (error, stdout) => error ? reject(error) : resolve(stdout.includes("button returned:Turn on 3D")));
  });
}
/** Call it once a start, while that Chrome is closed: Chrome keeps the setting in its profile and writes the file when it quits. */
export async function offerKioskGraphics(profileDir: string, ask: () => Promise<boolean> = askForKioskGraphics): Promise<"already-on" | "switched-on" | "kept-off"> {
  const file = path.join(profileDir, "Local State");
  if (!fs.existsSync(file)) return "already-on"; // a new profile starts with it on
  try {
    const state = JSON.parse(fs.readFileSync(file, "utf8")) as { hardware_acceleration_mode?: { enabled?: boolean } };
    if (state.hardware_acceleration_mode?.enabled !== false) return "already-on";
    console.log(" 🎮 [kiosk] [graphics] [asking] 3D is off");
    if (!await ask()) { console.log(" 🎮 [kiosk] [graphics] [kept-off] answered no, or nobody answered"); return "kept-off"; }
    fs.writeFileSync(`${file}.sunny`, JSON.stringify({ ...state, hardware_acceleration_mode: { ...state.hardware_acceleration_mode, enabled: true } }), { mode: 0o600 });
    fs.renameSync(`${file}.sunny`, file);
    console.log(" 🎮 [kiosk] [graphics] [switched-on] somebody said yes");
    return "switched-on";
  } catch (error) {
    console.error(" 🎮 [kiosk] [graphics] [kept-off] could not ask or change it", error);
    return "kept-off";
  }
}
