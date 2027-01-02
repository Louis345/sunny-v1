import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KIOSK_BROWSER_REOPEN_GUARD, KIOSK_DOUBLE_CLOSE_MS, kioskBrowserCommand, kioskBrowserExitAction, kioskMediaArgs, kioskWindowWatchAction, macKioskBrowserPid, nextEmptyWindowChecks, MAC_WINDOW_COUNT_JXA, parseMacWindowCount } from "./kioskBrowserLaunch";

const browser = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const args = ["--kiosk", "--user-data-dir=/tmp/sunny-profile", "--app=http://localhost:3001/?sunnyKioskToken=owned"];

describe("macOS kiosk microphone responsibility", () => {
  // Saori's real speech exposed TCC's denial: Chrome inherited hardened Node's
  // responsibility, which lacks audio-input entitlement. Mocked capture and
  // visible-kiosk checks never exercised the OS permission boundary.
  it("launches a new app through LaunchServices and waits for that app to exit", () => {
    expect(kioskBrowserCommand("darwin", browser, args)).toEqual({
      executable: "/usr/bin/open", args: ["-n", "-W", "-a", "/Applications/Google Chrome.app", "--args", ...args],
    });
  });
  it("routes the canonical kiosk launcher through the platform adapter", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/launch-kiosk.ts"), "utf8");
    expect(source).toContain("kioskBrowserCommand(process.platform, browser, browserArgs)");
    expect(source).toContain("command.executable, command.args");
    expect(source).toContain("acceptVisibleMacKiosk(visible, runningProcessTable(), browser, browserArgs)");
  });
  it("keeps direct browser launch on non-macOS hosts", () => {
    expect(kioskBrowserCommand("linux", "chromium", args)).toEqual({ executable: "chromium", args });
  });
  it("owns only the actual Chrome process for this profile and launch token", () => {
    const table = [
      `100 /usr/bin/open -n -W -a /Applications/Google Chrome.app --args ${args.join(" ")}`,
      `101 ${browser} ${args.join(" ")}`,
      `102 ${browser} ${args.join(" ").replace("Token=owned", "Token=other")}`,
      `103 ${browser} ${args.join(" ").replace("sunny-profile", "personal-profile")}`,
      `104 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper ${args.join(" ")}`,
    ].join("\n");
    expect(macKioskBrowserPid(table, browser, args)).toBe(101);
    expect(macKioskBrowserPid("100 /usr/bin/open --args " + args.join(" "), browser, args)).toBeUndefined();
    expect(() => macKioskBrowserPid(table + `\n105 ${browser} ${args.join(" ")}`, browser, args)).toThrow("ambiguous");
  });
  it("owns the minimizable Sunny window, which no longer uses --kiosk", () => {
    // Human-caught invariant: the family minimized Sunny on Saori and it bounced
    // straight back, because Chrome --kiosk pins the window full-screen on macOS.
    // The log showed one launch and no reopen, so only a person trying to
    // minimize could see it; the lab never minimized the window.
    const windowArgs = ["--start-maximized", "--user-data-dir=/tmp/sunny-profile", "--app=http://localhost:3001/?sunnyKioskToken=owned"];
    const table = `201 ${browser} ${windowArgs.join(" ")}`;
    expect(macKioskBrowserPid(table, browser, windowArgs)).toBe(201);
  });
});

