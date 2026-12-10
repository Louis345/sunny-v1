import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium } from "playwright";

/**
 * SES-1209-09 (human-caught on the kiosk, 2026-12-09): the board's earned call ticket opened the Neon FaceTime picker,
 * which had only previous, next and call controls. The kiosk window has no back button, so a child was stuck until a
 * grown-up pressed Back remotely.
 * Why the human caught it: she was looking at the screen and had no way out.
 * Why logs missed it: every line was a correct state change (ticket opened, picker mounted); nothing logs "no exit".
 * Why the lab missed it: picker tests check layout and the call moment; none asked how a child leaves the page.
 */
type BoardReturnModule = {
  boardReturnUrl: (search: string, callSource: string) => string | null;
  returnToBoard: (source: "button" | "hangup", url: string, assign?: (url: string) => void) => void;
  BoardHomeButton: (props: { url: string; onBeforeLeave?: () => void }) => ReactElement;
};
const modulePath = "../components/BoardHomeButton";
const load = () => import(/* @vite-ignore */ modulePath).catch(() => null) as Promise<BoardReturnModule | null>;
const here = dirname(fileURLToPath(import.meta.url));
const showroomSrc = readFileSync(join(here, "../components/CompanionShowroom.tsx"), "utf8");
const appSrc = readFileSync(join(here, "../App.tsx"), "utf8");
const clockSrc = readFileSync(join(here, "../components/CallClock.tsx"), "utf8");

describe("a child can always get from FaceTime back to her board", () => {
  it("knows the way back when the page was opened from the board, with the kiosk token intact", async () => {
    const mod = await load();
    expect(mod).not.toBeNull();
    const search = "?child=lab-child&callSource=game_reward&relationshipState=earned_reward&sunnyKioskToken=tok%201";
    expect(mod!.boardReturnUrl(search, "game_reward")).toBe("/?child=lab-child&sunnyKioskToken=tok+1");
    expect(mod!.boardReturnUrl("?child=lab-child&callSource=mystery_box", "mystery_box")).toBe("/?child=lab-child");
    expect(mod!.boardReturnUrl("?child=Lab-Child", "game_reward")).toBe("/?child=lab-child");
  });

  it("offers no way back when the page was not opened from the board", async () => {
    const mod = await load();
    expect(mod!.boardReturnUrl("?child=lab-child", "showroom")).toBeNull();
    expect(mod!.boardReturnUrl("?callSource=game_reward", "game_reward")).toBeNull();
  });

  it("renders a large house picture button that returns to the board and logs it", async () => {
    const mod = await load();
    const realLocation = window.location;
    const assign = vi.fn();
    Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, assign } });
    const logs = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const beforeLeave = vi.fn();
    const Home = mod!.BoardHomeButton;
    render(<Home url="/?child=lab-child&sunnyKioskToken=t" onBeforeLeave={beforeLeave} />);
    const home = screen.getByRole("button", { name: /back to my board/i });
    expect(home.querySelector("svg")).not.toBeNull();
    expect(Number.parseInt(home.style.width, 10)).toBeGreaterThanOrEqual(72);
    fireEvent.click(home);
    expect(beforeLeave).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith("/?child=lab-child&sunnyKioskToken=t");
    expect(logs).toHaveBeenCalledWith(" 🎮 [call] [return-to-board] [done] source=button");
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
    logs.mockRestore();
  });

  it("a double tap leaves once", async () => {
    const mod = await load();
    const realLocation = window.location;
    const assign = vi.fn();
    Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, assign } });
    const logs = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const beforeLeave = vi.fn();
    const Home = mod!.BoardHomeButton;
    render(<Home url="/?child=lab-child" onBeforeLeave={beforeLeave} />);
    const home = screen.getByRole("button", { name: /back to my board/i });
    fireEvent.click(home);
    fireEvent.click(home);
    expect(beforeLeave).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledTimes(1);
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
    logs.mockRestore();
  });

  // Review catch on PR #76: the call clock sat on top of the house in the same corner during every earned call.
  it("the house never shares a corner with the call clock, at any window size", async () => {
    const mod = await load();
    const clockClasses = clockSrc.match(/className="([^"]*)" data-testid="call-clock"/)?.[1] ?? "";
    const side = (name: string) => clockClasses.match(new RegExp(`(?:^| )${name}-(\\d+)(?: |$)`))?.[1];
    const clockStyle = ["top", "bottom", "left", "right"]
      .filter((name) => side(name) != null)
      .map((name) => `${name}:${Number(side(name)) * 4}px`).join(";");
    expect(clockStyle).not.toBe("");
    const Home = mod!.BoardHomeButton;
    const markup = renderToStaticMarkup(<Home url="/?child=lab-child" />);
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      // Points sit 12 px in from each corner: inside the button's rounded corners.
      // The clock pill is about 220x48; a generous stand-in at the clock's own corner.
      await page.setContent(`<body>${markup}<div style="position:fixed;${clockStyle};width:280px;height:60px;z-index:1000"></div></body>`);
      for (const size of [{ width: 1280, height: 720 }, { width: 1440, height: 900 }, { width: 1024, height: 700 }]) {
        await page.setViewportSize(size);
        const hit = await page.evaluate(() => {
          const r = document.querySelector("button")!.getBoundingClientRect();
          return [[r.left + 12, r.top + 12], [r.right - 12, r.top + 12], [r.left + 12, r.bottom - 12], [r.right - 12, r.bottom - 12], [r.left + r.width / 2, r.top + r.height / 2]]
            .map(([x, y]) => document.elementFromPoint(x!, y!)?.closest("button") != null);
        });
        expect(hit, `house tappable at ${size.width}x${size.height}`).toEqual([true, true, true, true, true]);
      }
    } finally {
      await browser.close();
    }
  }, 30_000);

  it("hang-up on an earned call goes back to the board and logs source=hangup", async () => {
    const mod = await load();
    const assign = vi.fn();
    const logs = vi.spyOn(console, "log").mockImplementation(() => undefined);
    mod!.returnToBoard("hangup", "/?child=lab-child", assign);
    expect(assign).toHaveBeenCalledWith("/?child=lab-child");
    expect(logs).toHaveBeenCalledWith(" 🎮 [call] [return-to-board] [done] source=hangup");
    logs.mockRestore();
  });

  it("the showroom shows the home button on the picker and the call screen whenever the board opened it", () => {
    expect(showroomSrc).toMatch(/const boardReturn = [^;]*boardReturnUrl\(/);
    expect(showroomSrc).toMatch(/\{boardReturn && !wardrobeStoreOpen && \(?\s*<BoardHomeButton/);
  });

  it("leaving from the house runs once: the goodbye stops and does not close or return a second time", () => {
    expect(showroomSrc).toMatch(/leavingForBoardRef\.current = true;[\s\S]{0,200}goodbyeAudioRef\.current\?\.pause\(\)/);
    expect(showroomSrc).toMatch(/const closeShowroomVideoChat = \(\) => \{\s*if \(leavingForBoardRef\.current\) return;/);
  });

  it("the showroom sends an ended earned call back to the board after the goodbye", () => {
    expect(showroomSrc).toMatch(/closeShowroomVideoChatNow\(cause\);[\s\S]{0,200}returnToBoard\("hangup", boardReturn\)/);
    expect(showroomSrc).not.toMatch(/window\.location\.assign\(`\/\?child=\$\{encodeURIComponent\(earnedChildId\)\}`\)/);
  });

  it("the board passes its kiosk token to the call page so the way back keeps it", () => {
    expect(appSrc).toMatch(/callSource: "game_reward",[\s\S]{0,600}sunnyKioskToken/);
  });
});
