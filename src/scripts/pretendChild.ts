import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Browser, Page } from "playwright";

/**
 * The pretend child (owner, 2026-12-30): a plain robot, no AI, that opens the doors and starts a lesson on the kiosk
 * itself before the girls do, and says what broke. It uses the kiosk's own Chrome with the kiosk's own drawing setting,
 * the web app the kiosk serves, and the tutor's real routes and lesson page. The child, her chart, her boards and the
 * voice line are invented (fixtures/wayBackLab.ts). No key, no real record and no microphone is within its reach.
 */
export const KIOSK_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export type WalkStep = { name: string; ok: boolean; reason?: string };
export type WalkResult = { at: string; outcome: "passed" | "failed" | "could-not-run"; hallway: "3d" | "flat" | "unknown"; seconds: number; steps: WalkStep[]; /** Why it could not run. */ reason?: string; /** The last page lines when something broke. */ lines?: string[] };

const TEMP = "sunny-pretend-", CHILD = "Moss", SUBJECTS = ["math", "spelling", "reading"] as const;
const SCREEN_MS = 12_000, LESSON_MS = 25_000, WALK_MS = 100_000, POLL_MS = 200;
/** A drawn 1280x720 screen is hundreds of kilobytes; one flat colour is under ten. */
const BLANK_BYTES = 12_000;

/** The one setting that decides whether Chrome draws in 3D. Nothing else of the kiosk's profile is read out or kept. */
export function drawingSettings(localStateFile: string): Record<string, unknown> {
  if (!fs.existsSync(localStateFile)) throw new Error(`kiosk_chrome_profile_missing:${localStateFile}`);
  const { hardware_acceleration_mode } = JSON.parse(fs.readFileSync(localStateFile, "utf8")) as Record<string, unknown>;
  return hardware_acceleration_mode === undefined ? {} : { hardware_acceleration_mode };
}

/** Everything but where programs and temp files are goes, so the stand-in server has no key and no way to a real record. */
export function scrubEnv(env: NodeJS.ProcessEnv, home: string): void {
  for (const name of Object.keys(env)) if (!["PATH", "TMPDIR"].includes(name)) delete env[name];
  Object.assign(env, { HOME: home, DOTENV_CONFIG_PATH: "/dev/null", SUNNY_CONTEXT_ROOT: path.join(home, "src/context") });
}

export function summaryLine(result: WalkResult): string {
  const broke = result.reason ?? result.steps.filter((step) => !step.ok).map((step) => `${step.name}: ${step.reason}`).join("; ");
  return ` 🎮 [pretend-child] [walk] [${result.outcome}] steps=${result.steps.filter((step) => step.ok).length}/${result.steps.length} hallway=${result.hallway} seconds=${result.seconds}${broke ? ` broke=${broke}` : ""}`;
}

/** One small file, written whole and replaced each time (storagePolicy.ts "kiosk-labs" clears an old one). */
export function writeResult(file: string, result: WalkResult): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(result, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
}

