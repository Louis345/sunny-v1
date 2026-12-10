import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";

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

describe("a child can always get from FaceTime back to her board", () => {
  it("knows the way back when the page was opened from the board, with the kiosk token intact", async () => {
    const mod = await load();
    expect(mod).not.toBeNull();
    const search = "?child=lab-child&callSource=game_reward&relationshipState=earned_reward&sunnyKioskToken=tok%201";
    expect(mod!.boardReturnUrl(search, "game_reward")).toBe("/?child=lab-child&sunnyKioskToken=tok+1");
    expect(mod!.boardReturnUrl("?child=lab-child&callSource=mystery_box", "mystery_box")).toBe("/?child=lab-child");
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
    expect(showroomSrc).toMatch(/\{boardReturn && \(?\s*<BoardHomeButton/);
  });

  it("the showroom sends an ended earned call back to the board after the goodbye", () => {
    expect(showroomSrc).toMatch(/closeShowroomVideoChatNow\(cause\);[\s\S]{0,200}returnToBoard\("hangup", boardReturn\)/);
    expect(showroomSrc).not.toMatch(/window\.location\.assign\(`\/\?child=\$\{encodeURIComponent\(earnedChildId\)\}`\)/);
  });

  it("the board passes its kiosk token to the call page so the way back keeps it", () => {
    expect(appSrc).toMatch(/callSource: "game_reward",[\s\S]{0,600}sunnyKioskToken/);
  });
});