// Saori 2026-10-18: the log said "[visible-identity] [confirmed]" and then the launcher
// shut the kiosk down with visible_kiosk_not_confirmed, because it could not match
// Chrome's pid in Saori's process list. The same launch matches on the dev Mac, so no
// test or log here could see it. The visible page is the proof; a pid only helps close
// Chrome at shutdown, and the kiosk profile folder can do that instead.
describe("a visible kiosk is never shut down over its pid", () => {
  const table = `101 ${browser} ${args.join(" ")}`;
  it("keeps a visible kiosk whose Chrome pid cannot be matched", async () => {
    const { acceptVisibleMacKiosk } = await import("./kioskBrowserLaunch") as any;
    expect(acceptVisibleMacKiosk(true, "", browser, args)).toEqual({ accepted: true, browserPid: undefined });
    expect(acceptVisibleMacKiosk(true, `${table}\n${table.replace("101", "102")}`, browser, args)).toEqual({ accepted: true, browserPid: undefined });
    expect(acceptVisibleMacKiosk(true, table, browser, args)).toEqual({ accepted: true, browserPid: 101 });
  });
  it("still rejects a page that never became visible, and names its Chrome to stop", async () => {
    const { acceptVisibleMacKiosk } = await import("./kioskBrowserLaunch") as any;
    expect(acceptVisibleMacKiosk(false, table, browser, args)).toEqual({ accepted: false, browserPid: 101 });
  });
  it("closes Chrome by its kiosk profile when the pid was never matched", async () => {
    const { macShutdownBrowserTargets } = await import("./kioskBrowserLaunch") as any;
    expect(macShutdownBrowserTargets(101, table, "/tmp/sunny-profile")).toEqual([101]);
    expect(macShutdownBrowserTargets(undefined, table, "/tmp/sunny-profile")).toEqual([101]);
  });
  it("is what the launcher uses", () => {
    const source = fs.readFileSync(path.join(__dirname, "launch-kiosk.ts"), "utf8");
    expect(source).toContain("acceptVisibleMacKiosk(");
    expect(source).toContain("macShutdownBrowserTargets(");
    expect(source).not.toContain("if (!macBrowserPid) accepted = false");
  });
});

describe("kiosk window closed during a session", () => {
  // Human-caught: on Nov 2 Ila's kiosk window quit twice (browser-exit:0) and Sunny
  // shut down with nobody told; Ila sat waiting for Elli. The lab only ever started
  // kiosks and never quit the browser mid-session, so this exit path was untested.
  it("reopens the window every time a child closes it, however many earlier closes there were", () => {
    // 2026-11-12 19:41: one close shut Sunny down because an earlier close (lost with the overwritten log) used the only reopen.
    const minute = 60_000;
    expect(kioskBrowserExitAction([0])).toBe("reopen");
    expect(kioskBrowserExitAction([0, 10 * minute])).toBe("reopen");
    expect(kioskBrowserExitAction([0, 10 * minute, 25 * minute])).toBe("reopen");
  });
  it("stops Sunny only when the window is closed twice within a minute (a grown-up stopping it)", () => {
    expect(kioskBrowserExitAction([0, 40_000])).toBe("shutdown");
    expect(kioskBrowserExitAction([0, KIOSK_DOUBLE_CLOSE_MS])).toBe("shutdown");
    expect(kioskBrowserExitAction([0, KIOSK_DOUBLE_CLOSE_MS + 1])).toBe("reopen");
  });
  it("has a counter guard: the reopen loop ends after the guard's number of reopens", () => {
    const spaced = (count: number) => Array.from({ length: count }, (_, index) => index * 10 * 60_000);
    expect(kioskBrowserExitAction(spaced(KIOSK_BROWSER_REOPEN_GUARD))).toBe("reopen");
    expect(kioskBrowserExitAction(spaced(KIOSK_BROWSER_REOPEN_GUARD + 1))).toBe("shutdown");
    expect(KIOSK_BROWSER_REOPEN_GUARD).toBeLessThanOrEqual(10);
  });
  it("routes the visible browser's exit through the reopen rule", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/launch-kiosk.ts"), "utf8");
    expect(source).toContain("kioskBrowserExitAction(browserExitTimes)");
    expect(source).toContain("[kiosk] [browser-exit] [reopening]");
    expect(source).toContain("[kiosk] [browser-exit] [shutting-down]");
  });
  it("copies the kiosk's own lifecycle lines into the dated server log that survives restarts", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/launch-kiosk.ts"), "utf8");
    expect(source).toMatch(/installServerLogFile\(\{ dir: path\.join\(root, "logs", "server"\) \}\)/);
  });
});