/** Stops the Chrome of one walk, with its helpers, and removes its folder. The folder's name is unique, so nothing else can match. */
function clearWalk(dir: string): void {
  try { execFileSync("/usr/bin/pkill", ["-KILL", "-f", `user-data-dir=${dir}`]); }
  catch (error) { if ((error as { status?: number }).status !== 1) console.error(" 🎮 [pretend-child] [cleanup] [chrome-not-stopped]", error); } // 1 = none was running
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
/** A walk that was killed outright could not clean up; the next one does. A walk never lasts ten minutes. */
function clearOldWalks(): void {
  for (const name of fs.readdirSync(os.tmpdir()).filter((entry) => entry.startsWith(TEMP))) {
    const dir = path.join(os.tmpdir(), name);
    if (Date.now() - fs.statSync(dir).mtimeMs > 600_000) clearWalk(dir);
  }
}

/** Chrome started by hand, not by Playwright: Playwright adds --enable-unsafe-swiftshader, which draws 3D in software and hides the very fault. */
async function openKioskChrome(profile: string, settings: Record<string, unknown>): Promise<Browser> {
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, "Local State"), JSON.stringify(settings));
  let failed: Error | undefined;
  const chrome = spawn(KIOSK_CHROME, [
    "--headless=new", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--use-mock-keychain", "--autoplay-policy=no-user-gesture-required",
    "--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", // no sound in the room, and never the real microphone
    "--disable-sync", "--disable-background-networking", "--disable-component-update", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", // nothing leaves this Mac
    `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: "ignore" });
  chrome.once("error", (error) => { failed = error; });
  chrome.once("exit", (code) => { failed ??= new Error(`exit ${code}`); });
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !failed && !(fs.existsSync(portFile) && fs.readFileSync(portFile, "utf8").includes("\n")); i++) await sleep(100);
  if (failed || !fs.existsSync(portFile)) throw new Error(`chrome_did_not_start:${failed?.message ?? "no answer in 10 s"}`);
  const { chromium } = await import("playwright");
  return chromium.connectOverCDP(`http://127.0.0.1:${fs.readFileSync(portFile, "utf8").split("\n")[0]}`);
}

/** The lesson page loads three.js from a CDN. The same version from this Mac's own packages takes its place. */
async function serveLibrariesFromHere(page: Page): Promise<void> {
  await page.route("https://cdn.jsdelivr.net/npm/**", async (route) => {
    const [, name, version, file] = new URL(route.request().url()).pathname.match(/^\/npm\/((?:@[^/]+\/)?[^@/]+)@([^/]+)\/(.+)$/) ?? [];
    const home = path.join(process.cwd(), "web/node_modules", name ?? "?"), from = path.join(home, file ?? "?");
    const here = fs.existsSync(from) && (JSON.parse(fs.readFileSync(path.join(home, "package.json"), "utf8")) as { version: string }).version === version;
    if (!here) { console.error(` 🎮 [pretend-child] [library] [not-here] ${route.request().url()}`); return route.abort(); }
    return route.fulfill({ path: from, contentType: "text/javascript", headers: { "access-control-allow-origin": "*" } });
  });
}

type Beat = { type: string; calls?: number; waiting?: boolean; reason?: string };
type Input = { dist: string; chromeSettings: Record<string, unknown>; onStep?: (step: WalkStep) => void; /** Tests only: breaks her lesson page on purpose. */ changeLesson?: (html: string) => string };

/** One walk. It never throws: what could not be tried is "could-not-run", never "passed". */
export async function pretendChildWalk(input: Input): Promise<WalkResult> {
  const began = Date.now(), steps: WalkStep[] = [];
  const result = (outcome: WalkResult["outcome"], more: Partial<WalkResult> = {}): WalkResult => ({ at: new Date(began).toISOString(), outcome, hallway: "unknown", seconds: Math.round((Date.now() - began) / 1000), steps, ...more });
  let dir: string | undefined, lab: Awaited<ReturnType<typeof import("./fixtures/wayBackLab").openWayBackLab>> | undefined, timer: NodeJS.Timeout | undefined;
  let hallway: WalkResult["hallway"] = "unknown";
  const stop = () => { if (dir) clearWalk(dir); };
  process.once("exit", stop);
  try {
    if (!fs.existsSync(path.join(input.dist, "index.html"))) throw new Error(`no_built_app:${input.dist}`);
    clearOldWalks();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), TEMP));
    const browser = await openKioskChrome(path.join(dir, "chrome"), input.chromeSettings);
    const { openWayBackLab } = await import("./fixtures/wayBackLab");
    lab = await openWayBackLab({ dist: input.dist, browser, draws3D: true, subjects: SUBJECTS, realTutorDoors: { contextRoot: path.join(dir, "src/context"), changeLesson: input.changeLesson } });
    const { errors, logs, url } = lab, page = await lab.newPage({ reducedMotion: false });
    await serveLibrariesFromHere(page);
    await page.addInitScript("addEventListener('message', (e) => { if (String(e.data && e.data.type).startsWith('bonus_')) (window.__beats ||= []).push(e.data); })");
    const button = (name: string | RegExp) => page.getByRole("button", { name });
    const seen = (text: string, from = 0) => logs.slice(from).some((line) => line.includes(text));
    /** Waits for `done`, for at most `ms`. */
    const until = async (done: () => boolean | Promise<boolean>, ms: number, stuck: string) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(POLL_MS)) {
        if (await done()) return;
      }
      throw new Error(`${stuck} (waited ${ms / 1000} s)`);
    };
    const notBlank = async () => { if ((await page.screenshot()).length < BLANK_BYTES) throw new Error("the screen is blank"); };
    const toHallway = async () => {
      const from = logs.length;
      await page.goto(`${url}?sunnyKioskToken=pretend`);
      await button(new RegExp(CHILD)).click({ timeout: SCREEN_MS });
      await until(() => seen("[hallway] [shown]", from), SCREEN_MS, "her hallway never came");
    };
    const step = async (name: string, run: () => Promise<string | void>) => {
      errors.length = 0;
      const row: WalkStep = { name, ok: true };
      try { const note = await run(); if (note) row.reason = note; if (errors.length) throw new Error(`the page threw an error: ${errors[0]}`); }
      catch (error) { Object.assign(row, { ok: false, reason: (error instanceof Error ? error.message : String(error)).split("\n")[0]!.slice(0, 240) }); }
      steps.push(row); input.onStep?.(row);
    };

    const walk = async () => {
      await step("child picker", async () => { await page.goto(`${url}?sunnyKioskToken=pretend`); await button(new RegExp(CHILD)).waitFor({ timeout: SCREEN_MS }); await notBlank(); });
      await step("hallway", async () => {
        await toHallway();
        const drawn = (kind: string) => page.getByTestId(`subject-hallway-${kind}`).isVisible();
        await until(async () => ["[renderer] [3d]", "[fps-unknown]"].some((line) => seen(line)) || drawn("flat"), SCREEN_MS, "her hallway never finished drawing");
        hallway = await drawn("flat") ? "flat" : "3d";
        // Hidden and at low priority its speed says nothing, so 3D that was only measured slow (it steps down first) is not a fault.
        if (hallway === "flat" && !seen("[step-down]")) throw new Error("3D is missing: her hallway is flat pictures, because this Chrome cannot draw in 3D");
        if (hallway === "flat") return "3D works, but drew too slowly while hidden to stay on";
        await notBlank();
      });
      for (const domain of SUBJECTS) await step(`${domain} door`, async () => {
        if (!await button("tutor door").first().isVisible()) await toHallway();
        await until(() => button("who is playing").isVisible(), SCREEN_MS, "her hallway never settled");
        const from = logs.length;
        let hands = 0;
        await until(async () => {
          if (await page.getByTestId("subject-hallway-flat").isVisible()) { await button(`${domain} door`).first().click({ timeout: SCREEN_MS, force: true }); return true; }
          const doors = await doorsIn3D(page), at = doors[["facetime", ...SUBJECTS].indexOf(domain)];
          hands = doors.length;
          if (hands !== SUBJECTS.length + 1 || at === undefined) return false;
          await page.mouse.click(at, DOOR_Y);
          return true;
        }, SCREEN_MS, "her hallway never showed all its doors").catch((error: Error) => { throw new Error(`${error.message}: ${hands} of ${SUBJECTS.length + 1} could be tapped`); });
        await until(() => seen(`[subject-door] [board] [shown] child=${CHILD.toLowerCase()} domain=${domain}`, from), SCREEN_MS, "it was tapped and never opened on her map");
        await button(/Word stop/).waitFor({ timeout: SCREEN_MS });
        await notBlank();
        await button("back to my doors").click({ timeout: SCREEN_MS });
        await until(() => button("tutor door").first().isVisible(), SCREEN_MS, "the way back did not lead to her doors");
      });
      for (const [name, door] of [["math tutor lesson", "tutor door"], ["spelling tutor lesson", "spelling tutor door"]] as const) await step(name, async () => {
        await toHallway();
        const beats = () => page.evaluate("window.__beats || []") as Promise<Beat[]>;
        await page.getByRole("button", { name: door, exact: true }).click({ timeout: SCREEN_MS, force: true });
        await page.locator(".pr-go.show").click({ timeout: SCREEN_MS, force: true }); // it pulses, so it never counts as standing still
        // Playing = the page itself says a second step has begun, or that it is waiting for her answer. Loaded is not enough.
        await until(async () => {
          const all = await beats(), broken = all.find((beat) => beat.type === "bonus_broken");
          if (broken) throw new Error(`the lesson broke at its start: ${broken.reason}`);
          const playing = all.filter((beat) => beat.type === "bonus_progress" && Number(beat.calls) > 0);
          return playing.some((beat) => beat.waiting) || new Set(playing.map((beat) => beat.calls)).size > 1;
        }, LESSON_MS, "the lesson opened and never started playing");
        await notBlank();
        await button("Leave").click({ timeout: SCREEN_MS });
        await until(() => button("reading door").or(page.getByTestId("subject-hallway-3d")).first().isVisible(), SCREEN_MS, "the way out did not lead to her doors");
      });
    };
    await Promise.race([walk(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`the walk took longer than ${WALK_MS / 1000} s`)), WALK_MS); })]);
    const failed = steps.some((row) => !row.ok);
    return result(failed ? "failed" : "passed", { hallway, ...(failed ? { lines: logs.slice(-60) } : {}) });
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0]! : String(error);
    if (!steps.some((row) => !row.ok)) return result("could-not-run", { hallway, reason });
    return result("failed", { hallway, steps: [...steps, { name: "rest of the walk", ok: false, reason }] }); // what it had already found still counts
  } finally {
    clearTimeout(timer);
    await lab?.close().catch((error: unknown) => console.error(" 🎮 [pretend-child] [cleanup] [lab-not-closed]", error));
    stop();
    process.off("exit", stop);
  }
}

const DOOR_Y = 400;
/** The 3D doors are painted, not buttons, but the mouse turns into a hand over each. The middle of each, left to right: FaceTime, then her subjects. */
async function doorsIn3D(page: Page): Promise<number[]> {
  const spans: number[][] = [];
  for (let x = 20; x < 1270; x += 15) {
    await page.mouse.move(x, DOOR_Y);
    if (!await page.evaluate("document.querySelector('[data-testid=subject-hallway-3d] canvas')?.style.cursor === 'pointer'")) continue;
    if (spans.at(-1)?.at(-1) === x - 15) spans.at(-1)!.push(x); else spans.push([x]);
  }
  return spans.map((span) => span[Math.floor(span.length / 2)]!);
}

async function main(): Promise<void> {
  const home = process.env.HOME ?? os.homedir(), say = (line: string) => process.stdout.write(`${line}\n`);
  const profile = process.env.SUNNY_BROWSER_PROFILE_DIR?.trim() || path.join(home, ".sunny", "kiosk-browser-profile");
  os.setPriority(0, 15); // behind the kiosk; the Chrome it starts inherits it
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.once(signal, () => process.exit(1)); // runs the walk's own clean-up
  const away = fs.mkdtempSync(path.join(os.tmpdir(), `${TEMP}home-`));
  process.once("exit", () => fs.rmSync(away, { recursive: true, force: true }));
  scrubEnv(process.env, away);
  // The stand-in server's own lines would read like a real child's: only its errors are kept, under the robot's name.
  if (!process.argv.includes("--verbose")) {
    console.log = console.info = console.warn = () => {};
    console.error = (...said: unknown[]) => say(` 🎮 [pretend-child] [stand-in] ${said.map(String).join(" ").split("\n")[0]!.replace(/^ 🎮 /, "")}`);
  }
  let result: WalkResult;
  try {
    result = await pretendChildWalk({ dist: path.join(process.cwd(), "web/dist"), chromeSettings: drawingSettings(path.join(profile, "Local State")),
      onStep: (step) => say(` 🎮 [pretend-child] [${step.name}] [${step.ok ? "ok" : "failed"}]${step.reason ? ` ${step.reason}` : ""}`) });
  } catch (error) { result = { at: new Date().toISOString(), outcome: "could-not-run", hallway: "unknown", seconds: 0, steps: [], reason: error instanceof Error ? error.message : String(error) }; }
  writeResult(path.join(home, ".sunny", "pretend-child.json"), result);
  say(summaryLine(result));
  process.exit(result.outcome === "passed" ? 0 : 1);
}

if (require.main === module) void main().catch((error) => { console.error(" 🎮 [pretend-child] [walk] [could-not-run]", error); process.exit(1); });