// 2026-11-09 owner: Melty's call tile drew nothing on Saori, and the browser's own errors never reach the kiosk log.
// An opt-in debugging port lets the operator read the kiosk console over SSH; it listens on this Mac only.
describe("kiosk debugging port", () => {
  it("adds a local-only debugging port only when SUNNY_KIOSK_DEBUG_PORT is a port number", async () => {
    const { kioskDebugArgs } = await import("./kioskBrowserLaunch");
    expect(kioskDebugArgs({ SUNNY_KIOSK_DEBUG_PORT: "9222" })).toEqual(["--remote-debugging-port=9222", "--remote-debugging-address=127.0.0.1"]);
    expect(kioskDebugArgs({})).toEqual([]);
    expect(kioskDebugArgs({ SUNNY_KIOSK_DEBUG_PORT: "0.0.0.0:9222" })).toEqual([]);
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/launch-kiosk.ts"), "utf8");
    expect(source).toContain("...kioskDebugArgs(process.env)");
  });
});

describe("macOS kiosk window watch (owner 2026-11-12: closed window left Chrome running windowless)", () => {
  it("closes the windowless Chrome only after two empty checks in a row", () => {
    let empty = 0;
    empty = nextEmptyWindowChecks(empty, 0);
    expect(kioskWindowWatchAction(empty)).toBe("wait");
    empty = nextEmptyWindowChecks(empty, 0);
    expect(kioskWindowWatchAction(empty)).toBe("close-browser");
  });
  it("a window coming back resets the count, and a failed count never counts as empty", () => {
    expect(nextEmptyWindowChecks(1, 1)).toBe(0);
    expect(nextEmptyWindowChecks(1, null)).toBe(1);
    expect(kioskWindowWatchAction(nextEmptyWindowChecks(0, null))).toBe("wait");
  });
});

// Owner 2026-11-05: twice on Saori the kiosk was running but hidden behind other windows until a restart.
// The page handshake proves the page loaded, not that it is in front, so no log or lab check could see it.
describe("macOS kiosk comes to the front", () => {
  it("activates exactly the kiosk's Chrome by its pid, without a permission prompt", async () => {
    const { kioskBringToFrontCommand } = await import("./kioskBrowserLaunch") as any;
    const command = kioskBringToFrontCommand("darwin", 4242);
    expect(command.executable).toBe("/usr/bin/osascript");
    expect(command.args.slice(0, 2)).toEqual(["-l", "JavaScript"]);
    expect(command.args.at(-1)).toBe("4242");
    expect(command.args.join(" ")).toContain("runningApplicationWithProcessIdentifier");
    expect(command.args.join(" ")).toContain("activateWithOptions");
  });
  it("does nothing off macOS or without a matched pid", async () => {
    const { kioskBringToFrontCommand } = await import("./kioskBrowserLaunch") as any;
    expect(kioskBringToFrontCommand("linux", 4242)).toBeNull();
    expect(kioskBringToFrontCommand("darwin", undefined)).toBeNull();
  });
  it("is run by the launcher after every accepted macOS kiosk, and logged", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/launch-kiosk.ts"), "utf8");
    expect(source).toContain("bringKioskToFront(macBrowserPid)");
    expect(fs.readFileSync(path.join(process.cwd(), "src/scripts/kioskBrowserLaunch.ts"), "utf8")).toContain("[kiosk] [bring-to-front]");
  });
});

describe("kiosk shows only Sunny (2026-11-28: a child opened poki.com in a new tab while Sunny hid behind it)", () => {
  // Why the human caught it: the owner saw an ad-filled game site on the kiosk. Logs could not: nothing
  // watched which pages the kiosk browser held. The lab missed it: tests only ever loaded Sunny's own page.
  const sunny = { id: "sunny", type: "page", url: "http://localhost:3001/?sunnyKioskToken=t" };
  const targets = [
    sunny,
    { id: "poki", type: "page", url: "https://poki.com/en/g/subway-surfers?utm=kid" },
    { id: "preview", type: "page", url: "http://127.0.0.1:3001/?homeworkPreview=1&childId=ila" },
    { id: "frame", type: "iframe", url: "https://ads.example.com/frame" },
    { id: "worker", type: "service_worker", url: "https://poki.com/sw.js" },
    { id: "devtools", type: "page", url: "devtools://devtools/bundled/inspector.html" },
    { id: "internal", type: "page", url: "chrome://newtab/" },
    { id: "other-port", type: "page", url: "http://localhost:5173/" },
  ];
  it("closes foreign pages, keeps every same-origin Sunny page, ignores frames, workers and browser internals", async () => {
    const { kioskForeignTabPlan } = await import("./kioskBrowserLaunch");
    expect(kioskForeignTabPlan(targets, 3001)).toEqual({
      closeIds: ["poki", "other-port"],
      closeOrigins: ["https://poki.com", "http://localhost:5173"],
      sunnyId: "sunny",
    });
  });
  it("closes nothing when no Sunny page is present, so the watchdog never closes the kiosk window itself", async () => {
    const { kioskForeignTabPlan } = await import("./kioskBrowserLaunch");
    expect(kioskForeignTabPlan(targets.filter(t => !t.url.includes(":3001")), 3001)).toEqual({ closeIds: [], closeOrigins: [], sunnyId: undefined });
  });
  it("has a counter guard: one check closes at most the guard's number of tabs", async () => {
    const { kioskForeignTabPlan, KIOSK_FOREIGN_TAB_CLOSE_GUARD } = await import("./kioskBrowserLaunch");
    const many = Array.from({ length: 25 }, (_, i) => ({ id: `ad${i}`, type: "page", url: `https://ad${i}.example.com/` }));
    expect(kioskForeignTabPlan([sunny, ...many], 3001).closeIds).toHaveLength(KIOSK_FOREIGN_TAB_CLOSE_GUARD);
  });
  it("closes the planned tabs over the debug port and degrades quietly when the port is down", async () => {
    const { closeKioskForeignTabs } = await import("./kioskBrowserLaunch");
    const calls: string[] = [];
    const fetchOk = (async (url: string) => {
      calls.push(url);
      return { ok: true, json: async () => targets } as Response;
    }) as unknown as typeof fetch;
    expect(await closeKioskForeignTabs("9222", 3001, fetchOk)).toBe(2);
    expect(calls).toEqual([
      "http://127.0.0.1:9222/json/list",
      "http://127.0.0.1:9222/json/close/poki",
      "http://127.0.0.1:9222/json/close/other-port",
    ]);
    const fetchDown = (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
    expect(await closeKioskForeignTabs("9222", 3001, fetchDown)).toBe(0);
  });
  it("is run by the launcher and logs only the origin", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "src/scripts/launch-kiosk.ts"), "utf8");
    expect(source).toContain("watchKioskForeignTabs(");
    const helper = fs.readFileSync(path.join(process.cwd(), "src/scripts/kioskBrowserLaunch.ts"), "utf8");
    expect(helper).toContain("[kiosk] [foreign-tab] [closed] origin=${");
  });
});

// Owner 2026-12-02 ("when Saori minimizes Sunny it keeps maximizing"; "it should always stay minimized"): the watcher
// asked macOS for on-screen windows only, so a minimized kiosk counted as closed, reopened full screen, and a second
// minimize quit Sunny. The log showed window-closed then reopen 10 s apart; the lab never minimized the kiosk.
describe("a minimized kiosk is not a closed kiosk", () => {
  it("counts minimized windows as open, so Sunny stays minimized", () => {
    expect(parseMacWindowCount(JSON.stringify({ onScreen: 0, offScreen: 1 }))).toBe(1);
    expect(parseMacWindowCount(JSON.stringify({ onScreen: 1, offScreen: 0 }))).toBe(1);
    expect(parseMacWindowCount(JSON.stringify({ onScreen: 0, offScreen: 0 }))).toBe(0);
    expect(parseMacWindowCount("nonsense")).toBeNull();
    expect(nextEmptyWindowChecks(1, parseMacWindowCount(JSON.stringify({ onScreen: 0, offScreen: 1 })))).toBe(0);
  });
  // Owner 2027-01-01 ("when we minimize it, it pops back up"): with Sunny minimized, a page opened in the kiosk's Chrome was closed
  // and Sunny was then "activated", which un-minimizes it. The log did show it ([foreign-tab] [closed], then [sunny-activated]) but
  // read as success. The lab missed it because it only checked that the call was made, never what it did to a minimized window.
  it("closing another page never touches Sunny's own window", async () => {
    const { closeKioskForeignTabs } = await import("./kioskBrowserLaunch");
    const calls: string[] = [];
    const pages = [{ id: "sunny", type: "page", url: "http://localhost:3001/" }, { id: "tv", type: "page", url: "https://tv.example.com/" }];
    await closeKioskForeignTabs("9222", 3001, (async (url: string) => { calls.push(url); return { ok: true, json: async () => pages } as Response; }) as unknown as typeof fetch);
    expect(calls.filter((url) => url.includes("/close/"))).toHaveLength(1);
    expect(calls.filter((url) => url.includes("/activate/") || url.includes("sunny"))).toEqual([]);
  });
  it("asks macOS for every window, not on-screen windows only", () => {
    expect(MAC_WINDOW_COUNT_JXA).toContain("CGWindowListCopyWindowInfo(0 | 16, 0)");
  });
});

// Owner, 2027-01-02: a yellow bar on the kiosk said Chrome was using an unsupported flag. Why the human caught it: it
// sits on top of every screen. Why logs missed it: Chrome writes nothing about it. Why the lab missed it: no test looked
// at the kiosk's own window. The flag only let Sunny use the microphone and camera unasked; her profile now says so.
describe("Sunny hears and sees without Chrome's warning bar", () => {
  const ALLOWED = { "http://localhost:3001,*": { setting: 1 } };
  const inProfile = (text: string | null) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sunny-kiosk-media-")), file = path.join(dir, "Default/Preferences");
    if (text !== null) { fs.mkdirSync(path.dirname(file)); fs.writeFileSync(file, text); }
    return { dir, file, read: () => JSON.parse(fs.readFileSync(file, "utf8")) };
  };
  it("a new profile starts with the microphone and camera allowed for Sunny's page only, and no flag", () => {
    const profile = inProfile(null);
    expect(kioskMediaArgs(profile.dir, 3001)).toEqual([]);
    expect(profile.read().profile.content_settings.exceptions).toEqual({ media_stream_mic: ALLOWED, media_stream_camera: ALLOWED });
  });
  it("keeps everything else the profile holds, and a yes already there is left alone", () => {
    const other = { "https://other.example,*": { setting: 2 } };
    const profile = inProfile(JSON.stringify({ browser: { zoom: 1 }, profile: { name: "x", content_settings: { exceptions: { media_stream_mic: other, sound: other } } } }));
    expect(kioskMediaArgs(profile.dir, 3001)).toEqual([]);
    const saved = profile.read();
    expect(saved.browser).toEqual({ zoom: 1 }); expect(saved.profile.name).toBe("x");
    expect(saved.profile.content_settings.exceptions).toEqual({ media_stream_mic: { ...other, ...ALLOWED }, media_stream_camera: ALLOWED, sound: other });
    const before = fs.statSync(profile.file).mtimeMs;
    expect(kioskMediaArgs(profile.dir, 3001)).toEqual([]);
    expect(fs.statSync(profile.file).mtimeMs).toBe(before);
  });
  it("a profile it cannot read is not touched, and the flag comes back: a bar is better than a deaf companion", () => {
    const profile = inProfile("{ half a file");
    expect(kioskMediaArgs(profile.dir, 3001)).toEqual(["--use-fake-ui-for-media-stream"]);
    expect(fs.readFileSync(profile.file, "utf8")).toBe("{ half a file");
  });
  it("the kiosk starts with these and never with the flag written in", () => {
    const launcher = fs.readFileSync("src/scripts/launch-kiosk.ts", "utf8");
    expect(launcher).toContain("...kioskMediaArgs(BROWSER_PROFILE_DIR, PORT)");
    expect(launcher).not.toContain("--use-fake-ui-for-media-stream");
  });
});
